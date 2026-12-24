// A private, searchable copy of the text of every message in the Mail app on George's Mac: all accounts and
// folders, message text and attachment names, never attachments. It lives only on this Mac, beside the Mac Mail
// switch (~/.flyd/connectors/mac-mail/), and only fills while that switch is on.
//
// Read-only towards Mail: Mail's own index is opened read-only and its message files are only read. Nothing is sent,
// moved, marked or deleted, and Mail is never launched or scripted from here. A message Mail deletes leaves the copy
// at the next sync. Each sync is incremental and restartable: newest mail first, committed in small batches, so a
// stopped run picks up where it left off. No mail text ever reaches a log, a report or a model from here; callers
// get counts, and the mac_mail tools return single results to the one reply that asked.

import Database from "better-sqlite3";
import { MailParser, type AttachmentStream, type MessageText } from "mailparser";
import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { connectorDir } from "./accounts.js";

/** Longest message text kept per message; the rest of a very long email is dropped. */
const MAX_BODY = 60_000;
/** HTML longer than this is not converted to text; it is too slow and is almost never prose. */
const MAX_HTML = 2_000_000;
/** A message file bigger than this is not parsed (its text is still searchable by subject and sender). */
const MAX_FILE = 40 * 1024 * 1024;
/** A message whose text Mail has not downloaded is looked for again after this long, up to RETRIES times. */
const RECHECK_MS = 24 * 60 * 60 * 1000;
const RETRIES = 7;

export function macMailArchiveDir(): string { return join(connectorDir(), "mac-mail"); }
export function defaultMailRoot(): string { return join(homedir(), "Library", "Mail"); }

/** The newest Mail data folder (V10 on current macOS). */
export function mailDataRoot(mailRoot = defaultMailRoot()): string {
  const versions = readdirSync(mailRoot).filter((name) => /^V\d+$/.test(name)).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)));
  if (!versions.length) throw Object.assign(new Error("No Mail data folder was found"), { code: "ENOENT" });
  return join(mailRoot, versions[0]!);
}

/** A mailbox url from Mail's index, as an account id and a folder path ("imap://<uuid>/%5BGmail%5D/Sent%20Mail"). */
export function mailboxPlace(url: string): { account: string; path: string[] } {
  const match = /^[a-z]+:\/\/([^/]+)\/?(.*)$/i.exec(url);
  if (!match) return { account: "", path: [] };
  const decode = (segment: string) => { try { return decodeURIComponent(segment); } catch { return segment; } };
  return { account: match[1]!, path: match[2]!.split("/").filter(Boolean).map(decode) };
}

/** Where Mail keeps message `id` under a mailbox's data folder: Data/<digits of id/1000, reversed>/Messages. */
export function messageDirs(dataDir: string, id: number): string[] {
  const shard = Math.floor(id / 1000);
  if (shard === 0) return [join(dataDir, "Messages"), join(dataDir, "0", "Messages")];
  return [join(dataDir, ...String(shard).split("").reverse(), "Messages")];
}

/** The RFC 822 message inside an .emlx file: a byte count line, the message, then Mail's own property list. */
export function emlxMessage(file: Buffer): Buffer {
  const newline = file.indexOf(0x0a);
  const length = newline > 0 ? Number(file.subarray(0, newline).toString("ascii").trim()) : NaN;
  if (!Number.isInteger(length) || length <= 0) return file;
  return file.subarray(newline + 1, newline + 1 + length);
}

/** Plain text and attachment names of one message. Attachment contents are drained unread, never kept. */
export function messageText(raw: Buffer): Promise<{ text: string; attachments: string[] }> {
  return new Promise((resolve, reject) => {
    const parser = new MailParser({ skipTextToHtml: true, skipTextLinks: true, skipImageLinks: true, maxHtmlLengthToParse: MAX_HTML });
    let text = "";
    const attachments: string[] = [];
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (error && !text) { reject(error); return; }
      resolve({ text: tidy(text), attachments: attachments.slice(0, 50) });
    };
    parser.on("data", (data: AttachmentStream | MessageText) => {
      if (data.type === "attachment") {
        if (data.filename) attachments.push(String(data.filename).slice(0, 200));
        data.content.on("end", () => data.release?.());
        data.content.on("error", () => data.release?.());
        (data.content as NodeJS.ReadableStream).resume();
        return;
      }
      if (data.type === "text" && typeof data.text === "string") text = data.text;
    });
    parser.on("error", (error: Error) => finish(error));
    parser.on("end", () => finish());
    parser.end(raw);
  });
}

function tidy(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t\u00a0]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_BODY);
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, gid INTEGER, account TEXT NOT NULL, mailbox TEXT NOT NULL,
    sender TEXT NOT NULL, to_addr TEXT NOT NULL, cc_addr TEXT NOT NULL, subject TEXT NOT NULL,
    date INTEGER NOT NULL, read INTEGER NOT NULL, flagged INTEGER NOT NULL,
    body TEXT NOT NULL, attachments TEXT NOT NULL, body_state TEXT NOT NULL, tries INTEGER NOT NULL, checked INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS messages_date ON messages(date);
  CREATE INDEX IF NOT EXISTS messages_recheck ON messages(body_state, checked);
  CREATE VIRTUAL TABLE IF NOT EXISTS mail_fts USING fts5(subject, sender, to_addr, cc_addr, body,
    content='messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
  CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
    INSERT INTO mail_fts(rowid, subject, sender, to_addr, cc_addr, body) VALUES (new.id, new.subject, new.sender, new.to_addr, new.cc_addr, new.body);
  END;
  CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
    INSERT INTO mail_fts(mail_fts, rowid, subject, sender, to_addr, cc_addr, body) VALUES ('delete', old.id, old.subject, old.sender, old.to_addr, old.cc_addr, old.body);
  END;
  CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF subject, sender, to_addr, cc_addr, body ON messages BEGIN
    INSERT INTO mail_fts(mail_fts, rowid, subject, sender, to_addr, cc_addr, body) VALUES ('delete', old.id, old.subject, old.sender, old.to_addr, old.cc_addr, old.body);
    INSERT INTO mail_fts(rowid, subject, sender, to_addr, cc_addr, body) VALUES (new.id, new.subject, new.sender, new.to_addr, new.cc_addr, new.body);
  END;
  CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

export interface ArchiveMessage {
  id: number; account: string; mailbox: string; from: string; to: string; cc: string; subject: string;
  date: string | null; unread: boolean; flagged: boolean; body: string; attachments: string[]; bodyState: string;
}

export interface ArchiveSearch {
  from?: string; subject?: string; text?: string; unread?: boolean;
  /** YYYY-MM-DD, inclusive. */
  since?: string;
  /** YYYY-MM-DD, exclusive. */
  before?: string;
  account?: string; mailbox?: string; limit?: number;
}

export interface ArchiveStatus {
  messages: number; withText: number; notDownloaded: number; unreadable: number;
  lastSync: string | null; indexed: number | null; pending: number | null; complete: boolean; blocked: string | null;
}

interface Row {
  id: number; gid: number | null; account: string; mailbox: string; sender: string; to_addr: string; cc_addr: string;
  subject: string; date: number; read: number; flagged: number; body: string; attachments: string; body_state: string;
}

/** FTS5 query from free text: every word must appear; the last may be the start of a word. */
export function ftsQuery(text: string): string {
  const words = text.normalize("NFKC").match(/[\p{L}\p{N}][\p{L}\p{N}@._'-]*/gu) ?? [];
  const terms = words.slice(0, 12).map((word) => `"${word.replace(/"/g, "\"\"")}"`);
  if (terms.length) terms[terms.length - 1] += "*";
  return terms.join(" ");
}

function day(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const time = Date.parse(`${value}T00:00:00`);
  return Number.isFinite(time) ? Math.floor(time / 1000) : undefined;
}

export class MacMailArchive {
  readonly db: Database.Database;
  readonly path: string;

  constructor(directory = macMailArchiveDir()) {
    mkdirSync(directory, { recursive: true, mode: 0o700 }); chmodSync(directory, 0o700);
    this.path = join(directory, "archive.sqlite");
    this.db = new Database(this.path); chmodSync(this.path, 0o600);
    this.db.pragma("journal_mode = WAL"); this.db.pragma("busy_timeout = 5000");
    this.db.exec(SCHEMA);
  }

  /** Opens the copy only when one exists; never creates it. */
  static open(directory = macMailArchiveDir()): MacMailArchive | null {
    return existsSync(join(directory, "archive.sqlite")) ? new MacMailArchive(directory) : null;
  }

  close(): void { this.db.close(); }

  state(key: string): string | undefined { return (this.db.prepare("SELECT value FROM state WHERE key=?").get(key) as { value: string } | undefined)?.value; }
  setState(key: string, value: string): void { this.db.prepare("INSERT OR REPLACE INTO state VALUES (?,?)").run(key, value); }

  count(): number { return (this.db.prepare("SELECT count(*) AS n FROM messages").get() as { n: number }).n; }

  status(): ArchiveStatus {
    const states = Object.fromEntries((this.db.prepare("SELECT body_state AS s, count(*) AS n FROM messages GROUP BY body_state").all() as { s: string; n: number }[]).map((row) => [row.s, row.n]));
    const indexed = this.state("indexed"), pending = this.state("pending");
    return {
      messages: this.count(), withText: states.ok ?? 0, notDownloaded: states.none ?? 0, unreadable: states.failed ?? 0,
      lastSync: this.state("lastSync") ?? null,
      indexed: indexed === undefined ? null : Number(indexed), pending: pending === undefined ? null : Number(pending),
      complete: pending === "0", blocked: this.state("blocked") ?? null,
    };
  }

  /** What George's account is called: the address he sends from in it, when that is known. */
  private accountLabel(account: string): string {
    return this.state(`account:${account}`) || account;
  }

  private shape(row: Row): ArchiveMessage {
    let attachments: string[] = [];
    try { attachments = JSON.parse(row.attachments) as string[]; } catch { /* none */ }
    return {
      id: row.id, account: this.accountLabel(row.account), mailbox: row.mailbox, from: row.sender, to: row.to_addr, cc: row.cc_addr,
      subject: row.subject, date: row.date ? new Date(row.date * 1000).toISOString() : null, unread: !row.read, flagged: Boolean(row.flagged),
      body: row.body, attachments, bodyState: row.body_state,
    };
  }

  read(id: number): ArchiveMessage | null {
    const row = this.db.prepare("SELECT * FROM messages WHERE id=?").get(id) as Row | undefined;
    return row ? this.shape(row) : null;
  }

  /** Newest first; one result per message even when Gmail files it in several folders. */
  search(query: ArchiveSearch): { total: number; messages: Array<Omit<ArchiveMessage, "body" | "to" | "cc" | "bodyState"> & { snippet: string }> } {
    const where: string[] = [];
    const params: unknown[] = [];
    const text = query.text ? ftsQuery(query.text) : "";
    if (text) { where.push("m.id IN (SELECT rowid FROM mail_fts WHERE mail_fts MATCH ?)"); params.push(text); }
    if (query.from) { where.push("instr(lower(m.sender), lower(?)) > 0"); params.push(query.from); }
    if (query.subject) { where.push("instr(lower(m.subject), lower(?)) > 0"); params.push(query.subject); }
    if (query.unread) where.push("m.read = 0");
    const since = day(query.since), before = day(query.before);
    if (since !== undefined) { where.push("m.date >= ?"); params.push(since); }
    if (before !== undefined) { where.push("m.date < ?"); params.push(before); }
    if (query.mailbox) { where.push("(lower(m.mailbox) = lower(?) OR lower(m.mailbox) LIKE '%/' || lower(?))"); params.push(query.mailbox, query.mailbox); }
    if (query.account) {
      const accounts = (this.db.prepare("SELECT key, value FROM state WHERE key LIKE 'account:%'").all() as { key: string; value: string }[])
        .filter((row) => row.value.toLowerCase().includes(query.account!.toLowerCase()) || row.key.slice(8).toLowerCase() === query.account!.toLowerCase())
        .map((row) => row.key.slice(8));
      where.push(`m.account IN (${accounts.map(() => "?").join(",") || "''"})`); params.push(...accounts);
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(50, Math.max(1, Math.floor(query.limit ?? 10)));
    const total = (this.db.prepare(`SELECT count(DISTINCT coalesce(nullif(m.gid, 0), -m.id)) AS n FROM messages m ${clause}`).get(...params) as { n: number }).n;
    const page = this.db.prepare(`SELECT m.* FROM messages m ${clause} ORDER BY m.date DESC, m.id DESC LIMIT ? OFFSET ?`);
    const seen = new Set<number>();
    const picked: Row[] = [];
    const size = limit * 4;
    for (let offset = 0; picked.length < limit; offset += size) {
      const rows = page.all(...params, size, offset) as Row[];
      for (const row of rows) {
        const key = row.gid ? row.gid : -row.id;
        if (seen.has(key)) continue;
        seen.add(key); picked.push(row);
        if (picked.length >= limit) break;
      }
      if (rows.length < size) break;
    }
    const words = (query.text ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    return {
      total,
      messages: picked.map((row) => {
        const { body, to: _to, cc: _cc, bodyState: _state, ...rest } = this.shape(row);
        return { ...rest, snippet: snippet(body, words) };
      }),
    };
  }

  forget(): void {
    const path = this.path;
    this.close();
    for (const file of [path, `${path}-wal`, `${path}-shm`]) rmSync(file, { force: true });
  }
}

/** A short piece of the text around the first searched word, or its opening. */
function snippet(body: string, words: string[], length = 200): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const lower = flat.toLowerCase();
  const at = words.map((word) => lower.indexOf(word)).filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, at - 60);
  const piece = flat.slice(start, start + length);
  return `${start > 0 ? "…" : ""}${piece}${start + length < flat.length ? "…" : ""}`;
}

/** Removes the archive and everything in it. */
export async function forgetMacMailArchive(directory = macMailArchiveDir(), waitMs = 60_000): Promise<boolean> {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const deadline = Date.now() + waitMs;
  let release = takeLock(directory);
  while (!release && Date.now() < deadline) { await sleep(250); release = takeLock(directory); }
  if (!release) throw new Error("A sync is still running; try again in a moment.");
  try {
    const archive = MacMailArchive.open(directory);
    if (!archive) return false;
    archive.forget();
    return true;
  } finally { release(); }
}

// ---- Sync ------------------------------------------------------------------------------------------------------

export interface SyncOptions {
  mailRoot?: string;
  directory?: string;
  /** Stop starting new batches after this long; the next sync carries on. */
  budgetMs?: number;
  /** Stop after this many new messages; the next sync carries on. */
  maxMessages?: number;
  batch?: number;
  /** Rest between batches, to keep the Mac cool. */
  pauseMs?: number;
  now?: () => number;
  /** Counts only, never mail. */
  onProgress?: (progress: { added: number; pending: number }) => void;
  signal?: AbortSignal;
  /** Checked between batches; true ends the slice. */
  stop?: () => boolean;
}

export interface SyncResult {
  busy?: boolean;
  indexed: number; added: number; removed: number; updated: number; rechecked: number; pending: number;
  withText: number; notDownloaded: number; unreadable: number; complete: boolean;
}

interface IndexRow { id: number; gid: number | null; mailbox: number; read: number; flagged: number }

/** A read-only connection to Mail's own index. Mail keeps writing it; this never does. */
function openIndex(dataRoot: string): Database.Database {
  return new Database(join(dataRoot, "MailData", "Envelope Index"), { readonly: true, fileMustExist: true });
}

/** One sync at a time per archive: a stale lock (its process gone) is taken over. */
function takeLock(directory: string): (() => void) | null {
  const lock = join(directory, "sync.lock");
  const pending = join(directory, `sync.lock.${process.pid}`);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      writeFileSync(pending, String(process.pid), { mode: 0o600 });
      linkSync(pending, lock);
      unlinkSync(pending);
      return () => { try { if (readFileSync(lock, "utf8") === String(process.pid)) unlinkSync(lock); } catch { /* gone */ } };
    } catch (error) {
      try { unlinkSync(pending); } catch { /* none */ }
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let text: string;
      try { text = readFileSync(lock, "utf8"); } catch { continue; }
      const holder = Number(text);
      let alive = false;
      try { if (holder > 0) { process.kill(holder, 0); alive = true; } } catch (err) { alive = (err as NodeJS.ErrnoException).code === "EPERM"; }
      if (alive) return null;
      try { if (readFileSync(lock, "utf8") === text) unlinkSync(lock); } catch { /* raced */ }
    }
  }
  return null;
}

// Not unref'd: a CLI sync would otherwise exit between batches with work still to do.
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Brings the copy in step with Mail: new messages in (newest first), deleted ones out, read and folder changes kept. */
export async function syncMacMailArchive(options: SyncOptions = {}): Promise<SyncResult> {
  const now = options.now ?? Date.now;
  const directory = options.directory ?? macMailArchiveDir();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const release = takeLock(directory);
  const empty = { indexed: 0, added: 0, removed: 0, updated: 0, rechecked: 0, pending: 0, withText: 0, notDownloaded: 0, unreadable: 0, complete: false };
  if (!release) return { busy: true, ...empty };
  let archive: MacMailArchive | undefined;
  let index: Database.Database | undefined;
  try {
    archive = new MacMailArchive(directory);
    let dataRoot: string;
    try {
      dataRoot = mailDataRoot(options.mailRoot ?? defaultMailRoot());
      index = openIndex(dataRoot);
    } catch (error) {
      archive.setState("blocked", blockedReason(error));
      throw error;
    }
    archive.db.prepare("DELETE FROM state WHERE key='blocked'").run();
    const result = await syncWith(archive, index, dataRoot, options, now);
    archive.setState("lastSync", new Date(now()).toISOString());
    archive.setState("indexed", String(result.indexed));
    archive.setState("pending", String(result.pending));
    return result;
  } finally {
    index?.close();
    archive?.close();
    release();
  }
}

/** Plain words for why Mail's files couldn't be read; never a path or mail. */
export function blockedReason(error: unknown): string {
  const code = String((error as NodeJS.ErrnoException)?.code ?? "");
  if (/EPERM|EACCES|SQLITE_CANTOPEN|SQLITE_AUTH/.test(code) || /not permitted|unable to open/i.test(String((error as Error)?.message ?? ""))) {
    return "macOS isn't letting Flyd read Mail's files. Give Flyd Full Disk Access in System Settings › Privacy & Security › Full Disk Access (switch on Flyd, or node if that is what runs it), then restart Flyd.";
  }
  if (code === "ENOENT") return "This Mac has no Mail data yet: open Mail once and add an account.";
  return "Flyd couldn't read Mail's index this time; it will try again.";
}

async function syncWith(archive: MacMailArchive, index: Database.Database, dataRoot: string, options: SyncOptions, now: () => number): Promise<SyncResult> {
  const started = now();
  const budget = options.budgetMs ?? Infinity;
  const batchSize = Math.max(1, options.batch ?? 100);
  const pause = options.pauseMs ?? 0;
  const maxMessages = options.maxMessages ?? Infinity;

  const mailboxes = new Map<number, { account: string; path: string[] }>();
  for (const row of index.prepare("SELECT ROWID AS id, url FROM mailboxes").all() as { id: number; url: string }[]) mailboxes.set(row.id, mailboxPlace(row.url));
  rememberAccounts(archive, index, mailboxes);

  const live = new Map<number, IndexRow>();
  for (const row of index.prepare("SELECT ROWID AS id, global_message_id AS gid, mailbox, read, flagged FROM messages WHERE deleted = 0").all() as IndexRow[]) live.set(row.id, row);

  // Deleted in Mail, gone from the copy; read, flag and folder changes follow Mail. An id that now names a different
  // email (Mail rebuilt its index) is copied again.
  const kept = archive.db.prepare("SELECT id, gid, mailbox, account, read, flagged FROM messages").all() as { id: number; gid: number | null; mailbox: string; account: string; read: number; flagged: number }[];
  const remove = archive.db.prepare("DELETE FROM messages WHERE id=?");
  const update = archive.db.prepare("UPDATE messages SET account=?, mailbox=?, read=?, flagged=? WHERE id=?");
  let removed = 0, updated = 0;
  const have = new Set<number>();
  archive.db.transaction(() => {
    for (const row of kept) {
      const current = live.get(row.id);
      if (!current || (current.gid ?? null) !== (row.gid ?? null)) { remove.run(row.id); removed++; continue; }
      have.add(row.id);
      const place = mailboxes.get(current.mailbox) ?? { account: "", path: [] };
      const mailbox = place.path.join("/");
      if (mailbox !== row.mailbox || place.account !== row.account || current.read !== row.read || current.flagged !== row.flagged) {
        update.run(place.account, mailbox, current.read, current.flagged, row.id); updated++;
      }
    }
  })();

  const files = new MessageFiles(dataRoot, mailboxes);
  const fresh = [...live.keys()].filter((id) => !have.has(id)).sort((a, b) => b - a);
  const insert = archive.db.prepare(`INSERT INTO messages (id, gid, account, mailbox, sender, to_addr, cc_addr, subject, date, read, flagged, body, attachments, body_state, tries, checked)
    VALUES (@id, @gid, @account, @mailbox, @sender, @to_addr, @cc_addr, @subject, @date, @read, @flagged, @body, @attachments, @body_state, @tries, @checked) ON CONFLICT(id) DO NOTHING`);
  let added = 0;
  const out = () => now() - started >= budget || added >= maxMessages || options.signal?.aborted || options.stop?.();
  for (let at = 0; at < fresh.length && !out(); at += batchSize) {
    const ids = fresh.slice(at, at + Math.min(batchSize, maxMessages - added));
    const rows = await describe(index, ids, mailboxes, files, now);
    archive.db.transaction(() => { for (const row of rows) insert.run(row); })();
    added += rows.length;
    options.onProgress?.({ added, pending: fresh.length - at - ids.length });
    if (pause && at + batchSize < fresh.length) await sleep(pause);
  }

  // Text Mail had not downloaded yet: look again once a day, a few times.
  let rechecked = 0;
  if (!out()) {
    const due = archive.db.prepare("SELECT id, mailbox, account, tries FROM messages WHERE body_state IN ('none','failed') AND tries < ? AND checked < ? LIMIT 500")
      .all(RETRIES, now() - RECHECK_MS) as { id: number; mailbox: string; account: string; tries: number }[];
    const fill = archive.db.prepare("UPDATE messages SET body=?, attachments=?, body_state=?, tries=?, checked=? WHERE id=?");
    for (const row of due) {
      if (out()) break;
      const current = live.get(row.id);
      const body = current ? await files.text(row.id, current.mailbox) : { state: "none" as const, text: "", attachments: [] };
      fill.run(body.text, JSON.stringify(body.attachments), body.state, row.tries + 1, now(), row.id);
      rechecked++;
    }
  }

  const counts = archive.status();
  const pending = Math.max(0, live.size - counts.messages);
  return { indexed: live.size, added, removed, updated, rechecked, pending, withText: counts.withText, notDownloaded: counts.notDownloaded, unreadable: counts.unreadable, complete: pending === 0 };
}

/** Each account's own sending address, from its Sent folders, so results can say which account a message is in. */
function rememberAccounts(archive: MacMailArchive, index: Database.Database, mailboxes: Map<number, { account: string; path: string[] }>): void {
  const sentBoxes = [...mailboxes].filter(([, place]) => /\bsent\b/i.test(place.path.join("/"))).map(([id]) => id);
  if (!sentBoxes.length) return;
  const rows = index.prepare(`SELECT m.mailbox, a.address, count(*) AS n FROM messages m JOIN addresses a ON a.ROWID = m.sender
    WHERE m.mailbox IN (${sentBoxes.map(() => "?").join(",")}) GROUP BY m.mailbox, a.address`).all(...sentBoxes) as { mailbox: number; address: string; n: number }[];
  const best = new Map<string, { address: string; n: number }>();
  for (const row of rows) {
    const account = mailboxes.get(row.mailbox)?.account;
    if (!account || !row.address) continue;
    const current = best.get(account);
    if (!current || row.n > current.n) best.set(account, { address: row.address.toLowerCase(), n: row.n });
  }
  for (const [account, { address }] of best) archive.setState(`account:${account}`, address);
}

function person(name: string | null | undefined, address: string | null | undefined): string {
  const mail = String(address ?? "").trim();
  const label = String(name ?? "").trim();
  return label && label !== mail ? (mail ? `${label} <${mail}>` : label) : mail;
}

async function describe(index: Database.Database, ids: number[], mailboxes: Map<number, { account: string; path: string[] }>, files: MessageFiles, now: () => number) {
  const marks = ids.map(() => "?").join(",");
  const heads = index.prepare(`SELECT m.ROWID AS id, m.global_message_id AS gid, m.mailbox, m.date_received AS date, m.read, m.flagged,
      a.comment AS name, a.address AS address, coalesce(m.subject_prefix, '') || coalesce(s.subject, '') AS subject
    FROM messages m LEFT JOIN addresses a ON a.ROWID = m.sender LEFT JOIN subjects s ON s.ROWID = m.subject
    WHERE m.ROWID IN (${marks})`).all(...ids) as { id: number; gid: number | null; mailbox: number; date: number | null; read: number; flagged: number; name: string | null; address: string | null; subject: string }[];
  const to = new Map<number, string[]>(), cc = new Map<number, string[]>();
  for (const row of index.prepare(`SELECT r.message AS id, r.type, a.comment AS name, a.address FROM recipients r JOIN addresses a ON a.ROWID = r.address
      WHERE r.message IN (${marks}) ORDER BY r.message, r.type, r.position`).all(...ids) as { id: number; type: number | null; name: string | null; address: string | null }[]) {
    const list = row.type === 1 ? cc : row.type === 0 || row.type === null ? to : null;
    if (!list) continue; // Bcc and the rest are left out.
    list.set(row.id, [...(list.get(row.id) ?? []), person(row.name, row.address)]);
  }
  const rows = [];
  for (const head of heads) {
    const place = mailboxes.get(head.mailbox) ?? { account: "", path: [] };
    const body = await files.text(head.id, head.mailbox);
    rows.push({
      id: head.id, gid: head.gid ?? null, account: place.account, mailbox: place.path.join("/"),
      sender: person(head.name, head.address), to_addr: (to.get(head.id) ?? []).join(", "), cc_addr: (cc.get(head.id) ?? []).join(", "),
      subject: String(head.subject ?? ""), date: Number(head.date) || 0, read: head.read ? 1 : 0, flagged: head.flagged ? 1 : 0,
      body: body.text, attachments: JSON.stringify(body.attachments), body_state: body.state, tries: 1, checked: now(),
    });
  }
  return rows;
}

/** Finds and reads Mail's .emlx files; folder lookups are remembered for one sync. */
class MessageFiles {
  private readonly dataDirs = new Map<number, string | null>();
  private readonly walked = new Map<number, Map<number, string>>();

  constructor(private readonly dataRoot: string, private readonly mailboxes: Map<number, { account: string; path: string[] }>) {}

  private dataDir(mailbox: number): string | null {
    if (this.dataDirs.has(mailbox)) return this.dataDirs.get(mailbox)!;
    let found: string | null = null;
    const place = this.mailboxes.get(mailbox);
    if (place?.account && place.path.length) {
      const folder = join(this.dataRoot, place.account, ...place.path.map((segment) => `${segment}.mbox`));
      try {
        for (const entry of readdirSync(folder, { withFileTypes: true })) {
          if (entry.isDirectory() && !entry.name.endsWith(".mbox") && existsSync(join(folder, entry.name, "Data"))) { found = join(folder, entry.name, "Data"); break; }
        }
        if (!found && existsSync(join(folder, "Data"))) found = join(folder, "Data");
      } catch { /* no such folder */ }
    }
    this.dataDirs.set(mailbox, found);
    return found;
  }

  /** Every message file under one mailbox, by id: only walked when the usual place misses. */
  private walk(mailbox: number, dataDir: string): Map<number, string> {
    let map = this.walked.get(mailbox);
    if (map) return map;
    map = new Map();
    const visit = (dir: string, depth: number) => {
      if (depth > 8) return;
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (entry.isDirectory()) visit(join(dir, entry.name), depth + 1);
        else if (entry.isFile()) {
          const match = /^(\d+)(?:\.partial)?\.emlx$/.exec(entry.name);
          if (match && !(map!.has(Number(match[1])) && entry.name.includes(".partial"))) map!.set(Number(match[1]), join(dir, entry.name));
        }
      }
    };
    visit(dataDir, 0);
    this.walked.set(mailbox, map);
    return map;
  }

  private locate(id: number, mailbox: number): string | null {
    const dataDir = this.dataDir(mailbox);
    if (!dataDir) return null;
    for (const dir of messageDirs(dataDir, id)) {
      for (const name of [`${id}.emlx`, `${id}.partial.emlx`]) {
        const path = join(dir, name);
        if (existsSync(path)) return path;
      }
    }
    return this.walk(mailbox, dataDir).get(id) ?? null;
  }

  async text(id: number, mailbox: number): Promise<{ state: "ok" | "none" | "failed"; text: string; attachments: string[] }> {
    const path = this.locate(id, mailbox);
    if (!path) return { state: "none", text: "", attachments: [] };
    try {
      if (statSync(path).size > MAX_FILE) return { state: "failed", text: "", attachments: [] };
      const parsed = await messageText(emlxMessage(readFileSync(path)));
      return { state: "ok", text: parsed.text, attachments: parsed.attachments };
    } catch {
      return { state: "failed", text: "", attachments: [] };
    }
  }
}

import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ftsQuery, mailboxPlace, MacMailArchive, macMailArchiveDir, messageDirs, syncMacMailArchive, forgetMacMailArchive } from "../mac-mail-archive.js";
import { setMacMailEnabled } from "../mac-mail.js";
import { runConnectorTool } from "../tools.js";
import { decideToolCall } from "../../runtime/tool-policy.js";

// Invented fixtures only: no real mail, names or addresses. A fake ~/Library/Mail is built in a temp folder.
const ACCOUNT = "11111111-2222-3333-4444-555555555555";
let dir = "";
let mailRoot = "";
const previous = process.env.FLYD_CONNECTOR_DIR;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-mail-archive-"));
  mailRoot = join(dir, "Mail");
  process.env.FLYD_CONNECTOR_DIR = join(dir, "connectors");
});
afterEach(() => {
  if (previous === undefined) delete process.env.FLYD_CONNECTOR_DIR; else process.env.FLYD_CONNECTOR_DIR = previous;
  rmSync(dir, { recursive: true, force: true });
});

interface Fixture { id: number; box: number; from: [string, string]; to?: [string, string][]; cc?: [string, string][]; subject: string; date: number; raw?: string; partial?: boolean; gid?: number; read?: number; deleted?: number }

const BOXES: Record<number, string> = {
  1: `imap://${ACCOUNT}/INBOX`,
  2: `imap://${ACCOUNT}/%5BGmail%5D/All%20Mail`,
  3: `imap://${ACCOUNT}/%5BGmail%5D/Sent%20Mail`,
};

function boxData(box: number): string {
  const { path } = mailboxPlace(BOXES[box]!);
  return join(mailRoot, "V10", ACCOUNT, ...path.map((segment) => `${segment}.mbox`), "AAAAAAAA-0000-0000-0000-000000000000", "Data");
}

function writeBody(fixture: Fixture): void {
  if (!fixture.raw) return;
  const messages = messageDirs(boxData(fixture.box), fixture.id)[0]!;
  mkdirSync(messages, { recursive: true });
  const bytes = Buffer.from(fixture.raw.replace(/\n/g, "\r\n"));
  const plist = `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>flags</key><integer>0</integer></dict></plist>\n`;
  writeFileSync(join(messages, `${fixture.id}${fixture.partial ? ".partial" : ""}.emlx`), Buffer.concat([Buffer.from(`${bytes.length}\n`), bytes, Buffer.from(plist)]));
}

function buildIndex(fixtures: Fixture[]): Database.Database {
  mkdirSync(join(mailRoot, "V10", "MailData"), { recursive: true });
  const db = new Database(join(mailRoot, "V10", "MailData", "Envelope Index"));
  db.exec(`CREATE TABLE IF NOT EXISTS messages (ROWID INTEGER PRIMARY KEY, global_message_id INTEGER, sender INTEGER, subject_prefix TEXT, subject INTEGER,
      date_received INTEGER, mailbox INTEGER, flags INTEGER DEFAULT 0, read INTEGER DEFAULT 0, flagged INTEGER DEFAULT 0, deleted INTEGER DEFAULT 0,
      automated_conversation INTEGER DEFAULT 0, unsubscribe_type INTEGER);
    CREATE TABLE IF NOT EXISTS mailboxes (ROWID INTEGER PRIMARY KEY, url TEXT);
    CREATE TABLE IF NOT EXISTS addresses (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, address TEXT, comment TEXT, UNIQUE(address, comment));
    CREATE TABLE IF NOT EXISTS subjects (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS recipients (ROWID INTEGER PRIMARY KEY, message INTEGER, address INTEGER, type INTEGER, position INTEGER);`);
  for (const [id, url] of Object.entries(BOXES)) db.prepare("INSERT OR IGNORE INTO mailboxes VALUES (?, ?)").run(Number(id), url);
  addMessages(db, fixtures);
  return db;
}

function addMessages(db: Database.Database, fixtures: Fixture[]): void {
  const address = (name: string, mail: string): number => {
    db.prepare("INSERT OR IGNORE INTO addresses (address, comment) VALUES (?, ?)").run(mail, name);
    return (db.prepare("SELECT ROWID AS id FROM addresses WHERE address=? AND comment=?").get(mail, name) as { id: number }).id;
  };
  for (const fixture of fixtures) {
    db.prepare("INSERT OR IGNORE INTO subjects (subject) VALUES (?)").run(fixture.subject);
    const subject = (db.prepare("SELECT ROWID AS id FROM subjects WHERE subject=?").get(fixture.subject) as { id: number }).id;
    db.prepare("INSERT INTO messages (ROWID, global_message_id, sender, subject_prefix, subject, date_received, mailbox, read, deleted) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(fixture.id, fixture.gid ?? fixture.id, address(...fixture.from), "", subject, fixture.date, fixture.box, fixture.read ?? 0, fixture.deleted ?? 0);
    (fixture.to ?? []).forEach((person, position) => db.prepare("INSERT INTO recipients (message, address, type, position) VALUES (?,?,0,?)").run(fixture.id, address(...person), position));
    (fixture.cc ?? []).forEach((person, position) => db.prepare("INSERT INTO recipients (message, address, type, position) VALUES (?,?,1,?)").run(fixture.id, address(...person), position));
    writeBody(fixture);
  }
}

const day = (iso: string) => Math.floor(Date.parse(iso) / 1000);

const plain = (subject: string, body: string) => `From: Someone <someone@example.test>\nTo: george@example.test\nSubject: ${subject}\nContent-Type: text/plain; charset=utf-8\n\n${body}\n`;

const FIXTURES: Fixture[] = [
  { id: 5, box: 1, from: ["Ada Example", "ada@example.test"], to: [["", "george@example.test"]], subject: "Kiln schedule", date: day("2026-11-01T09:00:00Z"),
    raw: plain("Kiln schedule", "The glaze firing moves to Thursday afternoon.") },
  { id: 1234, box: 1, from: ["Bo Sample", "bo@example.test"], to: [["George", "george@example.test"]], cc: [["Cy", "cy@example.test"]], subject: "Invoice 42", date: day("2026-11-10T09:00:00Z"),
    raw: `From: Bo <bo@example.test>\nSubject: Invoice 42\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary="b1"\n\n--b1\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: quoted-printable\n\nThe total is =E2=82=AC1200 for the walnut table.\n--b1\nContent-Type: application/pdf; name="invoice-42.pdf"\nContent-Disposition: attachment; filename="invoice-42.pdf"\nContent-Transfer-Encoding: base64\n\n${Buffer.from("ATTACHMENT-CONTENT-NEVER-STORED").toString("base64")}\n--b1--\n` },
  { id: 175301, box: 1, from: ["Newsletter", "news@example.test"], subject: "Weekly digest", date: day("2026-12-01T09:00:00Z"), partial: true,
    raw: `From: news@example.test\nSubject: Weekly digest\nContent-Type: text/html; charset=utf-8\n\n<html><body><h1>Ceramics</h1><p>Porcelain <b>prices</b> rose again.</p></body></html>\n` },
  // The same email, filed by Gmail in All Mail too.
  { id: 175302, box: 2, gid: 5, from: ["Ada Example", "ada@example.test"], subject: "Kiln schedule", date: day("2026-11-01T09:00:00Z"),
    raw: plain("Kiln schedule", "The glaze firing moves to Thursday afternoon.") },
  // Mail has not downloaded this one's text yet.
  { id: 2001, box: 1, from: ["Di Test", "di@example.test"], subject: "Lunch", date: day("2026-11-20T09:00:00Z") },
  { id: 3001, box: 3, from: ["George", "george@example.test"], to: [["Ada Example", "ada@example.test"]], subject: "Re: Kiln schedule", date: day("2026-11-02T09:00:00Z"), read: 1,
    raw: plain("Re: Kiln schedule", "Thursday works for me.") },
];

function treeHash(root: string): string {
  const hash = createHash("sha256");
  const visit = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) visit(child);
      else { hash.update(child); hash.update(readFileSync(child)); hash.update(String(statSync(child).mtimeMs)); }
    }
  };
  visit(root);
  return hash.digest("hex");
}

describe("Flyd's local copy of Mac Mail", () => {
  it("maps Mail's folders and message files the way Mail lays them out", () => {
    expect(mailboxPlace(`imap://${ACCOUNT}/%5BGmail%5D/Sent%20Mail`)).toEqual({ account: ACCOUNT, path: ["[Gmail]", "Sent Mail"] });
    expect(messageDirs("/D", 175301)).toEqual(["/D/5/7/1/Messages"]);
    expect(messageDirs("/D", 29691)).toEqual(["/D/9/2/Messages"]);
    expect(messageDirs("/D", 5)[0]).toBe("/D/Messages");
    expect(ftsQuery('walnut "table')).toBe('"walnut" "table"*');
  });

  it("copies every account and folder's message text, never attachments, without changing Mail's files", async () => {
    buildIndex(FIXTURES).close();
    const before = treeHash(mailRoot);
    const result = await syncMacMailArchive({ mailRoot });
    expect(treeHash(mailRoot)).toBe(before);
    expect(result).toMatchObject({ indexed: 6, added: 6, pending: 0, complete: true, withText: 5, notDownloaded: 1 });

    const archive = new MacMailArchive(macMailArchiveDir());
    try {
      const invoice = archive.read(1234)!;
      expect(invoice.body).toContain("€1200 for the walnut table");
      expect(invoice.attachments).toEqual(["invoice-42.pdf"]);
      expect(invoice.to).toBe("George <george@example.test>");
      expect(invoice.cc).toBe("Cy <cy@example.test>");
      expect(invoice.mailbox).toBe("INBOX");
      expect(invoice.account).toBe("george@example.test");
      const raw = readFileSync(archive.path).toString("latin1");
      expect(raw).not.toContain("ATTACHMENT-CONTENT-NEVER-STORED");
      expect(archive.read(175301)!.body).toMatch(/Porcelain prices rose again/i);
      expect(archive.read(2001)!.bodyState).toBe("none");
      // Full text, every folder, one result per email.
      expect(archive.search({ text: "walnut" }).messages.map((m) => m.id)).toEqual([1234]);
      expect(archive.search({ text: "glaze firing" })).toMatchObject({ total: 1 });
      const thursday = archive.search({ text: "thursday" });
      expect(thursday.total).toBe(2);
      expect(thursday.messages.map((m) => m.id)).toContain(3001);
      expect(archive.search({ mailbox: "Sent Mail" }).messages.map((m) => m.id)).toEqual([3001]);
      expect(archive.search({ from: "bo@", since: "2026-11-05", before: "2026-11-15" }).messages.map((m) => m.id)).toEqual([1234]);
      expect(archive.search({ text: "cy@example.test" }).messages.map((m) => m.id)).toEqual([1234]);
    } finally { archive.close(); }
  });

  it("is incremental and restartable, and follows Mail's deletions and read state", async () => {
    const db = buildIndex(FIXTURES);
    const first = await syncMacMailArchive({ mailRoot, maxMessages: 2, batch: 1 });
    expect(first).toMatchObject({ added: 2, pending: 4, complete: false });
    // Newest first.
    let archive = new MacMailArchive(macMailArchiveDir());
    expect(archive.search({}).messages.map((m) => m.id)).toEqual([175301, 175302]);
    expect(archive.count()).toBe(2);
    archive.close();

    const second = await syncMacMailArchive({ mailRoot });
    expect(second).toMatchObject({ added: 4, pending: 0, complete: true });

    db.prepare("UPDATE messages SET deleted = 1 WHERE ROWID = 5").run();
    db.prepare("UPDATE messages SET read = 1 WHERE ROWID = 1234").run();
    addMessages(db, [{ id: 4001, box: 1, from: ["Ed New", "ed@example.test"], subject: "Clay order", date: day("2026-12-20T09:00:00Z"), raw: plain("Clay order", "Ten bags of stoneware clay.") }]);
    db.close();
    const third = await syncMacMailArchive({ mailRoot });
    expect(third).toMatchObject({ added: 1, removed: 1, updated: 1, indexed: 6 });
    archive = new MacMailArchive(macMailArchiveDir());
    try {
      expect(archive.read(5)).toBeNull();
      expect(archive.read(1234)!.unread).toBe(false);
      expect(archive.search({ text: "stoneware" }).messages.map((m) => m.id)).toEqual([4001]);
      expect(archive.search({ text: "glaze" }).messages.map((m) => m.id)).toEqual([175302]);
    } finally { archive.close(); }
  });

  it("copies an id again when a rebuilt Mail index gives it to a different email", async () => {
    const db = buildIndex(FIXTURES);
    await syncMacMailArchive({ mailRoot });
    db.prepare("UPDATE messages SET global_message_id = 999 WHERE ROWID = 1234").run();
    db.close();
    expect(await syncMacMailArchive({ mailRoot })).toMatchObject({ removed: 1, added: 1, pending: 0 });
  });

  it("looks again for text Mail downloads later", async () => {
    buildIndex(FIXTURES).close();
    let clock = Date.parse("2026-12-01T00:00:00Z");
    await syncMacMailArchive({ mailRoot, now: () => clock });
    writeBody({ id: 2001, box: 1, from: ["Di Test", "di@example.test"], subject: "Lunch", date: 0, raw: plain("Lunch", "Noodles at noon?") });
    expect((await syncMacMailArchive({ mailRoot, now: () => clock })).rechecked).toBe(0);
    clock += 25 * 60 * 60 * 1000;
    expect((await syncMacMailArchive({ mailRoot, now: () => clock })).rechecked).toBe(1);
    const archive = new MacMailArchive(macMailArchiveDir());
    try { expect(archive.read(2001)).toMatchObject({ bodyState: "ok", body: "Noodles at noon?" }); } finally { archive.close(); }
  });

  it("says plainly when macOS blocks Mail's files, and keeps that for status", async () => {
    await expect(syncMacMailArchive({ mailRoot: join(dir, "missing") })).rejects.toThrow();
    const archive = new MacMailArchive(macMailArchiveDir());
    try { expect(archive.status().blocked).toMatch(/no Mail data/); } finally { archive.close(); }
  });

  it("answers mac_mail_search and mac_mail_read from the copy, only while the switch is on, without running Mail", async () => {
    buildIndex(FIXTURES).close();
    await syncMacMailArchive({ mailRoot });
    const macMail = async () => { throw new Error("Mail must not be scripted"); };
    expect(await runConnectorTool("mac_mail_search", { text: "walnut" }, { macMail })).toMatch(/^Error: Mac Mail access is off/);

    setMacMailEnabled(true);
    const found = await runConnectorTool("mac_mail_search", { text: "walnut" }, { macMail, background: true });
    expect(found).toContain("Invoice 42");
    expect(found).toContain("walnut table");
    expect(found).toContain("local copy");
    const read = await runConnectorTool("mac_mail_read", { id: "1234" }, { macMail });
    expect(read).toContain("€1200");
    expect(read).toContain("invoice-42.pdf");
    const unread = await runConnectorTool("mac_mail_unread", {}, { macMail, background: true });
    expect(unread).toContain("Lunch");
    expect(unread).not.toContain("Re: Kiln");
  });

  it("falls back to Mail's scripting while there is no copy", async () => {
    setMacMailEnabled(true);
    const calls: string[] = [];
    const macMail = async (mode: string) => { calls.push(mode); return JSON.stringify({ total: 0, messages: [] }); };
    await runConnectorTool("mac_mail_search", { text: "walnut" }, { macMail });
    expect(calls).toEqual(["search"]);
  });

  it("frees the sync lock when the copy cannot be opened", async () => {
    buildIndex(FIXTURES).close();
    const directory = macMailArchiveDir();
    mkdirSync(join(directory, "archive.sqlite"), { recursive: true });
    await expect(syncMacMailArchive({ mailRoot })).rejects.toThrow();
    rmSync(join(directory, "archive.sqlite"), { recursive: true, force: true });
    const result = await syncMacMailArchive({ mailRoot });
    expect(result.busy).toBeUndefined();
    expect(result.added).toBeGreaterThan(0);
  });

  it("finishes a paced sync in a plain process, where nothing else keeps Node running", () => {
    buildIndex(FIXTURES).close();
    const module = join(dirname(fileURLToPath(import.meta.url)), "..", "mac-mail-archive.ts");
    const script = `const m = await import(${JSON.stringify(module)}); const r = await m.syncMacMailArchive({ mailRoot: ${JSON.stringify(mailRoot)}, batch: 1, pauseMs: 5 }); console.log(JSON.stringify({ added: r.added, complete: r.complete }));`;
    const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { env: { ...process.env, VITEST: "" }, encoding: "utf8" });
    expect(JSON.parse(out.trim().split("\n").at(-1)!)).toEqual({ added: 6, complete: true });
  });

  it("erases the copy on request", async () => {
    buildIndex(FIXTURES).close();
    await syncMacMailArchive({ mailRoot });
    expect(await forgetMacMailArchive()).toBe(true);
    expect(MacMailArchive.open()).toBeNull();
    expect(await forgetMacMailArchive()).toBe(false);
  });

  it("waits for a running sync before erasing, and a sync stops when told to", async () => {
    buildIndex(FIXTURES).close();
    const stopped = await syncMacMailArchive({ mailRoot, batch: 1, stop: () => true });
    expect(stopped.added).toBe(0);
    await syncMacMailArchive({ mailRoot });
    const directory = macMailArchiveDir();
    writeFileSync(join(directory, "sync.lock"), String(process.pid));
    await expect(forgetMacMailArchive(directory, 300)).rejects.toThrow(/still running/);
    expect(MacMailArchive.open()).not.toBeNull();
    rmSync(join(directory, "sync.lock"));
    expect(await forgetMacMailArchive(directory, 300)).toBe(true);
  });

  it("keeps chat tools away from the copy and from `flyd mail`", () => {
    const state = { untrusted: false, approvedAlways: new Set<string>() } as unknown as Parameters<typeof decideToolCall>[2];
    expect(decideToolCall("bash", { command: "sqlite3 ~/.flyd/connectors/mac-mail/archive.sqlite 'select body from messages'" }, state).kind).toBe("deny");
    expect(decideToolCall("read_file", { path: "/Users/someone/.flyd/connectors/mac-mail/archive.sqlite" }, state).kind).toBe("deny");
    expect(decideToolCall("bash", { command: "flyd mail on" }, state).kind).toBe("deny");
  });
});

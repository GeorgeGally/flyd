import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { connectorDir } from "./accounts.js";
import { MacMailArchive } from "./mac-mail-archive.js";

// The Mail app on George's Mac. Search and read use Flyd's private local copy of his mail
// (mac-mail-archive.ts) once it has been filled, and otherwise Mail's own scripting (JXA via
// osascript). Never touches credentials, never sends, deletes, moves or flags. A draft opens
// visibly in Mail, unsent. Off until he switches it on in Settings. What these tools read goes
// back to the one reply that asked for it.

export type MacMailRunner = (mode: string, params: Record<string, unknown>) => Promise<string>;
export interface MacMailDependencies {
  /** Runs the Mail script; tests pass a fake so osascript never runs. */
  macMail?: MacMailRunner;
  /** Opens the local copy of Mail; tests pass their own. Null when there is none. */
  macMailArchive?: () => MacMailArchive | null;
  /** Nobody asked for this run: never launch Mail, never open a draft. */
  background?: boolean;
}

export const MAC_MAIL_OFF = "Mac Mail access is off. George can switch it on in Flyd's Settings, under Mac Mail; nothing was read.";
export const MAC_MAIL_PERMISSION = "Mac Mail needs George's permission first: macOS hasn't let Flyd control Mail. In System Settings, open Privacy & Security, then Automation, find Flyd (or node, if that is what runs Flyd) and switch on Mail. Then ask again. Flyd never answers that prompt for him.";

function settingsPath(): string { return join(connectorDir(), "mac-mail.json"); }

/** Default off: only George's own switch in Settings turns it on. */
export function macMailEnabled(): boolean {
  try {
    if (!existsSync(settingsPath())) return false;
    return (JSON.parse(readFileSync(settingsPath(), "utf8")) as { enabled?: unknown }).enabled === true;
  } catch { return false; }
}

export function setMacMailEnabled(enabled: boolean): void {
  mkdirSync(connectorDir(), { recursive: true, mode: 0o700 });
  const temporary = `${settingsPath()}.${randomUUID()}.tmp`;
  writeFileSync(temporary, JSON.stringify({ enabled, changedAt: new Date().toISOString() }), { mode: 0o600, flag: "wx" });
  renameSync(temporary, settingsPath());
  chmodSync(settingsPath(), 0o600);
}

// Every value reaches the script as argv JSON, never spliced into source.
const SCRIPT = String.raw`
function run(argv) {
  var mode = argv[0], p = JSON.parse(argv[1] || "{}");
  var Mail = Application("Mail");
  if (p.noLaunch && !Mail.running()) return JSON.stringify({ notRunning: true });
  function iso(d) { try { return d ? d.toISOString() : null; } catch (e) { return null; } }
  function box() {
    if (p.account) return Mail.accounts.byName(p.account).mailboxes.byName(p.mailbox || "INBOX");
    if (p.mailbox) return Mail.mailboxes.byName(p.mailbox);
    return Mail.inbox;
  }
  function where(m) {
    try { var b = m.mailbox(); var a = null; try { a = b.account().name(); } catch (e) {} return { account: a, mailbox: b.name() }; }
    catch (e) { return { account: null, mailbox: null }; }
  }
  if (mode === "mailboxes") {
    return JSON.stringify({ accounts: Mail.accounts().map(function (a) {
      var names = a.mailboxes.name(), unread = a.mailboxes.unreadCount();
      return { account: a.name(), mailboxes: names.map(function (n, i) { return { name: n, unread: unread[i] }; }) };
    }) });
  }
  if (mode === "search") {
    var conds = [];
    if (p.from) conds.push({ sender: { _contains: p.from } });
    if (p.subject) conds.push({ subject: { _contains: p.subject } });
    if (p.text) conds.push({ _or: [{ subject: { _contains: p.text } }, { sender: { _contains: p.text } }] });
    if (p.unread) conds.push({ readStatus: false });
    if (p.since) conds.push({ dateReceived: { _greaterThan: new Date(p.since) } });
    if (p.before) conds.push({ dateReceived: { _lessThan: new Date(p.before) } });
    var all = box().messages;
    var ms = conds.length === 0 ? all : all.whose(conds.length === 1 ? conds[0] : { _and: conds });
    var dates = ms.dateReceived();
    var order = dates.map(function (d, i) { return i; }).sort(function (a, b) { return (dates[b] || 0) - (dates[a] || 0); });
    var picked = order.slice(0, p.limit || 10).map(function (i) {
      var m = ms[i], place = where(m);
      return { id: m.id(), account: place.account, mailbox: place.mailbox, from: m.sender(), subject: m.subject(), date: iso(m.dateReceived()), unread: !m.readStatus() };
    });
    return JSON.stringify({ total: dates.length, messages: picked });
  }
  if (mode === "read") {
    var found = box().messages.whose({ id: Number(p.id) });
    if (found.length === 0) return JSON.stringify({ notFound: true });
    var m = found[0], place = where(m);
    var addresses = function (list) { try { return list().map(function (r) { return r.address(); }); } catch (e) { return []; } };
    var attachments = [];
    try { attachments = m.mailAttachments.name(); } catch (e) {}
    return JSON.stringify({ id: m.id(), account: place.account, mailbox: place.mailbox, from: m.sender(), to: addresses(m.toRecipients), cc: addresses(m.ccRecipients),
      subject: m.subject(), date: iso(m.dateReceived()), unread: !m.readStatus(), body: m.content() || "", attachments: attachments });
  }
  if (mode === "draft") {
    var draft = Mail.OutgoingMessage({ subject: p.subject, content: p.body, visible: true });
    Mail.outgoingMessages.push(draft);
    p.to.forEach(function (address) { draft.toRecipients.push(Mail.Recipient({ address: address })); });
    (p.cc || []).forEach(function (address) { draft.ccRecipients.push(Mail.Recipient({ address: address })); });
    if (p.from) draft.sender = p.from;
    return JSON.stringify({ opened: true });
  }
  throw new Error("unknown mode");
}
`;

function defaultRunner(mode: string, params: Record<string, unknown>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("osascript", ["-l", "JavaScript", "-e", SCRIPT, mode, JSON.stringify(params)], { timeout: 60_000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => error ? reject(Object.assign(error, { stderr: String(stderr ?? "") })) : resolve(String(stdout).trim()));
  });
}

/** The plain words for a failed Mail call; never the raw osascript output, which could quote mail. */
export function macMailError(error: unknown): string {
  const text = `${String((error as { stderr?: unknown })?.stderr ?? "")} ${error instanceof Error ? error.message : ""}`;
  if (/-1743\b|Not authori[sz]ed to send Apple events/i.test(text)) return MAC_MAIL_PERMISSION;
  if ((error as { killed?: boolean })?.killed || /-1712\b|timed out/i.test(text)) return "Mac Mail took too long to answer. If macOS is showing a prompt asking whether Flyd may control Mail, George answers it himself; otherwise narrow the search and try again.";
  if (/-1728\b|Can.t get/i.test(text)) return "Mac Mail couldn't find that account, mailbox or message; list the mailboxes or search again.";
  return "Mac Mail couldn't answer; check that the Mail app opens normally on this Mac.";
}

class MacMailError extends Error {}

async function call(mode: string, params: Record<string, unknown>, deps: MacMailDependencies): Promise<Record<string, unknown>> {
  if (!macMailEnabled()) throw new MacMailError(MAC_MAIL_OFF);
  let out: string;
  try { out = await (deps.macMail ?? defaultRunner)(mode, { ...params, ...(deps.background ? { noLaunch: true } : {}) }); }
  catch (error) { throw new MacMailError(macMailError(error)); }
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(out) as Record<string, unknown>; } catch { throw new MacMailError("Mac Mail gave an answer Flyd couldn't read; nothing was changed."); }
  if (parsed.notRunning) throw new MacMailError("Mac Mail isn't open, and a background run doesn't open it. Ask again while you're at the Mac.");
  return parsed;
}

const text = (value: unknown, max = 200): string => String(value ?? "").trim().slice(0, max);
const date = (value: unknown, label: string): string | undefined => {
  const raw = text(value, 40);
  if (!raw) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) throw new MacMailError(`Mac Mail ${label} must be a date written YYYY-MM-DD`);
  return raw;
};
const limit = (value: unknown): number => Math.min(20, Math.max(1, Math.floor(Number(value) || 10)));
const place = (input: Record<string, unknown>) => ({
  ...(text(input.account) ? { account: text(input.account) } : {}),
  ...(text(input.mailbox) ? { mailbox: text(input.mailbox) } : {}),
});

const MAX_BODY = 20_000;

export async function macMailMailboxes(deps: MacMailDependencies = {}): Promise<unknown> {
  return call("mailboxes", {}, deps);
}

/** The local copy, when it holds mail and the switch is on; the caller closes it. */
function localCopy(deps: MacMailDependencies): MacMailArchive | null {
  if (!macMailEnabled()) throw new MacMailError(MAC_MAIL_OFF);
  let archive: MacMailArchive | null = null;
  try {
    archive = (deps.macMailArchive ?? (() => MacMailArchive.open()))();
    if (archive && archive.count() > 0) return archive;
  } catch { /* fall back to Mail itself */ }
  archive?.close();
  return null;
}

function copyNote(archive: MacMailArchive): string {
  const status = archive.status();
  const synced = status.lastSync ? ` Last brought up to date ${status.lastSync}.` : "";
  const filling = status.complete ? "" : ` The copy is still filling (${status.messages}${status.indexed ? ` of ${status.indexed}` : ""} messages so far, newest first), so older mail may not be found yet.`;
  return `Searched Flyd's local copy of every account and folder in Mail: subject, sender, recipients and message text.${synced}${filling} No match is not proof the email doesn't exist.`;
}

export async function macMailSearch(input: Record<string, unknown>, deps: MacMailDependencies = {}): Promise<unknown> {
  const archive = localCopy(deps);
  if (archive) {
    try {
      const found = archive.search({
        from: text(input.from) || undefined, subject: text(input.subject) || undefined, text: text(input.text) || undefined,
        unread: input.unread === true, since: date(input.since, "since"), before: date(input.before, "before"),
        account: text(input.account) || undefined, mailbox: text(input.mailbox) || undefined, limit: limit(input.limit),
      });
      return { ...found, searched: "every account and folder (local copy)", note: copyNote(archive) };
    } finally { archive.close(); }
  }
  const params = {
    ...place(input),
    ...(text(input.from) ? { from: text(input.from) } : {}),
    ...(text(input.subject) ? { subject: text(input.subject) } : {}),
    ...(text(input.text) ? { text: text(input.text) } : {}),
    ...(input.unread === true ? { unread: true } : {}),
    ...(date(input.since, "since") ? { since: date(input.since, "since") } : {}),
    ...(date(input.before, "before") ? { before: date(input.before, "before") } : {}),
    limit: limit(input.limit),
  };
  const found = await call("search", params, deps);
  return { ...found, searched: params.account ? `${params.account} / ${params.mailbox ?? "INBOX"}` : params.mailbox ?? "all inboxes",
    note: "Free text matches subject and sender only; Mail's scripting is too slow to search message bodies on a large mailbox. No match is not proof the email doesn't exist." };
}

export async function macMailUnread(input: Record<string, unknown>, deps: MacMailDependencies = {}): Promise<unknown> {
  const archive = localCopy(deps);
  if (archive) {
    try {
      const found = archive.search({ unread: true, account: text(input.account) || undefined, mailbox: text(input.mailbox) || "INBOX", limit: limit(input.limit) });
      return { ...found, searched: `${text(input.mailbox) || "inboxes"} (local copy)`, note: copyNote(archive) };
    } finally { archive.close(); }
  }
  return call("search", { ...place(input), unread: true, limit: limit(input.limit) }, deps);
}

export async function macMailRead(input: Record<string, unknown>, deps: MacMailDependencies = {}): Promise<unknown> {
  const id = text(input.id, 20);
  if (!/^\d+$/.test(id)) throw new MacMailError("Mac Mail read needs a message id from mac_mail_search or mac_mail_unread");
  const archive = localCopy(deps);
  if (archive) {
    try {
      const kept = archive.read(Number(id));
      if (kept && kept.bodyState === "ok") {
        const { bodyState: _state, body, ...rest } = kept;
        return { ...rest, body: body.slice(0, MAX_BODY), truncated: body.length > MAX_BODY, source: "Flyd's local copy of Mail; attachment names only" };
      }
    } finally { archive.close(); }
  }
  const found = await call("read", { ...place(input), id: Number(id) }, deps);
  if (found.notFound) throw new MacMailError("Mac Mail has no message with that id in that mailbox any more; search again.");
  const body = String(found.body ?? "");
  // Attachment names only: never opened, never saved.
  return { ...found, body: body.slice(0, MAX_BODY), truncated: body.length > MAX_BODY, attachments: Array.isArray(found.attachments) ? found.attachments.map(String) : [] };
}

function addresses(value: unknown, label: string): string[] {
  const list = (Array.isArray(value) ? value : String(value ?? "").split(/[,;]/)).map(item => String(item).trim()).filter(Boolean);
  if (list.length > 10) throw new MacMailError(`Mac Mail draft has too many ${label} recipients`);
  for (const address of list) {
    if (address.length > 254 || /[\r\n\x00<>\s]/.test(address) || !/^[^@]+@[^@]+\.[^@]+$/.test(address)) throw new MacMailError(`Mac Mail draft ${label} must be email addresses`);
  }
  return list;
}

/** Opens a new, unsent draft window in Mail. Never sends. */
export async function macMailDraft(input: Record<string, unknown>, deps: MacMailDependencies = {}): Promise<unknown> {
  if (deps.background) throw new MacMailError("Mac Mail drafts are only opened while George is asking for one.");
  const to = addresses(input.to, "To");
  if (!to.length) throw new MacMailError("Mac Mail draft needs a recipient");
  const cc = addresses(input.cc, "Cc");
  const subject = String(input.subject ?? "");
  if (subject.length > 500 || /[\r\n\x00]/.test(subject)) throw new MacMailError("Mac Mail draft subject must be one short line");
  const body = String(input.body ?? "");
  if (!body.trim()) throw new MacMailError("Mac Mail draft needs a body");
  if (Buffer.byteLength(body) > 100_000) throw new MacMailError("Mac Mail draft body exceeds 100 KB");
  const from = text(input.from, 254);
  if (from) addresses(from, "From");
  await call("draft", { to, cc, subject, body, ...(from ? { from } : {}) }, deps);
  return { status: "draft_open_not_sent", to, cc, subject, note: "The draft is open in Mail for George to check. Flyd cannot send it; he sends it himself from Mail." };
}

export { MacMailError };

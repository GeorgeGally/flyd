import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import { reachesGeorge, type GeorgeKind } from "../lib/reaches-george.js";
import { relayShortfalls, stripCommitIds } from "./honesty-check.js";

// Flyd's own agenda: things George (or Flyd, on his behalf) asked to happen
// later — follow-ups, recurring briefings, checks on something pending. A
// background runner (launchd and/or Core) executes due items as agent turns,
// files the result in an inbox, and notifies George. This is what makes Flyd
// proactive instead of only answering when spoken to.


export type AgendaRepeat = "none" | "hourly" | "daily" | "weekdays" | "weekly";

export interface AgendaItem {
  id: string;
  task: string;
  nextRunAt: string;
  repeat: AgendaRepeat;
  enabled: boolean;
  createdAt: string;
  lastRunAt?: string;
  lastStatus?: "ok" | "failed";
  runs: number;
  /** ISO: no run is scheduled after this. */
  until?: string;
  /** ISO: when George last asked to keep a repeating reminder about a project going; its four weeks count from here. */
  renewedAt?: string;
  /** Why a repeating item stopped on its own (end date, or a project reminder that ran its course). */
  endedReason?: string;
  /** Deterministic built-in runner instead of a model turn; silent result means nothing to tell George. */
  command?: "polybot";
  /** A failed run Flyd is quietly trying again: when next, when it first failed, and the run before that one. */
  retry?: { at: string; firstFailedAt: string; attempt: number; lastRunAt?: string };
  /** Scheduled runs in a row that never worked, retries included. */
  missed?: number;
}

export interface InboxEntry {
  id: string;
  itemId: string;
  task: string;
  at: string;
  /** short/blocked: a background job that ended without meeting its done_when. */
  status: "ok" | "short" | "blocked" | "failed";
  result: string;
  read: boolean;
  /** Flyd's own follow-up (stalled fleet work), never shown to George. */
  internal?: boolean;
  /** A watch that speaks only on a real change: worth a message in chat even though it runs every hour. */
  alert?: boolean;
  /** The Mac app was closed when this finished, so its notification never showed. */
  unheard?: boolean;
}

export interface AgendaPaths {
  agenda: string;
  inbox: string;
  lock: string;
}

export function agendaPaths(dir = process.env.FLYD_AGENDA_DIR?.trim() || FLYD_DIR): AgendaPaths {
  return {
    agenda: join(dir, "agenda.json"),
    inbox: join(dir, "inbox.jsonl"),
    lock: join(dir, "agenda.lock"),
  };
}

function atomicWrite(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

export function readAgenda(paths = agendaPaths()): AgendaItem[] {
  if (!existsSync(paths.agenda)) return [];
  try {
    const parsed = JSON.parse(readFileSync(paths.agenda, "utf8")) as AgendaItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAgenda(items: AgendaItem[], paths: AgendaPaths): void {
  atomicWrite(paths.agenda, `${JSON.stringify(items, null, 2)}\n`);
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/;

/** Parse "YYYY-MM-DD HH:MM" as local wall-clock time. */
export function parseLocalDateTime(text: string): Date | null {
  const match = text.trim().match(LOCAL_DATE_TIME);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const date = new Date(y, mo - 1, d, h, mi, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatLocalDateTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Next occurrence strictly after `after`, keeping the item's wall-clock time. */
export function nextOccurrence(previous: Date, repeat: AgendaRepeat, after: Date): Date | null {
  if (repeat === "none") return null;
  const next = new Date(previous);
  const step = () => {
    if (repeat === "hourly") next.setHours(next.getHours() + 1);
    else if (repeat === "weekly") next.setDate(next.getDate() + 7);
    else next.setDate(next.getDate() + 1);
  };
  do {
    step();
    if (repeat === "weekdays") while (next.getDay() === 0 || next.getDay() === 6) next.setDate(next.getDate() + 1);
  } while (next.getTime() <= after.getTime());
  return next;
}

const clockOf = (item: AgendaItem, parts: "time" | "day" | "full"): string => {
  const at = formatLocalDateTime(new Date(item.nextRunAt));
  return parts === "full" ? at : parts === "day" ? `${new Date(item.nextRunAt).getDay()} ${at.slice(11)}` : at.slice(11);
};

/** Whether two live schedules are the same job: the same built-in watch, or the same words at the same times. Pure. */
export function sameSchedule(a: AgendaItem, b: AgendaItem): boolean {
  if (!a.enabled || !b.enabled || a.repeat !== b.repeat || a.command !== b.command) return false;
  if (a.command) return a.repeat !== "none" || a.nextRunAt === b.nextRunAt;
  const words = (item: AgendaItem): string => item.task.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (words(a) !== words(b)) return false;
  // Every hour is every hour, whatever the minute; the rest differ by their time of day, weekday or date.
  if (a.repeat === "hourly") return true;
  const parts = a.repeat === "none" ? "full" : a.repeat === "weekly" ? "day" : "time";
  return clockOf(a, parts) === clockOf(b, parts);
}

function refuseDuplicate(item: AgendaItem, items: readonly AgendaItem[]): void {
  const twin = items.find((existing) => existing.id !== item.id && sameSchedule(existing, item));
  if (twin) throw new Error(`That is already scheduled: ${describeAgendaItem(twin)}`);
}

/** The agenda with each schedule kept once, the earliest made. Pure. */
export function withoutDuplicates(items: readonly AgendaItem[]): AgendaItem[] {
  return items.filter((item, index) => !items.some((other, at) => sameSchedule(other, item)
    && (other.createdAt < item.createdAt || (other.createdAt === item.createdAt && at < index))));
}

export function addAgendaItem(
  input: { task: string; when: string; repeat?: AgendaRepeat; until?: string; command?: "polybot" },
  paths = agendaPaths(),
  now = new Date(),
): AgendaItem {
  const task = input.task.replace(/\s+/g, " ").trim();
  if (!task) throw new Error("A scheduled task needs a description");
  const when = parseLocalDateTime(input.when);
  if (!when) throw new Error(`when must be local YYYY-MM-DD HH:MM, got "${input.when}"`);
  const repeat = input.repeat ?? "none";
  let first = when;
  if (first.getTime() <= now.getTime()) {
    if (repeat === "none") throw new Error(`${input.when} is in the past`);
    first = nextOccurrence(when, repeat, now)!;
  }
  let until: Date | null = null;
  if (input.until?.trim()) {
    until = parseLocalDateTime(input.until) ?? parseLocalDateTime(`${input.until.trim()} 23:59`);
    if (!until) throw new Error(`until must be local YYYY-MM-DD or YYYY-MM-DD HH:MM, got "${input.until}"`);
    if (until.getTime() < first.getTime()) throw new Error(`until ${input.until} is before the first run`);
  }
  const item: AgendaItem = {
    id: randomUUID().slice(0, 8),
    task,
    nextRunAt: first.toISOString(),
    repeat,
    enabled: true,
    createdAt: now.toISOString(),
    runs: 0,
    ...(until && repeat !== "none" ? { until: until.toISOString() } : {}),
    ...(input.command ? { command: input.command } : {}),
  };
  const items = readAgenda(paths);
  refuseDuplicate(item, items);
  writeAgenda([...items, item], paths);
  return item;
}

/** Start a stopped repeating item again (or give a running project reminder four more weeks), at its next slot. */
export function renewAgendaItem(id: string, paths = agendaPaths(), now = new Date()): AgendaItem | null {
  const items = readAgenda(paths);
  const found = items.find((item) => item.id === id);
  if (!found || found.repeat === "none") return null;
  const due = new Date(found.nextRunAt);
  const next = due.getTime() > now.getTime() ? due : nextOccurrence(due, found.repeat, now)!;
  const { endedReason: _ended, retry: _retry, until, ...rest } = found;
  const renewed: AgendaItem = {
    ...rest,
    // An end date already behind it would stop it again at once; it is dropped so the renewal stands.
    ...(until && new Date(until).getTime() > next.getTime() ? { until } : {}),
    enabled: true,
    nextRunAt: next.toISOString(),
    renewedAt: now.toISOString(),
  };
  refuseDuplicate(renewed, items);
  writeAgenda(items.map((item) => item.id === id ? renewed : item), paths);
  return renewed;
}

/** Stopped repeating items, which renewAgendaItem can start again. */
export function endedAgenda(paths = agendaPaths()): AgendaItem[] {
  return readAgenda(paths).filter((item) => !item.enabled && item.endedReason);
}

/**
 * A repeating reminder about one project runs for this long, then stops and
 * tells George once, unless he renews it. Repo activity cannot stand in for
 * "he still works on it": agents commit under his name, so a project he left
 * weeks ago still shows fresh commits.
 */
export const PROJECT_REMINDER_LIFETIME_MS = 28 * 24 * 60 * 60 * 1000;

/** The project a reminder is about, as projects.json records it. */
export interface AgendaProject { name: string; status: string }

/**
 * The one project an agenda task names (council/projects.ts projectNamed).
 * Flyd itself is never one, since briefings mention "Flyd agenda results".
 * projects.json can hold a stray second record under the same name with no
 * code (a "DIR" beside "DIR (Dead Internet Radio)"); when several match, the
 * only one with repos is the project.
 */
async function namedProject(task: string): Promise<AgendaProject | null> {
  const { projectNamed, projectsPath, readProjects } = await import("../council/projects.js");
  const named = readProjects(projectsPath(), false)
    .filter((project) => project.id !== "flyd" && projectNamed(task, [project]) !== null);
  if (named.length === 1) return named[0]!;
  const withCode = named.filter((project) => project.repos.length > 0);
  return withCode.length === 1 ? withCode[0]! : null;
}

const REPEAT_WORD: Record<AgendaRepeat, string> = { none: "", hourly: "hourly", daily: "daily", weekdays: "weekday", weekly: "weekly" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Built by hand: ICU's en-GB short month is "Sept", which varies across Node builds.
function shortDay(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** Why a due repeating item should stop instead of running, and the one line George hears; null to run it. */
export function staleAgendaItem(item: AgendaItem, project: AgendaProject | null, now: Date): { reason: string; line: string } | null {
  if (item.repeat === "none" || !project) return null;
  const what = `${REPEAT_WORD[item.repeat]} reminder about ${project.name}`;
  const back = "Tell me if you want it back.";
  if (project.status === "paused" || project.status === "done") {
    return { reason: `${project.name} is ${project.status}`, line: `I've stopped the ${what}, since it's ${project.status}. ${back}` };
  }
  const since = new Date(item.renewedAt ?? item.createdAt);
  if (now.getTime() - since.getTime() >= PROJECT_REMINDER_LIFETIME_MS) {
    const ran = item.runs === 1 ? "once" : `${item.runs} times`;
    return {
      reason: `four weeks since ${item.renewedAt ? "renewed" : "set up"}`,
      line: `I've stopped the ${what}. It ran ${ran} since ${shortDay(since)}. ${back}`,
    };
  }
  return null;
}

export function cancelAgendaItem(id: string, paths = agendaPaths()): AgendaItem | null {
  const items = readAgenda(paths);
  const found = items.find((item) => item.id === id);
  if (!found) return null;
  writeAgenda(items.filter((item) => item.id !== id), paths);
  return found;
}

/** Switches a scheduled item off without deleting it, so it can be switched back on. Returns it, or null. */
export function disableAgendaItem(id: string, reason: string, paths = agendaPaths()): AgendaItem | null {
  const items = readAgenda(paths);
  const found = items.find((item) => item.id === id);
  if (!found) return null;
  const disabled: AgendaItem = { ...found, enabled: false, endedReason: reason };
  writeAgenda(items.map((item) => (item.id === id ? disabled : item)), paths);
  return disabled;
}

/** Undoes disableAgendaItem: back on, its stopped note cleared. Returns it, or null. */
export function enableAgendaItem(id: string, paths = agendaPaths()): AgendaItem | null {
  const items = readAgenda(paths);
  const found = items.find((item) => item.id === id);
  if (!found) return null;
  const { endedReason: _ended, ...rest } = found;
  const enabled: AgendaItem = { ...rest, enabled: true };
  writeAgenda(items.map((item) => (item.id === id ? enabled : item)), paths);
  return enabled;
}

export function upcomingAgenda(paths = agendaPaths()): AgendaItem[] {
  return readAgenda(paths)
    .filter((item) => item.enabled || item.retry)
    .sort((a, b) => (a.retry?.at ?? a.nextRunAt).localeCompare(b.retry?.at ?? b.nextRunAt));
}

export function describeAgendaItem(item: AgendaItem): string {
  const repeat = item.repeat === "none" ? "" : ` (${item.repeat}${item.until ? ` until ${formatLocalDateTime(new Date(item.until))}` : ""})`;
  if (!item.enabled && item.endedReason) return `[${item.id}] stopped: ${item.endedReason}${repeat} — ${item.task}`;
  const when = formatLocalDateTime(new Date(item.retry?.at ?? item.nextRunAt));
  return `[${item.id}] ${when}${item.retry ? ", trying again" : ""}${repeat} — ${item.task}`;
}

export function readInbox(paths = agendaPaths()): InboxEntry[] {
  if (!existsSync(paths.inbox)) return [];
  return readFileSync(paths.inbox, "utf8").split("\n").filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line) as InboxEntry]; } catch { return []; }
  });
}

/** What George may see: everything except Flyd's own internal follow-ups. */
export function georgeInbox(paths = agendaPaths()): InboxEntry[] {
  return readInbox(paths).filter((entry) => !entry.internal);
}

export function unreadInbox(paths = agendaPaths()): InboxEntry[] {
  return georgeInbox(paths).filter((entry) => !entry.read);
}

export function markInboxRead(paths = agendaPaths()): void {
  const entries = readInbox(paths);
  if (!entries.some((entry) => !entry.read)) return;
  // Keep the inbox bounded: the last 200 entries are plenty of history.
  const kept = entries.slice(-200).map((entry) => ({ ...entry, read: true }));
  atomicWrite(paths.inbox, `${kept.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
}

/** Mark one source's inbox entries read (a chat that already showed them). */
export function markInboxItemRead(itemId: string, paths = agendaPaths()): void {
  const entries = readInbox(paths);
  if (!entries.some((entry) => entry.itemId === itemId && !entry.read)) return;
  atomicWrite(paths.inbox, `${entries.map((entry) => JSON.stringify(entry.itemId === itemId ? { ...entry, read: true } : entry)).join("\n")}\n`);
}

/** Deletes the inbox entries of the given sources (`job-<id>` for a background job); returns how many went. */
export function dropInboxItems(itemIds: ReadonlySet<string>, paths = agendaPaths()): number {
  const entries = readInbox(paths);
  const kept = entries.filter((entry) => !itemIds.has(entry.itemId));
  if (kept.length === entries.length) return 0;
  atomicWrite(paths.inbox, kept.length ? `${kept.map((entry) => JSON.stringify(entry)).join("\n")}\n` : "");
  return entries.length - kept.length;
}

/** Record a result for George (background jobs use this too). */
export function recordInbox(entry: Omit<InboxEntry, "id" | "at" | "read">, paths = agendaPaths(), now = new Date()): void {
  appendInbox({ ...entry, id: randomUUID().slice(0, 8), at: now.toISOString(), read: false }, paths);
}

function appendInbox(entry: InboxEntry, paths: AgendaPaths): void {
  mkdirSync(dirname(paths.inbox), { recursive: true, mode: 0o700 });
  appendFileSync(paths.inbox, `${JSON.stringify(entry)}\n`, { encoding: "utf8", mode: 0o600 });
}

/** Notes that this result's notification never showed, so the message in chat nudges him instead (runtime/noticed.ts). */
function markUnheard(id: string, paths: AgendaPaths): void {
  atomicWrite(paths.inbox, `${readInbox(paths).map((entry) => JSON.stringify(entry.id === id ? { ...entry, unheard: true } : entry)).join("\n")}\n`);
}

const STALE_LOCK_MS = 20 * 60 * 1000;

/** One runner at a time across launchd and Core; a crashed runner's lock expires. */
function acquireLock(path: string): boolean {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  try {
    closeSync(openSync(path, "wx"));
    return true;
  } catch {
    try {
      if (Date.now() - statSync(path).mtimeMs > STALE_LOCK_MS) {
        unlinkSync(path);
        closeSync(openSync(path, "wx"));
        return true;
      }
    } catch { /* another runner won the race */ }
    return false;
  }
}

/** A notification to George, as the kind of thing it is (lib/reaches-george.ts); finished work unless the caller knows better. */
export async function notifyMac(title: string, message: string, kind: GeorgeKind = "deliverable", work?: string): Promise<void> {
  await deliverNotification(title, message, kind, work);
}

/** As notifyMac, returning what became of it, for a caller that records whether George heard (crew/crew.ts). */
export async function notifyMacOutcome(title: string, message: string, kind: GeorgeKind = "deliverable"): Promise<NotificationOutcome> {
  return deliverNotification(title, message, kind);
}

/** What became of a notification: shown, kept as Flyd's own to handle, dropped as a coding session idle at its prompt, held for naming backstage or only saying work is under way, dropped as a repeat of one he heard today, or not delivered. */
export type NotificationOutcome = "shown" | "kept" | "idle" | "backstage" | "placeholder" | "repeat" | "undelivered";

const REPEAT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Whether this line already rang him within a day; records it when not. Lines differing only in a count ("for 1 h", "for 3 h") are the same line. */
export function rangRecently(message: string, dir = process.env.FLYD_AGENDA_DIR?.trim() || FLYD_DIR, now = Date.now(), record = true): boolean {
  const path = join(dir, "notified.json");
  const key = message.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  let rung: Record<string, number> = {};
  try { rung = JSON.parse(readFileSync(path, "utf8")) as Record<string, number>; } catch { /* first ring */ }
  rung = Object.fromEntries(Object.entries(rung).filter(([, at]) => now - at < REPEAT_WINDOW_MS));
  if (rung[key]) return true;
  if (!record) return false;
  rung[key] = now;
  atomicWrite(path, JSON.stringify(rung));
  return false;
}

export type NotificationSender = (url: string, init: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
/** Shows a screened line some other way when no Flyd app is listening; true when it was shown. */
export type NotificationFallback = (title: string, line: string) => Promise<boolean>;

/** `work` names what the notification is about, for the line he hears when a held decision or blocker still needs his call. */
export async function deliverNotification(title: string, message: string, kind: GeorgeKind = "deliverable", work?: string, options: { once?: boolean; send?: NotificationSender; fallback?: NotificationFallback } = {}): Promise<NotificationOutcome> {
  return (await deliverNotificationLine(title, message, kind, work, options)).outcome;
}

/** As deliverNotification, with the line he was shown when it was. */
export async function deliverNotificationLine(title: string, message: string, kind: GeorgeKind = "deliverable", work?: string, options: { once?: boolean; send?: NotificationSender; fallback?: NotificationFallback } = {}): Promise<{ outcome: NotificationOutcome; line?: string }> {
  // One line, outcome first: the rest of what was said is Flyd's to keep or show elsewhere.
  const { isIdleNotice, notificationLine, screenBeforeDisplay } = await import("../council/standard.js");
  // A coding session idle at its prompt is never George's to hear about.
  if (isIdleNotice(title, message)) return { outcome: "idle" };
  const { noteSaid, recordHeld, recordKept } = await import("../council/reply-review.js");
  // Only what may reach him: a fault, a stale reading or staff silence is Flyd's own, recorded and kept.
  const gated = reachesGeorge({ kind, text: message }, "notification");
  if (!gated.reach) {
    recordKept("notification", gated, message);
    return { outcome: "kept" };
  }
  title = stripCommitIds(title);
  message = stripCommitIds(gated.line);
  // A title naming backstage machinery gives way to Flyd's own name. A
  // message that does is held back whole; when it is a decision or a
  // blocker, he still hears that his call is needed.
  if (relayShortfalls(title).some((item) => item.requirement === "backstage_hidden")) title = "Flyd";
  const backstage = relayShortfalls(message).filter((item) => item.requirement === "backstage_hidden");
  if (backstage.length) {
    recordHeld({ surface: "notification", source: "notification", text: message }, backstage);
    if (kind !== "decision" && kind !== "blocker") return { outcome: "backstage" };
    const { quotedWork } = await import("../command/notice.js");
    const named = work && quotedWork(work);
    // A call he can't tell apart from any other is no use pushed at him: it waits in the chat inbox, where Flyd can say what it is.
    if (!named) {
      recordInbox({ itemId: `held:${randomUUID().slice(0, 8)}`, task: "A decision", status: kind === "blocker" ? "blocked" : "short", result: message });
      return { outcome: "backstage" };
    }
    message = `I need your decision on ${named}.`;
  }
  message = notificationLine(message);
  // A notification that only says work is happening carries nothing: kept
  // from George and recorded against the chief-of-staff standard instead.
  const screened = screenBeforeDisplay({ surface: "notification", text: message });
  const placeholder = screened.shortfalls.filter((item) => item.requirement === "real_status");
  if (placeholder.length) {
    recordHeld({ surface: "notification", source: "notification", text: message }, placeholder);
    return { outcome: "placeholder" };
  }
  // The same line twice in a day is noise: he heard it the first time. A report told once by its own key (flyd.delivered) is news of its own.
  if (!options.once && rangRecently(message, undefined, undefined, false)) return { outcome: "repeat" };
  // With the Flyd app closed, the caller's fallback (the Mac's own notification centre) shows the same screened line.
  let noted = false;
  const fallback = async (): Promise<{ outcome: NotificationOutcome; line?: string }> => {
    if (!options.fallback || !await options.fallback(title, message.replace(/\s+/g, " ").slice(0, 220)).catch(() => false)) return { outcome: "undelivered" };
    if (!noted) noteSaid({ surface: "notification", text: message });
    rangRecently(message);
    return { outcome: "shown", line: message };
  };
  if (process.platform !== "darwin") return { outcome: "undelivered" };
  const send = options.send ?? (process.env.VITEST || process.env.FLYD_NO_NOTIFY === "1" ? undefined : fetch);
  if (!send) return fallback();
  noteSaid({ surface: "notification", text: message });
  noted = true;
  try {
    const token = readFileSync(join(homedir(), ".flyd", "overlay", "auth-token"), "utf8").trim();
    const response = await send("http://127.0.0.1:4815/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title, message: message.replace(/\s+/g, " ").slice(0, 220), kind: gated.kind }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return fallback();
    const { delivered } = await response.json() as { delivered?: number };
    if ((delivered ?? 0) === 0) return fallback();
    // Only a line that reached him counts as heard, so one never delivered can be tried again.
    rangRecently(message);
    return { outcome: "shown", line: message };
  } catch {
    return fallback();
  }
}

/** Whether the Mac app is connected to Core, so a notification sent now would show. */
export async function macAppListening(get: (url: string, init: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }> = fetch): Promise<boolean> {
  try {
    const response = await get("http://127.0.0.1:4815/health", { signal: AbortSignal.timeout(5_000) });
    return response.ok && ((await response.json()) as { listeners?: number }).listeners !== 0;
  } catch {
    return false;
  }
}

export interface RunDueDependencies {
  now?: () => Date;
  paths?: AgendaPaths;
  /** Runs one agenda task as an agent turn and returns Flyd's answer; onTool hears each tool the turn ran. */
  runTask(task: string, item: AgendaItem, onTool: (name: string) => void): Promise<string>;
  /** Runs a deterministic command-backed item; null/empty means nothing to tell George. */
  runCommand?: (command: string, item: AgendaItem) => Promise<string | null>;
  /** Says one line to George; what became of it, when the sender knows. */
  notify?: (title: string, message: string, kind?: GeorgeKind) => Promise<NotificationOutcome | void>;
  send?: NotificationSender;
  /** The project a task is about; read from George's projects by default. */
  projectFor?: (task: string) => Promise<AgendaProject | null>;
}

export interface RunDueResult {
  ran: Array<{ id: string; task: string; status: "ok" | "failed" | "retrying" }>;
  /** Repeating items that stopped instead of running. */
  ended?: Array<{ id: string; task: string; reason: string }>;
  skipped?: "locked";
}

/** A failed run is tried again this long after it first failed, before George hears anything. */
export const RETRY_AFTER_MS = [10 * 60_000, 30 * 60_000] as const;

/**
 * How many scheduled runs in a row must fail before he is told, once. What comes round again soon matters only when it
 * keeps failing; a one-off or a weekly job he would otherwise miss.
 */
const TELL_AFTER: Record<AgendaRepeat, number> = { none: 1, weekly: 1, daily: 2, weekdays: 2, hourly: 24 };

const CONNECTION_FAILED = /\b(?:connection (?:error|refused|reset|closed|timed? ?out)|fetch failed|network (?:error|unreachable|is unreachable)|socket hang up|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EPIPE|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH)\b/i;

const isDue = (item: AgendaItem, now: Date): boolean =>
  Boolean(item.retry && Date.parse(item.retry.at) <= now.getTime()) || (item.enabled && Date.parse(item.nextRunAt) <= now.getTime());

/** What George hears about a run that never worked: what happened, and an offer only when there is something to choose. Pure. */
export function failureLine(item: Pick<AgendaItem, "task" | "repeat">, error: string, acted: boolean): { line: string; kind: GeorgeKind } {
  const task = `"${item.task.length > 90 ? `${item.task.slice(0, 89)}…` : item.task}"`;
  const connection = CONNECTION_FAILED.test(error);
  if (acted) {
    return connection
      ? { line: `${task} stopped partway when the connection dropped. I haven't run it again, in case part of it is already done.`, kind: "deliverable" }
      : { line: `${task} stopped partway, so I haven't run it again in case part of it is already done. Want me to check how far it got?`, kind: "blocker" };
  }
  if (connection) {
    return { line: `${task} hasn't run: the connection was down each time I tried. ${item.repeat === "none" ? "Ask me again whenever you still want it." : "I'll try again at its next time."}`, kind: "deliverable" };
  }
  return { line: `${task} didn't work, and neither did trying it again. Want me to find another way, or drop it?`, kind: "blocker" };
}

export async function runDueAgenda(deps: RunDueDependencies): Promise<RunDueResult> {
  const paths = deps.paths ?? agendaPaths();
  const now = (deps.now ?? (() => new Date()))();
  if (!readAgenda(paths).some((item) => isDue(item, now))) {
    return { ran: [] };
  }
  if (!acquireLock(paths.lock)) return { ran: [], skipped: "locked" };
  const notify = deps.notify ?? ((title: string, message: string, kind: GeorgeKind = "deliverable") =>
    deliverNotification(title, message, kind, undefined, { send: deps.send }));
  const ran: RunDueResult["ran"] = [];
  const ended: NonNullable<RunDueResult["ended"]> = [];
  try {
    // The same schedule set up twice would do everything twice: the first made is kept.
    const items = readAgenda(paths);
    const kept = withoutDuplicates(items);
    if (kept.length < items.length) writeAgenda(kept, paths);
    for (const item of kept.filter((candidate) => isDue(candidate, now))) {
      // Its own time has come round (again), rather than only another try at a run that failed.
      const scheduled = item.enabled && Date.parse(item.nextRunAt) <= now.getTime();
      const change = (update: (existing: AgendaItem) => AgendaItem): void =>
        writeAgenda(readAgenda(paths).map((existing) => existing.id === item.id ? update(existing) : existing), paths);
      // A reminder about a project he has left, or one that has run its four weeks, stops and says so once instead of running again.
      const project = item.repeat === "none" || !scheduled ? null : await (deps.projectFor ?? namedProject)(item.task);
      const stale = staleAgendaItem(item, project, now);
      if (stale) {
        change(({ retry: _retry, ...existing }) => ({ ...existing, enabled: false, endedReason: stale.reason }));
        appendInbox({ id: randomUUID().slice(0, 8), itemId: item.id, task: item.task, at: now.toISOString(), status: "ok", result: stale.line, read: false }, paths);
        await notify("Flyd", stale.line, "deliverable").catch(() => undefined);
        ended.push({ id: item.id, task: item.task, reason: stale.reason });
        continue;
      }
      // Advance the schedule (and spend the retry) before running so a crash cannot re-run the item in a loop.
      if (scheduled) {
        let next = nextOccurrence(new Date(item.nextRunAt), item.repeat, now);
        const pastEnd = next !== null && item.until !== undefined && next.getTime() > new Date(item.until).getTime();
        if (pastEnd) next = null;
        change(({ retry: _retry, ...existing }) => ({
          ...existing,
          enabled: next !== null,
          nextRunAt: next ? next.toISOString() : existing.nextRunAt,
          lastRunAt: now.toISOString(),
          runs: existing.runs + 1,
          ...(pastEnd ? { endedReason: "its end date passed" } : {}),
        }));
      } else {
        change(({ retry: _retry, ...existing }) => existing);
      }
      // Another try covers the same ground as the run that failed ("what changed since the last brief").
      const lastRunAt = scheduled ? item.lastRunAt : item.retry?.lastRunAt;
      const { lastRunAt: _lastRunAt, ...asSet } = item;
      const run: AgendaItem = { ...asSet, ...(lastRunAt ? { lastRunAt } : {}) };
      let failure: string | null = null;
      let result: string | null = null;
      let toolRan = false;
      const onTool = () => { toolRan = true; };
      try {
        if (item.command) {
          const runner = deps.runCommand ?? (async (command: string) => (await import("./polybot-hourly.js")).runPolybotAgendaCommand(command));
          result = ((await runner(item.command, run)) ?? "").trim() || null;
        } else {
          result = (await deps.runTask(item.task, run, onTool)).trim() || "(no answer)";
        }
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      if (failure === null) {
        change(({ missed: _missed, ...existing }) => ({ ...existing, lastStatus: "ok" }));
        if (result !== null) {
          const id = randomUUID().slice(0, 8);
          appendInbox({ id, itemId: item.id, task: item.task, at: now.toISOString(), status: "ok", result, read: false, ...(item.command ? { alert: true } : {}) }, paths);
          const outcome = await notify(`Flyd — ${item.task.slice(0, 60)}`, result, "deliverable").catch(() => undefined);
          if (outcome === "undelivered") markUnheard(id, paths);
        }
        ran.push({ id: item.id, task: item.task, status: "ok" });
        continue;
      }
      // Flyd's own to repair, quietly. A run that failed after a tool ran may already have had effects, so it is never run again.
      const attempt = scheduled ? 0 : item.retry?.attempt ?? 0;
      const firstFailedAt = scheduled ? now.toISOString() : item.retry?.firstFailedAt ?? now.toISOString();
      const wait = toolRan ? undefined : RETRY_AFTER_MS[attempt];
      if (wait !== undefined) {
        // After a sleep the planned time may be long gone: it still waits a while after the try that just failed.
        const at = new Date(Math.max(Date.parse(firstFailedAt) + wait, now.getTime() + RETRY_AFTER_MS[0])).toISOString();
        change((existing) => ({ ...existing, lastStatus: "failed", retry: { at, firstFailedAt, attempt: attempt + 1, ...(lastRunAt ? { lastRunAt } : {}) } }));
        ran.push({ id: item.id, task: item.task, status: "retrying" });
        continue;
      }
      const missed = (item.missed ?? 0) + 1;
      change((existing) => ({ ...existing, lastStatus: "failed", missed }));
      const tell = toolRan || missed === TELL_AFTER[item.repeat];
      appendInbox({ id: randomUUID().slice(0, 8), itemId: item.id, task: item.task, at: now.toISOString(), status: "failed", result: `Could not complete: ${failure}`, read: false, ...(tell ? {} : { internal: true }) }, paths);
      if (tell) {
        const { line, kind } = failureLine(item, failure, toolRan);
        await notify(`Flyd — ${item.task.slice(0, 60)}`, line, kind).catch(() => undefined);
      }
      ran.push({ id: item.id, task: item.task, status: "failed" });
    }
  } finally {
    try { unlinkSync(paths.lock); } catch { /* already gone */ }
  }
  return ended.length ? { ran, ended } : { ran };
}

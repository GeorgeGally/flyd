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
  writeAgenda([...readAgenda(paths), item], paths);
  return item;
}

/** Start a stopped repeating item again (or give a running project reminder four more weeks), at its next slot. */
export function renewAgendaItem(id: string, paths = agendaPaths(), now = new Date()): AgendaItem | null {
  const items = readAgenda(paths);
  const found = items.find((item) => item.id === id);
  if (!found || found.repeat === "none") return null;
  const due = new Date(found.nextRunAt);
  const next = due.getTime() > now.getTime() ? due : nextOccurrence(due, found.repeat, now)!;
  const { endedReason: _ended, until, ...rest } = found;
  const renewed: AgendaItem = {
    ...rest,
    // An end date already behind it would stop it again at once; it is dropped so the renewal stands.
    ...(until && new Date(until).getTime() > next.getTime() ? { until } : {}),
    enabled: true,
    nextRunAt: next.toISOString(),
    renewedAt: now.toISOString(),
  };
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

export function upcomingAgenda(paths = agendaPaths()): AgendaItem[] {
  return readAgenda(paths)
    .filter((item) => item.enabled)
    .sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));
}

export function describeAgendaItem(item: AgendaItem): string {
  const repeat = item.repeat === "none" ? "" : ` (${item.repeat}${item.until ? ` until ${formatLocalDateTime(new Date(item.until))}` : ""})`;
  if (!item.enabled && item.endedReason) return `[${item.id}] stopped: ${item.endedReason}${repeat} — ${item.task}`;
  const when = formatLocalDateTime(new Date(item.nextRunAt));
  return `[${item.id}] ${when}${repeat} — ${item.task}`;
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

/** `work` names what the notification is about, for the line he hears when a held decision or blocker still needs his call. */
export async function deliverNotification(title: string, message: string, kind: GeorgeKind = "deliverable", work?: string, options: { once?: boolean; send?: NotificationSender } = {}): Promise<NotificationOutcome> {
  return (await deliverNotificationLine(title, message, kind, work, options)).outcome;
}

/** As deliverNotification, with the line he was shown when it was. */
export async function deliverNotificationLine(title: string, message: string, kind: GeorgeKind = "deliverable", work?: string, options: { once?: boolean; send?: NotificationSender } = {}): Promise<{ outcome: NotificationOutcome; line?: string }> {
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
  if (process.platform !== "darwin") return { outcome: "undelivered" };
  const send = options.send ?? (process.env.VITEST || process.env.FLYD_NO_NOTIFY === "1" ? undefined : fetch);
  if (!send) return { outcome: "undelivered" };
  noteSaid({ surface: "notification", text: message });
  try {
    const token = readFileSync(join(homedir(), ".flyd", "overlay", "auth-token"), "utf8").trim();
    const response = await send("http://127.0.0.1:4815/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title, message: message.replace(/\s+/g, " ").slice(0, 220), kind: gated.kind }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return { outcome: "undelivered" };
    const { delivered } = await response.json() as { delivered?: number };
    if ((delivered ?? 0) === 0) return { outcome: "undelivered" };
    // Only a line that reached him counts as heard, so one never delivered can be tried again.
    rangRecently(message);
    return { outcome: "shown", line: message };
  } catch {
    return { outcome: "undelivered" };
  }
}

export interface RunDueDependencies {
  now?: () => Date;
  paths?: AgendaPaths;
  /** Runs one agenda task as an agent turn and returns Flyd's answer; onTool hears each tool the turn ran. */
  runTask(task: string, item: AgendaItem, onTool: (name: string) => void): Promise<string>;
  /** Runs a deterministic command-backed item; null/empty means nothing to tell George. */
  runCommand?: (command: string, item: AgendaItem) => Promise<string | null>;
  notify?: (title: string, message: string, kind?: GeorgeKind) => Promise<void>;
  send?: NotificationSender;
  /** The project a task is about; read from George's projects by default. */
  projectFor?: (task: string) => Promise<AgendaProject | null>;
}

export interface RunDueResult {
  ran: Array<{ id: string; task: string; status: "ok" | "failed" }>;
  /** Repeating items that stopped instead of running. */
  ended?: Array<{ id: string; task: string; reason: string }>;
  skipped?: "locked";
}

export async function runDueAgenda(deps: RunDueDependencies): Promise<RunDueResult> {
  const paths = deps.paths ?? agendaPaths();
  const now = (deps.now ?? (() => new Date()))();
  if (!readAgenda(paths).some((item) => item.enabled && new Date(item.nextRunAt).getTime() <= now.getTime())) {
    return { ran: [] };
  }
  if (!acquireLock(paths.lock)) return { ran: [], skipped: "locked" };
  const notify = deps.notify ?? (async (title: string, message: string, kind: GeorgeKind = "deliverable") => {
    await deliverNotification(title, message, kind, undefined, { send: deps.send });
  });
  const ran: RunDueResult["ran"] = [];
  const ended: NonNullable<RunDueResult["ended"]> = [];
  try {
    const due = readAgenda(paths).filter((item) => item.enabled && new Date(item.nextRunAt).getTime() <= now.getTime());
    for (const item of due) {
      // A reminder about a project he has left, or one that has run its four weeks, stops and says so once instead of running again.
      const project = item.repeat === "none" ? null : await (deps.projectFor ?? namedProject)(item.task);
      const stale = staleAgendaItem(item, project, now);
      if (stale) {
        writeAgenda(readAgenda(paths).map((existing) => existing.id !== item.id ? existing : { ...existing, enabled: false, endedReason: stale.reason }), paths);
        appendInbox({ id: randomUUID().slice(0, 8), itemId: item.id, task: item.task, at: now.toISOString(), status: "ok", result: stale.line, read: false }, paths);
        await notify("Flyd", stale.line, "deliverable").catch(() => undefined);
        ended.push({ id: item.id, task: item.task, reason: stale.reason });
        continue;
      }
      // Advance the schedule before running so a crash cannot re-run the item in a loop.
      let next = nextOccurrence(new Date(item.nextRunAt), item.repeat, now);
      const pastEnd = next !== null && item.until !== undefined && next.getTime() > new Date(item.until).getTime();
      if (pastEnd) next = null;
      writeAgenda(readAgenda(paths).map((existing) => existing.id !== item.id ? existing : {
        ...existing,
        enabled: next !== null,
        nextRunAt: next ? next.toISOString() : existing.nextRunAt,
        lastRunAt: now.toISOString(),
        runs: existing.runs + 1,
        ...(pastEnd ? { endedReason: "its end date passed" } : {}),
      }), paths);
      let status: "ok" | "failed" = "ok";
      let result: string | null;
      let toolRan = false;
      let retried = false;
      const onTool = () => { toolRan = true; };
      if (item.command) {
        try {
          const runner = deps.runCommand ?? (async (command: string) => (await import("./polybot-hourly.js")).runPolybotAgendaCommand(command));
          result = ((await runner(item.command, item)) ?? "").trim() || null;
        } catch (error) {
          status = "failed";
          result = `Could not complete: ${error instanceof Error ? error.message : String(error)}`;
        }
      } else {
        try {
          result = (await deps.runTask(item.task, item, onTool)).trim() || "(no answer)";
        } catch (first) {
          // Flyd's own to repair: a turn that failed before any tool ran is run again once. One that
          // failed after a tool ran may already have had effects, so it is never run twice; George decides.
          try {
            if (toolRan) throw first;
            retried = true;
            result = (await deps.runTask(item.task, item, onTool)).trim() || "(no answer)";
          } catch (error) {
            status = "failed";
            result = `Could not complete: ${error instanceof Error ? error.message : String(error)}`;
          }
        }
      }
      writeAgenda(readAgenda(paths).map((existing) => existing.id === item.id ? { ...existing, lastStatus: status } : existing), paths);
      if (result !== null) {
        appendInbox({ id: randomUUID().slice(0, 8), itemId: item.id, task: item.task, at: now.toISOString(), status, result, read: false }, paths);
        // A failure is his to hear about plainly: what failed, what was tried, and the one thing that clears it.
        const tried = retried ? "I ran it again and it failed" : "it stopped partway, so I didn't run it twice";
        await notify(
          `Flyd — ${item.task.slice(0, 60)}`,
          status === "failed" ? `"${item.task}" is blocked: ${tried}. Tell me whether to try another way or drop it.` : result,
          status === "failed" ? "blocker" : "deliverable",
        ).catch(() => undefined);
      }
      ran.push({ id: item.id, task: item.task, status });
    }
  } finally {
    try { unlinkSync(paths.lock); } catch { /* already gone */ }
  }
  return ended.length ? { ran, ended } : { ran };
}

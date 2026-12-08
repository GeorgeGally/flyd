/**
 * Care: the few dated things about people that are worth one quiet line in chat. Only what George
 * wrote down with a date qualifies: a commitment carrying one date, or a birthday in a note that
 * came from his own words or his profile. Silence, last contact and undated intentions never do.
 * Lines are read from memory each time they are drawn, so a corrected or withdrawn note is gone
 * from the next draw. Nothing is sent to anyone. The only thing kept is what he waved away.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ConversationMessage } from "../conversation-view/types.js";
import { readMemoryEntries } from "../council/memory-store.js";
import { FLYD_DIR } from "../lib/config.js";
import { assertNotRealFlydHome } from "../lib/test-home-guard.js";
import { readUserProfile } from "../lib/user-profile.js";
import { derivePeople, type PeopleView, type PersonView } from "./people.js";

/** How many days ahead a dated thing may be raised. */
const AHEAD_DAYS = 2;

export interface CareItem {
  /** The event itself: who and when, and for a promise which one. */
  key: string;
  kind: "promise" | "birthday";
  people: { id: string; name: string; aliases: string[] }[];
  due: string;
  /** His own words behind it. */
  texts: string[];
}

export interface CareState {
  importantOnly?: boolean;
  /** No `until` means he dropped it. */
  silenced: Record<string, { until?: string; due: string }>;
}

export interface CareOptions { now?: Date; view?: () => PeopleView; statePath?: string }

export const careStatePath = (): string => join(process.env.FLYD_DIR?.trim() || FLYD_DIR, "people-care.json");
const enabled = (): boolean => process.env.FLYD_PEOPLE !== "0" && process.env.FLYD_PROACTIVE_CARE !== "0";
const dayOf = (date: Date): string => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const addDays = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** Throws when the file is there but unreadable: reading it as empty would bring back dropped lines. */
export function readCareState(path = careStatePath()): CareState {
  let raw: string;
  try { raw = readFileSync(path, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { silenced: {} };
    throw error;
  }
  const parsed = JSON.parse(raw) as Partial<CareState>;
  return { silenced: parsed.silenced ?? {}, ...(parsed.importantOnly ? { importantOnly: true } : {}) };
}

function writeCareState(state: CareState, path: string): void {
  assertNotRealFlydHome(path);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(state, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";

const BIRTHDAY_SAID = "\\s*(?:is|falls|:)?\\s*(?:on\\s+)?(?:the\\s+)?([^.;]{0,24})";

function monthDay(said: string): { month: number; day: number } | null {
  const iso = /^\d{4}-(\d{2})-(\d{2})/.exec(said);
  const dayFirst = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}`).exec(said);
  const monthFirst = new RegExp(`^${MONTH}\\s+(\\d{1,2})(?!\\d)`).exec(said);
  const month = iso ? Number(iso[1]) - 1 : MONTHS.indexOf((dayFirst?.[2] ?? monthFirst?.[1] ?? "").slice(0, 3));
  const day = Number(iso?.[2] ?? dayFirst?.[1] ?? monthFirst?.[2]);
  return month >= 0 && day >= 1 && day <= 31 ? { month, day } : null;
}

const onDay = (window: Date[], said: { month: number; day: number } | null): Date | undefined =>
  said ? window.find((date) => date.getMonth() === said.month && date.getDate() === said.day) : undefined;

/** Yesterday, for what was put off on its day, through the days ahead. */
const careWindow = (now: Date): Date[] => Array.from({ length: AHEAD_DAYS + 2 }, (_, at) => addDays(now, at - 1));

/** Whether a line could put anything in the window, before everyone is read to find out whose it is. */
function mayQualify(text: string, window: Date[]): boolean {
  return window.some((date) => text.includes(dayOf(date)))
    || [...text.toLowerCase().matchAll(new RegExp(`\\b(?:birthday|born)\\b${BIRTHDAY_SAID}`, "g"))].some((match) => !!onDay(window, monthDay(match[1]!)));
}

const words = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Month and day of the birthday a note gives for this person, and nobody else's in the same note. */
function birthdayIn(text: string, person: PersonView): { month: number; day: number } | null {
  const lower = text.toLowerCase();
  for (const name of [person.name, ...person.aliases]) {
    const at = lower.indexOf(name.toLowerCase());
    if (at < 0) continue;
    const said = new RegExp(`^(?:['’]s\\s+birthday|\\s*[:,—–-]\\s*birthday|\\s+was born)\\b${BIRTHDAY_SAID}`).exec(lower.slice(at + name.length))?.[1];
    const found = said ? monthDay(said) : null;
    if (found) return found;
  }
  return null;
}

/** Every dated thing inside its window, waved away or not: one per event. */
export function careItems(view: PeopleView, now: Date): CareItem[] {
  const window = careWindow(now);
  const days = new Set(window.map(dayOf));
  const promises = new Map<string, { due: string; people: PersonView[] }>();
  for (const person of view.people) {
    for (const loop of person.openLoops) {
      if (loop.stale || !loop.due || !days.has(loop.due)) continue;
      const entry = promises.get(loop.text) ?? { due: loop.due, people: [] };
      entry.people.push(person);
      promises.set(loop.text, entry);
    }
  }
  const items = new Map<string, CareItem>();
  const add = (kind: CareItem["kind"], people: PersonView[], due: string, text: string): void => {
    const which = kind === "promise" ? words(text) : "";
    const key = createHash("sha256").update([kind, ...people.map((person) => person.id).sort(), due, which].join("|")).digest("hex").slice(0, 20);
    const item = items.get(key) ?? { key, kind, due, people: people.map(({ id, name, aliases }) => ({ id, name, aliases })), texts: [] };
    if (!item.texts.includes(text)) item.texts.push(text);
    items.set(key, item);
  };
  for (const [text, { due, people }] of promises) add("promise", people, due, text);
  for (const person of view.people) {
    for (const note of person.notes) {
      if (note.provenance !== "from your own words" && note.provenance !== "your profile") continue;
      const on = onDay(window, birthdayIn(note.text, person));
      if (on) add("birthday", [person], dayOf(on), note.text);
    }
  }
  return [...items.values()].sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
}

/** What may be said now: nothing he dropped or put off. A past day shows only if he put it off on or after that day. */
export function visibleCare(options: CareOptions = {}): CareItem[] {
  if (!enabled()) return [];
  const now = options.now ?? new Date();
  const state = readCareState(options.statePath);
  const items = careItems((options.view ?? (() => derivePeople({ now })))(), now);
  return items.filter((item) => {
    const quiet = state.silenced[item.key];
    if (quiet && (!quiet.until || Date.parse(quiet.until) > now.getTime())) return false;
    if (item.due < dayOf(now)) return !!quiet?.until && dayOf(new Date(quiet.until)) > item.due;
    return !state.importantOnly || item.due === dayOf(now);
  });
}

export type CareAction = "drop" | "later" | "important_only" | "all";

/** George's say over these lines. `later` is until tomorrow. */
export function settleCare(action: CareAction, match: string, options: CareOptions = {}): string {
  const now = options.now ?? new Date();
  const path = options.statePath ?? careStatePath();
  const state = readCareState(path);
  const today = dayOf(now);
  // Old entries are past their window and can never match again.
  const yesterday = dayOf(addDays(now, -1));
  for (const [key, quiet] of Object.entries(state.silenced)) if (quiet.due < yesterday) delete state.silenced[key];
  if (action === "important_only" || action === "all") {
    if (action === "all") delete state.importantOnly; else state.importantOnly = true;
    writeCareState(state, path);
    return action === "all" ? "Dated reminders about people are back to a couple of days ahead." : "From now on only what is due that day is raised.";
  }
  const wanted = words(match);
  const shown = visibleCare({ ...options, now, statePath: path });
  const matched = wanted
    ? shown.filter((item) => [item.kind, ...item.people.flatMap((one) => [one.name, ...one.aliases]), ...item.texts].some((field) => ` ${words(field)} `.includes(` ${wanted} `)))
    : shown;
  if (!matched.length) return "There is no reminder showing that matches.";
  if (matched.length > 1) return `More than one reminder matches, so nothing was changed. Ask him which one, then match on words only its note has: ${matched.flatMap((item) => item.texts).map(quoted).join(" ")}`;
  const item = matched[0]!;
  state.silenced[item.key] = { due: item.due, ...(action === "later" ? { until: addDays(now, 1).toISOString() } : {}) };
  writeCareState(state, path);
  if (action !== "later") return "Dropped. It will not be raised again.";
  return item.due < today ? "It is already overdue and will not be raised again." : "Put off until tomorrow.";
}

const when = (due: string, now: Date): string =>
  due === dayOf(addDays(now, -1)) ? "yesterday" : due === dayOf(now) ? "today" : due === dayOf(addDays(now, 1)) ? "tomorrow" : "on " + new Date(due + "T00:00:00").toLocaleDateString("en-GB", { weekday: "long" });
const quoted = (text: string): string => "“" + text.replace(/\s+/g, " ").trim().slice(0, 200) + "”";

/** One chat line per event, under the same id every time it is drawn. */
export function readCareChat(sessionId: string, options: CareOptions = {}): ConversationMessage[] {
  if (!/^(?:conversation|window:[A-Za-z0-9-]{8,64})$/.test(sessionId) || !enabled()) return [];
  const now = options.now ?? new Date();
  try {
    // Most draws have nothing near: look before reading everyone.
    const window = careWindow(now);
    if (!options.view && !readMemoryEntries().some((entry) => mayQualify(entry.text, window))
      && !mayQualify(readUserProfile(undefined, Infinity) ?? "", window)) return [];
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    return visibleCare({ ...options, now }).map((item) => {
      const names = item.people.map((one) => one.name).join(" and ");
      const overdue = item.due < dayOf(now);
      const head = item.kind === "birthday"
        ? `**${overdue ? "Overdue: " : ""}${names}’s birthday ${overdue ? "was" : "is"} ${when(item.due, now)}.**`
        : `**${overdue ? "Overdue, was due" : "Due"} ${when(item.due, now)}, with ${names}.**`;
      return {
        id: "people-care:" + item.key, role: "assistant" as const, timestamp: midnight,
        text: `${head}\n\nYour note: ${item.texts.map(quoted).join(" ")}`,
      };
    });
  } catch { return []; }
}

/** So "drop that" in chat can be understood: what is showing, and how to wave it away. Kept while only important is on, or he could not ask for the rest back. */
export function carePromptBlock(options: CareOptions = {}): string {
  if (!enabled()) return "";
  const lines = readCareChat("conversation", options);
  let importantOnly = false;
  try { importantOnly = !!readCareState(options.statePath).importantOnly; } catch { /* unreadable: nothing to settle */ }
  if (!lines.length && !importantOnly) return "";
  return ["\n<reminders>", "Dated reminders about people in George's chat. If he asks to drop or put off one, call remember with action reminder_drop or reminder_later and match set to the person's name, or to a word or phrase from that reminder's note when they have more than one; reminder_important_only or reminder_all change how many he gets. Do not bring them up yourself.",
    ...(importantOnly ? ["He asked to get only what is due that day; reminder_all undoes that."] : []),
    ...(lines.length ? lines.map((line) => line.text.replace(/\n+/g, " ")) : ["None is showing now."]), "</reminders>\n"].join("\n");
}

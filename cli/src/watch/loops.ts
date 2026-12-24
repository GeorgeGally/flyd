// Open loops: the one list Flyd keeps. Every fact attaches to a loop, one unsettled thing in George's world. A loop
// closes itself when the world settles it, is raised again only when there is something new to say, and is his to
// dismiss. State lives in ~/.flyd/watch/ (loops.json, cursors.json), private to him.

import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import { assertNotRealFlydHome } from "../lib/test-home-guard.js";
import { factRevision, type Fact, type SenseId, type Severity } from "./facts.js";

export type Surface = "window" | "mac" | "phone";

export interface Said {
  at: string;
  postId: string;
  /** Which rung of the ladder this was: 1 the first tell, 2 at +6 hours, 3 at +24 hours, then daily. */
  step: number;
  decision: "tell" | "ask" | "fixed";
  /** The surface that showed it, or null while it is still climbing. */
  confirmed: Surface | null;
}

export type LoopState = "open" | "noted" | "told" | "asked" | "snoozed" | "closed";

export interface Loop {
  id: string;
  /** One loop per fact key. */
  factKey: string;
  sense: SenseId;
  subject: string;
  /** Why it matters to him, from the look. */
  why?: string;
  openedAt: string;
  /** When the fact last changed in a way worth news. */
  changedAt: string;
  state: LoopState;
  tier: Severity;
  /** The latest fact read for it. */
  fact: Fact;
  revision: string;
  /** The revision he was last told about. */
  saidRevision?: string;
  said: Said[];
  /** Reads in a row its sense was readable and the fact was missing. */
  absent?: number;
  /** The next rung of the ladder, for a loop that stays open after he was told. */
  nextAt?: string;
  snoozedUntil?: string;
  closedAt?: string;
  closedBy?: "world" | "him" | "flyd" | "expired";
  /** Closed after he was told it was broken: one "it's fixed" line is owed. */
  owesFixed?: boolean;
}

export interface Cursor { at: string; value: unknown; status?: "ok" | "unknown"; reason?: string }

export interface WatchState {
  loops: Loop[];
  /** Per touchpoint, the local day it last ran: "08:00" → "2026-12-24". */
  touchpoints: Record<string, string>;
  /** Ids of agenda items the watch itself switched off, so switching the watch off can switch exactly those back on. */
  migrated: string[];
  /** When the watch last ran. */
  ranAt?: string;
}

const CLOSED_KEPT_MS = 7 * 86_400_000;
const ABSENT_CLOSES = 2;
const HOUR = 3_600_000;

export const watchDir = (): string => join(process.env.FLYD_DIR?.trim() || FLYD_DIR, "watch");
const loopsPath = (dir: string): string => join(dir, "loops.json");
const cursorsPath = (dir: string): string => join(dir, "cursors.json");

function readJson<T>(path: string, fresh: T): T {
  let raw: string;
  try { raw = readFileSync(path, "utf8"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return fresh; throw error; }
  return { ...fresh, ...(JSON.parse(raw) as Partial<T>) };
}

function writeJson(path: string, value: unknown): void {
  assertNotRealFlydHome(path);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const staging = `${path}.${process.pid}.tmp`;
  writeFileSync(staging, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(staging, path);
}

/** Throws when the file is there but unreadable: read as empty, every loop would be told again. */
export function readWatch(dir = watchDir()): WatchState {
  const state = readJson<WatchState>(loopsPath(dir), { loops: [], touchpoints: {}, migrated: [] });
  return { loops: Array.isArray(state.loops) ? state.loops : [], touchpoints: state.touchpoints ?? {}, migrated: state.migrated ?? [], ...(state.ranAt ? { ranAt: state.ranAt } : {}) };
}

export function writeWatch(state: WatchState, dir = watchDir()): void { writeJson(loopsPath(dir), state); }

/** Reads, changes and writes the loops in one step: the chat's "leave it" and the tick both write here. */
export function changeWatch(change: (state: WatchState) => WatchState, dir = watchDir()): WatchState {
  const next = change(readWatch(dir));
  writeWatch(next, dir);
  return next;
}

export function readCursors(dir = watchDir()): Record<string, Cursor> {
  try { return readJson<Record<string, Cursor>>(cursorsPath(dir), {}); } catch { return {}; }
}

/** Written only after the facts a cursor produced are folded into loops. */
export function writeCursors(cursors: Record<string, Cursor>, dir = watchDir()): void { writeJson(cursorsPath(dir), cursors); }

const loopId = (key: string, at: string): string => `lp-${createHash("sha256").update(`${key}|${at}`).digest("hex").slice(0, 12)}`;

export const isOpen = (loop: Loop): boolean => loop.state !== "closed";
export const wasTold = (loop: Loop): boolean => loop.said.some((said) => said.decision !== "fixed");

/**
 * Folds one round of readings into the loops. Pure. A fact opens or updates its loop; a `recovered` fact, or a fact
 * its readable sense no longer reports for two reads running, closes it. A loop its sense calls recovered after he was
 * told owes him one line that it is fixed. A sense that could not be read changes nothing it owns.
 */
export function foldFacts(loops: readonly Loop[], readings: ReadonlyArray<{ sense: SenseId; status: "ok" | "unknown"; facts: readonly Fact[]; keep?: readonly string[] }>, now: Date):
  { loops: Loop[]; changed: Loop[]; closed: Loop[] } {
  const at = now.toISOString();
  const next = loops.filter((loop) => isOpen(loop) || loop.closedBy === "him" || now.getTime() - Date.parse(loop.closedAt ?? at) < CLOSED_KEPT_MS).map((loop) => ({ ...loop }));
  const changed: Loop[] = [];
  const closed: Loop[] = [];
  const forgotten = new Set<Loop>();
  // Only a sense saying it is fixed owes him the line; a fact that simply went (a decision answered) closes quietly.
  const close = (loop: Loop, by: Loop["closedBy"], fixed = false): void => {
    loop.state = "closed"; loop.closedAt = at; loop.closedBy = by; delete loop.nextAt;
    if (fixed && wasTold(loop)) loop.owesFixed = true;
    closed.push(loop);
  };
  for (const reading of readings) {
    if (reading.status !== "ok") continue;
    // A kept key, or a kept prefix ending in ":", is something the sense could not see this time.
    const seen = new Set<string>(reading.keep ?? []);
    const prefixes = (reading.keep ?? []).filter((key) => key.endsWith(":"));
    for (const fact of reading.facts) {
      seen.add(fact.key);
      const loop = next.find((item) => item.factKey === fact.key && isOpen(item));
      const left = next.find((item) => item.factKey === fact.key && item.closedBy === "him" && !isOpen(item));
      if (fact.kind === "recovered") {
        if (left) forgotten.add(left);
        if (loop) { loop.fact = { ...loop.fact, title: fact.title, detail: fact.detail }; close(loop, "world", true); }
        continue;
      }
      const revision = factRevision(fact);
      if (!loop) {
        if (left?.revision === revision) { left.absent = 0; continue; }
        if (left) forgotten.add(left);
        const opened: Loop = { id: loopId(fact.key, at), factKey: fact.key, sense: reading.sense, subject: fact.subject, openedAt: at, changedAt: at,
          state: "open", tier: fact.severity, fact, revision, said: [], absent: 0 };
        next.push(opened);
        changed.push(opened);
        continue;
      }
      loop.fact = fact; loop.absent = 0; loop.subject = fact.subject;
      if (revision !== loop.revision) {
        loop.revision = revision; loop.changedAt = at; loop.tier = fact.severity;
        if (loop.state === "noted") loop.state = "open";
        changed.push(loop);
      }
    }
    for (const loop of next) {
      if (loop.sense !== reading.sense || (!isOpen(loop) && loop.closedBy !== "him") || seen.has(loop.factKey) || prefixes.some((prefix) => loop.factKey.startsWith(prefix))) continue;
      loop.absent = (loop.absent ?? 0) + 1;
      if (loop.absent >= ABSENT_CLOSES) { if (isOpen(loop)) close(loop, "world"); else forgotten.add(loop); }
    }
  }
  return { loops: next.filter((loop) => !forgotten.has(loop)), changed, closed };
}

/** The next rung for a tier-1 loop he has been told about: +6 hours, +24 hours, then daily at the morning touchpoint. Pure. */
export function nextRung(loop: Pick<Loop, "said">, now: Date, morning = "08:00"): string | undefined {
  const tells = loop.said.filter((said) => said.decision === "tell");
  const first = tells[0];
  if (!first) return undefined;
  const from = Date.parse(first.at);
  if (tells.length === 1) return new Date(from + 6 * HOUR).toISOString();
  if (tells.length === 2) return new Date(from + 24 * HOUR).toISOString();
  const [hours, minutes] = morning.split(":").map(Number) as [number, number];
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes);
  if (day.getTime() <= now.getTime()) day.setDate(day.getDate() + 1);
  return day.toISOString();
}

/** Loops whose next rung has come: still open, not snoozed, and told before. Pure. */
export function dueRungs(loops: readonly Loop[], now: Date): Loop[] {
  return loops.filter((loop) => isOpen(loop) && loop.nextAt && Date.parse(loop.nextAt) <= now.getTime()
    && !(loop.snoozedUntil && Date.parse(loop.snoozedUntil) > now.getTime()));
}

/** Loops worth putting in front of the look: changed and not yet said at this revision, or due a rung. Pure. */
export function worthLooking(loops: readonly Loop[], now: Date): Loop[] {
  const due = new Set(dueRungs(loops, now).map((loop) => loop.id));
  return loops.filter((loop) => isOpen(loop) && !(loop.snoozedUntil && Date.parse(loop.snoozedUntil) > now.getTime())
    && (due.has(loop.id) || (loop.saidRevision !== loop.revision && loop.state !== "noted" && !(loop.state === "asked" && loop.saidRevision))));
}

/** "Leave it", "I know", "not now": closes or snoozes the open loops whose subject his words name. Returns what changed. */
export function dismissLoops(words: string, how: "leave" | "snooze", dir = watchDir(), now = new Date()): Loop[] {
  const wanted = words.toLowerCase().split(/\W+/).filter((word) => word.length > 2);
  const touched: Loop[] = [];
  changeWatch((state) => ({
    ...state,
    loops: state.loops.map((loop) => {
      if (!isOpen(loop)) return loop;
      const name = `${loop.subject} ${loop.fact.title}`.toLowerCase();
      if (!wanted.length || !wanted.every((word) => name.includes(word))) return loop;
      const next: Loop = how === "leave"
        ? { ...loop, state: "closed", closedAt: now.toISOString(), closedBy: "him" }
        : { ...loop, state: "snoozed", snoozedUntil: new Date(now.getTime() + 24 * HOUR).toISOString() };
      if (how === "leave") delete next.nextAt;
      touched.push(next);
      return next;
    }),
  }), dir);
  return touched;
}

/** "What are you watching?": the open loops, most pressing first, as plain lines. */
export function describeLoops(state: WatchState, now = new Date()): string {
  const open = state.loops.filter(isOpen).sort((a, b) => a.tier - b.tier || a.openedAt.localeCompare(b.openedAt));
  if (!open.length) return "Nothing open: I'm watching the team, your repos' CI, the trading PC and your scheduled jobs, and all is settled.";
  return open.map((loop) => {
    const told = loop.said.length ? `told you ${loop.said.length === 1 ? "once" : `${loop.said.length} times`}` : loop.state === "noted" ? "watching, not worth a message yet" : "not raised yet";
    const snoozed = loop.snoozedUntil && Date.parse(loop.snoozedUntil) > now.getTime() ? ", snoozed" : "";
    return `- ${loop.fact.title} (${told}${snoozed})`;
  }).join("\n");
}

const STALE_LOCK_MS = 10 * 60_000;

/** One watch at a time across Core and launchd's runner; a crashed run's lock expires. */
export function claimWatch(dir = watchDir()): (() => void) | null {
  const path = join(dir, "run.lock");
  assertNotRealFlydHome(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const take = (): boolean => { try { closeSync(openSync(path, "wx")); return true; } catch { return false; } };
  if (!take()) {
    try { if (Date.now() - statSync(path).mtimeMs > STALE_LOCK_MS) unlinkSync(path); } catch { /* another run took it */ }
    if (!take()) return null;
  }
  return () => { try { unlinkSync(path); } catch { /* already gone */ } };
}

/** Chat erased up to then: loops drawn from his words then go, with the words sense's memory of them. Returns how many. */
export function purgeWordsBefore(erasedAt: string, dir = watchDir()): number {
  const cutoff = Date.parse(erasedAt);
  if (!Number.isFinite(cutoff)) return 0;
  let state: WatchState;
  try { state = readWatch(dir); } catch { return 0; }
  const kept = state.loops.filter((loop) => loop.sense !== "words" || Date.parse(loop.fact.since) > cutoff);
  const removed = state.loops.length - kept.length;
  if (removed) {
    writeWatch({ ...state, loops: kept }, dir);
    const cursors = readCursors(dir);
    if (cursors.words) { delete cursors.words; writeCursors(cursors, dir); }
  }
  return removed;
}

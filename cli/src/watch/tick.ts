// The watch job on the background tick. Reads every sense that is due (no model), folds the facts into loops, and
// only when something changed that could be said now does it make one model call (watch/look.ts). Something broken or
// losing money is told at once; the rest waits for the next of three check-ins a day (about 08:00, 13:00 and 18:30)
// and goes out as one message of at most three things, most important first. Quiet hours and daily caps hold.
// News matched to his projects is never judged by the model: it waits for a check-in and is said as its own line.
// FLYD_WATCH=0 switches it off and hands things due back to the speak-first job.

import type { GeorgeKind } from "../lib/reaches-george.js";
import { dayOf, MAX_PER_DAY, noticedPath, quietNow, readNoticed, watchOn } from "../runtime/noticed.js";
import { flat, type Sense, type SenseId, type SenseReading } from "./facts.js";
import { look, rankForLook, type LookDecision } from "./look.js";
import {
  claimWatch, dueRungs, foldFacts, isOpen, nextRung, readCursors, readWatch, watchDir, worthLooking, writeCursors, writeWatch,
  type Cursor, type Loop, type Surface, type WatchState,
} from "./loops.js";
import { say, type ReachDeps } from "./reach.js";

export const TOUCHPOINTS = ["08:00", "13:00", "18:30"] as const;
/** Messages about something that could not wait, per day, on their own cap. */
export const MAX_NOW_PER_DAY = 3;
/** Items in one check-in message. */
export const MAX_ITEMS = 3;
/** Decisions put in front of one look: the oldest. */
const DECISIONS_LOOKED = 2;
const DAY = 86_400_000;

export interface WatchDeps {
  now?: () => Date;
  dir?: string;
  noticedPath?: string;
  senses?: Sense[];
  /** The one model call; without one, tier-1 things are told from a template and the rest wait. */
  complete?: (prompt: string) => Promise<string>;
  reach?: ReachDeps;
  /** One-time switch-off of the old hourly trading check; off in tests that bring their own senses. */
  migrate?: boolean;
  /** Read and judge, but write nothing and say nothing: what it would say. */
  dryRun?: boolean;
  /** A preview asked for by hand looks past quiet hours. */
  ignoreQuiet?: boolean;
}

export interface WatchSummary {
  read: SenseId[];
  unknown: Array<{ sense: SenseId; reason: string }>;
  open: number;
  changed: number;
  closed: number;
  touchpoint: string | null;
  looked: "model" | "template" | null;
  decisions: LookDecision[];
  /** What was said (or, in a dry run, would be). */
  said: string | null;
  confirmed: string | null;
}

export async function defaultSenses(): Promise<Sense[]> {
  const [{ teamSense }, { codeSense }, { machinesSense }, { jobsSense }, { wordsSense }, { newsSense }, { deliverySense }] = await Promise.all([
    import("./senses/team.js"), import("./senses/code.js"), import("./senses/machines.js"), import("./senses/jobs.js"), import("./senses/words.js"),
    import("./senses/news.js"), import("./senses/delivery.js"),
  ]);
  return [teamSense(), codeSense(), machinesSense(), jobsSense(), wordsSense(), newsSense(), deliverySense()];
}

const minutesOf = (clock: string): number => { const [hours, minutes] = clock.split(":").map(Number) as [number, number]; return hours * 60 + minutes; };

/** The check-in due now, if one has passed today and not been held yet; earlier ones it overtook count as held. Pure. */
export function dueTouchpoint(state: Pick<WatchState, "touchpoints">, now: Date): { at: string | null; held: string[] } {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const today = dayOf(now);
  const passed = TOUCHPOINTS.filter((clock) => minutes >= minutesOf(clock));
  const latest = passed.at(-1);
  if (!latest || state.touchpoints[latest] === today) return { at: null, held: [] };
  return { at: latest, held: passed.filter((clock) => state.touchpoints[clock] !== today) };
}

/** News he would like, said as its own sourced line at a check-in, with no model. Pure. */
export function spottedDecision(loop: Loop): LookDecision {
  const line = typeof loop.fact.data?.line === "string" ? loop.fact.data.line : "";
  return line
    ? { loopId: loop.id, decision: "tell", tier: 2, why: "It fits what you're making.", message: line }
    : { loopId: loop.id, decision: "note", tier: loop.tier, why: loop.fact.title };
}

/** One message from what the look chose: told things first, then the one question, then what settled. Pure. */
export function compose(items: ReadonlyArray<{ loop: Loop; decision: LookDecision }>, fixed: readonly Loop[]): string {
  const lines = items.map(({ decision }) => decision.decision === "ask" && decision.pick && !decision.message!.includes(decision.pick)
    ? `${decision.message} My pick: ${decision.pick}` : decision.message!);
  const settled = fixed.map((loop) => `Sorted: ${flat(loop.fact.title)}`);
  return [...lines, ...settled].join("\n\n");
}

/** A chat "leave it" or "not now" that landed while the look was thinking wins over this run's copy of that loop. */
function merge(mine: WatchState, dir: string): WatchState {
  const theirs = new Map(readWatch(dir).loops.map((loop) => [loop.id, loop]));
  return {
    ...mine,
    loops: mine.loops.map((loop) => {
      const fresh = theirs.get(loop.id);
      if (!fresh) return loop;
      if (fresh.closedBy === "him" && isOpen(loop)) return fresh;
      if (fresh.snoozedUntil && fresh.snoozedUntil !== loop.snoozedUntil) return { ...loop, state: fresh.state, snoozedUntil: fresh.snoozedUntil };
      return loop;
    }),
  };
}

let running = false;

/** One watch. Returns what it saw and what it said; null when switched off or another run holds it. */
export async function runWatch(deps: WatchDeps = {}): Promise<WatchSummary | null> {
  if (running) return null;
  const dir = deps.dir ?? watchDir();
  if (!watchOn()) {
    if (deps.migrate ?? !deps.senses) await handBack(dir, deps.dryRun);
    return null;
  }
  const release = deps.dryRun ? () => {} : claimWatch(dir);
  if (!release) return null;
  running = true;
  try {
    const now = deps.now?.() ?? new Date();
    if (deps.migrate ?? !deps.senses) await takeOver(dir, deps.dryRun);
    const state = readWatch(dir);
    const cursors = readCursors(dir);
    const senses = deps.senses ?? await defaultSenses();
    const summary: WatchSummary = { read: [], unknown: [], open: 0, changed: 0, closed: 0, touchpoint: null, looked: null, decisions: [], said: null, confirmed: null };

    // 1. Every sense that is due; one that throws marks itself unknown and never stops the others.
    const readings: Array<SenseReading & { sense: SenseId }> = [];
    const nextCursors: Record<string, Cursor> = { ...cursors };
    for (const sense of senses) {
      const last = cursors[sense.id];
      if (last && now.getTime() - Date.parse(last.at) < sense.everyMs) continue;
      let reading: SenseReading;
      try { reading = await sense.read(last?.value, now); }
      catch (error) { reading = { status: "unknown", reason: error instanceof Error ? error.message : String(error), facts: [], cursor: last?.value }; }
      readings.push({ ...reading, sense: sense.id });
      summary.read.push(sense.id);
      if (reading.status !== "ok") summary.unknown.push({ sense: sense.id, reason: reading.reason ?? "unreadable" });
      nextCursors[sense.id] = { at: now.toISOString(), value: reading.status === "ok" ? reading.cursor : last?.value ?? null, status: reading.status, ...(reading.reason ? { reason: reading.reason } : {}) };
    }

    // 2. Fold into loops.
    const folded = foldFacts(state.loops, readings, now);
    let next: WatchState = { ...state, loops: folded.loops, ranAt: now.toISOString() };
    summary.changed = folded.changed.length;
    summary.closed = folded.closed.length;

    // 3. Only what could be said now reaches the look. Nothing changed, no rung due, no check-in: no model call.
    const noticed = readNoticed(deps.noticedPath ?? noticedPath());
    const quiet = !deps.ignoreQuiet && quietNow(noticed, now);
    const touch = quiet ? { at: null, held: [] } : dueTouchpoint(next, now);
    summary.touchpoint = touch.at;
    const today = noticed.posts.filter((post) => dayOf(new Date(post.at)) === dayOf(now));
    const allowance = { today: Math.max(0, MAX_PER_DAY - today.filter((post) => !post.now).length), now: Math.max(0, MAX_NOW_PER_DAY - today.filter((post) => post.now).length) };
    const stopped = noticed.stopped.includes("spotted");
    const rungs = new Set(dueRungs(next.loops, now).map((loop) => loop.id));
    const candidates = worthLooking(next.loops, now);
    const decisions = candidates.filter((loop) => loop.fact.kind === "waiting_on_him" && loop.tier < 3).sort((a, b) => a.fact.since.localeCompare(b.fact.since)).slice(0, DECISIONS_LOOKED);
    const urgent = candidates.filter((loop) => loop.tier === 1 && loop.fact.kind !== "waiting_on_him");
    const ordinary = Boolean(touch.at) && allowance.today > 0;
    // News never goes to the model and never interrupts: it waits for an ordinary check-in.
    const judged = (loop: Loop): boolean => loop.sense !== "news";
    const news = ordinary && !quiet && !stopped ? candidates.filter((loop) => !judged(loop)) : [];
    const looked = quiet || stopped ? []
      : ordinary ? rankForLook([...candidates.filter((loop) => loop.fact.kind !== "waiting_on_him" && judged(loop)), ...decisions])
      : allowance.now > 0 ? rankForLook(urgent.filter(judged)) : [];
    const fixed = ordinary && !stopped ? next.loops.filter((loop) => loop.owesFixed) : [];
    summary.open = next.loops.filter(isOpen).length;

    if (looked.length || fixed.length || news.length) {
      const recent = noticed.posts.slice(-10).map((post) => post.text);
      const judgedNow = looked.length
        ? await look({ loops: looked, rungs, now, touchpoint: touch.at, recent, allowance }, deps.complete)
        : { decisions: [], by: null };
      const result = { ...judgedNow, decisions: [...judgedNow.decisions, ...news.map(spottedDecision)] };
      summary.looked = result.by;
      summary.decisions = result.decisions;
      const byId = new Map(next.loops.map((loop) => [loop.id, loop]));
      // 4. What to say: most pressing first, within the caps; the rest stay candidates for next time.
      const chosen = result.decisions
        // Tier 3 is "on request": it is in the list when he asks, never pushed at him.
        .filter((item) => (item.decision === "tell" || item.decision === "ask") && item.tier < 3 && (ordinary || item.tier === 1))
        .map((decision) => ({ decision, loop: byId.get(decision.loopId)! }))
        .sort((a, b) => a.decision.tier - b.decision.tier || (a.decision.decision === "ask" ? 1 : 0) - (b.decision.decision === "ask" ? 1 : 0))
        .slice(0, MAX_ITEMS);
      const text = chosen.length || fixed.length ? compose(chosen, fixed) : "";
      const urgentPost = !ordinary;
      let postId = "", confirmed: Surface | null = null;
      if (text && !deps.dryRun) {
        const kind: GeorgeKind = chosen.some((item) => item.decision.decision === "ask") ? "decision" : "spotted";
        const why = chosen.map((item) => item.decision.why).filter(Boolean).slice(0, 3).join(" ") || "Something you would want to know settled.";
        const { post, confirmed: surface } = await say({
          key: `watch:${touch.at ?? "now"}:${chosen.map((item) => item.loop.id).concat(fixed.map((loop) => loop.id)).join(",")}`,
          kind: "spotted", text, why, ...(urgentPost ? { now: true as const } : {}),
        }, kind, now, { ...(deps.noticedPath ? { path: deps.noticedPath } : {}), ...deps.reach });
        postId = post.id;
        confirmed = surface;
      }
      summary.said = text || null;
      summary.confirmed = confirmed;
      // 5. Record what each loop now is.
      const at = now.toISOString();
      const saidIds = new Set(chosen.map((item) => item.loop.id));
      next = {
        ...next,
        loops: next.loops.map((loop) => {
          const decision = result.decisions.find((item) => item.loopId === loop.id);
          if (fixed.includes(loop) && text) {
            return { ...loop, owesFixed: false, said: [...loop.said, { at, postId, step: loop.said.length + 1, decision: "fixed" as const, confirmed }] };
          }
          if (!decision) return loop;
          if (saidIds.has(loop.id)) {
            const told: Loop = { ...loop, saidRevision: loop.revision, why: decision.why, tier: decision.tier,
              state: decision.decision === "ask" ? "asked" : "told",
              said: [...loop.said, { at, postId, step: loop.said.length + 1, decision: decision.decision as "tell" | "ask", confirmed }] };
            // Something still broken climbs the ladder; a question unanswered comes round again in a week.
            const nextAt = decision.decision === "ask" ? new Date(now.getTime() + 7 * DAY).toISOString() : told.tier === 1 ? nextRung(told, now, TOUCHPOINTS[0]) : undefined;
            if (nextAt) told.nextAt = nextAt; else delete told.nextAt;
            return told;
          }
          // Judged not worth a word: watched quietly until it changes. A waiting decision stays in line for the next check-in.
          // A note from the template is no judgement: it stays in line for a look the model can make.
          if ((decision.decision === "quiet" || decision.decision === "note") && loop.fact.kind !== "waiting_on_him" && result.by === "model") {
            const noted: Loop = { ...loop, state: "noted", saidRevision: loop.revision, why: decision.why };
            if (rungs.has(loop.id) && noted.tier === 1) {
              const rung = nextRung(noted, now, TOUCHPOINTS[0]);
              noted.nextAt = rung && Date.parse(rung) > now.getTime() ? rung : new Date(now.getTime() + 6 * 3_600_000).toISOString();
            }
            return noted;
          }
          return loop;
        }),
      };
    }
    if (touch.at) next = { ...next, touchpoints: { ...next.touchpoints, ...Object.fromEntries(touch.held.map((clock) => [clock, dayOf(now)])) } };
    if (!deps.dryRun) {
      writeWatch(merge(next, dir), dir);
      writeCursors(nextCursors, dir);
    }
    return summary;
  } finally {
    running = false;
    release();
  }
}

/** The old hourly trading check said its news once and then nothing: while the watch is on it takes that over, and records which items it switched off. */
async function takeOver(dir: string, dryRun?: boolean): Promise<void> {
  if (dryRun) return;
  const { readAgenda, disableAgendaItem } = await import("../runtime/agenda.js");
  const switched: string[] = [];
  for (const item of readAgenda().filter((candidate) => candidate.command === "polybot" && candidate.enabled)) {
    if (disableAgendaItem(item.id, "The watch now keeps an eye on the trading PC and says when it changes.")) switched.push(item.id);
  }
  if (!switched.length) return;
  const state = readWatch(dir);
  writeWatch({ ...state, migrated: [...new Set([...state.migrated, ...switched])] }, dir);
}

/** The watch is off: exactly the agenda items it switched off go back on, so the old check works again. Items he switched off himself are not recorded and stay off. */
async function handBack(dir: string, dryRun?: boolean): Promise<void> {
  if (dryRun) return;
  const state = readWatch(dir);
  if (!state.migrated.length) return;
  const { enableAgendaItem } = await import("../runtime/agenda.js");
  for (const id of state.migrated) enableAgendaItem(id);
  writeWatch({ ...state, migrated: [] }, dir);
}

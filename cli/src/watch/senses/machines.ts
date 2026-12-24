// Machines: the trading PC. The hourly check that existed said its bad news exactly once (on the third miss) and then
// nothing; here an outage is a fact whose `since` is the first miss, so its loop climbs the ladder until the PC answers.

import { BIG_LOSS, fetchPolybotSnapshotAsync, formatPolybotReport, readPolybotState, type PolybotSnapshot } from "../../runtime/polybot-hourly.js";
import type { Fact, Sense, SenseReading } from "../facts.js";

/** Checks in a row the PC may be unreachable before it is a fact: one miss is a blip. */
export const UNREACHABLE_CHECKS = 3;
const HOUR = 3_600_000;

export interface MachinesCursor {
  /** Checks in a row that could not reach the PC, and when the first of them was. */
  missed: number;
  firstMissAt?: string;
  /** When the trader was first seen down, while it stays down. */
  downSince?: string;
  /** The most the account has held since the last loss he was told about. */
  high?: number;
  lossSince?: string;
}

/** The first read starts from what the old hourly check counted, so the first tell says "73 checks", not "3". */
export function seedFromHourly(state = readPolybotState()): MachinesCursor {
  const missed = state.missed ?? 0;
  const last = Date.parse(state.lastAt ?? "");
  return {
    missed,
    ...(missed && Number.isFinite(last) ? { firstMissAt: new Date(last - (missed - 1) * HOUR).toISOString() } : {}),
    ...(state.high !== undefined ? { high: state.high } : {}),
  };
}

/** What one check means, given the last position. Pure. */
export function readTradingPc(previous: MachinesCursor, snapshot: PolybotSnapshot | null, now: Date): { facts: Fact[]; cursor: MachinesCursor; keep?: string[] } {
  const at = now.toISOString();
  const base = { sense: "machines" as const, evidenceRefs: ["ssh:pc-firstmate"] };
  if (!snapshot) {
    const missed = previous.missed + 1;
    const firstMissAt = previous.firstMissAt ?? at;
    const cursor: MachinesCursor = { ...previous, missed, firstMissAt };
    // Out of sight is not settled: what was known about the trader stays as it was.
    const keep = ["machine:trading-pc:trader", "machine:trading-pc:loss"];
    if (missed < UNREACHABLE_CHECKS) return { facts: [], cursor, keep: [...keep, "machine:trading-pc:unreachable"] };
    return {
      cursor, keep,
      facts: [{
        ...base, key: "machine:trading-pc:unreachable", kind: "broke", severity: 1, subject: "Trading PC", since: firstMissAt,
        title: "I can't reach the trading PC, so I can't tell whether the trader is running.",
        detail: `${missed} hourly checks in a row have not reached it (ssh, 10-second connect timeout).`,
        data: { missed },
      }],
    };
  }
  const facts: Fact[] = [];
  if (previous.missed >= UNREACHABLE_CHECKS) {
    facts.push({ ...base, key: "machine:trading-pc:unreachable", kind: "recovered", severity: 1, subject: "Trading PC", since: at,
      title: "The trading PC answers again.", detail: snapshot.traderRunning ? "The trader process is running." : "The trader process is not running.", data: {} });
  }
  const { down } = formatPolybotReport(snapshot, snapshot.now);
  const downSince = down ? previous.downSince ?? at : undefined;
  facts.push(down
    ? { ...base, key: "machine:trading-pc:trader", kind: "broke", severity: 1, subject: "Trading PC", since: downSince!,
      title: "The trader on the trading PC has stopped.",
      detail: snapshot.traderRunning ? "The process runs but its heartbeat is old." : "The trader process is not running.", data: { traderRunning: snapshot.traderRunning } }
    : { ...base, key: "machine:trading-pc:trader", kind: "recovered", severity: 1, subject: "Trading PC", since: at, title: "The trader is running.", detail: "", data: {} });
  const cash = snapshot.cashPoints.at(-1)?.[1];
  const held = cash === undefined ? undefined : cash + snapshot.openTied;
  let high = held === undefined ? previous.high : Math.max(previous.high ?? held, held);
  let lossSince = previous.lossSince;
  if (held !== undefined && high !== undefined && high > 0) {
    // A loss stays a fact until the account is back within half the threshold of its high.
    if (held <= high * (1 - BIG_LOSS)) lossSince ??= at;
    else if (held > high * (1 - BIG_LOSS / 2)) lossSince = undefined;
    if (lossSince) {
      facts.push({ ...base, key: "machine:trading-pc:loss", kind: "broke", severity: 1, subject: "Trading account", since: lossSince,
        title: "The trading account has lost a fifth or more of its high.",
        detail: `Down ${Math.round((1 - held / high) * 100)}%, from $${high.toFixed(2)} to $${held.toFixed(2)}, cash and open positions together.`, data: { high, held } });
    }
  }
  return {
    facts,
    cursor: { missed: 0, ...(downSince ? { downSince } : {}), ...(high !== undefined ? { high } : {}), ...(lossSince ? { lossSince } : {}) },
  };
}

export function machinesSense(deps: { fetch?: () => Promise<PolybotSnapshot>; seed?: () => MachinesCursor } = {}): Sense {
  return {
    id: "machines",
    everyMs: HOUR,
    async read(cursor, now): Promise<SenseReading> {
      const previous = cursor && typeof cursor === "object" ? cursor as MachinesCursor : (deps.seed ?? seedFromHourly)();
      const snapshot = await (deps.fetch ?? (() => fetchPolybotSnapshotAsync()))().catch(() => null);
      const { facts, cursor: next, keep } = readTradingPc(previous, snapshot, now);
      return { status: "ok", facts, cursor: next, ...(keep ? { keep } : {}) };
    },
  };
}

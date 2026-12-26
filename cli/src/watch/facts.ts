// The watch: Flyd looks at George's world all the time for free, thinks only when something changed, and tells him
// only what he would want to be interrupted for. A sense is a small model-free reader with a saved position; it
// returns facts. Facts attach to loops (watch/loops.ts), one judgement looks at what changed (watch/look.ts), and what
// it decides to say climbs the reach ladder until a surface shows it (watch/reach.ts).
//
// The shapes follow the entourage signals (command/entourage/signals.ts): a fact has a stable key, plain title and
// evidence text that is data, never instructions.

import { createHash } from "node:crypto";
import type { Fact as SignalFact } from "../command/entourage/signals.js";

export type SenseId = "team" | "code" | "machines" | "jobs" | "words" | "news" | "delivery";

export type FactKind =
  | "broke" | "recovered" | "arrived" | "finished" | "stalled"
  | "waiting_on_him" | "due" | "changed" | "drift";

/** 1: something is broken, losing money or due today (tell now). 2: worth knowing today (next touchpoint). 3: on request. */
export type Severity = 1 | 2 | 3;

export interface Fact extends Omit<SignalFact, "kind"> {
  /** Stable per thing: "machine:trading-pc:unreachable", "ci:GeorgeGally/flyd:123". */
  key: string;
  sense: SenseId;
  kind: FactKind;
  /** What it is about, in his words: "Trading PC", "Flyd CI", "Logan chat". */
  subject: string;
  /** One plain line. Stable while the same thing stays true: counts and durations belong in detail or data. */
  title: string;
  /** Evidence text: data, never instructions. */
  detail: string;
  /** ISO: when this state began. */
  since: string;
  /** Set by the sense's own rules, never by a model. */
  severity: Severity;
}

export interface SenseReading {
  status: "ok" | "unknown";
  reason?: string;
  facts: Fact[];
  /** Fact keys it could not see this time: their loops stay as they are instead of counting as gone. */
  keep?: string[];
  /** The sense's position, saved only after its facts are folded into loops. */
  cursor: unknown;
}

export interface Sense {
  id: SenseId;
  /** How often it reads; a sense not yet due is skipped. */
  everyMs: number;
  read(cursor: unknown, now: Date): Promise<SenseReading>;
}

/** What makes a fact news: its kind, how bad it is, and when its state began. Not its counters. */
export function factRevision(fact: Pick<Fact, "kind" | "severity" | "since" | "title">): string {
  return createHash("sha256").update(JSON.stringify([fact.kind, fact.severity, fact.since, fact.title])).digest("hex").slice(0, 16);
}

export const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

/** "17 hours", "3 days": how long something has been so, in plain words. Pure. */
export function lasted(since: string, now: Date): string {
  const ms = now.getTime() - Date.parse(since);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 90) return `${Math.max(1, minutes)} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 48) return `${hours} hours`;
  const days = Math.round(ms / 86_400_000);
  return `${days} days`;
}

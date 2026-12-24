// Team: the FirstMate snapshot Core already refreshes every minute (command/fleet-monitor.ts). Decisions waiting on
// George, and workers silent for days. It reads the snapshot only; it never writes to the team.

import { readStaffView, type StaffView } from "../../command/fleet-monitor.js";
import type { Fact, Sense, SenseReading, Severity } from "../facts.js";
import { flat } from "../facts.js";

/** A worker "working" with no word for this long has gone quiet. */
export const STALLED_MS = 48 * 3_600_000;
const DAY = 86_400_000;

/** How pressing a waiting decision is, by how long it has waited: from 3 days worth today, from 10 days worth now. Pure. */
export function decisionSeverity(ageDays: number | undefined): Severity {
  if (ageDays === undefined || ageDays < 3) return 3;
  return ageDays >= 10 ? 1 : 2;
}

/** The facts in one snapshot. Pure. */
export function teamFacts(view: StaffView, now: Date, firstSeen: Record<string, string> = {}): Fact[] {
  const facts: Fact[] = [];
  const snapshot = view.snapshot;
  // The same decision can be listed twice (held, and asked again): one fact, from the entry that knows its age.
  const byId = new Map<string, StaffView["snapshot"]["waitingOnHim"][number]>();
  for (const waiting of snapshot.waitingOnHim ?? []) {
    const seen = byId.get(waiting.id);
    if (!seen || (waiting.ageDays ?? -1) > (seen.ageDays ?? -1)) byId.set(waiting.id, waiting);
  }
  for (const waiting of byId.values()) {
    if (!waiting.id || !waiting.summary?.trim()) continue;
    const ageDays = typeof waiting.ageDays === "number" ? waiting.ageDays : undefined;
    facts.push({
      key: `team:decision:${waiting.id}`, sense: "team", kind: "waiting_on_him", severity: decisionSeverity(ageDays),
      subject: flat(waiting.summary).split(":")[0]!.slice(0, 60) || "A decision",
      // When it began, fixed the first time it is seen, so a day's rounding never reads as news.
      since: firstSeen[waiting.id] ?? new Date(now.getTime() - (ageDays ?? 0) * DAY).toISOString(),
      title: `Waiting on your decision: ${flat(waiting.summary).slice(0, 200)}`,
      detail: ageDays === undefined ? "Waiting on you; how long is not recorded." : `Waiting on you for ${ageDays} day${ageDays === 1 ? "" : "s"}.`,
      evidenceRefs: [`firstmate-decision:${waiting.id}`], data: { decisionId: waiting.id, ...(ageDays !== undefined ? { ageDays } : {}) },
    });
  }
  for (const worker of snapshot.workers ?? []) {
    const since = Date.parse(worker.since ?? "");
    if (worker.state !== "working" || !Number.isFinite(since) || now.getTime() - since < STALLED_MS) continue;
    const what = flat(worker.doing ?? worker.name ?? worker.id).slice(0, 140);
    facts.push({
      key: `team:stalled:${worker.id}:${worker.since}`, sense: "team", kind: "stalled", severity: 2, subject: what.slice(0, 60), since: worker.since!,
      title: `Team work has not moved in days: ${what}`,
      detail: `Shown as working, with no new word since ${worker.since!.slice(0, 10)}.`, evidenceRefs: [`firstmate-worker:${worker.id}`], data: { workerId: worker.id },
    });
  }
  return facts;
}

export function teamSense(deps: { view?: () => StaffView | null } = {}): Sense {
  return {
    id: "team",
    everyMs: 5 * 60_000,
    async read(cursor, now): Promise<SenseReading> {
      const view = (deps.view ?? (() => readStaffView({ now: now.getTime(), maxAgeMs: 30 * 60_000 })))();
      if (!view || !view.snapshot.available) return { status: "unknown", reason: view ? "The team is unavailable." : "No recent team snapshot.", facts: [], cursor: null };
      const previous = (cursor && typeof cursor === "object" ? (cursor as { since?: Record<string, string> }).since : undefined) ?? {};
      const facts = teamFacts(view, now, previous);
      const since = Object.fromEntries(facts.flatMap((fact) => fact.kind === "waiting_on_him" ? [[String(fact.data?.decisionId), fact.since]] : []));
      return { status: "ok", facts, cursor: { at: view.snapshot.at, since } };
    },
  };
}

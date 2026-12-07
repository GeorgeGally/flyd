import { readDomainRun } from "../store.js";
import type { Objective, PlannedRun, PlannedRunState, RunBrief } from "./types.js";
import { outcomeOf } from "./outcome.js";

// The objective's plan (v8 Phase 6): runs that wait on runs of the same objective, released by reconciliation. No
// graph engine and no new store: the plan lives on the objective and changes only through `mutateObjective`.

/** Why a plan's dependencies can't be run (unknown run, itself, or a cycle); null when they can. Pure. */
export function planProblem(runs: Pick<RunBrief, "key" | "after">[]): string | null {
  const keys = new Set(runs.map((run) => run.key));
  if (keys.size !== runs.length) return "the plan names a run twice";
  for (const run of runs) {
    for (const dep of run.after) {
      if (dep === run.key) return `run ${run.key} waits on itself`;
      if (!keys.has(dep)) return `run ${run.key} waits on a run the plan doesn't have (${dep})`;
    }
  }
  const after = new Map(runs.map((run) => [run.key, run.after]));
  const done = new Set<string>();
  const visiting = new Set<string>();
  const cyclic = (key: string): boolean => {
    if (done.has(key)) return false;
    if (visiting.has(key)) return true;
    visiting.add(key);
    const found = (after.get(key) ?? []).some(cyclic);
    visiting.delete(key);
    done.add(key);
    return found;
  };
  return runs.some((run) => cyclic(run.key)) ? "the plan's runs wait on each other in a loop" : null;
}

/** The run and every run downstream of it. Pure. */
export function downstreamOf(after: Record<string, string[]>, key: string): Set<string> {
  const found = new Set([key]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [run, deps] of Object.entries(after)) {
      if (!found.has(run) && deps.some((dep) => found.has(dep))) { found.add(run); grew = true; }
    }
  }
  return found;
}

/** The request id a planned run's attempt goes out under. */
export function planRequestId(objectiveId: string, run: Pick<PlannedRun, "key" | "attempt">): string {
  return run.attempt > 1 ? `${objectiveId}-${run.key}-${run.attempt}` : `${objectiveId}-${run.key}`;
}

/** The report a crew run ready for his /land is put to him under: one per objective and crew task. */
export function crewReadyReportId(objectiveId: string, ref: string): string {
  return `${objectiveId}:${ref}:ready`;
}

/** The objective's plan; one written before plans existed (one dispatched run) reads as that one run. */
export function planOf(objective: Objective): PlannedRun[] {
  if (objective.plan) return objective.plan;
  return objective.runs.map((ref, index) => ({
    key: `r${index + 1}`, team: objective.brief?.team ?? (ref.startsWith("job:") ? "life" : "coding"),
    outcome: objective.brief?.outcome ?? objective.words, doneWhen: objective.brief?.doneWhen ?? [],
    state: "dispatched", attempt: 1, ref, validFor: objective.briefRevision ?? 0,
  }));
}

/** The plan intake's brief makes: its runs, or one run for one-team work. Every run starts queued. */
const OWN_TASK = String.raw`\b(?:(?:live|cos|chief of staff(?:'s)?|flyd['’]s(?: own)?)\s+)+(?:task|objective)(?:\s+record)?`;
const OWN_RECORD = new RegExp(String.raw`\b(?:update|set|mark|close|rewrite)\b[^.;]{0,60}?${OWN_TASK}(?=\s+(?:with|to|as)\b|\s*(?:[,.;]|$))|${OWN_TASK}\s+(?:reflects|shows|records|is (?:updated|closed|marked))\b`, "i");

/**
 * Flyd's own task record is Flyd's to write (the tick does, as the work ends): no team is asked for it. Its sentences and
 * done points leave each step; a step with nothing else is not planned, and what waited on it waits on what it did.
 */
function withoutOwnRecord(runs: RunBrief[]): RunBrief[] {
  const gone = new Map<string, string[]>();
  const kept: RunBrief[] = [];
  for (const run of runs) {
    const after = [...new Set(run.after.flatMap((key) => gone.get(key) ?? [key]))];
    const outcome = run.outcome.split(/(?<=\.)\s+/).filter((sentence) => !OWN_RECORD.test(sentence)).join(" ");
    if (!outcome && runs.length > 1) { gone.set(run.key, after); continue; }
    const doneWhen = run.doneWhen.filter((point) => !OWN_RECORD.test(point));
    kept.push({ ...run, after, outcome: outcome || run.outcome, doneWhen: doneWhen.length ? doneWhen : run.doneWhen });
  }
  return kept.length ? kept : runs;
}

export function planFromBrief(objective: Pick<Objective, "brief" | "briefRevision">): { plan: PlannedRun[]; after: Record<string, string[]> } {
  const brief = objective.brief!;
  const runs: RunBrief[] = brief.runs?.length ? brief.runs : [{
    key: "r1", team: brief.team, outcome: brief.outcome, doneWhen: brief.doneWhen, ...(brief.project ? { project: brief.project } : {}),
    ...(brief.avoid?.length ? { avoid: brief.avoid } : {}), after: [],
  }];
  const planned = withoutOwnRecord(runs);
  return {
    plan: planned.map(({ after: _after, ...run }) => ({ ...run, state: "queued", attempt: 0, validFor: objective.briefRevision ?? 0 })),
    after: Object.fromEntries(planned.filter((run) => run.after.length).map((run) => [run.key, run.after])),
  };
}

/** States that hold one of the active slots. */
const ACTIVE = new Set<PlannedRunState>(["dispatching", "dispatched"]);

/** Holds an active slot; a run handed to the compatibility crew runs on the crew's own capacity, so it holds none. */
export function isActive(run: PlannedRun): boolean {
  return ACTIVE.has(run.state) && !run.ref?.startsWith("crew:");
}

/** Runs no longer part of the work. */
export function isGone(run: PlannedRun): boolean {
  return run.state === "dropped" || run.state === "cancelled";
}

/** Runs active at once across all objectives (v8: a FirstMate run counts as one), `FLYD_COS_MAX_ACTIVE`, default 3. */
export function maxActive(): number {
  const set = Number.parseInt(process.env.FLYD_COS_MAX_ACTIVE ?? "", 10);
  return Number.isFinite(set) && set >= 1 ? set : 3;
}

/** A completed run whose result holds for what he asks now. */
export function isValid(run: PlannedRun, objective: Pick<Objective, "briefRevision">): boolean {
  return run.state === "completed" && run.validFor === (objective.briefRevision ?? 0);
}

/** Queued runs whose every dependency is completed and valid now, in plan order. Pure. */
export function releasable(objective: Objective): PlannedRun[] {
  const plan = planOf(objective);
  const byKey = new Map(plan.map((run) => [run.key, run]));
  return plan.filter((run) => run.state === "queued"
    && (objective.after?.[run.key] ?? []).every((dep) => { const found = byKey.get(dep); return Boolean(found && isValid(found, objective)); }));
}

/** The runs nothing else waits on: the work's final results. */
export function sinks(objective: Objective): PlannedRun[] {
  const waitedOn = new Set(Object.values(objective.after ?? {}).flat());
  return planOf(objective).filter((run) => !isGone(run) && !waitedOn.has(run.key));
}

/** Whether the objective follows this domain run (so its report is the objective's): dispatched, or being dispatched now. */
export function followsRun(objective: Objective, runId: string): boolean {
  return objective.runs.includes(runId) || planOf(objective).some((run) => run.state === "dispatching" && planRequestId(objective.id, run) === runId);
}

/** A run put back in the queue for another attempt, its last result kept as prior work. */
export function requeue(run: PlannedRun, extra: Partial<PlannedRun> = {}): Partial<PlannedRun> {
  return { state: "queued", ref: undefined, sent: undefined, reviewed: undefined, dispatching: undefined, reconciled: undefined, reportedTwice: undefined, unknownAt: undefined, prior: run.ref ? [...new Set([...(run.prior ?? []), run.ref])] : run.prior, ...extra };
}

/** Whether one of its dispatched team runs is still waiting on his decision. */
export function awaitsDecision(objective: Objective): boolean {
  return planOf(objective).some((run) => run.state === "dispatched" && Boolean(run.ref) && !run.ref!.includes(":") && readDomainRun(run.ref!)?.status === "needs_decision");
}

/** Back at work after his answer, unless one of its runs still waits on his decision. */
export function backTo(objective: Objective): Objective["status"] {
  return awaitsDecision(objective) ? "needs_george" : "working";
}

/** The longest chain of unfinished runs, in dependency order: what the objective is actually waiting on. Pure. */
export function criticalPath(objective: Objective): string[] {
  const plan = planOf(objective).filter((run) => !isGone(run) && !isValid(run, objective));
  const open = new Set(plan.map((run) => run.key));
  const after = objective.after ?? {};
  const memo = new Map<string, string[]>();
  const visiting = new Set<string>();
  const chain = (key: string): string[] => {
    const known = memo.get(key);
    if (known) return known;
    if (visiting.has(key)) return [key];
    visiting.add(key);
    let best: string[] = [];
    for (const dep of after[key] ?? []) {
      if (!open.has(dep)) continue;
      const up = chain(dep);
      if (up.length > best.length) best = up;
    }
    visiting.delete(key);
    const result = [...best, key];
    memo.set(key, result);
    return result;
  };
  let longest: string[] = [];
  for (const run of plan) {
    const found = chain(run.key);
    if (found.length > longest.length) longest = found;
  }
  return longest;
}

/** How far a run's claim is backed: claimed (the team says done) < evidenced (it left proof) < reviewed < verified. */
export type Proof = "claimed" | "evidenced" | "reviewed" | "verified";

/** The strongest proof behind a run's result, or undefined while nothing has been claimed. Pure. */
export function proofOf(run: PlannedRun,
  objective: Pick<Objective, "status" | "briefRevision"> & Partial<Pick<Objective, "finalOutcome" | "reportIds" | "verificationRetry" | "parked" | "takenAsIs">>,
  hasEvidence: boolean, teamSaysDone: boolean): Proof | undefined {
  if (isGone(run) || run.state === "failed" || run.state === "unknown") return undefined;
  const settled = run.state === "completed";
  if (settled && run.validFor === (objective.briefRevision ?? 0) &&
      outcomeOf({ ...objective, reportIds: objective.reportIds ?? [] }) === "verified") return "verified";
  if (run.reviewed) return "reviewed";
  if (!settled && !teamSaysDone) return undefined;
  return hasEvidence ? "evidenced" : "claimed";
}

import { createHash } from "node:crypto";
import type { DomainRun, DomainId } from "../command/types.js";
import type { Objective, PlannedRun } from "../command/cos/types.js";

/**
 * Where a piece of delegated work stands, in the words of the orchestration itself:
 * waiting (not yet sent), delegated (sent to a team, not yet picked up), accepted, working,
 * review (done, not yet verified), blocked (needs George), done (verified), failed.
 * `stale`, `unknown` and `cancelled` say the record cannot be trusted or the work was dropped.
 */
export type OrgState = "queued" | "delegated" | "accepted" | "working" | "review" | "blocked" | "stale" | "done" | "failed" | "unknown" | "cancelled";
export interface OrgNode {
  id: string;
  label: string;
  state: OrgState;
  parent: string;
  /** On a team and its runs: which team, so the picture can seat the run beside it. */
  team?: DomainId;
  objectiveId?: string;
  project?: string;
  updatedAt?: string;
  evidenceUrl?: string;
  blocker?: string;
  /** On a blocked goal: the question it waits on George for, and where his answer goes. */
  decision?: { question: string; options: string[]; reportId: string };
}
export interface Organisation { nodes: OrgNode[] }

const TEAMS = ["coding", "creative", "knowledge", "life"] as const satisfies readonly DomainId[];
const NAMES: Record<DomainId, string> = { coding: "FirstMate", creative: "Design Mate", knowledge: "Librarian", life: "Life" };
const MAX_RUNS = 16;
const MAX_OBJECTIVES = 16;
const TERMINAL_KEEP_MS = 24 * 60 * 60_000;
const STALE_AFTER_MS = 24 * 60 * 60_000;
/** Work handed straight to a team (no goal above it) still shows while it is live, or finished within a day. */
const DIRECT_ACTIVE_KEEP_MS = 3 * 24 * 60 * 60_000;
const STATE_PRIORITY: OrgState[] = ["blocked", "failed", "unknown", "stale", "review", "working", "accepted", "delegated", "queued", "done"];

function stateOf(run: PlannedRun, objective: Objective, domain: DomainRun | undefined, now: number): OrgState {
  if (objective.status === "cancelled" || run.state === "dropped" || run.state === "cancelled" || domain?.status === "cancelled") return "cancelled";
  if (run.state === "failed" || domain?.status === "failed") return "failed";
  if (run.state === "unknown") return "unknown";
  if (domain?.status === "needs_decision") return "blocked";
  if (run.state === "queued") return "queued";
  if (domain?.status === "queued") return "delegated";
  if (run.state === "completed") {
    return objective.status === "done" && run.validFor === (objective.briefRevision ?? 0) ? "done" : "review";
  }
  if (domain?.status === "completed" || domain?.status === "incomplete") return "review";
  if (run.state !== "dispatched" || !domain) return "unknown";
  if (domain.status === "accepted" || domain.status === "working") {
    const updatedAt = Date.parse(domain.updatedAt);
    if (!Number.isFinite(updatedAt)) return "unknown";
    if (now - updatedAt > STALE_AFTER_MS) return "stale";
    return domain.status === "accepted" ? "accepted" : "working";
  }
  return "unknown";
}

function safeLabel(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>"'\\\[\]{}|#&;]/g, "").replace(/\s+/g, " ").trim().slice(0, 68);
}

/** A goal with no project is named by the first thing it set out to do. */
function firstOutcome(objective: Objective): string {
  return safeLabel(objective.plan?.find((run) => run.outcome)?.outcome ?? "");
}

function runId(objectiveId: string, key: string): string {
  return "run_" + token(objectiveId + ":" + key);
}

function token(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 20);
}

function resultUrl(run: DomainRun | undefined): string | undefined {
  for (const candidate of [...(run?.result?.artifacts ?? []), ...(run?.result?.evidence ?? [])]) {
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" && !url.username && !url.password) return url.href;
    } catch {}
  }
  return undefined;
}

function detailFor(state: OrgState): string | undefined {
  if (state === "blocked") return "Waiting for your decision.";
  if (state === "stale") return "There has been no recent update.";
  if (state === "unknown") return "The current state is unconfirmed.";
  if (state === "review") return "The result has not been verified yet.";
  if (state === "failed") return "This run did not finish.";
  if (state === "cancelled") return "This run was cancelled.";
  return undefined;
}

function aggregate(states: readonly OrgState[]): OrgState {
  return STATE_PRIORITY.find((state) => states.includes(state)) ?? (states.includes("cancelled") ? "cancelled" : "done");
}

function isRecentTerminal(objective: Objective, now: number): boolean {
  const updatedAt = Date.parse(objective.updatedAt);
  return Number.isFinite(updatedAt) && now - updatedAt <= TERMINAL_KEEP_MS;
}

/**
 * The live organisation: Flyd, each current goal, the teams on it and their runs,
 * with every node in the state the orchestration records say it is in. Pure; no model call.
 * Nothing active (and nothing finished in the last day) is an empty graph.
 */
export function organisationGraph(
  objectives: readonly Objective[],
  domainRuns: readonly DomainRun[] = [],
  now = Date.now(),
): Organisation {
  const runsById = new Map(domainRuns.map((run) => [run.id, run]));
  const branches: Array<{ objective: OrgNode; teams: Array<{ team: OrgNode; runs: OrgNode[] }> }> = [];
  const recent = [...objectives]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, MAX_OBJECTIVES);
  let count = 0;
  for (const objective of recent) {
    const terminal = objective.status === "done" || objective.status === "cancelled";
    if (terminal && !isRecentTerminal(objective, now)) continue;
    if (count >= MAX_RUNS && objective.status === "working" && objective.plan?.length) continue;
    const objectiveToken = token(objective.id);
    const project = safeLabel(objective.project?.name ?? "");
    const teams = new Map<DomainId, OrgNode[]>();
    for (const run of objective.plan ?? []) {
      if (count >= MAX_RUNS || !TEAMS.includes(run.team)) continue;
      const domain = run.ref ? runsById.get(run.ref) : undefined;
      const state = stateOf(run, objective, domain, now);
      if (state === "done" || state === "cancelled") {
        if (!isRecentTerminal(objective, now)) continue;
      }
      const updatedAt = domain?.updatedAt ?? objective.progressAt ?? objective.updatedAt;
      const artifact = resultUrl(domain);
      const runProject = safeLabel(run.project?.name ?? project);
      const item: OrgNode = {
        id: runId(objective.id, run.key),
        label: safeLabel(run.outcome || "Work") || "Work",
        state,
        parent: `team_${objectiveToken}_${run.team}`,
        team: run.team,
        objectiveId: objective.id,
        ...(runProject ? { project: runProject } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        ...(artifact ? { evidenceUrl: artifact } : {}),
        ...(detailFor(state) ? { blocker: detailFor(state) } : {}),
      };
      teams.set(run.team, [...(teams.get(run.team) ?? []), item]);
      count += 1;
    }
    let objectiveState: OrgState;
    let objectiveLabel = project || firstOutcome(objective) || "Goal";
    let hasWork = teams.size > 0;
    if (objective.status === "needs_george") {
      objectiveState = "blocked";
      objectiveLabel = project || "Needs you";
      hasWork = true;
    } else if (objective.status === "intake") {
      objectiveState = "queued";
      objectiveLabel = project || "Being organised";
      hasWork = true;
    } else if (objective.status === "working" && !teams.size) {
      objectiveState = "unknown";
      objectiveLabel = project || firstOutcome(objective) || "Goal";
      hasWork = true;
    } else {
      objectiveState = teams.size
        ? aggregate([...teams.values()].flat().map((run) => run.state))
        : objective.status === "cancelled" ? "cancelled" : "done";
    }
    if (!hasWork) continue;
    const waiting = objective.status === "needs_george" ? objective.waitingOn : undefined;
    const question = waiting ? safeQuestion(waiting.question) : "";
    branches.push({
      objective: {
        id: "objective_" + objectiveToken,
        label: objectiveLabel,
        state: objectiveState,
        parent: "flyd",
        objectiveId: objective.id,
        ...(project ? { project } : {}),
        updatedAt: objective.updatedAt,
        ...(detailFor(objectiveState) ? { blocker: detailFor(objectiveState) } : {}),
        ...(waiting && question ? { decision: { question, options: (waiting.options ?? []).map(safeQuestion).filter(Boolean).slice(0, 6), reportId: waiting.reportId } } : {}),
      },
      teams: [...teams.entries()].map(([team, runs]) => ({
        team: {
          id: `team_${objectiveToken}_${team}`,
          label: NAMES[team],
          state: aggregate(runs.map((run) => run.state)),
          parent: "objective_" + objectiveToken,
          team,
          objectiveId: objective.id,
          ...(project ? { project } : {}),
          updatedAt: runs.at(-1)?.updatedAt ?? objective.updatedAt,
        },
        runs,
      })),
    });
  }
  const direct = directBranch(objectives, domainRuns, MAX_RUNS - count, now);
  if (direct) branches.push(direct);
  if (!branches.length) return { nodes: [] };
  const rootState = aggregate(branches.map((branch) => branch.objective.state));
  const nodes: OrgNode[] = [
    { id: "flyd", label: "Flyd", state: rootState, parent: "" },
  ];
  for (const branch of branches) {
    nodes.push(branch.objective);
    for (const team of branch.teams) nodes.push(team.team, ...team.runs);
  }
  return { nodes };
}

/** What a run Flyd handed straight to a team (the legacy path, no goal) is doing, in the same words as a planned run. */
function directState(run: DomainRun, now: number): OrgState | null {
  const updatedAt = Date.parse(run.updatedAt);
  if (!Number.isFinite(updatedAt)) return null;
  const age = now - updatedAt;
  switch (run.status) {
    case "cancelled": return null;
    case "failed": return age <= TERMINAL_KEEP_MS ? "failed" : null;
    case "completed": return age <= TERMINAL_KEEP_MS ? "done" : null;
    case "incomplete": return age <= TERMINAL_KEEP_MS ? "review" : null;
    case "needs_decision": return age <= DIRECT_ACTIVE_KEEP_MS ? "blocked" : null;
    case "queued": return age <= DIRECT_ACTIVE_KEEP_MS ? "delegated" : null;
    case "accepted":
    case "working":
      if (age > DIRECT_ACTIVE_KEEP_MS) return null;
      return age > STALE_AFTER_MS ? "stale" : run.status;
    default: return null;
  }
}

/** Every domain run no goal's plan points at, gathered under one "Direct work" goal so nothing delegated is invisible. */
function directBranch(
  objectives: readonly Objective[],
  domainRuns: readonly DomainRun[],
  room: number,
  now: number,
): { objective: OrgNode; teams: Array<{ team: OrgNode; runs: OrgNode[] }> } | null {
  const claimed = new Set<string>();
  for (const objective of objectives) for (const run of objective.plan ?? []) if (run.ref) claimed.add(run.ref);
  const found = domainRuns
    .filter((run) => !claimed.has(run.id) && TEAMS.includes(run.request.domain))
    .map((run) => ({ run, state: directState(run, now) }))
    .filter((entry): entry is { run: DomainRun; state: OrgState } => entry.state !== null)
    .sort((a, b) => b.run.updatedAt.localeCompare(a.run.updatedAt) || a.run.id.localeCompare(b.run.id))
    .slice(0, Math.max(0, room));
  if (!found.length) return null;
  const goal = "objective_" + token("direct-work");
  const teams = new Map<DomainId, OrgNode[]>();
  for (const { run, state } of found) {
    const domain = run.request.domain;
    const artifact = resultUrl(run);
    teams.set(domain, [...(teams.get(domain) ?? []), {
      id: runId("direct-work", run.id),
      label: safeLabel(run.request.intendedOutcome || "Work") || "Work",
      state,
      parent: `team_${token("direct-work")}_${domain}`,
      team: domain,
      updatedAt: run.updatedAt,
      ...(artifact ? { evidenceUrl: artifact } : {}),
      ...(detailFor(state) ? { blocker: detailFor(state) } : {}),
    }]);
  }
  const updatedAt = found[0]!.run.updatedAt;
  return {
    objective: {
      id: goal,
      label: "Direct work",
      state: aggregate([...teams.values()].flat().map((run) => run.state)),
      parent: "flyd",
      updatedAt,
    },
    teams: [...teams.entries()].map(([team, runs]) => ({
      team: {
        id: `team_${token("direct-work")}_${team}`,
        label: NAMES[team],
        state: aggregate(runs.map((run) => run.state)),
        parent: goal,
        team,
        updatedAt: runs[0]!.updatedAt,
      },
      runs,
    })),
  };
}

/** A question or option as one plain line: no control characters, bounded. */
function safeQuestion(value: string): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
}

import { createHash } from "node:crypto";
import type { DomainRun, DomainId } from "../command/types.js";
import type { Objective, PlannedRun } from "../command/cos/types.js";
import { selectManifestation, type LivingManifestation } from "./manifestation.js";
import { criticalPath, proofOf, type Proof } from "../command/cos/plan.js";

export type BareState = "queued" | "working" | "review" | "blocked" | "stale" | "done" | "failed" | "unknown" | "cancelled";
export interface BareNode {
  id: string;
  label: string;
  state: BareState;
  parent: string;
  objectiveId?: string;
  project?: string;
  updatedAt?: string;
  evidenceUrl?: string;
  blocker?: string;
  /** How far the result is backed: claimed < evidenced < reviewed < verified. Absent until something is claimed. */
  proof?: Proof;
  /** On the chain the objective is actually waiting on (only set when that chain has more than one run). */
  critical?: boolean;
  /** Other runs of the same objective this one waits for (node ids). */
  after?: string[];
}
export interface BareOrganisation { nodes: BareNode[]; mermaid: string; workItems: BareNode[]; manifestation: LivingManifestation; }

const TEAMS = ["coding", "creative", "knowledge", "life"] as const satisfies readonly DomainId[];
const NAMES: Record<DomainId, string> = { coding: "FirstMate", creative: "Design Mate", knowledge: "Librarian", life: "Life" };
const MAX_RUNS = 16;
const MAX_OBJECTIVES = 16;
const TERMINAL_KEEP_MS = 24 * 60 * 60_000;
const STALE_AFTER_MS = 24 * 60 * 60_000;
const STATE_PRIORITY: BareState[] = ["blocked", "failed", "unknown", "stale", "review", "working", "queued", "done"];

function stateOf(run: PlannedRun, objective: Objective, domain: DomainRun | undefined, now: number): BareState {
  if (objective.status === "cancelled" || run.state === "dropped" || run.state === "cancelled" || domain?.status === "cancelled") return "cancelled";
  if (run.state === "failed" || domain?.status === "failed") return "failed";
  if (run.state === "unknown") return "unknown";
  if (domain?.status === "needs_decision") return "blocked";
  if (run.state === "queued" || domain?.status === "queued") return "queued";
  if (run.state === "completed") {
    return objective.status === "done" && run.validFor === (objective.briefRevision ?? 0) ? "done" : "review";
  }
  if (domain?.status === "completed" || domain?.status === "incomplete") return "review";
  if (run.state !== "dispatched" || !domain) return "unknown";
  if (domain.status === "accepted" || domain.status === "working") {
    const updatedAt = Date.parse(domain.updatedAt);
    if (!Number.isFinite(updatedAt)) return "unknown";
    return now - updatedAt > STALE_AFTER_MS ? "stale" : "working";
  }
  return "unknown";
}

function safeLabel(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>"'\\\[\]{}|#&;]/g, "").replace(/\s+/g, " ").trim().slice(0, 68);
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

function detailFor(state: BareState): string | undefined {
  if (state === "blocked") return "Waiting for your decision.";
  if (state === "stale") return "There has been no recent update.";
  if (state === "unknown") return "The current state is unconfirmed.";
  if (state === "review") return "The result has not been verified yet.";
  if (state === "failed") return "This run did not finish.";
  if (state === "cancelled") return "This run was cancelled.";
  return undefined;
}

function aggregate(states: readonly BareState[]): BareState {
  return STATE_PRIORITY.find((state) => states.includes(state)) ?? (states.includes("cancelled") ? "cancelled" : "done");
}

function isRecentTerminal(objective: Objective, now: number): boolean {
  const updatedAt = Date.parse(objective.updatedAt);
  return Number.isFinite(updatedAt) && now - updatedAt <= TERMINAL_KEEP_MS;
}

export function bareOrganisation(
  objectives: readonly Objective[],
  domainRuns: readonly DomainRun[] = [],
  now = Date.now(),
): BareOrganisation {
  const runsById = new Map(domainRuns.map((run) => [run.id, run]));
  const branches: Array<{ objective: BareNode; teams: Array<{ team: BareNode; runs: BareNode[] }> }> = [];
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
    const teams = new Map<DomainId, BareNode[]>();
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
      const proof = proofOf(run, objective, Boolean(domain?.result?.artifacts?.length || domain?.result?.evidence?.length),
        domain?.status === "completed" || domain?.status === "incomplete");
      const waitsFor = (objective.after?.[run.key] ?? []).map((dep) => runId(objective.id, dep));
      const item: BareNode = {
        id: runId(objective.id, run.key),
        label: safeLabel(run.outcome || "Work") || "Work",
        state,
        parent: `team_${objectiveToken}_${run.team}`,
        objectiveId: objective.id,
        ...(runProject ? { project: runProject } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        ...(artifact ? { evidenceUrl: artifact } : {}),
        ...(proof ? { proof } : {}),
        ...(waitsFor.length ? { after: waitsFor } : {}),
        ...(detailFor(state) ? { blocker: detailFor(state) } : {}),
      };
      teams.set(run.team, [...(teams.get(run.team) ?? []), item]);
      count += 1;
    }
    const path = criticalPath(objective);
    if (path.length > 1) {
      const onPath = new Set(path.map((key) => runId(objective.id, key)));
      for (const runs of teams.values()) for (const item of runs) if (onPath.has(item.id)) item.critical = true;
    }
    let objectiveState: BareState;
    let objectiveLabel = project || "Goal";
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
      objectiveLabel = project || "Goal";
      hasWork = true;
    } else {
      objectiveState = teams.size
        ? aggregate([...teams.values()].flat().map((run) => run.state))
        : objective.status === "cancelled" ? "cancelled" : "done";
    }
    if (!hasWork) continue;
    branches.push({
      objective: {
        id: "objective_" + objectiveToken,
        label: objectiveLabel,
        state: objectiveState,
        parent: "cos",
        objectiveId: objective.id,
        ...(project ? { project } : {}),
        updatedAt: objective.updatedAt,
        ...(detailFor(objectiveState) ? { blocker: detailFor(objectiveState) } : {}),
      },
      teams: [...teams.entries()].map(([team, runs]) => ({
        team: {
          id: `team_${objectiveToken}_${team}`,
          label: NAMES[team],
          state: aggregate(runs.map((run) => run.state)),
          parent: "objective_" + objectiveToken,
          objectiveId: objective.id,
          ...(project ? { project } : {}),
          updatedAt: runs.at(-1)?.updatedAt ?? objective.updatedAt,
        },
        runs,
      })),
    });
  }
  if (!branches.length) return { nodes: [], mermaid: "", workItems: [], manifestation: selectManifestation({ nodes: [], workItems: [] }) };
  const cosState = aggregate(branches.map((branch) => branch.objective.state));
  const nodes: BareNode[] = [
    { id: "flyd", label: "Flyd", state: cosState, parent: "" },
    { id: "cos", label: "Chief of Staff", state: cosState, parent: "flyd" },
  ];
  for (const branch of branches) {
    nodes.push(branch.objective);
    for (const team of branch.teams) nodes.push(team.team, ...team.runs);
  }
  const lines = ["flowchart LR"];
  for (const node of nodes) lines.push(`  ${node.id}["${safeLabel(node.label)}"]`);
  for (const node of nodes) if (node.parent) lines.push(`  ${node.parent} --> ${node.id}`);
  const present = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    for (const dep of node.after ?? []) {
      if (present.has(dep)) lines.push(`  ${dep} ${node.critical && nodes.find((n) => n.id === dep)?.critical ? "==>" : "-.->"} ${node.id}`);
    }
  }
  for (const node of nodes) lines.push(`  class ${node.id} ${node.state}`);
  const runObjectives = new Set(nodes.filter((node) => node.id.startsWith("run_")).map((node) => node.objectiveId));
  const workItems = nodes.filter((node) => node.id.startsWith("run_")
    || (node.id.startsWith("objective_") && (!runObjectives.has(node.objectiveId) || node.state === "blocked")));
  return { nodes, mermaid: lines.join("\n"), workItems, manifestation: selectManifestation({ nodes, workItems }) };
}

import { createHash } from "node:crypto";
import type { DomainRun, DomainId } from "../command/types.js";
import type { Objective, PlannedRun } from "../command/cos/types.js";

export type BareState = "idle" | "queued" | "working" | "review" | "blocked" | "stale" | "done" | "failed" | "unknown" | "cancelled";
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
}
export interface BareOrganisation { nodes: BareNode[]; mermaid: string; }

const TEAMS = ["coding", "creative", "knowledge", "life"] as const satisfies readonly DomainId[];
const NAMES: Record<DomainId, string> = { coding: "FirstMate", creative: "Design Mate", knowledge: "Librarian", life: "Life" };
const MAX_RUNS = 24;
const MAX_OBJECTIVES = 24;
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
  return undefined;
}

export function bareOrganisation(
  objectives: readonly Objective[],
  domainRuns: readonly DomainRun[] = [],
  now = Date.now(),
): BareOrganisation {
  const runsById = new Map(domainRuns.map((run) => [run.id, run]));
  const nodes: BareNode[] = [
    { id: "flyd", label: "Flyd", state: "idle", parent: "" },
    { id: "cos", label: "Chief of Staff", state: "idle", parent: "flyd" },
    ...TEAMS.map((team) => ({ id: "team_" + team, label: NAMES[team], state: "idle" as BareState, parent: "cos" })),
  ];
  const recent = [...objectives]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, MAX_OBJECTIVES);
  let count = 0;
  for (const objective of recent) {
    if (objective.status === "needs_george") {
      nodes.push({
        id: "objective_" + token(objective.id),
        label: "Needs you",
        state: "blocked",
        parent: "cos",
        objectiveId: objective.id,
        ...(objective.project?.name ? { project: safeLabel(objective.project.name) } : {}),
        updatedAt: objective.updatedAt,
        blocker: "Waiting for your decision.",
      });
    }
    if (!objective.plan) continue;
    for (const run of objective.plan) {
      if (count >= MAX_RUNS) break;
      if (!TEAMS.includes(run.team)) continue;
      const domain = run.ref ? runsById.get(run.ref) : undefined;
      const state = stateOf(run, objective, domain, now);
      const updatedAt = domain?.updatedAt ?? objective.progressAt ?? objective.updatedAt;
      nodes.push({
        id: "run_" + token(objective.id + ":" + run.key),
        label: safeLabel(run.outcome || "Work") || "Work",
        state,
        parent: "team_" + run.team,
        objectiveId: objective.id,
        ...(run.project?.name || objective.project?.name ? { project: safeLabel(run.project?.name ?? objective.project?.name ?? "") } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        ...(resultUrl(domain) ? { evidenceUrl: resultUrl(domain) } : {}),
        ...(detailFor(state) ? { blocker: detailFor(state) } : {}),
      });
      count += 1;
    }
  }
  for (const team of TEAMS) {
    const states = nodes.filter((node) => node.parent === "team_" + team).map((node) => node.state);
    nodes.find((node) => node.id === "team_" + team)!.state = STATE_PRIORITY.find((state) => states.includes(state)) ?? (states.includes("done") ? "done" : "idle");
  }
  const teamStates = nodes.filter((node) => node.parent === "cos").map((node) => node.state);
  const cosState = STATE_PRIORITY.find((state) => teamStates.includes(state)) ?? "idle";
  nodes.find((node) => node.id === "cos")!.state = cosState;
  nodes.find((node) => node.id === "flyd")!.state = cosState;
  const lines = ["flowchart LR"];
  for (const node of nodes) lines.push(`  ${node.id}["${safeLabel(node.label)}"]`);
  for (const node of nodes) if (node.parent) lines.push(`  ${node.parent} --> ${node.id}`);
  for (const node of nodes) lines.push(`  class ${node.id} ${node.state}`);
  return { nodes, mermaid: lines.join("\n") };
}

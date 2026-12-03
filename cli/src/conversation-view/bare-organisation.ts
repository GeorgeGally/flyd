/**
 * Flyd Bare: a bounded, deterministic Pele/Mermaid view of canonical COS records.
 * Pele owns rendering and layout; this module never creates SVG or invokes a model.
 */
import type { Objective, PlannedRun } from "../command/cos/types.js";

export type BareState = "queued" | "working" | "review" | "blocked" | "done" | "failed" | "unknown";
export interface BareNode { id: string; label: string; state: BareState; parent: string; }
export interface BareOrganisation { nodes: BareNode[]; mermaid: string; }

const TEAMS = ["coding", "creative", "knowledge", "life"] as const;
const NAMES: Record<string, string> = { coding: "FirstMate", creative: "Design Mate", knowledge: "Librarian", life: "Life" };
const MAX_RUNS = 24;

function runState(run: PlannedRun): BareState {
  switch (run.state) {
    case "queued": return "queued";
    case "dispatching":
    case "dispatched": return "working";
    case "completed": return run.dependencyAcceptance?.status === "rejected" ? "review" : "done";
    case "failed": return "failed";
    case "unknown": return "unknown";
    case "dropped":
    case "cancelled": return "failed";
  }
}
function safeLabel(value: string): string {
  // Labels are plain text, never executable Mermaid syntax or HTML.
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>"'\\\[\]{}|#&;]/g, "").replace(/\s+/g, " ").trim().slice(0, 68);
}
function token(value: string): string {
  // Stable and collision-resistant across differing objective/run strings.
  return Array.from(new TextEncoder().encode(value)).map(b => b.toString(16).padStart(2, "0")).join("");
}
export function bareOrganisation(objectives: readonly Objective[]): BareOrganisation {
  const nodes: BareNode[] = [
    { id: "flyd", label: "Flyd", state: "working", parent: "" },
    { id: "cos", label: "Chief of Staff", state: "working", parent: "flyd" },
    ...TEAMS.map(team => ({ id: "team_" + team, label: NAMES[team]!, state: "queued" as BareState, parent: "cos" })),
  ];
  const recent = [...objectives].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  let count = 0;
  for (const objective of recent) {
    if (count >= MAX_RUNS) break;
    if (!objective.plan) continue;
    for (const run of objective.plan) {
      if (count >= MAX_RUNS) break;
      if (!TEAMS.includes(run.team)) continue;
      // No user prompt or raw brief appears in the diagram.
      const id = "run_" + token(objective.id + ":" + run.key);
      const state = objective.status === "needs_george" ? "blocked" : runState(run);
      nodes.push({ id, label: safeLabel(run.outcome || "Work") || "Work", state, parent: "team_" + run.team });
      count++;
    }
  }
  const lines = ["flowchart LR"];
  for (const node of nodes) lines.push(`  ${node.id}["${safeLabel(node.label)}"]`);
  for (const node of nodes) if (node.parent) lines.push(`  ${node.parent} --> ${node.id}`);
  for (const node of nodes) lines.push(`  class ${node.id} ${node.state}`);
  lines.push("  classDef queued fill:#f5f5f5,stroke:#aaa,color:#555");
  lines.push("  classDef working fill:#e7f0ff,stroke:#4477b5,color:#172b4d");
  lines.push("  classDef review fill:#fff2d7,stroke:#b58322,color:#553900");
  lines.push("  classDef blocked fill:#fff2d7,stroke:#b58322,color:#553900");
  lines.push("  classDef done fill:#e5f4e9,stroke:#46875a,color:#183d24");
  lines.push("  classDef failed fill:#ffe7e7,stroke:#b54c4c,color:#581818");
  lines.push("  classDef unknown fill:#eee,stroke:#777,stroke-dasharray:4 3,color:#444");
  return { nodes, mermaid: lines.join("\n") };
}

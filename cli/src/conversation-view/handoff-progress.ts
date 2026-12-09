import { planOf } from "../command/cos/plan.js";
import type { Objective, PlannedRun } from "../command/cos/types.js";
import { readDomainRun } from "../command/store.js";
import type { CrewProgress } from "./crew-progress.js";
import { plainStep } from "./crew-progress.js";
import { statusStep } from "./reply-status.js";
import type { ConversationMessage } from "./types.js";

// What handed-off work is doing now, as the one small line under the question that asked for it: the team, then the
// latest real step its worker or lead has on record. Read-only; a step is never invented.

const TEAM = { coding: "Coding", knowledge: "Research", creative: "Design", life: "Life coach" } as const;

const PHASE: Record<string, string> = {
  gathering: "looking it up", checking: "fact-checking what came back", briefing: "setting the directions",
  building: "building the versions", critiquing: "reviewing the versions", making: "building the picked version",
  "build-review": "reviewing the build",
};

export function handoffStep(objective: Objective, question: ConversationMessage, crew: CrewProgress): string {
  if (objective.status === "intake") return "Working out who should take this";
  const plan = planOf(objective);
  const active = plan.filter((run) => run.state === "dispatched" || run.state === "dispatching");
  for (const run of active) {
    const step = runStep(run, question, crew);
    if (step) return statusStep(`${TEAM[run.team]}: ${step}`) || `${TEAM[run.team]} is working on it`;
  }
  if (active[0]) return `${TEAM[active[0].team]} is working on it`;
  if (plan.length && plan.every((run) => run.state === "completed")) return "Checking what came back";
  return statusStep(objective.told?.at(-1)?.line ?? "") || "Working on it";
}

function runStep(run: PlannedRun, question: ConversationMessage, crew: CrewProgress): string | undefined {
  const domain = run.ref && !run.ref.includes(":") ? readDomainRun(run.ref) : null;
  if (domain?.waiting) return "queued until the team is running";
  const worker = run.team === "coding" && domain ? crew.stepForRun(domain, question) : undefined;
  const found = worker
    ?? PHASE[domain?.phase ?? ""]
    ?? plainStep(domain?.result?.brief?.replace(/^status:[^\n]*\n/i, "") ?? "")
    ?? plainStep(run.outcome);
  return found && found[0]!.toLowerCase() + found.slice(1);
}

import { mutateObjective } from "./objectives.js";
import type { Objective, Told, ToldKind } from "./types.js";

// What the Chief of Staff tells Flyd on its own, kept as one plain line each on the objective so the Chief of Staff
// tab can read it back. Each is recorded once, by id; every one is told through the existing report/notification flow
// (`report()` in tick.ts; work from his window gets one closing answer under his message) or is a milestone that only the tab shows.

const MAX_TOLD = 40;
const PR_LINK = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;

/** The list with the line added; the list itself when that id was told already. Pure. */
export function addTold(told: readonly Told[] | undefined, entry: Told): Told[] {
  if (told?.some((seen) => seen.id === entry.id)) return [...told];
  return [...(told ?? []), entry].slice(-MAX_TOLD);
}

/** For a run's change callback: records the line on the objective being changed, unless it was told. */
export function toldWith(objective: Objective, id: string, kind: ToldKind, line: string, at = new Date(), text?: string): Partial<Objective> {
  if (objective.told?.some((seen) => seen.id === id)) return {};
  return { told: addTold(objective.told, { id, at: at.toISOString(), kind, line, ...(text && text !== line ? { text } : {}) }) };
}

/** Records one milestone on its own; false when it was told before or the objective is gone. */
export function noteTold(objectiveId: string, id: string, kind: ToldKind, line: string, at = new Date()): boolean {
  let added = false;
  mutateObjective(objectiveId, (current) => {
    if (!current || current.told?.some((seen) => seen.id === id)) return null;
    added = true;
    return { ...current, told: addTold(current.told, { id, at: at.toISOString(), kind, line }) };
  });
  return added;
}

/** The kind of line a report is, by what it is and what it leaves the objective doing. */
export function toldKindOf(report: { kind: string }, status: Objective["status"]): ToldKind {
  if (status === "done" && report.kind !== "blocked") return "done";
  if (report.kind === "blocked") return "stuck";
  return "decision";
}

/** The first pull request a result names, if any. */
export function pullRequestOf(text: string): string | undefined {
  return PR_LINK.exec(text)?.[0];
}

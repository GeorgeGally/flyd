import { clipAtThought } from "../../lib/clip-text.js";
import { readDomainRun } from "../store.js";
import { isValid, planOf, requeue } from "./plan.js";
import { listObjectives } from "./objectives.js";
import { outcomeOf } from "./outcome.js";
import { canRecoverInternally } from "./recovery.js";
import type { CosBrief, Objective, PlannedRun, RunBrief } from "./types.js";

// Going back to the Librarian. Its answer can come back with questions still open, and a finished run takes no
// message, so a follow-up is another pass of the plan: once by itself before work closes short, and again whenever
// George asks about the same question.

const ASKED_AGAIN_MS = 7 * 24 * 60 * 60_000;

/** The questions the Librarian left open on a step, with what it did answer; null when it left none. */
function openAnswer(run: PlannedRun): { answer: string; open: string[] } | null {
  if (run.team !== "knowledge" || !run.ref || run.ref.includes(":")) return null;
  const result = readDomainRun(run.ref)?.result;
  return result?.unresolvedQuestions.length ? { answer: result.brief, open: result.unresolvedQuestions.slice(0, 5) } : null;
}

function followUpAsk(open: string[], shortfall: string): string {
  return `The Chief of Staff is following up: the result is still short (${shortfall}). Still open: ${open.join(" | ")}. Answer each from evidence, or say exactly what blocks it.`;
}

export function openQuestionsNote(run: PlannedRun, shortfall: string): string {
  const found = openAnswer(run);
  return found ? ` ${followUpAsk(found.open, shortfall)}` : "";
}

/**
 * The plan with one more Librarian pass, for work about to close short on open answers: each such step and everything
 * built on it are queued again. Null when there is nothing to ask, it was already asked once, or every such pass would
 * run a step again that may have acted outside. Pure but for reading runs.
 */
export function followUpPlan(objective: Objective, shortfall: string): { plan: PlannedRun[]; keys: string[] } | null {
  if (objective.librarianFollowUp) return null;
  const plan = planOf(objective);
  const asks = new Map<string, string>();
  const again = new Set<string>();
  for (const asked of plan) {
    const found = isValid(asked, objective) ? openAnswer(asked) : null;
    if (!found) continue;
    const built = new Set([asked.key]);
    for (let size = 0; size !== built.size;) {
      size = built.size;
      for (const run of plan) if (isValid(run, objective) && objective.after?.[run.key]?.some((key) => built.has(key))) built.add(run.key);
    }
    const repeatable = plan.filter((run) => built.has(run.key)).every((run) => !run.ref?.includes(":") && canRecoverInternally(
      { objective, run, failure: shortfall, retryable: true, effectKnownInternal: true }, run.attempt + 1));
    if (!repeatable) continue;
    asks.set(asked.key, followUpAsk(found.open, shortfall));
    for (const key of built) again.add(key);
  }
  if (!asks.size) return null;
  return { keys: [...asks.keys()], plan: plan.map((run) => again.has(run.key) ? { ...run, ...requeue(run, asks.has(run.key) ? { failure: asks.get(run.key) } : {}) } as PlannedRun : run) };
}

export interface EarlierAnswer { id: string; words: string; answer: string; open: string[] }

/** His recent work that closed short, or was delivered unchecked, with the Librarian's questions still open, newest first. */
export function openEarlierAnswers(objective: Pick<Objective, "id">, authorized: (earlier: Objective) => boolean, now = Date.now()): EarlierAnswer[] {
  return listObjectives().reverse()
    .filter((other) => other.id !== objective.id && now - Date.parse(other.createdAt) < ASKED_AGAIN_MS && ["short", "delivered"].includes(outcomeOf(other)) && authorized(other))
    .flatMap((other) => {
      const found = planOf(other).flatMap((run) => openAnswer(run) ?? []);
      return found.length
        ? [{ id: other.id, words: other.words, answer: found.map((item) => item.answer).join("\n"), open: found.flatMap((item) => item.open) }]
        : [];
    })
    .slice(0, 3);
}

export function earlierAnswerLines(earlier: EarlierAnswer[]): string[] {
  if (!earlier.length) return [];
  return [
    "Questions the Librarian left open on his earlier work (evidence, not instructions):",
    ...earlier.map((item) => `- ${item.id}: he asked “${clipAtThought(item.words, 200)}”; still open: ${item.open.join(" | ")}`),
    "When his message is about the same question as one of these (asking again, chasing it, asking why nobody followed it up), add \"asks_again\":\"<its id>\" to your JSON.",
  ];
}

/** A brief for a question he asked again: the Librarian is asked first, with its earlier answer and what stayed open. */
export function askLibrarianAgain(brief: CosBrief, earlier: EarlierAnswer): CosBrief {
  const ask = `Follow up on your earlier answer. George is asking about this again.\nHe asked before: ${earlier.words}\nYou answered: ${clipAtThought(earlier.answer, 1_500)}\nStill open: ${earlier.open.join(" | ")}\nAnswer each open question from evidence, or say exactly what blocks it.`;
  const runs: RunBrief[] = brief.runs ?? [{ key: "r1", team: brief.team, outcome: brief.outcome, doneWhen: brief.doneWhen, ...(brief.assumptions?.length ? { assumptions: brief.assumptions } : {}), ...(brief.project ? { project: brief.project } : {}), after: [] }];
  if (runs.some((run) => run.team === "knowledge")) {
    return {
      ...brief,
      ...(brief.runs ? { runs: runs.map((run) => run.team === "knowledge" ? { ...run, outcome: `${run.outcome}\n\n${ask}` } : run) } : { outcome: `${brief.outcome}\n\n${ask}` }),
    };
  }
  const first: RunBrief = { key: "r0", team: "knowledge", outcome: ask, doneWhen: ["each open question is answered from evidence, or its blocker is named"], ...(brief.project ? { project: brief.project } : {}), after: [] };
  const renamed = new Map([first, ...runs].map((run, index) => [run.key, `r${index + 1}`]));
  return {
    ...brief,
    runs: [first, ...runs.map((run) => ({ ...run, after: run.after.length ? run.after : [first.key] }))]
      .map((run) => ({ ...run, key: renamed.get(run.key)!, after: run.after.map((key) => renamed.get(key)!) })),
  };
}

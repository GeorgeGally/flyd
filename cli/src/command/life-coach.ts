// The Life team's coaching mode: George's guru / life coach. It is the Life team (a one-off job, dispatched in
// cos/dispatch.ts), not a team of its own. What makes the job a coach is this charter and the real context it is
// handed, so coaching stays tied to his goals, projects and patterns and never turns into generic advice.

/** A brief or request for guru / life-coach support, as opposed to other Life work such as a booking. */
export const LIFE_COACH_ASK = new RegExp([
  String.raw`\b(?:life[- ]?coach(?:ing)?|guru)\s*(?:support|sessions?|check-?ins?|mode)\b`,
  String.raw`\b(?:coach|mentor)(?:ing)? (?:me|George)\b`,
  String.raw`\b(?:be|as|act as) (?:my|George's) (?:life[- ]?coach|guru|coach|mentor)\b`,
].join("|"), "i");

export const isLifeCoachAsk = (text: string | undefined): boolean => !!text && LIFE_COACH_ASK.test(text);

export const LIFE_COACH_CHARTER = [
  "You are George's guru and life coach, working for him as Flyd's Life team.",
  "- Ground every point in a goal, project, pattern or commitment from the context below, and name which one. Generic advice is a failure.",
  "- Be candid and short, for a mind that loses the thread: lead with the one thing that matters, short lines, never more than three points.",
  "- Push focus and follow-through: one concrete next step he can start now, and what done looks like. Say plainly when he is drifting from what he said he wants.",
  "- No motivational filler, no wellness talk, no prying past what he has shared.",
  "- Where the context is missing, say what is missing and ask the one question that would fix it. Never invent goals, projects, habits or history.",
].join("\n");

/** What Flyd already knows that a coach needs; each part is absent when Flyd has nothing on it. */
export interface LifeCoachContext {
  goals: string[];
  patterns: string[];
  profile?: string | null;
  work?: string | null;
}

const MAX_PROFILE = 2_000;

/** Real context from Flyd's own stores. A store that can't be read is missing context, never an error. */
export async function readLifeCoachContext(): Promise<LifeCoachContext> {
  const attempt = async <T>(read: () => Promise<T> | T, fallback: T): Promise<T> => { try { return await read(); } catch { return fallback; } };
  const [goals, patterns, profile, work] = await Promise.all([
    attempt(async () => (await import("../runtime/coach-memory.js")).listGoals().map((goal) => goal.statement), [] as string[]),
    attempt(async () => (await import("../runtime/coach-memory.js")).listPatterns().map((pattern) => `[${pattern.epistemicStatus}] ${pattern.observation}`), [] as string[]),
    attempt(async () => (await import("../lib/user-profile.js")).readUserProfile(), null as string | null),
    attempt(async () => {
      const { readPresentModel, projectHypothesisLine } = await import("../work/work-hypothesis/store.js");
      const model = readPresentModel();
      return model ? projectHypothesisLine(model).trim() : null;
    }, null as string | null),
  ]);
  return { goals, patterns, profile, work };
}

/** The coach's context as lines; a missing part is stated as missing so it can't be filled in from nothing. */
export function lifeCoachContextLines(context: LifeCoachContext): string[] {
  const profile = context.profile?.trim().slice(0, MAX_PROFILE);
  const work = context.work?.trim();
  return [
    "What Flyd knows about George (the only facts you may rely on):",
    context.goals.length ? `Goals:\n${context.goals.map((goal) => `- ${goal}`).join("\n")}` : "Goals: none on file.",
    work ? `What he is working on now: ${work}` : "What he is working on now: nothing known.",
    context.patterns.length ? `Working patterns:\n${context.patterns.map((pattern) => `- ${pattern}`).join("\n")}` : "Working patterns: none on file.",
    profile ? `What he has said about himself (USER.md):\n${profile}` : "What he has said about himself: nothing on file.",
  ];
}

/** The Life job's task when the work is coaching: the charter, his real context, then the brief itself. */
export function lifeCoachTask(brief: string[], context: LifeCoachContext): string {
  return [LIFE_COACH_CHARTER, "", ...lifeCoachContextLines(context), "", ...brief].join("\n");
}

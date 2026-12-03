// A reply that announces Flyd cannot verify, or has reached its tool-call limit, answers nothing. When a why / status /
// investigate question ends that way, the harness hands the question on through the existing hand-off (the Chief of
// Staff, then FirstMate's note path) and says so in one plain sentence; the answer lands in the chat when it is found.

/** Flyd's own tool-call limit named as the reason it stopped. */
const LIMIT = /tool[- ]call limit|reached (?:my|the|flyd(?:'|’)s) (?:tool|call|step)s?(?:[- ]call)? limit/i;
/** Giving up on finding out. */
const CANNOT = /\b(?:can(?:'|’)?t|cannot|can not|couldn(?:'|’)?t|could not|unable to|(?:am|was|were) not able to|wasn(?:'|’)?t able to)\s+(?:verify|confirm|determine|tell|find out|establish|check|say)\b|\bremains? unresolved\b/i;

/** Past this length a reply holds real findings: a hedge inside it is not the reply's conclusion. */
const SUBSTANTIAL = 700;

/** Under this length a defeat reply holds nothing but the hedge, and is replaced by the hand-off sentence. */
const PURE_GIVE_UP = 200;

export const ASKED_ON = "I've asked for this to be looked into properly and I'll report back here as soon as I know.";

/** Whether this reply gives up on a question Flyd should have answered or found out. `onWork`: a work/project turn, or its tool-call budget was reached. Pure. */
export function admitsDefeat(reply: string, onWork: boolean): boolean {
  if (!onWork || reply.trim().length > SUBSTANTIAL) return false;
  return LIMIT.test(reply) || CANNOT.test(reply);
}

/** Whether the reply is nothing but the give-up. Pure. */
export function isPureGiveUp(reply: string): boolean {
  return reply.trim().length < PURE_GIVE_UP;
}

/** The reply once the question has been handed on: the sentence alone for a pure give-up, else the reply kept with it appended. Pure. */
export function repliedAsAsked(reply: string): string {
  return isPureGiveUp(reply) ? ASKED_ON : `${reply.trim()}\n\n${ASKED_ON}`;
}

type Handler = (name: string, input: Record<string, unknown>) => string | Promise<string>;

/**
 * Hands the question on: to the Chief of Staff, or (when that is off or refuses, as it does a question about Flyd
 * itself) as a question to the coding boss. Returns the route that took it, or null; a failure leaves the reply as it was.
 */
export async function handOnQuestion(handler: Handler, message: string, found: string): Promise<"hand_off" | "pass_on_question" | null> {
  const notes = `Flyd could not finish answering this from its own tools. Find out and answer it plainly: what happened, why, and what is still open. Report with evidence, not a restatement of the question.${found.trim() ? `\nWhat Flyd had so far:\n${found.trim().slice(0, 1200)}` : ""}`;
  const tried = await Promise.resolve(handler("hand_off", { words: message, notes, urgency: "now" })).catch((error: unknown) => `Error: ${error instanceof Error ? error.message : String(error)}`);
  if (/^Work recorded/.test(tried)) return "hand_off";
  const passed = await Promise.resolve(handler("pass_on_question", { question: message, about: "code" })).catch(() => "Error");
  return /^(?:Passed on|Queued)/.test(passed) ? "pass_on_question" : null;
}

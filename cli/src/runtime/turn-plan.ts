import { cosEnabled } from "../command/cos/enabled.js";
import { replyWords, reportsProblem, TEAMS, TURN_DOMAINS, type TurnDomain } from "../command/cos/routing.js";
import { parsePreparationReading, type PreparationReading, type RemitSummary } from "./preparation-reading.js";
import { evaluatePredicates, JEV_PINNED_MODEL, projectJevState } from "../cognition/system-one/jev.js";
import { familyEgress, predicateThreshold, questionFor, questionFingerprint } from "../cognition/system-one/registry.js";
import type { RoutingTrace } from "./routing-learning.js";
import { isLookup } from "./tool-policy.js";

// How a turn is read, and what the answer is told to do.
//
// George's own chat has one path: the model reads the conversation, has every tool, and decides for itself
// whether to answer, look something up, do it, or hand it to a team (`chatInstruction`). No label decides it
// for him: a message read as "hand this off" once lost every way to answer, and one read as "unclear" could
// only ask back. What a turn may do is the tool policy's job, call by call.
//
// The overlay and LIVE have no tools, so for them the fast reading still says which kind of reply fits.

export type TurnRoute = "answer" | "clarify" | "act" | "delegate";

export const TURN_ROUTES: TurnRoute[] = ["answer", "clarify", "act", "delegate"];

// The team list, problem reports and his reply words are cos/routing.ts's; re-exported for the turn's readers.
export { replyWords, reportsProblem, TEAMS, type TurnDomain };

/**
 * A problem he reports is to be sorted, not guessed at or bounced back to him as a question: a reading of answer or
 * clarify becomes act, so Flyd investigates with its tools in this turn (and hands bigger work off). Delegate stays.
 */
export function settleProblem(route: TurnRoute, message: string): TurnRoute {
  return (route === "answer" || route === "clarify") && reportsProblem(message) ? "act" : route;
}

/** Private notes weighed per turn; the rest wait for a turn they fit. */
export const MAX_NOTES = 10;

export type TurnCommandKind = "new_request" | "correction" | "decision" | "priority_change" | "status" | "question" | "cancel" | "general";

export interface RouteReading {
  preparation?: PreparationReading | null;
  preparationUncertain?: boolean;
  route: TurnRoute;
  confidence: number;
  source: "jev" | "llm";
  /** Fast ownership hint. Null/absent means the higher-order reader decides. */
  domain?: TurnDomain | null;
  domainConfidence?: number;
  commandKind?: TurnCommandKind | null;
  commandKindConfidence?: number;
  evidence?: Pick<RoutingTrace, "input" | "judgments" | "model" | "latencyMs" | "policyVersion">;
}

export interface TurnPlan {
  route: TurnRoute;
  source: RouteReading["source"];
  /** What the reply must address. */
  cover: string[];
  instruction: string;
}

// What a reply must still do when he tells Flyd something about his life.
const KEEP_WHAT_HE_SAYS = "If he tells you or corrects a fact about himself, his life or his people, save it with remember in this turn as one self-contained sentence in his terms (\"George's sister Ana lives in Porto\"), then carry on with your reply.";

/** The kind of reply that fits where there are no tools (the overlay and LIVE); null when nothing was read. */
export function planTurn(reading: Pick<RouteReading, "route" | "source"> | null, cover: string[] = []): TurnPlan | null {
  if (!reading) return null;
  const { route, source } = reading;
  return {
    route, source, cover,
    instruction: route === "clarify"
      ? "What he wants isn't clear enough to act on. Ask one short question about what he means. Offer options only if the conversation points to them; never invent any."
      : "",
  };
}

/**
 * What every typed chat turn is told. The model decides; nothing here narrows its tools. `unattended` runs
 * (background jobs, the agenda) are the work itself and get none of it.
 */
export function chatInstruction(cos = cosEnabled()): string {
  const work = cos
    ? "hand it to your Chief of Staff with hand_off now: his exact words, and what the team needs to know. It picks the team (the Librarian for research, the Creative Director for design, FirstMate for code). Then tell him in one plain sentence what you have handed over and that the result will come back here"
    : "hand it over now: start_coding_task for code in his repos, start_knowledge_task for research, start_design_task for design, background_task for anything else. Then tell him in one plain sentence what is under way";
  return [
    "## This message",
    "Answer what he just asked, as the next line of the conversation above. A short message (\"and the others?\", \"why that one?\") is about what was just said. You decide what it needs:",
    "- A question, a chat, an opinion, a draft: answer it yourself, now and in full, at the depth it deserves or the exact length he asked for. Never reply with a status line, a hand-off or an offer to look something up in place of the answer.",
    "- What you know of him (where he lives, his tastes, his plans) goes in only when it changes the answer, as when he can't eat or do something. Otherwise leave it out: a general question gets a general answer.",
    "- Before you send a plan with times, check it: each slot's start and end match the length you give it, nothing overlaps, and the parts add up to what he asked for.",
    "- When he asks you to book or arrange something and hasn't said what, ask one short question and stop.",
    "- When the answer rests on a sum, dates or a choice you have not worked out yet, put the short working first and the figure or the pick straight after it, said once. That is the one exception to leading with the answer: a figure or a pick given before it is worked out comes out wrong, and you end up contradicting yourself.",
    "- If the answer depends on him, his past or what you two said or looked up before, use what the Librarian found below and the conversation itself; call recall with other words when that is not enough. If it depends on the world now, look it up.",
    "- If you still don't know, say so plainly in a sentence, with the nearest thing you do know. Never invent it, and never pass a question on just because you can't answer it.",
    "- Something small he asked you to do: do it, check it worked, say so. A question is never a go-ahead to change anything.",
    `- Real work, meaning research across many sources, a design, any change to a site, an app or code however small, or anything of many steps: ${work}. Don't go looking for the files first; the team finds them. Answer any question in the same message yourself.`,
    ...(cos ? ["- His word on work already under way goes to tell_work. How work is going: answer from the index of his work, with work_status when a line is not enough.", "- When he entrusts a whole area to you to look after, use responsibility; it grants no new access, sends or spending."] : []),
    `- ${KEEP_WHAT_HE_SAYS}`,
  ].join("\n");
}

export function planBrief(plan: TurnPlan): string {
  return [
    `This turn: ${plan.instruction}`,
    plan.cover.length ? `Your reply must cover, however short it is:\n${plan.cover.map((point) => `- ${point}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

/** The Jev release that routes chat turns: FLYD_JEV_MODEL, else the pinned release the thresholds were benched on. */
export function turnRouteJevModel(): string {
  return process.env.FLYD_JEV_MODEL ?? JEV_PINNED_MODEL;
}

/**
 * The newest `count` turns, as whoever routes a message reads the conversation. When work results have landed
 * since he last spoke, his message and the answer to it take the first two places, so a follow-up is never read blind.
 */
export function recentThread<T extends { role: string }>(history: T[], count: number): T[] {
  const said = history.map((turn) => turn.role).lastIndexOf("user");
  if (said < 0 || said >= history.length - count) return history.slice(-count);
  return [...history.slice(said, said + 2), ...history.slice(2 - count)];
}

/**
 * The route from Jev (`chat_turn_route`, benched in the System-1 replay suite):
 * a confident answer decides the turn; below the threshold it only stands in
 * if the LLM reading fails too. The threshold was benched on the pinned
 * release, so this asks that release, not jev-latest. Off with
 * FLYD_JEV_TURN_ROUTE=0 or no key.
 */
export async function routeWithJev(
  message: string,
  history: Array<{ role: string; content: string }> = [],
  skills: Array<{ name: string; description: string }> = [],
  notes: Array<{ id: string; text: string }> = [],
  remits: RemitSummary[] = [],
): Promise<RouteReading & { decided: boolean; needsCode: boolean | null; skill: string | null; raise: string | null } | null> {
  const apiKey = process.env.TYPESAFE_API_KEY;
  if (!apiKey || process.env.FLYD_JEV_TURN_ROUTE === "0") return null;
  // Flyd's offer ("want me to…?") ends its reply, so keep the tail of what it said.
  const recap = recentThread(history, 4).map((turn) => {
    const text = turn.content.replace(/\s+/g, " ");
    return turn.role === "user" ? `George: ${text.slice(0, 240)}` : `Flyd: …${text.slice(-320)}`;
  }).join("\n");
  const question = questionFor("chat_turn_route");
  const code = questionFor("chat_turn_needs_code");
  const domainQuestion = questionFor("chat_turn_domain");
  const commandKindQuestion = questionFor("chat_turn_command_kind");
  const grantQuestion = questionFor("chat_preparation_grant");
  const prepQuestions = remits.slice(0, 4).map((remit, index) => questionFor("chat_preparation_action", { goal: remit.goal }, `prep_${index}`));
  // One call: turn shape, domain ownership, active-work relationship, whether code must be opened, and which skill (if any) fits.
  const skillQuestions = skills.map((skill, index) => questionFor("skill_applies", { name: skill.name, description: skill.description }, `skill_${index}`));
  const noteQuestions = notes.slice(0, MAX_NOTES).map((note, index) => questionFor("note_relevant", { note: note.text.slice(0, 300) }, `note_${index}`));
  const state = projectJevState({ utterance: message, conversation_recap: recap });
  const result = await evaluatePredicates(state, [question, code, domainQuestion, commandKindQuestion, grantQuestion, ...prepQuestions, ...skillQuestions, ...noteQuestions], { apiKey, timeoutMs: 3_000, model: turnRouteJevModel() }, familyEgress("chat"));
  const answer = result.answers[question.id];
  const route = answer?.choice as TurnRoute | undefined;
  if (!result.ok || !route || !TURN_ROUTES.includes(route)) return {
    route: "clarify", confidence: 0, source: "jev", decided: false,
    needsCode: null, skill: null, raise: null,
    evidence: { input: state, judgments: { answers: result.answers, error: result.error ?? "invalid_route" },
      model: result.model, latencyMs: result.latencyMs, policyVersion: questionFingerprint("chat_turn_route") },
  };
  // Does the turn need his code opened? Yes/no only when Jev is sure; unsure is null.
  const codeThreshold = predicateThreshold("chat_turn_needs_code");
  const p = result.answers[code.id]?.probability;
  const needsCode = p === undefined ? null : p >= codeThreshold ? true : p <= 1 - codeThreshold ? false : null;
  const skillThreshold = predicateThreshold("skill_applies");
  const best = skills
    .map((skill, index) => ({ name: skill.name, p: result.answers[`skill_${index}`]?.probability ?? 0 }))
    .filter((candidate) => candidate.p >= skillThreshold)
    .sort((a, b) => b.p - a.p)[0];
  // Backstage thinking reaches him only through the answer, and only when it bears on this turn.
  const noteThreshold = predicateThreshold("note_relevant");
  const raised = notes.slice(0, MAX_NOTES)
    .map((note, index) => ({ id: note.id, p: result.answers[`note_${index}`]?.probability ?? 0 }))
    .filter((candidate) => candidate.p >= noteThreshold)
    .sort((a, b) => b.p - a.p)[0];
  const domainAnswer = result.answers[domainQuestion.id];
  const domainChoice = domainAnswer?.choice as TurnDomain | undefined;
  const domainConfidence = domainAnswer?.confidence ?? 0;
  const domain = domainChoice && TURN_DOMAINS.includes(domainChoice)
    && domainConfidence >= predicateThreshold("chat_turn_domain")
    ? domainChoice
    : null;
  const commandKindAnswer = result.answers[commandKindQuestion.id];
  const commandKindChoice = commandKindAnswer?.choice as TurnCommandKind | undefined;
  const commandKindConfidence = commandKindAnswer?.confidence ?? 0;
  const commandKind = commandKindChoice
    && ["new_request", "correction", "decision", "priority_change", "status", "question", "cancel", "general"].includes(commandKindChoice)
    && commandKindConfidence >= predicateThreshold("chat_turn_command_kind")
    ? commandKindChoice
    : null;
  const grant = result.answers[grantQuestion.id];
  const grantLikely = (grant?.probability ?? 0) >= predicateThreshold("chat_preparation_grant", "room_review");
  const prepActions = prepQuestions.flatMap((question, index) => {
    const resultAnswer = result.answers[question.id];
    const kind = resultAnswer?.choice;
    return (kind === "prepare" || kind === "cancel" || kind === "pause") && (resultAnswer?.confidence ?? 0) >= predicateThreshold("chat_preparation_action")
      ? [{ kind, remitId: remits[index].id, sourceSpan: message } satisfies PreparationReading] : [];
  });
  const preparation = prepActions.length === 1 ? parsePreparationReading(prepActions[0], message, remits) : null;
  const uncertainAction = prepQuestions.some(question => {
    const value = result.answers[question.id];
    return value?.choice && value.choice !== "none" && (value.confidence ?? 0) < predicateThreshold("chat_preparation_action");
  });
  const preparationUncertain = remits.length > prepQuestions.length || grantLikely || prepActions.length > 1 || uncertainAction || (prepActions.length === 1 && !preparation);
  return { route, confidence: answer.confidence, source: "jev", preparation, preparationUncertain,
    // A confident route cannot establish an uncertain delegation owner.
    decided: !preparationUncertain && answer.confidence >= predicateThreshold("chat_turn_route") && (route !== "delegate" || (domain !== null && domain !== "general")),
    domain, domainConfidence, commandKind, commandKindConfidence, needsCode, skill: best?.name ?? null, raise: raised?.id ?? null,
    evidence: { input: state, judgments: result.answers, model: result.model, latencyMs: result.latencyMs,
      policyVersion: [questionFingerprint("chat_turn_route"), questionFingerprint("chat_turn_domain"), questionFingerprint("chat_turn_command_kind")].join(":") },
  };
}

/** Tools that change a codebase; out of reach on a turn that isn't about code. */
export const CODE_CHANGES = new Set(["edit_file", "write_file"]);

/**
 * On a turn about a project rather than its code ("stuck on the CleanX
 * launch"), Flyd may look in the repo but not change it: the edit tools are
 * out of sight, and a shell command that goes into one of his repos or runs
 * git is stopped unless it only looks.
 */
export function offCode(codeTurn: boolean, name: string, input: Record<string, unknown>, repoRoots: string[]): string | null {
  if (codeTurn) return null;
  const why = "Skipped (not this turn): he's talking about the project, not asking for a change to its code. Read whatever answers him, but don't edit anything or run its scripts.";
  if (CODE_CHANGES.has(name)) return why;
  if (name !== "bash" || isLookup(name, input)) return null;
  if (String(input.repo ?? "").trim()) return why;
  const command = String(input.command ?? "");
  if (/(?:^|[\s;&|(])git\s/.test(command)) return why;
  return repoRoots.some((root) => root && command.includes(root)) ? why : null;
}

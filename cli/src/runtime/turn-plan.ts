import { cosEnabled } from "../command/cos/enabled.js";
import { handoffFor, isTeam, replyWords, reportsProblem, TEAMS, TURN_DOMAINS, type TurnDomain } from "../command/cos/routing.js";
import { parsePreparationReading, type PreparationReading, type RemitSummary } from "./preparation-reading.js";
import { evaluatePredicates, JEV_PINNED_MODEL, projectJevState } from "../cognition/system-one/jev.js";
import { familyEgress, predicateThreshold, questionFor, questionFingerprint } from "../cognition/system-one/registry.js";
import type { RoutingTrace } from "./routing-learning.js";
import { classifyToolCall, isLookup, type ActionCategory } from "./tool-policy.js";

// What kind of turn this is, decided once before the loop and enforced by
// the harness, not argued out by the model mid-loop.
//
// Every recurring chat failure had the same shape: the model was handed all
// ~23 tools and a long list of rules that pull against each other ("make the
// edit yourself" / "hand substantial work to the crew"; "act now" / "ask when
// it's ambiguous"; "never just comment" / "stop when you've answered"), and it
// resolved the conflict differently each time. So it explored a feature it
// should have handed off, spawned a background job to answer a sum, burned
// fifteen tool calls on a question it should have asked back, and answered
// "anything I should know?" with a single line.
//
// Reading the room already works out what George needs. The plan turns that
// reading into a contract for the turn: a route that decides which tools are
// on the table and what they may do, a budget sized to the route, and the
// points the reply must cover. Rules the harness enforces no longer have to
// live in the prompt, where they only compete.

export type TurnRoute = "answer" | "clarify" | "act" | "delegate";

export const TURN_ROUTES: TurnRoute[] = ["answer", "clarify", "act", "delegate"];

// The team list, problem reports and his reply words are cos/routing.ts's; re-exported for the turn's readers.
export { replyWords, reportsProblem, TEAMS, type TurnDomain };

/** What a clarify reading is missing: a fact (a lookup, or something the crew can get) or a preference (only George knows). */
export type ClarifyGap = "fact" | "preference";
export const CLARIFY_GAPS: ClarifyGap[] = ["fact", "preference"];

/**
 * Questions of fact are never George's. A clarify reading whose gap is a fact is rerouted here, in the harness: a
 * request to do something is handed off to whoever can get the fact and do the work; anything else is answered by
 * looking it up (or passing the question on). Only a preference gap, or an untagged one, still asks him.
 */
export function settleClarify(route: TurnRoute, gap: ClarifyGap | null | undefined, need?: string): TurnRoute {
  if (route !== "clarify" || gap !== "fact") return route;
  return need === "do" ? "delegate" : "answer";
}

/**
 * A problem he reports is to be sorted, not guessed at or bounced back to him as a question: a reading of answer or
 * clarify becomes act, so Flyd investigates with its tools in this turn (and hands bigger work off). Delegate stays.
 */
export function settleProblem(route: TurnRoute, message: string): TurnRoute {
  return (route === "answer" || route === "clarify") && reportsProblem(message) ? "act" : route;
}

export interface TurnBudget { iterations: number; toolCalls: number }

/** Private notes weighed per turn; the rest wait for a turn they fit. */
export const MAX_NOTES = 10;

/** How the route was decided: Jev when it's sure (~0.3s), else the LLM room reading (~10s, only with FLYD_ROOM=1). */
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
  /** What the reply must address: the turn's done_when. */
  cover: string[];
  /** Tools kept out of sight on this route; null keeps only the hand-offs in sight. */
  hidden: Set<string> | null;
  /** Action categories a call may have on this route. */
  allows: Set<ActionCategory>;
  /** Tools allowed on this route even though they start work (the hand-offs). */
  handoffs: Set<string>;
  /** Tools a hand-off turn may look something up with before it hands over; their changing calls stay off. */
  lookups?: Set<string>;
  budget: TurnBudget | null;
  instruction: string;
  /**
   * A short reply ("yes", a choice pick, "thanks"): the light path. The route
   * and its hand-offs stay as they are, so the reply reaches the same place;
   * the turn gets at most one tool call and two rounds, and no repo context.
   */
  light?: boolean;
}

// Looking things up is always fine. Tools that can only change things are
// hidden on routes that shouldn't change anything, so the model isn't
// tempted; tools with a read action (todos list, schedule list, reminders
// list) stay visible and the gate stops their writes.
const CHANGE_ONLY = ["whatsapp_draft", "whatsapp_send", "email_draft", "drive_compose", "edit_file", "write_file", "remember", "speaking_style", "background_task", "start_coding_task", "start_knowledge_task", "start_design_task", "pass_on_question"];
const HANDOFFS = ["background_task", "start_coding_task", "start_knowledge_task", "start_design_task"];
// What a hand-off may check first, so the brief names the right thing instead of guessing it. Left to explore, the
// model reads until its budget runs out and never hands off, so the last calls are always kept for the hand-off.
const LOOKUPS = ["recall", "read_file", "grep", "list_files", "git_log", "bash"];
const MAX_LOOKUPS = 3;
// A question Flyd can't answer from what it can look up goes to the agent who
// can (code and repos to the coding boss, research to the knowledge boss) in
// the same turn, rather than an offer to look that leaves him to ask again.
// The agent answers and changes nothing, so an answer turn still can't.
const PASS_ON = ["pass_on_question"];
// George telling Flyd about his own work ("I'm not working on X anymore"):
// recording it is hearing him, not changing anything, so wherever the tool is
// in sight its correction runs. Blocked, the model went hunting through mail
// and the shell for the same thing.
// Him saying a card is old is the same: retiring it keeps the promise to stop raising it, on any turn that hears it.
// So is him telling Flyd a fact about himself or his people ("nope, Singaporean",
// "Erica" after "what's her name?"): those turns read as answers, and with
// remember out of sight the fact was lost while Flyd said "Got it".
const HEARS_HIM = new Set(["work_model", "retire_card", "remember"]);
// What an answer or a question back must still do when he tells Flyd something about his life.
const KEEP_WHAT_HE_SAYS = "If he tells you or corrects a fact about himself, his life or his people, save it with remember in this turn as one self-contained sentence in his terms (\"George's wife Erica is Singaporean\"), then confirm it in a few words (\"Noted.\") as you reply.";

// A short reply is his answer to what was just said or asked: a yes or no, a
// pick from the options offered, or an acknowledgement.
const YES_PARTS = [
  "y(?:es|eah|ep|up|a)?", "sure", "ok(?:ay)?", "k+", "fine", "correct", "right", "exactly", "absolutely", "definitely", "please",
  "go(?: ahead| for it)?", "do it", "do that", "sounds good", "looks good", "lgtm", "perfect", "great", "cool", "nice", "good", "agreed", "approved?", "ship it", "that one", "this one",
];
const SHORT_REPLY_PARTS = [
  ...YES_PARTS,
  // no
  "no", "nope", "nah", "not now", "not yet", "later", "skip(?: it)?", "leave it", "never ?mind", "cancel(?: it)?", "don'?t",
  // acknowledgements
  "thanks", "thank you", "thx", "ty", "cheers", "got it", "noted", "understood", "will do", "ack", "all good", "fair enough", "makes sense",
  // choice picks
  "(?:option|choice|number|no\\.?|#) ?\\d{1,2}", "\\d{1,2}", "[a-d]", "(?:the )?(?:first|second|third|fourth|last|other|former|latter)(?: one| option)?",
  "both", "neither", "either", "all(?: of them)?", "none(?: of them)?",
];
const pair = (first: string[]): RegExp => new RegExp(`^(?:${first.join("|")})(?:[\\s,.!]+(?:${SHORT_REPLY_PARTS.join("|")}))?$`, "i");
const SHORT_REPLY = pair(SHORT_REPLY_PARTS);
const APPROVAL = pair(YES_PARTS);
// Flyd offering to do something ("Want me to check your calendar and draft the reply?").
const OFFERS_WORK = /\b(?:(?:do you |would you )?want me to|would you like me to|shall i|should i|i can(?!['’]|not)|i could|happy to|let me know if you(?:'d)? (?:like|want) me to)\b/i;

/**
 * True for a short reply that takes the light path: a yes/no, a choice pick
 * or an acknowledgement, alone or with one more ("yes, thanks"), including his
 * reply to a question Flyd or FirstMate put to him. Anything with more to say
 * ("no, make it blue") is not one, and nor is a yes to work Flyd just offered
 * (`previous`, Flyd's last line): the work he approved needs the full loop.
 */
export function isShortReply(message: string, previous?: string): boolean {
  const said = replyWords(message);
  const words = said.replace(/[\p{Extended_Pictographic}\uFE0F]+/gu, " ").replace(/[.!?…]+$/u, "").replace(/\s+/g, " ").trim();
  const offered = previous !== undefined && OFFERS_WORK.test(previous);
  // A thumbs-up on its own is a yes.
  if (!words) return !offered && said.length > 0 && said.length <= 8;
  return words.length <= 40 && SHORT_REPLY.test(words) && !(offered && APPROVAL.test(words));
}

/** The light path's ceiling: a tool call to carry the reply where it goes, then the line back to him. */
export const LIGHT_BUDGET: TurnBudget = { iterations: 2, toolCalls: 1 };

function lightPlan(plan: TurnPlan): TurnPlan {
  return {
    ...plan,
    light: true,
    // Its one call carries the reply where it goes.
    lookups: undefined,
    budget: plan.budget
      ? { iterations: Math.min(plan.budget.iterations, LIGHT_BUDGET.iterations), toolCalls: Math.min(plan.budget.toolCalls, LIGHT_BUDGET.toolCalls) }
      : LIGHT_BUDGET,
    instruction: `${plan.instruction} His message is a short reply to what was just said or asked: take it as that answer. If it settles something that goes elsewhere, pass it on in one step; then reply in a line. Don't research or reopen the question.`,
  };
}

/**
 * The plan for a turn. `unattended` runs (background jobs, the agenda) are the
 * work itself, so they always act. A `shortReply` takes the light path.
 */
export function planTurn(reading: Pick<RouteReading, "route" | "source" | "domain"> | null, cover: string[] = [], options: { unattended?: boolean; shortReply?: boolean; statusQuestion?: boolean } = {}): TurnPlan | null {
  const plan = cosPlan(basePlan(reading, cover, options), options.statusQuestion === true);
  return plan && options.shortReply ? lightPlan(plan) : plan;
}

function cosPlan(plan: TurnPlan | null, statusQuestion = false): TurnPlan | null {
  if (!plan || !cosEnabled()) return plan;
  if (statusQuestion && plan.route === "answer") {
    return {
      ...plan,
      handoffs: new Set(["tell_work"]),
      hidden: new Set([...(plan.hidden ?? []), "hand_off"]),
      instruction: "He is asking where work he handed off stands. Answer from the index of his work; call work_status with a piece's id when its line is not enough. For each piece he asked about, say in plain words whether it is done, working or not started, and what happens next. Anything recorded days ago is history: say when it is from. Start nothing new and promise nothing new. " + KEEP_WHAT_HE_SAYS,
    };
  }
  // With the Chief of Staff on, every route hands work over with hand_off, never managing it itself.
  return {
    ...plan,
    // tell_work passes his word on to work under way; it changes nothing of his, so every route may use it.
    handoffs: new Set([...(plan.handoffs.size ? ["hand_off"] : []), "tell_work", "responsibility"]),
    instruction: (plan.route === "delegate" ? "If George explicitly entrusts an ongoing area or project to Flyd (look after/own/take care of), call responsibility(action=assign) with one accountable leader and exact subject, rather than creating a one-off hand_off. For an ordinary one-off task use hand_off as usual. If George explicitly schedules one read-only review of an already owned area, call responsibility(action=checkpoint, due_at=ISO future time) and do not invent a schedule, a recurring cadence, or another effect grant. A standing responsibility never grants new source access, external sends or effect permissions. " : "To answer who owns a standing area, use responsibility(action=list/status); to pause or revoke one he specifically names, use responsibility with his explicit wording. A user-requested, dated read-only check of a standing area uses responsibility(action=checkpoint, due_at=ISO time), not a new recurring scheduler. ") + plan.instruction
      .replace("pass it on in this turn with pass_on_question, then give a short natural acknowledgment only if useful; do not explain the handoff", "hand it off in this turn with hand_off, send no holding line or unprompted defensive statement; the result will answer him")
      .replace("pass it on in this turn with pass_on_question", "hand it off in this turn with hand_off")
      .replace("goes to start_coding_task or background_task instead", "goes to hand_off instead")
      .replace("to start_coding_task with the project's repo when it touches one of his projects (the crew can send email through the project's own mailer and look figures up in its data), else to background_task", "with hand_off (a team can send email through a project's own mailer and look figures up in its data)"),
  };
}

function basePlan(reading: Pick<RouteReading, "route" | "source" | "domain"> | null, cover: string[], options: { unattended?: boolean }): TurnPlan | null {
  if (options.unattended || reading === null) return null;
  const { route, source } = reading;
  const domain = reading.domain ?? null;
  switch (route) {
    case "answer":
      return {
        route, source, cover, allows: new Set(["read"]), handoffs: new Set(PASS_ON), budget: null,
        hidden: new Set(CHANGE_ONLY.filter((name) => !PASS_ON.includes(name) && !HEARS_HIM.has(name))),
        instruction: "This turn is an answer. Look up what you need with your tools now, then answer him in full. Never offer to look something up or ask whether to: look. If your tools can't get the answer, pass it on in this turn with pass_on_question, then give a short natural acknowledgment only if useful; do not explain the handoff. Don't start work or change anything; if doing something beyond his ask would clearly help, offer it in one line. Never ask whether to take the obvious next step of what he asked. " + KEEP_WHAT_HE_SAYS,
      };
    case "clarify":
      return {
        route, source, cover, allows: new Set(["read"]), handoffs: new Set(), budget: { iterations: 3, toolCalls: 2 },
        hidden: new Set(CHANGE_ONLY.filter((name) => !HEARS_HIM.has(name))),
        instruction: `What he wants isn't clear enough to act on. Ask one short question about what he means. Offer options only if the conversation points to them; never invent any. Don't research first. ${KEEP_WHAT_HE_SAYS}`,
      };
    case "delegate":
      // With the Chief of Staff on, Flyd hands the work over whole: the CoS chooses the team and writes the brief.
      if (cosEnabled()) {
        return {
          route, source, cover, allows: new Set(), handoffs: new Set(["hand_off"]), lookups: new Set(LOOKUPS), budget: { iterations: 5, toolCalls: 5 }, hidden: null,
          instruction: "This is work to hand off now, not to do or research inline. If you aren't sure which project, person or thing he means, look it up first in a call or two; never guess it. Otherwise hand it to his Chief of Staff with hand_off in your first step: his exact words, and what you know that the brief needs (project, people, taste, urgency). Then acknowledge the accepted work only if useful, in one natural sentence, and only after hand_off has returned Work recorded; never say you will fix or look into it when you have not handed it off. Do not narrate delegation or management. A message about work already under way goes to tell_work instead.",
        };
      }
      // Reading the code is the crewmate's job, not the dispatcher's: given
      // repo tools, the model explores until its budget runs out and never
      // hands off. So the only tools here are the hand-offs, and one call.
      return {
        route, source, cover, allows: new Set(), handoffs: isTeam(domain) ? new Set([handoffFor(domain)]) : new Set(HANDOFFS),
        budget: { iterations: 3, toolCalls: 2 },
        hidden: null,
        instruction: "This is work to hand off now, not to do or research inline: whoever takes it reads the code and does the work. Turn what he asked into a clear outcome and done_when points that can be checked, in his terms, and hand it off in your first step: a change to code in one of his repos goes to start_coding_task (repo = that project's path); substantial research, retrieval, fact-checking or synthesis goes to start_knowledge_task; a design lab, N versions or a redesign of a page, screen or component goes to start_design_task; other one-off work goes to background_task. Acknowledge briefly only when useful; do not narrate delegation, staff, or what will be reported.",
      };
    case "act":
      return {
        // A few quick steps; past this it should have been handed off.
        route, source, cover, allows: new Set(["read", "local", "outward", "destructive"]), handoffs: new Set(HANDOFFS), budget: { iterations: 10, toolCalls: 12 },
        hidden: new Set(),
        instruction: "He wants this done. Do it with the tools, check it worked, then tell him in a line or two. When he reports a problem, investigate it now rather than guessing: say what you checked and what you found, fix it if you can, and ask him only for what no tool of yours or the crew's can find out. Carry out the obvious next step of his ask too and say so; never ask whether to. A change to code in a repo, or anything bigger than a few quick steps, goes to start_coding_task or background_task instead. If your own tools can't do it (no account connected, a step blocked, figures you can't see), his ask is the go-ahead: hand the whole job over in this turn, to start_coding_task with the project's repo when it touches one of his projects (the crew can send email through the project's own mailer and look figures up in its data), else to background_task, and tell him it's being done. Never tell him you can't, never ask his approval for what he just asked for, and never ask him for figures the crew can look up.",
      };
  }
}

/** The tools the model sees on this turn. */
export function visibleTools<T extends { name: string }>(tools: T[], plan: TurnPlan | null): T[] {
  if (!plan) return tools;
  if (plan.hidden === null) return tools.filter((tool) => plan.handoffs.has(tool.name) || plan.lookups?.has(tool.name));
  return plan.hidden.size ? tools.filter((tool) => !plan.hidden!.has(tool.name)) : tools;
}

/**
 * The gate for one call: null to run it, or the reason it's off this turn.
 * Hiding a tool is a nudge; this is the rule (a bash that writes is still bash).
 * `called` is how many tool calls the turn has made, so a hand-off turn stops looking while it can still hand off.
 */
export function offRoute(plan: TurnPlan | null, name: string, input: Record<string, unknown>, called = 0): string | null {
  if (!plan) return null;
  if (plan.handoffs.has(name)) return null;
  if (HEARS_HIM.has(name) && plan.hidden !== null) return null;
  // His answer to a held-memory check Flyd raised: settling it is hearing him, on any route.
  if (name === "remember" && (input.action === "confirm" || input.action === "dismiss" || String(input.action).startsWith("reminder_"))) return null;
  const category = classifyToolCall(name, input);
  if (plan.allows.has(category)) return null;
  if (plan.lookups?.has(name) && isLookup(name, input)) {
    return called < MAX_LOOKUPS ? null : "Skipped (not this turn): that's enough looking. Hand it off now with what you have.";
  }
  const why = plan.route === "delegate"
    ? "this turn hands the work off; whoever takes it does the reading. Use the visible domain handoff now with an outcome and done_when points."
    : "this turn is for answering him, not changing anything. Offer it in one line; he'll say if he wants it.";
  return `Skipped (not this turn): ${why}`;
}

export function planBrief(plan: TurnPlan): string {
  return [
    `This turn: ${plan.instruction}`,
    plan.cover.length ? `Your reply must cover, however short it is:\n${plan.cover.map((point) => `- ${point}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

/** A plan's budget never loosens the default one; it only tightens it. */
export function planBudget<B extends TurnBudget>(defaults: B, plan: TurnPlan | null): B {
  if (!plan?.budget) return defaults;
  return { ...defaults, iterations: Math.min(defaults.iterations, plan.budget.iterations), toolCalls: Math.min(defaults.toolCalls, plan.budget.toolCalls) };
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

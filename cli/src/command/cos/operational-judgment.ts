import { createHash } from "node:crypto";
import { evaluateExecutivePredicates, type DecisionModelOptions } from "../../cognition/system-one/decision-provider.js";
import { familyEgress, questionFor } from "../../cognition/system-one/registry.js";
import { projectJevState } from "../../cognition/system-one/jev.js";
import type { PredicateEvaluation } from "../../cognition/system-one/types.js";
import type { DomainId } from "../types.js";
import { ROUTINE_GIT_RULE, routineGitStep } from "../../lib/routine-git.js";

/**
 * A question that arrived from a domain is a request for CoS judgment, not
 * proof that George needs to decide. Model outputs can suggest tactics but
 * cannot authorize external or destructive effects.
 */
export interface OperationalQuestion {
  domain: DomainId;
  goal: string;
  question: string;
  options: string[];
  recommendation?: string;
  evidenceRefs: string[];
  /** One question already sent back to the boss is not a new permission. */
  previousResolution?: boolean;
  /** The outgoing screen already held it as an implementation call (council/standard.ts). */
  screenedInternal?: boolean;
  /** From work Flyd or its Chief of Staff started itself, under its own authority. */
  selfStarted?: boolean;
}
export type OperationalDisposition =
  | { kind: "internal"; message: string; reason: string; judgment?: PredicateEvaluation }
  | { kind: "reason"; reason: string; judgment?: PredicateEvaluation }
  | { kind: "escalate"; reason: string; judgment?: PredicateEvaluation };

const PROTECTED = /\b(?:merge|push(?!\s+back\b)|publish|post publicly|deploy|release to production|purchase|pay|payment|transfer money|invoice|charge|send (?:an? )?(?:email|message|whatsapp)|email (?:a|the|him|her|them)|whatsapp|contact (?:a|the|him|her|them)|delete|destroy|erase|revoke|credentials?|password|access token|secret key|permission|security|authorize|approval|sign[- ]?off|contract|legal|liability|personal data)\b/i;
const PERSONAL = /\b(?:george(?:'s|’s)? (?:personal|taste|preference|decision|choice)|only george|his own word|personal preference|subjective brand direction|client promise)\b/i;
/** What is genuinely George's even on Flyd's or CoS's own request: taste, his name, people, money, security, outward effects. */
const GEORGE_OWNED = /\b(?:prefer(?:ence|s|red)?|favourite|favorite|would you rather|taste|byline|brand name|product name|studio name|company name|your name|george(?:'s|’s)? name|which name|choose a name|pick a name|name (?:on|for) (?:it|the\b)|people|person|who should|which person|customer|client|supplier|vendor|partner|spend|spending|buy|buying|price|pricing|cost|costs|budget|refund|subscri\w*|renew\w*|invoice\w*|charge\w*|purchase\w*|pay|paying|payment\w*)\b|[$£€]\s?\d/i;
/** Linking, signing in to or granting access to an account or a device: always his own word. */
const ACCOUNT = /\b(?:link(?:ing)?|connect(?:ing)?|pair(?:ing)?|sign(?:ing)? in|log(?:ging)? in|grant(?:ing)?|re-?authori[sz](?:e|ing))\b[^.?!]{0,60}\b(?:accounts?|inbox|mailbox|calendar|contacts|whatsapp|telegram|gmail|icloud|phone|device)\b(?!\s+(?:page|screen|view|module|component|form|menu|table|model|api))/i;
const INTERNAL = /\b(?:test|lint|typescript|library|framework|package|implementation|function|component|layout|code|refactor|bug|fix|build|module|dependency|migration|coverage|review|debug|research|method|approach|design iteration|style rules|visual hierarchy)\b/i;

function questionText(question: OperationalQuestion): string {
  return [question.question, ...question.options, question.recommendation ?? ""].join(" ");
}

/** A coding ask that is only a plain go-ahead for a routine git step on George's own finished work. */
export function routineCodingStep(question: OperationalQuestion): boolean {
  // "Needs George's approval to push" is the very ask the rule settles, so his approval alone keeps nothing his.
  return question.domain === "coding" && question.options.length < 2 && !PERSONAL.test(questionText(question))
    && routineGitStep(question.question, "", [...question.options, question.recommendation ?? ""].join(" "));
}

/** Deterministic veto wins over any judgment provider's confidence. Routine git on his own green work is Flyd's or CoS's even when it started the work. */
export function protectedOperationalQuestion(question: OperationalQuestion): boolean {
  if (question.domain === "life") return true;
  if (routineCodingStep(question)) return false;
  const text = questionText(question);
  return PROTECTED.test(text) || PERSONAL.test(text) || ACCOUNT.test(text);
}

/** A decision only George can make, even on Flyd's or CoS's own request. Pure. */
export function georgeOwnedDecision(question: Pick<OperationalQuestion, "domain" | "goal" | "question" | "options" | "recommendation">): boolean {
  if (question.domain === "life") return true;
  if (routineCodingStep(question as OperationalQuestion)) return false;
  const text = questionText(question as OperationalQuestion);
  return PROTECTED.test(text) || PERSONAL.test(text) || ACCOUNT.test(text) || GEORGE_OWNED.test(text);
}

/**
 * A question nobody may answer in George's name: one that is protected, or turns on his taste, money, name or people
 * without being about the implementation. It is put to him as asked, before any judgment or standing rule. Pure.
 */
export function onlyGeorgeAnswers(question: OperationalQuestion): boolean {
  return protectedOperationalQuestion(question) || (georgeOwnedDecision(question) && !INTERNAL.test(questionText(question)));
}

function routineRuleMessage(): string {
  return `George's standing rule settles this: ${ROUTINE_GIT_RULE} Go ahead: merge the finished, green work into main and push it to his GitHub, then report it done. Do not ask him about pushing or GitHub. This covers only that; anything that deploys, goes live, deletes or force-pushes still comes back.`;
}

/** Flyd's or CoS's own answer to a FirstMate hand-back on the work it started itself: approve the routine step or settle the internal choice. */
export function flydOwnCallMessage(question: Pick<OperationalQuestion, "domain" | "goal" | "question" | "options" | "recommendation">): string {
  if (routineCodingStep(question as OperationalQuestion)) return routineRuleMessage();
  const option = question.recommendation && question.options.includes(question.recommendation) ? question.recommendation : undefined;
  return (option
    ? `This is an internal implementation or process call inside Flyd and the Chief of Staff's own authority, not one for George. Flyd decides it: go with your recommendation ${option}.`
    : "This is an internal implementation or process call inside Flyd and the Chief of Staff's own authority, not one for George. Flyd decides it: choose the soundest option within the original request.")
    + " Carry it out, verify it, and reply with the outcome. Do not ask George for this. This instruction grants no permission to deploy, publish, send, pay, delete or change security or access.";
}

function short(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function operationalQuestionKey(input: OperationalQuestion): string {
  return createHash("sha256").update([
    input.domain,
    input.question.trim().toLowerCase(),
    ...input.options.map((o) => o.trim().toLowerCase()),
  ].join("\u0000")).digest("hex").slice(0, 24);
}

export interface OperationalJudgeOptions {
  evaluate?: typeof evaluateExecutivePredicates;
  model?: DecisionModelOptions;
}

/**
 * Make a bounded internal choice. If there is no supported/grounded answer,
 * request evidence from the domain rather than passing technical admin up.
 * A repeat of the same request is for Flyd's stronger reasoning path.
 */
export async function judgeOperationalQuestion(input: OperationalQuestion, deps: OperationalJudgeOptions = {}): Promise<OperationalDisposition> {
  // Settled by George's standing rule in code, with or without a decision model:
  // no provider's abstention can turn a routine push into his question.
  if (routineCodingStep(input)) {
    return {
      kind: "internal",
      message: routineRuleMessage(),
      reason: "routine git step under George's standing rule",
    };
  }
  if (onlyGeorgeAnswers(input)) {
    return { kind: "escalate", reason: "requires scoped authorization or personal judgment" };
  }
  const contextual = [input.goal, input.question, ...input.options].join(" ");
  if (!input.screenedInternal && !INTERNAL.test(contextual) && input.domain !== "knowledge") {
    return { kind: "escalate", reason: "no evidence this is an internal technical choice" };
  }
  if (input.previousResolution) {
    return { kind: "reason", reason: "the domain could not resolve the same internal choice after an instruction" };
  }

  const suggested = input.recommendation && input.options.includes(input.recommendation)
    ? input.recommendation : undefined;
  const state = projectJevState({
    source_kind: "domain_question",
    source_state: input.domain,
    summary: short(input.goal, 300),
    question: short(input.question, 500),
    options: input.options.map((o) => short(o, 160)).slice(0, 6),
    goal_context: "Resolve internal technical implementation questions within the accepted objective; do not authorize external effects.",
    evidence_refs: input.evidenceRefs.slice(0, 12),
  });
  const result = await (deps.evaluate ?? evaluateExecutivePredicates)(
    state,
    [questionFor("cos_operational_disposition")],
    deps.model,
    familyEgress("executive"),
  ).catch(() => undefined);
  const choice = result?.answers.cos_operational_disposition;
  const confident = result?.ok && choice?.confidence !== undefined && choice.confidence >= 0.75
    && choice.probability >= 0.75;
  if (confident && choice.choice === "escalate_to_flyd") {
    return { kind: "reason", reason: "fast judgment found a strategically consequential issue", judgment: result };
  }

  const decide = Boolean(confident && choice.choice === "use_recommendation" && suggested);
  const instruction = decide
    ? "CoS resolves the internal implementation choice: " + short(suggested!, 240) + ". Proceed and verify the result."
    : "CoS owns this implementation choice. Investigate the relevant evidence, choose the soundest internal approach and continue; report a verified result. Do not ask George for a test, library, coding or design-method choice.";
  // No model access or an abstention doesn't delegate power to a guessed option.
  return { kind: "internal", message: instruction + " This instruction grants no permission to push, merge, deploy, send, pay or delete.", reason: decide ? "grounded internal recommendation" : "internal investigation required", ...(result ? { judgment: result } : {}) };
}

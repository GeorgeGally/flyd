// One brain: the stages every turn goes through, whichever surface George used.
//
// Chat (respondToConversation) runs all of them and answers with tools. The
// overlay (/manifest, INVOKED text/voice) and LIVE's flyd_resolve_intent run
// the same stages and hand the result to resolve.ts, which stays the output
// adapter that shapes the answer into native/augment/compose/task outcomes
// for the Swift adapter. So the same SOUL, the same route reading, the same
// knowledge and private notes, the same skill pick and the same receipt
// shape stand behind an answer wherever he asked.
//
//   routeTurn            Jev's ~0.3s route/skill/note reading
//   settleReading        that reading, or a plain answer when Jev isn't sure
//   turnExtras           the one skill and the one note that ride this turn
//   turnBriefParts       what the answer is told about this turn
//   finishInFlydsVoice   narration and ruled-out phrases cut before he sees it

import { decisionPolicyVersion } from "../lib/decision-policy.js";
import type { RemitSummary } from "./preparation-reading.js";
import { privateNotes, type PrivateNote } from "./room-context.js";
import { safeRoutingValue, type RoutingTrace } from "./routing-learning.js";
import { loadSkills, seedSkills, skillPromptBlock, type Skill } from "./skills.js";
import { planBrief, planTurn, routeWithJev, settleProblem, type RouteReading, type TurnPlan } from "./turn-plan.js";
import { retiredPhrasesIn, stripInternalNarration, stripRetiredPhrases } from "./honesty-check.js";

export type TurnHistory = Array<{ role: "user" | "assistant"; content: string }>;
export type FastRouteReading = RouteReading & { decided: boolean; needsCode?: boolean | null; skill?: string | null; raise?: string | null };
export type RouteTurn = (message: string, history: TurnHistory, notes?: Array<{ id: string; text: string }>, remits?: RemitSummary[]) => Promise<FastRouteReading | null>;
export type TurnReading = Pick<RouteReading, "route" | "source" | "domain">;
/** Where George asked. Chat has tools; the overlay and LIVE answer through resolve.ts. */
export type TurnSurface = "chat" | "overlay" | "live";

/** Jev's route, skill and note reading; null under tests or without a key. */
export async function defaultRouteTurn(message: string, history: TurnHistory, notes: Array<{ id: string; text: string }> = [], remits: RemitSummary[] = []): Promise<FastRouteReading | null> {
  if (process.env.VITEST) return null;
  try { seedSkills(); } catch { /* skills are optional */ }
  return routeWithJev(message, history, loadSkills().filter((skill) => skill.name !== "ux-psychology"), notes, remits);
}

export interface TurnReadingInput {
  /** What George said, verbatim (the routing trace's input). */
  message: string;
  history: TurnHistory;
  now: Date;
  fast: FastRouteReading | null;
  unattended: boolean;
  sessionId: string;
}

/** Stage 2: what Jev made of the message, as the kind of reply that fits; an answer when it was not sure. No second model is asked. */
export function settleReading(input: TurnReadingInput): { reading: TurnReading | null; routingTrace?: RoutingTrace } {
  const { fast, unattended } = input;
  const settled: TurnReading | null = fast?.decided ? fast : unattended ? null : { route: "answer" as const, source: "llm" as const };
  // A problem he reports is investigated and sorted, never guessed at or turned back on him as a question.
  const reading: TurnReading | null = settled && { ...settled, route: settleProblem(settled.route, input.message) };
  if (!reading || unattended || process.env.FLYD_ROUTING_LEARNING === "0") return { reading };
  return {
    reading,
    routingTrace: {
      version: 1, surface: "runtime", at: input.now.toISOString(), sessionId: input.sessionId,
      input: safeRoutingValue({ ...(fast?.evidence?.input ?? {}),
        message: input.message,
        ...(fast?.decided ? { conversation_recap: fast.evidence?.input.conversation_recap ?? input.history.slice(-4) } : {}),
      }) as Record<string, unknown>,
      contextComplete: true, policyVersion: [fast?.evidence?.policyVersion ?? "jev-unavailable", decisionPolicyVersion() ?? "baseline"].join(":"),
      observed: { route: reading.route, ...(fast?.decided && fast.domain ? { domain: fast.domain } : {}) },
      source: fast?.decided ? "jev" : "answer_after_failure",
      ...(fast ? { confidence: fast.confidence, judgments: fast.evidence?.judgments, model: fast.evidence?.model } : {}),
      models: { ...(fast?.evidence?.model ? { jev: fast.evidence.model } : {}) },
      ...(fast && fast.confidence > 0 ? { candidate: { route: fast.route, ...(fast.domain ? { domain: fast.domain } : {}) } } : {}),
      latencyMs: fast?.evidence?.latencyMs ?? 0,
      ...(!fast?.decided ? { fallbackReason: fast ? "uncertain_route_or_domain" : "jev_unavailable" } : {}),
    },
  };
}

/** Stage 3: the one skill that fits this turn and the one backstage note worth raising, if any. */
export function turnExtras(fast: FastRouteReading | null, notes: PrivateNote[], skills: () => Skill[] = loadSkills): { skill: Skill | null; fastNote: PrivateNote | null; raisedAdvisory?: string } {
  const skill = fast?.skill && fast.skill !== "ux-psychology" ? (() => { try { return skills().find((item) => item.name === fast.skill) ?? null; } catch { return null; } })() : null;
  const fastNote = fast?.raise ? notes.find((note) => note.id === fast.raise) ?? null : null;
  const raisedAdvisory = fastNote?.advisoryId;
  return { skill, fastNote, ...(raisedAdvisory ? { raisedAdvisory } : {}) };
}

/**
 * The plan's instruction where no tools are in reach. Chat's instructions
 * tell the model to look things up and hand work off with its tools; the
 * overlay and LIVE resolution has none, so the same route is said in terms
 * it can follow.
 */
export function toollessPlanBrief(plan: TurnPlan): string {
  const instruction = plan.route === "clarify"
    ? plan.instruction
    : plan.route === "answer"
      ? "This turn is an answer. Answer him in full from what you have here. Never offer to look something up or ask whether to. Don't claim to have started or changed anything; if doing something beyond his ask would clearly help, offer it in one line. Never ask whether to take the obvious next step of what he asked."
      : "He wants something done. Nothing runs from this answer: give him exactly what gets it done (the draft, the steps, or who should take it) and never claim it is done or started.";
  return planBrief({ ...plan, instruction });
}

/** Stage 4: what the answer is told about this turn: the skill's know-how, a note worth weaving in, and on the overlay and LIVE the kind of reply that fits. */
export function turnBriefParts(input: { plan: TurnPlan | null; skill: Skill | null; fastNote: PrivateNote | null }): string[] {
  return [
    input.plan ? toollessPlanBrief(input.plan) : "",
    input.skill ? skillPromptBlock(input.skill) : "",
    input.fastNote ? `Something from your own background thinking that bears on this; weave it in, in your own words, if it fits: ${input.fastNote.text}` : "",
  ].filter(Boolean);
}

/** Last stage: internal narration and phrases George has ruled out never reach him. */
export function finishInFlydsVoice(answer: string): string {
  let final = stripInternalNarration(answer).cleaned;
  // A phrase George has ruled out never reaches him: cut any a failed rewrite left behind.
  const leftover = retiredPhrasesIn(final);
  if (leftover.length) {
    console.warn(`[his-voice] cut a ruled-out phrase the rewrite left: ${leftover.join(", ")}`);
    final = stripRetiredPhrases(final);
  }
  return final;
}

export interface SurfaceTurnInput {
  surface: "overlay" | "live";
  message: string;
  history: TurnHistory;
  sessionId: string;
  now?: Date;
  routeTurn?: RouteTurn;
  skills?: () => Skill[];
}

export interface SurfaceTurn {
  /** Goes into the resolution prompt; empty when there is nothing to say. */
  brief: string;
  plan: TurnPlan | null;
  skill: string | null;
  routing?: RoutingTrace;
  raisedAdvisory?: string;
}

/**
 * The overlay's and LIVE's run of the shared stages, ahead of resolve.ts's
 * answer. It needs no retrieved memory, so it runs alongside context
 * compilation rather than after it: the one Jev call adds no serial wait.
 */
export async function prepareSurfaceTurn(input: SurfaceTurnInput): Promise<SurfaceTurn> {
  const now = input.now ?? new Date();
  const notes = await privateNotes(now).catch(() => []);
  const fast = await (input.routeTurn ?? defaultRouteTurn)(input.message, input.history, notes, []).catch(() => null);
  const { reading, routingTrace } = settleReading({ message: input.message, history: input.history, now, fast, unattended: false, sessionId: input.sessionId });
  const plan = planTurn(reading);
  const { skill, fastNote, raisedAdvisory } = turnExtras(fast, notes, input.skills);
  const brief = turnBriefParts({ plan, skill, fastNote }).join("\n\n");
  return { brief, plan, skill: skill?.name ?? null, ...(routingTrace ? { routing: routingTrace } : {}), ...(raisedAdvisory ? { raisedAdvisory } : {}) };
}

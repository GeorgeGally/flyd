// A replay case is one chat turn rebuilt exactly as production builds it, then
// scored without a model: what the assembled prompt must and must not hold, and
// what the harness does with a scripted reply or tool call. The shape is plain
// JSON, so real cases can live outside this public repository in
// ~/.flyd/evals/replay/ and run through the same code (see local.ts).

/**
 * The two ways a turn is read before it is answered. They build different
 * prompts, so every case runs on both: `sure` is Jev deciding the route,
 * `room` is the room reading Flyd falls back to when Jev is not sure.
 */
export type ReplayPath = "sure" | "room";
export const REPLAY_PATHS: readonly ReplayPath[] = ["sure", "room"];

export interface ReplayExchange {
  said: string;
  replied: string;
  minutesAgo: number;
}

/** Delegated work as the Chief of Staff keeps it. */
export interface ReplayWork {
  id: string;
  words: string;
  outcome: string;
  daysAgo: number;
  /** `delivered` work closed with a result shown in this chat; `short` work closed on an acceptance shortfall; `open` is still being briefed. */
  state: "delivered" | "short" | "open";
  /** What George was told when it closed. */
  result?: string;
}

export interface ReplayProject {
  name: string;
  what: string;
  now: string;
  facts?: string[];
  due?: string;
}

/** What Flyd knows when the turn starts. Everything is written into a throwaway home. */
export interface ReplayHome {
  /** USER.md as George would have it. */
  profile?: string;
  /** Curated memory, by section ("People", "Facts", "Who he is", …). */
  memory?: Record<string, string[]>;
  projects?: ReplayProject[];
  work?: ReplayWork[];
  /** Claims in the world model: what the topic extractor kept, or two sources that disagree. */
  claims?: Array<{ entityId: string; attribute: string; value: string; parentEntityId?: string; authority: "inferred" | "user_confirmed" }>;
  /** Corrections George made in other chats, in his words ("Lanternfish deadline is 2027-03-20"). */
  corrections?: string[];
  /** Earlier turns in the cognition store: other chats, or the agenda's and background jobs' own prompts. */
  turns?: Array<{ sessionId: string; user: string; assistant: string }>;
}

export interface ReplayReading {
  route: "answer" | "clarify" | "act" | "delegate";
  need?: "vent" | "think" | "decide" | "do" | "ask" | "chat";
  commandKind?: "new_request" | "correction" | "decision" | "priority_change" | "status" | "question" | "cancel" | "general";
  domain?: "coding" | "knowledge" | "creative" | "life" | "general";
  needsCode?: boolean;
}

export interface ReplayExpectation {
  /** Text the assembled prompt must hold. */
  shows?: string[];
  /** Text the assembled prompt must not hold. */
  hides?: string[];
  /** Text the assembled prompt must hold exactly once. */
  once?: string[];
  /** The conversation's last line before this message, as the model reads it, holds this. */
  lastLine?: string;
  /** What the router is told of the conversation holds this: Jev's recap, or the room reader's recent conversation. */
  routerSees?: string[];
  /** What the room reader is offered must not hold this (checked on the `room` path). */
  readerNeverSees?: string[];
  /** Tools the turn must put in the model's reach. */
  offers?: string[];
  /** Upper bound for system, prompt and tool definitions together, in estimated tokens. */
  maxTokens?: number;
  /** The reply George gets, word for word. */
  delivers?: string;
  /** Whether the scripted reply is sent back for an honesty rewrite. */
  rewritten?: boolean;
  /** For the case's scripted tool calls, in order: text each result must hold (any one of a list), or must not. */
  results?: Array<{ has?: string | string[]; lacks?: string }>;
}

export interface ReplayCase {
  id: string;
  /** What the case stands for, in one line. */
  about: string;
  message: string;
  exchanges?: ReplayExchange[];
  home?: ReplayHome;
  reading?: ReplayReading;
  /** The model's scripted reply. */
  answer?: string;
  /** Tool calls the scripted model makes before it replies. */
  calls?: Array<{ name: string; input: Record<string, unknown> }>;
  /** Let scripted calls change the throwaway home. Never honoured for local cases. */
  acts?: boolean;
  expect: ReplayExpectation;
  /** Paths this case fails on today. Whoever fixes it removes the path here. */
  red?: ReplayPath[];
  /** Paths the case applies to; both when absent. */
  paths?: ReplayPath[];
}

/** What one replayed turn really sent and did. */
export interface ReplayCapture {
  path: ReplayPath;
  system: string;
  prompt: string;
  tools: Array<{ name: string; description?: string }>;
  toolChars: number;
  /** The recap sent to Jev. */
  jevRecap: string;
  /** The whole prompt the room reader got; empty on the `sure` path. */
  roomPrompt: string;
  toolResults: string[];
  /** The honesty rewrite prompts asked for. */
  rewrites: string[];
  delivered: string;
  /** Times the answering model was asked; always 1, and always the scripted one. */
  modelCalls: number;
}

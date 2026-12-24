/**
 * Every Claude reply passes through here before its text is used. A reply the
 * output limit cut off, or one that holds no text (a model that spent its whole
 * budget thinking), is never passed on as if it were the answer.
 * Pure: no config, no network, so the conversation view's page code can load it.
 */

/** Distinct from a refusal: another model may answer instead. */
export class IncompleteReplyError extends Error {
  readonly code = "FLYD_INCOMPLETE_REPLY";
  constructor(message: string, readonly reason: "empty" | "cut_off") {
    super(message);
    this.name = "IncompleteReplyError";
  }
}

export function isIncompleteReply(error: unknown): error is IncompleteReplyError {
  return (error as { code?: unknown })?.code === "FLYD_INCOMPLETE_REPLY";
}

export function emptyReply(model: string): IncompleteReplyError {
  return new IncompleteReplyError(`${model} returned an empty reply`, "empty");
}

export function cutOffReply(model: string): IncompleteReplyError {
  return new IncompleteReplyError(`${model} was cut off at its output limit before it finished`, "cut_off");
}

export interface ClaudeMessageLike {
  stop_reason?: string | null;
  content?: Array<{ type?: string; text?: unknown }> | null;
}

export type ClaudeReply = { kind: "answer"; text: string } | { kind: "cut_off" };

/** The text of a Claude message's text blocks, in order. */
export function claudeText(content: ClaudeMessageLike["content"]): string {
  return (content ?? []).filter((block) => block.type === "text" && typeof block.text === "string").map((block) => block.text as string).join("");
}

/**
 * A finished Claude message read as an answer: a refusal throws, a cut-off is
 * reported so the caller can ask again with more room, and no text throws.
 */
export function readClaudeReply(message: ClaudeMessageLike, model: string): ClaudeReply {
  if (message.stop_reason === "refusal") throw new Error(`${model} declined this request`);
  // More room does not help a reply that ran out of context window.
  if (message.stop_reason === "model_context_window_exceeded") throw cutOffReply(model);
  if (message.stop_reason === "max_tokens") return { kind: "cut_off" };
  const text = claudeText(message.content);
  if (!text.trim()) throw emptyReply(model);
  return { kind: "answer", text };
}

/** The most output room a retry asks for. */
export const CLAUDE_RETRY_TOKEN_CEILING = 64_000;

/** A cut-off reply is asked for once more with three times the room, then fails. */
export async function claudeAnswer<T extends ClaudeMessageLike>(
  model: string,
  maxTokens: number,
  ask: (maxTokens: number) => Promise<T>,
): Promise<string> {
  let reply = readClaudeReply(await ask(maxTokens), model);
  if (reply.kind === "cut_off") {
    const more = Math.min(maxTokens * 3, CLAUDE_RETRY_TOKEN_CEILING);
    if (more > maxTokens) reply = readClaudeReply(await ask(more), model);
  }
  if (reply.kind === "cut_off") throw cutOffReply(model);
  return reply.text;
}

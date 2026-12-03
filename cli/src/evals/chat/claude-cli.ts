import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { claudeBinary, subscriptionEnv } from "../../command/design-claude.js";
import { withoutCacheBreak, type agentLoop } from "../../lib/llm.js";

// Eval-only: answer chat-eval prompts with the installed claude CLI on George's
// subscription (`claude-cli:<model>`), never a metered API key. Production chat
// routing never reads this file. Tools are not offered, so a case that needs a
// tool call cannot pass on this route.

const run = promisify(execFile);
const PREFIX = "claude-cli:";

export function isClaudeCliModel(model: string | undefined): boolean {
  return Boolean(model?.startsWith(PREFIX));
}

/** One text answer from `claude -p --model <name>`, with the subscription environment. */
export async function claudeCliQuery(model: string, prompt: string, system?: string, signal?: AbortSignal): Promise<string> {
  const binary = claudeBinary();
  if (!binary) throw new Error("claude CLI not found (set FLYD_CLAUDE_BIN)");
  const args = ["-p", "--model", model.slice(PREFIX.length), "--tools", "", "--no-session-persistence", ...(system ? ["--system-prompt", withoutCacheBreak(system)] : [])];
  const child = run(binary, args, { env: subscriptionEnv(), maxBuffer: 8 * 1024 * 1024, timeout: 180_000, signal });
  child.child.stdin?.end(withoutCacheBreak(prompt));
  const { stdout } = await child;
  return stdout.trim();
}

/** The agent loop with the claude CLI as the model: one tool-free completion. */
export const claudeCliAgentLoop: typeof agentLoop = async (system, userMessage, _tools, _onToolCall, model, _maxIterations, options) =>
  claudeCliQuery(model ?? `${PREFIX}sonnet`, userMessage, system, options?.signal);

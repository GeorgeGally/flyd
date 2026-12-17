import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { claudeBinary, subscriptionEnv } from "../../command/design-claude.js";
import { withoutCacheBreak, type agentLoop } from "../../lib/llm.js";

// Eval-only: answer chat-eval prompts with the installed claude CLI on George's
// subscription (`claude-cli:<model>`), never a metered API key. Production chat
// routing never reads this file. Flyd's tools are asked for in text.

const run = promisify(execFile);
const PREFIX = "claude-cli:";

export function isClaudeCliModel(model: string | undefined): boolean {
  return Boolean(model?.startsWith(PREFIX));
}

/** One text answer from `claude -p --model <name>`, with the subscription environment. */
export async function claudeCliQuery(model: string, prompt: string, system?: string, signal?: AbortSignal): Promise<string> {
  const binary = claudeBinary();
  if (!binary) throw new Error("claude CLI not found (set FLYD_CLAUDE_BIN)");
  const args = ["-p", "--model", model.slice(PREFIX.length), "--tools", "", "--safe-mode", "--no-session-persistence", ...(system ? ["--system-prompt", withoutCacheBreak(system)] : [])];
  const child = run(binary, args, { env: subscriptionEnv(), maxBuffer: 8 * 1024 * 1024, timeout: 180_000, signal });
  child.child.stdin?.end(withoutCacheBreak(prompt));
  const { stdout } = await child;
  return stdout.trim();
}

/** A call as asked for, or in the model's own markup, which it sometimes falls back to. */
const CALL = /<tool>\s*(\{[\s\S]*?\})\s*<\/tool>|<invoke name="(\w+)">([\s\S]*?)(?:<\/invoke>|<\/tool>)/g;

function readCall(call: RegExpMatchArray): { name: string; input?: Record<string, unknown> } {
  if (call[1]) return JSON.parse(call[1]) as { name: string; input?: Record<string, unknown> };
  const given = [...call[3]!.matchAll(/<parameter name="(\w+)">([\s\S]*?)<\/parameter>/g)];
  return { name: call[2]!, input: Object.fromEntries(given.map((part) => [part[1]!, part[2]!])) };
}

/** How the CLI, which is offered no tools of its own, asks for one of Flyd's. */
function toolGuide(tools: Parameters<typeof agentLoop>[2]): string {
  return [
    "\n\n# Calling tools here",
    'To call a tool, reply with nothing but one or more lines of <tool>{"name":"...","input":{...}}</tool>. The results come back in the next message. When you need no tool, reply with your answer to George and no <tool> line.',
    ...tools.map((tool) => `- ${tool.name}: ${tool.description} Input schema: ${JSON.stringify(tool.input_schema)}`),
  ].join("\n");
}

/** The agent loop with the claude CLI as the model: Flyd's own tools are asked for in text and run by the harness. */
export const claudeCliAgentLoop: typeof agentLoop = async (system, userMessage, tools, onToolCall, model, maxIterations, options) => {
  const earlier = ((options as { history?: Array<{ role: string; content: string }> } | undefined)?.history ?? [])
    .map((turn) => `[${turn.role === "user" ? "George" : "You"}]\n${turn.content}`).join("\n\n");
  let prompt = `${earlier ? `The conversation so far:\n\n${earlier}\n\n[George, now]\n` : ""}${userMessage}`;
  const rounds = Math.min(maxIterations ?? 6, 6);
  for (let round = 0; ; round += 1) {
    const last = round >= rounds - 1;
    const said = await claudeCliQuery(model ?? `${PREFIX}sonnet`, last ? `${prompt}\n\n(Answer now; no more tools.)` : prompt, tools.length && !last ? system + toolGuide(tools) : system, options?.signal);
    const calls = last ? [] : [...said.matchAll(CALL)];
    if (!calls.length) return said.replace(CALL, "").trim();
    const results: string[] = [];
    for (const call of calls) {
      let output: string;
      try {
        const { name, input } = readCall(call);
        output = `${name}: ${await onToolCall(name, input ?? {})}`;
      } catch (error) { output = `Error: ${error instanceof Error ? error.message : String(error)}`; }
      results.push(output);
    }
    prompt += `\n\n[You called]\n${calls.map((call) => call[0]).join("\n")}\n\n[Tool results]\n${results.join("\n\n")}`;
  }
};

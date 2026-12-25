import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as Array<{ params: Record<string, unknown>; options: Record<string, unknown> }>,
  replies: [] as Array<Record<string, unknown>>,
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      create: (params: Record<string, unknown>, options: Record<string, unknown> = {}) => {
        state.calls.push({ params, options });
        return state.replies.shift() ?? { stop_reason: "end_turn", content: [{ type: "text", text: "final answer" }], usage: { input_tokens: 10, output_tokens: 5 } };
      },
    };
  },
}));

import { agentLoop, agentLoopWithFailover, classifyProviderFailure, quickQuery, resetProviderCooldowns } from "../llm.js";
import { setModelRouting } from "../../runtime/model-routing.js";
import { boundedOutputTokens, boundedThinking } from "../../runtime/claude-thinking.js";
import { isIncompleteReply } from "../../runtime/claude-reply.js";
import { anthropicProvider } from "../../conversation-view/summaries.js";
import { completePrediction, predictionPrompt, type PredictionInput } from "../../conversation-view/composer-predictions.js";
import { KEYED_PROVIDERS } from "../../runtime/__tests__/keyed-providers.js";

const usage = { input_tokens: 10, output_tokens: 5 };
const thinkingOnly = (stop_reason: string) => ({ stop_reason, content: [{ type: "thinking", thinking: "" }], usage });
const tool = { name: "grep", description: "search", input_schema: { type: "object" as const, properties: {}, required: [] } };
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-llm-incomplete-"));
  vi.stubEnv("FLYD_DIR", dir);
  vi.stubEnv("FLYD_CLAUDE_SPEND_FILE", join(dir, "spend.json"));
  vi.stubEnv("FLYD_CLAUDE", "1");
  vi.stubEnv("CLAUDE_API_KEY", "claude-key");
  vi.stubEnv("COMMANDCODE_API_KEY", "");
  setModelRouting({ payPerUse: KEYED_PROVIDERS, jobs: { quick: [{ provider: "anthropic", model: "claude-sonnet-5-6" }] } });
  state.calls.length = 0;
  state.replies.length = 0;
  resetProviderCooldowns();
});

afterEach(() => {
  setModelRouting(null);
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("a one-shot Claude reply", () => {
  it("asks again with three times the room when cut off, so a JSON caller never gets half an object", async () => {
    state.replies.push(
      { stop_reason: "max_tokens", content: [{ type: "text", text: "{\"items\": [\"a\"," }], usage },
      { stop_reason: "end_turn", content: [{ type: "text", text: "{\"items\": [\"a\", \"b\"]}" }], usage },
    );
    const answer = await quickQuery("list them", { json: true });
    expect(JSON.parse(answer)).toEqual({ items: ["a", "b"] });
    expect(state.calls.map((call) => call.params.max_tokens)).toEqual([8192, 24576]);
    expect(state.calls[1]!.options.timeout).toBeGreaterThan(0);
  });

  it("fails rather than returning a reply still cut off after the retry", async () => {
    state.replies.push(
      { stop_reason: "max_tokens", content: [{ type: "text", text: "{\"items\": [" }], usage },
      { stop_reason: "max_tokens", content: [{ type: "text", text: "{\"items\": [\"a\"," }], usage },
    );
    const failure = await quickQuery("list them", { json: true }).catch((error: unknown) => error);
    expect(isIncompleteReply(failure)).toBe(true);
    expect(String(failure)).toContain("cut off");
    expect(state.calls).toHaveLength(2);
  });

  it("fails on a reply that holds only thinking, after asking again with more room", async () => {
    state.replies.push(thinkingOnly("max_tokens"), thinkingOnly("max_tokens"));
    await expect(quickQuery("summarise")).rejects.toThrow("cut off");
    expect(state.calls.map((call) => call.params.max_tokens)).toEqual([4096, 12288]);
  });

  it("treats a finished reply with no text as a failure, never an empty answer", async () => {
    state.replies.push(thinkingOnly("end_turn"));
    await expect(quickQuery("summarise")).rejects.toThrow("empty reply");
    expect(state.calls).toHaveLength(1);
  });

  it("lets the next configured model answer when one comes back empty", async () => {
    setModelRouting({ payPerUse: KEYED_PROVIDERS, jobs: { quick: [{ provider: "anthropic", model: "claude-sonnet-5-6" }, { provider: "anthropic", model: "claude-haiku-5-5" }] } });
    state.replies.push(thinkingOnly("end_turn"));
    expect(await quickQuery("summarise")).toBe("final answer");
    expect(state.calls.map((call) => call.params.model)).toEqual(["claude-sonnet-5-6", "claude-haiku-5-5"]);
  });

  it("still never passes a refusal to another model", async () => {
    setModelRouting({ payPerUse: KEYED_PROVIDERS, jobs: { quick: [{ provider: "anthropic", model: "claude-sonnet-5-6" }, { provider: "anthropic", model: "claude-haiku-5-5" }] } });
    state.replies.push({ stop_reason: "refusal", content: [], usage });
    const failure = await quickQuery("summarise").catch((error: unknown) => error);
    expect(classifyProviderFailure(failure)).toBe("refusal");
    expect(state.calls).toHaveLength(1);
  });
});

describe("the Claude tool loop", () => {
  it("never returns an empty string as the answer", async () => {
    state.replies.push(thinkingOnly("end_turn"));
    await expect(agentLoop("system", "hi", [tool], () => "ok", "anthropic:claude-sonnet-5-6")).rejects.toThrow("empty reply");
  });

  it("returns an empty final turn after a tool ran, because the tool delivered", async () => {
    state.replies.push(
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "grep", input: {} }], usage },
      thinkingOnly("end_turn"),
    );
    const ran: string[] = [];
    const answer = await agentLoop("system", "hand it off", [tool], (name) => { ran.push(name); return "done"; }, "anthropic:claude-sonnet-5-6");
    expect(answer).toBe("");
    expect(ran).toEqual(["grep"]);
  });

  it("asks again with more room when cut off half-way through a tool call, then runs the whole call", async () => {
    const ran: string[] = [];
    state.replies.push(
      { stop_reason: "max_tokens", content: [{ type: "thinking", thinking: "" }, { type: "tool_use", id: "t1", name: "grep", input: {} }], usage },
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "grep", input: { pattern: "x" } }], usage },
    );
    const answer = await agentLoop("system", "look", [tool], (name) => { ran.push(name); return "found"; }, "anthropic:claude-sonnet-5-6");
    expect(answer).toBe("final answer");
    expect(ran).toEqual(["grep"]);
    expect(state.calls.map((call) => call.params.max_tokens)).toEqual([16384, 49152, 16384]);
    // The cut-off turn is not kept in the conversation sent next.
    expect(JSON.stringify(state.calls[1]!.params.messages)).not.toContain("t1");
  });

  it("fails when a turn is cut off before any text twice in a row", async () => {
    state.replies.push(thinkingOnly("max_tokens"), thinkingOnly("max_tokens"));
    await expect(agentLoop("system", "look", [tool], () => "ok", "anthropic:claude-sonnet-5-6")).rejects.toThrow("cut off");
    expect(state.calls).toHaveLength(2);
  });

  it("fails rather than handing over the text before a tool call that was cut off", async () => {
    state.replies.push({ stop_reason: "max_tokens", content: [{ type: "text", text: "Let me check" }, { type: "tool_use", id: "t1", name: "grep", input: {} }], usage });
    await expect(agentLoop("system", "look", [tool], () => "ok", "anthropic:claude-sonnet-5-6")).rejects.toThrow("cut off");
  });

  it("fails over to the next chat model when one ends its turn with nothing to say", async () => {
    state.replies.push(thinkingOnly("end_turn"));
    const { answer, model } = await agentLoopWithFailover(["anthropic:claude-sonnet-5-6", "anthropic:claude-haiku-5-5"], "system", "hi", [tool], () => "ok");
    expect(answer).toBe("final answer");
    expect(model).toBe("anthropic:claude-haiku-5-5");
  });
});

describe("short bounded Claude calls", () => {
  it("think at low effort with at least 1,024 tokens of room on a Claude that cannot switch thinking off", () => {
    expect(boundedThinking("claude-sonnet-5-6")).toEqual({ thinking: { type: "adaptive" }, output_config: { effort: "low" } });
    expect(boundedThinking("claude-opus-5-6")).toMatchObject({ output_config: { effort: "low" } });
    expect(boundedOutputTokens("claude-sonnet-5-6", 96)).toBe(1024);
    expect(boundedOutputTokens("claude-opus-5-6", 320)).toBe(1024);
  });

  it("keep their small limit where thinking is off or held back", () => {
    expect(boundedThinking("claude-haiku-5-5")).toEqual({ thinking: { type: "disabled" } });
    expect(boundedOutputTokens("claude-haiku-5-5", 96)).toBe(96);
    expect(boundedOutputTokens("claude-sonnet-5-5", 320)).toBe(320);
    expect(boundedOutputTokens("claude-haiku-4-5-20251001", 320)).toBe(320);
  });

  it("never keep half a summary", async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ stop_reason: "max_tokens", content: [{ type: "text", text: "The deploy is" }], usage }), { status: 200 })) as typeof fetch;
    await expect(anthropicProvider("ak", "claude-sonnet-5-6", fetchFn).summarize("reply", new AbortController().signal)).rejects.toThrow("cut off");
    const requests: Array<Record<string, unknown>> = [];
    const recording = (async (_url: string, init: RequestInit) => {
      requests.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: "Pushed." }], usage }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await anthropicProvider("ak", "claude-sonnet-5-6", recording).summarize("reply", new AbortController().signal)).toBe("Pushed.");
    expect(requests[0]).toMatchObject({ max_tokens: 1024, output_config: { effort: "low" } });
  });

  it("offer no typing suggestion from a cut-off or empty reply", async () => {
    const input: PredictionInput = { session: "s", draft: "yes, fix", messages: [{ id: "1", role: "user", text: "the island" }] };
    state.replies.push({ stop_reason: "max_tokens", content: [{ type: "text", text: "{\"suffix\":\" the isl" }], usage });
    await expect(completePrediction(predictionPrompt(input), "anthropic:claude-sonnet-5-6", new AbortController().signal, input)).rejects.toThrow("cut off");
    state.replies.push(thinkingOnly("end_turn"));
    await expect(completePrediction(predictionPrompt(input), "anthropic:claude-sonnet-5-6", new AbortController().signal, input)).rejects.toThrow("empty reply");
    expect(state.calls[0]!.params.max_tokens).toBe(1024);
  });
});

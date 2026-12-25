import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
  script: [] as Array<string | null>,
  cutOff: [] as string[],
  openAIResponses: [] as Array<{ finish_reason: string; content: string; tool_calls?: unknown[] }>,
  cursor: 0,
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      // The streamed request: the same reply, its text handed over in pieces as it arrives.
      stream(params: Record<string, unknown>) {
        const message = this.create({ ...params, streamed: true });
        const listeners: Array<(delta: string) => void> = [];
        const stream = {
          on: (event: string, listener: (delta: string) => void) => { if (event === "text") listeners.push(listener); return stream; },
          finalMessage: async () => {
            for (const block of message.content as Array<{ type: string; text?: string }>) if (block.type === "text") for (const piece of String(block.text).match(/.{1,4}/gs) ?? []) listeners.forEach((listener) => listener(piece));
            return message;
          },
        };
        return stream;
      },
      create: (params: Record<string, unknown>) => {
        state.calls.push(params);
        if (state.cutOff.length) return { stop_reason: "max_tokens", content: [{ type: "text", text: state.cutOff.shift() }] };
        const toolName = state.script[state.cursor] ?? null;
        state.cursor += 1;
        if (params.tools && toolName) {
          return {
            stop_reason: "tool_use",
            content: [{ type: "tool_use", id: `t${state.cursor}`, name: toolName, input: { pattern: "x" } }],
          };
        }
        return { stop_reason: "end_turn", content: [{ type: "text", text: "final answer" }] };
      },
    };
  },
}));

vi.mock("openai", () => ({
  default: class {
    responses = {
      create: (params: Record<string, unknown>) => {
        state.calls.push(params);
        const response = state.openAIResponses.shift() ?? { finish_reason: "stop", content: "answer" };
        const calls = (response.tool_calls ?? []) as Array<{ id: string; function: { name: string; arguments: string } }>;
        return { output_text: response.content, output: [
          { type: "reasoning", id: `r${state.calls.length}`, encrypted_content: "opaque" },
          { type: "message", role: "assistant", content: [{ type: "output_text", text: response.content }] },
          ...calls.map((call) => ({ type: "function_call", call_id: call.id, name: call.function.name, arguments: call.function.arguments })),
        ] };
      },
    };
    chat = {
      completions: {
        create: (params: Record<string, unknown>) => {
          state.calls.push(params);
          const response = state.openAIResponses.shift() ?? { finish_reason: "stop", content: "answer" };
          return { choices: [{ finish_reason: response.finish_reason, message: { role: "assistant", content: response.content, tool_calls: response.tool_calls } }] };
        },
      },
    };
  },
}));

import { agentLoop } from "../llm.js";

/** Flyd's own Anthropic account sends the system prompt as cacheable blocks. */
const systemText = (system: unknown): string => Array.isArray(system)
  ? system.map((block: { text?: string }) => block.text ?? "").join("\n\n")
  : String(system);

const readTool = {
  name: "grep",
  description: "search",
  input_schema: { type: "object" as const, properties: {}, required: [] },
};

describe("agentLoop tool budget", () => {
  beforeEach(() => {
    vi.stubEnv("FLYD_PROVIDER", "anthropic");
    vi.stubEnv("FLYD_MODEL_API_KEY", "test-key");
  });

  afterEach(() => {
    state.calls.length = 0;
    state.script.length = 0;
    state.openAIResponses.length = 0;
    state.cutOff.length = 0;
    state.cursor = 0;
    vi.unstubAllEnvs();
  });

  it("reaches a write after more than eight read rounds", async () => {
    process.env.FLYD_MODEL_API_KEY = "test-key";
    const readRounds = 12;
    state.script = [...Array(readRounds).fill("grep"), "edit_file", null];
    const tools = [readTool, { ...readTool, name: "edit_file" }];
    const called: string[] = [];

    const answer = await agentLoop(
      "system",
      "fix the thing",
      tools,
      (name) => {
        called.push(name);
        return "ok";
      },
      "claude-test",
    );

    expect(answer).toBe("final answer");
    expect(called.filter((name) => name === "grep")).toHaveLength(readRounds);
    expect(called).toContain("edit_file");
  });

  it.each(["claude-test", "gpt-4o-mini", "gpt-5.6-luna"])("elides stale observations on the real %s request path", async (model) => {
    const bulky = "start\n" + "x".repeat(25_000) + "\nlast diagnostic";
    if (model.startsWith("claude")) state.script = [...Array(8).fill("grep"), null];
    else state.openAIResponses = [
      ...Array.from({ length: 8 }, (_, i) => ({ finish_reason: "tool_calls", content: "", tool_calls: [
        { id: `t${i}`, type: "function", function: { name: "grep", arguments: "{}" } },
      ] })),
      { finish_reason: "stop", content: "final answer" },
    ];
    const observed: unknown[] = [];
    await agentLoop("system constraints", "original goal", [readTool], () => bulky, model, 12, {
      onContextManaged: (stats) => observed.push(stats),
    });
    const last = JSON.stringify(state.calls.at(-1));
    expect(last).toContain("elided from this request");
    expect(last).toContain("original goal");
    expect(last).toContain("system constraints");
    expect(observed).toContainEqual(expect.objectContaining({ elided: expect.any(Number) }));
  });

  it("hands Claude's answer over as it is written when asked, and sends the same request whole otherwise", async () => {
    state.script = ["grep", null];
    const pieces: string[] = [];
    const answer = await agentLoop("system", "look it up", [readTool], () => "ok", "claude-test", 12, { onText: (delta) => pieces.push(delta) });
    expect(answer).toBe("final answer");
    expect(pieces.join("")).toBe("final answer");
    expect(pieces.length).toBeGreaterThan(1);
    expect(state.calls.every((call) => call.streamed === true)).toBe(true);

    state.calls.length = 0;
    state.script = [];
    state.cursor = 0;
    expect(await agentLoop("system", "look it up", [readTool], () => "ok", "claude-test")).toBe("final answer");
    expect(state.calls.some((call) => call.streamed)).toBe(false);
  });

  it("continues a reply the output limit cut off mid-quote instead of delivering it cut", async () => {
    state.cutOff = ['The reply said "I will not stop mid-qu'];
    const answer = await agentLoop("system", "quote it", [readTool], () => "ok", "claude-test");
    // The mock's next call ends the turn; the cut text is kept and continued, never returned alone.
    expect(answer).toBe('The reply said "I will not stop mid-qufinal answer');
    expect(JSON.stringify(state.calls.at(-1))).toContain("cut off by the output limit");
  });

  it("continues a cut-off OpenAI reply from where it stopped", async () => {
    state.openAIResponses = [
      { finish_reason: "length", content: 'He wrote: "this was cut ' },
      { finish_reason: "stop", content: 'off no more."' },
    ];
    const answer = await agentLoop("system", "quote it", [readTool], () => "ok", "gpt-4o-mini");
    expect(answer).toBe('He wrote: "this was cut off no more."');
    expect(JSON.stringify(state.calls.at(-1))).toContain("cut off by the output limit");
  });

  it("says plainly when a reply is still cut off after continuing", async () => {
    state.openAIResponses = Array.from({ length: 5 }, () => ({ finish_reason: "length", content: "part " }));
    const answer = await agentLoop("system", "quote it", [readTool], () => "ok", "gpt-4o-mini");
    expect(answer).toContain("part part part");
    expect(answer).toContain("cut off before I finished");
  });

  it("never returns an empty OpenAI reply as the answer", async () => {
    state.openAIResponses = [{ finish_reason: "stop", content: "" }];
    await expect(agentLoop("system", "hi", [readTool], () => "ok", "gpt-4o-mini")).rejects.toThrow("empty reply");
  });

  it("returns an empty OpenAI final turn after a tool ran", async () => {
    state.openAIResponses = [
      { finish_reason: "tool_calls", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "grep", arguments: "{}" } }] },
      { finish_reason: "stop", content: "" },
    ];
    const ran: string[] = [];
    const answer = await agentLoop("system", "hi", [readTool], (name) => { ran.push(name); return "ok"; }, "gpt-4o-mini");
    expect(answer).toBe("");
    expect(ran).toEqual(["grep"]);
  });

  it("names Flyd's own tool limit instead of faking an external failure", async () => {
    process.env.FLYD_MODEL_API_KEY = "test-key";
    state.script = Array.from({ length: 64 }, () => "grep");

    const answer = await agentLoop("system", "endless", [readTool], () => "ok", "claude-test");

    const last = state.calls.at(-1) as Record<string, unknown>;
    expect(last.tools).toBeUndefined();
    expect(systemText(last.system)).toContain("Flyd's tool-call limit");
    expect(systemText(last.system)).not.toContain("Tool budget is exhausted");
    expect(answer).toBe("final answer");
  });

  it("sends the conversation as turns of its own, oldest first, to every kind of provider", async () => {
    const history = [
      { role: "user" as const, content: "which ferry?" }, { role: "assistant" as const, content: "The 07:40." },
      { role: "user" as const, content: "   " }, { role: "assistant" as const, content: "It sails daily." },
    ];
    const said = ["which ferry?", "The 07:40.", "It sails daily.", "why not the later one?"];
    for (const model of ["claude-test", "gpt-4o-mini", "gpt-5.6-sol"]) {
      state.calls.length = 0;
      await agentLoop("system", "why not the later one?", [readTool], () => "ok", model, 3, { history });
      const call = state.calls[0]!;
      const sent = ((call.messages ?? call.input) as Array<{ role: string; content: unknown }>).filter((turn) => turn.role !== "system" && turn.role !== "developer").slice(0, said.length);
      expect(sent.map((turn) => turn.role), model).toEqual(["user", "assistant", "assistant", "user"]);
      for (const [index, text] of said.entries()) expect(JSON.stringify(sent[index]!.content), model).toContain(text);
    }
  });

  it("opens with the user when the oldest turn kept is Flyd's", async () => {
    await agentLoop("system", "and then?", [], () => "", "gpt-4o-mini", 1, { history: [{ role: "assistant", content: "Morning." }] });
    const sent = (state.calls[0]!.messages as Array<{ role: string }>).filter((turn) => turn.role !== "system").slice(0, 3);
    expect(sent.map((turn) => turn.role)).toEqual(["user", "assistant", "user"]);
  });

  it("honors a caller's smaller tool budget for a conversational turn", async () => {
    state.script = ["grep", "grep", null];
    const called: string[] = [];

    const answer = await agentLoop(
      "system",
      "quick question",
      [readTool],
      (name) => {
        called.push(name);
        return "ok";
      },
      "claude-test",
      2,
    );

    expect(answer).toBe("final answer");
    expect(called).toEqual(["grep"]);
    expect(state.calls.at(-1)).not.toHaveProperty("tools");
  });

  it("omits temperature from OpenAI-compatible chat requests", async () => {
    process.env.FLYD_MODEL_API_KEY = "test-key";
    await agentLoop("system", "answer", [], () => "", "gpt-4o-mini", 1);

    expect(state.calls.at(-1)).not.toHaveProperty("temperature");
  });

  it("retries an OpenAI-compatible provider that returns DSML tool markup as text", async () => {
    state.openAIResponses.push(
      { finish_reason: "stop", content: "<｜｜DSML｜｜calls><｜｜DSML｜｜invoke name=\"grep\">x</｜｜DSML｜｜invoke>" },
      { finish_reason: "stop", content: "grounded answer" },
    );

    const answer = await agentLoop("system", "answer", [readTool], () => "", "gpt-4o-mini", 3);

    expect(answer).toBe("grounded answer");
    expect(state.calls).toHaveLength(2);
    const retryMessages = state.calls[1].messages as Array<{ role: string; content: string }>;
    expect(retryMessages.some((message) => message.content.includes("not user-facing text"))).toBe(true);
  });
});

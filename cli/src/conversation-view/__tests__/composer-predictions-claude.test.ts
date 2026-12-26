import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      create: (params: Record<string, unknown>) => {
        sent.push(params);
        return { stop_reason: "end_turn", content: [{ type: "text", text: "{\"suffix\":\" the island filter\",\"confidence\":0.9}" }], usage: { input_tokens: 20, output_tokens: 12, cache_read_input_tokens: 800 } };
      },
    };
  },
}));

import { ComposerPredictions, completePrediction, predictionModel, predictionPrompt, type PredictionInput } from "../composer-predictions.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { setModelRouting } from "../../runtime/model-routing.js";
import type { ConversationMessage } from "../types.js";
import { KEYED_PROVIDERS } from "../../runtime/__tests__/keyed-providers.js";

const conversation: ConversationMessage[] = [
  { id: "1", role: "user", text: "the island keeps showing routine pings" },
  { id: "2", role: "assistant", text: "I can filter routine replies out of the island." },
];
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-predict-claude-"));
  vi.stubEnv("FLYD_DIR", dir);
  vi.stubEnv("FLYD_CLAUDE_SPEND_FILE", join(dir, "spend.json"));
  vi.stubEnv("FLYD_CLAUDE", "1");
  vi.stubEnv("CLAUDE_API_KEY", "claude-key");
  vi.stubEnv("FLYD_PREDICTION_MODEL", "");
  // The Claude transport is under test here, so its provider is named as allowed to bill per call.
  setModelRouting({ payPerUse: KEYED_PROVIDERS });
  sent.length = 0;
});

afterEach(() => {
  setModelRouting(null);
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("typing prediction routing", () => {
  it("uses the quick job's model, never OpenCode, whatever Claude's switch says", () => {
    expect(predictionModel()).toBe("opencode-go:deepseek-v4.1-flash");
    vi.stubEnv("FLYD_CLAUDE", "0");
    expect(predictionModel()).toBe("opencode-go:deepseek-v4.1-flash");
  });

  it("turns up-front thinking off for Sonnet, so the short answer is not spent on it", async () => {
    const input: PredictionInput = { session: "s", draft: "yes, fix", messages: conversation };
    await completePrediction(predictionPrompt(input), "anthropic:claude-sonnet-5-5", new AbortController().signal, input);
    expect(sent[0]).toMatchObject({ thinking: { type: "between_tools" }, output_config: { effort: "low" } });
  });

  it("turns DeepSeek's thinking off, so the short answer is not spent on it", async () => {
    vi.stubEnv("OPENCODE_API_KEY", "opencode-key");
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: "{\"suffix\":\" it\"}" } }] }));
    });
    const input: PredictionInput = { session: "s", draft: "yes, fix", messages: conversation };
    await completePrediction(predictionPrompt(input), "opencode-go:deepseek-v4.1-flash", new AbortController().signal, input);
    vi.unstubAllGlobals();
    expect(bodies[0]).toMatchObject({ thinking: { type: "disabled" } });
  });

  it("sends nothing once the composer source is revoked", async () => {
    const store = new IntelligenceEventStore();
    store.eraseSource("composer");
    store.close();
    const input: PredictionInput = { session: "s", draft: "yes, fix", messages: conversation };
    await expect(completePrediction(predictionPrompt(input), "anthropic:claude-haiku-5-5", new AbortController().signal, input))
      .rejects.toThrow("Prediction context denied");
    expect(sent).toHaveLength(0);
  });

  it("sends the conversation as a cached block and only the draft as new text", async () => {
    const input: PredictionInput = { session: "s", draft: "yes, fix", messages: conversation };
    const output = await completePrediction(predictionPrompt(input), "anthropic:claude-haiku-5-5", new AbortController().signal, input);
    expect(output).toMatchObject({ text: " the island filter", confidence: 0.9 });
    const [request] = sent;
    expect(request.model).toBe("claude-haiku-5-5");
    expect(request.thinking).toEqual({ type: "disabled" });
    const system = request.system as Array<{ text: string; cache_control?: unknown }>;
    expect(system[1].cache_control).toEqual({ type: "ephemeral" });
    expect(system[1].text).toContain("filter routine replies");
    expect(system[1].text).not.toContain("yes, fix");
    expect(JSON.stringify(request.messages)).toContain("yes, fix");
  });

  it("shows nothing when the model is unsure", async () => {
    const root = join(dir, "composer");
    const unsure = new ComposerPredictions({ root, provider: async () => ({ text: " maybe this", confidence: 0.3 }) });
    expect(await unsure.predict({ session: "s", draft: "can you", messages: conversation })).toBeNull();
    const sure = new ComposerPredictions({ root, provider: async () => ({ text: " check the island", confidence: 0.8 }) });
    expect((await sure.predict({ session: "s2", draft: "can you", messages: conversation }))?.suffix).toBe(" check the island");
  });

  it("gives the model the conversation and draft only", async () => {
    let prompt = "";
    const predictions = new ComposerPredictions({ root: join(dir, "c"), provider: async (p) => { prompt = p; return { text: "" }; } });
    await predictions.predict({ session: "s", draft: "send the", messages: conversation });
    expect(Object.keys(JSON.parse(prompt)).sort()).toEqual(["conversation", "unfinished_user_message"]);
  });
});

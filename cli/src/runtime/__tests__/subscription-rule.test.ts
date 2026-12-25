import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatModelChain, hasApiKey, oneShotModelChain, quickModelChain, resolveModelConnection } from "../../lib/config.js";
import { claudeAvailable } from "../../lib/claude-spend.js";
import { query } from "../../lib/llm.js";
import { queryExpansionModel } from "../../lib/query-expansion.js";
import { summaryModels } from "../../conversation-view/summaries.js";
import { webSearchOrder } from "../../evidence/web-search.js";
import { loadFlydWorkerConfigs } from "../flyd-worker-config.js";
import { allowedForText } from "../provider-policy.js";
import { completionClient } from "../flyd-worker-process.js";
import {
  billingProvider, billsPerCall, DEFAULT_MODEL_ROUTING, MODEL_JOBS, modelRoutes, refusePayPerUse, setModelRouting, SUBSCRIPTION_RULE,
  type ModelRoute,
} from "../model-routing.js";

// What George's own ~/.flyd/models.json held when the rule was written: a pay-per-use Claude key in every text job.
const DEEPSEEK: ModelRoute = { provider: "opencode-go", model: "deepseek-v4.1-flash" };
const CLAUDE_API: ModelRoute = { provider: "anthropic", model: "claude-sonnet-5-5" };
const KEYED_JOBS = {
  chat: [CLAUDE_API, DEEPSEEK],
  quick: [DEEPSEEK, CLAUDE_API],
  background: [DEEPSEEK, CLAUDE_API],
  worker: [DEEPSEEK, CLAUDE_API],
};

beforeEach(() => {
  vi.stubEnv("FLYD_CLAUDE", "1");
  vi.stubEnv("CLAUDE_API_KEY", "claude-key");
  vi.stubEnv("OPENAI_API_KEY", "openai-key");
  vi.stubEnv("OPENROUTER_API_KEY", "openrouter-key");
  vi.stubEnv("OPENCODE_API_KEY", "opencode-key");
  vi.stubEnv("XAI_API_KEY", "xai-key");
  vi.stubEnv("FLYD_PROVIDER", "");
  vi.stubEnv("FLYD_MODEL_API_KEY", "");
  vi.stubEnv("FLYD_MODEL_BASE_URL", "");
  setModelRouting({ jobs: KEYED_JOBS });
});

afterEach(() => {
  setModelRouting(null);
  vi.unstubAllEnvs();
});

describe("the subscription rule", () => {
  it("has no default route that bills per call", () => {
    for (const job of MODEL_JOBS) {
      for (const route of DEFAULT_MODEL_ROUTING.jobs[job]) expect(billsPerCall(route.provider, DEFAULT_MODEL_ROUTING), `${job}: ${route.provider}`).toBe(false);
    }
    expect(DEFAULT_MODEL_ROUTING.payPerUse).toEqual([]);
  });

  it("by default answers chat on DeepSeek, then Codex on the ChatGPT plan, and gives the routine jobs no fallback", () => {
    setModelRouting({});
    expect(chatModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash", "codex:default"]);
    expect(quickModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash"]);
    expect(oneShotModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash"]);
    expect(modelRoutes("worker")).toEqual([DEEPSEEK]);
    expect(resolveModelConnection("codex:default").providerIdentity).toBe("chatgpt.com/codex/default");
    // Codex answers text; a coding worker on the same ChatGPT plan is still never picked.
    expect(allowedForText("codex:default")).toBe(true);
    for (const worker of ["codex", "codex/gpt-5.6-luna", "openai/gpt-5.6-luna"]) expect(allowedForText(worker), worker).toBe(false);
    // A config may still keep Codex to images.
    setModelRouting({ imagesOnly: ["codex"] });
    expect(chatModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash"]);
  });

  it("tells a plan from a key that bills per call, by provider and by endpoint", () => {
    for (const plan of ["opencode-go", "claude", "cursor", "codex", "claude/opus", "opencode-go:deepseek-v4.1-flash", "https://opencode.ai/inference/go/v1", "http://127.0.0.1:11434/v1", "http://localhost:1234/v1"]) {
      expect(billsPerCall(plan), plan).toBe(false);
    }
    for (const keyed of ["anthropic", "openai", "openrouter", "commandcode", "opencode", "xai", "anthropic:claude-sonnet-5-5", "https://api.anthropic.com/v1", "https://api.openai.com/v1", "https://openrouter.ai/api/v1", "https://opencode.ai/zen/v1", "https://api.x.ai/v1", "https://models.example.com/v1", "", undefined]) {
      expect(billsPerCall(keyed), String(keyed)).toBe(true);
    }
    expect(billingProvider("https://api.anthropic.com/v1")).toBe("anthropic");
    expect(billingProvider("https://opencode.ai/zen/v1")).toBe("opencode");
  });

  it("drops a keyed provider from every job, however the config lists it", () => {
    expect(chatModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash"]);
    expect(quickModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash"]);
    expect(oneShotModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash"]);
    expect(modelRoutes("worker")).toEqual([DEEPSEEK]);
    expect(loadFlydWorkerConfigs({ environment: process.env }).map((config) => config.baseURL)).toEqual(["https://opencode.ai/inference/go/v1"]);
    expect(claudeAvailable()).toBe(false);
  });

  it("leaves a job with no model rather than a paid one", () => {
    setModelRouting({ jobs: { chat: [CLAUDE_API], quick: [{ provider: "openai", model: "gpt-4o-mini" }] } });
    expect(() => chatModelChain()).toThrow(/none on a plan/);
    expect(() => quickModelChain()).toThrow(/none on a plan/);
  });

  it("refuses a connection on a metered key, whatever names the model", () => {
    for (const model of ["anthropic:claude-sonnet-5-5", "claude-sonnet-5-5", "openai:gpt-4o-mini", "gpt-4o-mini", "openrouter:x-ai/grok-4.3", "opencode:deepseek-v4.1-flash"]) {
      expect(() => resolveModelConnection(model), model).toThrow(SUBSCRIPTION_RULE);
      expect(hasApiKey(model), model).toBe(false);
    }
    expect(resolveModelConnection("opencode-go:deepseek-v4.1-flash").baseURL).toBe("https://opencode.ai/inference/go/v1");
  });

  it("refuses a metered key that arrives by environment variable", () => {
    vi.stubEnv("FLYD_MODEL_API_KEY", "any-key");
    vi.stubEnv("FLYD_MODEL_BASE_URL", "https://models.example.com/v1");
    expect(() => resolveModelConnection("claude-sonnet-5-5")).toThrow(SUBSCRIPTION_RULE);
    vi.stubEnv("FLYD_MODEL_BASE_URL", "");
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://proxy.example.com");
    expect(() => resolveModelConnection("anthropic:claude-sonnet-5-5")).toThrow(SUBSCRIPTION_RULE);
  });

  it("sends no request when a caller brings a metered key of its own", async () => {
    const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("a request was sent"));
    await expect(query("hello", "gpt-4o-mini", undefined, "openai-key", "https://api.openai.com/v1")).rejects.toThrow(SUBSCRIPTION_RULE);
    await expect(query("hello", "anthropic:claude-sonnet-5-5")).rejects.toThrow(SUBSCRIPTION_RULE);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });

  it("holds in the coding worker when a provider arrives another way", () => {
    const metered = { apiKey: "k", model: "gpt-4o-mini", baseURL: "https://api.openai.com/v1", providerIdentity: "api.openai.com/gpt-4o-mini" };
    expect(() => completionClient([metered])).toThrow(SUBSCRIPTION_RULE);
  });

  it("keeps the keyed side doors shut: reply summaries, search rewrites, OpenAI web search", () => {
    expect(summaryModels({ env: process.env, home: "/nonexistent" }).map((model) => model.provider)).toEqual(["opencode-go"]);
    expect(queryExpansionModel("gpt-4o-mini")).toBeNull();
    expect(webSearchOrder(process.env).map((provider) => provider.name)).not.toContain("openai");
  });

  it("lets through only a provider George has named, one at a time", () => {
    setModelRouting({ payPerUse: ["anthropic"], jobs: KEYED_JOBS });
    expect(chatModelChain()).toEqual(["anthropic:claude-sonnet-5-5", "opencode-go:deepseek-v4.1-flash"]);
    expect(resolveModelConnection("anthropic:claude-sonnet-5-5").providerIdentity).toBe("api.anthropic.com/claude-sonnet-5-5");
    expect(() => resolveModelConnection("openai:gpt-4o-mini")).toThrow(SUBSCRIPTION_RULE);
    expect(() => refusePayPerUse("https://openrouter.ai/api/v1", "x-ai/grok-4.3", "this call")).toThrow(/openrouter bills per call/);
  });
});

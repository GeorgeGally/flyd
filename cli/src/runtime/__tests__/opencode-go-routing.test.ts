import { afterEach, describe, expect, it, vi } from "vitest";

async function fresh() {
  vi.resetModules();
  return {
    routing: await import("../model-routing.js"),
    config: await import("../../lib/config.js"),
    worker: await import("../flyd-worker-config.js"),
    process: await import("../flyd-worker-process.js"),
    policy: await import("../provider-policy.js"),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const refused = /OpenCode is only for DeepSeek/;

describe("OpenCode is only for DeepSeek models", () => {
  const keys = () => {
    vi.stubEnv("FLYD_PROVIDER", "");
    vi.stubEnv("FLYD_MODELS_PATH", "");
    vi.stubEnv("FLYD_MODEL_API_KEY", "");
    vi.stubEnv("FLYD_MODEL_BASE_URL", "");
    vi.stubEnv("OPENCODE_API_KEY", "opencode-key");
    vi.stubEnv("OPENROUTER_API_KEY", "router-key");
    vi.stubEnv("CLAUDE_API_KEY", "claude-key");
    vi.stubEnv("FLYD_CLAUDE", "1");
  };

  it("defaults to DeepSeek on OpenCode Go behind Sonnet for chat and ahead of Haiku for the other jobs", async () => {
    keys();
    const { routing, config, worker } = await fresh();
    const deepseek = { provider: "opencode-go", model: "deepseek-v4.1-flash" };
    const sonnet = { provider: "anthropic", model: "claude-sonnet-5-5" };
    const haiku = { provider: "anthropic", model: "claude-haiku-5-5" };
    expect(routing.DEFAULT_MODEL_ROUTING.banned).toEqual([]);
    expect(routing.modelRoutes("chat")).toEqual([sonnet, deepseek]);
    for (const job of ["quick", "background", "worker"] as const) expect(routing.modelRoutes(job)).toEqual([deepseek, haiku]);
    expect(config.quickModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash", "anthropic:claude-haiku-5-5"]);
    expect(config.resolveModelConnection("opencode-go:deepseek-v4.1-flash")).toMatchObject({
      apiKey: "opencode-key", baseURL: "https://opencode.ai/inference/go/v1",
    });
    expect(worker.loadFlydWorkerConfigs({
      environment: { OPENCODE_API_KEY: "opencode-key", CLAUDE_API_KEY: "claude-key" }, routing: routing.DEFAULT_MODEL_ROUTING,
    }).map((item) => item.providerIdentity)).toEqual(["opencode.ai/deepseek-v4.1-flash", "api.anthropic.com/claude-haiku-5-5"]);
  });

  it("drops a configured route that would send another model through OpenCode, even with no ban listed", async () => {
    keys();
    const { routing } = await fresh();
    routing.setModelRouting({ jobs: {
      chat: [{ provider: "opencode-go", model: "gpt-6-luna" }, { provider: "opencode", model: "claude-sonnet-5-5" }, { provider: "opencode-go", model: "deepseek-v4.1-flash" }],
      crew: [{ provider: "opencode", model: "gpt-6-luna" }],
    } });
    expect(routing.modelRoutes("chat")).toEqual([{ provider: "opencode-go", model: "deepseek-v4.1-flash" }]);
    expect(routing.modelRoutes("crew")).toEqual([]);
    routing.setModelRouting(null);
  });

  it("refuses it from a model name, FLYD_PROVIDER or a base URL in the environment", async () => {
    keys();
    const { config, policy } = await fresh();
    for (const model of ["opencode-go:gpt-6-luna", "opencode/claude-sonnet-5-5", "opencode:kimi-k3"]) {
      expect(() => config.resolveModelConnection(model), model).toThrow(refused);
      expect(policy.allowedForText(model), model).toBe(false);
    }
    vi.stubEnv("FLYD_PROVIDER", "opencode-go");
    expect(() => config.resolveModelConnection("gpt-6-luna")).toThrow(refused);
    vi.stubEnv("FLYD_PROVIDER", "");
    vi.stubEnv("FLYD_MODEL_BASE_URL", "https://opencode.ai/zen/v1");
    expect(() => config.resolveModelConnection("claude-sonnet-5-5")).toThrow(refused);
    vi.stubEnv("FLYD_MODEL_BASE_URL", "");
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://opencode.ai/zen");
    expect(() => config.resolveModelConnection("anthropic:claude-sonnet-5-5")).toThrow(refused);
  });

  it("holds for the coding worker and the route classifier", async () => {
    keys();
    const { routing, worker, process: workerProcess } = await fresh();
    const viaBaseUrl = { ...routing.DEFAULT_MODEL_ROUTING, jobs: { ...routing.DEFAULT_MODEL_ROUTING.jobs, worker: [{ provider: "openrouter", model: "moonshot/kimi-k3" }] } };
    expect(() => worker.loadFlydWorkerConfigs({
      environment: { OPENROUTER_API_KEY: "router-key", OPENROUTER_BASE_URL: "https://opencode.ai/zen/v1" }, routing: viaBaseUrl,
    })).toThrow("No coding model is available");
    expect(worker.loadFlydRouterConfig({ environment: {
      FLYD_ROUTER_MODEL: "gpt-6-luna", FLYD_ROUTER_API_KEY: "k", FLYD_ROUTER_BASE_URL: "https://opencode.ai/zen/v1",
    } })).toBeNull();
    const send = vi.fn(async () => ({ choices: [{ message: { content: "unsafe" } }] }));
    expect(() => workerProcess.completionClient([{
      apiKey: "k", model: "gpt-6-luna", baseURL: "https://opencode.ai/inference/go/v1", providerIdentity: "opencode.ai/gpt-6-luna",
    }], undefined, send)).toThrow(refused);
  });
});

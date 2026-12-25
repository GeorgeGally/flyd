import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completionClient, meteredWorkerIdentity } from "../flyd-worker-process.js";
import { setModelRouting } from "../model-routing.js";
import { KEYED_PROVIDERS } from "./keyed-providers.js";

describe("Flyd worker model fallback", () => {
  // These endpoints bill per call, so the config under test names them as allowed.
  beforeEach(() => setModelRouting({ payPerUse: [...KEYED_PROVIDERS, "models-a.example.com", "models-b.example.com", "models.example.test"] }));
  afterEach(() => { setModelRouting(null); vi.unstubAllEnvs(); });

  it("refuses a paid coding model with missing price before executing a provider request", async () => {
    vi.stubEnv("FLYD_TOTAL_METERED_MONTHLY_CAP_USD", "1");
    vi.stubEnv("FLYD_METERED_PRICES_JSON", "{}");
    const config = {
      apiKey: "never-send", model: "gpt-6-luna",
      baseURL: "https://api.commandcode.ai/provider/v1", providerIdentity: "api.commandcode.ai/gpt-6-luna",
    };
    const send = vi.fn(async () => ({ choices: [{ message: { content: "unsafe" } }] }));
    await expect(completionClient([config], undefined, send).complete({ messages: [], tools: [] }))
      .rejects.toThrow("Flyd coding model request failed");
    expect(send).not.toHaveBeenCalled();
  });

  it("tries the configured model first and stays on the fallback after failover", async () => {
    const primary = {
      apiKey: "primary-secret", model: "gpt-6-luna",
      baseURL: "https://api.commandcode.ai/provider/v1", providerIdentity: "api.commandcode.ai/gpt-6-luna",
    };
    const fallback = {
      apiKey: "fallback-secret", model: "openrouter/free",
      baseURL: "https://openrouter.ai/api/v1", providerIdentity: "openrouter.ai/openrouter/free",
    };
    const request = vi.fn(async (config: typeof primary) => {
      if (config.providerIdentity === primary.providerIdentity) throw Object.assign(new Error("provider temporarily unavailable"), { status: 503 });
      return { choices: [ { message: { content: "done", tool_calls: [] } } ] };
    });
    const onFallback = vi.fn();
    const client = completionClient([ primary, fallback ], onFallback, request);

    await expect(client.complete({ messages: [], tools: [] })).resolves.toMatchObject({ content: "done" });
    await expect(client.complete({ messages: [], tools: [] })).resolves.toMatchObject({ content: "done" });

    expect(request.mock.calls.map(([ config ]) => config.providerIdentity)).toEqual([
      primary.providerIdentity, fallback.providerIdentity, fallback.providerIdentity,
    ]);
    expect(onFallback).toHaveBeenCalledOnce();
    expect(onFallback).toHaveBeenCalledWith(fallback.providerIdentity);
  });

  it("identifies actual provider endpoints for billing rather than guessing by model name", () => {
    expect(meteredWorkerIdentity({ apiKey: "redacted", model: "gpt-6-luna",
      baseURL: "https://opencode.ai/inference/go/v1", providerIdentity: "opencode.ai/gpt-6-luna" }))
      .toBe("opencode-go:gpt-6-luna");
    expect(meteredWorkerIdentity({ apiKey: "redacted", model: "openrouter/free",
      baseURL: "https://openrouter.ai/api/v1", providerIdentity: "openrouter.ai/openrouter/free" }))
      .toBe("openrouter:openrouter/free");
  });

  it("never bypasses a safety refusal by switching coding providers", async () => {
    const primary = {
      apiKey: "redacted", model: "model-a", baseURL: "https://models-a.example.com/v1",
      providerIdentity: "models-a.example.com/model-a",
    };
    const fallback = { ...primary, providerIdentity: "models-b.example.com/model-b",
      baseURL: "https://models-b.example.com/v1", model: "model-b" };
    const calls: string[] = [];
    const client = completionClient([primary, fallback], undefined, async config => {
      calls.push(config.providerIdentity);
      throw Object.assign(new Error("safety refusal: disallowed content"), { status: 403 });
    });
    await expect(client.complete({ messages: [], tools: [] })).rejects.toThrow(primary.providerIdentity);
    expect(calls).toEqual([primary.providerIdentity]);
  });

  it("reports provider identities without leaking request errors or credentials", async () => {
    const config = {
      apiKey: "provider-secret", model: "broken-model",
      baseURL: "https://models.example.test/v1", providerIdentity: "models.example.test/broken-model",
    };
    const client = completionClient([ config ], undefined, async () => {
      throw new Error("response contains provider-secret");
    });

    await expect(client.complete({ messages: [], tools: [] })).rejects.toThrow(
      "Flyd coding model request failed for models.example.test/broken-model",
    );
  });

});

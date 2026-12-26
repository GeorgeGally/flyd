import { afterEach, describe, expect, it, vi } from "vitest";
import { cosModelChain } from "../cos/tick.js";
import { setModelRouting, type ModelRoute } from "../../runtime/model-routing.js";

const DEEPSEEK: ModelRoute = { provider: "opencode-go", model: "deepseek-v4.1-flash" };
const CODEX: ModelRoute = { provider: "codex", model: "default" };

afterEach(() => {
  setModelRouting(null);
  vi.unstubAllEnvs();
});

describe("the models the Chief of Staff reads handed-off work with", () => {
  it("are the quick models, then chat's, so work is still taken in when the quick model's plan is out", async () => {
    vi.stubEnv("OPENCODE_API_KEY", "opencode-key");
    setModelRouting({ imagesOnly: [], jobs: { quick: [DEEPSEEK], chat: [DEEPSEEK, CODEX] } });
    expect(await cosModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash", "codex:default"]);
  });

  it("are chat's alone when no quick model is listed", async () => {
    setModelRouting({ imagesOnly: [], jobs: { quick: [], chat: [CODEX] } });
    expect(await cosModelChain()).toEqual(["codex:default"]);
  });
});

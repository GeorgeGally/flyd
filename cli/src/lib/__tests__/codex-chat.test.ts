import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { codexComplete, codexExecArgs, codexPrompt, codexSignedIn } from "../codex-chat.js";
import { agentLoop, classifyProviderFailure, query, resetProviderCooldowns, runWithModelFailover } from "../llm.js";
import { chatModelChain, resolveModelConnection } from "../config.js";
import { setModelRouting } from "../../runtime/model-routing.js";

let dir: string;
let bin: string;
let record: string;

/** A stand-in Codex CLI: records its arguments, environment and stdin, then answers like `codex exec -o`. */
function fakeCodex(behaviour: "answer" | "quota" | "empty" | "signed-out" = "answer"): void {
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "login") process.exit(${behaviour === "signed-out" ? 1 : 0});
let input = "";
process.stdin.on("data", (d) => input += d).on("end", () => {
  fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args, input, env: Object.keys(process.env), cwd: process.cwd() }));
  if (${JSON.stringify(behaviour)} === "quota") { process.stderr.write("ERROR: You've hit your usage limit. Try again later.\\n"); process.exit(1); }
  const out = args[args.indexOf("--output-last-message") + 1];
  fs.writeFileSync(out, ${JSON.stringify(behaviour)} === "empty" ? "" : "Hello from Codex\\n");
});
`);
  chmodSync(bin, 0o755);
}

function recorded(): { args: string[]; input: string; env: string[]; cwd: string } {
  return JSON.parse(readFileSync(record, "utf8"));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "codex-chat-test-"));
  bin = join(dir, "codex");
  record = join(dir, "record.json");
  process.env.FLYD_CODEX_BIN = bin;
  resetProviderCooldowns();
});

afterEach(() => {
  delete process.env.FLYD_CODEX_BIN;
  setModelRouting(null);
  rmSync(dir, { recursive: true, force: true });
});

describe("codex chat route", () => {
  it("runs one ephemeral, read-only Codex call with its extras off", () => {
    const args = codexExecArgs("codex:gpt-5.5", "/tmp/w", "/tmp/o.txt");
    expect(args.slice(0, 5)).toEqual(["exec", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules"]);
    expect(args.join(" ")).toContain("--sandbox read-only");
    expect(args.join(" ")).toContain('approval_policy="never"');
    expect(args.join(" ")).toContain('web_search="disabled"');
    for (const feature of ["apps", "plugins", "hooks", "browser_use", "computer_use", "image_generation"]) {
      expect(args.join(" ")).toContain(`--disable ${feature}`);
    }
    expect(args).toContain("--model");
    expect(args.at(-1)).toBe("-");
    expect(codexExecArgs("codex:default", "/tmp/w", "/tmp/o.txt")).not.toContain("--model");
  });

  it("answers from stdin and passes no keys to the Codex process", async () => {
    fakeCodex();
    process.env.OPENCODE_API_KEY = "sk-test-secret";
    try {
      const answer = await codexComplete("codex:default", codexPrompt("Be brief.", "Hi", [{ role: "user", content: "Earlier" }, { role: "assistant", content: "Reply" }]));
      expect(answer).toBe("Hello from Codex");
      const call = recorded();
      expect(call.input).toContain("<instructions>\nBe brief.");
      expect(call.input).toContain("User: Earlier");
      expect(call.input).toContain("Assistant: Reply");
      expect(call.input).toContain("<message>\nHi\n</message>");
      expect(call.env).not.toContain("OPENCODE_API_KEY");
    } finally {
      delete process.env.OPENCODE_API_KEY;
    }
  });

  it("reports a used-up plan as quota so the chat chain moves on", async () => {
    fakeCodex("quota");
    const error = await codexComplete("codex:default", "Hi").catch((caught) => caught);
    expect(classifyProviderFailure(error)).toBe("quota");
    const { result, model } = await runWithModelFailover(["codex:default", "next"], async (candidate) => {
      if (candidate === "next") return "fallback";
      return codexComplete(candidate, "Hi");
    });
    expect([result, model]).toEqual(["fallback", "next"]);
  });

  it("treats an empty answer as a failure, never as a reply", async () => {
    fakeCodex("empty");
    await expect(codexComplete("codex:default", "Hi")).rejects.toThrow(/empty answer/);
  });

  it("checks sign-in without a model call", async () => {
    fakeCodex();
    expect(await codexSignedIn(bin)).toBe(true);
    fakeCodex("signed-out");
    expect(await codexSignedIn(bin)).toBe(false);
  });

  it("stays images-only unless the model config frees it for text", async () => {
    fakeCodex();
    setModelRouting({ jobs: { chat: [{ provider: "opencode-go", model: "deepseek-v4.1-flash" }, { provider: "codex", model: "default" }] } });
    expect(chatModelChain()).not.toContain("codex:default");
    await expect(query("Hi", "codex:default")).rejects.toThrow(/images only/);

    setModelRouting({ imagesOnly: [], jobs: { chat: [{ provider: "opencode-go", model: "deepseek-v4.1-flash" }, { provider: "codex", model: "default" }] } });
    expect(chatModelChain()).toEqual(["opencode-go:deepseek-v4.1-flash", "codex:default"]);
    expect(resolveModelConnection("codex:default").providerIdentity).toBe("chatgpt.com/codex/default");
    const answer = await agentLoop("System", "Hi", [], async () => "unused", "codex:default", 4, { history: [{ role: "user", content: "Before" }] });
    expect(answer).toBe("Hello from Codex");
    expect(recorded().input).toContain("User: Before");
  });
});

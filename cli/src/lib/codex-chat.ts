import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Answers through the Codex CLI signed in to George's ChatGPT plan ("codex:<model>",
 * "codex:default" for the plan's default model). Only reached when ~/.flyd/models.json
 * lists a codex route for a text job and leaves codex out of `imagesOnly`. By default chat
 * lists it behind DeepSeek; provider-policy.ts drops the route where a config keeps Codex to images.
 *
 * Each call is one fresh, ephemeral Codex run in an empty directory with every Codex
 * extra (apps, plugins, hooks, browser, computer use, image generation, web search) off,
 * a read-only sandbox and no approvals. Codex itself runs nothing: it writes text, and
 * asks for one of Flyd's own tools in that text (codex-tools.ts), which Core runs.
 */

export const CODEX_PREFIX = /^codex:/i;

export function isCodexModel(model: string | undefined): boolean {
  return CODEX_PREFIX.test((model ?? "").trim());
}

/** The Codex model name, or null for the signed-in plan's default. */
export function codexModelId(model: string): string | null {
  const id = model.trim().replace(CODEX_PREFIX, "").trim();
  return id && id.toLowerCase() !== "default" ? id : null;
}

const DISABLED_FEATURES = ["apps", "plugins", "hooks", "browser_use", "computer_use", "image_generation", "in_app_browser"];

/** The exact `codex exec` arguments for one call; the prompt goes on stdin. */
export function codexExecArgs(model: string, cwd: string, outputFile: string): string[] {
  const id = codexModelId(model);
  return [
    "exec",
    "--ephemeral",
    "--skip-git-repo-check",
    "--ignore-user-config",
    "--ignore-rules",
    "--sandbox", "read-only",
    "-c", 'approval_policy="never"',
    "-c", 'web_search="disabled"',
    ...DISABLED_FEATURES.flatMap((feature) => ["--disable", feature]),
    "--cd", cwd,
    "--output-last-message", outputFile,
    ...(id ? ["--model", id] : []),
    "-",
  ];
}

export interface CodexTurn { role: "user" | "assistant"; content: string }

/** Flyd's tools in a Codex prompt (codex-tools.ts): how to ask for one, and what those asked for this turn returned. */
export interface CodexToolText { offer?: string; results?: string }

/** One prompt holding the instructions, the conversation so far and the new message. */
export function codexPrompt(system: string | undefined, userMessage: string, history: CodexTurn[] = [], tools: CodexToolText = {}): string {
  const parts = [
    tools.offer
      // Told only "text only", Codex takes the assistant's tools to be out of reach and says it cannot hand work off.
      ? "Answer the last message as the assistant described below. Do not run commands, read files or browse yourself. The assistant's own tools are listed under <tools>: they are real, and one runs when your reply asks for it the way that section says."
      : "Answer the last message as the assistant described below. Do not run commands, read files or browse: reply with text only, from what is written here.",
  ];
  if (system?.trim()) parts.push(`<instructions>\n${system.trim()}\n</instructions>`);
  if (tools.offer) parts.push(tools.offer);
  const turns = history.filter((turn) => turn.content.trim());
  if (turns.length) {
    parts.push(`<conversation>\n${turns.map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${turn.content.trim()}`).join("\n\n")}\n</conversation>`);
  }
  parts.push(`<message>\n${userMessage}\n</message>`);
  if (tools.results) parts.push(tools.results);
  return parts.join("\n\n");
}

/** A Codex failure, worded so classifyProviderFailure in llm.ts sees quota, sign-in and outage walls. */
export class CodexChatError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "CodexChatError";
    if (status !== undefined) this.status = status;
  }
}

function failure(stderr: string, code: number | null): CodexChatError {
  const said = stderr.split("\n").map((line) => line.trim()).filter(Boolean).slice(-3).join(" ").slice(0, 400);
  if (/usage limit|rate limit|\bquota\b|too many requests|\b429\b/i.test(said)) return new CodexChatError(`Codex usage limit reached: ${said}`, 429);
  if (/not logged in|\blog ?in\b|unauthori[sz]ed|\b40[13]\b|\bexpired\b/i.test(said)) return new CodexChatError(`Codex is not signed in on this host: ${said}`, 401);
  if (/ENOENT/.test(said)) return new CodexChatError(`Codex CLI not found: ${said}`, 503);
  return new CodexChatError(`Codex exited ${code ?? "on a signal"}: ${said || "no output"}`, 503);
}

export interface CodexCallOptions {
  signal?: AbortSignal;
  /** Default two minutes. */
  timeoutMs?: number;
  /** The Codex binary; default FLYD_CODEX_BIN or `codex` on PATH. */
  bin?: string;
}

/** Runs one Codex call and returns its final message. */
export async function codexComplete(model: string, prompt: string, options: CodexCallOptions = {}): Promise<string> {
  options.signal?.throwIfAborted();
  const bin = options.bin ?? (process.env.FLYD_CODEX_BIN?.trim() || "codex");
  const dir = mkdtempSync(join(tmpdir(), "flyd-codex-"));
  const output = join(dir, "answer.txt");
  const work = join(dir, "work");
  try {
    mkdirSync(work, { mode: 0o700 });
    const env: NodeJS.ProcessEnv = {};
    for (const name of ["PATH", "HOME", "CODEX_HOME", "LANG", "LC_ALL", "TZ", "TMPDIR"]) if (process.env[name]) env[name] = process.env[name];
    const timeoutMs = options.timeoutMs ?? 120_000;
    const { code, stderr } = await new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
      const child = spawn(bin, codexExecArgs(model, work, output), { cwd: work, env, stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      const stop = () => child.kill("SIGTERM");
      const timer = setTimeout(stop, timeoutMs);
      options.signal?.addEventListener("abort", stop, { once: true });
      child.stderr.on("data", (chunk: Buffer) => { err = (err + chunk.toString("utf8")).slice(-8000); });
      child.on("error", (error) => { clearTimeout(timer); reject(failure(String(error), null)); });
      child.on("close", (exit) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", stop);
        if (options.signal?.aborted) reject(options.signal.reason ?? new Error("aborted"));
        else resolve({ code: exit, stderr: err });
      });
      child.stdin.end(prompt);
    });
    if (code !== 0) throw failure(stderr, code);
    let answer = "";
    try { answer = readFileSync(output, "utf8").trim(); } catch { /* no answer written */ }
    if (!answer) throw new CodexChatError("Codex returned an empty answer", 503);
    return answer;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** True when `codex login status` says this host's Codex is signed in. Spends nothing. */
export async function codexSignedIn(bin = process.env.FLYD_CODEX_BIN?.trim() || "codex", timeoutMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(bin, ["login", "status"], { stdio: ["ignore", "ignore", "ignore"] });
    const timer = setTimeout(() => { child.kill("SIGTERM"); resolve(false); }, timeoutMs);
    child.on("error", () => { clearTimeout(timer); resolve(false); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}

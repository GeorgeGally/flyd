import { existsSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { resolveFlydDir } from "../lib/flyd-dir.js";

/**
 * Flyd's one model-routing config: which provider and model does each job, in order,
 * and which providers are never used. Defaults live here; ~/.flyd/models.json overrides
 * any part of them. Swapping or dropping a provider is a one-line edit there; .env holds
 * keys only. Reference: docs/product/flyd-models.md.
 *
 * Providers on a plan George already pays for: opencode-go (DeepSeek), claude (Claude Code on his
 * subscription), cursor (cursor-agent), codex (the ChatGPT plan: images, and text behind DeepSeek). anthropic, openai, openrouter, commandcode and
 * opencode are APIs that bill per call: no job uses one unless `payPerUse` names it (SUBSCRIPTION_RULE).
 */

export const MODEL_JOBS = ["chat", "quick", "background", "worker", "crew", "design", "images", "checker"] as const;
export type ModelJob = typeof MODEL_JOBS[number];

export interface ModelRoute {
  provider: string;
  model: string;
  /** Claude Code's effort for a crew or design session (`claude` routes only); unset means the job's default. */
  effort?: ClaudeCodeEffort;
}

/** The effort levels the `claude` CLI accepts for `--effort`. */
export const CLAUDE_CODE_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type ClaudeCodeEffort = typeof CLAUDE_CODE_EFFORTS[number];

function claudeCodeEffort(value: unknown): ClaudeCodeEffort | undefined {
  const effort = typeof value === "string" ? value.trim().toLowerCase() : "";
  return (CLAUDE_CODE_EFFORTS as readonly string[]).includes(effort) ? effort as ClaudeCodeEffort : undefined;
}

export interface ModelRouting {
  /** Providers or model families (matched anywhere in "provider:model") no job ever uses. */
  banned: string[];
  /** Providers only the images job may use. Empty by default: Codex does the images and may also be listed for text. */
  imagesOnly: string[];
  /** Providers George has said may bill per call. Empty unless he says so; nothing else lifts SUBSCRIPTION_RULE. */
  payPerUse: string[];
  /** Each job's models, first choice first; the rest are its fallbacks. */
  jobs: Record<ModelJob, ModelRoute[]>;
}

export const CLAUDE_CHAT_MODEL_ID = "claude-sonnet-5-5";
export const CLAUDE_QUICK_MODEL_ID = "claude-haiku-5-5";
export const DEEPSEEK_MODEL_ID = "deepseek-v4.1-flash";

/**
 * Every job runs on a plan: DeepSeek on OpenCode Go does the text and code jobs, Claude Code the crew and design,
 * Codex the images. Chat falls back to Codex on the ChatGPT plan when DeepSeek cannot answer (its plan's limit, an
 * outage), and goes back to DeepSeek as soon as it can. The routine quick and background jobs wait instead, so
 * they never drain the ChatGPT plan. No default bills per call.
 */
export const DEFAULT_MODEL_ROUTING: ModelRouting = {
  banned: [],
  imagesOnly: [],
  payPerUse: [],
  jobs: {
    chat: [{ provider: "opencode-go", model: DEEPSEEK_MODEL_ID }, { provider: "codex", model: "default" }],
    quick: [{ provider: "opencode-go", model: DEEPSEEK_MODEL_ID }],
    background: [{ provider: "opencode-go", model: DEEPSEEK_MODEL_ID }],
    worker: [{ provider: "opencode-go", model: DEEPSEEK_MODEL_ID }],
    // Effort xhigh is what both worker sessions inherited from George's own editor settings before Flyd set it.
    crew: [{ provider: "claude", model: "default", effort: "xhigh" }],
    design: [{ provider: "claude", model: "opus", effort: "xhigh" }],
    images: [{ provider: "codex", model: "default" }],
    // Empty: the checker picks from the text jobs' models, another family than the builder's (checkerModelChain).
    checker: [],
  },
};

/** ~/.flyd/models.json; FLYD_MODELS_PATH points elsewhere. Tests never read George's own file. */
export function modelRoutingPath(): string | null {
  const configured = process.env.FLYD_MODELS_PATH?.trim();
  if (configured) return configured;
  return process.env.VITEST ? null : join(resolveFlydDir(), "models.json");
}

let override: ModelRouting | null = null;
let cached: { path: string; stamp: string; routing: ModelRouting; file: Partial<Record<ModelJob, true>> } | null = null;

/** Replace the routing in this process (tests, the eval runner); null goes back to the file. */
export function setModelRouting(routing: { banned?: string[]; imagesOnly?: string[]; payPerUse?: string[]; jobs?: Partial<Record<ModelJob, ModelRoute[]>> } | null): void {
  override = routing ? merged(routing).routing : null;
}

function strings(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim().toLowerCase()) : null;
}

function routes(value: unknown): ModelRoute[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((item) => {
    const provider = typeof item?.provider === "string" ? item.provider.trim().toLowerCase() : "";
    const model = typeof item?.model === "string" ? item.model.trim() : "";
    const effort = provider === "claude" ? claudeCodeEffort(item?.effort) : undefined;
    return provider && model ? [{ provider, model, ...(effort ? { effort } : {}) }] : [];
  });
}

function merged(file: Record<string, unknown>): { routing: ModelRouting; file: Partial<Record<ModelJob, true>> } {
  const jobs = (file.jobs && typeof file.jobs === "object" ? file.jobs : {}) as Record<string, unknown>;
  const fromFile: Partial<Record<ModelJob, true>> = {};
  const routing: ModelRouting = {
    banned: strings(file.banned) ?? DEFAULT_MODEL_ROUTING.banned,
    imagesOnly: strings(file.imagesOnly) ?? DEFAULT_MODEL_ROUTING.imagesOnly,
    payPerUse: strings(file.payPerUse) ?? DEFAULT_MODEL_ROUTING.payPerUse,
    jobs: Object.fromEntries(MODEL_JOBS.map((job) => {
      const listed = routes(jobs[job]);
      if (listed) fromFile[job] = true;
      return [job, listed ?? DEFAULT_MODEL_ROUTING.jobs[job]];
    })) as Record<ModelJob, ModelRoute[]>,
  };
  return { routing, file: fromFile };
}

function loaded(): { routing: ModelRouting; file: Partial<Record<ModelJob, true>> } {
  if (override) return { routing: override, file: {} };
  const path = modelRoutingPath();
  if (!path || !existsSync(path)) return { routing: DEFAULT_MODEL_ROUTING, file: {} };
  let stamp: string;
  try {
    const { mtimeMs, size } = statSync(path);
    stamp = `${mtimeMs}:${size}`;
  } catch {
    return { routing: DEFAULT_MODEL_ROUTING, file: {} };
  }
  if (cached?.path === path && cached.stamp === stamp) return cached;
  try {
    cached = { path, stamp, ...merged(JSON.parse(readFileSync(path, "utf8"))) };
  } catch (error) {
    console.error(`[flyd] ${path} could not be read, using the default models: ${error instanceof Error ? error.message : String(error)}`);
    cached = { path, stamp, routing: DEFAULT_MODEL_ROUTING, file: {} };
  }
  return cached;
}

export function loadModelRouting(): ModelRouting {
  return loaded().routing;
}

/** What set a job's models, for `flyd doctor`. */
export function modelRoutingSource(job: ModelJob): string {
  if (override) return "in-process override";
  return loaded().file[job] ? `${modelRoutingPath()} jobs.${job}` : "code default";
}

/** George's standing rule. It is code, not configuration: models.json and environment variables cannot lift it. */
export const OPENCODE_RULE = "OpenCode is only for DeepSeek models";

/** True when a non-DeepSeek model would go through OpenCode; `via` is the provider name or the endpoint URL. */
export function breaksOpenCodeRule(via: string | undefined, model: string): boolean {
  if (!/^(?:opencode(?:-go)?$|https?:\/\/(?:[^/]*\.)?opencode\.ai(?=[:/]|$))/i.test((via ?? "").trim())) return false;
  return !/^deepseek[-/]/i.test(model.trim().replace(/^opencode(?:-go)?[:/]/i, ""));
}

/** Throws before a non-DeepSeek model is sent through OpenCode. */
export function refuseOpenCodeRule(via: string | undefined, model: string, work: string): void {
  if (breaksOpenCodeRule(via, model)) throw new Error(`${OPENCODE_RULE}: ${model} may not go through OpenCode; ${work} needs another provider`);
}

/**
 * George's standing rule: every text and vision model call runs on a plan he already pays for, never on a key
 * that bills per call. Voice is exempt by his choice, and Jev is not covered. It is code: a job's list, a fallback, an environment variable or a base URL cannot lift it.
 * Only `payPerUse` in ~/.flyd/models.json does, one named provider at a time, and it is empty unless he says so.
 */
export const SUBSCRIPTION_RULE = "Flyd's models run on George's subscriptions, never on a pay-per-use key";

/** The plans: DeepSeek on OpenCode Go, and the Claude Code, cursor-agent and Codex CLIs on his own logins. */
const SUBSCRIPTION_PROVIDERS = ["opencode-go", "claude", "cursor", "codex"];
const API_HOSTS: Record<string, string> = {
  "api.anthropic.com": "anthropic",
  "api.openai.com": "openai",
  "openrouter.ai": "openrouter",
  "api.commandcode.ai": "commandcode",
  "api.x.ai": "xai",
};

/**
 * Who bills a call: the provider a "provider:model" or "provider/model" target names, or the one behind an
 * endpoint URL. A model on this machine is "local"; an endpoint nobody has named is its own host.
 */
export function billingProvider(via: string | undefined): string {
  const name = (via ?? "").trim().toLowerCase();
  if (!/^https?:\/\//.test(name)) return name.split(/[:/]/)[0]!;
  let url: URL;
  try { url = new URL(name); } catch { return name; }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || /^127\./.test(host)) return "local";
  if (host === "opencode.ai" || host.endsWith(".opencode.ai")) return url.pathname.startsWith("/inference/go") ? "opencode-go" : "opencode";
  return API_HOSTS[host] ?? host;
}

/** True when a call through this provider, target or endpoint would bill per call and George has not allowed it. */
export function billsPerCall(via: string | undefined, routing = loadModelRouting()): boolean {
  const provider = billingProvider(via);
  if (provider === "local" || SUBSCRIPTION_PROVIDERS.includes(provider)) return false;
  return !routing.payPerUse.includes(provider);
}

/** Throws before a call is sent on a key that bills per call. */
export function refusePayPerUse(via: string | undefined, model: string, work: string): void {
  if (billsPerCall(via)) throw new Error(`${SUBSCRIPTION_RULE}: ${model} through ${billingProvider(via) || "an unnamed provider"} bills per call; ${work} needs a model on a plan`);
}

/** True when a model, worker or endpoint names a banned provider or model family. */
export function isBanned(target: string | undefined, routing = loadModelRouting()): boolean {
  const name = (target ?? "").trim().toLowerCase();
  return routing.banned.some((banned) => name.includes(banned));
}

/** True when the target runs on a provider kept for images only. */
export function isImagesOnly(target: string | undefined, routing = loadModelRouting()): boolean {
  const name = (target ?? "").trim().toLowerCase();
  return routing.imagesOnly.some((provider) => name === provider || name.startsWith(`${provider}/`) || name.startsWith(`${provider}:`));
}

/** How the job's callers spell a route: crew and design "provider/model", the API jobs "provider:model". */
export function routeTarget(job: ModelJob, route: ModelRoute): string {
  return job === "crew" || job === "design" ? `${route.provider}/${route.model}` : `${route.provider}:${route.model}`;
}

/**
 * The model family a "provider:model" or "provider/model" belongs to: a checker from the builder's own family
 * shares its blind spots. Read from the model's name first (OpenRouter and CommandCode serve many families),
 * then from the provider.
 */
export function modelFamily(target: string): string {
  const name = target.trim().toLowerCase();
  const families: Array<[string, RegExp]> = [
    ["claude", /claude|anthropic|\bopus\b|\bsonnet\b|\bhaiku\b/],
    ["openai", /\bgpt|openai|codex|(?:^|[:/])o\d/],
    ["gemini", /gemini|google/],
    ["grok", /grok|xai/],
    ["llama", /llama|meta-/],
    ["mistral", /mistral|mixtral|codestral/],
    ["qwen", /qwen/],
    ["deepseek", /deepseek/],
    ["kimi", /kimi|moonshot/],
    ["glm", /\bglm|zhipu|z-ai/],
    ["mercury", /mercury|inception/],
  ];
  // The Claude Code CLI on its own default model is Claude.
  if (/^claude[:/]/.test(name)) return "claude";
  return families.find(([, pattern]) => pattern.test(name))?.[0] ?? name.split(/[:/]/)[0]!;
}

/**
 * A job's models in order, minus banned providers, providers that bill per call, anything but DeepSeek on
 * OpenCode and, for every job but images, the images-only allowance. The one place a job's model list is read.
 */
export function modelRoutes(job: ModelJob, routing = loadModelRouting()): ModelRoute[] {
  return routing.jobs[job].filter((route) => {
    const target = routeTarget(job, route);
    return !isBanned(target, routing) && !billsPerCall(route.provider, routing) && !breaksOpenCodeRule(route.provider, route.model) && (job === "images" || !isImagesOnly(target, routing));
  });
}

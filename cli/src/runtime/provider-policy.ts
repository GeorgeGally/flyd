import { breaksOpenCodeRule, isBanned, isImagesOnly, refuseOpenCodeRule } from "./model-routing.js";

/**
 * Which providers Flyd may send work to. The lists live in the model-routing config
 * (runtime/model-routing.ts, ~/.flyd/models.json), so these checks follow it:
 *
 * - `banned` providers and model families are never used, not even as a fallback.
 * - `imagesOnly` providers do images only. None by default: Codex on George's ChatGPT plan does
 *   the images and answers chat behind DeepSeek; a config that lists it here keeps it to images.
 * - A coding worker on that same ChatGPT plan (the Codex worker by name, a "codex/…" target, an
 *   OpenCode-style "openai/…" id) is never used, whatever the config says: coding would drain the
 *   plan. Only a "codex:<model>" text route answers.
 *
 * Flyd's own "openai:…" models go through the separately billed OPENAI_API_KEY, not the
 * ChatGPT allowance: the subscription rule (model-routing.ts) refuses those, not this file.
 */
export function spendsChatGptAllowance(target: string | undefined): boolean {
  const name = (target ?? "").trim().toLowerCase();
  return isImagesOnly(target) || name === "codex" || name.startsWith("codex/") || name.startsWith("openai/");
}

/** Throws before any text, code, review or chat work is sent to the ChatGPT/Codex allowance. */
export function refuseChatGptAllowance(target: string | undefined, work: string): void {
  if (!spendsChatGptAllowance(target)) return;
  throw new Error(`${target} runs on George's ChatGPT/Codex allowance, which is kept for images only; ${work} needs another provider`);
}

/** A provider the model-routing config bans, by provider prefix or by model name, through any route. */
export function isRetiredProvider(target: string | undefined): boolean {
  return isBanned(target);
}

/** The OpenCode provider and model a "opencode-go:model" or "opencode/model" target names. */
function openCodeTarget(target: string | undefined): [string, string] | null {
  const named = /^(opencode(?:-go)?)[:/](.+)$/i.exec((target ?? "").trim());
  return named ? [named[1]!, named[2]!] : null;
}

/** A model or worker Flyd may use for text, code, review or chat work. */
export function allowedForText(target: string | undefined): boolean {
  const openCode = openCodeTarget(target);
  return !isRetiredProvider(target) && !spendsChatGptAllowance(target) && !(openCode && breaksOpenCodeRule(...openCode));
}

/** Throws before text, code, review or chat work goes anywhere but an allowed provider. */
export function refuseForText(target: string | undefined, work: string): void {
  refuseChatGptAllowance(target, work);
  const openCode = openCodeTarget(target);
  if (openCode) refuseOpenCodeRule(...openCode, work);
  if (isRetiredProvider(target)) throw new Error(`${target} is a provider Flyd no longer uses (banned in its model config); ${work} needs another provider`);
}

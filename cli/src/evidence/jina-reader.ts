import type { FetchLike } from "./adapters/common.js";
import { asFailure, ProviderFailure, responseFailure, sharedCooldowns, type ProviderCooldowns } from "./provider-cooldown.js";

export const READER = "Jina Reader";
const ENDPOINT = "https://r.jina.ai/";
const TIMEOUT_MS = 20_000;

export interface ReaderOptions {
  env?: NodeJS.ProcessEnv;
  cooldowns?: ProviderCooldowns;
  format?: "html";
}

/** `status` is what the page itself answered, which the reader reports inside its own 200. */
export interface ReaderPage { title?: string; content: string; status: number }

/**
 * Reads a public page through Jina's reader, which fetches and renders it from
 * its own servers. Works without a key at about 20 requests a minute, so every
 * caller shares one cooldown.
 */
export async function readThroughJina(fetchFn: FetchLike, url: string, options: ReaderOptions = {}): Promise<ReaderPage> {
  const cooldowns = options.cooldowns ?? sharedCooldowns;
  const key = (options.env ?? process.env).JINA_API_KEY?.trim();
  const resting = cooldowns.blocked(READER);
  if (resting && resting.kind !== "network") throw new ProviderFailure(resting.kind, resting.message);
  let data: { title?: string; content?: string; html?: string; httpStatus?: number } | undefined;
  try {
    const response = await fetchFn(ENDPOINT, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(options.format ? { "X-Return-Format": options.format } : {}),
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw await responseFailure(response, Boolean(key));
    ({ data } = await response.json() as { data?: typeof data });
    cooldowns.succeed(READER);
  } catch (error) {
    const failure = asFailure(error);
    cooldowns.fail(READER, failure.kind, failure.retryAfterMs, failure.message);
    throw failure;
  }
  // From here the reader did its job; what is wrong is the page.
  const status = data?.httpStatus ?? 200;
  if (status === 403 || status === 429) throw new ProviderFailure("blocked", `the page refused it (HTTP ${status})`);
  if (status >= 400) throw new ProviderFailure("other", `the page answered HTTP ${status}`);
  const content = (options.format === "html" ? data?.html : data?.content)?.trim();
  if (!content) throw new ProviderFailure("other", "found no text on the page");
  return { title: data?.title?.trim() || undefined, content, status };
}

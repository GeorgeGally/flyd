import { Agent } from "undici";
import { apiModelId, getKey, resolveModelConnection, usesOpenAITransport } from "../lib/config.js";
import { qualifiedModelProvider } from "../runtime/flyd-worker-config.js";
import { opencodeHeaders } from "../runtime/opencode-headers.js";
import { deepseekShortAnswer } from "../runtime/claude-thinking.js";
import { openAITokens, recordTokenUsage } from "../lib/token-usage.js";
import { meteredCall, meteredEnabled } from "../lib/metered-budget.js";

// Dictation latency is dominated by round trips, so its requests share one
// keep-alive pool. fn down warms it (TLS to the transcription and cleanup
// hosts) while George is still speaking; the default pool drops idle sockets
// after 4 s, which a spoken sentence outlasts.

const dispatcher = new Agent({ keepAliveTimeout: 60_000, keepAliveMaxTimeout: 120_000 });
const OPENAI_ORIGIN = "https://api.openai.com";
const WARM_INTERVAL_MS = 30_000;
const lastWarmed = new Map<string, number>();

/**
 * A pooled socket the server already closed fails as a bare "fetch failed" before
 * any reply. Transcription and cleanup are safe to repeat, so that one failure is
 * retried once on a fresh connection; an abort or timeout is not retried.
 */
export async function dictationFetch(url: string, init: RequestInit = {}, send: typeof fetch = fetch): Promise<Response> {
  try {
    return await send(url, { ...init, dispatcher } as RequestInit);
  } catch (error) {
    if (init.signal?.aborted || !(error instanceof TypeError) || (meteredEnabled() && init.method === "POST")) throw error;
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    console.warn(`[Flyd Core] Dictation request failed (${cause?.code ?? cause?.message ?? error.message}); retrying on a fresh connection`);
    return send(url, init);
  }
}

/** Hosts a dictation will talk to: transcription always, cleanup when a model is set. */
export function dictationOrigins(dictateModel = getKey("FLYD_DICTATE_MODEL")?.trim()): string[] {
  const origins = [OPENAI_ORIGIN];
  if (dictateModel) {
    try {
      const { baseURL } = resolveModelConnection(dictateModel);
      origins.push(baseURL ? new URL(baseURL).origin : OPENAI_ORIGIN);
    } catch {
      // Misconfigured cleanup model: cleanup will fall back; nothing to warm.
    }
  }
  return [...new Set(origins)];
}

/** Fire-and-forget; never awaited by the recording path. */
export function warmDictationHosts(now = Date.now()): void {
  for (const origin of dictationOrigins()) {
    if (now - (lastWarmed.get(origin) ?? 0) < WARM_INTERVAL_MS) continue;
    lastWarmed.set(origin, now);
    dictationFetch(origin, { method: "HEAD", signal: AbortSignal.timeout(5_000) })
      .then((response) => response.body?.cancel())
      .catch(() => {});
  }
}

export interface CompletionRequest {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  signal: AbortSignal;
}

export type CompleteText = (request: CompletionRequest) => Promise<string>;

/** One OpenAI-compatible chat completion, no evidence enrichment, no failover. */
export const completeText: CompleteText = async ({ model, system, user, maxTokens, signal }) => {
  if (!usesOpenAITransport(model)) {
    throw new Error(`Dictation cleanup needs an OpenAI-compatible model, got ${model}`);
  }
  const connection = resolveModelConnection(model);
  const provider = qualifiedModelProvider(model);
  const request = {
    model: apiModelId(model),
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    ...(provider === "openrouter"
      ? { max_tokens: maxTokens, temperature: 0, reasoning: { enabled: false } }
      : { max_completion_tokens: maxTokens }),
    ...deepseekShortAnswer(apiModelId(model), maxTokens),
  };
  const body = await meteredCall(model, "dictation", request, maxTokens, async () => {
    const response = await dictationFetch(`${connection.baseURL ?? `${OPENAI_ORIGIN}/v1`}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${connection.apiKey}`, "Content-Type": "application/json", ...opencodeHeaders(connection.baseURL) },
      body: JSON.stringify(request), signal,
    });
    if (!response.ok) throw Object.assign(new Error(`Dictation cleanup HTTP ${response.status}`), { status: response.status });
    return response.json() as Promise<{ choices?: Array<{ message?: { content?: string | null } }>; usage?: Parameters<typeof openAITokens>[0] }>;
  }, answer => openAITokens(answer.usage));
  try { recordTokenUsage({ source: "dictation", model, tokens: openAITokens(body.usage) }); } catch { /* bookkeeping never breaks a call */ }
  return body.choices?.[0]?.message?.content ?? "";
};

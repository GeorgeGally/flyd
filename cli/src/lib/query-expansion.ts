import { usesOpenAITransport, defaultModel, getKey, quickModelChain } from "./config.js";
import { openAITokens, recordTokenUsage } from "./token-usage.js";
import { meteredCall, meteredEnabled } from "./metered-budget.js";
import { apiModelId } from "./config.js";
import { billsPerCall, refuseOpenCodeRule, refusePayPerUse } from "../runtime/model-routing.js";

export interface ExpandedQuery {
  type: "lex" | "vec" | "hyde";
  query: string;
}

const EXPANSION_PROMPT = `You are a search query expansion engine. Given a user's question, generate 3 search-optimized variants:

1. A keyword-focused version (for exact word matching)
2. A semantic/paraphrased version (for meaning-based matching)
3. A hypothetical answer/document (what a relevant document might say)

Return EXACTLY 3 lines in this format:
lex: <keyword query>
vec: <semantic query>
hyde: <hypothetical document text>

Keep each under 100 words. Be specific and include key concepts.

User question: "{query}"`;

async function queryOpenAI(prompt: string, model: string): Promise<string> {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey: getKey("OPENAI_API_KEY"), ...(meteredEnabled() ? { maxRetries: 0 } : {}) });
  const modelId = apiModelId(model);
  refuseOpenCodeRule(process.env.OPENAI_BASE_URL, modelId, "a search rewrite");
  refusePayPerUse(process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1", modelId, "a search rewrite");
  const res = await meteredCall("openai:" + modelId, "query-expansion",
    { prompt }, 400, () => client.chat.completions.create({
      model: modelId,
      max_tokens: 400,
      messages: [{ role: "user", content: prompt }],
    }), response => openAITokens(response.usage));
  try { recordTokenUsage({ source: "query-expansion", model, tokens: openAITokens(res.usage) }); } catch { /* bookkeeping never breaks a call */ }
  if (!res.choices.length) throw new Error("OpenAI returned empty choices");
  return res.choices[0].message.content ?? "";
}

/** The OpenAI fallback model for a rewrite, when its key is set and George has allowed OpenAI to bill per call. */
function openAIRewriteModel(model?: string): string | null {
  if (!getKey("OPENAI_API_KEY") || billsPerCall(process.env.OPENAI_BASE_URL ?? "openai")) return null;
  const m = model ?? defaultModel();
  return usesOpenAITransport(m) && !/^opencode(?:-go)?[:/]/i.test(m) ? m : "gpt-4o-mini";
}

/**
 * The model that rewrites a search when qmd's on-device expansion fails.
 */
export function queryExpansionModel(model?: string): string | null {
  if (model) return openAIRewriteModel(model);
  try {
    return quickModelChain()[0] ?? openAIRewriteModel();
  } catch {
    return openAIRewriteModel();
  }
}

export async function expandQuery(
  query: string,
  model?: string,
): Promise<ExpandedQuery[]> {
  const openai = openAIRewriteModel(model);
  if (model && !openai) {
    // No API key — return original query as fallback
    return [
      { type: "lex", query },
      { type: "vec", query },
    ];
  }

  try {
    const prompt = EXPANSION_PROMPT.replace("{query}", query);
    const result = model
      ? await queryOpenAI(prompt, openai!)
      : await (await import("./llm.js")).quickQuery(prompt, { source: "query-expansion" }).catch(async (error) => {
          const { classifyProviderFailure } = await import("./llm.js");
          const reason = classifyProviderFailure(error);
          if (openai && ["quota", "outage", "budget", "model_unavailable"].includes(reason))
            return queryOpenAI(prompt, openai);
          throw error; // Never route a safety refusal or invalid/auth request to a different model.
        });

    const lines = result.trim().split("\n");
    const expanded: ExpandedQuery[] = [];
    const queryLower = query.toLowerCase();
    const queryTerms = queryLower.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);

    for (const line of lines) {
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;

      const type = line.slice(0, colonIdx).trim() as "lex" | "vec" | "hyde";
      if (type !== "lex" && type !== "vec" && type !== "hyde") continue;

      const text = line.slice(colonIdx + 1).trim();
      if (!text) continue;

      // Ensure expanded query contains at least one original query term
      const textLower = text.toLowerCase();
      const hasOriginalTerm = queryTerms.some((term) => textLower.includes(term));
      if (!hasOriginalTerm) continue;

      expanded.push({ type, query: text });
    }

    // Always include original query as fallback
    const hasOriginal = expanded.some((e) => e.query === query);
    if (!hasOriginal) {
      expanded.push({ type: "lex", query });
    }

    return expanded.length > 0 ? expanded : [{ type: "lex", query }];
  } catch (err) {
    console.error("query expansion failed:", err instanceof Error ? err.message : String(err));
    return [{ type: "lex", query }];
  }
}

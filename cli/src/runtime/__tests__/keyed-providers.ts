/**
 * The providers that bill per call, for tests of their transports. The subscription rule
 * (model-routing.ts) refuses each of them unless a config names it in `payPerUse`, so a test that
 * exercises an API transport names them here, the way George's own config would have to.
 */
export const KEYED_PROVIDERS = ["anthropic", "openai", "openrouter", "commandcode", "opencode", "xai"];

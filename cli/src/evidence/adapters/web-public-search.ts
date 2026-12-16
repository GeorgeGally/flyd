import { sharedCooldowns, type ProviderCooldowns } from "../provider-cooldown.js";
import type { CapabilityAdapter, CapabilityProbe, EvidenceItem, EvidenceSearchRequest } from "../types.js";
import { keylessWebSearch } from "../web-search.js";
import { makeEvidenceItem, type FetchLike } from "./common.js";

export interface PublicSearchOptions {
  fetchFn?: FetchLike;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  cooldowns?: ProviderCooldowns;
}

/** Keyless web.search: the same keyless providers chat uses, behind Jina Search when that has a key. */
export class PublicSearchAdapter implements CapabilityAdapter {
  readonly id = "web:public-search";
  readonly capability = "web" as const;
  readonly priority = 20;
  readonly operations = ["search"] as const;
  readonly signals = ["reference", "first_party", "news"] as const;

  constructor(private readonly options: PublicSearchOptions = {}) {}

  async probe(): Promise<CapabilityProbe> {
    // Not probed over the network: each request spends the small keyless allowance.
    return { status: "degraded", reason: "keyless search through DuckDuckGo, then open sources; limited requests per minute" };
  }

  async search(request: EvidenceSearchRequest): Promise<EvidenceItem[]> {
    const results = await keylessWebSearch(request.query, request.limit, this.options.fetchFn ?? fetch, {
      env: this.options.env, cooldowns: this.options.cooldowns ?? sharedCooldowns,
    });
    return results.map(({ title, url, snippet }, index) => makeEvidenceItem({
      capability: this.capability, backend: this.id, kind: "reference",
      title, content: snippet || title, locator: url, sourceItemId: url,
      queryLabel: request.queryLabel, nativeRank: index + 1, sourceQuality: 0.7,
      now: this.options.now?.(),
    }));
  }
}

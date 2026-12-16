import { describe, expect, it } from "vitest";
import type { FetchLike } from "../adapters/common.js";
import { JinaReaderAdapter } from "../adapters/web-jina.js";
import { PublicSearchAdapter } from "../adapters/web-public-search.js";
import { createDefaultEvidenceRegistry } from "../default-registry.js";
import { EvidenceEngine } from "../evidence-engine.js";
import { READER as READER_NAME } from "../jina-reader.js";
import { ProviderCooldowns } from "../provider-cooldown.js";
import { parseDuckDuckGo, webSearch, webSearchHealth, webSearchState } from "../web-search.js";

// Synthetic pages in the shape DuckDuckGo's HTML endpoint serves.
const hit = (url: string, title: string, snippet: string) => `<div class="result results_links web-result">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(url)}&amp;rut=abc">${title}</a></h2>
  <a class="result__snippet" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(url)}&amp;rut=abc">${snippet}</a></div>`;
const page = (...hits: string[]) => `<html><body><div id="links" class="results">${hits.join("\n")}</div></body></html>`;
const GOOD = page(hit("https://example.org/a?b=1", "Example &amp; Sons", "The <b>current</b> version is 9.&#x27;"), hit("https://example.net/", "Second", "Two"));
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

type Reply = () => Response | Promise<Response>;
/** Routes by host, counts calls, and rejects any host a test did not expect. */
function network(routes: Record<string, Reply>) {
  const hosts: string[] = [];
  const fetchFn: FetchLike = async (input) => {
    const host = new URL(String(input)).host;
    hosts.push(host);
    const reply = routes[host];
    if (!reply) throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
    return reply();
  };
  return { fetchFn, hosts };
}
function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms: number) => { time += ms; } };
}
const DDG = "html.duckduckgo.com", READER = "r.jina.ai", BRAVE = "api.search.brave.com", OPENAI = "api.openai.com", WIKI = "en.wikipedia.org";
const reader = (html: string): Reply => () => json(200, { data: { html, httpStatus: 200 } });

describe("DuckDuckGo results", () => {
  it("unwraps links, decodes text and drops ads", () => {
    const ad = `<h2><a class="result__a" href="https://duckduckgo.com/y.js?ad_domain=example.com">Buy</a></h2>`;
    expect(parseDuckDuckGo(page(ad, hit("https://example.org/a?b=1", "Example &amp; Sons", "The <b>current</b> one")))).toEqual([
      { title: "Example & Sons", url: "https://example.org/a?b=1", snippet: "The current one" },
    ]);
  });
  it("tells an empty result page from a page that is not a result page", () => {
    expect(parseDuckDuckGo(page())).toEqual([]);
    expect(parseDuckDuckGo("<html><body>Select all squares containing a duck</body></html>")).toBeNull();
  });
});

describe("web search chain", () => {
  it("answers without any key", async () => {
    const { fetchFn, hosts } = network({ [DDG]: () => new Response(GOOD) });
    const out = await webSearch("example version", 5, fetchFn, { env: {}, cooldowns: new ProviderCooldowns() });
    expect(out).toContain('Web results for "example version" (DuckDuckGo)');
    expect(out).toContain("https://example.org/a?b=1");
    expect(hosts).toEqual([DDG]);
  });

  it("falls to the next provider on a 429 and leaves the limited one alone until its cooldown ends", async () => {
    const time = clock();
    const cooldowns = new ProviderCooldowns({ now: time.now, random: () => 0.5 });
    const { fetchFn, hosts } = network({ [DDG]: () => new Response("slow down", { status: 429, headers: { "Retry-After": "120" } }), [READER]: reader(GOOD) });
    const run = () => webSearch("q", 5, fetchFn, { env: {}, cooldowns });
    expect(await run()).toContain("(DuckDuckGo through Jina Reader)");
    time.advance(119_000);
    await run();
    expect(hosts).toEqual([DDG, READER, READER]);
    time.advance(2_000);
    await run();
    expect(hosts.slice(3)).toEqual([DDG, READER]);
  });

  it("reaches DuckDuckGo through the reader when this network blocks it", async () => {
    const { fetchFn } = network({ [READER]: reader(GOOD) });
    expect(await webSearch("q", 5, fetchFn, { env: {}, cooldowns: new ProviderCooldowns() })).toContain("https://example.net/");
  });

  it("takes a human check as a no: moves on, and does not ask that way again while it rests", async () => {
    const { fetchFn, hosts } = network({ [DDG]: () => new Response("<p>Select all ducks</p>", { status: 202 }), [READER]: () => json(200, { data: { html: "<p>Select all ducks</p>", httpStatus: 202 } }), [BRAVE]: () =>
      json(200, { web: { results: [{ title: "B", url: "https://example.org/b", description: "from brave" }] } }) });
    const cooldowns = new ProviderCooldowns();
    const options = { env: { BRAVE_SEARCH_API_KEY: "k" }, cooldowns };
    expect(await webSearch("q", 5, fetchFn, options)).toContain("(Brave Search)");
    await webSearch("q2", 5, fetchFn, options);
    expect(hosts).toEqual([DDG, READER, BRAVE, BRAVE]);
    expect(cooldowns.blocked(READER_NAME)).toBeNull(); // the reader itself did nothing wrong
  });

  it("tries a provider that only lost its connection again, instead of refusing while it cools down", async () => {
    let online = false;
    const cooldowns = new ProviderCooldowns({ now: clock().now });
    const fetchFn: FetchLike = async (input) => {
      if (!online) throw new TypeError("fetch failed");
      return new URL(String(input)).host === DDG ? new Response(GOOD) : json(500, {});
    };
    expect(await webSearch("q", 5, fetchFn, { env: {}, cooldowns })).toMatch(/^Error: web search failed/);
    online = true;
    expect(await webSearch("q", 5, fetchFn, { env: {}, cooldowns })).toContain("(DuckDuckGo)");
  });

  it("says in plain words what failed at each step, and shows no key", async () => {
    const cooldowns = new ProviderCooldowns();
    const { fetchFn } = network({
      [READER]: () => new Response("", { status: 429 }),
      [BRAVE]: () => json(422, { error: { code: "SUBSCRIPTION_TOKEN_INVALID" } }),
      [OPENAI]: () => json(429, { error: { code: "insufficient_quota" } }),
      [WIKI]: () => new Response("", { status: 503 }),
    });
    const env = { BRAVE_SEARCH_API_KEY: "secret-brave", OPENAI_API_KEY: "secret-openai" };
    const out = await webSearch("q", 5, fetchFn, { env, cooldowns });
    expect(out).toMatch(/^Error: web search failed \(/);
    expect(out).toContain("DuckDuckGo: could not connect");
    expect(out).toContain("DuckDuckGo through Jina Reader: too many requests");
    expect(out).toContain("Brave Search: its key was rejected");
    expect(out).toContain("OpenAI web search: its account is out of credit");
    expect(out).toContain("Wikipedia: the service is down");
    expect(out).toContain("Nothing was checked online");
    expect(out).not.toContain("secret-");
    const again = await webSearch("q", 5, fetchFn, { env, cooldowns });
    expect(again).toContain("Brave Search: its key was rejected");
  });

  it("does not write a key off because one query was refused", async () => {
    let calls = 0;
    const { fetchFn } = network({ [BRAVE]: () => { calls += 1; return json(422, { error: { code: "VALIDATION" } }); } });
    const options = { env: { BRAVE_SEARCH_API_KEY: "k" }, cooldowns: new ProviderCooldowns() };
    await webSearch("q", 5, fetchFn, options);
    await webSearch("q2", 5, fetchFn, options);
    expect(calls).toBe(2);
  });

  it("asks the open sources one at a time and stops at the first that answers", async () => {
    const net = network({
      "api.mwmbl.org": () => json(200, [{ url: "https://example.org/ducks", title: [{ value: "Duck guide" }], extract: [{ value: "All about ducks" }] }]),
      "news.google.com": () => new Response("<rss></rss>"),
      [WIKI]: () => json(200, { query: { search: [] } }),
    });
    const out = await webSearch("duck pond", 4, net.fetchFn, { env: {}, cooldowns: new ProviderCooldowns() });
    expect(out).toContain("(Mwmbl; open sources only, narrower than a full web search)");
    expect(out).toContain("1. Duck guide\nhttps://example.org/ducks\nAll about ducks");
    expect(net.hosts).not.toContain("news.google.com");
    expect(net.hosts).not.toContain(WIKI);
  });

  it("falls to the next open source only after the earlier one failed", async () => {
    const net = network({ [WIKI]: () => json(200, { query: { search: [{ title: "Duck pond", snippet: "A pond" }] } }) });
    const out = await webSearch("duck pond", 4, net.fetchFn, { env: {}, cooldowns: new ProviderCooldowns() });
    expect(out).toContain("(Wikipedia; open sources only");
    expect(net.hosts.indexOf("api.mwmbl.org")).toBeLessThan(net.hosts.indexOf("news.google.com"));
  });

  it.each([
    "email jane.doe@example.org about the invoice",
    "call +44 20 7946 0958 back",
    "who owns 415-555-0132",
    "who called from 081200000000",
    "who is 0812-0000-0000",
    "call 020 7946 0958",
    "error with sk-proj-Zx81testsecretvalue000111222",
    "decode eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.c2ln",
    "key AbC-12dEfGh_34iJkLmN56opQr",
    "open 123e4567-e89b-12d3-a456-426614174000",
    "is sk_test4eC39HqLyjWDarjtT1zdp7dc leaked",
    "token a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6 meaning",
  ])("never sends a query with private details to a provider without the owner's key: %s", async (query) => {
    const net = network({});
    const out = await webSearch(query, 3, net.fetchFn, { env: {}, cooldowns: new ProviderCooldowns() });
    expect(net.hosts).toEqual([]);
    expect(out).toContain("skipped to protect private details");
    expect(out).not.toContain("example.org");
  });

  it("still uses a keyed provider for a query with private details, and never rests the keyless ones", async () => {
    const cooldowns = new ProviderCooldowns();
    const net = network({ [BRAVE]: () => json(200, { web: { results: [{ title: "T", url: "https://example.org/x", description: "d" }] } }) });
    const out = await webSearch("find jane.doe@example.org", 3, net.fetchFn, { env: { BRAVE_SEARCH_API_KEY: "k" }, cooldowns });
    expect(net.hosts).toEqual([BRAVE]);
    expect(out).toContain("Brave Search");
    expect(cooldowns.all()).toEqual([]);
  });

  it("does not mistake ordinary queries for private details", async () => {
    for (const query of ["flight BA2490 on 2026-12-16 costs $1,299.99", "node 24.22.3 release notes", "Supercalifragilisticexpialidocious meaning", "some-long-article-title-about-2026-results", "gpt-4o-mini-transcribe-2025-12-15 pricing", "ISBN 978-1484259047", "CVE-2026-12345678", "events 09-12-2026 to 05/01/2027", "population 1990 2000 2010 2020", "iPhone-17-Pro-Max-review-2026"]) {
      const net = network({ [DDG]: () => new Response(GOOD) });
      await webSearch(query, 3, net.fetchFn, { env: {}, cooldowns: new ProviderCooldowns() });
      expect(net.hosts).toEqual([DDG]);
    }
  });
});

describe("cooldowns", () => {
  it("doubles with repeated limits, jitters, stays bounded, and clears on success", () => {
    const time = clock();
    const cooldowns = new ProviderCooldowns({ now: time.now, random: () => 1 });
    const wait = () => cooldowns.blocked("p")!.until - time.now();
    cooldowns.fail("p", "rate");
    expect(wait()).toBe(72_000);
    cooldowns.fail("p", "rate");
    expect(wait()).toBe(144_000);
    for (let i = 0; i < 20; i += 1) cooldowns.fail("p", "rate");
    expect(wait()).toBeLessThanOrEqual(36 * 60_000);
    cooldowns.succeed("p");
    expect(cooldowns.blocked("p")).toBeNull();
    cooldowns.fail("p", "rate", 10 * 24 * 3_600_000);
    expect(wait()).toBeLessThanOrEqual(3_600_000);
  });
});

describe("web search health", () => {
  it("names the working provider and why the others were passed over, on one line", async () => {
    const { fetchFn } = network({ [READER]: reader(GOOD) });
    const options = { env: {}, cooldowns: new ProviderCooldowns() };
    expect(webSearchState(options.cooldowns)).toBe("not used yet since Flyd started");
    const line = await webSearchHealth(fetchFn, options);
    expect(line).toBe("Web search: working, using DuckDuckGo through Jina Reader (DuckDuckGo: could not connect)");
    expect(webSearchState(options.cooldowns)).toMatch(/^working, last answered by DuckDuckGo through Jina Reader at /);
  });
  it("says it is down when nothing answers", async () => {
    const line = await webSearchHealth(network({}).fetchFn, { env: {}, cooldowns: new ProviderCooldowns() });
    expect(line).toMatch(/^Web search: NOT working \(DuckDuckGo: could not connect/);
    expect(line).not.toContain("\n");
  });
});

describe("Evidence Engine web search", () => {
  it("searches without a key", async () => {
    const { fetchFn } = network({ [DDG]: () => new Response(GOOD) });
    const items = await new PublicSearchAdapter({ fetchFn, cooldowns: new ProviderCooldowns() }).search({ query: "q", queryLabel: "main", limit: 1 });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ capability: "web", locator: "https://example.org/a?b=1", title: "Example & Sons" });
  });
  it("lets the reader rest everywhere after one caller meets its limit", async () => {
    const cooldowns = new ProviderCooldowns();
    const { fetchFn, hosts } = network({ [READER]: () => new Response("", { status: 429 }) });
    const adapter = new JinaReaderAdapter({ fetchFn, cooldowns });
    await expect(adapter.read({ locator: "https://example.org/" })).rejects.toThrow(/429/);
    expect((await adapter.probe()).status).toBe("degraded");
    expect(await webSearch("q", 5, fetchFn, { env: {}, cooldowns })).toContain("through Jina Reader: too many requests");
    expect(hosts.filter((host) => host === READER)).toHaveLength(1);
  });
  it("uses the keyless search when Jina Search fails on the query itself", async () => {
    const { fetchFn } = network({ [DDG]: () => new Response(GOOD), "s.jina.ai": () => new Response("", { status: 200 }) });
    const flaky: FetchLike = async (input, init) => String(input).includes("s.jina.ai") && init?.method === "POST"
      ? new Response("", { status: 429 }) : fetchFn(input, init);
    const registry = createDefaultEvidenceRegistry({ env: { JINA_API_KEY: "k" }, fetchFn: flaky, commandRunner: async () => { throw new Error("absent"); }, socialMinimumIntervalMs: 0, cooldowns: new ProviderCooldowns() });
    const bundle = await new EvidenceEngine(registry).research("latest example version", "quick");
    expect(bundle.evidence.map((item) => item.backend)).toContain("web:public-search");
    expect(bundle.gaps.filter((gap) => gap.capability === "web")).toEqual([]);
  });
});

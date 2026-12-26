import { billsPerCall } from "../runtime/model-routing.js";
import { JinaSearchAdapter } from "./adapters/web-jina.js";
import { BROWSER_HEADERS, type FetchLike } from "./adapters/common.js";
import { READER, readThroughJina } from "./jina-reader.js";
import { asFailure, ProviderFailure, responseFailure, sharedCooldowns, type ProviderCooldowns } from "./provider-cooldown.js";

// Flyd's web search: one ordered chain, so a dead key or a busy provider moves
// the question to the next one instead of ending it. DuckDuckGo leads, keyed
// providers join only when their key is configured, and open sources that
// welcome programs are asked one at a time when no full web search can answer.
//
// Privacy policy: a query goes to one provider at a time and never fans out to
// several third parties. A query holding an email address, phone number or
// key-like string is never sent to a provider the owner did not key; the search
// is skipped and says so. Flyd has no marker for personal-context queries that
// reaches this call, so none is checked here.

export interface WebResult { title: string; url: string; snippet: string; date?: string }
export interface WebSearchOptions { env?: NodeJS.ProcessEnv; cooldowns?: ProviderCooldowns }
interface Request { query: string; count: number; fetchFn: FetchLike; env: NodeJS.ProcessEnv; cooldowns: ProviderCooldowns; key: string }
interface Provider {
  name: string;
  label: string;
  /** The environment variable that turns this provider on; absent means it needs no key. */
  key?: string;
  /** An open source narrower than a web search: these are asked one at a time, in order, after every web search has failed. */
  narrow?: boolean;
  /** Whose cooldown applies, when another provider carries the request. */
  carrier?: string;
  /** Results, or a written answer with its sources. */
  run(request: Request): Promise<WebResult[] | string>;
}

const NO_RESULTS = "no results";
const PRIVATE_SKIP = "skipped to protect private details in the question";
const PRIVATE_QUERY = [
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  // Phone numbers: international, 3-3-4, and local ones that start with 0.
  /\+\d[\d\s().-]{8,}\d/,
  /(?<![\d.-])\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\d-])/,
  /(?<![\w.-])\(?0\d{1,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,5}(?![\w-])/,
  // Keys by their usual prefix, signed tokens, and hex.
  /\b(?:sk|pk|rk|ghp|gho|github_pat|xox[bpa]|AKIA)[-_]?(?=[\w-]*\d)[\w-]{16,}/,
  /\beyJ[\w-]{8,}\.[\w-]+/,
  /\b[0-9a-f]{32,}\b/i,
];

/** A long word that keeps switching between letters and digits, as generated keys and ids do and written words do not. */
function looksGenerated(word: string): boolean {
  if (word.length < 20) return false;
  if (/^[A-Za-z0-9+/=]+$/.test(word) && /\d/.test(word) && /[A-Za-z]/.test(word)) return true;
  const switches = word.split(/[^A-Za-z0-9]+/).reduce((sum, part) => sum + (part.match(/[A-Za-z](?=\d)|\d(?=[A-Za-z])/g)?.length ?? 0), 0);
  return switches >= 4;
}

/** True when the query holds something that must not reach a third party the owner did not choose. */
export function hasPrivateDetail(query: string): boolean {
  return PRIVATE_QUERY.some((pattern) => pattern.test(query)) || query.split(/\s+/).some(looksGenerated);
}
/** Said with every answer the open sources give, so it is not mistaken for a full web search. */
const NARROW_NOTE = "open sources only, narrower than a full web search";

function plain(html: string): string {
  return html.replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_all, hex: string) => String.fromCodePoint(Math.min(0x10ffff, parseInt(hex, 16))))
    .replace(/&#(\d+);/g, (_all, code: string) => String.fromCodePoint(Math.min(0x10ffff, Number(code))))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

/** The page a DuckDuckGo result points at, or null for its own links and ads. */
function resultUrl(href: string): string | null {
  try {
    const link = new URL(href.replace(/&amp;/g, "&"), "https://duckduckgo.com");
    const target = new URL(link.searchParams.get("uddg") ?? link.toString());
    return /^https?:$/.test(target.protocol) && !/(?:^|\.)duckduckgo\.com$/.test(target.hostname) ? target.toString() : null;
  } catch {
    return null;
  }
}

/** Results on a DuckDuckGo HTML page; null when the page is something else, such as a challenge or a network's block page. */
export function parseDuckDuckGo(html: string): WebResult[] | null {
  if (!/\bid="links"|class="[^"]*\bno-results\b/.test(html)) return null;
  return html.split(/(?=<a\b[^>]*class="result__a")/).slice(1).flatMap((block) => {
    const link = /^<a\b([^>]*)>([\s\S]*?)<\/a>/.exec(block);
    const url = resultUrl(/\bhref="([^"]*)"/.exec(link?.[1] ?? "")?.[1] ?? "");
    if (!link || !url) return [];
    return [{ title: plain(link[2]), url, snippet: plain(/<a\b[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1] ?? "") }];
  });
}

const duckDuckGoUrl = (query: string): string => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

function duckDuckGoResults(status: number, html: string): WebResult[] {
  // 202 is DuckDuckGo's "select the ducks" check. It is a no: Flyd rests the provider rather than trying to pass.
  if (status === 202) throw new ProviderFailure("blocked", "it wants a person to pass a check first");
  const results = parseDuckDuckGo(html);
  if (!results) throw new ProviderFailure("blocked", "it sent a page with no search results on it");
  return results;
}

async function duckDuckGo({ fetchFn, query }: Request): Promise<WebResult[]> {
  const response = await fetchFn(duckDuckGoUrl(query), { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw await responseFailure(response, false);
  return duckDuckGoResults(response.status, await response.text());
}

async function brave({ fetchFn, query, count, key }: Request): Promise<WebResult[]> {
  const response = await fetchFn(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`, {
    headers: { Accept: "application/json", "X-Subscription-Token": key },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw await responseFailure(response, true);
  const body = await response.json() as { web?: { results?: Array<{ title?: string; url?: string; description?: string; age?: string }> } };
  return (body.web?.results ?? []).flatMap(({ title, url, description, age }) =>
    url ? [{ title: title ?? url, url, snippet: plain(description ?? ""), ...(age ? { date: age } : {}) }] : []);
}

async function jina({ fetchFn, query, count, key }: Request): Promise<WebResult[]> {
  // The adapter reports a bad status only as text, so the status is kept here.
  let failed: Response | undefined;
  const watched: FetchLike = async (input, init) => {
    const response = await fetchFn(input, init);
    if (!response.ok) failed = response.clone();
    return response;
  };
  try {
    const items = await new JinaSearchAdapter({ fetchFn: watched, apiKey: key }).search({ query, queryLabel: "chat web_search", limit: count });
    return items.flatMap((item) => item.locator ? [{ title: item.title ?? item.locator, url: item.locator, snippet: item.content.slice(0, 400) }] : []);
  } catch (error) {
    throw failed ? await responseFailure(failed, true) : error;
  }
}

/** The model behind OpenAI's hosted web search: FLYD_WEB_SEARCH_MODEL, else the default. */
export function webSearchModel(): string {
  return process.env.FLYD_WEB_SEARCH_MODEL?.trim() || "gpt-5.6-luna";
}

/** OpenAI's hosted web search: slower and paid, but returns a cited synthesis. */
async function openAI({ fetchFn, query, key }: Request): Promise<string> {
  const response = await fetchFn("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: webSearchModel(),
      reasoning: { effort: "low" },
      tools: [{ type: "web_search" }],
      input: `Search the web and report the key current facts for: ${query}\nBe concise. Include dates and cite source URLs inline.`,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw await responseFailure(response, true);
  const body = await response.json() as { output?: Array<{ type: string; content?: Array<{ text?: string }> }> };
  return (body.output ?? []).filter((item) => item.type === "message").flatMap((item) => item.content ?? [])
    .map((part) => part.text ?? "").join("\n").replace(/\?utm_source=openai/g, "").trim();
}

/** Mwmbl: a non-profit web index with an open API. */
async function mwmbl({ fetchFn, query }: Request): Promise<WebResult[]> {
  const response = await fetchFn(`https://api.mwmbl.org/api/v1/search/?s=${encodeURIComponent(query)}`, {
    headers: { Accept: "application/json", "User-Agent": "Flyd/1.0" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw await responseFailure(response, false);
  type Words = Array<{ value?: string }>;
  const body = await response.json() as Array<{ url?: string; title?: Words; extract?: Words }>;
  const words = (parts: Words | undefined) => (parts ?? []).map((part) => part.value ?? "").join("").replace(/\s+/g, " ").trim();
  return body.flatMap(({ url, title, extract }) => url && /^https?:/i.test(url) ? [{ title: words(title) || url, url, snippet: words(extract) }] : []);
}

/** Google News' public RSS feed: dated headlines with their publisher. */
async function googleNews({ fetchFn, query }: Request): Promise<WebResult[]> {
  const response = await fetchFn(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`, {
    headers: { Accept: "application/rss+xml, application/xml", "User-Agent": "Flyd/1.0" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw await responseFailure(response, false);
  return (await response.text()).split("<item>").slice(1).flatMap((item) => {
    const field = (name: string) => plain(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(item)?.[1] ?? "");
    const at = Date.parse(field("pubDate"));
    const url = field("link");
    return /^https?:/i.test(url) ? [{ title: field("title"), url, snippet: field("source"), ...(Number.isFinite(at) ? { date: new Date(at).toISOString().slice(0, 10) } : {}) }] : [];
  });
}

async function wikipedia({ fetchFn, query, count }: Request): Promise<WebResult[]> {
  const response = await fetchFn(`https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${count}&srsearch=${encodeURIComponent(query)}`, {
    headers: { Accept: "application/json", "User-Agent": "Flyd/1.0" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw await responseFailure(response, false);
  const body = await response.json() as { query?: { search?: Array<{ title: string; snippet?: string; timestamp?: string }> } };
  return (body.query?.search ?? []).map(({ title, snippet, timestamp }) => ({
    title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`, snippet: plain(snippet ?? ""),
    ...(timestamp ? { date: `edited ${timestamp.slice(0, 10)}` } : {}),
  }));
}

/** Every search provider, in the order they are tried. */
const PROVIDERS: readonly Provider[] = [
  { name: "duckduckgo", label: "DuckDuckGo", run: duckDuckGo },
  {
    // Some networks block DuckDuckGo; the reader fetches the same page from elsewhere.
    name: "duckduckgo-reader", label: `DuckDuckGo through ${READER}`, carrier: READER,
    run: async ({ fetchFn, query, env, cooldowns }) => {
      const page = await readThroughJina(fetchFn, duckDuckGoUrl(query), { env, cooldowns, format: "html" });
      return duckDuckGoResults(page.status, page.content);
    },
  },
  { name: "brave", label: "Brave Search", key: "BRAVE_SEARCH_API_KEY", run: brave },
  { name: "jina", label: "Jina Search", key: "JINA_API_KEY", run: jina },
  { name: "openai", label: "OpenAI web search", key: "OPENAI_API_KEY", run: openAI },
  { name: "mwmbl", label: "Mwmbl", narrow: true, run: mwmbl },
  { name: "google-news", label: "Google News", narrow: true, run: googleNews },
  { name: "wikipedia", label: "Wikipedia", narrow: true, run: wikipedia },
];

function configured(env: NodeJS.ProcessEnv): Provider[] {
  // OpenAI's hosted search is a model call on a pay-per-use key, so it follows the subscription rule.
  return PROVIDERS.filter((provider) => (!provider.key || env[provider.key]?.trim()) && !(provider.name === "openai" && billsPerCall("openai")));
}

/** The search providers this machine can use, in the order they are tried; names only. */
export function webSearchOrder(env: NodeJS.ProcessEnv = process.env): Array<{ name: string; label: string }> {
  return configured(env).map(({ name, label }) => ({ name, label }));
}

interface Answer { by: string; narrow: boolean; found: WebResult[] | string }

/** Runs the chain until a provider answers; `steps` says what went wrong on the way. */
async function runChain(all: Provider[], request: Omit<Request, "key">): Promise<{ answer: Answer | null; steps: string[] }> {
  const { cooldowns, env } = request;
  const failures = new Map<string, string>();
  const guarded = hasPrivateDetail(request.query);
  const providers = guarded ? all.filter((provider) => provider.key) : all;
  if (guarded && providers.length < all.length) failures.set("Providers without a key", PRIVATE_SKIP);
  const finish = (answer: Answer | null) => {
    if (answer) cooldowns.lastAnswer = { provider: answer.by, at: cooldowns.time() };
    return { answer, steps: [...failures].map(([label, why]) => `${label}: ${why}`) };
  };
  const restOf = (provider: Provider) => cooldowns.blocked(provider.label) ?? (provider.carrier ? cooldowns.blocked(provider.carrier) : null);
  const ask = async (provider: Provider): Promise<WebResult[] | string | null> => {
    const rest = restOf(provider);
    // A lost connection may be back already, so only the other reasons keep a provider out.
    if (rest && rest.kind !== "network") { failures.set(provider.label, rest.message); return null; }
    try {
      const found = await provider.run({ ...request, key: provider.key ? env[provider.key]?.trim() ?? "" : "" });
      cooldowns.succeed(provider.label);
      if (found.length) return found;
      failures.set(provider.label, NO_RESULTS);
    } catch (error) {
      const failure = asFailure(error);
      // The carrier keeps its own cooldown; only a refusal by the site behind it counts against this road.
      if (!provider.carrier || failure.kind === "blocked") cooldowns.fail(provider.label, failure.kind, failure.retryAfterMs, failure.message);
      failures.set(provider.label, failure.message);
    }
    return null;
  };

  const full = providers.filter((provider) => !provider.narrow);
  const dropped = new Set(full.filter((provider) => restOf(provider)?.kind === "network"));
  for (const provider of [...full.filter((one) => !dropped.has(one)), ...dropped]) {
    const found = await ask(provider);
    if (found) return finish({ by: provider.label, narrow: false, found });
  }
  const open = providers.filter((provider) => provider.narrow);
  for (const provider of open) {
    const found = await ask(provider);
    if (found) return finish({ by: provider.label, narrow: true, found });
  }
  return finish(null);
}

function setup(options: WebSearchOptions): { env: NodeJS.ProcessEnv; cooldowns: ProviderCooldowns } {
  return { env: options.env ?? process.env, cooldowns: options.cooldowns ?? sharedCooldowns };
}

export async function webSearch(query: string, count: number, fetchFn: FetchLike = fetch, options: WebSearchOptions = {}): Promise<string> {
  const { env, cooldowns } = setup(options);
  const { answer, steps } = await runChain(configured(env), { query, count, fetchFn, env, cooldowns });
  if (!answer) return `Error: web search failed (${steps.join("; ")}). Nothing was checked online for this.`;
  const { by, narrow, found } = answer;
  const body = typeof found === "string" ? found : found.slice(0, count)
    .map(({ title, url, snippet, date }, index) => `${index + 1}. ${title}${date ? ` (${date})` : ""}\n${url}\n${snippet}`).join("\n\n");
  return `Web results for "${query}" (${by}${narrow ? `; ${NARROW_NOTE}` : ""}):\n\n${body}`;
}

/** The keyless providers alone, for the Evidence Engine. Throws when none of them answers. */
export async function keylessWebSearch(query: string, count: number, fetchFn: FetchLike = fetch, options: WebSearchOptions = {}): Promise<WebResult[]> {
  const { env, cooldowns } = setup(options);
  const { answer, steps } = await runChain(PROVIDERS.filter((provider) => !provider.key), { query, count, fetchFn, env, cooldowns });
  if (answer && typeof answer.found !== "string") return answer.found.slice(0, count);
  if (steps.some((step) => step.endsWith(`: ${NO_RESULTS}`))) return [];
  throw new Error(steps.join("; "));
}

/** One real search, reported on one line: which provider works now, and why any before it did not. */
export async function webSearchHealth(fetchFn: FetchLike = fetch, options: WebSearchOptions = {}): Promise<string> {
  const { env, cooldowns } = setup(options);
  const { answer, steps } = await runChain(configured(env), { query: "wikipedia", count: 3, fetchFn, env, cooldowns });
  const why = steps.length ? ` (${steps.join("; ")})` : "";
  return answer
    ? `Web search: working, using ${answer.by}${answer.narrow ? `, ${NARROW_NOTE}` : ""}${why}`
    : `Web search: NOT working${why}`;
}

/** How web search has gone in this process, without asking the network. */
export function webSearchState(cooldowns: ProviderCooldowns = sharedCooldowns): string {
  const last = cooldowns.lastAnswer;
  const resting = cooldowns.all().map(({ provider, message }) => `${provider}: ${message}`);
  const skipped = resting.length ? `; passed over for now: ${resting.join("; ")}` : "";
  if (last) return `working, last answered by ${last.provider} at ${new Date(last.at).toISOString()}${skipped}`;
  return resting.length ? `no answer yet since Flyd started${skipped}` : "not used yet since Flyd started";
}

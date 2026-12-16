import { BROWSER_HEADERS, type FetchLike } from "../evidence/adapters/common.js";
import { READER, readThroughJina } from "../evidence/jina-reader.js";
import { asFailure, type ProviderCooldowns } from "../evidence/provider-cooldown.js";
import { BlockedUrlError, fetchPublicUrl, type HostLookup } from "./url-guard.js";

// Chat's read_url: the page itself first, then a reader service when the page
// will not load here (refused, unreachable, scripts only, or not HTML).

const DIRECT_TIMEOUT_MS = 12_000;
/** Answers about the page itself, which a second reader cannot change. */
const FINAL_STATUS = new Set([401, 404, 410]);
// Privacy policy: a page is read directly first. It goes to the reader service
// only when it is not a private link: no secret query parameter, no share or
// token style path, no signed URL, and not a host that serves private content.
/** Hosts whose pages belong to one person's account or share link. */
const PRIVATE_HOST = /(?:^|\.)(?:docs\.google\.com|drive\.google\.com|mail\.google\.com|notion\.so|notion\.site|dropbox\.com|dropboxusercontent\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|mail\.proton\.me|icloud\.com)$/i;
/** Path segments that announce a token or an unlisted link in the segment after them. */
const TOKEN_LEAD = /^(?:s|d|t|k|sh|share|shared|invite|invites|reset|verify|token|unsubscribe)$/i;
/** Query names that make a link private to whoever holds it: never passed to another service. */
const SECRET_PARAM = /(?:^|[-_])(?:token|key|apikey|sig|signature|auth|password|passwd|secret|code|session|sid|jwt|credential)$/i;

export interface PageOptions {
  lookup?: HostLookup;
  env?: NodeJS.ProcessEnv;
  cooldowns?: ProviderCooldowns;
}
/** `body` is raw HTML when read directly, and the reader's plain text otherwise. */
export type Page = { via: "direct"; body: string } | { via: "reader"; body: string; title?: string };

class PageFailure extends Error {
  constructor(message: string, readonly final = false) { super(message); }
}

function metaRefreshTarget(html: string): string | undefined {
  const tag = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*>/i)?.[0];
  return tag?.match(/content=["'][^"']*url\s*=\s*([^"']+)["']?/i)?.[1]?.trim();
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A page whose words are drawn by scripts, or that only asks the visitor to prove something. */
function needsBrowser(html: string): boolean {
  const text = htmlToText(html);
  if (!text) return !/<meta[^>]+(?:og:|description)/i.test(html);
  return text.length < 600 && /enable (?:javascript|js|cookies)|javascript is (?:required|disabled)|checking your browser|just a moment/i.test(text);
}

async function readDirect(fetchFn: FetchLike, url: string, signal: AbortSignal, lookup?: HostLookup): Promise<string> {
  const response = await fetchPublicUrl((input, init) => fetchFn(input, init), url, { signal, lookup, headers: BROWSER_HEADERS });
  if (!response.ok) throw new PageFailure(`HTTP ${response.status}`, FINAL_STATUS.has(response.status));
  if (/^application\/pdf\b/i.test(response.headers.get("content-type") ?? "")) throw new PageFailure("the page is a PDF");
  return await response.text();
}

function randomLooking(segment: string): boolean {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return true;
  return /^[A-Za-z0-9_]{24,}$/.test(segment) && /\d/.test(segment) && /[A-Za-z]/.test(segment);
}

function hasSecret(url: string): boolean {
  const { hostname, pathname, searchParams } = new URL(url);
  if (PRIVATE_HOST.test(hostname)) return true;
  if ([...searchParams.keys()].some((name) => SECRET_PARAM.test(name))) return true;
  const segments = pathname.split("/").filter(Boolean);
  return segments.some((segment, index) => {
    if (/^(?:share|shared)$/i.test(segment) || randomLooking(segment)) return true;
    return TOKEN_LEAD.test(segment) && (segments[index + 1]?.length ?? 0) >= 12;
  });
}

export async function readPage(fetchFn: FetchLike, url: string, options: PageOptions = {}): Promise<Page> {
  const signal = AbortSignal.timeout(DIRECT_TIMEOUT_MS);
  let target = url;
  let html: string | undefined;
  let problem = "the page needs a browser to show its text";
  try {
    html = await readDirect(fetchFn, url, signal, options.lookup);
    const refresh = metaRefreshTarget(html);
    const next = refresh ? new URL(refresh, url).toString() : url;
    if (next !== url) {
      html = undefined;
      target = next;
      html = await readDirect(fetchFn, next, signal, options.lookup);
    }
    if (!needsBrowser(html)) return { via: "direct", body: html };
  } catch (error) {
    // A private address stays private: it is never handed to another service.
    if (error instanceof BlockedUrlError || (error instanceof PageFailure && error.final)) throw error;
    problem = error instanceof PageFailure ? error.message : asFailure(error).message;
  }
  if (hasSecret(url) || hasSecret(target)) {
    if (html) return { via: "direct", body: html };
    throw new Error(`${problem}; not sent to the reader service because it looks like a private link`);
  }
  try {
    const { title, content } = await readThroughJina(fetchFn, target, options);
    return { via: "reader", body: content, title };
  } catch (error) {
    // The little the page did say beats nothing.
    if (html) return { via: "direct", body: html };
    throw new Error(`${problem}; the reader service (${READER}) could not load it either: ${asFailure(error).message}`);
  }
}

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  REMOVED_SOURCES_FILE, atomicWrite, newSource, readSources, redditName, removedSourceIds, scoutDir, sourceId, writeSources,
  type ScoutSource, type SourceStatus,
} from "./scout.js";

// George's own feeds, managed from Settings: list, add, remove, pause and resume the
// RSS feeds and subreddits the scout reads. Every change goes through the scout's own
// readSources/writeSources, so the next watch or edition reads it, and keeps a copy of
// the file as it stood before (sources.json.bak). Search topics are the scout's own
// planning and are not shown here.

export type FeedKind = "rss" | "reddit";

export interface Feed {
  id: string;
  kind: FeedKind;
  name: string;
  target: string;
  category?: string;
  status: SourceStatus;
  addedBy: ScoutSource["addedBy"];
}

export interface FeedList {
  feeds: Feed[];
  /** Every category in use, one spelling each, for picking when adding. */
  categories: string[];
}

/** A change George asked for that cannot be made; its message is shown to him as it is. */
export class FeedError extends Error {}

export const PAUSED_BY_YOU = "paused by you";
const MAX_CATEGORY = 60;
const MAX_NAME = 80;
const MAX_URL = 2_048;
/** Reddit's own rule: letters, numbers and underscores, up to 21; a few early communities have two letters. */
const SUBREDDIT = /^[A-Za-z0-9][A-Za-z0-9_]{1,20}$/;
const REDDIT_HOSTS = new Set(["reddit.com", "www.reddit.com", "old.reddit.com", "new.reddit.com", "np.reddit.com"]);

export type ParsedFeed = { kind: FeedKind; target: string; id: string };

/** What he typed: a subreddit (r/name, name, or a reddit.com/r/ address) or an http(s) feed address. */
export function parseFeedInput(raw: string): ParsedFeed {
  const input = String(raw ?? "").trim();
  if (!input) throw new FeedError("Type a subreddit or a feed address.");
  if (/^[a-z][a-z0-9+.-]*:/i.test(input) || /^www\./i.test(input)) {
    if (input.length > MAX_URL) throw new FeedError("That address is too long.");
    let url: URL;
    try { url = new URL(input); } catch { throw new FeedError("That isn't a web address. A feed address starts with https:// or http://."); }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new FeedError("A feed address must start with https:// or http://.");
    if (url.username || url.password) throw new FeedError("Leave the sign-in out of the feed address.");
    if (!url.hostname.includes(".")) throw new FeedError("That address has no site in it.");
    const reddit = REDDIT_HOSTS.has(url.hostname.toLowerCase()) ? /^\/r\/([^/]+)/i.exec(url.pathname) : null;
    if (reddit) return subreddit(reddit[1]!);
    return { kind: "rss", target: url.href, id: sourceId("rss", url.href) };
  }
  const name = /^\/?r\//i.test(input) ? input.replace(/^\/?r\//i, "").replace(/\/+$/, "") : input;
  if (/[./]/.test(name)) throw new FeedError("A feed address must start with https:// or http://.");
  return subreddit(name);
}

function subreddit(name: string): ParsedFeed {
  if (!SUBREDDIT.test(name)) throw new FeedError("A subreddit name is 2 to 21 letters, numbers or underscores, like r/plotterart.");
  return { kind: "reddit", target: name, id: sourceId("reddit", name) };
}

function isFeed(source: ScoutSource): source is ScoutSource & { kind: FeedKind } {
  return source.kind === "rss" || source.kind === "reddit";
}

function feedOf(source: ScoutSource & { kind: FeedKind }): Feed {
  return {
    id: source.id, kind: source.kind, name: source.name, target: source.target,
    ...(source.category ? { category: source.category } : {}), status: source.status, addedBy: source.addedBy,
  };
}

/** One spelling per category, ignoring case and spacing: the one most feeds use. */
function categoriesOf(sources: ScoutSource[]): string[] {
  const counts = new Map<string, Map<string, number>>();
  for (const source of sources) {
    const category = source.category?.trim();
    if (!category) continue;
    const key = category.toLowerCase().replace(/\s+/g, " ");
    const spellings = counts.get(key) ?? new Map<string, number>();
    spellings.set(category, (spellings.get(category) ?? 0) + 1);
    counts.set(key, spellings);
  }
  return [...counts.values()]
    .map((spellings) => [...spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0])
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

export function listFeeds(dir = scoutDir(), now = new Date()): FeedList {
  const feeds = readSources(dir, now).filter(isFeed);
  return { feeds: feeds.map(feedOf), categories: categoriesOf(feeds) };
}

/** Reads the sources for a change, refusing when the file on disk is not a readable list: a change must never replace it. */
function sourcesForChange(dir: string, now: Date): ScoutSource[] {
  const path = join(dir, "sources.json");
  if (existsSync(path)) {
    let stored: unknown;
    try { stored = JSON.parse(readFileSync(path, "utf8")); } catch { stored = null; }
    if (!Array.isArray(stored)) throw new FeedError("The feeds file can't be read right now, so nothing was changed.");
  }
  return readSources(dir, now);
}

/** Keeps the file as it stood before this change beside it, then writes through the scout's own writer. */
function save(sources: ScoutSource[], dir: string): void {
  const path = join(dir, "sources.json");
  if (existsSync(path)) atomicWrite(`${path}.bak`, readFileSync(path, "utf8"));
  writeSources(sources, dir);
}

function forget(id: string, dir: string, now: Date, removed: boolean): void {
  const path = join(dir, REMOVED_SOURCES_FILE);
  const stored = (() => { try { return JSON.parse(readFileSync(path, "utf8")) as unknown; } catch { return []; } })();
  const entries = (Array.isArray(stored) ? stored : []).filter((entry): entry is { id: string; at?: string } =>
    Boolean(entry) && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string" && (entry as { id: string }).id !== id);
  if (removed) entries.push({ id, at: now.toISOString() });
  atomicWrite(path, `${JSON.stringify(entries, null, 2)}\n`);
}

function clean(text: unknown, max: number): string | undefined {
  const value = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  return value ? value.slice(0, max) : undefined;
}

export function addFeed(input: { input: string; category?: string; name?: string }, dir = scoutDir(), now = new Date()): Feed {
  const parsed = parseFeedInput(input.input);
  const sources = sourcesForChange(dir, now);
  const existing = sources.find((source) => source.id === parsed.id);
  if (existing) throw new FeedError(`${existing.name} is already in your feeds${existing.status === "paused" ? ", paused" : ""}.`);
  const host = parsed.kind === "rss" ? new URL(parsed.target).hostname.replace(/^www\./, "") : "";
  const name = parsed.kind === "reddit" ? redditName(parsed.target) : clean(input.name, MAX_NAME) ?? host;
  const category = clean(input.category, MAX_CATEGORY);
  // The same spelling as the category already in use, whatever case he typed it in.
  const known = category ? categoriesOf(sources).find((entry) => entry.toLowerCase() === category.toLowerCase()) : undefined;
  const source = { ...newSource(parsed.kind, name, parsed.target, known ?? category, "active", "george", now), editedAt: now.toISOString() };
  if (removedSourceIds(dir).has(source.id)) forget(source.id, dir, now, false);
  save([...sources, source], dir);
  return feedOf(source as ScoutSource & { kind: FeedKind });
}

function feedIn(sources: ScoutSource[], id: unknown): ScoutSource & { kind: FeedKind } {
  const source = typeof id === "string" ? sources.find((entry) => entry.id === id) : undefined;
  if (!source || !isFeed(source)) throw new FeedError("That feed isn't in your list any more.");
  return source;
}

export function removeFeed(id: string, dir = scoutDir(), now = new Date()): Feed {
  const sources = sourcesForChange(dir, now);
  const source = feedIn(sources, id);
  // Remembered first, so no write still holding it, and no seeding, can bring it back.
  forget(source.id, dir, now, true);
  save(sources.filter((entry) => entry.id !== source.id), dir);
  return feedOf(source);
}

export function setFeedStatus(id: string, status: SourceStatus, dir = scoutDir(), now = new Date()): Feed {
  const sources = sourcesForChange(dir, now);
  const source = feedIn(sources, id);
  const { pausedAt: _pausedAt, note: _note, ...rest } = source;
  const changed: ScoutSource & { kind: FeedKind } = status === "paused"
    ? { ...rest, status: "paused", pausedAt: now.toISOString(), note: PAUSED_BY_YOU, editedAt: now.toISOString() }
    // Resumed by him: a clean slate, so old fetch failures don't pause it again at once.
    : { ...rest, status: "active", failures: 0, editedAt: now.toISOString() };
  save(sources.map((entry) => entry.id === source.id ? changed : entry), dir);
  return feedOf(changed);
}

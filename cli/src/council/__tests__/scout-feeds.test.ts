import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FeedError, addFeed, listFeeds, parseFeedInput, removeFeed, setFeedStatus } from "../scout-feeds.js";
import { readSources, writeSources, type ScoutSource } from "../scout.js";

const now = new Date("2026-12-06T10:00:00Z");
let dir: string;

function stored(): ScoutSource[] {
  return JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as ScoutSource[];
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-feeds-"));
  writeSources([
    { id: "rss:waxy.org/feed", kind: "rss", name: "Waxy.org", target: "https://waxy.org/feed/", category: "Internet Archaeology", status: "active", shown: 9, likes: 4, dislikes: 1, failures: 2, lastFetchedAt: "2026-12-05T08:00:00Z", addedBy: "seed", addedAt: "2026-09-01T00:00:00Z" },
    { id: "reddit:plotterart", kind: "reddit", name: "r/plotterart", target: "plotterart", category: "Creative Coding", status: "active", shown: 3, likes: 2, dislikes: 0, failures: 0, addedBy: "seed", addedAt: "2026-09-01T00:00:00Z" },
    { id: "topic:ai art", kind: "topic", name: "AI art", target: "AI art", status: "active", shown: 0, likes: 0, dislikes: 0, failures: 0, addedBy: "evolution", addedAt: "2026-09-01T00:00:00Z" },
  ], dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("parseFeedInput", () => {
  it("reads a subreddit however it is typed, with the file's id convention", () => {
    for (const input of ["r/LostMedia", "/r/LostMedia/", "LostMedia", "https://www.reddit.com/r/LostMedia/top/"]) {
      expect(parseFeedInput(input)).toEqual({ kind: "reddit", target: "LostMedia", id: "reddit:lostmedia" });
    }
  });

  it("reads an http(s) feed address as rss:<host+path>", () => {
    expect(parseFeedInput(" https://Example.com/Feed/ ")).toEqual({ kind: "rss", target: "https://example.com/Feed/", id: "rss:example.com/feed" });
    expect(parseFeedInput("http://blog.example.org/rss.xml").id).toBe("rss:blog.example.org/rss.xml");
  });

  it("refuses what is neither", () => {
    for (const input of ["", "   ", "ftp://example.com/feed", "javascript:alert(1)", "example.com/feed", "https://user:pw@example.com/feed", "https://localhost/feed", "r/has space", "r/way_too_long_for_reddit_rules", "_underscore", "r/a"]) {
      expect(() => parseFeedInput(input), input).toThrow(FeedError);
    }
  });
});

describe("George's feeds", () => {
  it("lists only feeds, not the scout's search topics, with one spelling per category", () => {
    const list = listFeeds(dir, now);
    expect(list.feeds.some((feed) => feed.kind !== "rss" && feed.kind !== "reddit")).toBe(false);
    expect(list.feeds.find((feed) => feed.id === "rss:waxy.org/feed")).toMatchObject({ name: "Waxy.org", status: "active" });
    expect(new Set(list.categories.map((name) => name.toLowerCase())).size).toBe(list.categories.length);
  });

  it("adds a subreddit and an RSS feed as his, in a category spelt as the one in use", () => {
    expect(addFeed({ input: "r/Shaders2", category: "creative coding" }, dir, now)).toMatchObject({ id: "reddit:shaders2", name: "r/Shaders2", category: "Creative Coding", addedBy: "george", status: "active" });
    expect(addFeed({ input: "https://example.com/feed.xml", category: "  Brand new  ", name: "Example" }, dir, now)).toMatchObject({ id: "rss:example.com/feed.xml", name: "Example", category: "Brand new" });
    expect(addFeed({ input: "https://www.another.net/rss" }, dir, now).name).toBe("another.net");
    const ids = readSources(dir, now).map((source) => source.id);
    expect(ids).toContain("reddit:shaders2");
    expect(ids).toContain("rss:example.com/feed.xml");
  });

  it("refuses a duplicate, whatever its case or scheme", () => {
    expect(() => addFeed({ input: "PlotterArt" }, dir, now)).toThrow("r/plotterart is already in your feeds.");
    expect(() => addFeed({ input: "http://waxy.org/feed" }, dir, now)).toThrow(FeedError);
  });

  it("removes a feed for good, even one the scout seeds, and keeps a backup of the file before", () => {
    const before = readFileSync(join(dir, "sources.json"), "utf8");
    // r/Bitcoin is one of the scout's own defaults: removing it must not bring it back next read.
    expect(readSources(dir, now).some((source) => source.id === "reddit:bitcoin")).toBe(true);
    removeFeed("reddit:bitcoin", dir, now);
    expect(readSources(dir, now).some((source) => source.id === "reddit:bitcoin")).toBe(false);
    removeFeed("rss:waxy.org/feed", dir, now);
    expect(readFileSync(join(dir, "sources.json.bak"), "utf8")).not.toBe(before);
    expect(stored().some((source) => source.id === "rss:waxy.org/feed")).toBe(false);
    expect(() => removeFeed("rss:waxy.org/feed", dir, now)).toThrow(FeedError);
    expect(() => removeFeed("topic:ai art", dir, now)).toThrow(FeedError);
    // Added again by hand, it comes back.
    addFeed({ input: "r/bitcoin" }, dir, now);
    expect(readSources(dir, now).filter((source) => source.id === "reddit:bitcoin")).toHaveLength(1);
  });

  it("pauses and resumes without touching what the scout learned", () => {
    setFeedStatus("rss:waxy.org/feed", "paused", dir, now);
    expect(stored().find((source) => source.id === "rss:waxy.org/feed")).toMatchObject({ status: "paused", note: "paused by you", pausedAt: now.toISOString(), likes: 4, dislikes: 1, shown: 9, lastFetchedAt: "2026-12-05T08:00:00Z" });
    setFeedStatus("rss:waxy.org/feed", "active", dir, now);
    const resumed = stored().find((source) => source.id === "rss:waxy.org/feed")!;
    expect(resumed).toMatchObject({ status: "active", failures: 0, likes: 4, dislikes: 1, lastFetchedAt: "2026-12-05T08:00:00Z" });
    expect(resumed.pausedAt).toBeUndefined();
    expect(resumed.note).toBeUndefined();
  });

  it("keeps his changes when a scout run writes back a copy it read before them", () => {
    const stale = readSources(dir, now);
    addFeed({ input: "r/demoscene2" }, dir, now);
    removeFeed("reddit:plotterart", dir, now);
    setFeedStatus("rss:waxy.org/feed", "paused", dir, now);
    // The run counted a fetch on its old copy and writes everything back.
    writeSources(stale.map((source) => source.id === "rss:waxy.org/feed" ? { ...source, lastFetchedAt: "2026-12-06T11:00:00Z" } : source), dir);
    const after = stored();
    expect(after.some((source) => source.id === "reddit:demoscene2")).toBe(true);
    expect(after.some((source) => source.id === "reddit:plotterart")).toBe(false);
    expect(after.find((source) => source.id === "rss:waxy.org/feed")).toMatchObject({ status: "paused", lastFetchedAt: "2026-12-06T11:00:00Z" });
  });

  it("never replaces a sources file it cannot read", () => {
    writeFileSync(join(dir, "sources.json"), "[{ half-edited");
    expect(() => addFeed({ input: "r/glitch_art2" }, dir, now)).toThrow("can't be read");
    expect(readFileSync(join(dir, "sources.json"), "utf8")).toBe("[{ half-edited");
  });
});

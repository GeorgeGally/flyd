import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kindVisual } from "../cards.js";
import { ActivityReader, asksHowFlydWorks, activityFromJob, activityFromLogLine, activityFromRecords, activityRecordPath, composeActivity, editionStories, flashStories, LAB_REVIEW_WINDOW_MS, labReviews, MAX_RECENT, monitorsFromActivityRecords, failingFeedsWarning, newsStatus, recordActivity } from "../activity.js";
import { needsGeorge } from "../semantic.js";
import { saveDomainRun } from "../../command/store.js";
import type { DomainRun } from "../../command/types.js";

const NOW = Date.parse("2026-10-17T12:00:00.000Z");
const minutesAgo = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

describe("activity from the agenda log", () => {
  it("says each kind of background work in plain words", () => {
    expect(activityFromLogLine("2026-10-17T03:58:43.648Z self-review: reviewed, 10 reviewed, 0 short")).toMatchObject({ title: "Read back its own answers", line: "10 recent answers checked; all held up." });
    expect(activityFromLogLine("2026-10-17T03:53:36.321Z self-review: reviewed, 4 reviewed, 1 short")?.line).toBe("4 recent answers checked; 1 to do better on.");
    expect(activityFromLogLine("2026-10-17T04:02:32.232Z scout: watch: 0 must-know")).toMatchObject({ kind: "news", title: "Watched the news for you", line: "Nothing urgent." });
    expect(activityFromLogLine("2026-10-17T04:02:32.232Z scout: watch: 2 must-know")?.line).toBe("2 stories you should not miss.");
    expect(activityFromLogLine("2026-10-17T03:33:20.579Z council: 3 turns, 1 captures, 1 advisories")).toMatchObject({ kind: "memory", title: "Kept its memory of you up to date", line: "Read 3 conversations and 1 note; 1 thing worth your attention." });
    expect(activityFromLogLine("2026-10-16T22:44:03.159Z scout: edition: 12 items, 1 sources failed")?.line).toBe("12 stories from your sources.");
    expect(activityFromLogLine("2026-10-17T01:00:00.000Z investigator: done")?.title).toBe("Filled gaps in what it knows about you");
    expect(activityFromLogLine("2026-10-16T09:35:20.960Z self-improve: dispatched")?.title).toBe("Started fixing something it noticed in itself");
  });

  it("names a scheduled task by its heading, not its whole instruction", () => {
    const ran = activityFromLogLine("2026-10-16T00:05:59.649Z ok ade9cf81 Morning brief: today's calendar and reminders (flag anything overdue), what changed");
    expect(ran).toMatchObject({ kind: "routine", title: "Ran a scheduled task", line: "Morning brief." });
    expect(activityFromLogLine("2026-10-14T10:00:43.036Z ok 48c689b4 DIR nudge for George — one line, warm and specific")?.line).toBe("DIR nudge for you.");
    expect(activityFromLogLine("2026-10-14T10:00:43.036Z failed 48c689b4 Weekly review: look back")?.title).toBe("A scheduled task didn't finish");
  });

  it("drops the lines that only report upkeep or errors", () => {
    for (const line of [
      "2026-10-17T03:00:00.000Z self-improve: awaiting_george",
      "2026-10-17T03:00:00.000Z scout: locked",
      "2026-10-17T03:00:00.000Z council: 0 turns, 0 captures, 0 advisories",
      "2026-10-17T03:00:00.000Z self-review: reviewed, 0 reviewed, 0 short",
      "2026-10-17T03:00:00.000Z crew: mum3xutl-rework-the-morning-b failed",
      "Cannot find package 'marked' imported from /Users/x",
      "",
    ]) expect(activityFromLogLine(line)).toBeNull();
  });
});

describe("activity from jobs", () => {
  const job = { id: "9423ba28", startedAt: minutesAgo(10), updatedAt: minutesAgo(2), contract: { task: "Own the Canva import end to end. Put two decks into Canva." } };

  it("shows a running job as under way, with its first sentence", () => {
    const made = activityFromJob({ ...job, status: "running" }, NOW)!;
    expect(made.live).toBe(true);
    expect(made.item).toMatchObject({ id: "job:9423ba28", title: "Working on a job for you", line: "Own the Canva import end to end.", at: minutesAgo(10) });
  });

  it("does not call a job under way when whatever ran it is long gone", () => {
    expect(activityFromJob({ ...job, status: "running", startedAt: minutesAgo(300), updatedAt: minutesAgo(200) }, NOW)).toBeNull();
  });

  it("says how a finished job ended", () => {
    expect(activityFromJob({ ...job, status: "ok", result: "Done. The file is ready." }, NOW)!.item).toMatchObject({ title: "Finished a job for you", line: "Done." });
    expect(activityFromJob({ ...job, status: "short" }, NOW)!.item.title).toBe("Finished a job, with something left open");
    expect(activityFromJob({ ...job, status: "failed" }, NOW)!.item.title).toBe("A job couldn't be finished");
    expect(activityFromJob({ ...job, status: "interrupted" }, NOW)!.item.title).toBe("Stopped a job before it finished");
  });

  it("keeps the fuller outcome behind a card for when he opens it, without the machinery", () => {
    const made = activityFromJob({ ...job, status: "ok", result: "Done. The file is at ~/Documents/Flyd/gnm.md, deduped and checked." }, NOW)!;
    expect(made.item.line).toBe("Done.");
    expect(made.item.detail).toBe("Done. The file is at ~/Documents/Flyd/gnm.md, deduped and checked.");
    // A result that only repeats the line, or that names the machinery, opens nothing new.
    expect(activityFromJob({ ...job, status: "ok", result: "Done." }, NOW)!.item.detail).toBeUndefined();
    expect(activityFromJob({ ...job, status: "ok", result: "Done. Crewmates landed the branch." }, NOW)!.item.detail).toBeUndefined();
  });

  it("chips a finished job as done and an unfinished one as held up, never under way", () => {
    expect(kindVisual(activityFromJob({ ...job, status: "running" }, NOW)!.item.kind).word).toBe("Under way");
    expect(kindVisual(activityFromJob({ ...job, status: "ok" }, NOW)!.item.kind).word).toBe("Done");
    expect(kindVisual(activityFromJob({ ...job, status: "short" }, NOW)!.item.kind).word).toBe("Done");
    expect(kindVisual(activityFromJob({ ...job, status: "failed" }, NOW)!.item.kind).word).toBe("Held up");
    expect(kindVisual(activityFromJob({ ...job, status: "interrupted" }, NOW)!.item.kind).word).toBe("Held up");
  });

  it("leaves out detail that names the machinery behind the work", () => {
    const made = activityFromJob({ ...job, status: "ok", contract: { task: "Ask firstmate to land the branch fm/flyd-x." }, result: "Crewmates finished." }, NOW)!;
    expect(made.item.line).toBeUndefined();
    expect(made.item.title).toBe("Finished a job for you");
  });

  it("keeps a card line that says the branch or the pipeline, which only chat replies are held to", () => {
    const made = activityFromJob({ ...job, status: "ok", contract: { task: "Reviewed the branch protection docs." }, result: "Checked the pipeline notes." }, NOW)!;
    expect(made.item.line).toBeDefined();
  });
});

describe("activity records", () => {
  it("holds a keyed now-record as under way until a done-record with the same key ends it", () => {
    const records = [{ key: "watch", kind: "watching", title: "Checking on your staff", state: "now", at: minutesAgo(5) }];
    expect(activityFromRecords(records, NOW).now.map((item) => item.title)).toEqual(["Checking on your staff"]);
    const ended = [...records, { key: "watch", kind: "watching", title: "Checked on your staff", line: "Everyone is on track", state: "done", at: minutesAgo(1) }];
    const out = activityFromRecords(ended, NOW);
    expect(out.now).toEqual([]);
    expect(out.done).toEqual([{ id: "record:watch", kind: "watching", title: "Checked on your staff", line: "Everyone is on track.", at: minutesAgo(1) }]);
  });

  it("lets a now-record nobody ended go stale", () => {
    expect(activityFromRecords([{ key: "x", kind: "watching", title: "Checking", state: "now", at: minutesAgo(45) }], NOW).now).toEqual([]);
  });

  it("keeps one-offs as separate decisions and ignores malformed lines", () => {
    const out = activityFromRecords([
      { kind: "decided", title: "Chose the faster option for your staff", at: minutesAgo(30) },
      { kind: "decided", title: "Told your staff to carry on", at: minutesAgo(20) },
      { kind: "nonsense", title: "Odd", at: minutesAgo(1) },
      { kind: "decided", at: minutesAgo(1) },
      { kind: "decided", title: "No time" },
      null,
    ], NOW);
    expect(out.done.map((item) => item.title)).toEqual(["Chose the faster option for your staff", "Told your staff to carry on"]);
  });

  it("shows the stories a record carries, each with its own working link", () => {
    const stories = [
      { title: "A real find", url: "https://x.test/a", kind: "relevant", gist: "why it matters", source: "r/ordinals" },
      { title: "Not a story", url: "javascript:alert(1)" },
    ];
    const out = activityFromRecords([{ key: "scout-edition", kind: "news", title: "Put together today's news", stories, state: "done", at: minutesAgo(2) }], NOW);
    expect(out.done[0]!.stories).toEqual([{ title: "A real find", url: "https://x.test/a", mark: "Worth a look", gist: "why it matters", source: "r/ordinals" }]);
  });

});

describe("composeActivity", () => {
  it("shows repeating upkeep once, newest first, and keeps under-way work apart", () => {
    const panel = composeActivity({
      log: [
        "2026-10-17T03:53:36.321Z self-review: reviewed, 4 reviewed, 1 short",
        "2026-10-17T03:58:43.648Z self-review: reviewed, 10 reviewed, 0 short",
        "2026-10-17T04:02:32.232Z scout: watch: 0 must-know",
        "2026-10-17T04:02:33.232Z self-improve: awaiting_george",
      ],
      jobs: [{ id: "a1", status: "running", startedAt: minutesAgo(3), updatedAt: minutesAgo(1), contract: { task: "Tidy the notes." } }],
      records: [{ kind: "decided", title: "Answered your staff's question", at: "2026-10-17T11:00:00.000Z" }],
      upkeep: true,
    }, NOW);
    expect(panel.now.map((item) => item.title)).toEqual(["Working on a job for you"]);
    expect(panel.recent.map((item) => item.title)).toEqual(["Answered your staff's question", "Watched the news for you", "Read back its own answers"]);
    expect(panel.recent[2]!.line).toBe("10 recent answers checked; all held up.");
  });

  it("keeps Flyd's own upkeep off his screen unless he asks how Flyd works", () => {
    const log = [
      "2026-10-17T03:58:43.648Z self-review: reviewed, 10 reviewed, 0 short",
      "2026-10-17T04:00:00.000Z council: 3 turns, 1 captures, 0 advisories",
      "2026-10-17T04:02:32.232Z scout: watch: 0 must-know",
    ];
    const panel = composeActivity({ log, jobs: [], records: [] }, NOW);
    expect(panel.recent.map((item) => item.title)).toEqual(["Watched the news for you"]);
  });

  it("lets a news record supersede the log line that repeats it, keeping its story links", () => {
    const stories = [{ title: "A new ordinal technique", url: "https://x.test/a", gist: "precedent for you", source: "r/ordinals" }];
    const records = [{ key: "scout-edition", kind: "news", title: "Put together today's news", line: "12 stories from your sources.", stories, state: "done", at: minutesAgo(2) }];
    const panel = composeActivity({ log: ["2026-10-17T11:58:00.000Z scout: edition: 12 items"], jobs: [], records }, NOW);
    expect(panel.recent.filter((item) => item.title === "Put together today's news")).toHaveLength(1);
    expect(panel.recent[0]!.stories).toEqual(stories);
    expect(panel.recent[0]!.detail).toBeUndefined();
  });

  it("drops what is older than a week and caps the list", () => {
    const records = Array.from({ length: 30 }, (_, index) => ({ kind: "noted", title: `Note ${index}`, at: minutesAgo(index + 1) }));
    const old = { kind: "noted", title: "Ancient", at: minutesAgo(60 * 24 * 8) };
    const panel = composeActivity({ log: [], jobs: [], records: [...records, old] }, NOW);
    expect(panel.recent).toHaveLength(14);
    expect(panel.recent[0]!.title).toBe("Note 0");
    expect(panel.recent.some((item) => item.title === "Ancient")).toBe(false);
  });

  it("never shows the council's advice: it is written to the staff, not in Flyd's voice", () => {
    const panel = composeActivity({ log: [], jobs: [], records: [] }, NOW);
    expect(panel.recent.some((item) => item.id.startsWith("thought:"))).toBe(false);
  });

  it("counts a bar a day for the week, oldest first, today last", () => {
    const panel = composeActivity({
      log: [],
      jobs: [],
      records: [
        { kind: "noted", title: "Today", at: minutesAgo(5) },
        { kind: "noted", title: "Also today", at: minutesAgo(90) },
        { kind: "noted", title: "Yesterday", at: "2026-10-16T09:00:00.000Z" },
      ],
    }, NOW);
    expect(panel.week).toHaveLength(7);
    expect(panel.week.map((day) => day.day)).toEqual(["2026-10-11", "2026-10-12", "2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16", "2026-10-17"]);
    expect(panel.week.map((day) => day.count)).toEqual([0, 0, 0, 0, 0, 1, 2]);
  });

  it("counts the whole week in its bars, not only the cards the list keeps", () => {
    const records = [
      ...Array.from({ length: 20 }, (_, index) => ({ kind: "noted", title: `Today ${index}`, at: minutesAgo(index + 1) })),
      ...Array.from({ length: 5 }, (_, index) => ({ kind: "noted", title: `Yesterday ${index}`, at: minutesAgo(24 * 60 + index) })),
    ];
    const panel = composeActivity({ log: [], jobs: [], records }, NOW);
    expect(panel.recent).toHaveLength(MAX_RECENT);
    expect(panel.week.slice(-2).map((day) => day.count)).toEqual([5, 20]);
  });
});

describe("the stories behind a news card", () => {
  // The shape a card shows: a headline, a one-line gist, and where it came from.
  const story = { title: "Flyd ships a new sidebar", url: "https://www.reddit.com/r/AskHistorians/comments/abc123/a_real_find/", gist: "It affects your project.", source: "r/AskHistorians" };
  const raw = { ...story, why: story.gist };
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-news-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("reads the day's stories from an edition, and only its own day", () => {
    expect(editionStories({ date: "2026-10-17", items: [raw] }, "2026-10-17")).toEqual({ day: "2026-10-17", stories: [story] });
    expect(editionStories({ date: "2026-10-17", items: [raw, { ...raw, url: "javascript:alert(1)" }] }, "2026-10-17")).toEqual({ day: "2026-10-17", stories: [story] });
    expect(editionStories({ date: "2026-10-16", items: [raw] }, "2026-10-17")).toBeUndefined();
    expect(editionStories(null, "2026-10-17")).toBeUndefined();
  });

  it("keeps an edition story's number, so he can ask for more or less like it", () => {
    expect(editionStories({ date: "2026-10-17", items: [{ ...raw, n: 3 }] }, "2026-10-17")?.stories).toEqual([{ ...story, n: 3 }]);
    expect(flashStories([{ ...raw, n: 3, date: "2026-10-17" }], "2026-10-17")?.stories).toEqual([story]);
  });

  it("drops placeholder example.com links while keeping the edition's Reddit URL", () => {
    const redditUrl = "https://www.reddit.com/r/AskHistorians/comments/abc123/why_did_this_happen/";
    const data = { date: "2026-10-17", items: [{ ...raw, title: "A historian answers", url: "https://example.com/r-AskHistorians/0" }, { ...raw, url: redditUrl }] };
    expect(editionStories(data, "2026-10-17")?.stories.map((item) => item.url)).toEqual([redditUrl]);
  });

  it("reads the watch's flashes for a day, and keeps only stories with a headline and an http(s) link", () => {
    const rows = [{ ...raw, date: "2026-10-17" }, { ...raw, date: "2026-10-16" }, { title: "No link", date: "2026-10-17" }, { ...raw, url: "javascript:alert(1)", date: "2026-10-17" }];
    expect(flashStories(rows, "2026-10-17")).toEqual({ day: "2026-10-17", stories: [story] });
  });

  it("opens a news card onto its own day's stories, and leaves another day's out", () => {
    const log = ["2026-10-17T11:00:00.000Z scout: edition: 1 items"];
    const today = composeActivity({ log, jobs: [], records: [], news: { edition: { day: "2026-10-17", stories: [story] } } }, NOW);
    expect(today.recent[0]).toMatchObject({ title: "Put together today's news", stories: [story] });
    const other = composeActivity({ log, jobs: [], records: [], news: { edition: { day: "2026-10-16", stories: [story] } } }, NOW);
    expect(other.recent[0]!.stories).toBeUndefined();
  });

  it("keeps real story URLs and drops example.com from a persisted news record", () => {
    const redditUrl = "https://www.reddit.com/r/AskHistorians/comments/abc123/why_did_this_happen/";
    recordActivity({
      kind: "news",
      title: "Put together today's news",
      stories: [
        { title: "Fixture", url: "https://example.com/r-AskHistorians/0" },
        { title: "A historian answers", url: redditUrl },
      ],
      state: "done",
    }, dir, new Date(NOW - 60_000));
    const item = new ActivityReader({ dir, now: () => NOW }).current().recent[0]!;
    expect(item.stories?.map((story) => story.url)).toEqual([redditUrl]);
  });

  it("never shows yesterday's news record as today's, nor lets it hide today's news", () => {
    const log = ["2026-10-17T11:00:00.000Z scout: edition: 1 items"];
    const stale = { key: "scout-edition", kind: "news", title: "Put together today's news", line: "14 stories from your sources.", stories: [{ title: "Old story", url: "https://x.test/old" }], state: "done", at: minutesAgo(60 * 24) };
    expect(activityFromRecords([stale], NOW).done).toEqual([]);
    const panel = composeActivity({ log, jobs: [], records: [stale], news: { edition: { day: "2026-10-17", stories: [story] } } }, NOW);
    const news = panel.recent.filter((item) => item.title === "Put together today's news");
    expect(news).toHaveLength(1);
    expect(news[0]!.stories).toEqual([story]);
  });

  it("drops yesterday's news record even when every story it carried was a placeholder", () => {
    const log = ["2026-10-17T11:00:00.000Z scout: edition: 1 items"];
    const stale = { key: "scout-edition", kind: "news", title: "Put together today's news", line: "14 stories from your sources.", stories: [{ title: "Fixture story", url: "https://example.com/a" }], state: "done", at: minutesAgo(60 * 24) };
    expect(activityFromRecords([stale], NOW).done).toEqual([]);
    const panel = composeActivity({ log, jobs: [], records: [stale], news: { edition: { day: "2026-10-17", stories: [story] } } }, NOW);
    const news = panel.recent.filter((item) => item.title === "Put together today's news");
    expect(news).toHaveLength(1);
    expect(news[0]!.stories).toEqual([story]);
  });

  it("reads the edition and the watch's flashes already on disk", () => {
    mkdirSync(join(dir, "scout"), { recursive: true });
    mkdirSync(join(dir, "logs"), { recursive: true });
    writeFileSync(join(dir, "logs", "agenda.log"), "2026-10-17T11:10:00.000Z scout: edition: 1 items\n2026-10-17T11:05:00.000Z scout: watch: 1 must-know\n");
    writeFileSync(join(dir, "scout", "edition-latest.json"), JSON.stringify({ date: "2026-10-17", items: [raw] }));
    writeFileSync(join(dir, "scout", "flash.jsonl"), `${JSON.stringify({ ...raw, date: "2026-10-17" })}\n`);
    const panel = new ActivityReader({ dir, now: () => NOW }).current();
    expect(panel.recent.find((item) => item.title === "Put together today's news")!.stories).toEqual([story]);
    expect(panel.recent.find((item) => item.title === "Watched the news for you")!.stories).toEqual([story]);
  });
});

describe("the record file and reader", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-activity-")); });
  afterEach(() => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

  it("writes a record anyone can append, and reads it back into the panel", () => {
    recordActivity({ key: "watch", kind: "watching", title: "Checking on your staff", state: "now" }, dir, new Date(NOW - 60_000));
    const reader = new ActivityReader({ dir, now: () => NOW });
    expect(reader.current().now).toMatchObject([{ id: "record:watch", title: "Checking on your staff" }]);
    expect(activityRecordPath(dir)).toBe(join(dir, "activity", "records.jsonl"));
  });

  it("reads the agenda log and jobs already on disk", () => {
    mkdirSync(join(dir, "logs"), { recursive: true });
    mkdirSync(join(dir, "jobs"), { recursive: true });
    mkdirSync(join(dir, "council"), { recursive: true });
    writeFileSync(join(dir, "logs", "agenda.log"), "2026-10-17T11:30:00.000Z scout: watch: 0 must-know\n");
    writeFileSync(join(dir, "jobs", "a1.json"), JSON.stringify({ id: "a1", status: "ok", startedAt: minutesAgo(40), updatedAt: minutesAgo(35), contract: { task: "Tidy the notes." }, result: "Tidied." }));
    writeFileSync(join(dir, "jobs", "bad.json"), "{not json");
    const panel = new ActivityReader({ dir, now: () => NOW }).current();
    expect(panel.recent.map((item) => item.title)).toEqual(["Watched the news for you", "Finished a job for you"]);
  });

  it("shows Flyd's own upkeep only while his last words ask how Flyd works", () => {
    mkdirSync(join(dir, "logs"), { recursive: true });
    writeFileSync(join(dir, "logs", "agenda.log"), "2026-10-17T11:30:00.000Z self-review: reviewed, 10 reviewed, 0 short\n");
    const reader = new ActivityReader({ dir, now: () => NOW });
    expect(reader.current().recent).toEqual([]);
    expect(asksHowFlydWorks("How does Flyd work these days?")).toBe(true);
    expect(asksHowFlydWorks("how is the island work going?")).toBe(false);
    expect(reader.current(true).recent.map((item) => item.title)).toEqual(["Read back its own answers"]);
    expect(reader.current().recent).toEqual([]);
  });

  it("tells a listener when the panel changes, and polls only while someone listens", () => {
    vi.useFakeTimers();
    const reader = new ActivityReader({ dir, now: () => NOW, pollMs: 1000 });
    const changed = vi.fn();
    const stop = reader.onChange(changed);
    vi.advanceTimersByTime(1000);
    expect(changed).not.toHaveBeenCalled();
    recordActivity({ kind: "decided", title: "Answered a question for you" }, dir, new Date(NOW - 1000));
    vi.advanceTimersByTime(1000);
    expect(changed).toHaveBeenCalledTimes(1);
    stop();
    recordActivity({ kind: "decided", title: "Answered another" }, dir, new Date(NOW - 500));
    vi.advanceTimersByTime(5000);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("never throws when the record cannot be written", () => {
    writeFileSync(join(dir, "activity"), "a file where the folder should be");
    expect(() => recordActivity({ kind: "noted", title: "x" }, dir)).not.toThrow();
  });
});


describe("activity-backed semantic monitors", () => {
  it("promotes keyed watching records out of transient Activity", () => {
    const records = [{ key: "watch:staff", kind: "watching", title: "Watching your staff", line: "Tell you when something changes.", state: "now", at: minutesAgo(90) }];
    expect(activityFromRecords(records, NOW).now).toEqual([]);
    expect(monitorsFromActivityRecords(records)).toMatchObject([{
      id: "monitor:watch:staff", kind: "monitor", lifecycle: "active",
      subject: "Watching your staff", monitor: { phase: "quiet" },
    }]);
  });

  it("uses the latest keyed watch record and resolves only explicitly", () => {
    const records = [
      { key: "watch:staff", kind: "watching", title: "Watching your staff", state: "now", at: minutesAgo(90) },
      { key: "watch:staff", kind: "watching", title: "Watching your staff", line: "Stopped.", state: "done", at: minutesAgo(1) },
    ];
    expect(monitorsFromActivityRecords(records)).toMatchObject([{
      id: "monitor:watch:staff", lifecycle: "resolved", monitor: { phase: "resolved" },
    }]);
  });
});

describe("design labs waiting for his review", () => {
  const lab = (id: string, extra: Partial<DomainRun> = {}, request: Partial<DomainRun["request"]> = {}): DomainRun => ({
    id, owner: "FirstMate", status: "completed", createdAt: minutesAgo(120), updatedAt: minutesAgo(10),
    transport: { kind: "firstmate", requestId: id },
    request: { id, domain: "coding", originalMessage: "make a lab for the hero", intendedOutcome: "Five versions of the landing hero", doneWhen: ["five versions"], createdAt: minutesAgo(120), skill: { name: "design-lab", body: "…" }, project: { name: "CapFive" }, ...request },
    result: {
      format: "structured", brief: "Five distinct heroes, each critiqued to 9/10. V2 and V4 are the strongest.", detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [],
      evidence: ["/Users/elsewhere/secret.png"],
      artifacts: ["http://localhost:5173/labs/hero.html", "/fm/data/hero/v1.png", "/fm/data/hero/v2.png", "/fm/data/hero/v2.png"],
      specialistOutputs: [], raw: [], informationLossRisk: "low",
    },
    ...extra,
  });

  it("shows a finished lab as ready for review, with its link and the screenshots the window may serve", () => {
    const [review, ...rest] = labReviews([lab("domain-lab")], NOW, ["/fm"]);
    expect(rest).toEqual([]);
    expect(review).toMatchObject({
      id: "lab:domain-lab", kind: "activity", lifecycle: "active", subject: "Five versions of the landing hero",
      summary: "Ready for your review.", project: "CapFive", activity: { phase: "ready" },
      detail: "Five distinct heroes, each critiqued to 9/10. V2 and V4 are the strongest.",
    });
    expect(review!.evidence).toEqual([
      { kind: "web", ref: "http://localhost:5173/labs/hero.html", label: "Open the lab" },
      { kind: "image", ref: "/api/rail-image?path=%2Ffm%2Fdata%2Fhero%2Fv1.png", label: "v1.png" },
      { kind: "image", ref: "/api/rail-image?path=%2Ffm%2Fdata%2Fhero%2Fv2.png", label: "v2.png" },
    ]);
    expect(needsGeorge(review!)).toBe(true);
  });

  it("leaves out ordinary work, labs still under way, labs he has answered and labs left too long", () => {
    const answered = lab("domain-answered");
    const followUp = lab("domain-round-two", { status: "working" }, { parentRequestId: "domain-answered" });
    expect(labReviews([
      lab("domain-code", {}, { skill: undefined }),
      lab("domain-working", { status: "working" }),
      answered, followUp,
      lab("domain-old", { updatedAt: new Date(NOW - LAB_REVIEW_WINDOW_MS - 60_000).toISOString() }),
    ], NOW, ["/fm"])).toEqual([]);
  });

  it("reads the domain runs Flyd keeps, so the panel carries the review", () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-activity-labs-"));
    try {
      saveDomainRun(lab("domain-lab"), join(dir, "command"));
      const panel = new ActivityReader({ dir, now: () => NOW }).current();
      expect(panel.reviews?.map((object) => object.id)).toEqual(["lab:domain-lab"]);
      expect(composeActivity({ log: [], jobs: [], records: [] }, NOW).reviews).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("news status", () => {
  // Local times, so the lines read the same wherever the test runs.
  const now = new Date(2026, 10, 11, 16, 50).getTime();
  const iso = (hour: number, minute = 0, day = 11) => new Date(2026, 10, day, hour, minute).toISOString();
  const logAt = (hour: number, minute: number, text: string) => `${iso(hour, minute)} ${text}`;
  const sources = [{ status: "active" }, { status: "active" }, { status: "paused" }];
  const healthy = {
    enabled: true,
    sources,
    edition: { date: "2026-11-11", generatedAt: iso(12, 19), items: [{}, {}, {}] },
    morning: { day: "2026-11-11", preparedAt: iso(7, 2) },
    run: null,
    log: [] as string[],
  };

  it("says the feeds are running, when today's edition came and when the morning brief was ready", () => {
    expect(newsStatus(healthy, now)).toEqual({
      running: true,
      line: "News feeds are running from 2 sources. Today's edition came in at 12:19 with 3 stories, and your morning brief was ready at 07:02.",
    });
  });

  it("warns when the news writer's provider is failing since its last edition, in plain words", () => {
    const log = [logAt(13, 40, "scout failed: 402 Insufficient balance. Top up at https://opencode.ai/console/wrk_x/billing")];
    const status = newsStatus({ ...healthy, log }, now);
    expect(status.warning).toBe("The news writer's model account is out of credit, so the news has stopped updating.");
    expect(JSON.stringify(status)).not.toContain("opencode");
    // A failure before the edition it later made is over.
    expect(newsStatus({ ...healthy, log: [logAt(11, 0, "scout failed: 402 Insufficient balance")] }, now).warning).toBeUndefined();
    // A later run that got through clears it, from the run record or the log.
    expect(newsStatus({ ...healthy, log, run: { at: iso(14, 0), ok: true } }, now).warning).toBeUndefined();
    expect(newsStatus({ ...healthy, log: [...log, logAt(15, 0, "scout: evolved: no changes; watch: 0 must-know")] }, now).warning).toBeUndefined();
    expect(newsStatus({ ...healthy, run: { at: iso(15, 0), ok: false, trouble: "usage_limit" } }, now).warning).toBe("The news writer has hit its model usage limit, so the news has stopped updating.");
  });

  it("shows how many sources returned stories and warns, naming them, when many truly failed", () => {
    const health = { at: iso(12, 0), attempted: 12, answered: 6, empty: 1, failed: 5, rateLimited: 0, failedNames: ["Rhizome", "r/netart", "Hackaday", "Wired", "Ars"], ingested: 40, active: 61 };
    const status = newsStatus({ ...healthy, health }, now);
    expect(status.line).toBe("News feeds answered from 6 of 12 sources. Today's edition came in at 12:19 with 3 stories, and your morning brief was ready at 07:02.");
    expect(status.warning).toBe("5 of the 12 news sources it read failed last time (Rhizome, r/netart and Hackaday, and 2 more), so those feeds are being missed.");
    expect(newsStatus({ ...healthy, health, enabled: false }, now).warning).toBeUndefined();
  });

  it("does not count feeds that answered with nothing recent as failing", () => {
    // The live case: 17 feeds answered with no news in the window and 3 failed. Nothing is being missed.
    const health = { at: iso(12, 0), attempted: 50, answered: 30, empty: 17, failed: 3, rateLimited: 0, failedNames: ["r/creativecode", "r/netart", "Rhizome"], ingested: 178, active: 105 };
    expect(newsStatus({ ...healthy, health }, now).warning).toBeUndefined();
  });

  it("never warns about Reddit's ordinary throttling alone, and tells it apart from failing feeds", () => {
    const throttled = { at: iso(12, 0), attempted: 5, answered: 2, empty: 0, failed: 0, rateLimited: 3, redditRateLimited: 3, ingested: 9, active: 61 };
    expect(failingFeedsWarning(throttled)).toBeUndefined();
    expect(newsStatus({ ...healthy, health: throttled }, now).warning).toBeUndefined();
    const both = { ...throttled, attempted: 6, answered: 1, failed: 2, rateLimited: 3, redditRateLimited: 1, failedNames: ["Rhizome", "Wired"] };
    expect(failingFeedsWarning(both)).toBe("2 of the 6 news sources it read failed last time (Rhizome and Wired), so those feeds are being missed. Reddit also held back 1 subreddit, which is its normal limit, not a fault.");
    // A health record written before names were kept still reads plainly.
    expect(failingFeedsWarning({ at: iso(12, 0), attempted: 9, answered: 5, empty: 0, failed: 4, rateLimited: 0, ingested: 9, active: 61 })).toBe("4 of the 9 news sources it read failed last time, so those feeds are being missed.");
    expect(failingFeedsWarning({ ...both, failedNames: ["Rhizome"], failed: 2 })).toContain("(Rhizome, and 1 more)");
  });

  it("warns when this morning's brief has not run, and says when the last ones were", () => {
    const status = newsStatus({ ...healthy, morning: { day: "2026-11-10", preparedAt: iso(7, 5, 10) }, edition: { date: "2026-11-10", generatedAt: iso(6, 30, 10), items: [{}] } }, now);
    expect(status.line).toBe("News feeds are running from 2 sources. The last edition was Tuesday 10 November, and the last morning brief was Tuesday 10 November.");
    expect(status.warning).toBe("This morning's brief hasn't run.");
    // Before eight it is not late yet.
    expect(newsStatus({ ...healthy, morning: null }, new Date(2026, 10, 11, 7, 30).getTime()).warning).toBeUndefined();
  });

  it("says when the news is off or has nothing to read", () => {
    expect(newsStatus({ ...healthy, enabled: false, log: [logAt(13, 40, "scout failed: 402")] }, now)).toEqual({ running: false, line: "News is switched off." });
    expect(newsStatus({ ...healthy, sources: [{ status: "paused" }] }, now).line).toMatch(/^News has no feeds running\./);
  });

  it("is read from Flyd's own records onto the front page panel", () => {
    const dir = mkdtempSync(join(tmpdir(), "activity-news-"));
    try {
      mkdirSync(join(dir, "scout"), { recursive: true });
      writeFileSync(join(dir, "scout", "sources.json"), JSON.stringify(sources));
      writeFileSync(join(dir, "scout", "edition-latest.json"), JSON.stringify(healthy.edition));
      writeFileSync(join(dir, "scout", "source-health.json"), JSON.stringify({ at: iso(12, 0), attempted: 39, answered: 22, empty: 1, failed: 14, rateLimited: 2, redditRateLimited: 2, failedNames: ["Rhizome"], ingested: 402, active: 61 }));
      writeFileSync(join(dir, "morning.json"), JSON.stringify(healthy.morning));
      writeFileSync(join(dir, "scout", "run-state.json"), JSON.stringify({ at: iso(15, 0), ok: false, trouble: "out_of_credit" }));
      const panel = new ActivityReader({ dir, now: () => now }).current();
      expect(panel.news).toMatchObject({
        running: true,
        line: "News feeds answered from 22 of 39 sources. Today's edition came in at 12:19 with 3 stories, and your morning brief was ready at 07:02.",
        warning: "The news writer's model account is out of credit, so the news has stopped updating. 14 of the 39 news sources it read failed last time (Rhizome, and 13 more), so those feeds are being missed. Reddit also held back 2 subreddits, which is its normal limit, not a fault.",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readLinesFrom } from "../line-follower.js";
import { plainNote } from "../rail.js";
import { ProjectTagger } from "../project-tagger.js";
import { threadCatalogue } from "../project-tags.js";
import { taskRepoReader } from "../task-ids.js";
import { ALL_THREAD, OTHER_THREAD, ProjectThreads, threadId, THREAD_MESSAGES, withProjectThreads, type ThreadFeed } from "../project-threads.js";
import type { ChatScope, ConversationMessage, ConversationSnapshot, ConversationSource, SessionSummary } from "../types.js";

const projects = threadCatalogue("", []);
const user = (id: string, text: string, timestamp: string): ConversationMessage => ({ id, role: "user", text, timestamp });
const said = (id: string, text: string, timestamp: string, extra: Partial<ConversationMessage> = {}): ConversationMessage => ({ id, role: "assistant", text, timestamp, ...extra });

function feed(sessions: Record<string, { updatedAt: string; messages: ConversationMessage[] }>): ThreadFeed & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    sessions: async () => Object.entries(sessions).map(([id, session]): SessionSummary => ({ id, title: id, updatedAt: session.updatedAt })),
    read: async (id) => { reads.push(id); return { messages: sessions[id]!.messages, working: false }; },
    image: async (session, id) => ({ mediaType: "image/png", data: Buffer.from(`${session}:${id}`) }),
  };
}

const HISTORY = {
  old: { updatedAt: "2026-11-01T10:00:00Z", messages: [
    user("o1", "the DIR start button is ugly", "2026-11-01T09:00:00Z"),
    said("o2", "Captain, a designer has started.", "2026-11-01T09:01:00Z"),
    user("o3", "logan needs gradients", "2026-11-01T09:02:00Z"),
    said("o4", "Captain, gradients are in.", "2026-11-01T09:03:00Z"),
  ] },
  live: { updatedAt: "2026-11-06T10:00:00Z", messages: [
    said("w1", "Captain, shipshape.", "2026-11-06T08:00:00Z", { wake: true }),
    user("l1", "videos are not caching on DIR", "2026-11-06T09:00:00Z"),
    said("l2", "Captain, the worker found the bug.\n\nIt was the player.", "2026-11-06T09:01:00Z"),
    said("l3", "Captain, the Logan pages landed.", "2026-11-06T09:30:00Z", { wake: true }),
  ] },
};

afterEach(() => { vi.restoreAllMocks(); });

describe("ProjectThreads", () => {
  it("backfills every session and lists each project's latest exchange, newest first", async () => {
    const threads = new ProjectThreads({ feeds: [feed(HISTORY)], projects });
    expect(threads.list().ready).toBe(false);
    await threads.refresh();
    const list = threads.list();
    expect(list.ready).toBe(true);
    expect(list.projects.map((project) => project.name)).toEqual(["Logan", "DIR"]);
    expect(list.projects[1]).toMatchObject({
      id: "project:dir", question: "videos are not caching on DIR", answer: "The worker found the bug.", replyAt: "2026-11-06T09:01:00Z",
    });
  });

  it("publishes partial backfill in growing batches and finishes with every session", async () => {
    const sessions = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`s${i}`, { updatedAt: "2026-11-06T10:00:00Z", messages: [user(`q${i}`, "DIR", "2026-11-06T09:00:00Z")] }]));
    const threads = new ProjectThreads({ feeds: [feed(sessions)], projects });
    const counts: number[] = [];
    threads.onChange(() => counts.push(threads.snapshot(ALL_THREAD).messages.length));
    await threads.refresh();
    expect(counts).toEqual([25, 75, 100]);
    expect(threads.list().ready).toBe(true);
  });

  it("gathers a project's thread across sessions, answers under their questions", async () => {
    const threads = new ProjectThreads({ feeds: [feed(HISTORY)], projects });
    await threads.refresh();
    expect(threads.snapshot(threadId("DIR")).messages.map((message) => message.id)).toEqual(["o1", "o2", "l1", "l2"]);
    expect(threads.snapshot(threadId("DIR")).project).toBe("DIR");
  });

  it("speaks in Flyd's voice in a thread", async () => {
    const threads = new ProjectThreads({ feeds: [feed(HISTORY)], projects });
    await threads.refresh();
    expect(threads.snapshot(threadId("DIR")).messages[1]!.text).toMatch(/^Sir, /);
  });

  it("All is everything said but the wakes with nothing to say", async () => {
    const threads = new ProjectThreads({ feeds: [feed(HISTORY)], projects });
    await threads.refresh();
    const ids = threads.snapshot(ALL_THREAD).messages.map((message) => message.id);
    expect(ids).toEqual(["o1", "o2", "o3", "o4", "l1", "l2", "l3"]);
    expect(threads.list().all?.name).toBe("All");
  });

  it("shows only this project's points of a reply about several", async () => {
    const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      said("r", "Status:\n\n- **DIR:** set one rendered.\n- **Logan:** filters have started.", "2026-11-06T09:00:00Z", { wake: true }),
    ] } })], projects });
    await threads.refresh();
    expect(threads.snapshot(threadId("DIR")).messages[0]!.text).not.toContain("filters");
    expect(threads.snapshot(threadId("Logan")).messages[0]!.text).not.toContain("rendered");
    expect(threads.snapshot(ALL_THREAD).messages[0]!.text).toContain("filters");
    expect(threads.list().projects.find((project) => project.name === "Logan")?.answer).toBe("Filters have started.");
  });

  it("leads a row with what was said, not a lead-in or a code block", async () => {
    const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      user("q", "the hftw login?", "2026-11-06T09:00:00Z"),
      said("r", "Captain, HFTW admin details:\n\n\`\`\`\nsecret\n\`\`\`\n\n- Login page: example.com", "2026-11-06T09:01:00Z"),
    ] } })], projects });
    await threads.refresh();
    expect(threads.list().projects[0]?.answer).toBe("Login page: example.com");
  });

  it("keeps his short words whole, and a long message to its first sentence, never cut with an ellipsis", async () => {
    const long = "fill has also regressed. swatches should go at the top. and always be visible. we also need the smart swatches back on the DIR board";
    const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      user("q1", "the DIR ident is too big", "2026-11-06T08:00:00Z"),
      said("r1", "Smaller now.", "2026-11-06T08:01:00Z"),
      user("q2", long, "2026-11-06T09:00:00Z"),
    ] } })], projects });
    await threads.refresh();
    expect(threads.list().projects[0]?.question).toBe("fill has also regressed.");
    const short = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [user("q", "the DIR ident is too big", "2026-11-06T09:00:00Z")] } })], projects });
    await short.refresh();
    expect(short.list().projects[0]?.question).toBe("the DIR ident is too big");
  });

  it("says Flyd's line without the worker label or a bare address, and stops a long sentence at a clause", async () => {
    const replies = [
      "Added to the DIR worker: the title, buttons and width will sit close together.",
      "The new DIR key colours are also on the board: http://127.0.0.1:4747/board/97933d40aea87c36",
      "The DIR power fix is merged and live on https://www.example.com/dir.",
      "It's building the round 5 DIR design as the real Knowledge Hub on your local site, with real content in place of the sample stories and photos.",
    ];
    const answers: string[] = [];
    for (const reply of replies) {
      const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
        user("q", "DIR?", "2026-11-06T09:00:00Z"), said("r", reply, "2026-11-06T09:01:00Z"),
      ] } })], projects });
      await threads.refresh();
      answers.push(threads.list().projects[0]!.answer!);
    }
    expect(answers).toEqual([
      "The title, buttons and width will sit close together.",
      "The new DIR key colours are also on the board",
      "The DIR power fix is merged and live on example.com.",
      "It's building the round 5 DIR design as the real Knowledge Hub on your local site.",
    ]);
    expect(answers.join(" ")).not.toContain("…");
  });

  it("cuts a run-on at a word: his dictated words near 200 characters, Flyd's line near 160", async () => {
    const dictated = `the DIR ${"header and the footer should both move ".repeat(16)}`.trim();
    const reply = `The DIR ${"build now carries the new header and footer and spacing ".repeat(5)}`.trim() + ".";
    const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      user("q", dictated, "2026-11-06T09:00:00Z"), said("r", reply, "2026-11-06T09:01:00Z"),
    ] } })], projects });
    await threads.refresh();
    const { question, answer } = threads.list().projects[0]!;
    expect(question!.length).toBeLessThanOrEqual(200);
    expect(question!.length).toBeGreaterThan(150);
    expect(question).toMatch(/^the DIR header .* (?:the|header|and|footer|should|both|move)…$/);
    expect(answer!.length).toBeLessThanOrEqual(160);
    expect(answer!.length).toBeGreaterThan(110);
    expect(answer).toMatch(/^The DIR build .* (?:build|now|carries|the|new|header|and|footer|spacing)…$/);
  });

  it("carries the newest picture said in a project, an image before an older screenshot", async () => {
    const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      said("r1", "The DIR keys are on the board.", "2026-11-06T08:00:00Z", { shots: ["/kept/dir-keys.png"] }),
      user("q", "the DIR swatches", "2026-11-06T09:00:00Z", ),
      said("r2", "DIR swatches are back.", "2026-11-06T09:01:00Z", { images: ["7"] }),
    ] } })], projects });
    await threads.refresh();
    const dir = threads.list().projects[0]!;
    expect(dir.picture).toBe(`/api/image?session=project%3Adir&id=${encodeURIComponent("0|s|7")}`);
    expect((await threads.image(decodeURIComponent(dir.picture!.split("id=")[1]!)))?.data.toString()).toBe("s:7");
    const older = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      said("r1", "The DIR keys are on the board.", "2026-11-06T08:00:00Z", { shots: ["/kept/dir-keys.png"] }),
    ] } })], projects });
    await older.refresh();
    expect(older.list().projects[0]!.picture).toBe("/api/rail-image?path=%2Fkept%2Fdir-keys.png");
    expect(older.list().all?.picture).toBeUndefined();
  });

  it("shows a message once when a resumed session repeats it", async () => {
    const twice = { a: { updatedAt: "2026-11-05T10:00:00Z", messages: [user("q", "DIR ident", "2026-11-05T09:00:00Z")] }, b: { updatedAt: "2026-11-06T10:00:00Z", messages: [user("q", "DIR ident", "2026-11-05T09:00:00Z")] } };
    const threads = new ProjectThreads({ feeds: [feed(twice)], projects });
    await threads.refresh();
    expect(threads.snapshot(threadId("DIR")).messages).toHaveLength(1);
  });

  it("reads only sessions that changed", async () => {
    const source = feed(HISTORY);
    const threads = new ProjectThreads({ feeds: [source], projects });
    await threads.refresh();
    source.reads.length = 0;
    await threads.refresh();
    expect(source.reads).toEqual([]);
    HISTORY.live.updatedAt = "2026-11-06T10:05:00Z";
    await threads.refresh();
    expect(source.reads).toEqual(["live"]);
  });

  it("keeps a thread to its newest messages", async () => {
    const many = Array.from({ length: THREAD_MESSAGES + 5 }, (_, index) => user(`m${index}`, `DIR note ${index}`, new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString()));
    const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-02T00:00:00Z", messages: many } })], projects });
    await threads.refresh();
    const { messages } = threads.snapshot(threadId("DIR"));
    expect(messages).toHaveLength(THREAD_MESSAGES);
    expect(messages.at(-1)!.id).toBe(`m${THREAD_MESSAGES + 4}`);
  });

  it("puts a project he successfully commented on below projects he has not gone through", async () => {
    const catalogue = threadCatalogue("", [{ id: "pierre", name: "Pierre", status: "active" }]);
    const comment = [
      'About the project "Pierre"',
      "> Flyd: The Pierre board is up.",
      "",
      'Comment on a passage of Flyd\'s reply in the conversation "Pierre" (session project:pierre):',
      "",
      "> The Pierre board is up.",
      "",
      "Keep the radio.",
    ].join("\n");
    const messages = [
      user("h1", "the hftw login", "2026-11-06T07:00:00Z"),
      said("h2", "HFTW login is up.", "2026-11-06T07:01:00Z"),
      user("d1", "the DIR ident", "2026-11-06T09:00:00Z"),
      said("d2", "DIR is smaller.", "2026-11-06T09:01:00Z"),
      user("l1", "logan gradients", "2026-11-06T10:00:00Z"),
      said("l2", "Logan gradients are in.", "2026-11-06T10:01:00Z"),
      user("p1", "Pierre's radio", "2026-11-06T08:00:00Z"),
      said("p2", "The Pierre board is up.", "2026-11-06T08:01:00Z"),
    ];
    const sessions = { s: { updatedAt: "2026-11-07T12:00:00Z", messages: [...messages, user("p3", comment, "2026-11-07T12:00:00Z")] } };
    const threads = new ProjectThreads({ feeds: [feed(sessions)], projects: catalogue });
    await threads.refresh();
    const sent = threads.list().projects;
    const sentNames = sent.map((project) => project.name);
    expect(sentNames[0]).toBe("Logan");
    expect(sentNames.at(-1)).toBe("Pierre");
    expect(sentNames.indexOf("DIR")).toBeLessThan(sentNames.indexOf("Pierre"));
    expect(sentNames.indexOf("HFTW")).toBeLessThan(sentNames.indexOf("Pierre"));
    expect(sent.find((project) => project.name === "Pierre")).toMatchObject({ commented: true, replyAt: "2026-11-06T08:01:00Z", at: "2026-11-07T12:00:00Z" });
    expect(sent.filter((project) => project.name !== "Pierre").some((project) => project.commented)).toBe(false);
    sessions.s = { updatedAt: "2026-11-07T12:01:00Z", messages: [...messages, { ...user("p3", comment, "2026-11-07T12:00:00Z"), waitingFailed: true }] };
    const failed = new ProjectThreads({ feeds: [feed(sessions)], projects: catalogue });
    await failed.refresh();
    const held = failed.list().projects.map((project) => project.name);
    expect(held[0]).toBe("Logan");
    expect(held.indexOf("Pierre")).toBeLessThan(held.indexOf("HFTW"));
    expect(failed.list().projects.some((project) => project.commented)).toBe(false);
    sessions.s = { updatedAt: "2026-11-07T13:00:00Z", messages: [...messages, user("p3", comment, "2026-11-07T12:00:00Z"), said("p4", "The Pierre radio stays.", "2026-11-07T13:00:00Z")] };
    const answered = new ProjectThreads({ feeds: [feed(sessions)], projects: catalogue });
    await answered.refresh();
    expect(answered.list().projects[0]).toMatchObject({ name: "Pierre" });
    expect(answered.list().projects[0]!.commented).toBeUndefined();
  });

  it("finds a thread's pictures in the session they came from", async () => {
    const threads = new ProjectThreads({ feeds: [feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [{ ...user("q", "DIR ident", "2026-11-06T09:00:00Z"), images: ["120"] }] } })], projects });
    await threads.refresh();
    const [id] = threads.snapshot(threadId("DIR")).messages[0]!.images!;
    expect((await threads.image(id!))?.data.toString()).toBe("s:120");
  });
});

describe("placing what the words cannot", () => {
  const quiet = { s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
    user("a", "the logan rotate wheel", "2026-11-06T09:00:00Z"), said("b", "Done.", "2026-11-06T09:01:00Z"),
    user("c", "the DIR ident", "2026-11-06T09:02:00Z"), said("d", "Done.", "2026-11-06T09:03:00Z"),
    user("e", "smaller squares", "2026-11-06T09:04:00Z"), said("f", "Done.", "2026-11-06T09:05:00Z"),
  ] } };
  const names = projects.map((project) => project.name);
  const pass = async (threads: ProjectThreads) => { await threads.refresh(); await new Promise((resolve) => setTimeout(resolve, 5)); };

  function model(answer?: (prompt: string) => string | Promise<string>) {
    const prompts: string[] = [];
    return {
      prompts,
      classify: vi.fn(async (prompt: string) => { prompts.push(prompt); if (!answer) throw new Error("model down"); return answer(prompt); }),
    };
  }
  const idsIn = (prompt: string): string[] => [...prompt.matchAll(/^([0-9a-f]{8}) \|/gm)].map((match) => match[1]!);

  it("places a turn by its run's project, from the projects registry, with no model call", async () => {
    const lm = model(() => "{}");
    const registered = [{ id: "koko", name: "Koko", repos: ["/Users/george/Documents/koko"] }];
    const catalogue = threadCatalogue("", registered);
    const runs: Record<string, string> = { "run-1": "/Users/george/Documents/koko/web", "run-2": "Logan" };
    const sessions = { s: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      { ...user("a", "make the hero calmer", "2026-11-06T09:00:00Z"), run: "run-1" }, said("b", "Done.", "2026-11-06T09:01:00Z"),
      { ...user("c", "and the gradients", "2026-11-06T12:00:00Z"), run: "run-2" }, said("d", "Done.", "2026-11-06T12:01:00Z"),
    ] } };
    const threads = new ProjectThreads({
      feeds: [feed(sessions)], projects: catalogue, registered,
      metadata: (message) => (message.run ? runs[message.run] : undefined),
      tagger: new ProjectTagger({ ...lm, names: catalogue.map((project) => project.name) }),
    });
    await pass(threads);
    expect(threads.snapshot(threadId("Koko")).messages.map((message) => message.id)).toEqual(["a", "b"]);
    expect(threads.snapshot(threadId("Logan")).messages.map((message) => message.id)).toEqual(["c", "d"]);
    expect(lm.classify).not.toHaveBeenCalled();
  });

  it("places a project's own conversation by its session, and a known firstmate task id by its repo, never a slug-prefixed word", async () => {
    const lm = model(() => "{}");
    const catalogue = threadCatalogue("- posttraction [ship] - PostTraction: growth tool.\n- site [ship] - Sitewise: site builder.\n", []);
    const source = feed({
      "window:project-logan": { updatedAt: "2026-11-06T10:00:00Z", messages: [user("a", "smaller squares", "2026-11-06T09:00:00Z"), said("b", "Done.", "2026-11-06T09:01:00Z")] },
      task: { updatedAt: "2026-11-06T11:00:00Z", messages: [user("c", "how is posttraction-login-fix going?", "2026-11-06T11:00:00Z"), said("d", "Landed.", "2026-11-06T11:01:00Z")] },
      // A registry slug ("site") at the start of a hyphenated word, or a task firstmate never had, is not a task id.
      wide: { updatedAt: "2026-11-06T13:00:00Z", messages: [user("g", "site-wide spacing feels off", "2026-11-06T13:00:00Z"), said("h", "Noted.", "2026-11-06T13:01:00Z")] },
      unknown: { updatedAt: "2026-11-06T14:00:00Z", messages: [user("i", "status of site-login-fix?", "2026-11-06T14:00:00Z"), said("j", "No such task.", "2026-11-06T14:01:00Z")] },
      // A session's history label (its folder, or its newest turn's project) is not its project: it places nothing.
      labelled: { updatedAt: "2026-11-06T12:00:00Z", messages: [user("e", "rounder corners", "2026-11-06T12:00:00Z"), said("f", "Done.", "2026-11-06T12:01:00Z")] },
    });
    const listed = source.sessions;
    source.sessions = async () => (await listed()).map((session) => (session.id === "labelled" ? { ...session, project: "Logan" } : session));
    const home = mkdtempSync(join(tmpdir(), "flyd-fm-"));
    mkdirSync(join(home, "state"));
    writeFileSync(join(home, "state", "posttraction-login-fix.meta"), "project=/Users/george/Documents/posttraction\nbranch=fm/login-fix\n");
    const taskRepo = taskRepoReader(home);
    const metadata = (message: ConversationMessage) => taskRepo(message.text);
    const registered = [{ id: "posttraction", name: "PostTraction", repos: ["/Users/george/Documents/posttraction"] }, { id: "site", name: "Sitewise", repos: ["/Users/george/Documents/sitewise"] }];
    const threads = new ProjectThreads({ feeds: [source], projects: catalogue, registered, metadata, tagger: new ProjectTagger({ ...lm, names: catalogue.map((project) => project.name) }) });
    await pass(threads);
    expect(threads.snapshot(threadId("Logan")).messages.map((message) => message.id)).toEqual(["a", "b"]);
    expect(threads.snapshot(threadId("PostTraction")).messages.map((message) => message.id)).toEqual(["c", "d"]);
    expect(threads.snapshot(threadId("Sitewise")).messages.map((message) => message.id)).not.toContain("g");
    expect(threads.snapshot(threadId("Sitewise")).messages.map((message) => message.id)).not.toContain("i");
    expect(threads.snapshot(threadId("Logan")).messages.map((message) => message.id)).not.toContain("e");
  });

  it("asks the cheap model once, in one batch, about a free line nothing else places, and files it where it says", async () => {
    const lm = model((prompt) => JSON.stringify(Object.fromEntries(idsIn(prompt).map((id) => [id, "Logan"]))));
    const threads = new ProjectThreads({ feeds: [feed(quiet)], projects, tagger: new ProjectTagger({ ...lm, names }) });
    await pass(threads);
    expect(lm.classify).toHaveBeenCalledTimes(1);
    expect(lm.prompts[0]).toContain("smaller squares");
    expect(lm.prompts[0]).toContain("around: Logan, DIR");
    expect(idsIn(lm.prompts[0]!)).toHaveLength(1);
    await pass(threads);
    expect(threads.snapshot(threadId("Logan")).messages.map((message) => message.id)).toContain("e");
    expect(threads.snapshot(OTHER_THREAD).messages.map((message) => message.id)).not.toContain("e");
    expect(lm.classify).toHaveBeenCalledTimes(1);
  });

  it("never re-asks a failed batch, even after the gap and a restart: those lines stay under Other", async () => {
    let now = 1_000_000_000_000;
    const file = join(mkdtempSync(join(tmpdir(), "flyd-tags-")), "tags.json");
    const lm = model();
    const cases = ["a", "b", "c"].map((turn) => ({ turn, line: turn }));
    const tagger = new ProjectTagger({ ...lm, names, file, now: () => now });
    expect(await tagger.ask(cases)).toBe(true);
    expect(tagger.known("a")).toBeNull();
    now += 16 * 60_000;
    expect(await tagger.ask(cases)).toBe(false);
    const later = new ProjectTagger({ ...lm, names, file, now: () => now + 60 * 60_000 });
    expect(await later.ask(cases)).toBe(false);
    expect(later.known("c")).toBeNull();
    expect(lm.classify).toHaveBeenCalledTimes(1);
    // An unreadable or partial answer settles the batch too: what it skipped or made up is Other, never asked again.
    const sloppy = model((prompt) => `{"${idsIn(prompt)[0]}": "Logan", "${idsIn(prompt)[1]}": "Nonsense"}`);
    const once = new ProjectTagger({ ...sloppy, names, now: () => now });
    await once.ask(cases);
    expect(cases.map((item) => once.known(item.turn))).toEqual(["Logan", null, null]);
    now += 16 * 60_000;
    expect(await once.ask(cases)).toBe(false);
    expect(sloppy.classify).toHaveBeenCalledTimes(1);
    expect(readFileSync(file, "utf8")).not.toMatch(/"a"|"b"/);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("reads at most 25 lines a call and spaces calls out", async () => {
    let now = 1_000_000_000_000;
    const asked = Array.from({ length: 30 }, (_, index) => ({ turn: `t${index}`, line: `line ${index}` }));
    const lm = model(() => "{}");
    const tagger = new ProjectTagger({ ...lm, names, now: () => now });
    await tagger.ask(asked);
    expect(idsIn(lm.prompts[0]!)).toHaveLength(25);
    expect(await tagger.ask(asked)).toBe(false);
    now += 16 * 60_000;
    await tagger.ask(asked);
    expect(idsIn(lm.prompts[1]!)).toHaveLength(5);
    expect(await tagger.ask(asked)).toBe(false);
    expect(lm.classify).toHaveBeenCalledTimes(2);
  });
});

describe("what the threads keep up with", () => {
  it("refreshes volatile failure state without a timestamp change", async () => {
    const sessions: Record<string, { updatedAt: string; messages: ConversationMessage[] }> = { s: { updatedAt: "2026-11-06T10:00:00Z", messages: [{ ...user("q", "DIR ident", "2026-11-06T09:00:00Z"), waiting: "Working" }] } };
    const threads = new ProjectThreads({ feeds: [{ ...feed(sessions), volatile: true }], projects });
    await threads.refresh();
    expect(threads.snapshot("project:dir").working).toBe(true);
    sessions.s!.messages[0] = { ...sessions.s!.messages[0]!, waitingFailed: true };
    await threads.refresh();
    expect(threads.snapshot("project:dir").working).toBe(false);
    expect(threads.snapshot("project:dir").messages[0]?.waitingFailed).toBe(true);
  });

  it("rereads only active or changed volatile sessions", async () => {
    const sessions: Record<string, { updatedAt: string; messages: ConversationMessage[] }> = {
      idle: { updatedAt: "2026-11-06T10:00:00Z", messages: [user("i", "Logan", "2026-11-06T09:00:00Z")] },
      active: { updatedAt: "2026-11-06T10:00:00Z", messages: [{ ...user("a", "DIR", "2026-11-06T09:00:00Z"), waiting: "Working" }] },
    };
    const source = { ...feed(sessions), volatile: true };
    const threads = new ProjectThreads({ feeds: [source], projects });
    await threads.refresh();
    source.reads.length = 0;
    await threads.refresh();
    expect(source.reads).toEqual(["active"]);
    sessions.active!.messages[0] = { ...sessions.active!.messages[0]!, waitingFailed: true };
    await threads.refresh();
    source.reads.length = 0;
    await threads.refresh();
    expect(source.reads).toEqual([]);
    sessions.idle!.updatedAt = "2026-11-06T10:01:00Z";
    await threads.refresh();
    expect(source.reads).toEqual(["idle"]);
  });

  it("keeps an active request working when another session replies later", async () => {
    const threads = new ProjectThreads({ feeds: [feed({
      active: { updatedAt: "1", messages: [{ ...user("q", "DIR ident", "2026-11-06T09:00:00Z"), waiting: "Working" }] },
      other: { updatedAt: "2", messages: [said("r", "DIR update", "2026-11-06T10:00:00Z")] },
    })], projects });
    await threads.refresh();
    expect(threads.snapshot("project:dir").working).toBe(true);
    expect(threads.snapshot(ALL_THREAD).working).toBe(true);
  });

  it("shows a transcript mid-turn as working in the project asked about, and only while it is moving", async () => {
    const updatedAt = "2026-11-06T10:00:00Z";
    let now = Date.parse(updatedAt) + 60_000;
    const midTurn: ThreadFeed = {
      ...feed({}),
      sessions: async () => [{ id: "t", title: "t", updatedAt }],
      read: async () => ({ messages: [user("q", "the DIR ident", "2026-11-06T09:59:00Z")], working: true }),
    };
    const threads = new ProjectThreads({ feeds: [midTurn], projects, now: () => now });
    await threads.refresh();
    expect(threads.snapshot("project:dir").working).toBe(true);
    expect(threads.snapshot(ALL_THREAD).working).toBe(true);
    expect(threads.snapshot("project:logan").working).toBe(false);
    expect(threads.snapshot(OTHER_THREAD).working).toBe(false);
    now += 60 * 60_000;
    expect(threads.snapshot("project:dir").working).toBe(false);
  });

  it("does not call a supervision turn work on the last thing asked", async () => {
    const updatedAt = "2026-11-06T10:00:00Z";
    const midWake: ThreadFeed = {
      ...feed({}),
      sessions: async () => [{ id: "t", title: "t", updatedAt }],
      read: async () => ({ messages: [user("q", "the DIR ident", "2026-11-06T09:58:00Z"), said("r", "DIR ident is done.", "2026-11-06T09:59:00Z")], working: true }),
    };
    const threads = new ProjectThreads({ feeds: [midWake], projects, now: () => Date.parse(updatedAt) });
    await threads.refresh();
    expect(threads.snapshot("project:dir").working).toBe(false);
  });

  it("keeps answer attachments and resolves transcript shots in both threads", async () => {
    const threads = new ProjectThreads({ feeds: [feed({ a: { updatedAt: "2026-11-06T10:00:00Z", messages: [
      user("q", "the DIR ident", "2026-11-06T09:00:00Z"),
      said("r", "DIR ident has three steps.", "2026-11-06T09:01:00Z", {
        artefact: "1. One\n2. Two\n3. Three",
        page: { url: "https://example.com/dir", label: "DIR" },
        shots: ["/kept/shot.png", "t10.0"],
        images: ["existing"],
      }),
    ] } })], projects });
    await threads.refresh();
    const answer = threads.snapshot("project:dir").messages.at(-1)!;
    expect(answer.artefact).toContain("Three");
    expect(answer.page?.url).toBe("https://example.com/dir");
    expect(answer.shots).toEqual(["/kept/shot.png"]);
    expect(answer.images).toEqual(["0|a|existing", "0|a|t10.0"]);
    expect(threads.snapshot(ALL_THREAD).messages.at(-1)?.images).toEqual(answer.images);
    expect((await threads.image(answer.images![1]!))?.data.toString()).toBe("a:t10.0");
  });

  it("lets a conversation that went away go", async () => {
    const sessions = { a: { updatedAt: "2026-11-06T10:00:00Z", messages: [user("q", "DIR ident", "2026-11-06T09:00:00Z")] } } as Record<string, { updatedAt: string; messages: ConversationMessage[] }>;
    const threads = new ProjectThreads({ feeds: [feed(sessions)], projects });
    await threads.refresh();
    delete sessions.a;
    await threads.refresh();
    expect(threads.snapshot(threadId("DIR")).messages).toEqual([]);
    expect(threads.list().projects).toEqual([]);
  });

  it("reads a session again when its inbox moves, though its file did not", async () => {
    let revision = "one";
    const source = { ...feed(HISTORY), revision: () => revision };
    const threads = new ProjectThreads({ feeds: [source], projects });
    await threads.refresh();
    source.reads.length = 0;
    await threads.refresh();
    expect(source.reads).toEqual([]);
    revision = "two";
    await threads.refresh();
    expect(source.reads.length).toBeGreaterThan(0);
  });

  it("keeps out what the feed will not show him, in the thread and on its row", async () => {
    const source = { ...feed({ s: { updatedAt: "2026-11-06T10:00:00Z", messages: [user("q", "DIR ident", "2026-11-06T09:00:00Z"), said("r", "the secret machinery", "2026-11-06T09:01:00Z")] } }), shows: (message: ConversationMessage) => !message.text.includes("machinery") };
    const threads = new ProjectThreads({ feeds: [source], projects });
    await threads.refresh();
    expect(threads.snapshot(threadId("DIR")).messages.map((message) => message.id)).toEqual(["q"]);
    expect(threads.list().projects[0]?.answer).toBeUndefined();
  });
});

describe("withProjectThreads", () => {
  const base = (over: Partial<ConversationSource> = {}): ConversationSource & { sent: Array<[string, string]> } => {
    const sent: Array<[string, string]> = [];
    return {
      sent,
      assistantLabel: "Flyd", canSend: true,
      listSessions: async () => [{ id: "window:article-1234567", title: "article", updatedAt: "2026-11-06T10:00:00Z" }, { id: "live", title: "live", updatedAt: "2026-11-05T10:00:00Z" }],
      read: async (): Promise<ConversationSnapshot> => ({ messages: [], working: false }),
      follow: () => ({ close() {} }),
      send: async (session, text) => { sent.push([session, text]); return { id: "sent", timestamp: "2026-11-06T10:00:00Z" }; },
      commands: async () => [],
      image: async () => null,
      ...over,
    };
  };
  const threads = async () => {
    const built = new ProjectThreads({ feeds: [feed(HISTORY)], projects });
    await built.refresh();
    return built;
  };

  it("sends his words in a thread to that project's own conversation, saying which project", async () => {
    const source = base({ newSession: (id) => (id.startsWith("window:") ? { id, title: "New", updatedAt: "" } : undefined) });
    await withProjectThreads(source, await threads()).send("project:dir", "smaller squares");
    const [[session, text]] = source.sent as [[string, string]];
    expect(session).toBe("window:project-dir");
    expect(text).toMatch(/^About the project "DIR"\n> /);
    expect(plainNote(text)).toEqual({ words: "smaller squares", thread: true, project: "DIR" });
  });

  it("carries what he is looking at, so a follow-up means something in a new conversation", async () => {
    const source = base({ newSession: (id) => ({ id, title: "New", updatedAt: "" }) });
    await withProjectThreads(source, await threads()).send("project:dir", "make it smaller");
    expect(source.sent[0]![1]).toContain("> George: videos are not caching on DIR");
    expect(source.sent[0]![1]).toContain("> Flyd: Sir, the worker found the bug.");
  });

  it("leaves a slash command first, so it is still a command", async () => {
    const source = base({ newSession: (id) => ({ id, title: "New", updatedAt: "" }) });
    await withProjectThreads(source, await threads()).send("project:dir", "/compact");
    expect(source.sent[0]![1]).toBe("/compact");
  });

  it("sends to the live session when the source keeps no conversation per project, never an article's", async () => {
    const source = base();
    await withProjectThreads(source, await threads()).send("project:dir", "smaller");
    expect(source.sent[0]![0]).toBe("live");
  });

  it("from All, says no project, and still carries the talk", async () => {
    const source = base({ newSession: (id) => ({ id, title: "New", updatedAt: "" }) });
    await withProjectThreads(source, await threads()).send(ALL_THREAD, "hello");
    expect(source.sent[0]![0]).toBe("window:project-all");
    expect(plainNote(source.sent[0]![1])).toEqual({ words: "hello", thread: true });
  });

  describe("where a message goes", () => {
    const scoped = (): ConversationSource & { scopes: Array<[string, string, ChatScope | undefined]> } => {
      const scopes: Array<[string, string, ChatScope | undefined]> = [];
      return Object.assign(base({
        newSession: (id) => ({ id, title: "New", updatedAt: "" }),
        send: async (session, text, _images, _files, _to, scope) => { scopes.push([session, text, scope]); return { id: "sent", timestamp: "2026-11-06T10:00:00Z" }; },
      }), { scopes });
    };

    it("passes a general pick through as general, even after talk about a project or Flyd addressed by name", async () => {
      const source = scoped();
      const wrapped = withProjectThreads(source, await threads());
      await wrapped.send("live", "Preferences should be full-page and beautifully designed", [], [], undefined, {});
      await wrapped.send("live", "Flyd, make the conversation text bigger", [], [], undefined, {});
      expect(source.scopes.map(([, , scope]) => scope)).toEqual([{}, {}]);
    });

    it("goes exactly where he picked, even when his words name another project", async () => {
      const source = scoped();
      const wrapped = withProjectThreads(source, await threads());
      await wrapped.send("live", "the hero image on Home for the Woods is wrong", [], [], undefined, {});
      await wrapped.send("live", "videos are stuck on DIR", [], [], undefined, { project: "HFTW" });
      await wrapped.send("project:dir", "the HFTW hero is wrong");
      expect(source.scopes.map(([, , scope]) => scope)).toEqual([{}, { project: "HFTW" }, { project: "DIR" }]);
    });

    it("in a project's thread speaks for that project unless he picked elsewhere, and drops the thread's lead when he did", async () => {
      const source = scoped();
      const wrapped = withProjectThreads(source, await threads());
      await wrapped.send("project:dir", "smaller squares");
      await wrapped.send("project:dir", "make Preferences full-page", [], [], undefined, {});
      expect(source.scopes[0]![2]).toEqual({ project: "DIR" });
      expect(source.scopes[0]![1]).toMatch(/^About the project "DIR"/);
      expect(source.scopes[1]![2]).toEqual({});
      expect(source.scopes[1]![1]).toBe("make Preferences full-page");
    });

    it("passes no scope from a caller that gives none", async () => {
      const source = scoped();
      await withProjectThreads(source, await threads()).send("live", "hello");
      expect(source.scopes[0]![2]).toBeUndefined();
    });
  });

  it("leaves ordinary sessions to the source", async () => {
    const source = base();
    const wrapped = withProjectThreads(source, await threads());
    await wrapped.send("live", "hello");
    expect(source.sent).toEqual([["live", "hello"]]);
    expect(wrapped.newSession?.("project:nothing")).toBeUndefined();
    expect(wrapped.newSession?.("project:dir")?.title).toBe("DIR");
  });

  it("forwards decision follow-ups to ordinary and thread target sessions", async () => {
    const followUp = vi.fn(async (_text: string, _decision: { decisionId: string; taskId: string }, _session?: string) => ({ id: "sent", timestamp: "2026-11-06T10:00:00Z" }));
    const source = base({ newSession: (id) => ({ id, title: "New", updatedAt: "" }), sendDecisionFollowUp: followUp });
    const wrapped = withProjectThreads(source, await threads());
    const decision = { decisionId: "d", taskId: "t" };
    for (const session of ["live", "project:dir", ALL_THREAD, OTHER_THREAD]) await wrapped.sendDecisionFollowUp!("more", decision, session);
    expect(followUp.mock.calls.map((call) => call[2])).toEqual(["live", "window:project-dir", "window:project-all", "window:project-other"]);
  });

  it("exposes and clears the target session confirmation in reads and follows", async () => {
    let confirmation: ConversationSnapshot["confirm"] = { id: "approval", prompt: "Continue?", sessionId: "window:project-dir" };
    let publish: ((snapshot: ConversationSnapshot) => void) | undefined;
    let closed = false;
    const source = base({
      newSession: (id) => ({ id, title: "New", updatedAt: "" }),
      read: async () => ({ messages: [], working: true, ...(confirmation ? { confirm: confirmation } : {}) }),
      follow: (_id, onUpdate) => { publish = onUpdate; onUpdate({ messages: [], working: true, confirm: confirmation }); return { close: () => { closed = true; } }; },
    });
    const wrapped = withProjectThreads(source, await threads());
    expect((await wrapped.read("project:dir")).confirm).toEqual(confirmation);
    const seen: ConversationSnapshot[] = [];
    const follower = wrapped.follow("project:dir", (snapshot) => seen.push(snapshot));
    await vi.waitFor(() => expect(seen.at(-1)?.confirm?.id).toBe("approval"));
    confirmation = undefined;
    publish!({ messages: [], working: false });
    expect(seen.at(-1)?.confirm).toBeUndefined();
    expect((await wrapped.read("project:dir")).confirm).toBeUndefined();
    follower.close();
    expect(closed).toBe(true);
  });

  it("follows a thread, and tells the follower when it changes", async () => {
    const live = await threads();
    const seen: ConversationSnapshot[] = [];
    const follower = withProjectThreads(base(), live).follow("project:dir", (snapshot) => seen.push(snapshot));
    expect(seen).toHaveLength(1);
    HISTORY.live.messages.push(user("l9", "more on DIR", "2026-11-06T09:40:00Z"));
    HISTORY.live.updatedAt = "2026-11-06T10:10:00Z";
    await live.refresh();
    expect(seen).toHaveLength(2);
    expect(seen[1]!.messages.at(-1)!.id).toBe("l9");
    follower.close();
    expect(withProjectThreads(base(), live).projectThreads?.().projects.length).toBeGreaterThan(0);
  });
});

describe("plainNote", () => {
  it("takes the window's project line off his words and keeps which project", () => {
    expect(plainNote('About the project "DIR"\n> George: the ident\n> Flyd: Done.\n\nsmaller squares')).toEqual({ words: "smaller squares", thread: true, project: "DIR" });
  });
});

describe("readLinesFrom", () => {
  it("reads complete lines, holds back a torn one, and carries on from where it stopped", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "flyd-lines-")), "t.jsonl");
    writeFileSync(path, "one\ntwo\nthr");
    const lines: Array<[string, number]> = [];
    const offset = await readLinesFrom(path, 0, (line, at) => lines.push([line, at]));
    expect(lines).toEqual([["one", 0], ["two", 4]]);
    expect(offset).toBe(8);
    appendFileSync(path, "ee\n");
    await readLinesFrom(path, offset, (line, at) => lines.push([line, at]));
    expect(lines.at(-1)).toEqual(["three", 8]);
  });
});

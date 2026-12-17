import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FlydDesk } from "../flyd-desk.js";
import { messagesForFlyd, replyDraftFor, replyStatusFor } from "../flyd-source.js";
import { finishedStatus, statusStep, storedStatus, workingStatus } from "../reply-status.js";
import { SnapshotDiffer } from "../server.js";
import type { ConversationSnapshot } from "../types.js";

describe("reply status steps", () => {
  it("keeps a step that says plainly what Flyd is doing", () => {
    expect(statusStep("Searching the web: F1 results")).toBe("Searching the web: F1 results");
    expect(statusStep("Checking your calendar…")).toBe("Checking your calendar");
    expect(statusStep("Remembering what I know about this", { tool: "Searching memory for", argument: "Canva" })).toBe("Searching memory for Canva");
  });

  it("says nothing for placeholders, bare turn states and anything that leaks machinery", () => {
    for (const step of ["Working on it", "Looking into it", "Thinking it through", "Working out what you need", "Using web_search", "Using bash", "Switching to claude-opus-5-5 (primary model unavailable)", "Reading /Users/g/notes.md", "web_search_preview", ""]) {
      expect(statusStep(step), step).toBe("");
    }
    // A placeholder with nothing concrete to build from is never replaced by an invented step.
    expect(statusStep("Looking into it", { tool: "Looking into", argument: "" })).toBe("");
  });

  it("ends as a finished line in the past, from the last real step only", () => {
    expect(finishedStatus("Searching the web: F1 results")).toEqual({ text: "Searched the web: F1 results · finished", state: "done" });
    expect(finishedStatus("Checking your calendar")).toEqual({ text: "Checked your calendar · finished", state: "done" });
    expect(finishedStatus("Reading www.formula1.com")?.text).toBe("Read www.formula1.com · finished");
    expect(finishedStatus(undefined)).toEqual({ text: "Replied", state: "done" });
    // Looking at a screenshot he sent is not work: it never earns "finished".
    expect(finishedStatus("Looking at your screenshot")).toEqual({ text: "Replied", state: "done" });
    expect(finishedStatus("Looking at your screenshots…")).toEqual({ text: "Replied", state: "done" });
    expect(workingStatus(undefined)).toBeUndefined();
    expect(workingStatus("Checking your calendar")).toEqual({ text: "Checking your calendar", state: "working" });
  });
});

describe("a reply's status line on the desk", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-reply-status-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  const underWay = () => {
    let step!: (line: string, tool?: { tool: string; argument?: string }) => void;
    let finish!: (text: string) => void;
    const desk = new FlydDesk({ dir, answer: (_question, _history, onStep) => {
      step = onStep!;
      return new Promise<string>((resolve) => { finish = resolve; });
    } });
    const sent = desk.ask("is the gallery open late on Friday?");
    return { desk, sent, step: (line: string, tool?: { tool: string; argument?: string }) => step(line, tool), finish: (text: string) => finish(text) };
  };
  const exchange = (desk: FlydDesk, id: string) => desk.exchanges().find((item) => item.question.id === id)!;

  it("says nothing until there is real progress, then follows each real step", () => {
    const { desk, sent, step } = underWay();
    expect(exchange(desk, sent.id).status).toBeUndefined();
    step("Working out what you need");
    step("Working on it");
    expect(exchange(desk, sent.id).status).toBeUndefined();
    step("Searching the web: gallery opening hours");
    expect(exchange(desk, sent.id).status).toEqual({ text: "Searching the web: gallery opening hours", state: "working" });
    step("Reading www.gallery.example");
    step("Working on it");
    expect(exchange(desk, sent.id).status).toEqual({ text: "Reading www.gallery.example", state: "working" });
  });

  it("ends as a finished line that survives a reload", async () => {
    const { desk, sent, step, finish } = underWay();
    step("Searching the web: gallery opening hours");
    step("Reading www.gallery.example");
    finish("It's open until 8 pm on Friday.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    const done = exchange(desk, sent.id);
    expect(done.status).toBeUndefined();
    expect(done.answer?.status).toEqual({ text: "Read www.gallery.example · finished", state: "done" });
    // A fresh desk over the same files (the view restarted, the page reloaded) still has it.
    const reloaded = new FlydDesk({ dir, answer: async () => "unused" });
    expect(exchange(reloaded, sent.id).answer?.status).toEqual({ text: "Read www.gallery.example · finished", state: "done" });
    // George's own message never carries one.
    expect(exchange(reloaded, sent.id).question.status).toBeUndefined();
  });

  it("ends a turn with no real progress as a plain finished line", async () => {
    const { desk, sent, step, finish } = underWay();
    step("Working out what you need");
    finish("Hello.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(exchange(desk, sent.id).answer?.status).toEqual({ text: "Replied", state: "done" });
    expect(exchange(desk, sent.id).question.status).toBeUndefined();
  });

  it("gives an older stored reply, written without a status, no line", () => {
    expect(storedStatus(undefined)).toBeUndefined();
    expect(storedStatus("")).toBeUndefined();
  });
});

describe("the stream", () => {
  const at = (n: number) => new Date(Date.UTC(2026, 11, 3, 10, n)).toISOString();
  const working: ConversationSnapshot = {
    messages: [{ id: "ask:1", role: "user", text: "Is the gallery open late on Friday?", timestamp: at(0) }],
    replyStatus: { "ask:1": { text: "Searching the web: gallery opening hours", state: "working" } },
    working: true,
  };

  it("holds the reply's place under the question with only its status line, then the answer takes it in place", () => {
    const differ = new SnapshotDiffer();
    const first = differ.next(working);
    expect(first.order).toEqual(["ask:1", "answer:1"]);
    const held = first.messages.find((message) => message.id === "answer:1")!;
    expect(held).toMatchObject({ role: "assistant", html: "", answers: "ask:1", status: { text: "Searching the web: gallery opening hours", state: "working" } });
    expect(first.messages.find((message) => message.id === "ask:1")).not.toHaveProperty("status");

    const next = differ.next({ ...working, replyStatus: { "ask:1": { text: "Reading www.gallery.example", state: "working" } } });
    expect(next.messages.map((message) => message.id)).toEqual(["answer:1"]);
    expect(next.messages[0]!.status?.text).toBe("Reading www.gallery.example");

    const answered = differ.next({
      messages: [
        working.messages[0]!,
        { id: "answer:1", role: "assistant", text: "It's open until 8 pm on Friday.", answers: "ask:1", timestamp: at(1), status: { text: "Read www.gallery.example · finished", state: "done" } },
      ],
      working: false,
    });
    expect(answered.order).toEqual(["ask:1", "answer:1"]);
    expect(answered.messages.find((message) => message.id === "answer:1")).toMatchObject({ status: { state: "done", text: "Read www.gallery.example · finished" } });
    expect(answered.messages.find((message) => message.id === "answer:1")!.html).toContain("8 pm");
  });

  it("drops the question's generic waiting line once the reply carries real progress", () => {
    const exchanges = [{ question: working.messages[0]!, waiting: "Reading your message", status: working.replyStatus!["ask:1"]! }];
    expect(messagesForFlyd(exchanges)[0]).not.toHaveProperty("waiting");
    expect(replyStatusFor(exchanges)).toEqual(working.replyStatus);
    const quiet = [{ question: working.messages[0]!, waiting: "Reading your message" }];
    expect(messagesForFlyd(quiet)[0]).toMatchObject({ waiting: "Reading your message" });
    expect(replyStatusFor(quiet)).toEqual({});
  });
});

describe("the reply as it is written", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-reply-draft-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const at = (n: number) => new Date(Date.UTC(2026, 11, 3, 10, n)).toISOString();

  it("is held by the desk while it is written, and gives way to the finished answer", async () => {
    let draft!: (text: string) => void;
    let finish!: (text: string) => void;
    const desk = new FlydDesk({ dir, answer: (_question, _history, _onStep, turn) => {
      draft = turn!.onDraft!;
      return new Promise<string>((resolve) => { finish = resolve; });
    } });
    const sent = desk.ask("what's a quick dinner tonight?");
    const exchange = () => desk.exchanges().find((item) => item.question.id === sent.id)!;
    expect(exchange().draft).toBeUndefined();
    draft("Garlic noodles");
    expect(exchange().draft).toBe("Garlic noodles");
    draft("");
    expect(exchange().draft).toBeUndefined();
    draft("Garlic noodles with a fried egg.");
    finish("Garlic noodles with a fried egg.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(exchange().draft).toBeUndefined();
    expect(exchange().answer?.text).toBe("Garlic noodles with a fried egg.");
  });

  it("takes the reply's place under the question, and the answer replaces it in place", () => {
    const question = { id: "ask:1", role: "user" as const, text: "What's a quick dinner tonight?", timestamp: at(0) };
    const exchanges = [{ question, waiting: "Reading your message", draft: "Garlic noodles" }];
    expect(messagesForFlyd(exchanges)[0]).not.toHaveProperty("waiting");
    expect(replyDraftFor(exchanges)).toEqual({ "ask:1": "Garlic noodles" });

    const differ = new SnapshotDiffer();
    const first = differ.next({ messages: [question], replyDraft: { "ask:1": "Garlic noodles" }, working: true });
    expect(first.order).toEqual(["ask:1", "answer:1"]);
    expect(first.messages.find((message) => message.id === "answer:1")).toMatchObject({ role: "assistant", answers: "ask:1" });
    expect(first.messages.find((message) => message.id === "answer:1")!.html).toContain("Garlic noodles");
    expect(first.messages.find((message) => message.id === "answer:1")).not.toHaveProperty("status");

    const grown = differ.next({ messages: [question], replyDraft: { "ask:1": "Garlic noodles with a fried egg." }, replyStatus: { "ask:1": { text: "Searching memory for dinner", state: "working" } }, working: true });
    expect(grown.messages.map((message) => message.id)).toEqual(["answer:1"]);
    expect(grown.messages[0]!.html).toContain("fried egg");
    expect(grown.messages[0]!.status?.text).toBe("Searching memory for dinner");

    const answered = differ.next({ messages: [question, { id: "answer:1", role: "assistant", text: "Garlic noodles with a fried egg.", answers: "ask:1", timestamp: at(1) }], working: false });
    expect(answered.order).toEqual(["ask:1", "answer:1"]);
  });
});

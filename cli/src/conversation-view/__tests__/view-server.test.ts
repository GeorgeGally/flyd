import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { request } from "node:http";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { threadCatalogue } from "../project-tags.js";
import { ProjectThreads, withProjectThreads } from "../project-threads.js";
import { ClaudeCodeTranscriptSource } from "../claude-code-source.js";
import { FirstmateInbox, type CaptainInbox } from "../firstmate-inbox.js";
import type { ConversationMessage, Exchange } from "../types.js";
import { QuestionGone } from "../types.js";
import { fenceCaptainCode, renderCaptainMarkdown, renderMarkdown } from "../markdown.js";
import { ActivityReader } from "../activity.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { EXECUTIVE_DECISION_VERSION, persistExecutiveDecision } from "../../intelligence/executive/decision-step.js";
import { outcomeReviews, OUTCOME_REVIEW_SOURCE } from "../../intelligence/outcomes/outcome-review.js";
import { readDomainRun, saveDomainRun } from "../../command/store.js";
import { mutateObjective, openObjective, readObjective } from "../../command/cos/objectives.js";
import { artefactAsk } from "../replies.js";
import { ArtefactFeed } from "../artefact.js";
import { ConversationViewServer, replyCards, SnapshotDiffer } from "../server.js";
import { CardNotes } from "../card-notes.js";
import { ComposerPredictions } from "../composer-predictions.js";
import { plainNote } from "../rail.js";
import { ComposerDrafts } from "../drafts.js";
import { evaluatePredicates } from "../../cognition/system-one/jev.js";
import { ReplySummarizer } from "../summaries.js";
import { ArtefactJudge } from "../artefact-judge.js";
import { MAX_CHARS } from "../for-george.js";
import { readTaste, writeTaste } from "../../council/taste.js";
import { KINSTA_RULES, KINSTA_TABLE, STAFF_DECISION, STAFF_LANDED, STAFF_PROGRESS } from "./fixtures/replies.js";
import { assistantText, captain, captainBlocks, toolUse } from "./transcript-fixture.js";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("renderMarkdown", () => {
  it("renders tables, lists, code and links", () => {
    const html = renderMarkdown("## Done\n\n- **one**\n- `two`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[pr](https://github.com/x/y/pull/1)");
    expect(html).toContain("<h2>Done</h2>");
    expect(html).toContain("<strong>one</strong>");
    expect(html).toContain("<code>two</code>");
    expect(html).toContain("<table>");
    expect(html).toContain('<a href="https://github.com/x/y/pull/1" target="_blank" rel="noopener noreferrer">pr</a>');
  });

  it("escapes raw HTML and drops unsafe links and remote images", () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\nsee <img src=x onerror=alert(1)> [x](javascript:alert(1)) ![logo](https://tracker.example/p.png)');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('<span class="pill">logo</span>');
  });

  it("marks pasted screenshots", () => {
    expect(renderMarkdown("[Image #3] squashed")).toContain('<span class="pill">image 3</span>');
  });
});

describe("pasted code in the captain's messages", () => {
  const paste = "change to @media (max-width: 640px) {\n    body .adviser-section .adviser-inner h2 {\n        font-size: 10vw;\n    }\n}";

  it("renders an indented multi-line paste as one preformatted block with its indentation", () => {
    const html = renderCaptainMarkdown(paste);
    expect(html).toBe(
      "<p>change to</p>\n<pre><code>@media (max-width: 640px) {\n    body .adviser-section .adviser-inner h2 {\n        font-size: 10vw;\n    }\n}\n</code></pre>\n",
    );
    expect(html).not.toContain("<br>");
  });

  it("leaves prose, single lines and existing fences alone", () => {
    expect(fenceCaptainCode("make the menu smaller\nand the footer wider")).toBe("make the menu smaller\nand the footer wider");
    expect(fenceCaptainCode("set .x { color: red; }")).toBe("set .x { color: red; }");
    const fenced = "look:\n```\n  a {\n  }\n```";
    expect(fenceCaptainCode(fenced)).toBe(fenced);
  });

  it("keeps code that follows a sentence on its own lines", () => {
    expect(fenceCaptainCode("for mobile:\n.hero {\n  padding: 18px;\n}")).toBe("for mobile:\n```\n.hero {\n  padding: 18px;\n}\n```");
  });
});

describe("SnapshotDiffer", () => {
  it("points an actionable numbered reply at Artefacts and keeps the whole reply behind it", () => {
    const steps = "Captain, update the redirect rules in Kinsta.\n\n1. Delete the existing catch-all rule.\n2. Add ^/(.*)$ → https://capfive.com/$1 as a 301 redirect.\n3. Move the specific redirect rules above the general rule.\n\nOrder matters: specifics stay above.";
    const differ = new SnapshotDiffer();
    const update = differ.next({ messages: [{ id: "answer", role: "assistant", text: steps, answers: "note:redirects" }], working: false });
    expect(update.messages[0]?.summary).toEqual({ html: "<p><strong>Update the redirect rules in Kinsta</strong>: 3 steps, kept in Artefacts.</p>\n", source: "flyd" });
    expect(update.messages[0]?.html).toContain("Order matters: specifics stay above.");
    expect(update.messages[0]?.artifact).toEqual({ title: "Update the redirect rules in Kinsta", steps: [
      "Delete the existing catch-all rule.",
      "Add ^/(.*)$ → https://capfive.com/$1 as a 301 redirect.",
      "Move the specific redirect rules above the general rule.",
    ] });

    const plain = differ.next({ messages: [{ id: "plain", role: "assistant", text: "Yes, the specific rules should stay above the general rule.", answers: "note:redirects" }], working: false });
    expect(plain.messages[0]?.html).toContain("Yes, the specific rules should stay above the general rule.");
    expect(plain.messages[0]?.artifact).toBeUndefined();
  });

  it("sends each message once and again only when its text changes", () => {
    const differ = new SnapshotDiffer();
    const first = differ.next({ messages: [{ id: "a", role: "user", text: "hi" }], working: true });
    expect(first.messages.map((m) => m.id)).toEqual(["a"]);
    const second = differ.next({ messages: [{ id: "a", role: "user", text: "hi" }, { id: "b", role: "assistant", text: "**yo**" }], working: false });
    expect(second.order).toEqual(["a", "b"]);
    expect(second.messages).toEqual([{ id: "b", role: "assistant", html: "<p><strong>yo</strong></p>\n" }]);
    expect(differ.next({ messages: [{ id: "a", role: "user", text: "hi" }], working: false }).messages).toEqual([]);
  });
});

describe("SnapshotDiffer closed pages", () => {
  it("says a closed local review page in words on the artefact and never offers it in the header", () => {
    const text = "Answer to pending decision visuals: Pick a look\nQuestion: board http://127.0.0.1:4387/session/a";
    const live = (url: string) => (url.includes(":4387") ? "down" : "up");
    expect(new SnapshotDiffer(undefined, { live }).next({ messages: [{ id: "a", role: "user", text }], working: false }).page).toBeUndefined();
    expect(new SnapshotDiffer(undefined, { live: () => "up" }).next({ messages: [{ id: "a", role: "user", text }], working: false }).page).toMatchObject({ host: "127.0.0.1:4387", local: true });
  });
});

describe("SnapshotDiffer relays", () => {
  it("drops routine relayed updates, keeps ones with an outcome, and carries the pairing to the page", () => {
    const differ = new SnapshotDiffer();
    const update = differ.next({
      messages: [
        { id: "note:1", role: "user", text: "whats on in bkk tonight?", waiting: "passed to firstmate" },
        { id: "t1", role: "assistant", text: "Sir, standing by.", aside: true },
        { id: "t2", role: "assistant", text: "Sir, the island filter is still paused on your call. A or B?", aside: true },
      ],
      working: false,
    });
    expect(update.order).toEqual(["note:1", "t2"]);
    expect(update.messages.map((m) => [m.id, m.waiting, m.aside])).toEqual([["note:1", "passed to firstmate", undefined], ["t2", undefined, true]]);

    const answered = differ.next({
      messages: [
        { id: "note:1", role: "user", text: "whats on in bkk tonight?" },
        { id: "note-reply:1", role: "assistant", text: "Art bangkok, sir.", answers: "note:1" },
        { id: "t2", role: "assistant", text: "Sir, the island filter is still paused on your call. A or B?", aside: true },
      ],
      working: false,
    });
    expect(answered.order).toEqual(["note:1", "note-reply:1", "t2"]);
    expect(answered.messages.map((m) => [m.id, m.waiting, m.answers])).toEqual([["note:1", undefined, undefined], ["note-reply:1", undefined, "note:1"]]);
  });

  it("keeps a fifteen-line staff progress report from him: no message at all", () => {
    const update = new SnapshotDiffer().next({ messages: [{ id: "t1", role: "assistant", text: STAFF_PROGRESS, aside: true }], working: false });
    expect(update.order).toEqual([]);
    expect(update.messages).toEqual([]);
  });

  it("tells him a landed pull request in one line with its link, the staff's words behind more", () => {
    const [landed] = new SnapshotDiffer().next({ messages: [{ id: "t1", role: "assistant", text: STAFF_LANDED, aside: true }], working: false }).messages;
    expect(landed!.summary).toEqual({ html: renderMarkdown("The island text fix is merged: https://github.com/GeorgeGally/flyd/pull/162"), source: "flyd" });
    expect(landed!.summary!.html.match(/<p>/g)).toHaveLength(1);
    expect(landed!.html).toContain("crewmate");
  });

  it("puts a decision only he can make to him in one line, its options as buttons", () => {
    const [asked] = new SnapshotDiffer().next({ messages: [{ id: "t1", role: "assistant", text: STAFF_DECISION, aside: true }], working: false }).messages;
    expect(asked!.choice).toMatchObject({ options: ["The boardroom photo", "The skyline photo"], replyTo: "t1" });
    expect(asked!.summary!.source).toBe("flyd");
    expect(asked!.summary!.html).not.toContain("<li>");
    expect(asked!.summary!.html.match(/<p>/g)).toHaveLength(1);
  });

  it("shows a question the staff asked twice once, where it was asked last", () => {
    const asked = "Sir, still waiting on you: may I delete the 44,148 test-junk records from Flyd's memory? A backup is taken first.";
    const update = new SnapshotDiffer().next({ messages: [
      { id: "t1", role: "assistant", text: asked, aside: true },
      { id: "t2", role: "assistant", text: `Sir, shipshape. ${asked.replace("Sir, ", "")}`, aside: true },
    ], working: false });
    expect(update.order).toEqual(["t2"]);
    // Asked mid-reply, it is still answerable where it stands.
    expect(update.messages[0]!.choice).toMatchObject({ question: "May I delete the 44,148 test-junk records from Flyd's memory?", options: [], replyTo: "t2" });
    const answered = new SnapshotDiffer().next({ messages: [{ id: "t1", role: "assistant", text: asked, aside: true }, { id: "note:1", role: "user", text: "yes, delete it" }], working: false });
    expect(answered.messages.find((message) => message.id === "t1")!.choice).toBeUndefined();
  });

  it("tells him an answer that carries no artefact as a message, not a card", () => {
    const answer = "Sir, the big dark data band on the vendor admin page is gone. In its place is one slim line above the board: a small Data button, then the counts. Click the button and the full figures open below it, as before.";
    const [, shown] = new SnapshotDiffer().next({ messages: [
      { id: "u1", role: "user", text: "That data column is like so prevalent, and it shouldn't be." },
      { id: "t1", role: "assistant", text: answer, aside: true },
    ], working: false }).messages;
    expect(shown!.card).toBeUndefined();
    expect(shown!.html).toContain("as before");
  });

  it("never makes a plain reply a card for its links, lists or headings: only an artefact it carries does", () => {
    const words = "## Where it stands\n\n- The island fix is merged: https://github.com/GeorgeGally/flyd/pull/170\n- The voice fix is merged too: https://github.com/GeorgeGally/flyd/pull/171\n- Done: the junk is gone.";
    const shown = new SnapshotDiffer().next({ messages: [
      { id: "note:1", role: "user", text: "where are the fixes?" },
      { id: "t1", role: "assistant", text: words, answers: "note:1" },
      { id: "t2", role: "assistant", text: words, aside: true },
      { id: "ask:1", role: "user", text: "and Flyd's own?" },
      { id: "t3", role: "assistant", text: words, answers: "ask:1" },
    ], working: false }).messages.filter((message) => message.role === "assistant");
    expect(shown.map((message) => message.id)).toEqual(["t1", "t2", "t3"]);
    for (const message of shown) expect(message.card, message.id).toBeUndefined();
    // The same words with the picture of the finished work attached are a card: the artefact decides, not the words.
    const [pictured] = new SnapshotDiffer().next({ messages: [
      { id: "t4", role: "assistant", text: words, aside: true, shots: ["/tmp/flyd-shot.png"] },
    ], working: false }).messages;
    expect(pictured!.card).toMatchObject({ kind: "landed", url: "https://github.com/GeorgeGally/flyd/pull/170" });
    expect(pictured!.shots).toHaveLength(1);
  });

  it("tells a relayed question as a message with its own answers (none for a yes-or-no), never a card for its words", () => {
    const asked = "The work is green. Shall I push it?";
    const [shown] = new SnapshotDiffer().next({ messages: [{ id: "t1", role: "assistant", text: asked, aside: true }], working: false }).messages;
    expect(shown!.choice).toMatchObject({ options: [] });
    expect(shown!.card).toBeUndefined();
    const after = new SnapshotDiffer().next({ messages: [{ id: "t1", role: "assistant", text: asked, aside: true }, { id: "note:1", role: "user", text: "no, keep it" }], working: false }).messages.find((message) => message.id === "t1");
    expect(after!.choice).toBeUndefined();
    expect(after!.card).toBeUndefined();
  });

  it("never cards a screenshot the turn only looked at", () => {
    const [shown] = new SnapshotDiffer().next({ messages: [
      { id: "note:1", role: "user", text: "is the menu fixed?" },
      { id: "t1", role: "assistant", text: "Still can't reproduce it, looking at the CSS next.", answers: "note:1", shots: ["/tmp/flyd-shot.png"] },
    ], working: false }).messages.filter((message) => message.role === "assistant");
    expect(shown!.card).toBeUndefined();
    expect(shown!.shots).toHaveLength(1);
  });

  it("cards finished work that also asks him, its question answerable on the card", () => {
    const [shown] = new SnapshotDiffer().next({ messages: [
      { id: "u1", role: "user", text: "make the header calmer" },
      { id: "t1", role: "assistant", text: "The header is calmer now: one line, no shadow. Want me to push it?", shots: ["/tmp/flyd-shot.png"], page: { url: "http://127.0.0.1:4000/", label: "127.0.0.1:4000" } },
    ], working: false }).messages.filter((message) => message.role === "assistant");
    expect(shown!.card).toBeDefined();
    expect(shown!.card!.kind).not.toBe("decision");
    expect(shown!.choice).toMatchObject({ options: [] });
  });

  it("tells a relayed change that also asks him by what was done, its question asked once under the card", () => {
    const [shown] = new SnapshotDiffer().next({ messages: [
      { id: "t1", role: "assistant", text: "Changed the header on the shop page. Shall I push it?", aside: true, page: { url: "http://127.0.0.1:4000/shop", label: "127.0.0.1:4000/shop" } },
    ], working: false }).messages;
    expect(shown!.choice).toMatchObject({ options: [] });
    expect(shown!.card!.line).toContain("header on the shop page");
    expect(shown!.card!.line).not.toContain("push it");
  });

  it("keeps the finished work on a result card when its words only mention what needs him", () => {
    const [shown] = new SnapshotDiffer().next({ messages: [
      { id: "note:1", role: "user", text: "is the deploy fixed?" },
      { id: "t1", role: "assistant", text: "Fixed the bug where the deploy step needs your token twice. Also tidied the footer.", answers: "note:1", page: { url: "http://127.0.0.1:4000/", label: "127.0.0.1:4000" } },
    ], working: false }).messages.filter((message) => message.role === "assistant");
    expect(shown!.card!.line).toContain("needs your token twice");
  });

  it("leaves every question off a result card, wherever it stands and whatever dots it carries", () => {
    for (const text of [
      "Updated the hero on index.html. Ship it to staging.example.com?",
      "Shall I push it? I changed the hero on index.html.",
      "Updated the hero on index.html. Want a darker shade? Shall I push it?",
    ]) {
      const [shown] = new SnapshotDiffer().next({ messages: [
        { id: "t1", role: "assistant", text, aside: true, page: { url: "http://127.0.0.1:4000/", label: "127.0.0.1:4000" } },
      ], working: false }).messages;
      expect(shown!.card!.line, text).toContain("hero on index.html");
      expect(shown!.card!.line, text).not.toContain("?");
    }
  });

  it("never calls a reply that puts nothing to him his call, nor says a short one twice", () => {
    const status = "Work is moving: three jobs are open and none is waiting on you right now.";
    const [, shown] = new SnapshotDiffer().next({ messages: [
      { id: "u1", role: "user", text: "how is it going?" },
      { id: "t1", role: "assistant", text: status, aside: true },
    ], working: false }).messages;
    expect(shown!.card).toBeUndefined();
    expect(shown!.choice).toBeUndefined();
  });

  it("never shows the staff's own words naming how the work runs, even in reply to him: they are told plainly, the original one tap away", () => {
    const said = "The message fix is ready on branch fm/logan-codex-limit-msg. The worker pushed it and the Fact Checker signed off.";
    const [, shown] = new SnapshotDiffer().next({ messages: [
      { id: "u1", role: "user", text: "how is it going?" },
      { id: "t1", role: "assistant", text: said, aside: true },
    ], working: false }).messages;
    expect(shown!.expanded).toBeUndefined();
    expect(shown!.summary!.html).toContain("The message fix is ready");
    expect(`${shown!.summary!.html} ${shown!.card?.line ?? ""} ${shown!.card?.sub ?? ""}`).not.toMatch(/branch|worker|Fact Checker|fm\//);
    expect(shown!.html).toContain("fm/logan-codex-limit-msg");
  });

  it("never drops an answer to his note whose words name how the work runs: a plain line leads, the original one tap away", () => {
    const said = "The message fix went in as PR #253 from fm/logan-codex-limit-msg and the Fact Checker signed off.";
    const [, shown] = new SnapshotDiffer().next({ messages: [
      { id: "note:1", role: "user", text: "is the message fix ready?" },
      { id: "t1", role: "assistant", text: said, answers: "note:1" },
    ], working: false }).messages;
    expect(shown).toBeDefined();
    expect(shown!.summary!.html).toContain("show original");
    expect(shown!.summary!.html).not.toMatch(/PR #253|fm\/|Fact Checker/);
    expect(shown!.html).toContain("fm/logan-codex-limit-msg");
  });

  it("keeps the rules he has to paste one tap away under the line that leads a relayed answer, never opened by default", () => {
    const [, shown] = new SnapshotDiffer().next({ messages: [
      { id: "note:1", role: "user", text: "what are the kinsta rules again" },
      { id: "t1", role: "assistant", text: KINSTA_RULES, answers: "note:1" },
    ], working: false }).messages;
    expect(shown!.card).toBeUndefined();
    expect(shown!.expanded).toBeUndefined();
    expect(shown!.html).toContain("https://capfive.com/$1");
  });

  it("still answers him when he typed into the session himself", () => {
    const update = new SnapshotDiffer().next({ messages: [{ id: "u1", role: "user", text: "how is the island work going?" }, { id: "t1", role: "assistant", text: STAFF_PROGRESS, aside: true }], working: false });
    expect(update.order).toEqual(["u1", "t1"]);
  });

  it("holds Flyd's own long answer to a few lines, a short one shown whole", () => {
    const long = "Christmas is 69 days away. " + "It falls on a Friday this year, so the long weekend runs into Monday and most shops close early on the Thursday. ".repeat(5);
    const update = new SnapshotDiffer().next({ messages: [
      { id: "ask:1", role: "user", text: "how many days until christmas?" },
      { id: "ask-reply:1", role: "assistant", text: long, answers: "ask:1" },
      { id: "ask:2", role: "user", text: "and new year?" },
      { id: "ask-reply:2", role: "assistant", text: "76 days, sir.", answers: "ask:2" },
    ], working: false });
    const [first, second] = update.messages.filter((message) => message.role === "assistant");
    expect(first!.summary!.source).toBe("flyd");
    expect(first!.summary!.html.replace(/<[^>]+>/g, "").trim().length).toBeLessThanOrEqual(MAX_CHARS);
    expect(first!.summary!.html).toContain("Christmas is 69 days away.");
    expect(second!.summary).toBeUndefined();
    expect(second!.html).toContain("76 days, sir.");
  });

  it("tells the page when a question's line says its answer failed", () => {
    const differ = new SnapshotDiffer();
    const asking = differ.next({ messages: [{ id: "ask:1", role: "user", text: "weather?", waiting: "Working on it" }], working: false });
    expect(asking.messages[0]!.waitingFailed).toBeUndefined();
    const failed = differ.next({ messages: [{ id: "ask:1", role: "user", text: "weather?", waiting: "Flyd couldn't answer this: offline", waitingFailed: true }], working: false });
    expect(failed.messages.map((m) => [m.waiting, m.waitingFailed])).toEqual([["Flyd couldn't answer this: offline", true]]);
  });
});

describe("SnapshotDiffer summaries", () => {
  const long = "Captain, the menu bar now sits ten pixels higher on every page, including the member login. " +
    "I checked it in the browser on desktop and mobile, and the change is committed but not pushed yet. ".repeat(2);
  const message = (id: string, text: string) => ({ id, role: "assistant" as const, text });

  function withModel(answer: () => Promise<string>) {
    let landed = 0;
    const cacheFile = join(mkdtempSync(join(tmpdir(), "flyd-view-sum-")), "s.json");
    const summarizer = new ReplySummarizer({ providers: [{ name: "fake", summarize: answer }], cacheFile });
    return { summarizer, landed: () => landed, onSummary: () => (landed += 1) };
  }

  function jev(kind: string, confidence = 0.9): { judge: ArtefactJudge; release: () => void; asked: () => number } {
    let asked = 0;
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const fetchFn = (async () => {
      asked += 1;
      await answered;
      return { ok: true, status: 200, json: async () => ({ model: "jev-1.13.0", answers: { reply_artefact_kind: { type: "choice", choice: kind, confidence, probabilities: { [kind]: confidence } } }, usage: { input_tokens: 10, output_tokens: 1 } }) };
    }) as unknown as typeof fetch;
    return { judge: new ArtefactJudge({ apiKey: "test", fetchFn }), release, asked: () => asked };
  }
  const unclear = "Captain, for the aicanetwork.com redirects:\n\n1. Order: the specific rules stay first.\n2. The general rule ^/(.*)$ → https://capfive.com/$1 goes last as a 301.\n3. Delete the old ^/$ catch-all.";

  it("asks no model summary for a reply the rule makes an artefact", () => {
    let calls = 0;
    const model = withModel(async () => (calls++, "x"));
    const reply = `Captain, the redirect fix.\n\n1. In MyKinsta, delete the ^/$ rule.\n2. Then add ^/(.*)$ → https://capfive.com/$1 as a 301.\n\n${long}`;
    const [rendered] = new SnapshotDiffer(model).next({ messages: [message("r1", reply)], working: false }).messages;
    expect(rendered!.artifact?.steps).toHaveLength(2);
    expect(calls).toBe(0);
  });

  it("lets Flyd's judge decide unclear steps, holding the summary until it has", async () => {
    let calls = 0;
    const model = withModel(async () => (calls++, "x"));
    const { judge, release, asked } = jev("steps");
    const differ = new SnapshotDiffer({ ...model, artefacts: judge });
    const reply = `${unclear}\n\n${long}`;
    const first = differ.next({ messages: [message("r1", reply)], working: false }).messages[0]!;
    expect(first.artifact).toBeUndefined();
    expect(asked()).toBe(1);
    release();
    await vi.waitFor(() => expect(model.landed()).toBe(1));
    const judged = differ.next({ messages: [message("r1", reply)], working: false }).messages[0]!;
    expect(judged.artifact?.title).toBe("For the aicanetwork.com redirects");
    expect(judged.html).toContain("Delete the old ^/$ catch-all.");
    expect(calls).toBe(0);
    expect(asked()).toBe(1);
  });

  it("labels options Flyd's judge keeps as options, never steps", async () => {
    const { judge, release } = jev("options");
    const differ = new SnapshotDiffer({ artefacts: judge });
    const reply = "Two ways to fix it:\n1. Use a wildcard rule — simpler.\n2. Keep separate rules — more control.";
    expect(differ.next({ messages: [message("r1", reply)], working: false }).messages[0]!.artifact).toBeUndefined();
    release();
    await vi.waitFor(() => expect(judge.cached(reply)).toBe("options"));
    const judged = differ.next({ messages: [message("r1", reply)], working: false }).messages[0]!;
    expect(judged.summary).toEqual({ html: "<p><strong>Two ways to fix it</strong>: 2 options, kept in Artefacts.</p>\n", source: "flyd" });
  });

  it("labels steps that mention a choice as steps when Flyd's judge says they are", async () => {
    for (const [reply, title] of [
      ["Captain, fix the redirects.\n1. In MyKinsta, delete the ^/$ rule.\n2. Add ^/(.*)$ → https://capfive.com/$1 as a 301 or 302.", "Fix the redirects"],
      ["1. Open Settings → Options.\n2. Click Save.", "Steps to follow"],
    ] as const) {
      const { judge, release } = jev("steps");
      const differ = new SnapshotDiffer({ artefacts: judge });
      differ.next({ messages: [message("r1", reply)], working: false });
      release();
      await vi.waitFor(() => expect(judge.cached(reply)).toBe("steps"));
      const judged = differ.next({ messages: [message("r1", reply)], working: false }).messages[0]!;
      expect(judged.summary).toEqual({ html: `<p><strong>${title}</strong>: 2 steps, kept in Artefacts.</p>\n`, source: "flyd" });
    }
  });

  it("keeps an answer's full list in the column while the answer carries only its summary", () => {
    const numbered = "Where the ten parts stand.\n\n" + Array.from({ length: 10 }, (_, index) => `${index + 1}. Part ${index + 1} is moving.`).join("\n");
    const bullets = "Status:\n" + Array.from({ length: 6 }, (_, index) => `- Part ${index + 1}\n  - detail`).join("\n");
    const summary = "» Where the ten parts stand.\n\nThe full breakdown is in Artefacts.";
    expect(replyCards([
      { id: "a1", role: "assistant", text: summary, artefact: numbered },
      { id: "a2", role: "assistant", text: summary, artefact: bullets },
      { id: "a3", role: "assistant", text: summary, artefact: "| Part | State |\n|---|---|\n| One | done |\n| Two | blocked |\n| Three | open |" },
    ])).toEqual([
      { id: "reply:a3", title: "Full breakdown", steps: ["One · done", "Two · blocked", "Three · open"] },
      { id: "reply:a2", title: "Full breakdown", steps: ["Part 1", "Part 2", "Part 3", "Part 4", "Part 5", "Part 6"] },
      { id: "reply:a1", title: "Where the ten parts stand", steps: Array.from({ length: 10 }, (_, index) => `Part ${index + 1} is moving.`) },
    ]);
  });

  it("keeps every item of an oversized list on its card, bulleted, numbered and nested", () => {
    const groups = Array.from({ length: 4 }, (_, group) => [`- Group ${group + 1}`, ...Array.from({ length: 6 }, (_, index) => `  • Site ${group + 1}.${index + 1}`)].join("\n"));
    const artefact = `${groups.join("\n")}\n\n1. Renew\n2. Audit`;
    const [card] = replyCards([{ id: "a1", role: "assistant", text: "All 30 items are in Artefacts.", artefact }]);
    expect(card!.steps).toHaveLength(30);
    expect(card!.steps).toEqual(expect.arrayContaining(["Group 4", "Site 4.6", "Renew", "Audit"]));
  });

  it("folds an oversized reply whole under its summary, even after newer artefacts take the column", () => {
    const full = "## Sites\n" + Array.from({ length: 25 }, (_, index) => `- Site ${index + 1}\n  renews in May`).join("\n") + "\n\nWhich first?";
    const summary = "All 25 items are in Artefacts. Which first?";
    const answer = (id: string, artefact: string, text: string) => ({ id: `answer:${id}`, role: "assistant" as const, answers: `ask:${id}`, text, artefact });
    const newer = ["b", "c", "d"].map((id) => answer(id, "- One\n- Two", "- One\n- Two"));
    const [first] = new SnapshotDiffer().next({ messages: [answer("a", full, summary), ...newer], working: false }).messages;
    expect(first!.summary?.html).toContain(summary);
    expect(first!.html).toContain("Sites</h2>");
    expect(first!.html).toContain("Site 25");
    expect(first!.html).toContain("renews in May");
    expect(first!.html).toContain("Which first?");
    expect(first!.expanded).toBeUndefined();
  });

  it("shows an answer to his question whole in the chat, even one Artefacts keeps, and an older pointer with its list", () => {
    const versions = Array.from({ length: 10 }, (_, index) => `${index + 1}. Version ${index + 1}: the last station plays on.`).join("\n");
    const [whole, pointed, repeated] = new SnapshotDiffer().next({ messages: [
      { id: "ask:1", role: "user", text: "give me 10 versions" },
      { id: "answer:1", role: "assistant", text: `» Ten versions, lore first.\n\n${versions}`, answers: "ask:1", artefact: versions },
      { id: "ask:2", role: "user", text: "and again" },
      { id: "answer:2", role: "assistant", text: "» Ten more.\n\nThe full breakdown is in Artefacts.", answers: "ask:2", artefact: versions },
      { id: "ask:3", role: "user", text: "once more" },
      { id: "answer:3", role: "assistant", text: "» Keep the first line.\n\nThe full breakdown is in Artefacts.", answers: "ask:3", artefact: `Keep the first line. It carries the lore.\n\n${versions}` },
    ], working: false }).messages.filter((rendered) => rendered.role === "assistant");
    for (const rendered of [whole!, pointed!, repeated!]) {
      expect(rendered.summary).toBeUndefined();
      expect(rendered.card).toBeUndefined();
      expect(rendered.html).toContain("Version 10: the last station plays on.");
      expect(rendered.html).not.toContain("Artefacts");
      expect(rendered.html).not.toContain("»");
    }
    expect(whole!.html).toContain("Ten versions, lore first.");
    expect(pointed!.html).toContain("Ten more.");
    expect(repeated!.html.match(/Keep the first line\./g)).toHaveLength(1);
  });

  it("puts options in the column as a choice that answers the reply, and steps as a list", async () => {
    const { judge, release } = jev("options");
    const options = "Two ways to fix it:\n1. Use a wildcard rule — simpler.\n2. Keep separate rules — more control.";
    const steps = "Captain, fix the redirects.\n\n1. Delete the ^/$ rule.\n2. Add ^/(.*)$ as a 301.";
    const messages = [
      { id: "r1", role: "assistant" as const, text: options, answers: "note:1" },
      { id: "r2", role: "assistant" as const, text: steps },
    ];
    void judge.request(options);
    release();
    await vi.waitFor(() => expect(judge.cached(options)).toBe("options"));
    expect(replyCards(messages, judge)).toEqual([
      { id: "reply:r2", title: "Fix the redirects", steps: ["Delete the ^/$ rule.", "Add ^/(.*)$ as a 301."] },
      { id: "reply:r1", title: "Two ways to fix it", choice: { question: "Two ways to fix it", options: ["Use a wildcard rule", "Keep separate rules"], replyTo: "note:1" } },
    ]);
    // Answered, by a tap or in his own words, the options are only listed: one tap never answers twice.
    const listed = { id: "reply:r1", title: "Two ways to fix it", choice: { question: "Two ways to fix it", options: ["Use a wildcard rule", "Keep separate rules"] } };
    expect(replyCards([messages[0]!, { id: "u1", role: "user", text: "Use a wildcard rule", replyTo: "note:1" }], judge)).toEqual([listed]);
    expect(replyCards([messages[0]!, { id: "note:2", role: "user", text: "use a wildcard rule, please" }], judge)).toEqual([listed]);
    expect(replyCards([messages[0]!, { id: "note:2", role: "user", text: "also, the footer is off" }], judge)[0]!.choice!.replyTo).toBe("note:1");
    // A reply that closes on its own question is answered in the window's card, never a second one here.
    const asks = `${options}\n\nWhich do you want?`;
    const asked = jev("options");
    void asked.judge.request(asks);
    asked.release();
    await vi.waitFor(() => expect(asked.judge.cached(asks)).toBe("options"));
    expect(replyCards([{ id: "r1", role: "assistant", text: asks, answers: "note:1" }], asked.judge)[0]!.choice!.replyTo).toBeUndefined();
  });

  it("lists an options reply that answers nothing of his, so no tap posts a reply that cannot be routed", async () => {
    const { judge, release } = jev("options");
    const reply = "Two ways to fix it:\n1. Use a wildcard rule — simpler.\n2. Keep separate rules — more control.";
    void judge.request(reply);
    release();
    await vi.waitFor(() => expect(judge.cached(reply)).toBe("options"));
    expect(replyCards([{ id: "r1", role: "assistant", text: reply }], judge)).toEqual([
      { id: "reply:r1", title: "Two ways to fix it", choice: { question: "Two ways to fix it", options: ["Use a wildcard rule", "Keep separate rules"] } },
    ]);
  });

  it("keeps items as text when Flyd's judge is unsure of their kind", async () => {
    const { judge, release } = jev("options", 0.4);
    const differ = new SnapshotDiffer({ artefacts: judge });
    const reply = "Two ways to fix it:\n1. Use a wildcard rule — simpler.\n2. Keep separate rules — more control.";
    differ.next({ messages: [message("r1", reply)], working: false });
    release();
    await vi.waitFor(() => expect(judge.cached(reply)).toBe("text"));
    const [rendered] = new SnapshotDiffer({ artefacts: judge }).next({ messages: [message("r1", reply)], working: false }).messages;
    expect(rendered!.artifact).toBeUndefined();
    expect(rendered!.html).toContain("Use a wildcard rule");
  });

  it("keeps the reply's own » summary lines out of an artefact's title and body", () => {
    const reply = "» Fixed the redirects plan.\n\nCaptain, finish the redirects.\n\n1. Delete the ^/$ rule.\n2. Add ^/(.*)$ as a 301.";
    const [rendered] = new SnapshotDiffer().next({ messages: [message("r1", reply)], working: false }).messages;
    expect(rendered!.artifact?.title).toBe("Finish the redirects");
    expect(rendered!.html).not.toContain("Fixed the redirects plan");
  });

  it("re-renders while the judge is out without asking it again", async () => {
    const { judge, release, asked } = jev("steps");
    let renders = 0;
    const reply = `${unclear}\n\n${long}`;
    const snapshot = { messages: [message("r1", reply)], working: false };
    // The stream re-renders on every landed answer, as ConversationViewServer does.
    const differ: SnapshotDiffer = new SnapshotDiffer({ artefacts: judge, onSummary: () => { renders += 1; if (renders < 50) differ.next(snapshot); } });
    differ.next(snapshot);
    differ.next(snapshot);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(renders).toBe(0);
    expect(asked()).toBe(1);
    release();
    await vi.waitFor(() => expect(renders).toBe(1));
    expect(differ.next(snapshot).messages).toEqual([]);
  });

  it("keeps unclear steps as text when Flyd's judge says so", async () => {
    let calls = 0;
    const model = withModel(async () => (calls++, "Redirects explained."));
    const { judge, release } = jev("text");
    const differ = new SnapshotDiffer({ ...model, artefacts: judge });
    const reply = `${unclear}\n\n${long}`;
    differ.next({ messages: [message("r1", reply)], working: false });
    release();
    await vi.waitFor(() => expect(model.landed()).toBeGreaterThanOrEqual(1));
    const judged = differ.next({ messages: [message("r1", reply)], working: false }).messages[0]!;
    expect(judged.artifact).toBeUndefined();
    await vi.waitFor(() => expect(calls).toBe(1));
  });

  it("leads with the reply's own » summary and keeps the rest as the reply, without calling a model", () => {
    let calls = 0;
    const model = withModel(async () => (calls++, "x"));
    const differ = new SnapshotDiffer(model);
    const [rendered] = differ.next({ messages: [message("r1", `» Menu bar fixed.\n» Pushed.\n\n${long}`)], working: false }).messages;
    expect(rendered!.summary).toEqual({ html: "<p>Menu bar fixed. Pushed.</p>\n", source: "author" });
    expect(rendered!.html).not.toContain("Menu bar fixed");
    expect(calls).toBe(0);
  });

  it("shows a local digest while a model summary is on its way, then pushes the model's", async () => {
    let resolve!: (summary: string) => void;
    const model = withModel(() => new Promise((r) => (resolve = r)));
    const differ = new SnapshotDiffer(model);
    const snapshot = { messages: [message("short", "Done."), message("r1", long)], working: false };
    const first = differ.next(snapshot).messages;
    expect(first[0]!.summary).toBeUndefined();
    expect(first[1]!.summary).toMatchObject({ source: "digest", pending: true });
    expect(first[1]!.summary!.html).toContain("The menu bar now sits ten pixels higher");

    await new Promise((r) => setTimeout(r, 0));
    resolve("The menu bar is a little higher and saved, not yet published.");
    await new Promise((r) => setTimeout(r, 0));
    expect(model.landed()).toBe(1);
    const second = differ.next(snapshot).messages;
    expect(second.map((m) => m.id)).toEqual(["r1"]);
    expect(second[0]!.summary).toEqual({ html: "<p>The menu bar is a little higher and saved, not yet published.</p>\n", source: "model" });
  });

  it("leads a long reply with a few short lines of it, the rest behind more, when no model summary is coming", () => {
    const [rendered] = new SnapshotDiffer().next({ messages: [message("r1", long)], working: false }).messages;
    expect(rendered!.summary).toMatchObject({ source: "brief" });
    expect(rendered!.summary!.pending).toBeUndefined();
    expect(rendered!.summary!.html).toContain("The menu bar now sits ten pixels higher on every page, including the member login");
    expect(rendered!.summary!.html).toContain("the change is committed but not pushed yet");
  });

  it("never folds a reply that hands the captain something to act on behind its summary", () => {
    // The captain asked "what rules bro": the folded view showed "Kinsta won't
    // accept #." while the four rules he had to paste sat behind "more".
    const differ = new SnapshotDiffer();
    const [rendered, table] = differ.next({ messages: [message("r1", KINSTA_RULES), message("r3", KINSTA_TABLE)], working: false }).messages;
    // A few lines lead; the rules he has to paste show open under them, never folded behind "as written".
    expect(rendered).toMatchObject({ summary: { source: "brief" }, expanded: true });
    expect(rendered!.html).toContain("Set each to 301 and All domains");
    expect(rendered!.html).toContain("^/members-and-firms/?$");
    // The table too: its lines lead, the table shows open under them.
    expect(table).toMatchObject({ summary: { source: "brief" }, expanded: true });
    expect(table!.summary!.html).toContain("Add these in the dialog you showed");
    expect(table!.summary!.html).not.toBe(table!.html);
    expect(table!.html).toContain("https://capfive.com/professionals/");
    const [authored] = new SnapshotDiffer().next({ messages: [message("r2", `» Four rules for Kinsta.\n\n${KINSTA_RULES}`)], working: false }).messages;
    expect(authored).toMatchObject({ summary: { source: "author" }, expanded: true });
    expect(authored!.html).toContain("https://capfive.com/$1");
  });

  it("mutes routine chatter, and a reply the model finds routine shrinks to one line", async () => {
    const differ = new SnapshotDiffer(withModel(async () => "**ROUTINE.**"));
    const [shipshape] = differ.next({ messages: [message("r1", "Captain, shipshape.")], working: false }).messages;
    expect(shipshape).toMatchObject({ routine: true });
    const snapshot = { messages: [message("r2", long)], working: false };
    differ.next(snapshot);
    await new Promise((r) => setTimeout(r, 0));
    const [routine] = differ.next(snapshot).messages;
    expect(routine).toMatchObject({ routine: true, summary: { source: "model" } });
    expect(routine!.summary!.html).not.toContain("ROUTINE");
  });

  it("passes what the assistant is doing while it works, and nothing once it stops", () => {
    const differ = new SnapshotDiffer();
    expect(differ.next({ messages: [], working: true, activity: "Checking the About page on iPhone SE" }).activity).toBe("Checking the About page on iPhone SE");
    expect(differ.next({ messages: [], working: false, activity: "stale" }).activity).toBeUndefined();
  });

  it("only asks the model about the newest twenty replies, two at a time", async () => {
    let calls = 0;
    const model = withModel(() => (calls++, new Promise(() => {})));
    const messages = Array.from({ length: 25 }, (_unused, i) => message(`r${i}`, `${i} ${long}`));
    const rendered = new SnapshotDiffer(model).next({ messages, working: false }).messages;
    expect(rendered.map((m) => m.summary?.pending === true)).toEqual([...Array(5).fill(false), ...Array(20).fill(true)]);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(2);
  });

  it("keeps a staff update's own lead and a pending digest as they are, only said without the machinery", () => {
    const body = `the worker added tests for it. ${long}`;
    const asked = { id: "u1", role: "user" as const, text: "how is the menu going?" };
    const [, authored] = new SnapshotDiffer().next({ messages: [asked, { ...message("a1", `» Still on the menu bar, about halfway.\n\n${body}`), aside: true }], working: false }).messages;
    expect(authored!.summary).toMatchObject({ source: "author" });
    expect(authored!.summary!.html).toBe("<p>Still on the menu bar, about halfway.</p>\n");
    const model = withModel(() => new Promise(() => {}));
    const [, pending] = new SnapshotDiffer(model).next({ messages: [asked, { ...message("p1", `Still on the menu, the worker pushed a first pass. ${long}`), aside: true }], working: false }).messages;
    expect(pending!.summary).toMatchObject({ source: "digest", pending: true });
    expect(pending!.summary!.html).not.toMatch(/worker/i);
  });

  it("with always on, also asks the model about replies that carry their own summary, to compare", async () => {
    const model = withModel(async () => "Grok's take.");
    const differ = new SnapshotDiffer({ ...model, always: true });
    const snapshot = { messages: [message("r1", `» Menu bar fixed.\n\n${long}`)], working: false };
    expect(differ.next(snapshot).messages[0]!.compare).toEqual({ html: "", pending: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(differ.next(snapshot).messages[0]).toMatchObject({
      summary: { source: "author" },
      compare: { html: "<p>Grok&#39;s take.</p>\n" },
    });
  });
});

describe("ConversationViewServer", () => {
  let server: ConversationViewServer | null = null;
  let dir: string | null = null;
  let viewToken: string | undefined;

  afterEach(async () => {
    await server?.close();
    vi.unstubAllEnvs();
    if (dir) rmSync(dir, { recursive: true, force: true });
    server = null;
    dir = null;
    viewToken = undefined;
  });

  function get(port: number, path: string, host = `127.0.0.1:${port}`, authenticated = true, stopWhen = "event: update"): Promise<{ status: number; body: string; type?: string }> {
    return new Promise((resolve, reject) => {
      const streamPath = path.startsWith("/api/stream") && authenticated && viewToken
        ? `${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(viewToken)}`
        : path;
      const req = request({ host: "127.0.0.1", port, path: streamPath, headers: { host } }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          body += chunk;
          // The stream never ends; one update event is enough.
          if (path.startsWith("/api/stream") && body.includes(stopWhen)) {
            req.destroy();
            resolve({ status: res.statusCode ?? 0, body });
          }
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body, type: res.headers["content-type"] }));
      });
      req.on("error", reject);
      req.end();
    });
  }

  function post(port: number, body: string, headers: Record<string, string>, path = "/api/send"): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, method: "POST", headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
      });
      req.on("error", reject);
      req.end(body);
    });
  }

  /** In-memory stand-in for firstmate's inbox. */
  class MemoryInbox implements CaptainInbox {
    readonly sent: ConversationMessage[] = [];
    readonly uploads: unknown[] = [];
    readonly documents: unknown[] = [];
    async send(text: string, images: unknown[] = [], _command?: string, files: unknown[] = []) {
      this.uploads.push(...images);
      this.documents.push(...files);
      const message = { id: `note:${this.sent.length + 1}`, role: "user" as const, text, timestamp: new Date().toISOString() };
      this.sent.push(message);
      return { id: message.id, timestamp: message.timestamp! };
    }
    notes() {
      return this.sent.map((question) => ({ question, waiting: "passed to firstmate" }));
    }
    image() {
      return null;
    }
  }

  async function start(inbox?: CaptainInbox, lines = [captain("hello"), assistantText("Hi, **Captain**.")], predictions?: ComposerPredictions, drafts?: ComposerDrafts): Promise<number> {
    dir ??= mkdtempSync(join(tmpdir(), "flyd-view-server-"));
    writeFileSync(join(dir, "s1.jsonl"), lines.join("\n") + "\n");
    server = new ConversationViewServer(new ClaudeCodeTranscriptSource({ projectDir: dir, assistantLabel: "firstmate", ...(inbox ? { inbox } : {}) }), undefined, undefined, undefined, undefined, undefined, predictions, drafts ?? new ComposerDrafts({ root: join(dir, "drafts") }));
    const port = await server.listen(0);
    await get(port, "/");
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    return port;
  }

  const tokenOf = (page: string): string => /data-send-token="([0-9a-f]+)"/.exec(page)?.[1] ?? "";

  it("never serves a design artifact without an authenticated, authorized canonical run", async () => {
    const port = await start();
    const path = "/api/design-artifact?session=conversation&runId=unknown-run&artifactId=unknown";
    const download = (withToken: boolean): Promise<{ status: number; type?: string }> =>
      new Promise((resolve, reject) => {
        const req = request({
          host: "127.0.0.1", port, path,
          headers: { host: `127.0.0.1:${port}`,
            ...(withToken ? { "x-flyd-view-token": viewToken! } : {}) },
        }, (res) => {
          res.resume();
          res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"] }));
        });
        req.on("error", reject);
        req.end();
      });
    expect((await download(false)).status).toBe(403);
    expect((await download(true)).status).toBe(404);
    expect((await get(port, "/api/design-artifact?session=conversation&runId=../../etc/passwd&artifactId=x")).status).toBe(403);
  });

  it("routes native design POST before the GET-only guard and refuses foreign writers", async () => {
    const port = await start(new MemoryInbox());
    const body = JSON.stringify({
      session: "conversation", objectiveId: "obj-not-present",
      reportId: "report-one", runId: "lab-not-present", briefRevision: 0,
      manifestDigest: "a".repeat(64), labRound: 1,
      submissionId: "note-unique-1234", kind: "revise", version: 1,
      notes: [{ version: 1, device: "desktop", x: 25, y: 30, text: "More breathing room" }],
    });
    const path = "/api/design-feedback";
    const headers = { "content-type": "application/json" };
    expect((await post(port, body, headers, path)).status).toBe(403);
    expect((await post(port, body, { ...headers,
      "x-flyd-view-token": viewToken!, origin: "http://not-local.example" }, path)).status).toBe(403);
    // Authentication passes and the original Objective session lookup
    // rejects this ungrounded candidate (not an unreachable 405 route).
    expect((await post(port, body, { ...headers,
      "x-flyd-view-token": viewToken! }, path)).status).toBe(409);
    vi.stubEnv("FLYD_EXPERIENCE_REVIEW", "0");
    expect((await post(port, body, { ...headers,
      "x-flyd-view-token": viewToken! }, path)).status).toBe(404);
  });

  it("offers no real visual comparison without an authenticated, current Objective", async () => {
    const port = await start();
    const path = "/api/design-review?session=conversation&objectiveId=obj-not-present";
    // Native review is enabled by default, but inaccessible without a token.
    expect((await get(port, path)).status).toBe(403);
    const withToken = () => new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path,
        headers: { host: `127.0.0.1:${port}`, "x-flyd-view-token": viewToken! } }, res => {
        let body = ""; res.setEncoding("utf8"); res.on("data", chunk => { body += chunk; });
        res.on("end", () => resolve({status: res.statusCode ?? 0, body}));
      }); req.on("error", reject); req.end();
    });
    const response = await withToken();
    expect(response.status).toBe(404);
    expect(response.body).not.toContain("manifest");
  });

  it("requires the local view token for source-derived decision-loop diagnostics", async () => {
    const port = await start();
    expect((await get(port, "/api/decision-loop-audit")).status).toBe(403);
    const authorized = await get(port, "/api/decision-loop-audit?token=" + encodeURIComponent(viewToken!));
    expect(authorized.status).toBe(200);
    const payload = JSON.parse(authorized.body);
    expect(payload).toMatchObject({
      schema: "flyd.decision-loop-audit.v1", userRead: "unknown",
      providerEffectDelivered: "not_inferred", deviceRendered: "unmeasured",
    });
    expect(authorized.body).not.toContain("sourceRef");
    expect(authorized.body).not.toContain("flydNotes");
  });

  it("serves one screen at the plain address, with no second view to opt into, and Pele from this server", async () => {
    const port = await start();
    const page = await get(port, "/");
    const pele = await get(port, "/vendor/pele/core.js");
    expect(page.status).toBe(200);
    expect(page.body).toContain('id="org-diagram"');
    expect(page.body).toContain('id="composer"');
    expect(page.body).not.toMatch(/bare/i);
    expect(page.body).not.toContain("Original view");
    expect((await get(port, "/bare")).status).toBe(404);
    const more = await get(port, "/more");
    expect(more.status).toBe(200);
    expect(more.body).toContain('id="week-page"');
    expect(more.body).toContain('id="machines"');
    expect(more.body).not.toMatch(/\bBare\b/);
    expect((await get(port, "/bare/pele/core.js")).status).toBe(404);
    expect(pele.status).toBe(200);
    expect(pele.type).toBe("text/javascript; charset=utf-8");
    expect((await get(port, "/vendor/pele/../../package.json")).status).toBe(404);
  });

  it("streams a redacted organisation projection from canonical COS records on the existing authenticated stream", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-organisation-stream-"));
    const previous = process.env.FLYD_COMMAND_DIR;
    vi.stubEnv("FLYD_COMMAND_DIR", join(dir, "command"));
    const objective = openObjective({ words: "private user request", flydNotes: "private staff note", origin: { surface: "chat" } });
    mutateObjective(objective.id, (current) => current && ({
      ...current,
      status: "working",
      briefRevision: 1,
      plan: [{ key: "r1", team: "coding", outcome: "Build the feature", doneWhen: [], state: "dispatched", attempt: 1, ref: "domain-org", validFor: 1 }],
    }));
    saveDomainRun({
      id: "domain-org",
      request: { id: "domain-org", domain: "coding", originalMessage: "private raw brief", intendedOutcome: "Build the feature", doneWhen: [], createdAt: new Date().toISOString(), source: "chat", objectiveId: objective.id },
      owner: "FirstMate",
      status: "working",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      transport: { kind: "firstmate", requestId: "domain-org" },
    });
    try {
      const port = await start();
      const response = await get(port, "/api/stream", `127.0.0.1:${port}`, true, "event: organisation");
      const data = response.body.split("event: organisation\ndata: ")[1]?.split("\n")[0];
      expect(response.status).toBe(200);
      expect(data).toBeTruthy();
      expect(JSON.parse(data!)).toMatchObject({
        nodes: expect.arrayContaining([expect.objectContaining({ label: "Build the feature", state: "working" })]),
      });
      expect(response.body).not.toContain("private user request");
      expect(response.body).not.toContain("private staff note");
      expect(response.body).not.toContain("private raw brief");
      expect((await get(port, "/api/stream", `127.0.0.1:${port}`, false)).status).toBe(403);
    } finally {
      if (previous === undefined) delete process.env.FLYD_COMMAND_DIR; else process.env.FLYD_COMMAND_DIR = previous;
    }
  });

  it("keeps erased chat words off the Switchboard and team picture, orphan runs included", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-erased-board-"));
    vi.stubEnv("FLYD_COMMAND_DIR", join(dir, "command"));
    vi.stubEnv("FLYD_DIR", dir);
    const at = new Date().toISOString();
    const save = (id: string, outcome: string, objectiveId?: string, source: "chat" | "system" = "chat", createdAt = at) => saveDomainRun({
      id,
      request: { id, domain: "coding", originalMessage: outcome, intendedOutcome: outcome, doneWhen: [], createdAt, source, ...(objectiveId ? { objectiveId } : {}) },
      owner: "FirstMate",
      status: "working",
      createdAt,
      updatedAt: createdAt,
      transport: { kind: "firstmate", requestId: id },
    });
    const erased = openObjective({ words: "Repaint the zebra shed", flydNotes: "", origin: { surface: "chat" } });
    mutateObjective(erased.id, (current) => current && ({
      ...current,
      status: "working",
      briefRevision: 1,
      runs: ["planned", "unbound"],
      plan: [{ key: "r1", team: "coding", outcome: "Repaint the zebra planned", doneWhen: [], state: "dispatched", attempt: 1, ref: "planned", validFor: 1 }],
    }));
    save("planned", "Repaint the zebra planned", erased.id);
    save("extra", "Repaint the zebra extra", erased.id);
    save("unbound", "Repaint the zebra unbound");
    save("lost", "Repaint the zebra lost", "obj-gone");
    save("direct", "Repaint the zebra direct");
    save("housekeeping", "Dust the shelves", undefined, "system");
    const store = new IntelligenceEventStore();
    store.eraseSource("chat.cognition");
    store.close();
    save("later", "Water the ferns", undefined, "chat", new Date(Date.now() + 1000).toISOString());

    const port = await start();
    const read = async () => {
      const board = await get(port, `/api/switchboard?token=${viewToken}`);
      const stream = await get(port, "/api/stream", `127.0.0.1:${port}`, true, "event: organisation");
      return { board: board.body, graph: stream.body.split("event: organisation\ndata: ")[1]?.split("\n")[0] ?? "" };
    };
    const after = await read();
    expect(after.board).not.toMatch(/zebra/i);
    expect(after.graph).not.toMatch(/zebra/i);
    expect(after.graph).toContain("Water the ferns");

    // No event store to check against: no Objective-owned or chat-derived work is shown at all.
    rmSync(join(dir, "intelligence.sqlite"), { force: true });
    mkdirSync(join(dir, "intelligence.sqlite"));
    const blind = await read();
    expect(blind.board).not.toMatch(/zebra/i);
    expect(blind.graph).not.toMatch(/zebra/i);
    expect(blind.graph).not.toContain("Water the ferns");
    expect(blind.graph).toContain("Dust the shelves");
  });

  it("delivers an organisation change that lands inside the throttle window without waiting for the heartbeat", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-organisation-trailing-"));
    vi.stubEnv("FLYD_COMMAND_DIR", join(dir, "command"));
    const objective = openObjective({ words: "x", flydNotes: "y", origin: { surface: "chat" } });
    const setPlan = (state: "dispatched" | "failed", outcome: string) => mutateObjective(objective.id, (current) => current && ({
      ...current,
      status: "working",
      briefRevision: 1,
      plan: [{ key: "r1", team: "coding", outcome, doneWhen: [], state, attempt: 1, ref: "domain-t", validFor: 1 }],
    }));
    setPlan("dispatched", "First outcome");
    const port = await start();
    const events: string[] = [];
    await new Promise<void>((resolveDone, reject) => {
      const timer = setTimeout(() => { req.destroy(); reject(new Error("no second organisation event within 4s")); }, 4000);
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(viewToken!)}` }, (res) => {
        res.setEncoding("utf8");
        let buffer = "";
        let changed = false;
        res.on("data", (chunk: string) => {
          buffer += chunk;
          for (const frame of buffer.split("\n\n").slice(0, -1)) {
            if (!frame.startsWith("event: organisation")) continue;
            events.push(frame);
            if (events.length === 1 && !changed) {
              changed = true;
              // Inside the 1s window: change canonical state, then a conversation update that the throttle swallows.
              setPlan("failed", "Second outcome");
              appendFileSync(join(dir!, "s1.jsonl"), assistantText("more") + "\n");
            }
            if (events.length === 2) { clearTimeout(timer); req.destroy(); resolveDone(); }
          }
          buffer = buffer.slice(buffer.lastIndexOf("\n\n") + 2);
        });
      });
      req.on("error", () => undefined);
      req.end();
    });
    expect(events[0]).toContain("First outcome");
    expect(events[1]).toContain("Second outcome");
  });

  it("delivers a domain answer to the selected run when several need a decision", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-domain-answer-"));
    const previous = process.env.FLYD_COMMAND_DIR;
    process.env.FLYD_COMMAND_DIR = join(dir, "command");
    try {
      const run = (id: string) => ({ id, request: { id, domain: "knowledge" as const, originalMessage: "Research", intendedOutcome: "Research", doneWhen: [], createdAt: "2026-10-09T00:00:00Z", source: "chat" as const }, owner: "Librarian", status: "needs_decision" as const, createdAt: "2026-10-09T00:00:00Z", updatedAt: "2026-10-09T00:00:00Z", transport: { kind: "native" as const, requestId: id } });
      saveDomainRun(run("one"));
      saveDomainRun(run("two"));
      const port = await start(new MemoryInbox());
      const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
      const response = await post(port, JSON.stringify({ domainRun: "two", questionText: "Research", text: "yes" }), headers);
      expect(response.status).toBe(200);
      expect(readDomainRun("one")?.messages).toBeUndefined();
      const delivered = readDomainRun("two")?.messages;
      expect(delivered).toEqual([expect.objectContaining({ kind: "decision", body: "yes", deliveredAt: expect.any(String) })]);
      expect(JSON.parse(response.body)).toMatchObject({ id: delivered![0]!.id });
    } finally {
      if (previous === undefined) delete process.env.FLYD_COMMAND_DIR; else process.env.FLYD_COMMAND_DIR = previous;
    }
  });

  describe("a question that went stale before he sent", () => {
    const home = (decisions: string) => {
      dir = mkdtempSync(join(tmpdir(), "flyd-stale-answer-"));
      mkdirSync(join(dir, "bin"));
      mkdirSync(join(dir, "data"));
      writeFileSync(join(dir, "data", "backlog.md"), decisions);
      writeFileSync(join(dir, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncat "$FM_HOME/snapshot.json" 2>/dev/null || printf '%s' '{"decisions_open":[{"id":"visuals","summary":"Pick a look"}]}'\n`, { mode: 0o755 });
      writeFileSync(join(dir, "bin", "fm-inbox.sh"), '#!/bin/sh\n[ "$1" = "note" ] || exit 2\nmkdir -p "$FM_HOME/state/inbox"\ncat > "$FM_HOME/state/inbox/decision-note"\necho \'{"id":"decision-note","saved":true}\'\n', { mode: 0o755 });
      return dir;
    };
    const today = new Date().toISOString().slice(0, 10);
    const open = `- [ ] visuals - Pick a Christmas look (repo: good_neighbours) (since ${today}) (hold: Choose Evergreen or a mix)\n`;
    const note = () => readFileSync(join(dir!, "state", "inbox", "decision-note"), "utf8");
    const serve = async (feed: ArtefactFeed) => {
      await feed.refresh();
      const source = new ClaudeCodeTranscriptSource({ projectDir: dir!, inbox: new FirstmateInbox({ home: dir! }) });
      server = new ConversationViewServer(source, undefined, undefined, undefined, feed);
      const port = await server.listen(0);
      viewToken = JSON.parse((await get(port, "/api/token")).body).token;
      return { port, source, headers: { "content-type": "application/json", "x-flyd-view-token": viewToken! } };
    };
    const feedOf = (root: string) => new ArtefactFeed({ home: root, memoryFile: join(root, "none"), newsFile: join(root, "none"), tasteFile: join(root, "none") });

    it("keeps source-fenced actions disabled by default and validates payloads before routing", async () => {
      const root = home("");
      const { port, headers } = await serve(feedOf(root));
      const payload = {
        session: "conversation", clientId: "typed-client-001",
        decisionAction: { offerKey: "cos:offer:obj-safe:report-x",
          actionId: "aaaaaaaaaaaaaaaaaaaaaaaa", expectedRevision: 2 },
      };
      const previous = process.env.FLYD_DECISION_LOOP;
      try {
        delete process.env.FLYD_DECISION_LOOP;
        const disabled = await post(port, JSON.stringify(payload), headers);
        expect(disabled.status).toBe(409);
        expect(disabled.body).toContain("not enabled");
        process.env.FLYD_DECISION_LOOP = "1";
        const malformed = await post(port, JSON.stringify({
          ...payload, decisionAction: { ...payload.decisionAction, actionId: "not-opaque" },
        }), headers);
        expect(malformed.status).toBe(400);
        const missing = await post(port, JSON.stringify(payload), headers);
        expect(missing.status).toBe(409);
        expect(JSON.parse(missing.body)).toMatchObject({ staleDecision: true });
      } finally {
        if (previous === undefined) delete process.env.FLYD_DECISION_LOOP;
        else process.env.FLYD_DECISION_LOOP = previous;
      }
    });

    it("sends his words and his picture on to the same job as a normal message", async () => {
      const { port, headers } = await serve(feedOf(home("")));
      const sent = await post(port, JSON.stringify({ decision: "gone-call", decisionTask: "cleanx", jobTitle: "CleanX", questionText: "Inspect the server?", text: "for flyd - this is too much text", images: [{ mediaType: "image/png", data: PNG }] }), headers);
      expect(sent.status).toBe(200);
      expect(sent.body).not.toMatch(/no longer available|refresh/i);
      expect(note()).toMatch(/^About the artefact "CleanX"\nTask: cleanx\nDetail: Inspect the server\?\n\nfor flyd - this is too much text\n\n\[image: .+\.png\]/);
    });

    it("reads the fleet afresh and answers the question when it is really still open", async () => {
      const root = home("");
      const feed = feedOf(root);
      const { port, headers } = await serve(feed);
      writeFileSync(join(root, "data", "backlog.md"), open);
      const sent = await post(port, JSON.stringify({ decision: "visuals", questionText: "Choose Evergreen or a mix", text: "Evergreen luxe" }), headers);
      expect(sent.status).toBe(200);
      expect(note()).toMatch(/^Answer to pending decision visuals: Pick a Christmas look\nQuestion: Choose Evergreen or a mix\n\nEvergreen luxe/);
    });

    it("gives the answer to a question put again under a new id, but never to a different question on that job", async () => {
      const { port, headers } = await serve(feedOf(home(open)));
      await post(port, JSON.stringify({ decision: "old-id", decisionTask: "visuals", questionText: "Choose  Evergreen or a mix", text: "Evergreen" }), headers);
      expect(note()).toMatch(/^Answer to pending decision visuals/);
      await post(port, JSON.stringify({ decision: "visuals", decisionTask: "visuals", questionText: "Choose evergreen or a mix", text: "Evergreen" }), headers);
      expect(note()).toMatch(/^About the artefact /);
      await post(port, JSON.stringify({ decision: "old-id", decisionTask: "visuals", questionText: "Which charity?", text: "Evergreen" }), headers);
      expect(note()).toMatch(/^About the artefact "Which charity\?"\nTask: visuals/);
    });

    it("refreshes a cached call before answering the same task's replacement question", async () => {
      const root = home(open);
      const { port, headers } = await serve(feedOf(root));
      writeFileSync(join(root, "data", "backlog.md"), open.replace("Choose Evergreen or a mix", "Which charity?"));
      const sent = await post(port, JSON.stringify({ decision: "visuals", decisionTask: "visuals", questionText: "Choose Evergreen or a mix", text: "Evergreen" }), headers);
      expect(sent.status).toBe(200);
      expect(note()).toMatch(/^About the artefact "Choose Evergreen or a mix"\nTask: visuals\nDetail: Choose Evergreen or a mix\n\nEvergreen/);
    });

    it("does not decide from the last good fleet when a refresh fails", async () => {
      const root = home(open);
      const { port, headers } = await serve(feedOf(root));
      writeFileSync(join(root, "bin", "fm-bearings-snapshot.sh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      expect((await post(port, JSON.stringify({ decision: "visuals", decisionTask: "visuals", questionText: "Choose Evergreen or a mix", text: "Evergreen" }), headers)).status).toBe(200);
      expect(note()).toMatch(/^About the artefact /);
    });

    it("waits for an in-flight refresh and rereads before deciding", async () => {
      const root = home(open);
      const feed = feedOf(root);
      const { port, headers } = await serve(feed);
      const marker = join(root, "reading");
      writeFileSync(join(root, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ntouch "${marker}"\nsleep 0.2\nprintf '%s' '{"decisions_open":[{"id":"visuals","summary":"Pick a look"}]}'\n`, { mode: 0o755 });
      const pending = feed.refresh();
      for (let attempt = 0; attempt < 200 && !existsSync(marker); attempt++) await new Promise((resolve) => setTimeout(resolve, 10));
      expect(existsSync(marker)).toBe(true);
      writeFileSync(join(root, "data", "backlog.md"), open.replace("Choose Evergreen or a mix", "Which charity?"));
      const sent = await post(port, JSON.stringify({ decision: "visuals", decisionTask: "visuals", questionText: "Choose Evergreen or a mix", text: "Evergreen" }), headers);
      await pending;
      expect(sent.status).toBe(200);
      expect(note()).toMatch(/^About the artefact /);
    });

    it("keeps images on missing and expired follow-ups and rejects malformed images", async () => {
      const { port, headers, source } = await serve(feedOf(home("")));
      const image = { mediaType: "image/png", data: PNG };
      const base = { decisionTask: "visuals", jobTitle: "Visuals", text: "Try this", images: [image] };
      expect((await post(port, JSON.stringify({ ...base, decisionFollowUp: "" }), headers)).status).toBe(200);
      expect(note()).toMatch(/Task: visuals[\s\S]*Try this\n\n\[image: .+\.png\]/);
      rmSync(join(dir!, "state", "inbox", "decision-note"));
      expect((await post(port, JSON.stringify({ ...base, decisionFollowUp: "old", images: [{ data: PNG }] }), headers)).status).toBe(400);
      expect(existsSync(join(dir!, "state", "inbox", "decision-note"))).toBe(false);
      Object.assign(source, { sendDecisionFollowUp: async () => { throw new QuestionGone(); } });
      expect((await post(port, JSON.stringify({ ...base, decisionFollowUp: "old", images: [] }), headers)).status).toBe(200);
      expect(note()).toMatch(/Task: visuals[\s\S]*Try this/);
      rmSync(join(dir!, "state", "inbox", "decision-note"));
      expect((await post(port, JSON.stringify({ ...base, decisionFollowUp: "old" }), headers)).status).toBe(200);
      expect(note()).toMatch(/Task: visuals[\s\S]*Try this\n\n\[image: .+\.png\]/);
    });

    it("resolves a current executive answer before sending its image", async () => {
      const { port, headers, source } = await serve(feedOf(home("")));
      const calls: Array<{ text: string; images: unknown[]; decision: unknown }> = [];
      Object.assign(server!, { liveCall: async () => ({ executiveDecisionId: "decision-1", task: "visuals", label: "Visuals", question: "Which design?" }) });
      Object.assign(source, { sendDecision: async (text: string, images: unknown[] = [], decision?: unknown) => {
        calls.push({ text, images, decision });
        return { id: `sent-${calls.length}`, timestamp: new Date().toISOString() };
      } });
      const image = { mediaType: "image/png", data: PNG };
      const response = await post(port, JSON.stringify({ decision: "decision-1", decisionTask: "visuals", questionText: "Which design?", text: "another round", images: [image] }), headers);
      expect(response.status).toBe(200);
      expect(JSON.parse(response.body)).toMatchObject({ id: "sent-1", followUp: "decision-1" });
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({ text: "another round", images: [], decision: { decisionId: "decision-1", taskId: "visuals" } });
      expect(calls[1]).toMatchObject({ images: [image], decision: undefined });
      expect(calls[1]!.text).toContain("Task: visuals");
    });

    it("reports an image failure after recording the executive decision", async () => {
      const { port, headers, source } = await serve(feedOf(home("")));
      let resolutions = 0;
      Object.assign(server!, { liveCall: async () => ({ executiveDecisionId: "decision-1", task: "visuals", label: "Visuals", question: "Which design?" }) });
      Object.assign(source, { sendDecision: async (_text: string, _images: unknown[], decision?: unknown) => {
        if (!decision) throw new Error("image delivery failed");
        resolutions++;
        return { id: "resolved", timestamp: new Date().toISOString() };
      } });
      const response = await post(port, JSON.stringify({ decision: "decision-1", decisionTask: "visuals", questionText: "Which design?", text: "another round", images: [{ mediaType: "image/png", data: PNG }] }), headers);
      expect(response.status).toBe(200);
      expect(JSON.parse(response.body)).toMatchObject({ id: "resolved", followUp: "decision-1", warning: expect.stringContaining("picture didn't go through"), pictureFailed: true });
      expect(resolutions).toBe(1);
    });

    it("reaches a run that moved on, and a job whose run has closed", async () => {
      const previous = process.env.FLYD_COMMAND_DIR;
      const root = home("");
      process.env.FLYD_COMMAND_DIR = join(root, "command");
      try {
        const run = (id: string, status: "working" | "needs_decision") => ({ id, request: { id, domain: "knowledge" as const, originalMessage: "Research", intendedOutcome: "Research the market", doneWhen: [], createdAt: "2026-10-09T00:00:00Z", source: "chat" as const }, owner: "Librarian", status, createdAt: "2026-10-09T00:00:00Z", updatedAt: "2026-10-09T00:00:00Z", transport: { kind: "native" as const, requestId: id } });
        saveDomainRun(run("moved", "working"));
        saveDomainRun({ ...run("finished", "needs_decision"), phase: "done" });
        const { port, headers } = await serve(feedOf(root));
        expect((await post(port, JSON.stringify({ domainRun: "moved", text: "yes" }), headers)).status).toBe(200);
        expect(readDomainRun("moved")?.messages).toEqual([expect.objectContaining({ body: "yes", deliveredAt: expect.any(String) })]);
        saveDomainRun({ ...run("changed", "needs_decision"), result: { format: "structured", brief: "", detailedReport: "", decisionsMade: [], unresolvedQuestions: ["Which charity?"], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" } });
        expect((await post(port, JSON.stringify({ domainRun: "changed", questionText: "Which design?", text: "Evergreen" }), headers)).status).toBe(200);
        expect(readDomainRun("changed")?.messages).toEqual([expect.objectContaining({ kind: "correction", body: "About the earlier question: Which design?\n\nEvergreen" })]);
        expect((await post(port, JSON.stringify({ domainRun: "changed", questionText: "Which charity?", text: "Local" }), headers)).status).toBe(200);
        expect(readDomainRun("changed")?.messages?.[1]).toEqual(expect.objectContaining({ kind: "decision", body: "Local" }));
        expect((await post(port, JSON.stringify({ domainRun: "changed", questionText: "which charity?", text: "Case differs" }), headers)).status).toBe(200);
        expect(readDomainRun("changed")?.messages?.at(-1)).toMatchObject({ kind: "correction", body: expect.stringContaining("Case differs") });
        const failedPicture = await post(port, JSON.stringify({ domainRun: "changed", questionText: "Which charity?", text: "Recorded once", images: [{ mediaType: "image/png", data: "" }] }), headers);
        expect(failedPicture.status).toBe(200);
        expect(JSON.parse(failedPicture.body)).toMatchObject({ id: expect.stringContaining(":decision:"), warning: expect.stringContaining("picture didn't go through"), pictureFailed: true });
        expect(readDomainRun("changed")?.messages?.filter((message) => message.body === "Recorded once")).toHaveLength(1);
        expect((await post(port, JSON.stringify({ domainRun: "changed", questionText: "Which charity?", text: "Local with picture", images: [{ mediaType: "image/png", data: PNG }] }), headers)).status).toBe(200);
        const attached = readDomainRun("changed")?.messages?.slice(-2);
        expect(attached?.[0]).toMatchObject({ kind: "decision", body: "Local with picture" });
        expect(attached?.[1]?.kind).toBe("correction");
        const attachedPath = /\[image: (.+)\]/.exec(attached?.[1]?.body ?? "")?.[1];
        expect(attachedPath).toBeTruthy();
        expect(readFileSync(attachedPath!)).toEqual(Buffer.from(PNG, "base64"));
        const prefix = "A".repeat(200);
        saveDomainRun({ ...run("long", "needs_decision"), result: { format: "structured", brief: "", detailedReport: "", decisionsMade: [], unresolvedQuestions: [`${prefix} new?`], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" } });
        expect((await post(port, JSON.stringify({ domainRun: "long", questionText: `${prefix} old?`, text: "Old answer", images: [{ mediaType: "image/png", data: PNG }] }), headers)).status).toBe(200);
        const correction = readDomainRun("long")?.messages?.[0];
        expect(correction?.kind).toBe("correction");
        const imagePath = /\[image: (.+)\]/.exec(correction?.body ?? "")?.[1];
        expect(imagePath).toBeTruthy();
        expect(readFileSync(imagePath!)).toEqual(Buffer.from(PNG, "base64"));
        expect((await post(port, JSON.stringify({ domainRun: "long", questionText: `${prefix} old?`, text: "Another answer" }), headers)).status).toBe(200);
        expect(readDomainRun("long")?.messages?.[1]?.kind).toBe("correction");
        expect((await post(port, JSON.stringify({ domainRun: "long", questionText: `${prefix} new?`, text: "New answer" }), headers)).status).toBe(200);
        expect(readDomainRun("long")?.messages?.[2]?.kind).toBe("decision");
        expect((await post(port, JSON.stringify({ domainRun: "finished", text: "the words" }), headers)).status).toBe(200);
        expect(readDomainRun("finished")?.messages).toBeUndefined();
        expect(note()).toMatch(/^About the artefact "Research the market"\nTask: finished\n\nthe words/);
        expect((await post(port, JSON.stringify({ domainRun: "missing", jobTitle: "Gone", text: "still mine" }), headers)).status).toBe(200);
        expect(note()).toMatch(/^About the artefact "Gone"\nTask: missing\n\nstill mine/);
      } finally {
        if (previous === undefined) delete process.env.FLYD_COMMAND_DIR; else process.env.FLYD_COMMAND_DIR = previous;
      }
    });

    it("polls a pending decision after restarting note routing and reports a late owner acknowledgement", async () => {
      const root = home("");
      vi.stubEnv("FLYD_COMMAND_DIR", join(root, "command"));
      vi.stubEnv("FLYD_COS", "1");
      const { port, headers } = await serve(feedOf(root));
      const { tellWork } = await import("../../command/cos/steer.js");
      const { sendRunMessage } = await import("../../command/messages.js");
      const objective = openObjective({ words: "Choose the footer", flydNotes: "", origin: { surface: "view" } });
      const id = "pending-owner";
      const now = new Date().toISOString();
      const run = { id, request: { id, domain: "knowledge" as const, originalMessage: "Footer", intendedOutcome: "Research",
        doneWhen: [], createdAt: now, objectiveId: objective.id }, owner: "Librarian", status: "needs_decision" as const,
        createdAt: now, updatedAt: now, transport: { kind: "native" as const, requestId: id } };
      saveDomainRun(run);
      const waitingOn = { reportId: "old-report", runId: id, kind: "run" as const, question: "Which footer?", at: now };
      mutateObjective(objective.id, (current) => current && { ...current, status: "needs_george", runs: [id], waitingOn });
      const decision = { objectiveId: objective.id, expectedReportId: waitingOn.reportId, runId: id, kind: "decision" as const,
        message: "Blue", submissionId: "note-blue" };
      await expect(tellWork(decision, async () => ({ delivered: false }))).resolves.toMatchObject({ reason: "decision_pending" });
      const submitted = await post(port, JSON.stringify({ domainRun: objective.id, expectedReportId: waitingOn.reportId,
        questionText: waitingOn.question, text: decision.message, clientId: decision.submissionId }), headers);
      expect(submitted.status).toBe(202);
      const receipt = JSON.parse(submitted.body);
      expect(receipt).toEqual({ id: expect.stringMatching(/^decision-note:/), decisionStatus: "pending" });
      const poll = async () => JSON.parse((await get(port, `/api/note?id=${encodeURIComponent(receipt.id)}&token=${viewToken}`)).body);
      Object.assign(server!, { cardNotes: new CardNotes() });
      const before = readObjective(objective.id);
      expect(await poll()).toEqual(receipt);
      expect(readObjective(objective.id)).toEqual(before);
      expect(readDomainRun(id)?.messages).toBeUndefined();
      mutateObjective(objective.id, (current) => current && { ...current, waitingOn: { ...waitingOn, reportId: "new-report" } });
      await sendRunMessage({ run, kind: "decision", body: decision.message, idempotencyKey: waitingOn.reportId });
      expect(await poll()).toMatchObject({ decisionStatus: "delivered_late" });
      expect(readObjective(objective.id)?.waitingOn?.reportId).toBe("new-report");
    });

    it("sends an objective-owned answer through Flyd instead of directly to the team", async () => {
      const root = home("");
      vi.stubEnv("FLYD_COMMAND_DIR", join(root, "command"));
      vi.stubEnv("FLYD_COS", "1");
      const id = "owned-answer";
      saveDomainRun({ id, request: { id, domain: "knowledge", originalMessage: "Research", intendedOutcome: "Research the market", doneWhen: [], createdAt: "2026-10-09T00:00:00Z", objectiveId: "obj-example" }, owner: "Librarian", status: "needs_decision", createdAt: "2026-10-09T00:00:00Z", updatedAt: new Date().toISOString(), transport: { kind: "native", requestId: id } });
      const { port, headers, source } = await serve(feedOf(root));
      const sent = vi.fn(async () => ({ id: "sent", timestamp: new Date().toISOString() }));
      Object.assign(source, { sendDecision: sent });
      expect((await post(port, JSON.stringify({ domainRun: id, questionText: "Which one?", text: "The first" }), headers)).status).toBe(200);
      expect(sent).toHaveBeenCalledWith("The first", [], undefined, undefined, id, expect.any(Map), true);
      expect(readDomainRun(id)?.messages).toBeUndefined();
      expect((await post(port, JSON.stringify({ decision: "decision-1", decisionTask: id, text: "The second" }), headers)).status).toBe(200);
      expect(sent).toHaveBeenLastCalledWith("The second", [], undefined, undefined, id, expect.any(Map), true);
      const objective = openObjective({ words: "Choose the footer", flydNotes: "", origin: { surface: "view" } });
      expect((await post(port, JSON.stringify({ domainRun: objective.id, jobTitle: "Footer", text: "Blue" }), headers)).status).toBe(200);
      expect(sent).toHaveBeenLastCalledWith("Blue", [], undefined, undefined, objective.id, expect.any(Map), true);
      mutateObjective(objective.id, (current) => current && { ...current, status: "needs_george", waitingOn: { reportId: "question-1", kind: "intake", question: "Which colour?", at: new Date().toISOString() } });
      expect((await post(port, JSON.stringify({ domainRun: objective.id, expectedReportId: "question-1", questionText: "Which colour?", text: "Green" }), headers)).status).toBe(200);
      expect(readObjective(objective.id)).toMatchObject({ status: "intake", flydNotes: expect.stringContaining("Green") });
      expect(sent).toHaveBeenCalledTimes(3);
      const teamRun = (id: string) => ({ id, request: { id, domain: "knowledge" as const, originalMessage: "Footer", intendedOutcome: "Research", doneWhen: [], createdAt: "2026-10-09T00:00:00Z", objectiveId: objective.id }, owner: "Librarian", status: "working" as const, createdAt: "2026-10-09T00:00:00Z", updatedAt: "2026-10-09T00:00:00Z", transport: { kind: "native" as const, requestId: id } });
      saveDomainRun(teamRun("choice-one"));
      saveDomainRun(teamRun("choice-two"));
      mutateObjective(objective.id, (current) => current && { ...current, status: "needs_george", runs: ["choice-one", "choice-two"], reportIds: ["report-choice"], waitingOn: { reportId: "report-choice", kind: "run", question: "Which direction?", at: new Date().toISOString() } });
      Object.assign(server!, { cosReports: () => [{ id: "report-choice", objectiveId: objective.id, evidenceRefs: ["domain-run:choice-two"] }] });
      for (const expectedReportId of ["previous-report", undefined]) {
        const stale = await post(port, JSON.stringify({ domainRun: objective.id, expectedReportId, questionText: "Which direction?", text: "South" }), headers);
        expect(stale.status).toBe(409);
        expect(JSON.parse(stale.body)).toMatchObject({ staleDecision: true });
      }
      expect(readDomainRun("choice-two")?.messages).toBeUndefined();
      expect(readObjective(objective.id)?.waitingOn?.reportId).toBe("report-choice");
      const choice = { domainRun: objective.id, expectedReportId: "report-choice", questionText: "Which direction?", text: "North", clientId: "desktop-choice", images: [{ mediaType: "image/png", data: PNG }] };
      const submit = (payload: typeof choice) => post(port, JSON.stringify(payload), headers);
      expect((await submit(choice)).status).toBe(200);
      expect(readDomainRun("choice-two")?.messages?.[0]).toMatchObject({ kind: "decision", body: expect.stringContaining("North") });
      // Reopen the conversation server after the offer closed. The durable owner can replay only the original submission.
      Object.assign(server!, { cardNotes: new CardNotes() });
      expect((await submit(choice)).status).toBe(200);
      expect((await submit({ ...choice, text: "South" })).status).toBe(409);
      expect(readDomainRun("choice-two")?.messages).toHaveLength(1);
      expect(readDomainRun("choice-one")?.messages).toBeUndefined();
      vi.stubEnv("FLYD_COS", "0");
      expect((await post(port, JSON.stringify({ domainRun: id, text: "The other" }), headers)).status).toBe(409);
      expect(sent).toHaveBeenCalledTimes(3);
      expect(readDomainRun(id)?.messages).toBeUndefined();
    });

    it("still refuses an answer with no words", async () => {
      const { port, headers } = await serve(feedOf(home("")));
      expect((await post(port, JSON.stringify({ decision: "gone-call", text: " " }), headers)).status).toBe(400);
      expect((await post(port, JSON.stringify({ domainRun: "gone-run", text: "" }), headers)).status).toBe(400);
    });
  });

  it("delivers an artefact decision to the durable inbox without a Claude session and never closes the hold", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-decision-server-"));
    mkdirSync(join(dir, "bin"));
    mkdirSync(join(dir, "data"));
    writeFileSync(join(dir, "data", "backlog.md"), `- [ ] visuals - Pick a Christmas look (repo: good_neighbours) (since ${new Date().toISOString().slice(0, 10)}) (hold: Choose Evergreen or a mix)\n`);
    writeFileSync(join(dir, "bin", "fm-bearings-snapshot.sh"), '#!/bin/sh\nprintf \'%s\' \'{"decisions_open":[{"id":"visuals","summary":"Pick a look"}]}\'\n', { mode: 0o755 });
    writeFileSync(join(dir, "bin", "fm-inbox.sh"), '#!/bin/sh\n[ "$1" = "note" ] || exit 2\nmkdir -p "$FM_HOME/state/inbox"\ncat > "$FM_HOME/state/inbox/decision-note"\necho \'{"id":"decision-note","saved":true}\'\n', { mode: 0o755 });
    // His words as the note carries them, without the return contract Flyd puts under them.
    const noteWords = (): string => readFileSync(join(dir!, "state", "inbox", "decision-note"), "utf8").replace(/\n\n--- Flyd's return contract [\s\S]*--- end of Flyd's return contract ---$/, "");
    const feed = new ArtefactFeed({ home: dir, memoryFile: join(dir, "none"), newsFile: join(dir, "none"), tasteFile: join(dir, "none") });
    await feed.refresh();
    server = new ConversationViewServer(new ClaudeCodeTranscriptSource({ projectDir: dir, inbox: new FirstmateInbox({ home: dir }) }), undefined, undefined, undefined, feed);
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    const body = JSON.stringify({ decision: "visuals", questionText: "Choose Evergreen or a mix", text: "Evergreen luxe" });
    expect((await post(port, body, { "content-type": "application/json" })).status).toBe(403);
    expect((await post(port, body, { "content-type": "application/json", "x-flyd-view-token": viewToken!, origin: "https://evil.example" })).status).toBe(403);
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const sent = await post(port, body, headers);
    expect(sent.status).toBe(200);
    expect(JSON.parse(sent.body)).toMatchObject({ id: "note:decision-note", waiting: "Sent." });
    expect(noteWords()).toBe("Answer to pending decision visuals: Pick a Christmas look\nQuestion: Choose Evergreen or a mix\n\nEvergreen luxe");
    expect(feed.current().fleet!.calls).toHaveLength(1);
    expect((await post(port, JSON.stringify({ decision: "visuals", text: " " }), headers)).status).toBe(400);
    // Any artefact: his words go to firstmate naming what they are about.
    const about = await post(port, JSON.stringify({ about: { title: "Christmas Nuanu map", task: "gnm-xmas-map", url: "https://example.com/map" }, text: "Make the pins bigger" }), headers);
    expect(JSON.parse(about.body)).toMatchObject({ id: "note:decision-note", waiting: "Sent." });
    expect(noteWords()).toBe('About the artefact "Christmas Nuanu map"\nTask: gnm-xmas-map\nPage: https://example.com/map\n\nMake the pins bigger');
    // A sidebar card's own words go with it, on one line each, so firstmate knows what it says.
    await post(port, JSON.stringify({ about: { title: "Finished a job for you", line: "gnm notes", detail: "The file is at\n~/Documents/Flyd/gnm.md" }, text: "Open it" }), headers);
    expect(noteWords()).toBe('About the artefact "Finished a job for you"\nLine: gnm notes\nDetail: The file is at ~/Documents/Flyd/gnm.md\n\nOpen it');
    expect((await post(port, JSON.stringify({ about: { title: "Map", detail: 3 }, text: "Hi" }), headers)).status).toBe(400);
    await post(port, JSON.stringify({ about: { title: 'He prefers "calm"\nUI', detail: "Quiet colours" }, text: "why?" }), headers);
    expect(plainNote(noteWords())).toEqual({ words: "why?", about: { title: 'He prefers "calm" UI' } });
    // A screenshot he pasted into the box goes with his words, saved where firstmate reads images.
    await post(port, JSON.stringify({ about: { title: "Christmas Nuanu map" }, text: "Like this", images: [{ mediaType: "image/png", data: PNG }] }), headers);
    const withImage = noteWords();
    expect(withImage).toMatch(/^About the artefact "Christmas Nuanu map"\n\nLike this\n\n\[image: (.+\.png)\]$/);
    expect(existsSync(/\[image: (.+)\]/.exec(withImage)![1]!)).toBe(true);
    // A picture alone says enough about an artefact; an answer to a decision still needs words.
    expect((await post(port, JSON.stringify({ about: { title: "Map" }, text: "", images: [{ mediaType: "image/png", data: PNG }] }), headers)).status).toBe(200);
    expect(noteWords()).toMatch(/^About the artefact "Map"\n\n\[image: .+\.png\]$/);
    expect((await post(port, JSON.stringify({ decision: "visuals", text: "", images: [{ mediaType: "image/png", data: PNG }] }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ about: { title: "Map" }, text: "Hi", images: "nope" }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ about: { task: "x" }, text: "Hi" }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ about: { title: "Map" }, text: "" }), headers)).status).toBe(400);
  });

  it("says whether firstmate has read a note he sent from an artefact, only with the view's token", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("Make the pins bigger");
    await inbox.send("And the labels");
    const notes = inbox.notes.bind(inbox);
    inbox.notes = () => notes().map((exchange) => ({ ...exchange, question: { ...exchange.question, receipt: exchange.question.id === "note:1" ? "read" as const : "sent" as const } }));
    const port = await start(inbox);
    const receipt = async (id: string) => JSON.parse((await get(port, `/api/note?id=${encodeURIComponent(id)}&token=${viewToken}`)).body).receipt;
    expect(await receipt("note:1")).toBe("read");
    expect(await receipt("note:2")).toBe("sent");
    expect(await receipt("note:9")).toBeNull();
    expect((await get(port, "/api/note?id=note%3A1")).status).toBe(403);
  });

  it("accepts a card's note at once while its route is slow, routes notes in order, and tells the card where each went", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    // A decision answer is checked against a fresh fleet read first, and that read can take a minute.
    Object.assign(server!, { cardNotes: new CardNotes({ acceptMs: 50 }), liveCall: async () => { await gate; return undefined; } });
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const answer = (text: string, clientId: string) => post(port, JSON.stringify({ decision: "logan-chat", decisionTask: "logan-chat", jobTitle: "Logan chat", questionText: "Go-ahead to land Logan chat?", text, clientId }), headers);
    const first = JSON.parse((await answer("This, I think, has also been completed.", "note-a")).body);
    const second = JSON.parse((await answer("I'm more interested in design and UX.", "note-b")).body);
    expect(first).toMatchObject({ id: expect.stringMatching(/^pending:/), waiting: "Sent to Flyd" });
    expect(second.id).not.toBe(first.id);
    // The same note sent again (a timed-out send, a second copy of the card) is the same note.
    expect(JSON.parse((await answer("This, I think, has also been completed.", "note-a")).body).id).toBe(first.id);
    const note = async (id: string) => JSON.parse((await get(port, `/api/note?id=${encodeURIComponent(id)}&token=${viewToken}`)).body);
    expect(await note(first.id)).toEqual({ receipt: "sent" });
    expect(inbox.sent).toHaveLength(0);
    release();
    for (let attempt = 0; attempt < 100 && inbox.sent.length < 2; attempt++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(inbox.sent.map((message) => message.text.split("\n\n").at(-1))).toEqual(["This, I think, has also been completed.", "I'm more interested in design and UX."]);
    expect(await note(first.id)).toMatchObject({ id: "note:1", receipt: "sent" });
    expect(await note(second.id)).toMatchObject({ id: "note:2", receipt: "sent" });
  });

  it("routes one card's notes without waiting on another card's slow route", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    Object.assign(server!, { cardNotes: new CardNotes({ acceptMs: 50 }), liveCall: async () => { await gate; return undefined; } });
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const slow = JSON.parse((await post(port, JSON.stringify({ decision: "logan-chat", decisionTask: "logan-chat", jobTitle: "Logan chat", questionText: "Go-ahead to land Logan chat?", text: "Yes", clientId: "note-a" }), headers)).body);
    expect(slow.id).toMatch(/^pending:/);
    const other = JSON.parse((await post(port, JSON.stringify({ about: { title: "Christmas map", task: "xmas" }, text: "Make it calmer", clientId: "note-b" }), headers)).body);
    expect(other.id).not.toMatch(/^pending:/);
    expect(inbox.sent.map((message) => message.text.split("\n\n").at(-1))).toEqual(["Make it calmer"]);
    release();
  });

  it("returns what a slow route said about a note, not only its id", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    const notes = new CardNotes({ acceptMs: 20 });
    Object.assign(server!, { cardNotes: notes });
    const accepted = await notes.accept("note-f", "card", async (res) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      res.writeHead(200).end(JSON.stringify({ id: "note:1", followUp: "exec-1" }));
    });
    expect(accepted.body.id).toMatch(/^pending:/);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(JSON.parse((await get(port, `/api/note?id=${encodeURIComponent(String(accepted.body.id))}&token=${viewToken}`)).body)).toMatchObject({ id: "note:1", followUp: "exec-1" });
  });

  it("lets a note go again after a route that threw", async () => {
    const notes = new CardNotes();
    await expect(notes.accept("note-x", "card", async () => { throw new Error("down"); })).resolves.toMatchObject({ status: 502 });
    await expect(notes.accept("note-x", "card", async (res) => { res.writeHead(200).end(JSON.stringify({ id: "note:2" })); })).resolves.toMatchObject({ status: 200, body: { id: "note:2" } });
  });

  it("tells the card a note it accepted could not be delivered, and lets the same note go again", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    let fail = true;
    const send = inbox.send.bind(inbox);
    inbox.send = async (...args: Parameters<MemoryInbox["send"]>) => { await new Promise((resolve) => setTimeout(resolve, 100)); if (fail) throw new Error("inbox down"); return send(...args); };
    Object.assign(server!, { cardNotes: new CardNotes({ acceptMs: 20 }) });
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const about = () => post(port, JSON.stringify({ about: { title: "Logan chat" }, text: "Make it calmer", clientId: "note-c" }), headers);
    const accepted = JSON.parse((await about()).body);
    expect(accepted.id).toMatch(/^pending:/);
    const note = async (id: string) => JSON.parse((await get(port, `/api/note?id=${encodeURIComponent(id)}&token=${viewToken}`)).body);
    let told = await note(accepted.id);
    for (let attempt = 0; attempt < 100 && !told.notDelivered; attempt++) { await new Promise((resolve) => setTimeout(resolve, 10)); told = await note(accepted.id); }
    expect(told).toEqual({ receipt: "sent", notDelivered: "Not delivered. Try again." });
    fail = false;
    const again = JSON.parse((await about()).body);
    expect(again.id).not.toBe(accepted.id);
    for (let attempt = 0; attempt < 100 && !inbox.sent.length; attempt++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(inbox.sent.map((message) => message.text)).toEqual(['About the artefact "Logan chat"\n\nMake it calmer']);
  });

  it("returns the reply about a note he sent from an artefact, so it can land in the card's own thread", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("Make the pins bigger");
    const notes = inbox.notes.bind(inbox);
    inbox.notes = () => notes().map((exchange) => exchange.question.id !== "note:1" ? exchange : {
      ...exchange,
      waiting: "",
      answer: { id: "note-reply:1", role: "assistant" as const, text: "Bigger pins it is, sir.", timestamp: "2026-10-05T20:03:00.000Z", answers: "note:1" },
    });
    const port = await start(inbox);
    const note = async (id: string) => JSON.parse((await get(port, `/api/note?id=${encodeURIComponent(id)}&token=${viewToken}`)).body);
    expect(await note("note:1")).toEqual({ receipt: "read", answer: { text: "Bigger pins it is, sir.", timestamp: "2026-10-05T20:03:00.000Z" } });
    expect(await note("note:9")).toEqual({ receipt: null });
  });

  it("says what Flyd is doing about a card's message while nothing has answered it", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("what are those decisions?");
    const notes = inbox.notes.bind(inbox);
    inbox.notes = () => notes().map((exchange) => ({ ...exchange, waiting: "Reading the report" }));
    const port = await start(inbox);
    // Under the words: the step being taken, never just "Sent to Flyd" and nothing else.
    expect(JSON.parse((await get(port, `/api/note?id=${encodeURIComponent("note:1")}&token=${viewToken}`)).body))
      .toEqual({ receipt: "sent", doing: "Reading the report" });
  });

  it("says a card's message failed as a failure, never as a step being taken", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("what are those decisions?");
    const notes = inbox.notes.bind(inbox);
    inbox.notes = () => notes().map((exchange) => ({ ...exchange, waiting: "Flyd couldn't answer this: model timed out", waitingFailed: true }));
    const port = await start(inbox);
    expect(JSON.parse((await get(port, `/api/note?id=${encodeURIComponent("note:1")}&token=${viewToken}`)).body))
      .toEqual({ receipt: "sent", failed: "Flyd couldn't answer this: model timed out" });
  });

  it("keeps a note firstmate took but has not answered open, so a later reply still lands", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("Make the pins bigger");
    const notes = inbox.notes.bind(inbox);
    inbox.notes = () => notes().map((exchange) => ({ ...exchange, handoff: "taken" as const, takenAt: "2026-10-05T20:03:00.000Z" }));
    const port = await start(inbox);
    const note = JSON.parse((await get(port, `/api/note?id=${encodeURIComponent("note:1")}&token=${viewToken}`)).body);
    // Taken, so the line under the box says Flyd has it — but never that the card should stop
    // asking: a taken note can still be answered in firstmate's own chat, so no `done` is sent.
    // Its own handoff line is never the card's progress line: the card says what is being done.
    expect(note).toEqual({ receipt: "read", handoff: "taken" });
  });

  it("finds a note's chat reply in the session that was live when he sent it, not only the newest", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("Make the pins bigger");
    const notes = inbox.notes.bind(inbox);
    // Sent while the first session was live.
    inbox.notes = () => notes().map((exchange) => ({ ...exchange, question: { ...exchange.question, timestamp: "2026-10-05T17:00:03.000Z" } }));
    const port = await start(inbox, [
      captain("hello", { timestamp: "2026-10-05T17:00:00.000Z" }),
      assistantText("The pins on the map are bigger now, sir, and the labels are ready.", "end_turn", { timestamp: "2026-10-05T17:00:04.000Z" }),
    ]);
    // A newer session has started since, and firstmate said nothing in it about this note.
    writeFileSync(join(dir!, "s2.jsonl"), [captain("later", { timestamp: "2026-10-05T17:10:00.000Z" }), assistantText("Sure, on it.", "end_turn", { timestamp: "2026-10-05T17:10:01.000Z" })].join("\n") + "\n");
    const note = JSON.parse((await get(port, `/api/note?id=${encodeURIComponent("note:1")}&token=${viewToken}`)).body);
    expect(note.answer?.timestamp).toBe("2026-10-05T17:00:04.000Z");
    expect(note.answer?.text).toContain("pins on the map are bigger");
  });

  it("sends his reply to an answer back to firstmate, saying what it answers, and threads it under that answer", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("There should also be other movements for bunny.");
    const answered = inbox.notes.bind(inbox);
    inbox.notes = () => answered().map((exchange) => exchange.question.id !== "note:1" ? exchange : {
      ...exchange,
      waiting: "",
      answer: { id: "note-reply:1", role: "assistant" as const, text: "Clicking the bunny now makes him jump. Each click picks a new move.", timestamp: new Date().toISOString(), answers: "note:1", shots: ["/tmp/bunny.png"] },
    });
    const port = await start(inbox);
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const sent = await post(port, JSON.stringify({ session: "s1", text: "Make the spin slower.", replyTo: "note:1" }), headers);
    expect(sent.status).toBe(200);
    expect(inbox.sent[1]!.text).toBe('[Captain is replying from Flyd to note:1 — his note: "There should also be other movements for bunny."; your answer began: "Clicking the bunny now makes him jump."; the answer\'s screenshot: /tmp/bunny.png. His reply follows.]\n\nMake the spin slower.');
    const reply = server!["source"].exchanges!().find((exchange: { question: ConversationMessage }) => exchange.question.id === "note:2")!;
    expect(reply.question).toMatchObject({ text: "Make the spin slower.", replyTo: "note:1", replyQuote: "There should also be other movements for bunny." });
    // What he replied to has gone: his words still go, as a new message.
    const images = [{ mediaType: "image/png", data: PNG }];
    const files = [{ name: "brief.pdf", data: Buffer.from("%PDF-1.3").toString("base64") }];
    expect((await post(port, JSON.stringify({ session: "s1", text: "Hm", replyTo: "note:9", images, files }), headers)).status).toBe(200);
    expect(inbox.sent.at(-1)!.text).toBe("Hm");
    expect(inbox.uploads).toEqual(images);
    expect(inbox.documents).toEqual(files);
    expect((await post(port, JSON.stringify({ session: "s1", text: "More", replyTo: "note:1", images, files }), headers)).status).toBe(200);
    expect(inbox.uploads).toEqual([...images, ...images]);
    expect(inbox.documents).toEqual([...files, ...files]);
    expect((await post(port, JSON.stringify({ session: "s1", text: " ", replyTo: "note:1" }), headers)).status).toBe(400);
  });

  it("sends his answer to a question firstmate put in its own session back to that session, quoting the question", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox, [
      captain("ok do it"),
      assistantText("Captain, I checked the form. The leftover test page is still there. Should I remove it?"),
      captain("thanks"),
      assistantText("All three are live now, and the form feels firmer on a phone."),
    ]);
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const messages: ConversationMessage[] = (await server!["source"].read("s1")).messages;
    const [asked, reported] = messages.filter((message) => message.role === "assistant");
    const sent = await post(port, JSON.stringify({ session: "s1", text: "Yes", replyTo: asked!.id }), headers);
    expect(sent.status).toBe(200);
    expect(inbox.sent[0]!.text).toBe(`[Captain is replying from Flyd to ${asked!.id} — your question: "The leftover test page is still there. Should I remove it?"; your reply began: "I checked the form.". His answer follows.]\n\nYes`);
    // In the window and the column it reads as his own word, answering that question.
    const answer = server!["source"].exchanges!()[0]!;
    expect(answer.question).toMatchObject({ text: "Yes", replyTo: asked!.id, replyQuote: "The leftover test page is still there. Should I remove it?" });
    // A reply that asked nothing is not a question to answer: "Yes" goes as a plain message, not as an answer.
    expect((await post(port, JSON.stringify({ session: "s1", text: "Yes", replyTo: reported!.id }), headers)).status).toBe(200);
    expect(inbox.sent.at(-1)!.text).toBe("Yes");
  });

  it("delivers a visible choice to its asking session after its message leaves the snapshot", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox, [captain("check this"), assistantText("I looked over the form and the leftover test page is still wired into the router, along with two stale fixtures that nothing imports any more.\n\nThe cleanup is small and safe to run now. Want me to start that check?")]);
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const stream = await get(port, `/api/stream?session=s1`);
    const update = JSON.parse(/event: update\ndata: ([^\n]+)/.exec(stream.body)![1]!);
    const asked = update.messages.find((message: { role: string; choice?: { replyTo: string; question: string; session: string } }) => message.role === "assistant" && message.choice);
    expect(asked.choice).toMatchObject({ replyTo: expect.any(String), question: "The cleanup is small and safe to run now. Want me to start that check?", session: "s1" });

    writeFileSync(join(dir!, "s1.jsonl"), [captain("check this"), assistantText("I started the check and it is running.")].join("\n") + "\n");
    const sent = await post(port, JSON.stringify({ session: asked.choice.session, replyTo: asked.choice.replyTo, questionText: asked.choice.question, text: "Yes" }), headers);
    expect(sent.status).toBe(200);
    expect(inbox.sent[0]!.text).toContain('your question: "The cleanup is small and safe to run now. Want me to start that check?"');
    expect(inbox.sent[0]!.text).not.toContain("your reply began");
    expect(inbox.sent[0]!.text).toMatch(/\n\nYes$/);
    // A column card answering a note whose exchange has gone still reaches the session with its question.
    const gone = await post(port, JSON.stringify({ session: "s1", replyTo: "note:gone", questionText: "Which direction?", text: "B" }), headers);
    expect(gone.status).toBe(200);
    expect(inbox.sent.at(-1)!.text).toBe('[Captain is replying from Flyd to note:gone — your question: "Which direction?". His answer follows.]\n\nB');
    // A card whose message is still here but no longer reads as a question keeps the card's own question.
    const [, reported] = (await server!["source"].read("s1")).messages;
    const again = await post(port, JSON.stringify({ session: "s1", replyTo: reported!.id, questionText: "Want me to start that check?", text: "No" }), headers);
    expect(again.status).toBe(200);
    expect(inbox.sent.at(-1)!.text).toContain('your question: "Want me to start that check?"');
  });

  it("leaves a firstmate question open instead of auto-answering Yes from a standing-rule match", async () => {
    const inbox = new MemoryInbox();
    dir = mkdtempSync(join(tmpdir(), "flyd-decision-"));
    const asked = new Date().toISOString();
    writeFileSync(join(dir, "s1.jsonl"), [
      captain("land the notes fix when it's green"),
      assistantText("The notes-read change is done and its checks are green: https://github.com/GeorgeGally/flyd/pull/122\n\nShould I merge it?", "end_turn", { timestamp: asked }),
    ].join("\n") + "\n");
    server = new ConversationViewServer(new ClaudeCodeTranscriptSource({ projectDir: dir, assistantLabel: "firstmate", inbox }), undefined, undefined, undefined, undefined, undefined, undefined, new ComposerDrafts({ root: join(dir, "drafts") }));
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    await get(port, "/api/stream");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(inbox.sent).toEqual([]);
    const differ = new SnapshotDiffer();
    const shown = differ.next(await server!["source"].read("s1")).messages;
    expect(shown.find((message) => message.role === "assistant" && message.id.startsWith("reply:"))!.choice)
      .toMatchObject({ question: "Should I merge it?", options: [] });
  });

  it("sends his comment on a spot of the phone preview to firstmate, with the page, viewport and spot", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const comment = { url: "http://127.0.0.1:8088/index.html#location", x: 120.4, y: 300, element: "a.cta “Plan your visit”", text: "Full width on phones." };
    const sent = await post(port, JSON.stringify({ session: "s1", comment }), headers);
    expect(sent.status).toBe(200);
    expect(inbox.sent[0]!.text).toBe("Comment on the phone preview of http://127.0.0.1:8088/index.html#location (390×844 viewport), at x 120, y 300 of the screen, on a.cta “Plan your visit”:\n\nFull width on phones.");
    // Only a local page, a spot on the screen, and words.
    expect((await post(port, JSON.stringify({ session: "s1", comment: { ...comment, url: "https://example.com/" } }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "s1", comment: { ...comment, x: 900 } }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "s1", comment: { ...comment, text: " " } }), headers)).status).toBe(400);
    expect(inbox.sent).toHaveLength(1);
  });

  it("sends his comment on words he selected to firstmate, quoting them and naming the conversation", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const sent = await post(port, JSON.stringify({ session: "s1", passage: { quote: "Hi, Captain.", from: "assistant" }, text: "Too formal." }), headers);
    expect(sent.status).toBe(200);
    expect(inbox.sent[0]!.text).toMatch(/^Comment on a passage of \w+'s reply in the conversation (?:"[^"]+" \(session s1\)|session s1):\n\n> Hi, Captain\.\n\nToo formal\.$/);
    // A passage of a message, whose it was, and words.
    expect((await post(port, JSON.stringify({ session: "s1", passage: { quote: " ", from: "assistant" }, text: "x" }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "s1", passage: { quote: "x".repeat(2001), from: "user" }, text: "x" }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "s1", passage: { quote: "Hi", from: "someone" }, text: "x" }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "s1", passage: { quote: "Hi", from: "user" }, text: " " }), headers)).status).toBe(400);
    expect(inbox.sent).toHaveLength(1);
  });

  it("preserves slash skills from artefact, reply and selected-passage textboxes", async () => {
    const inbox = new MemoryInbox();
    await inbox.send("Make the island smaller.");
    dir = mkdtempSync(join(tmpdir(), "flyd-view-server-"));
    writeFileSync(join(dir, "s1.jsonl"), [captain("hello"), assistantText("Hi, **Captain**.")].join("\n") + "\n");
    const claude = join(dir, "claude");
    mkdirSync(join(claude, "skills", "design-review"), { recursive: true });
    writeFileSync(join(claude, "skills", "design-review", "SKILL.md"), "---\nname: design-review\ndescription: Review the design\n---\n");
    const source = new ClaudeCodeTranscriptSource({ projectDir: dir, inbox, commandRoots: { claudeHome: claude } });
    const send = vi.spyOn(source, "send");
    server = new ConversationViewServer(source, undefined, undefined, undefined, undefined, undefined, undefined, new ComposerDrafts({ root: join(dir, "drafts") }));
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    const marker = "[Captain ran /design-review from Flyd: run it exactly as if he had typed it in Claude Code.]";
    const payloads = [
      { about: { title: "The island", task: "island", url: "https://github.com/GeorgeGally/flyd/pull/144" }, text: "/design-review review it" },
      { session: "s1", text: "/design-review and this", replyTo: "note:1" },
      { session: "s1", passage: { quote: "Hi, Captain.", from: "assistant" }, text: "/design-review too loud" },
      { session: "s1", text: "/design-review review this answer", replyTo: "ask:1", questionText: "Which design?" },
    ];
    for (const payload of payloads) expect((await post(port, JSON.stringify(payload), headers)).status).toBe(200);
    expect(inbox.sent.slice(1).map((message) => message.text.split("\n\n").at(-1))).toEqual([marker, marker, marker, marker]);
    expect(inbox.sent[1]!.text).toContain('About the artefact "The island"\nTask: island\nPage: https://github.com/GeorgeGally/flyd/pull/144\n\n/design-review review it');
    expect(inbox.sent[2]!.text).toContain("[Captain is replying from Flyd to note:1");
    expect(inbox.sent[3]!.text).toContain("> Hi, Captain.\n\n/design-review too loud");
    expect(send.mock.calls.at(-1)?.[4]).toBe("firstmate");
    for (const text of ["/not-a-skill review it", "Please /design-review this"]) {
      await post(port, JSON.stringify({ about: { title: "The island" }, text }), headers);
      expect(inbox.sent.at(-1)!.text).not.toContain("[Captain ran");
    }
  });

  it("runs a reply or passage skill exactly as typed, without Flyd's brief, when Flyd's desk is on", async () => {
    const inbox = new MemoryInbox();
    const briefs: Array<string | undefined> = [];
    const send = inbox.send.bind(inbox);
    inbox.send = async (text, images, command, files, brief?: string) => (briefs.push(brief), send(text, images, command, files));
    await inbox.send("Make the island smaller.");
    dir = mkdtempSync(join(tmpdir(), "flyd-view-server-"));
    writeFileSync(join(dir, "s1.jsonl"), [captain("hello"), assistantText("Hi, **Captain**.")].join("\n") + "\n");
    const claude = join(dir, "claude");
    mkdirSync(join(claude, "skills", "design-review"), { recursive: true });
    writeFileSync(join(claude, "skills", "design-review", "SKILL.md"), "---\nname: design-review\ndescription: Review the design\n---\n");
    const desk = { ask: async () => ({ id: "ask:9", timestamp: "x" }), exchanges: () => [], image: () => null, project: () => undefined };
    const briefed: string[] = [];
    const source = new ClaudeCodeTranscriptSource({
      projectDir: dir, inbox, commandRoots: { claudeHome: claude },
      desk: { desk: desk as never, complete: async () => "FIRSTMATE", brief: async (text) => (briefed.push(text), `Flyd on: ${text}`) },
    });
    server = new ConversationViewServer(source, undefined, undefined, undefined, undefined, undefined, undefined, new ComposerDrafts({ root: join(dir, "drafts") }));
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    expect((await post(port, JSON.stringify({ session: "s1", text: "/design-review and this", replyTo: "note:1" }), headers)).status).toBe(200);
    expect((await post(port, JSON.stringify({ session: "s1", passage: { quote: "Hi, Captain.", from: "assistant" }, text: "/design-review too loud" }), headers)).status).toBe(200);
    expect((await post(port, JSON.stringify({ session: "s1", text: "and the footer", replyTo: "note:1" }), headers)).status).toBe(200);
    expect(briefs.slice(1)).toEqual([undefined, undefined, expect.stringContaining("Flyd on:")]);
    expect(briefed).toHaveLength(1);
    expect(inbox.sent[1]!.text.split("\n\n").at(-1)).toBe("[Captain ran /design-review from Flyd: run it exactly as if he had typed it in Claude Code.]");
  });

  it("lets the page frame nothing and load nothing from another origin", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-csp-"));
    const source = {
      assistantLabel: "Flyd",
      canSend: false,
      listSessions: async () => [],
      read: async () => ({ messages: [], working: false }),
      follow: (_id: string, onUpdate: (s: { messages: never[]; working: boolean }) => void) => {
        onUpdate({ messages: [], working: false });
        return { close() {} };
      },
      commands: async () => [],
      image: async () => null,
    };
    server = new ConversationViewServer(source as never);
    const port = await server.listen(0);
    const csp = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "/", headers: { host: `127.0.0.1:${port}` } }, (res) => {
        resolve(String(res.headers["content-security-policy"]));
        res.resume();
      });
      req.on("error", reject);
      req.end();
    });
    // The screen is the conversation and the organisation: it frames nothing, and loads only its own inline code and this server's modules.
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("frame-src");
  });

  it("serves a local screenshot a reply named, only from firstmate's tree or Flyd's", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-rail-image-"));
    const shot = join(dir, "data", "task", "after.png");
    mkdirSync(join(dir, "data", "task"), { recursive: true });
    writeFileSync(shot, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const outside = join(mkdtempSync(join(tmpdir(), "flyd-outside-")), "secret.png");
    writeFileSync(outside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const prev = process.env.FLYD_FIRSTMATE_HOME;
    process.env.FLYD_FIRSTMATE_HOME = dir;
    try {
      const source = {
        assistantLabel: "Flyd",
        canSend: false,
        listSessions: async () => [],
        read: async () => ({ messages: [], working: false }),
        follow: (_id: string, onUpdate: (s: { messages: never[]; working: boolean }) => void) => {
          onUpdate({ messages: [], working: false });
          return { close() {} };
        },
        commands: async () => [],
        image: async () => null,
      };
      server = new ConversationViewServer(source as never);
      const port = await server.listen(0);
      const token = JSON.parse((await get(port, "/api/token")).body).token as string;
      const inside = await get(port, `/api/rail-image?path=${encodeURIComponent(shot)}&token=${token}`);
      expect(inside.status).toBe(200);
      expect(inside.type).toBe("image/png");
      const blocked = await get(port, `/api/rail-image?path=${encodeURIComponent(outside)}&token=${token}`);
      expect(blocked.status).toBe(403);
      expect((await get(port, `/api/rail-image?path=${encodeURIComponent(shot)}`)).status).toBe(403);
    } finally {
      if (prev === undefined) delete process.env.FLYD_FIRSTMATE_HOME;
      else process.env.FLYD_FIRSTMATE_HOME = prev;
    }
  });

  it("serves a deliverable or review board page from firstmate's data tree, sandboxed, behind the token in its path", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-rail-file-"));
    mkdirSync(join(dir, "data", "gnm-decks", "review"), { recursive: true });
    writeFileSync(join(dir, "data", "gnm-decks", "review.html"), "<title>GNM Sponsor Decks</title><img src=\"review/a.png\">");
    writeFileSync(join(dir, "data", "gnm-decks", "review", "a.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(join(dir, "data", "gnm-decks", "deck.pdf"), "%PDF-1.4");
    writeFileSync(join(dir, "secret.html"), "<p>not data</p>");
    const prev = process.env.FLYD_FIRSTMATE_HOME;
    process.env.FLYD_FIRSTMATE_HOME = dir;
    try {
      const source = {
        assistantLabel: "Flyd",
        canSend: false,
        listSessions: async () => [],
        read: async () => ({ messages: [], working: false }),
        follow: (_id: string, onUpdate: (s: { messages: never[]; working: boolean }) => void) => {
          onUpdate({ messages: [], working: false });
          return { close() {} };
        },
        commands: async () => [],
        image: async () => null,
      };
      server = new ConversationViewServer(source as never);
      const port = await server.listen(0);
      const token = JSON.parse((await get(port, "/api/token")).body).token as string;
      const base = `http://127.0.0.1:${port}/rail-file/${token}`;
      const page = await fetch(`${base}${dir}/data/gnm-decks/review.html`);
      expect(page.status).toBe(200);
      expect(page.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
      expect(page.headers.get("content-security-policy")).not.toContain("allow-same-origin");
      expect((await fetch(`${base}${dir}/data/gnm-decks/review/a.png`)).headers.get("content-type")).toBe("image/png");
      const pdf = await fetch(`${base}${dir}/data/gnm-decks/deck.pdf`);
      expect(pdf.headers.get("content-type")).toBe("application/pdf");
      expect((await fetch(`${base}${dir}/secret.html`)).status).toBe(403);
      expect((await fetch(`${base}${dir}/data/gnm-decks/../../secret.html`)).status).toBe(403);
      expect((await fetch(`http://127.0.0.1:${port}/rail-file/wrong${dir}/data/gnm-decks/review.html`)).status).toBe(403);
    } finally {
      if (prev === undefined) delete process.env.FLYD_FIRSTMATE_HOME;
      else process.env.FLYD_FIRSTMATE_HOME = prev;
    }
  });

  it("authenticates predictions, uses current conversation context and never dispatches the suggestion", async () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-prediction-server-"));
    let calls = 0, prompt = "";
    const predictions = new ComposerPredictions({ root, provider: async (p) => { calls++; prompt = p; return { text: " and check the tests" }; } });
    const inbox = new MemoryInbox();
    try {
      const port = await start(inbox, [captain("change the composer"), assistantText("I can do that.")], predictions);
      const body = JSON.stringify({ session: "s1", draft: "implement it" });
      const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
      expect((await post(port, body, { "content-type": "application/json" }, "/api/predict")).status).toBe(403);
      expect((await post(port, body, { ...headers, origin: "https://evil.example" }, "/api/predict")).status).toBe(403);
      expect(calls).toBe(0);
      const reply = await post(port, body, headers, "/api/predict");
      expect(reply.status).toBe(200); expect(JSON.parse(reply.body).prediction.suffix).toBe(" and check the tests");
      expect(prompt).toContain("change the composer"); expect(prompt).toContain("implement it"); expect(inbox.sent).toEqual([]);
      expect((await get(port, "/api/prediction-status")).status).toBe(403);
      expect((await get(port, "/api/prediction-status?token=" + viewToken)).status).toBe(200);
      expect((await post(port, JSON.stringify({ session: "s1", draft: "x".repeat(2001) }), headers, "/api/predict")).status).toBe(400);
    } finally { predictions.close(); rmSync(root, { recursive: true, force: true }); }
  });

  it("bases the next prediction on a message just sent and its reply", async () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-prediction-fresh-"));
    let prompt = "", clock = Date.now();
    // Each guess is a minute apart: well inside the old five-minute cache, clear of the request throttle.
    const predictions = new ComposerPredictions({ root, now: () => (clock += 60_000), provider: async (p) => { prompt = p; return { text: " and check the tests" }; } });
    const inbox = new MemoryInbox();
    try {
      const port = await start(inbox, [captain("change the composer"), assistantText("I can do that.")], predictions);
      const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
      expect((await post(port, JSON.stringify({ session: "s1", draft: "implement it" }), headers, "/api/predict")).status).toBe(200);
      expect(prompt).not.toContain("rename the footer");
      expect((await post(port, JSON.stringify({ session: "s1", text: "rename the footer" }), headers)).status).toBe(200);
      appendFileSync(join(dir!, "s1.jsonl"), assistantText("Renamed it to Colophon.") + "\n");
      expect((await post(port, JSON.stringify({ session: "s1", draft: "now move it" }), headers, "/api/predict")).status).toBe(200);
      expect(prompt).toContain("rename the footer");
      expect(prompt).toContain("Renamed it to Colophon.");
    } finally { predictions.close(); rmSync(root, { recursive: true, force: true }); }
  });

  it("serves the page, sessions and a rendered stream on loopback", async () => {
    const port = await start();
    const page = await get(port, "/");
    expect(page.status).toBe(200);
    expect(page.body).toContain("<title>firstmate</title>");

    const sessions = JSON.parse((await get(port, "/api/sessions")).body);
    expect(sessions.sessions.map((s: { id: string }) => s.id)).toEqual(["s1"]);

    const stream = await get(port, "/api/stream");
    expect(stream.body).toContain("event: session");
    const update = JSON.parse(stream.body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.messages.map((m: { html: string }) => m.html)).toEqual(["<p>hello</p>\n", "<p>Hi, <strong>Captain</strong>.</p>\n"]);
  });

  it("serves a project's thread as a stream of its own, and the list of them", async () => {
    const port = await start();
    expect(JSON.parse((await get(port, "/api/projects")).body)).toEqual({ ready: true, projects: [] });
    await server!.close();
    const transcript = new ClaudeCodeTranscriptSource({ projectDir: dir!, assistantLabel: "firstmate" });
    writeFileSync(join(dir!, "s2.jsonl"), [captain("the logan rotate wheel"), assistantText("Captain, fixed.")].join("\n") + "\n");
    const threads = new ProjectThreads({
      feeds: [{ sessions: () => transcript.listSessions(), read: (id) => transcript.readHistory(id), image: (session, id) => transcript.image(session, id) }],
      projects: threadCatalogue("", []),
    });
    await threads.refresh();
    server = new ConversationViewServer(withProjectThreads(transcript, threads), undefined, undefined, undefined, undefined, undefined, undefined, new ComposerDrafts({ root: join(dir!, "drafts") }));
    const threaded = await server.listen(0);
    await get(threaded, "/");
    viewToken = JSON.parse((await get(threaded, "/api/token")).body).token;
    const list = JSON.parse((await get(threaded, "/api/projects")).body);
    expect(list.projects.map((project: { id: string }) => project.id)).toEqual(["project:logan"]);
    const stream = await get(threaded, "/api/stream?session=project%3Alogan");
    expect(stream.body).toContain('"title":"Logan"');
    const update = JSON.parse(stream.body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.messages.map((message: { role: string }) => message.role)).toEqual(["user", "assistant"]);
    expect((await get(threaded, "/api/stream?session=project%3Anothing")).status).toBe(404);
  });

  it("streams Flyd's own activity for the left column, and not at all without a reader", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-view-activity-"));
    const home = join(dir, "flyd-home");
    mkdirSync(join(home, "logs"), { recursive: true });
    writeFileSync(join(home, "logs", "agenda.log"), `${new Date(Date.now() - 5 * 60_000).toISOString()} scout: watch: 0 must-know\n`);
    writeFileSync(join(dir, "s1.jsonl"), [captain("hello"), assistantText("Hi.")].join("\n") + "\n");
    const source = () => new ClaudeCodeTranscriptSource({ projectDir: dir!, assistantLabel: "firstmate" });
    server = new ConversationViewServer(source(), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, new ActivityReader({ dir: home }));
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    const update = JSON.parse((await get(port, "/api/stream")).body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.leftColumn.now).toEqual([]);
    expect(update.leftColumn.recent).toMatchObject([{ title: "Watched the news for you", line: "Nothing urgent." }]);
    await server.close();

    server = new ConversationViewServer(source());
    const bare = await server.listen(0);
    viewToken = JSON.parse((await get(bare, "/api/token")).body).token;
    const without = JSON.parse((await get(bare, "/api/stream")).body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(without.leftColumn).toBeUndefined();
  });

  it("puts a finished design lab in the left column and the needs list, for his review", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-view-labs-"));
    const home = join(dir, "flyd-home");
    const at = new Date(Date.now() - 5 * 60_000).toISOString();
    saveDomainRun({
      id: "domain-lab", owner: "FirstMate", status: "completed", createdAt: at, updatedAt: at,
      transport: { kind: "firstmate", requestId: "domain-lab" },
      request: { id: "domain-lab", domain: "coding", originalMessage: "make a lab for the hero", intendedOutcome: "Five versions of the landing hero", doneWhen: ["five versions"], createdAt: at, skill: { name: "design-lab", body: "…" } },
      result: { format: "structured", brief: "Five heroes.", detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: ["http://localhost:5173/labs/hero.html"], specialistOutputs: [], raw: [], informationLossRisk: "low" },
    }, join(home, "command"));
    writeFileSync(join(dir, "s1.jsonl"), [captain("hello"), assistantText("Hi.")].join("\n") + "\n");
    server = new ConversationViewServer(new ClaudeCodeTranscriptSource({ projectDir: dir, assistantLabel: "firstmate" }), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, new ActivityReader({ dir: home }));
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    const update = JSON.parse((await get(port, "/api/stream")).body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.leftColumn.semantic).toMatchObject([{ id: "lab:domain-lab", subject: "Five versions of the landing hero", activity: { phase: "ready" }, evidence: [{ kind: "web", ref: "http://localhost:5173/labs/hero.html" }] }]);
    expect(update.show.needs.map((object: { id: string }) => object.id)).toContain("lab:domain-lab");
  });

  it("rejects an unauthenticated stream before exposing artefact data", async () => {
    const port = await start();
    expect((await get(port, "/api/stream", `127.0.0.1:${port}`, false)).status).toBe(403);
  });

  it("streams each note's receipt, and never a warning about notes firstmate left unread: they are Flyd's to chase", async () => {
    const inbox = new MemoryInbox();
    const old = new Date(Date.now() - 12 * 60_000).toISOString();
    inbox.notes = () => [
      { question: { id: "note:1", role: "user" as const, text: "fix the footer", timestamp: old, receipt: "sent" as const }, handoff: "queued" as const, waiting: "Working on it" },
      { question: { id: "note:2", role: "user" as const, text: "and the header", timestamp: old, receipt: "read" as const }, handoff: "taken" as const, waiting: "Working on it" },
    ];
    const port = await start(inbox);
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(viewToken!)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: update")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const update = JSON.parse(body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    const receipts = Object.fromEntries(update.messages.filter((m: { receipt?: string }) => m.receipt).map((m: { id: string; receipt: string }) => [m.id, m.receipt]));
    expect(receipts).toEqual({ "note:1": "sent", "note:2": "read" });
    // Notes left waiting are Flyd's to chase: no unread warning over the composer.
    expect(body).not.toContain("event: unread");
  });

  it("lists a reply's steps in the column's Artefacts once, as the window points to them", async () => {
    const inbox = new MemoryInbox();
    const lines = [captain("hello"), assistantText("Hi, **Captain**.")];
    const old = new Date(Date.parse(JSON.parse(lines[0]!).timestamp) + 500).toISOString();
    const reply = "Captain, fix the aicanetwork.com redirects.\n\n1. In MyKinsta, delete the ^/$ rule.\n2. Then add ^/(.*)$ → https://capfive.com/$1 as a 301.";
    inbox.notes = () => [{
      question: { id: "note:1791720009-eeeeee", role: "user" as const, text: "so what do i do here?", timestamp: old, receipt: "read" as const },
      handoff: "queued" as const,
      waiting: "",
      answer: { id: "note-reply:1791720009-eeeeee", role: "assistant" as const, text: reply, answers: "note:1791720009-eeeeee" },
    }];
    const port = await start(inbox, lines);
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(viewToken!)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: update")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const update = JSON.parse(body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    const cards = update.rail.artefacts.filter((card: { id: string }) => card.id.startsWith("reply:"));
    expect(cards).toEqual([{ id: "reply:note-reply:1791720009-eeeeee", title: "Fix the aicanetwork.com redirects", steps: ["In MyKinsta, delete the ^/$ rule.", "Then add ^/(.*)$ → https://capfive.com/$1 as a 301."] }]);
    const rendered = update.messages.find((m: { id: string }) => m.id === "note-reply:1791720009-eeeeee");
    expect(rendered?.artifact?.title).toBe("Fix the aicanetwork.com redirects");
    expect(rendered?.summary?.html).toContain("2 steps, kept in Artefacts.");
    expect(rendered?.expanded).toBeUndefined();
  });

  it("keeps the newest replies' steps in the column's Artefacts, newest first", async () => {
    const how = (n: number) => assistantText(`Captain, fix site ${n}.\n\n1. Delete rule ${n}.\n2. Add rule ${n}.`);
    const port = await start(undefined, [captain("one"), how(1), captain("two"), how(2), captain("three"), how(3), captain("four"), how(4)]);
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(viewToken!)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: update")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const update = JSON.parse(body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    const titles = update.rail.artefacts.filter((card: { id: string }) => card.id.startsWith("reply:")).map((card: { title: string }) => card.title);
    expect(titles).toEqual(["Fix site 4", "Fix site 3", "Fix site 2"]);
    // The window points only those replies to Artefacts; the oldest is told as text.
    const pointed = update.messages.filter((m: { artifact?: { title: string } }) => m.artifact).map((m: { artifact: { title: string } }) => m.artifact.title);
    expect(pointed).toEqual(["Fix site 2", "Fix site 3", "Fix site 4"]);
    expect(JSON.stringify(update.messages)).not.toContain("Fix site 1</strong>: 2 steps, kept in Artefacts");
  });

  const askedNote = (id: string, text: string, answer: string, timestamp = new Date().toISOString()): Exchange => ({
    question: { id: `note:${id}`, role: "user" as const, text, timestamp, receipt: "read" as const },
    handoff: "queued" as const,
    waiting: "",
    answer: { id: `note-reply:${id}`, role: "assistant" as const, text: answer, answers: `note:${id}` },
  });

  it("asks firstmate for the artefact a note expected but did not get, in Flyd's own words", async () => {
    const inbox = new MemoryInbox();
    inbox.notes = () => [askedNote("1791720009-aaaaaa", "explain the new Flyd commits in an artefact", "The new commits add routine artefacts and tidy the island.")];
    const port = await start(inbox, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(1);
    expect(inbox.sent[0]!.text).toContain("[Flyd is asking for the artefact to note:1791720009-aaaaaa — his note: \"explain the new Flyd commits in an artefact\"");
    expect(inbox.sent[0]!.text).toContain("Flyd: send that as an artefact");
  });

  it("asks for no artefact when the note did not ask for one, or the answer already carries one", async () => {
    const prose = new MemoryInbox();
    prose.notes = () => [askedNote("1791720009-bbbbbb", "so what do i do here?", "Delete the catch-all, then add the general rule.")];
    const prosePort = await start(prose, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(prosePort, "/api/stream");
    expect(prose.sent).toHaveLength(0);

    const steps = new MemoryInbox();
    steps.notes = () => [askedNote("1791720009-cccccc", "explain the redirects in an artefact", "Captain, the redirects:\n\n1. Delete the ^/$ rule.\n2. Add ^/(.*)$ → https://capfive.com/$1 as a 301.")];
    const stepsPort = await start(steps, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(stepsPort, "/api/stream");
    expect(steps.sent).toHaveLength(0);
  });

  it("never asks for an artefact over a note that only mentions one, or Flyd's own chase", async () => {
    const inbox = new MemoryInbox();
    const prose = "Here is the summary of what changed.";
    const alreadyChased = artefactAsk(askedNote("1791720009-zzzzzz", "explain the commits in an artefact", "A summary."));
    inbox.notes = () => [
      askedNote("1791720009-aaaaaa", "explain why the artefact page is blank", prose),
      askedNote("1791720009-bbbbbb", "show me where the artefact went", prose),
      askedNote("1791720009-cccccc", "can you make a note about the artefact feature", prose),
      askedNote("1791720009-dddddd", "write up the artefact problem", prose),
      { question: { id: "note:1791720009-eeeeee", role: "user" as const, text: alreadyChased, timestamp: new Date().toISOString(), receipt: "read" as const }, handoff: "queued" as const, waiting: "", answer: { id: "note-reply:1791720009-eeeeee", role: "assistant" as const, text: "Noted.", answers: "note:1791720009-eeeeee" } },
    ];
    const port = await start(inbox, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(0);
  });

  it("asks for the artefact a note asked as its deliverable, exactly once, and not again when the window reopens", async () => {
    const inbox = new MemoryInbox();
    inbox.notes = () => [askedNote("1791720009-aaaaaa", "pull and check and then explain in an artefact what they do", "They pull, check and explain the commits.")];
    const port = await start(inbox, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(1);
    const chased = inbox.sent[0]!;
    // The chase lands in the transcript too; reopening the window reads it back and asks no more.
    inbox.notes = () => [askedNote("1791720009-aaaaaa", "pull and check and then explain in an artefact what they do", "They pull, check and explain the commits."), { question: chased, handoff: "queued" as const, waiting: "" }];
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(1);
  });

  it("chases at most one missed artefact per pass, so a backlog never arrives as a burst", async () => {
    const inbox = new MemoryInbox();
    inbox.notes = () => [
      askedNote("1791720009-aaaaaa", "explain the new Flyd commits in an artefact", "A short summary."),
      askedNote("1791720009-bbbbbb", "explain the redirect rules in an artefact", "Another short summary."),
    ];
    const port = await start(inbox, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(1);
  });

  it("hides Flyd's own chase for a missed artefact, so no window message reads as his", async () => {
    const inbox = new MemoryInbox();
    const asked = askedNote("1791720009-aaaaaa", "explain the new Flyd commits in an artefact", "The new commits add routine artefacts and tidy the island.");
    inbox.notes = () => [asked];
    const port = await start(inbox, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(1);
    const chase = inbox.sent[0]!;
    // The chase lands in firstmate's inbox; the window reads it back on the next pass.
    inbox.notes = () => [asked, { question: chase, handoff: "queued" as const, waiting: "" }];
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(viewToken!)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: update")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const update = JSON.parse(body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.messages.map((m: { id: string }) => m.id)).not.toContain(chase.id);
    const shown = update.messages.filter((m: { role: string }) => m.role === "user").map((m: { html: string }) => m.html).join("\n");
    expect(shown).not.toContain("send that as an artefact");
    // The Artefacts/Conversations column never shows the chase either.
    expect(update.rail.conversations.map((talk: { id: string }) => talk.id)).not.toContain(chase.id);
    expect(JSON.stringify(update.rail)).not.toContain("send that as an artefact");
  });

  it("does not chase again for a note already chased in an earlier session", async () => {
    const inbox = new MemoryInbox();
    const asked = askedNote("1791720009-aaaaaa", "pull and check and then explain in an artefact what they do", "They pull, check and explain the commits.");
    inbox.notes = () => [asked, { question: { id: "note:1791720009-ffff", role: "user" as const, text: artefactAsk(asked), timestamp: new Date().toISOString(), receipt: "read" as const }, handoff: "queued" as const, waiting: "" }];
    const port = await start(inbox, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(0);
  });

  it("does not chase a note asked for more than a day ago", async () => {
    const inbox = new MemoryInbox();
    const old = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    inbox.notes = () => [askedNote("1791720009-aaaaaa", "explain the commits in an artefact", "A summary.", old)];
    const port = await start(inbox, [captain("hello"), assistantText("Hi, **Captain**.")]);
    await get(port, "/api/stream");
    expect(inbox.sent).toHaveLength(0);
  });

  it("never warns about a note firstmate answered in its own chat, answered formally, or is working on now", async () => {
    const inbox = new MemoryInbox();
    const lines = [
      captain("<task-notification> watcher wake </task-notification>"),
      assistantText("Done, sir: the footer links are fixed and the footer spacing is tighter now."),
      captain("<task-notification> watcher wake </task-notification>"),
      toolUse("Read", { file_path: "/Users/george/Documents/firstmate/state/inbox/1791720003-cccccc.note" }),
    ];
    // Sent early in firstmate's session and left in its inbox: firstmate files a note only once it is done with it.
    const old = new Date(Date.parse(JSON.parse(lines[0]!).timestamp) + 500).toISOString();
    const sent = (id: string, text: string) => ({ question: { id: `note:${id}`, role: "user" as const, text, timestamp: old, receipt: "sent" as const }, handoff: "queued" as const, waiting: "Working on it" });
    inbox.notes = () => [
      sent("1791720001-aaaaaa", "fix the footer links spacing"),
      { ...sent("1791720002-bbbbbb", "rename the pricing tab"), answer: { id: "note-reply:1791720002-bbbbbb", role: "assistant" as const, text: "Renamed it to Plans.", answers: "note:1791720002-bbbbbb" }, waiting: "" },
      sent("1791720003-cccccc", "make the hero image bigger"),
      sent("1791720004-dddddd", "check the contact form"),
    ];
    const port = await start(inbox, lines);
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(viewToken!)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: update")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const update = JSON.parse(body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    const receipts = Object.fromEntries(update.messages.filter((m: { receipt?: string }) => m.receipt).map((m: { id: string; receipt: string }) => [m.id, m.receipt]));
    expect(receipts).toEqual({
      "note:1791720001-aaaaaa": "read",
      "note:1791720002-bbbbbb": "read",
      "note:1791720003-cccccc": "read",
      "note:1791720004-dddddd": "sent",
    });
    // The one note still unread is Flyd's to chase, never a warning to him.
    expect(body).not.toContain("event: unread");
    // The column shows each note's own recorded answer, never a chat paragraph that seemed to be about it.
    const rows = Object.fromEntries(update.rail.conversations.map((talk: { id: string; answer?: string; state?: string }) => [talk.id, [talk.answer, talk.state]]));
    expect(rows["note:1791720001-aaaaaa"]).toEqual([undefined, "done"]);
    expect(rows["note:1791720002-bbbbbb"]).toEqual(["Renamed it to Plans.", "done"]);
    expect(rows["note:1791720004-dddddd"]).toEqual([undefined, "underway"]);
    expect(JSON.stringify(update.rail)).not.toContain("footer links are fixed");
  });

  it("counts a note a crewmate is working on as read by firstmate", () => {
    dir ??= mkdtempSync(join(tmpdir(), "flyd-view-server-"));
    const inbox = new MemoryInbox();
    const old = new Date(Date.now() - 12 * 60_000).toISOString();
    inbox.notes = () => [
      { question: { id: "note:1", role: "user" as const, text: "fix the footer", timestamp: old, receipt: "sent" as const }, handoff: "queued" as const, waiting: "Working on it" },
      { question: { id: "note:2", role: "user" as const, text: "and the header", timestamp: old, receipt: "sent" as const }, handoff: "queued" as const, waiting: "Working on it" },
    ];
    const source = new ClaudeCodeTranscriptSource({ projectDir: dir, inbox, crew: { steps: () => new Map([["note:1", "Running the footer tests"]]) } });
    expect(source.exchanges().map((exchange) => [exchange.question.id, exchange.question.receipt, exchange.waiting])).toEqual([
      ["note:1", "read", "Running the footer tests"],
      ["note:2", "sent", "Working on it"],
    ]);
  });

  it("says over the composer only the stuck coding work George has been told about", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    const since = new Date().toISOString();
    server!.staffView = () => ({
      snapshot: { at: new Date().toISOString(), available: true, readiness: { lock: "free", liveHarness: false, heartbeat: "unknown", canReceive: false }, workers: [], waitingOnHim: [], queued: 0, handoffs: [] },
      concerns: [
        { kind: "handoff_stale", since, key: "b", text: "Still being asked about.", nudgedAt: since },
        { kind: "unreachable", since, key: "c", text: "Nobody has been looking after your coding work for 45 min.", toldAt: since },
      ],
    });
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(viewToken!)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: staff")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    expect(JSON.parse(body.split("event: staff\ndata: ")[1]!.split("\n")[0]!)).toEqual({
      text: "Nobody has been looking after your coding work for 45 min.",
    });
  });

  it("follows the session that holds firstmate's lock, not the one written last", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-live-session-"));
    writeFileSync(join(dir, "live.jsonl"), [captain("fix it"), assistantText("On it.")].join("\n") + "\n");
    writeFileSync(join(dir, "other.jsonl"), [captain("unrelated"), assistantText("Sure.")].join("\n") + "\n");
    utimesSync(join(dir, "live.jsonl"), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    let live: string | undefined = "live";
    const source = new ClaudeCodeTranscriptSource({ projectDir: dir, liveSession: async () => live });
    expect((await source.listSessions()).map((session) => session.id)).toEqual(["live", "other"]);
    live = undefined;
    expect((await source.listSessions()).map((session) => session.id)).toEqual(["other", "live"]);

    // The island's stream ends when another session takes the lock, so it reconnects to that one.
    live = "live";
    server = new ConversationViewServer(source);
    const port = await server.listen(0);
    const ended = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "/api/status", headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: status")) live = "other";
        });
        res.on("end", () => resolve(text));
      });
      req.on("error", reject);
      req.end();
    });
    expect(JSON.parse(ended.split("event: status\ndata: ")[1]!.split("\n")[0]!).session).toBe("live");
  }, 15_000);

  it("ends the live window stream when another session takes the lock, but never one opened on a chosen session", async () => {
    let sessions = [{ id: "live", title: "Live", updatedAt: new Date().toISOString() }];
    const source = {
      assistantLabel: "firstmate",
      canSend: false,
      listSessions: async () => sessions,
      read: async () => ({ messages: [], working: false }),
      follow: (_id: string, onUpdate: (s: { messages: never[]; working: boolean }) => void) => {
        onUpdate({ messages: [], working: false });
        return { close() {} };
      },
      commands: async () => [],
      image: async () => null,
    };
    server = new ConversationViewServer(source as never);
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    const handoff = () => { sessions = [{ id: "other", title: "Other", updatedAt: new Date().toISOString() }]; };
    const watch = (path: string, withinMs: number) => new Promise<{ ended: boolean; text: string }>((resolve) => {
      let settled = false;
      let text = "";
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (ended: boolean) => { if (settled) return; settled = true; clearTimeout(timer); resolve({ ended, text }); };
      const req = request({ host: "127.0.0.1", port, path: `${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(viewToken!)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => { text += chunk; if (text.includes("event: update")) handoff(); });
        res.on("end", () => finish(true));
      });
      req.on("error", () => finish(false));
      timer = setTimeout(() => { req.destroy(); finish(false); }, withinMs);
      req.end();
    });

    // No session chosen: the handoff ends the stream, so the page reconnects to the new live one.
    const live = await watch("/api/stream", 12_000);
    expect(live.ended).toBe(true);
    expect(live.text).toContain("event: session");

    // A session he chose by hand: it stays, whatever holds the lock.
    sessions = [{ id: "live", title: "Live", updatedAt: new Date().toISOString() }];
    const chosen = await watch("/api/stream?session=live", 7_000);
    expect(chosen.ended).toBe(false);
    expect(chosen.text).toContain("event: session");
  }, 25_000);

  it("feeds the island a compact status of the newest session", async () => {
    const port = await start(undefined, [captain("push it"), assistantText("» Pushed to main. Want me to merge the PR?")]);
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "/api/status", headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: status")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const status = JSON.parse(body.split("event: status\ndata: ")[1]!.split("\n")[0]!);
    expect(status).toMatchObject({ session: "s1", working: false, reply: { headline: "Want me to merge the change?", asks: true } });
  });

  it("takes Claude Code's notices in place of macOS notifications: the island rings for one that needs him, the column keeps them", async () => {
    const port = await start();
    const json = { "content-type": "application/json" };
    const hook = JSON.stringify({ hook_event_name: "Notification", session_id: "abc", cwd: "/Users/x/flyd", message: "Claude needs your permission to use Bash", notification_type: "permission_prompt" });
    // A browser page cannot post one: it always names its origin, and cannot send JSON without asking.
    expect((await post(port, hook, { ...json, origin: "https://evil.example" }, "/api/notice")).status).toBe(403);
    expect((await post(port, hook, { "content-type": "text/plain" }, "/api/notice")).status).toBe(415);
    expect((await post(port, "[]", json, "/api/notice")).status).toBe(400);
    expect((await post(port, JSON.stringify({ title: "Nothing to say" }), json, "/api/notice")).status).toBe(400);
    const first = JSON.parse((await post(port, hook, json, "/api/notice")).body);
    expect(first).toMatchObject({ kind: "attention", count: 1 });
    // A second ask in the same words is a new ask, so the island rings for it too.
    const second = JSON.parse((await post(port, hook, json, "/api/notice")).body);
    expect(second).toMatchObject({ kind: "attention", count: 1 });
    expect(second.id).not.toBe(first.id);
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "/api/status", headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: status")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const status = JSON.parse(body.split("event: status\ndata: ")[1]!.split("\n")[0]!);
    expect(status.notice).toEqual({ id: second.id, text: "flyd: Claude needs your permission to use Bash" });
    // The session moved on to waiting for input: the column shows that, quietly.
    await post(port, JSON.stringify({ hook_event_name: "Notification", session_id: "abc", cwd: "/Users/x/flyd", message: "Claude is waiting for your input", notification_type: "idle_prompt" }), json, "/api/notice");
    const stream = await get(port, "/api/stream");
    const update = JSON.parse(stream.body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.rail.notices).toEqual([expect.objectContaining({ kind: "idle", text: "flyd: Claude is waiting for your input" })]);
  });

  it("shows one durable Jev credit warning in the column and island, then removes it after recovery", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-jev-warning-view-"));
    const previous = process.env.FLYD_DIR;
    process.env.FLYD_DIR = join(dir, "provider-health");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const evaluate = (status: number) => evaluatePredicates({}, [{ id: "form", instructions: "Which form?" }], {
      apiKey: "test", fetchFn: async () => new Response(JSON.stringify(status === 200
        ? { answers: { form: { noul: 0.95 } } }
        : { error: { code: "insufficient_credits" } }), { status }),
    });
    const update = async (port: number) => {
      const stream = await get(port, "/api/stream");
      return JSON.parse(stream.body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    };
    const island = (port: number) => new Promise<any>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "/api/status", headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          body += chunk;
          if (!body.includes("event: status\ndata: ")) return;
          req.destroy();
          resolve(JSON.parse(body.split("event: status\ndata: ")[1]!.split("\n")[0]!));
        });
      });
      req.on("error", reject);
      req.end();
    });
    try {
      await evaluate(402);
      const port = await start();
      const first = (await update(port)).rail.notices;
      expect(first).toEqual([expect.objectContaining({ kind: "attention", text: expect.stringContaining("quota or credit is exhausted") })]);
      expect((await island(port)).notice).toEqual({ id: first[0].id, text: first[0].text, category: "provider_health" });
      await evaluate(402);
      expect((await update(port)).rail.notices).toEqual(first);
      // Delivery does not consume a provider incident. A Mac connecting after
      // the ordinary notice window still receives the unresolved warning.
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 120_000);
      expect((await island(port)).notice?.id).toBe(first[0].id);
      clock.mockRestore();
      await evaluate(200);
      expect((await update(port)).rail.notices ?? []).toEqual([]);
      await evaluate(402);
      expect((await island(port)).notice.id).not.toBe(first[0].id);
    } finally {
      warning.mockRestore();
      if (previous === undefined) delete process.env.FLYD_DIR; else process.env.FLYD_DIR = previous;
    }
  });

  it("ships a Notification hook that forwards to Flyd and never fails the hook, even with Flyd down", async () => {
    const hookScript = fileURLToPath(new URL("../../../../bin/claude-notify-to-flyd", import.meta.url));
    const input = JSON.stringify({ hook_event_name: "Notification", session_id: "s9", cwd: "/Users/x/flyd", message: "Claude is waiting for your input", notification_type: "idle_prompt" });
    const run = (url: string) => new Promise<number | null>((resolve) => {
      const child = execFile(hookScript, [], { env: { ...process.env, FLYD_VIEW_URL: url } }, () => undefined);
      child.on("exit", resolve);
      child.stdin!.end(input);
    });
    const port = await start();
    expect(await run(`http://127.0.0.1:${port}`)).toBe(0);
    expect(server!.notices.list()).toEqual([expect.objectContaining({ session: "s9", kind: "idle", project: "flyd" })]);
    await server!.close();
    expect(await run(`http://127.0.0.1:${port}`)).toBe(0);
  });

  it("shows what Flyd knows about the captain's taste, and lets only its own page reword or veto a rule", async () => {
    writeTaste({
      rules: [{ id: "abc12345", text: "No shadows on icon boxes.", scope: "personal", count: 2, projects: [], last: "2026-10-06",
        evidence: [{ quote: "no shadows on the icon boxes", source: "Claude Code", date: "2026-10-06" }] }],
      vetoed: [],
      retired: [{ id: "retired01", text: "Never hard-code an API key.", scope: "personal", count: 1, projects: [],
        evidence: [{ quote: "put the key on the server", source: "Claude Code", date: "2026-10-06" }] }],
      names: {},
    });
    const port = await start();
    const denied = await get(port, "/taste");
    expect(denied.status).toBe(403);
    expect(denied.body).not.toContain("No shadows on icon boxes.");
    const page = await get(port, `/taste?token=${encodeURIComponent(viewToken!)}`);
    expect(page.status).toBe(200);
    expect(page.body).toContain("No shadows on icon boxes.");
    expect(page.body).toContain("no shadows on the icon boxes");
    expect(page.body).toContain("Set aside as too generic");
    expect(page.body).toContain("Never hard-code an API key.");
    expect(page.body).toContain("put the key on the server");
    const token = /data-token="([0-9a-f]+)"/.exec(page.body)![1]!;
    const json = { "content-type": "application/json" };
    const veto = JSON.stringify({ action: "veto", id: "abc12345" });
    expect((await post(port, veto, json, "/api/taste")).status).toBe(403);
    expect((await post(port, veto, { ...json, "x-flyd-view-token": token, origin: "https://attacker.example" }, "/api/taste")).status).toBe(403);
    expect((await post(port, JSON.stringify({ action: "reword", id: "abc12345", text: "Never shadows on icon boxes." }), { ...json, "x-flyd-view-token": token }, "/api/taste")).status).toBe(200);
    expect(readTaste().rules[0]!.text).toBe("Never shadows on icon boxes.");
    expect((await post(port, veto, { ...json, "x-flyd-view-token": token }, "/api/taste")).status).toBe(200);
    expect(readTaste()).toMatchObject({ rules: [], vetoed: [{ id: "abc12345" }] });
    expect((await post(port, veto, { ...json, "x-flyd-view-token": token }, "/api/taste")).status).toBe(404);
    expect((await post(port, JSON.stringify({ action: "reword", id: "retired01", text: "Keep keys on the server." }), { ...json, "x-flyd-view-token": token }, "/api/taste")).status).toBe(200);
    expect(readTaste().retired?.[0]!.text).toBe("Keep keys on the server.");
    expect((await post(port, JSON.stringify({ action: "restore", id: "retired01" }), { ...json, "x-flyd-view-token": token }, "/api/taste")).status).toBe(200);
    expect(readTaste().rules.map((rule) => rule.id)).toContain("retired01");
  });

  it("records more or less like a story in today's news only from its own page, and only for a story the latest edition still numbers so", async () => {
    const scout = mkdtempSync(join(tmpdir(), "view-scout-"));
    const previous = process.env.FLYD_SCOUT_DIR;
    process.env.FLYD_SCOUT_DIR = scout;
    try {
      const url = "https://www.reddit.com/r/Bitcoin/comments/abc/a_story/";
      writeFileSync(join(scout, "edition-latest.json"), JSON.stringify({ date: "2026-10-24", generatedAt: "2026-10-24T06:00:00.000Z", topics: [], items: [{ n: 2, title: "A story", url, source: "r/Bitcoin", topic: "bitcoin", why: "It matters.", kind: "relevant" }] }));
      const port = await start();
      const json = { "content-type": "application/json" };
      const more = JSON.stringify({ n: 2, url, verdict: "more" });
      expect((await post(port, more, json, "/api/scout-feedback")).status).toBe(403);
      expect((await post(port, more, { ...json, "x-flyd-view-token": viewToken!, origin: "https://attacker.example" }, "/api/scout-feedback")).status).toBe(403);
      expect((await post(port, JSON.stringify({ n: 2, url: "https://elsewhere.example/", verdict: "more" }), { ...json, "x-flyd-view-token": viewToken! }, "/api/scout-feedback")).status).toBe(404);
      expect((await post(port, JSON.stringify({ n: 2, url, verdict: "sideways" }), { ...json, "x-flyd-view-token": viewToken! }, "/api/scout-feedback")).status).toBe(400);
      expect(existsSync(join(scout, "feedback.jsonl"))).toBe(false);
      expect((await post(port, more, { ...json, "x-flyd-view-token": viewToken! }, "/api/scout-feedback")).status).toBe(200);
      expect(JSON.parse(readFileSync(join(scout, "feedback.jsonl"), "utf8").trim())).toMatchObject({ verdict: "more", title: "A story", source: "r/Bitcoin" });
    } finally {
      if (previous === undefined) delete process.env.FLYD_SCOUT_DIR;
      else process.env.FLYD_SCOUT_DIR = previous;
      rmSync(scout, { recursive: true, force: true });
    }
  });

  it("accepts only explicit, authenticated usefulness reviews for verified results", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-view-outcome-review-"));
    const local = join(dir, "local-intelligence");
    mkdirSync(local, { recursive: true });
    writeFileSync(join(dir, "s1.jsonl"), [captain("hello"), assistantText("Hi.")].join("\n") + "\n");
    const dbPath = join(local, "intelligence.sqlite");
    const id = "b".repeat(32);
    const now = new Date();
    let evidence = new IntelligenceEventStore({ path: dbPath });
    expect(persistExecutiveDecision(evidence, {
      schema: EXECUTIVE_DECISION_VERSION, decisionId: id, sourceId: "task",
      sourceEventId: "release-verified", disposition: "handle_internally",
      reason: "Independently confirmed", summary: "The requested release has landed.",
      evidenceRefs: ["task:release"], verification: { status: "verified", evidenceRefs: ["github-merge:confirmed"] },
      show: true, notify: false, createdAt: now.toISOString(),
    })).not.toBeNull();
    evidence.close();

    const activity = new ActivityReader({ dir: local });
    server = new ConversationViewServer(
      new ClaudeCodeTranscriptSource({ projectDir: dir, assistantLabel: "firstmate" }),
      undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, activity,
    );
    const port = await server.listen(0);
    viewToken = JSON.parse((await get(port, "/api/token")).body).token;
    activity.refresh();
    expect(activity.current().reviews?.some((item) => item.id === "outcome-review:" + id)).toBe(true);

    const url = "/api/outcome-review";
    const body = JSON.stringify({ decisionId: id, verdict: "not_helpful" });
    const headers = { "content-type": "application/json", "x-flyd-view-token": viewToken! };
    expect((await post(port, body, { "content-type": "application/json" }, url)).status).toBe(403);
    expect((await post(port, body, { ...headers, origin: "https://attacker.example" }, url)).status).toBe(403);
    expect((await post(port, "{", headers, url)).status).toBe(400);
    expect((await post(port, JSON.stringify({ decisionId: id, verdict: "approve" }), headers, url)).status).toBe(400);
    expect((await post(port, JSON.stringify({ decisionId: "a".repeat(32), verdict: "helpful" }), headers, url)).status).toBe(404);

    const accepted = await post(port, body, headers, url);
    expect(accepted.status).toBe(200);
    expect(JSON.parse(accepted.body)).toEqual({ status: "recorded" });
    expect(JSON.parse((await post(port, body, headers, url)).body)).toEqual({ status: "already_recorded" });

    evidence = new IntelligenceEventStore({ path: dbPath });
    expect(evidence.readSource(OUTCOME_REVIEW_SOURCE)).toHaveLength(1);
    expect(outcomeReviews(evidence).get(id)?.verdict).toBe("not_helpful");
    evidence.close();
    activity.refresh();
    expect(activity.current().reviews?.some((item) => item.id === "outcome-review:" + id)).toBe(false);
  });

  it("lists no slash commands for a read-only conversation", async () => {
    const port = await start();
    expect(JSON.parse((await get(port, "/api/commands")).body)).toEqual({ commands: [] });
  });

  it("rejects requests carrying a foreign Host header", async () => {
    const port = await start();
    expect((await get(port, "/api/sessions", "attacker.example")).status).toBe(403);
  });

  it("delivers the captain's message only from its own page", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    const token = tokenOf((await get(port, "/")).body);
    expect(token).toHaveLength(48);
    const json = { "content-type": "application/json" };
    const body = JSON.stringify({ session: "s1", text: "run the flyd viewer" });

    expect((await post(port, body, json)).status).toBe(403);
    expect((await post(port, body, { ...json, "x-flyd-view-token": "0".repeat(48) })).status).toBe(403);
    expect((await post(port, body, { ...json, "x-flyd-view-token": token, origin: "https://attacker.example" })).status).toBe(403);
    expect((await post(port, body, { "content-type": "text/plain", "x-flyd-view-token": token })).status).toBe(415);
    expect((await post(port, JSON.stringify({ session: "s1", text: "  " }), { ...json, "x-flyd-view-token": token })).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "../x", text: "hi" }), { ...json, "x-flyd-view-token": token })).status).toBe(502);
    expect(inbox.sent).toEqual([]);

    const ok = await post(port, body, { ...json, "x-flyd-view-token": token, origin: `http://127.0.0.1:${port}` });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toMatchObject({ id: "note:1" });
    expect(inbox.sent.map((m) => m.text)).toEqual(["run the flyd viewer"]);

    const stream = await get(port, "/api/stream");
    const update = JSON.parse(stream.body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.order).toEqual([expect.any(String), expect.any(String), "note:1"]);
  });

  it("hands its current token to its own origin so an open tab can recover after a restart", async () => {
    const port = await start(new MemoryInbox());
    const token = tokenOf((await get(port, "/")).body);
    expect(JSON.parse((await get(port, "/api/token")).body)).toEqual({ token });
    expect((await get(port, "/api/token", "attacker.example")).status).toBe(403);
  });

  it("keeps the message box's draft and attachments through a restart of the view, behind its token", async () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-drafts-"));
    const inbox = new MemoryInbox();
    let port = await start(inbox, undefined, undefined, new ComposerDrafts({ root }));
    let token = tokenOf((await get(port, "/")).body);
    const json = { "content-type": "application/json" };
    const draftOf = (p: number, t: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: p, path: "/api/draft?key=latest", headers: { host: `127.0.0.1:${p}`, "x-flyd-view-token": t } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
      });
      req.on("error", reject);
      req.end();
    });

    const picture = JSON.stringify({ mediaType: "image/png", data: PNG });
    expect((await post(port, picture, json, "/api/draft/attachment")).status).toBe(403);
    expect((await post(port, picture, { ...json, "x-flyd-view-token": token, origin: "https://attacker.example" }, "/api/draft/attachment")).status).toBe(403);
    expect((await post(port, JSON.stringify({ mediaType: "text/html", data: PNG }), { ...json, "x-flyd-view-token": token }, "/api/draft/attachment")).status).toBe(400);
    const image = JSON.parse((await post(port, picture, { ...json, "x-flyd-view-token": token }, "/api/draft/attachment")).body) as { id: string };
    const doc = JSON.parse((await post(port, JSON.stringify({ name: "Q3 report.pdf", data: btoa("%PDF-1.3 hello") }), { ...json, "x-flyd-view-token": token }, "/api/draft/attachment")).body) as { id: string };
    const draft = { text: "half a thought about the hero", selectionStart: 6, selectionEnd: 12, savedAt: 1, attachments: [{ id: image.id, mediaType: "image/png" }, { id: doc.id, name: "Q3 report.pdf" }] };
    expect((await post(port, JSON.stringify({ key: "latest", draft }), { ...json, "x-flyd-view-token": token }, "/api/draft")).status).toBe(200);
    expect((await draftOf(port, "0".repeat(48))).status).toBe(403);

    // A new view process: new token, same draft.
    await server!.close();
    port = await start(inbox, undefined, undefined, new ComposerDrafts({ root }));
    token = tokenOf((await get(port, "/")).body);
    expect(JSON.parse((await draftOf(port, token)).body).draft).toEqual({
      ...draft,
      attachments: [{ id: image.id, mediaType: "image/png", data: PNG }, { id: doc.id, name: "Q3 report.pdf", data: btoa("%PDF-1.3 hello") }],
    });

    // Sent: the box is empty and the draft goes.
    expect((await post(port, JSON.stringify({ key: "latest", draft: { text: "", selectionStart: 0, selectionEnd: 0, attachments: [] } }), { ...json, "x-flyd-view-token": token }, "/api/draft")).status).toBe(200);
    expect(JSON.parse((await draftOf(port, token)).body)).toEqual({ draft: null });
    expect(inbox.sent).toEqual([]);
    rmSync(root, { recursive: true, force: true });
  });

  it("offers no message box and refuses sends when the source is read-only", async () => {
    const port = await start();
    const page = (await get(port, "/")).body;
    expect(tokenOf(page)).toBe("");
    expect((await get(port, "/api/token")).status).toBe(200);
    expect((await post(port, JSON.stringify({ session: "s1", text: "hi" }), { "content-type": "application/json" })).status).toBe(405);
  });

  it("serves a pasted transcript image as an image, and nothing for unknown ids", async () => {
    const port = await start(undefined, [captainBlocks([{ type: "text", text: "[Image #1] broken" }, { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } }])]);
    const stream = await get(port, "/api/stream");
    const update = JSON.parse(stream.body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    expect(update.messages[0].html).toBe("<p>broken</p>\n");
    const [id] = update.messages[0].images;

    const image = await get(port, `/api/image?session=s1&id=${encodeURIComponent(id)}`);
    expect(image.status).toBe(200);
    expect(image.type).toBe("image/png");
    expect((await get(port, "/api/image?session=s1&id=t1.9")).status).toBe(404);
    expect((await get(port, `/api/image?session=..%2Fx&id=${encodeURIComponent(id)}`)).status).toBe(404);
  });

  it("keeps open and settled calls out of the column's Artefacts", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-view-server-"));
    writeFileSync(join(dir, "s1.jsonl"), [captain("hello")].join("\n") + "\n");
    const fleet = {
      calls: [{ label: "Pick a color", task: "open", choices: ["Red", "Blue"] }, { label: "Pick a size", task: "settled", choices: ["S", "M"], ledgerOnly: true }],
      live: [], ready: [], landed: [{ label: "Shipped the island", task: "done" }], held: [], next: [],
    };
    const feed = { start() {}, stop() {}, current: () => ({ memories: [], news: [], taste: [], fleet }), onRefresh: () => () => {}, shotPath: () => null };
    server = new ConversationViewServer(new ClaudeCodeTranscriptSource({ projectDir: dir, assistantLabel: "firstmate" }), undefined, undefined, undefined, feed as unknown as ArtefactFeed);
    const port = await server.listen(0);
    const token = JSON.parse((await get(port, "/api/token")).body).token;
    const body = await new Promise<string>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: `/api/stream?token=${encodeURIComponent(token)}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("event: update")) { req.destroy(); resolve(text); }
        });
      });
      req.on("error", reject);
      req.end();
    });
    const update = JSON.parse(body.split("event: update\ndata: ")[1]!.split("\n")[0]!);
    const ids = update.rail.artefacts.map((card: { id: string }) => card.id);
    expect(ids).toContain("landed:landed-done");
    expect(ids.filter((id: string) => id.startsWith("call:"))).toEqual([]);
  });

  it("serves a fleet task's screenshot only with the token and only when the artefact listed it", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-view-server-"));
    writeFileSync(join(dir, "s1.jsonl"), [captain("hello")].join("\n") + "\n");
    const shot = join(dir, "after.png");
    writeFileSync(shot, Buffer.from(PNG, "base64"));
    const feed = { start() {}, stop() {}, current: () => ({ memories: [], news: [], taste: [] }), onRefresh: () => () => {}, shotPath: (task: string, file: string) => (task === "a" && file === "after.png" ? shot : null) };
    server = new ConversationViewServer(new ClaudeCodeTranscriptSource({ projectDir: dir, assistantLabel: "firstmate" }), undefined, undefined, undefined, feed as unknown as ArtefactFeed);
    const port = await server.listen(0);
    const token = JSON.parse((await get(port, "/api/token")).body).token;
    expect((await get(port, "/api/artefact-shot?task=a&file=after.png")).status).toBe(403);
    const image = await get(port, `/api/artefact-shot?task=a&file=after.png&token=${token}`);
    expect(image.status).toBe(200);
    expect(image.type).toBe("image/png");
    expect((await get(port, `/api/artefact-shot?task=a&file=..%2Fs1.jsonl&token=${token}`)).status).toBe(404);
  });

  it("passes pasted images through to the inbox, and accepts an image with no text", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    const token = tokenOf((await get(port, "/")).body);
    const headers = { "content-type": "application/json", "x-flyd-view-token": token };
    const images = [{ mediaType: "image/png", data: PNG }];
    expect((await post(port, JSON.stringify({ session: "s1", text: "", images }), headers)).status).toBe(200);
    expect(inbox.uploads).toEqual(images);
    expect((await post(port, JSON.stringify({ session: "s1", text: "", images: [{ mediaType: 1 }] }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "s1", text: "  ", images: [] }), headers)).status).toBe(400);
  });

  it("passes dropped documents through to the inbox, and accepts a document with no text", async () => {
    const inbox = new MemoryInbox();
    const port = await start(inbox);
    const token = tokenOf((await get(port, "/")).body);
    const headers = { "content-type": "application/json", "x-flyd-view-token": token };
    const files = [{ name: "brief.pdf", data: Buffer.from("%PDF-1.3").toString("base64") }];
    expect((await post(port, JSON.stringify({ session: "s1", text: "", files }), headers)).status).toBe(200);
    expect(inbox.documents).toEqual(files);
    expect((await post(port, JSON.stringify({ session: "s1", text: "", files: [{ name: 1, data: "" }] }), headers)).status).toBe(400);
    expect((await post(port, JSON.stringify({ session: "s1", text: " ", files: [] }), headers)).status).toBe(400);
  });
});

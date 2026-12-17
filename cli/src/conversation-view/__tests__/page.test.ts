// @vitest-environment happy-dom
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Objective } from "../../command/cos/types.js";
import type { DomainRun } from "../../command/types.js";
import { renderPage } from "../page.js";
import { switchboard, type Switchboard } from "../switchboard.js";

// Runs the real page script against a fake server: the EventSource stream and fetch
// responses are scripted by each test.

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly listeners = new Map<string, (event: { data: string }) => void>();
  closed = false;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: { data: string }) => void): void {
    this.listeners.set(type, listener);
  }
  close(): void {
    this.closed = true;
  }
  emit(type: string, data: unknown): void {
    this.listeners.get(type)?.({ data: JSON.stringify(data) });
  }
}

let sendResponse: { status: number; body: Record<string, unknown> };
let sent: Array<Record<string, unknown>>;
let cleared: Array<Record<string, unknown>>;
let talkEntries: unknown[] = [];
let teamTalk: unknown[] = [];
let board: Switchboard = { requests: [] };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

function load(search = "", html = renderPage({ assistantLabel: "Flyd", sendToken: "a".repeat(48) })): void {
  window.history.replaceState(null, "", `/${search}`);
  const body = /<body([^>]*)>([\s\S]*)<\/body>/.exec(html)!;
  const token = /data-send-token="([^"]*)"/.exec(body[1]!)?.[1];
  if (token) document.body.setAttribute("data-send-token", token); else document.body.removeAttribute("data-send-token");
  const fresh = /data-new-session="([^"]+)"/.exec(body[1]!)?.[1];
  if (fresh) document.body.setAttribute("data-new-session", fresh); else document.body.removeAttribute("data-new-session");
  document.body.innerHTML = body[2]!.replace(/<script>[\s\S]*<\/script>/, "");
  // The theme script in <head> first, then the page's own, as a browser runs them.
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(code!)();
}

let themeSaves: unknown[] = [];
let macDark = false;

type Shown = { id: string; role: string; html: string } & Record<string, unknown>;

function open(sessionId: string, messages: Shown[], extra: Record<string, unknown> = {}): FakeEventSource {
  const stream = FakeEventSource.instances.at(-1)!;
  stream.emit("session", { id: sessionId, title: sessionId, assistantLabel: "Flyd", ...extra });
  stream.emit("update", { order: messages.map((m) => m.id), messages, working: false });
  return stream;
}

async function type(text: string): Promise<void> {
  const input = document.getElementById("input") as HTMLTextAreaElement;
  input.value = text;
  input.dispatchEvent(new Event("input"));
  document.getElementById("composer")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await settle();
}

const intervals: Array<ReturnType<typeof setInterval>> = [];
const texts = (selector: string): string[] => Array.from(document.querySelectorAll(selector)).map((node) => (node.textContent ?? "").trim());
const mounted = (id: string): HTMLElement => document.getElementById(id)!;

beforeEach(() => {
  localStorage.clear();
  themeSaves = [];
  macDark = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("dark") && macDark, media: query, addEventListener() {}, removeEventListener() {} }));
  sessionStorage.clear();
  FakeEventSource.instances = [];
  sent = [];
  cleared = [];
  sendResponse = { status: 200, body: { id: "note:1", timestamp: "2026-10-05T20:01:00.000Z" } };
  vi.stubGlobal("EventSource", FakeEventSource);
  const realSetInterval = globalThis.setInterval;
  vi.stubGlobal("setInterval", (...args: Parameters<typeof setInterval>) => {
    const id = realSetInterval(...args);
    intervals.push(id);
    return id;
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/clear") {
      cleared.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return json({ ok: true });
    }
    if (url === "/api/send") {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return json(sendResponse.body, sendResponse.status);
    }
    if (url === "/api/theme") {
      themeSaves.push(JSON.parse(String(init?.body)));
      return json({ ok: true });
    }
    if (url === "/api/commands") return json({ commands: [{ name: "claude-api", description: "Claude API reference" }, { name: "design-review", description: "Designer QA" }] });
    if (String(url).startsWith("/api/cos-talk")) return json({ entries: talkEntries });
    if (String(url).startsWith("/api/cos-teams")) return json({ teams: teamTalk });
    if (String(url).startsWith("/api/switchboard")) return json(board);
    return json({ token: "a".repeat(48) });
  }));
  window.scrollTo = () => {};
});

afterEach(() => {
  intervals.splice(0).forEach((id) => clearInterval(id));
  vi.unstubAllGlobals();
});

describe("a reply with a list over the chat's limit", () => {
  it("stops a kind of message Flyd raised from the message itself, and puts it back, in one tap each", async () => {
    load();
    await settle();
    const calls: unknown[] = [];
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== "/api/noticed") return real(url, init);
      calls.push(JSON.parse(String(init?.body)));
      return json({});
    }));
    const stream = open("latest", [
      { id: "a1", role: "assistant", html: "<p>An answer.</p>" },
      { id: "noticed:n1", role: "assistant", html: "<p>The permit is due today.</p>", noticed: "due" },
    ]);
    const stop = () => document.querySelector<HTMLButtonElement>(".stop-noticed")!;
    expect(texts(".stop-noticed")).toEqual(["Stop telling me this kind of thing"]);
    stop().click();
    await settle();
    expect(texts(".stop-noticed")).toEqual(["Stopped. Start again"]);
    // A redraw keeps what he chose.
    stream.emit("update", { order: ["a1", "noticed:n1"], messages: [{ id: "noticed:n1", role: "assistant", html: "<p>The permit is due today.</p>", noticed: "due", timestamp: "2027-03-10T09:00:00Z" }], working: false });
    expect(texts(".stop-noticed")).toEqual(["Stopped. Start again"]);
    stop().click();
    await settle();
    expect(calls).toEqual([{ action: "stop", kind: "due" }, { action: "start", kind: "due" }]);
  });

  it("leads with the summary and keeps the whole reply openable under it, across updates", async () => {
    load();
    await settle();
    const reply = {
      id: "a1", role: "assistant", folded: true,
      html: "<ol><li>Site 1</li><li>Site 54</li></ol>",
      summary: { html: "<p>All 54 items are in Artefacts.</p>", source: "flyd" },
    };
    const stream = open("one", [reply]);
    const whole = () => document.querySelector<HTMLDetailsElement>(".msg details")!;
    expect(texts(".msg .body")).toEqual(["All 54 items are in Artefacts."]);
    expect(whole().textContent).toContain("Site 54");
    expect(whole().open).toBe(false);

    whole().open = true;
    whole().dispatchEvent(new Event("toggle"));
    stream.emit("update", { order: ["a1"], messages: [reply], working: false });
    expect(document.querySelectorAll(".msg details")).toHaveLength(1);
    expect(whole().open).toBe(true);
  });
});

describe("typing / in the main message box", () => {
  const typeSlash = async (text: string) => {
    const input = mounted("input") as HTMLTextAreaElement;
    input.value = text;
    input.dispatchEvent(new Event("input"));
    await settle();
  };
  const key = (name: string) => {
    const event = new KeyboardEvent("keydown", { key: name, cancelable: true });
    mounted("input").dispatchEvent(event);
    return event.defaultPrevented;
  };

  it("suggests clear first for /cl and fills the box with it on Tab instead of sending", async () => {
    load();
    await settle();
    open("s1", []);
    await settle();
    await typeSlash("/cl");
    expect(mounted("commands").hidden).toBe(false);
    expect(texts("#commands .name")).toEqual(["/clear", "/claude-api"]);
    expect(key("Tab")).toBe(true);
    expect((mounted("input") as HTMLTextAreaElement).value).toBe("/clear ");
    expect(mounted("commands").hidden).toBe(true);
    expect(cleared).toEqual([]);
  });

  it("sends a typed /clear on Enter so it clears the window", async () => {
    load();
    await settle();
    open("s1", []);
    await settle();
    await typeSlash("/clear");
    key("Enter");
    await settle();
    expect((mounted("input") as HTMLTextAreaElement).value).not.toBe("/clear ");
    expect(cleared).toEqual([{ session: "s1" }]);
  });

  it("does not offer clear in a project thread", async () => {
    load();
    await settle();
    open("project:flyd", []);
    await settle();
    await typeSlash("/cl");
    expect(texts("#commands .name")).toEqual(["/claude-api"]);
  });

  it("lists everything for a bare /, moves with the arrows and closes on Escape", async () => {
    load();
    await settle();
    open("s1", []);
    await settle();
    await typeSlash("/");
    expect(texts("#commands .name")).toEqual(["/clear", "/claude-api", "/design-review"]);
    key("ArrowDown");
    expect(texts("#commands .selected .name")).toEqual(["/claude-api"]);
    key("Escape");
    expect(mounted("commands").hidden).toBe(true);
  });
});

describe("the Chief of Staff tab", () => {
  const stamp = (minutesAgo: number): string => new Date(Date.now() - minutesAgo * 60_000).toISOString();

  it("shows the talk as one plain two-sided thread, oldest first, with a long reply collapsed until asked for", async () => {
    const whole = "The deal list leaks contact emails. ".repeat(20).trim();
    talkEntries = [{
      // The reader hands entries newest first; the thread reads oldest to newest.
      at: stamp(5), lastAt: stamp(1), project: "Logan",
      turns: [{ who: "flyd", at: stamp(5), words: { text: "Fix the footer." } },
        { who: "cos", at: stamp(1), words: { text: "Footer fixed.", more: undefined }, initiated: true }],
      outcome: { state: "done", label: "Done" },
    }, {
      at: stamp(30), lastAt: stamp(20), project: "CapFive",
      turns: [{ who: "flyd", at: stamp(30), words: { text: "Check the site is safe." } },
        { who: "cos", at: stamp(20), words: { text: "The deal list leaks…", more: whole } }],
      outcome: { state: "done", label: "Done" },
    }];
    load();
    await settle();
    expect(mounted("panel-talk").hidden).toBe(true);
    (mounted("tab-talk") as HTMLElement).click();
    await settle();
    expect(mounted("panel-talk").hidden).toBe(false);
    expect(mounted("panel-graph").hidden).toBe(true);
    expect(mounted("tab-talk").getAttribute("aria-selected")).toBe("true");
    // Time order, the newest at the bottom; the project and request named once per change of topic.
    expect(texts(".talk-topic")).toEqual(["CapFive — Check the site is safe", "Logan — Fix the footer"]);
    expect(texts(".talk .talk-text")).toEqual(["Check the site is safe.", "The deal list leaks…", "Fix the footer.", "Footer fixed."]);
    // Flyd's words are the main chat's grey bubble, the Chief of Staff's its plain right-hand text.
    expect(texts(".talk-group.user .msg.user .talk-text")).toEqual(["Check the site is safe.", "Fix the footer."]);
    expect(texts(".talk-group.assistant .msg.assistant .talk-text")).toEqual(["The deal list leaks…", "Footer fixed."]);
    // Every message is headed with who said it to whom (FLYD-37: a side alone did not say who was talking).
    expect(texts("#talk .msg .talk-name")).toEqual(["Flyd → Chief of Staff", "Chief of Staff → Flyd", "Flyd → Chief of Staff", "Chief of Staff → Flyd"]);
    // One small time under each group, and none of the old cards, states or badges.
    expect(document.querySelectorAll(".talk-group").length).toBe(4);
    expect(document.querySelectorAll(".talk-group > .talk-when").length).toBe(4);
    for (const old of [".thread", ".turn", ".outcome", ".outcome-state", ".turn-who", ".dot"]) expect(document.querySelector(`#talk ${old}`)).toBeNull();
    const more = document.querySelector(".talk-more") as HTMLButtonElement;
    expect(more.textContent).toBe("more");
    more.click();
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(more.textContent).toBe("less");
    expect(texts(".talk-group.assistant .talk-text")[0]).toBe(whole);
    (mounted("tab-graph") as HTMLElement).click();
    expect(mounted("panel-graph").hidden).toBe(false);
    talkEntries = [];
  });

  it("says the Chief of Staff's closing words as its own message and names a topic only when it changes", async () => {
    talkEntries = [{
      at: stamp(10), lastAt: stamp(2),
      turns: [{ who: "flyd", at: stamp(10), words: { text: "Look into the slow deploy. It takes minutes." } }],
      outcome: { state: "done", label: "Done", words: { text: "It was the image build." } },
    }];
    load();
    await settle();
    (mounted("tab-talk") as HTMLElement).click();
    await settle();
    expect(texts(".talk-topic")).toEqual(["Look into the slow deploy"]);
    expect(texts(".talk .talk-text")).toEqual(["Look into the slow deploy. It takes minutes.", "It was the image build."]);
    expect(texts(".talk-group.assistant .talk-text")).toEqual(["It was the image build."]);
    talkEntries = [];
  });

  it("names FirstMate apart from the Chief of Staff, heads a hand-off with its brief, and names direct work as the Chief of Staff's talk with FirstMate", async () => {
    talkEntries = [{
      at: stamp(40), lastAt: stamp(30), project: "flyd", direct: true,
      turns: [{ who: "flyd", at: stamp(40), words: { text: "Tidy the settings page." } },
        { who: "firstmate", at: stamp(30), words: { text: "Tidied." } }],
      outcome: { state: "done", label: "Done" },
    }, {
      at: stamp(20), lastAt: stamp(5), project: "flyd", topic: "Review the Flyd mobile app and report on usability.",
      turns: [{ who: "flyd", at: stamp(20), words: { text: "yes - flyd app" } },
        { who: "cos", at: stamp(18), words: { text: "Started on it" }, initiated: true },
        { who: "firstmate", at: stamp(10), words: { text: "Stuck: waiting on a login" }, initiated: true },
        { who: "firstmate", at: stamp(9), words: { text: "A pull request is ready" }, initiated: true },
        { who: "cos", at: stamp(5), words: { text: "Done: the review is in." }, initiated: true }],
      outcome: { state: "done", label: "Done" },
    }];
    load();
    await settle();
    (mounted("tab-talk") as HTMLElement).click();
    await settle();
    // George's short words are not a topic; the brief's outcome is.
    expect(texts(".talk-topic")).toEqual(["flyd — Tidy the settings page", "flyd — Review the Flyd mobile app and report on usability"]);
    expect(texts("#talk .msg .talk-name")).toEqual([
      "Chief of Staff → FirstMate", "FirstMate → Chief of Staff",
      "Flyd → Chief of Staff", "Chief of Staff → Flyd", "FirstMate → Chief of Staff", "FirstMate → Chief of Staff", "Chief of Staff → Flyd",
    ]);
    talkEntries = [];
  });
});

describe("the Teams tab", () => {
  const stamp = (minutesAgo: number): string => new Date(Date.now() - minutesAgo * 60_000).toISOString();

  it("shows each team's talk with the Chief of Staff in the same bubbles, grouped by team", async () => {
    teamTalk = [{
      team: "coding", name: "FirstMate",
      turns: [{ who: "cos", at: stamp(30), work: "a", project: "Logan", words: { text: "Fix the footer." } },
        { who: "team", at: stamp(20), work: "a", project: "Logan", words: { text: "Footer fixed." } }],
    }, {
      team: "life", name: "Life",
      turns: [{ who: "cos", at: stamp(10), work: "b", words: { text: "Look into the slow deploy. Report back." } }],
    }];
    load();
    await settle();
    (mounted("tab-teams") as HTMLElement).click();
    await settle();
    expect(mounted("panel-teams").hidden).toBe(false);
    expect(mounted("panel-talk").hidden).toBe(true);
    expect(mounted("tab-teams").getAttribute("aria-selected")).toBe("true");
    expect(texts("#teams .talk-team")).toEqual(["FirstMate", "Life"]);
    expect(texts("#teams .talk-project")).toEqual(["Logan"]);
    expect(texts("#teams .talk-topic")).toEqual([]);
    expect(texts("#teams .msg .talk-name")).toEqual(["Chief of Staff → FirstMate", "FirstMate → Chief of Staff", "Chief of Staff → Life"]);
    // The team is the grey bubble, the Chief of Staff the plain text, as in the Chief of Staff tab.
    expect(texts("#teams .msg.user .talk-text")).toEqual(["Footer fixed."]);
    expect(texts("#teams .msg.assistant .talk-text")).toEqual(["Fix the footer.", "Look into the slow deploy. Report back."]);
    (mounted("tab-graph") as HTMLElement).click();
    expect(mounted("panel-teams").hidden).toBe(true);
    expect(mounted("panel-graph").hidden).toBe(false);
    teamTalk = [];
  });

  it("names Flyd, not the Chief of Staff, on work Flyd gave a team itself", async () => {
    teamTalk = [{
      team: "creative", name: "Design Mate",
      turns: [{ who: "cos", at: stamp(30), work: "a", direct: true, words: { text: "Redesign the landing page." } },
        { who: "team", at: stamp(20), work: "a", direct: true, words: { text: "Three directions are ready." } }],
    }];
    load();
    await settle();
    (mounted("tab-teams") as HTMLElement).click();
    await settle();

    expect(texts("#teams .msg .talk-name")).toEqual(["Flyd → Design Mate", "Design Mate → Flyd"]);
    teamTalk = [];
  });

  it("names the speaker and destination on every message, even two in a row from one side, with the work status but no duplicate brief title", async () => {
    teamTalk = [{
      team: "coding", name: "FirstMate",
      turns: [
        { who: "flyd", at: stamp(30), work: "a", words: { text: "Check why the build is slow." } },
        { who: "cos", at: stamp(25), work: "a", words: { text: "Inspect the repository and report back." } },
        // Flyd and the team share the left side: only the names tell them apart.
        { who: "team", at: stamp(20), work: "a", status: "working", words: { text: "The worker has started and is still investigating." } },
        { who: "team", at: stamp(15), work: "a", status: "working", words: { text: "Found it: the cache is cold." } },
      ],
    }];
    load();
    await settle();
    (mounted("tab-teams") as HTMLElement).click();
    await settle();

    expect(texts("#teams .msg .talk-name")).toEqual(["Flyd → Chief of Staff", "Chief of Staff → FirstMate", "FirstMate → Chief of Staff", "FirstMate → Chief of Staff"]);
    expect(texts("#teams .talk-status")).toEqual(["Working"]);
    expect(texts("#teams .talk-topic")).toEqual([]);
    expect(texts("#teams .talk-text")).toEqual(["Check why the build is slow.", "Inspect the repository and report back.", "The worker has started and is still investigating.", "Found it: the cache is cold."]);
    teamTalk = [];
  });
});

describe("the Switchboard's shipped end", () => {
  const base = { revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), origin: { surface: "view" }, flydNotes: "", contextRefs: [], status: "done", runs: ["r1"], reportIds: [] };
  it("is green only when FirstMate left a closing note; absent or non-string notes never throw", () => {
    const { requests } = switchboard([
      { ...base, id: "a", words: "clear the chat window", closedNote: "Closed by Firstmate: shipped" },
      { ...base, id: "b", words: "tidy the sidebar" },
      { ...base, id: "c", words: "fix the footer", closedNote: 42 },
    ] as unknown as Objective[]);
    const end = (id: string) => requests.find((request) => request.objectiveId === id)!.end;
    expect(end("a")).toBe("shipped");
    expect(end("b")).not.toBe("shipped");
    expect(end("c")).not.toBe("shipped");
  });
});

describe("the Switchboard tab", () => {
  it("draws the newest request above older work in a different state", async () => {
    const now = Date.now();
    const at = (hoursAgo: number): string => new Date(now - hoursAgo * 3_600_000).toISOString();
    const make = (id: string, words: string, hoursAgo: number): Objective => ({
      id, revision: 1, createdAt: at(hoursAgo), updatedAt: at(hoursAgo), origin: { surface: "chat" },
      words, flydNotes: "", contextRefs: [], status: "done", runs: [], reportIds: [],
    } as Objective);
    const older = make("obj-older", "Inspect the older request.", 2);
    older.status = "working";
    older.brief = { team: "coding", outcome: "Inspect the older request.", doneWhen: [], decisions: { comesBack: [], settledByPolicy: [] } };
    older.runs = ["domain-older"];
    older.plan = [{ key: "r1", team: "coding", outcome: "Inspect the older request.", doneWhen: [], state: "dispatched", attempt: 1, ref: "domain-older", validFor: 1 }];
    const latest = make("obj-latest", "Inspect the latest request.", 1);
    latest.status = "working";
    const olderRun: DomainRun = {
      id: "domain-older", owner: "FirstMate", status: "working", createdAt: at(2), updatedAt: at(2),
      transport: { kind: "native", requestId: "domain-older" },
      request: { id: "domain-older", domain: "coding", originalMessage: "Inspect the older request.", intendedOutcome: "Inspect the older request.", doneWhen: [], createdAt: at(2) },
    };
    board = switchboard([older, latest], [olderRun], now);
    load();
    await settle();
    open("s1", []);
    await settle();
    const box = mounted("board");
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 520 });
    (mounted("tab-board") as HTMLElement).click();
    await settle();

    expect(Array.from(document.querySelectorAll("#board .label")).map((node) => node.firstChild?.textContent)).toEqual(["Latest request", "Older request"]);
    // A row that was sent says which model did it; one never sent names none.
    expect(Array.from(document.querySelectorAll("#board .label")).map((node) => node.querySelector(".model")?.textContent ?? "")).toEqual(["", "model not recorded"]);
    board = { requests: [] };
  });

  it("sits beside the unchanged team picture and draws where each real request went, one cord each", async () => {
    const now = Date.now();
    const at = (hoursAgo: number): string => new Date(now - hoursAgo * 3_600_000).toISOString();
    const objective = (id: string, words: string, fields: Partial<Objective>): Objective => ({
      id, revision: 1, createdAt: at(30), updatedAt: at(2), origin: { surface: "view" }, words, flydNotes: "", contextRefs: [],
      status: "done", runs: [], reportIds: [], ...fields,
    } as Objective);
    const coding = { team: "coding", outcome: "Do it", doneWhen: [], decisions: { settledByPolicy: [], comesBack: [] } } as unknown as Objective["brief"];
    board = switchboard([
      objective("obj-shipped", "clear the chat window", {
        brief: coding, runs: ["r1", "r2"], parked: { at: at(5), reason: "Acceptance shortfall: Not shown in the running app.", failure: true },
        closedNote: "Closed by Firstmate: typed /clear shipped",
      }),
      objective("obj-waiting", "ok thats cleanX. let’s get it out.", {
        createdAt: at(20), status: "needs_george", brief: coding, runs: ["r3"],
        waitingOn: { reportId: "rep-1", kind: "question", question: "Deploy CleanX to production now?", options: ["Deploy now", "Wait"], at: at(10) },
      }),
      objective("obj-dropped", "why am i still getting nonsense cards?", { createdAt: at(40), status: "cancelled" }),
      objective("obj-old", "something from last month", { createdAt: at(24 * 30) }),
    ], [], now);
    load();
    await settle();
    open("s1", []);
    await settle();
    const box = mounted("board");
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 520 });
    // The team picture stays the first view; the Switchboard is one tab over.
    expect(texts(".tabs .tab")).toEqual(["Team", "Switchboard", "Chief of Staff", "Teams", "People"]);
    expect(mounted("panel-graph").hidden).toBe(false);
    expect(mounted("panel-board").hidden).toBe(true);
    expect(document.querySelector("#org-diagram svg")).not.toBeNull();
    (mounted("tab-board") as HTMLElement).click();
    await settle();
    expect(mounted("panel-board").hidden).toBe(false);
    expect(mounted("panel-graph").hidden).toBe(true);
    expect(mounted("tab-board").getAttribute("aria-selected")).toBe("true");
    // From the records: last week's three requests, the month-old one left out.
    expect(mounted("board-title").textContent).toBe("Where 3 requests went");
    // Where they stand is named under the title, each in its cord's colour; the right column is only the end dots.
    expect(mounted("board-finding").textContent).toBe("The Chief of Staff checked 1 and accepted none. 1 closed by FirstMate as shipped all the same, 1 waiting on you and 1 dropped.");
    expect(Array.from(document.querySelectorAll("#board-finding b")).map((node) => node.className)).toEqual(["end-shipped", "end-you", "end-dropped"]);
    const labels = Array.from(document.querySelectorAll("#board .label")).map((node) => node.firstChild?.textContent ?? "");
    expect(labels.sort()).toEqual(["Clear the chat window", "Ok thats cleanX", "Why am i still getting nonsense cards?"]);
    expect(document.querySelectorAll("#board .cord")).toHaveLength(3);
    expect(document.querySelectorAll("#board .cord.end-shipped")).toHaveLength(1);
    const waiting = Array.from(document.querySelectorAll('#board .cord[data-request="obj-waiting"], #board .socket[data-request="obj-waiting"], #board .bead[data-request="obj-waiting"]'));
    expect(waiting.length).toBeGreaterThan(2);
    expect(waiting.every((node) => node.classList.contains("end-you"))).toBe(true);
    expect(document.querySelectorAll('#board .bead[data-request="obj-shipped"]')).toHaveLength(2);
    expect(texts("#board .node")).toEqual(expect.arrayContaining(["FirstMate 2", "No team 1", "Accepted 0", "Not accepted 1"]));
    expect(texts("#board .node").some((text) => text.startsWith("Dropped") || text.startsWith("Waiting on you"))).toBe(false);
    // Pointing at a request lights its whole cord and dims the rest; clicking keeps it open with the picture's own detail.
    const label = Array.from(document.querySelectorAll("#board .label")).find((node) => node.firstChild?.textContent === "Ok thats cleanX")!;
    label.dispatchEvent(new Event("mouseenter"));
    expect(document.querySelector("#board svg")!.classList.contains("focus")).toBe(true);
    expect(document.querySelector('#board .cord[data-request="obj-waiting"]')!.classList.contains("on")).toBe(true);
    expect(document.querySelector('#board .cord[data-request="obj-shipped"]')!.classList.contains("on")).toBe(false);
    label.dispatchEvent(new Event("click"));
    label.dispatchEvent(new Event("mouseleave"));
    expect(texts("#board-detail h2")).toEqual(["Ok thats cleanX"]);
    expect(texts("#board-detail .ask > p")).toEqual(["Deploy CleanX to production now?"]);
    expect(texts("#board-detail .choice-option")).toEqual(["Deploy now", "Wait"]);
    // The phone's grouped list carries the same requests.
    expect(texts("#board-list .board-group")).toEqual(["1 closed by FirstMate as shipped", "1 waiting on you", "1 dropped"]);
    expect(texts("#board-list .board-facts")).toEqual(["FirstMate, 2 attempts, not accepted. Model not recorded.", "FirstMate, 1 attempt, not judged yet. Model not recorded.", "Never briefed."]);
    (mounted("tab-graph") as HTMLElement).click();
    expect(mounted("panel-graph").hidden).toBe(false);
    expect(mounted("panel-board").hidden).toBe(true);
    board = { requests: [] };
  });

  it("holds still under the pointer: lighting a cord only recolours it, and new records wait until the pointer leaves", async () => {
    const now = Date.now();
    const objective = (id: string, words: string, hoursAgo: number): Objective => ({
      id, revision: 1, createdAt: new Date(now - hoursAgo * 3_600_000).toISOString(), updatedAt: new Date(now).toISOString(),
      origin: { surface: "view" }, words, flydNotes: "", contextRefs: [], status: "cancelled", runs: [], reportIds: [],
    } as Objective);
    board = switchboard([objective("obj-a", "fix the login page", 3), objective("obj-b", "tidy the news feed", 5)], [], now);
    const polls: Array<() => void> = [];
    const realSetInterval = setInterval;
    vi.stubGlobal("setInterval", (fn: () => void, ms?: number) => {
      if (ms === 20000) polls.push(fn);
      return realSetInterval(fn, ms);
    });
    load();
    await settle();
    open("s1", []);
    await settle();
    const pointer = (el: Element, type: string, pointerType: string) => { const ev = new Event(type); Object.defineProperty(ev, "pointerType", { value: pointerType }); el.dispatchEvent(ev); };
    const box = mounted("board");
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 520 });
    (mounted("tab-board") as HTMLElement).click();
    await settle();
    const picture = box.querySelector("svg")!;
    expect(mounted("board-title").textContent).toBe("Where 2 requests went");

    // Sweeping across every cord and label lights each in turn without drawing the picture again.
    pointer(box, "pointerenter", "mouse");
    for (const node of Array.from(box.querySelectorAll(".hit, .label"))) {
      node.dispatchEvent(new Event("mouseenter"));
      expect(box.querySelector("svg")).toBe(picture);
      expect(picture.querySelector(`.cord.on[data-request="${node.getAttribute("data-request")}"]`)).not.toBeNull();
      node.dispatchEvent(new Event("mouseleave"));
    }
    // Slipping into the gap between two cords keeps the last one lit for a moment rather than flashing the whole picture.
    expect(picture.classList.contains("focus")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(picture.classList.contains("focus")).toBe(false);

    // A refresh that brings a new request while the pointer is on the picture waits until it leaves.
    board = switchboard([objective("obj-a", "fix the login page", 3), objective("obj-b", "tidy the news feed", 5), objective("obj-c", "draft the launch note", 1)], [], now);
    polls.forEach((poll) => poll());
    await settle();
    expect(box.querySelector("svg")).toBe(picture);
    expect(mounted("board-title").textContent).toBe("Where 2 requests went");
    pointer(box, "pointerleave", "mouse");
    expect(box.querySelector("svg")).not.toBe(picture);
    expect(mounted("board-title").textContent).toBe("Where 3 requests went");

    // A touch tap never holds the picture back.
    pointer(box, "pointerenter", "touch");
    const drawn = box.querySelector("svg");
    board = switchboard([objective("obj-a", "fix the login page", 3)], [], now);
    polls.forEach((poll) => poll());
    await settle();
    expect(box.querySelector("svg")).not.toBe(drawn);
    expect(mounted("board-title").textContent).toBe("Where 1 request went");

    board = { requests: [] };
  });
});

describe("the Switchboard never shows a blank board", () => {
  const now = Date.now();
  const at = (hoursAgo: number): string => new Date(now - hoursAgo * 3_600_000).toISOString();
  const objective = (id: string, words: string, fields: Partial<Objective>): Objective => ({
    id, revision: 1, createdAt: at(30), updatedAt: at(2), origin: { surface: "view" }, words, flydNotes: "", contextRefs: [],
    status: "done", runs: [], reportIds: [], ...fields,
  } as Objective);
  const recent = (): Switchboard => switchboard([objective("obj-new", "tidy the sidebar", { status: "cancelled" })], [], now);
  // The switchboard read answers per token; everything else goes to the shared fake server.
  const serve = (answer: (token: string) => Response, token = "a".repeat(48)): string[] => {
    const asked: string[] = [];
    const shared = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      asked.push(String(url));
      if (String(url).startsWith("/api/switchboard")) return answer(new URL(String(url), "http://x").searchParams.get("token") ?? "");
      if (url === "/api/token") return json({ token });
      return shared(url, init);
    }));
    return asked;
  };
  const openBoard = async (): Promise<void> => {
    load();
    await settle();
    open("s1", []);
    await settle();
    const box = mounted("board");
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 520 });
    (mounted("tab-board") as HTMLElement).click();
    await settle();
  };
  afterEach(() => { board = { requests: [] }; });

  it("says nothing is in flight and lists the latest finished requests when the week is empty", async () => {
    board = switchboard([
      objective("obj-month", "clear the chat window", { createdAt: at(24 * 20), closedNote: "Closed by Firstmate: shipped", runs: ["r1"] }),
      objective("obj-waiting", "deploy it?", { createdAt: at(24 * 30), status: "needs_george" }),
    ], [], now);
    expect(board.requests).toEqual([]);
    await openBoard();
    expect(mounted("board-title").textContent).toBe("Nothing in flight right now");
    expect(mounted("board-empty").hidden).toBe(false);
    expect(mounted("board-empty").querySelector("p")!.textContent).toBe("No requests in the last week. The latest to finish:");
    expect(texts("#board-empty .board-finished b")).toEqual(["Clear the chat window"]);
    expect(texts("#board-empty .board-finished span")[0]).toMatch(/^Closed by FirstMate as shipped, asked /);
    expect(document.querySelector("#board svg")).toBeNull();
  });

  it("shows an error with a Reload button when the read fails, and the board once it answers again", async () => {
    let down = true;
    serve(() => (down ? json({ error: "boom" }, 500) : json(recent())));
    await openBoard();
    expect(mounted("board-empty").hidden).toBe(false);
    expect(mounted("board-empty").querySelector("p")!.textContent).toBe("Couldn't reach Flyd to read the requests. Trying again.");
    expect(texts("#board-empty .board-reload")).toEqual(["Reload"]);
    down = false;
    (mounted("tab-graph") as HTMLElement).click();
    (mounted("tab-board") as HTMLElement).click();
    await settle();
    expect(mounted("board-empty").hidden).toBe(true);
    expect(mounted("board-title").textContent).toBe("Where 1 request went");
    expect(document.querySelectorAll("#board .cord")).toHaveLength(1);
  });

  it("fetches a fresh token when Flyd restarted with a new one, and says so with Reload when that fails", async () => {
    const fresh = "b".repeat(48);
    const asked = serve((token) => (token === fresh ? json(recent()) : json({ error: "missing or wrong token" }, 403)), fresh);
    await openBoard();
    expect(asked).toContain("/api/token");
    expect(asked.filter((url) => url.startsWith("/api/switchboard")).at(-1)).toContain("token=" + fresh);
    expect(mounted("board-empty").hidden).toBe(true);
    expect(mounted("board-title").textContent).toBe("Where 1 request went");

    serve(() => json({ error: "missing or wrong token" }, 403), "a".repeat(48));
    await openBoard();
    expect(mounted("board-empty").querySelector("p")!.textContent).toBe("This page is older than Flyd's last restart, so it can't read the requests.");
    expect(texts("#board-empty .board-reload")).toEqual(["Reload"]);
    expect(mounted("board-title").textContent).toBe("");
  });
});

describe("the one screen", () => {
  it("is the conversation, its message box and the organisation, and nothing else", () => {
    const html = renderPage({ assistantLabel: "Flyd", sendToken: "a".repeat(48) });
    for (const id of ['id="stream"', 'id="composer"', 'id="input"', 'id="org-diagram"', 'id="org-bar"']) expect(html).toContain(id);
    expect(html).not.toMatch(/<header/);
    expect(html).not.toMatch(/bare/i);
    expect(html).not.toContain("Original view");
    expect(html).not.toContain('id="theme"');
    expect(html).not.toContain('id="prefs"');
    expect(html).not.toContain('id="rail"');
  });

  it("follows the Mac's appearance until a theme is chosen, and a chosen theme wins", async () => {
    macDark = true;
    load();
    await settle();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(themeSaves).toEqual([]);

    macDark = false;
    load();
    await settle();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    // His choice is kept by the server, so a page on a new port (empty browser storage) still shows it.
    load("", renderPage({ assistantLabel: "Flyd", sendToken: "a".repeat(48), theme: "dark" }));
    await settle();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(themeSaves).toEqual([]);
  });

  it("hands a theme only this browser remembers to the server once", async () => {
    localStorage.setItem("flyd-view-theme", "dark");
    load();
    await settle();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(themeSaves).toEqual([{ theme: "dark" }]);
  });

  it("runs the page Core serves under tsx, where inlined functions carry __name", async () => {
    const page = join(dirname(fileURLToPath(import.meta.url)), "..", "page.ts");
    const render = `import { renderPage } from ${JSON.stringify(page)}; process.stdout.write(renderPage({ assistantLabel: "Flyd", sendToken: "${"a".repeat(48)}" }));`;
    const html = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", render], { encoding: "utf8" });
    load("", html);
    await settle();
    open("latest", [{ id: "u1", role: "user", html: "<p>hello</p>" }]);
    expect(document.querySelectorAll(".msg")).toHaveLength(1);
  });

  it("draws the stream in order, changes a message in place and drops one the stream no longer has", async () => {
    load();
    await settle();
    expect(FakeEventSource.instances.at(-1)!.url).toContain("/api/stream?token=");
    const stream = open("latest", [
      { id: "u1", role: "user", html: "<p>Build the page</p>" },
      { id: "a1", role: "assistant", html: "<p>On it.</p>" },
    ]);
    expect(texts(".msg .body")).toEqual(["Build the page", "On it."]);
    const first = document.querySelector(".msg.assistant");
    stream.emit("update", { order: ["u1", "a1", "a2"], messages: [{ id: "a1", role: "assistant", html: "<p>On it, now.</p>" }, { id: "a2", role: "assistant", html: "<p>Done.</p>" }], working: false });
    expect(document.querySelector(".msg.assistant")).toBe(first);
    expect(texts(".msg .body")).toEqual(["Build the page", "On it, now.", "Done."]);
    stream.emit("update", { order: ["a2"], messages: [], working: false });
    expect(texts(".msg .body")).toEqual(["Done."]);
  });

  it("shows Flyd's own reading where it replaces relayed words, and the reply as written otherwise", async () => {
    load();
    await settle();
    open("latest", [
      { id: "a1", role: "assistant", html: "<p>staff words</p>", summary: { html: "<p>Flyd's reading</p>", source: "flyd" } },
      { id: "a2", role: "assistant", html: "<p>The whole reply.</p>", summary: { html: "<p>A model's gist</p>", source: "claude" } },
    ]);
    expect(texts(".msg .body")).toEqual(["Flyd's reading", "The whole reply."]);
  });

  it("shows a waiting line under his message, and a failed one as failed", async () => {
    load();
    await settle();
    open("latest", [{ id: "u1", role: "user", html: "<p>hi</p>", waiting: "Flyd is looking" }, { id: "u2", role: "user", html: "<p>again</p>", waiting: "That failed", waitingFailed: true }]);
    expect(texts(".msg .line")).toEqual(["Flyd is looking", "That failed"]);
    expect(document.querySelectorAll(".msg .line.failed")).toHaveLength(1);
  });

  it("offers no message box on a read-only view", async () => {
    load("", renderPage({ assistantLabel: "Flyd" }));
    await settle();
    open("latest", []);
    expect(mounted("composer").hidden).toBe(true);
  });
});

describe("the message box", () => {
  it("shows his message at once, sends it to the session with its scope, and swaps it for the delivered note", async () => {
    load();
    await settle();
    const stream = open("project:flyd", [], { title: "Flyd" });
    await type("Ship it");
    expect(sent).toEqual([{ session: "project:flyd", text: "Ship it", scope: "Flyd", images: [], files: [] }]);
    expect(texts(".msg.pending")).toEqual(["Ship it"]);
    stream.emit("update", { order: ["note:1"], messages: [{ id: "note:1", role: "user", html: "<p>Ship it</p>" }], working: false });
    expect(document.querySelectorAll(".msg.pending")).toHaveLength(0);
    expect(texts(".msg .body")).toEqual(["Ship it"]);
  });

  it("treats a typed /clear in general chat as the clear: posts to /api/clear, not /api/send, and leaves the window empty with no /clear bubble", async () => {
    load();
    await settle();
    open("window:abc", [{ id: "ask:1", role: "user", html: "<p>ok that's one, and the others?</p>" }]);
    expect(texts(".msg .body")).toEqual(["ok that's one, and the others?"]);
    await type(" /CLEAR ");
    expect(cleared).toEqual([{ session: "window:abc" }]);
    expect(sent).toEqual([]);
    expect(texts(".msg .body")).toEqual([]);
    expect(document.querySelectorAll(".msg.pending")).toHaveLength(0);
  });

  it("sends /clear in a project thread as an ordinary message", async () => {
    load();
    await settle();
    open("project:flyd", [], { title: "Flyd" });
    await type("/clear");
    expect(cleared).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it("sends general chat with no project scope", async () => {
    load();
    await settle();
    open("window:abc", []);
    await type("Hello");
    expect(sent[0]).toMatchObject({ session: "window:abc", scope: "" });
  });

  it("gives his words back and says so when the send fails", async () => {
    load();
    await settle();
    open("latest", []);
    sendResponse = { status: 500, body: { error: "Flyd is down" } };
    await type("Hello");
    expect(document.querySelectorAll(".msg.pending")).toHaveLength(0);
    expect((mounted("input") as HTMLTextAreaElement).value).toBe("Hello");
    expect(mounted("problem").textContent).toBe("Not sent: Flyd is down");
  });

  it("sends nothing for an empty box", async () => {
    load();
    await settle();
    open("latest", []);
    await type("   ");
    expect(sent).toEqual([]);
  });

  it("attaches a pasted image with a removable chip and sends it with the message", async () => {
    load();
    await settle();
    open("latest", []);
    const file = new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" });
    const paste = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    paste.clipboardData = { files: [file] };
    mounted("input").dispatchEvent(paste);
    await settle();
    expect(document.querySelectorAll(".attachment img")).toHaveLength(1);
    await type("see this");
    expect(sent[0]!.images).toEqual([expect.objectContaining({ mediaType: "image/png" })]);
    expect(document.querySelectorAll(".attachment")).toHaveLength(0);
  });

  it("attaches a dropped document under its own name, and says why a file was refused", async () => {
    load();
    await settle();
    open("latest", []);
    const drop = new Event("drop", { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
    drop.dataTransfer = { files: [new File(["%PDF"], "brief.pdf"), new File(["MZ"], "tool.exe")] };
    document.body.dispatchEvent(drop);
    await settle();
    expect(texts(".attachment")).toEqual(["brief.pdf✕"]);
    expect(mounted("problem").textContent).toContain("tool.exe can't be attached");
    await type("here");
    expect(sent[0]!.files).toEqual([expect.objectContaining({ name: "brief.pdf" })]);
  });

  it("sends on Enter and leaves Shift+Enter for a new line", async () => {
    load();
    await settle();
    open("latest", []);
    const input = mounted("input") as HTMLTextAreaElement;
    input.value = "line one";
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }));
    await settle();
    expect(sent).toEqual([]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle();
    expect(sent).toHaveLength(1);
  });
});

describe("what a reply asks him", () => {
  it("answers a question under its reply with one tap, sent to where that question's answer always went", async () => {
    load();
    await settle();
    open("latest", [{ id: "a1", role: "assistant", html: "<p>Which one?</p>", choice: { question: "Which one?", options: ["Red", "Blue"], replyTo: "a1", session: "latest" } }]);
    const [red] = Array.from(document.querySelectorAll<HTMLButtonElement>(".choice-option"));
    red!.click();
    await settle();
    expect(sent).toEqual([{ session: "latest", text: "Red", replyTo: "a1", questionText: "Which one?" }]);
    expect(texts(".choice-done")).toEqual(["Sent: Red"]);
  });

  it("asks several questions together and sends the answers as one reply", async () => {
    load();
    await settle();
    open("latest", [{ id: "a1", role: "assistant", html: "<p>Two things</p>", choice: { question: "Two things", options: [], replyTo: "a1", session: "latest", steps: [{ question: "Colour?", options: ["Red", "Blue"] }, { question: "Size?", options: ["S", "L"] }] } }]);
    const go = document.querySelector<HTMLButtonElement>(".choice-go")!;
    expect(go.disabled).toBe(true);
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>(".choice-option"));
    options[1]!.click();
    options[2]!.click();
    expect(go.disabled).toBe(false);
    go.click();
    await settle();
    expect(sent[0]).toMatchObject({ replyTo: "a1", text: "1. Colour? Blue\n2. Size? S" });
  });
});

describe("push-to-talk, scrawl and deep links from Flyd.app", () => {
  it("shows the words as they are heard and sends them on release, after what was typed", async () => {
    load();
    await settle();
    open("latest", []);
    const input = mounted("input") as HTMLTextAreaElement;
    input.value = "Remember:";
    const voice = (window as unknown as { flydVoice: Record<string, (text?: string) => void> }).flydVoice;
    voice.start!();
    expect(mounted("composer").classList.contains("listening")).toBe(true);
    voice.draft!("buy milk");
    expect(input.value).toBe("Remember: buy milk");
    voice.transcribing!();
    expect(mounted("composer").classList.contains("transcribing")).toBe(true);
    voice.send!("buy milk and eggs");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent[0]).toMatchObject({ text: "Remember: buy milk and eggs" });
    expect(mounted("composer").classList.contains("listening")).toBe(false);
  });

  it("restores what was typed when nothing was heard", async () => {
    load();
    await settle();
    open("latest", []);
    const input = mounted("input") as HTMLTextAreaElement;
    input.value = "half a thought";
    const voice = (window as unknown as { flydVoice: Record<string, (text?: string) => void> }).flydVoice;
    voice.start!();
    voice.draft!("noise");
    voice.cancel!("Nothing heard");
    expect(input.value).toBe("half a thought");
    expect(mounted("problem").textContent).toBe("Nothing heard");
  });

  it("waits for the conversation to load before sending a spoken message, rather than dropping it", async () => {
    load();
    await settle();
    const voice = (window as unknown as { flydVoice: Record<string, (text?: string) => void> }).flydVoice;
    voice.start!();
    voice.send!("hello there");
    open("latest", []);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(sent[0]).toMatchObject({ text: "hello there" });
  });

  it("attaches a native Scrawl to the box once, with its pointer", async () => {
    load();
    await settle();
    open("latest", []);
    const scrawl = (window as unknown as { flydScrawl: (path: string, data: string) => boolean }).flydScrawl;
    expect(scrawl("/tmp/a.mov", "AAAA")).toBe(true);
    expect(scrawl("/tmp/a.mov", "AAAA")).toBe(true);
    expect((mounted("input") as HTMLTextAreaElement).value).toBe("[scrawl: /tmp/a.mov]");
    expect(document.querySelectorAll(".attachment img")).toHaveLength(1);
    await type((mounted("input") as HTMLTextAreaElement).value);
    expect(sent[0]!.images).toEqual([{ mediaType: "image/png", data: "AAAA" }]);
  });
});

describe("the organisation", () => {
  const nodes = [
    { id: "flyd", label: "Flyd", state: "blocked", parent: "" },
    { id: "objective_1", label: "Onboarding email", state: "blocked", parent: "flyd", objectiveId: "obj-1", blocker: "Waiting for your decision.", decision: { question: "Send it to everyone?", options: ["Everyone", "New sign-ups"], reportId: "rep-1" } },
    { id: "team_1_coding", label: "FirstMate", state: "blocked", parent: "objective_1", team: "coding", objectiveId: "obj-1" },
    { id: "run_1", label: "Wire up the email", state: "delegated", parent: "team_1_coding", team: "coding", objectiveId: "obj-1", evidenceUrl: "https://example.com/pr/1" },
    { id: "run_2", label: "Write the copy", state: "working", parent: "team_1_coding", team: "coding", objectiveId: "obj-1" },
  ];

  it("stands alone as Flyd when nothing runs", async () => {
    load();
    await settle();
    open("latest", []);
    expect(mounted("org-bar").getAttribute("aria-label")).toBe("Organisation, nothing running");
    expect(document.querySelectorAll("#org-dots .dot")).toHaveLength(1);
  });

  it("says each node's state in words for anyone not looking at the picture, and folds to one dot per run", async () => {
    load();
    await settle();
    const stream = open("latest", []);
    stream.emit("organisation", { nodes, mermaid: "flowchart LR\n  flyd[\"Flyd\"]" });
    expect(texts("#org-list li")).toEqual([
      "George, at the top",
      "Flyd: 1 waiting for an answer · 2 in hand",
      "Onboarding email: waiting for an answer. Send it to everyone?",
      "Chief of Staff: hands the work to the teams",
      "FirstMate: 2 things on the go",
      "FirstMate, Write the copy: working",
      "FirstMate, Wire up the email: waiting to start",
      "Design Mate: free",
      "Librarian: free",
      "Life: free",
    ]);
    expect(Array.from(document.querySelectorAll<HTMLElement>("#org-dots .dot")).map((dot) => dot.dataset.state)).toEqual(["delegated", "working"]);
    expect(mounted("org-bar").getAttribute("aria-label")).toBe("Organisation: 1 waiting to start, 1 working");
  });

  it("opens a node on a deep link and shows what it waits on, with its result link", async () => {
    load();
    await settle();
    const stream = open("latest", []);
    stream.emit("organisation", { nodes, mermaid: "" });
    expect((window as unknown as { flydOpen: (id: string) => boolean }).flydOpen("run_1")).toBe(true);
    expect(mounted("org-detail").textContent).toContain("Wire up the email");
    expect(mounted("org-detail").textContent).toContain("waiting to start");
    expect(mounted("org-detail").querySelector("a")!.getAttribute("href")).toBe("https://example.com/pr/1");
    expect(mounted("org").classList.contains("open")).toBe(true);
  });

  it("answers the decision a blocked goal waits on from the node, through the decision path", async () => {
    load();
    await settle();
    const stream = open("latest", []);
    stream.emit("organisation", { nodes, mermaid: "" });
    (window as unknown as { flydOpen: (id: string) => boolean }).flydOpen("obj-1");
    expect(texts("#org-detail .choice-option")).toEqual(["Everyone", "New sign-ups"]);
    document.querySelector<HTMLButtonElement>("#org-detail .choice-option")!.click();
    await settle();
    expect(sent[0]).toMatchObject({ session: "latest", text: "Everyone", domainRun: "obj-1", expectedReportId: "rep-1", questionText: "Send it to everyone?" });
    expect(texts("#org-detail p")).toContain("Sent: Everyone");
  });

  it("opens Noticed, News, System, Week, People and Settings from a slim left rail beside Chat, which is where it is", async () => {
    load();
    await settle();
    const links = Array.from(document.querySelectorAll(".screen > nav.dock a"));
    expect(links.map((a) => a.textContent)).toEqual(["Chat", "Noticed", "News", "System", "Week", "People", "Settings"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/", "/noticed", "/more?place=news", "/more?place=machines", "/more?place=week", "/?open=people", "/settings"]);
    expect(links[0]!.getAttribute("aria-current")).toBe("page");
    expect(links.slice(1).every((a) => a.querySelector("svg") && !a.hasAttribute("aria-current"))).toBe(true);
  });

  it("leads from Flyd's own node to the week, the machines, the news and the projects", async () => {
    load();
    await settle();
    open("latest", []);
    (window as unknown as { flydOpen: (id: string) => boolean }).flydOpen("flyd");
    expect(Array.from(document.querySelectorAll("#org-detail .places a")).map((a) => a.getAttribute("href"))).toEqual(["/more?place=week", "/more?place=machines", "/more?place=news", "/more?place=threads"]);
  });

  it("is the list itself: what waits for an answer, each team's job and each piece of work are said once, in plain words", async () => {
    load();
    await settle();
    const stream = open("latest", []);
    const at = new Date(Date.now() - 12 * 60_000).toISOString();
    stream.emit("organisation", { nodes: nodes.map((n) => n.id.startsWith("run_") ? { ...n, updatedAt: at } : n)});
    const said = Array.from(document.querySelectorAll("#org-diagram svg text")).map((t) => t.textContent);
    expect(said).toContain("Onboarding email");
    expect(said).toContain("Send it to everyone?");
    expect(said.filter((t) => t === "Onboarding email")).toHaveLength(1);
    expect(said.join(" ")).not.toMatch(/needs you/i);
    expect(said.some((t) => t?.startsWith("waiting for an answer"))).toBe(true);
    expect(document.querySelector(".diagram .need, .diagram .t-need")).toBeNull();
    expect(said).toContain("George");
    expect(said).toContain("Chief of Staff");
    expect(said.join(" ")).not.toMatch(/orchestrator|\bboard\b/i);
    expect(said).toContain("FirstMate");
    expect(said).toContain("2 things on the go");
    expect(said).toContain("working · 12 min ago");
    expect(said).toContain("waiting to start · 12 min ago");
    expect(said).toContain("free");
    for (const word of ["Board", "Orchestrator", "local", "remote", "Me"]) expect(said).not.toContain(word);
    expect(document.querySelector(".goals")).toBeNull();
  });

  it("only changes the picture when the orchestration changed", async () => {
    load();
    await settle();
    const stream = open("latest", []);
    stream.emit("organisation", { nodes, mermaid: "" });
    const list = document.querySelector("#org-list li");
    stream.emit("organisation", { nodes, mermaid: "" });
    expect(document.querySelector("#org-list li")).toBe(list);
  });

  it("opens and folds on a narrow window from the strip", async () => {
    load();
    await settle();
    open("latest", []);
    mounted("org-bar").click();
    expect(mounted("org").classList.contains("open")).toBe(true);
    expect(mounted("org-bar").getAttribute("aria-expanded")).toBe("true");
    mounted("org-bar").click();
    expect(mounted("org").classList.contains("open")).toBe(false);
  });
});

describe("the stream", () => {
  it("follows the session in the address, and a window's own session across a reload", async () => {
    load("?session=older");
    await settle();
    expect(FakeEventSource.instances.at(-1)!.url).toContain("session=older");
    load("", renderPage({ assistantLabel: "Flyd", sendToken: "a".repeat(48), newSession: "window:one" }));
    await settle();
    expect(FakeEventSource.instances.at(-1)!.url).toContain("session=window%3Aone");
    load("", renderPage({ assistantLabel: "Flyd", sendToken: "a".repeat(48), newSession: "window:two" }));
    await settle();
    expect(FakeEventSource.instances.at(-1)!.url).toContain("session=window%3Aone");
  });

  it("starts clean when the stream moves to another conversation", async () => {
    load();
    await settle();
    open("one", [{ id: "u1", role: "user", html: "<p>first</p>" }]);
    open("two", [{ id: "u9", role: "user", html: "<p>second</p>" }]);
    expect(texts(".msg .body")).toEqual(["second"]);
  });

  it("says when the connection is lost, and reconnects from the oldest message it has drawn", async () => {
    vi.useFakeTimers();
    try {
      load();
      await vi.advanceTimersByTimeAsync(10);
      const stream = open("latest", [{ id: "u1", role: "user", html: "<p>first</p>" }]);
      stream.onerror!();
      expect(mounted("problem").textContent).toBe("reconnecting…");
      await vi.advanceTimersByTimeAsync(1100);
      expect(FakeEventSource.instances.at(-1)!.url).toContain("from=u1");
      expect(texts(".msg .body")).toEqual(["first"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the status line under each of Flyd's replies", () => {
  it("updates in place while Flyd works, ends finished, and never sits under George's own message", async () => {
    load();
    await settle();
    const stream = open("latest", [
      { id: "ask:1", role: "user", html: "<p>Is it open late on Friday?</p>", timestamp: "2026-12-03T10:00:00.000Z" },
      { id: "answer:1", role: "assistant", html: "", answers: "ask:1", status: { text: "Searching the web: gallery hours", state: "working" } },
    ]);
    stream.emit("update", { order: ["ask:1", "answer:1"], working: true, messages: [
      { id: "answer:1", role: "assistant", html: "", answers: "ask:1", status: { text: "Searching the web: gallery hours", state: "working" } },
    ] });
    const line = document.querySelector<HTMLElement>(".msg.assistant > .reply-status")!;
    expect(line.textContent).toBe("Searching the web: gallery hours");
    expect(line.dataset.state).toBe("working");
    expect(line.getAttribute("aria-live")).toBe("polite");
    expect(document.querySelector(".msg.assistant")!.classList.contains("status-only")).toBe(true);
    expect(document.querySelector(".msg.user .reply-status")).toBeNull();
    // The working dots would only repeat it.
    expect(document.getElementById("working")!.hidden).toBe(true);

    stream.emit("update", { order: ["ask:1", "answer:1"], working: true, messages: [
      { id: "answer:1", role: "assistant", html: "", answers: "ask:1", status: { text: "Reading www.gallery.example", state: "working" } },
    ] });
    expect(document.querySelectorAll(".reply-status")).toHaveLength(1);
    expect(document.querySelector(".reply-status")).toBe(line);
    expect(line.textContent).toBe("Reading www.gallery.example");

    stream.emit("update", { order: ["ask:1", "answer:1"], working: false, messages: [
      { id: "answer:1", role: "assistant", html: "<p>Open until 8 pm on Friday.</p>", answers: "ask:1", status: { text: "Read www.gallery.example · finished", state: "done" } },
    ] });
    const reply = document.querySelector<HTMLElement>(".msg.assistant")!;
    expect(reply.classList.contains("status-only")).toBe(false);
    expect(reply.querySelector(".body")!.textContent).toContain("8 pm");
    expect(reply.lastElementChild).toBe(line);
    expect(line.textContent).toBe("Read www.gallery.example · finished");
    expect(line.dataset.state).toBe("done");
  });

  it("shows no line under an older reply stored without a status", async () => {
    load();
    await settle();
    open("latest", [{ id: "a1", role: "assistant", html: "<p>Hello.</p>" }]);
    expect(document.querySelector(".reply-status")).toBeNull();
  });
});


describe("Flyd-owned visual design decisions", () => {
  const tinyPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  const choice = {
    question: "Which direction should the team take?",
    options: [], session: "window:12345678",
    replyTo: "cos:offer:obj-design:report-one",
    objectiveId: "obj-design", expectedReportId: "report-one",
    expectedBriefRevision: 0,
    designReview: { objectiveId: "obj-design" },
  };
  const review = {
    schema: "flyd.design-review.v1", objectiveId: "obj-design",
    runId: "lab-design", labRound: 1, manifestDigest: "b".repeat(64),
    briefRevision: 0, reportId: "report-one", canBuild: true,
    title: "Checkout design", state: "reviewable",
    variants: [1, 2].map(n => ({
      version: n, name: n === 1 ? "Quiet" : "Expressive",
      idea: "Actual rendered markup", quality: "pass",
      desktop: { artifactId: "lab-design:v" + n + ":desktop:abcd", bytes: tinyPng.length },
      phone: { artifactId: "lab-design:v" + n + ":phone:abcd", bytes: tinyPng.length },
    })),
  };

  function studioFetch(live: () => typeof review = () => review): void {
    const fallback = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/design-review?")) return Promise.resolve(json(live()));
      if (String(url) === "/api/design-feedback") {
        sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Promise.resolve(json({ status: "completed", message: "A new design round is now under Flyd." }));
      }
      if (String(url).startsWith("/api/design-artifact?")) return Promise.resolve(
        new Response(tinyPng, { headers: { "content-type": "image/png" } }));
      return fallback(url, init);
    }));
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true, value: vi.fn(() => "blob:flyd-review"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true, value: vi.fn(),
    });
  }
  const offer = () => ({
    id: choice.replyTo, role: "assistant", html: "<p>Make a real choice</p>", choice,
  });

  it("shows the actual PNG choices inside the main Flyd chat and sends a source-bound annotated correction", async () => {
    studioFetch();
    load();
    await settle();
    open("window:12345678", [offer()]);
    await settle();
    expect(texts(".flyd-design-inline-status")).toContain("Real design alternatives · checks passed");
    expect(document.querySelectorAll(".flyd-design-inline-item img")).toHaveLength(2);
    (document.querySelector(".flyd-design-open") as HTMLButtonElement).click();
    await settle();
    expect(document.querySelector(".flyd-design-dialog")).not.toBeNull();
    expect(document.querySelectorAll(".flyd-design-tab")).toHaveLength(5);
    const image = document.querySelector(".flyd-design-photo img") as HTMLImageElement;
    expect(image.alt).toContain("source-verified desktop");
    Object.defineProperty(image, "getBoundingClientRect", {
      configurable: true, value: () => ({ left: 0, top: 0, width: 200, height: 400 }),
    });
    image.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 50, clientY: 100 }));
    const note = document.querySelector(".flyd-design-pin-draft") as HTMLTextAreaElement;
    expect(note).not.toBeNull();
    note.value = "Tighten this headline";
    (document.querySelector(".flyd-design-pin-add") as HTMLButtonElement).click();
    await settle();
    expect(texts(".flyd-design-notes")).toContain(
      "V1 / desktop / 25% across, 25% down: Tighten this headlineRemove");
    (document.querySelector(".flyd-design-revise") as HTMLButtonElement).click();
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      session: choice.session, objectiveId: choice.objectiveId,
      reportId: choice.expectedReportId, runId: "lab-design",
      briefRevision: 0, version: 1, kind: "revise",
      notes: [{ version: 1, device: "desktop", x: 25, y: 25, text: "Tighten this headline" }],
    });
    expect(String(sent[0]!.submissionId)).toMatch(/^[\w-]{8,}$/);
    expect(document.querySelectorAll("a[href*='4747']")).toHaveLength(0);
  });

  it("will not send an old decision when the artifact digest changes", async () => {
    let reads = 0;
    studioFetch(() => ({ ...review, manifestDigest: (++reads === 3 ? "c" : "b").repeat(64) }));
    load(); await settle();
    open("window:12345678", [offer()]); await settle();
    (document.querySelector(".flyd-design-open") as HTMLButtonElement).click();
    await settle();
    (document.querySelector(".flyd-design-choose") as HTMLButtonElement).click();
    await settle();
    expect(sent).toEqual([]);
    expect(document.querySelector(".flyd-design-notice")!.textContent).toContain("versions changed");
  });
});

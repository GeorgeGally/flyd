import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openObjective, mutateObjective } from "../../command/cos/objectives.js";
import type { ToldKind } from "../../command/cos/types.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { CosTalkReader, collapsed, readCosReply, statusTurns } from "../cos-talk.js";

let dir: string;
let home: string;
let commands: string;
const NOW = Date.parse("2026-12-04T12:00:00Z");

function note(sub: "" | "handled", id: string, at: string, requestId: string, body: string): void {
  const target = join(home, "state", "inbox", sub);
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, `${id}.note`), `id=${id}\nat=${at}\nsource=text\nrequest_id=${requestId}\n--\n${body}\n`);
}

function reply(id: string, at: string, body: string): void {
  const target = join(home, "state", "inbox", ".replies");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, id), `id=${id}\nat=${at}\nseq=1\n--\n${body}\n`);
}

function run(id: string, status: string, extra: Record<string, unknown> = {}): void {
  mkdirSync(join(commands, "runs"), { recursive: true });
  writeFileSync(join(commands, "runs", `${id}.json`), JSON.stringify({
    id, status, owner: "FirstMate", createdAt: "2026-12-04T09:00:00Z", updatedAt: "2026-12-04T10:00:00Z",
    request: { id, domain: "coding", originalMessage: "x", intendedOutcome: "x", doneWhen: [], createdAt: "2026-12-04T09:00:00Z", project: { name: "CapFive client site", root: "/p/cap5" } },
    transport: { kind: "firstmate", requestId: id },
    ...extra,
  }));
}

const REQUEST = [
  "FLYD DOMAIN REQUEST",
  "George → Flyd → Chief of Staff → Firstmate → coding workers.",
  "ORIGINAL REQUEST — preserve this wording as authority:",
  "do a security sweep of cap5",
  "CHIEF OF STAFF BRIEF:",
  "Complete a read-only security assessment of the CapFive project and give a verdict.",
  "Flyd project hint: CapFive client site — /p/cap5. Resolve the canonical FirstMate project yourself; this is context, not permission or a binding.",
  "DONE WHEN:",
  "1. A verdict is given.",
].join("\n");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-cos-talk-"));
  home = join(dir, "firstmate");
  commands = join(dir, "command");
  mkdirSync(home);
  process.env.FLYD_COMMAND_DIR = commands;
});

afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  rmSync(dir, { recursive: true, force: true });
});

describe("CosTalkReader", () => {
  it("reads a request, the questions and replies on it, and its outcome, newest conversation first", () => {
    note("handled", "1796337013-1baW5z", "2026-12-03T22:30:13Z", "obj-mx848gd2-8a3f0137-r1", REQUEST);
    note("handled", "1796340000-aaaaaa", "2026-12-04T01:00:00Z", "obj-mx848gd2-8a3f0137-r1:question:7ea8c5b132d7621e3188",
      "FLYD QUESTION FOR ACTIVE DOMAIN RUN obj-mx848gd2-8a3f0137-r1\nThis is Flyd's own note, not George's wording.\n\nFlyd has had no word since 2026-12-03T23:00:00Z. Reply with where it stands.\n\nOriginal outcome: x");
    reply("1796337013-1baW5z", "2026-12-03T22:36:29Z", "status=completed. Not secure yet: the deal list leaks contact emails; fix is a one-line change.");
    note("", "1796341000-bbbbbb", "2026-12-04T10:00:00Z", "domain-11111111-2222-3333-4444-555555555555", "FLYD DOMAIN REQUEST\nORIGINAL REQUEST — preserve this wording as authority:\nTidy the settings page\nFlyd project hint: /Users/x/Documents/flyd/. Resolve the canonical FirstMate project yourself; this is context, not permission or a binding.\nDONE WHEN:\n1. Done.");
    // Flyd's own bookkeeping and George's own messages are not part of this talk.
    note("handled", "1796341500-cccccc", "2026-12-04T10:30:00Z", "flyd-project-threads-abcdef123456", "FLYD NOTE\nbookkeeping");
    note("handled", "1796341600-dddddd", "2026-12-04T10:40:00Z", "desk-00000000-1111-2222-3333-444444444444", "hello from George");
    mkdirSync(join(commands, "objectives"), { recursive: true });
    writeFileSync(join(commands, "objectives", "obj-mx848gd2-8a3f0137.json"), JSON.stringify({
      id: "obj-mx848gd2-8a3f0137", revision: 1, createdAt: "2026-12-03T22:30:00Z", updatedAt: "2026-12-04T10:00:00Z", origin: { surface: "chat" },
      words: "do a security sweep of cap5", flydNotes: "", contextRefs: [], status: "working", runs: [], reportIds: [],
    }));
    run("obj-mx848gd2-8a3f0137-r1", "completed", { result: { brief: "Not secure yet; one fix closes the leak." } });

    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();

    expect(entries).toHaveLength(2);
    // The conversation with the latest word comes first.
    expect(entries[0]!.project).toBe("flyd");
    // No objective: Flyd gave this to FirstMate itself.
    expect(entries[0]!.direct).toBe(true);
    expect(entries[0]!.turns.map((turn) => turn.who)).toEqual(["flyd"]);
    expect(entries[0]!.turns[0]!.words.text).toBe("Tidy the settings page");
    expect(entries[0]!.outcome).toEqual({ state: "waiting", label: "Not picked up yet" });

    const second = entries[1]!;
    expect(second.project).toBe("CapFive client site");
    expect(second.direct).toBeUndefined();
    // Flyd's hand-off opens it, in George's words; the Chief of Staff's brief and its chase of FirstMate are its talk with
    // that team, and FirstMate's reply is named as FirstMate's (FLYD-37).
    expect(second.turns.map((turn) => [turn.who, turn.words.text])).toEqual([
      ["flyd", "do a security sweep of cap5"],
      ["firstmate", "Not secure yet: the deal list leaks contact emails; fix is a one-line change."],
    ]);
    expect(second.topic).toBe("Complete a read-only security assessment of the CapFive project and give a verdict.");
    expect(second.outcome.state).toBe("done");
    expect(second.outcome.label).toBe("Done");
    expect(second.outcome.words?.text).toBe("Not secure yet; one fix closes the leak.");
    // No ids or note jargon reach the words.
    expect(JSON.stringify(entries)).not.toMatch(/obj-mx|domain-1111|1796337013|status=/);
  });

  it("shows Flyd's own notes about a worker task or a decision, and FirstMate's answer to each", () => {
    note("handled", "1796350000-tttttt", "2026-12-04T03:00:00Z", "flyd-task-imogen-run-b0c04f81c0f005aa",
      "FLYD NOTE (request flyd-task-imogen-run-b0c04f81c0f005aa; Flyd's own note, not George's wording)\nTask imogen-run stopped. Find out where it stands.\n\nDONE WHEN:\n1. acted on\n\nRETURN CONTRACT: reply to this note");
    reply("1796350000-tttttt", "2026-12-04T03:01:00Z", "Verified: imogen-run is fine and still running.");
    note("handled", "1796350100-uuuuuu", "2026-12-04T04:00:00Z", "flyd-decision-209c7af3dd6cd00dd9fa93a3ccba8dfb",
      "FLYD NOTE (request flyd-decision-209c7af3dd6cd00dd9fa93a3ccba8dfb; Flyd's own note, not George's wording)\nGeorge's answer to the recorded decision.\n\nGEORGE'S OWN WORDS — preserve this wording as authority:\nrepeat of it\n\nDONE WHEN:\n1. done");

    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();

    expect(entries).toHaveLength(2);
    const decision = entries[0]!;
    expect(decision.turns.map((turn) => [turn.who, turn.words.text])).toEqual([["flyd", "George's answer to the recorded decision."]]);
    const task = entries[1]!;
    expect(task.direct).toBe(true);
    expect(task.turns.map((turn) => [turn.who, turn.words.text])).toEqual([
      ["flyd", "Task imogen-run stopped. Find out where it stands."],
      ["firstmate", "Verified: imogen-run is fine and still running."],
    ]);
    expect(JSON.stringify(entries)).not.toMatch(/RETURN CONTRACT|flyd-task-|OWN WORDS/);
  });

  it("is read-only: a second read of unchanged records gives the same answer and leaves them as they were", () => {
    note("handled", "1796337013-1baW5z", "2026-12-03T22:30:13Z", "domain-aaaaaaaa-bbbb", REQUEST);
    const reader = new CosTalkReader({ home, commandDir: commands, now: () => NOW });
    expect(reader.entries()).toEqual(reader.entries());
  });
});

describe("what the Chief of Staff tells Flyd on its own", () => {
  const told = (id: string, at: string, kind: ToldKind, line: string) => ({ id, at, kind, line });

  it("shows its milestones and FirstMate's own status in the thread, in time order, each under its own name", () => {
    const objective = openObjective({ words: "do a security sweep of cap5", flydNotes: "", origin: { surface: "chat" } });
    const id = objective.id;
    mkdirSync(join(home, "state"), { recursive: true });
    writeFileSync(join(home, "state", "cap5-sweep.status"), [
      "working [at=1796337100]: setup done",
      "done [at=1796340000]: PR https://github.com/o/r/pull/7 checks green",
      "blocked [at=1796341000]: waiting on a login nobody has",
    ].join("\n"));
    mutateObjective(id, (current) => current && ({ ...current, told: [
      told("started:r1:1", "2026-12-03T22:31:00Z", "started", "Started: security sweep of CapFive"),
      told("ready:https://github.com/o/r/pull/7", "2026-12-04T00:00:00Z", "ready", "Ready: security sweep of CapFive, https://github.com/o/r/pull/7"),
    ] }));
    // The request and its run carry the objective's own id.
    note("handled", "1796337013-1baW5z", "2026-12-03T22:30:13Z", `${id}-r1`, REQUEST);
    reply("1796337013-1baW5z", "2026-12-03T22:36:29Z", "status=working. On it; first pass tomorrow.");
    run(`${id}-r1`, "working", { request: { id: `${id}-r1`, domain: "coding", originalMessage: "x", intendedOutcome: "x", doneWhen: [], createdAt: "2026-12-04T09:00:00Z", project: { name: "CapFive client site", root: "/p/cap5" }, contextRefs: ["task:cap5-sweep"] } });

    const entry = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries().find((found) => found.turns[0]?.words.text === "do a security sweep of cap5")!;
    const said = entry.turns.map((turn) => [turn.who, turn.initiated === true, turn.words.text]);
    expect(said).toEqual([
      ["flyd", false, "do a security sweep of cap5"],
      ["cos", true, "Started: security sweep of CapFive"],
      ["firstmate", false, "On it; first pass tomorrow."],
      ["firstmate", true, "Stuck: waiting on a login nobody has"],
      // Firstmate's pull request line is the same pull request the Chief of Staff already told, so it is said once.
      ["cos", true, "Ready: security sweep of CapFive, https://github.com/o/r/pull/7"],
    ]);
    const times = entry.turns.map((turn) => Date.parse(turn.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(JSON.stringify(entry)).not.toMatch(/obj-|1796337013/);
  });

  it("reads every retry of one request as one thread: no repeated ask, each 'Trying again' once, each reply once", () => {
    // The exact records behind the repeats George saw on 2026-12-04: one request tried three times (r1, r1-2, r1-3).
    const objective = openObjective({ words: "fix the graph layout", flydNotes: "", origin: { surface: "chat" } });
    const id = objective.id;
    const brief = "In the Flyd project, fix the layout bug in the current graph in the conversation view’s right-side panel. First inspect the rendered UI and identify the actual cause of the overflow; then make the smallest targeted change that lets the complete graph view fit within one screen at the viewport where the issue occurs, without making the graph hard to read or use.";
    const ask = (retry: boolean) => [
      "FLYD DOMAIN REQUEST", "ORIGINAL REQUEST — preserve this wording as authority:", "fix the graph layout",
      "CHIEF OF STAFF BRIEF:", brief, "",
      ...(retry ? ["Your earlier result is attached as prior work; keep what still holds.", "", "Last attempt: Use the failure evidence to select a different internal approach, then verify against done_when."] : []),
      "Flyd project hint: Flyd UI — /Users/radarboy3000/Documents/flyd. Resolve the canonical FirstMate project yourself; this is context, not permission or a binding.",
      "DONE WHEN:", "1. The overflow cause is identified.",
    ].join("\n");
    const first = "The right-hand graph now fits on one screen. Cause: the graph SVG (.diagram, width 100%, height auto) in the two-thirds column grew taller than the viewport (reproduced at 1440x800, 1280x720 and 1512x860, page height 1110/988/1165 over the window). Fix in PR https://github.com/GeorgeGally/flyd/pull/409: max-height calc(100dvh - 181px) on the wide layout in cli/src/conversation-view/page/chat-style.ts. Merged; Flyd restarted on it.";
    const second = "Independently re-checked on the live running Flyd (127.0.0.1:4818, restarted on merged main) in real Chrome at 1440x800: the graph (.diagram) spans y=108 to y=727 (619px tall), the key is present, and the page scroll height equals the window height (800 = 800), so nothing clips and nothing scrolls.";
    const third = "Re-verified in the running Flyd (127.0.0.1:4818, merged main incl. PR https://github.com/GeorgeGally/flyd/pull/409) in real Chrome at 1440x800, measured from the page: graph svg bottom at 727px, document scrollHeight 800 = clientHeight 800 (no scroll, no clipping); tabs News, System, Week present; key reads Working, Waiting to start, Finished, Stuck; 20 graph dots drawn; reply-status element present.";
    note("handled", "1796391942-lEKSPN", "2026-12-04T13:45:42Z", `${id}-r1`, ask(false));
    reply("1796391942-lEKSPN", "2026-12-04T17:01:33Z", JSON.stringify({ status: "completed", brief: first }));
    note("handled", "1796403707-gauxel", "2026-12-04T17:01:47Z", `${id}-r1-2`, ask(true));
    reply("1796403707-gauxel", "2026-12-04T17:03:24Z", JSON.stringify({ status: "completed", brief: second }));
    note("handled", "1796403825-5mtYuy", "2026-12-04T17:03:45Z", `${id}-r1-3`, ask(true));
    reply("1796403825-5mtYuy", "2026-12-04T17:04:59Z", JSON.stringify({ status: "completed", brief: third }));
    for (const runId of [`${id}-r1`, `${id}-r1-2`, `${id}-r1-3`]) run(runId, "completed", { result: { brief: third } });
    mutateObjective(id, (current) => current && ({ ...current, told: [
      told("ready:https://github.com/GeorgeGally/flyd/pull/409", "2026-12-04T17:01:38.051Z", "ready", "Ready: In the Flyd project, fix the layout bug in the current, https://github.com/GeorgeGally/flyd/pull/409"),
      told("started:r1:2", "2026-12-04T17:01:47.387Z", "again", "Trying again: In the Flyd project, fix the layout bug in the current"),
      told("started:r1:3", "2026-12-04T17:03:45.867Z", "again", "Trying again: In the Flyd project, fix the layout bug in the current"),
      // The final report repeats the last reply word for word, with the earlier results after it.
      told(`report:${id}:short:${id}-r1-3:completed:2026-12-04T17:04:59Z`, "2026-12-04T17:05:18.701Z", "stuck", `${third}\n\nEvidence references:\nhttps://github.com/GeorgeGally/flyd/pull/409\n\nEarlier results of the same request:\n${second}\n\n---\n\n${first}`),
    ] }));

    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW + 86_400_000 }).entries();

    expect(entries).toHaveLength(1);
    const said = entries[0]!.turns.map((turn) => [turn.who, turn.words.text.slice(0, 40)]);
    expect(said).toEqual([
      ["flyd", "fix the graph layout"],
      ["firstmate", first.slice(0, 40)],
      ["cos", "Ready: In the Flyd project, fix the layo"],
      ["cos", "Trying again: In the Flyd project, fix t"],
      ["firstmate", second.slice(0, 40)],
      ["cos", "Trying again: In the Flyd project, fix t"],
      ["firstmate", third.slice(0, 40)],
    ]);
    // The last reply is shown once, and keeps the fuller words the report carried.
    expect(entries[0]!.turns.filter((turn) => turn.words.text.startsWith("Re-verified"))).toHaveLength(1);
    expect(entries[0]!.turns.at(-1)!.words.more).toContain("Earlier results of the same request");
    expect(entries[0]!.outcome.state).toBe("done");
  });

  it("shows two replies that share a long opening but differ later", () => {
    const objective = openObjective({ words: "fix the graph layout", flydNotes: "", origin: { surface: "chat" } });
    const id = objective.id;
    const opening = "The graph now fits on one screen after the change to the right-hand column, which I measured at several window sizes and compared against the earlier layout in the running app, and every size held. ".repeat(3);
    const first = `${opening}Cause: the SVG grew taller than the window.`;
    const second = `${opening}Regression: the key now clips at 1280x720.`;
    note("handled", "1796391942-aaaaaa", "2026-12-04T09:00:00Z", `${id}-r1`, REQUEST);
    reply("1796391942-aaaaaa", "2026-12-04T09:10:00Z", JSON.stringify({ status: "completed", brief: first }));
    note("handled", "1796391943-bbbbbb", "2026-12-04T09:20:00Z", `${id}-r1-2`, REQUEST);
    reply("1796391943-bbbbbb", "2026-12-04T09:30:00Z", JSON.stringify({ status: "completed", brief: second }));
    const turns = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries()[0]!.turns;
    const said = turns.filter((turn) => turn.who === "firstmate").map((turn) => turn.words.more ?? turn.words.text);
    expect(said.some((text) => text.includes("Cause: the SVG"))).toBe(true);
    expect(said.some((text) => text.includes("Regression: the key"))).toBe(true);
  });

  it("shows two replies that share only their first paragraph", () => {
    const objective = openObjective({ words: "fix the graph layout", flydNotes: "", origin: { surface: "chat" } });
    const id = objective.id;
    const lead = "The graph now fits on one screen after the change.";
    note("handled", "1796391942-aaaaaa", "2026-12-04T09:00:00Z", `${id}-r1`, REQUEST);
    reply("1796391942-aaaaaa", "2026-12-04T09:10:00Z", JSON.stringify({ status: "completed", brief: `${lead}\n\nCause: the SVG grew taller than the window.` }));
    note("handled", "1796391943-bbbbbb", "2026-12-04T09:20:00Z", `${id}-r1-2`, REQUEST);
    reply("1796391943-bbbbbb", "2026-12-04T09:30:00Z", JSON.stringify({ status: "completed", brief: `${lead}\n\nRegression: the key now clips at 1280x720.` }));
    const turns = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries()[0]!.turns;
    const said = turns.filter((turn) => turn.who === "firstmate").map((turn) => turn.words.more ?? turn.words.text);
    expect(said.some((text) => text.includes("Cause: the SVG"))).toBe(true);
    expect(said.some((text) => text.includes("Regression: the key"))).toBe(true);
  });

  it("keeps a later reply that extends an earlier one as its own turn", () => {
    const objective = openObjective({ words: "fix the graph layout", flydNotes: "", origin: { surface: "chat" } });
    const id = objective.id;
    note("handled", "1796391942-aaaaaa", "2026-12-04T09:00:00Z", `${id}-r1`, REQUEST);
    reply("1796391942-aaaaaa", "2026-12-04T09:10:00Z", JSON.stringify({ status: "working", brief: "Working on it" }));
    note("handled", "1796391943-bbbbbb", "2026-12-04T09:20:00Z", `${id}-r1-2`, REQUEST);
    reply("1796391943-bbbbbb", "2026-12-04T09:30:00Z", JSON.stringify({ status: "working", brief: "Working on it\n\nPR #5 merged" }));
    const turns = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries()[0]!.turns;
    const said = turns.filter((turn) => turn.who === "firstmate").map((turn) => [turn.at, turn.words.more ?? turn.words.text]);
    expect(said).toEqual([["2026-12-04T09:10:00Z", "Working on it"], ["2026-12-04T09:30:00Z", "Working on it\n\nPR #5 merged"]]);
  });

  it("shows one reply recorded on several requests once, with the latest of them", () => {
    // The exact shape on 2026-11-23: three requests answered at the same moment with the same reply file.
    const answer = "status=completed. Done on 2026-11-19 in Flyd main (9d264828): the edition was capped at 8 and the ranker asked for 5-8 stories.";
    const ask = (words: string) => `FLYD DOMAIN REQUEST\nORIGINAL REQUEST — preserve this wording as authority:\n${words}\nDONE WHEN:\n1. Done.`;
    note("handled", "1795063515-OGQPun", "2026-11-19T04:45:15Z", "domain-e238b981-70bb-4cb9-aed5-25c84d5c90cc", ask("why so few news stories"));
    note("handled", "1795064337-P1DD4P", "2026-11-19T04:58:57Z", "domain-8a614c9e-0f97-4563-acb0-e0f745a6a833", ask("I don't know yet whether the Reddit feeds are being read"));
    note("handled", "1795068646-PU97c9", "2026-11-19T06:10:46Z", "domain-7e5aa50e-1ba2-4663-b87b-db12514461a7", ask("but why u say don't know"));
    for (const id of ["1795063515-OGQPun", "1795064337-P1DD4P", "1795068646-PU97c9"]) reply(id, "2026-11-23T03:14:42Z", answer);

    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();

    const replies = entries.flatMap((entry) => entry.turns.filter((turn) => turn.who === "firstmate").map((turn) => [entry.turns[0]!.words.text, turn.words.text]));
    expect(replies).toEqual([["but why u say don't know", answer.replace("status=completed. ", "")]]);
  });

  it("shows the same words said twice in a row once, with a count", () => {
    const objective = openObjective({ words: "tidy", flydNotes: "", origin: { surface: "chat" } });
    note("handled", "1796391942-aaaaaa", "2026-12-04T09:00:00Z", `${objective.id}-r1`, REQUEST);
    mutateObjective(objective.id, (current) => current && ({ ...current, told: [1, 2, 3].map((n) => told(`started:r1:${n}`, `2026-12-04T09:0${n}:00Z`, "again", "Trying again: security sweep")) }));
    const turns = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries()[0]!.turns;
    expect(turns.map((turn) => [turn.words.text, turn.count])).toEqual([
      ["tidy", undefined],
      ["Trying again: security sweep", 3],
    ]);
  });

  it("keeps work with no inbox note, and says nothing for work the captain put on hold or an answer to a question", () => {
    const loose = openObjective({ words: "look up the cheapest flight", flydNotes: "", origin: { surface: "chat" } });
    mutateObjective(loose.id, (current) => current && ({ ...current, createdAt: "2026-12-04T08:00:00Z", told: [told("started:r1:1", "2026-12-04T08:05:00Z", "started", "Started: cheapest flight")] }));
    const answer = openObjective({ words: "what is two plus two", flydNotes: "", origin: { surface: "chat" }, answerTurn: true });
    mutateObjective(answer.id, (current) => current && ({ ...current, told: [told("report:x", "2026-12-04T08:06:00Z", "done", "Four.")] }));
    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]!.turns.map((turn) => turn.words.text)).toEqual(["look up the cheapest flight", "Started: cheapest flight"]);
    expect(entries[0]!.turns[1]!.initiated).toBe(true);
  });

  it("reads only what a captain would be told from a status file", () => {
    expect(statusTurns([
      "working [at=1796337100]: setup done", "paused [at=1796337200]: waiting", "resolved [at=1796337300]: ok",
      "done [at=1796340000]: PR https://github.com/o/r/pull/7 merged", "done [at=1796340000]: PR https://github.com/o/r/pull/7 merged",
      "needs-decision [at=1796341000]: which host?", "done [at=1796342000]: all tidy",
    ].join("\n")).map((turn) => turn.line)).toEqual([
      "A pull request was merged: https://github.com/o/r/pull/7", "Needs a decision: which host?", "Done: all tidy",
    ]);
  });
});

describe("Flyd's hand-off to the Chief of Staff (FLYD-37)", () => {
  it("reads every run on one hand-off as one thread opened by George's words, with his corrections and Flyd's note", () => {
    const objective = openObjective({ words: "yes - flyd app", flydNotes: "He means the mobile app in the Flyd project.", origin: { surface: "chat" } });
    const id = objective.id;
    mutateObjective(id, (current) => current && ({
      ...current, createdAt: "2026-12-04T08:00:00Z",
      brief: { team: "coding", outcome: "Review the Flyd mobile app and deliver a usability report.", doneWhen: [], decisions: { comesBack: [], settledByPolicy: [] } },
      corrections: [{ revision: 1, run: `${id}-r2`, text: "only the People view", at: "2026-12-04T09:30:00Z" }],
      told: [{ id: "started:r1:1", at: "2026-12-04T08:01:00Z", kind: "started", line: "Started on it" }],
    }));
    const brief = (outcome: string) => `FLYD DOMAIN REQUEST\nORIGINAL REQUEST — preserve this wording as authority:\nyes - flyd app\nCHIEF OF STAFF BRIEF:\n${outcome}\nDONE WHEN:\n1. Done.`;
    note("handled", "1796391942-aaaaaa", "2026-12-04T08:02:00Z", `${id}-r1`, brief("Review the mobile app's screens."));
    note("handled", "1796391943-bbbbbb", "2026-12-04T09:31:00Z", `${id}-r2`, brief("Review only the People view."));
    reply("1796391943-bbbbbb", "2026-12-04T10:00:00Z", "status=completed. People view reviewed: three problems.");

    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();

    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry!.topic).toBe("Review the Flyd mobile app and deliver a usability report.");
    expect(entry!.turns.map((turn) => [turn.who, turn.words.text])).toEqual([
      ["flyd", "yes - flyd app"],
      ["cos", "Started on it"],
      ["flyd", "only the People view"],
      ["firstmate", "People view reviewed: three problems."],
    ]);
    expect(entry!.turns[0]!.words.more).toBe("yes - flyd app\n\nFlyd's note: He means the mobile app in the Flyd project.");
    expect(JSON.stringify(entry)).not.toMatch(/Review the mobile app's screens|Review only the People view/);
  });

  it("shows a hand-off the Chief of Staff has not answered yet, so its silence shows", () => {
    const objective = openObjective({ words: "review the mobile app", flydNotes: "", origin: { surface: "chat" } });
    mutateObjective(objective.id, (current) => current && ({ ...current, createdAt: "2026-12-04T11:00:00Z" }));
    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();
    expect(entries.map((entry) => entry.turns.map((turn) => [turn.who, turn.words.text]))).toEqual([[["flyd", "review the mobile app"]]]);
  });
});

describe("after chat is erased", () => {
  it("shows none of the erased words, through the objective, an orphan run or a note in the inbox", () => {
    const phrase = "quokka-lantern";
    const asked = `FLYD DOMAIN REQUEST\nORIGINAL REQUEST — preserve this wording as authority:\n${phrase}\nDONE WHEN:\n1. Done.`;
    const objective = openObjective({ words: phrase, flydNotes: "", origin: { surface: "chat" } });
    const id = objective.id;
    mutateObjective(id, (current) => current && ({ ...current, told: [{ id: "t1", at: "2026-12-04T09:01:00Z", kind: "started", line: phrase }] }));
    const request = (runId: string, objectiveId: string) => ({ id: runId, domain: "coding", originalMessage: phrase, intendedOutcome: phrase, doneWhen: [], createdAt: "2026-12-04T09:00:00Z", objectiveId, contextRefs: ["task:erased-task"] });
    run(`${id}-r1`, "completed", { request: request(`${id}-r1`, id) });
    run("domain-orphan", "completed", { request: request("domain-orphan", "obj-gone00-00000000") });
    note("handled", "1796391942-aaaaaa", "2026-12-04T09:00:00Z", `${id}-r1`, asked);
    reply("1796391942-aaaaaa", "2026-12-04T09:10:00Z", `status=completed. ${phrase}`);
    note("handled", "1796391943-bbbbbb", "2026-12-04T09:20:00Z", "domain-orphan", asked);
    note("handled", "1796391944-cccccc", "2026-12-04T09:30:00Z", "obj-lost00-00000000-r1", asked);
    note("handled", "1796391945-dddddd", "2026-12-04T09:40:00Z", "flyd-task-erased-task-b0c04f81c0f005aa", `FLYD NOTE\nTask erased-task stopped: ${phrase}`);
    run("domain-direct", "completed", { createdAt: "2026-12-04T09:00:00Z", request: { ...request("domain-direct", ""), objectiveId: undefined, source: "chat" } });
    note("handled", "1796391946-eeeeee", "2026-12-04T09:50:00Z", "domain-direct", asked);
    note("handled", "1796391947-ffffff", "2026-12-04T09:55:00Z", "domain-unrecorded", asked);
    note("handled", "1796391948-abcabc", "2026-12-04T09:56:00Z", "flyd-decision-d1", `FLYD NOTE\nGeorge's answer: ${phrase}`);
    note("handled", "1796391949-defdef", "2026-12-04T09:57:00Z", "flyd-task-other-task-b0c04f81c0f005aa", `FLYD NOTE\nHis own answer: ${phrase}`);
    const reader = new CosTalkReader({ home, commandDir: commands, now: () => NOW });
    expect(JSON.stringify(reader.entries())).toContain(phrase);

    const store = new IntelligenceEventStore();
    store.eraseSource("chat.cognition");
    store.close();

    expect(reader.entries()).toEqual([]);
  });
});

describe("collapsed and readCosReply", () => {
  it("keeps a long reply behind a short lead with the whole text to expand", () => {
    const long = `${"The deal list leaks contact emails to anyone. ".repeat(20)}`;
    const words = collapsed(long);
    expect(words.text.length).toBeLessThan(long.length);
    expect(words.text.endsWith("…")).toBe(true);
    expect(words.more).toBe(long.trim());
    expect(collapsed("Short.")).toEqual({ text: "Short." });
  });

  it("reads a reply's status and brief from prose or JSON", () => {
    expect(readCosReply("status: needs_decision. Which host should it use?")).toEqual({ status: "needs_decision", words: "Which host should it use?" });
    expect(readCosReply(JSON.stringify({ status: "failed", brief: "Build broke.", detailed_report: "The compiler stopped on a missing file." })))
      .toEqual({ status: "failed", words: "Build broke.\n\nThe compiler stopped on a missing file." });
  });
});

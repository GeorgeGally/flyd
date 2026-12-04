import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openObjective, mutateObjective } from "../../command/cos/objectives.js";
import type { ToldKind } from "../../command/cos/types.js";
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
    run("obj-mx848gd2-8a3f0137-r1", "completed", { result: { brief: "Not secure yet; one fix closes the leak." } });

    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();

    expect(entries).toHaveLength(2);
    // The conversation with the latest word comes first.
    expect(entries[0]!.project).toBe("flyd");
    expect(entries[0]!.turns.map((turn) => turn.who)).toEqual(["flyd"]);
    expect(entries[0]!.turns[0]!.words.text).toBe("Tidy the settings page");
    expect(entries[0]!.outcome).toEqual({ state: "waiting", label: "Not picked up yet" });

    const second = entries[1]!;
    expect(second.project).toBe("CapFive client site");
    expect(second.turns.map((turn) => [turn.who, turn.words.text])).toEqual([
      ["flyd", "Complete a read-only security assessment of the CapFive project and give a verdict."],
      ["cos", "Not secure yet: the deal list leaks contact emails; fix is a one-line change."],
      ["flyd", "Flyd asked where this stands."],
    ]);
    expect(second.outcome.state).toBe("done");
    expect(second.outcome.label).toBe("Done");
    expect(second.outcome.words?.text).toBe("Not secure yet; one fix closes the leak.");
    // No ids or note jargon reach the words.
    expect(JSON.stringify(entries)).not.toMatch(/obj-mx|domain-1111|1796337013|status=/);
  });

  it("shows Flyd's own notes about a worker task or a decision, and the Chief of Staff's answer to each", () => {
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
    expect(task.turns.map((turn) => [turn.who, turn.words.text])).toEqual([
      ["flyd", "Task imogen-run stopped. Find out where it stands."],
      ["cos", "Verified: imogen-run is fine and still running."],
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

  it("shows milestones and Firstmate's own status in the thread, in time order, as turns it started itself", () => {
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

    const entry = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries().find((found) => found.turns[0]?.words.text.startsWith("Complete a read-only"))!;
    const said = entry.turns.map((turn) => [turn.who, turn.initiated === true, turn.words.text]);
    expect(said).toEqual([
      ["flyd", false, "Complete a read-only security assessment of the CapFive project and give a verdict."],
      ["cos", true, "Started: security sweep of CapFive"],
      ["cos", false, "On it; first pass tomorrow."],
      ["cos", true, "Stuck: waiting on a login nobody has"],
      // Firstmate's pull request line is the same pull request the Chief of Staff already told, so it is said once.
      ["cos", true, "Ready: security sweep of CapFive, https://github.com/o/r/pull/7"],
    ]);
    const times = entry.turns.map((turn) => Date.parse(turn.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(JSON.stringify(entry)).not.toMatch(/obj-|1796337013/);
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

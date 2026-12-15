import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { CosTeamsReader } from "../cos-teams.js";

let dir: string;
let commands: string;
let jobs: string;
const NOW = Date.parse("2026-12-04T12:00:00Z");

function objective(id: string, plan: unknown[], extra: Record<string, unknown> = {}): void {
  mkdirSync(join(commands, "objectives"), { recursive: true });
  writeFileSync(join(commands, "objectives", `${id}.json`), JSON.stringify({
    id, revision: 1, createdAt: "2026-12-03T09:00:00Z", updatedAt: "2026-12-03T10:00:00Z", origin: { surface: "chat" },
    words: "do the thing", flydNotes: "", contextRefs: [], status: "working", runs: [], reportIds: [], plan, ...extra,
  }));
}

function run(id: string, domain: string, owner: string, extra: Record<string, unknown> = {}, request: Record<string, unknown> = {}): void {
  mkdirSync(join(commands, "runs"), { recursive: true });
  writeFileSync(join(commands, "runs", `${id}.json`), JSON.stringify({
    id, status: "completed", owner, createdAt: "2026-12-03T09:05:00Z", updatedAt: "2026-12-03T10:00:00Z",
    request: { id, domain, originalMessage: "x", intendedOutcome: "the brief", doneWhen: [], createdAt: "2026-12-03T09:05:00Z", ...request },
    transport: { kind: domain === "coding" ? "firstmate" : "native", requestId: id },
    ...extra,
  }));
}

function job(id: string, body: Record<string, unknown>): void {
  mkdirSync(jobs, { recursive: true });
  writeFileSync(join(jobs, `${id}.json`), JSON.stringify({ id, ...body }));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-cos-teams-"));
  commands = join(dir, "command");
  jobs = join(dir, "jobs");
  process.env.FLYD_COMMAND_DIR = commands;
});

afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  rmSync(dir, { recursive: true, force: true });
});

describe("CosTeamsReader", () => {
  it("groups the Chief of Staff's briefs and each team's answers by team: a coding run, a design run and a life job", () => {
    objective("obj-aaaaaa-11111111", [
      { key: "r1", team: "coding", outcome: "Fix the footer", doneWhen: [], state: "completed", attempt: 1, ref: "obj-aaaaaa-11111111-r1", validFor: 1, project: { name: "Logan" } },
      { key: "r2", team: "life", outcome: "Look into the slow deploy", doneWhen: [], state: "completed", attempt: 1, ref: "job:abc12345", validFor: 1 },
    ]);
    run("obj-aaaaaa-11111111-r1", "coding", "FirstMate", { result: { brief: "Footer fixed and merged." } }, { objectiveId: "obj-aaaaaa-11111111", source: "chat" });
    job("abc12345", { startedAt: "2026-12-03T09:10:00Z", updatedAt: "2026-12-03T09:40:00Z", result: "It was the image build.", status: "done" });
    // A design run from before the Chief of Staff, still a conversation; Flyd's own bookkeeping notes are not.
    run("domain-dddd", "creative", "Design Mate", { result: { brief: "Three directions are ready." } }, { source: "chat", intendedOutcome: "Redesign the landing page" });
    run("domain-eeee", "creative", "Design Mate", { result: { brief: "bookkeeping" } }, { source: "flyd" });

    const teams = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW }).teams();

    expect(teams.map((team) => [team.team, team.name])).toEqual([["coding", "FirstMate"], ["creative", "Design Mate"], ["life", "Life"]]);
    const coding = teams[0]!;
    expect(coding.turns.map((turn) => [turn.who, turn.words.text, turn.project])).toEqual([
      ["flyd", "do the thing", "Logan"],
      ["cos", "Fix the footer", "Logan"],
      ["team", "Footer fixed and merged.", "Logan"],
    ]);
    expect(teams[1]!.turns.map((turn) => [turn.who, turn.words.text])).toEqual([["cos", "Redesign the landing page"], ["team", "Three directions are ready."]]);
    expect(teams[1]!.turns.map((turn) => turn.direct)).toEqual([true, true]);
    expect([...coding.turns, ...teams[2]!.turns].some((turn) => turn.direct)).toBe(false);
    expect(teams[2]!.turns.map((turn) => [turn.who, turn.words.text])).toEqual([["flyd", "do the thing"], ["cos", "Look into the slow deploy"], ["team", "It was the image build."]]);
    expect(JSON.stringify(teams)).not.toMatch(/bookkeeping|obj-aaaaaa/);
  });

  it("keeps a correction the Chief of Staff passed on, and leaves out status chases and Flyd's boilerplate", () => {
    objective("obj-cccccc-44444444", [{ key: "r1", team: "coding", outcome: "Fix the header", doneWhen: [], state: "dispatched", attempt: 1, ref: "obj-cccccc-44444444-r1", validFor: 1 }]);
    run("obj-cccccc-44444444-r1", "coding", "FirstMate", {
      status: "working",
      messages: [
        { id: "m1", kind: "question", body: "Flyd has had no word since yesterday. Reply with where it stands.", at: "2026-12-03T11:00:00Z", from: "flyd" },
        { id: "m2", kind: "correction", body: "This is Flyd's own note, not George's wording.\n\nMake the header darker.", at: "2026-12-03T12:00:00Z", from: "flyd" },
      ],
    }, { objectiveId: "obj-cccccc-44444444" });

    const turns = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW }).teams()[0]!.turns;
    expect(turns.map((turn) => [turn.who, turn.words.text])).toEqual([["flyd", "do the thing"], ["cos", "Fix the header"], ["cos", "Make the header darker."]]);
  });

  it("shows a conversation turn's request, CoS brief, and progress reply with the live status", () => {
    objective("obj-answer-55555555", [
      { key: "r1", team: "coding", outcome: "Inspect the repository", doneWhen: [], state: "dispatched", attempt: 1, ref: "obj-answer-55555555-r1", validFor: 1, sent: "Inspect the repository and report back." },
    ], { answerTurn: true, words: "Check why the build is slow." });
    run("obj-answer-55555555-r1", "coding", "FirstMate", {
      status: "completed",
      result: {
        brief: "The worker has started and is still investigating.",
        detailedReport: JSON.stringify({ status: "still_working", brief: "The worker has started and is still investigating." }),
        raw: [JSON.stringify({ status: "still_working", brief: "The worker has started and is still investigating." })],
      },
    }, { objectiveId: "obj-answer-55555555" });

    const turns = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW }).teams()[0]!.turns;

    expect(turns.map((turn) => [turn.who, turn.words.text, turn.status])).toEqual([
      ["flyd", "Check why the build is slow.", "working"],
      ["cos", "Inspect the repository and report back.", "working"],
      ["team", "The worker has started and is still investigating.", "working"],
    ]);
  });

  it("shows one request per objective per team, nothing that was never sent, and unverified closed work as not confirmed", () => {
    objective("obj-closed-66666666", [
      { key: "r1", team: "coding", outcome: "Fix the nav", doneWhen: [], state: "completed", attempt: 1, ref: "obj-closed-66666666-r1", validFor: 0 },
      { key: "r2", team: "coding", outcome: "Fix the menu", doneWhen: [], state: "completed", attempt: 1, ref: "obj-closed-66666666-r2", validFor: 0 },
      { key: "r3", team: "life", outcome: "Book the room", doneWhen: [], state: "queued", attempt: 0, validFor: 0 },
    ], { status: "done" });
    run("obj-closed-66666666-r1", "coding", "FirstMate", {}, { objectiveId: "obj-closed-66666666" });
    run("obj-closed-66666666-r2", "coding", "FirstMate", {}, { objectiveId: "obj-closed-66666666" });

    const teams = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW }).teams();

    expect(teams.map((team) => team.team)).toEqual(["coding"]);
    expect(teams[0]!.turns.filter((turn) => turn.who === "flyd")).toHaveLength(1);
    expect(teams[0]!.turns[0]!.who).toBe("flyd");
    expect(new Set(teams[0]!.turns.map((turn) => turn.status))).toEqual(new Set(["closed"]));
  });

  it.each([["delivered", "done"], ["unverified", "closed"]] as const)("shows closed work with a %s outcome as %s", (state, expected) => {
    objective("obj-fin-88888888", [
      { key: "r1", team: "coding", outcome: "Fix the nav", doneWhen: [], state: "completed", attempt: 1, ref: "obj-fin-88888888-r1", validFor: 0 },
    ], { status: "done", reportIds: ["rep"], finalOutcome: { state, reportId: "rep", briefRevision: 0, at: "2026-12-03T10:00:00Z", evidenceRefs: [] } });
    run("obj-fin-88888888-r1", "coding", "FirstMate", {}, { objectiveId: "obj-fin-88888888" });
    const teams = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW }).teams();
    expect(teams[0]!.turns.at(-1)!.status).toBe(expected);
  });

  it("reads work held for his acceptance as needing a decision, not still being checked", () => {
    objective("obj-accept-77777777", [
      { key: "r1", team: "knowledge", outcome: "Gather the sources", doneWhen: [], state: "completed", attempt: 1, ref: "obj-accept-77777777-r1", validFor: 0 },
      { key: "r2", team: "coding", outcome: "Build the page", doneWhen: [], state: "completed", attempt: 1, ref: "obj-accept-77777777-r2", validFor: 0 },
    ], {
      status: "needs_george", after: { r2: ["r1"] },
      waitingOn: { reportId: "short", kind: "accept", question: "Take it as it is?", at: "2026-12-03T10:00:00Z" },
    });
    run("obj-accept-77777777-r1", "knowledge", "Librarian", {}, { objectiveId: "obj-accept-77777777" });
    run("obj-accept-77777777-r2", "coding", "FirstMate", {}, { objectiveId: "obj-accept-77777777" });

    const teams = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW }).teams();

    expect(teams.map((team) => [team.team, team.turns.at(-1)!.status])).toEqual([["coding", "blocked"], ["knowledge", "review"]]);
  });

  it("says why a run failed, drops work older than the window, and is read-only", () => {
    objective("obj-bbbbbb-22222222", [{ key: "r1", team: "knowledge", outcome: "Research the market", doneWhen: [], state: "failed", attempt: 1, ref: "obj-bbbbbb-22222222-r1", validFor: 1 }]);
    run("obj-bbbbbb-22222222-r1", "knowledge", "Librarian", { status: "failed", failure: "no sources reachable" }, { objectiveId: "obj-bbbbbb-22222222" });
    objective("obj-old-33333333", [{ key: "r1", team: "knowledge", outcome: "Ancient", doneWhen: [], state: "completed", attempt: 1, ref: "obj-old-33333333-r1", validFor: 1 }], { createdAt: "2026-09-01T09:00:00Z" });
    run("obj-old-33333333-r1", "knowledge", "Librarian", { result: { brief: "old news" } }, { objectiveId: "obj-old-33333333" });

    const reader = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW });
    const teams = reader.teams();
    expect(teams).toHaveLength(1);
    expect(teams[0]!.turns.map((turn) => [turn.who, turn.words.text])).toEqual([["flyd", "do the thing"], ["cos", "Research the market"], ["team", "Didn't work out: no sources reachable"]]);
    expect(reader.teams()).toEqual(teams);
  });
});

describe("CosTeamsReader after chat is erased", () => {
  it("shows none of the erased words, through the objective, its job or an orphan run", () => {
    const phrase = "quokka-lantern";
    objective("obj-eeeeee-55555555", [
      { key: "r1", team: "coding", outcome: phrase, doneWhen: [], state: "completed", attempt: 1, ref: "obj-eeeeee-55555555-r1", validFor: 1 },
      { key: "r2", team: "life", outcome: phrase, doneWhen: [], state: "completed", attempt: 1, ref: "job:erased123", validFor: 1 },
    ], { words: phrase });
    run("obj-eeeeee-55555555-r1", "coding", "FirstMate", { result: { brief: phrase } }, { objectiveId: "obj-eeeeee-55555555", intendedOutcome: phrase });
    run("domain-orphan", "creative", "Design Mate", { result: { brief: phrase } }, { objectiveId: "obj-gone00-00000000", intendedOutcome: phrase });
    run("domain-direct", "creative", "Design Mate", { createdAt: "2026-12-03T09:00:00Z", result: { brief: phrase } }, { intendedOutcome: phrase, source: "chat" });
    job("erased123", { startedAt: "2026-12-03T09:10:00Z", result: phrase, status: "done" });
    const reader = new CosTeamsReader({ commandDir: commands, jobsDir: jobs, now: () => NOW });
    expect(JSON.stringify(reader.teams())).toContain(phrase);

    const store = new IntelligenceEventStore();
    store.eraseSource("chat.cognition");
    store.close();

    expect(reader.teams()).toEqual([]);
  });
});

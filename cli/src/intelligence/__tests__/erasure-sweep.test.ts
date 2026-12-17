import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Every store, the home directory included, sits under one throwaway root so the whole tree can be searched.
const { root } = vi.hoisted(() => {
  const root = `${(process.env.TMPDIR ?? "/tmp").replace(/\/+$/, "")}/flyd-erasure-sweep-${process.pid}-${Date.now()}`;
  const dirs: Record<string, string> = {
    HOME: "home",
    FLYD_DIR: "flyd",
    FLYD_COMMAND_DIR: "flyd/command",
    FLYD_JOURNAL_DIR: "flyd/journal",
    FLYD_MEMORY_DIR: "flyd",
    FLYD_BACKGROUND_JOBS_DIR: "flyd/jobs",
    FLYD_COUNCIL_DIR: "flyd/council",
    FLYD_FIRSTMATE_HOME: "firstmate",
    FLYD_USER_PROFILE: "flyd/USER.md",
    FLYD_TASTE_FILE: "flyd/TASTE.md",
    FLYD_CLAUDE_PROJECTS: "claude-projects",
    XDG_CACHE_HOME: "cache",
    XDG_CONFIG_HOME: "config",
  };
  for (const [name, path] of Object.entries(dirs)) process.env[name] = `${root}/${path}`;
  return { root };
});

import { listObjectives, mutateObjective, openObjective, openRoundObjective } from "../../command/cos/objectives.js";
import { recordCosReport } from "../../command/cos/tick.js";
import { createDomainRun, listDomainRuns } from "../../command/store.js";
import type { DomainRun } from "../../command/types.js";
import { authorizedCosJobRuns, readCosReports } from "../../conversation-view/cos-jobs.js";
import { readCosObjectiveChat } from "../../conversation-view/cos-objective-chat.js";
import { deliverDeferredAnswer } from "../../conversation-view/deferred-answer.js";
import { FlydDesk } from "../../conversation-view/flyd-desk.js";
import { FlydConversationSource } from "../../conversation-view/flyd-source.js";
import { ERASED_JOB, jobEvents, startBackgroundJob, type JobResult } from "../../runtime/background-jobs.js";
import { changeNoticed } from "../../runtime/noticed.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../event-store.js";
import { STOP_NOTE, sweepErasures } from "../erasure-sweep.js";

// Source-erasure plan (FLYD-17): one sweep removes erased chat words from every store; a second sweep is harmless, a
// failed sweep is retried, a sweep cut short between steps leaves no words a reader shows, running work is asked to
// stop without being sent the words, and nothing outside chat is touched.

const PHRASE = "wombat-harbour-5524";
const SESSION = "window:87654321";
const flyd = join(root, "flyd");
const view = join(root, "home", ".flyd", "view");

function write(path: string, content: unknown): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []);
}

/** Files under the root still holding the phrase. The FirstMate inbox is another program's and is left out. */
const holding = (): string[] => filesUnder(root)
  .filter((path) => !path.startsWith(join(root, "firstmate")) && readFileSync(path).includes(PHRASE))
  .map((path) => relative(root, path));

/** Every file's bytes, except SQLite's write-ahead files, which an open and close may rewrite with nothing new. */
const snapshot = (): Record<string, string> => Object.fromEntries(filesUnder(root)
  .filter((path) => !/-(wal|shm)$/.test(path))
  .map((path) => [relative(root, path), readFileSync(path).toString("base64")]));

function withStore<T>(read: (store: IntelligenceEventStore) => T): T {
  const store = new IntelligenceEventStore();
  try { return read(store); } finally { store.close(); }
}

const erase = () => withStore((store) => store.eraseSource("chat.cognition"));
const pending = () => withStore((store) => store.pendingSweeps("chat.cognition"));

/** Work asked for in the conversation window: its Objective, run, report, window ask and deferred answer. */
function seedChatWork(status: DomainRun["status"] = "completed"): { objectiveId: string; runId: string; roundRunId: string } {
  const at = new Date().toISOString();
  const store = new IntelligenceEventStore();
  try {
    store.append({
      pathKind: "interface", kind: "observation", sourceId: "chat.cognition",
      consent: { grantedAt: at, scopes: ["cognition"] }, retentionClass: "local_default",
      payloadClassification: "personal", provenance: "test", idempotencyKey: "turn:1", evidenceRefs: [],
      policyVersion: "test", payload: { conversation: { sessionId: `view:${SESSION}`, turnNumber: 1, user: `please do ${PHRASE}`, assistant: `doing ${PHRASE}` } },
    });
    const objective = openObjective({ words: `please do ${PHRASE}`, flydNotes: `notes ${PHRASE}`, origin: { surface: "view", sessionId: `view:${SESSION}` } });
    const runId = `${objective.id}-r1`;
    createDomainRun({
      id: runId, owner: "FirstMate", status, createdAt: at, updatedAt: at,
      request: { id: runId, domain: "coding", originalMessage: `please do ${PHRASE}`, intendedOutcome: `outcome ${PHRASE}`, doneWhen: [`${PHRASE} done`], createdAt: at, objectiveId: objective.id },
      transport: { kind: "firstmate", requestId: runId },
    });
    const reportId = `report:${objective.id}`;
    recordCosReport({
      id: reportId, objectiveId: objective.id, kind: "done", outcome: `outcome ${PHRASE}`, detail: `detail ${PHRASE}`,
      evidenceRefs: [`objective:${objective.id}`], shape: "words", artefacts: [], urgency: "whenever",
    }, store);
    mutateObjective(objective.id, (o) => o && { ...o, status: status === "completed" ? "done" : "working", runs: [runId], reportIds: [reportId] });
    // A lead's round under a remit accepted in chat: its brief is written from his remit words.
    const { objective: round } = openRoundObjective({
      claimKey: "claim-1", responsibilityId: "ent-000000000000000000000001", acceptanceId: "acceptance-1", lead: "mentor",
      threadId: "thread-1", factKey: "fact-1", mayDo: ["look"], words: `Wanted: ${PHRASE}`, flydNotes: `round on ${PHRASE}`, project: { name: PHRASE },
    });
    const roundRun = `${round.id}-r1`;
    createDomainRun({
      id: roundRun, owner: "FirstMate", status, createdAt: at, updatedAt: at,
      request: { id: roundRun, domain: "coding", originalMessage: `Wanted: ${PHRASE}`, intendedOutcome: `outcome ${PHRASE}`, doneWhen: [], createdAt: at, objectiveId: round.id },
      transport: { kind: "firstmate", requestId: roundRun },
    });
    recordCosReport({
      id: `report:${round.id}`, objectiveId: round.id, kind: "done", outcome: `round outcome ${PHRASE}`, detail: `round detail ${PHRASE}`,
      evidenceRefs: [`objective:${round.id}`], shape: "words", artefacts: [], urgency: "whenever",
    }, store);
    mutateObjective(round.id, (o) => o && { ...o, status: status === "completed" ? "done" : "working", runs: [roundRun], reportIds: [`report:${round.id}`] });
    write(join(view, "asks", "1-bbbb.json"), { id: "1-bbbb", sessionId: SESSION, at, text: `please do ${PHRASE}`, answer: `on it: ${PHRASE}`, answeredAt: at });
    deliverDeferredAnswer({ runId, sessionId: SESSION, turnId: "ask:1-bbbb", text: `answer ${PHRASE}`, at });
    changeNoticed((state) => ({ ...state, posts: [{ id: "n1", key: "follow:1", kind: "follow_up", at, text: `Did you do ${PHRASE}?`, why: `You said: ${PHRASE}`, session: SESSION }] }));
    return { objectiveId: objective.id, runId, roundRunId: roundRun };
  } finally { store.close(); }
}

/** What the conversation window, the Chief of Staff tabs and the chat cards show. */
async function readersShowing(): Promise<string[]> {
  const source = new FlydConversationSource({ desk: new FlydDesk({ answer: async () => { throw new Error("no model in tests"); } }) });
  await source.listSessions();
  const reports = readCosReports(defaultIntelligenceDbPath());
  const readers: Record<string, unknown> = {
    "conversation window": await source.read(SESSION),
    "CoS reports": reports,
    "jobs list": withStore((store) => authorizedCosJobRuns(listDomainRuns(), listObjectives(), reports, store)),
    "ordinary-work chat cards": readCosObjectiveChat(SESSION),
  };
  return Object.entries(readers).filter(([, value]) => JSON.stringify(value).includes(PHRASE)).map(([name]) => name);
}

const sent: Array<{ run: DomainRun; body: string }> = [];
const send = vi.fn(async (input: { run: DomainRun; body: string }) => { sent.push(input); return { delivered: true }; });

beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  sent.length = 0;
  send.mockClear();
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("sweepErasures", () => {
  it("deletes erased Design Mate lab and copied Liesel board bytes, not only metadata", async () => {
    const { objectiveId } = seedChatWork();
    const id = "erased-design-lab-1";
    const at = new Date().toISOString();
    createDomainRun({
      id, owner: "Design Mate", status: "completed", createdAt: at, updatedAt: at,
      request: { id, domain: "creative", createdAt: at, objectiveId,
        originalMessage: PHRASE, intendedOutcome: PHRASE, doneWhen: ["reviewed"] },
      transport: { kind: "native", requestId: id },
    });
    const page = write(join(flyd, "labs", id, "v1.html"), PHRASE);
    const board = write(join(flyd, "labs", id, "board", "v1.html"), PHRASE);
    const other = write(join(flyd, "labs", "unrelated-lab", "v1.html"), "Still allowed");
    erase();
    const first = await sweepErasures({ send });
    expect(first.failed).toEqual([]);
    expect(first.removed["design lab artifacts"]).toBe(1);
    expect(existsSync(page)).toBe(false);
    expect(existsSync(board)).toBe(false);
    expect(existsSync(other)).toBe(true);
  });

  it("removes the erased words and closes the sweep rows, and a second sweep changes nothing", async () => {
    seedChatWork();
    erase();
    expect(holding()).not.toEqual([]);

    const first = await sweepErasures({ send });
    expect(first.failed).toEqual([]);
    expect(first.completed).toBeGreaterThan(0);
    expect(pending()).toEqual([]);
    expect(holding()).toEqual([]);

    const bytes = snapshot();
    const second = await sweepErasures({ send });
    expect(second.removed).toEqual({});
    expect(second).toMatchObject({ failed: [], completed: 0, stopped: { runs: 0, jobs: 0 }, stopPending: 0 });
    expect(snapshot()).toEqual(bytes);
  });

  for (const step of ["domain runs", "event store bytes"]) {
    it(`keeps the sweep rows open when "${step}" fails, and the next pass finishes them`, async () => {
      seedChatWork();
      erase();
      const failed = await sweepErasures({ send, failStep: step });
      expect(failed.failed).toEqual([step]);
      expect(failed.completed).toBe(0);
      expect(pending()).not.toEqual([]);

      const retried = await sweepErasures({ send });
      expect(retried.failed).toEqual([]);
      expect(retried.completed).toBeGreaterThan(0);
      expect(pending()).toEqual([]);
      expect(holding()).toEqual([]);
    });
  }

  const STEPS = [
    "find erased work", "conversation window asks", "messages Flyd raised", "view caches", "deferred answers", "objective reports", "journal",
    "terminal conversation copies", "memory index", "standing work", "domain runs", "stop running work",
    "background jobs", "agenda inbox", "crew tasks", "self-review", "objectives",
  ];
  for (const step of STEPS) {
    it(`shows no erased words in any reader when a pass ends after "${step}", and the next pass removes the rest`, async () => {
      seedChatWork();
      erase();
      await sweepErasures({ send, crashAfter: step });
      expect(pending()).not.toEqual([]);
      expect(await readersShowing()).toEqual([]);

      const next = await sweepErasures({ send });
      expect(next.failed).toEqual([]);
      expect(pending()).toEqual([]);
      expect(holding()).toEqual([]);
    });
  }

  it("asks FirstMate to stop work still running, a lead's round included, sending none of the erased words", async () => {
    const { runId, roundRunId } = seedChatWork("working");
    erase();
    const result = await sweepErasures({ send });
    expect(sent.map((note) => note.run.id).sort()).toEqual([runId, roundRunId].sort());
    expect(sent.map((note) => note.body)).toEqual([STOP_NOTE, STOP_NOTE]);
    expect(JSON.stringify(sent)).not.toContain(PHRASE);
    expect(result.stopped.runs).toBe(2);
    expect(result.outsideCopies.map((copy) => copy.place)).toEqual(["FirstMate inbox"]);
    expect(listDomainRuns().filter((run) => [runId, roundRunId].includes(run.id)).map((run) => run.status)).toEqual(["cancelled", "cancelled"]);
  });

  it("closes the sweep rows when FirstMate cannot be reached, and keeps the stop note owed", async () => {
    seedChatWork("working");
    erase();
    const unreachable = vi.fn(async () => ({ delivered: false }));
    const result = await sweepErasures({ send: unreachable });
    expect(unreachable).toHaveBeenCalledTimes(2);
    expect(result.stopPending).toBe(2);
    expect(result.completed).toBeGreaterThan(0);
    expect(holding()).toEqual([]);

    await sweepErasures({ send: unreachable });
    expect(unreachable).toHaveBeenCalledTimes(4);
  });

  // Jobs started from chat with no Objective: the only kind whose result executeJob delivers to the inbox.
  it("stops a background job started in chat, and its finish keeps and delivers no words", async () => {
    seedChatWork();
    let finish!: (report: string) => void;
    const deliver = vi.fn(async (_result: JobResult) => undefined);
    const id = startBackgroundJob({ task: `research ${PHRASE}`, doneWhen: [] }, {
      run: () => new Promise<string>((resolve) => { finish = resolve; }), deliver,
    });
    const done = new Promise<JobResult>((resolve) => jobEvents.once("done", resolve));
    erase();

    const result = await sweepErasures({ send });
    expect(result.removed["background jobs"]).toBe(1);
    expect(result.stopped.jobs).toBe(1);
    finish(`found ${PHRASE}`);
    const finished = await done;
    expect(finished.id).toBe(id);
    expect(JSON.stringify(finished)).not.toContain(PHRASE);
    expect(deliver).not.toHaveBeenCalled();
    expect(holding()).toEqual([]);
  });

  it("also scrubs his words in Flyd notes, follow-ups of erased runs and the specialist jobs of an erased run", async () => {
    const { runId } = seedChatWork();
    const at = new Date().toISOString();
    // command/inbox.ts sendOwn: a decision answer given in the window, passed on as Flyd's own note.
    createDomainRun({
      id: "note-1", owner: "FirstMate", status: "completed", createdAt: at, updatedAt: at,
      request: { id: "note-1", domain: "coding", originalMessage: `George says: ${PHRASE}`, intendedOutcome: "", doneWhen: [], createdAt: at, source: "flyd", carriesGeorgesWords: true },
      transport: { kind: "firstmate", requestId: "note-1" },
    });
    // command/followup.ts: a coding follow-up is dispatched as "system" work under its parent run.
    createDomainRun({
      id: "follow-1", owner: "FirstMate", status: "completed", createdAt: at, updatedAt: at,
      request: { id: "follow-1", domain: "coding", originalMessage: `and ${PHRASE}?`, intendedOutcome: "", doneWhen: [], createdAt: at, source: "system", parentRequestId: runId },
      transport: { kind: "firstmate", requestId: "follow-1" },
    });
    // command/librarian.ts: a background knowledge run's specialists carry the request with no Objective.
    write(join(flyd, "jobs", "spec0001.json"), {
      id: "spec0001", contract: { task: `Original request: ${PHRASE}`, doneWhen: [], background: true }, prompt: `Original request: ${PHRASE}`,
      status: "ok", pid: 1, startedAt: at, updatedAt: at, progress: "Completed", attempts: 1, checks: [], result: `found ${PHRASE}`,
    });
    createDomainRun({
      id: "know-1", owner: "Librarian", status: "completed", createdAt: at, updatedAt: at, specialists: [{ role: "Researcher", jobId: "spec0001" }],
      request: { id: "know-1", domain: "knowledge", originalMessage: `check ${PHRASE}`, intendedOutcome: "", doneWhen: [], createdAt: at, source: "chat", background: true, parentRequestId: runId },
      transport: { kind: "native", requestId: "know-1" },
    });
    erase();

    await sweepErasures({ send });
    expect(holding()).toEqual([]);
  });

  it("stops a job running in another process once that process sees its erased record", async () => {
    seedChatWork();
    let finish!: (report: string) => void;
    const deliver = vi.fn(async (_result: JobResult) => undefined);
    const verify = vi.fn(async () => "{}");
    const id = startBackgroundJob({ task: `research ${PHRASE}`, doneWhen: [`${PHRASE} answered`] }, {
      run: () => new Promise<string>((resolve) => { finish = resolve; }), verify, deliver,
    });
    const done = new Promise<JobResult>((resolve) => jobEvents.once("done", resolve));
    // The sweep in another process writes the shell; this process's own memory still holds the words.
    write(join(flyd, "jobs", `${id}.json`), {
      id, contract: { task: ERASED_JOB, doneWhen: [] }, prompt: ERASED_JOB,
      status: "failed", pid: 1, startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), progress: "Source erased", attempts: 0, checks: [],
    });

    finish(`found ${PHRASE}`);
    const finished = await done;
    expect(JSON.stringify(finished)).not.toContain(PHRASE);
    expect(verify).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
    expect(readFileSync(join(flyd, "jobs", `${id}.json`), "utf8")).not.toContain(PHRASE);
  });

  it("leaves agenda and initiative work, unattended knowledge runs, work asked for after the erasure, USER.md and TASTE.md as they were", async () => {
    seedChatWork();
    const agenda = openObjective({ words: `agenda ${PHRASE}`, flydNotes: "", origin: { surface: "agenda" } });
    const initiative = openObjective({ words: `initiative ${PHRASE}`, flydNotes: "", origin: { surface: "initiative" } });
    // cognition/curator/knowledge-maintenance.ts: a repair run, stamped "chat" like every knowledge run, but unattended.
    const repairAt = new Date().toISOString();
    const repairJob = write(join(flyd, "jobs", "rspec001.json"), {
      id: "rspec001", contract: { task: `Original request: verify ${PHRASE}`, doneWhen: [], background: true }, prompt: `Original request: verify ${PHRASE}`,
      status: "ok", pid: 1, startedAt: repairAt, updatedAt: repairAt, progress: "Completed", attempts: 1, checks: [], result: `verified ${PHRASE}`,
    });
    createDomainRun({
      id: "repair-1", owner: "Librarian", status: "completed", createdAt: repairAt, updatedAt: repairAt, specialists: [{ role: "Fact Checker", jobId: "rspec001" }],
      request: { id: "repair-1", domain: "knowledge", originalMessage: `verify ${PHRASE}`, intendedOutcome: `verified ${PHRASE}`, doneWhen: [], createdAt: repairAt, source: "chat", background: true },
      transport: { kind: "native", requestId: "repair-1" },
    });
    const profile = write(join(flyd, "USER.md"), `# George\nLikes ${PHRASE}\n`);
    const taste = write(join(flyd, "TASTE.md"), `# Taste\n${PHRASE}\n`);
    erase();
    // The erasure's time is to the millisecond; work made in that same millisecond counts as before it.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const later = openObjective({ words: `later ${PHRASE}`, flydNotes: "", origin: { surface: "view", sessionId: `view:${SESSION}` } });
    const objectives = join(flyd, "command", "objectives");
    const kept = [join(objectives, `${agenda.id}.json`), join(objectives, `${initiative.id}.json`), join(objectives, `${later.id}.json`), join(flyd, "command", "runs", "repair-1.json"), repairJob, profile, taste];
    const before = kept.map((path) => readFileSync(path, "utf8"));

    await sweepErasures({ send });
    expect(kept.map((path) => readFileSync(path, "utf8"))).toEqual(before);
    expect(holding().sort()).toEqual(kept.map((path) => relative(root, path)).sort());
  });
});

describe("carried lookups", () => {
  it("are stripped when their record expires or its chat is erased, and kept while fresh", async () => {
    const { purgeCarriedLookups } = await import("../../conversation-view/flyd-desk.js");
    const dir = join(root, "asks-lookups");
    const lookups = [{ name: "email_read", input: {}, result: "private mail body" }];
    const now = Date.parse("2026-12-17T12:00:00Z");
    write(join(dir, "fresh.json"), { id: "fresh", at: "2026-12-16T12:00:00Z", text: "q", lookups });
    write(join(dir, "old.json"), { id: "old", at: "2026-12-01T12:00:00Z", text: "q", lookups });
    expect(purgeCarriedLookups("2026-11-01T00:00:00Z", dir, now)).toBe(1);
    expect(readFileSync(join(dir, "old.json"), "utf8")).not.toContain("private mail body");
    expect(readFileSync(join(dir, "fresh.json"), "utf8")).toContain("private mail body");
    expect(purgeCarriedLookups("2026-12-17T00:00:00Z", dir, now)).toBe(1);
    expect(readFileSync(join(dir, "fresh.json"), "utf8")).not.toContain("private mail body");
  });
});

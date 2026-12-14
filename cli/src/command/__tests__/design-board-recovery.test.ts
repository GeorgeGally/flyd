import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardWatcher, durableAppend, feedbackStates, FEEDBACK_ATTEMPTS, receiptId, type BoardFeedback, type BoardWatch, type JournalAppend, type PollAnswer } from "../design-board.js";
import { BOARD_WATCH_DAYS, answerFromBoard, dispatchDesignMate, driveDesignRun, noteBoardOpened, readLab, syncDesignBoards, writeLab, type DesignMateDeps } from "../design-mate.js";
import { followupObjectiveId, listObjectives, openObjective } from "../cos/objectives.js";
import { listDomainRuns, readDomainRun, saveDomainRun } from "../store.js";
import type { DomainRun } from "../types.js";

// What George pins on a lab's board must not vanish. Liesel hands notes over once and keeps no copy to ask
// for again, so these tests stop Flyd at each step after the hand-over and start it again, as a crash and
// restart of Core would, and check the notes are acted on once and answered.

let home: string;
let lab: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-board-recovery-"));
  lab = join(home, "lab");
  mkdirSync(lab, { recursive: true });
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_SKILLS_DIR = join(home, "skills");
  process.env.FLYD_LABS_DIR = join(home, "labs");
  process.env.FLYD_COS = "1";
});

afterEach(() => {
  for (const name of ["FLYD_COMMAND_DIR", "FLYD_SKILLS_DIR", "FLYD_LABS_DIR", "FLYD_COS"]) delete process.env[name];
  vi.restoreAllMocks();
  rmSync(home, { recursive: true, force: true });
});

const NOTE: PollAnswer = { status: "feedback", prompts: [{ prompt: "warmer", uid: "note-1", item: { id: "v1", label: "V1 · Title card" } }] };
const forever = () => new Promise<PollAnswer>(() => undefined);

async function until(done: () => boolean, what: string): Promise<void> {
  for (let tries = 0; tries < 400; tries++) { if (done()) return; await new Promise((resolve) => setTimeout(resolve, 5)); }
  throw new Error(`never happened: ${what}`);
}

/** A board that hands over `answers` in turn, then waits like an idle long poll. */
const handsOver = (...answers: PollAnswer[]) => async () => answers.shift() ?? forever();

function watchOf(onFeedback: BoardWatch["onFeedback"], runId = "lab-1"): BoardWatch {
  return { runId, labDir: lab, board: { url: "http://127.0.0.1:4747/board/a1b2c3d4e5f6", key: "a1b2c3d4e5f6", dir: join(lab, "board") }, onFeedback };
}

const settled = () => { try { return readFileSync(join(lab, "board-feedback-settled.jsonl"), "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { state: string }).state); } catch { return []; } };

describe("board feedback survives a crash and a restart", () => {
  it("acts on notes that were received but not yet acted on when Core died", async () => {
    const first = new BoardWatcher({ poll: handsOver(NOTE), cli: async () => "", retryMs: 1 });
    // Core dies as the lab starts on the notes: nothing has been done with them.
    first.sync([watchOf(() => { first.stop(); return new Promise<string>(() => undefined); })]);
    await until(() => feedbackStates(lab).length === 1, "the notes are on record");
    expect(settled()).toEqual([]);

    const got: BoardFeedback[] = [];
    const replies: string[] = [];
    // Restart. Liesel has nothing more to hand over: the record in the lab's folder is all there is.
    const second = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    second.sync([watchOf(async (feedback) => { got.push(feedback); return "Another round with your notes."; })]);
    await until(() => replies.length === 1, "the answer is posted");
    expect(got).toEqual([{ notes: ["V1 · Title card: warmer"], ids: ["note-1"] }]);
    expect(settled()).toEqual(["handled", "replied"]);
    second.stop();

    // A third start finds nothing left to do.
    const third = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    third.sync([watchOf(async (feedback) => { got.push(feedback); return "again"; })]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(got).toHaveLength(1);
    expect(replies).toHaveLength(1);
    third.stop();
  });

  it("asks the lab again with the same ids when Core died after acting but before that was recorded", async () => {
    const acted: string[] = [];
    const replies: string[] = [];
    const dying: JournalAppend = (file, line) => {
      if (file.endsWith("board-feedback-settled.jsonl")) { first.stop(); throw new Error("Core died here"); }
      durableAppend(file, line);
    };
    const first: BoardWatcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1, append: dying });
    first.sync([watchOf(async (feedback) => { acted.push(feedback.ids.join()); return "Another round."; })]);
    await until(() => acted.length === 1, "the lab acted");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled()).toEqual([]);
    expect(replies).toEqual([]);

    const second = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    second.sync([watchOf(async (feedback) => { acted.push(feedback.ids.join()); return "Another round."; })]);
    await until(() => replies.length === 1, "the answer is posted");
    // The lab is asked again with the same ids; making that one piece of work is the lab's follow-up id (next test).
    expect(acted).toEqual(["note-1", "note-1"]);
    second.stop();
  });

  it("posts the answer without acting again when Core died between acting and answering", async () => {
    let acted = 0;
    const first: BoardWatcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async () => { first.stop(); throw new Error("Core died here"); }, retryMs: 1 });
    first.sync([watchOf(async () => { acted += 1; return "Another round with your notes."; })]);
    await until(() => settled().includes("handled"), "acting is on record");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled()).toEqual(["handled"]);

    const replies: string[] = [];
    const second = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    second.sync([watchOf(async () => { acted += 1; return "a different answer"; })]);
    await until(() => replies.length === 1, "the answer is posted");
    expect(acted).toBe(1);
    expect(replies).toEqual(["Another round with your notes."]);
    expect(settled()).toEqual(["handled", "replied"]);
    second.stop();
  });

  it("answers a second time, and never acts a second time, when only the record of answering was lost", async () => {
    let acted = 0;
    const replies: string[] = [];
    const dying: JournalAppend = (file, line) => {
      if (line.includes('"state":"replied"')) { first.stop(); throw new Error("Core died here"); }
      durableAppend(file, line);
    };
    const first: BoardWatcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1, append: dying });
    first.sync([watchOf(async () => { acted += 1; return "Another round."; })]);
    await until(() => replies.length === 1, "the first answer is posted");
    await new Promise((resolve) => setTimeout(resolve, 20));

    const second = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    second.sync([watchOf(async () => { acted += 1; return "x"; })]);
    await until(() => replies.length === 2, "the answer is posted again");
    expect(acted).toBe(1);
    expect(replies).toEqual(["Another round.", "Another round."]);
    second.stop();
  });

  it("tries again when acting fails, and after the last try says plainly that it could not", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let tries = 0;
    const replies: string[] = [];
    const watcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    watcher.sync([watchOf(async () => { tries += 1; if (tries < 2) throw new Error("the store was locked"); return "Another round."; })]);
    await until(() => replies.length === 1, "the answer is posted");
    expect(tries).toBe(2);
    expect(replies).toEqual(["Another round."]);
    expect(settled()).toEqual(["failed", "handled", "replied"]);
    watcher.stop();

    rmSync(lab, { recursive: true, force: true });
    mkdirSync(lab, { recursive: true });
    let hopeless = 0;
    const gaveUp: string[] = [];
    const stuck = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { gaveUp.push(args[3]!); return ""; }, retryMs: 1 });
    stuck.sync([watchOf(async () => { hopeless += 1; throw new Error("no project folder"); })]);
    await until(() => gaveUp.length === 1, "he is told");
    expect(hopeless).toBe(FEEDBACK_ATTEMPTS);
    expect(gaveUp).toEqual(["I couldn't act on that: no project folder"]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(hopeless).toBe(FEEDBACK_ATTEMPTS);
    stuck.stop();
  });

  it("keeps trying to post the answer while Liesel refuses it, then stops", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let acted = 0;
    let posts = 0;
    const watcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async () => { posts += 1; throw new Error("liesel reply failed"); }, retryMs: 1 });
    watcher.sync([watchOf(async () => { acted += 1; return "Another round."; })]);
    await until(() => settled().includes("abandoned"), "it stops trying");
    expect(acted).toBe(1);
    expect(posts).toBe(FEEDBACK_ATTEMPTS);
    watcher.stop();
  });

  it("still acts on notes it could not write down, since they exist nowhere else", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const replies: string[] = [];
    let acted = 0;
    const watcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1, append: () => { throw new Error("ENOSPC: no space left on device"); } });
    watcher.sync([watchOf(async () => { acted += 1; return "Another round."; })]);
    await until(() => replies.length === 1, "the answer is posted");
    expect(acted).toBe(1);
    expect(warned.mock.calls.some((call) => String(call[0]).includes("could not write board-feedback.jsonl"))).toBe(true);
    watcher.stop();
  });


  it("deduplicates leased feedback without prompt IDs across two polls", async () => {
    const noIds: PollAnswer = {
      status: "feedback",
      delivery_id: "e".repeat(48),
      prompts: [{ prompt: "Move the headline up", item: { id: "v2", label: "V2" } }],
    };
    let polls = 0;
    let acks = 0;
    let acted = 0;
    const watcher = new BoardWatcher({
      poll: async () => (++polls <= 2 ? noIds : forever()),
      ack: async () => { acks += 1; },
      cli: async () => "",
      retryMs: 1,
    });
    watcher.sync([watchOf(async () => { acted += 1; return "Handled."; })]);
    await until(() => polls >= 3, "both delivered copies seen");
    expect(acks).toBe(2); // replay ACKs, but the action remains deduplicated.
    expect(acted).toBe(1);
    expect(feedbackStates(lab)).toHaveLength(1);
    watcher.stop();
  });

  it("never ACKs a leased batch before the exact payload is durably journaled", async () => {
    const leased: PollAnswer = { ...NOTE, delivery_id: "a".repeat(48) };
    let polls = 0;
    let deniedWrite = false;
    let acks = 0;
    let acted = 0;
    const replies: string[] = [];
    const watcher = new BoardWatcher({
      poll: async () => (++polls <= 2 ? leased : forever()),
      ack: async () => { acks += 1; },
      cli: async (args) => { replies.push(args[3]!); return ""; },
      retryMs: 1,
      append: (file, line) => {
        if (file.endsWith("board-feedback.jsonl") && !deniedWrite) {
          deniedWrite = true;
          throw new Error("ENOSPC");
        }
        durableAppend(file, line);
      },
    });
    watcher.sync([watchOf(async () => { acted += 1; return "Another round."; })]);
    await until(() => replies.length === 1, "the saved lease was acknowledged and handled");
    expect(deniedWrite).toBe(true);
    expect(polls).toBeGreaterThanOrEqual(2);
    expect(acks).toBe(1);
    expect(acted).toBe(1);
    expect(feedbackStates(lab)).toHaveLength(1);
    watcher.stop();
  });

  it("does not act on a leased note while acknowledgement is unconfirmed", async () => {
    const leased: PollAnswer = { ...NOTE, delivery_id: "d".repeat(48) };
    let attempts = 0;
    let acted = 0;
    let permitAck!: () => void;
    const gate = new Promise<void>((resolve) => { permitAck = resolve; });
    let polled = 0;
    const replies: string[] = [];
    const watcher = new BoardWatcher({
      poll: async () => (++polled === 1 ? leased : forever()),
      ack: async () => { attempts += 1; if (attempts === 1) throw new Error("ACK lost"); await gate; },
      cli: async (args) => { replies.push(args[3]!); return ""; },
      retryMs: 1,
    });
    watcher.sync([watchOf(async () => { acted += 1; return "Handled."; })]);
    await until(() => attempts >= 2, "ACK remains in flight on retry");
    expect(acted).toBe(0);
    expect(polled).toBe(1);
    permitAck();
    await until(() => replies.length === 1, "lease acknowledged and handled");
    expect(acted).toBe(1);
    watcher.stop();
  });

  it("replays a journaled but unACKed lease after a crash without duplicating the action", async () => {
    const leased: PollAnswer = { ...NOTE, delivery_id: "b".repeat(48) };
    let firstAcks = 0;
    const first = new BoardWatcher({
      poll: handsOver(leased), retryMs: 1,
      ack: async () => { firstAcks += 1; first.stop(); throw new Error("lost ACK"); },
      cli: async () => "",
    });
    first.sync([watchOf(async () => { throw new Error("must not act until ACK"); })]);
    await until(() => firstAcks === 1, "the first ACK failed after journaling");
    expect(feedbackStates(lab)).toHaveLength(1);
    expect(settled()).toEqual([]);

    let acted = 0;
    let acks = 0;
    const replies: string[] = [];
    const second = new BoardWatcher({
      poll: forever, retryMs: 1,
      ack: async (_dir, deliveryId) => { expect(deliveryId).toBe("b".repeat(48)); acks += 1; },
      cli: async (args) => { replies.push(args[3]!); return ""; },
    });
    second.sync([watchOf(async () => { acted += 1; return "Resumed exactly once."; })]);
    await until(() => replies.length === 1, "the pending journal was resumed");
    expect(acks).toBe(1);
    expect(acted).toBe(1);
    expect(settled()).toEqual(["handled", "replied"]);
    second.stop();
  });

  it("treats the same notes handed over twice as one piece of work", async () => {
    let acted = 0;
    const replies: string[] = [];
    const watcher = new BoardWatcher({ poll: handsOver(NOTE, structuredClone(NOTE)), cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    watcher.sync([watchOf(async () => { acted += 1; return "Another round."; })]);
    await until(() => replies.length === 1, "the answer is posted");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(acted).toBe(1);
    expect(replies).toHaveLength(1);
    expect(feedbackStates(lab)).toHaveLength(1);
    watcher.stop();
  });

  it("collects the notes once Liesel is back", async () => {
    let asked = 0;
    const replies: string[] = [];
    const watcher = new BoardWatcher({
      poll: async () => { asked += 1; if (asked <= 2) throw new Error("ECONNREFUSED 127.0.0.1:4747"); return asked === 3 ? NOTE : forever(); },
      cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1,
    });
    watcher.sync([watchOf(async () => "Another round.")]);
    await until(() => replies.length === 1, "the answer is posted");
    expect(asked).toBeGreaterThanOrEqual(3);
    watcher.stop();
  });

  it("never replays what was recorded before deliveries had ids, or a line cut short by a crash", async () => {
    writeFileSync(join(lab, "board-feedback.jsonl"), `${JSON.stringify({ at: "2026-11-01T00:00:00.000Z", prompts: [{ prompt: "old note", prompt_id: "old" }] })}\n{"id":"cut","at":"2026-12-0`);
    let acted = 0;
    const watcher = new BoardWatcher({ poll: forever, cli: async () => "", retryMs: 1 });
    watcher.sync([watchOf(async () => { acted += 1; return "x"; })]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(acted).toBe(0);
    expect(feedbackStates(lab)).toEqual([]);
    watcher.stop();
  });

  it("keeps a new delivery readable when the last line on record was cut short by a crash", async () => {
    writeFileSync(join(lab, "board-feedback.jsonl"), `{"id":"cut","at":"2026-12-0`);
    const first = new BoardWatcher({ poll: handsOver(NOTE), cli: async () => "", retryMs: 1 });
    first.sync([watchOf(() => { first.stop(); return new Promise<string>(() => undefined); })]);
    await until(() => feedbackStates(lab).length === 1, "the new notes are readable on record");

    const replies: string[] = [];
    const second = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    second.sync([watchOf(async () => "Another round.")]);
    await until(() => replies.length === 1, "they are acted on after the restart");
    second.stop();

    // The same for the record of what was done: a cut line never hides the next one.
    appendFileSync(join(lab, "board-feedback-settled.jsonl"), `{"id":"x","state":"repl`);
    durableAppend(join(lab, "board-feedback-settled.jsonl"), `${JSON.stringify({ id: "y", at: "t", state: "replied" })}\n`);
    expect(readFileSync(join(lab, "board-feedback-settled.jsonl"), "utf8").trim().split("\n").at(-1)).toBe(JSON.stringify({ id: "y", at: "t", state: "replied" }));
  });

  it("never has two listeners acting on the same notes when a board is dropped and listened to again mid-work", async () => {
    let acting = 0;
    let most = 0;
    let acted = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const replies: string[] = [];
    const watcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    const watch = watchOf(async () => { acted += 1; acting += 1; most = Math.max(most, acting); await held; acting -= 1; return "Another round."; });
    watcher.sync([watch]);
    await until(() => acting === 1, "the lab is acting on the notes");
    // One tick leaves the board out (its record could not be read just then), the next lists it again.
    watcher.sync([]);
    watcher.sync([watch]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(most).toBe(1);
    release();
    await until(() => replies.length === 1, "the answer is posted");
    await new Promise((resolve) => setTimeout(resolve, 30));
    // Acted on once: the first listener recorded it although it had been told to stop, and the second only answered.
    expect(acted).toBe(1);
    expect(replies).toEqual(["Another round."]);
    watcher.stop();
  });

  it("does not post the answer twice when listening is stopped while the answer is being posted", async () => {
    const replies: string[] = [];
    let release!: () => void;
    const posting = new Promise<void>((resolve) => { release = resolve; });
    const first: BoardWatcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { replies.push(args[3]!); first.stop(); await posting; return ""; }, retryMs: 1 });
    first.sync([watchOf(async () => "Another round.")]);
    await until(() => replies.length === 1, "the answer is being posted");
    release();
    await until(() => settled().includes("replied"), "the answer is on record although listening had stopped");
    const second = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    second.sync([watchOf(async () => "x")]);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(replies).toEqual(["Another round."]);
    second.stop();
  });

  it("names a delivery by its notes' own ids, in any order, and by its moment when a note has none", () => {
    const a = { prompt: "a", uid: "u-a" };
    const b = { prompt: "b", prompt_id: "p-b" };
    expect(receiptId("lab-1", [a, b], "t1")).toBe(receiptId("lab-1", [b, a], "t2"));
    expect(receiptId("lab-1", [a, b], "t1")).not.toBe(receiptId("lab-2", [a, b], "t1"));
    expect(receiptId("lab-1", [{ prompt: "no id" }], "t1")).not.toBe(receiptId("lab-1", [{ prompt: "no id" }], "t2"));
  });
});

const PAGE = "<!doctype html><html><body><h1>V</h1></body></html>";
function team(): DesignMateDeps {
  return {
    complete: async (prompt) => {
      if (prompt.startsWith("You are Flyd")) return JSON.stringify({ verdict: "accept", notes: [] });
      if (prompt.includes("The lab is finished")) return JSON.stringify({ pick: 1, presentation: "The first." });
      if (prompt.includes("has brought you his brief")) return JSON.stringify({ audience: { who: "a visitor", where: "on a laptop", what: "see the studio" }, brief: "A poster.", versions: [{ name: "One", idea: "a" }, { name: "Two", idea: "b" }, { name: "Three", idea: "c" }] });
      if (prompt.includes("You are a designer")) return "```html\n" + PAGE + "\n```";
      return JSON.stringify({ score: 9, critique: "Keep it." });
    },
    shoot: async (_page, shot) => { writeFileSync(shot, "png"); },
    board: async (input) => ({ url: "http://127.0.0.1:4747/board/a1b2c3d4e5f6", key: "a1b2c3d4e5f6", dir: join(input.labDir, "board") }),
  };
}

/** A finished lab that belongs to an objective, as one handed off from chat does. */
async function finishedLab(): Promise<DomainRun> {
  const objective = openObjective({ words: "a poster for the studio", flydNotes: "", origin: { surface: "chat" } });
  const run = dispatchDesignMate({ originalMessage: "a poster for the studio", intendedOutcome: "Poster", doneWhen: ["three versions"], objectiveId: objective.id });
  const done = await driveDesignRun(run, team());
  expect(done.status).toBe("completed");
  return done;
}

describe("the lab's own follow-up, taken up again after a crash", () => {
  it("makes one next round and one objective, however many times the same notes are taken up", async () => {
    const run = await finishedLab();
    const dir = join(process.env.FLYD_LABS_DIR!, run.id);
    const replies: string[] = [];
    let handled = 0;
    const real = (feedback: BoardFeedback) => { handled += 1; return answerFromBoard(readDomainRun(run.id)!, feedback); };
    // Core dies after the next round is on record but before the watcher records that it acted.
    const dying: JournalAppend = (file, line) => {
      if (file.endsWith("board-feedback-settled.jsonl")) { first.stop(); throw new Error("Core died here"); }
      durableAppend(file, line);
    };
    const first: BoardWatcher = new BoardWatcher({ poll: handsOver(NOTE), cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1, append: dying });
    first.sync([{ ...watchOf(real, run.id), labDir: dir }]);
    await until(() => handled === 1, "the lab acted");
    await until(() => listDomainRuns().some((candidate) => candidate.request.parentRequestId === run.id), "the next round is on record");
    await new Promise((resolve) => setTimeout(resolve, 20));

    const second = new BoardWatcher({ poll: forever, cli: async (args) => { replies.push(args[3]!); return ""; }, retryMs: 1 });
    second.sync([{ ...watchOf(real, run.id), labDir: dir }]);
    await until(() => replies.length === 1, "the answer is posted");
    second.stop();

    expect(handled).toBe(2);
    const rounds = listDomainRuns().filter((candidate) => candidate.request.parentRequestId === run.id);
    expect(rounds).toHaveLength(1);
    expect(rounds[0]!.request.originalMessage).toContain("V1 · Title card: warmer");
    // One adopted objective for it, not a second and not a failed adoption.
    const adopted = listObjectives().filter((objective) => objective.runs.includes(rounds[0]!.id));
    expect(adopted.map((objective) => objective.id)).toEqual([followupObjectiveId(rounds[0]!.id)]);
    expect(replies).toEqual(["Taking your notes into another round now. It comes back on a new board."]);
    expect(feedbackStates(dir).map((state) => [state.replied, state.failures])).toEqual([[true, 0]]);
  });
});

describe("which boards Flyd listens to", () => {
  it("leaves a board alone three weeks after its lab finished, and listens again once he opens it through Flyd", async () => {
    const run = await finishedLab();
    const now = new Date("2026-12-08T03:00:00.000Z");
    const watcher = new BoardWatcher({ poll: forever, cli: async () => "", retryMs: 1 });
    expect(syncDesignBoards({ watcher, now })).toEqual([run.id]);

    const old = new Date(now.getTime() - (BOARD_WATCH_DAYS + 9) * 86_400_000).toISOString();
    saveDomainRun({ ...readDomainRun(run.id)!, updatedAt: old });
    expect(syncDesignBoards({ watcher, now })).toEqual([]);
    expect(watcher.watching()).toEqual([]);

    // Some other board's key changes nothing.
    expect(noteBoardOpened("zzzzzzzzzzzz", now)).toBe(false);
    expect(syncDesignBoards({ watcher, now })).toEqual([]);

    // Opening only leaves a note in the lab's folder (the view is its own process); it listens to nothing itself.
    const before = readFileSync(join(process.env.FLYD_LABS_DIR!, run.id, "lab.json"), "utf8");
    expect(noteBoardOpened("a1b2c3d4e5f6", now)).toBe(true);
    expect(watcher.watching()).toEqual([]);
    expect(readFileSync(join(process.env.FLYD_LABS_DIR!, run.id, "lab.json"), "utf8")).toBe(before);
    // Core's next tick picks it up, and no new work came of opening it.
    expect(syncDesignBoards({ watcher, now })).toEqual([run.id]);
    expect(watcher.watching()).toEqual([run.id]);
    expect(listDomainRuns().filter((candidate) => candidate.request.parentRequestId === run.id)).toEqual([]);

    // Three weeks after that opening it is left alone again.
    expect(syncDesignBoards({ watcher, now: new Date(now.getTime() + (BOARD_WATCH_DAYS + 1) * 86_400_000) })).toEqual([]);

    // A board he ended is never picked up by opening it.
    const lab = readLab(run.id)!;
    writeLab(run.id, { ...lab, board: { ...lab.board!, ended: true } }, process.env.FLYD_LABS_DIR!);
    expect(noteBoardOpened("a1b2c3d4e5f6", now)).toBe(false);
    watcher.stop();
  });
});

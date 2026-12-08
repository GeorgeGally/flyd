import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { FlydDesk, generalChatDay } from "../../conversation-view/flyd-desk.js";
import { FlydConversationSource } from "../../conversation-view/flyd-source.js";
import type { Dispatch } from "../cos/dispatch.js";
import { listObjectives, mutateObjective, openObjective, readObjective } from "../cos/objectives.js";
import { cosTick, type CosTickDeps } from "../cos/tick.js";
import type { Objective } from "../cos/types.js";
import { acceptResponsibility, linkResponsibilityObjective } from "../entourage/responsibilities.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";

// A Chief of Staff result counts as told only once it is written, and arrives whole: a short lead, then the full result
// with its links and list. One journey per place a result lands, from cosTick to what the conversation view reads.

const notified = vi.hoisted(() => [] as string[]);
vi.mock("../../runtime/delivered.js", () => ({
  deliverOnce: async (reports: Array<{ key: string; line: string }>) => {
    notified.push(...reports.map((report) => report.line));
    return { told: reports, shown: reports, screened: [], owed: [], states: {} };
  },
}));

/** A research result as the Librarian returns one: well past the old 4,000 and 6,000-character cuts. */
const ITEMS = Array.from({ length: 120 }, (_, index) => `- Venue ${index + 1}: [booking page](https://example.com/venues/${index + 1}) seats ${40 + index}`);
const LONG = ["I found 120 venues that fit the brief.", "", ...ITEMS, "", "Sources: https://example.com/survey-2026"].join("\n");

let home: string;
let store: IntelligenceEventStore;
let desk: FlydDesk;
let source: FlydConversationSource;
const answerDir = () => join(home, "view", "deferred-answers");

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-deliver-"));
  // Local noon, so every message of a journey falls in the same day of the general chat.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 7, 12));
  vi.stubEnv("FLYD_DIR", join(home, "flyd"));
  vi.stubEnv("FLYD_COMMAND_DIR", join(home, "command"));
  vi.stubEnv("FLYD_COS", "1");
  // The bridge is on unless rolled back with 0; these journeys run with it unset.
  delete process.env.FLYD_COS_BRIDGE;
  store = new IntelligenceEventStore();
  notified.length = 0;
  worded = 0;
  desk = new FlydDesk({ dir: join(home, "view", "asks"), answer: async (question, history, _step, turn) => {
    heard = history.map((message) => String(message.content));
    if (question === "hello" || question === "Which venue is first?") return "Hello.";
    openObjective({ words: question, flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: turn!.source.sessionId, turnId: turn!.source.turnId } });
    return { deferred: true };
  } });
  source = new FlydConversationSource({ desk });
  desk.ask("hello", [], "conversation");
  await settle();
  await source.listSessions();
});
afterEach(() => {
  store.close();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  chmodSync(home, 0o700);
  rmSync(home, { recursive: true, force: true });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let worded = 0;
/** What the last answer in the conversation view was given as its history. */
let heard: string[] = [];

function deps(): CosTickDeps {
  const dispatch: Dispatch = async (objective, brief, requestId) => {
    if (!readDomainRun(requestId)) {
      const at = new Date().toISOString();
      createDomainRun({ id: requestId, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
        request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id } });
    }
    return { ref: requestId };
  };
  const decision: ExecutiveDecisionRecord = { schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "domain.knowledge", sourceEventId: "e", taskId: "x",
    disposition: "handle_internally", reason: "finished", summary: "Found the venues.", evidenceRefs: [], verification: { status: "verified", evidenceRefs: [] },
    show: true, notify: true, createdAt: new Date().toISOString() };
  return {
    store, dispatch, answerDir: answerDir(), decide: async () => decision,
    tell: async (run) => { notified.push(run.id); },
    leadReview: async () => JSON.stringify({ met: true, missing: "", decision: "The list answers the brief." }),
    complete: async (prompt: string) => prompt.includes("Flyd handed you this piece")
      ? JSON.stringify({ team: "knowledge", outcome: "Find venues for the launch", done_when: ["venues listed with booking links"] })
      : prompt.startsWith("Answer George's question") ? (worded++, JSON.stringify)({ answer: "There are 120 venues that fit; every booking link is below." })
      : JSON.stringify({ met: true }),
  };
}

/** Starts the objective's run, finishes it with the long result, and lets the Chief of Staff report it. */
async function finish(objective: Objective, d = deps()): Promise<void> {
  await cosTick(d);
  updateDomainRun(`${objective.id}-r1`, (run) => ({ ...run, status: "completed", updatedAt: new Date().toISOString(),
    result: { format: "structured", brief: LONG, detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" } }));
  await cosTick(d);
  await cosTick(d);
}

async function shown(sessionId: string): Promise<string[]> {
  return (await source.read(sessionId)).messages.filter((message) => message.role === "assistant").map((message) => message.text);
}

/** Every venue, its link and the source line, in order, inside one message. */
function whole(text: string | undefined): void {
  expect(text).toBeDefined();
  let from = 0;
  for (const line of [...ITEMS, "Sources: https://example.com/survey-2026"]) {
    const at = text!.indexOf(line, from);
    expect(at, line).toBeGreaterThanOrEqual(from);
    from = at + line.length;
  }
}

async function windowObjective(words: string, session = "window:abcdefgh"): Promise<Objective> {
  desk.ask(words, [], session);
  await settle();
  return listObjectives().find((objective) => objective.words === words)!;
}

function standing(sessionId?: string): Objective {
  const accepted = acceptResponsibility({ leadId: "mentor", subjectKind: "area", subject: "Launch venues",
    userWords: "Look after finding venues for the launch.", sessionId: "s1", turnId: "t1" });
  const objective = openObjective({ words: "Look after finding venues for the launch.", flydNotes: "",
    origin: { surface: "chat", ...(sessionId ? { sessionId } : {}) }, responsibilityId: accepted.id, lead: "mentor", standingAcceptanceId: accepted.acceptanceId });
  linkResponsibilityObjective(accepted.id, objective.id);
  return objective;
}

describe("a Chief of Staff result reaches the conversation whole, once, and only counts as told once written", () => {
  it("answers window work once under its message: the lead, then every link and list item, with no second card", async () => {
    const objective = await windowObjective("Find venues for the launch");
    await finish(objective);
    const answer = await shown("window:abcdefgh");
    expect(answer).toHaveLength(1);
    expect(answer[0]!.startsWith("There are 120 venues that fit; every booking link is below.\n\n")).toBe(true);
    whole(answer[0]);
    expect(readObjective(objective.id)!.reportIds).toHaveLength(1);
    expect(notified).toEqual([]);
  });

  it("shows general-chat and agenda work in the general chat whole, with the bridge unset", async () => {
    const general = openObjective({ words: "Find venues for the launch", flydNotes: "", origin: { surface: "live" } });
    const agenda = openObjective({ words: "Find venues for the launch", flydNotes: "", origin: { surface: "agenda" } });
    await finish(general);
    await finish(agenda);
    const cards = (await shown(generalChatDay(new Date().toISOString()))).filter((text) => text.includes("Venue 1:"));
    expect(cards).toHaveLength(2);
    for (const card of cards) whole(card);
    // The notification still says only the outcome; the chat card carries the whole result.
    expect(notified).toEqual([`${general.id}-r1`, `${agenda.id}-r1`]);

    // Flyd's next reply in that chat has both results in its history, each cut to 4,000 characters for the model.
    desk.ask("Which venue is first?", [], "conversation");
    await settle();
    const results = heard.filter((content) => content.includes("Venue 1:"));
    expect(results).toHaveLength(2);
    for (const content of results) expect(content.length).toBeLessThanOrEqual(4_000);
  });

  it("keeps standing work's chat result whole, and lands an unreadable session's result in the general chat", async () => {
    const inWindow = standing("view:window:12345678");
    await finish(inWindow);
    const [windowCard] = (await shown("window:12345678")).filter((text) => text.includes("Venue 1:"));
    whole(windowCard);
    const unsafe = standing("view:window:no spaces allowed");
    await finish(unsafe);
    const [generalCard] = (await shown(generalChatDay(new Date().toISOString()))).filter((text) => text.includes("Venue 1:"));
    whole(generalCard);
    expect(readObjective(unsafe.id)!.reportIds).toHaveLength(1);
  });

  it("leaves a failed write untold and counted, retries the same report once a lease, and writes it once", async () => {
    mkdirSync(answerDir(), { recursive: true });
    chmodSync(answerDir(), 0o500);
    const objective = await windowObjective("Find venues for the launch");
    await finish(objective);
    const failed = readObjective(objective.id)!;
    expect(failed.reportIds).toEqual([]);
    expect(failed.told?.some((line) => line.id.startsWith("report:"))).toBeFalsy();
    expect(failed.status).toBe("working");
    expect(failed.recoveryFailures?.count).toBe(1);
    const reportId = failed.pendingReport?.id;
    expect(reportId).toBeDefined();
    expect(reportId).not.toMatch(/:closed:/);
    expect(worded).toBe(1);
    expect((await shown("window:abcdefgh")).filter((text) => text.includes("Venue 1:"))).toEqual([]);

    // Inside its two-minute lease nothing is tried again and no other report takes its place.
    await cosTick(deps());
    expect(worded).toBe(1);
    vi.setSystemTime(new Date(Date.now() + 2 * 60_000));
    await cosTick(deps());
    expect(worded).toBe(2);
    expect(readObjective(objective.id)!.pendingReport?.id).toBe(reportId);
    expect(readObjective(objective.id)!.reportIds).toEqual([]);

    chmodSync(answerDir(), 0o700);
    vi.setSystemTime(new Date(Date.now() + 2 * 60_000));
    await cosTick(deps());
    await cosTick(deps());
    const told = readObjective(objective.id)!;
    expect(told.status).toBe("done");
    expect(told.reportIds).toEqual([reportId]);
    expect(told.told?.filter((line) => line.id.startsWith("report:"))).toHaveLength(1);
    const [answer] = (await shown("window:abcdefgh")).filter((text) => text.includes("Venue 1:"));
    expect(answer!.startsWith("There are 120 venues that fit; every booking link is below.\n\n")).toBe(true);
    whole(answer);
    expect(readDeferredAnswers(answerDir())).toHaveLength(1);
  });

  it("writes a replayed report once, and keeps answers apart when two objectives ended on one run", async () => {
    const objective = await windowObjective("Find venues for the launch");
    await finish(objective);
    // A crash after the write but before the report was recorded: the claim is left, the record is not.
    const reportId = readObjective(objective.id)!.reportIds[0]!;
    mutateObjective(objective.id, (current) => current && ({ ...current, status: "working", reportIds: [], told: [], finalOutcome: undefined,
      pendingReport: { id: reportId, token: "lost", at: new Date(0).toISOString(), targetStatus: "done", briefRevision: 0 } }));
    await cosTick(deps());
    expect(readObjective(objective.id)!.reportIds).toEqual([reportId]);
    expect(readDeferredAnswers(answerDir())).toHaveLength(1);

    // The file under this run's id is another turn's answer, so this turn still gets its own.
    const second = await windowObjective("Find venues for the second launch", "window:bcdefghi");
    const legacy = join(answerDir(), `${createHash("sha256").update(`${second.id}-r1`).digest("hex")}.json`);
    writeFileSync(legacy, JSON.stringify({ runId: `${second.id}-r1`, sessionId: "window:abcdefgh", turnId: "ask:someone-else", text: "Another turn's answer.", at: new Date().toISOString() }));
    await finish(second);
    whole((await shown("window:bcdefghi")).find((text) => text.includes("Venue 1:")));
    expect(readDeferredAnswers(answerDir())).toHaveLength(3);
  });

  it("counts an answer written under its run before the upgrade as already said", async () => {
    const objective = await windowObjective("Find venues for the launch");
    const turnId = objective.origin.turnId!;
    mkdirSync(answerDir(), { recursive: true });
    writeFileSync(join(answerDir(), `${createHash("sha256").update(`${objective.id}-r1`).digest("hex")}.json`),
      JSON.stringify({ runId: `${objective.id}-r1`, sessionId: "window:abcdefgh", turnId, text: "Said before the upgrade.", at: new Date().toISOString() }));
    await finish(objective);
    expect(readObjective(objective.id)!.reportIds).toHaveLength(1);
    expect(readDeferredAnswers(answerDir()).map((answer) => answer.text)).toEqual(["Said before the upgrade."]);
  });
});

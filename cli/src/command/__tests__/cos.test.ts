import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { handOffProject, runAssistantTool } from "../../runtime/assistant-tools.js";
import { handOnQuestion } from "../../runtime/unanswered.js";
import { chatToolSet } from "../../runtime/conversation-responder.js";
import { planTurn } from "../../runtime/turn-plan.js";
import { runRequestId, type Dispatch } from "../cos/dispatch.js";
import { intakePrompt, parseIntake } from "../cos/intake.js";
import { cosEnabled, listObjectives, mutateObjective, openObjective, readObjective } from "../cos/objectives.js";
import { acceptancePrompt, cosReports, cosTick } from "../cos/tick.js";
import type { CosReport } from "../cos/types.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import { firstmateRequestBody } from "../firstmate.js";
import { notifyRun } from "../scheduler.js";
import type { DomainRun } from "../types.js";

let home: string;
describe("independent acceptance evidence contract", () => {
  it("distinguishes merged code and green checks from installed or real-world success", () => {
    const objective = openObjective({
      words: "Build and verify the installed Mac view", flydNotes: "",
      origin: { surface: "chat" },
    });
    const prompt = acceptancePrompt(objective, [], {
      facts: "https://github.com/GeorgeGally/flyd/pull/251: merged; all 8 checks passed",
      quoted: "changed files: cli/src/conversation-view/server.ts",
    });
    expect(prompt).toContain("passing checks establish only");
    expect(prompt).toContain("not proof the user's request is met");
    expect(prompt).toContain("installed or external-effect verification is absent, name it in unproven; it is not a defect");
    // Missing proof is a caveat now; only a named defect sends work back.
    expect(prompt).toContain("never put missing proof there");
    expect(prompt).not.toContain("met:false");
  });
});


beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  process.env.FLYD_COS = "0";
  rmSync(home, { recursive: true, force: true });
});

const BRIEF = JSON.stringify({
  team: "knowledge", outcome: "Compare Stripe and Paddle fees at his volume", done_when: ["both fee tables are sourced"],
  decisions: { comes_back: ["which provider to sign up with"], settled_by_policy: ["which currency to compare in"] },
});

it("runs the Chief of Staff by default and turns it off only by explicit rollback", () => {
  delete process.env.FLYD_COS;
  expect(cosEnabled()).toBe(true);
  expect(cosEnabled("")).toBe(true);
  expect(cosEnabled("1")).toBe(true);
  expect(cosEnabled("yes")).toBe(true);
  for (const rollback of ["0", "off", "false", "no", " OFF "]) expect(cosEnabled(rollback)).toBe(false);
  process.env.FLYD_COS = "0";
  expect(cosEnabled()).toBe(false);
  process.env.FLYD_COS = "1";
  expect(cosEnabled()).toBe(true);
});

const decision = (): ExecutiveDecisionRecord => ({
  schema: "flyd.executive-decision.v1", decisionId: "decision-cos", sourceId: "domain.knowledge", sourceEventId: "event-cos", taskId: "x",
  disposition: "handle_internally", reason: "finished", summary: "Stripe is cheapest at your volume.", evidenceRefs: [],
  verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-11-11T00:00:00.000Z",
});

describe("Chief of Staff intake", () => {
  it("reads the team, brief and decisions field, and refuses a reading it cannot use", () => {
    // He never asked for sourced tables, so that point is Flyd's guess, and what he asked for is what done means.
    expect(parseIntake(BRIEF, { words: "stripe or paddle?" })).toEqual({
      team: "knowledge", outcome: "Compare Stripe and Paddle fees at his volume", doneWhen: ["What was asked for is done: “stripe or paddle?”"], assumptions: ["both fee tables are sourced"],
      decisions: { comesBack: ["which provider to sign up with"], settledByPolicy: ["which currency to compare in"] },
    });
    expect(parseIntake(JSON.stringify({ team: "coding", outcome: "Fix it", done_when: ["fixed"] }), {}, () => false)).toEqual({ refused: "code work needs a project folder that exists" });
    expect(parseIntake("not json", {})).toEqual({ refused: "intake did not return a brief" });
    expect(parseIntake(JSON.stringify({ team: "constructor", outcome: "x", done_when: ["y"] }), {})).toEqual({ refused: "intake named no team it can hand this to (constructor)" });
    // The decisions reach the team in its brief.
    const body = firstmateRequestBody({ id: "r", domain: "coding", originalMessage: "fix it", intendedOutcome: "Fix it", doneWhen: ["fixed"], createdAt: "", decisions: { comesBack: ["going live"], settledByPolicy: ["naming"] } });
    expect(body).toContain("Bring these calls back to George through Flyd: going live");
  });
});

describe("Chief of Staff tick", () => {
  function harness() {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const asked: string[] = [];
    const dispatched: string[] = [];
    const told: string[] = [];
    const said: CosReport[] = [];
    const dispatch: Dispatch = async (objective, brief) => {
      const id = runRequestId(objective);
      dispatched.push(id);
      const at = new Date().toISOString();
      const run: DomainRun = {
        id, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId: id },
        request: { id, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
      };
      return { ref: createDomainRun(run).run.id };
    };
    const deps = {
      store, dispatch,
      complete: async (prompt: string) => { if (prompt.includes('check the finished result')) return JSON.stringify({ addresses: true }); asked.push(prompt); return BRIEF; },
      decide: async () => decision(),
      tell: async (_run: DomainRun, _decision: ExecutiveDecisionRecord, key: string) => { told.push(key); },
      say: async (report: CosReport) => { said.push(report); },
    };
    return { store, asked, dispatched, told, said, deps };
  }

  it("briefs and dispatches once, a restart mid-intake replays the same request, and the finished run is reported once", async () => {
    const h = harness();
    const objective = openObjective({ words: "which is cheaper for me, stripe or paddle?", flydNotes: "He sells prints in EUR", origin: { surface: "chat" } });
    // A restart after the brief was kept but before dispatch: the same brief is dispatched, no second intake.
    mutateObjective(objective.id, (current) => current && { ...current, brief: parseIntake(BRIEF, {}) as never });
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect([h.asked.length, h.dispatched, readObjective(objective.id)?.status, readObjective(objective.id)?.runs]).toEqual([0, [runRequestId(objective)], "working", [runRequestId(objective)]]);

    // The run finishes: reviewed, one report, told once, and the objective is done.
    updateDomainRun(runRequestId(objective), (run) => ({ ...run, status: "completed", result: { format: "structured", brief: "Stripe is cheapest at your volume.", detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" } }));
    await cosTick(h.deps);
    await cosTick(h.deps);
    const reports = cosReports(objective.id, h.store);
    expect([h.told.length, reports.length, reports[0]?.kind, readObjective(objective.id)?.status]).toEqual([1, 1, "done", "done"]);
    expect(readDomainRun(runRequestId(objective))?.request.objectiveId).toBe(objective.id);
    h.store.close();
  });

  it("persists report intent before notifying, and keeps a claim when notification fails", async () => {
    const h = harness();
    const objective = openObjective({ words: "ambiguous request", flydNotes: "", origin: { surface: "chat" } });
    // Waiting on him with nothing asked and nothing planned: the report that asks is written, then told.
    mutateObjective(objective.id, (current) => current && { ...current, status: "needs_george", runs: [], plan: [] });
    const deps = {
      ...h.deps,
      complete: async () => "{}",
      say: async () => {
        expect(cosReports(objective.id, h.store)).toHaveLength(1);
        expect(readObjective(objective.id)?.pendingReport?.id.startsWith(`${objective.id}:`)).toBe(true);
        throw new Error("notification adapter crashed");
      },
    };
    await cosTick(deps);
    expect(cosReports(objective.id, h.store)).toHaveLength(1);
    expect(readObjective(objective.id)?.pendingReport).toBeDefined();
    expect(readObjective(objective.id)?.reportIds).toEqual([]);
    h.store.close();
  });

  it("records a bounded no-effect model intake failure without leaking provider error contents", async () => {
    const h = harness();
    const objective = openObjective({
      words: "Investigate a supplier", flydNotes: "", origin: { surface: "chat" },
    });
    const deps = {
      ...h.deps,
      complete: async () => { throw new Error("private calendar titles and credentials must never persist"); },
    };
    await cosTick(deps);
    expect(readObjective(objective.id)?.status).toBe("intake");
    await cosTick(deps);
    const current = readObjective(objective.id)!;
    expect(current.status).toBe("cancelled");
    expect(current.intakeFailed?.attempts).toBe(2);
    expect(current.intakeFailed?.reason).toContain("model request failed");
    expect(JSON.stringify(current)).not.toContain("private calendar titles");
    expect(h.dispatched).toEqual([]);
    h.store.close();
  });

  it("tries a refused intake once more, then closes it with a record and no report", async () => {
    const h = harness();
    const objective = openObjective({ words: "do the thing", flydNotes: "", origin: { surface: "chat" } });
    const deps = { ...h.deps, complete: async () => "{}" };
    await cosTick(deps);
    expect([readObjective(objective.id)?.status, readObjective(objective.id)?.intakeAttempts]).toEqual(["intake", 1]);
    await cosTick(deps);
    await cosTick(deps);
    const closed = readObjective(objective.id);
    expect([h.dispatched.length, h.said.length, closed?.status, closed?.waitingOn, closed?.intakeFailed?.attempts]).toEqual([0, 0, "cancelled", undefined, 2]);
    h.store.close();
  });
});

describe("Chief of Staff reports", () => {
  it("does not deliver an objective's run directly when the Chief of Staff is switched off", async () => {
    const objective = openObjective({ words: "make a report", flydNotes: "", origin: { surface: "chat" } });
    const id = `${objective.id}-r1`;
    mutateObjective(objective.id, (current) => current && { ...current, status: "working", runs: [id] });
    const at = new Date().toISOString();
    const run: DomainRun = {
      id, owner: "Librarian", status: "completed", createdAt: at, updatedAt: at, transport: { kind: "native", requestId: id },
      request: { id, domain: "knowledge", originalMessage: "make a report", intendedOutcome: "report", doneWhen: ["done"], createdAt: at, objectiveId: objective.id },
    };
    createDomainRun(run);
    process.env.FLYD_COS = "0";
    let decided = false;
    await notifyRun(run, undefined, undefined, async () => { decided = true; throw new Error("must stay with objective"); }, () => false);
    expect(decided).toBe(false);
  });
  it("tells a report again when the tell failed, and records it only once told", async () => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const objective = openObjective({ words: "do the thing", flydNotes: "", origin: { surface: "chat" } });
    mutateObjective(objective.id, (current) => current && { ...current, status: "needs_george", runs: [], plan: [], progressAt: current.createdAt });
    let calls = 0;
    let nowMs = Date.now();
    const deps = { store, dispatch: (async () => ({ refused: "no" })) as Dispatch,
      complete: async () => "{}", now: () => new Date(nowMs),
      say: async () => { calls += 1; if (calls === 1) throw new Error("store busy"); } };
    await cosTick(deps);
    // The report and exact actionable wait persist before a fallible tell.
    expect([cosReports(objective.id, store).length, readObjective(objective.id)?.reportIds.length]).toEqual([1, 0]);
    expect(readObjective(objective.id)?.waitingOn?.reportId).toBe(readObjective(objective.id)?.pendingReport?.id);
    // A failed send's claim stays held for two minutes so another scheduler
    // cannot immediately duplicate delivery. It is retried after lease expiry.
    nowMs += 2 * 60_000 + 1;
    await cosTick(deps);
    await cosTick(deps);
    expect([calls, cosReports(objective.id, store).length, readObjective(objective.id)?.status]).toEqual([2, 1, "needs_george"]);
    store.close();
  });

  it("ends a short job with what it is short on and what it found, and a failed one without its error text", async () => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    process.env.FLYD_BACKGROUND_JOBS_DIR = join(home, "jobs");
    mkdirSync(join(home, "jobs"));
    const at = new Date().toISOString();
    const job = (id: string, status: string, result: string, unresolved?: string[]) => writeFileSync(join(home, "jobs", `${id}.json`), JSON.stringify({ id, contract: { task: "t", doneWhen: ["d"] }, prompt: "", status, pid: 1, startedAt: at, updatedAt: at, progress: "", attempts: 1, checks: [], result, ...(unresolved ? { unresolved } : {}) }));
    job("short1", "short", "Imported the deck as design DAGk3x9QbZ1.\n\nI checked it against what you wanted and it's still short on: the deck is editable.", ["the deck is editable"]);
    job("fail1", "failed", "Couldn't finish: provider returned 402 Payment Required");
    const said: CosReport[] = [];
    for (const [words, ref] of [["import the deck", "job:short1"], ["book the table", "job:fail1"]]) {
      const objective = openObjective({ words, flydNotes: "", origin: { surface: "chat" } });
      mutateObjective(objective.id, (current) => current && { ...current, status: "working", runs: [ref] });
    }
    await cosTick({ store, dispatch: (async () => ({ refused: "no" })) as Dispatch, say: async (report: CosReport) => { said.push(report); } });
    delete process.env.FLYD_BACKGROUND_JOBS_DIR;
    expect(said.map((report) => report.outcome).sort()).toEqual([
      "I couldn't finish “book the table”: it hit a problem the team could not get past.\n\nNothing came back that I can show you.",
      "I couldn't finish “import the deck”: the deck is editable.\n\nHere's what I found:\n\nImported the deck as design DAGk3x9QbZ1.\n\nI checked it against what you wanted and it's still short on: the deck is editable.",
    ]);
    store.close();
  });

  it("withholds a run when its objective cannot be verified", async () => {
    const at = new Date().toISOString();
    const run: DomainRun = {
      id: "obj-lost-r1", owner: "Librarian", status: "completed", createdAt: at, updatedAt: at, transport: { kind: "native", requestId: "obj-lost-r1" },
      request: { id: "obj-lost-r1", domain: "knowledge", originalMessage: "x", intendedOutcome: "x", doneWhen: ["y"], createdAt: at, objectiveId: "obj-lost" },
      result: { format: "structured", brief: "Done.", detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" },
    };
    process.env.FLYD_COS = "1";
    let decided = 0;
    await notifyRun(run, undefined, undefined, async () => { decided += 1; throw new Error("stop"); }, () => false);
    expect(decided).toBe(0);
  });
});

describe("hand_off", () => {
  it("retains attachment references with the original request", async () => {
    process.env.FLYD_COS = "1";
    await runAssistantTool("hand_off", { words: "ignored", notes: "" }, {
      userMessage: "Fix this screenshot", attachmentRefs: ["/tmp/example.png", "/tmp/brief.pdf"],
    });
    expect(listObjectives()[0]).toMatchObject({
      words: "Fix this screenshot", contextRefs: ["/tmp/example.png", "/tmp/brief.pdf"],
    });
  });
  it("opens a question handed on by handOnQuestion as an answer turn in the asking conversation", async () => {
    process.env.FLYD_COS = "1";
    const handler = (name: string, input: Record<string, unknown>) => runAssistantTool(name, input, {
      userMessage: "why was the second run created?", sessionId: "view:window:abc", turnId: "ask:7", answerTurn: true,
    });
    expect(await handOnQuestion(handler, "why was the second run created?", "run r1-2 queued")).toBe("hand_off");
    const [objective] = listObjectives();
    expect(objective).toMatchObject({ words: "why was the second run created?", answerTurn: true, origin: { sessionId: "view:window:abc", turnId: "ask:7" } });
  });
  it("from Flyd's general chat is no project's, even though Core runs inside one; from a project's conversation it is that project's", async () => {
    process.env.FLYD_COS = "1";
    const situation = { project: "flyd", projectRoot: "/tmp/flyd" };
    await runAssistantTool("hand_off", { words: "x", notes: "" }, { userMessage: "Preferences should be full-page", situation, chatScope: {} });
    await runAssistantTool("hand_off", { words: "x", notes: "" }, { userMessage: "Swap the hero image", situation, chatScope: { project: "HFTW" } });
    await runAssistantTool("hand_off", { words: "x", notes: "" }, { userMessage: "Make the box bigger", situation, chatScope: { project: "Flyd" } });
    expect(handOffProject({ situation, chatScope: {} })).toBeUndefined();
    expect(handOffProject({ situation, chatScope: { project: "HFTW" } })).toEqual({ name: "HFTW" });
    expect(handOffProject({ situation, chatScope: { project: "Flyd" } })).toEqual({ name: "Flyd", root: "/tmp/flyd" });
    expect(handOffProject({ situation })).toEqual({ name: "flyd", root: "/tmp/flyd" });
    const byWords = new Map(listObjectives().map((objective) => [objective.words, objective]));
    expect([byWords.get("Preferences should be full-page")?.project, byWords.get("Preferences should be full-page")?.general]).toEqual([undefined, true]);
    expect(byWords.get("Swap the hero image")?.project).toEqual({ name: "HFTW" });
    expect(byWords.get("Swap the hero image")?.general).toBeUndefined();
    const prompt = intakePrompt(byWords.get("Preferences should be full-page")!, { work: "HFTW shop hero images" });
    expect(prompt).toContain("He asked in Flyd's general chat, not in any project's.");
    expect(prompt).not.toContain("HFTW shop hero images");
    expect(intakePrompt(byWords.get("Swap the hero image")!, { work: "HFTW shop hero images" })).toContain("What he is working on: HFTW shop hero images");
  });
  it("records his exact words as an objective, only with the Chief of Staff on, and is the delegate route's one tool", async () => {
    process.env.FLYD_COS = "0";
    const context = { userMessage: "Make me three versions of the gallery page", situation: { project: "cap5", projectRoot: "/tmp/cap5" } };
    expect(await runAssistantTool("hand_off", { words: "three gallery versions", notes: "cap5" }, context)).toMatch(/not available/);
    expect(chatToolSet(null, false).map((tool) => tool.name)).not.toContain("hand_off");
    process.env.FLYD_COS = "1";
    expect(await runAssistantTool("hand_off", { words: "three gallery versions", notes: "He liked the dark one last time", urgency: "today" }, context)).toMatch(/^Work recorded/);
    const [objective] = listObjectives();
    expect([objective?.words, objective?.flydNotes, objective?.status, objective?.urgency, objective?.project]).toEqual(["Make me three versions of the gallery page", "He liked the dark one last time", "intake", "today", { name: "cap5", root: "/tmp/cap5" }]);
    expect([...planTurn({ route: "delegate", source: "jev", domain: "creative" })!.handoffs]).toEqual(["hand_off", "tell_work", "responsibility"]);
  });
});

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import type { Dispatch } from "../cos/dispatch.js";
import { mutateObjective, openObjective, readObjective } from "../cos/objectives.js";
import { planOf } from "../cos/plan.js";
import { tellWork } from "../cos/steer.js";
import { cosTick } from "../cos/tick.js";
import type { CosReport, PlannedRun } from "../cos/types.js";
import { FirstmateDomainTransport, syncFirstmateDomainRuns, type FirstmateExec } from "../firstmate.js";
import { sendRunMessage } from "../messages.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import type { DomainId, DomainResult, DomainRun } from "../types.js";

// Messages between Flyd and its teams: a finished result is never lost, George's questions reach him and his answers
// reach the team, and the check sees all the team sent. All names and work here are invented.

const DAY = 24 * 60 * 60_000;
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-team-comms-"));
  vi.stubEnv("FLYD_COMMAND_DIR", join(home, "command"));
  vi.stubEnv("FLYD_BACKGROUND_JOBS_DIR", join(home, "jobs"));
  vi.stubEnv("FLYD_CREW_DIR", join(home, "crew"));
  vi.stubEnv("FLYD_COS_CONTEXT_QUESTIONS", "0");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const result = (extra: Partial<DomainResult> = {}): DomainResult => ({
  format: "structured", brief: "Done.", detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [],
  evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low", ...extra,
});

const settled = (): ExecutiveDecisionRecord => ({
  schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "domain.coding", sourceEventId: "e", disposition: "handle_internally",
  reason: "finished", summary: "Done.", evidenceRefs: [], verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-11-11T00:00:00.000Z",
});

/** An objective already handed over, its runs on record as FirstMate's, and what reached George, the teams and the reviewer. */
function harness() {
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const said: CosReport[] = [];
  const told: string[] = [];
  const sent: Array<{ run: string; kind: string; from?: string; body: string }> = [];
  const checks: Array<{ prompt: string; pictures: string[] }> = [];
  const decided: string[] = [];
  let clock = Date.now();
  let verdict: (prompt: string) => Record<string, unknown> = () => ({ addresses: true });
  const dispatch: Dispatch = async (objective, brief, requestId) => {
    if (!readDomainRun(requestId)) record(requestId, objective.id, brief.team, brief.outcome, clock);
    return { ref: requestId };
  };
  const deps = {
    store, dispatch, answerDir: join(home, "answers"),
    send: (async ({ run, kind, from, body }) => { sent.push({ run: run.id, kind, ...(from ? { from } : {}), body }); return { delivered: true, run }; }) as typeof sendRunMessage,
    check: async (prompt: string, _builtBy: string[], pictures: string[] = []) => { checks.push({ prompt, pictures }); return JSON.stringify(verdict(prompt)); },
    decide: async (run: DomainRun) => { decided.push(run.id); return settled(); },
    tell: async (_run: DomainRun, decision: ExecutiveDecisionRecord) => { told.push(decision.disposition === "ask_george" ? decision.question : decision.summary); },
    say: async (report: CosReport) => { said.push(report); },
    now: () => new Date(clock),
  };
  return { store, said, told, sent, checks, decided, deps, judge: (next: typeof verdict) => { verdict = next; }, later: (ms: number) => { clock += ms; }, clock: () => new Date(clock) };
}

function record(id: string, objectiveId: string, team: DomainId, outcome: string, at = Date.now()): DomainRun {
  const when = new Date(at).toISOString();
  return createDomainRun({
    id, owner: "FirstMate", status: "working", createdAt: when, updatedAt: when, transport: { kind: "firstmate", requestId: id, externalId: `note-${id}` },
    request: { id, domain: team, originalMessage: "the request", intendedOutcome: outcome, doneWhen: ["done"], createdAt: when, objectiveId },
  }).run;
}

function working(words: string, teams: Array<{ outcome: string; team?: DomainId }>, project?: { name: string; root: string }): string {
  const { id } = openObjective({ words, flydNotes: "", origin: { surface: "chat" } });
  const plan: PlannedRun[] = teams.map(({ outcome, team = "coding" }, index) => ({
    key: `r${index + 1}`, team, outcome, doneWhen: ["done"], ...(project ? { project } : {}), state: "dispatched", attempt: 1, validFor: 0, ref: record(`${id}-r${index + 1}`, id, team, outcome).id,
  }));
  mutateObjective(id, (current) => current && {
    ...current, status: "working", plan, runs: plan.map((run) => run.ref!), ...(project ? { project } : {}),
    brief: { team: teams[0]!.team ?? "coding", outcome: words, doneWhen: ["done"], ...(project ? { project } : {}), decisions: { comesBack: [], settledByPolicy: [] } },
  });
  return id;
}

const replies = (id: string, status: DomainRun["status"], extra: Partial<DomainResult> = {}) => updateDomainRun(id, (run) => ({
  ...run, status, updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(), result: result(extra),
}));

describe("a finished result is never lost", () => {
  it("closes quiet work under Flyd's own name, then corrects itself once when the work comes back finished", async () => {
    const h = harness();
    const id = working("tidy the plant catalogue", [{ outcome: "Tidy the plant catalogue" }]);
    h.later(DAY + 60_000); await cosTick(h.deps);
    h.later(4 * DAY); await cosTick(h.deps);
    expect(readObjective(id)?.status).toBe("done");
    expect(h.sent.filter((message) => message.kind === "cancel")).toEqual([expect.objectContaining({ run: `${id}-r1`, from: "flyd" })]);
    expect(h.said).toHaveLength(1);

    replies(`${id}-r1`, "completed", { brief: "The catalogue is tidy: 40 plants, no duplicates." });
    await cosTick(h.deps); await cosTick(h.deps); await cosTick(h.deps);
    expect(h.said).toHaveLength(2);
    expect(h.said[1]?.outcome).toMatch(/^I told you I couldn't finish “.*plant catalogue”\. It has since come back finished\./);
    expect([h.said[1]?.detail, h.said[1]?.correction]).toEqual([expect.stringContaining("40 plants, no duplicates"), true]);
    expect([readObjective(id)?.status, planOf(readObjective(id)!)[0]?.state, readObjective(id)?.runs]).toEqual(["done", "completed", [`${id}-r1`]]);
    h.store.close();
  });

  it("keeps work George called off cancelled when its result arrives late", async () => {
    const h = harness();
    const id = working("tidy the plant catalogue", [{ outcome: "Tidy the plant catalogue" }]);
    expect((await tellWork({ message: "stop this", kind: "cancel", objectiveId: id }, h.deps.send, h.clock())).delivered).toBe(true);
    replies(`${id}-r1`, "completed", { brief: "The catalogue is tidy." });
    await cosTick(h.deps); await cosTick(h.deps);
    expect([readObjective(id)?.status, h.said, h.told]).toEqual(["cancelled", [], []]);
    h.store.close();
  });

  it("does not close work its team says is in progress", async () => {
    const h = harness();
    const id = working("tidy the plant catalogue", [{ outcome: "Tidy the plant catalogue" }]);
    replies(`${id}-r1`, "working", { brief: "Half way.", raw: [JSON.stringify({ status: "working", brief: "Half way." })] });
    h.later(DAY + 60_000); await cosTick(h.deps);
    h.later(5 * DAY); await cosTick(h.deps); await cosTick(h.deps);
    expect([readObjective(id)?.status, h.said, h.sent.filter((message) => message.kind === "cancel")]).toEqual(["working", [], []]);
    expect(readObjective(id)?.told?.at(-1)?.line).toMatch(/^Still under way/);
    h.store.close();
  });

  const exec = (notes: () => unknown[], calls: string[][] = [], note?: () => never): FirstmateExec => async (_script, args) => {
    calls.push(args);
    if (args[0] === "receipts") return { stdout: JSON.stringify({ pending: [], handled: notes() }), stderr: "" };
    if (args[0] === "ready") return { stdout: JSON.stringify({ can_receive: true }), stderr: "" };
    if (note) note();
    return { stdout: JSON.stringify({ id: "note-1", saved: true, outcome: "created" }), stderr: "" };
  };

  it("records the result of a hand-over whose command timed out, and sends it once", async () => {
    const requestId = "obj-example-r1";
    const calls: string[][] = [];
    let arrived: unknown[] = [];
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec: exec(() => arrived, calls, () => {
      // The note is saved and answered, but the command never returns.
      arrived = [{ id: "note-1", request_id: requestId, acknowledged: true, reply: { id: "note-1", at: "2026-11-11T00:00:05.000Z", cursor: "000000000001", body: JSON.stringify({ status: "completed", brief: "Catalogue tidy." }) } }];
      throw new Error("timed out");
    }) });
    const request = { id: requestId, domain: "coding" as const, originalMessage: "tidy it", intendedOutcome: "Tidy the catalogue", doneWhen: ["tidy"], createdAt: "2026-11-11T00:00:00.000Z", objectiveId: "obj-example" };
    await transport.submit(request);
    await transport.submit(request, undefined, { replay: true });
    await syncFirstmateDomainRuns({ transport });
    expect([readDomainRun(requestId)?.status, readDomainRun(requestId)?.result?.brief]).toEqual(["completed", "Catalogue tidy."]);
    expect(calls.filter((args) => args[0] === "note")).toHaveLength(1);
  });

  it("looks for an unconfirmed hand-over in the receipts before sending it again", async () => {
    const calls: string[][] = [];
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec: exec(() => [{ id: "note-7", request_id: "obj-example-r1", acknowledged: true }], calls) });
    const run = await transport.submit({ id: "obj-example-r1", domain: "coding", originalMessage: "tidy it", intendedOutcome: "Tidy", doneWhen: [], createdAt: "2026-11-11T00:00:00.000Z", objectiveId: "obj-example" }, undefined, { replay: true });
    expect(run.transport.externalId).toBe("note-7");
    expect(calls.some((args) => args[0] === "note")).toBe(false);
  });

  it.each([["flyd", "completed"], ["george", "cancelled"]] as const)("keeps a result that arrives after a cancel from %s, leaving the run %s", async (from, status) => {
    record("obj-example-r1", "obj-example", "coding", "Tidy the catalogue");
    updateDomainRun("obj-example-r1", (run) => ({
      ...run, status: "cancelled", messages: [{ id: "obj-example-r1:cancel:1", kind: "cancel", body: "stop", at: run.createdAt, deliveredAt: run.createdAt, ...(from === "flyd" ? { from } : {}) }],
    }));
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec: exec(() => [
      { id: "note-obj-example-r1", request_id: "obj-example-r1", acknowledged: true, reply: { id: "r", at: new Date(Date.now() + 5_000).toISOString(), cursor: "000000000009", body: JSON.stringify({ status: "completed", brief: "Catalogue tidy." }) } },
    ]) });
    await syncFirstmateDomainRuns({ transport });
    expect([readDomainRun("obj-example-r1")?.status, readDomainRun("obj-example-r1")?.result?.brief]).toEqual([status, "Catalogue tidy."]);
    expect(await syncFirstmateDomainRuns({ transport })).toEqual([]);
  });

  it("says who a cancel is from", async () => {
    const bodies: string[] = [];
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec: async (_script, args, options) => {
      if (args[0] === "note") bodies.push(options.input ?? "");
      return { stdout: JSON.stringify(args[0] === "ready" ? { can_receive: true } : { id: "note-2", saved: true }), stderr: "" };
    } });
    const run = record("obj-example-r1", "obj-example", "coding", "Tidy the catalogue");
    vi.spyOn(transport, "available").mockReturnValue(true);
    await transport.sendMessage(run, { id: "m1", kind: "cancel", body: "I heard nothing.", at: run.createdAt, from: "flyd" });
    await transport.sendMessage(run, { id: "m2", kind: "cancel", body: "Stop this.", at: run.createdAt });
    expect(bodies[0]).toContain("George did not cancel this work");
    expect(bodies[1]).toContain("This is George's wording");
  });
});

describe("a decision reaches George and his answer comes back", () => {
  const ACCOUNT = "May I link the shop's calendar account to the planner?";
  const PRICE = "Which price should the spring box have: 20 or 25?";

  it("puts an account question to him word for word, without Flyd judging it first", async () => {
    const h = harness();
    const id = working("set up the planner", [{ outcome: "Set up the planner" }]);
    replies(`${id}-r1`, "needs_decision", { brief: "Blocked on access.", unresolvedQuestions: [ACCOUNT], recommendation: { action: "Link it read-only", reasoning: "it only needs to read" } });
    const judge = vi.fn();
    await cosTick({ ...h.deps, operationalJudge: judge });
    expect([h.told, h.decided, h.sent]).toEqual([[ACCOUNT], [], []]);
    expect(judge).not.toHaveBeenCalled();
    expect(readObjective(id)?.waitingOn).toMatchObject({ question: ACCOUNT, recommendation: expect.stringContaining("Link it read-only") });
    h.store.close();
  });

  it("holds a second question without rewriting the record, then asks it once the first is answered", async () => {
    const h = harness();
    const id = working("set up the shop", [{ outcome: "Set up the planner" }, { outcome: "Price the spring box" }]);
    replies(`${id}-r1`, "needs_decision", { unresolvedQuestions: [ACCOUNT] });
    replies(`${id}-r2`, "needs_decision", { unresolvedQuestions: [PRICE] });
    await cosTick(h.deps); await cosTick(h.deps);
    expect(h.told).toEqual([ACCOUNT]);
    const file = join(home, "command", "objectives", `${id}.json`);
    const before = readFileSync(file, "utf8");
    for (let pass = 0; pass < 3; pass += 1) { h.later(3 * 60_000); await cosTick(h.deps); }
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(readObjective(id)?.pendingReport).toBeUndefined();

    updateDomainRun(`${id}-r1`, (run) => ({ ...run, status: "working", updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString() }));
    await cosTick(h.deps); await cosTick(h.deps);
    expect(h.told).toEqual([ACCOUNT, PRICE]);
    expect(readObjective(id)?.waitingOn?.question).toBe(PRICE);
    h.store.close();
  });

  it("reminds him once after three days and stays open", async () => {
    const h = harness();
    const id = working("set up the planner", [{ outcome: "Set up the planner" }]);
    replies(`${id}-r1`, "needs_decision", { unresolvedQuestions: [ACCOUNT] });
    await cosTick(h.deps);
    h.later(3 * DAY + 60_000); await cosTick(h.deps); await cosTick(h.deps);
    h.later(9 * DAY); await cosTick(h.deps);
    expect(h.said.map((report) => report.outcome)).toEqual([`Still waiting on you: ${ACCOUNT}`]);
    expect([readObjective(id)?.status, readObjective(id)?.waitingOn?.question, readDomainRun(`${id}-r1`)?.status]).toEqual(["needs_george", ACCOUNT, "needs_decision"]);
    h.store.close();
  });

  it("carries his own answer once to the team that asked", async () => {
    const h = harness();
    const id = working("set up the shop", [{ outcome: "Set up the planner" }, { outcome: "Price the spring box" }]);
    replies(`${id}-r2`, "needs_decision", { unresolvedQuestions: [PRICE] });
    await cosTick(h.deps);
    const answer = "25, and put it on the front page";
    expect((await tellWork({ message: answer, kind: "decision", objectiveId: id }, h.deps.send, h.clock())).delivered).toBe(true);
    await cosTick(h.deps);
    expect(h.sent).toEqual([{ run: `${id}-r2`, kind: "decision", body: answer }]);
    h.store.close();
  });
});

describe("the check is fair", () => {
  const finish = async (h: ReturnType<typeof harness>, extra: Partial<DomainResult>, project?: { name: string; root: string }) => {
    const id = working("report on the garden beds", [{ outcome: "Report on the garden beds" }], project);
    replies(`${id}-r1`, "completed", extra);
    await cosTick(h.deps);
    return id;
  };

  it("sees a section that comes after the first 6,000 characters", async () => {
    const h = harness();
    h.judge((prompt) => prompt.includes("WATERING PLAN") ? { addresses: true } : { addresses: false, defect: "no watering plan" });
    const id = await finish(h, { detailedReport: `${"The beds face south. ".repeat(500)}\nWATERING PLAN: twice a week.` });
    expect([h.checks.length, readObjective(id)?.status, planOf(readObjective(id)!)[0]?.attempt]).toEqual([1, "done", 1]);
    h.store.close();
  });

  it("is told when Flyd cut a copy, and where the rest is", async () => {
    const h = harness();
    h.judge(() => ({ addresses: false, defect: "the report is cut off" }));
    const id = await finish(h, { detailedReport: "The beds face south. ".repeat(6_000) });
    expect(h.checks[0]?.prompt).toContain("Flyd cut this copy here");
    expect(h.checks[0]?.prompt).toContain(join(home, "command", "runs", `${id}-r1.json`));
    expect([readObjective(id)?.status, planOf(readObjective(id)!)[0]?.attempt]).toEqual(["done", 1]);
    h.store.close();
  });

  it("judges a main report and its addendum together, and gives George both", async () => {
    const h = harness();
    const main = `MAIN REPORT ${"The beds face south. ".repeat(60)}`;
    h.judge((prompt) => prompt.includes("WATERING PLAN") ? { addresses: true } : { addresses: false, defect: "no watering plan" });
    const id = working("report on the garden beds", [{ outcome: "Report on the garden beds" }]);
    mutateObjective(id, (current) => current && { ...current, answerTurn: true, origin: { surface: "chat", sessionId: "window:example", turnId: "ask:beds" } });
    replies(`${id}-r1`, "completed", { brief: "Surveyed.", detailedReport: main });
    await cosTick(h.deps); await cosTick(h.deps);
    const retry = readDomainRun(`${id}-r1-2`)!;
    expect(retry.request.intendedOutcome).toContain("The one gap to close: no watering plan");
    expect(retry.request.intendedOutcome).toContain("MAIN REPORT");
    expect(retry.request.intendedOutcome).toContain(join(home, "command", "runs", `${id}-r1.json`));
    replies(retry.id, "completed", { brief: "WATERING PLAN: twice a week." });
    await cosTick(h.deps);
    expect(h.checks.at(-1)?.prompt).toContain("MAIN REPORT");
    expect([readObjective(id)?.status, planOf(readObjective(id)!)[0]?.attempt]).toEqual(["done", 2]);
    const answer = readDeferredAnswers(join(home, "answers"))[0]?.text ?? "";
    expect(answer).toContain("WATERING PLAN: twice a week.");
    expect(answer).toContain("MAIN REPORT");
    h.store.close();
  });

  it("opens the screenshot a result names, and never calls the work unproven for want of one", async () => {
    const root = join(home, "garden");
    mkdirSync(join(root, "shots"), { recursive: true });
    writeFileSync(join(root, "shots", "beds.png"), Buffer.from(PIXEL, "base64"));
    writeFileSync(join(home, "private.png"), Buffer.from(PIXEL, "base64"));
    const h = harness();
    h.judge(() => ({ addresses: false, defect: "no screenshots" }));
    const id = await finish(h, { brief: "The page is built.", artifacts: ["shots/beds.png", join(home, "private.png")] }, { name: "garden", root });
    expect(h.checks[0]?.pictures).toEqual([`data:image/png;base64,${PIXEL}`]);
    expect(h.checks[0]?.prompt).toContain("beds.png");
    expect([readObjective(id)?.status, planOf(readObjective(id)!)[0]?.attempt]).toEqual(["done", 1]);
    h.store.close();
  });

  it("does not count a named picture that does not exist as proof", async () => {
    const root = join(home, "garden");
    mkdirSync(root, { recursive: true });
    const h = harness();
    h.judge(() => ({ addresses: false, defect: "no screenshots" }));
    const id = await finish(h, { brief: "The page is built.", artifacts: ["shots/missing.png"] }, { name: "garden", root });
    await cosTick(h.deps);
    expect(planOf(readObjective(id)!)[0]).toMatchObject({ attempt: 2, failure: expect.stringContaining("no screenshots") });
    h.store.close();
  });

  it("still sends back work with a real piece missing", async () => {
    const h = harness();
    h.judge(() => ({ addresses: false, defect: "the north bed is not covered" }));
    const id = await finish(h, { brief: "The beds face south." });
    await cosTick(h.deps);
    expect(planOf(readObjective(id)!)[0]).toMatchObject({ attempt: 2, failure: expect.stringContaining("the north bed is not covered") });
    h.store.close();
  });
});

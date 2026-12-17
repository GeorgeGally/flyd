import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import type { Dispatch, SentBrief } from "../cos/dispatch.js";
import { parseIntake } from "../cos/intake.js";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { mutateObjective, openObjective, readObjective } from "../cos/objectives.js";
import { planOf } from "../cos/plan.js";
import { tellWork, workStatus } from "../cos/steer.js";
import { cosReports, cosTick } from "../cos/tick.js";
import { acceptResponsibility, linkResponsibilityObjective, readResponsibility } from "../entourage/responsibilities.js";
import { outcomeOf } from "../cos/outcome.js";
import type { CosReport } from "../cos/types.js";
import type { sendRunMessage } from "../messages.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import type { DomainResult, DomainRun } from "../types.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-chain-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_COS_MAX_ACTIVE;
  rmSync(home, { recursive: true, force: true });
});

const decision = (): ExecutiveDecisionRecord => ({
  schema: "flyd.executive-decision.v1", decisionId: "decision-chain", sourceId: "domain.coding", sourceEventId: "event-chain", taskId: "x",
  disposition: "handle_internally", reason: "finished", summary: "The pricing page is on staging.", evidenceRefs: [],
  verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-11-11T00:00:00.000Z",
});

const result = (brief: string): DomainResult => ({
  format: "structured", brief, detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low",
});

/** Research and a design at once, then a build from both: the plan intake writes for cross-team work. */
function crossTeamPlan(): string {
  return JSON.stringify({
    team: "coding", outcome: "A new pricing page, built from research and a design", done_when: ["the page is on staging"], project: { root: home },
    decisions: { comes_back: ["the price points"], settled_by_policy: ["copy tone"] },
    runs: [
      { id: "research", team: "knowledge", outcome: "Research three competitor pricing pages", done_when: ["three sourced examples"], after: [] },
      { id: "design", team: "creative", outcome: "Design the pricing page", done_when: ["one picked direction"], after: [] },
      { id: "build", team: "coding", outcome: "Build the pricing page", done_when: ["it is on staging"], after: ["research", "design"] },
    ],
  });
}

/** A fake team for every domain: each request id is accepted once, and the same id again is a replay. */
function harness(plan: string, options: { acceptance?: string[] } = {}) {
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const sent: Array<{ id: string; brief: SentBrief; replay: boolean }> = [];
  const told: string[] = [];
  const said: CosReport[] = [];
  const asked: string[] = [];
  const acceptance = [...(options.acceptance ?? [])];
  const dispatch: Dispatch = async (objective, brief, requestId, given = {}) => {
    sent.push({ id: requestId, brief, replay: Boolean(given.replay) });
    if (readDomainRun(requestId)) return { ref: requestId };
    const at = new Date().toISOString();
    const run: DomainRun = {
      id: requestId, owner: "Team", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
      request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
    };
    return { ref: createDomainRun(run).run.id };
  };
  const deps = {
    store, dispatch,
    complete: async (prompt: string) => {
      asked.push(prompt);
      if (prompt.includes("Flyd handed you this piece")) return plan;
      if (prompt.includes("writing the brief for the next step")) return JSON.stringify({ brief: "Lead with the annual plan; the picked design's three columns." });
      return acceptance.shift() ?? JSON.stringify({ addresses: true });
    },
    decide: async () => decision(),
    tell: async (_run: DomainRun, _decision: ExecutiveDecisionRecord, key: string) => { told.push(key); },
    say: async (report: CosReport) => { said.push(report); },
  };
  const finishRun = (id: string, status: DomainRun["status"] = "completed", brief = `${id} done`) =>
    updateDomainRun(id, (run) => ({ ...run, status, updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(), result: result(brief), ...(status === "failed" ? { failure: "the source site was down" } : {}) }));
  const ids = () => sent.filter((item) => !item.replay).map((item) => item.id);
  return { store, sent, told, said, asked, deps, finishRun, ids };
}

function messages() {
  const got: Array<{ run: string; kind: string; body: string }> = [];
  const send = (async ({ run, kind, body }) => { got.push({ run: run.id, kind, body }); return { delivered: true, run }; }) as typeof sendRunMessage;
  return { got, send };
}

describe("chains with parallel joins", () => {
  it("runs research and design at once, joins them into one brief for the build, and tells George once", async () => {
    const h = harness(crossTeamPlan());
    const { id } = openObjective({ words: "redo the pricing page like the good ones out there", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect(h.ids()).toEqual([`${id}-r1`, `${id}-r2`]);
    h.finishRun(`${id}-r1`, "completed", "Three sourced examples: annual plan first.");
    await cosTick(h.deps);
    expect(h.ids()).toHaveLength(2);
    h.finishRun(`${id}-r2`, "completed", "Picked direction: three columns.");
    await cosTick(h.deps);
    const build = h.sent.find((item) => item.id === `${id}-r3`)!;
    expect(build.brief.outcome).toContain("What the work before this found:\nLead with the annual plan; the picked design's three columns.");
    expect(build.brief.outcome).toContain(`Full results: domain-run:${id}-r1, domain-run:${id}-r2`);
    expect(build.brief.contextRefs).toEqual([`domain-run:${id}-r1`, `domain-run:${id}-r2`]);
    expect(readDomainRun(`${id}-r3`)?.request.originalMessage).toBe("redo the pricing page like the good ones out there");
    expect(h.told).toEqual([]);
    h.finishRun(`${id}-r3`);
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect([h.ids(), h.told.length, cosReports(id, h.store).map((report) => report.kind), readObjective(id)?.status]).toEqual([[`${id}-r1`, `${id}-r2`, `${id}-r3`], 1, ["done"], "done"]);
    h.store.close();
  });

  it("releases the build as soon as its upstreams complete: no model gate between steps, so nothing stalls behind one", async () => {
    const h = harness(crossTeamPlan(), { acceptance: ["not json", JSON.stringify({ addresses: true, unproven: "no timeline with evidence" })] });
    const { id } = openObjective({ words: "build a pricing page from the research and design", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "I found three pricing pages (no sources provided).");
    h.finishRun(`${id}-r2`, "completed", "Picked design direction.");
    await cosTick(h.deps);
    expect(h.ids()).toEqual([`${id}-r1`, `${id}-r2`, `${id}-r3`]);
    expect(h.asked.filter((prompt) => prompt.includes("check the finished result"))).toEqual([]);
    expect(workStatus(id)).not.toContain("prerequisite");
    h.store.close();
  });
  it("with one run active at a time, runs the same plan one by one and still tells George once", async () => {
    process.env.FLYD_COS_MAX_ACTIVE = "1";
    const h = harness(crossTeamPlan());
    const { id } = openObjective({ words: "redo the pricing page", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect(h.ids()).toEqual([`${id}-r1`]);
    for (const key of ["r1", "r2", "r3"]) {
      h.finishRun(`${id}-${key}`);
      await cosTick(h.deps);
    }
    expect([h.ids(), h.told.length, readObjective(id)?.status]).toEqual([[`${id}-r1`, `${id}-r2`, `${id}-r3`], 1, "done"]);
    h.store.close();
  });

  it("refuses a plan whose runs wait on each other or on a run it doesn't have", () => {
    const plan = (after: Record<string, string[]>) => JSON.stringify({
      team: "knowledge", outcome: "x", done_when: ["y"],
      runs: [{ id: "a", team: "knowledge", outcome: "a", done_when: ["a"], after: after.a }, { id: "b", team: "creative", outcome: "b", done_when: ["b"], after: after.b }],
    });
    expect(parseIntake(plan({ a: ["b"], b: ["a"] }), {})).toEqual({ refused: "intake's plan can't be run: the plan's runs wait on each other in a loop" });
    expect(parseIntake(plan({ a: [], b: ["c"] }), {})).toEqual({ refused: "intake's plan can't be run: run r2 waits on a run the plan doesn't have (c)" });
  });
});

describe("entourage owns a cross-domain outcome rather than just one task", () => {
  it("leads research, creative and engineering through the same existing CoS plan, with durable Mentor accountability", async () => {
    const userWords = "Look after Art & Tech's pricing strategy and website.";
    const remit = acceptResponsibility({ leadId: "mentor", subjectKind: "area", subject: "Art & Tech", userWords });
    const h = harness(crossTeamPlan());
    const { id } = openObjective({
      words: userWords, flydNotes: "", origin: { surface: "chat" },
      lead: "mentor", responsibilityId: remit.id, standingAcceptanceId: remit.acceptanceId,
    });
    linkResponsibilityObjective(remit.id, id);
    const reviewed: string[] = [];
    const deps = { ...h.deps, leadReview: async (prompt: string, lead: "mentor" | "firstmate" | "librarian" | "creative-director" | "guru") => {
      reviewed.push(lead + ": " + prompt);
      return JSON.stringify({ met: true, missing: "", decision: "The result has a commercially coherent positioning and executable build." });
    }};
    try {
      await cosTick(deps);
      await cosTick(deps);
      expect(h.ids()).toEqual([id + "-r1", id + "-r2"]);
      h.finishRun(id + "-r1", "completed", "Three sourced competitors.");
      await cosTick(deps);
      h.finishRun(id + "-r2", "completed", "Design direction chosen.");
      await cosTick(deps);
      expect(h.ids()).toContain(id + "-r3");
      h.finishRun(id + "-r3", "completed", "Website has been built.");
      await cosTick(deps);
      await cosTick(deps);
      expect(readObjective(id)?.lead).toBe("mentor");
      expect(outcomeOf(readObjective(id)!)).toBe("verified");
      expect(reviewed).toHaveLength(1);
      expect(reviewed[0]).toContain("commercial");
      const kept = readResponsibility(remit.id)!;
      expect(kept.state).toBe("active");
      expect(kept.objectiveIds).toEqual([id]);
      expect(kept.decisions).toHaveLength(1);
    } finally { h.store.close(); }
  });
});

describe("verified work that lands from one run", () => {
  // One Flyd turn and one unsolicited message per landing: the turn's words go through the run's own notice; work that
  // was told already is never told again, by a turn or otherwise.
  it.each([
    ["told once, in Flyd's own words, through the run's own notice", false, 1, [["cos:", "Your kite page is fixed."]]],
    ["told already before the Chief of Staff could record it, and never again", true, 0, []],
  ] as const)("is %s", async (_name, toldAlready, landingTurns, notices) => {
    const h = harness(JSON.stringify({ team: "coding", outcome: "Fix the kite page", done_when: ["it renders"], project: { root: home } }));
    let turns = 0;
    const lines: Array<[string, string | undefined]> = [];
    const deps = { ...h.deps, landing: async () => { turns += 1; return "Your kite page is fixed."; },
      tell: async (_run: DomainRun, _decision: ExecutiveDecisionRecord, key: string, line?: string) => { lines.push([key.slice(0, 4), line]); } };
    const { id } = openObjective({ words: "fix the kite page", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(deps);
    h.finishRun(`${id}-r1`);
    if (toldAlready) updateDomainRun(`${id}-r1`, (run) => ({ ...run, notified: true, told: { line: "The kite page is fixed.", decisionId: "d-kite" } }));
    await cosTick(deps);
    await cosTick(deps);
    expect([readObjective(id)?.status, outcomeOf(readObjective(id)!)]).toEqual(["done", "verified"]);
    await cosTick(deps);
    expect([turns, h.said.length, lines]).toEqual([landingTurns, 0, notices]);
    h.store.close();
  });

  it("keeps a call that is George's to make as the run's own question, with no turn to word it over", async () => {
    const h = harness(JSON.stringify({ team: "coding", outcome: "Fix the kite page", done_when: ["it renders"], project: { root: home } }));
    let turns = 0;
    const lines: Array<string | undefined> = [];
    const deps = { ...h.deps, landing: async () => { turns += 1; return "Your kite page is fixed."; },
      decide: async (): Promise<ExecutiveDecisionRecord> => ({
        schema: "flyd.executive-decision.v1", decisionId: "decision-kite", sourceId: "domain.coding", sourceEventId: "event-kite", taskId: "x",
        disposition: "ask_george", reason: "George owns the choice", summary: "Ship the kite page to everyone?", evidenceRefs: [],
        question: "Ship the kite page to everyone?", options: ["Yes", "Not yet"], recommendation: { option: "Not yet", rationale: "It can wait for a look." },
        verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-11-11T00:00:00.000Z",
      }),
      tell: async (_run: DomainRun, _decision: ExecutiveDecisionRecord, _key: string, line?: string) => { lines.push(line); } };
    const { id } = openObjective({ words: "fix the kite page", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(deps);
    h.finishRun(`${id}-r1`);
    await cosTick(deps);
    await cosTick(deps);
    await cosTick(deps);
    expect([readObjective(id)?.status, outcomeOf(readObjective(id)!)]).toEqual(["done", "verified"]);
    expect([turns, lines]).toEqual([0, [undefined]]);
    h.store.close();
  });
});

describe("dispatch that may not have happened", () => {
  it("reconciles a run left mid-dispatch by its request id, and leaves one whose executor can't answer unknown, never re-sent", async () => {
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Compare Stripe and Paddle", done_when: ["sourced"] }));
    // The team saved the request, then Core died before recording the receipt.
    let crashed = false;
    const crashing: Dispatch = async (objective, brief, requestId, given) => {
      const answer = await h.deps.dispatch(objective, brief, requestId, given);
      if (!crashed) { crashed = true; throw new Error("Core killed"); }
      return answer;
    };
    const { id } = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick({ ...h.deps, dispatch: crashing });
    expect(planOf(readObjective(id)!)[0]?.state).toBe("dispatching");
    await cosTick({ ...h.deps, dispatch: crashing });
    expect([h.sent.map((item) => [item.id, item.replay]), planOf(readObjective(id)!)[0]?.state, readObjective(id)?.runs]).toEqual([[[`${id}-r1`, false], [`${id}-r1`, true]], "dispatched", [`${id}-r1`]]);

    // An executor that can't answer for the request id: unknown, and never sent again (only looked for again).
    const other = openObjective({ words: "book the table", flydNotes: "", origin: { surface: "chat" } }).id;
    let calls = 0;
    const silent: Dispatch = async (_objective, _brief, _requestId, given) => {
      if (given?.replay) return { unknown: "a one-off job can't answer for a request id" };
      calls += 1;
      throw new Error("Core killed");
    };
    await cosTick({ ...h.deps, dispatch: silent });
    await cosTick({ ...h.deps, dispatch: silent });
    await cosTick({ ...h.deps, dispatch: silent });
    expect([calls, planOf(readObjective(other)!)[0]?.state]).toEqual([1, "unknown"]);
    h.store.close();
  });
});

describe("corrections", () => {
  async function builtUpTo(h: ReturnType<typeof harness>) {
    const { id } = openObjective({ words: "redo the pricing page", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`);
    h.finishRun(`${id}-r2`);
    await cosTick(h.deps);
    return id;
  }

  it("redoes only the build when he corrects an implementation detail; research and design keep their results", async () => {
    const h = harness(crossTeamPlan());
    const id = await builtUpTo(h);
    const { got, send } = messages();
    expect(await tellWork({ message: "make the buy button green", kind: "correction", objectiveId: id, team: "coding" }, send)).toEqual({ delivered: true, objectiveId: id });
    expect(got).toEqual([{ run: `${id}-r3`, kind: "correction", body: "make the buy button green" }]);
    expect(planOf(readObjective(id)!).map((run) => [run.key, run.validFor])).toEqual([["r1", 1], ["r2", 1], ["r3", 1]]);
    h.finishRun(`${id}-r3`);
    await cosTick(h.deps);
    expect([h.ids(), h.told.length, readObjective(id)?.status]).toEqual([[`${id}-r1`, `${id}-r2`, `${id}-r3`], 1, "done"]);
    h.store.close();
  });

  it("re-runs the research and everything after it when he changes the question, never delivering the stale build", async () => {
    const h = harness(crossTeamPlan());
    const id = await builtUpTo(h);
    const { got, send } = messages();
    await tellWork({ message: "compare against European competitors only", kind: "correction", objectiveId: id, team: "knowledge" }, send);
    expect(got.map((message) => message.run)).toEqual([`${id}-r3`]);
    await cosTick(h.deps);
    const research = h.sent.find((item) => item.id === `${id}-r1-2`)!;
    expect(research.brief.outcome).toContain("George's corrections since he asked:\n- compare against European competitors only");
    expect(research.brief.contextRefs).toEqual([`domain-run:${id}-r1`]);
    // The old build finishes: kept as prior work, never told.
    h.finishRun(`${id}-r3`);
    await cosTick(h.deps);
    expect([h.told, planOf(readObjective(id)!).find((run) => run.key === "r3")?.state]).toEqual([[], "queued"]);
    h.finishRun(`${id}-r1-2`);
    await cosTick(h.deps);
    h.finishRun(`${id}-r3-2`);
    await cosTick(h.deps);
    expect([h.ids(), h.told.length, readObjective(id)?.status]).toEqual([[`${id}-r1`, `${id}-r2`, `${id}-r3`, `${id}-r1-2`, `${id}-r3-2`], 1, "done"]);
    h.store.close();
  });

  it("asks which part a correction is for when it can't tell, changing nothing", async () => {
    const h = harness(crossTeamPlan());
    const id = await builtUpTo(h);
    const { got, send } = messages();
    const outcome = await tellWork({ message: "make it simpler", kind: "correction", objectiveId: id }, send);
    expect([outcome.reason, outcome.ask, got, readObjective(id)?.briefRevision ?? 0])
      .toEqual(["ambiguous", "Which part is this for: “Research three competitor pricing pages” or “Design the pricing page” or “Build the pricing page”?", [], 0]);
    h.store.close();
  });

  it("never re-runs a one-off job that has gone ahead; he is asked instead and nothing changes", async () => {
    const h = harness(JSON.stringify({ team: "life", outcome: "Book a table for four on Friday", done_when: ["booked"] }));
    const { id } = openObjective({ words: "book us a table friday", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    const before = readObjective(id)!;
    const { got, send } = messages();
    const outcome = await tellWork({ message: "make it Saturday", kind: "correction", objectiveId: id }, send);
    const after = readObjective(id)!;
    expect([outcome, got, after.briefRevision ?? 0, after.plan, after.corrections]).toEqual([
      { delivered: false, objectiveId: id, reason: "not_steerable", ask: "“Book a table for four on Friday” has already gone ahead, so I can't change it. Want it done again with this?" },
      [], 0, before.plan, before.corrections,
    ]);
    h.store.close();
  });
});

describe("adapting before escalating", () => {
  it("recovers failed internal work within a bounded budget, then ends it with one plain answer without asking George", async () => {
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Compare Stripe and Paddle", done_when: ["sourced"] }));
    const once = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } }).id;
    await cosTick(h.deps);
    h.finishRun(`${once}-r1`, "failed");
    await cosTick(h.deps);
    expect(h.sent.find((item) => item.id === `${once}-r1-2`)?.brief.outcome).toContain("Last attempt:");
    expect(readObjective(once)?.adaptations?.map((item) => [item.run, item.action])).toEqual([["r1", "rebrief"]]);
    h.finishRun(`${once}-r1-2`);
    await cosTick(h.deps);
    expect([readObjective(once)?.status, h.said, h.told.length]).toEqual(["done", [], 1]);

    const twice = openObjective({ words: "compare the two banks", flydNotes: "", origin: { surface: "chat" } }).id;
    await cosTick(h.deps);
    h.finishRun(`${twice}-r1`, "failed");
    await cosTick(h.deps);
    h.finishRun(`${twice}-r1-2`, "failed");
    await cosTick(h.deps);
    h.finishRun(`${twice}-r1-3`, "failed");
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect(h.ids().filter((item) => item.startsWith(twice))).toEqual([`${twice}-r1`, `${twice}-r1-2`, `${twice}-r1-3`]);
    expect(h.said.map((report) => report.kind)).toEqual(["blocked"]);
    expect(h.said[0]!.outcome).toMatch(/^I couldn't finish “Compare Stripe and Paddle”: the source site was down\./);
    expect(readObjective(twice)?.status).toBe("done");
    expect(readObjective(twice)?.waitingOn).toBeUndefined();
    h.store.close();
  });

  it("checks the result against done_when before telling him, and re-briefs once when it falls short", async () => {
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Compare Stripe and Paddle", done_when: ["both fee tables are sourced"] }), {
      acceptance: [JSON.stringify({ addresses: false, defect: "Paddle's fees are left out" })],
    });
    const { id } = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`);
    await cosTick(h.deps);
    expect([h.told, Boolean(h.sent.find((item) => item.id === `${id}-r1-2`)?.brief.outcome.includes("Shortfall: Paddle's fees are left out"))]).toEqual([[], true]);
    h.finishRun(`${id}-r1-2`);
    await cosTick(h.deps);
    expect([h.told.length, readObjective(id)?.status]).toEqual([1, "done"]);
    h.store.close();
  });

  it("asks an unreadable acceptance check once more, and a second readable answer counts", async () => {
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Compare Stripe and Paddle", done_when: ["both fee tables are sourced"] }), {
      acceptance: ["not json", JSON.stringify({ addresses: true })],
    });
    const { id } = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`);
    await cosTick(h.deps);
    expect([h.asked.filter((prompt) => prompt.includes("check the finished result")).length, h.told.length, h.said, readObjective(id)?.status]).toEqual([2, 1, [], "done"]);
    h.store.close();
  });

  it("says the result at once as unverified when the final check can't be read, never holding it back", async () => {
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Compare Stripe and Paddle", done_when: ["both fee tables are sourced"] }), {
      acceptance: ["not json", JSON.stringify({ verdict: "looks fine" })],
    });
    const { id } = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "Stripe 2.9%, Paddle 5%.");
    await cosTick(h.deps);
    expect(h.asked.filter((prompt) => prompt.includes("check the finished result"))).toHaveLength(2);
    expect(h.told).toEqual([]);
    expect(h.said).toHaveLength(1);
    expect(h.said[0]).toMatchObject({ kind: "blocked", detail: "Stripe 2.9%, Paddle 5%." });
    expect(h.said[0]!.outcome).toContain("was reported finished, but I couldn't verify it");
    expect([readObjective(id)?.status, outcomeOf(readObjective(id)!)]).toEqual(["done", "unverified"]);
    h.store.close();
  });
  it("keeps acceptance failures backstage, recovers within budget, then parks a genuine shortfall", async () => {
    const short = JSON.stringify({ addresses: false, defect: "Paddle's fees are left out" });
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Compare Stripe and Paddle", done_when: ["both fee tables are sourced"] }), { acceptance: [short, short, short] });
    const { id } = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`);
    await cosTick(h.deps);
    h.finishRun(`${id}-r1-2`);
    await cosTick(h.deps);
    h.finishRun(`${id}-r1-3`);
    await cosTick(h.deps);
    const checks = h.asked.length;
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect(h.asked.length).toBe(checks);
    expect(h.said.map((report) => report.kind)).toEqual(["blocked"]);
    expect(h.told).toEqual([]);
    // Delivered and closed, the shortfall kept: never left `working` with only a short report.
    expect(readObjective(id)?.status).toBe("done");
    expect(readObjective(id)?.parked).toBeDefined();
    h.store.close();
  });

});

describe("a re-requested result that fell short (the cap5 security sweep)", () => {
  it("tells George the whole verdict as one thread, and closes the objective instead of leaving it working", async () => {
    const short = JSON.stringify({ addresses: false, defect: "the dependency inventory and the tests were not reviewed" });
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Security assessment of cap5", done_when: ["verdict", "severity-ranked findings", "dependency inventory"] }), { acceptance: [short, short, short] });
    const { id } = openObjective({ words: "do a security sweep of cap5. is it secure and safe", flydNotes: "", origin: { surface: "chat", sessionId: "view:window:abc", turnId: "ask:1" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "VERDICT: NOT SECURE as it stands, fixable quickly. F1 High: anonymous REST leak of deal contact emails (deal-fields.php:375). F2 Medium: missing rate limit.");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1-2`, "completed", "VERDICT: NOT SECURE as it stands. F1 High: anonymous REST leak of deal contact emails (deal-fields.php:375). F2 Medium: missing rate limit on the login form.");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1-3`, "completed", "Addendum: verdict unchanged. F1 High practical fix: require a capability on the deals endpoint.");
    await cosTick(h.deps);
    await cosTick(h.deps);
    const told = h.said.at(-1)!;
    // The latest result leads, the earlier complete one follows, in the one message he reads.
    expect(told.outcome).toContain("Addendum: verdict unchanged");
    expect(told.outcome).toContain("VERDICT: NOT SECURE as it stands");
    expect(told.outcome).toContain("deal-fields.php:375");
    expect(told.outcome).toContain("came back short of what you asked for");
    expect(h.said).toHaveLength(1);
    // Never left `working` with only a short report id: the objective is closed, its shortfall kept.
    const objective = readObjective(id)!;
    expect(objective.status).toBe("done");
    expect(objective.reportIds).toHaveLength(1);
    expect(objective.parked?.reason).toContain("Acceptance shortfall");
    h.store.close();
  });
});

describe("a chat question whose result is held back reaches the asking turn whole", () => {
  const ask = () => openObjective({ words: "why was the second run created?", flydNotes: "", origin: { surface: "chat", sessionId: "view:window:abc", turnId: "ask:2" }, answerTurn: true });

  it("delivers the whole result when it fell short", async () => {
    const short = JSON.stringify({ addresses: false, defect: "the cause was not given" });
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Find why the second run was created", done_when: ["the cause"] }), { acceptance: [short, short, short] });
    const answerDir = join(home, "answers");
    const { id } = ask();
    await cosTick({ ...h.deps, answerDir, recoveryJudge: async () => ({ action: "hold" as const, reason: "Shortfall stands" }) });
    h.finishRun(`${id}-r1`, "completed", "The first run ended without a dependency inventory, so a second was queued.");
    for (let i = 0; i < 4; i += 1) {
      await cosTick({ ...h.deps, answerDir, recoveryJudge: async () => ({ action: "hold" as const, reason: "Shortfall stands" }) });
      // Sent back once on the gap the review named; the second answer is no better.
      if (readDomainRun(`${id}-r1-2`)?.status === "working") h.finishRun(`${id}-r1-2`, "completed", "Nothing more was found.");
    }
    const answers = readDeferredAnswers(answerDir);
    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({ sessionId: "window:abc", turnId: "ask:2" });
    expect(answers[0]!.text).toContain("without a dependency inventory, so a second was queued");
    expect(readObjective(id)?.status).toBe("done");
    h.store.close();
  });

  it("delivers the whole result when verification was unavailable", async () => {
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Find why the second run was created", done_when: ["the cause"] }), { acceptance: ["bad", "bad", "bad", "bad"] });
    let now = Date.now();
    const answerDir = join(home, "answers");
    const deps = { ...h.deps, answerDir, now: () => new Date(now) };
    const { id } = ask();
    await cosTick(deps);
    h.finishRun(`${id}-r1`, "completed", "A retry was queued because the first reply was cut off.");
    await cosTick(deps);
    await cosTick(deps);
    now += 5 * 60_000 + 1;
    await cosTick(deps);
    const answers = readDeferredAnswers(answerDir);
    expect(answers).toHaveLength(1);
    expect(answers[0]!.text).toContain("A retry was queued because the first reply was cut off.");
    expect(readObjective(id)?.status).toBe("done");
    h.store.close();
  });

  it("delivers the whole result to the asking turn even when it was already shown elsewhere", async () => {
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Find why the second run was created", done_when: ["the cause"] }), { acceptance: ["bad", "bad", "bad", "bad"] });
    let now = Date.now();
    const answerDir = join(home, "answers");
    const deps = { ...h.deps, answerDir, now: () => new Date(now) };
    const { id } = ask();
    await cosTick(deps);
    h.finishRun(`${id}-r1`, "completed", "The second run was queued because the first reply was cut off mid-quote.");
    updateDomainRun(`${id}-r1`, (run) => ({ ...run, notified: true, told: { line: "Already told." } }) as DomainRun);
    await cosTick(deps);
    await cosTick(deps);
    now += 5 * 60_000 + 1;
    await cosTick(deps);
    const answers = readDeferredAnswers(answerDir);
    expect(answers).toHaveLength(1);
    expect(answers[0]!.text).toContain("queued because the first reply was cut off mid-quote");
    h.store.close();
  });
});

describe("the active-run limit", () => {
  it("doesn't count work handed to the crew, which is never settled here", async () => {
    process.env.FLYD_COS_MAX_ACTIVE = "1";
    const h = harness(JSON.stringify({ team: "knowledge", outcome: "Compare Stripe and Paddle", done_when: ["sourced"] }));
    const crewed = openObjective({ words: "fix the footer", flydNotes: "", origin: { surface: "chat" } }).id;
    mutateObjective(crewed, (current) => current && {
      ...current, status: "working", runs: ["crew:footer"],
      plan: [{ key: "r1", team: "coding", outcome: "Fix the footer", doneWhen: ["it is fixed"], state: "dispatched", attempt: 1, ref: "crew:footer", validFor: 0 }],
    });
    const { id } = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    expect(h.ids()).toEqual([`${id}-r1`]);
    h.store.close();
  });
});

describe("the old one-run objectives", () => {
  it("still follow a run dispatched before plans existed", async () => {
    const h = harness("{}");
    const { id } = openObjective({ words: "stripe or paddle?", flydNotes: "", origin: { surface: "chat" } });
    const at = new Date().toISOString();
    createDomainRun({ id: `${id}-r1`, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId: `${id}-r1` }, request: { id: `${id}-r1`, domain: "knowledge", originalMessage: "x", intendedOutcome: "x", doneWhen: ["y"], createdAt: at, objectiveId: id } });
    mutateObjective(id, (current) => current && { ...current, status: "working", runs: [`${id}-r1`] });
    h.finishRun(`${id}-r1`);
    await cosTick(h.deps);
    expect([h.sent, h.told.length, readObjective(id)?.status]).toEqual([[], 1, "done"]);
    h.store.close();
  });
});

describe("research that comes back short or damaged", () => {
  const words = "Hand this to your team as a research job: which three open-source tools turn Markdown into PDF best, with one line on why for each? No code changes.";
  const plan = JSON.stringify({ team: "knowledge", outcome: "Name the three best Markdown to PDF tools", done_when: ["three tools that read Markdown"] });
  const short = JSON.stringify({ addresses: false, defect: "Inkwell does not read Markdown" });
  const hold = async () => ({ action: "hold" as const, reason: "hold for evidence" });
  const open = () => openObjective({ words, flydNotes: "", origin: { surface: "chat", sessionId: "view:window:abc", turnId: "ask:9" } });

  it("goes back to the team when the review names the gap, whatever the recovery judge says, and closes on the fixed answer", async () => {
    const h = harness(plan, { acceptance: [short] });
    const deps = { ...h.deps, recoveryJudge: hold };
    const { id } = open();
    await cosTick(deps);
    h.finishRun(`${id}-r1`, "completed", "Quillpress, Inkwell and Foliate.");
    await cosTick(deps);
    await cosTick(deps);
    expect(h.said).toEqual([]);
    expect(readObjective(id)?.status).toBe("working");
    expect(h.ids()).toEqual([`${id}-r1`, `${id}-r1-2`]);
    expect(h.sent.at(-1)!.brief.outcome).toContain("Inkwell does not read Markdown");
    h.finishRun(`${id}-r1-2`, "completed", "Quillpress, Foliate and Vellumate.");
    await cosTick(deps);
    expect(readObjective(id)).toMatchObject({ status: "done" });
    expect(readObjective(id)?.parked).toBeUndefined();
    h.store.close();
  });

  it("never puts a damaged write-up's raw text in the chat", async () => {
    const h = harness(plan, { acceptance: [short, short, short] });
    const { id } = open();
    const cut = '{ "status": "completed", "brief": "Pick Quillpress, Foliate and Vellumate.", "detailed_report": "Quillpress reads Mark';
    const deps = { ...h.deps, recoveryJudge: hold };
    for (let pass = 0; pass < 8 && readObjective(id)?.status !== "done"; pass += 1) {
      await cosTick(deps);
      for (const run of h.ids()) if (readDomainRun(run)?.status === "working") updateDomainRun(run, (current) => ({ ...current, status: "completed", updatedAt: new Date(Date.parse(current.updatedAt) + 1_000).toISOString(),
        // As kept by a Flyd from before cut-off replies were read.
        result: { ...result("{"), format: "raw", detailedReport: cut, raw: [cut] } }));
    }
    expect(readObjective(id)?.status).toBe("done");
    const told = h.said.at(-1)!.outcome;
    expect(told).toContain("Pick Quillpress, Foliate and Vellumate.");
    expect(told).not.toMatch(/[{}]|"status"/);
    h.store.close();
  });
});

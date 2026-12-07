import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import type { Dispatch } from "../cos/dispatch.js";
import { mayAsk } from "../cos/intake.js";
import { openObjective, readObjective } from "../cos/objectives.js";
import { tellWork } from "../cos/steer.js";
import { cosTick } from "../cos/tick.js";
import type { CosReport } from "../cos/types.js";
import type { sendRunMessage } from "../messages.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import type { DomainRun } from "../types.js";

// George, on the Chief of Staff's silence: "why isn't the COS answering back. asking questions, etc." It now says what it
// took each request to be, posts its review of each result, and may ask him one question when his words can't be read
// any other way ("yes - flyd app", handed off with nothing on record it answers).

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-answers-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_CREW_DIR = join(home, "crew");
  process.env.FLYD_BACKGROUND_JOBS_DIR = join(home, "jobs");
  process.env.FLYD_COS = "1";
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_CREW_DIR;
  delete process.env.FLYD_BACKGROUND_JOBS_DIR;
  delete process.env.FLYD_COS;
  rmSync(home, { recursive: true, force: true });
});

const INTAKE = "Flyd handed you this piece";
const REVIEW = JSON.stringify({
  took: "A usability review of the Flyd mobile app as it is now, with nothing changed.",
  team: "knowledge", outcome: "Review the Flyd mobile app's usability", done_when: ["findings ranked by impact"],
});

const decision = (): ExecutiveDecisionRecord => ({
  schema: "flyd.executive-decision.v1", decisionId: "decision-answers", sourceId: "domain.knowledge", sourceEventId: "event-answers", taskId: "x",
  disposition: "handle_internally", reason: "finished", summary: "Done.", evidenceRefs: [],
  verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-12-08T00:00:00.000Z",
});

function harness(complete: (prompt: string) => Promise<string>) {
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const said: CosReport[] = [];
  const prompts: string[] = [];
  const dispatch: Dispatch = async (objective, brief, requestId) => {
    if (readDomainRun(requestId)) return { ref: requestId };
    const at = new Date().toISOString();
    const run: DomainRun = {
      id: requestId, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
      request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
    };
    return { ref: createDomainRun(run).run.id };
  };
  const deps = {
    store, dispatch,
    complete: async (prompt: string) => { prompts.push(prompt); return complete(prompt); },
    decide: async () => decision(), tell: async () => undefined,
    say: async (report: CosReport) => { said.push(report); },
    send: (async ({ run }) => ({ delivered: true, run })) as typeof sendRunMessage,
  };
  const finishRun = (id: string) => updateDomainRun(id, (run) => ({
    ...run, status: "completed", updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(),
    result: { format: "structured", brief: "Five findings, ranked", detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" },
  }));
  return { store, said, prompts, deps, finishRun };
}

const lines = (id: string) => (readObjective(id)?.told ?? []).map((line) => [line.kind, line.line]);

describe("the Chief of Staff says what it took the request to be", () => {
  it("tells its reading before the work starts", async () => {
    const h = harness(async () => REVIEW);
    const { id } = openObjective({ words: "review the mobile app", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    expect(lines(id)).toEqual([
      ["took", "I took this as: A usability review of the Flyd mobile app as it is now, with nothing changed."],
      ["started", "Started: Review the Flyd mobile app's usability"],
    ]);
    h.store.close();
  });

  it("falls back to the brief's work when its own sentence holds internal wording", async () => {
    const h = harness(async () => JSON.stringify({ ...JSON.parse(REVIEW), took: "Route to the CoS knowledge team" }));
    const { id } = openObjective({ words: "review the mobile app", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    expect(lines(id)[0]).toEqual(["took", "I took this as: Review the Flyd mobile app's usability."]);
    h.store.close();
  });
});

describe("the Chief of Staff posts its review of each result", () => {
  it("says what a result that passes does against what he asked", async () => {
    const h = harness(async (prompt) => prompt.includes(INTAKE) ? REVIEW
      : JSON.stringify({ met: true, review: "Five findings ranked by impact, each with the screen it came from." }));
    const { id } = openObjective({ words: "review the mobile app", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`);
    await cosTick(h.deps);
    expect(readObjective(id)?.status).toBe("done");
    expect(lines(id)).toContainEqual(["review", "Reviewed Review the Flyd mobile app's usability: Five findings ranked by impact, each with the screen it came from."]);
    h.store.close();
  });

  it("says what a result is short of when it is sent back", async () => {
    const h = harness(async (prompt) => prompt.includes(INTAKE) ? REVIEW : JSON.stringify({ met: false, missing: "no finding names a screen" }));
    const { id } = openObjective({ words: "review the mobile app", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`);
    await cosTick(h.deps);
    expect(lines(id)).toContainEqual(["review", "Reviewed Review the Flyd mobile app's usability: short of what you asked for (no finding names a screen)."]);
    h.store.close();
  });
});

describe("the Chief of Staff asks one question only when his words can't be read any other way", () => {
  const QUESTION = "Do you want the Flyd app reviewed, or something in it fixed?";

  it("asks once, waits on him, and briefs it from his answer without asking again", async () => {
    let replies = 0;
    const h = harness(async (prompt) => {
      if (!prompt.includes(INTAKE)) return JSON.stringify({ met: true });
      replies += 1;
      // The model keeps wanting to ask; after one question only a brief is taken.
      return replies === 1 ? JSON.stringify({ question: QUESTION }) : replies === 2 ? JSON.stringify({ question: "And which screen?" }) : REVIEW;
    });
    const { id } = openObjective({ words: "yes - flyd app", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    const asked = readObjective(id)!;
    expect(asked.status).toBe("needs_george");
    expect(asked.waitingOn).toMatchObject({ kind: "intake", question: QUESTION });
    expect(h.said.map((report) => report.outcome)).toEqual([QUESTION]);
    expect(h.prompts[0]).toContain("The one exception to not asking");

    expect((await tellWork({ objectiveId: id, message: "review it", kind: "decision", expectedReportId: asked.waitingOn!.reportId })).delivered).toBe(true);
    await cosTick(h.deps);
    expect(h.prompts[1]).toContain("His answer when asked for more: review it");
    expect(h.prompts[1]).toContain("he will not be asked again");
    expect(h.prompts[1]).not.toContain("The one exception to not asking");
    // The second question was not asked: that reading was refused and tried again, then briefed.
    await cosTick(h.deps);
    expect(h.said.map((report) => report.outcome)).toEqual([QUESTION]);
    expect(readObjective(id)?.status).toBe("working");
    h.store.close();
  });

  it("briefs a reply that holds both a question and a brief", async () => {
    const h = harness(async () => JSON.stringify({ ...JSON.parse(REVIEW), question: QUESTION }));
    const { id } = openObjective({ words: "yes - flyd app", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    expect(readObjective(id)?.status).toBe("working");
    expect(h.said).toEqual([]);
    h.store.close();
  });

  it("never asks which project when Flyd's notes name it", async () => {
    const h = harness(async () => h.prompts.length === 1 ? JSON.stringify({ question: "Which project do you mean?" }) : JSON.stringify({ ...JSON.parse(REVIEW), team: "coding", project: { root: home } }));
    const { id } = openObjective({ words: "fix it", flydNotes: "", origin: { surface: "chat" }, project: { name: "flyd", root: home } });
    await cosTick(h.deps);
    expect(h.prompts).toHaveLength(2);
    expect(h.prompts[1]).toContain("He will not be asked");
    expect(h.said).toEqual([]);
    expect(readObjective(id)?.status).toBe("working");
    h.store.close();
  });

  it("is never offered for work George didn't ask for in his own words", () => {
    const at = { surface: "chat" as const };
    expect(mayAsk(openObjective({ words: "yes - flyd app", flydNotes: "", origin: at }))).toBe(true);
    expect(mayAsk({ ...openObjective({ words: "yes - flyd app", flydNotes: "", origin: at }), clarified: { question: "q", at: "2026-12-08T00:00:00.000Z" } })).toBe(false);
    expect(mayAsk(openObjective({ words: "follow up on the venue", flydNotes: "", origin: { surface: "initiative" } }))).toBe(false);
    expect(mayAsk({ ...openObjective({ words: "check the roadmap", flydNotes: "", origin: at }), responsibilityId: "resp-1" })).toBe(false);
  });
});

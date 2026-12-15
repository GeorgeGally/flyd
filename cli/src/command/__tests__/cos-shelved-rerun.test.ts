import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import type { Dispatch, SentBrief } from "../cos/dispatch.js";
import { openObjective, readObjective } from "../cos/objectives.js";
import { planOf } from "../cos/plan.js";
import { cosTick } from "../cos/tick.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import type { DomainResult, DomainRun } from "../types.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-shelved-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_BACKGROUND_JOBS_DIR = join(home, "jobs");
  process.env.FLYD_COS = "1";
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_BACKGROUND_JOBS_DIR;
  delete process.env.FLYD_COS;
  rmSync(home, { recursive: true, force: true });
});

const result = (brief: string): DomainResult => ({
  format: "structured", brief, detailedReport: brief, decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low",
});

const brief = JSON.stringify({
  team: "knowledge", outcome: "Read the article and write a plan", done_when: ["the plan is sourced"],
  decisions: { comes_back: [], settled_by_policy: [] },
});

function writeJob(id: string, checks: Array<{ criterion: string; met: boolean; note: string }>, resultText: string) {
  const dir = join(home, "jobs");
  mkdirSync(dir, { recursive: true });
  const at = new Date().toISOString();
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({
    id, contract: { task: `specialist ${id}`, doneWhen: checks.map((check) => check.criterion) }, prompt: "",
    status: "short", pid: 1, startedAt: at, updatedAt: at, progress: "Completed", attempts: 2, checks, result: resultText,
  }));
}

function harness(acceptance: string[]) {
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const answerDir = join(home, "answers");
  const sent: Array<{ id: string; brief: SentBrief }> = [];
  const dispatch: Dispatch = async (objective, runBrief, requestId) => {
    sent.push({ id: requestId, brief: runBrief });
    if (readDomainRun(requestId)) return { ref: requestId };
    const at = new Date().toISOString();
    const run: DomainRun = {
      id: requestId, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
      request: { id: requestId, domain: "knowledge", originalMessage: objective.words, intendedOutcome: runBrief.outcome, doneWhen: runBrief.doneWhen, createdAt: at, objectiveId: objective.id },
    };
    return { ref: createDomainRun(run).run.id };
  };
  const deps = {
    store, dispatch, answerDir,
    complete: async (prompt: string) => {
      if (prompt.includes("Flyd handed you this piece")) return brief;
      if (prompt.startsWith("Answer George's question")) return JSON.stringify({ answer: "Here is the article plan." });
      return acceptance.shift() ?? JSON.stringify({ met: true });
    },
    decide: async (): Promise<ExecutiveDecisionRecord> => ({
      schema: "flyd.executive-decision.v1", decisionId: "decision-1", sourceId: "domain.knowledge", sourceEventId: "e1", taskId: "x",
      disposition: "handle_internally", reason: "finished", summary: "Plan ready.", evidenceRefs: [],
      verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: new Date().toISOString(),
    }),
    tell: async () => undefined,
    say: async () => undefined,
    recoveryJudge: async () => ({ action: "hold" as const, reason: "No safe recovery left" }),
  };
  const finishRun = (id: string, text: string) =>
    updateDomainRun(id, (run) => ({ ...run, status: "completed", updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(), result: result(text) }));
  return { store, deps, sent, finishRun, answerDir };
}

function ask() {
  return openObjective({
    words: "read this article, and lets work on a plan: https://x.com/frederickjames/status/2132464555163083148",
    flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: "view:window:abc", turnId: "ask:1" },
  });
}

function attachEvidenceGapJobs(runId: string, note = "nothing concrete shows it (no file, command output, link or id)") {
  writeJob("ret1", [{ criterion: "relevant facts are identified", met: false, note }], "Found the article and plan.");
  updateDomainRun(runId, (run) => ({ ...run, specialists: [{ role: "Retriever", jobId: "ret1" }] }));
}

describe("a shelved objective retries once when only a fixed evidence gap or refusal held it back", () => {
  it("re-runs with the same request once and delivers the new result in the chat that asked", async () => {
    const h = harness([JSON.stringify({ met: false, missing: "The plan is not verified." }), JSON.stringify({ met: true })]);
    const objective = ask();
    await cosTick(h.deps);
    const firstRun = `${objective.id}-r1`;
    attachEvidenceGapJobs(firstRun);
    h.finishRun(firstRun, "Draft plan from the article.");
    await cosTick(h.deps);
    const shelved = readObjective(objective.id)!;
    expect([shelved.status, shelved.finalOutcome?.state, shelved.parked?.failure]).toEqual(["done", "short", true]);

    await cosTick(h.deps);
    const retry = h.sent.find((item) => item.id === `${objective.id}-r1-2`);
    expect(retry?.brief.outcome).toContain(JSON.parse(brief).outcome as string);
    expect(readObjective(objective.id)?.status).toBe("working");
    expect(readObjective(objective.id)?.shelvedRerun).toBeDefined();
    expect(readDomainRun(`${objective.id}-r1-2`)?.request.originalMessage).toBe(objective.words);

    h.finishRun(`${objective.id}-r1-2`, "Verified plan with concrete next steps.");
    await cosTick(h.deps);
    const delivered = readDeferredAnswers(h.answerDir).find((answer) => answer.turnId === "ask:1" && answer.text.includes("Verified plan"));
    expect(delivered).toMatchObject({ sessionId: "window:abc", turnId: "ask:1" });
    expect(delivered?.text).toContain("Here is the article plan.");
    expect(readObjective(objective.id)?.status).toBe("done");
    h.store.close();
  });

  it("does not re-run an objective shelved on an unrelated shortfall", async () => {
    const h = harness([JSON.stringify({ met: false, missing: "the fee table has no numbers" }), JSON.stringify({ met: false, missing: "the fee table has no numbers" })]);
    const objective = ask();
    await cosTick(h.deps);
    const firstRun = `${objective.id}-r1`;
    writeJob("ret1", [{ criterion: "fee table is complete", met: false, note: "the table has no fee figures" }], "Fee table missing.");
    updateDomainRun(firstRun, (run) => ({ ...run, specialists: [{ role: "Retriever", jobId: "ret1" }] }));
    h.finishRun(firstRun, "Incomplete fee table.");
    await cosTick(h.deps);
    expect(readObjective(objective.id)?.status).toBe("done");
    await cosTick(h.deps);
    expect(h.sent.some((item) => item.id === `${objective.id}-r1-2`)).toBe(false);
    expect(planOf(readObjective(objective.id)!)).toHaveLength(1);
    h.store.close();
  });

  it("retries only once even when the retried run is shelved short again", async () => {
    const short = JSON.stringify({ met: false, missing: "The plan is not verified." });
    const h = harness([short, short, short]);
    const objective = ask();
    await cosTick(h.deps);
    const firstRun = `${objective.id}-r1`;
    attachEvidenceGapJobs(firstRun);
    h.finishRun(firstRun, "Draft plan.");
    await cosTick(h.deps);
    await cosTick(h.deps);
    h.finishRun(`${objective.id}-r1-2`, "Still short draft.");
    await cosTick(h.deps);
    for (let round = 0; round < 3; round += 1) await cosTick(h.deps);
    expect(h.sent.filter((item) => item.id.startsWith(`${objective.id}-r1`)).map((item) => item.id)).toEqual([`${objective.id}-r1`, `${objective.id}-r1-2`]);
    expect(readObjective(objective.id)?.status).toBe("done");
    h.store.close();
  });
});

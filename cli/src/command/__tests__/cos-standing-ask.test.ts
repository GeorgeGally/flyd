import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { addAgendaItem, agendaPaths } from "../../runtime/agenda.js";
import type { Dispatch } from "../cos/dispatch.js";
import { listObjectives, openObjective, readObjective } from "../cos/objectives.js";
import { workStatus } from "../cos/steer.js";
import { cosTick, type CosTickDeps } from "../cos/tick.js";
import { parseDomainResult } from "../result.js";
import { createDomainRun, updateDomainRun } from "../store.js";

let home: string;
const saved = { dir: process.env.FLYD_DIR, cmd: process.env.FLYD_COMMAND_DIR, jobs: process.env.FLYD_BACKGROUND_JOBS_DIR, agenda: process.env.FLYD_AGENDA_DIR, cos: process.env.FLYD_COS };
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-standing-"));
  process.env.FLYD_DIR = home;
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_BACKGROUND_JOBS_DIR = join(home, "jobs");
  process.env.FLYD_AGENDA_DIR = join(home, "agenda");
  process.env.FLYD_COS = "1";
});
afterEach(() => {
  for (const [key, value] of [["FLYD_DIR", saved.dir], ["FLYD_COMMAND_DIR", saved.cmd], ["FLYD_BACKGROUND_JOBS_DIR", saved.jobs], ["FLYD_AGENDA_DIR", saved.agenda], ["FLYD_COS", saved.cos]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(home, { recursive: true, force: true });
});

const WORDS = "Keep track of Polybot and keep improving it, and let me know how the trading is going every hour.";
const STALE = "Verified paper baseline: +$40.88 simulated net across 5,226 settled fills, Oct 29–Nov 4 UTC, excluding duplicates. The local database is from Nov 4; maker fills are optimistic.";

function harness(result: string, words = WORDS) {
  const answerDir = join(home, "deferred-answers");
  const said: string[] = [];
  const dispatch: Dispatch = async (objective, brief, requestId) => {
    const at = new Date(Date.now() - 8 * 86_400_000).toISOString();
    createDomainRun({
      id: requestId, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
      request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
    });
    return { ref: requestId };
  };
  const deps: CosTickDeps = {
    store: new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") }),
    dispatch, answerDir,
    complete: async (prompt) => {
      if (prompt.includes("Flyd handed you this piece")) {
        return JSON.stringify({
          team: "knowledge",
          outcome: "Establish Polybot's factual trading-performance baseline and configure hourly factual updates only if the runtime and reporting path are verified and a test delivery succeeds.",
          done_when: ["the baseline is established from the records"],
          decisions: { comes_back: [], settled_by_policy: [] },
        });
      }
      if (prompt.startsWith("Answer George's question")) return JSON.stringify({ answer: "A baseline is in." });
      return JSON.stringify({ addresses: true });
    },
    decide: async (): Promise<ExecutiveDecisionRecord> => ({
      schema: "flyd.executive-decision.v1", decisionId: "d-standing", sourceId: "domain.knowledge", sourceEventId: "e", taskId: "x",
      disposition: "handle_internally", reason: "finished", summary: "Baseline ready.", evidenceRefs: [],
      verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: new Date().toISOString(),
    }),
    tell: async () => undefined,
    say: async (made) => { said.push(made.outcome); },
  };
  const run = async () => {
    const objective = openObjective({
      words, flydNotes: "", answerTurn: true, general: true,
      origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" },
    });
    await cosTick(deps);
    await cosTick(deps);
    const ref = listObjectives().find((item) => item.id === objective.id)!.plan![0]!.ref!;
    updateDomainRun(ref, (current) => ({
      ...current, status: "completed", updatedAt: new Date(Date.now() - 7 * 86_400_000).toISOString(), result: parseDomainResult(result).result,
    }));
    await cosTick(deps);
    return objective.id;
  };
  return { deps, answerDir, said, run };
}

describe("a finished job that leaves the ongoing part of George's request undone", () => {
  it("records the one concrete blocker and tells him once with the one decision he needs", async () => {
    const { deps, answerDir, run } = harness(STALE);
    const id = await run();
    const objective = readObjective(id)!;
    expect(objective.standingGap?.blocker).toContain("Nov 4");
    expect(objective.standingGap?.next).toMatch(/Tell me whether/);
    expect(objective.standingFollowUp).toBeUndefined();

    const answer = readDeferredAnswers(answerDir)[0]!.text;
    expect(answer).toContain("hourly updates never started");
    expect(answer).toContain("Nov 4");
    expect(answer).toContain("Tell me whether");
    expect(workStatus(id)).toContain("Nov 4");

    const before = readDeferredAnswers(answerDir).length;
    await cosTick(deps);
    expect(readDeferredAnswers(answerDir)).toHaveLength(before);
  });

  it("carries on itself when the result names no blocker, and never duplicates the follow-up", async () => {
    const { deps, run } = harness("Baseline checked and ready.");
    const id = await run();
    const objective = readObjective(id)!;
    expect(objective.standingGap).toBeUndefined();
    expect(objective.standingFollowUp).toBeTruthy();
    const followUp = listObjectives().find((item) => item.id === objective.standingFollowUp)!;
    expect(followUp.followsFrom).toBe(id);
    expect(followUp.words).toContain("Finish that standing part");
    expect(followUp.words).toContain("live sources");

    await cosTick(deps);
    await cosTick(deps);
    expect(listObjectives().filter((item) => item.followsFrom === id)).toHaveLength(1);
  });

  it("leaves it alone once a repeating agenda item actually covers the ask", async () => {
    addAgendaItem({ task: "Send George the hourly Polybot trading update", when: "2026-12-15 09:00", repeat: "hourly" }, agendaPaths(), new Date("2026-12-15T08:00:00Z"));
    const { run } = harness("Baseline checked and ready.", "Let me know how the trading is going every hour.");
    const id = await run();
    const objective = readObjective(id)!;
    expect(objective.standingGap).toBeUndefined();
    expect(objective.standingFollowUp).toBeUndefined();
  });
});

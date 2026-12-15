import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { runRequestId, type Dispatch } from "../../command/cos/dispatch.js";
import { openObjective } from "../../command/cos/objectives.js";
import { cosTick } from "../../command/cos/tick.js";
import { createDomainRun, updateDomainRun } from "../../command/store.js";
import { readDeferredAnswers } from "../deferred-answer.js";
import { FlydDesk } from "../flyd-desk.js";
import { SnapshotDiffer } from "../server.js";
import type { ConversationSnapshot } from "../types.js";

const names = "Five names:\n\n1. Starling\n2. Wren\n3. Plover\n4. Siskin\n5. Dunlin";

it("delivers a delegated follow-up once to its originating conversation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flyd-deferred-"));
  vi.stubEnv("FLYD_COMMAND_DIR", join(dir, "command"));
  const store = new IntelligenceEventStore({ path: join(dir, "events.sqlite") });
  try {
    const session = "window:abcdefgh";
    let objectiveId = "";
    const asked = vi.fn();
    const desk = new FlydDesk({ dir: join(dir, "asks"), answer: async (_question, _history, _step, turn) => {
      asked();
      objectiveId = openObjective({ words: "What size is the video?", flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: turn!.source.sessionId, turnId: turn!.source.turnId } }).id;
      return { deferred: true };
    } });
    desk.ask("What size is the video?", [], session);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(desk.exchanges(session)[0]?.answer).toBeUndefined();
    const dispatch: Dispatch = async (objective, brief) => {
      const id = runRequestId(objective);
      const at = new Date().toISOString();
      createDomainRun({ id, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId: id }, request: { id, domain: "knowledge", originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id } });
      return { ref: id };
    };
    const decision: ExecutiveDecisionRecord = { schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "domain.knowledge", sourceEventId: "e", taskId: "x", disposition: "handle_internally", reason: "finished", summary: "The video is 1920 × 1080.", evidenceRefs: [], verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: new Date().toISOString() };
    const tell = vi.fn(async () => {});
    const deps = { store, dispatch, tell, answerDir: join(dir, "deferred-answers"), decide: async () => decision, complete: async (prompt: string) => prompt.startsWith("Say this result") ? JSON.stringify({ answer: "It is 1920 × 1080." }) : prompt.includes("check the finished result") ? JSON.stringify({ addresses: true }) : JSON.stringify({ team: "knowledge", outcome: "Find the video size", done_when: ["size identified"] }) };
    await cosTick(deps);
    updateDomainRun(runRequestId({ id: objectiveId }), (run) => ({ ...run, status: "completed", result: { format: "structured", brief: `Status: done\n${names}`, detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" } }));
    await cosTick(deps);
    await cosTick(deps);
    // Read twice: as delivered, then from the saved record. The main chat shows every item both times.
    for (let read = 0; read < 2; read++) {
      const { question, answer } = desk.exchanges(session)[0]!;
      const shown = new SnapshotDiffer().next({ sessionId: session, messages: [question, answer!] } as unknown as ConversationSnapshot).messages.find((message) => message.role === "assistant")!;
      expect(shown.summary).toBeUndefined();
      for (const name of ["Starling", "Wren", "Plover", "Siskin", "Dunlin"]) expect(shown.html).toContain(name);
    }
    expect(tell).not.toHaveBeenCalled();
    expect(readDeferredAnswers(join(dir, "deferred-answers"))).toHaveLength(1);
    desk.resumeInterrupted(Date.now());
    expect(asked).toHaveBeenCalledTimes(1);
    expect(desk.exchanges("window:otherone")).toEqual([]);
  } finally {
    store.close();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});

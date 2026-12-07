import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { openObjective, mutateObjective, readObjective } from "../cos/objectives.js";
import { cosReports, recordCosReport, recoverPendingCosReport } from "../cos/tick.js";
import type { CosReport } from "../cos/types.js";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";

let dir: string;
let store: IntelligenceEventStore;
const priorCommand = process.env.FLYD_COMMAND_DIR;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-cos-report-recovery-"));
  process.env.FLYD_COMMAND_DIR = join(dir, "command");
  store = new IntelligenceEventStore({ path: join(dir, "reports.sqlite") });
});
afterEach(() => {
  store.close();
  if (priorCommand === undefined) delete process.env.FLYD_COMMAND_DIR;
  else process.env.FLYD_COMMAND_DIR = priorCommand;
  rmSync(dir, { recursive: true, force: true });
});

const archivalReport = (id: string, objectiveId: string, kind: "done" | "blocked" = "done"): CosReport => ({
  id, objectiveId, kind, outcome: "Here is the verified result.", detail: "Evidence checked.",
  evidenceRefs: ["objective:" + objectiveId], shape: "words", artefacts: [], urgency: "whenever",
});

describe("recover the report commit protocol", () => {
  it("replays an archived terminal report without re-running the specialist or producing two outcomes", async () => {
    const obj = openObjective({ words: "Get the answer", flydNotes: "", origin: { surface: "chat" } });
    const reportId = obj.id + ":result";
    const now = new Date();
    const expired = new Date(now.getTime() - 3 * 60_000).toISOString();
    mutateObjective(obj.id, current => current && ({
      ...current, status: "working",
      pendingReport: {
        id: reportId, token: "former-process", at: expired,
        targetStatus: "done", briefRevision: 0, verifiedState: "verified",
      },
    }));
    recordCosReport(archivalReport(reportId, obj.id), store, new Date(expired));
    const say = vi.fn(async () => undefined);
    await recoverPendingCosReport(readObjective(obj.id)!, { store, now: () => now, say }, store, now);
    const settled = readObjective(obj.id)!;
    expect(settled.status).toBe("done");
    expect(settled.reportIds).toEqual([reportId]);
    expect(settled.finalOutcome).toMatchObject({ state: "verified", reportId });
    expect(settled.pendingReport).toBeUndefined();
    expect(cosReports(obj.id, store)).toHaveLength(1);
    expect(say).toHaveBeenCalledTimes(1);
    await recoverPendingCosReport(settled, { store, now: () => now, say }, store, now);
    expect(say).toHaveBeenCalledTimes(1);
  });

  it("reconstructs one #431 original-turn closing answer from a lost report, not an extra notice", async () => {
    const obj = openObjective({ words: "Explain the problem", flydNotes: "", answerTurn: true,
      origin: { surface: "chat", sessionId: "window:12345678", turnId: "ask-1" },
    });
    const reportId = obj.id + ":short";
    const now = new Date();
    mutateObjective(obj.id, current => current && ({
      ...current, status: "working", pendingReport: {
        id: reportId, token: "dead", at: new Date(now.getTime() - 3 * 60_000).toISOString(),
        targetStatus: "done", briefRevision: 0, verifiedState: "short",
      },
    }));
    recordCosReport(archivalReport(reportId, obj.id, "blocked"), store);
    const say = vi.fn(async () => undefined);
    const answerDir = join(dir, "answers");
    await recoverPendingCosReport(readObjective(obj.id)!, { store, now: () => now, say, answerDir }, store, now);
    expect(readDeferredAnswers(answerDir)).toMatchObject([{
      sessionId: "window:12345678", turnId: "ask-1",
      text: "Here is the verified result.",
    }]);
    expect(say).not.toHaveBeenCalled();
    expect(readObjective(obj.id)?.finalOutcome?.state).toBe("short");
    expect(readDeferredAnswers(answerDir)).toHaveLength(1);
  });

  it("never resurrects a decision that was already answered while the report was being delivered", async () => {
    const obj = openObjective({ words: "Ask for approval", flydNotes: "", origin: { surface: "chat" } });
    const reportId = obj.id + ":approval";
    const now = new Date();
    mutateObjective(obj.id, current => current && ({
      ...current, status: "working",
      pendingReport: {
        id: reportId, token: "former", at: new Date(now.getTime() - 3 * 60_000).toISOString(),
        targetStatus: "needs_george", briefRevision: 0, committedWait: true,
        wait: { kind: "question", question: "Can I proceed?" },
      },
      // The ask was accepted, cleared and work resumed before the original
      // sender finalized. Replaying must not manufacture a second approval.
      waitingOn: undefined,
    }));
    recordCosReport(archivalReport(reportId, obj.id, "blocked"), store);
    const say = vi.fn(async () => undefined);
    await recoverPendingCosReport(readObjective(obj.id)!, { store, now: () => now, say }, store, now);
    expect(readObjective(obj.id)?.status).toBe("working");
    expect(readObjective(obj.id)?.waitingOn).toBeUndefined();
    expect(readObjective(obj.id)?.pendingReport).toBeUndefined();
    expect(say).not.toHaveBeenCalled();
  });
  it("releases a crashed pre-append intent without a ghost ask or notification", async () => {
    const obj = openObjective({ words: "Check permissions", flydNotes: "", origin: { surface: "chat" } });
    const now = new Date();
    mutateObjective(obj.id, current => current && ({
      ...current, status: "working",
      pendingReport: {
        id: obj.id + ":not-yet-written", token: "crashed-before-event",
        at: new Date(now.getTime() - 3 * 60_000).toISOString(),
        briefRevision: 0, targetStatus: "needs_george",
        wait: { kind: "question", question: "Approve access?" },
      },
    }));
    const say = vi.fn(async () => undefined);
    await recoverPendingCosReport(readObjective(obj.id)!, { store, now: () => now, say }, store, now);
    expect(readObjective(obj.id)?.pendingReport).toBeUndefined();
    expect(readObjective(obj.id)?.waitingOn).toBeUndefined();
    expect(readObjective(obj.id)?.status).toBe("working");
    expect(say).not.toHaveBeenCalled();
  });

  it("does not replay a report or retain its pending sensitive question after chat source erasure", async () => {
    const obj = openObjective({ words: "Private original request", flydNotes: "", origin: { surface: "chat" } });
    const now = new Date();
    const id = obj.id + ":private-ask";
    mutateObjective(obj.id, current => current && ({
      ...current, status: "working", pendingReport: {
        id, token: "old-source", briefRevision: 0, targetStatus: "needs_george",
        at: new Date(now.getTime() - 3 * 60_000).toISOString(),
        wait: { kind: "question", question: "Reveal the private data?" },
      },
    }));
    recordCosReport(archivalReport(id, obj.id, "blocked"), store);
    store.eraseSource("chat.cognition");
    const say = vi.fn(async () => undefined);
    await recoverPendingCosReport(readObjective(obj.id)!, { store, now: () => now, say }, store, now);
    expect(readObjective(obj.id)?.pendingReport).toBeUndefined();
    expect(readObjective(obj.id)?.waitingOn).toBeUndefined();
    expect(say).not.toHaveBeenCalled();
  });

});

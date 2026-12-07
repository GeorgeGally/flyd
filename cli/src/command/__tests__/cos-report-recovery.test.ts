import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { openObjective, mutateObjective, readObjective } from "../cos/objectives.js";
import { cosReports, recordCosReport, recoverPendingCosReport, cosTick } from "../cos/tick.js";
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

  it("recovers an already selected report before intake can dispatch a second plan", async () => {
    const previous = process.env.FLYD_COS;
    process.env.FLYD_COS = "1";
    try {
      const obj = openObjective({ words: "Delegate exactly once", flydNotes: "", origin: { surface: "chat" } });
      const now = new Date();
      const id = obj.id + ":terminal";
      mutateObjective(obj.id, current => current && ({
        ...current, status: "intake", pendingReport: {
          id, token: "old", targetStatus: "done", briefRevision: 0,
          verifiedState: "short", at: new Date(now.getTime() - 3 * 60_000).toISOString(),
        },
      }));
      recordCosReport(archivalReport(id, obj.id, "blocked"), store);
      const complete = vi.fn(async () => { throw new Error("Unwanted second intake"); });
      const say = vi.fn(async () => undefined);
      await cosTick({ store, now: () => now, complete, say });
      expect(complete).not.toHaveBeenCalled();
      expect(readObjective(obj.id)?.status).toBe("done");
      expect(readObjective(obj.id)?.reportIds).toEqual([id]);
      expect(say).toHaveBeenCalledTimes(1);
    } finally {
      if (previous === undefined) delete process.env.FLYD_COS;
      else process.env.FLYD_COS = previous;
    }
  });

  it("does not start fresh intake while an unexpired report delivery claim is live", async () => {
    const previous = process.env.FLYD_COS;
    process.env.FLYD_COS = "1";
    try {
      const obj = openObjective({ words: "Do not double-start", flydNotes: "", origin: { surface: "chat" } });
      const now = new Date();
      mutateObjective(obj.id, current => current && ({
        ...current, status: "intake", pendingReport: {
          id: obj.id + ":in-flight", token: "still-delivering", targetStatus: "needs_george",
          briefRevision: 0, at: now.toISOString(), wait: { kind: "question", question: "Approve?" },
        },
      }));
      const complete = vi.fn(async () => { throw new Error("Unwanted intake during delivery"); });
      await cosTick({ store, now: () => now, complete });
      expect(complete).not.toHaveBeenCalled();
      expect(readObjective(obj.id)?.pendingReport?.token).toBe("still-delivering");
      expect(readObjective(obj.id)?.status).toBe("intake");
    } finally {
      if (previous === undefined) delete process.env.FLYD_COS;
      else process.env.FLYD_COS = previous;
    }
  });

  it("closes an orphaned committed approval truthfully and replies to its originating turn once", async () => {
    const obj = openObjective({ words: "Approve sending a report",
      flydNotes: "", answerTurn: true,
      origin: { surface: "chat", sessionId: "window:12345678", turnId: "first-question" },
    });
    const now = new Date();
    const reportId = obj.id + ":lost-approval";
    mutateObjective(obj.id, current => current && ({
      ...current, status: "needs_george", waitingOn: {
        reportId, kind: "question", question: "May I send this?",
        at: new Date(now.getTime() - 3 * 60_000).toISOString(),
      },
      pendingReport: {
        id: reportId, token: "lost-archive", committedWait: true,
        targetStatus: "needs_george", briefRevision: 0,
        at: new Date(now.getTime() - 3 * 60_000).toISOString(),
        wait: { kind: "question", question: "May I send this?" },
      },
    }));
    const answerDir = join(dir, "answers-missing-evidence");
    const say = vi.fn(async () => undefined);
    await recoverPendingCosReport(readObjective(obj.id)!, { store, now: () => now, say, answerDir }, store, now);
    expect(readObjective(obj.id)?.status).toBe("cancelled");
    expect(readObjective(obj.id)?.pendingReport).toBeUndefined();
    expect(readObjective(obj.id)?.waitingOn).toBeUndefined();
    expect(readObjective(obj.id)?.intakeFailed?.reason).toContain("evidence");
    expect(say).not.toHaveBeenCalled();
    expect(readDeferredAnswers(answerDir)).toMatchObject([{
      sessionId: "window:12345678", turnId: "first-question",
    }]);
    await recoverPendingCosReport(readObjective(obj.id)!, { store, now: () => now, say, answerDir }, store, now);
    expect(readDeferredAnswers(answerDir)).toHaveLength(1);
  });
  it("closes a failed intake in the original user turn exactly once", async () => {
    const previous = process.env.FLYD_COS;
    process.env.FLYD_COS = "1";
    try {
      const obj = openObjective({ words: "Plan a supplier meeting", flydNotes: "",
        answerTurn: true, origin: { surface: "chat", sessionId: "window:12345678", turnId: "origin-turn" },
      });
      const answerDir = join(dir, "intake-failure-answers");
      const now = new Date();
      const failIntake = vi.fn(async () => { throw new Error("untrusted provider detail"); });
      await cosTick({ store, now: () => now, complete: failIntake, answerDir });
      await cosTick({ store, now: () => now, complete: failIntake, answerDir });
      expect(readObjective(obj.id)?.status).toBe("cancelled");
      expect(readDeferredAnswers(answerDir)).toMatchObject([{
        sessionId: "window:12345678", turnId: "origin-turn",
        text: expect.stringContaining("couldn't start"),
      }]);
      await cosTick({ store, now: () => now, complete: failIntake, answerDir });
      expect(readDeferredAnswers(answerDir)).toHaveLength(1);
      expect(JSON.stringify(readDeferredAnswers(answerDir))).not.toContain("untrusted provider detail");
    } finally {
      if (previous === undefined) delete process.env.FLYD_COS;
      else process.env.FLYD_COS = previous;
    }
  });

  it("never feeds an erased original chat to intake or dispatch, including revocation during the model call", async () => {
    const previous = process.env.FLYD_COS;
    process.env.FLYD_COS = "1";
    try {
      const before = openObjective({ words: "PRIVATE REVOKED TASK", flydNotes: "",
        origin: { surface: "chat" },
      });
      const calls = vi.fn(async () => JSON.stringify({
        team: "knowledge", outcome: "Leak private request", done_when: ["complete"],
      }));
      store.eraseSource("chat.cognition");
      await cosTick({ store, complete: calls });
      expect(calls).not.toHaveBeenCalled();
      expect(readObjective(before.id)?.status).toBe("cancelled");
      expect(readObjective(before.id)?.plan).toBeUndefined();

      // Use an independent source epoch and Objective directory so the
      // revocation is guaranteed to commit *after* fresh intake begins.
      const priorCommand = process.env.FLYD_COMMAND_DIR;
      const otherStore = new IntelligenceEventStore({ path: join(dir, "during-intake.sqlite") });
      process.env.FLYD_COMMAND_DIR = join(dir, "during-intake-command");
      try {
        const fresh = openObjective({ words: "PRIVATE IN-FLIGHT TASK", flydNotes: "",
          origin: { surface: "chat" },
        });
        const concurrentErase = vi.fn(async () => {
          otherStore.eraseSource("chat.cognition");
          return JSON.stringify({ team: "knowledge", outcome: "Leak private request",
            done_when: ["complete"] });
        });
        await cosTick({ store: otherStore, complete: concurrentErase });
        expect(concurrentErase).toHaveBeenCalledOnce();
        expect(readObjective(fresh.id)?.brief).toBeUndefined();
        await cosTick({ store: otherStore, complete: concurrentErase });
        expect(readObjective(fresh.id)?.status).toBe("cancelled");
        expect(concurrentErase).toHaveBeenCalledOnce();
      } finally {
        otherStore.close();
        if (priorCommand === undefined) delete process.env.FLYD_COMMAND_DIR;
        else process.env.FLYD_COMMAND_DIR = priorCommand;
      }
    } finally {
      if (previous === undefined) delete process.env.FLYD_COS;
      else process.env.FLYD_COS = previous;
    }
  });


  it("retracts a committed but superseded decision after a correction, without removing a newer offer", async () => {
    const obj = openObjective({ words: "Review recipient", flydNotes: "", origin: { surface: "chat" } });
    const now = new Date();
    const oldId = obj.id + ":old-recipient";
    const expired = new Date(now.getTime() - 3 * 60_000).toISOString();
    mutateObjective(obj.id, current => current && ({
      ...current, status: "needs_george", briefRevision: 2,
      waitingOn: { reportId: oldId, kind: "question", question: "Approve the old recipient?", at: expired },
      pendingReport: {
        id: oldId, token: "old-brief", at: expired, briefRevision: 1,
        targetStatus: "needs_george", committedWait: true,
        wait: { kind: "question", question: "Approve the old recipient?" },
      },
    }));
    const say = vi.fn(async () => undefined);
    await recoverPendingCosReport(readObjective(obj.id)!, { store, say }, store, now);
    expect(readObjective(obj.id)?.pendingReport).toBeUndefined();
    expect(readObjective(obj.id)?.waitingOn).toBeUndefined();
    expect(readObjective(obj.id)?.status).toBe("working");
    expect(say).not.toHaveBeenCalled();
    // If another reporter already presented a newer approval, recovery of
    // the stale claim must not delete that newer question or its state.
    mutateObjective(obj.id, current => current && ({
      ...current, status: "needs_george",
      waitingOn: { reportId: obj.id + ":new-recipient", kind: "question", question: "Approve the new recipient?", at: now.toISOString() },
      pendingReport: {
        id: oldId, token: "stale-reporter", at: expired, briefRevision: 1,
        targetStatus: "needs_george", committedWait: true,
        wait: { kind: "question", question: "Approve the old recipient?" },
      },
    }));
    await recoverPendingCosReport(readObjective(obj.id)!, { store, say }, store, now);
    expect(readObjective(obj.id)?.waitingOn?.reportId).toBe(obj.id + ":new-recipient");
    expect(readObjective(obj.id)?.status).toBe("needs_george");
    expect(readObjective(obj.id)?.pendingReport).toBeUndefined();
  });

});

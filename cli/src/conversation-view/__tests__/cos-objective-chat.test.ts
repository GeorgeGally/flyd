import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { adoptFollowupRun, followupObjectiveId, openObjective, mutateObjective, readObjective } from "../../command/cos/objectives.js";
import { recordCosReport } from "../../command/cos/tick.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { readCosObjectiveChat } from "../cos-objective-chat.js";

let dir: string;
const previous = {
  command: process.env.FLYD_COMMAND_DIR,
  bridge: process.env.FLYD_COS_BRIDGE,
  home: process.env.FLYD_DIR,
  decisionLoop: process.env.FLYD_DECISION_LOOP,
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-obj-chat-"));
  process.env.FLYD_COMMAND_DIR = join(dir, "command");
  process.env.FLYD_DIR = dir;
  new IntelligenceEventStore().close();
  process.env.FLYD_COS_BRIDGE = "1";
  process.env.FLYD_DECISION_LOOP = "1";
});
afterEach(() => {
  if (previous.command === undefined) delete process.env.FLYD_COMMAND_DIR;
  else process.env.FLYD_COMMAND_DIR = previous.command;
  if (previous.bridge === undefined) delete process.env.FLYD_COS_BRIDGE;
  else process.env.FLYD_COS_BRIDGE = previous.bridge;
  if (previous.home === undefined) delete process.env.FLYD_DIR;
  else process.env.FLYD_DIR = previous.home;
  if (previous.decisionLoop === undefined) delete process.env.FLYD_DECISION_LOOP;
  else process.env.FLYD_DECISION_LOOP = previous.decisionLoop;
  rmSync(dir, { recursive: true, force: true });
});

const ask = (sessionId = "window:12345678", project?: string) => {
  const obj = openObjective({
    words: "Review our partner proposal", flydNotes: "", origin: {
      surface: "chat", sessionId, turnId: "turn-1",
    }, ...(project ? { project: { name: project } } : {}),
  });
  mutateObjective(obj.id, current => current && ({
    ...current, status: "needs_george", pendingReport: {
      id: obj.id + ":report1", at: new Date().toISOString(), token: "claimed",
    },
    waitingOn: {
      reportId: obj.id + ":report1", kind: "run", question: "Can I send the proposal?",
      options: ["Send", "Don't send"], at: new Date().toISOString(),
      sourceVersion: "v1", runId: "run-1",
    },
  }));
  return obj;
};

describe("canonical CoS Objective chat projection", () => {
  it("holds one exact action in chat across replay, pending-report settlement, and new source versions", () => {
    const objective = ask();
    const first = readCosObjectiveChat("window:12345678");
    expect(first).toHaveLength(1);
    expect(first[0]?.id).toBe("cos:offer:" + objective.id + ":" + objective.id + ":report1");
    expect(first[0]?.text).toContain("Can I send");
    expect(readCosObjectiveChat("conversation")).toHaveLength(0);

    mutateObjective(objective.id, current => current && ({
      ...current, pendingReport: undefined, reportIds: [...current.reportIds, objective.id + ":report1"],
    }));
    expect(readCosObjectiveChat("window:12345678")[0]?.id).toBe(first[0]?.id);

    mutateObjective(objective.id, current => current && ({
      ...current, pendingReport: {
        id: objective.id + ":report2", at: new Date().toISOString(), token: "next",
      },
      waitingOn: { ...current.waitingOn!, reportId: objective.id + ":report2",
        sourceVersion: "v2", question: "Can I send a DIFFERENT proposal?" },
    }));
    const revised = readCosObjectiveChat("window:12345678");
    expect(revised).toHaveLength(1);
    expect(revised[0]?.id).not.toBe(first[0]?.id);
    expect(revised[0]?.text).toContain("DIFFERENT");
  });

  it("keeps one decision in the original chat when Liesel starts the reviewed follow-up", () => {
    const parent = ask("window:12345678", "Project A");
    const parentCards = readCosObjectiveChat("window:12345678", undefined, "Project A");
    expect(parentCards).toHaveLength(1);
    const runId = "lab-board-child-1";
    const childId = followupObjectiveId(runId);
    adoptFollowupRun({
      objectiveId: childId, parentObjectiveId: parent.id, parentRunId: "lab-board-1",
      runId, words: "Refine the chosen version",
      brief: {
        team: "creative", outcome: "A calmer second direction",
        doneWhen: ["Rendered and independently reviewed"],
        decisions: { comesBack: [], settledByPolicy: [] },
      },
    });
    const child = readObjective(childId)!;
    expect(child.origin).toMatchObject({ surface: "view", sessionId: "window:12345678" });
    expect(child.project).toEqual({ name: "Project A" });
    expect(child.contextRefs).toContain("objective:" + parent.id);
    expect(readCosObjectiveChat("window:12345678", undefined, "Project A")).toEqual([]);
    // Foreign chat and project cannot suppress or see this work.
    expect(readCosObjectiveChat("window:87654321", undefined, "Project A")).toEqual([]);
    expect(readCosObjectiveChat("window:12345678", undefined, "Project B")).toEqual([]);

    mutateObjective(childId, current => current && ({
      ...current, status: "done",
      reportIds: ["child-result"], finalOutcome: {
        state: "short", reportId: "child-result", briefRevision: 0,
        at: new Date().toISOString(), evidenceRefs: [],
      },
      told: [{ id: "report:child-result", at: new Date().toISOString(),
        kind: "done", line: "Second direction is ready for review." }],
    }));
    const delivered = readCosObjectiveChat("window:12345678", undefined, "Project A");
    expect(delivered.map(item => item.id)).toEqual(["cos:outcome:" + childId]);
  });

  it("shows only current source-linked report advice and never treats it as authorization", () => {
    const objective = ask();
    const reportId = objective.id + ":report1";
    const store = new IntelligenceEventStore();
    try {
      recordCosReport({
        id: reportId, objectiveId: objective.id, kind: "decision",
        outcome: "Needs a personal choice", detail: "The supplier changed the liability clause; review before sending.",
        recommendation: "Review the supplier's revised terms first.",
        options: ["Send", "Don't send"],
        evidenceRefs: ["domain-run:validated-brief"],
        shape: "words", artefacts: [], urgency: "whenever",
      }, store);
    } finally { store.close(); }
    const messages = readCosObjectiveChat("window:12345678");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.text).toContain("Result: Needs a personal choice");
    expect(messages[0]?.text).toContain("Why: The supplier changed the liability clause");
    expect(messages[0]?.text).toContain("Team recommendation (not an approval): Review the supplier");
    expect(messages[0]?.text).toContain("Evidence records: 1");
    mutateObjective(objective.id, current => current && ({
      ...current, pendingReport: { ...current.pendingReport!, id: objective.id + ":another-report" },
      waitingOn: { ...current.waitingOn!, reportId: objective.id + ":another-report" },
    }));
    expect(readCosObjectiveChat("window:12345678")[0]?.text).not.toContain("Team recommendation");
    expect(readCosObjectiveChat("window:12345678")[0]?.text).not.toContain("supplier changed");
  });

  it("withdraws an unchanged-text decision immediately when a correction changes brief revision", () => {
    const obj = ask();
    mutateObjective(obj.id, current => current && ({
      ...current, briefRevision: 0,
      waitingOn: { ...current.waitingOn!, briefRevision: 0 },
    }));
    expect(readCosObjectiveChat("window:12345678")).toHaveLength(1);
    mutateObjective(obj.id, current => current && ({
      ...current, briefRevision: 1,
      // Simulate the crash seam: old approval has not yet been cleaned up.
    }));
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
    mutateObjective(obj.id, current => current && ({
      ...current, waitingOn: { ...current.waitingOn!, briefRevision: 1, reportId: obj.id + ":new-revision" },
      pendingReport: { ...current.pendingReport!, id: obj.id + ":new-revision" },
    }));
    expect(readCosObjectiveChat("window:12345678")).toHaveLength(1);
  });

  it("does not leak project A work into project B or a different conversation", () => {
    ask("window:12345678", "Project A");
    expect(readCosObjectiveChat("window:12345678", undefined, "Project B")).toEqual([]);
    expect(readCosObjectiveChat("window:12345678", undefined, "Project A")).toHaveLength(1);
    expect(readCosObjectiveChat("window:87654321", undefined, "Project A")).toEqual([]);
  });

  it("fails closed when project-private work has a checkout root but no display name", () => {
    const objective = ask();
    mutateObjective(objective.id, current => current && ({
      ...current, project: { root: "/private/client-a" }, general: undefined,
    }));
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
    expect(readCosObjectiveChat("window:12345678", undefined, "Project B")).toEqual([]);
    expect(readCosObjectiveChat("window:12345678", undefined, "client-a")).toEqual([]);
    expect(readCosObjectiveChat("window:12345678", undefined, "/private/client-a")).toHaveLength(1);
  });

  it("shows a final truthful outcome only when it is source-committed, and never duplicates #431 answer turns", () => {
    const objective = ask();
    const reportId = objective.id + ":complete";
    mutateObjective(objective.id, current => current && ({
      ...current, status: "done", pendingReport: undefined, waitingOn: undefined,
      reportIds: [...current.reportIds, reportId],
      finalOutcome: {
        state: "short", reportId, briefRevision: 0, at: new Date().toISOString(), evidenceRefs: [],
      },
      told: [{ id: "report:" + reportId, at: new Date().toISOString(), kind: "done", line: "Found a partial result." }],
    }));
    expect(readCosObjectiveChat("window:12345678")).toMatchObject([{
      id: "cos:outcome:" + objective.id, text: "Found a partial result.",
    }]);
    mutateObjective(objective.id, current => current && ({ ...current, answerTurn: true }));
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
  });

  it("holds a landing's card for Flyd's own turn, then shows what it said, as the one message", async () => {
    const objective = ask();
    const reportId = objective.id + ":complete";
    const at = new Date().toISOString();
    const done = mutateObjective(objective.id, current => current && ({
      ...current, status: "done", pendingReport: undefined, waitingOn: undefined,
      reportIds: [...current.reportIds, reportId],
      finalOutcome: { state: "verified", reportId, briefRevision: 0, at, evidenceRefs: [] },
      told: [{ id: "report:" + reportId, at, kind: "done", line: "Found a result.", text: "Full result." }],
    }))!;
    const { holdForLanding, landingTurn } = await import("../../command/cos/landing-turn.js");
    holdForLanding(done, { id: reportId, objectiveId: objective.id, kind: "done", outcome: "Found a result.", detail: "", evidenceRefs: [], shape: "words", artefacts: [], urgency: "today" }, new Date());
    // Nothing of the landing shows before Flyd's turn has spoken for it.
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
    const told: string[] = [];
    await landingTurn({ run: async () => "That's done and checked. Nothing for you to do.", tell: async (record, line) => { told.push(line ?? record.report.outcome); },
      read: () => done, authorized: () => true });
    expect(told).toEqual(["That's done and checked. Nothing for you to do."]);
    const shown = readCosObjectiveChat("window:12345678");
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ id: "cos:outcome:" + objective.id, text: "That's done and checked. Nothing for you to do." });
  });

  it("withdraws one-tap decisions and report recommendations immediately on chat erasure, before any sweep", () => {
    const objective = ask();
    // Change from an unsupported external send into a bounded internal wait.
    mutateObjective(objective.id, current => current && ({
      ...current, waitingOn: { ...current.waitingOn!,
        kind: "accept", question: "Take the reviewed result as-is?",
        options: ["Take it as it is", "Try another way"],
        briefRevision: current.briefRevision ?? 0 },
      pendingReport: { ...current.pendingReport!, committedWait: true },
    }));
    const store = new IntelligenceEventStore();
    try {
      recordCosReport({
        id: objective.id + ":report1", objectiveId: objective.id,
        kind: "decision", outcome: "Take the work as-is?", detail: "",
        recommendation: "Accept because the request was bounded.",
        options: ["Take it as it is", "Try another way"],
        evidenceRefs: ["domain-run:reviewed"], shape: "words", artefacts: [],
        urgency: "whenever",
      }, store);
      expect(readCosObjectiveChat("window:12345678")[0]?.text).toContain("Team recommendation");
      store.eraseSource("chat.cognition");
    } finally { store.close(); }
    // An old Objective/report is still on disk. Source erasure alone must
    // retract its actionable projection, regardless of sweep progress.
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
  });

  it("does not show a durable Objective approval when its canonical source database is unavailable", () => {
    ask();
    expect(readCosObjectiveChat("window:12345678")).toHaveLength(1);
    rmSync(join(dir, "intelligence.sqlite"), { force: true });
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
  });

  it("withdraws the ask after a decision is taken, cancelled, or feature rollout is off", () => {
    const objective = ask();
    mutateObjective(objective.id, current => current && ({
      ...current, status: "working", waitingOn: undefined, pendingReport: undefined,
    }));
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
    mutateObjective(objective.id, current => current && ({
      ...current, status: "cancelled", intakeFailed: undefined,
    }));
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
    process.env.FLYD_COS_BRIDGE = "0";
    expect(readCosObjectiveChat("window:12345678")).toEqual([]);
  });
});

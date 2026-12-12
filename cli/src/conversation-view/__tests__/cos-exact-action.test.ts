import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SnapshotDiffer } from "../server.js";
import { openObjective, mutateObjective } from "../../command/cos/objectives.js";
import type { ConversationMessage } from "../types.js";

let home: string;
const prior = process.env.FLYD_COMMAND_DIR;
const priorDecisionLoop = process.env.FLYD_DECISION_LOOP;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-exact-action-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_DECISION_LOOP = "1";
});
afterEach(() => {
  if (prior === undefined) delete process.env.FLYD_COMMAND_DIR;
  else process.env.FLYD_COMMAND_DIR = prior;
  if (priorDecisionLoop === undefined) delete process.env.FLYD_DECISION_LOOP;
  else process.env.FLYD_DECISION_LOOP = priorDecisionLoop;
  rmSync(home, { recursive: true, force: true });
});

describe("canonical human-decision choice", () => {
  it("projects only static CoS recovery controls as source-fenced choices", () => {
    const original = openObjective({ words: "Recover the project", flydNotes: "",
      origin: { surface: "chat", sessionId: "conversation" },
    });
    const reportId = original.id + ":recover";
    mutateObjective(original.id, current => current && ({
      ...current, status: "needs_george", reportIds: [reportId],
      waitingOn: { reportId, kind: "accept", briefRevision: current.briefRevision ?? 0,
        question: "Should I try another way?", at: new Date().toISOString() },
    }));
    const message: ConversationMessage = { id: "cos:offer:" + original.id + ":" + reportId,
      role: "assistant", text: "A recovery choice is needed", aside: true };
    const first = new SnapshotDiffer().next({ messages: [message], working: false }).messages[0]?.choice;
    expect(first?.options).toEqual(["Take it as it is", "Try another way"]);
    expect(first?.decisionOffer?.offerKey).toBe(message.id);
    expect(first?.decisionOffer?.actions.map(x => x.label)).toEqual(first?.options);
    expect(first?.decisionOffer?.actions[0]?.id).toMatch(/^[a-f0-9]{24}$/);
    mutateObjective(original.id, current => current && ({
      ...current, waitingOn: { ...current.waitingOn!, kind: "question",
        question: "Should I send an external email?", options: ["Yes", "No"] },
    }));
    const next = new SnapshotDiffer().next({ messages: [message], working: false }).messages[0]?.choice;
    expect(next?.options).toEqual([]);
    expect(next?.decisionOffer).toBeUndefined();
  });

  it("routes via the exact current report but does not turn untyped send options into one-tap approvals", () => {
    const objective = openObjective({ words: "Prepare a supplier proposal",
      flydNotes: "", origin: { surface: "chat", sessionId: "conversation" },
    });
    const reportId = objective.id + ":approval";
    mutateObjective(objective.id, current => current && ({
      ...current, status: "needs_george", reportIds: [reportId],
      waitingOn: { reportId, kind: "run", question: "Send the proposal to supplier A?",
        options: ["Send", "Do not send"], at: new Date().toISOString(), sourceVersion: "current" },
    }));
    const message: ConversationMessage = { id: "cos:offer:" + objective.id + ":" + reportId,
      role: "assistant", text: "Supplier proposal is waiting for your decision.", aside: true };
    const shown = new SnapshotDiffer().next({ messages: [message], working: false });
    expect(shown.order).toContain(message.id);
    expect(shown.messages.find(m => m.id === message.id)?.choice).toMatchObject({
      objectiveId: objective.id, expectedReportId: reportId,
      question: "Send the proposal to supplier A?", options: [],
    });
    mutateObjective(objective.id, current => current && ({
      ...current, status: "working", waitingOn: undefined,
    }));
    const closed = new SnapshotDiffer().next({ messages: [message], working: false });
    expect(closed.messages.find(m => m.id === message.id)?.choice).toBeUndefined();
  });

  it("two same-worded decisions bind to separate report identities, not the displayed prose", () => {
    const ask = (suffix: string) => {
      const objective = openObjective({ words: "Send supplier proposal", flydNotes: "",
        origin: { surface: "chat", sessionId: "conversation" } });
      const reportId = objective.id + ":" + suffix;
      mutateObjective(objective.id, current => current && ({
        ...current, status: "needs_george", reportIds: [reportId],
        waitingOn: { reportId, kind: "question", question: "Approve sending?", at: new Date().toISOString() },
      }));
      return { objective, reportId };
    };
    const a = ask("approve-a"), b = ask("approve-b");
    const messages: ConversationMessage[] = [a,b].map(({ objective, reportId }) => ({
      id: "cos:offer:" + objective.id + ":" + reportId,
      role: "assistant", text: "Approve sending?", aside: true,
    }));
    const shown = new SnapshotDiffer().next({ messages, working: false });
    const choices = shown.messages.filter(x=>x.choice).map(x=>[x.choice?.objectiveId,x.choice?.expectedReportId]);
    expect(choices).toContainEqual([a.objective.id,a.reportId]);
    expect(choices).toContainEqual([b.objective.id,b.reportId]);
  });
  it("binds even a reused report ID to the exact accepted brief revision and withdraws stale choices", () => {
    const objective = openObjective({ words: "Check recipient", flydNotes: "",
      origin: { surface: "chat", sessionId: "conversation" },
    });
    const reportId = objective.id + ":approval";
    const message: ConversationMessage = {
      id: "cos:offer:" + objective.id + ":" + reportId,
      role: "assistant", text: "Approve delivery?", aside: true,
    };
    mutateObjective(objective.id, current => current && ({
      ...current, status: "needs_george", briefRevision: 1, reportIds: [reportId],
      waitingOn: { reportId, briefRevision: 1, kind: "question",
        question: "Approve delivery?", at: new Date().toISOString() },
    }));
    const shown = new SnapshotDiffer().next({ messages: [message], working: false });
    expect(shown.messages.find(m => m.id === message.id)?.choice).toMatchObject({
      expectedReportId: reportId, expectedBriefRevision: 1,
    });
    mutateObjective(objective.id, current => current && ({
      ...current, briefRevision: 2,
    }));
    const stale = new SnapshotDiffer().next({ messages: [message], working: false });
    expect(stale.messages.find(m => m.id === message.id)?.choice).toBeUndefined();
    mutateObjective(objective.id, current => current && ({
      ...current, waitingOn: { ...current.waitingOn!, briefRevision: 2 },
    }));
    const revised = new SnapshotDiffer().next({ messages: [message], working: false });
    expect(revised.messages.find(m => m.id === message.id)?.choice).toMatchObject({
      expectedReportId: reportId, expectedBriefRevision: 2,
    });
  });

});

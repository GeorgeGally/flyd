import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adoptFollowupRun, followupObjectiveId, listObjectives, mutateObjective, openObjective, openStandingResponsibilityObjective } from "../../command/cos/objectives.js";
import { acceptCheckpoint, runDueEntourageCheckpoints } from "../../command/entourage/checkpoints.js";
import { acceptResponsibility, linkResponsibilityObjective } from "../../command/entourage/responsibilities.js";
import type { Objective } from "../../command/cos/types.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runAssistantTool } from "../../runtime/assistant-tools.js";
import { authorizedWork } from "../cos-jobs.js";
import { switchboard } from "../switchboard.js";

// Intent: the architecture review's "one piece of work shows as two Switchboard rows" (finding 3). A check-in, a
// follow-up and a check George writes on finished work are recorded by the real code paths below, and the Switchboard
// must show each with its work as one row.

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-board-children-"));
  vi.stubEnv("FLYD_DIR", join(home, "flyd"));
  vi.stubEnv("FLYD_COMMAND_DIR", join(home, "command"));
  vi.stubEnv("FLYD_COS", "1");
  new IntelligenceEventStore().close();
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const BRIEF = { team: "coding" as const, outcome: "Ship the News weather fix", doneWhen: [], decisions: { comesBack: [], settledByPolicy: [] } };

/** Finished, checked work: the state a check or follow-up is written on. */
function finish(id: string): void {
  mutateObjective(id, (current) => current && ({ ...current, status: "done", brief: BRIEF, runs: ["domain-first"] }));
}

const board = (objectives: Objective[] = listObjectives()) => switchboard(objectives, [], Date.now() + 120_000, [], () => false).requests;

describe("a piece of work and its checks on the Switchboard", () => {
  it("shows a follow-up the team started with the work it follows as one row", () => {
    const parent = openObjective({ words: "Ship the News weather fix", flydNotes: "", origin: { surface: "chat" } });
    finish(parent.id);
    adoptFollowupRun({
      objectiveId: followupObjectiveId("board-reply-1"), parentObjectiveId: parent.id, parentRunId: "domain-first",
      runId: "domain-second", words: "Make the icons bigger", brief: BRIEF,
    });
    const rows = board();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ objectiveId: parent.id, label: "Ship the News weather fix", end: "out", checks: 1 });
    expect(rows[0]!.facts).toContain("1 check");
  });

  it("shows a dated check-in on standing work with that work as one row", () => {
    const remit = acceptResponsibility({ leadId: "mentor", subjectKind: "area", subject: "Art & Tech",
      userWords: "Look after Art & Tech's website.", sessionId: "s1", turnId: "t1" });
    const first = openStandingResponsibilityObjective({ acceptanceId: remit.acceptanceId!, responsibilityId: remit.id, lead: "mentor",
      words: remit.desiredOutcome, flydNotes: "", origin: { surface: "chat", sessionId: "s1", turnId: "t1" } });
    linkResponsibilityObjective(remit.id, first.id);
    finish(first.id);
    const now = new Date();
    const due = new Date(now.getTime() + 60_000);
    const checkpoint = acceptCheckpoint({ responsibilityId: remit.id, userWords: "Review Art & Tech next week and check what's changed.",
      scheduledAt: due.toISOString() }, now);
    expect(runDueEntourageCheckpoints(new Date(due.getTime() + 1_000))).toMatchObject({ launched: 1 });
    expect(listObjectives().find((item) => item.id === checkpoint.objectiveId)?.contextRefs[0]).toBe("objective:" + first.id);

    const rows = board();
    expect(rows.map((row) => row.objectiveId)).toEqual([first.id]);
    expect(rows[0]!.checks).toBe(1);
  });

  it("shows a check George writes on finished work with that work as one row", async () => {
    const parent = openObjective({ words: "Ship the News weather fix", flydNotes: "", origin: { surface: "chat" } });
    finish(parent.id);
    await runAssistantTool("hand_off", {}, { userMessage: "Did the weather fix ship?", sessionId: "window:abcdefgh", turnId: "ask:9", targetTaskId: parent.id });
    const check = listObjectives().find((item) => item.id !== parent.id)!;
    expect(check.contextRefs[0]).toBe("objective:" + parent.id);
    expect(board().map((row) => row.objectiveId)).toEqual([parent.id]);
  });

  it("raises the work's row to waiting on George when its check asks him something", () => {
    const parent = openObjective({ words: "Ship the News weather fix", flydNotes: "", origin: { surface: "chat" } });
    finish(parent.id);
    const check = adoptFollowupRun({
      objectiveId: followupObjectiveId("board-reply-2"), parentObjectiveId: parent.id, parentRunId: "domain-first",
      runId: "domain-second", words: "Make the icons bigger", brief: BRIEF,
    });
    mutateObjective(check.id, (current) => current && ({ ...current, status: "needs_george",
      waitingOn: { reportId: "report-7", kind: "question", question: "Bigger by how much?", options: ["Twice", "Half again"], at: new Date().toISOString() } }));
    const [row, ...rest] = board();
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({ objectiveId: parent.id, end: "you", node: { state: "blocked", objectiveId: check.id,
      decision: { question: "Bigger by how much?", options: ["Twice", "Half again"], reportId: "report-7" } } });
    expect(row!.facts).toContain("waiting on you");
  });

  it("leaves no trace of an erased check on the work's row", () => {
    const parent = openObjective({ words: "Ship the News weather fix", flydNotes: "", origin: { surface: "agenda" } });
    finish(parent.id);
    adoptFollowupRun({
      objectiveId: followupObjectiveId("board-reply-3"), parentObjectiveId: parent.id, parentRunId: "domain-first",
      runId: "domain-second", words: "Paint the zebra icons", brief: BRIEF,
    }, undefined, new Date(Date.now() - 1_000));
    const store = new IntelligenceEventStore();
    try {
      store.eraseSource("chat.cognition");
      const shown = authorizedWork([], listObjectives(), store).objectives;
      const rows = board(shown);
      expect(rows.map((row) => row.objectiveId)).toEqual([parent.id]);
      const alone = board(shown.filter((item) => item.id === parent.id))[0]!;
      expect(rows[0]).toMatchObject({ end: alone.end, facts: alone.facts, checks: 0 });
      expect(JSON.stringify(rows)).not.toMatch(/zebra/i);
    } finally { store.close(); }
  });
});

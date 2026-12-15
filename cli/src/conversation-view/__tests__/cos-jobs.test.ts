import { describe, expect, it } from "vitest";
import type { Objective, CosReport } from "../../command/cos/types.js";
import type { DomainRun } from "../../command/types.js";
import { jobsFrom } from "../jobs.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authorizedCosJobRuns, cosDecisionRun, cosJobRuns, cosRequestIds, readCosOwners } from "../cos-jobs.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";

const at = "2026-11-01T00:00:00Z";
const now = Date.parse("2026-11-27T00:00:00Z");
const objective: Objective = {
  id: "obj-one", revision: 1, createdAt: at, updatedAt: at, origin: { surface: "chat" }, words: "Build the page", flydNotes: "", contextRefs: [],
  status: "needs_george", runs: ["run-one"], reportIds: ["report-one"],
  waitingOn: { reportId: "report-one", kind: "run", question: "Which colour?", options: ["Blue", "Green"], at },
};
const report: CosReport = { id: "report-one", objectiveId: "obj-one", kind: "decision", outcome: "A colour needs your choice", detail: "Blue or green.", options: ["Blue", "Green"], evidenceRefs: ["domain-run:run-one"], shape: "words", artefacts: [], urgency: "whenever" };
const run: DomainRun = {
  id: "run-one", owner: "FirstMate", status: "needs_decision", createdAt: at, updatedAt: at,
  request: { id: "run-one", domain: "coding", originalMessage: "Build the page", intendedOutcome: "Raw internal brief", doneWhen: [], createdAt: at, objectiveId: "obj-one" },
  transport: { kind: "firstmate", requestId: "run-one" },
};

describe("chief-of-staff jobs", () => {
  it("projects the reviewed question once, preserving its identity, options and old unanswered decisions", () => {
    const projected = cosJobRuns([run], [objective], [report], now);
    expect(projected).toHaveLength(1);
    expect(projected[0]).toMatchObject({ id: "obj-one", question: "Which colour?", options: ["Blue", "Green"], persistentDecision: true, expectedReportId: "report-one" });
    const board = jobsFrom({ runs: projected, now });
    expect(board.jobs).toHaveLength(1);
    expect(board.jobs[0]).toMatchObject({ group: "needs", domainRun: "obj-one", ask: "Which colour?", choices: ["Blue", "Green"], expectedReportId: "report-one" });
  });

  it("carries versioned approval identity to the legacy job card and hides stale revisions", () => {
    const current: Objective = { ...objective, briefRevision: 2,
      waitingOn: { ...objective.waitingOn!, briefRevision: 2 } };
    const source = cosJobRuns([run], [current], [report], now);
    expect(source[0]).toMatchObject({
      id: "obj-one", expectedReportId: "report-one", expectedBriefRevision: 2,
    });
    const board = jobsFrom({ runs: source, now });
    expect(board.jobs[0]).toMatchObject({
      group: "needs", expectedReportId: "report-one", expectedBriefRevision: 2,
    });
    const revised: Objective = { ...current, briefRevision: 3 };
    const after = cosJobRuns([run], [revised], [report], now);
    expect(after[0]?.status).not.toBe("needs_decision");
    expect(after[0]?.expectedReportId).toBeUndefined();
    expect(after[0]?.expectedBriefRevision).toBeUndefined();
  });

  it("never reprojects an erased Objective or its old domain messages on the legacy Jobs board", () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-erased-job-board-"));
    const store = new IntelligenceEventStore({ path: join(dir, "intelligence.sqlite") });
    try {
      const unrelated: DomainRun = { ...run, id: "legacy-standalone",
        request: { ...run.request, id: "legacy-standalone", objectiveId: undefined, source: "self-improvement",
          originalMessage: "Independent public run", intendedOutcome: "Independent public run" } };
      const before = authorizedCosJobRuns([run, unrelated], [objective], [report], store, now);
      expect(before.map(item => item.id).sort()).toEqual(["legacy-standalone", "obj-one"]);
      store.eraseSource("chat.cognition");
      const erased = authorizedCosJobRuns([run, unrelated], [objective], [report], store, now);
      expect(erased.map(item => item.id)).toEqual(["legacy-standalone"]);
      expect(JSON.stringify(erased)).not.toContain("Build the page");
      expect(JSON.stringify(erased)).not.toContain("Which colour?");
      // Even if source cleanup already removed the Objective JSON, an
      // orphaned child run cannot resurrect its original sensitive message.
      expect(authorizedCosJobRuns([run], [], [], store, now)).toEqual([]);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps legacy records and withholds unreviewed team reports", () => {
    const other = { ...run, id: "legacy", request: { ...run.request, id: "legacy", objectiveId: undefined } };
    expect(cosJobRuns([run, other], [objective], [], now).map((item) => item.id)).toEqual(["legacy", "obj-one"]);
    expect(cosJobRuns([run, other], [objective], [], now).find((item) => item.id === "obj-one")).toMatchObject({ status: "incomplete", outcome: "Build the page" });
    expect(cosJobRuns([run, other], [objective], [{ ...report, objectiveId: "obj-other" }], now).map((item) => item.id)).toEqual(["legacy", "obj-one"]);
    expect(cosRequestIds([run, other], [objective])).toEqual(new Set(["run-one"]));
    expect(cosJobRuns([run], [], [], now)[0]).toMatchObject({ id: "obj-one", status: "incomplete", outcome: "Build the page" });
  });

  it("groups several active team runs under their one objective", () => {
    const other = { ...run, id: "run-two", request: { ...run.request, id: "run-two", intendedOutcome: "Unreviewed team update" } };
    const active = { ...objective, status: "working" as const, waitingOn: undefined, runs: ["run-one", "run-two"], updatedAt: new Date(now).toISOString() };
    const projected = cosJobRuns([run, other], [active], [], now);
    expect(projected).toHaveLength(1);
    expect(projected[0]).toMatchObject({ id: "obj-one", outcome: "Build the page", status: "working" });
    expect(cosJobRuns([run, other], [active], [], now, false)[0]).toMatchObject({ id: "obj-one", status: "incomplete" });
  });

  it("recognizes a durable dispatch while the domain receipt is not yet written", () => {
    const dispatching = { ...objective, status: "working" as const, waitingOn: undefined, runs: [], plan: [
      { key: "r1", team: "coding" as const, outcome: "Build the page", doneWhen: ["done"], state: "dispatching" as const, attempt: 1, validFor: 0 },
    ] };
    expect(cosRequestIds([], [dispatching])).toEqual(new Set(["obj-one-r1"]));
  });

  it("targets only the run named by the objective's own reviewed report", () => {
    const multi = { ...objective, runs: ["run-one", "run-two"] };
    expect(cosDecisionRun(multi, [report])).toBe("run-one");
    expect(cosDecisionRun(multi, [{ ...report, evidenceRefs: ["domain-run:run-one", "domain-run:run-two"] }])).toBeUndefined();
    expect(cosDecisionRun(multi, [{ ...report, objectiveId: "obj-other" }])).toBeUndefined();
  });

  it("keeps identical questions on different objectives independently answerable", () => {
    const other = { ...objective, id: "obj-two", reportIds: ["report-two"], waitingOn: { ...objective.waitingOn!, reportId: "report-two" } };
    const otherReport = { ...report, id: "report-two", objectiveId: "obj-two" };
    const board = jobsFrom({ runs: cosJobRuns([run], [objective, other], [report, otherReport], now), now });
    expect(board.jobs.map((job) => job.domainRun).sort()).toEqual(["obj-one", "obj-two"]);
  });

  it("does not surface a snoozed decision as an answer needed now", () => {
    const snoozed = { ...objective, snooze: { until: "2026-11-28T00:00:00Z", at } };
    const board = jobsFrom({ runs: cosJobRuns([run], [snoozed], [report], now), now });
    expect(board.jobs.every((job) => job.group !== "needs")).toBe(true);
  });

  it("keeps a reviewed completion visible even when no project was named", () => {
    const done: Objective = { ...objective, status: "done", waitingOn: undefined, updatedAt: new Date(now).toISOString(),
      finalOutcome: { state: "verified", reportId: "report-one", briefRevision: 0, at: new Date(now).toISOString(), evidenceRefs: ["domain-run:run-one"] } };
    const finished = { ...report, kind: "done" as const, outcome: "The page is ready", detail: "Completed the page." };
    const board = jobsFrom({ runs: cosJobRuns([run], [done], [finished], now), now });
    expect(board.jobs[0]).toMatchObject({ group: "done", next: "The page is ready" });
    // Finished work that was not fully checked is finished too; its report says what was not checked.
    const delivered: Objective = { ...done, finalOutcome: { ...done.finalOutcome!, state: "delivered" } };
    expect(cosJobRuns([run], [delivered], [finished], now)[0]?.status).toBe("completed");
    const withoutProof = { ...done, finalOutcome: undefined };
    expect(cosJobRuns([run], [withoutProof], [finished], now)[0]?.status).toBe("incomplete");
  });

  it("never shows a running card that cannot say what is under way", () => {
    const working = { ...objective, status: "working" as const, waitingOn: undefined, reportIds: [], runs: ["run-one"], updatedAt: new Date(now).toISOString() };
    // His words about Flyd itself carry words no card may show, and the item names no project: there is nothing to show.
    const asked = { ...working, words: "why are u sending old messages to firstmate?" };
    expect(jobsFrom({ runs: cosJobRuns([run], [asked], [], now), now, cardWords: new Map() }).jobs).toEqual([]);
    // With words a card can show, it says them instead of that work is merely under way.
    const plain = { ...working, words: "redo the pricing page" };
    expect(jobsFrom({ runs: cosJobRuns([run], [plain], [], now), now, cardWords: new Map() }).jobs[0]).toMatchObject({ group: "moving", title: "Redo the pricing page", next: "I'm working on this now." });
  });
});

describe("readCosOwners", () => {
  it("binds Firstmate's own task to objective work, and reports ownership unavailable when the backlog cannot be read", () => {
    const runs = join(process.env.FLYD_COMMAND_DIR!, "runs");
    mkdirSync(runs, { recursive: true });
    writeFileSync(join(runs, "domain-backlog-owned.json"), JSON.stringify({ id: "domain-backlog-owned", createdAt: at, request: { objectiveId: "obj-backlog" }, transport: { kind: "firstmate", requestId: "obj-backlog-r1", externalId: "1792372415-backlg" } }));
    const home = mkdtempSync(join(tmpdir(), "flyd-cos-owners-"));
    expect(readCosOwners(home)?.has("gallery-header")).toBe(false);
    mkdirSync(join(home, "data"));
    writeFileSync(join(home, "data", "backlog.md"), "- [ ] gallery-header - Fix the gallery header\n  From Flyd inbox request 1792372415-backlg\n");
    expect(readCosOwners(home)?.get("gallery-header")).toBe("domain-backlog-owned");
    const unreadable = mkdtempSync(join(tmpdir(), "flyd-cos-owners-"));
    mkdirSync(join(unreadable, "data", "backlog.md"), { recursive: true });
    expect(readCosOwners(unreadable)).toBeNull();
  });
});

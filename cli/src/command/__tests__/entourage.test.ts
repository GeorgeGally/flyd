import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, it, expect } from "vitest";
import { LEADS } from "../entourage/leads.js";
import { leadForWork } from "../cos/routing.js";
import {
  acceptResponsibility, listResponsibilities, readResponsibility, purgeChatErasedResponsibilities, purgeChatErasedObjectives, updateResponsibilityState,
  linkResponsibilityObjective, recordLeaderDecision, responsibilityStatus,
} from "../entourage/responsibilities.js";
import {
  decisionHandoverKey, claimDecisionHandover, acknowledgeHandover, pendingDecisionHandovers,
  settleHandover,
} from "../entourage/decisions.js";
import { openObjective, openStandingResponsibilityObjective, listObjectives, mutateObjective, readObjective } from "../cos/objectives.js";
import { outcomeOf } from "../cos/outcome.js";
import { runAssistantTool } from "../../runtime/assistant-tools.js";
import { createDomainRun, updateDomainRun, readDomainRun } from "../store.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { cosTick, recordCosReport } from "../cos/tick.js";
import { intakePrompt } from "../cos/intake.js";
import { recordEntourageChat, readEntourageChat, purgeChatErasedEntourageMessages } from "../../conversation-view/entourage-chat.js";
import { readCosReports } from "../../conversation-view/cos-jobs.js";
import { acceptCheckpoint, runDueEntourageCheckpoints } from "../entourage/checkpoints.js";
import type { Dispatch } from "../cos/dispatch.js";
import { tellWork, decisionSourceVersion } from "../cos/steer.js";
import type { sendRunMessage } from "../messages.js";
import type { DomainRun } from "../types.js";

const priorFlydDir = process.env.FLYD_DIR;
let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-entourage-"));
  process.env.FLYD_DIR = join(home, "flyd");
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_COS = "1";
  new IntelligenceEventStore().close(); // Source-backed chat must have an authority to validate.
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_COS;
  if (priorFlydDir === undefined) delete process.env.FLYD_DIR;
  else process.env.FLYD_DIR = priorFlydDir;
  rmSync(home, { recursive: true, force: true });
});

const owner = () => acceptResponsibility({
  leadId: "mentor", subjectKind: "area", subject: "Art & Tech",
  userWords: "Look after Art & Tech's positioning and website.",
  sessionId: "s1", turnId: "t1",
});

describe("standing entourage", () => {
  it("restarts initial handoff without duplicate objectives, but opens new work for a newly accepted remit", () => {
    const first = owner();
    const initial = () => openStandingResponsibilityObjective({
      acceptanceId: first.acceptanceId!, responsibilityId: first.id, lead: "mentor",
      words: first.desiredOutcome, flydNotes: "Original user mandate.",
      origin: { surface: "chat", sessionId: "window:12345678", turnId: "t1" },
    });
    const created = initial();
    expect(initial().id).toBe(created.id);
    expect(listObjectives()).toHaveLength(1);
    // Simulate a crash BEFORE linkResponsibilityObjective: replay must find
    // the existing objective instead of creating another worker.
    expect(readResponsibility(first.id)?.objectiveIds).toEqual([]);
    linkResponsibilityObjective(first.id, created.id);
    const revised = acceptResponsibility({
      leadId: "mentor", subjectKind: "area", subject: "Art & Tech",
      userWords: "Look after Art & Tech's positioning and sales website.",
      sessionId: "window:12345678", turnId: "t2",
    });
    expect(revised.acceptanceId).not.toBe(first.acceptanceId);
    const fresh = openStandingResponsibilityObjective({
      acceptanceId: revised.acceptanceId!, responsibilityId: revised.id, lead: "mentor",
      words: revised.desiredOutcome, flydNotes: "Revised user mandate.",
      origin: { surface: "chat", sessionId: "window:12345678", turnId: "t2" },
    });
    expect(fresh.id).not.toBe(created.id);
    expect(listObjectives()).toHaveLength(2);
  });

  it("a revised accepted remit cannot dispatch its superseded initial objective", async () => {
    const first = owner();
    const original = openStandingResponsibilityObjective({
      words: first.desiredOutcome, flydNotes: "", origin: { surface: "chat" },
      lead: first.leadId, responsibilityId: first.id, acceptanceId: first.acceptanceId!,
    });
    const revised = acceptResponsibility({
      leadId: "mentor", subjectKind: "area", subject: "Art & Tech",
      userWords: "Look after Art & Tech's revised positioning and updated website.",
    });
    expect(revised.acceptanceId).not.toBe(first.acceptanceId);
    const store = new IntelligenceEventStore({ path: join(home, "reassigned.sqlite") });
    let dispatched = 0;
    try {
      await cosTick({ store, dispatch: async () => { dispatched++; return { ref: "wrong" }; } });
      expect(dispatched).toBe(0);
      expect(readObjective(original.id)?.status).toBe("intake");
    } finally { store.close(); }
  });

  it("keeps five professional leaders but no extra executor domains", () => {
    expect(Object.keys(LEADS)).toHaveLength(5);
    expect(LEADS.mentor.domains).toEqual(["knowledge", "creative", "coding", "life"]);
    expect(leadForWork("Build our business positioning and a website", { team: "knowledge" }).lead).toBe("mentor");
    expect(leadForWork("Design the visual identity", { team: "creative" }).lead).toBe("creative-director");
    expect(leadForWork("Fix the node renderer", { team: "coding" }).lead).toBe("firstmate");
    expect(leadForWork("Explain why Flyd routed this to research and fix the routing", {
      team: "knowledge",
      runs: [
        { key: "r1", team: "coding", outcome: "Inspect Flyd routing", doneWhen: ["cause found"], after: [] },
        { key: "r2", team: "knowledge", outcome: "Report the findings", doneWhen: ["evidence cited"], after: ["r1"] },
      ],
    }).lead).toBe("firstmate");
    expect(leadForWork("Redesign the landing page", {
      team: "creative",
      runs: [
        { key: "r1", team: "creative", outcome: "Explore directions", doneWhen: ["picked"], after: [] },
        { key: "r2", team: "coding", outcome: "Build the picked version", doneWhen: ["built"], after: ["r1"] },
      ],
    }).lead).toBe("creative-director");
  });

  it("treats polite explicit delegation as an assignment, but not a hypothetical", () => {
    expect(acceptResponsibility({
      leadId: "firstmate", subjectKind: "area", subject: "Grafix",
      userWords: "Can you look after Grafix?",
    }).state).toBe("active");
    expect(() => acceptResponsibility({
      leadId: "firstmate", subjectKind: "area", subject: "Grafix",
      userWords: "What if you look after Grafix?",
    })).toThrow(/explicitly assign/);
  });

  it("requires original user wording for standing ownership", () => {
    expect(() => acceptResponsibility({
      leadId: "firstmate", subjectKind: "area", subject: "Grafix", userWords: "What is Grafix?",
    })).toThrow(/explicitly assign/);
    expect(() => acceptResponsibility({ leadId: "firstmate", subjectKind: "area", subject: "Grafix",
      userWords: "I don\x27t want you to look after Grafix." })).toThrow(/explicitly assign/);
    expect(() => acceptResponsibility({ leadId: "firstmate", subjectKind: "area", subject: "Grafix",
      userWords: "What if you look after Grafix?" })).toThrow(/explicitly assign/);
    expect(listResponsibilities()).toEqual([]);
  });

  it("persists one accountable remit across restart and distinct objectives", () => {
    const first = owner();
    const again = owner();
    expect(again.id).toBe(first.id);
    expect(listResponsibilities()).toHaveLength(1);
    const a = openObjective({
      words: "Look after Art & Tech's positioning and website.", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: first.id, lead: "mentor",
    });
    const b = openObjective({
      words: "Continue the Art & Tech website", flydNotes: "", origin: { surface: "chat" },
      responsibilityId: first.id, lead: "mentor",
    });
    linkResponsibilityObjective(first.id, a.id);
    linkResponsibilityObjective(first.id, b.id);
    recordLeaderDecision(first.id, a.id, "Reject generic positioning; prove who buys it.");
    const persisted = readResponsibility(first.id)!;
    expect(persisted.objectiveIds).toEqual([a.id, b.id]);
    expect(persisted.decisions).toHaveLength(1);
    expect(responsibilityStatus(persisted)).toContain("Reject generic positioning");
    expect(readObjective(a.id)?.lead).toBe("mentor");
    expect(updateResponsibilityState(first.id, "paused")?.state).toBe("paused");
    expect(updateResponsibilityState(first.id, "revoked")?.state).toBe("revoked");
  });

  it("hands the same leader's verified history and decisions into later CoS objectives", () => {
    const remit = owner();
    const previous = openObjective({
      words: remit.desiredOutcome, flydNotes: "", origin: { surface: "chat" },
      lead: "mentor", responsibilityId: remit.id,
    });
    linkResponsibilityObjective(remit.id, previous.id);
    mutateObjective(previous.id, (o) => o && ({
      ...o, status: "done", reportIds: ["first:done"],
      finalOutcome: { state: "verified", reportId: "first:done", briefRevision: 0, at: o.updatedAt, evidenceRefs: ["domain-run:one"] },
    }));
    recordLeaderDecision(remit.id, previous.id, "Use a direct invention-studio proposition, not agency production.", { reportId: "first:done" });
    const next = openObjective({
      words: "Continue the Art & Tech site after the positioning review",
      flydNotes: "", origin: { surface: "chat" },
      lead: "mentor", responsibilityId: remit.id,
    });
    linkResponsibilityObjective(remit.id, next.id);
    const prompt = intakePrompt(readObjective(next.id)!);
    expect(prompt).toContain("verified complete");
    expect(prompt).toContain("Use a direct invention-studio proposition, not agency production.");
    expect(prompt).toContain("Accountable lead: Mentor");
  });

  it("accepts the user's own assignment in chat and opens exactly one ordinary CoS objective", async () => {
    const said = "Look after Art & Tech's positioning and website.";
    const args = { action: "assign", lead: "mentor", subject_kind: "area", subject: "Art & Tech" };
    const response = await runAssistantTool("responsibility", args, { userMessage: said, sessionId: "s1", turnId: "t1" });
    expect(response).toContain("Mentor now owns Art & Tech");
    const saved = listResponsibilities();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.objectiveIds).toHaveLength(1);
    expect(readObjective(saved[0]!.objectiveIds[0]!)?.words).toBe(said);
    expect(readObjective(saved[0]!.objectiveIds[0]!)?.standingAcceptanceId).toBe(saved[0]!.acceptanceId);
    await runAssistantTool("responsibility", args, { userMessage: said, sessionId: "s1", turnId: "t1" });
    expect(listResponsibilities()[0]!.objectiveIds).toHaveLength(1);
    const list = await runAssistantTool("responsibility", { action: "list" }, { userMessage: "what are you looking after?" });
    expect(list).toContain("Mentor — Art & Tech");
    const backstage = await runAssistantTool("responsibility", { action: "list" }, { background: true });
    expect(backstage).toContain("Only George");
    const paused = await runAssistantTool("responsibility", { action: "pause", subject: "Art & Tech" }, { userMessage: "Pause Art & Tech" });
    expect(paused).toContain("paused");
  });
});

describe("acceptance fencing for inherited work", () => {
  it("versions normal hand_off work and blocks a revoked mandate from resuming after reassignment", async () => {
    const first = owner();
    const reply = await runAssistantTool("hand_off", { words: "Review Art & Tech positioning", notes: "" },
      { userMessage: "Review Art & Tech positioning" });
    expect(reply).toContain("Work recorded");
    const old = listObjectives().find(item => item.responsibilityId === first.id)!;
    expect(old.standingAcceptanceId).toBe(first.acceptanceId);
    const revised = acceptResponsibility({ leadId: "mentor", subjectKind: "area",
      subject: "Art & Tech", userWords: "Look after Art & Tech's new business direction." });
    expect(revised.acceptanceId).not.toBe(first.acceptanceId);
    const store = new IntelligenceEventStore({ path: join(home, "version-fence.sqlite") });
    let dispatched = 0;
    try {
      await cosTick({ store, dispatch: async () => { dispatched++; return { ref: "stale" }; },
        complete: async () => JSON.stringify({ team: "knowledge", outcome: "Review positioning",
          done_when: ["Grounded findings"], decisions: { comes_back: [], settled_by_policy: [] } }) });
      expect(dispatched).toBe(0);
      expect(readObjective(old.id)?.status).toBe("intake");
      mutateObjective(old.id, current => current && ({ ...current, status: "needs_george",
        waitingOn: { kind: "question", question: "Which visual direction?", reportId: "stale-visual",
          at: new Date().toISOString() } }));
      expect(pendingDecisionHandovers()).toEqual([]);
      expect((await tellWork({ kind: "decision", objectiveId: old.id,
        expectedReportId: "stale-visual", message: "Yes" })).delivered).toBe(false);
      await runAssistantTool("hand_off", { words: "Review Art & Tech's new business direction", notes: "" },
        { userMessage: "Review Art & Tech's new business direction" });
      const latest = listObjectives().find(item => item.id !== old.id && item.responsibilityId === revised.id);
      expect(latest?.standingAcceptanceId).toBe(revised.acceptanceId);
    } finally { store.close(); }
  });
});

describe("entourage rollback", () => {
  it("disables new standing remits and checkpoint objectives without disabling ordinary CoS", () => {
    process.env.FLYD_ENTOURAGE = "0";
    try {
      expect(() => owner()).toThrow(/Entourage is disabled/);
      expect(runDueEntourageCheckpoints(new Date())).toEqual({ launched: 0, existing: 0, due: 0 });
      const ordinary = openObjective({ words: "Fix this ordinary task", flydNotes: "",
        origin: { surface: "chat" } });
      expect(readObjective(ordinary.id)?.status).toBe("intake");
    } finally { delete process.env.FLYD_ENTOURAGE; }
  });
  it("does not dispatch a previously queued autonomous check when the feature is disabled", async () => {
    const remit = owner();
    const acceptedAt = new Date();
    const dueAt = new Date(acceptedAt.getTime() + 86_400_000);
    const checkpoint = acceptCheckpoint({ responsibilityId: remit.id,
      userWords: "Review Art & Tech next week", scheduledAt: dueAt.toISOString() }, acceptedAt);
    runDueEntourageCheckpoints(new Date(dueAt.getTime() + 1_000));
    expect(readObjective(checkpoint.objectiveId)?.status).toBe("intake");
    process.env.FLYD_ENTOURAGE = "0";
    const store = new IntelligenceEventStore({ path: join(home, "rollback-queued.sqlite") });
    let dispatched = 0;
    try {
      await cosTick({ store, dispatch: async () => { dispatched++; return { ref: "should-not-start" }; } });
      expect(dispatched).toBe(0);
      expect(readObjective(checkpoint.objectiveId)?.status).toBe("intake");
    } finally { store.close(); delete process.env.FLYD_ENTOURAGE; }
  });
});

describe("terminal acceptance truth", () => {
  it("never equates administrative closure with verification", () => {
    const objective = openObjective({ words: "A", flydNotes: "", origin: { surface: "chat" } });
    mutateObjective(objective.id, (o) => o && { ...o, status: "done" });
    expect(outcomeOf(readObjective(objective.id)!)).toBe("unknown");
    mutateObjective(objective.id, (o) => o && { ...o, reportIds: ["done:a"],
      finalOutcome: { state: "verified", reportId: "done:a", briefRevision: 0, at: o.updatedAt, evidenceRefs: ["run:a"] } });
    expect(outcomeOf(readObjective(objective.id)!)).toBe("verified");
    mutateObjective(objective.id, (o) => o && { ...o, briefRevision: 1 });
    expect(outcomeOf(readObjective(objective.id)!)).toBe("unknown");
    mutateObjective(objective.id, (o) => o && { ...o, parked: { at: o.updatedAt, reason: "Acceptance shortfall: screenshots missing", failure: true } });
    // Stale positive proof must not be overwritten by a later old shortfall.
    expect(outcomeOf(readObjective(objective.id)!)).toBe("unknown");
    mutateObjective(objective.id, (o) => o && { ...o, finalOutcome: undefined });
    // Legacy record with an explicit acceptance shortfall remains provably short.
    expect(outcomeOf(readObjective(objective.id)!)).toBe("short");
  });
});

describe("durable George-only decision handover", () => {
  it("groups repeated same-scope questions, but keeps another authorization separate", () => {
    const remit = owner();
    const a = openObjective({ words: "Choose the art direction", flydNotes: "", origin: { surface: "chat" },
      responsibilityId: remit.id, standingAcceptanceId: remit.acceptanceId });
    const b = openObjective({ words: "Choose the art direction", flydNotes: "", origin: { surface: "chat" },
      responsibilityId: remit.id, standingAcceptanceId: remit.acceptanceId });
    const question = { kind: "question" as const, question: "Which visual direction?", options: ["A", "B"] };
    const first = claimDecisionHandover(a, question);
    const second = claimDecisionHandover(b, question);
    expect(first.notify).toBe(true);
    expect(second.notify).toBe(false);
    expect(first.key).toBe(second.key);
    expect(decisionHandoverKey(a, { ...question, reportId: "report-a" }))
      .toBe(decisionHandoverKey(b, { ...question, reportId: "report-b" }));
    const different = openObjective({ words: "Choose the site navigation", flydNotes: "", origin: { surface: "chat" }, responsibilityId: remit.id });
    expect(decisionHandoverKey(different, question)).not.toBe(first.key);
    expect(acknowledgeHandover(first.key, first.token!)).toBe(true);
    expect(claimDecisionHandover(b, question).notify).toBe(false);
    expect(decisionHandoverKey(a, { ...question, question: "Send the proposal to client A?" }))
      .not.toBe(decisionHandoverKey(b, { ...question, question: "Send the proposal to client A?" }));
    // Protected actions described in the original request or options are
    // never approved in bulk by a generic "Proceed?" question.
    const protectedA = openObjective({ words: "Release the Art & Tech website", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id });
    const protectedB = openObjective({ words: "Release the Art & Tech website", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id });
    const generic = { kind: "question" as const, question: "Proceed?", options: ["Yes", "No"] };
    expect(decisionHandoverKey(protectedA, generic)).not.toBe(decisionHandoverKey(protectedB, generic));
    const actionOptions = { kind: "question" as const, question: "Which action?", options: ["Publish", "Hold"] };
    expect(decisionHandoverKey(a, actionOptions)).not.toBe(decisionHandoverKey(b, actionOptions));
    const emailA = openObjective({ words: "Email the client with the final design", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id });
    const emailB = openObjective({ words: "Email the client with the final design", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id });
    expect(decisionHandoverKey(emailA, generic)).not.toBe(decisionHandoverKey(emailB, generic));
    const firstApproval = claimDecisionHandover(emailA, { ...generic, reportId: "email-approval-1" });
    const secondApproval = claimDecisionHandover(emailA, { ...generic, reportId: "email-approval-2" });
    expect(firstApproval.notify && secondApproval.notify).toBe(true);
    expect(firstApproval.key).not.toBe(secondApproval.key);
    expect(decisionHandoverKey(emailA, { ...generic, reportId: "email-approval-1", sourceVersion: "v1" }))
      .not.toBe(decisionHandoverKey(emailA, { ...generic, reportId: "email-approval-1", sourceVersion: "v2" }));
    expect(decisionHandoverKey(a, { ...question, options: ["Publish the choice", "Hold"] }))
      .not.toBe(decisionHandoverKey(b, { ...question, options: ["Publish the choice", "Hold"] }));
    // Even a new effect verb absent from a blacklist cannot turn an unknown
    // decision into a shared authorization.
    const unknownA = openObjective({ words: "Invite the client to the event", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id });
    const unknownB = openObjective({ words: "Invite the client to the event", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id });
    expect(decisionHandoverKey(unknownA, { kind: "run", question: "Proceed?" }))
      .not.toBe(decisionHandoverKey(unknownB, { kind: "run", question: "Proceed?" }));
    const plannedA = openObjective({ words: "Choose the art direction", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id, standingAcceptanceId: remit.acceptanceId });
    const plannedB = openObjective({ words: "Choose the art direction", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: remit.id, standingAcceptanceId: remit.acceptanceId });
    for (const item of [plannedA, plannedB]) mutateObjective(item.id, current => current && ({
      ...current, plan: [{ key: "r1", team: "creative",
        outcome: "Email the selected visual direction to the customer", doneWhen: ["Sent to customer"],
        state: "queued", attempt: 0, validFor: 0 }],
    }));
    expect(decisionHandoverKey(readObjective(plannedA.id)!, question))
      .not.toBe(decisionHandoverKey(readObjective(plannedB.id)!, question));
    const time = new Date().toISOString();
    for (const [obj, reportId] of [[a, "report-a"], [b, "report-b"]] as const) {
      mutateObjective(obj.id, (o) => o && ({ ...o, status: "needs_george", waitingOn: { ...question, reportId, at: time } }));
    }
    const pending = pendingDecisionHandovers();
    expect(pending).toHaveLength(1);
    expect(pending[0]!.key).toBe(first.key);
    expect(new Set(pending[0]!.objectiveIds)).toEqual(new Set([a.id, b.id]));
    settleHandover(first.key);
  });

  it("propagates one explicitly grouped non-effectful question, including local CoS waits", async () => {
    const remit = owner();
    const objectives = [0, 1].map(() => openObjective({
      words: "Choose the art direction", flydNotes: "", origin: { surface: "chat" },
      responsibilityId: remit.id, lead: "mentor", standingAcceptanceId: remit.acceptanceId,
    }));
    for (const [i, obj] of objectives.entries()) {
      mutateObjective(obj.id, current => current && ({
        ...current, status: "needs_george",
        plan: [{ key: "r1", team: "creative", outcome: "Choose the art direction",
          doneWhen: ["Direction chosen"], state: "queued", attempt: 0, validFor: 0 }],
        waitingOn: { kind: "question", question: "Which visual direction?",
          reportId: "visual-" + i, options: ["A", "B"], at: new Date().toISOString() },
      }));
    }
    expect(pendingDecisionHandovers().filter(group => group.objectiveIds.length === 2)).toHaveLength(1);
    const sent: string[] = [];
    const send = (async ({ run }) => { sent.push(run.id); return { delivered: true, run }; }) as typeof sendRunMessage;
    const resolved = await tellWork({ message: "A", kind: "decision" }, send);
    expect(resolved.delivered).toBe(true);
    expect(sent).toEqual([]);
    for (const objective of objectives) {
      const current = readObjective(objective.id)!;
      expect(current.status).toBe("working");
      expect(current.waitingOn).toBeUndefined();
      expect(current.decisionReceipts?.some(item => item.state === "delivered")).toBe(true);
    }
  });

  it("answers one exact user decision across two linked objectives without resending it", async () => {
    const remit = owner();
    const objectives = [0, 1].map((i) => openObjective({
      words: "Choose an approved design direction", flydNotes: "", origin: { surface: "chat" },
      responsibilityId: remit.id, lead: "mentor", standingAcceptanceId: remit.acceptanceId,
    }));
    const at = new Date().toISOString();
    for (const [i, obj] of objectives.entries()) {
      const id = obj.id + "-r1";
      const domain: DomainRun = {
        id, owner: "Designer", status: "needs_decision", createdAt: at, updatedAt: at, transport: { kind: "native", requestId: id },
        request: { id, domain: "creative", originalMessage: obj.words, intendedOutcome: "Choose direction", doneWhen: ["approved"], createdAt: at, objectiveId: obj.id },
      };
      createDomainRun(domain);
      mutateObjective(obj.id, (o) => o && ({
        ...o, status: "needs_george", runs: [id],
        plan: [{ key: "r1", team: "creative", outcome: "Choose direction", doneWhen: ["approved"], state: "dispatched", attempt: 1, validFor: 0, ref: id }],
        waitingOn: { reportId: "decision-" + i, kind: "run", question: "Should we use the navy design direction?",
          runId: id, sourceVersion: decisionSourceVersion(domain), at },
      }));
    }
    const openElsewhere = readEntourageChat("window:87654321");
    expect(openElsewhere.filter((message) => message.id.startsWith("entourage:pending:"))).toHaveLength(1);
    expect(openElsewhere.find((message) => message.id.startsWith("entourage:pending:"))?.text).toContain("navy design direction");
    const sent: string[] = [];
    const send = (async ({ run }) => { sent.push(run.id); return { delivered: true, run }; }) as typeof sendRunMessage;
    const one = objectives[0]!;
    const result = await tellWork({ objectiveId: one.id, expectedReportId: "decision-0", message: "Yes, navy", kind: "decision" }, send);
    expect(result.delivered).toBe(true);
    expect(sent).toEqual([one.id + "-r1", objectives[1]!.id + "-r1"]);
    expect(readObjective(one.id)?.status).toBe("working");
    expect(readObjective(objectives[1]!.id)?.status).toBe("working");
    expect(readEntourageChat("window:87654321")).toEqual([]);
    const stale = await tellWork({ objectiveId: one.id, expectedReportId: "decision-0", message: "Yes, navy", kind: "decision" }, send);
    // Existing CoS steering acknowledges idempotent replay of the already
    // delivered same source decision; it must not send to either worker twice.
    expect(stale.delivered).toBe(true);
    expect(sent).toHaveLength(2);
  });
});


describe("full CoS → accountable lead → existing executor → independent check", () => {
  it("uses the business leader to review actual work and retains the outcome after the objective closes", async () => {
    const accepted = owner();
    const objective = openObjective({
      words: "Look after Art & Tech's positioning and website.", flydNotes: "",
      origin: { surface: "chat" }, responsibilityId: accepted.id, lead: "mentor",
      standingAcceptanceId: accepted.acceptanceId,
    });
    linkResponsibilityObjective(accepted.id, objective.id);
    const checked: string[] = [];
    const store = new IntelligenceEventStore({ path: join(home, "cos-intelligence.sqlite") });
    const dispatch: Dispatch = async (objective, brief, requestId) => {
      if (!readDomainRun(requestId)) {
        const at = new Date().toISOString();
        createDomainRun({
          id: requestId, owner: "Librarian", status: "working", createdAt: at, updatedAt: at,
          transport: { kind: "native", requestId },
          request: { id: requestId, domain: brief.team, originalMessage: objective.words,
            intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
        });
      }
      return { ref: requestId };
    };
    const deps = {
      store, dispatch,
      complete: async (prompt: string) => prompt.includes("Flyd handed you this piece")
        ? JSON.stringify({ team: "knowledge", outcome: "Market positioning strategy", done_when: ["named customer and differentiated proposition"],
          decisions: { comes_back: [], settled_by_policy: [] } }) : JSON.stringify({ addresses: true }),
      leadReview: async (prompt: string, lead: string) => {
        checked.push(lead + ":" + prompt);
        return JSON.stringify({ met: true, missing: "", decision: "The positioning has a differentiated commercial case." });
      },
      check: async () => JSON.stringify({ addresses: true }),
      decide: async (): Promise<ExecutiveDecisionRecord> => ({
        schema: "flyd.executive-decision.v1" as const, decisionId: "ent-review",
        sourceId: "domain.knowledge", sourceEventId: "ent-source", taskId: "ent-job",
        disposition: "handle_internally" as const, reason: "complete", summary: "Reviewed positioning",
        evidenceRefs: [], verification: { status: "verified" as const, evidenceRefs: [] },
        show: true, notify: false, createdAt: new Date().toISOString(),
      }),
      tell: async () => undefined,
      say: async () => undefined,
    };
    try {
      await cosTick(deps);
      await cosTick(deps);
      const id = objective.id + "-r1";
      expect(readDomainRun(id)).not.toBeNull();
      updateDomainRun(id, (run) => ({
        ...run, status: "completed", updatedAt: new Date().toISOString(),
        result: { format: "structured", brief: "Position for retail innovation teams.", detailedReport: "Research-backed differentiator.",
          decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [],
          raw: [], informationLossRisk: "low" },
      }));
      await cosTick(deps);
      await cosTick(deps);
      const result = readObjective(objective.id)!;
      expect(result.lead).toBe("mentor");
      expect(checked.some((prompt) => prompt.includes("Mentor") && prompt.includes("commercial"))).toBe(true);
      expect(result.status).toBe("done");
      expect(outcomeOf(result)).toBe("verified");
      expect(readResponsibility(accepted.id)?.decisions).toHaveLength(1);
      expect(responsibilityStatus(readResponsibility(accepted.id)!)).toContain("verified complete");
      // The leader survives closure; the executor did not become a persistent model session.
      expect(readResponsibility(accepted.id)?.state).toBe("active");
    } finally { store.close(); }
  });
});


describe("the entourage speaks through Flyd chat and not through a second notification surface", () => {
  it("retains a verified outcome in its original chat and hides stale revisions", () => {
    const accepted = owner();
    const objective = openObjective({
      words: accepted.desiredOutcome, flydNotes: "", origin: { surface: "chat", sessionId: "view:window:12345678", turnId: "ask:test" },
      responsibilityId: accepted.id, lead: "mentor",
    });
    mutateObjective(objective.id, (o) => o && ({ ...o, status: "done", reportIds: ["report:1"],
      finalOutcome: { state: "verified", reportId: "report:1", briefRevision: 0, at: o.updatedAt, evidenceRefs: ["domain-run:test"] } }));
    expect(recordEntourageChat({
      objectiveId: objective.id, reportId: "report:1", sessionId: "window:12345678",
      briefRevision: 0, kind: "outcome", text: "The positioning is verified.", at: new Date().toISOString(),
    })).toBe("written");
    expect(readEntourageChat("window:12345678").map((message) => message.text)).toEqual(["The positioning is verified."]);
    expect(readEntourageChat("window:87654321")).toEqual([]);
    expect(readEntourageChat("window:12345678", undefined, "Grafix")).toEqual([]);
    expect(readEntourageChat("window:12345678", undefined, "Art & Tech").map(message => message.text))
      .toEqual(["The positioning is verified."]);
    expect(recordEntourageChat({
      objectiveId: objective.id, reportId: "report:1", sessionId: "window:12345678",
      briefRevision: 0, kind: "outcome", text: "Duplicate report", at: new Date().toISOString(),
    })).toBe("already");
    mutateObjective(objective.id, (o) => o && ({ ...o, briefRevision: 1 }));
    expect(readEntourageChat("window:12345678")).toEqual([]);
  });
  it("withdraws a George-only decision when CoS has answered it", () => {
    const accepted = owner();
    const objective = openObjective({
      words: accepted.desiredOutcome, flydNotes: "", origin: { surface: "chat", sessionId: "view:window:12345678" },
      responsibilityId: accepted.id, lead: "mentor", standingAcceptanceId: accepted.acceptanceId,
    });
    mutateObjective(objective.id, (o) => o && ({ ...o, status: "needs_george", reportIds: ["decision:1"],
      waitingOn: { kind: "question", reportId: "decision:1", question: "Choose the commercial direction?", at: new Date().toISOString() } }));
    expect(recordEntourageChat({
      objectiveId: objective.id, reportId: "decision:1", sessionId: "window:12345678",
      briefRevision: 0, kind: "decision", text: "Choose the commercial direction?", at: new Date().toISOString(),
    })).toBe("written");
    expect(readEntourageChat("window:12345678")).toHaveLength(1);
    mutateObjective(objective.id, (o) => o && ({ ...o, status: "working", waitingOn: undefined }));
    expect(readEntourageChat("window:12345678")).toEqual([]);
  });
});


describe("decision privacy across unrelated project conversations", () => {
  it("carries an unresolved decision into general Flyd chat but never into a different project", () => {
    const accepted = owner();
    const objective = openObjective({
      words: accepted.desiredOutcome, flydNotes: "",
      origin: { surface: "chat", sessionId: "view:window:12345678" },
      responsibilityId: accepted.id, lead: "mentor", standingAcceptanceId: accepted.acceptanceId,
    });
    mutateObjective(objective.id, (o) => o && ({
      ...o, status: "needs_george", reportIds: ["decision:project-scope"],
      waitingOn: { reportId: "decision:project-scope", kind: "question",
        question: "Which commercial model should Art & Tech use?", at: new Date().toISOString() },
    }));
    expect(readEntourageChat("window:other000", undefined, "Grafix")).toEqual([]);
    expect(readEntourageChat("window:other000", undefined, "Art & Tech").map(m => m.text))
      .toEqual(["Still needs your decision: Which commercial model should Art & Tech use?"]);
    expect(readEntourageChat("window:other000", undefined, undefined)).toHaveLength(1);
    mutateObjective(objective.id, (o) => o && ({ ...o, status: "working", waitingOn: undefined }));
    expect(readEntourageChat("window:other000", undefined, "Art & Tech")).toEqual([]);
  });
});

describe("consent erasure retracts derived leadership authority and chat", () => {
  it("removes accepted goals and chat copies as soon as original chat is erased", () => {
    const remit = owner();
    const objective = openObjective({
      words: remit.desiredOutcome, flydNotes: "",
      origin: { surface: "chat", sessionId: "view:window:12345678" },
      lead: "mentor", responsibilityId: remit.id,
    });
    mutateObjective(objective.id, (o) => o && {
      ...o, status: "done", reportIds: ["report:erasure"],
      finalOutcome: { state: "verified", briefRevision: 0, reportId: "report:erasure",
        at: o.updatedAt, evidenceRefs: ["domain-run:sample"] },
    });
    recordEntourageChat({ objectiveId: objective.id, reportId: "report:erasure",
      sessionId: "window:12345678", kind: "outcome", briefRevision: 0,
      text: "Art & Tech commercial analysis", at: new Date().toISOString() });
    expect(readEntourageChat("window:12345678")).toHaveLength(1);
    const store = new IntelligenceEventStore({ path: defaultIntelligenceDbPath() });
    const unrelated = openObjective({ words: "Unrelated CoS job", flydNotes: "", origin: { surface: "agenda" } });
    const mkReport = (id: string, objectiveId: string, outcome: string) => ({
      id, objectiveId, kind: "done" as const, outcome, detail: outcome,
      evidenceRefs: ["objective:" + objectiveId], shape: "words" as const,
      artefacts: [], urgency: "whenever" as const,
    });
    expect(recordCosReport(mkReport("report:erasure", objective.id, "Art & Tech commercial analysis"), store)).toBe(true);
    expect(recordCosReport(mkReport("report:other", unrelated.id, "Unrelated CoS result"), store)).toBe(true);
    const erasedAt = store.eraseSource("chat.cognition").tombstone.erasedAt;
    // The source erasure takes effect on every read immediately; the later
    // durable sweep must also destroy the independent report payload.
    expect(readCosReports(defaultIntelligenceDbPath()).map(item => item.id)).toEqual(["report:other"]);
    store.close();
    expect(readResponsibility(remit.id)).toBeNull();
    expect(listResponsibilities()).toHaveLength(0);
    expect(readEntourageChat("window:12345678")).toHaveLength(0);
    expect(purgeChatErasedResponsibilities()).toBe(1);
    expect(purgeChatErasedEntourageMessages(erasedAt)).toBe(1);
    expect(purgeChatErasedObjectives(erasedAt)).toBe(1);
    const reopened = new IntelligenceEventStore({ path: defaultIntelligenceDbPath() });
    try {
      const erasedReport = reopened.readSource("cos.report").find(event => event.idempotencyKey === "report:erasure");
      const retainedReport = reopened.readSource("cos.report").find(event => event.idempotencyKey === "report:other");
      expect(erasedReport?.erased).toBe(true);
      expect(erasedReport?.payload).toBeUndefined();
      expect(retainedReport?.payload?.report).toMatchObject({ outcome: "Unrelated CoS result" });
    } finally { reopened.close(); }
    const scrubbed = readObjective(objective.id)!;
    expect(scrubbed).toMatchObject({ words: "(source erased)", status: "cancelled", runs: [], reportIds: [] });
    expect(JSON.stringify(scrubbed)).not.toContain("Art & Tech");
    expect(purgeChatErasedObjectives(erasedAt)).toBe(0);
    expect(readFileSync(join(home, "command", "entourage", remit.id + ".json"), "utf8"))
      .not.toContain("Art & Tech");
    expect(existsSync(join(home, "flyd", "intelligence.sqlite"))).toBe(true);
  });
});


describe("one accepted future checkpoint, not an always-on monitor", () => {
  it("opens exactly one source-bounded CoS knowledge review only when due", () => {
    const remit = owner();
    const acceptedAt = new Date();
    const when = new Date(acceptedAt.getTime() + 86_400_000);
    const words = "Review Art & Tech next week and check what's changed.";
    const checkpoint = acceptCheckpoint({
      responsibilityId: remit.id, userWords: words, scheduledAt: when.toISOString(),
    }, acceptedAt);
    expect(runDueEntourageCheckpoints(acceptedAt)).toMatchObject({ launched: 0, due: 0 });
    const time = new Date(when.getTime() + 1_000);
    expect(runDueEntourageCheckpoints(time)).toMatchObject({ launched: 1, due: 1 });
    const opened = readObjective(checkpoint.objectiveId)!;
    expect(opened).toMatchObject({
      responsibilityId: remit.id, lead: "mentor", status: "intake",
      words, brief: { team: "knowledge" },
    });
    expect(opened.brief?.doneWhen).toContain("Original evidence for any claimed change");
    expect(opened.flydNotes).toContain("No new external effects");
    expect(runDueEntourageCheckpoints(time)).toMatchObject({ launched: 0, due: 0 });
    expect(listResponsibilities()[0]!.objectiveIds).toContain(checkpoint.objectiveId);
    expect(listResponsibilities()[0]!.checkpoints?.find((entry) => entry.id === checkpoint.id)?.state).toBe("queued");
  });

  it("carries a delivered objective's evidence into the next check-in like a verified one", () => {
    const remit = owner();
    const previous = openObjective({ words: remit.desiredOutcome, flydNotes: "", origin: { surface: "chat" }, lead: "mentor", responsibilityId: remit.id });
    linkResponsibilityObjective(remit.id, previous.id);
    mutateObjective(previous.id, (o) => o && ({
      ...o, status: "done", reportIds: ["r:delivered"],
      finalOutcome: { state: "delivered", reportId: "r:delivered", briefRevision: 0, at: o.updatedAt, evidenceRefs: ["domain-run:delivered-one"] },
    }));
    const acceptedAt = new Date();
    const when = new Date(acceptedAt.getTime() + 86_400_000);
    const checkpoint = acceptCheckpoint({ responsibilityId: remit.id, userWords: "Review Art & Tech next week and check what's changed.", scheduledAt: when.toISOString() }, acceptedAt);
    runDueEntourageCheckpoints(new Date(when.getTime() + 1_000));
    expect(readObjective(checkpoint.objectiveId)!.contextRefs).toContain("domain-run:delivered-one");
  });

  it("never invents permission for an external action or an undated review", () => {
    const remit = owner();
    const date = new Date(Date.now() + 86_400_000).toISOString();
    expect(() => acceptCheckpoint({ responsibilityId: remit.id,
      userWords: "Deploy Art & Tech next week", scheduledAt: date })).toThrow(/explicitly requested/);
    expect(() => acceptCheckpoint({ responsibilityId: remit.id,
      userWords: "Review Art & Tech", scheduledAt: date })).toThrow(/explicitly requested/);
    expect(() => acceptCheckpoint({ responsibilityId: remit.id,
      userWords: "Review Art & Tech next week and email the client", scheduledAt: date })).toThrow(/explicitly requested/);
    expect(listResponsibilities()[0]!.checkpoints).toBeUndefined();
  });

  it("pausing revokes pending user-accepted checkpoints and no worker starts", () => {
    const remit = owner();
    const now = new Date();
    const when = new Date(now.getTime() + 2 * 86_400_000);
    const checkpoint = acceptCheckpoint({
      responsibilityId: remit.id,
      userWords: "Review Art & Tech next week", scheduledAt: when.toISOString(),
    }, now);
    updateResponsibilityState(remit.id, "paused");
    expect(runDueEntourageCheckpoints(new Date(when.getTime() + 1_000))).toMatchObject({ launched: 0 });
    expect(readObjective(checkpoint.objectiveId)).toBeNull();
    updateResponsibilityState(remit.id, "active");
    expect(runDueEntourageCheckpoints(new Date(when.getTime() + 2_000))).toMatchObject({ launched: 0 });
  });

  it("revoking an owned area permanently cancels its already enqueued check, even after a later reassignment", async () => {
    const remit = owner();
    const now = new Date();
    const due = new Date(now.getTime() + 86_400_000);
    const checkpoint = acceptCheckpoint({ responsibilityId: remit.id,
      userWords: "Review Art & Tech next week", scheduledAt: due.toISOString() }, now);
    runDueEntourageCheckpoints(new Date(due.getTime() + 1_000));
    expect(readObjective(checkpoint.objectiveId)?.status).toBe("intake");
    updateResponsibilityState(remit.id, "revoked");
    const reaccepted = owner();
    expect(reaccepted.checkpoints?.find((item) => item.id === checkpoint.id)?.state).toBe("cancelled");
    const store = new IntelligenceEventStore({ path: join(home, "post-revoke.sqlite") });
    let dispatched = 0;
    try {
      await cosTick({ store, dispatch: async () => { dispatched++; return { ref: "wrong" }; } });
      expect(dispatched).toBe(0);
      expect(readObjective(checkpoint.objectiveId)?.status).toBe("intake");
    } finally { store.close(); }
  });

  it("CoS still owns current work: a due check waits for the active objective to finish", () => {
    const remit = owner();
    const now = new Date();
    const date = new Date(now.getTime() + 86_400_000);
    const checkpoint = acceptCheckpoint({
      responsibilityId: remit.id, userWords: "Review Art & Tech next week",
      scheduledAt: date.toISOString(),
    }, now);
    const active = openObjective({ words: "Initial commercial review", flydNotes: "",
      origin: { surface: "chat" }, lead: "mentor", responsibilityId: remit.id });
    linkResponsibilityObjective(remit.id, active.id);
    const after = new Date(date.getTime() + 1_000);
    expect(runDueEntourageCheckpoints(after)).toMatchObject({ launched: 0, due: 1 });
    expect(readObjective(checkpoint.objectiveId)).toBeNull();
    mutateObjective(active.id, (current) => current && ({ ...current, status: "done" }));
    expect(runDueEntourageCheckpoints(after)).toMatchObject({ launched: 1 });
    expect(readObjective(checkpoint.objectiveId)?.brief?.team).toBe("knowledge");
  });
});

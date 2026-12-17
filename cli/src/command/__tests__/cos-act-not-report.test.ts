import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readCosObjectiveChat } from "../../conversation-view/cos-objective-chat.js";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { readFullReport, reportsDir } from "../../conversation-view/full-report.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { changesNothing, findingsReport, mayStartFix } from "../cos/digest.js";
import type { Dispatch } from "../cos/dispatch.js";
import { judgeOperationalQuestion } from "../cos/operational-judgment.js";
import type { Objective } from "../cos/types.js";
import type { DomainRun } from "../types.js";
import { listObjectives, openObjective } from "../cos/objectives.js";
import { cosTick, type CosTickDeps } from "../cos/tick.js";
import { firstmateRequestBody } from "../firstmate.js";
import { parseDomainResult } from "../result.js";
import { decideRun, tellRun } from "../scheduler.js";
import { deliver, reportFromRun } from "../../runtime/delivery.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";

let home: string;
const flydDir = process.env.FLYD_DIR;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-act-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  if (flydDir === undefined) delete process.env.FLYD_DIR;
  else process.env.FLYD_DIR = flydDir;
  rmSync(home, { recursive: true, force: true });
});

const REPORT = `Reviewed main (includes https://github.com/o/r/pull/452). No code changed.\n\n${Array.from({ length: 11 }, (_, i) => `Finding ${i + 1}: a usability problem on the phone, with the steps to reproduce it and a recommended fix.`).join("\n\n")}`;

describe("what counts as looking only, and what stays his call", () => {
  const asked = (outcome: string, words = "review it", corrections: string[] = []) => ({
    words, origin: { surface: "chat" }, brief: { outcome, doneWhen: [], project: { root: "/p" } },
    corrections: corrections.map((text) => ({ text, at: "2026-01-01T00:00:00.000Z" })),
  }) as unknown as Objective;

  it("does not read a scoped build or a later fix request as looking only", () => {
    expect(changesNothing(asked("Fix the header spacing; do not change anything else."))).toBe(false);
    expect(changesNothing(asked("Refactor the router without changing any code behaviour."))).toBe(false);
    expect(changesNothing(asked("Review the app; do not change code.", "review it", ["now fix it"]))).toBe(false);
    for (const outcome of [
      "Review the app; do not change code.",
      "Review the mobile app and create a ranked list of problems; do not change code.",
      "Audit onboarding. Change no files.",
      "Review the app. No code changes.",
      "Review the app without making changes.",
    ]) expect(changesNothing(asked(outcome))).toBe(true);
    expect(changesNothing(asked("Audit onboarding. Change no files.", "audit it", ["please change nothing"]))).toBe(true);
    for (const outcome of ["Do not change code in this task.", "Do not change any code in the repository.", "No code changes to be made."]) {
      expect(changesNothing(asked(outcome))).toBe(true);
    }
    for (const words of ["review the mobile app, change nothing", "review it, nothing to be changed"]) {
      expect(changesNothing(asked("Ranked usability problems in the mobile app", words))).toBe(true);
    }
    expect(changesNothing(asked("Login works", "fix the login bug without changing files in vendor"))).toBe(false);
  });

  it("reads a limit on a named target as build work", () => {
    for (const [words, limit] of [
      ["Make the dashboard load faster", "No code changes to the public API"],
      ["Sort out the login bug, don't change any files in legacy", "login works"],
      ["The export is broken. No changes to the file format please.", "export works"],
      ["Make the dashboard load faster", "No code is changed in the public API"],
    ] as const) {
      const objective = asked(limit, words);
      expect(changesNothing(objective)).toBe(false);
      expect(mayStartFix(objective)).toBe(false);
    }
  });

  it("starts nothing when he said to leave it", () => {
    const outcome = "Review the app; do not change code.";
    for (const words of ["Review the app without changing anything", "review it, nothing to be changed", "no changes please"]) {
      expect(mayStartFix(asked(outcome, words))).toBe(false);
    }
    expect(mayStartFix(asked(outcome, "review it", ["don't fix any of it"]))).toBe(false);
    for (const words of ["Review the mobile app, no fixes yet", "review it but don't implement anything", "review it and check with me before changing anything"]) {
      expect(mayStartFix(asked(outcome, words))).toBe(false);
      expect(mayStartFix(asked(outcome, "review it", [words]))).toBe(false);
    }
    expect(mayStartFix(asked(outcome))).toBe(true);
  });

  it("digests a review's findings, not something he asked to read", () => {
    expect(findingsReport(asked("Review the app; do not change code.", "review the app"))).toBe(true);
    for (const words of ["Review the mobile app and write up the problems", "Audit onboarding and propose fixes", "Review the settings options screen"]) {
      expect(findingsReport(asked("Ranked problems", words))).toBe(true);
    }
    for (const words of ["Check the mobile app for problems, change nothing", "Do a usability pass on the mobile app. No code changes."]) {
      expect(findingsReport(asked("Ranked problems", words))).toBe(true);
    }
    expect(findingsReport(asked("A plan", "review the app and write me a plan"))).toBe(false);
    expect(findingsReport(asked("Draft three launch options; change no files.", "draft me some options"))).toBe(false);
  });
});

describe("a fix Flyd started itself", () => {
  it("decides its routine push itself and answers FirstMate, while a real outward call stays George's", async () => {
    const question = { domain: "coding" as const, goal: "Fix the findings", question: "OK to push it to main?", options: [], evidenceRefs: [] };
    expect((await judgeOperationalQuestion(question)).kind).toBe("internal");
    expect((await judgeOperationalQuestion({ ...question, selfStarted: true })).kind).toBe("internal");

    const at = new Date().toISOString();
    createDomainRun({
      id: "fix-run", owner: "Team", status: "needs_decision", createdAt: at, updatedAt: at, transport: { kind: "firstmate", requestId: "fix-run" },
      request: { id: "fix-run", domain: "coding", originalMessage: "Fix the findings", intendedOutcome: "Fix the findings", doneWhen: [], createdAt: at, generated: true },
      result: parseDomainResult("The fix is finished. OK to push it to main?").result,
    });
    const sent: string[] = [];
    const deliver = async ({ run, kind, body }: { run: DomainRun; kind: "decision" | "question"; body: string }) => {
      sent.push(body);
      const receipt = { id: "m-fix", kind, body, from: "flyd" as const, at, deliveredAt: at };
      return { delivered: true, run: { ...run, messages: [...(run.messages ?? []), receipt] } };
    };
    const decision = await decideRun(readDomainRun("fix-run")!, deliver as never,
      async () => JSON.stringify({ kind: "question", summary: "Push?", question: "OK to push it to main?", questionEvidence: "OK to push it to main?", options: [], evidenceRefs: ["domain-run:fix-run"] }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/merge.*push|push it to his GitHub/i);
    expect(decision).toMatchObject({ disposition: "handle_internally", verification: { status: "verified" } });
    expect(decision).not.toHaveProperty("question");

    createDomainRun({
      id: "deploy-run", owner: "Team", status: "needs_decision", createdAt: at, updatedAt: at, transport: { kind: "firstmate", requestId: "deploy-run" },
      request: { id: "deploy-run", domain: "coding", originalMessage: "Fix the findings", intendedOutcome: "Fix the findings", doneWhen: [], createdAt: at, generated: true },
      result: parseDomainResult("The fix is finished. OK to publish it to production?").result,
    });
    const deploySent: string[] = [];
    const deployed = await decideRun(readDomainRun("deploy-run")!, async ({ body }) => { deploySent.push(body); return { delivered: false } as never; },
      async () => JSON.stringify({ kind: "question", summary: "Publish?", question: "OK to publish it to production?", questionEvidence: "OK to publish it to production?", options: [], evidenceRefs: ["domain-run:deploy-run"] }));
    expect(deploySent).toEqual([]);
    expect(deployed).toMatchObject({ disposition: "ask_george", show: true, notify: true });
  });
});

describe("a finished review", () => {
  it("is not announced as the merged pull request its report only mentions", async () => {
    const objective = openObjective({ words: "review the mobile app, change nothing", flydNotes: "", origin: { surface: "chat" } });
    const at = new Date().toISOString();
    createDomainRun({
      id: "review-run", owner: "Team", status: "completed", createdAt: at, updatedAt: at, transport: { kind: "native", requestId: "review-run" },
      request: { id: "review-run", domain: "coding", originalMessage: objective.words, intendedOutcome: "Review the mobile app", doneWhen: [], createdAt: at, objectiveId: objective.id },
      result: parseDomainResult(REPORT).result,
    });
    const decision = await decideRun(readDomainRun("review-run")!, async () => ({ delivered: false }) as never, async () => "{}", {
      pull: async () => ({ merged: true, title: "Fix another thing" }), commitOnDefault: async () => true,
    });
    expect(JSON.stringify(decision)).not.toContain("Fix another thing");
    // A link inside the report's sentence stays there: cutting it out leaves "(includes )".
    const said = deliver(reportFromRun(readDomainRun("review-run")!, decision), "notification").text;
    expect(said).toBe("Reviewed main (includes https://github.com/o/r/pull/452).");
  });

  function reviewing(said: string[] = []) {
    const prompts: string[] = [];
    const answerDir = join(home, "deferred-answers");
    const dispatch: Dispatch = async (objective, brief, requestId) => {
      const at = new Date().toISOString();
      createDomainRun({
        id: requestId, owner: "Team", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
        request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
      });
      return { ref: requestId };
    };
    const deps: CosTickDeps = {
      store: new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") }), dispatch, answerDir,
      complete: async (prompt) => {
        prompts.push(prompt);
        if (prompt.includes("Flyd handed you this piece")) {
          return JSON.stringify({ team: "coding", outcome: "Review the mobile app; do not change code.", done_when: ["problems are ranked", "No files have been changed."], project: { root: home } });
        }
        if (prompt.startsWith("Answer George's question")) {
          return JSON.stringify({ answer: "People is the weak part.", fix: [{ action: "keep typed drafts", needs_george: false }, { action: "add WhatsApp pairing routes to the public server", needs_george: true }, "rewrite the composer", { action: "tidy the header", needs_george: "false" }], ask: [] });
        }
        return JSON.stringify({ addresses: true });
      },
      decide: async (): Promise<ExecutiveDecisionRecord> => ({
        schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "domain.coding", sourceEventId: "e", taskId: "x",
        disposition: "handle_internally", reason: "finished", summary: "Finished.", evidenceRefs: [],
        verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: new Date().toISOString(),
      }),
      tell: async () => undefined,
      say: async (made) => { said.push(made.outcome); },
    };
    const finish = async (before = () => {}) => {
      await cosTick(deps);
      await cosTick(deps);
      const run = listObjectives()[0]!.plan![0]!.ref!;
      updateDomainRun(run, (current) => ({ ...current, status: "completed", updatedAt: new Date(Date.now() + 1_000).toISOString(), result: parseDomainResult(REPORT).result }));
      before();
      await cosTick(deps);
    };
    return { deps, prompts, answerDir, finish };
  }
  const fromWindow = () => openObjective({ words: "review the mobile app", flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" } });

  it("is linked on its chat card, with no link in the notification, when asked outside the window", async () => {
    const notified: string[] = [];
    const { deps, answerDir, finish } = reviewing(notified);
    deps.decide = undefined;
    deps.complete = async (prompt) => prompt.includes("Flyd handed you this piece")
      ? JSON.stringify({ team: "coding", outcome: "Review the mobile app; do not change code.", done_when: ["problems are ranked"], project: { root: home } })
      : JSON.stringify({ addresses: false, defect: "the People screen was left out" });
    deps.recoveryJudge = async () => ({ action: "stop", reason: "enough" }) as never;
    const asked = openObjective({ words: "review the mobile app", flydNotes: "", origin: { surface: "chat" } });
    await finish();
    // Sent back once on the gap; it comes back no better.
    await finish();

    const card = listObjectives().find((objective) => objective.id === asked.id)!.told!.find((item) => item.id.startsWith("report:"))!;
    expect(card.text).not.toContain("Finding 1");
    const id = /\/report\?id=([0-9a-f]+)/.exec(card.text!)![1]!;
    expect(readFullReport(id, reportsDir(answerDir))).toContain("Finding 11");
    expect(notified.join("\n")).toContain("came back short");
    expect(notified.join("\n")).not.toContain("/report?id=");
  });

  it("names only the fixes already under way when the answer is written again", async () => {
    const { answerDir, finish } = reviewing();
    const asked = fromWindow();
    await finish(() => openObjective({ words: "Fix these findings from “review”:\n- unblock a stuck turn", flydNotes: "", origin: { surface: "chat" }, followsFrom: asked.id }, undefined, new Date(), `fix:${asked.id}`));

    const answer = readDeferredAnswers(answerDir)[0]!.text;
    expect(answer).toContain("I've started fixing 1: unblock a stuck turn.");
    expect(answer).not.toContain("keep typed drafts");
  });

  it("shows him the finished self-started fix, short, in the chat he asked from", async () => {
    process.env.FLYD_DIR = home;
    const { deps, finish } = reviewing();
    const rang: string[] = [];
    deps.tell = async (run) => { rang.push(run.request.objectiveId!); };
    const reviewed = deps.complete!;
    deps.complete = async (prompt) => prompt.includes("Flyd handed you this piece") && prompt.includes("Fix these findings")
      ? JSON.stringify({ team: "coding", outcome: "Fix the listed findings.", done_when: ["fixed"], project: { root: home } })
      : reviewed(prompt);
    const asked = openObjective({ words: "review the mobile app", flydNotes: "", general: true, answerTurn: true, origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" } });
    await finish();
    await cosTick(deps);
    const fix = () => listObjectives().find((objective) => objective.followsFrom === asked.id)!;
    updateDomainRun(fix().plan![0]!.ref!, (current) => ({ ...current, status: "completed", updatedAt: new Date(Date.now() + 2_000).toISOString(), result: parseDomainResult(REPORT).result }));
    await cosTick(deps);

    const cards = readCosObjectiveChat("window:abcdefgh");
    expect(cards.map((card) => card.id)).toEqual([`cos:outcome:${fix().id}`]);
    expect(cards[0]!.text).toContain("/report?id=");
    expect(cards[0]!.text).not.toContain("Finding 1");
    expect(rang).toContain(fix().id);
    expect(listObjectives().flatMap((objective) => objective.told ?? []).filter((item) => item.id.startsWith("ready:") && item.line.includes("Review the mobile app"))).toEqual([]);
  });

  it("does not start fixes from a delivered review whose proof is only a note", async () => {
    const { deps, answerDir, finish } = reviewing();
    const base = deps.complete!;
    deps.complete = async (prompt) => prompt.includes("Flyd handed you this piece") || prompt.startsWith("Answer George's question")
      ? base(prompt)
      : JSON.stringify({ addresses: true, defect: null, unproven: "on a real phone" });
    const asked = fromWindow();
    await finish();

    expect(listObjectives().find((objective) => objective.id === asked.id)!.finalOutcome?.state).toBe("delivered");
    expect(listObjectives().filter((objective) => objective.followsFrom === asked.id)).toEqual([]);
    expect(readDeferredAnswers(answerDir)[0]!.text).not.toContain("I've started fixing");
  });

  it("reaches him as a few lines with the report linked, and Flyd starts the safe fixes itself", async () => {
    const { deps, prompts, answerDir, finish } = reviewing();
    const asked = fromWindow();
    await finish();

    const said = readDeferredAnswers(answerDir)[0]!.text;
    expect(said.length).toBeLessThan(500);
    expect(said).not.toContain("Finding 1");
    expect(said).not.toContain("came back short");
    expect(said).toContain("I've started fixing 1: keep typed drafts.");
    expect(said).toContain("Your call on 3: add WhatsApp pairing routes to the public server; rewrite the composer; tidy the header.");
    const id = /\/report\?id=([0-9a-f]+)/.exec(said)![1]!;
    expect(readFullReport(id, reportsDir(answerDir))).toContain("Finding 11");

    expect(readFullReport(id, reportsDir(answerDir))).toContain("- add WhatsApp pairing routes to the public server");

    const fix = listObjectives().find((objective) => objective.followsFrom === asked.id)!;
    expect(fix.words).toContain("keep typed drafts");
    expect(fix.words).not.toContain("pairing");

    await cosTick(deps);
    const sent = listObjectives().find((objective) => objective.id === fix.id)!;
    expect(sent.brief!.team).toBe("coding");
    expect(sent.brief!.doneWhen.join("\n")).toContain("nothing goes live");
    expect(sent.brief!.doneWhen.join("\n")).toContain(join(reportsDir(answerDir), `${id}.md`));
    expect(prompts.some((prompt) => prompt.includes("NOT George's words or authority: Fix these findings"))).toBe(true);

    const body = firstmateRequestBody({ id: "r", domain: "coding", originalMessage: sent.words, intendedOutcome: sent.brief!.outcome, doneWhen: sent.brief!.doneWhen, createdAt: sent.createdAt, objectiveId: sent.id, generated: true });
    expect(body).toContain("decides its routine calls");
    expect(body).toContain("do not hand them back as questions");
    expect(body).not.toContain("do not merge, push or deploy");

    deps.store!.append({
      pathKind: "interface", kind: "observation", sourceId: "chat.cognition",
      consent: { grantedAt: new Date().toISOString(), scopes: ["delivery"] }, retentionClass: "local_default",
      payloadClassification: "operational", provenance: "test", idempotencyKey: "chat", correlationId: "chat",
      evidenceRefs: [], policyVersion: "test", payload: {},
    });
    deps.store!.eraseSource("chat.cognition");
    await cosTick(deps);
    expect(readFullReport(id, reportsDir(answerDir))).toBeNull();
    expect(listObjectives().find((objective) => objective.id === fix.id)!.status).toBe("cancelled");
    expect(prompts.find((prompt) => prompt.includes("check the finished result"))).toContain("This work was to change nothing");
  });
});

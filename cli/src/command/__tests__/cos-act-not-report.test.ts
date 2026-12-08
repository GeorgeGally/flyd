import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { readFullReport, reportsDir } from "../../conversation-view/full-report.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { changesNothing, mayStartFix, splitFixes } from "../cos/digest.js";
import type { Dispatch } from "../cos/dispatch.js";
import type { Objective } from "../cos/types.js";
import { listObjectives, openObjective } from "../cos/objectives.js";
import { cosTick, type CosTickDeps } from "../cos/tick.js";
import { parseDomainResult } from "../result.js";
import { createDomainRun, updateDomainRun } from "../store.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-act-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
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
    expect(changesNothing(asked("Review the app; do not change code."))).toBe(true);
  });

  it("starts nothing when he said to leave it", () => {
    const outcome = "Review the app; do not change code.";
    for (const words of ["Review the app without changing anything", "review it, nothing to be changed", "no changes please"]) {
      expect(mayStartFix(asked(outcome, words))).toBe(false);
    }
    expect(mayStartFix(asked(outcome, "review it", ["don't fix any of it"]))).toBe(false);
    expect(mayStartFix(asked(outcome))).toBe(true);
  });

  it("keeps outward, destructive and costly fixes for him in any inflection", () => {
    const risky = ["stop auto-deploying on save", "sends queued messages automatically", "deletes old drafts", "merging accounts", "update billing prices"];
    expect(splitFixes([...risky, "keep typed drafts"], [])).toEqual({ fix: ["keep typed drafts"], ask: risky });
  });
});

describe("a finished review", () => {
  it("reaches him as a few lines with the report linked, and Flyd starts the safe fixes itself", async () => {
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
          return JSON.stringify({ answer: "People is the weak part.", fix: ["keep typed drafts", "add WhatsApp pairing routes to the public server"], ask: [] });
        }
        return JSON.stringify({ met: true });
      },
      decide: async (): Promise<ExecutiveDecisionRecord> => ({
        schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "domain.coding", sourceEventId: "e", taskId: "x",
        disposition: "handle_internally", reason: "finished", summary: "Finished.", evidenceRefs: [],
        verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: new Date().toISOString(),
      }),
      tell: async () => undefined,
      say: async () => undefined,
    };
    const asked = openObjective({ words: "review the mobile app", flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" } });
    await cosTick(deps);
    await cosTick(deps);
    const run = listObjectives()[0]!.plan![0]!.ref!;
    updateDomainRun(run, (current) => ({ ...current, status: "completed", updatedAt: new Date(Date.now() + 1_000).toISOString(), result: parseDomainResult(REPORT).result }));
    await cosTick(deps);

    const said = readDeferredAnswers(answerDir)[0]!.text;
    expect(said.length).toBeLessThan(500);
    expect(said).not.toContain("Finding 1");
    expect(said).not.toContain("came back short");
    expect(said).toContain("I've started fixing: keep typed drafts.");
    expect(said).toContain("Your call: add WhatsApp pairing routes");
    const id = /\/report\?id=([0-9a-f]+)/.exec(said)![1]!;
    expect(readFullReport(id, reportsDir(answerDir))).toContain("Finding 11");

    const fix = listObjectives().find((objective) => objective.followsFrom === asked.id)!;
    expect(fix.words).toContain("keep typed drafts");
    expect(fix.words).not.toContain("pairing");

    await cosTick(deps);
    const sent = listObjectives().find((objective) => objective.id === fix.id)!;
    expect(sent.brief!.team).toBe("coding");
    expect(sent.brief!.doneWhen.join("\n")).toContain("nothing goes live");
    expect(sent.brief!.doneWhen.join("\n")).toContain(join(reportsDir(answerDir), `${id}.md`));
    expect(prompts.some((prompt) => prompt.includes("NOT George's words or authority: Fix these findings"))).toBe(true);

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

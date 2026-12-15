import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { followupObjectiveId, openObjective, mutateObjective, readObjective } from "../../command/cos/objectives.js";
import { createDomainRun, listDomainRuns } from "../../command/store.js";
import { submitNativeDesignFeedback, replayNativeDesignFeedback, chooseNativeProject } from "../native-design-feedback.js";
import { readCosObjectiveChat } from "../cos-objective-chat.js";
import { writeLab } from "../../command/design-mate.js";
import { makeDesignArtifactManifest } from "../../command/design-artifacts.js";
import { readOwnedDesignArtifact } from "../../command/design-artifact-access.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { DomainRun } from "../../command/types.js";
import { projectOwnedDesignReview } from "../design-review.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
let dir: string;
const previous = { labs: process.env.FLYD_LABS_DIR, command: process.env.FLYD_COMMAND_DIR, home: process.env.FLYD_DIR };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-design-review-"));
  process.env.FLYD_DIR = dir;
  process.env.FLYD_LABS_DIR = join(dir, "labs");
  process.env.FLYD_COMMAND_DIR = join(dir, "command");
  new IntelligenceEventStore().close();
});
afterEach(() => {
  if (previous.labs === undefined) delete process.env.FLYD_LABS_DIR; else process.env.FLYD_LABS_DIR = previous.labs;
  if (previous.command === undefined) delete process.env.FLYD_COMMAND_DIR; else process.env.FLYD_COMMAND_DIR = previous.command;
  if (previous.home === undefined) delete process.env.FLYD_DIR; else process.env.FLYD_DIR = previous.home;
  rmSync(dir, { recursive: true, force: true });
});

function setup(project?: string) {
  const objective = openObjective({
    words: "Make our checkout beautiful", flydNotes: "",
    origin: { surface: "chat", sessionId: "window:12345678" },
    ...(project ? { project: { name: project } } : {}),
  });
  const runId = "lab-review-one";
  const folder = join(dir, "labs", runId);
  mkdirSync(join(folder, "review"), { recursive: true });
  const versions = [1, 2].map(n => {
    writeFileSync(join(folder, `v${n}.html`), `<html>Real variant ${n}</html>`);
    writeFileSync(join(folder, "review", `v${n}-desktop.png`), PNG);
    writeFileSync(join(folder, "review", `v${n}-phone.png`), PNG);
    return { n, name: `Direction ${n}`, page: `v${n}.html`,
      desktop: `review/v${n}-desktop.png`, phone: `review/v${n}-phone.png` };
  });
  const source = join(folder, "original.png");
  writeFileSync(source, PNG);
  const sources = ["chat:original", source];
  const receipt = makeDesignArtifactManifest({ labFolder: folder, runId,
    objectiveId: objective.id, sources, versions });
  const evidence = (n: number) => {
    const digest = receipt.manifest.artifacts.find(item => item.kind === "page" && item.version === n)!.digest;
    return { schema: "flyd.design-quality.v1" as const, sourceDigest: digest,
      status: "pass" as const, independentHumanProof: false as const,
      checks: [{ method: "browser-journeys" as const, sourceDigest: digest,
        status: "pass" as const, reason: "Executed against the exact HTML" }] };
  };
  writeLab(runId, {
    brief: "Make the checkout calmer", round: 1, images: [], log: [], pick: 2,
    versions: [
      { n: 1, name: "Quiet", idea: "Editorial calm", seed: "a", score: 8, critique: "Reduces noise", qualityGate: "pass", quality: evidence(1) },
      { n: 2, name: "Expressive", idea: "Bolder art direction", seed: "b", score: 9, critique: "A strong accent", qualityGate: "pass", quality: evidence(2) },
    ],
  }, join(dir, "labs"));
  const run: DomainRun = {
    id: runId, owner: "Design Mate", status: "completed",
    createdAt: objective.createdAt, updatedAt: objective.createdAt,
    request: { id: runId, domain: "creative", createdAt: objective.createdAt,
      originalMessage: "Design", intendedOutcome: "Checkout directions",
      doneWhen: ["Both rendered"], objectiveId: objective.id, contextRefs: sources },
    transport: { kind: "native", requestId: runId },
    result: {
      format: "structured", brief: "", chat: "", recommendation: { action: "", reasoning: "", confidence: 0 },
      detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [],
      artifacts: [receipt.path], specialistOutputs: [], raw: [], informationLossRisk: "low",
    },
  };
  createDomainRun(run);
  mutateObjective(objective.id, current => current && ({
    ...current, runs: [runId], status: "needs_george",
    reportIds: [...current.reportIds, "report-one"],
    waitingOn: { reportId: "report-one", kind: "run", question: "Choose a direction",
      sourceVersion: "v1", at: new Date().toISOString(), options: [] },
  }));
  return { objectiveId: objective.id, runId, folder, source, receipt };
}

describe("source-authorized real version comparison", () => {
  it("returns only immutable metadata for two actual versions with one director recommendation", () => {
    const created = setup();
    const review = projectOwnedDesignReview({ objectiveId: created.objectiveId, sessionId: "window:12345678" });
    expect(review).toMatchObject({
      schema: "flyd.design-review.v1", objectiveId: created.objectiveId, runId: created.runId,
      state: "reviewable", recommendation: { version: 2, provenance: "creative-director" },
      variants: [{ version: 1, name: "Quiet" }, { version: 2, name: "Expressive" }],
      reportId: "report-one",
    });
    expect(review?.canBuild).toBe(false);
    expect(review?.variants[0]?.desktop?.artifactId).toContain(":v1:desktop:");
    const json = JSON.stringify(review);
    expect(json).not.toContain(created.folder);
    expect(json).not.toContain(created.source);
    expect(json).not.toContain("relativePath");
    const art = readOwnedDesignArtifact({runId:created.runId,
      artifactId:review!.variants[0]!.desktop!.artifactId,sessionId:"window:12345678"});
    expect(art?.bytes).toEqual(PNG);
  });
  it("refuses foreign session and project, bad manifest bytes, and revoked source without cached copies", () => {
    const created = setup("Client A");
    const read = (sessionId: string, activeProject?: string) =>
      projectOwnedDesignReview({objectiveId:created.objectiveId,sessionId,...(activeProject?{activeProject}:{})});
    expect(read("window:12345678", "Client A")?.variants).toHaveLength(2);
    expect(read("window:abcdefgh", "Client A")).toBeNull();
    expect(read("window:12345678", "Client B")).toBeNull();
    writeFileSync(join(created.folder, "review", "v2-desktop.png"), Buffer.from("changed"));
    expect(read("window:12345678", "Client A")).toBeNull();
    writeFileSync(join(created.folder, "review", "v2-desktop.png"), PNG);
    rmSync(created.source);
    expect(read("window:12345678", "Client A")).toBeNull();
    writeFileSync(created.source, PNG);
    expect(read("window:12345678", "Client A")).not.toBeNull();
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); } finally { store.close(); }
    expect(read("window:12345678", "Client A")).toBeNull();
  });
});


describe("native visual feedback moves a real Design Mate objective forward", () => {
  beforeEach(() => { vi.stubEnv("FLYD_COS", "1"); });
  afterEach(() => { vi.unstubAllEnvs(); });
  const submitted = (objectiveId: string, runId: string, manifestDigest: string) => ({
    session: "window:12345678", objectiveId, reportId: "report-one", runId,
    briefRevision: 0, manifestDigest, labRound: 1,
    submissionId: "review-note-001", version: 2, kind: "revise" as const,
    notes: [{ version: 2, device: "desktop" as const, x: 25, y: 50, text: "Simplify the header" }],
    draft: "Keep the original type scale",
  });

  it("accepts one real annotated correction, opens one CoS-owned follow-up and survives replay", async () => {
    const created = setup();
    const actual = projectOwnedDesignReview({ objectiveId: created.objectiveId, sessionId: "window:12345678" })!;
    const payload = submitted(created.objectiveId, created.runId, actual.manifestDigest);
    const first = await submitNativeDesignFeedback(payload);
    expect(first.status).toBe("completed");
    expect(readObjective(created.objectiveId)?.nativeDesignFeedback?.state).toBe("completed");
    const newRuns = listDomainRuns().filter(run => run.request.parentRequestId === created.runId);
    expect(newRuns).toHaveLength(1);
    expect(newRuns[0]?.request.originalMessage).toContain("Simplify the header");
    expect(newRuns[0]?.request.originalMessage).toContain("V2");
    const child = readObjective(followupObjectiveId(newRuns[0]!.id))!;
    expect(child).toMatchObject({
      status: "working", runs: [newRuns[0]!.id],
      origin: { sessionId: "window:12345678" },
    });
    const same = await submitNativeDesignFeedback(payload);
    expect(same.status).toBe("completed");
    expect(listDomainRuns().filter(run => run.request.parentRequestId === created.runId)).toHaveLength(1);
    const competing = await submitNativeDesignFeedback({ ...payload,
      submissionId: "review-note-002" });
    expect(competing.status).toBe("busy");
    // A crash after the follow-up was created but before the receipt was
    // settled must not create another lab on recovery.
    mutateObjective(created.objectiveId, current => current && current.nativeDesignFeedback ? ({
      ...current, nativeDesignFeedback: { ...current.nativeDesignFeedback, state: "pending" },
    }) : null);
    expect((await replayNativeDesignFeedback(created.objectiveId)).status).toBe("completed");
    expect(listDomainRuns().filter(run => run.request.parentRequestId === created.runId)).toHaveLength(1);
  });

  it("never writes for a foreign session, changed manifest, invalid annotation or erased source", async () => {
    const created = setup();
    const actual = projectOwnedDesignReview({ objectiveId: created.objectiveId, sessionId: "window:12345678" })!;
    const payload = submitted(created.objectiveId, created.runId, actual.manifestDigest);
    expect((await submitNativeDesignFeedback({ ...payload, session: "window:abcdefgh" })).status).toBe("stale");
    expect((await submitNativeDesignFeedback({ ...payload, manifestDigest: "e".repeat(64) })).status).toBe("stale");
    expect((await submitNativeDesignFeedback({ ...payload,
      notes: [{ ...payload.notes[0]!, x: 120 }] })).status).toBe("invalid");
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); } finally { store.close(); }
    expect((await submitNativeDesignFeedback(payload)).status).toBe("stale");
    expect(listDomainRuns().filter(run => run.request.parentRequestId === created.runId)).toHaveLength(0);
    expect(readObjective(created.objectiveId)?.nativeDesignFeedback).toBeUndefined();
  });

  it("keeps the decision and asks where to build when the pick has no project", async () => {
    const created = setup();
    const actual = projectOwnedDesignReview({ objectiveId: created.objectiveId, sessionId: "window:12345678" })!;
    const pick = { ...submitted(created.objectiveId, created.runId, actual.manifestDigest), kind: "pick" as const, notes: [], draft: "" };
    const answer = await submitNativeDesignFeedback(pick);
    expect(answer.status).toBe("needs_project");
    const waiting = readObjective(created.objectiveId)!;
    expect(waiting.waitingOn?.question).toContain("You picked V2 · Expressive. Which project");
    expect(readCosObjectiveChat("window:12345678").some(m => m.id === "cos:offer:" + created.objectiveId + ":report-one" && !m.designReview)).toBe(true);
    expect(await chooseNativeProject(created.objectiveId, "no idea yet")).toBeNull();
    expect(listDomainRuns().filter(run => run.request.parentRequestId === created.runId)).toHaveLength(0);
  });

  it("gives the choice back after a failure and takes a new answer", async () => {
    const created = setup();
    const actual = projectOwnedDesignReview({ objectiveId: created.objectiveId, sessionId: "window:12345678" })!;
    const payload = submitted(created.objectiveId, created.runId, actual.manifestDigest);
    // A round that did not start leaves the receipt and no follow-up.
    mutateObjective(created.objectiveId, current => current && ({
      ...current, nativeDesignFeedback: {
        session: payload.session, reportId: payload.reportId, runId: payload.runId,
        briefRevision: 0, manifestDigest: payload.manifestDigest, labRound: 1,
        submissionId: payload.submissionId, digest: "0".repeat(64), kind: "revise", version: 2,
        notes: payload.notes, draft: "", at: new Date().toISOString(),
        state: "failed", result: "I couldn't start that: no login",
      },
    }));
    const offer = readCosObjectiveChat("window:12345678").find(m => m.id === "cos:offer:" + created.objectiveId + ":report-one");
    expect(offer?.text).toContain("didn't start");
    const again = await submitNativeDesignFeedback({ ...payload, submissionId: "review-note-002" });
    expect(again.status).toBe("completed");
  });
});

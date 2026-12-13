import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { openObjective } from "../cos/objectives.js";
import { createDomainRun } from "../store.js";
import { makeDesignArtifactManifest } from "../design-artifacts.js";
import { readOwnedDesignArtifact } from "../design-artifact-access.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { DomainRun } from "../types.js";

let dir: string;
const saved = {
  labs: process.env.FLYD_LABS_DIR, command: process.env.FLYD_COMMAND_DIR,
  flyd: process.env.FLYD_DIR,
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-owned-design-"));
  process.env.FLYD_LABS_DIR = join(dir, "labs");
  process.env.FLYD_COMMAND_DIR = join(dir, "command");
  process.env.FLYD_DIR = dir;
  new IntelligenceEventStore().close();
});
afterEach(() => {
  for (const [key, value] of Object.entries({
    FLYD_LABS_DIR: saved.labs, FLYD_COMMAND_DIR: saved.command, FLYD_DIR: saved.flyd,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(dir, { recursive: true, force: true });
});

describe("canonical Design Mate artifact egress", () => {
  it("reads bytes only from exact same-session, source-authorized Objective manifests", () => {
    const objective = openObjective({ words: "Design a version", flydNotes: "",
      origin: { surface: "chat", sessionId: "window:12345678" } });
    const runId = "artifact-owned-run";
    const lab = join(dir, "labs", runId);
    mkdirSync(join(lab, "review"), { recursive: true });
    writeFileSync(join(lab, "v1.html"), "<h1>Private</h1>");
    writeFileSync(join(lab, "review", "desktop.png"), "private screenshot");
    writeFileSync(join(lab, "review", "phone.png"), "phone");
    const sourceFile = join(dir, "user-source.png");
    writeFileSync(sourceFile, "attached reference");
    const sources = ["chat:original", sourceFile];
    const manifest = makeDesignArtifactManifest({
      labFolder: lab, runId, objectiveId: objective.id, sources,
      versions: [{ n: 1, name: "One", page: "v1.html",
        desktop: "review/desktop.png", phone: "review/phone.png" }],
    });
    const run = {
      id: runId, owner: "Design Mate", status: "completed",
      createdAt: objective.createdAt, updatedAt: objective.createdAt,
      request: { id: runId, domain: "creative", createdAt: objective.createdAt,
        originalMessage: "Design", intendedOutcome: "A design", doneWhen: ["Shown"],
        objectiveId: objective.id, contextRefs: sources },
      transport: { kind: "native", requestId: runId },
      result: { format: "structured", brief: "", chat: "", recommendation: { action: "", reasoning: "", confidence: 0 },
        detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [],
        evidence: [], artifacts: [manifest.path], specialistOutputs: [], raw: [],
        informationLossRisk: "low" },
    } as DomainRun;
    createDomainRun(run);
    const shot = manifest.manifest.artifacts.find(item => item.label.includes("desktop"))!;
    const input = { runId, artifactId: shot.artifactId, sessionId: "window:12345678" };
    expect(readOwnedDesignArtifact(input)?.bytes.toString()).toBe("private screenshot");
    expect(readOwnedDesignArtifact({ ...input, sessionId: "window:FOREIGN" })).toBeNull();
    expect(readOwnedDesignArtifact({ ...input, artifactId: "unknown" })).toBeNull();
    rmSync(sourceFile);
    expect(readOwnedDesignArtifact(input)).toBeNull();
    writeFileSync(sourceFile, "attached reference");
    expect(readOwnedDesignArtifact(input)?.bytes.toString()).toBe("private screenshot");
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); } finally { store.close(); }
    expect(readOwnedDesignArtifact(input)).toBeNull();
  });
});

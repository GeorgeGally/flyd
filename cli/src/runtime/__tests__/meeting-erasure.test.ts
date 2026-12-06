import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDomainRun, readDomainRun } from "../../command/store.js";
import { mutateObjective, readObjective } from "../../command/cos/objectives.js";
import { purgeMeetingPrep, readMeetingPrep, saveMeetingPrep, type MeetingPrepRecord } from "../meeting-prep.js";
import type { DomainRun } from "../../command/types.js";
import type { Objective } from "../../command/cos/types.js";

afterEach(() => vi.unstubAllEnvs());

describe("source-owned meeting erasure", () => {
  it("retention purge redacts CoS objective and specialist domain data rather than only hiding the chat card", () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-meeting-erase-"));
    const command = join(root, "command");
    vi.stubEnv("FLYD_DIR", root);
    vi.stubEnv("FLYD_COMMAND_DIR", command);
    vi.stubEnv("FLYD_BACKGROUND_JOBS_DIR", join(root, "jobs"));
    const id = "obj-meeting-" + "a".repeat(24);
    const key = "b".repeat(40);
    try {
      const source: Objective = {
        id, revision: 0, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
        origin: { surface: "agenda", sessionId: "conversation" }, words: "Research Acme Labs",
        flydNotes: "Source only", status: "working", contextRefs: ["meeting-prep:" + key],
        general: true, reportIds: [], runs: [],
      };
      mutateObjective(id, () => source, command);
      const priorId = "obj-meeting-" + "c".repeat(24);
      const unrelatedId = "obj-meeting-" + "d".repeat(24);
      mutateObjective(priorId, () => ({ ...source, id: priorId, words: "Earlier attempted research Acme Labs" }), command);
      mutateObjective(unrelatedId, () => ({ ...source, id: unrelatedId,
        words: "Another customer research", contextRefs: ["meeting-prep:" + "e".repeat(40)] }), command);
      const run: DomainRun = {
        id: "domain-meeting-erasure", owner: "Librarian", status: "completed",
        createdAt: source.createdAt, updatedAt: source.updatedAt,
        transport: { kind: "native", requestId: "domain-meeting-erasure" },
        request: {
          id: "domain-meeting-erasure", domain: "knowledge", source: "chat",
          createdAt: source.createdAt, originalMessage: "Research Acme Labs",
          intendedOutcome: "Find Acme Labs discussion", doneWhen: ["Dated URL"],
          objectiveId: id,
        },
      };
      createDomainRun(run, command);
      const row: MeetingPrepRecord = {
        key, status: "ready", title: "Call with Acme Labs", target: "Acme Labs",
        startsAt: "2026-12-02T10:00:00Z", eventRevision: "revision-1",
        objectiveId: id, result: "Public discussion mentioning Acme Labs",
        createdAt: source.createdAt, updatedAt: source.updatedAt,
      };
      saveMeetingPrep(key, () => row, command);
      const deleted = purgeMeetingPrep(command, new Date("2026-12-20T00:00:00Z"));
      expect(deleted).toBe(1);
      expect(readMeetingPrep(key, command)).toBeNull();
      expect(readObjective(id, command)?.words).toBe("[Source-erased Google meeting research]");
      expect(readObjective(id, command)?.brief).toBeUndefined();
      expect(readObjective(priorId, command)?.words).toBe("[Source-erased Google meeting research]");
      expect(readObjective(unrelatedId, command)?.words).toBe("Another customer research");
      expect(readDomainRun(run.id, command)?.request.originalMessage).toBe("[source erased]");
      expect(readDomainRun(run.id, command)?.result).toBeUndefined();
      expect(readDomainRun(run.id, command)?.status).toBe("cancelled");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

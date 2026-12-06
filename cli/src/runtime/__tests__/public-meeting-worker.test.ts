import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jobEvents, startBackgroundJob, resumeBackgroundJobs, listJobs } from "../background-jobs.js";

describe("source-isolated meeting worker", () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it("never invokes the general personal-memory agent when source consent is absent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-source-only-"));
    vi.stubEnv("FLYD_DIR", dir);
    const generalAgent = vi.fn(async () => "should never run");
    const generalChecker = vi.fn(async () => "should never check");
    try {
      const job = new Promise<{ id: string; status: string; result: string }>(resolve => {
        const listener = (result: { id: string; status: string; result: string }) => {
          jobEvents.off("done", listener);
          resolve(result);
        };
        jobEvents.on("done", listener);
      });
      const id = startBackgroundJob({
        task: "Read public evidence for Acme Labs", doneWhen: ["Public evidence includes URL"],
        objectiveId: "obj-public-fixture", background: true,
        publicMeeting: { sourceKey: "0".repeat(40), target: "Acme Labs", eventRevision: "revision-1" },
      }, { dir, run: generalAgent, verify: generalChecker });
      const result = await job;
      expect(result.id).toBe(id);
      expect(result.status).toBe("failed");
      expect(result.result).toContain("source erased or superseded");
      expect(generalAgent).not.toHaveBeenCalled();
      expect(generalChecker).not.toHaveBeenCalled();
      expect(listJobs(dir).find(item => item.id === id)?.status).toBe("failed");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a resumed source-only job cannot fall back to an injected general agent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-restart-source-only-"));
    vi.stubEnv("FLYD_DIR", dir);
    const generalAgent = vi.fn(async () => "unsafe");
    try {
      const previous = new Promise<{ id: string; status: string }>(resolve => {
        const listener = (result: { id: string; status: string }) => {
          jobEvents.off("done", listener);
          resolve(result);
        };
        jobEvents.on("done", listener);
      });
      startBackgroundJob({
        task: "Public discussion for Acme Labs", doneWhen: ["Source coverage"],
        objectiveId: "obj-public-fixture", background: true,
        publicMeeting: { sourceKey: "0".repeat(40), target: "Acme Labs", eventRevision: "revision-1" },
      }, { dir, run: generalAgent });
      await previous;
      // The persisted contract keeps the privacy marker. A replay sees the same marker;
      // even if a generic runner is provided, the source-only execution override wins.
      const stored = listJobs(dir)[0];
      expect(stored?.contract.publicMeeting?.target).toBe("");
      expect(stored?.contract.task).toBe("[Source-erased meeting research]");
      expect(generalAgent).not.toHaveBeenCalled();
      expect(resumeBackgroundJobs({ dir, isAlive: () => false, run: generalAgent })).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

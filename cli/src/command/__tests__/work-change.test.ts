import { mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { watchPersistedWorkChanges } from "../work-change.js";

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("cross-process persisted wake hints", () => {
  it("wakes on substantive Objective and run changes, but not a heartbeat or a temporary file", async () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-disk-wake-"));
    mkdirSync(join(dir, "objectives"));
    mkdirSync(join(dir, "runs"));
    const changed = vi.fn();
    const stop = watchPersistedWorkChanges(changed, dir);
    const save = (type: "objectives" | "runs", filename: string, payload: unknown) => {
      const folder = join(dir!, type);
      // The canonical writer commits by rename after a complete temp write.
      writeFileSync(join(folder, filename + ".tmp"), JSON.stringify(payload));
      renameSync(join(folder, filename + ".tmp"), join(folder, filename));
    };
    try {
      save("objectives", "obj-test.json", { id: "obj-test", status: "working", plan: [] });
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1), { timeout: 3000 });
      save("objectives", "obj-test.json", { id: "obj-test", status: "working", plan: [],
        revision: 2, updatedAt: "later", claim: { pid: 900, at: "later" } });
      // Same state: a claim heartbeat must not cause a wake loop.
      await new Promise(resolve => setTimeout(resolve, 120));
      expect(changed).toHaveBeenCalledTimes(1);
      save("objectives", "obj-test.json", { id: "obj-test", status: "needs_george",
        plan: [], waitingOn: { reportId: "one" } });
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2), { timeout: 3000 });

      save("runs", "job-1.json", { status: "working", request: { objectiveId: "obj-test" } });
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(3), { timeout: 3000 });
      save("runs", "job-1.json", { status: "working", request: { objectiveId: "obj-test" },
        updatedAt: "just now" });
      await new Promise(resolve => setTimeout(resolve, 120));
      expect(changed).toHaveBeenCalledTimes(3);
      save("runs", "job-1.json", { status: "completed", request: { objectiveId: "obj-test" },
        result: { brief: "Result completed." } });
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(4), { timeout: 3000 });
    } finally { stop(); }
  });
});

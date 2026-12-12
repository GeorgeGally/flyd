import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const root = resolve(process.cwd(), "scripts/design-journeys.mjs");
const temps: string[] = [];
afterEach(() => {
  for (const folder of temps.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("opt-in local browser journeys", () => {
  it("reports not_run instead of pretending a missing input or browser is a pass", () => {
    const result = spawnSync(process.execPath, [root], { encoding: "utf8" });
    expect(result.status).toBe(1);
    const data = JSON.parse(result.stdout);
    expect(data).toMatchObject({
      schema: "flyd.design-journey.v1", overall: "not_run",
      conditions: { externalRequests: "blocked", simulatedUsers: true,
        realUserProof: false, macNativeProof: false },
    });
    expect(data.checks).toEqual([expect.objectContaining({ status: "unavailable" })]);
  });

  it("writes an auditable offline receipt when a selected HTML is unavailable", () => {
    const folder = mkdtempSync(join(tmpdir(), "flyd-journey-test-"));
    temps.push(folder);
    const out = join(folder, "receipts");
    const process = spawnSync(globalThis.process.execPath,
      [root, join(folder, "missing.html"), "--out", out], { encoding: "utf8" });
    expect(process.status).toBe(1);
    const data = JSON.parse(readFileSync(join(out, "journey.json"), "utf8"));
    expect(data.overall).toBe("not_run");
    expect(data.checks[0].status).toBe("unavailable");
    expect(data.screenshots).toEqual([]);
  });
});

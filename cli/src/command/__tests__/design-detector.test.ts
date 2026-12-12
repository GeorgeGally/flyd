import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const tool = resolve(process.cwd(), "scripts/design-detector.mjs");
const folders: string[] = [];
afterEach(() => folders.splice(0).forEach(path => rmSync(path, { recursive: true, force: true })));

function setup(status: number) {
  const dir = mkdtempSync(join(tmpdir(), "flyd-detector-test-"));
  folders.push(dir);
  const target = join(dir, "index.html");
  writeFileSync(target, "<html><body>Test</body></html>");
  const bin = join(dir, "fake-detector");
  writeFileSync(bin, `#!/usr/bin/env node
if (process.argv[2] !== "detect" || process.argv[3] !== "--json") process.exit(5);
process.stdout.write(JSON.stringify({ findings: [{ rule: "sample" }], inheritedSecret: Boolean(process.env.FLYD_TEST_SECRET) }));
process.exit(${status});
`);
  chmodSync(bin, 0o700);
  return { dir, target, bin };
}

describe("explicit deterministic detector adapter", () => {
  it("refuses installation or execution without explicit consent", () => {
    const { target, bin } = setup(0);
    const result = spawnSync(process.execPath, [tool, target], {
      encoding: "utf8", env: { ...process.env, IMPECCABLE_BIN: bin, IMPECCABLE_ALLOW_LOCAL_TOOL: "0" },
    });
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      schema: "flyd.design-detector.v1", outcome: "unavailable",
    });
  });

  it.each([{ exit: 0, outcome: "pass" }, { exit: 2, outcome: "findings" }, { exit: 1, outcome: "unavailable" }])(
    "preserves tool exit $exit as $outcome rather than conflating scan failure and clean",
    ({ exit, outcome }) => {
      const { dir, target, bin } = setup(exit);
      const result = spawnSync(process.execPath, [tool, target, "--out", join(dir, "out")], {
        encoding: "utf8", env: { ...process.env, FLYD_TEST_SECRET: "do-not-leak", IMPECCABLE_BIN: bin, IMPECCABLE_ALLOW_LOCAL_TOOL: "1" },
      });
      expect(result.status).toBe(exit);
      const payload = JSON.parse(result.stdout);
      expect(payload.outcome).toBe(outcome);
      expect(payload.proof).toMatchObject({ realUser: false, macNative: false });
      if (exit !== 1) {
        expect(payload.rawEvidence.sha256).toMatch(/^[0-9a-f]{64}$/);
        const raw = JSON.parse(readFileSync(join(dir, "out", "detector.json"), "utf8"));
        expect(raw.findings).toHaveLength(1);
        expect(raw.inheritedSecret).toBe(false);
      } else {
        expect(payload.rawEvidence).toBeNull();
      }
    },
  );
});

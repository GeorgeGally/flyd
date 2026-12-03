import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { resolveFlydDir } from "../flyd-dir.js";

describe("resolveFlydDir", () => {
  const previousDir = process.env.FLYD_DIR;
  const previousCwd = process.cwd();
  let scratch = "";
  afterEach(() => {
    process.chdir(previousCwd);
    if (previousDir === undefined) delete process.env.FLYD_DIR;
    else process.env.FLYD_DIR = previousDir;
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = "";
  });

  it("uses ~/.flyd even when the working directory holds a .flyd", () => {
    scratch = mkdtempSync(join(tmpdir(), "flyd-dir-"));
    mkdirSync(join(scratch, ".flyd"));
    process.chdir(scratch);
    delete process.env.FLYD_DIR;
    expect(resolveFlydDir()).toBe(join(homedir(), ".flyd"));
  });

  it("honours an explicit FLYD_DIR", () => {
    process.env.FLYD_DIR = "  /tmp/flyd-explicit  ";
    expect(resolveFlydDir()).toBe(resolve("/tmp/flyd-explicit"));
  });
});

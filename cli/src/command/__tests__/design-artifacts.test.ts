import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inspectDesignArtifactManifest, makeDesignArtifactManifest } from "../design-artifacts.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-artifacts-"));
  mkdirSync(join(dir, "review"), { recursive: true });
  writeFileSync(join(dir, "v1.html"), "<!doctype html><h1>Version one</h1>");
  writeFileSync(join(dir, "review", "desktop.png"), "desktop screenshot");
  writeFileSync(join(dir, "review", "phone.png"), "mobile screenshot");
  writeFileSync(join(dir, "index.html"), "<h1>Comparison</h1>");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const make = () => makeDesignArtifactManifest({
  runId: "run-art-1", objectiveId: "obj-1", labFolder: dir,
  sources: ["chat:original", "email:private"],
  versions: [{ n: 1, name: "Version one", page: "v1.html",
    desktop: "review/desktop.png", phone: "review/phone.png" }],
  comparison: "index.html", now: () => new Date("2026-12-12T12:00:00.000Z"),
});
const read = (path: string, authorized = true) => inspectDesignArtifactManifest({
  path, expectedRunId: "run-art-1", objectiveId: "obj-1",
  sourceAuthorized: () => authorized,
});

describe("Design Mate artifact manifest is evidence, not approval", () => {
  it("hashes actual page, phone, desktop and comparison bytes without copied data", () => {
    const { path, manifest } = make();
    expect(manifest.artifacts).toHaveLength(4);
    expect(manifest.artifacts.map(x => x.kind)).toEqual(["page", "screenshot", "screenshot", "comparison"]);
    expect(manifest.artifacts.every(x => x.sourceScope === "private-local")).toBe(true);
    expect(manifest.sourceRefDigests).toHaveLength(2);
    expect(JSON.stringify(manifest)).not.toContain("email:private");
    expect(manifest.contentsDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(path).toMatch(/manifest-[a-f0-9]{24}\.json$/);
    expect(read(path)).toMatchObject({ runId: "run-art-1", objectiveId: "obj-1" });
    expect(read(path, false)).toBeNull();
  });

  it("fails closed on tampered screenshots and symlinked replacements", () => {
    const { path } = make();
    writeFileSync(join(dir, "review", "phone.png"), "tampered");
    expect(read(path)).toBeNull();
    rmSync(join(dir, "review", "phone.png"));
    symlinkSync(join(dir, "review", "desktop.png"), join(dir, "review", "phone.png"));
    expect(read(path)).toBeNull();
  });

  it("rejects mismatched run or Objective, even with matching file bytes", () => {
    const { path } = make();
    expect(inspectDesignArtifactManifest({ path, expectedRunId: "run-other",
      objectiveId: "obj-1", sourceAuthorized: () => true })).toBeNull();
    expect(inspectDesignArtifactManifest({ path, expectedRunId: "run-art-1",
      objectiveId: "obj-other", sourceAuthorized: () => true })).toBeNull();
  });

  it("refuses paths outside the owning lab, including links", () => {
    const outside = join(dir, "outside.html");
    writeFileSync(outside, "inside for fixture");
    expect(() => makeDesignArtifactManifest({ labFolder: dir, runId: "run-art-1",
      versions: [{ n: 1, name: "V1", page: "../outside.html",
        desktop: "review/desktop.png", phone: "review/phone.png" }],
    })).toThrow(/missing|escaped/);
    const target = join(dir, "review", "desktop.png");
    rmSync(target);
    symlinkSync(join(dir, "v1.html"), target);
    expect(() => make()).toThrow(/regular file/);
  });

  it("does not mutate older immutable evidence if a new version changes", () => {
    const one = make();
    const body = readFileSync(one.path, "utf8");
    writeFileSync(join(dir, "v1.html"), "<h1>Second revision</h1>");
    const two = make();
    expect(two.path).not.toBe(one.path);
    expect(readFileSync(one.path, "utf8")).toBe(body);
    expect(read(one.path)).toBeNull(); // Old manifest cannot attest changed bytes.
    expect(read(two.path)).not.toBeNull();
  });
});

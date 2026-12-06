import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assessCorroboration, correctionFingerprint, observeRepeatedSkillCorrection, readSkillRepetitions } from "../repeated-corrections.js";

let dir: string, file: string;
const seen = new Set(["event:one", "event:two", "event:three"]);
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-repeat-learning-")); file = join(dir, "repetition.json"); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
const skillName = "design-director", correction = "Avoid that supersaturated plastic render for this specific design";
const observe = (interactionId: string, sourceRefs: string[]) => observeRepeatedSkillCorrection({
  skillName, correction, interactionId, sourceRefs,
}, { path: file, validRef: ref => seen.has(ref) });

describe("source-linked skill correction corroboration", () => {
  it("one observation never becomes a durable skill lesson; two distinct ones may propose but not promote", () => {
    const first = observe("interaction-a", ["event:one"]);
    expect(first.corroborated).toBe(false);
    expect(first.count).toBe(1);
    expect(observe("interaction-a", ["event:one"]).count).toBe(1);
    const second = observe("interaction-b", ["event:two"]);
    expect(second.corroborated).toBe(true);
    expect(second.originalRefs).toEqual(["event:one", "event:two"]);
    expect(observe("interaction-c", ["event:three"]).count).toBe(3);
    const ledger = readSkillRepetitions(file);
    expect(JSON.stringify(ledger)).not.toContain("plastic render");
    expect(JSON.stringify(ledger)).toContain("event:one");
  });

  it("revoking the original evidence removes its active corroboration", () => {
    observe("interaction-a", ["event:one"]);
    observe("interaction-b", ["event:two"]);
    const revised = observeRepeatedSkillCorrection({
      skillName, correction, interactionId: "interaction-c", sourceRefs: ["event:three"],
    }, { path: file, validRef: ref => ref === "event:three" });
    expect(revised.corroborated).toBe(false);
    expect(revised.count).toBe(1);
    expect(revised.originalRefs).toEqual(["event:three"]);
  });

  it("does not turn an old rejection into a universal taste rule or accept secrets", () => {
    expect(correctionFingerprint(skillName, "API key sk-secret what was used")).toBeNull();
    expect(correctionFingerprint(skillName, correction)).toBe(
      correctionFingerprint(skillName, correction + "!!"));
    expect(correctionFingerprint("other-skill", correction)).not.toBe(correctionFingerprint(skillName, correction));
    expect(assessCorroboration([{ interactionId: "interaction-a", sourceRefs: ["event:one"], seenAt: new Date().toISOString() }], () => true).corroborated).toBe(false);
  });
});

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { bundledSkillsDir, filteredSkillLessonText, importSkill, loadSkills, parseSkill, purgeRevokedSkillLessons, seedSkills, skillPromptBlock } from "../skills.js";

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "flyd-skills-")); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

describe("skills", () => {
  it("seeds the bundled skills once, and one he deletes stays deleted", () => {
    const added = seedSkills(home, bundledSkillsDir());
    expect(added.sort()).toEqual(["chase-payment", "design-lab", "launch-plan", "plan-week", "prioritize", "research-brief", "write-message"]);
    expect(loadSkills(home).find((skill) => skill.name === "chase-payment")?.description).toMatch(/^Getting money George is owed paid/);
    rmSync(join(home, "prioritize"), { recursive: true });
    expect(seedSkills(home, bundledSkillsDir())).toEqual([]);
    expect(loadSkills(home).map((skill) => skill.name)).not.toContain("prioritize");
  });

  it("imports one of his own skills, and refuses one without a description", () => {
    const claude = join(home, "claude");
    mkdirSync(join(claude, "copywriting"), { recursive: true });
    writeFileSync(join(claude, "copywriting", "SKILL.md"), "---\nname: copywriting\ndescription: Writing marketing copy\n---\n\nLead with the benefit.\n");
    mkdirSync(join(claude, "bare"), { recursive: true });
    writeFileSync(join(claude, "bare", "SKILL.md"), "---\nname: bare\n---\nbody\n");
    const target = join(home, "flyd");
    expect(importSkill("copywriting", target, [claude]).path).toBe(join(target, "copywriting", "SKILL.md"));
    expect(loadSkills(target).map((skill) => skill.name)).toEqual(["copywriting"]);
    expect(() => importSkill("bare", target, [claude])).toThrow(/no name\/description/);
    expect(() => importSkill("missing", target, [claude])).toThrow(/No skill named missing/);
  });

  it("loads evaluated lessons only while canonical original evidence is still consented", () => {
    vi.stubEnv("FLYD_DIR", home);
    const path = join(home, "skills", "research-brief");
    mkdirSync(path, { recursive: true });
    const store = new IntelligenceEventStore();
    const source = store.append({
      pathKind: "interface", kind: "observation", sourceId: "cos.job_history",
      consent: { grantedAt: "2026-12-04T00:00:00Z", scopes: ["job-history"] },
      retentionClass: "local_default", payloadClassification: "operational",
      provenance: "test", idempotencyKey: "source", payload: { correction: "Need publication dates" },
    })!;
    const id = "00000000-0000-4000-8000-000000000001";
    const block = "<!-- flyd-evaluated-lesson:" + id + " -->\n- 2026-12-04: Check publication dates.\n<!-- /flyd-evaluated-lesson:" + id + " -->";
    const body = "---\nname: research-brief\ndescription: Research briefs\n---\n\nUse original evidence.\n\n" + block;
    writeFileSync(join(path, "SKILL.md"), body);
    writeFileSync(join(path, ".flyd-lessons.json"), JSON.stringify([{
      proposalId: id, sourceRefs: ["event:" + source.sequence],
      blockHash: createHash("sha256").update(block).digest("hex"),
    }]));
    expect(loadSkills(join(home, "skills"))[0].body).toContain("Check publication dates.");
    store.eraseSource("cos.job_history");
    expect(loadSkills(join(home, "skills"))[0].body).not.toContain("Check publication dates.");
    expect(purgeRevokedSkillLessons(join(home, "skills"), store)).toEqual({ removed: 1, filesChanged: 1 });
    const onDisk = readFileSync(join(path, "SKILL.md"), "utf8");
    expect(onDisk).not.toContain("Check publication dates.");
    expect(onDisk).toContain("Use original evidence.");
    expect(purgeRevokedSkillLessons(join(home, "skills"), store)).toEqual({ removed: 0, filesChanged: 0 });
    expect(filteredSkillLessonText(body, [], () => true)).not.toContain("Check publication dates.");
    store.close();
  });

  it("clears orphaned private backups and a dead process lock without touching the authored skill", () => {
    const skillsRoot = join(home, "skills");
    const dir = join(skillsRoot, "research-brief");
    mkdirSync(dir, { recursive: true });
    const target = join(dir, "SKILL.md");
    const original = "---\\nname: research-brief\\ndescription: Research\\n---\\n\\nUser-authored instructions.\\n";
    writeFileSync(target, original);
    const backup = target + ".flyd-backup-11111111-1111-4111-8111-111111111111";
    writeFileSync(backup, "<!-- flyd-evaluated-lesson:22222222-2222-4222-8222-222222222222 -->\\nPrivate lesson\\n");
    const lock = target + ".flyd-promoting.lock";
    mkdirSync(lock);
    writeFileSync(join(lock, "owner.json"), JSON.stringify({ pid: 9999999, startedAt: "2000-01-01T00:00:00Z" }));
    expect(existsSync(backup)).toBe(true);
    expect(purgeRevokedSkillLessons(skillsRoot)).toEqual({ removed: 0, filesChanged: 0 });
    expect(existsSync(backup)).toBe(false);
    expect(existsSync(lock)).toBe(false);
    expect(readFileSync(target, "utf8")).toBe(original);
  });

  it("parses the SKILL.md format and renders the know-how for one turn", () => {
    const skill = parseSkill('---\nname: "chase-payment"\ndescription: Getting money paid\n---\n\n# Chase\n1. Facts first.', "/x/SKILL.md");
    expect(skill).toEqual({ name: "chase-payment", description: "Getting money paid", body: "# Chase\n1. Facts first.", path: "/x/SKILL.md" });
    expect(skillPromptBlock(skill!)).toBe("## How to do this well (chase-payment)\n# Chase\n1. Facts first.");
    expect(parseSkill("no frontmatter", "/x")).toBeNull();
  });
});

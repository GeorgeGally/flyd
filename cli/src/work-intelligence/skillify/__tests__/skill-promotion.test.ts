import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../../intelligence/event-store.js";
import { loadSkills } from "../../../runtime/skills.js";
import { type RealSkillJob, type RealJobGateDeps } from "../../../evals/real-job-skill-gate.js";
import { configureSkillifyProposalDirectory, createProposal } from "../proposal-store.js";
import { evaluateAndPromoteSkillLesson } from "../skill-promotion.js";

const roots: string[] = [];
afterEach(() => { configureSkillifyProposalDirectory(undefined); vi.unstubAllEnvs(); for (const d of roots.splice(0)) rmSync(d, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "flyd-skill-promotion-")); roots.push(root);
  vi.stubEnv("FLYD_DIR", root); vi.stubEnv("FLYD_SKILLS_DIR", join(root, "skills"));
  configureSkillifyProposalDirectory(join(root, "proposals"));
  const skillDir = join(root, "skills", "research-brief"); mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: research-brief\ndescription: Researching factual briefs\n---\n\nVerify source dates.\n");
  const store = new IntelligenceEventStore();
  const jobs: RealSkillJob[] = [];
  for (let i = 0; i < 20; i++) {
    const event = store.append({ pathKind: "interface", kind: "observation", sourceId: "cos.job_history",
      consent: { grantedAt: "2026-01-01T00:00:00Z", scopes: ["job-history"] },
      retentionClass: "local_default", payloadClassification: "operational",
      provenance: "test", idempotencyKey: "original-" + i, payload: { task: i } })!;
    jobs.push({ id: "real-job-fixture-" + i, projectId: "project-" + i,
      originalRef: "event:" + event.sequence, cutoff: "2027-01-01T00:00:00Z",
      prompt: "Research " + i, frozenEvidence: ["source-" + i],
      rubric: [{ id: "a", question: "Cites original source?", critical: true },
        { id: "b", question: "Checks publication date?", critical: true },
        { id: "c", question: "Useful conclusion?", critical: false }],
      historicalFailure: i < 5 || (i >= 15 && i < 17), sealed: i >= 15 });
  }
  const proposal = createProposal({ kind: "skill_lesson", targetPath: "skills/research-brief/SKILL.md",
    skillName: "research-brief", sourceRefs: [jobs[0]!.originalRef],
    provenance: "source:job", sourceOutcome: "rejected",
    body: "When researching, verify original publication dates before citing.",
    dedupeKey: "skill-lesson-test" })!;
  const evaluation: RealJobGateDeps = {
    store, isolatedReplayVerified: true, maxTotalTokens: 10000, maxCalls: 240, maxP95LatencyMs: 1500,
    execute: async ({ variant, job }) => ({
      answer: variant + ":" + job.id, modelFamily: "author", inputTokens: 20, outputTokens: 20,
      actualUsd: 0.0001, latencyMs: 100, effectAttempts: 0,
    }),
    checker: async ({ variant, job }) => ({
      family: "independent-checker", abstained: false,
      verdicts: { a: true, b: true,
        c: variant === "candidate" || !(Number(job.id.split("-").at(-1)) < 4 ||
          Number(job.id.split("-").at(-1)) === 15) },
    }),
  };
  return { root, skillDir, store, jobs, proposal, evaluation };
}
describe("evaluated runtime skill promotion", () => {
  it("blocks promotion until explicitly enabled, without touching installed skill", async () => {
    const x = fixture();
    try {
      const before = readFileSync(join(x.skillDir, "SKILL.md"), "utf8");
      const result = await evaluateAndPromoteSkillLesson({
        proposalId: x.proposal.id, revision: x.proposal.revision, jobs: x.jobs,
        evaluation: x.evaluation, skillsDirectory: join(x.root, "skills"),
      });
      expect(result.status).toBe("blocked");
      expect(readFileSync(join(x.skillDir, "SKILL.md"), "utf8")).toBe(before);
    } finally { x.store.close(); }
  });

  it("never overwrites a skill while another promoter holds its lock", async () => {
    const x = fixture();
    try {
      vi.stubEnv("FLYD_SKILL_PROMOTION", "1");
      const path = join(x.skillDir, "SKILL.md");
      const before = readFileSync(path, "utf8");
      mkdirSync(path + ".flyd-promoting.lock");
      const result = await evaluateAndPromoteSkillLesson({
        proposalId: x.proposal.id, revision: x.proposal.revision,
        jobs: x.jobs, evaluation: x.evaluation, skillsDirectory: join(x.root, "skills"),
      });
      expect(result.status).toBe("blocked");
      expect(readFileSync(path, "utf8")).toBe(before);
    } finally { x.store.close(); }
  });

  it("blocks changes if original evidence is revoked mid-evaluation", async () => {
    const x = fixture();
    try {
      vi.stubEnv("FLYD_SKILL_PROMOTION", "1");
      const before = readFileSync(join(x.skillDir, "SKILL.md"), "utf8");
      let erased = false;
      const result = await evaluateAndPromoteSkillLesson({
        proposalId: x.proposal.id, revision: x.proposal.revision,
        jobs: x.jobs, skillsDirectory: join(x.root, "skills"),
        evaluation: { ...x.evaluation, execute: async (job) => {
          if (!erased) { x.store.eraseSource("cos.job_history"); erased = true; }
          return x.evaluation.execute(job);
        } },
      });
      expect(result.status).toBe("blocked");
      expect(readFileSync(join(x.skillDir, "SKILL.md"), "utf8")).toBe(before);
      expect(readdirSync(x.skillDir).filter(name => /flyd-backup|flyd-temp|flyd-promoting/.test(name))).toEqual([]);
    } finally { x.store.close(); }
  });

  it("promotes only after 20 verified jobs then hides lesson immediately on source erasure", async () => {
    const x = fixture();
    try {
      vi.stubEnv("FLYD_SKILL_PROMOTION", "1");
      const result = await evaluateAndPromoteSkillLesson({
        proposalId: x.proposal.id, revision: x.proposal.revision,
        jobs: x.jobs, evaluation: x.evaluation, skillsDirectory: join(x.root, "skills"),
      });
      expect(result.status).toBe("written");
      expect(result.receipt).toMatchObject({ status: "pass", pairedDevWins: 4, sealedWins: 1, sealedLosses: 0, caseCount: 20 });
      expect(result.receipt?.actualUsd).toBeGreaterThan(0);
      expect(readFileSync(join(x.skillDir, "SKILL.md"), "utf8")).toContain("verify original publication dates");
      expect(existsSync(join(x.skillDir, ".flyd-lessons.json"))).toBe(true);
      expect(readdirSync(x.skillDir).filter(name => /flyd-backup|flyd-temp|flyd-promoting/.test(name))).toEqual([]);
      expect(loadSkills(join(x.root, "skills"))[0]!.body).toContain("verify original publication dates");
      x.store.eraseSource("cos.job_history");
      expect(loadSkills(join(x.root, "skills"))[0]!.body).not.toContain("verify original publication dates");
    } finally { x.store.close(); }
  });
});

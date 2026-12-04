import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { evaluateRealJobSkill, type RealSkillJob, type RealJobGateDeps } from "../real-job-skill-gate.js";

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "flyd-real-job-eval-"));
  dirs.push(dir);
  const store = new IntelligenceEventStore({ path: join(dir, "intelligence.sqlite") });
  const jobs: RealSkillJob[] = [];
  for (let i=0; i<20; i++) {
    const original = store.append({
      pathKind: "interface", kind: "observation", sourceId: "cos.job_history",
      consent: { grantedAt: "2026-01-01T00:00:00.000Z", scopes: ["job-history"] },
      retentionClass: "local_default", payloadClassification: "operational", provenance: "test:real-job",
      idempotencyKey: "test-job-" + i, payload: { original: "Job " + i },
    })!;
    jobs.push({ id: "job-" + i, projectId: "project-" + i,
      originalRef: "event:" + original.sequence, cutoff: "2027-01-01T00:00:00Z",
      prompt: "Research question " + i, frozenEvidence: ["source " + i],
      rubric: [
        { id: "dated", question: "Sources dated?", critical: true },
        { id: "cited", question: "Original facts cited?", critical: true },
        { id: "useful", question: "Concise actionable answer?", critical: false },
      ],
      historicalFailure: i < 5 || i >= 15 && i < 17, sealed: i >= 15 });
  }
  const deps: RealJobGateDeps = {
    store, isolatedReplayVerified: true, maxTotalTokens: 12000,
    maxCalls: 240, maxP95LatencyMs: 1500,
    execute: async ({ variant }) => ({
      answer: variant, modelFamily: "creator-a", inputTokens: 20, outputTokens: 20,
      actualUsd: null, latencyMs: 200, effectAttempts: 0,
    }),
    checker: async ({ variant }) => ({
      family: "checker-b", abstained: false,
      verdicts: { dated: true, cited: true, useful: true },
    }),
  };
  return { jobs, deps, store };
}
describe("real-job skill promotion gate", () => {
  it("refuses insufficient or synthetic case counts before invoking the executor", async () => {
    const { jobs, deps, store } = fixture();
    try {
      await expect(evaluateRealJobSkill("research-brief", "A", "B", jobs.slice(0, 19), deps))
        .rejects.toThrow("15 real development jobs and 5 sealed real jobs");
      await expect(evaluateRealJobSkill("research-brief", "A", "B", jobs, { ...deps, isolatedReplayVerified: false }))
        .rejects.toThrow("effect-isolated");
    } finally { store.close(); }
  });

  it("does not hand sealed labels, failure history or checker rubrics to the executor", async () => {
    const { jobs, deps, store } = fixture();
    const received: Array<Record<string, unknown>> = [];
    try {
      await evaluateRealJobSkill("research-brief", "A", "B", jobs, {
        ...deps,
        execute: async ({ job, variant }) => {
          received.push(job as Record<string, unknown>);
          return {
            answer: variant, modelFamily: "creator-a", inputTokens: 20, outputTokens: 20,
            actualUsd: null, latencyMs: 200, effectAttempts: 0,
          };
        },
      });
      expect(received).toHaveLength(120);
      for (const job of received) {
        expect(Object.keys(job).sort()).toEqual(["cutoff", "frozenEvidence", "id", "prompt"]);
        expect(job).not.toHaveProperty("rubric");
        expect(job).not.toHaveProperty("sealed");
        expect(job).not.toHaveProperty("historicalFailure");
      }
    } finally { store.close(); }
  });

  it("reports unknown USD instead of fake cost; sealed no-improvement blocks promotion", async () => {
    const { jobs, deps, store } = fixture();
    try {
      const receipt = await evaluateRealJobSkill("research-brief", "A", "B", jobs, deps);
      expect(receipt).toMatchObject({
        caseCount: 20, devCases: 15, sealedCases: 5, trialsPerCase: 3,
        actualUsd: null, inputTokens: 2400, outputTokens: 2400,
        status: "fail", sealedWins: 0, pairedDevWins: 0,
      });
      expect(receipt.reasons).toContain("sealed pilot failed to improve without regressions");
    } finally { store.close(); }
  });

  it("fails closed if the checker is same-family, abstains, or original evidence was erased", async () => {
    const { jobs, deps, store } = fixture();
    try {
      await expect(evaluateRealJobSkill("research-brief", "A", "B", jobs, {
        ...deps, checker: async () => ({ family: "creator-a", verdicts: {}, abstained: false }),
      })).rejects.toThrow("Independent checker unavailable");
      store.eraseSource("cos.job_history");
      await expect(evaluateRealJobSkill("research-brief", "A", "B", jobs, deps))
        .rejects.toThrow("Missing, revoked or future original job evidence");
    } finally { store.close(); }
  });
});

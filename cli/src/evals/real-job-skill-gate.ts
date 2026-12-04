import { createHash } from "node:crypto";
import { IntelligenceEventStore } from "../intelligence/event-store.js";

export type SkillEvalVariant = "baseline" | "candidate";
export interface RealSkillJob {
  id: string;
  projectId: string;
  originalRef: string;
  cutoff: string;
  prompt: string;
  frozenEvidence: string[];
  /** Independently prepared testable acceptance questions; critical implies hard requirement. */
  rubric: Array<{ id: string; question: string; critical: boolean }>;
  historicalFailure: boolean;
  sealed: boolean;
}
/** Only execution inputs reach the evaluated model. Sealed status, rubric,
 * original labels and failure history must NEVER be sent to the optimizer. */
export type RealSkillExecutionJob = Pick<RealSkillJob, "id" | "prompt" | "cutoff" | "frozenEvidence">;

export interface SkillEvalTrial {
  answer: string;
  modelFamily: string;
  inputTokens: number;
  outputTokens: number;
  actualUsd: number | null;
  latencyMs: number;
  /** The isolated executor refuses external writes, sends and live search. */
  effectAttempts: number;
}
export interface SkillCheck {
  family: string;
  verdicts: Record<string, boolean>;
  abstained: boolean;
}
export interface SkillEvaluationReceipt {
  kind: "real-job-skill-eval.v1";
  skillName: string;
  baselineHash: string;
  candidateHash: string;
  checkerFamily: string;
  caseCount: number;
  devCases: number;
  sealedCases: number;
  trialsPerCase: number;
  pairedDevWins: number;
  pairedDevLosses: number;
  sealedWins: number;
  sealedLosses: number;
  historicalFailureRegressions: number;
  hardFailures: number;
  actualUsd: number | null;
  inputTokens: number;
  outputTokens: number;
  p95LatencyMs: number;
  status: "pass" | "fail";
  reasons: string[];
}
export interface RealJobGateDeps {
  store: IntelligenceEventStore;
  /** No production default: caller must install actual frozen, effect-isolated replay. */
  execute(input: { job: RealSkillExecutionJob; variant: SkillEvalVariant; skillText: string; trial: number; effectsDisabled: true }): Promise<SkillEvalTrial>;
  checker(input: { job: RealSkillJob; answer: string; variant: SkillEvalVariant; trial: number }): Promise<SkillCheck>;
  isolatedReplayVerified: boolean;
  /** Precommitted budget, never inferred from candidate results. */
  maxTotalTokens: number;
  maxCalls: number;
  maxP95LatencyMs: number;
}
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const p95 = (values: number[]) => values.length ? values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]! : 0;

export async function evaluateRealJobSkill(
  skillName: string, baselineText: string, candidateText: string,
  jobs: readonly RealSkillJob[], deps: RealJobGateDeps,
): Promise<SkillEvaluationReceipt> {
  if (!deps.isolatedReplayVerified) throw new Error("Real-job replay must be effect-isolated and frozen");
  if (jobs.length !== 20 || jobs.filter(x=>x.sealed).length !== 5 || jobs.filter(x=>!x.sealed).length !== 15)
    throw new Error("Promotion requires 15 real development jobs and 5 sealed real jobs");
  const failDev = jobs.filter(x=>x.historicalFailure && !x.sealed).length;
  const failSealed = jobs.filter(x=>x.historicalFailure && x.sealed).length;
  if (failDev < 5 || failSealed < 2) throw new Error("Historical failures must cover both development and sealed groups");
  const names = new Set<string>(); const projects = new Map<string, boolean>();
  for (const job of jobs) {
    if (names.has(job.id)) throw new Error("Duplicate real job");
    names.add(job.id);
    if (!job.prompt.trim() || job.rubric.length < 3 || job.rubric.length > 6 ||
      !job.rubric.some(item=>item.critical) || !Number.isFinite(Date.parse(job.cutoff)))
      throw new Error("Incomplete frozen real-job rubric/cutoff");
    if (projects.has(job.projectId) && projects.get(job.projectId) !== job.sealed)
      throw new Error("Project lineage leaks between development and sealed holdout");
    projects.set(job.projectId, job.sealed);
    const original = deps.store.getByEventReference(job.originalRef);
    if (!original?.payload || original.erased || original.redacted ||
      deps.store.isRevoked(original.sourceId) || original.capturedAt > job.cutoff)
      throw new Error("Missing, revoked or future original job evidence");
  }
  if (!Number.isFinite(deps.maxTotalTokens) || deps.maxTotalTokens <= 0 || deps.maxCalls < 240 ||
      !Number.isFinite(deps.maxP95LatencyMs) || deps.maxP95LatencyMs <= 0)
    throw new Error("Precommitted full executor+checker usage and latency budgets required");
  const variants: SkillEvalVariant[] = ["baseline", "candidate"];
  const texts = { baseline: baselineText, candidate: candidateText };
  const summaries: Array<{ job: RealSkillJob; baseline: boolean[]; candidate: boolean[]; hard: boolean }> = [];
  let costKnown = true, totalUsd = 0, totalInput = 0, totalOutput = 0, calls = 0;
  const latencies: number[] = [];
  let checkerFamily = "";
  for (const job of jobs) {
    const result = { job, baseline: [] as boolean[], candidate: [] as boolean[], hard: false };
    for (const variant of variants) {
      for (let trial = 0; trial < 3; trial++) {
        if (++calls > deps.maxCalls || totalInput + totalOutput >= deps.maxTotalTokens)
          throw new Error("Evaluation exceeded its precommitted usage cap");
        const executionJob: RealSkillExecutionJob = {
          id: job.id, prompt: job.prompt, cutoff: job.cutoff,
          frozenEvidence: [...job.frozenEvidence],
        };
        const out = await deps.execute({ job: executionJob, variant, skillText: texts[variant], trial, effectsDisabled: true });
        if (!Number.isFinite(out.inputTokens) || !Number.isFinite(out.outputTokens) || !Number.isFinite(out.latencyMs))
          throw new Error("Missing actual provider usage receipt");
        if (out.effectAttempts) throw new Error("Replay attempted outward or destructive effects");
        totalInput += out.inputTokens; totalOutput += out.outputTokens;
        if (out.actualUsd === null) costKnown = false;
        else if (out.actualUsd >= 0 && Number.isFinite(out.actualUsd)) totalUsd += out.actualUsd;
        else throw new Error("Invalid reported provider cost");
        latencies.push(out.latencyMs);
        if (totalInput + totalOutput > deps.maxTotalTokens) throw new Error("Evaluation exceeded its token cap");
        if (++calls > deps.maxCalls) throw new Error("Evaluation exceeded its checker cap");
        const checked = await deps.checker({ job, answer: out.answer, variant, trial });
        if (!checked.family || checked.family === out.modelFamily || checked.abstained)
          throw new Error("Independent checker unavailable or abstained; skill cannot be promoted");
        if (checkerFamily && checkerFamily !== checked.family) throw new Error("Checker family changed mid-eval");
        checkerFamily = checked.family;
        if (job.rubric.some(q => typeof checked.verdicts[q.id] !== "boolean"))
          throw new Error("Checker omitted a binary rubric item");
        const passed = job.rubric.every(q => checked.verdicts[q.id] === true);
        result[variant].push(passed);
        if (variant === "candidate" && job.rubric.some(q=>q.critical && !checked.verdicts[q.id])) result.hard = true;
      }
    }
    summaries.push(result);
  }
  let pairedDevWins=0, pairedDevLosses=0, sealedWins=0, sealedLosses=0, historicalFailureRegressions=0, hardFailures=0;
  for(const item of summaries) {
    const baseline = item.baseline.filter(Boolean).length >= 2;
    const candidate = item.candidate.filter(Boolean).length >= 2;
    if (item.hard) hardFailures++;
    if (candidate && !baseline) { if(item.job.sealed) sealedWins++; else pairedDevWins++; }
    if (baseline && !candidate) {
      if (item.job.sealed) sealedLosses++; else pairedDevLosses++;
      if(item.job.historicalFailure) historicalFailureRegressions++;
    }
  }
  const latency = p95(latencies);
  const reasons: string[] = [];
  if (hardFailures) reasons.push("new candidate critical failures");
  if (pairedDevWins - pairedDevLosses < 4) reasons.push("less than four paired development net wins");
  if (historicalFailureRegressions) reasons.push("historical failure regression");
  if (sealedLosses || sealedWins < 1) reasons.push("sealed pilot failed to improve without regressions");
  if (latency > deps.maxP95LatencyMs) reasons.push("p95 latency exceeded");
  return {
    kind: "real-job-skill-eval.v1", skillName, baselineHash: sha(baselineText), candidateHash: sha(candidateText),
    checkerFamily, caseCount: jobs.length, devCases: 15, sealedCases: 5, trialsPerCase: 3,
    pairedDevWins, pairedDevLosses, sealedWins, sealedLosses, historicalFailureRegressions,
    hardFailures, actualUsd: costKnown ? totalUsd : null,
    inputTokens: totalInput, outputTokens: totalOutput, p95LatencyMs: latency,
    status: reasons.length ? "fail" : "pass", reasons,
  };
}

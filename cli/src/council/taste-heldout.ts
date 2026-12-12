import { createHash } from "node:crypto";
import type { TasteRule } from "./taste.js";

/**
 * Re-plays HELD-OUT tasks with and without one candidate Taste rule.
 * Works with the already governed TASTE.md rule, never an inferred parallel
 * user profile or automatic write to memory. Requires independent judge family.
 */
export interface TasteReplay {
  id: string;
  project: string;
  sourceRef: string;
  /** New task only, not the prior correction or the expected response. */
  task: string;
}
export interface TasteReplayResult {
  taskId: string;
  project: string;
  before: "pass" | "fail" | "unverified";
  after: "pass" | "fail" | "unverified";
  sourceDigest: string;
}
export interface TasteReplayEvidence {
  schema: "flyd.taste-heldout.v1";
  candidateRuleId: string;
  generationFamily: string;
  independentJudgeFamily: string;
  cases: TasteReplayResult[];
  baselinePassed: number;
  candidatePassed: number;
  regressions: number;
  status: "pass" | "rejected" | "unverified";
  /** This says the independent simulator measured improvement, not that a live user did. */
  realUserProof: false;
}
const digest = (input: string) => createHash("sha256").update(input).digest("hex");
const family = (name: string) => name.trim().toLowerCase().split(/[-._\s/]+/)[0] ?? "";
/** Recalculate every acceptance statistic from bounded source-linked test cells,
 * never trust a model's self-reported pass flag or summary counters. */
export function verifiedTasteTransfer(evidence: TasteReplayEvidence | undefined, ruleId: string): boolean {
  if (!evidence || evidence.schema !== "flyd.taste-heldout.v1" ||
      evidence.candidateRuleId !== ruleId || evidence.status !== "pass" ||
      !family(evidence.generationFamily) || !family(evidence.independentJudgeFamily) ||
      family(evidence.generationFamily) === family(evidence.independentJudgeFamily) ||
      evidence.cases.length < 8 || evidence.cases.length > 32) return false;
  const ids = new Set(evidence.cases.map(item=>item.taskId));
  const projects = new Set(evidence.cases.map(item=>item.project));
  const sources = new Set(evidence.cases.map(item=>item.sourceDigest));
  if (ids.size !== evidence.cases.length || projects.size < 2 ||
      sources.size !== evidence.cases.length ||
      evidence.cases.some(item=>!/^[0-9a-f]{64}$/.test(item.sourceDigest) ||
        item.before === "unverified" || item.after === "unverified")) return false;
  const baseline = evidence.cases.filter(item=>item.before==="pass").length;
  const candidate = evidence.cases.filter(item=>item.after==="pass").length;
  const regressions = evidence.cases.filter(item=>item.before==="pass"&&item.after==="fail").length;
  return baseline === evidence.baselinePassed && candidate === evidence.candidatePassed &&
    regressions === 0 && regressions === evidence.regressions && candidate >= baseline+2;
}
export async function evaluateTasteHeldout(options: {
  candidate: TasteRule;
  trainingSources: readonly string[];
  heldout: readonly TasteReplay[];
  generationFamily: string;
  judgeFamily: string;
  generate(task: TasteReplay, rule?: string): Promise<string>;
  judge(task: TasteReplay, response: string): Promise<boolean | null>;
}): Promise<TasteReplayEvidence> {
  const { candidate, trainingSources, heldout, generationFamily, judgeFamily } = options;
  if (!candidate.id || !candidate.text.trim() || candidate.scope === "personal" ||
      family(generationFamily) === family(judgeFamily) ||
      !generationFamily.trim() || !judgeFamily.trim()) throw new Error("No independently reviewable scoped candidate.");
  const unique = new Set(heldout.map(x=>x.id));
  const sourceIds = new Set(heldout.map(x=>x.sourceRef));
  const taskDigests = new Set(heldout.map(x=>digest(x.task.trim().toLowerCase())));
  const projects = new Set(heldout.map(x=>x.project));
  if (heldout.length < 8 || heldout.length > 32 || unique.size !== heldout.length ||
      projects.size < 2 || sourceIds.size !== heldout.length || taskDigests.size !== heldout.length || heldout.some(item=>!item.task.trim() || !item.sourceRef ||
        trainingSources.includes(item.sourceRef) || item.id.length > 100)) {
    throw new Error("Taste transfer requires eight unique untouched tasks across two projects.");
  }
  const cases: TasteReplayResult[] = [];
  for (const task of heldout) {
    let before: TasteReplayResult["before"] = "unverified";
    let after: TasteReplayResult["after"] = "unverified";
    try {
      // Blind check order is fixed only for deterministic testability.
      // The judge receives neither "candidate" nor "baseline" labels.
      const original = await options.generate(task);
      const altered = await options.generate(task, candidate.text);
      const baselineOk = await options.judge(task, original);
      const candidateOk = await options.judge(task, altered);
      before = baselineOk === null ? "unverified" : baselineOk ? "pass" : "fail";
      after = candidateOk === null ? "unverified" : candidateOk ? "pass" : "fail";
    } catch { /* Absent models/permissions are UNVERIFIED, never clean. */ }
    cases.push({ taskId: task.id, project: task.project,
      sourceDigest: digest(task.sourceRef), before, after });
  }
  const baselinePassed = cases.filter(c=>c.before==="pass").length;
  const candidatePassed = cases.filter(c=>c.after==="pass").length;
  const regressions = cases.filter(c=>c.before==="pass"&&c.after==="fail").length;
  const complete = cases.every(c=>c.before!=="unverified"&&c.after!=="unverified");
  const status = !complete ? "unverified" :
    regressions===0 && candidatePassed >= baselinePassed+2 ? "pass" : "rejected";
  return { schema:"flyd.taste-heldout.v1",candidateRuleId:candidate.id,
    generationFamily,independentJudgeFamily:judgeFamily,cases,baselinePassed,
    candidatePassed,regressions,status,realUserProof:false };
}

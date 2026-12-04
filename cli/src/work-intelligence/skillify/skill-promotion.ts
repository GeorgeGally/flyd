import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { skillsHome, loadSkills, MAX_SKILL_CHARS, parseSkill } from "../../runtime/skills.js";
import { getProposal, updateProposalStatus } from "./proposal-store.js";
import { evaluateRealJobSkill, type RealSkillJob, type RealJobGateDeps, type SkillEvaluationReceipt } from "../../evals/real-job-skill-gate.js";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const NAME = /^[a-z0-9][a-z0-9-]{1,63}$/;
const lessonStart = (id: string) => "<!-- flyd-evaluated-lesson:" + id + " -->";
const lessonEnd = (id: string) => "<!-- /flyd-evaluated-lesson:" + id + " -->";

export interface SkillPromotionResult {
  status: "written" | "blocked" | "failed";
  reason: string;
  receipt?: SkillEvaluationReceipt;
  path?: string;
}

/** Read the exact installed skill, rejecting symlinks and model-supplied paths. */
export function installedSkillPath(skillName: string, home = skillsHome()): string | null {
  if (!NAME.test(skillName)) return null;
  if (!existsSync(home) || !lstatSync(home).isDirectory() || lstatSync(home).isSymbolicLink()) return null;
  const folder = join(home, skillName);
  const target = join(folder, "SKILL.md");
  if (!existsSync(folder) || !lstatSync(folder).isDirectory() || lstatSync(folder).isSymbolicLink() ||
    !existsSync(target) || !lstatSync(target).isFile() || lstatSync(target).isSymbolicLink()) return null;
  const resolvedHome = realpathSync(home);
  const resolvedTarget = realpathSync(target);
  if (!resolvedTarget.startsWith(resolvedHome + sep)) return null;
  return target;
}

export function candidateSkillLesson(original: string, proposalId: string, body: string, at: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(proposalId) || !Number.isFinite(Date.parse(at))) throw new Error("Invalid lesson metadata");
  const lesson = body.replace(/[\r\n]+/g, " ").trim().slice(0, 280);
  if (!lesson || /(?:password|api.?key|secret|access token|credit card)/i.test(lesson))
    throw new Error("Sensitive or empty lesson");
  const block = lessonStart(proposalId) + "\n- " + at.slice(0, 10) + ": " + lesson +
    "\n" + lessonEnd(proposalId);
  const candidate = original.trimEnd() + "\n\n" + block + "\n";
  return candidate;
}

/** Promote only in the SAME trusted process that ran the independent replay.
 * A normal Skillify confirm/Accept All cannot call this pathway.
 * No live effect is executed by this function other than its single skill file.
 */
export async function evaluateAndPromoteSkillLesson(input: {
  proposalId: string;
  revision: number;
  jobs: readonly RealSkillJob[];
  evaluation: RealJobGateDeps;
  skillsDirectory?: string;
}): Promise<SkillPromotionResult> {
  if (process.env.FLYD_SKILL_PROMOTION !== "1") return { status: "blocked", reason: "skill promotion requires explicit local enablement after acceptance" };
  const proposal = getProposal(input.proposalId);
  if (!proposal || proposal.kind !== "skill_lesson" || proposal.revision !== input.revision ||
    proposal.status !== "proposed" || !proposal.skillName || !proposal.sourceRefs?.length)
    return { status: "blocked", reason: "missing, expired or invalid skill lesson proposal" };
  if (proposal.targetPath !== "skills/" + proposal.skillName + "/SKILL.md")
    return { status: "blocked", reason: "proposal target is not the exact installed skill" };
  const path = installedSkillPath(proposal.skillName, input.skillsDirectory);
  if (!path) return { status: "blocked", reason: "unsafe or unloaded installed skill path" };
  // Exclusive across promoters and the erasure sweep. A crashed process
  // leaves the lock as a manual-recovery signal rather than risking a
  // concurrent overwrite of user-authored skill instructions.
  const lock = path + ".flyd-promoting.lock";
  try {
    mkdirSync(lock, { mode: 0o700 });
    writeFileSync(join(lock, "owner.json"), JSON.stringify({
      pid: process.pid, startedAt: new Date().toISOString(),
    }), { mode: 0o600, flag: "wx" });
  } catch {
    return { status: "blocked", reason: "skill promotion or erasure already owns this skill; inspect stale lock before retry" };
  }
  try {
    return await promoteLocked(input, proposal, path);
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

async function promoteLocked(
  input: {
    proposalId: string; revision: number; jobs: readonly RealSkillJob[];
    evaluation: RealJobGateDeps; skillsDirectory?: string;
  },
  proposal: NonNullable<ReturnType<typeof getProposal>>,
  path: string,
): Promise<SkillPromotionResult> {
  // Check again after locking. Other processes or the user may have changed
  // the proposal or target between intake and lock acquisition.
  const current = getProposal(input.proposalId);
  if (!current || current.status !== "proposed" || current.revision !== input.revision)
    return { status: "blocked", reason: "proposal changed before promotion" };
  const original = readFileSync(path, "utf8");
  const parsed = parseSkill(original, path);
  if (!parsed || parsed.name !== proposal.skillName || original.includes(lessonStart(proposal.id)))
    return { status: "blocked", reason: "skill mismatch or lesson already promoted" };
  const at = new Date().toISOString();
  let candidate: string;
  try { candidate = candidateSkillLesson(original, proposal.id, proposal.body, at); }
  catch (error) { return { status: "blocked", reason: (error as Error).message }; }
  const next = parseSkill(candidate, path);
  if (!next || !next.body.includes(lessonStart(proposal.id)) || next.body.length > MAX_SKILL_CHARS ||
    candidate.length > original.length + 500)
    return { status: "blocked", reason: "lesson is truncated by active runtime skill cap" };
  // Sources must survive up to the promotion boundary, not just proposal time.
  if (!(proposal.sourceRefs ?? []).every(ref => {
    const ev = input.evaluation.store.getByEventReference(ref);
    return !!ev?.payload && !ev.erased && !ev.redacted &&
      !input.evaluation.store.isRevoked(ev.sourceId);
  })) return { status: "blocked", reason: "original evidence missing or erased" };
  const receipt = await evaluateRealJobSkill(proposal.skillName, original, candidate, input.jobs, input.evaluation);
  if (receipt.status !== "pass") return { status: "blocked", reason: "independent real-job gate failed", receipt };
  if (readFileSync(path, "utf8") !== original) return { status: "blocked", reason: "user edited skill during evaluation", receipt };
  const backup = path + ".flyd-backup-" + randomUUID();
  const temp = path + ".flyd-temp-" + randomUUID();
  const sourceLineage = join(dirname(path), ".flyd-lessons.json");
  const lineageTemp = sourceLineage + ".flyd-temp-" + randomUUID();
  let previousLineage: string | null = null;
  let appliedLineage = "";
  let installedCandidate = false;
  let committed = false;
  try {
    writeFileSync(backup, original, { mode: 0o600, flag: "wx" });
    writeFileSync(temp, candidate, { mode: 0o600, flag: "wx" });
    let lineage: Array<{ proposalId: string; sourceRefs: string[]; blockHash: string }> = [];
    if (existsSync(sourceLineage)) {
      if (lstatSync(sourceLineage).isSymbolicLink()) return { status: "blocked", reason: "unsafe symlink skill lineage", receipt };
      previousLineage = readFileSync(sourceLineage, "utf8");
      const existing: unknown = JSON.parse(previousLineage);
      if (!Array.isArray(existing) || !existing.every(item =>
        item && typeof item.proposalId === "string" && Array.isArray(item.sourceRefs) &&
        typeof item.blockHash === "string"))
        return { status: "blocked", reason: "malformed skill lineage sidecar", receipt };
      lineage = existing as typeof lineage;
    }
    const begin = candidate.indexOf(lessonStart(proposal.id));
    const finish = candidate.indexOf(lessonEnd(proposal.id), begin);
    if (begin < 0 || finish < 0) return { status: "blocked", reason: "candidate lesson block missing", receipt };
    const block = candidate.slice(begin, finish + lessonEnd(proposal.id).length);
    const newLineage = [...lineage.filter(entry => entry.proposalId !== proposal.id), {
      proposalId: proposal.id, sourceRefs: proposal.sourceRefs ?? [], blockHash: sha(block),
    }];
    appliedLineage = JSON.stringify(newLineage, null, 2) + "\n";
    writeFileSync(lineageTemp, appliedLineage, { mode: 0o600, flag: "wx" });
    // Do not create a new generated copy after its original was erased
    // while a long-running real-job evaluation was underway.
    if (!(proposal.sourceRefs ?? []).every(ref => {
      const ev = input.evaluation.store.getByEventReference(ref);
      return !!ev?.payload && !ev.erased && !ev.redacted && !input.evaluation.store.isRevoked(ev.sourceId);
    })) return { status: "blocked", reason: "source revoked during skill evaluation", receipt };
    if (sha(readFileSync(path, "utf8")) !== sha(original))
      return { status: "blocked", reason: "skill changed during evaluation/write", receipt };
    renameSync(lineageTemp, sourceLineage);
    renameSync(temp, path);
    installedCandidate = true;
    // Parse checks are not enough: the real turn reader may hide a lesson
    // because source lineage is missing or the skill is past its 24-skill cap.
    const actual = loadSkills(input.skillsDirectory ?? skillsHome())
      .find(skill => skill.name === proposal.skillName && skill.path === path);
    if (!actual?.body.includes(lessonStart(proposal.id))) {
      if (sha(readFileSync(path, "utf8")) === sha(candidate)) renameSync(backup, path);
      return { status: "failed", reason: "actual runtime skill loader did not consume the evaluated lesson", receipt };
    }
    if (!(proposal.sourceRefs ?? []).every(ref => {
      const ev = input.evaluation.store.getByEventReference(ref);
      return !!ev?.payload && !ev.erased && !ev.redacted && !input.evaluation.store.isRevoked(ev.sourceId);
    })) return { status: "blocked", reason: "source revoked before skill promotion finalization", receipt };
    const written = updateProposalStatus(proposal.id, "written", { writtenAt: new Date().toISOString() });
    if (!written) {
      if (sha(readFileSync(path, "utf8")) === sha(candidate)) renameSync(backup, path);
      return { status: "failed", reason: "skill proposal could not be finalized; reverted evaluated change", receipt };
    }
    committed = true;
    return { status: "written", reason: "promoted after independent real-job gate and verified runtime loading", receipt, path };
  } catch (error) {
    return { status: "failed", reason: "skill promotion failed: " + String(error), receipt };
  } finally {
    // Avoid preserving private generated lessons in backup/temp files. If an
    // exception occurs between sidecar and SKILL.md swaps, roll back only our
    // exact candidate; never replace a concurrent hand-edited version.
    if (!committed) {
      try {
        if (installedCandidate && existsSync(backup) && readFileSync(path, "utf8") === candidate)
          renameSync(backup, path);
      } catch { /* preserve user content on uncertain provenance */ }
      try {
        if (appliedLineage && existsSync(sourceLineage) &&
            readFileSync(sourceLineage, "utf8") === appliedLineage) {
          if (previousLineage === null) rmSync(sourceLineage, { force: true });
          else {
            const rollback = sourceLineage + ".flyd-rollback-" + randomUUID();
            writeFileSync(rollback, previousLineage, { mode: 0o600, flag: "wx" });
            renameSync(rollback, sourceLineage);
          }
        }
      } catch { /* fail closed: runtime loader validates original refs */ }
    }
    for (const file of [backup, temp, lineageTemp]) {
      try { rmSync(file, { force: true }); } catch { /* maintenance sweep repairs crash debris */ }
    }
  }
}

/** Only generated lesson blocks, never the user's authored skill instructions. */
export function removeEvaluatedSkillLesson(body: string, proposalId: string): string {
  const start = body.indexOf(lessonStart(proposalId));
  const end = body.indexOf(lessonEnd(proposalId), start);
  if (start < 0 || end < start) return body;
  return (body.slice(0, start) + body.slice(end + lessonEnd(proposalId).length)).replace(/\n{3,}/g, "\n\n");
}

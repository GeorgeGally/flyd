import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveFlydDir } from "../../lib/flyd-dir.js";
import { withFileLock, writeJsonFile } from "../../command/store.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";

/** Pointers only. The original correction lives in the governed event store. */
export interface SkillCorrectionObservation {
  interactionId: string;
  sourceRefs: string[];
  seenAt: string;
}
export interface SkillCorrectionHistory {
  version: 1;
  buckets: Record<string, SkillCorrectionObservation[]>;
}
export interface RepetitionResult {
  corroborated: boolean;
  count: number;
  originalRefs: string[];
  reason: string;
}
const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const normalize = (text: string): string => text.replace(/\s+/g, " ").replace(/[.!?]+$/g, "").trim().toLowerCase();
export function correctionFingerprint(skillName: string, text: string): string | null {
  const value = normalize(text);
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(skillName) || value.length < 12 ||
    value.length > 300 || /password|api.?key|secret|access token|medical|credit.?card/i.test(value)) return null;
  return sha(skillName + "\0" + value);
}
export function skillRepetitionPath(): string {
  return process.env.FLYD_SKILL_REPETITION_FILE?.trim() || join(resolveFlydDir(), "intelligence", "skill-repetitions.json");
}
export function readSkillRepetitions(path = skillRepetitionPath()): SkillCorrectionHistory {
  try {
    const source = JSON.parse(readFileSync(path, "utf8")) as Partial<SkillCorrectionHistory>;
    if (source.version === 1 && source.buckets && typeof source.buckets === "object" && !Array.isArray(source.buckets))
      return source as SkillCorrectionHistory;
  } catch { /* absent or corrupt: fail closed, never infer evidence */ }
  return { version: 1, buckets: {} };
}
export function assessCorroboration(observations: readonly SkillCorrectionObservation[], validRef: (ref: string) => boolean): RepetitionResult {
  const accepted = observations.filter(item =>
    /^[a-zA-Z0-9._:-]{8,160}$/.test(item.interactionId) &&
    Array.isArray(item.sourceRefs) && item.sourceRefs.length > 0 && item.sourceRefs.every(validRef));
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const row of accepted) {
    if (seen.has(row.interactionId)) continue;
    seen.add(row.interactionId);
    refs.push(...row.sourceRefs);
  }
  return { corroborated: seen.size >= 2, count: seen.size,
    originalRefs: [...new Set(refs)].slice(0, 12),
    reason: seen.size >= 2
      ? "Two independently source-linked corrections to the same loaded skill merit an evaluated candidate, never automatic promotion"
      : "Not enough distinct valid user corrections; do not generalize from one observation" };
}
/**
 * At a second matching correction, emit *one* source-linked candidate. Do not
 * write a skill or promote a self-report; existing real-job replay is mandatory.
 * Exact normalization intentionally prefers false negatives over transferring
 * a taste/rejection to unrelated work.
 */
export function observeRepeatedSkillCorrection(input: {
  skillName: string;
  correction: string;
  interactionId: string;
  sourceRefs: string[];
  seenAt?: Date;
}, options: {
  path?: string;
  validRef?: (ref: string) => boolean;
} = {}): RepetitionResult {
  const key = correctionFingerprint(input.skillName, input.correction);
  if (!key) return { corroborated: false, count: 0, originalRefs: [], reason: "Invalid or sensitive correction; no lesson recorded" };
  const path = options.path ?? skillRepetitionPath();
  const store = options.validRef ? null : new IntelligenceEventStore();
  const validRef = options.validRef ?? ((ref: string) => {
    const event = store!.getByEventReference(ref);
    return !!event?.payload && !event.erased && !event.redacted && !store!.isRevoked(event.sourceId);
  });
  try {
    return withFileLock(path, () => {
      const history = readSkillRepetitions(path);
      // Always verify old references on read; revocation retracts the candidate's evidence.
      const current = (history.buckets[key] ?? []).filter(item =>
        item.sourceRefs?.length && item.sourceRefs.every(validRef));
      const newObservation: SkillCorrectionObservation = {
        interactionId: input.interactionId, sourceRefs: [...new Set(input.sourceRefs)],
        seenAt: (input.seenAt ?? new Date()).toISOString(),
      };
      if (newObservation.sourceRefs.length && newObservation.sourceRefs.every(validRef) &&
        /^[a-zA-Z0-9._:-]{8,160}$/.test(newObservation.interactionId) &&
        !current.some(item => item.interactionId === newObservation.interactionId)) {
        current.push(newObservation);
      }
      history.buckets[key] = current.slice(-10);
      writeJsonFile(path, history);
      return assessCorroboration(current, validRef);
    });
  } finally { store?.close(); }
}

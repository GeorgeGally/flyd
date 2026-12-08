import type { Objective } from "./types.js";
import { UNSAFE_EFFECT } from "./recovery.js";

// A long result is for Flyd and the Chief of Staff to act on, not for George to read: he gets what was decided and what
// is being done, with the whole report one link away.

/** A result longer than this is not put in his chat. */
export const LONG_RESULT = 700;

const READ_ONLY = /\b(?:do not|don['’]t|without) (?:chang(?:e|ing)|modify(?:ing)?|edit(?:ing)?)(?: any)? (?:code|files|anything)\b(?!\s+(?:outside|other than|beyond|unrelated))|\bchange no files\b|\breview only\b|\bno files(?: or app behaviou?r)?(?: have been| were| are)? (?:changed|modified)\b/i;
const NO_FIXING = /\b(?:don['’]?t|do not) (?:fix|change|touch)\b|\b(?:just|only) (?:review|report|look|tell)\b|\breview only\b/i;
/** What stays George's call: destructive, security-sensitive, costly or going live. */
const HIS_CALL = /\b(?:secur\w*|auth\w*|credentials?|tokens?|passwords?|permissions?|pairing|internet-facing|cost\w*|paid|spend\w*|subscri\w*|go(?:es|ing)? live|release|production|remov\w*|drop(?:ping)? data|data loss)\b/i;

/** Whether this work was asked to look and not touch, so no change anywhere is its own. Pure. */
export function changesNothing(objective: Pick<Objective, "brief">): boolean {
  return READ_ONLY.test([objective.brief?.outcome ?? "", ...(objective.brief?.doneWhen ?? [])].join("\n"));
}

/** Findings Flyd may fix on its own: from looking-only work he asked for, once, and never when he said to leave it. Pure. */
export function mayStartFix(objective: Objective): boolean {
  return changesNothing(objective) && Boolean(objective.brief?.project?.root) && !objective.followsFrom
    && !objective.responsibilityId && objective.origin.surface !== "initiative" && !NO_FIXING.test(objective.words);
}

/** The model's proposed fixes, with any that need his authority moved to the ones he is asked about. Pure. */
export function splitFixes(fix: string[], ask: string[]): { fix: string[]; ask: string[] } {
  const risky = (item: string): boolean => HIS_CALL.test(item) || UNSAFE_EFFECT.test(item);
  return { fix: fix.filter((item) => !risky(item)), ask: [...ask, ...fix.filter(risky)] };
}

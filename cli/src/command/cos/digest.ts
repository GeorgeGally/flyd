import type { Objective } from "./types.js";
import { UNSAFE_EFFECT } from "./recovery.js";

// A long result is for Flyd and the Chief of Staff to act on, not for George to read: he gets what was decided and what
// is being done, with the whole report one link away.

/** A result longer than this is not put in his chat. */
export const LONG_RESULT = 700;

const READ_ONLY = /\b(?:do not|don['’]t|without) (?:chang(?:e|ing)|modify(?:ing)?|edit(?:ing)?)(?: any)? (?:code|files|anything)\b(?!\s+(?:else|behaviou?r|outside|other than|beyond|unrelated))|\bchange no files\b|\breview only\b|\bno files(?: or app behaviou?r)?(?: have been| were| are)? (?:changed|modified)\b/i;
const ASKS_CHANGE = /(?:^|[.;:,]\s*|\b(?:and|then|now|please)\s+)(?:fix|build|add|implement|refactor|update|create|change|redesign|rewrite|improve|remove|rename|replace)\b/i;
const NO_FIXING = /\b(?:don['’]?t|do not) (?:fix|change|touch)\b|\bwithout (?:chang|modify|edit|fix|touch)ing\b(?!\s+(?:\w+ )?(?:else|behaviou?r))|\bnothing (?:is |needs )?(?:to be )?chang(?:e|ed)\b|\bchange nothing\b|\bno (?:code )?changes\b|\bleave (?:it|them|everything) (?:alone|as)\b|\b(?:just|only) (?:review|report|look|tell)\b|\breview only\b/i;
/** What stays George's call: destructive, security-sensitive, costly or going live. */
const HIS_CALL = /\b(?:secur\w*|auth\w*|credentials?|tokens?|passwords?|permissions?|pairing|internet-facing|cost\w*|paid|spend\w*|subscri\w*|go(?:es|ing)? live|release|production|remov\w*|drop(?:ping)? data|data loss|send\w*|sent|email\w*|publish\w*|push(?:es|ed|ing)?|merg(?:e|es|ed|ing)|deploy\w*|delet\w*|eras(?:e|es|ed|ing|ure)|destr(?:oy|uct)\w*|wip(?:e|es|ed|ing)|overwrit\w*|migrat\w*|book(?:s|ed|ing)|reserv(?:e|es|ed|ing)|buy\w*|bought|purchas\w*|pay\w*|transfer\w*|charg(?:e|es|ed|ing)|bill(?:s|ed|ing)?|pric(?:e|es|ed|ing))\b/i;

/** Whether this work was asked to look and not touch, so no change anywhere is its own. Pure. */
export function changesNothing(objective: Pick<Objective, "brief" | "corrections">): boolean {
  const outcome = objective.brief?.outcome ?? "";
  return READ_ONLY.test([outcome, ...(objective.brief?.doneWhen ?? [])].join("\n"))
    && ![outcome, ...(objective.corrections ?? []).map((item) => item.text)].some((text) => ASKS_CHANGE.test(text));
}

/** Findings Flyd may fix on its own: from looking-only work he asked for, once, and never when he said to leave it. Pure. */
export function mayStartFix(objective: Objective): boolean {
  return changesNothing(objective) && Boolean(objective.brief?.project?.root) && !objective.followsFrom
    && !objective.responsibilityId && objective.origin.surface !== "initiative"
    && ![objective.words, ...(objective.corrections ?? []).map((item) => item.text)].some((text) => NO_FIXING.test(text));
}

/** The model's proposed fixes, with any that need his authority moved to the ones he is asked about. Pure. */
export function splitFixes(fix: string[], ask: string[]): { fix: string[]; ask: string[] } {
  const risky = (item: string): boolean => HIS_CALL.test(item) || UNSAFE_EFFECT.test(item);
  return { fix: fix.filter((item) => !risky(item)), ask: [...ask, ...fix.filter(risky)] };
}

import type { Objective } from "./types.js";

// A long result is for Flyd and the Chief of Staff to act on, not for George to read: he gets what was decided and what
// is being done, with the whole report one link away.

/** A findings report longer than this is not put in his chat. */
export const LONG_RESULT = 700;

const SCOPED = String.raw`(?!\s+(?:to (?:the |any )?)?(?:else|behaviou?r|outside|other than|beyond|unrelated)\b)(?!\s+(?:to|in)\s+(?!be\b|(?:(?:this|the|any) )?(?:task|review|repo(?:sitory)?|codebase|project|code)\b))`;
const READ_ONLY = new RegExp([
  String.raw`\b(?:do not|don['’]t|without) (?:chang(?:e|ing)|modify(?:ing)?|edit(?:ing)?)(?: any)? (?:code|files|anything)\b${SCOPED}`,
  String.raw`\bwithout making(?: any)?(?: code)? changes\b${SCOPED}`,
  String.raw`\bno (?:code |file )?changes\b${SCOPED}`,
  String.raw`\bchange (?:nothing|no files)\b${SCOPED}`,
  String.raw`\breview only\b`,
  String.raw`\bnothing (?:is |needs )?(?:to be )?chang(?:e|ed)\b${SCOPED}`,
  String.raw`\bno (?:files(?: or app behaviou?r)?|code)(?: have been| has been| were| was| are| is)? (?:changed|modified)\b${SCOPED}`,
].join("|"), "i");
const ASKS_CHANGE = /(?:^\W*(?:(?:please|now|then|can you|could you) )*(?:fix|build|add|implement|refactor|update|change|redesign|rewrite|improve|remove|rename|replace)|\b(?:and|then|now) (?:fix|implement))\b(?!\s+(?:no|nothing)\b)/i;
const REVIEW = /\b(?:review|audit|assess|inspect|evaluate|critique)\b/i;
const DELIVERABLE = /^\W*(?:please )?(?:draft|plan|propose)\b|\b(?:and|then) draft\b|\b(?:draft|write|give|suggest|propose|prepare|make) (?:me |us )?(?:(?:a|an|the|some|two|three|four|five|\d+) )?(?:\w+ )?(?:draft|plan|option|proposal)s?\b/im;
const NO_FIXING = /\b(?:don['’]?t|do not) (?:fix|change|touch|modify|edit|implement|build)\b|\bno fix(?:es|ing)?\b|\bbefore (?:(?:chang|modify|edit|fix|touch|implement|build)ing|(?:making )?(?:any )?changes)\b|\bwithout (?:chang|modify|edit|fix|touch|implement|build)ing\b(?!\s+(?:\w+ )?(?:else|behaviou?r))|\bnothing (?:is |needs )?(?:to be )?chang(?:e|ed)\b|\bchange nothing\b|\bno (?:code )?changes\b|\bleave (?:it|them|everything) (?:alone|as)\b|\b(?:just|only) (?:review|report|look|tell)\b|\breview only\b/i;
/** Whether this work was asked to look and not touch, so no change anywhere is its own. Pure. */
export function changesNothing(objective: Pick<Objective, "words" | "brief" | "corrections">): boolean {
  const asked = [objective.words, objective.brief?.outcome ?? ""];
  return READ_ONLY.test([...asked, ...(objective.brief?.doneWhen ?? []), ...(objective.brief?.assumptions ?? [])].join("\n"))
    && ![...asked, ...(objective.corrections ?? []).map((item) => item.text)].some((text) => ASKS_CHANGE.test(text));
}

/** Whether the result is a review's or looking-only work's findings, for Flyd to act on, rather than something he asked to read. Pure. */
export function findingsReport(objective: Pick<Objective, "words" | "brief" | "corrections">): boolean {
  const outcome = objective.brief?.outcome ?? "";
  const asked = `${objective.words}\n${outcome}`;
  return (REVIEW.test(asked) || changesNothing(objective)) && !DELIVERABLE.test(asked) && !ASKS_CHANGE.test(outcome);
}

/** Findings Flyd may fix on its own: from looking-only work he asked for, once, and never when he said to leave it. Pure. */
export function mayStartFix(objective: Objective): boolean {
  return changesNothing(objective) && Boolean(objective.brief?.project?.root) && !objective.followsFrom
    && !objective.responsibilityId && objective.origin.surface !== "initiative"
    && ![objective.words, ...(objective.corrections ?? []).map((item) => item.text)].some((text) => NO_FIXING.test(text));
}

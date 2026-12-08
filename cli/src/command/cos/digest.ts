import type { Objective } from "./types.js";

// A long result is for Flyd and the Chief of Staff to act on, not for George to read: he gets what was decided and what
// is being done, with the whole report one link away.

/** A findings report longer than this is not put in his chat. */
export const LONG_RESULT = 700;

const SCOPED = String.raw`(?!\s+(?:to (?:the |any )?)?(?:else|behaviou?r|outside|other than|beyond|unrelated)\b)`;
const READ_ONLY = new RegExp([
  String.raw`\b(?:do not|don['’]t|without) (?:chang(?:e|ing)|modify(?:ing)?|edit(?:ing)?)(?: any)? (?:code|files|anything)\b${SCOPED}`,
  String.raw`\bwithout making(?: any)?(?: code)? changes\b${SCOPED}`,
  String.raw`\bno (?:code |file )?changes\b${SCOPED}`,
  String.raw`\bchange (?:nothing|no files)\b${SCOPED}`,
  String.raw`\breview only\b`,
  String.raw`\bnothing (?:is |needs )?(?:to be )?chang(?:e|ed)\b${SCOPED}`,
  String.raw`\bno (?:files(?: or app behaviou?r)?|code)(?: have been| has been| were| was| are| is)? (?:changed|modified)\b`,
].join("|"), "i");
const ASKS_CHANGE = /(?:^\W*(?:(?:please|now|then|can you|could you) )*(?:fix|build|add|implement|refactor|update|change|redesign|rewrite|improve|remove|rename|replace)|\b(?:and|then|now) (?:fix|implement))\b(?!\s+(?:no|nothing)\b)/i;
const REVIEW = /\b(?:review|audit|assess|inspect|evaluate|critique)\b/i;
const DELIVERABLE = /^\W*(?:please )?(?:draft|plan|propose)\b|\b(?:and|then) draft\b|\b(?:draft|write|give|suggest|propose|prepare|make) (?:me |us )?(?:(?:a|an|the|some|two|three|four|five|\d+) )?(?:\w+ )?(?:draft|plan|option|proposal)s?\b/im;
const NO_FIXING = /\b(?:don['’]?t|do not) (?:fix|change|touch)\b|\bwithout (?:chang|modify|edit|fix|touch)ing\b(?!\s+(?:\w+ )?(?:else|behaviou?r))|\bnothing (?:is |needs )?(?:to be )?chang(?:e|ed)\b|\bchange nothing\b|\bno (?:code )?changes\b|\bleave (?:it|them|everything) (?:alone|as)\b|\b(?:just|only) (?:review|report|look|tell)\b|\breview only\b/i;
/** What stays George's call, read from the action a fix proposes, not from the words describing the problem. */
const HIS_CALL = new RegExp([
  String.raw`(?:^|\b(?:and|then) )(?:delete|erase|wipe|destroy|purge|overwrite|drop|migrate)\b[^;.]*\b(?:data|drafts|messages|history|accounts?|files|records|memory|users|database|chats)\b`,
  String.raw`(?:^|\b(?:and|then) )(?:remove|clear|reset)\b[^;.]*\b(?:data|database|history|accounts?|records|memory|users|(?:stored|saved|old|all) (?:\w+ )?(?:drafts|messages|files|chats))\b`,
  String.raw`(?:^|\b(?:and|then) )(?:deploy|publish|release|ship|push|merge|launch|email|whatsapp|message|notify|invite|buy|purchase|pay|subscribe|charge)\b`,
  String.raw`(?:^|\b(?:and|then) )(?:send|post|text|reply)\b[^;.]*\b(?:clients?|customers?|contacts?|users|people|subscribers|everyone|them|queued messages)\b`,
  String.raw`(?:^|\b(?:and|then) )(?:add|change|grant|expose|store|rotate|remove|disable|move|promote|open)\b[^;.]*\b(?:to production|internet-facing|public server|pairing|credentials?|passwords?|(?:access|auth|api) tokens?|permissions?|authentication)\b`,
  String.raw`(?:^|\b(?:and|then) )go live\b`,
  String.raw`\b(?:link|connect)(?:ing)? (?:\w+ )?(?:accounts?|whatsapp)\b|\baccount linking\b`,
  String.raw`\bpaid (?:plan|tier|service|api|model)\b`,
].join("|"), "i");

/** Whether this work was asked to look and not touch, so no change anywhere is its own. Pure. */
export function changesNothing(objective: Pick<Objective, "words" | "brief" | "corrections">): boolean {
  const asked = [objective.words, objective.brief?.outcome ?? ""];
  return READ_ONLY.test([...asked, ...(objective.brief?.doneWhen ?? [])].join("\n"))
    && ![...asked, ...(objective.corrections ?? []).map((item) => item.text)].some((text) => ASKS_CHANGE.test(text));
}

/** Whether the result is a review's findings, for Flyd to act on, rather than something he asked to read. Pure. */
export function findingsReport(objective: Pick<Objective, "words" | "brief">): boolean {
  const outcome = objective.brief?.outcome ?? "";
  const asked = `${objective.words}\n${outcome}`;
  return REVIEW.test(asked) && !DELIVERABLE.test(asked) && !ASKS_CHANGE.test(outcome);
}

/** Findings Flyd may fix on its own: from looking-only work he asked for, once, and never when he said to leave it. Pure. */
export function mayStartFix(objective: Objective): boolean {
  return changesNothing(objective) && Boolean(objective.brief?.project?.root) && !objective.followsFrom
    && !objective.responsibilityId && objective.origin.surface !== "initiative"
    && ![objective.words, ...(objective.corrections ?? []).map((item) => item.text)].some((text) => NO_FIXING.test(text));
}

/** The model's proposed fixes, with any that need his authority moved to the ones he is asked about. Pure. */
export function splitFixes(fix: string[], ask: string[]): { fix: string[]; ask: string[] } {
  const risky = (item: string): boolean => HIS_CALL.test(item);
  return { fix: fix.filter((item) => !risky(item)), ask: [...ask, ...fix.filter(risky)] };
}

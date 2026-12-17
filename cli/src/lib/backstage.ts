const HELPERS = /\b(?:firstmates?|first mate|crew ?mates?|crewmembers?|subagents?|no-mistakes|domain boss)\b/i;
const MACHINERY = /\b(?:worktrees?|system-1|jev)\b/i;
// Proper names are matched as written so "a critic" or "my muse" stays ordinary speech.
const COUNCIL_NAMED = /\b(?:the (?:Librarian|Critic|Strategist|Muse|Council)|Scouts?)\b/;
/** The command layer's bosses and specialists, by the names nobody else uses. */
const STAFF_UNMISTAKABLE = /\b(?:Design Mates?|Fact Checkers?|coding boss(?:es)?)\b/i;
/** Staff titles that are also ordinary job titles ("the creative director at the agency"): held back only as the staff's names, where Flyd reports its own work, not in chat. */
const STAFF_TITLES = /\bthe (?:Creative Directors?|Retrievers?|Researchers?)\b/;

const COMMIT_ID = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/i;
const FM_BRANCH = /\bfm\/[\w.-]+/i;
const RUN_ID = /\b(?:run|task)[ -]?id\b/i;
const JOB_ID = /\bjob[ -]?id\b|\bjob-[0-9a-f]{6,}\b/i;
const DOMAIN_RUN_ID = /\bdomain-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i;
/** A short task or run id carrying a number ("run-1", "domain-notice-1", "task-42"); "run-time" and "task-based" stay ordinary words. */
const SHORT_RUN_ID = /\b(?:domain|run|task)-(?=[a-z0-9-]*\d)[a-z0-9]+(?:-[a-z0-9]+)*\b/i;
/** A worktree checkout path, and the handoff contract's own reason codes ("handoff:missing brief,report"). */
const WORKTREE_PATH = /(?:^|[\s(`'"])[~\w./-]*\.treehouse\/\S*/i;
const HANDOFF_CODE = /\bhandoff:[a-z]+\b/i;
const PR_NUMBER = /\bPR\s*#?\d+\b/i;
const CREWS = /\bcrews?\b/i;
const COUNCIL_ROLES: RegExp[] = [
  /\b(?:Librarians?|Strategists?|Critics?|Muses?)\b/,
  /\bCouncil\b/,
  /\bthe (?:council|librarian|strategist|critic|muse|scout)s?\b/i,
];

/** Flyd's backstage roles and agents, as opposed to the mechanics of the work. */
export const BACKSTAGE_ROLES: RegExp[] = [HELPERS, STAFF_UNMISTAKABLE, STAFF_TITLES, CREWS, /\bjev\b/i, COUNCIL_NAMED, ...COUNCIL_ROLES];

/** Git and run telemetry: commit hashes, fm/ branches, task, run, job and domain-run ids. */
export const BACKSTAGE_TELEMETRY: RegExp[] = [COMMIT_ID, FM_BRANCH, RUN_ID, JOB_ID, DOMAIN_RUN_ID, SHORT_RUN_ID, WORKTREE_PATH, HANDOFF_CODE];

/** The names chat review holds back: helpers, machinery and the council by name, words that are rarely ordinary speech in an answer. */
export const CHAT_BACKSTAGE: RegExp[] = [HELPERS, STAFF_UNMISTAKABLE, MACHINERY, COUNCIL_NAMED];

/** What a chat answer may not name. A PR number or a job or domain-run id George asked about may be named back to him. */
export const CHAT_ANSWER_BACKSTAGE: RegExp[] = [
  ...CHAT_BACKSTAGE,
  CREWS,
  /\bbranch(?:es)?\b/i,
  /\bpipelines?\b/i,
  ...COUNCIL_ROLES,
  COMMIT_ID,
  FM_BRANCH,
  RUN_ID,
];

/** Everything relays, notices, status cards and agenda lines may not show. */
export const BACKSTAGE_DENYLIST: RegExp[] = [...CHAT_ANSWER_BACKSTAGE, STAFF_TITLES, PR_NUMBER, JOB_ID, DOMAIN_RUN_ID, SHORT_RUN_ID, WORKTREE_PATH, HANDOFF_CODE];

/** Whether his words ask how Flyd works: the one time its machinery may be named back to him. Pure. */
export function asksHowFlydWorks(said: string): boolean {
  return /\bhow (?:do|does) (?:you|flyd) work\b/i.test(said);
}

const STAFF_SAID: Array<[RegExp, string]> = [
  [/^(?:the |a )?(?:workers?|crew ?mates?|firstmate|team)\s+(?:has |have )?(?:finished|is done|are done|reports?|reported|says|said)\s*[:;,\u2014-]\s*/i, ""],
  [/\s*,?\s+(?:on|in) (?:the |a )?branch\s+`?[\w-]+(?:\/[\w-]+(?:\.[\w-]+)*)+`?/gi, ""],
  [/\b(?:[Tt]he |[Aa] )?(?:Fact Checkers?|Design Mates?|coding boss(?:es)?)\b/g, "the team"],
  [/\b[Tt]he (?:Creative Directors?|Retrievers?|Researchers?)\b(?!\s+(?:at|of|from|for|in|on)\b)/g, "the team"],
  [/\bthe worker\b(?=\s+(?:pushed|finished|added|opened|merged|fixed|reported|said|says|stalled|stopped|landed|wrote|made|ran|is done|was done|has finished|signed off)\b)/gi, "the team"],
  [/\bthe fleet\b(?=\s*(?:[.,;:!?]|$)|\s+(?:is|are|was|were|has|had|moved|stalled)\b)/gi, "the work"],
  [/\b(?:the|this|that) (?:last )?run\b(?=\s*(?:[.,;:!?]|$)|\s+(?:failed|passed|stalled|stopped|finished|was cancelled|did not finish)\b)/gi, "the work"],
  [/\bhand-?offs\b(?!\s+(?:spec|doc|document|notes?|file|template|meeting)s?\b)/gi, "steps"],
  [/\bhand-?off\b(?!\s+(?:spec|doc|document|notes?|file|template|meeting)s?\b)/gi, "step"],
  [/(?<=^|[.!?]\s+)PR\s*#?\d+\b(?=\s+(?:is|was|has|had|got)\b)/g, "it"],
  [/\bPR\s*#?\d+\b/gi, "the pull request"],
  [/\bPR branches\b/gi, "pull requests"],
  [/\bPR branch\b/gi, "pull request"],
];

/**
 * A line for his screen said without the machinery: how the staff ran the work
 * (who was on it, the branch, the run, a handoff) gives way to the work itself,
 * so "The worker finished: dark mode is merged." reads "Dark mode is merged." and "PR #412 is merged" reads "It is merged".
 * Ordinary uses ("a service worker", "the worker pool", "the fleet of trucks", "the handoff spec") stay. Pure.
 */
export function plainSaid(text: string): string {
  const said = STAFF_SAID.reduce((line, [pattern, plain]) => line.replace(pattern, (found: string, at: number, whole: string) => (/^[A-Z]/.test(found) && /(?:^|[.!?]\s+)$/.test(whole.slice(0, at)) ? plain.replace(/^[a-z]/, (first) => first.toUpperCase()) : plain)), text)
    .replace(/\bthe team and the team\b/gi, "the team")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
  return /^[A-Z]/.test(text) ? said.replace(/^[a-z]/, (first) => first.toUpperCase()) : said;
}

const NAMES_SAID: Array<[RegExp, string]> = [
  [/\b(?:(?:the|a|an|my|our) )?(?:firstmates?|crew ?mates?|crewmembers?|subagents?|domain boss(?:es)?|Design Mates?|Fact Checkers?|coding boss(?:es)?)\b/gi, "the team"],
  [/\b(?:the )?no-mistakes\b/gi, "the checks"],
  [/\b(?:(?:the|a|its|my|their) (?:own )?)?worktrees?\b/gi, "a separate copy"],
  [/\b(?:the )?(?:system-1|jev)\b/gi, "my first read"],
  [/\b[Tt]he (?:Librarian|Strategist)\b/g, "my background thinking"],
];

/** Code blocks, code spans, links and paths: his own commands and files, said exactly as written. */
const VERBATIM = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/\S*[\w\/~-]|[~\w.-]*\/(?:[\w.\/~-]*[\w\/~-])?)/;

/**
 * A reply he already watched being written, said without naming who inside Flyd did the work:
 * "a crewmate is adding the clock" reads "the team is adding the clock". Pure.
 */
export function withoutBackstageNames(text: string): string {
  return text.split(VERBATIM).map((part, index) => (index % 2 ? part : NAMES_SAID.reduce((line, [pattern, plain]) => line.replace(pattern, (found: string, at: number, whole: string) => (
    /^[A-Z]/.test(found) && /(?:^|[.!?]\s+)$/.test(whole.slice(0, at)) ? plain.replace(/^[a-z]/, (first) => first.toUpperCase()) : plain)), part))).join("");
}

/** A commit id inside a link is part of the address, not news: masked before the denylist reads the text. Pure. */
export function withoutLinkIds(text: string): string {
  return text.replace(/https?:\/\/\S+/g, (url) => url.replace(/[0-9a-f]{7,40}/gi, ""));
}

export function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const match = text.match(re);
    if (match) return match[0];
  }
  return null;
}

export function firstBackstage(text: string): string | null {
  return firstMatch(text, BACKSTAGE_DENYLIST);
}

export function hasBackstage(text: string): boolean {
  return firstBackstage(text) !== null;
}

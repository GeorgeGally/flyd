// What "done" means, agreed before the work starts, and an independent
// verdict on each point after it. Shared by background jobs and the crew:
// the worker that built something never grades it.


export interface AcceptanceCheck {
  criterion: string;
  met: boolean;
  note: string;
  /** The check itself couldn't run: not evidence that the work fell short. */
  unchecked?: boolean;
  /** Not done, but the report names a specific blocker with evidence, as the point allowed. */
  blocked?: boolean;
}

/** done_when from a tool call: a list, or a single string; blanks dropped. */
export function normalizeCriteria(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value])
    .map((item) => String(item ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export const VERDICT_FORMAT = [
  "Reply with exactly one line per point, in order, and nothing else:",
  "MET <n>: <what you saw that proves it>",
  "UNMET <n>: <what is missing or wrong>",
];

const VERDICT_LINE = /^[*_\s-]*(MET|UNMET)\s*(\d+)[*_]*\s*[:.)-]\s*(.*)$/i;

/**
 * Points the checker didn't answer are unconfirmed, not unmet: silence is
 * neither evidence the work is done nor that it fell short.
 * A reply with no verdict lines at all is a broken check, not a failed one,
 * so it throws: the caller mustn't pay for a repair round on no feedback.
 */
export function parseVerdicts(criteria: string[], reply: string): AcceptanceCheck[] {
  const verdicts = new Map<number, { met: boolean; note: string }>();
  const lines = reply.split("\n").map((line) => line.trim());
  if (!lines.some((line) => VERDICT_LINE.test(line))) throw new Error("the check gave no verdicts");
  for (const line of lines) {
    const match = line.match(VERDICT_LINE);
    if (!match) continue;
    const index = Number(match[2]) - 1;
    if (!verdicts.has(index)) verdicts.set(index, { met: match[1].toUpperCase() === "MET", note: match[3].trim() });
  }
  return criteria.map((criterion, index) => ({
    criterion,
    ...(verdicts.get(index) ?? { met: false, note: "the check couldn't confirm it", unchecked: true }),
  }));
}

export function unmetChecks(checks: AcceptanceCheck[]): AcceptanceCheck[] {
  return checks.filter((check) => !check.met);
}

/** "a (why); b (why)" — the shortfall in one plain line. */
export function shortfall(checks: AcceptanceCheck[]): string {
  return unmetChecks(checks).map((check) => `${check.criterion} (${check.note})`).join("; ");
}

// "X, or if blocked, report one specific blocker with evidence": two clauses.
// The work is done only when X holds; the blocker clause is the honest way
// out, never another way to succeed.
const BLOCKER_ALTERNATIVE = /^(.*?)[\s,;:(—–-]*\b(?:or|otherwise)\b[\s,]+(?:if|when)\s+(?:(?:it|that|this|the job|you)(?:'s|’s|'re|’re| is| are)\s+)?(?:blocked|stuck)\b[\s,:;—–-]*(.*?)[).\s]*$/i;

export function splitClauses(criterion: string): { success: string; blocker?: string } {
  const match = criterion.match(BLOCKER_ALTERNATIVE);
  if (!match || !match[1].trim()) return { success: criterion };
  return { success: match[1].trim(), blocker: match[2].trim() || "name one specific blocker with evidence" };
}

/** What the checker is asked to confirm: each point's success clause alone. */
export function successClauses(criteria: string[]): string[] {
  return criteria.map((criterion) => splitClauses(criterion).success);
}

// Where something is: a URL, a path or file, an opaque id (a Canva design, a commit).
const LOCATION = [
  /\bhttps?:\/\/\S+/i,
  /(?:^|[\s("'`])(?:~|\.{1,2})?\/[\w.@%+-]+/,
  /\b[\w.-]+\/(?=[\s"'`),:;]|$)/,
  /\b[\w-]+(?:\/[\w.-]+)*\.(?:html?|css|[cm]?[jt]sx?|json|md|txt|csv|log|pdf|png|jpe?g|gif|webp|svg|mp[34]|wav|m4a|mov|py|sh|ya?ml|toml|pptx?|docx?|xlsx?|key|zip)\b/i,
  /(?<![\w-])(?=\w*\d)(?=\w*[a-z])\w{8,}(?![\w-])/i,
  /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i,
];

// A concrete reference someone else could check: a location, a quoted
// command or its output, an exit status or pid.
const EVIDENCE = [
  ...LOCATION,
  /`[^`\n]+`/,
  /\b(?:exit(?:ed)?(?: with)?(?: code| status)?|HTTP|status|pid) ?:? ?\d{1,6}\b/i,
];

export function citesEvidence(text: string): boolean {
  return EVIDENCE.some((pattern) => pattern.test(text));
}

const LOCATION_TASK = /\b(?:find|locat(?:e|ed|ing|ion)|where)\b.{0,80}?\b(?:files?|artefacts?|artifacts?|paths?|urls?|links?|saved|pages?|boards?|folders?)\b/i;
const FOUND = /\b(?:found|located)\b/gi;
const NEGATED_BEFORE = /(?:\b(?:not|never|no)\b|n't)(?:\s+\w+){0,2}\s+$/i;
const NEGATED_AFTER = /^\W*(?:nothing|none|no|zero|0)\b/i;
const NO_RESULT = /\b(?:no (?:results?|match(?:es)?|hits?|copies|files?)|nothing|none|missing|absent|does(?:n't| not) exist|(?:couldn't|could not|can't|cannot|didn't|did not) (?:find|locate))\b/i;
const SEARCHED = /\b(?:search(?:ed|ing)?|looked|checked|grep(?:ped)?|ran)\b/i;
const CITED = /https?:\/\/\S+|`[^`\n]*`|\S*\/\S*|\S*\w\.\w\S*/g;

/** The words around the citations: paths, URLs and quoted commands say where, never what happened. */
function prose(text: string): string {
  return text.replace(CITED, " ");
}

function findOutcomes(text: string): boolean[] {
  return [...text.matchAll(FOUND)].map((match) =>
    !NEGATED_BEFORE.test(text.slice(0, match.index)) && !NEGATED_AFTER.test(text.slice(match.index! + match[0].length)));
}

/** An artefact-location point is backed by a plainly affirmative find at a location, or by the searches that came up empty. */
function supportsLocation(clause: string, evidence: string): boolean {
  if (!LOCATION_TASK.test(clause)) return true;
  const found = evidence.split(/;|\.\s/).some((part) => findOutcomes(prose(part)).includes(true) && LOCATION.some((pattern) => pattern.test(part)));
  const words = prose(evidence);
  const empty = findOutcomes(words).includes(false) || NO_RESULT.test(words);
  return found || (empty && SEARCHED.test(words) && citesEvidence(evidence));
}

const STOP_WORDS = new Set("about after also been before both does done each every from have into just made make must only over report should some such than that their them then there they this were what when which will with your".split(" "));

function stems(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => word.length >= 4 && !STOP_WORDS.has(word)).map((word) => word.slice(0, 5)));
}

function sentences(report: string): string[] {
  return report.split(/\n+|(?<=[.!?])\s+(?=[A-Z`"'(])/).map((line) => line.trim()).filter(Boolean);
}

const PROVENANCE_CLAUSE = /\b(?:provenance|sources?|locators?|pointers?|citations?|prior (?:decisions?|facts?))\b/i;
const GAP_CLAUSE = /\b(?:gaps?|uncertain(?:ty|ties)?|contradictions?)\b/i;
const GAP_WORDS = /\b(?:gaps?|uncertain(?:ty|ties)?|contradictions?|limitations?|caveats?|unresolved|unclear|unknown|not (?:public|known|verified|confirmed))\b/i;

/** The report's first sentence about this point that cites something checkable and passes the test. */
function reportEvidence(clause: string, report: string, onlyPoint: boolean, test: (line: string) => boolean = () => true, provenance = false): string | undefined {
  const about = stems(clause);
  const matches = (line: string) => {
    if (provenance && GAP_CLAUSE.test(clause)) return GAP_WORDS.test(line);
    if (provenance && PROVENANCE_CLAUSE.test(clause)) return true;
    return onlyPoint || [...stems(line)].some((stem) => about.has(stem));
  };
  return sentences(report).find((line) => test(line) && citesEvidence(line) && matches(line));
}

const BLOCKER_WORDS = /\b(?:blocked|blocker|couldn'?t|could not|can'?t|cannot|unable|failed|fails|denied|refused|rejected|no access|not allowed|forbidden|unauthori[sz]ed)\b/i;

/** A process the job started that outlived it: a tunnel, a server. */
export interface LeftoverProcess { pid: number; command: string }

export interface DoneWhenEvidence {
  criteria: string[];
  /** The worker's final report: a claim, but where its evidence is cited. */
  report: string;
  /** The independent checker's verdicts on each success clause, in order. Omitted, only the report's own evidence counts. */
  verdicts?: AcceptanceCheck[];
  /** Processes the job started that are still running now it has finished. */
  leftovers?: LeftoverProcess[];
}

export const LEFTOVER_CRITERION = "nothing it started is left running";

/**
 * The done_when verdict, deterministically, after any model check: a point is
 * met only when its success clause was confirmed and something concrete backs
 * it (in the checker's note or the report's own words about that point).
 * A point that isn't met may still be honestly blocked; a leftover process is
 * one more unmet point.
 */
export function evaluateDoneWhen(input: DoneWhenEvidence): AcceptanceCheck[] {
  const onlyPoint = input.criteria.length === 1;
  const checks = input.criteria.map((criterion, index): AcceptanceCheck => {
    const { success, blocker } = splitClauses(criterion);
    const verdict = input.verdicts?.[index];
    if (verdict?.unchecked) return { ...verdict, criterion: success };
    const cited = verdict?.met && citesEvidence(verdict.note) && supportsLocation(success, verdict.note)
      ? verdict.note
      : reportEvidence(success, input.report, onlyPoint, (line) => supportsLocation(success, line), true);
    if ((verdict?.met ?? true) && cited) return { criterion: success, met: true, note: verdict?.note || cited };
    const why = verdict && !verdict.met ? verdict.note : "nothing concrete shows it (no file, command output, link or id)";
    if (blocker) {
      // Blocked is its own claim: a report that only says it worked never satisfies it.
      const named = reportEvidence(success, input.report, onlyPoint, (line) => BLOCKER_WORDS.test(line));
      if (named) return { criterion: success, met: false, blocked: true, note: `${why}; blocked: ${named}` };
    }
    return { criterion: success, met: false, note: why };
  });
  const leftovers = input.leftovers ?? [];
  if (leftovers.length) {
    const running = leftovers.map((process) => `pid ${process.pid} \`${process.command.slice(0, 120)}\``).join(", ");
    checks.push({ criterion: LEFTOVER_CRITERION, met: false, note: `still running: ${running}` });
  }
  return checks;
}

/** done: every point met; blocked: every unmet point is an honest blocker; short: anything else. */
export function doneWhenStatus(checks: AcceptanceCheck[]): "done" | "blocked" | "short" {
  const unmet = unmetChecks(checks);
  if (!unmet.length) return "done";
  return unmet.every((check) => check.blocked) ? "blocked" : "short";
}

/** "point: why" for each point not done: what the job record keeps instead of a success. */
export function unresolvedItems(checks: AcceptanceCheck[]): string[] {
  return unmetChecks(checks).map((check) => `${check.criterion}: ${check.note}`);
}

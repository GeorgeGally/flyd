import { createHash } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join, sep } from "node:path";
import type { DomainRun, DomainId } from "../command/types.js";
import { repliedStillWorking } from "../command/result.js";
import type { Objective, PlannedRun } from "../command/cos/types.js";
import { outcomeOf } from "../command/cos/outcome.js";
import { LEADS } from "../command/entourage/leads.js";

/**
 * Where a piece of delegated work stands, in the words of the orchestration itself:
 * waiting (not yet sent), delegated (sent to a team, not yet picked up), accepted, working,
 * review (done, not yet verified), blocked (needs George), done (verified), failed,
 * closed (over, with nobody left to act, but the check did not confirm it).
 * `stale`, `unknown` and `cancelled` say the record cannot be trusted or the work was dropped.
 */
export type OrgState = "queued" | "delegated" | "accepted" | "working" | "review" | "blocked" | "stale" | "closed" | "done" | "failed" | "unknown" | "cancelled";
export interface OrgNode {
  id: string;
  label: string;
  state: OrgState;
  parent: string;
  /** On a team and its runs: which team, so the picture can seat the run beside it. */
  team?: DomainId;
  objectiveId?: string;
  /** The accountable entourage leader, only when real CoS work exists. */
  lead?: string;
  responsibilityId?: string;
  project?: string;
  updatedAt?: string;
  evidenceUrl?: string;
  /** A finished result on this Mac (a prototype page, a report) that the window can open itself. */
  resultPath?: string;
  /** On a run that sits in review: its result is already in hand and only the final check is outstanding. */
  delivered?: boolean;
  /** On a run: one plain line of what it is, for when the short title is not enough. */
  gist?: string;
  blocker?: string;
  /** On a blocked goal: the question it waits on George for, and where his answer goes. */
  decision?: { question: string; options: string[]; reportId: string };
  /** On a run: what its team is doing about it, as one plain phrase ("Reviewing the login flow"). */
  doing?: string;
  /** On a run or goal: a longer plain line of what it is for, shown when it is opened. */
  about?: string;
  /** Where it stands in words of its own, said in place of the state's usual word (the Switchboard's ends). */
  word?: string;
}
export interface Organisation { nodes: OrgNode[] }

/** What the graph needs of a background job to see that its result was delivered. */
export interface OrgJob {
  id: string;
  status: string;
  result?: string;
  checks?: ReadonlyArray<{ note?: string }>;
  unresolved?: readonly string[];
}

const TEAMS = ["coding", "creative", "knowledge", "life"] as const satisfies readonly DomainId[];
export const NAMES: Record<DomainId, string> = { coding: "FirstMate", creative: "Design Mate", knowledge: "Librarian", life: "Life" };
const MAX_RUNS = 16;
const MAX_OBJECTIVES = 16;
/** What finished (or failed, or awaits checking) stays on the picture for a few hours, then fades out of it. */
const TERMINAL_KEEP_MS = 6 * 60 * 60_000;
const STALE_AFTER_MS = 24 * 60 * 60_000;
/** Work handed straight to a team (no goal above it) shows while it is live; a day of silence is stale and left out. */
const DIRECT_ACTIVE_KEEP_MS = STALE_AFTER_MS;
const STATE_PRIORITY: OrgState[] = ["blocked", "failed", "unknown", "stale", "review", "working", "accepted", "delegated", "queued", "closed", "done"];

function stateOf(run: PlannedRun, objective: Objective, domain: DomainRun | undefined, now: number): OrgState {
  if (objective.status === "cancelled" || run.state === "dropped" || run.state === "cancelled" || domain?.status === "cancelled") return "cancelled";
  // A closed goal has nothing waiting: what did not hold up is "not confirmed", never stuck.
  if (run.state === "failed" || domain?.status === "failed") return objective.status === "done" ? "closed" : "failed";
  if (run.state === "unknown") return objective.status === "done" ? "closed" : "unknown";
  if (domain?.status === "needs_decision") return "blocked";
  if (run.state === "queued") return "queued";
  if (domain?.status === "queued") return "delegated";
  if (objective.status !== "done" && domain?.status === "completed" && repliedStillWorking(domain.result)) {
    const updatedAt = Date.parse(domain.updatedAt);
    if (!Number.isFinite(updatedAt)) return "unknown";
    return now - updatedAt > STALE_AFTER_MS ? "stale" : "working";
  }
  if (run.state === "completed") {
    if (objective.status !== "done" || run.validFor !== (objective.briefRevision ?? 0)) return "review";
    const outcome = outcomeOf(objective);
    return outcome === "verified" ? "done" : outcome === "accepted_as_is" ? "review" : "closed";
  }
  if (domain?.status === "completed" || domain?.status === "incomplete") return "review";
  if (run.state !== "dispatched" || !domain) return "unknown";
  if (domain.status === "accepted" || domain.status === "working") {
    const updatedAt = Date.parse(domain.updatedAt);
    if (!Number.isFinite(updatedAt)) return "unknown";
    if (now - updatedAt > STALE_AFTER_MS) return "stale";
    return domain.status === "accepted" ? "accepted" : "working";
  }
  return "unknown";
}

/** Whether a run in this state is worth showing now: what needs George always; what is live for up to a day; what ended for a few hours. */
function showsNow(state: OrgState, updatedAt: string | undefined, now: number): boolean {
  if (state === "blocked") return true;
  if (state === "cancelled" || state === "stale") return false;
  const at = Date.parse(updatedAt ?? "");
  if (!Number.isFinite(at)) return true;
  const age = now - at;
  const live = state === "queued" || state === "delegated" || state === "accepted" || state === "working";
  return age <= (live ? STALE_AFTER_MS : TERMINAL_KEEP_MS);
}

/** Records made by tests or smoke runs are not George's work and never belong on the picture. */
export function looksLikeTest(...texts: Array<string | undefined>): boolean {
  return texts.some((text) => /^\s*(?:test|testing|e2e|smoke test|fixture|dummy|lorem ipsum)\b/i.test(text ?? ""));
}

const LOOK_VERBS = /^(?:review|inspect|investigate|examine|audit|look at|look into|check)\s+(?:(?:the|all|every)\s+)?(?:(?:actual|real|current|existing)\s+)?/i;
const TRAILING_WORDS = new Set(["a", "an", "the", "of", "on", "in", "to", "for", "and", "or", "with", "behind", "at", "by", "from", "into", "that", "is", "are", "so", "but", "your", "my", "its", "their", "our", "when", "while", "because", "before", "after", "if", "as"]);
const GERUNDS: Record<string, string> = {
  "set up": "Setting up", "wire up": "Wiring up", "look into": "Looking into", "look at": "Looking at", "clean up": "Cleaning up", "follow up on": "Following up on",
  review: "Reviewing", inspect: "Looking into", investigate: "Looking into", examine: "Looking into", check: "Checking", audit: "Auditing",
  produce: "Producing", prepare: "Preparing", restore: "Restoring", clear: "Clearing", report: "Reporting", deploy: "Deploying", document: "Documenting",
  install: "Installing", upgrade: "Upgrading", migrate: "Migrating", rename: "Renaming", delete: "Deleting", tighten: "Tightening", simplify: "Simplifying",
  polish: "Polishing", connect: "Connecting", replace: "Replacing", reduce: "Reducing", enable: "Enabling", disable: "Disabling", handle: "Handling", ensure: "Ensuring",
  confirm: "Confirming", wire: "Wiring",
  fix: "Fixing", build: "Building", add: "Adding", make: "Making", write: "Writing", update: "Updating", remove: "Removing", close: "Closing",
  keep: "Keeping", stop: "Stopping", show: "Showing", rework: "Reworking", redesign: "Redesigning", design: "Designing", create: "Creating",
  implement: "Implementing", research: "Researching", find: "Finding", move: "Moving", merge: "Merging", ship: "Shipping", run: "Running",
  test: "Testing", verify: "Verifying", improve: "Improving", refactor: "Refactoring", clean: "Cleaning", draft: "Drafting", plan: "Planning",
  summarise: "Summarising", summarize: "Summarizing", compare: "Comparing", sort: "Sorting", reply: "Replying", send: "Sending", change: "Changing",
};

/** The first thing a brief sets out to do, in a few plain words: no preamble, no second sentence, nothing about reporting back. */
function firstClause(raw: string): string {
  let text = String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  text = text.replace(/\bGeorge[’']s\b/g, "your").replace(/\bGeorge\b/g, "you");
  text = text.replace(/^in\s+(?:the\s+)?[~\/][^\s,]*,?\s+/i, "").replace(/(?:~|\/)[^\s,)]*\/([^\s\/,)]+)/g, "$1");
  text = text.replace(/^in\s+the\s+[\w .-]{1,30}?\s+(?:app|repo|repository|project|codebase|folder),\s+/i, "");
  text = text.replace(/^self-improvement\b[^:]{0,40}:\s*/i, "");
  text = text.split(/(?<=[.!?])\s+/)[0] ?? text;
  text = text.split(/\s+[—–]\s+|;\s+/)[0] ?? text;
  text = text.replace(/(?:,|\s)\s*(?:and\s+|then\s+)(?:then\s+)?(?:report|reply|tell|write|summari[sz]e|send|list|say|return)\b.*$/i, "");
  text = text.replace(/^[\w ]{2,24}?\s+(?:the\s+)?(?:(?:smallest|simplest|minimal)\s+)?(?:safe\s+)?way to\s+/i, "");
  text = text.split(/\s+(?:so that|so|because|while|which|when)\s+/i)[0] ?? text;
  text = text.split(/,\s+(?:using|including|without|based on|keeping|verifying|with)\b/i)[0] ?? text;
  text = text.replace(/\b(?:standalone|implementation-ready|smallest|simplest|minimal|evidence-backed|factual)[,\s]+/gi, "").replace(/\ba acceptance\b/gi, "an acceptance").replace(/,\s+(?=for\b)/i, " ");
  text = text.replace(/\b(?:actual|actually|exactly|really|just)\s+/gi, "");
  text = text.replace(/[<>"\\\[\]{}|#&]/g, "").replace(/\s+/g, " ").trim().replace(/[\s.,:;!-]+$/, "");
  return text;
}

function capped(text: string, words: number): string {
  const parts = text.split(" ").filter(Boolean);
  if (parts.length <= words + 1) return text;
  const kept = parts.slice(0, words);
  while (kept.length > 2 && TRAILING_WORDS.has(kept.at(-1)!.toLowerCase())) kept.pop();
  return kept.join(" ") + "…";
}

function upperFirst(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}

/** A short human title for a piece of work: the brief's first clause, about seven words, no "Review the actual…" preamble. */
export function plainTitle(raw: string): string {
  let text = firstClause(raw);
  const bare = text.replace(LOOK_VERBS, "");
  if (bare.split(" ").length >= 2) text = bare;
  return upperFirst(capped(text, 8)) || "Work";
}

/** What a team is doing about it, as one phrase: "Reviewing the login flow". */
export function plainDoing(raw: string): string {
  const text = firstClause(raw);
  const lower = text.toLowerCase();
  const key = Object.keys(GERUNDS).sort((a, b) => b.length - a.length).find((verb) => lower === verb || lower.startsWith(verb + " "));
  if (key) return capped(GERUNDS[key]! + text.slice(key.length), 10);
  const title = plainTitle(raw);
  return "Working on " + (/^[A-Z][a-z]/.test(title) && !/^(?:Flyd|George)/.test(title) ? title[0]!.toLowerCase() + title.slice(1) : title);
}

function safeAbout(value: string): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>\\\[\]{}|#&]/g, "").replace(/\s+/g, " ").trim().slice(0, 280);
}

export function safeLabel(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>"'\\\[\]{}|#&;]/g, "").replace(/\s+/g, " ").trim().slice(0, 68);
}

/** A goal with no project is named by the first thing it set out to do. */
function firstOutcome(objective: Objective): string {
  return objective.brief?.outcome || objective.plan?.find((run) => run.outcome)?.outcome || "";
}

function runId(objectiveId: string, key: string): string {
  return "run_" + token(objectiveId + ":" + key);
}

export function token(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 20);
}

export function resultUrl(run: DomainRun | undefined): string | undefined {
  for (const candidate of [...(run?.result?.artifacts ?? []), ...(run?.result?.evidence ?? [])]) {
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" && !url.username && !url.password) return url.href;
    } catch {}
  }
  return undefined;
}

const RESULT_TYPES = new Set([".html", ".htm", ".pdf", ".md", ".txt", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);
/** Only a plain file Flyd's window can show: an absolute path with a page, document or picture extension, in no hidden folder. */
function usableFile(path: string, exists: (path: string) => boolean): boolean {
  if (!path.startsWith("/") || path.includes("\0") || path.split("/").some((part) => part.startsWith("."))) return false;
  return RESULT_TYPES.has(extname(path).toLowerCase()) && exists(path);
}

function fileUrlPath(raw: string): string {
  try {
    const url = new URL(raw);
    return url.protocol === "file:" && !url.host ? decodeURIComponent(url.pathname) : "";
  } catch { return ""; }
}

/** The first result file a piece of work names: a file:// link or an absolute path in its result, artifacts or check notes. */
export function resultFile(domain: DomainRun | undefined, job: OrgJob | undefined, exists: (path: string) => boolean): string | undefined {
  const candidates: string[] = [];
  for (const entry of [...(domain?.result?.artifacts ?? []), ...(domain?.result?.evidence ?? [])]) candidates.push(fileUrlPath(entry) || entry);
  const text = [job?.result, ...(job?.checks ?? []).map((check) => check.note), ...(job?.unresolved ?? [])].filter(Boolean).join("\n");
  for (const match of text.matchAll(/file:\/\/[^\s)\]"'<>]+/g)) candidates.push(fileUrlPath(match[0]));
  for (const match of text.matchAll(/(?<![\w.:/])\/(?:Users|home|Volumes|private|tmp)\/[^\s)\]"'<>`]+/g)) candidates.push(match[0].replace(/[.,;:]+$/, ""));
  return candidates.find((path) => path && usableFile(path, exists));
}

/** A regular file that, once symlinks are resolved, sits under ~/Documents. */
export function isOwnedFile(path: string, home: string = homedir(), resolve: (path: string) => string = realpathSync): boolean {
  try {
    const real = resolve(path);
    const base = resolve(join(home, "Documents"));
    const inside = real === base || real.startsWith(base + sep);
    return inside && statSync(real).isFile();
  } catch { return false; }
}

/** The first sentence of a brief as one plain line: enough to tell which feature a short title is about. */
export function gistOf(raw: string): string {
  const text = String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\bGeorge[’']s\b/g, "your").replace(/\bGeorge\b/g, "you")
    .replace(/[<>\\\[\]{}|#&]/g, "").replace(/\s+/g, " ").trim();
  const sentence = (text.split(/(?<=[.!?])\s+/)[0] ?? text).replace(/[.\s]+$/, "");
  if (sentence.length <= 150) return sentence;
  const cut = sentence.slice(0, 150).replace(/\s+\S*$/, "").replace(/[\s.,;:]+$/, "");
  return cut + "…";
}

function detailFor(state: OrgState, delivered = false): string | undefined {
  if (state === "review" && delivered) return "Finished. The final check has not confirmed it yet.";
  if (state === "blocked") return "Waiting for an answer.";
  if (state === "stale") return "There has been no recent update.";
  if (state === "unknown") return "The current state is unconfirmed.";
  if (state === "review") return "The result has not been verified yet.";
  if (state === "closed") return "Closed. The check could not confirm the result.";
  if (state === "failed") return "This run did not finish.";
  if (state === "cancelled") return "This run was cancelled.";
  return undefined;
}

function aggregate(states: readonly OrgState[]): OrgState {
  return STATE_PRIORITY.find((state) => states.includes(state)) ?? (states.includes("cancelled") ? "cancelled" : "done");
}

function isRecentTerminal(objective: Objective, now: number): boolean {
  const updatedAt = Date.parse(objective.updatedAt);
  return Number.isFinite(updatedAt) && now - updatedAt <= TERMINAL_KEEP_MS;
}

/**
 * The live organisation: Flyd, each current goal, the teams on it and their runs,
 * with every node in the state the orchestration records say it is in. Pure; no model call.
 * Nothing active (and nothing finished in the last day) is an empty graph.
 */
export function organisationGraph(
  objectives: readonly Objective[],
  domainRuns: readonly DomainRun[] = [],
  now = Date.now(),
  jobs: readonly OrgJob[] = [],
  exists: (path: string) => boolean = isOwnedFile,
): Organisation {
  const jobsById = new Map(jobs.map((job) => [job.id, job]));
  const runsById = new Map(domainRuns.map((run) => [run.id, run]));
  const branches: Array<{ objective: OrgNode; teams: Array<{ team: OrgNode; runs: OrgNode[] }> }> = [];
  const recent = [...objectives]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, MAX_OBJECTIVES);
  let count = 0;
  for (const objective of recent) {
    const terminal = objective.status === "done" || objective.status === "cancelled";
    if (terminal && !isRecentTerminal(objective, now)) continue;
    if (count >= MAX_RUNS && objective.status === "working" && objective.plan?.length) continue;
    const objectiveToken = token(objective.id);
    const project = safeLabel(objective.project?.name ?? "");
    const teams = new Map<DomainId, OrgNode[]>();
    for (const run of objective.plan ?? []) {
      if (count >= MAX_RUNS || !TEAMS.includes(run.team) || looksLikeTest(run.outcome)) continue;
      const domain = run.ref ? runsById.get(run.ref) : undefined;
      const job = run.ref?.startsWith("job:") ? jobsById.get(run.ref.slice(4)) : undefined;
      const file = resultFile(domain, job, exists);
      const rawState = stateOf(run, objective, domain, now);
      const updatedAt = domain?.updatedAt ?? objective.progressAt ?? objective.updatedAt;
      // A result already delivered is finished work, not a live job and not a failure: it only awaits its final check.
      const shortWithResult = (rawState === "failed" || rawState === "closed") && job?.status === "short" && Boolean(file);
      const state: OrgState = shortWithResult ? "review" : rawState;
      const quiet = now - Date.parse(updatedAt ?? "") > 10 * 60_000;
      const delivered = state === "review" && (shortWithResult || run.state === "completed" || Boolean(file)) && (Boolean(objective.parked) || quiet || shortWithResult);
      if (!showsNow(state, updatedAt, now)) continue;
      const artifact = resultUrl(domain);
      const runProject = safeLabel(run.project?.name ?? project);
      const item: OrgNode = {
        id: runId(objective.id, run.key),
        label: plainTitle(run.outcome),
        doing: plainDoing(run.outcome),
        about: safeAbout(run.outcome),
        gist: gistOf(run.outcome),
        state,
        parent: `team_${objectiveToken}_${run.team}`,
        team: run.team,
        objectiveId: objective.id,
        ...(runProject ? { project: runProject } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        ...(artifact ? { evidenceUrl: artifact } : {}),
        ...(file ? { resultPath: file } : {}),
        ...(delivered ? { delivered: true } : {}),
        // The team's own check of its result is a stage of this run, said on its row.
        ...(state === "working" && domain?.phase === "checking" ? { word: "checking" } : {}),
        ...(state === "closed" && (run.state === "failed" || domain?.status === "failed") ? { word: "closed, not finished" } : {}),
        ...(detailFor(state, delivered) ? { blocker: detailFor(state, delivered) } : {}),
      };
      teams.set(run.team, [...(teams.get(run.team) ?? []), item]);
      count += 1;
    }
    const heading = objective.status === "needs_george" || objective.status === "intake" ? firstOutcome(objective) || objective.words : firstOutcome(objective);
    const title = heading && !looksLikeTest(heading) ? plainTitle(heading) : "";
    let objectiveState: OrgState;
    let objectiveLabel = title || project || "Goal";
    let hasWork = teams.size > 0;
    const quietFor = now - Date.parse(objective.progressAt ?? objective.updatedAt);
    // Work that never started and asked for more words more than a day ago is no longer waiting on him.
    const staleIntake = objective.status === "needs_george" && !teams.size && !objective.plan?.length && objective.waitingOn?.kind === "intake"
      && now - Date.parse(objective.waitingOn.at ?? objective.updatedAt) > STALE_AFTER_MS;
    if (staleIntake) continue;
    if (objective.status === "needs_george") {
      objectiveState = "blocked";
      objectiveLabel = title || project || "Needs you";
      hasWork = true;
    } else if (objective.status === "intake") {
      objectiveState = "queued";
      objectiveLabel = title || project || "Being organised";
      hasWork = !(quietFor > STALE_AFTER_MS);
    } else if (objective.status === "working" && !teams.size) {
      objectiveState = "unknown";
      hasWork = !(quietFor > TERMINAL_KEEP_MS);
    } else {
      objectiveState = teams.size
        ? aggregate([...teams.values()].flat().map((run) => run.state))
        : objective.status === "cancelled" ? "cancelled"
          : outcomeOf(objective) === "verified" ? "done"
          : outcomeOf(objective) === "accepted_as_is" ? "review"
          : objective.status === "done" ? "closed" : "unknown";
    }
    if (!hasWork) continue;
    if (objective.lead) objectiveLabel = LEADS[objective.lead].name + " · " + objectiveLabel;
    const waiting = objective.status === "needs_george" ? objective.waitingOn : undefined;
    const question = waiting ? safeQuestion(waiting.question) : "";
    branches.push({
      objective: {
        id: "objective_" + objectiveToken,
        label: objectiveLabel,
        state: objectiveState,
        parent: "flyd",
        objectiveId: objective.id,
        ...(objective.lead ? { lead: LEADS[objective.lead].name } : {}),
        ...(objective.responsibilityId ? { responsibilityId: objective.responsibilityId } : {}),
        ...(heading && !looksLikeTest(heading) ? { about: safeAbout(heading) } : {}),
        ...(project ? { project } : {}),
        updatedAt: objective.updatedAt,
        ...(detailFor(objectiveState) ? { blocker: detailFor(objectiveState) } : {}),
        ...(waiting && question ? { decision: { question, options: (waiting.options ?? []).map(safeQuestion).filter(Boolean).slice(0, 6), reportId: waiting.reportId } } : {}),
      },
      teams: [...teams.entries()].map(([team, runs]) => ({
        team: {
          id: `team_${objectiveToken}_${team}`,
          label: NAMES[team],
          state: aggregate(runs.map((run) => run.state)),
          parent: "objective_" + objectiveToken,
          team,
          objectiveId: objective.id,
          ...(objective.lead ? { lead: LEADS[objective.lead].name } : {}),
          ...(project ? { project } : {}),
          updatedAt: runs.at(-1)?.updatedAt ?? objective.updatedAt,
        },
        runs,
      })),
    });
  }
  const direct = directBranch(objectives, domainRuns, MAX_RUNS - count, now, exists);
  if (direct) branches.push(direct);
  if (!branches.length) return { nodes: [] };
  const rootState = aggregate(branches.map((branch) => branch.objective.state));
  const nodes: OrgNode[] = [
    { id: "flyd", label: "Flyd", state: rootState, parent: "" },
  ];
  for (const branch of branches) {
    nodes.push(branch.objective);
    for (const team of branch.teams) nodes.push(team.team, ...team.runs);
  }
  return { nodes };
}

/** What a run Flyd handed straight to a team (the legacy path, no goal) is doing, in the same words as a planned run. */
function directState(run: DomainRun, now: number): OrgState | null {
  const updatedAt = Date.parse(run.updatedAt);
  if (!Number.isFinite(updatedAt)) return null;
  const age = now - updatedAt;
  switch (run.status) {
    case "cancelled": return null;
    case "failed": return age <= TERMINAL_KEEP_MS ? "failed" : null;
    case "completed": return age <= TERMINAL_KEEP_MS ? "done" : null;
    case "incomplete": return age <= TERMINAL_KEEP_MS ? "review" : null;
    case "needs_decision": return age <= DIRECT_ACTIVE_KEEP_MS ? "blocked" : null;
    case "queued": return age <= DIRECT_ACTIVE_KEEP_MS ? "delegated" : null;
    case "accepted":
    case "working":
      if (age > DIRECT_ACTIVE_KEEP_MS) return null;
      return age > STALE_AFTER_MS ? "stale" : run.status;
    default: return null;
  }
}

/** Every domain run no goal's plan points at, gathered under one "Direct work" goal so nothing delegated is invisible. */
function directBranch(
  objectives: readonly Objective[],
  domainRuns: readonly DomainRun[],
  room: number,
  now: number,
  exists: (path: string) => boolean,
): { objective: OrgNode; teams: Array<{ team: OrgNode; runs: OrgNode[] }> } | null {
  // A goal owns every run it ever sent, not only the latest attempt its plan points at: an earlier attempt is that
  // same piece of work, never a second item of "direct work".
  const claimed = new Set<string>();
  for (const objective of objectives) {
    for (const ref of objective.runs ?? []) claimed.add(ref);
    for (const run of objective.plan ?? []) if (run.ref) claimed.add(run.ref);
  }
  const found = domainRuns
    .filter((run) => !claimed.has(run.id) && TEAMS.includes(run.request.domain))
    .map((run) => ({ run, state: directState(run, now) }))
    .filter((entry): entry is { run: DomainRun; state: OrgState } => entry.state !== null && !looksLikeTest(entry.run.request.intendedOutcome) && showsNow(entry.state, entry.run.updatedAt, now))
    .sort((a, b) => b.run.updatedAt.localeCompare(a.run.updatedAt) || a.run.id.localeCompare(b.run.id))
    .slice(0, Math.max(0, room));
  if (!found.length) return null;
  const goal = "objective_" + token("direct-work");
  const teams = new Map<DomainId, OrgNode[]>();
  for (const { run, state } of found) {
    const domain = run.request.domain;
    const artifact = resultUrl(run);
    const file = resultFile(run, undefined, exists);
    teams.set(domain, [...(teams.get(domain) ?? []), {
      id: runId("direct-work", run.id),
      label: plainTitle(run.request.intendedOutcome),
      doing: plainDoing(run.request.intendedOutcome),
      about: safeAbout(run.request.intendedOutcome),
      gist: gistOf(run.request.intendedOutcome),
      state,
      parent: `team_${token("direct-work")}_${domain}`,
      team: domain,
      updatedAt: run.updatedAt,
      ...(artifact ? { evidenceUrl: artifact } : {}),
      ...(file ? { resultPath: file } : {}),
      ...(detailFor(state) ? { blocker: detailFor(state) } : {}),
    }]);
  }
  const updatedAt = found[0]!.run.updatedAt;
  return {
    objective: {
      id: goal,
      label: "Direct work",
      state: aggregate([...teams.values()].flat().map((run) => run.state)),
      parent: "flyd",
      updatedAt,
    },
    teams: [...teams.entries()].map(([team, runs]) => ({
      team: {
        id: `team_${token("direct-work")}_${team}`,
        label: NAMES[team],
        state: aggregate(runs.map((run) => run.state)),
        parent: goal,
        team,
        updatedAt: runs[0]!.updatedAt,
      },
      runs,
    })),
  };
}

/** A question or option as one plain line: no control characters, bounded. */
export function safeQuestion(value: string): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
}

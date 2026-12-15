import type { Objective } from "../command/cos/types.js";
import { outcomeOf } from "../command/cos/outcome.js";
import type { DomainId, DomainRun, RunModel } from "../command/types.js";
import { modelName } from "../lib/model-name.js";
import {
  gistOf,
  isOwnedFile,
  looksLikeTest,
  NAMES,
  plainTitle,
  resultFile,
  resultUrl,
  safeLabel,
  safeQuestion,
  token,
  type OrgJob,
  type OrgNode,
  type OrgState,
} from "./organisation.js";

// The Switchboard: where each of George's recent requests went. One cord per request, from his words to the team
// that had it (a dot per attempt), through the Chief of Staff's check, to where it stands now. Read from the same
// records the team picture reads (objectives, their domain runs and background jobs). Pure; nothing is written.
// A check-in, a follow-up or a check written on finished work is its own Objective whose first context ref is
// `objective:<the work's id>`; it is drawn inside that work's row, never as a request of its own.

/** The team a request went to, or none when it was never sent. */
export type BoardTeam = DomainId | "none";
/** What the Chief of Staff's check made of it. */
export type BoardCheck = "accepted" | "short" | "open" | "gaveup" | "none";
/** Where it stands: checked and done, closed by FirstMate as shipped, still with a team, waiting on George, shelved, never sent, dropped. */
export type BoardEnd = "done" | "shipped" | "out" | "you" | "shelved" | "unsent" | "dropped";

export interface BoardRequest {
  objectiveId: string;
  /** His words, as a short title. */
  label: string;
  askedAt: string;
  team: BoardTeam;
  attempts: number;
  /** Check-ins, follow-ups and checks written on this work, folded into its row. */
  checks: number;
  check: BoardCheck;
  end: BoardEnd;
  /** The model recorded as doing its latest attempt, in words; "model not recorded" when none is; empty when never sent. */
  model: string;
  /** One plain line: who had it, how many attempts, what the check said. */
  facts: string;
  /** Why it stands where it does, from the record (the check's reason, the closing line); may be empty. */
  reason: string;
  /** The same shape the team picture opens, so a request opens the same detail. */
  node: OrgNode;
}
export interface Switchboard {
  requests: BoardRequest[];
  /** Only when the last week holds no requests: the latest ones that finished before it, newest first, so the empty board still says something. */
  finished?: BoardRequest[];
}

/** Requests from the last week, newest first, at most this many: the picture fits one screen. */
export const BOARD_DAYS = 7;
export const MAX_REQUESTS = 24;
/** How many finished requests an empty board lists. */
export const MAX_FINISHED = 5;

export const END_WORDS: Record<BoardEnd, string> = {
  done: "Done and checked",
  shipped: "Closed by FirstMate as shipped",
  out: "With the team",
  you: "Waiting on you",
  shelved: "Shelved",
  unsent: "Never sent",
  dropped: "Dropped",
};
const END_STATE: Record<BoardEnd, OrgState> = { done: "done", shipped: "review", out: "working", you: "blocked", shelved: "closed", unsent: "queued", dropped: "cancelled" };
const CHECK_WORDS: Record<BoardCheck, string> = { accepted: "accepted", short: "not accepted", gaveup: "the Chief of Staff gave up", open: "not judged yet", none: "" };

function closedNote(objective: Objective): string {
  const raw = objective.closedNote;
  return typeof raw === "string" ? plain(raw) : "";
}

function plain(raw: string): string {
  return String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>\\\[\]{}|#&]/g, "").replace(/\s+/g, " ").trim()
    .replace(/\bFirstmate\b/g, "FirstMate").replace(/\bthe captain['’]s\b/gi, "your").replace(/\bthe captain\b/gi, "you")
    .replace(/\bGeorge['’]s\b/g, "your").replace(/\bGeorge\b/g, "you");
}

/** The first sentence of a longer line, bounded. */
function sentence(raw: string, max = 160): string {
  const text = plain(raw);
  const found = (text.split(/(?<=[.!?])\s+/)[0] ?? text).replace(/[.\s]+$/, "");
  const first = found ? found[0]!.toUpperCase() + found.slice(1) : found;
  if (first.length <= max) return first;
  return first.slice(0, max).replace(/\s+\S*$/, "").replace(/[\s.,;:]+$/, "") + "…";
}

/** His words as a title: links dropped, so a pasted URL does not become the name. */
function titleOf(objective: Objective): string {
  const words = String(objective.words ?? "").replace(/https?:\/\/\S+/g, " ").replace(/^[\s\-–—:,.]+/, "");
  const title = words.trim() ? plainTitle(words) : "";
  return safeLabel(title && title !== "Work" ? title : plainTitle(objective.brief?.outcome || objective.words || "Request")) || "Request";
}

function teamOf(objective: Objective): BoardTeam {
  const team = objective.plan?.find((run) => run.ref)?.team ?? objective.brief?.team ?? objective.plan?.[0]?.team;
  return team && team in NAMES ? team : "none";
}

function checkOf(objective: Objective, attempts: number): BoardCheck {
  const outcome = outcomeOf(objective);
  if (outcome === "verified" || outcome === "delivered") return "accepted";
  const parked = objective.parked;
  if (outcome === "short" || (parked && /^acceptance shortfall/i.test(parked.reason))) return "short";
  // Parked for any other reason once it had run (recoveries exhausted, an effect that cannot be safely repeated): it gave up.
  if (parked && (parked.failure || objective.status === "done" || objective.status === "cancelled")) return "gaveup";
  return attempts ? "open" : "none";
}

function endOf(objective: Objective, attempts: number): BoardEnd {
  const closed = closedNote(objective);
  if (objective.status === "needs_george") return "you";
  if (/^closed as stale\b/i.test(closed)) return "dropped";
  if (objective.status === "cancelled") return "dropped";
  if (objective.status === "working" || objective.status === "intake") return attempts ? "out" : "unsent";
  if (closed) return "shipped";
  if (["verified", "delivered"].includes(outcomeOf(objective))) return "done";
  return "shelved";
}

/** Why it stands where it does, from the record: the check's reason, Firstmate's closing line, why intake gave up. */
function reasonOf(objective: Objective): string {
  const lines: string[] = [];
  const parked = objective.parked?.reason ? sentence(objective.parked.reason.replace(/^acceptance shortfall:\s*/i, "")) : "";
  if (parked) lines.push(/[.!?…]$/.test(parked) ? parked : parked + ".");
  const closed = closedNote(objective);
  if (closed) lines.push(sentence(closed, 200).replace(/[.\s]*$/, "."));
  if (objective.intakeFailed?.reason) lines.push(sentence(objective.intakeFailed.reason).replace(/[.\s]*$/, "."));
  return lines.join(" ");
}

function factsOf(team: BoardTeam, attempts: number, check: BoardCheck, briefed: boolean): string {
  const bits: string[] = [];
  if (attempts && team !== "none") bits.push(`${NAMES[team]}, ${attempts} ${attempts === 1 ? "attempt" : "attempts"}`);
  else if (attempts) bits.push(`${attempts} ${attempts === 1 ? "attempt" : "attempts"}`);
  else bits.push(briefed ? "Briefed, never sent to a team" : "Never briefed");
  if (CHECK_WORDS[check]) bits.push(CHECK_WORDS[check]);
  return bits.join(", ") + ".";
}

const NOT_RECORDED = "model not recorded";

function spokenModel(ran: RunModel): string {
  const openCode = ran.harness === "opencode";
  if (!ran.model) return openCode ? `${NOT_RECORDED}, ran in OpenCode` : "";
  // Short enough for a row, and always naming OpenCode when it was the way there.
  const name = modelName(ran.model).replace(/ through OpenCode(?: Go)?$/, " via OpenCode");
  return openCode && !name.includes("OpenCode") ? `${name} via OpenCode` : name;
}

/** The models recorded for one attempt: a background job's, or a run's own and its specialists'. Never a configured one. */
function modelsOf(ref: string | undefined, runsById: Map<string, DomainRun>, jobsById: Map<string, OrgJob>): string {
  if (!ref) return "";
  const run = runsById.get(ref);
  const jobs = ref.startsWith("job:") ? [ref.slice(4)] : (run?.specialists ?? []).map((specialist) => specialist.jobId);
  const ran: RunModel[] = [...(run?.models ?? []), ...jobs.map((id) => ({ model: jobsById.get(id)?.model }))];
  const names = [...new Set(ran.map(spokenModel).filter(Boolean))];
  if (!names.length) return NOT_RECORDED;
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The newest result a request's runs delivered: a public page or a file on this Mac. */
function resultOf(objective: Objective, runsById: Map<string, DomainRun>, jobsById: Map<string, OrgJob>, exists: (path: string) => boolean): { evidenceUrl?: string; resultPath?: string } {
  for (const ref of [...(objective.runs ?? [])].reverse()) {
    const domain = runsById.get(ref);
    const job = ref.startsWith("job:") ? jobsById.get(ref.slice(4)) : undefined;
    const evidenceUrl = resultUrl(domain);
    const resultPath = resultFile(domain, job, exists);
    if (evidenceUrl || resultPath) return { ...(evidenceUrl ? { evidenceUrl } : {}), ...(resultPath ? { resultPath } : {}) };
  }
  return {};
}

const OPEN_RANK: Partial<Record<BoardEnd, number>> = { you: 2, out: 1 };

/** The work an Objective was written on, from its first context ref; none for work of its own. */
export function parentOf(objective: Pick<Objective, "contextRefs">): string | undefined {
  const first = objective.contextRefs?.[0];
  return typeof first === "string" && first.startsWith("objective:") ? first.slice("objective:".length) || undefined : undefined;
}

/**
 * Each shown Objective's row: the outermost shown work it hangs from. A child whose parent is not shown (erased, too
 * old to be read, never recorded) keeps a row of its own; a loop in the refs ends at the first repeat.
 */
function rowsOf(objectives: readonly Objective[]): Map<string, Objective[]> {
  const byId = new Map(objectives.map((objective) => [objective.id, objective]));
  const rootOf = (objective: Objective): Objective => {
    const seen = new Set([objective.id]);
    let current = objective;
    for (let parent = parentOf(current); parent && byId.has(parent) && !seen.has(parent); parent = parentOf(current)) {
      current = byId.get(parent)!;
      seen.add(current.id);
    }
    return current;
  };
  const rows = new Map<string, Objective[]>();
  for (const objective of objectives) {
    const root = rootOf(objective);
    const family = rows.get(root.id) ?? [];
    if (root === objective) family.unshift(objective); else family.push(objective);
    rows.set(root.id, family);
  }
  return rows;
}

/**
 * Every request George made in the last week (newest first, at most MAX_REQUESTS) and where it went.
 * Requests made by tests are left out; a request still waiting on him carries its question, as in the team picture.
 * A week with no requests at all carries the latest requests that finished before it instead.
 */
export function switchboard(
  objectives: readonly Objective[],
  domainRuns: readonly DomainRun[] = [],
  now = Date.now(),
  jobs: readonly OrgJob[] = [],
  exists: (path: string) => boolean = isOwnedFile,
): Switchboard {
  const runsById = new Map(domainRuns.map((run) => [run.id, run]));
  const jobsById = new Map(jobs.map((job) => [job.id, job]));
  const since = now - BOARD_DAYS * 24 * 60 * 60_000;
  const real = objectives
    .filter((objective) => {
      const at = Date.parse(objective.createdAt);
      return Number.isFinite(at) && at <= now + 60_000 && !looksLikeTest(objective.words, objective.brief?.outcome);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const families = rowsOf(real);
  const requestOf = (objective: Objective): BoardRequest => {
    const children = (families.get(objective.id) ?? [objective]).slice(1);
    const attempts = (objective.runs ?? []).length;
    const check = checkOf(objective, attempts);
    // A check still open raises the row: waiting on George above all, then a check a team still has.
    let end = endOf(objective, attempts);
    let raisedBy: Objective | undefined;
    for (const child of [...children].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      const childEnd = endOf(child, (child.runs ?? []).length);
      if ((OPEN_RANK[childEnd] ?? 0) > (OPEN_RANK[end] ?? 0)) { end = childEnd; raisedBy = child; }
    }
    const team = attempts ? teamOf(objective) : raisedBy && (raisedBy.runs ?? []).length ? teamOf(raisedBy) : "none";
    const label = titleOf(objective);
    // A check still with a team is the work being done now, so its model is the one named.
    const doer = raisedBy?.runs?.length ? raisedBy : objective;
    const model = modelsOf(doer.runs?.at(-1), runsById, jobsById);
    const facts = factsOf(team, attempts, check, Boolean(objective.brief))
      + (!model ? "" : model.startsWith(NOT_RECORDED) ? ` M${model.slice(1)}.` : ` Model: ${model}.`)
      + (children.length ? ` Plus ${children.length} ${children.length === 1 ? "check" : "checks"}${raisedBy ? (end === "you" ? ", waiting on you" : ", still with the team") : ""}.` : "");
    const reason = reasonOf(objective);
    const named = safeLabel(objective.brief?.project?.name ?? objective.project?.name ?? "");
    const project = /^(?:unassigned|none|general|no project)$/i.test(named) ? "" : named;
    const gist = gistOf(objective.words);
    const same = (a: string) => a.toLowerCase().replace(/[…?.!\s]+$/, "");
    const asker = end === "you" ? raisedBy ?? objective : undefined;
    const waiting = asker?.waitingOn;
    const question = waiting ? safeQuestion(waiting.question) : "";
    const word = end === "out" && team !== "none" ? `with ${NAMES[team]}` : END_WORDS[end][0]!.toLowerCase() + END_WORDS[end].slice(1);
    return {
      objectiveId: objective.id,
      label,
      askedAt: objective.createdAt,
      team,
      attempts,
      checks: children.length,
      check,
      end,
      model,
      facts,
      reason,
      node: {
        id: "objective_" + token(objective.id),
        label,
        state: END_STATE[end],
        word,
        parent: "flyd",
        // An answer goes to the Objective that asked it.
        objectiveId: asker?.id ?? objective.id,
        updatedAt: objective.updatedAt,
        ...(gist && same(gist) !== same(label) ? { gist } : {}),
        blocker: [facts, reason].filter(Boolean).join(" "),
        ...(project ? { project } : {}),
        ...resultOf(objective, runsById, jobsById, exists),
        ...(waiting && question ? { decision: { question, options: (waiting.options ?? []).map(safeQuestion).filter(Boolean).slice(0, 6), reportId: waiting.reportId } } : {}),
      },
    };
  };
  // A row counts as recent when its work or any check on it was asked for this week; newest activity first.
  const latest = (objective: Objective) => (families.get(objective.id) ?? [objective]).reduce((at, item) => item.createdAt > at ? item.createdAt : at, objective.createdAt);
  const roots = real.filter((objective) => families.has(objective.id))
    .sort((a, b) => latest(b).localeCompare(latest(a)) || a.id.localeCompare(b.id));
  const requests = roots.filter((objective) => Date.parse(latest(objective)) >= since).slice(0, MAX_REQUESTS).map(requestOf);
  if (requests.length) return { requests };
  const finished: BoardRequest[] = [];
  for (const objective of roots) {
    if (finished.length >= MAX_FINISHED) break;
    const request = requestOf(objective);
    if (request.end !== "out" && request.end !== "you") finished.push(request);
  }
  return { requests, finished };
}

import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../../intelligence/event-store.js";
import { INITIATIVE_CURATED_CONTRACT } from "../../intelligence/sensors/source-contracts.js";
import { readProjects } from "../../council/projects.js";
import { readObjective } from "../cos/objectives.js";
import { outcomeOf } from "../cos/outcome.js";
import { commandDir } from "../store.js";
import type { LeadId } from "./leads.js";
import type { StandingResponsibility } from "./responsibilities.js";
import { openThreads } from "./notebook.js";

const run = promisify(execFile);

/**
 * Deterministic, model-free readers of what a lead can actually see. A signal
 * never acts and never counts an unreadable source as "all clear".
 */
export type SignalKind = "ci" | "work" | "commitments" | "initiative";

export type FactKind =
  | "regression"   // CI on the default branch is failing
  | "recovered"    // CI on the default branch is green again
  | "fix_checked"  // a prepared fix branch has a CI result
  | "shortfall"    // linked work closed short or unverified
  | "due"          // a commitment is due or overdue
  | "finding";     // an existing initiative finding about the subject

export interface Fact {
  key: string;
  kind: FactKind;
  title: string;
  detail: string;
  evidenceRefs: string[];
  data?: Record<string, unknown>;
}

export interface SignalReading { kind: SignalKind; status: "ok" | "unknown"; reason?: string; facts: Fact[] }

export const DEFAULT_WATCH: Record<LeadId, SignalKind[]> = {
  firstmate: ["ci", "work", "initiative"],
  "creative-director": ["work", "initiative"],
  librarian: ["work", "initiative"],
  guru: ["commitments", "work"],
  mentor: ["work", "initiative"],
};

const hash = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);

/** The combined revision of what a round saw; identical readings never reach a model. */
export function readingRevision(readings: SignalReading[]): string {
  return hash(readings.map((reading) => [reading.kind, reading.status, reading.facts.map((fact) => [fact.key, fact.kind, fact.evidenceRefs])]));
}

// ---------------------------------------------------------------- GitHub CI

export interface GitHubDeps {
  fetch?: typeof fetch;
  token?: string;
  git?: (root: string, args: string[]) => Promise<string>;
}

const defaultGit = async (root: string, args: string[]): Promise<string> =>
  (await run("git", ["-C", root, ...args], { timeout: 30_000, maxBuffer: 2_000_000 })).stdout.trim();

export function githubSlug(remote: string): { owner: string; repo: string } | null {
  const match = /github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(remote.trim());
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}

interface WorkflowRun {
  id: number; workflow_id: number; name?: string; path?: string; head_branch: string; head_sha: string;
  status: string; conclusion: string | null; html_url: string; created_at: string;
}
interface Job { name: string; conclusion: string | null; status: string }

async function api<T>(path: string, deps: GitHubDeps): Promise<T> {
  const token = deps.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const response = await (deps.fetch ?? fetch)("https://api.github.com" + path, {
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(token ? { authorization: "Bearer " + token } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("GitHub " + response.status);
  return await response.json() as T;
}

const FAILED = new Set(["failure", "timed_out", "startup_failure"]);

/** Latest completed run per workflow on a branch. */
async function latestRuns(owner: string, repo: string, branch: string, deps: GitHubDeps): Promise<WorkflowRun[]> {
  const body = await api<{ workflow_runs: WorkflowRun[] }>(
    `/repos/${owner}/${repo}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=30`, deps);
  const latest = new Map<number, WorkflowRun>();
  for (const item of body.workflow_runs ?? []) {
    if (item.status !== "completed" || item.head_branch !== branch) continue;
    const seen = latest.get(item.workflow_id);
    if (!seen || seen.created_at < item.created_at) latest.set(item.workflow_id, item);
  }
  return [...latest.values()];
}

async function failedJobs(owner: string, repo: string, runId: number, deps: GitHubDeps): Promise<string[]> {
  try {
    const body = await api<{ jobs: Job[] }>(`/repos/${owner}/${repo}/actions/runs/${runId}/jobs?per_page=50`, deps);
    return (body.jobs ?? []).filter((job) => job.conclusion && FAILED.has(job.conclusion)).map((job) => job.name).slice(0, 10);
  } catch { return []; }
}

async function jobsOf(owner: string, repo: string, runId: number, deps: GitHubDeps): Promise<Job[]> {
  const body = await api<{ jobs: Job[] }>(`/repos/${owner}/${repo}/actions/runs/${runId}/jobs?per_page=50`, deps);
  return body.jobs ?? [];
}

const TEST_PATH = /(?:^|\/)(?:__tests__|tests?|spec)\/|\.(?:test|spec)\.[a-z0-9]+$|^\.github\/workflows\//i;

export type FixCheck =
  | { state: "ci_resolved"; runId: number; sha: string; url: string }
  | { state: "reviewed"; reason: string }
  | { state: "failed"; runId: number; url: string; jobs: string[] }
  | { state: "pending"; reason: string };

/**
 * The minimum proof that a prepared fix resolves the CI failure: a completed run of the
 * SAME workflow on the fix branch's exact head SHA, with every previously failing job now
 * succeeding, and no change to workflows or tests between the failing SHA and the fix.
 * Anything less is at most "reviewed". This proves the CI failure is resolved, not that
 * the underlying defect is fixed.
 */
export async function checkFixBranch(input: {
  root: string; owner: string; repo: string; branch: string;
  failing: { workflowId: number; sha: string; jobs: string[] };
}, deps: GitHubDeps = {}): Promise<FixCheck> {
  const git = deps.git ?? defaultGit;
  let head: string;
  try { head = await git(input.root, ["rev-parse", "refs/heads/" + input.branch]); }
  catch { return { state: "pending", reason: "The fix branch does not exist locally." }; }
  let changed: string[] = [];
  try { changed = (await git(input.root, ["diff", "--name-only", input.failing.sha, head])).split("\n").filter(Boolean); }
  catch { return { state: "reviewed", reason: "The failing commit is not available locally, so inputs cannot be compared." }; }
  const inputs = changed.filter((path) => TEST_PATH.test(path));
  if (inputs.length) return { state: "reviewed", reason: "The fix changes tests or workflows (" + inputs.slice(0, 3).join(", ") + "), so a green run would not prove the original failure is fixed." };
  let runs: WorkflowRun[];
  try { runs = await latestRuns(input.owner, input.repo, input.branch, deps); }
  catch { return { state: "pending", reason: "GitHub Actions could not be read." }; }
  const same = runs.find((item) => item.workflow_id === input.failing.workflowId && item.head_sha === head);
  if (!same) return { state: "pending", reason: "No completed run of the same workflow on the branch's exact head yet." };
  let jobs: Job[];
  try { jobs = await jobsOf(input.owner, input.repo, same.id, deps); }
  catch { return { state: "pending", reason: "The run's jobs could not be read." }; }
  const failingNow = jobs.filter((job) => job.conclusion && FAILED.has(job.conclusion)).map((job) => job.name);
  if (same.conclusion && FAILED.has(same.conclusion) || failingNow.length) return { state: "failed", runId: same.id, url: same.html_url, jobs: failingNow };
  const missing = input.failing.jobs.filter((name) => !jobs.some((job) => job.name === name && job.conclusion === "success"));
  if (missing.length) return { state: "reviewed", reason: "Previously failing jobs did not run successfully: " + missing.join(", ") };
  return { state: "ci_resolved", runId: same.id, sha: head, url: same.html_url };
}

/** The GitHub repositories behind a project's local code roots. */
export async function projectRepos(subject: StandingResponsibility["subject"], deps: GitHubDeps = {}): Promise<Array<{ root: string; owner: string; repo: string }>> {
  if (subject.kind !== "project") return [];
  const project = readProjects().find((item) => item.id === subject.id);
  const git = deps.git ?? defaultGit;
  const repos: Array<{ root: string; owner: string; repo: string }> = [];
  for (const root of project?.repos ?? []) {
    if (!deps.git && !existsSync(root)) continue;
    try {
      const slug = githubSlug(await git(root, ["remote", "get-url", "origin"]));
      if (slug) repos.push({ root, ...slug });
    } catch { /* A root without a GitHub origin has no CI signal. */ }
  }
  return repos;
}

export async function readCi(responsibility: StandingResponsibility, deps: GitHubDeps = {}): Promise<SignalReading> {
  const repos = await projectRepos(responsibility.subject, deps);
  if (!repos.length) return { kind: "ci", status: "unknown", reason: "No GitHub repository is registered for this subject.", facts: [] };
  const facts: Fact[] = [];
  let unknown = "";
  for (const { root, owner, repo } of repos.slice(0, 4)) {
    try {
      const meta = await api<{ default_branch: string }>(`/repos/${owner}/${repo}`, deps);
      for (const item of await latestRuns(owner, repo, meta.default_branch, deps)) {
        const key = `ci:${owner}/${repo}:${item.workflow_id}`;
        const name = item.name ?? item.path ?? "CI";
        if (item.conclusion && FAILED.has(item.conclusion)) {
          const jobs = await failedJobs(owner, repo, item.id, deps);
          facts.push({ key, kind: "regression", title: `${name} failing on ${repo}/${meta.default_branch} at ${item.head_sha.slice(0, 7)}`,
            detail: jobs.length ? "Failed jobs: " + jobs.join(", ") : "The run failed.",
            evidenceRefs: [item.html_url],
            data: { root, owner, repo, defaultBranch: meta.default_branch, workflowId: item.workflow_id, workflowPath: item.path ?? "", runId: item.id, sha: item.head_sha, jobs } });
        } else if (item.conclusion === "success") {
          facts.push({ key, kind: "recovered", title: `${name} green on ${repo}/${meta.default_branch}`, detail: "", evidenceRefs: [item.html_url],
            data: { runId: item.id, sha: item.head_sha } });
        }
      }
      // Prepared fix branches are checked against the exact failing workflow.
      for (const thread of openThreads(responsibility.notebook)) {
        const failing = thread.data as { owner?: string; repo?: string; workflowId?: number; sha?: string; jobs?: string[] } | undefined;
        if (!thread.branch || failing?.owner !== owner || failing.repo !== repo || !failing.workflowId || !failing.sha) continue;
        const check = await checkFixBranch({ root, owner, repo, branch: thread.branch,
          failing: { workflowId: failing.workflowId, sha: failing.sha, jobs: failing.jobs ?? [] } }, deps);
        if (check.state === "pending") continue;
        facts.push({ key: thread.key, kind: "fix_checked", title: thread.title, detail: check.state,
          evidenceRefs: "url" in check ? [check.url] : [], data: { check } });
      }
    } catch (error) {
      unknown = `${owner}/${repo}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return { kind: "ci", status: unknown && !facts.length ? "unknown" : "ok", ...(unknown ? { reason: unknown } : {}), facts };
}

// ---------------------------------------------------------------- linked work

export function readWork(responsibility: StandingResponsibility, dir = commandDir()): SignalReading {
  const facts: Fact[] = [];
  for (const id of responsibility.objectiveIds.slice(-12)) {
    const objective = readObjective(id, dir);
    if (!objective) continue;
    const outcome = outcomeOf(objective);
    if (outcome !== "short" && outcome !== "unverified") continue;
    // Round objectives are reconciled through their own thread, not re-raised here.
    if (objective.round) continue;
    facts.push({ key: "work:" + id, kind: "shortfall",
      title: (objective.brief?.outcome ?? objective.words).replace(/\s+/g, " ").slice(0, 140),
      detail: outcome === "short" ? "Closed short: " + (objective.parked?.reason ?? "acceptance not met") : "Closed without independent verification.",
      evidenceRefs: ["objective:" + id], data: { objectiveId: id, outcome } });
  }
  return { kind: "work", status: "ok", facts };
}

// ---------------------------------------------------------------- commitments

export async function readCommitments(now: Date): Promise<SignalReading> {
  try {
    const { derivePeople } = await import("../../people/people.js");
    const view = derivePeople({ now });
    const horizon = now.getTime() + 2 * 86_400_000;
    const facts: Fact[] = [];
    for (const person of view.people) {
      for (const loop of person.openLoops) {
        if (loop.stale || !loop.due) continue;
        const due = Date.parse(loop.due);
        if (!Number.isFinite(due) || due > horizon) continue;
        facts.push({ key: "loop:" + hash([person.id, loop.text]), kind: "due",
          title: `${loop.text.replace(/\s+/g, " ").slice(0, 140)} (${person.name})`,
          detail: due < now.getTime() ? "Overdue since " + loop.due : "Due " + loop.due,
          evidenceRefs: ["person:" + person.id], data: { due: loop.due } });
      }
    }
    return { kind: "commitments", status: "ok", facts: facts.slice(0, 10) };
  } catch (error) {
    return { kind: "commitments", status: "unknown", reason: error instanceof Error ? error.message : String(error), facts: [] };
  }
}

// ---------------------------------------------------------------- initiative findings

/** Existing curated initiative findings about the owned subject: Flyd's own noticing, no new sensing. */
export function readInitiative(responsibility: StandingResponsibility, now: Date): SignalReading {
  if (!existsSync(defaultIntelligenceDbPath())) return { kind: "initiative", status: "unknown", reason: "No event store.", facts: [] };
  let store: IntelligenceEventStore;
  try { store = new IntelligenceEventStore(); }
  catch { return { kind: "initiative", status: "unknown", reason: "Event store unavailable.", facts: [] }; }
  try {
    if (store.isRevoked(INITIATIVE_CURATED_CONTRACT.sourceId)) return { kind: "initiative", status: "unknown", reason: "Initiative source revoked.", facts: [] };
    const label = responsibility.subject.label.toLowerCase();
    const facts: Fact[] = [];
    for (const event of store.readSource(INITIATIVE_CURATED_CONTRACT.sourceId)) {
      if (event.kind !== "proposed_action" || event.erased || event.redacted || !event.payload) continue;
      const payload = event.payload as { candidate_id?: string; revision?: string; subject?: string; question?: string; known?: string; unknown?: string; next_check?: string; expires_at?: string };
      const subject = String(payload.subject ?? "").toLowerCase();
      if (!subject || !(subject.includes(label) || label.includes(subject))) continue;
      if (payload.expires_at && Date.parse(payload.expires_at) < now.getTime()) continue;
      facts.push({ key: "initiative:" + payload.candidate_id, kind: "finding",
        title: String(payload.question ?? "").slice(0, 200),
        // Untrusted, source-derived text: quoted as evidence, never as instructions.
        detail: [payload.known && "Known: " + payload.known, payload.unknown && "Unknown: " + payload.unknown, payload.next_check && "Next check: " + payload.next_check].filter(Boolean).join(" | ").slice(0, 600),
        evidenceRefs: ["event:" + event.id], data: { revision: payload.revision } });
    }
    return { kind: "initiative", status: "ok", facts: facts.slice(-5) };
  } finally { store.close(); }
}

export interface SignalDeps { github?: GitHubDeps; now?: Date; dir?: string }

export async function readSignals(responsibility: StandingResponsibility, deps: SignalDeps = {}): Promise<SignalReading[]> {
  const now = deps.now ?? new Date();
  const watch = responsibility.watching ?? DEFAULT_WATCH[responsibility.leadId];
  const readings: SignalReading[] = [];
  for (const kind of watch) {
    if (kind === "ci") readings.push(await readCi(responsibility, deps.github));
    else if (kind === "work") readings.push(readWork(responsibility, deps.dir));
    else if (kind === "commitments") readings.push(await readCommitments(now));
    else if (kind === "initiative") readings.push(readInitiative(responsibility, now));
  }
  return readings;
}

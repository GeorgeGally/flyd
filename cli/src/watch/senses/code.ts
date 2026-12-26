// Code: CI on the default branch of every repository George is working in, and failing checks on his open pull
// requests that are not the pull request's fault. Uses the GitHub token `gh` already holds; reads only.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { githubSlug, type GitHubDeps } from "../../command/entourage/signals.js";
import type { Fact, Sense, SenseReading } from "../facts.js";

const run = promisify(execFile);
const FAILED = new Set(["failure", "timed_out", "startup_failure"]);
/** A repository counts as his current work when it had a local commit this recently. */
export const ACTIVE_MS = 21 * 86_400_000;
export const MAX_REPOS = 12;
/** Paths that cannot break a build: a red check on a pull request that only touches these is everyone's problem. */
const INERT = /(?:^|\/)(?:docs?|\.github\/ISSUE_TEMPLATE)\/|\.(?:md|mdx|txt|png|jpe?g|gif|svg|webp)$|(?:^|\/)(?:LICENSE|CHANGELOG|AGENTS|CLAUDE)(?:\.\w+)?$/i;

export interface Repo { root: string; owner: string; repo: string }

interface WorkflowRun { id: number; workflow_id: number; name?: string; path?: string; head_branch: string; head_sha: string; status: string; conclusion: string | null; html_url: string; created_at: string }

export interface CodeDeps extends GitHubDeps {
  repos?: () => Promise<Repo[]>;
}

let cachedToken: { value: string | undefined; at: number } | undefined;

/** The token `gh` holds, when there is none in the environment. Never logged or stored. */
export async function githubToken(): Promise<string | undefined> {
  const env = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  if (env) return env;
  if (cachedToken && Date.now() - cachedToken.at < 3_600_000) return cachedToken.value;
  let value: string | undefined;
  for (const gh of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
    try { value = (await run(gh, ["auth", "token"], { timeout: 10_000 })).stdout.trim() || undefined; if (value) break; } catch { /* next */ }
  }
  cachedToken = { value, at: Date.now() };
  return value;
}

async function api<T>(path: string, deps: CodeDeps, token: string | undefined): Promise<T> {
  const response = await (deps.fetch ?? fetch)("https://api.github.com" + path, {
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(token ? { authorization: "Bearer " + token } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("GitHub " + response.status);
  return await response.json() as T;
}

/** The GitHub repositories with a local commit in the last three weeks, one per slug. */
export async function activeRepos(now: Date): Promise<Repo[]> {
  const { refreshRepoRegistry } = await import("../../runtime/repo-registry.js");
  const found = new Map<string, Repo & { last: number }>();
  for (const { root } of await refreshRepoRegistry()) {
    try {
      const [remote, last] = await Promise.all([
        run("git", ["-C", root, "remote", "get-url", "origin"], { timeout: 5_000 }).then((out) => out.stdout.trim()),
        run("git", ["-C", root, "log", "-1", "--format=%ct"], { timeout: 5_000 }).then((out) => Number(out.stdout.trim()) * 1000),
      ]);
      const slug = githubSlug(remote);
      if (!slug || !Number.isFinite(last) || now.getTime() - last > ACTIVE_MS) continue;
      const id = `${slug.owner}/${slug.repo}`.toLowerCase();
      const seen = found.get(id);
      if (!seen || seen.last < last) found.set(id, { root, ...slug, last });
    } catch { /* no origin, or not readable: no CI signal */ }
  }
  return [...found.values()].sort((a, b) => b.last - a.last).slice(0, MAX_REPOS).map(({ last: _last, ...repo }) => repo);
}

function latestPerWorkflow(runs: WorkflowRun[], branch?: string): WorkflowRun[] {
  const latest = new Map<number, WorkflowRun>();
  for (const item of runs) {
    if (item.status !== "completed" || (branch && item.head_branch !== branch)) continue;
    const seen = latest.get(item.workflow_id);
    if (!seen || seen.created_at < item.created_at) latest.set(item.workflow_id, item);
  }
  return [...latest.values()];
}

/** What one repository's CI says now. */
export async function readRepoCi({ owner, repo }: Repo, deps: CodeDeps, token: string | undefined, now: Date): Promise<{ facts: Fact[]; prUnread: boolean }> {
  const facts: Fact[] = [];
  let prUnread = false;
  const unread = <T>(fallback: T) => (): T => { prUnread = true; return fallback; };
  const meta = await api<{ default_branch: string }>(`/repos/${owner}/${repo}`, deps, token);
  const main = meta.default_branch;
  const runs = await api<{ workflow_runs: WorkflowRun[] }>(`/repos/${owner}/${repo}/actions/runs?branch=${encodeURIComponent(main)}&per_page=30`, deps, token);
  const green = new Set<number>();
  for (const item of latestPerWorkflow(runs.workflow_runs ?? [], main)) {
    const key = `ci:${owner}/${repo}:${item.workflow_id}`;
    const name = item.name ?? item.path ?? "CI";
    if (item.conclusion && FAILED.has(item.conclusion)) {
      facts.push({ key, sense: "code", kind: "broke", severity: 1, subject: `${repo} CI`, since: item.created_at,
        title: `${name} is failing on ${repo}'s ${main} branch.`, detail: `Latest run on ${main} failed at ${item.head_sha.slice(0, 7)}.`,
        evidenceRefs: [item.html_url], data: { owner, repo, workflowId: item.workflow_id, runId: item.id, sha: item.head_sha } });
    } else if (item.conclusion === "success") {
      green.add(item.workflow_id);
      facts.push({ key, sense: "code", kind: "recovered", severity: 1, subject: `${repo} CI`, since: item.created_at,
        title: `${name} is green again on ${repo}'s ${main} branch.`, detail: "", evidenceRefs: [item.html_url], data: {} });
    }
  }
  // His open pull requests from the last few days: a red check that cannot be the pull request's own doing is everyone's problem.
  const pulls = await api<Array<{ number: number; title: string; updated_at: string; head: { sha: string }; html_url: string }>>(
    `/repos/${owner}/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=5`, deps, token).catch(unread([]));
  for (const pull of pulls) {
    if (now.getTime() - Date.parse(pull.updated_at) > 3 * 86_400_000) continue;
    const prRuns = await api<{ workflow_runs: WorkflowRun[] }>(`/repos/${owner}/${repo}/actions/runs?head_sha=${pull.head.sha}&per_page=20`, deps, token).catch(unread({ workflow_runs: [] as WorkflowRun[] }));
    const failing = latestPerWorkflow(prRuns.workflow_runs ?? []).filter((item) => item.conclusion && FAILED.has(item.conclusion) && green.has(item.workflow_id));
    if (!failing.length) continue;
    const files = await api<Array<{ filename: string }>>(`/repos/${owner}/${repo}/pulls/${pull.number}/files?per_page=100`, deps, token).catch(unread(null));
    if (!files?.length || !files.every((file) => INERT.test(file.filename))) continue;
    for (const item of failing) {
      const name = item.name ?? item.path ?? "CI";
      facts.push({ key: `ci:${owner}/${repo}:${item.workflow_id}:not-the-pr`, sense: "code", kind: "broke", severity: 1, subject: `${repo} CI`, since: item.created_at,
        title: `${name} fails on ${repo} for a reason that is not the pull request's: every pull request will fail it until it is fixed.`,
        detail: `Pull request #${pull.number} only changes documentation or images, and ${name} failed on it.`,
        evidenceRefs: [item.html_url, pull.html_url], data: { owner, repo, workflowId: item.workflow_id, pull: pull.number } });
    }
  }
  return { facts, prUnread };
}

export function codeSense(deps: CodeDeps = {}): Sense {
  return {
    id: "code",
    everyMs: 15 * 60_000,
    async read(_cursor, now): Promise<SenseReading> {
      const token = deps.token ?? await githubToken();
      if (!token && !deps.fetch) return { status: "unknown", reason: "No GitHub token.", facts: [], cursor: null };
      const repos = await (deps.repos ?? (() => activeRepos(now)))();
      const facts: Fact[] = [];
      const keep: string[] = [];
      const failed: string[] = [];
      for (const repo of repos) {
        try {
          const read = await readRepoCi(repo, deps, token, now);
          facts.push(...read.facts);
          if (read.prUnread) keep.push(`ci:${repo.owner}/${repo.repo}:`);
        }
        // One repository GitHub would not answer for keeps its loops as they were.
        catch (error) { keep.push(`ci:${repo.owner}/${repo.repo}:`); failed.push(`${repo.owner}/${repo.repo}: ${error instanceof Error ? error.message : String(error)}`); }
      }
      if (repos.length && failed.length === repos.length) return { status: "unknown", reason: failed.join("; "), facts: [], cursor: null };
      return { status: "ok", facts, keep, ...(failed.length ? { reason: failed.join("; ") } : {}), cursor: { repos: repos.map((repo) => `${repo.owner}/${repo.repo}`) } };
    },
  };
}

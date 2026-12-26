// Delivery: work merged into Flyd that is not running yet. Merged pull requests on GitHub (the token `gh` holds,
// read only), checked against the build each place runs: Core on this Mac (`/health`), the installed Flyd app (the
// commit `make install` stamps into its Info.plist) and, when FLYD_PHONE_SERVER_ORIGIN names it, the phone server
// (`/healthz`). Each place is one fact whose words stay the same while it stays behind, so he hears it once at a
// check-in; it closes quietly once that place runs the merge. No model, nothing written anywhere but its cursor.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { githubSlug } from "../../command/entourage/signals.js";
import {
  assessDelivery, gitContainsCommit, gitHasCommit, observeRunningBuild, surfacesFor,
  type BuildSurface, type ContainsCommit,
} from "../../runtime/delivery-evidence.js";
import type { Fact, Sense, SenseReading } from "../facts.js";
import { flat } from "../facts.js";
import { githubToken } from "./code.js";

const run = promisify(execFile);
const HOUR = 3_600_000;
/** Merged this recently and not running is a fact: a restart within hours is normal. */
export const LIVE_GRACE_MS = 6 * HOUR;
/** Merges older than this are not looked at. */
export const LOOKBACK_MS = 14 * 24 * HOUR;
const MAX_PULLS = 30;
const SURFACES: readonly BuildSurface[] = ["core", "app", "phone"];

export interface MergedPull { number: number; title: string; url: string; mergedAt: string; sha: string; surfaces: BuildSurface[] }

export interface DeliveryCursor {
  /** Merged pull requests already read, by number: which places each needs never changes after the merge. */
  pulls?: Record<string, MergedPull>;
  /** When each place was first seen behind, while it stays behind. */
  since?: Partial<Record<BuildSurface, string>>;
}

/** A place's running build: a commit; null when it is there but could not be read; undefined when it is not set up. */
export type RunningBuilds = Record<BuildSurface, string | null | undefined>;

export interface DeliveryGit { contains: ContainsCommit; has: (sha: string) => boolean; head: string | null }

const WHERE: Record<BuildSurface, { subject: string; title: string; fix: (pulled: boolean) => string }> = {
  core: {
    subject: "Flyd",
    title: "Work merged into Flyd is not running yet: Flyd on this Mac is an older build.",
    fix: (pulled) => pulled ? "Restarting Flyd would pick it up." : "This Mac's copy of Flyd has not pulled it yet: a pull and a restart would pick it up.",
  },
  app: {
    subject: "Flyd app",
    title: "A change to the Flyd app has merged, but the installed app is an older build.",
    fix: (pulled) => pulled ? "Reinstalling the app would pick it up." : "This Mac's copy of Flyd has not pulled it yet: a pull and a reinstall of the app would pick it up.",
  },
  phone: {
    subject: "Flyd on your phone",
    title: "Work merged into Flyd is not on your phone yet: the phone server runs an older build.",
    fix: () => "Running the phone server's installer again from an up-to-date copy would pick it up.",
  },
};

/** "fix(llm): reject cut-off replies (#536)" → "reject cut-off replies". Pure. */
export function plainTitle(title: string): string {
  return flat(title).replace(/^\w+(?:\([^)]*\))?!?:\s*/, "").replace(/\s*\(#\d+\)$/, "").slice(0, 100);
}

/** What the merged pull requests and the running builds mean. Pure but for the git checks it is given. */
export function deliveryFacts(pulls: readonly MergedPull[], builds: RunningBuilds, git: DeliveryGit, previous: DeliveryCursor["since"], now: Date):
  { facts: Fact[]; since: Partial<Record<BuildSurface, string>>; keep: string[] } {
  const facts: Fact[] = [];
  const since: Partial<Record<BuildSurface, string>> = {};
  const keep: string[] = [];
  for (const surface of SURFACES) {
    const build = builds[surface];
    const key = `delivery:${surface}`;
    // Not set up: nothing to say. Set up but unreadable, or built from a commit this checkout never saw: unknown.
    if (build === undefined) continue;
    if (build === null || !git.has(build)) { keep.push(key); if (previous?.[surface]) since[surface] = previous[surface]; continue; }
    const behind = pulls
      .filter((pull) => pull.surfaces.includes(surface))
      .filter((pull) => !assessDelivery({ merged: true, mergeCommitSha: pull.sha, changedPaths: [] }, { buildCommit: build }, git.contains, surface).completed)
      .sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
    if (!behind.length) continue;
    since[surface] = previous?.[surface] ?? now.toISOString();
    if (now.getTime() - Date.parse(behind[0]!.mergedAt) < LIVE_GRACE_MS) continue;
    const pulled = git.head !== null && behind.every((pull) => git.contains(pull.sha, git.head!));
    const named = behind.slice(-5).reverse().map((pull) => `#${pull.number} ${plainTitle(pull.title)}`).join("; ");
    const more = behind.length > 5 ? ` and ${behind.length - 5} more` : "";
    facts.push({
      key, sense: "delivery", kind: "drift", severity: 2, subject: WHERE[surface].subject, since: since[surface]!,
      title: WHERE[surface].title,
      detail: `Merged but not running there: ${named}${more}. ${WHERE[surface].fix(pulled)}`,
      evidenceRefs: behind.slice(-5).map((pull) => pull.url),
      data: { surface, running: build, pulls: behind.map((pull) => pull.number), pulled },
    });
  }
  return { facts, since, keep };
}

export interface DeliveryDeps {
  fetch?: typeof fetch;
  token?: string;
  repo?: () => Promise<{ owner: string; repo: string } | null>;
  builds?: () => Promise<RunningBuilds>;
  git?: () => Promise<DeliveryGit>;
}

async function api<T>(path: string, deps: DeliveryDeps, token: string | undefined): Promise<T> {
  const response = await (deps.fetch ?? fetch)("https://api.github.com" + path, {
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(token ? { authorization: "Bearer " + token } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("GitHub " + response.status);
  return await response.json() as T;
}

/** Flyd's pull requests merged into its default branch in the last two weeks; the files of each are read once. */
export async function mergedPulls({ owner, repo }: { owner: string; repo: string }, known: Record<string, MergedPull>, deps: DeliveryDeps, token: string | undefined, now: Date): Promise<MergedPull[]> {
  const meta = await api<{ default_branch: string }>(`/repos/${owner}/${repo}`, deps, token);
  const list = await api<Array<{ number: number; title: string; html_url: string; merged_at: string | null; merge_commit_sha: string | null }>>(
    `/repos/${owner}/${repo}/pulls?state=closed&base=${encodeURIComponent(meta.default_branch)}&sort=updated&direction=desc&per_page=${MAX_PULLS}`, deps, token);
  const pulls: MergedPull[] = [];
  for (const pull of list) {
    if (!pull.merged_at || !pull.merge_commit_sha || now.getTime() - Date.parse(pull.merged_at) > LOOKBACK_MS) continue;
    const seen = known[String(pull.number)];
    if (seen?.sha === pull.merge_commit_sha) { pulls.push(seen); continue; }
    const files = await api<Array<{ filename: string }>>(`/repos/${owner}/${repo}/pulls/${pull.number}/files?per_page=100`, deps, token);
    pulls.push({ number: pull.number, title: pull.title, url: pull.html_url, mergedAt: pull.merged_at, sha: pull.merge_commit_sha, surfaces: surfacesFor(files.map((file) => file.filename)) });
  }
  return pulls;
}

const INSTALLED_APP_PLIST = join(homedir(), "Applications", "Flyd.app", "Contents", "Info.plist");

/** What each place runs now. */
export async function readRunningBuilds(): Promise<RunningBuilds> {
  const core = (await observeRunningBuild("http://127.0.0.1:4815/health")).buildCommit;
  let app: string | null | undefined;
  if (process.platform === "darwin" && existsSync(INSTALLED_APP_PLIST)) {
    app = await run("/usr/bin/plutil", ["-extract", "FlydBuildCommit", "raw", "-o", "-", INSTALLED_APP_PLIST], { timeout: 5_000 })
      .then((out) => /^[0-9a-f]{40}$/.test(out.stdout.trim()) ? out.stdout.trim() : null, () => null);
  }
  const origin = process.env.FLYD_PHONE_SERVER_ORIGIN?.trim().replace(/\/+$/, "");
  const phone = origin ? (await observeRunningBuild(`${origin}/healthz`)).buildCommit : undefined;
  return { core, app, phone };
}

async function checkout(): Promise<{ root: string; slug: { owner: string; repo: string } | null; head: string | null }> {
  const { FLYD_APPLICATION_ROOT: root } = await import("../../lib/config.js");
  const [remote, head] = await Promise.all([
    run("git", ["-C", root, "remote", "get-url", "origin"], { timeout: 5_000 }).then((out) => out.stdout.trim(), () => ""),
    run("git", ["-C", root, "rev-parse", "HEAD"], { timeout: 5_000 }).then((out) => out.stdout.trim() || null, () => null),
  ]);
  return { root, slug: githubSlug(remote), head };
}

export function deliverySense(deps: DeliveryDeps = {}): Sense {
  return {
    id: "delivery",
    everyMs: 30 * 60_000,
    async read(cursor, now): Promise<SenseReading> {
      const previous = (cursor && typeof cursor === "object" ? cursor : {}) as DeliveryCursor;
      const local = deps.repo && deps.git ? null : await checkout();
      const slug = deps.repo ? await deps.repo() : local!.slug;
      if (!slug) return { status: "unknown", reason: "Flyd's checkout has no GitHub origin.", facts: [], cursor: previous };
      const token = deps.token ?? await githubToken();
      if (!token && !deps.fetch) return { status: "unknown", reason: "No GitHub token.", facts: [], cursor: previous };
      const pulls = await mergedPulls(slug, previous.pulls ?? {}, deps, token, now);
      const builds = await (deps.builds ?? readRunningBuilds)();
      const git = deps.git ? await deps.git() : { contains: gitContainsCommit(local!.root), has: gitHasCommit(local!.root), head: local!.head };
      const { facts, since, keep } = deliveryFacts(pulls, builds, git, previous.since, now);
      return { status: "ok", facts, keep, cursor: { pulls: Object.fromEntries(pulls.map((pull) => [String(pull.number), pull])), since } satisfies DeliveryCursor };
    },
  };
}

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AttributionState } from "../intelligence/outcomes/outcomes.js";

export type ContainsCommit = (ancestor: string, descendant: string) => boolean;

/** The running builds a merged change can need before it is live: Core on the Mac, the installed Mac app, the phone server. */
export type BuildSurface = "core" | "app" | "phone";

function git(repoDir: string, args: string[]): string {
  return execFileSync("git", ["-C", repoDir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5_000 });
}

export function resolveBuildCommit(sourceDir: string): string | null {
  try {
    if (git(sourceDir, ["status", "--porcelain", "--untracked-files=no", "--", "."]).trim() !== "") return null;
    return git(sourceDir, ["rev-parse", "HEAD"]).trim() || null;
  } catch {
    return null;
  }
}

/** A build stamped at install time (`cli/BUILD_COMMIT`, written by the phone server's installer, which copies no `.git`), else the checkout's own clean HEAD. */
export function readBuildCommit(cliDir: string): string | null {
  try {
    const stamped = readFileSync(join(cliDir, "BUILD_COMMIT"), "utf8").trim();
    if (/^[0-9a-f]{40}$/.test(stamped)) return stamped;
  } catch { /* not stamped: a checkout */ }
  return resolveBuildCommit(cliDir);
}

export function gitContainsCommit(repoDir: string): ContainsCommit {
  return (ancestor, descendant) => {
    try {
      git(repoDir, ["merge-base", "--is-ancestor", ancestor, descendant]);
      return true;
    } catch {
      return false;
    }
  };
}

/** Whether this checkout has the commit at all: a build made from a commit it never fetched cannot be compared here. */
export function gitHasCommit(repoDir: string): (sha: string) => boolean {
  return (sha) => {
    try {
      git(repoDir, ["cat-file", "-e", `${sha}^{commit}`]);
      return true;
    } catch {
      return false;
    }
  };
}

const NOT_SHIPPED = /(?:^|\/)(?:__tests__|Tests)\/|\.test\.ts$|\.md$/;

/** Which running builds must carry a change before it is live, from the paths it changed. Tests and docs ship nowhere. Pure. */
export function surfacesFor(changedPaths: readonly string[]): BuildSurface[] {
  const shipped = changedPaths.filter((path) => !NOT_SHIPPED.test(path));
  const surfaces: BuildSurface[] = [];
  if (shipped.some((path) => path.startsWith("cli/"))) surfaces.push("core");
  if (shipped.some((path) => path.startsWith("mac-adapter/"))) surfaces.push("app");
  if (shipped.some((path) => path.startsWith("cli/") || path.startsWith("deploy/mobile/"))) surfaces.push("phone");
  return surfaces;
}

export type MergedPullRequest = { merged: boolean; mergeCommitSha: string | null; changedPaths: string[] };

/**
 * Whether a merged pull request runs. Without a surface it asks whether the running Core proves the whole change, so an
 * app change is never proved by Core. With one it asks only whether that surface's running build carries the merge.
 */
export function assessDelivery(
  pullRequest: MergedPullRequest,
  runningHealth: { buildCommit: string | null },
  contains: ContainsCommit,
  surface?: BuildSurface,
): { attribution: AttributionState; completed: boolean } {
  const completed = pullRequest.merged
    && pullRequest.mergeCommitSha !== null
    && (surface !== undefined || !pullRequest.changedPaths.some((path) => path.startsWith("mac-adapter/")))
    && runningHealth.buildCommit !== null
    && contains(pullRequest.mergeCommitSha, runningHealth.buildCommit);
  return { attribution: completed ? "direct_verified" : "unknown", completed };
}

/** The build a running Core (`/health`) or phone server (`/healthz`) reports. */
export async function observeRunningBuild(url: string): Promise<{ buildCommit: string | null }> {
  try {
    const body = await (await fetch(url, { signal: AbortSignal.timeout(5_000) })).json() as { buildCommit?: unknown };
    return { buildCommit: typeof body.buildCommit === "string" ? body.buildCommit : null };
  } catch {
    return { buildCommit: null };
  }
}

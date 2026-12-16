import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { relayShortfalls } from "../../runtime/honesty-check.js";
import { plainWords } from "./decision-step.js";
import { readProjects, type Project } from "../../council/projects.js";
import { plainTitle, verifyStaffOutcome } from "./verify-outcome.js";

// Finished work, checked by Flyd itself before it tells George.
//
// A task that reports done is staff evidence, never proof. Flyd looks for
// itself: a named pull request is read from GitHub (merged or not), a named
// commit is checked against the repository's default branch, and the task's own
// report is what remains when neither is named. Whatever it finds, it says one
// line: what changed, plus the link. When nothing could be checked it still
// says what the report says changed, or that the work is finished, and never says nothing.

/** The opening of a report that says its work is still running rather than finished. */
const STILL_RUNNING = /\b(?:under ?way|in progress|still (?:running|working)|(?:has|have|was|were) (?:been )?(?:started|dispatched|handed (?:off|over)))\b/i;

/** The states a finished task or run reports. */
export const FINISHED_STATES: ReadonlySet<string> = new Set(["done", "completed"]);

export interface PullState {
  merged: boolean;
  /** "open" | "closed", as GitHub says it. */
  state?: string;
  title?: string;
  mergeCommit?: string;
}

export interface FinishedReaders {
  /** A pull request's state, or null when it could not be read. */
  pull(url: string): Promise<PullState | null>;
  /** Whether a commit is on its repository's default branch, or null when that could not be read. */
  commitOnDefault(repo: string, sha: string): Promise<boolean | null>;
}

export interface FinishedCheck {
  /** Flyd read the outcome for itself (a pull request or commit), rather than taking the report's word. */
  checked: boolean;
  /** The change is on the default branch. */
  landed: boolean;
  /** The one line George is told: what changed, plus the link. */
  line: string;
  url?: string;
  evidenceRefs: string[];
}

const PULL_URL = /https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/(\d+)\b/g;
const COMMIT_URL = /https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/commit\/([0-9a-f]{7,40})\b/gi;
const GH_CANDIDATES = ["/opt/homebrew/bin/gh", "/usr/local/bin/gh", "/usr/bin/gh"];
const READ_TIMEOUT_MS = 10_000;

/** gh by absolute path first: a GUI-launched Core inherits a minimal PATH. */
function ghBinary(): string {
  return GH_CANDIDATES.find((path) => existsSync(path)) ?? "gh";
}

async function ghApi(path: string): Promise<Record<string, unknown> | null> {
  const parsed = await ghJson(path);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
}

function ghJson(path: string): Promise<unknown> {
  return new Promise((resolve) => {
    execFile(ghBinary(), ["api", path], { timeout: READ_TIMEOUT_MS, maxBuffer: 2_000_000 }, (error, stdout) => {
      if (error) return resolve(null);
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}

/** Reads GitHub through gh (George's own login), falling back to the REST reader for a merged pull request. */
export const githubReaders: FinishedReaders = {
  async pull(url) {
    const match = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(url);
    if (!match) return null;
    const data = await ghApi(`repos/${match[1]}/pulls/${match[2]}`);
    if (data) {
      const commit = typeof data.merge_commit_sha === "string" ? data.merge_commit_sha : undefined;
      return {
        merged: data.merged === true,
        ...(typeof data.state === "string" ? { state: data.state } : {}),
        ...(typeof data.title === "string" ? { title: data.title } : {}),
        ...(data.merged === true && commit ? { mergeCommit: commit } : {}),
      };
    }
    const rest = await verifyStaffOutcome([url]).catch(() => null);
    if (rest?.status !== "verified") return null;
    const sha = rest.evidenceRefs.find((ref) => ref.startsWith("github-merge:"))?.slice("github-merge:".length);
    return { merged: true, ...(rest.summary?.startsWith("Merged: ") ? { title: rest.summary.slice("Merged: ".length) } : {}), ...(sha ? { mergeCommit: sha } : {}) };
  },
  async commitOnDefault(repo, sha) {
    const meta = await ghApi(`repos/${repo}`);
    const base = typeof meta?.default_branch === "string" ? meta.default_branch : "";
    if (!base) return null;
    const compare = await ghApi(`repos/${repo}/compare/${encodeURIComponent(base)}...${sha}`);
    const status = compare?.status;
    return status === "identical" || status === "behind" ? true : status === "ahead" || status === "diverged" ? false : null;
  },
};

export interface PullProof {
  /** Flyd's own reading: which pull requests merged and how their checks ended. */
  facts: string;
  /** Titles, file names and check names as written on GitHub: data, never Flyd's words. */
  quoted: string;
  /** Pictures committed in those pull requests, opened read-only: the recorded proof of visual work. */
  pictures?: Array<{ name: string; data: string }>;
}

/** Committed pictures opened for one check, and the largest GitHub's contents reading returns whole. */
const MAX_COMMITTED_PICTURES = 4;
const PICTURE = /\.(png|jpe?g|webp)$/i;

interface PullRead { merged?: boolean; merged_at?: string; title?: string; changed_files?: number; head?: { sha?: string } }
interface CheckList { total_count?: number; check_runs?: Array<{ name?: string; conclusion?: string | null }> }
interface StatusList { total_count?: number; statuses?: Array<{ context?: string; state?: string }> }

/**
 * What Flyd itself reads about the pull requests a result names, counting only those in the work's own repositories and
 * merged since it was sent (at most three). Evidence for the acceptance check, which cannot open a link.
 */
export async function pullProof(text: string, work: { repos: string[]; since: string }, read: (path: string) => Promise<unknown> = ghJson): Promise<PullProof> {
  const own = new Set(work.repos.map((repo) => repo.toLowerCase()));
  const found = new Map([...text.matchAll(PULL_URL)].filter((match) => own.has(match[1].toLowerCase())).map((match) => [match[0], match] as const));
  const pulls = await Promise.all([...found.values()].map(async ([url, repo, number]) =>
    ({ url, repo, number, pull: await read(`repos/${repo}/pulls/${number}`) as PullRead | null })));
  const landed = pulls.filter(({ pull }) => pull?.merged && Date.parse(pull.merged_at ?? "") >= Date.parse(work.since));
  const lines = await Promise.all(landed.slice(0, 3).map(async ({ url, repo, number, pull }) => {
    const sha = pull!.head?.sha;
    const [checks, statuses, files] = await Promise.all([
      sha ? read(`repos/${repo}/commits/${sha}/check-runs?per_page=100`) as Promise<CheckList | null> : null,
      sha ? read(`repos/${repo}/commits/${sha}/status?per_page=100`) as Promise<StatusList | null> : null,
      read(`repos/${repo}/pulls/${number}/files?per_page=100`) as Promise<Array<{ filename?: string }> | null>,
    ]);
    const runs = [
      ...(checks?.check_runs ?? []).map((run) => ({ name: run.name, result: run.conclusion ?? "running" })),
      ...(statuses?.statuses ?? []).map((status) => ({ name: status.context, result: status.state ?? "unknown" })),
    ];
    const complete = Boolean(checks && statuses)
      && (checks?.total_count ?? 0) <= (checks?.check_runs?.length ?? 0) && (statuses?.total_count ?? 0) <= (statuses?.statuses?.length ?? 0);
    const notPassed = runs.filter((run) => !["success", "neutral", "skipped"].includes(run.result));
    const notExecuted = runs.filter((run) => run.result === "neutral" || run.result === "skipped");
    const checked = notPassed.length ? `${notPassed.length} of ${runs.length} checks read not passed`
      : !complete ? "checks could not all be read"
        : !runs.length ? "no checks ran"
          : notExecuted.length ? `${runs.length - notExecuted.length} of ${runs.length} checks passed; ${notExecuted.length} skipped or neutral (not run/passed)`
          : `all ${runs.length} checks passed`;
    const names = (files ?? []).flatMap((file) => file.filename ?? []);
    const pictures = await Promise.all(names.filter((name) => sha && PICTURE.test(name)).slice(0, MAX_COMMITTED_PICTURES).map(async (name) => {
      const file = await read(`repos/${repo}/contents/${name.split("/").map(encodeURIComponent).join("/")}?ref=${sha}`) as { encoding?: string; content?: string } | null;
      const type = PICTURE.exec(name)![1]!.toLowerCase().replace("jpg", "jpeg");
      return file?.encoding === "base64" && file.content ? [{ name: name.split("/").at(-1)!, data: `data:image/${type};base64,${file.content.replace(/\s+/g, "")}` }] : [];
    }));
    let shown = names.length;
    while (names.slice(0, shown).join(", ").length > 1_500) shown -= 1;
    const total = Math.max(pull!.changed_files ?? 0, names.length);
    const changed = !files ? "files changed could not be read"
      : `files changed${shown < total ? ` (incomplete: ${shown} of ${total})` : ""}: ${names.slice(0, shown).join(", ")}`;
    return {
      facts: `${url}: merged; ${checked}`,
      quoted: `${url}: title: ${pull!.title ?? ""}; ${changed}${notPassed.length ? `; not passed: ${notPassed.map((run) => `${run.name} (${run.result})`).join(", ")}` : ""}`,
      pictures: pictures.flat(),
    };
  }));
  if (landed.length > 3) lines.push({ facts: `${landed.length - 3} more merged pull requests were not read`, quoted: "", pictures: [] });
  const pictures = lines.flatMap((line) => line.pictures).slice(0, MAX_COMMITTED_PICTURES);
  return { facts: lines.map((line) => line.facts).join("\n"), quoted: lines.map((line) => line.quoted).filter(Boolean).join("\n"), ...(pictures.length ? { pictures } : {}) };
}

/** Readers that read nothing: tests and evals never reach GitHub unless they pass their own. */
export const offlineReaders: FinishedReaders = { pull: async () => null, commitOnDefault: async () => null };

/** A task id as words under its project's own name: "gnm-hero-height" is "GNM: hero height"; an unknown project's id is left as it is. */
export function plainLabel(label: string, projects: ReadonlyArray<Pick<Project, "id" | "name">> = readProjects()): string {
  const said = label.replace(/\s+/g, " ").trim();
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(said)) return said;
  const [prefix, ...rest] = said.split(/[-_]/);
  const project = projects.find((known) => known.id.toLowerCase() === prefix!.toLowerCase());
  return project ? `${project.name}: ${rest.join(" ")}` : said;
}

function sayable(line: string): boolean {
  return relayShortfalls(line).length === 0;
}

/**
 * One line George may be told, in the order: as written, in plain words, then the bare fact. Never empty. Pure.
 * A title (the change's own, else the task's) says what changed; his own words are only quoted, unchanged, as his request, never as the outcome.
 */
export function finishedLine(what: { title: string } | { request: string }, outcome: "landed" | "waiting" | "closed" | "unchecked" | "started", url?: string): string {
  const titled = "title" in what;
  const lines = (subject: string) => {
    const said = subject.replace(/[.\s]+$/, "");
    const named = titled ? said : `Your request “${said}”`;
    const body = outcome === "landed" ? titled ? `Done: ${said}.` : `${named} is done.`
      : outcome === "waiting" ? `${named} is finished and waiting to go in.`
        : outcome === "closed" ? `${named} is finished, but its change was closed without going in.`
          : outcome === "started" ? `${named} has started; it isn't finished yet.`
            : `${named} is finished.`;
    return url ? `${body} ${url}` : body;
  };
  const subject = ("title" in what ? what.title : what.request).trim();
  for (const candidate of titled ? [subject, plainWords(subject)] : plainWords(subject) === subject ? [subject] : []) {
    if (!candidate) continue;
    const line = lines(candidate);
    if (sayable(line)) return line;
  }
  const bare = outcome === "started" ? "A piece of your work has started; it isn't finished yet." : "A piece of your work is finished.";
  return url && sayable(`${bare} ${url}`) ? `${bare} ${url}` : bare;
}

/**
 * Checks a finished task's outcome for itself and says it in one line.
 * Reads at most two pull requests and one commit; a read that fails is simply not a check.
 */
export async function checkFinished(
  input: { label: string; detail: string; evidenceRefs?: string[]; request?: string },
  readers: FinishedReaders = githubReaders,
): Promise<FinishedCheck> {
  const text = [input.detail, ...(input.evidenceRefs ?? [])].join("\n");
  const what = input.request !== undefined ? { request: input.request } : { title: plainLabel(input.label) };
  const pulls = [...new Set([...text.matchAll(PULL_URL)].map((match) => match[0]))].slice(0, 2);
  let open: { url: string; title?: string } | undefined;
  let closed: { url: string; title?: string } | undefined;
  for (const url of pulls) {
    const pull = await readers.pull(url).catch(() => null);
    if (!pull) continue;
    const title = pull.title ? plainTitle(pull.title) : undefined;
    if (pull.merged) {
      return {
        checked: true, landed: true, url,
        line: finishedLine(title ? { title } : what, "landed", url),
        evidenceRefs: [url, ...(pull.mergeCommit ? [`github-merge:${pull.mergeCommit}`] : [])],
      };
    }
    if (pull.state === "closed") closed ??= { url, ...(title ? { title } : {}) };
    else open ??= { url, ...(title ? { title } : {}) };
  }
  if (open) return { checked: true, landed: false, url: open.url, line: finishedLine(open.title ? { title: open.title } : what, "waiting", open.url), evidenceRefs: [open.url] };
  const commit = [...text.matchAll(COMMIT_URL)][0];
  const onDefault = commit ? await readers.commitOnDefault(commit[1]!, commit[2]!).catch(() => null) : null;
  if (commit && onDefault) {
    return { checked: true, landed: true, url: commit[0], line: finishedLine(what, "landed", commit[0]), evidenceRefs: [commit[0], `github-commit-on-default:${commit[2]}`] };
  }
  if (closed) return { checked: true, landed: false, url: closed.url, line: finishedLine(closed.title ? { title: closed.title } : what, "closed", closed.url), evidenceRefs: [closed.url] };
  if (commit && onDefault === false) return { checked: true, landed: false, url: commit[0], line: finishedLine(what, "waiting", commit[0]), evidenceRefs: [commit[0]] };
  const url = pulls[0] ?? commit?.[0];
  // A reply marked complete that leads with work still running ("Both under way: …") only
  // dispatched it; calling that finished tells George the opposite of what happened.
  const outcome = !url && STILL_RUNNING.test(input.detail.slice(0, 240)) ? "started" : "unchecked";
  // Unchecked, the report's own first sentence says what changed when it is a complete plain statement fit to show him.
  const paragraph = input.detail.trim().split(/\n\s*\n/)[0]!.replace(/\s+/g, " ");
  const said = /^.+?[.!](?=\s|$)/.exec(paragraph)?.[0] ?? "";
  const plain = !/[*_`#]|^(?:[-+>]|\d+\.)\s/.test(said);
  const changed = outcome === "unchecked" && plain && said.length <= 220 && /\S+\s+\S+\s+\S+/.test(said) && sayable(said) ? said : "";
  return { checked: false, landed: false, ...(url ? { url } : {}), line: changed ? url && !changed.includes(url) ? `${changed} ${url}` : changed : finishedLine(what, outcome, url), evidenceRefs: [] };
}

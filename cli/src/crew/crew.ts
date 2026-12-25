import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { FLYD_DIR } from "../lib/config.js";
import type { GeorgeKind } from "../lib/reaches-george.js";
import type { NotificationOutcome } from "../runtime/agenda.js";
import { normalizeCriteria, parseVerdicts, unmetChecks, unresolvedItems, VERDICT_FORMAT, type AcceptanceCheck } from "../runtime/acceptance.js";
import { verificationCommandsForRepository } from "../runtime/verification-commands.js";
import { allowedForText, refuseForText } from "../runtime/provider-policy.js";
import { modelRoutes, routeTarget } from "../runtime/model-routing.js";
import { claudeBinary, claudeWorkerArgs, DEFAULT_WORKER_EFFORT, subscriptionEnv } from "../command/design-claude.js";

// Flyd as first mate. George states the outcome once; Flyd briefs an
// Claude Code crewmate, gives it a clean git worktree, supervises it to
// completion, verifies the result with the repository's own checks, and
// reports back. Nothing lands on George's branch without his word.
//
// Scripts own the mechanics (worktrees, processes, verification, merges);
// the crewmate owns the judgment inside its worktree. State is plain JSON
// on disk, so a restart is a non-event.

const execFileAsync = promisify(execFile);

export type CrewStatus = "running" | "verifying" | "ready" | "landing" | "failed" | "landed" | "discarded";

/**
 * How far a landing got: claimed (the task is ours to land), merged (its branch is on
 * the base branch), deployed (George's after-land steps ran). A restart resumes from here.
 */
export type LandingStep = "claimed" | "merged" | "deployed";

/** Final states: nothing moves a task out of them. */
export const FINAL_CREW_STATUSES: readonly CrewStatus[] = ["landed", "discarded"];

export interface CrewTask {
  id: string;
  repo: string;
  outcome: string;
  branch: string;
  baseBranch: string;
  baseCommit: string;
  worktree: string;
  status: CrewStatus;
  pid?: number;
  /** While landing: the step reached so far. */
  landingStep?: LandingStep;
  /** While landing: the process carrying it out. */
  landerPid?: number;
  /** While verifying: the supervise process running the checks. */
  verifierPid?: number;
  log: string;
  createdAt: string;
  finishedAt?: string;
  verification?: Array<{ command: string; ok: boolean; tail: string; preExisting?: boolean }>;
  diffStat?: string;
  commits?: number;
  summary?: string;
  failure?: string;
  /** no_progress: the crewmate changed nothing; review_short: its tests passed but the independent review found the diff short of the brief. */
  reason?: "no_progress" | "review_short";
  trace?: string;
  progressSignature?: string;
  completedIterations?: number;
  noProgressIterations?: number;
  source?: "chat" | "self-improvement" | "cli";
  notified?: boolean;
  /** Notices the Mac never took for this task's latest state; tried again until MAX_NOTIFY_TRIES. */
  notifyTries?: number;
  /** What done means, stated at dispatch. Empty: the outcome itself is the one point. */
  doneWhen?: string[];
  /** The independent review of the diff against doneWhen, after the checks pass. */
  review?: AcceptanceCheck[];
  /** Times the review was tried again after it couldn't run. */
  reviewRetries?: number;
  /** Crewmate runs so far: the first build plus any repair round. */
  attempts?: number;
  /** When the current crewmate run began; the runtime cap is per run. */
  attemptStartedAt?: string;
  /** Steps beyond the crew that George approved at dispatch, run when he lands it. */
  afterLand?: AfterLandStep[];
  afterLandResults?: Array<{ step: AfterLandStep; ok: boolean; detail: string; uncertain?: boolean }>;
  /** While landing: the after-land step started but not yet recorded. */
  afterLandStarted?: AfterLandStep;
  /** The model the crewmate runs on ("provider/model"; "cursor/…" runs Cursor's agent); unset means the crew default. */
  model?: string;
  /** The model the crewmate's session says it runs on, from the latest session start in its log. */
  sessionModel?: string;
  /** Models this task already ran on before its provider refused and it moved to a backup. */
  triedModels?: string[];
  /** Set once a failed or discarded task's worktree is gone from disk (its branch is kept while it holds commits). */
  worktreeRemoved?: boolean;
  /** When a failed or discarded task's worktree (and, if safe, its branch) was tidied away. */
  prunedAt?: string;
  /** The Chief of Staff run's request id, so a restart can find the task it handed over instead of starting another. */
  requestId?: string;
  /** The objective owns reporting for this task. */
  objectiveId?: string;
}

/**
 * What the crew itself does and doesn't do. Flyd reads this before it
 * promises anything: work beyond it is approved by George at dispatch
 * (after_land) and carried out when he lands the task, never on its own.
 */
export const CREW_CAN = "build the change on its own branch, install dependencies, run the repo's tests, and commit";
export const CREW_CANNOT = "push, deploy, publish, merge into his branch, or touch anything outside its worktree";
export type AfterLandStep = "push" | "deploy";

export function crewDir(): string {
  return process.env.FLYD_CREW_DIR?.trim() || join(FLYD_DIR, "crew");
}

function worktreeRoot(): string {
  return process.env.FLYD_CREW_WORKTREES?.trim() || join(homedir(), ".flyd", "worktrees");
}

function taskPath(id: string, dir = crewDir()): string {
  return join(dir, "tasks", `${id}.json`);
}

export function saveTask(task: CrewTask, dir = crewDir()): void {
  const path = taskPath(task.id, dir);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(task, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

/** What an erased task's outcome reads as (command/entourage/responsibilities.ts ERASED_WORDS). */
const ERASED_OUTCOME = "(source erased)";

/**
 * Scrubs the words of every matching task: its outcome, done points, summary, review, failure, trace and check
 * output, and empties its log (the brief and the crewmate's transcript). A running crewmate is stopped, and it or a
 * task being checked is marked failed, as a stalled one is. Its ids, branch, worktree and status otherwise stay, so it can still be landed
 * or discarded; its id and branch keep a slug of the outcome, as git history does.
 */
export function scrubErasedTasks(matches: (task: CrewTask) => boolean, dir = crewDir()): number {
  let scrubbed = 0;
  for (const listed of listTasks(dir)) {
    if (!matches(listed)) continue;
    let task = listed;
    let changed = false;
    if (task.status === "running" || task.status === "verifying") {
      // Claimed by compare-and-set first, so the supervisor's own running- and verifying-state saves (its settle, a
      // repair round, a backup model's relaunch) no longer apply. Only a running crewmate has a process to end.
      const stopped = transitionTask(task.id, ["running", "verifying"], (current) => ({ ...current, status: "failed", failure: "Source erased", finishedAt: new Date().toISOString() }), dir);
      if (stopped) {
        if (listed.status === "running" && processAlive(task.pid)) { try { process.kill(-task.pid!, "SIGTERM"); } catch { /* gone */ } }
        task = stopped;
        changed = true;
      }
    }
    // The log in this crew folder, never the record's stored path: that names the folder that dispatched the task,
    // which is another home's once this one is moved or copied.
    const log = join(dir, "logs", `${task.id}.jsonl`);
    try { if (existsSync(log) && statSync(log).size) { writeFileSync(log, "", { mode: 0o600 }); changed = true; } } catch { /* unreadable: left for the next pass */ }
    const shell: CrewTask = {
      ...task, outcome: ERASED_OUTCOME, doneWhen: [], summary: undefined, review: undefined, failure: undefined,
      trace: undefined, progressSignature: undefined, ...(task.failure === "Source erased" ? { failure: task.failure } : {}),
      verification: task.verification?.map(({ command, ok, preExisting }) => ({ command, ok, tail: "", ...(preExisting ? { preExisting } : {}) })),
    };
    if (JSON.stringify(shell) !== JSON.stringify(task)) { saveTask(shell, dir); changed = true; }
    if (changed) scrubbed++;
  }
  return scrubbed;
}

export function readTask(id: string, dir = crewDir()): CrewTask | null {
  try { return JSON.parse(readFileSync(taskPath(id, dir), "utf8")) as CrewTask; } catch { return null; }
}

/** Transitions this process is carrying out right now, so it never mistakes its own work for a stranded one. */
const activeLandings = new Set<string>();
const activeVerifications = new Set<string>();

const sleepSync = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Hold a task's record lock (across processes) for one read-check-write. */
function withTaskLock<T>(id: string, dir: string, body: () => T): T {
  const lock = join(dir, "tasks", `${id}.lock`);
  mkdirSync(dirname(lock), { recursive: true, mode: 0o700 });
  for (let attempt = 0; ; attempt += 1) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
      break;
    } catch {
      const holder = Number((() => { try { return readFileSync(lock, "utf8").trim(); } catch { return ""; } })());
      if (!holder || (holder !== process.pid && !processAlive(holder)) || attempt >= 200) {
        try { rmSync(lock); } catch { /* raced */ }
      } else {
        sleepSync(10);
      }
    }
  }
  try {
    return body();
  } finally {
    try { rmSync(lock); } catch { /* already gone */ }
  }
}

/**
 * Compare-and-set on a task record: re-read it, and only while its status is still one
 * of `from` save what `change` makes of it. Null when the task moved on (or `change`
 * declines); the record on disk is then untouched.
 */
export function transitionTask(id: string, from: readonly CrewStatus[], change: (task: CrewTask) => CrewTask | null, dir = crewDir()): CrewTask | null {
  return withTaskLock(id, dir, () => {
    const current = readTask(id, dir);
    if (!current || !from.includes(current.status)) return null;
    const next = change(current);
    if (!next) return null;
    saveTask(next, dir);
    return next;
  });
}

/** Save a snapshot only if the task on disk is still in `from`: a pass never writes over a discard or a landing. */
function saveFrom(task: CrewTask, from: readonly CrewStatus[], dir: string): boolean {
  return transitionTask(task.id, from, () => task, dir) !== null;
}

function strandedBy(id: string, pid: number | undefined, active: Set<string>): boolean {
  return !pid || (pid === process.pid ? !active.has(id) : !processAlive(pid));
}

export function listTasks(dir = crewDir()): CrewTask[] {
  const tasksDir = join(dir, "tasks");
  if (!existsSync(tasksDir)) return [];
  return readdirSync(tasksDir).filter((name) => name.endsWith(".json"))
    .flatMap((name) => { const task = readTask(name.replace(/\.json$/, ""), dir); return task ? [task] : []; })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function git(cwd: string, args: string[], timeout = 60_000): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout, maxBuffer: 8 * 1024 * 1024 });
  return stdout.trim();
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36) || "task";
}

/**
 * What an unattended crewmate may never run: it builds and tests freely inside its
 * worktree, but never publishes, destroys, or escalates. Claude Code enforces these
 * deny rules even with its permission prompts skipped.
 */
export const CREW_DENIED_COMMANDS = [
  "git push", "git remote", "git reset --hard", "git clean", "git checkout main", "git switch main",
  "rm -rf", "sudo", "gh pr merge", "npm publish",
];

/** One repair round after the first review; more is paying to repeat a failure. */
export const MAX_CREW_ATTEMPTS = 2;
export const MAX_NO_PROGRESS_ITERATIONS = 3;

export function acceptanceCriteria(task: Pick<CrewTask, "outcome" | "doneWhen">): string[] {
  return task.doneWhen?.length ? task.doneWhen : [task.outcome];
}

export function crewBrief(outcome: string, verification: string[], branch: string, doneWhen: string[] = [], taste: string | null = null, fresh = true): string {
  return [
    "You are a crewmate working for Flyd, George's personal agent. Deliver this outcome, unattended:",
    "",
    outcome,
    "",
    ...(doneWhen.length ? [
      "Done when (an independent reviewer will check each point against your diff):",
      ...doneWhen.map((criterion, index) => `${index + 1}. ${criterion}`),
      "",
    ] : []),
    ...(taste ? [taste, ""] : []),
    "Rules:",
    `- You are on branch ${branch} in a dedicated git worktree${fresh ? "" : ", with your earlier commits"}. Work only here. Never push, never touch other branches.`,
    "- Read the repository's AGENTS.md / CLAUDE.md / README first and follow its conventions.",
    fresh
      ? "- This is a fresh worktree: dependencies are not installed. Install them (e.g. npm ci) before running checks."
      : "- Dependencies were installed on the first run; install again only if the checks can't find them.",
    "- Make the smallest complete change that delivers the outcome. Add or update tests for behaviour you change.",
    `- Before finishing, run and pass: ${verification.join(" && ") || "the project's own tests"}.`,
    "- Commit your work on this branch with a clear conventional commit message. Uncommitted work is lost.",
    "- If you cannot finish, commit what is safe and explain exactly what blocks you.",
    "- End with a short plain-English summary: what changed, how you verified it, anything George must decide.",
  ].join("\n");
}

export interface DispatchOptions {
  repo: string;
  outcome: string;
  doneWhen?: string[];
  afterLand?: AfterLandStep[];
  source?: CrewTask["source"];
  requestId?: string;
  objectiveId?: string;
  now?: Date;
  dir?: string;
  /** Test seam: start the crewmate process. */
  launch?: (task: CrewTask, brief: string) => number | undefined;
}

export async function dispatchCrewTask(options: DispatchOptions): Promise<CrewTask> {
  const now = options.now ?? new Date();
  const dir = options.dir ?? crewDir();
  const repo = await git(options.repo, ["rev-parse", "--show-toplevel"]).catch(() => {
    throw new Error(`${options.repo} is not a git repository`);
  });
  const outcome = options.outcome.replace(/\s+/g, " ").trim();
  if (!outcome) throw new Error("A crew task needs an outcome");
  const doneWhen = normalizeCriteria(options.doneWhen ?? []);
  const baseBranch = await git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const baseCommit = await git(repo, ["rev-parse", "HEAD"]);
  const id = `${now.getTime().toString(36)}-${slug(outcome).slice(0, 20)}`;
  const branch = `flyd/${slug(outcome)}-${now.getTime().toString(36).slice(-4)}`;
  const worktree = join(worktreeRoot(), `${basename(repo)}-${id}`);
  mkdirSync(dirname(worktree), { recursive: true, mode: 0o700 });
  await git(repo, ["worktree", "add", "-b", branch, worktree, baseCommit]);

  const verification = await verificationCommandsForRepository(worktree).catch(() => []);
  const log = join(dir, "logs", `${id}.jsonl`);
  mkdirSync(dirname(log), { recursive: true, mode: 0o700 });
  const task: CrewTask = {
    id, repo, outcome, branch, baseBranch, baseCommit, worktree, status: "running", log,
    createdAt: now.toISOString(), source: options.source ?? "chat", attempts: 1,
    progressSignature: await worktreeSignature(worktree, baseCommit), completedIterations: 0, noProgressIterations: 0,
    ...(crewModel() ? { model: crewModel() } : {}),
    ...(doneWhen.length ? { doneWhen } : {}),
    ...(options.afterLand?.length ? { afterLand: options.afterLand } : {}),
    ...(options.requestId ? { requestId: options.requestId } : {}),
    ...(options.objectiveId ? { objectiveId: options.objectiveId } : {}),
  };
  // George's taste for this repo's project: what he has corrected before.
  const { resolveTasteProject, tastePromptText } = await import("../council/taste.js");
  const tasteProject = resolveTasteProject(repo);
  const brief = crewBrief(outcome, verification, branch, doneWhen, (() => { try { return tastePromptText({ projects: tasteProject ? [tasteProject] : [] }); } catch { return null; } })());
  const pid = (options.launch ?? launchCrewmate)(task, brief);
  saveTask({ ...task, ...(pid ? { pid } : {}) }, dir);
  return readTask(id, dir)!;
}

/** Start the crewmate on its model: Cursor's agent for a "cursor/…" model, Claude Code for the rest. */
export function launchCrewmate(task: CrewTask, brief: string): number | undefined {
  const model = task.model ?? crewModel();
  refuseForText(model, "crew work");
  if (!model.startsWith(CURSOR_PREFIX) && !CLAUDE_PREFIX.test(model)) {
    throw new Error(`Crew model ${model} has no session adapter`);
  }
  return model.startsWith(CURSOR_PREFIX) ? launchCursor(task, brief) : launchClaude(task, brief);
}

const CURSOR_PREFIX = "cursor/";
const CLAUDE_PREFIX = /^(?:claude|anthropic)\//;

export function cursorAgentPath(): string {
  const configured = process.env.FLYD_CURSOR_AGENT_PATH?.trim();
  if (configured) return configured;
  const home = join(homedir(), ".local", "bin", "cursor-agent");
  return existsSync(home) ? home : "cursor-agent";
}

/** Start `cursor-agent --print` detached in the worktree on George's Cursor login; its JSON events stream to the task log. */
export function launchCursor(task: CrewTask, brief: string): number | undefined {
  if (process.env.VITEST && process.env.FLYD_CREW_ALLOW_LAUNCH !== "1") {
    throw new Error("refusing to launch a real Cursor crewmate under tests");
  }
  const out = openSync(task.log, "a");
  const model = (task.model ?? crewModel()).slice(CURSOR_PREFIX.length) || "auto";
  const child = spawn(cursorAgentPath(), ["--print", "--output-format", "stream-json", "--force", "--trust", "--model", model, brief], {
    cwd: task.worktree,
    detached: true,
    stdio: ["ignore", out, out],
    env: process.env,
  });
  child.unref();
  closeSync(out);
  return child.pid;
}

/**
 * The Claude model a "claude/default" crewmate runs on. It is named rather than left to Claude Code, which
 * would take George's own editor choice: Sonnet is what that choice was when Flyd started naming it.
 */
export const CREW_DEFAULT_CLAUDE_MODEL = "sonnet";

/** A crew model's effort: its entry in the crew job's routes, else the worker default. */
export function crewEffort(model: string) {
  return modelRoutes("crew").find((route) => routeTarget("crew", route) === model)?.effort ?? DEFAULT_WORKER_EFFORT;
}

/**
 * Claude Code's arguments for a crewmate: unattended, every denied command still refused, on Flyd's fixed
 * worker setup (an explicit model and effort, no connectors, none of George's hooks; claudeWorkerArgs).
 */
export function crewClaudeArgs(model: string, brief: string): string[] {
  const named = model.replace(CLAUDE_PREFIX, "");
  const claudeModel = named && named !== "claude" && named !== "default" ? named : CREW_DEFAULT_CLAUDE_MODEL;
  return [
    "-p", "--output-format", "stream-json", "--verbose", "--dangerously-skip-permissions",
    ...claudeWorkerArgs(claudeModel, crewEffort(model)),
    "--disallowedTools", ...CREW_DENIED_COMMANDS.map((command) => `Bash(${command}:*)`),
    "--", brief,
  ];
}

/** Start `claude -p` detached in the worktree on George's Claude subscription (never the metered key); its JSON events stream to the task log. */
export function launchClaude(task: CrewTask, brief: string): number | undefined {
  // A test once dispatched a real crewmate against Flyd itself. Never again.
  if (process.env.VITEST && process.env.FLYD_CREW_ALLOW_LAUNCH !== "1") {
    throw new Error("refusing to launch a real Claude crewmate under tests");
  }
  const binary = claudeBinary();
  if (!binary) throw new Error("Claude Code is not installed, so the crewmate can't start");
  const out = openSync(task.log, "a");
  const child = spawn(binary, crewClaudeArgs(task.model ?? crewModel(), brief), {
    cwd: task.worktree,
    detached: true,
    stdio: ["ignore", out, out],
    env: subscriptionEnv(),
  });
  child.unref();
  closeSync(out);
  return child.pid;
}

/**
 * The crewmate's model: the crew job's first entry in the model-routing config
 * ("claude/default" runs Claude Code on its own model, "cursor/<model>" Cursor's agent).
 * A banned or ChatGPT-allowance model is never the crew's (runtime/provider-policy.ts).
 */
export const DEFAULT_CREW_MODEL = "claude/default";
function crewModels(): string[] {
  return modelRoutes("crew").map((route) => routeTarget("crew", route))
    .filter((model) => (model.startsWith(CURSOR_PREFIX) || CLAUDE_PREFIX.test(model)) && allowedForText(model));
}
export function crewModel(): string {
  return crewModels()[0] ?? DEFAULT_CREW_MODEL;
}

/**
 * Where a crewmate goes when its model's provider refuses the work (out of credits,
 * a usage limit): the crew job's later entries; none by default, so a limited Claude
 * waits rather than handing the work elsewhere.
 */
export function crewBackupModels(): string[] {
  return crewModels().slice(1);
}

/** The next model to try after a refusal: the first backup this task hasn't run on yet. */
export function nextBackupModel(task: CrewTask): string | undefined {
  const tried = new Set([...(task.triedModels ?? []), task.model ?? crewModel()]);
  return crewBackupModels().find((model) => !tried.has(model));
}

export function processAlive(pid: number | undefined): boolean {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** The crewmate's final words from its OpenCode JSON event log. */
export function lastSummary(logPath: string): string {
  if (!existsSync(logPath)) return "";
  const texts: string[] = [];
  for (const line of readFileSync(logPath, "utf8").split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try {
      const event = JSON.parse(line) as { type?: string; part?: { type?: string; text?: string }; text?: string; message?: { content?: Array<{ type?: string; text?: string }> } };
      const text = event.part?.type === "text" ? event.part.text
        : event.type === "text" ? event.text
        : event.type === "assistant" ? event.message?.content?.filter((item) => item.type === "text").map((item) => item.text ?? "").join("")
        : undefined;
      if (text?.trim()) texts.push(text.trim());
    } catch { /* not an event */ }
  }
  return (texts.at(-1) ?? "").slice(0, 1_500);
}

/** The model the latest session in a crewmate's log says it runs on: its init event's own model. */
export function sessionModel(logPath: string): string | undefined {
  if (!existsSync(logPath)) return undefined;
  let found: string | undefined;
  for (const line of readFileSync(logPath, "utf8").split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try {
      const event = JSON.parse(line) as { type?: string; subtype?: string; model?: unknown };
      if (event.type === "system" && event.subtype === "init" && typeof event.model === "string" && event.model.trim()) found = event.model.trim();
    } catch { /* not an event */ }
  }
  return found;
}

function completedIterations(logPath: string): number {
  if (!existsSync(logPath)) return 0;
  return readFileSync(logPath, "utf8").split("\n").reduce((count, line) => {
    try {
      const event = JSON.parse(line) as { type?: string; subtype?: string };
      // OpenCode ends each step with step_finish. Cursor runs tool calls in parallel bursts,
      // so a step there is one of its messages, not each file it read.
      return count + Number(event.type === "step_finish" || event.type === "assistant");
    } catch { return count; }
  }, 0);
}

async function worktreeSignature(cwd: string, baseCommit: string): Promise<string> {
  const [status, diff, untracked] = await Promise.all([
    git(cwd, ["status", "--porcelain", "--untracked-files=all"]),
    git(cwd, ["diff", "--binary", baseCommit]),
    git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ]);
  const hash = createHash("sha256").update(status).update(diff);
  for (const path of untracked.split("\0").filter(Boolean)) hash.update(path).update(await git(cwd, ["hash-object", "--", path]));
  return hash.digest("hex");
}

/** Words a model provider uses when it refuses the work itself: money, limits, keys, capacity. */
const PROVIDER_REFUSAL = /insufficient[_ ]?(?:credits?|balance|funds|quota)|credit balance (?:is )?too low|out of credits|no credits|usage[_ ]limit|rate[_ ]?limit(?:ed)?|too many requests|quota (?:exceeded|exhausted)|exceeded your (?:current )?quota|billing|payment required|\b40[12]\b|invalid[_ ]?(?:api[_ ]?)?key|authentication[_ ]?(?:error|failed)|unauthori[sz]ed|overloaded/i;

/** An error event's own message, wherever OpenCode put it. */
function errorMessage(event: Record<string, unknown>): string {
  const error = (event.error && typeof event.error === "object" ? event.error : event.part && typeof event.part === "object" ? event.part : {}) as Record<string, unknown>;
  const data = (error.data && typeof error.data === "object" ? error.data : {}) as Record<string, unknown>;
  const said = [data.message, error.message, error.name, event.message, typeof event.error === "string" ? event.error : undefined]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  return said?.trim() ?? "";
}

/**
 * Why the crewmate's model provider refused the work, from its log: an error event OpenCode
 * wrote, or a provider's own words about credits, limits, keys or capacity on a plain line.
 * The crewmate's own prose is never read as one. Undefined when the log shows none.
 */
export function providerFailure(logPath: string): string | undefined {
  if (!existsSync(logPath)) return undefined;
  let found: string | undefined;
  for (const raw of readFileSync(logPath, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("{")) {
      let event: Record<string, unknown>;
      try { event = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
      const type = typeof event.type === "string" ? event.type : "";
      const part = (event.part && typeof event.part === "object" ? event.part : {}) as Record<string, unknown>;
      const isError = /error/i.test(type) || /error/i.test(typeof part.type === "string" ? part.type : "") || (event.error !== undefined && event.error !== null) || event.is_error === true;
      // A run that carried on after an error recovered from it: only an error it ended on counts.
      if (!isError) { found = undefined; continue; }
      const message = errorMessage(event) || (typeof event.result === "string" ? event.result.trim() : "") || type;
      // A session error event is the run itself failing; any other error counts only in a provider's own words.
      if (message && (type === "error" || PROVIDER_REFUSAL.test(message))) found = message;
      continue;
    }
    if (PROVIDER_REFUSAL.test(line)) found = line;
  }
  return found ? found.replace(/\s+/g, " ").slice(0, 200) : undefined;
}

/**
 * Removes a finished task's git worktree, keeping its branch while it holds commits
 * (George may still want them) unless `deleteBranch`. Without `force`, a worktree with
 * uncommitted changes is left where it is. True when the worktree is gone.
 */
export async function cleanupCrewWorktree(task: Pick<CrewTask, "repo" | "worktree" | "branch">, options: { force?: boolean; deleteBranch?: boolean } = {}): Promise<boolean> {
  await git(task.repo, ["worktree", "remove", ...(options.force ? ["--force"] : []), task.worktree]).catch(() => undefined);
  await git(task.repo, ["worktree", "prune"]).catch(() => undefined);
  const gone = !existsSync(task.worktree);
  if (gone && options.deleteBranch) await git(task.repo, ["branch", "-D", task.branch]).catch(() => undefined);
  return gone;
}

export interface SuperviseDependencies {
  now?: () => Date;
  dir?: string;
  /** Tells George; what became of it (runtime/agenda.ts `notifyMac`) decides whether the task counts as notified. */
  notify?: (title: string, message: string, kind?: GeorgeKind) => Promise<NotificationOutcome | void>;
  /** Test seams. */
  alive?: (pid: number | undefined) => boolean;
  runCommand?: (command: string, cwd: string) => Promise<{ ok: boolean; output: string }>;
  kill?: (pid: number) => void;
  /** The independent reviewer's raw reply, or null to skip review. Defaults to a model call outside tests. */
  /** The independent review; `builtBy` is the crewmate's model, so the reviewer can be another family. */
  review?: (prompt: string, builtBy: string) => Promise<string | null>;
  /** Restart the crewmate in its worktree for a repair round. */
  launch?: (task: CrewTask, brief: string) => number | undefined;
}

export function reviewPrompt(task: CrewTask, diff: string): string {
  return [
    "You are reviewing work a coding agent did for George. Its tests already pass; that proves little about whether it did what was asked.",
    "Your job is to find what would make it unacceptable, not to confirm it looks good.",
    `The outcome asked for: ${task.outcome}`,
    "Done when:",
    ...acceptanceCriteria(task).map((criterion, index) => `${index + 1}. ${criterion}`),
    `The agent's own summary (a claim, not proof):\n"""${task.summary ?? ""}"""`,
    `The diff:\n\`\`\`diff\n${diff}\n\`\`\``,
    "Judge each point from the diff alone: an easier version of the outcome, a stub, a test that asserts nothing, or a point the diff never touches is UNMET.",
    ...VERDICT_FORMAT,
  ].join("\n");
}

/** The brief for a backup model picking up where a refused one stopped, in the same worktree. */
export function crewBackupBrief(task: CrewTask, verification: string[]): string {
  return [
    crewBrief(task.outcome, verification, task.branch, task.doneWhen ?? []),
    "",
    "Another agent started this and was cut off by its model provider. Anything it already changed or committed in this worktree is yours to keep, fix or replace.",
  ].join("\n");
}

/** The reviewer's unmet findings, one line each, in its own words: what the task record keeps and the re-run is told. */
export function reviewFindings(review: AcceptanceCheck[]): string[] {
  return unresolvedItems(review.filter((check) => !check.unchecked));
}

/** A review verdict: the diff is short of the brief. Checks that couldn't run are not a verdict. */
export function reviewFoundShort(review: AcceptanceCheck[] | undefined): boolean {
  return (review ?? []).some((check) => !check.met && !check.unchecked);
}

export const REVIEW_SHORT_FAILURE = "review found the diff short of the brief";

/** The one re-run's brief: the original brief, with the reviewer's findings appended verbatim. */
export function crewRepairBrief(task: CrewTask, unmet: AcceptanceCheck[], verification: string[]): string {
  return [
    crewBrief(task.outcome, verification, task.branch, task.doneWhen ?? [], null, false),
    "",
    "Your first run's tests passed, but an independent reviewer read the diff and found it short of the brief. Its findings, verbatim:",
    ...reviewFindings(unmet).map((finding) => `- ${finding}`),
    "",
    "Fix these points with the smallest complete change. If one can't be met, say exactly why.",
  ].join("\n");
}

/** A task record without the previous round's verdict on it. */
function withoutFailure(task: CrewTask): CrewTask {
  const { failure, reason, ...rest } = task;
  return rest;
}

/**
 * The reviewer found the diff short of the brief: the task is failed, not
 * ready, and the record keeps the findings in the reviewer's own words.
 * The crewmate gets one re-run with those findings appended to its brief;
 * `attempts` is kept on the task itself, so the bound holds across ticks and
 * restarts and a second short verdict ends it.
 */
async function failShortReview(task: CrewTask, deps: SuperviseDependencies, now: Date): Promise<CrewTask> {
  const review = task.review ?? [];
  const failure = `${REVIEW_SHORT_FAILURE}: ${reviewFindings(review).join("; ")}`;
  const attempts = task.attempts ?? 1;
  if (attempts < MAX_CREW_ATTEMPTS) {
    const commands = (task.verification ?? []).map((step) => step.command);
    let pid: number | undefined;
    try {
      pid = (deps.launch ?? launchCrewmate)(task, crewRepairBrief(task, unmetChecks(review), commands));
    } catch (error) {
      console.warn("[crew] re-run after a short review failed to launch:", error instanceof Error ? error.message : error);
    }
    if (pid) {
      // A fresh clock for the re-run; without a live pid there is nothing to wait for.
      return {
        ...task, status: "running", reason: "review_short", failure, attempts: attempts + 1, pid, notified: false,
        progressSignature: await worktreeSignature(task.worktree, task.baseCommit).catch(() => task.progressSignature),
        noProgressIterations: 0, attemptStartedAt: now.toISOString(),
      };
    }
  }
  const failed: CrewTask = { ...task, status: "failed", reason: "review_short", failure, finishedAt: now.toISOString(), notified: false };
  delete failed.pid;
  // The branch keeps the commits; only the worktree goes, as for any failed task.
  const cleaned = await cleanupCrewWorktree(failed, { deleteBranch: false });
  return cleaned ? { ...failed, worktreeRemoved: true } : failed;
}

const MAX_REVIEW_DIFF = 80_000;
const MAX_REVIEW_RETRIES = 3;
/** Passes a notice the Mac never took is tried again before the task counts as notified anyway. */
const MAX_NOTIFY_TRIES = 6;
/** Days a fully checked fix of Flyd's own keeps trying to merge before it is dropped. */
const OWN_FIX_LAND_DAYS = 3;
const REVIEW_TIMEOUT_MS = Number(process.env.FLYD_CREW_REVIEW_TIMEOUT_MS) || 5 * 60_000;
/** Generated and vendored files say nothing about whether the outcome was delivered. */
const REVIEW_EXCLUDES = [":(exclude)**/package-lock.json", ":(exclude)**/yarn.lock", ":(exclude)**/pnpm-lock.yaml", ":(exclude)**/dist/**", ":(exclude)**/*.min.js"];

async function defaultReview(prompt: string, builtBy: string): Promise<string | null> {
  if (process.env.VITEST || process.env.FLYD_CREW_REVIEW === "0") return null;
  const [{ query }, { checkerModelChain, oneShotModelChain }] = await Promise.all([import("../lib/llm.js"), import("../lib/config.js")]);
  // Another model family than the crewmate's when one is configured: its own family shares its blind spots.
  const chain = checkerModelChain([builtBy], oneShotModelChain);
  // A hung reviewer must not stall every supervise tick behind it.
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`review timed out after ${REVIEW_TIMEOUT_MS}ms`)), REVIEW_TIMEOUT_MS);
    timer.unref();
  });
  try {
    return await Promise.race([query(prompt, undefined, undefined, undefined, undefined, { chain, source: "crew/crew" }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The diff the reviewer judges: a stat of everything, then the substantive files, clipped. */
async function reviewDiff(task: CrewTask): Promise<string> {
  const range = `${task.baseCommit}..HEAD`;
  const stat = await git(task.worktree, ["diff", "--stat", range]).catch(() => "");
  const diff = await git(task.worktree, ["diff", range, "--", ".", ...REVIEW_EXCLUDES]).catch(() => "");
  const clipped = diff.length > MAX_REVIEW_DIFF
    ? `${diff.slice(0, MAX_REVIEW_DIFF)}\n… (diff truncated here; files in the stat but not shown above are unseen, so don't judge a point UNMET only because its change isn't visible)`
    : diff;
  return `${stat}\n\n${clipped}`;
}

const MAX_RUNTIME_MS = 2 * 60 * 60 * 1000;

/**
 * Checks run under the Node that runs Core. A login shell otherwise finds
 * whatever node sits first on the profile's PATH (an old /usr/local/bin one
 * here), and vitest dies on import before a single test runs.
 */
export function checkCommand(command: string, nodeBin = dirname(process.execPath)): string {
  return `export PATH=${JSON.stringify(nodeBin)}:"$PATH"; ${command}`;
}

const CHECK_TIMEOUT_MS = 15 * 60_000;
const CHECK_OUTPUT_MAX = 16 * 1024 * 1024;

/**
 * Run one check in its own process group. On timeout the whole group goes
 * (bash, npm, vitest and its workers); killing only bash orphaned the test
 * runners, which piled up until every later check timed out.
 */
export function runCheckCommand(command: string, cwd: string, timeoutMs = CHECK_TIMEOUT_MS): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = spawn("/bin/bash", ["-lc", checkCommand(command)], { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const take = (chunk: Buffer) => { if (output.length < CHECK_OUTPUT_MAX) output += chunk.toString(); };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    let timedOut = false;
    const killGroup = (signal: NodeJS.Signals) => { try { process.kill(-child.pid!, signal); } catch { /* already gone */ } };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup("SIGTERM");
      setTimeout(() => killGroup("SIGKILL"), 5_000).unref();
    }, timeoutMs);
    child.on("error", (error) => { clearTimeout(timer); resolve({ ok: false, output: `${output}${error.message}` }); });
    child.on("close", (code) => {
      clearTimeout(timer);
      killGroup("SIGKILL"); // stragglers that outlived bash
      resolve({ ok: code === 0 && !timedOut, output: timedOut ? `${output}\ncheck timed out after ${Math.round(timeoutMs / 60_000)} min` : output });
    });
  });
}

const defaultRunCommand = (command: string, cwd: string) => runCheckCommand(command, cwd);

const ANSI = /\u001b\[[0-9;]*m/g;

/**
 * The failures a check reports, as stable signatures: vitest's FAIL lines and
 * tsc errors without their line/column (an edit above shifts them). An empty
 * set means the output could not be read, never "nothing failed".
 */
export function failureSignatures(output: string): Set<string> {
  const found = new Set<string>();
  for (const raw of output.replace(ANSI, "").split("\n")) {
    const line = raw.trim();
    const failed = /^FAIL\s+(.+?)(?:\s+\[[^\]]*\])?$/.exec(line);
    if (failed) { found.add(`FAIL ${failed[1]}`); continue; }
    const tsc = /^(\S+?)\(\d+,\d+\): error (TS\d+): (.*)$/.exec(line);
    if (tsc) found.add(`${tsc[1]} ${tsc[2]} ${tsc[3]}`);
  }
  return found;
}

/** A baseline worth caching: the runner printed its summary and few tests timed out. */
export function completeBaseline(output: string): boolean {
  const plain = output.replace(ANSI, "");
  if (/check timed out/.test(plain)) return false;
  const finished = /^\s*Test Files\s+/m.test(plain) || /error TS\d+|Found \d+ errors?/.test(plain);
  const timeouts = (plain.match(/Test timed out|Timeout/g) ?? []).length;
  return finished && timeouts < 5;
}

/** True when every failure in `after` was already failing on the base commit. */
export function onlyPreExistingFailures(after: string, base: string): boolean {
  const now = failureSignatures(after);
  if (!now.size) return false;
  const before = failureSignatures(base);
  return [...now].every((signature) => before.has(signature));
}

/**
 * Run a failing check again on the task's unmodified base commit, in the same
 * worktree (its installed dependencies stay), then return to the branch.
 * Cached per base commit and command: the suite is slow and the base never changes.
 */
async function baselineOutput(task: CrewTask, command: string, run: (command: string, cwd: string) => Promise<{ ok: boolean; output: string }>, dir: string): Promise<string | null> {
  const cacheDir = join(dir, "baselines");
  const key = `${task.baseCommit}-${Buffer.from(command).toString("base64url")}`.slice(0, 200);
  const cached = join(cacheDir, `${key}.txt`);
  if (existsSync(cached)) return readFileSync(cached, "utf8");
  // Only tracked changes block the checkout; untracked files (installed or
  // linked dependencies) ride along untouched.
  if ((await git(task.worktree, ["status", "--porcelain", "--untracked-files=no"]).catch(() => "x")).trim()) return null;
  try {
    await git(task.worktree, ["checkout", "--quiet", "--detach", task.baseCommit]);
    const result = await run(command, task.worktree);
    // Keep only a baseline that ran to completion on a calm machine: a run cut
    // off mid-way (a restart) or swamped by timeouts (load) would be compared
    // against forever.
    if (completeBaseline(result.output)) {
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(cached, result.output);
    }
    return result.output;
  } catch {
    return null;
  } finally {
    await git(task.worktree, ["checkout", "--quiet", task.branch]).catch(() => undefined);
  }
}

/**
 * Re-create a removed worktree from its branch so its checks can run again.
 * Dependencies are linked from the repository rather than reinstalled.
 */
async function restoreWorktree(task: CrewTask): Promise<void> {
  try {
    await git(task.repo, ["worktree", "prune"]);
    await git(task.repo, ["worktree", "add", task.worktree, task.branch]);
    for (const sub of ["", "cli"]) {
      const from = join(task.repo, sub, "node_modules");
      const to = join(task.worktree, sub, "node_modules");
      if (existsSync(from) && existsSync(dirname(to)) && !existsSync(to)) symlinkSync(from, to);
    }
  } catch (error) {
    console.warn("[crew] could not restore worktree:", error instanceof Error ? error.message : error);
  }
}

/** Advance every running crewmate: finished ones are verified and reported; stuck ones are stopped. */
/**
 * One supervise pass at a time, across processes: Core's tick and a launchd
 * `agenda run-due` both supervise, and a pass outlives the 5-minute tick, so
 * overlapping passes ran the same suites side by side. A later caller skips.
 */
export async function superviseCrew(deps: SuperviseDependencies = {}): Promise<CrewTask[]> {
  const dir = deps.dir ?? crewDir();
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, "supervise.lock");
  const take = (): boolean => {
    try { writeFileSync(lock, String(process.pid), { flag: "wx" }); return true; } catch { return false; }
  };
  if (!take()) {
    const holder = Number(readFileSync(lock, "utf8").trim());
    if (holder && holder !== process.pid && processAlive(holder)) return [];
    try { rmSync(lock); } catch { /* raced */ }
    if (!take()) return [];
  }
  try {
    return await superviseCrewPass(deps, dir);
  } finally {
    try { rmSync(lock); } catch { /* already gone */ }
  }
}

async function superviseCrewPass(deps: SuperviseDependencies, dir: string): Promise<CrewTask[]> {
  const now = (deps.now ?? (() => new Date()))();
  const alive = deps.alive ?? processAlive;
  const run = deps.runCommand ?? defaultRunCommand;
  const changed: CrewTask[] = [];
  // A pass that died mid-check left its task verifying with nobody verifying it:
  // hand it back to running so this pass checks it again.
  for (const stranded of listTasks(dir).filter((item) => item.status === "verifying" && strandedBy(item.id, item.verifierPid, activeVerifications))) {
    transitionTask(stranded.id, ["verifying"], (task) => {
      if (!strandedBy(task.id, task.verifierPid, activeVerifications)) return null;
      const { verifierPid, ...rest } = task;
      return { ...rest, status: "running" };
    }, dir);
  }
  for (const task of listTasks(dir).filter((item) => item.status === "running")) {
    const processIsAlive = alive(task.pid);
    let observed = task;
    const ranOn = sessionModel(task.log);
    if (ranOn && ranOn !== task.sessionModel) observed = { ...task, sessionModel: ranOn };
    const iterations = completedIterations(task.log);
    const newIterations = iterations - (task.completedIterations ?? 0);
    if (newIterations > 0) {
      const signature = await worktreeSignature(task.worktree, task.baseCommit).catch(() => undefined);
      if (signature) {
        const noProgressIterations = !task.progressSignature || signature === task.progressSignature
          ? (task.noProgressIterations ?? 0) + newIterations
          : 0;
        observed = { ...observed, progressSignature: signature, completedIterations: iterations, noProgressIterations };
        if (noProgressIterations >= MAX_NO_PROGRESS_ITERATIONS) {
          if (processIsAlive) {
            try { (deps.kill ?? ((pid: number) => process.kill(-pid, "SIGTERM")))(task.pid!); } catch {}
          }
          const trace = lastSummary(task.log);
          const failed = {
            ...observed, status: "failed" as const, reason: "no_progress" as const,
            failure: `no progress after ${noProgressIterations} iterations`, trace, summary: trace, finishedAt: now.toISOString(),
          };
          const [commits, diffStat, dirty] = await Promise.all([
            git(task.repo, ["rev-list", "--count", `${task.baseCommit}..${task.branch}`]).then(Number).catch(() => 0),
            git(task.repo, ["diff", "--shortstat", `${task.baseCommit}..${task.branch}`]).catch(() => ""),
            git(task.worktree, ["status", "--porcelain"]).catch(() => "unavailable"),
          ]);
          const complete = { ...failed, commits, diffStat };
          const cleaned = !dirty && await cleanupCrewWorktree(complete, { deleteBranch: commits === 0 });
          const recorded = cleaned ? { ...complete, worktreeRemoved: true } : complete;
          if (saveFrom(recorded, ["running"], dir)) changed.push(recorded);
          continue;
        }
      } else {
        observed = { ...observed, completedIterations: iterations };
      }
      if (!saveFrom(observed, ["running"], dir)) continue;
    } else if (observed !== task && !saveFrom(observed, ["running"], dir)) {
      continue;
    }
    if (processIsAlive) {
      if (now.getTime() - Date.parse(observed.attemptStartedAt ?? observed.createdAt) > MAX_RUNTIME_MS) {
        try { (deps.kill ?? ((pid: number) => process.kill(-pid, "SIGTERM")))(observed.pid!); } catch { /* already gone */ }
        const trace = lastSummary(observed.log);
        const failed = { ...withoutFailure(observed), status: "failed" as const, failure: "stopped after 2 hours without finishing", summary: trace, trace, finishedAt: now.toISOString() };
        if (saveFrom(failed, ["running"], dir)) changed.push(failed);
      }
      continue;
    }
    activeVerifications.add(task.id);
    try {
      const outcome = await verifyFinishedTask(task, observed, deps, dir, now, run);
      if (outcome) changed.push(outcome);
    } finally {
      activeVerifications.delete(task.id);
    }
  }
  await superviseSettled(changed, deps, dir, now, run);
  return changed;
}

/**
 * Check a crewmate that has stopped. The task is claimed as verifying first; every
 * later save re-reads it, so a discard made while the checks ran is never overwritten.
 */
async function verifyFinishedTask(task: CrewTask, observed: CrewTask, deps: SuperviseDependencies, dir: string, now: Date, run: (command: string, cwd: string) => Promise<{ ok: boolean; output: string }>): Promise<CrewTask | undefined> {
  if (!transitionTask(task.id, ["running"], () => ({ ...observed, status: "verifying", verifierPid: process.pid }), dir)) return undefined;
  const settle = (next: CrewTask): CrewTask | undefined => {
    const { verifierPid, ...rest } = next;
    return saveFrom(rest, ["verifying"], dir) ? rest : undefined;
  };
  const stillVerifying = () => readTask(task.id, dir)?.status === "verifying";
  const summary = lastSummary(observed.log);
  // Count the branch's commits from the repository, never from the worktree:
  // a missing worktree must not read as "nothing was committed", or the
  // cleanup below deletes a branch that holds real work.
  let commits = 0;
  let diffStat = "";
  let counted = false;
  try {
    commits = Number(await git(task.repo, ["rev-list", "--count", `${task.baseCommit}..${task.branch}`])) || 0;
    diffStat = await git(task.repo, ["diff", "--shortstat", `${task.baseCommit}..${task.branch}`]);
    counted = true;
  } catch { /* branch gone */ }
  if (commits > 0 && !existsSync(task.worktree)) await restoreWorktree(task);
  const dirty = await git(task.worktree, ["status", "--porcelain"]).catch(() => "");
  const verification: CrewTask["verification"] = [];
  if (commits > 0) {
    for (const command of await verificationCommandsForRepository(task.worktree).catch(() => [])) {
      const result = await run(command, task.worktree);
      const tail = result.output.trim().split("\n").slice(-8).join("\n").slice(-800);
      // A suite that was already red on the base commit must not fail every
      // task: pass the check when the crewmate added no failure of its own.
      if (!result.ok) {
        const base = await baselineOutput(task, command, run, dir);
        if (base !== null && onlyPreExistingFailures(result.output, base)) {
          verification.push({ command, ok: true, preExisting: true, tail });
          continue;
        }
      }
      verification.push({ command, ok: result.ok, tail });
      if (!result.ok) break;
    }
  }
  const verified = commits > 0 && verification.every((step) => step.ok);
  // A crewmate whose provider refused the work (no credits, a usage limit, a bad key) did not fail at the work: say so.
  const refused = verified ? undefined : providerFailure(task.log);
  const noProgress = commits === 0 && !dirty && !refused;
  // A refusal is the provider's problem, not the work's: carry on in the same worktree on the next backup model.
  const backup = refused ? nextBackupModel(observed) : undefined;
  if (backup && stillVerifying()) {
    const moved: CrewTask = { ...observed, model: backup, triedModels: [...(observed.triedModels ?? []), observed.model ?? crewModel()] };
    let pid: number | undefined;
    try {
      const commands = verification.length ? verification.map((step) => step.command) : await verificationCommandsForRepository(observed.worktree).catch(() => []);
      pid = (deps.launch ?? launchCrewmate)(moved, crewBackupBrief(moved, commands));
    } catch (error) {
      console.warn("[crew] backup relaunch failed:", error instanceof Error ? error.message : error);
    }
    if (pid) {
      const again: CrewTask = {
        ...moved, status: "running", pid, commits, diffStat,
        progressSignature: await worktreeSignature(observed.worktree, observed.baseCommit).catch(() => observed.progressSignature),
        completedIterations: completedIterations(observed.log), noProgressIterations: 0, attemptStartedAt: now.toISOString(),
      };
      return settle(again);
    }
  }
  // Passing checks is necessary, not sufficient: the independent reviewer's
  // verdict decides. A diff it finds short of the brief fails the task; the
  // crewmate gets exactly one re-run with the findings before George hears about it.
  let review: AcceptanceCheck[] | undefined;
  if (verified) {
    // A task erased or discarded while its checks ran sends nothing to the reviewer.
    if (!stillVerifying()) return undefined;
    const criteria = acceptanceCriteria(task);
    try {
      const reply = await (deps.review ?? defaultReview)(reviewPrompt({ ...task, summary }, await reviewDiff(task)), task.model ?? crewModel());
      if (reply !== null) review = parseVerdicts(criteria, reply);
    } catch (error) {
      console.warn("[crew] independent review failed:", error instanceof Error ? error.message : error);
      review = criteria.map((criterion) => ({ criterion, met: false, note: "the review couldn't run", unchecked: true }));
    }
    if (reviewFoundShort(review)) {
      // A task discarded while it was checked gets no re-run.
      if (!stillVerifying()) return undefined;
      const short = await failShortReview({ ...withoutFailure(observed), commits, diffStat, verification, summary, review: review! }, deps, now);
      return settle(short);
    }
  }
  const done: CrewTask = {
    // A re-run that passes clears the first round's recorded shortfall.
    ...withoutFailure(observed),
    status: verified ? "ready" : "failed",
    finishedAt: now.toISOString(),
    commits, diffStat, verification, summary,
    ...(review ? { review } : {}),
    ...(verified ? {} : {
      ...(noProgress ? { reason: "no_progress" as const, noProgressIterations: observed.noProgressIterations ?? completedIterations(observed.log), trace: summary } : {}),
      failure: refused
        ? `provider error: ${refused}`
        : commits === 0
          ? noProgress
            ? "no progress: no files changed"
            : `no commits${dirty ? " (uncommitted changes left in the worktree)" : ""}`
          : `verification failed: ${verification.find((step) => !step.ok)?.command ?? "unknown"}`,
    }),
  };
  // A failed task's worktree goes; its branch stays while it holds commits, and uncommitted work is never thrown away.
  const cleaned = !verified && await cleanupCrewWorktree(done, { deleteBranch: counted && commits === 0 });
  const recorded: CrewTask = cleaned ? { ...done, worktreeRemoved: true } : done;
  return settle(recorded);
}

/** After the verification round: late reviews, own fixes landing or dropping, stranded landings resumed, George told. */
async function superviseSettled(changed: CrewTask[], deps: SuperviseDependencies, dir: string, now: Date, run: (command: string, cwd: string) => Promise<{ ok: boolean; output: string }>): Promise<void> {
  // A landing whose process died part-way resumes from its last step rather than starting over.
  for (const stranded of listTasks(dir).filter((item) => item.status === "landing" && strandedBy(item.id, item.landerPid, activeLandings))) {
    try {
      const landed = { ...await landCrewTask(stranded.id, dir, run), notified: false };
      const at = changed.findIndex((item) => item.id === landed.id);
      if (at >= 0) changed[at] = landed; else changed.push(landed);
    } catch (error) {
      console.warn("[crew] could not resume a landing:", error instanceof Error ? error.message : error);
      const handedBack = readTask(stranded.id, dir);
      if (handedBack?.status === "ready" && !changed.some((item) => item.id === handedBack.id)) changed.push({ ...handedBack, notified: false });
    }
  }
  // A review that couldn't run (a slow or refused model) is tried again on a later
  // tick, one task per pass, rather than leaving tested work unjudged for good.
  const unjudged = listTasks(dir).find((item) => item.status === "ready" && !changed.some((done) => done.id === item.id) && item.review?.some((check) => check.unchecked) && (item.reviewRetries ?? 0) < MAX_REVIEW_RETRIES);
  if (unjudged) {
    const retries = (unjudged.reviewRetries ?? 0) + 1;
    try {
      const reply = await (deps.review ?? defaultReview)(reviewPrompt(unjudged, await reviewDiff(unjudged)), unjudged.model ?? crewModel());
      const current = readTask(unjudged.id, dir);
      if (reply !== null && current?.status === "ready" && current.outcome !== ERASED_OUTCOME) {
        const judged: CrewTask = { ...unjudged, review: parseVerdicts(acceptanceCriteria(unjudged), reply), reviewRetries: retries, notified: false };
        // The late verdict carries the same weight as a prompt one.
        const settled = reviewFoundShort(judged.review) ? await failShortReview(judged, deps, now) : judged;
        if (saveFrom(settled, ["ready"], dir)) changed.push(settled);
      }
    } catch (error) {
      console.warn("[crew] review retry failed:", error instanceof Error ? error.message : error);
      if (readTask(unjudged.id, dir)?.outcome !== ERASED_OUTCOME) saveFrom({ ...unjudged, reviewRetries: retries }, ["ready"], dir);
    }
  }
  // Flyd's own fixes land themselves once tested and checked against everything
  // asked (George's call, 25 Oct); he hears afterwards. Other work waits for /land.
  const couldNotLand = new Map<string, string>();
  for (const [index, task] of changed.entries()) {
    if (!landsOnItsOwn(task)) continue;
    try {
      changed[index] = { ...await landCrewTask(task.id, dir, run), notified: false };
    } catch (error) {
      couldNotLand.set(task.id, error instanceof Error ? error.message : String(error));
    }
  }
  // Flyd manages its own fixes like a line manager: George never hears of them.
  // One that was fully checked but could not merge is tried again each pass and
  // dropped after a few days; one a review found short, or that could never be
  // reviewed, is dropped at once. A dropped fix keeps its review, so
  // self-improvement still learns from what fell short.
  for (const task of listTasks(dir).filter((item) => item.source === "self-improvement" && item.status === "ready")) {
    const at = changed.findIndex((item) => item.id === task.id);
    const current = at >= 0 ? changed[at]! : task;
    if (current.status !== "ready") continue;
    let settled: CrewTask | undefined;
    if (landsOnItsOwn(current)) {
      if (at < 0) {
        try { settled = await landCrewTask(current.id, dir, run); } catch { /* still blocked; the next pass tries again */ }
      }
      if (!settled && now.getTime() - Date.parse(current.finishedAt ?? current.createdAt) > OWN_FIX_LAND_DAYS * 86_400_000) {
        settled = await discardCrewTask(current.id, dir).catch(() => undefined);
      }
    } else {
      const review = current.review ?? [];
      const short = review.some((check) => !check.unchecked && !check.met);
      const neverReviewed = !review.length || (review.some((check) => check.unchecked) && (current.reviewRetries ?? 0) >= MAX_REVIEW_RETRIES);
      if (short || neverReviewed) settled = await discardCrewTask(current.id, dir).catch(() => undefined);
    }
    if (!settled) continue;
    settled = { ...settled, notified: true };
    saveFrom(settled, [settled.status], dir);
    if (at >= 0) changed[at] = settled;
    else changed.push(settled);
  }
  // Tasks whose last notice the Mac never took are tried again, up to MAX_NOTIFY_TRIES passes.
  if (deps.notify) {
    for (const owed of listTasks(dir).filter((item) => item.notified === false && (item.notifyTries ?? 0) > 0 && ["ready", "failed", "landed"].includes(item.status))) {
      if (!changed.some((item) => item.id === owed.id)) changed.push(owed);
    }
  }
  for (const task of changed.filter((item) => item.status !== "running" && !item.notified && !item.objectiveId && deps.notify)) {
    // Notified only once the Mac took it (or the notice gate settled it): an undelivered one is tried again later.
    const tell = async (message: string, kind: GeorgeKind): Promise<boolean> => {
      const outcome = await deps.notify!("Flyd", message, kind).catch(() => "undelivered" as const);
      return outcome !== "undelivered";
    };
    const record = (heard: boolean, status: CrewTask["status"]): void => {
      const tries = (task.notifyTries ?? 0) + 1;
      if (heard || tries >= MAX_NOTIFY_TRIES) {
        const { notifyTries: _tries, ...rest } = task;
        saveFrom({ ...rest, notified: true }, [status], dir);
      } else saveFrom({ ...task, notified: false, notifyTries: tries }, [status], dir);
    };
    let heard = true;
    if (task.status === "landed") {
      const uncertain = (task.afterLandResults ?? []).filter((result) => result.uncertain).map((result) => result.step);
      const failed = (task.afterLandResults ?? []).filter((result) => !result.ok && !result.uncertain);
      if (failed.length) {
        const problem = `${plainOutcome(task)} is merged into main, but ${failed.map((result) => `its ${result.step} didn't go through (${result.detail})`).join("; ")}; it won't be run again on its own, so run it yourself once that's sorted.`;
        heard = await tell(problem, "blocker");
      } else if (uncertain.length) {
        const question = `${plainOutcome(task)} is merged into main, but I can't tell whether its ${uncertain.join(" and ")} went through: it was running when I stopped, and I won't run it again on my own. Can you check whether it happened?`;
        heard = await tell(question, "blocker");
      } else if (task.source !== "self-improvement") {
        heard = await tell(`${plainOutcome(task)} is merged into main: its tests pass and it does everything you asked.`, "deliverable");
      }
      record(heard, "landed");
      continue;
    }
    // A ready task's review is met or couldn't run: a short verdict never leaves a task ready.
    const unreviewed = (task.review ?? []).some((check) => check.unchecked);
    const message = task.status !== "ready"
      ? `${plainOutcome(task)} is blocked: ${blockedBy(task)}. Tell me whether to try another way or drop it.`
      : unreviewed
        ? `${plainOutcome(task)} passes its tests, but I couldn't check it against what you asked. Have a look before you /land it.`
        : couldNotLand.has(task.id)
          ? `${plainOutcome(task)} is done and tested, but I couldn't merge it myself: ${couldNotLand.get(task.id)}. Say /land once that's sorted.`
          : `${plainOutcome(task)} is done and tested. Say /land to merge it in.`;
    if (task.source !== "self-improvement") heard = await tell(message, task.status !== "ready" ? "blocker" : "deliverable");
    record(heard, task.status);
  }
  // Old failed and discarded tasks give their worktrees and spent branches back.
  await pruneCrewTasks({ now, dir }).catch((error: unknown) => {
    console.warn("[crew] prune failed:", error instanceof Error ? error.message : error);
  });
}

/** A self-improvement fix with passing checks and every acceptance check met lands without waiting for George. */
export function landsOnItsOwn(task: CrewTask): boolean {
  const review = task.review ?? [];
  return task.status === "ready" && task.source === "self-improvement" && process.env.FLYD_CREW_AUTO_LAND !== "0"
    && review.length > 0 && review.every((check) => !check.unchecked && check.met);
}

/**
 * Land a verified task on the branch it started from. Fast-forward when
 * possible, a merge commit otherwise; refuses a dirty or moved checkout
 * rather than guessing.
 *
 * ready → landing(claimed → merged → deployed) → landed. The task is claimed
 * by compare-and-set, so two landers never both land it, and each step is
 * saved as it completes: a restart resumes from the last step instead of
 * merging or running George's after-land steps again.
 */
export async function landCrewTask(id: string, dir = crewDir(), run: (command: string, cwd: string) => Promise<{ ok: boolean; output: string }> = defaultRunCommand): Promise<CrewTask> {
  const task = readTask(id, dir);
  if (!task) throw new Error(`No crew task ${id}`);
  if (task.status === "landing") {
    if (!strandedBy(id, task.landerPid, activeLandings)) throw new Error(`Task ${id} is already being landed`);
  } else if (task.status !== "ready") {
    throw new Error(`Task ${id} is ${task.status}, not ready to land`);
  }
  // Until the branch is merged, a moved or dirty checkout stops the landing before it is claimed.
  if (task.status === "ready" || task.landingStep === "claimed") {
    if (!await branchMerged(task)) {
      try {
        await checkLandable(task);
      } catch (error) {
        if (task.status === "landing") {
          transitionTask(id, ["landing"], (current) => current.landingStep === "claimed" && strandedBy(id, current.landerPid, activeLandings) ? handBack(current) : null, dir);
        }
        throw error;
      }
    }
  }
  const claimed = transitionTask(id, ["ready", "landing"], (current) => {
    if (current.status === "landing" && !strandedBy(id, current.landerPid, activeLandings)) return null;
    return { ...current, status: "landing", landingStep: current.landingStep ?? "claimed", landerPid: process.pid };
  }, dir);
  if (!claimed) throw new Error(`Task ${id} is no longer ready to land`);
  activeLandings.add(id);
  try {
    let landing = claimed;
    const step = (change: Partial<CrewTask>): CrewTask => {
      const next = transitionTask(id, ["landing"], (current) => current.landerPid === process.pid ? { ...current, ...change } : null, dir);
      if (!next) throw new Error(`Task ${id} was taken over while landing`);
      return next;
    };
    if (landing.landingStep === "claimed") {
      if (!await branchMerged(landing)) {
        try {
          await git(landing.repo, ["merge", "--ff-only", landing.branch]);
        } catch {
          try {
            await git(landing.repo, ["merge", "--no-ff", "-m", `Merge ${landing.branch}: ${landing.outcome.slice(0, 60)}`, landing.branch]);
          } catch (error) {
            // Nothing landed: leave the checkout as it was and hand the task back as ready.
            await git(landing.repo, ["merge", "--abort"]).catch(() => undefined);
            transitionTask(id, ["landing"], handBack, dir);
            throw error;
          }
        }
      }
      landing = step({ landingStep: "merged" });
    }
    if (landing.landingStep === "merged") {
      await git(landing.repo, ["worktree", "remove", landing.worktree]).catch(() => undefined);
      // Each after-land step is recorded as it finishes; a resumed landing skips the ones already done.
      const results = [...(landing.afterLandResults ?? [])];
      for (const afterStep of (landing.afterLand ?? []).slice(results.length)) {
        if (results.some((result) => !result.ok)) break;
        let result: NonNullable<CrewTask["afterLandResults"]>[number];
        if (landing.afterLandStarted === afterStep && afterStep !== "push") {
          result = { step: afterStep, ok: false, uncertain: true, detail: `${afterStep} was running when the landing stopped; it may or may not have run, so it was not run again` };
        } else {
          landing = step({ afterLandStarted: afterStep });
          result = await runAfterLandStep(landing, afterStep, run);
        }
        results.push(result);
        landing = step({ afterLandResults: results, afterLandStarted: undefined });
        if (!result.ok) break;
      }
      landing = step({ landingStep: "deployed" });
    }
    const landed = transitionTask(id, ["landing"], (current) => {
      if (current.landerPid !== process.pid) return null;
      const { landingStep, landerPid, afterLandStarted, ...rest } = current;
      return { ...rest, status: "landed", finishedAt: new Date().toISOString() };
    }, dir);
    if (!landed) throw new Error(`Task ${id} was taken over while landing`);
    return landed;
  } finally {
    activeLandings.delete(id);
  }
}

/** A landing that merged nothing goes back to ready. */
function handBack(current: CrewTask): CrewTask {
  const { landingStep, landerPid, afterLandStarted, ...rest } = current;
  return { ...rest, status: "ready" };
}

/** True once the task's branch is already part of its base branch. */
async function branchMerged(task: CrewTask): Promise<boolean> {
  return git(task.repo, ["merge-base", "--is-ancestor", task.branch, `refs/heads/${task.baseBranch}`]).then(() => true, () => false);
}

async function checkLandable(task: CrewTask): Promise<void> {
  const current = await git(task.repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (current !== task.baseBranch) throw new Error(`${task.repo} is on ${current}; switch back to ${task.baseBranch} to land`);
  if (await git(task.repo, ["status", "--porcelain", "--untracked-files=no"])) throw new Error(`${task.repo} has uncommitted changes; commit or stash them first`);
}

/** The repo's own deploy command, if it declares one. */
export function deployCommand(repo: string): string | null {
  try {
    const scripts = (JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
    if (scripts.deploy) return "npm run deploy";
  } catch { /* no package.json */ }
  try {
    if (/^deploy\s*:/m.test(readFileSync(join(repo, "Makefile"), "utf8"))) return "make deploy";
  } catch { /* no Makefile */ }
  return null;
}

/** Carry out one step George approved when he dispatched the task. */
async function runAfterLandStep(task: CrewTask, step: AfterLandStep, run: (command: string, cwd: string) => Promise<{ ok: boolean; output: string }>): Promise<NonNullable<CrewTask["afterLandResults"]>[number]> {
  const command = step === "push" ? `git push origin ${task.baseBranch}` : deployCommand(task.repo);
  if (!command) return { step, ok: false, detail: "this repo declares no deploy command (package.json \"deploy\" script or a Makefile deploy target)" };
  if (step !== "push") {
    const unsafe = await checkLandable(task).then(() => null, (error: unknown) => error instanceof Error ? error.message : String(error));
    if (unsafe) return { step, ok: false, detail: `${unsafe}; ${step} not run` };
  }
  const result = await run(command, task.repo);
  return { step, ok: result.ok, detail: `${command}: ${result.output.trim().split("\n").slice(-3).join(" ").slice(0, 300)}` };
}

/** Discard a task's worktree and branch (George's call; the branch is gone after this). */
/** Landed and landing work is past discarding: its commits are, or are becoming, part of George's branch. */
export async function discardCrewTask(id: string, dir = crewDir()): Promise<CrewTask> {
  const task = readTask(id, dir);
  if (!task) throw new Error(`No crew task ${id}`);
  if (task.status === "landed" || task.status === "landing") throw new Error(`Task ${id} is ${task.status}; it can't be discarded`);
  // Claimed first, by compare-and-set: a landing or a supervise pass that started meanwhile wins or loses cleanly.
  const claimed = transitionTask(id, ["running", "verifying", "ready", "failed", "discarded"], (current) => ({ ...current, status: "discarded" }), dir);
  if (!claimed) throw new Error(`Task ${id} is ${readTask(id, dir)?.status ?? "gone"}; it can't be discarded`);
  if (task.status === "running" && processAlive(task.pid)) {
    try { process.kill(-task.pid!, "SIGTERM"); } catch { /* gone */ }
  }
  const removed = await cleanupCrewWorktree(claimed, { force: true, deleteBranch: true });
  return removed ? transitionTask(id, ["discarded"], (current) => ({ ...current, worktreeRemoved: true }), dir) ?? claimed : claimed;
}

/** Days a failed or discarded task keeps its worktree before the supervise tick tidies it away. */
export const CREW_PRUNE_AFTER_DAYS = 7;

export interface PrunedCrewTask {
  task: CrewTask;
  worktreeRemoved: boolean;
  branchDeleted: boolean;
  /** Why something was left in place. */
  kept?: string;
}

async function branchExists(repo: string, branch: string): Promise<boolean> {
  return git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).then(() => true, () => false);
}

/**
 * Tidy failed and discarded tasks that finished more than `days` ago: remove
 * the worktree and delete the branch. A discarded task was George's call, so
 * both go. A failed task's branch is deleted only when every commit on it is
 * already on its base branch; one holding work of its own is kept (discard
 * drops it), and a worktree with uncommitted changes is left alone. The task
 * record stays, marked prunedAt, so it is never revisited.
 */
export async function pruneCrewTasks(options: { days?: number; now?: Date; dir?: string } = {}): Promise<PrunedCrewTask[]> {
  const days = options.days ?? CREW_PRUNE_AFTER_DAYS;
  const now = options.now ?? new Date();
  const dir = options.dir ?? crewDir();
  const pruned: PrunedCrewTask[] = [];
  for (const task of listTasks(dir)) {
    if ((task.status !== "failed" && task.status !== "discarded") || task.prunedAt) continue;
    if (now.getTime() - Date.parse(task.finishedAt ?? task.createdAt) < days * 86_400_000) continue;
    if (!existsSync(task.repo)) continue;
    const discarded = task.status === "discarded";
    let worktreeRemoved = false;
    if (existsSync(task.worktree)) {
      // A failed crewmate's uncommitted changes are work too: leave them, and look again next tick.
      if (!discarded && await git(task.worktree, ["status", "--porcelain"]).catch(() => "")) {
        pruned.push({ task, worktreeRemoved, branchDeleted: false, kept: "uncommitted changes in its worktree" });
        continue;
      }
      worktreeRemoved = await git(task.repo, ["worktree", "remove", ...(discarded ? ["--force"] : []), task.worktree]).then(() => true, () => false);
      if (!worktreeRemoved) {
        pruned.push({ task, worktreeRemoved, branchDeleted: false, kept: "its worktree could not be removed" });
        continue;
      }
    }
    await git(task.repo, ["worktree", "prune"]).catch(() => undefined);
    let branchDeleted = false;
    let kept: string | undefined;
    if (await branchExists(task.repo, task.branch)) {
      const base = await branchExists(task.repo, task.baseBranch) ? task.baseBranch : task.baseCommit;
      const ahead = discarded ? 0 : Number(await git(task.repo, ["rev-list", "--count", `${base}..${task.branch}`]).catch(() => "1")) || 0;
      if (ahead > 0) kept = `${ahead} commit${ahead === 1 ? "" : "s"} not on ${task.baseBranch}`;
      else branchDeleted = await git(task.repo, ["branch", "-D", task.branch]).then(() => true, () => false);
    }
    const tidied: CrewTask = { ...task, prunedAt: now.toISOString() };
    saveTask(tidied, dir);
    pruned.push({ task: tidied, worktreeRemoved, branchDeleted, ...(kept ? { kept } : {}) });
  }
  return pruned;
}

/** A provider that refused the run for budget reasons: the account could not pay for the tokens it asked for. */
const PROVIDER_BUDGET = /credit|quota|billing|max_tokens|\b402\b/i;

/** What stopped a failed task, in plain words, from the run's own record; the raw failure stays in the task record. */
export function blockedBy(task: Pick<CrewTask, "failure" | "verification"> & Partial<Pick<CrewTask, "reason" | "noProgressIterations">>): string {
  const failure = task.failure ?? "";
  if (task.reason === "no_progress") return task.noProgressIterations
    ? `it made no file changes for ${task.noProgressIterations} consecutive iterations`
    : "it finished without changing any files";
  if (failure.startsWith(REVIEW_SHORT_FAILURE)) {
    const findings = failure.slice(REVIEW_SHORT_FAILURE.length).replace(/^:\s*/, "");
    return `its tests pass but an independent review found the diff short of the brief${findings ? ` — ${findings}` : ""}`;
  }
  const failedCheck = (task.verification ?? []).some((step) => !step.ok);
  if (failure.startsWith("provider error")) {
    const cause = PROVIDER_BUDGET.test(failure)
      ? "the model provider was out of credit for the tokens it asked for; top up and retry"
      : "the model provider refused the run; retry it once it's reachable";
    return failedCheck ? `${cause} (the partial work's tests also failed)` : cause;
  }
  if (failure.startsWith("verification failed")) return failedCheck ? "its tests failed" : "it couldn't be finished";
  if (failure.startsWith("no commits")) return /uncommitted/.test(failure) ? "changes were made but never committed" : "nothing was committed";
  if (failure.startsWith("stopped after")) return "it ran for two hours without finishing";
  if (failure.startsWith("provider error")) {
    const said = failure.slice("provider error:".length).trim();
    const plain = /credit|balance|funds|billing|payment|\b402\b/i.test(said) ? "the model provider is out of credits"
      : /usage[_ ]limit|rate[_ ]?limit|too many requests|quota/i.test(said) ? "the model provider's usage limit was hit"
        : /key|auth|unauthori[sz]ed|\b401\b/i.test(said) ? "the model provider rejected its key"
          : /overloaded/i.test(said) ? "the model provider was overloaded"
            : "the model provider refused the work";
    return `${plain}, so no work was done`;
  }
  return "it couldn't be finished";
}

/** The work in George's terms: its first sentence, without the self-improvement preamble. */
export function plainOutcome(task: CrewTask): string {
  const text = task.outcome.replace(/^Self-improvement for Flyd:\s*/i, "");
  const first = text.split(/(?<=[.!?])\s/)[0].replace(/[.!?]$/, "");
  return first.length > 90 ? `${first.slice(0, 89)}…` : first;
}

/** The review, one line per point: what George weighs before /land. */
export function reviewLines(task: CrewTask): string[] {
  return (task.review ?? []).map((check) => `${check.met ? "✓" : "✗"} ${check.criterion}: ${check.note}`);
}

export function describeTask(task: CrewTask): string {
  const verification = task.verification?.length ? ` · checks ${task.verification.every((step) => step.ok) ? "pass" : "FAIL"}` : "";
  const review = task.review?.length ? ` · review ${task.review.filter((check) => check.met).length}/${task.review.length}` : "";
  const after = task.afterLandResults?.length
    ? ` · ${task.afterLandResults.map((result) => `${result.step} ${result.ok ? "done" : result.uncertain ? "UNCERTAIN" : "FAILED"}`).join(", ")}`
    : task.afterLand?.length ? ` · then ${task.afterLand.join(", ")} on /land` : "";
  return `[${task.id}] ${task.status}${task.landingStep ? ` (${task.landingStep})` : ""}${task.diffStat ? ` · ${task.diffStat}` : ""}${verification}${review}${after} — ${task.outcome.slice(0, 90)}${task.failure ? ` (${task.failure})` : ""}`;
}

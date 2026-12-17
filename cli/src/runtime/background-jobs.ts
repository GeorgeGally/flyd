import { shellEnv } from "../lib/shell-env.js";
import { formatLocalDateTime } from "./agenda.js";
import { execFileSync, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import {
  doneWhenStatus, evaluateDoneWhen, normalizeCriteria, parseVerdicts, shortfall, successClauses, unmetChecks, unresolvedItems,
  VERDICT_FORMAT, type AcceptanceCheck, type LeftoverProcess,
} from "./acceptance.js";
import { processIsAlive } from "./recovery.js";
import type { ToolCallOutcome } from "./tool-policy.js";

// Work Flyd takes on while the conversation carries on: generating, drafting,
// researching, building. Each job is an unattended agent turn with a long
// budget; its result comes back into the chat the moment it finishes (and to
// the inbox and a notification), in Flyd's own voice.
//
// A job starts from a contract: what done looks like, stated before any work.
// The builder never grades itself. A separate read-only turn checks the result
// against each done_when and looks for what would make it unacceptable; unmet
// criteria go back to the builder once, and whatever is still unmet is said
// plainly in the result. The job's own report is never what makes it a
// success: its status comes only from the done_when verdict in acceptance.ts,
// which also wants something concrete behind each point and counts anything
// the job started and left running as unfinished. Job state lives on disk, so
// a restart can't lose one.

export interface JobContract {
  task: string;
  doneWhen: string[];
  /** A file or folder the job must leave behind, checked on disk. */
  deliverable?: string;
  /** Started by an unattended run, not by George: it never opens an app he has closed. */
  background?: boolean;
  /** Started for a Chief of Staff objective: the objective reports the result, so the job never tells George itself. */
  objectiveId?: string;
  /** The Chief of Staff run's request id, so a restart can find the job it started instead of starting another. */
  requestId?: string;
  /** Only CoS's source-verified public meeting research path may set this. */
  publicMeeting?: { sourceKey: string; target: string; eventRevision: string;
    /** Source attempt and consent generation must match exactly at every write. */
    attempt?: number; attemptId?: string; consentEpoch?: string };
}

export type JobCheck = AcceptanceCheck;

/** ok: every done_when point met with evidence; blocked: an honest, evidenced blocker; short: anything else unmet. */
export type JobStatus = "queued" | "running" | "verifying" | "ok" | "short" | "blocked" | "failed" | "interrupted";

export interface JobRecord {
  id: string;
  contract: JobContract;
  prompt: string;
  status: JobStatus;
  /** The model that did the building turn, recorded as it is called. */
  model?: string;
  pid: number;
  startedAt: string;
  updatedAt: string;
  progress: string;
  lastError?: string;
  attempts: number;
  checks: JobCheck[];
  /** Each point not done and why, kept instead of a success. */
  unresolved?: string[];
  /** Every tool call the worker made: what ran, and what was refused in what words. */
  toolTrace?: ToolCallOutcome[];
  result?: string;
}

export type JobOutcomeStatus = "ok" | "short" | "blocked";

export interface JobResult { id: string; task: string; status: JobOutcomeStatus | "failed"; result: string }

export const jobEvents = new EventEmitter();
const running = new Map<string, string>();
const activeJobs = new Map<string, { job: JobRecord; dir?: string }>();

/** One repair round after the first check; more is paying to repeat a failure. */
export const MAX_JOB_ATTEMPTS = 2;

export function runningJobs(): string[] {
  return [...running.values()];
}

export function jobsDir(): string {
  // Not FLYD_JOBS_DIR: that names George's job-search workspace (jobs-workspace.ts).
  return process.env.FLYD_BACKGROUND_JOBS_DIR?.trim() || join(FLYD_DIR, "jobs");
}

function saveJob(job: JobRecord, dir = jobsDir()): void {
  const path = join(dir, `${job.id}.json`);
  // A job still running here after its words were erased keeps them in memory; every later save scrubs them first.
  // The sweep may run in another process (Core, the window, a terminal): its shell on disk stops this job too.
  if (!erasedJobs.has(job.id) && erasedOnDisk(path)) stopErasedJob(job.id);
  if (erasedJobs.has(job.id)) Object.assign(job, erasedJob(job));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(job, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

export function listJobs(dir = jobsDir()): JobRecord[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => {
      try { return [JSON.parse(readFileSync(join(dir, name), "utf8")) as JobRecord]; } catch { return []; }
    })
    .filter((job) => typeof job.startedAt === "string" && job.contract?.task !== undefined)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** Erase job-local meeting text after source expiry/revocation; keep an opaque marker so
 * a stale queued job cannot resume as an unrestricted personal-memory agent. */
export function retractPublicMeetingJobs(sourceKey: string, dir = jobsDir()): number {
  if (!/^[0-9a-f]{40}$/.test(sourceKey)) return 0;
  let changed = 0;
  for (const job of listJobs(dir)) {
    if (job.contract.publicMeeting?.sourceKey !== sourceKey) continue;
    job.contract = {
      ...job.contract, task: "[Source-erased meeting research]", doneWhen: [],
      publicMeeting: { sourceKey, target: "", eventRevision: "" },
    };
    job.prompt = "[Source-erased; no work or model call authorized]";
    job.status = "failed";
    job.progress = "Source erased";
    job.result = undefined; job.lastError = undefined;
    job.checks = []; job.unresolved = undefined; job.toolTrace = undefined;
    saveJob(job, dir);
    changed++;
  }
  return changed;
}

/** What an erased job's task and prompt read as. */
export const ERASED_JOB = "[Source erased]";
const erasedJobs = new Set<string>();

function erasedJob(job: JobRecord): JobRecord {
  const { objectiveId, requestId, background } = job.contract;
  const open = job.status === "queued" || job.status === "running" || job.status === "verifying";
  return {
    id: job.id, pid: job.pid, startedAt: job.startedAt, updatedAt: job.updatedAt, attempts: job.attempts,
    contract: { task: ERASED_JOB, doneWhen: [], ...(objectiveId ? { objectiveId } : {}), ...(requestId ? { requestId } : {}), ...(background ? { background } : {}) },
    prompt: ERASED_JOB, status: open ? "failed" : job.status, progress: "Source erased", checks: [],
  };
}

function erasedOnDisk(path: string): boolean {
  try { return (JSON.parse(readFileSync(path, "utf8")) as JobRecord).contract?.task === ERASED_JOB; } catch { return false; }
}

/** Marks a job erased: its later saves and its result carry no words, and the processes its commands started end. */
function stopErasedJob(id: string): void {
  erasedJobs.add(id);
  for (const group of jobGroups.get(id) ?? []) {
    try { process.kill(-group, "SIGTERM"); } catch { /* Already ended. */ }
  }
}

const sameJob = (left: JobRecord, right: JobRecord): boolean => JSON.stringify({ ...left, updatedAt: "" }) === JSON.stringify({ ...right, updatedAt: "" });

/**
 * Replaces every matching job with a shell holding none of its words. A job running in this process is stopped: the
 * processes its shell commands started are ended, and its own later saves and its result carry no words. A job
 * running in another process stops when it next reads or saves its record. A model turn already in flight still
 * finishes, but what it returns is dropped before it is checked or delivered. Meeting research is never matched here; it
 * has its own source erasure (retractPublicMeetingJobs).
 */
export function scrubErasedJobs(matches: (job: JobRecord) => boolean, dir = jobsDir()): { scrubbed: number; stopped: number } {
  let scrubbed = 0;
  let stopped = 0;
  for (const job of listJobs(dir)) {
    if (job.contract.publicMeeting || !matches(job)) continue;
    const active = activeJobs.get(job.id);
    if (active && !erasedJobs.has(job.id)) {
      stopErasedJob(job.id);
      Object.assign(active.job, erasedJob(active.job));
      stopped++;
    }
    const shell = erasedJob(job);
    if (sameJob(shell, job)) continue;
    saveJob({ ...shell, updatedAt: new Date().toISOString() }, dir);
    scrubbed++;
  }
  return { scrubbed, stopped };
}

export function checkpointBackgroundJobs(dir?: string): void {
  for (const { job, dir: jobDir } of activeJobs.values()) {
    if (dir && dir !== jobDir) continue;
    job.updatedAt = new Date().toISOString();
    try { saveJob(job, jobDir); } catch (error) {
      console.warn("[jobs] shutdown checkpoint failed:", error instanceof Error ? error.message : error);
    }
  }
}

/** Recent jobs in plain lines: what George (or Flyd) sees when asking how the work is going. */
export function describeJobs(jobs: JobRecord[] = listJobs(), limit = 8): string {
  if (!jobs.length) return "No background work yet.";
  return jobs.slice(0, limit).map((job) => {
    const judged = job.checks.filter((check) => !check.unchecked);
    const checks = judged.length ? ` · ${judged.filter((check) => check.met).length}/${judged.length} points met` : "";
    const short = job.checks.filter((check) => !check.met).map((check) => `\n    ✗ ${check.criterion}: ${check.note}`).join("");
    return `[${job.id}] ${job.status}${checks} (started ${formatLocalDateTime(new Date(job.startedAt))}) — ${job.contract.task.slice(0, 100)}${short}`;
  }).join("\n");
}

function contractLines(contract: JobContract): string[] {
  return [
    "Done when:",
    ...contract.doneWhen.map((criterion, index) => `${index + 1}. ${criterion}`),
    ...(contract.deliverable ? [`Leave the result at: ${contract.deliverable}`] : []),
  ];
}

export function jobMessage(contract: JobContract): string {
  return [
    `Background job you took on for George: ${contract.task}`,
    ...contractLines(contract),
    "Do it fully now, until every point above holds. Run what needs running (bash accepts timeout_seconds up to 1800 for long steps) and look at what came out.",
    "He isn't watching: anything that needs his approval, describe instead of doing.",
    "Report back in a few plain sentences: what you made, how good it is and why, and where to find it. Only claim what you actually saw.",
  ].join("\n");
}

export function repairMessage(contract: JobContract, report: string, unmet: JobCheck[]): string {
  return [
    `Background job you took on for George: ${contract.task}`,
    ...contractLines(contract),
    `Your last report:\n"""${report}"""`,
    "An independent check found these points not met:",
    ...unmet.map((check) => `- ${check.criterion}: ${check.note}`),
    "Fix what you can now. Then report back in a few plain sentences, as before. If a point can't be met, say so and why.",
  ].join("\n");
}

export function verifyMessage(contract: JobContract, report: string): string {
  // Only each point's success clause: "or, if blocked, …" is judged apart, never as a pass.
  return [
    "You are checking work someone else did for George. Your job is to find what would make it unacceptable, not to confirm it looks good.",
    `The job: ${contract.task}`,
    ...contractLines({ ...contract, doneWhen: successClauses(contract.doneWhen) }),
    `The worker's report (a claim, not proof):\n"""${report}"""`,
    "Check each point against what is actually on disk or observable with your tools. Don't trust the report; look.",
    "A MET needs what you saw: the file path, the command and its output, the link or the id. A MET with nothing concrete counts as unmet.",
    ...VERDICT_FORMAT,
  ].join("\n");
}

function expandHome(path: string): string {
  return path.startsWith("~") ? `${homedir()}${path.slice(1)}` : path;
}

/** Facts before judgment: a missing deliverable fails without asking a model. */
export function deterministicChecks(contract: JobContract, exists: (path: string) => boolean = existsSync): JobCheck[] {
  if (!contract.deliverable) return [];
  const met = exists(expandHome(contract.deliverable));
  return [{ criterion: `result is at ${contract.deliverable}`, met, note: met ? "it's there" : "nothing there" }];
}

export interface JobOutcome { status: JobOutcomeStatus; result: string; unresolved: string[] }

/** The call that never ran, named with the words its worker was given. */
function refusalsLine(refusals: ToolCallOutcome[]): string {
  const first = refusals[0];
  const rest = refusals.length > 1 ? ` (and ${refusals.length - 1} more refused ${refusals.length === 2 ? "call" : "calls"})` : "";
  const approval = refusals.some((call) => call.needsApproval) ? "It needs your approval." : "Nothing was done in its place.";
  return `A tool call the work needed never ran: ${first.tool} — ${first.reason ?? "refused"}${rest}. ${approval}`;
}

/** The terminal status is the done_when verdict's, never the report's own say-so. */
export function jobOutcome(report: string, checks: JobCheck[], toolTrace: ToolCallOutcome[] = []): JobOutcome {
  const body = report.trim() || "(no result)";
  const verdict = doneWhenStatus(checks);
  const unresolved = unresolvedItems(checks);
  // A refused call blocks the job whatever the verdict, unless the same call on the same target later ran.
  const refusals = toolTrace.filter((call, index) => call.status !== "executed"
    && !toolTrace.slice(index + 1).some((later) => later.status === "executed" && later.tool === call.tool && later.target !== undefined && later.target === call.target));
  if (verdict === "done" && !refusals.length) return { status: "ok", result: body, unresolved };
  if (verdict === "done") return { status: "blocked", unresolved, result: `${body}\n\nThe checker passed it, but ${refusalsLine(refusals)}` };
  const why = verdict === "blocked"
    ? `I checked it against what you wanted: it isn't done, it's blocked on: ${shortfall(checks)}.`
    : `I checked it against what you wanted and it's still short on: ${shortfall(checks)}.`;
  // A read that never happened is an honest blocker, not work left half done.
  if (refusals.length) return { status: "blocked", unresolved, result: `${body}\n\n${why} ${refusalsLine(refusals)}` };
  return { status: verdict === "blocked" ? "blocked" : "short", unresolved, result: `${body}\n\n${why}` };
}

// Processes a job's shell commands started, by process group: a backgrounded
// tunnel or server stays in its command's group after the command returns.
const jobGroups = new Map<string, Set<number>>();

export function registerJobProcessGroup(id: string, pgid: number): void {
  const groups = jobGroups.get(id) ?? new Set<number>();
  groups.add(pgid);
  jobGroups.set(id, groups);
}

function processTable(): Array<LeftoverProcess & { pgid: number }> {
  const out = execFileSync("ps", ["-A", "-o", "pid=,pgid=,command="], { encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] });
  return out.split("\n").flatMap((line) => {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    return match ? [{ pid: Number(match[1]), pgid: Number(match[2]), command: match[3].trim() }] : [];
  });
}

/** What the job started that is still running. Nothing registered: nothing to look for. */
export function jobLeftovers(id: string, table: () => Array<LeftoverProcess & { pgid: number }> = processTable): LeftoverProcess[] {
  const groups = jobGroups.get(id);
  if (!groups?.size) return [];
  try {
    return table()
      .filter((row) => groups.has(row.pgid) && row.pid !== process.pid)
      .map(({ pid, command }) => ({ pid, command }));
  } catch (error) {
    console.warn("[jobs] couldn't list processes:", error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * A job's shell command, in a process group of its own registered to the job,
 * so anything it leaves running can be found when the job ends. Mirrors
 * execFile's result and "Command failed" error; a timeout ends the whole group.
 */
export function runJobShell(id: string, command: string, options: { cwd: string; timeoutMs: number; maxBuffer: number }): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("/bin/bash", ["-c", command], { cwd: options.cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: shellEnv() });
    if (child.pid) registerJobProcessGroup(id, child.pid);
    let stdout = "";
    let stderr = "";
    let failure: string | null = null;
    const stop = (why: string) => {
      failure ??= why;
      try { if (child.pid) process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    };
    const timer = setTimeout(() => stop("timed out"), options.timeoutMs);
    const collect = (append: (text: string) => void) => (chunk: Buffer) => {
      append(chunk.toString("utf8"));
      if (stdout.length + stderr.length > options.maxBuffer) stop("output over the buffer limit");
    };
    child.stdout.on("data", collect((text) => { stdout += text; }));
    child.stderr.on("data", collect((text) => { stderr += text; }));
    child.on("error", (error) => { clearTimeout(timer); reject(Object.assign(error, { stdout, stderr })); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0 && !failure) { resolve({ stdout, stderr }); return; }
      const reason = failure ?? (signal ? `killed by ${signal}` : `exit code ${code}`);
      reject(Object.assign(new Error(`Command failed: /bin/bash -c ${command} (${reason})`), { stdout, stderr }));
    });
  });
}

export interface JobDependencies {
  run(message: string, id: string, background?: boolean, onToolOutcome?: (outcome: ToolCallOutcome) => void): Promise<string>;
  /** The independent check; returns the checker's raw reply. Omitted, only deterministic checks run. */
  verify?(message: string, id: string, background?: boolean): Promise<string>;
  deliver?(result: JobResult): Promise<void>;
  exists?(path: string): boolean;
  /** What the job started that is still running; defaults to its registered process groups. */
  leftovers?(id: string): LeftoverProcess[];
  dir?: string;
}

/** `repairable` is false when the check itself broke: another build round can't fix that. */
async function checkJob(contract: JobContract, report: string, id: string, deps: JobDependencies): Promise<{ checks: JobCheck[]; repairable: boolean }> {
  const facts = deterministicChecks(contract, deps.exists);
  const leftovers = (deps.leftovers ?? jobLeftovers)(id);
  const judge = (verdicts?: JobCheck[]) => [...facts, ...evaluateDoneWhen({ criteria: contract.doneWhen, report, verdicts, leftovers })];
  if (facts.some((check) => !check.met) || !deps.verify) return { checks: judge(), repairable: true };
  try {
    const verdicts = parseVerdicts(successClauses(contract.doneWhen), await deps.verify(verifyMessage(contract, report), id, contract.background));
    return { checks: judge(verdicts), repairable: true };
  } catch (error) {
    console.warn("[jobs] independent check failed:", error instanceof Error ? error.message : error);
    const unchecked = contract.doneWhen.map((criterion) => ({ criterion, met: false, note: "I couldn't check this one", unchecked: true }));
    return { checks: judge(unchecked), repairable: false };
  }
}

/** Hard separation: public meeting research never enters Flyd's personal conversation compiler, memory, tools or repo context. */
async function sourceOnlyPublicMeetingResearch(job: JobRecord): Promise<string> {
  const scoped = job.contract.publicMeeting;
  if (!scoped) throw new Error("Not a public meeting research job");
  const [
    { readMeetingPrep, meetingAttemptIsCurrent },
    { GOOGLE_MEETING_PREP_CONTRACT, GOOGLE_MEETING_RESEARCH_CONTRACT, SourceContractRegistry },
    { publicDiscourseResearch, formatDiscoursePacket, validPublicResearchTarget },
  ] = await Promise.all([
    import("./meeting-prep.js"),
    import("../intelligence/sensors/source-contracts.js"),
    import("./public-discourse.js"),
  ]);
  const grants = new SourceContractRegistry();
  if (grants.status(GOOGLE_MEETING_PREP_CONTRACT.sourceId) !== "enabled" ||
      grants.status(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId) !== "enabled") {
    throw new Error("Meeting research consent revoked or missing; no remote call made");
  }
  if (!/^[a-f0-9]{40}$/.test(scoped.sourceKey) || !validPublicResearchTarget(scoped.target)) {
    throw new Error("Source-owned meeting research identity is invalid");
  }
  const attempt = readMeetingPrep(scoped.sourceKey);
  if (!attempt || !meetingAttemptIsCurrent(scoped) || attempt.status !== "preparing" ||
      attempt.target !== scoped.target || attempt.eventRevision !== scoped.eventRevision) {
    throw new Error("Meeting attempt is stale, cancelled, or its public target changed");
  }
  const evidence = await publicDiscourseResearch(scoped.target);
  // A grant can be revoked while an outside provider is responding. A second
  // gate prevents that late response from being stored as an authorized result.
  const afterConsent = new SourceContractRegistry();
  const current = readMeetingPrep(scoped.sourceKey);
  if (afterConsent.status(GOOGLE_MEETING_PREP_CONTRACT.sourceId) !== "enabled" ||
      afterConsent.status(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId) !== "enabled" ||
      !current || current.status !== "preparing" ||
      current.target !== scoped.target || current.eventRevision !== scoped.eventRevision ||
      !meetingAttemptIsCurrent(scoped)) {
    throw new Error("Meeting source or research permission was withdrawn during the request; evidence discarded");
  }
  if (!evidence.sources.length) throw new Error(
    "No independently date-verified public discussion was retrieved. " + evidence.gaps.join("; ").slice(0, 480)
  );
  return formatDiscoursePacket(evidence);
}

/** A bounded independent check sees only the public name and retrieved packet, not private Flyd context. */
async function verifyPublicMeetingEvidence(prompt: string): Promise<string> {
  const [{ quickQuery }, { checkerModelChain, quickModelChain }] = await Promise.all([
    import("../lib/llm.js"), import("../lib/config.js"),
  ]);
  return quickQuery(prompt, { json: true, chain: checkerModelChain([quickModelChain()[0]], quickModelChain),
    source: "runtime/public-meeting-check" });
}

function executionDependencies(job: JobRecord, deps: JobDependencies): JobDependencies {
  return job.contract.publicMeeting ? {
    ...deps, run: () => sourceOnlyPublicMeetingResearch(job),
    verify: prompt => verifyPublicMeetingEvidence(prompt),
  } : deps;
}

async function runJob(job: JobRecord, deps: JobDependencies): Promise<JobOutcome> {
  deps = executionDependencies(job, deps);
  // Ordinary jobs must start synchronously, before the first await: callers
  // rely on immediate registration and a deterministic first run turn.
  // Only source-owned Google research needs an extra asynchronous grant check.
  const guardPublic = async () => {
    if (!job.contract.publicMeeting) return;
    const { meetingAttemptIsCurrent } = await import("./meeting-prep.js");
    if (!meetingAttemptIsCurrent(job.contract.publicMeeting)) {
      throw new Error("Public meeting attempt/consent generation changed; evidence discarded");
    }
  };
  const save = (update: Partial<JobRecord>) => {
    Object.assign(job, update, { updatedAt: new Date().toISOString() });
    saveJob(job, deps.dir);
  };
  if (job.contract.publicMeeting) await guardPublic();
  save({ status: "running", pid: process.pid, progress: job.progress || "Building deliverable" });
  // Checked after every model turn and check: an erased job's report must not reach the checker or a repair turn.
  const halt = () => {
    if (!erasedJobs.has(job.id) && erasedOnDisk(join(deps.dir ?? jobsDir(), `${job.id}.json`))) stopErasedJob(job.id);
    if (erasedJobs.has(job.id)) throw new Error("source erased");
  };
  const toolTrace: ToolCallOutcome[] = [...(job.toolTrace ?? [])];
  const onToolOutcome = (outcome: ToolCallOutcome) => { toolTrace.push(outcome); };
  let report = await deps.run(job.prompt || jobMessage(job.contract), job.id, job.contract.background, onToolOutcome);
  save({ toolTrace });
  for (;;) {
    halt();
    // Nothing came back: that is a failed job, not a finished one to check.
    if (!report.trim()) throw new Error("the work came back empty");
    if (job.contract.publicMeeting) await guardPublic();
    save({ status: "verifying", progress: "Checking the result", attempts: job.attempts + 1 });
    const { checks, repairable } = await checkJob(job.contract, report, job.id, deps);
    if (job.contract.publicMeeting) await guardPublic();
    save({ checks, progress: "Result checked" });
    halt();
    const unmet = unmetChecks(checks);
    if (!unmet.length || !repairable || job.contract.publicMeeting || job.attempts >= MAX_JOB_ATTEMPTS) return jobOutcome(report, checks, toolTrace);
    const prompt = repairMessage(job.contract, report, unmet);
    if (job.contract.publicMeeting) await guardPublic();
    save({ status: "running", progress: "Repairing unmet requirements", prompt });
    report = await deps.run(prompt, job.id, job.contract.background, onToolOutcome);
    save({ toolTrace });
  }
}

export function normalizeContract(input: { task?: unknown; done_when?: unknown; deliverable?: unknown }): JobContract | string {
  const task = String(input.task ?? "").replace(/\s+/g, " ").trim();
  if (!task) return "background_task needs a task";
  const doneWhen = normalizeCriteria(input.done_when);
  if (!doneWhen.length) return "background_task needs done_when: the checkable points that mean the job is done";
  const deliverable = String(input.deliverable ?? "").trim();
  // Checked on disk later, from whatever directory Core runs in: only an unambiguous path works.
  if (deliverable && !deliverable.startsWith("/") && !deliverable.startsWith("~/")) {
    return "background_task deliverable must be an absolute or ~/ path";
  }
  return { task, doneWhen, ...(deliverable ? { deliverable } : {}) };
}

/** Start a job and return at once; the result arrives on jobEvents("done"). */
export const MAX_RUNNING_JOBS = 3;

export function startBackgroundJob(contract: JobContract, deps: JobDependencies): string {
  // A job can start jobs; the cap keeps that from running away.
  if (running.size >= MAX_RUNNING_JOBS) throw new Error(`already running ${running.size} background jobs; finish or wait for one first`);
  const id = randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  const job: JobRecord = { id, contract, prompt: jobMessage(contract), status: "running", pid: process.pid, startedAt: now, updatedAt: now, progress: "Building deliverable", attempts: 0, checks: [] };
  saveJob(job, deps.dir);
  running.set(id, contract.task);
  activeJobs.set(id, { job, dir: deps.dir });
  void executeJob(job, deps);
  return id;
}

async function executeJob(job: JobRecord, deps: JobDependencies): Promise<void> {
  let lastError: string | undefined;
  const outcome = await runJob(job, deps).catch((error: unknown): JobOutcome | { status: "failed"; result: string; unresolved?: string[] } => {
    lastError = error instanceof Error ? error.message : String(error);
    return { status: "failed", result: `Couldn't finish: ${lastError}` };
  });
  running.delete(job.id);
  activeJobs.delete(job.id);
  jobGroups.delete(job.id);
  // An in-flight public lookup can settle after its source was erased. Re-read
  // the canonical source before writing a terminal job receipt to disk.
  if (job.contract.publicMeeting) {
    const { readMeetingPrep, meetingAttemptIsCurrent } = await import("./meeting-prep.js");
    const original = readMeetingPrep(job.contract.publicMeeting.sourceKey);
    if (!original || original.status !== "preparing" ||
        original.target !== job.contract.publicMeeting.target ||
        original.eventRevision !== job.contract.publicMeeting.eventRevision ||
        !meetingAttemptIsCurrent(job.contract.publicMeeting)) {
      Object.assign(job, {
        contract: { ...job.contract, task: "[Source-erased meeting research]", doneWhen: [],
          publicMeeting: { sourceKey: job.contract.publicMeeting.sourceKey, target: "", eventRevision: "" } },
        prompt: "[Source-erased; no work or model call authorized]",
      });
      Object.assign(outcome, { status: "failed", result: "Meeting source erased or superseded; no research content retained" });
    }
  }
  Object.assign(job, {
    status: outcome.status,
    result: outcome.result,
    progress: outcome.status === "failed" ? "Failed" : "Completed",
    updatedAt: new Date().toISOString(),
    ...(lastError ? { lastError } : {}),
  }, outcome.unresolved ? { unresolved: outcome.unresolved } : {});
  try { saveJob(job, deps.dir); } catch { /* the result still reaches George */ }
  const erased = erasedJobs.delete(job.id);
  const done: JobResult = { id: job.id, task: job.contract.task, status: outcome.status, result: erased ? "" : outcome.result };
  if (!job.contract.objectiveId && !erased) await deps.deliver?.(done).catch(() => undefined);
  jobEvents.emit("done", done);
}

export function resumeBackgroundJobs(deps: Partial<JobDependencies> & { isAlive?: (pid: number) => boolean } = {}): string[] {
  const isAlive = deps.isAlive ?? processIsAlive;
  const runtimeDeps: JobDependencies = {
    ...deps,
    run: deps.run ?? runJobTurn,
    verify: deps.verify ?? verifyJobTurn,
    deliver: deps.deliver ?? deliverJob,
  };
  const resumed: string[] = [];
  for (const job of listJobs(deps.dir)) {
    if (job.status !== "running" && job.status !== "verifying" && job.status !== "queued") continue;
    if (isAlive(job.pid)) continue;
    Object.assign(job, {
      prompt: job.prompt || jobMessage(job.contract),
      progress: job.progress || (job.status === "verifying" ? "Checking the result" : "Building deliverable"),
      status: "queued" as const,
      updatedAt: new Date().toISOString(),
    });
    saveJob(job, deps.dir);
    console.info(`[jobs] requeued ${job.id} after restart at ${job.progress}`);
    running.set(job.id, job.contract.task);
    activeJobs.set(job.id, { job, dir: runtimeDeps.dir });
    resumed.push(job.id);
    void executeJob(job, runtimeDeps);
  }
  return resumed;
}

process.on("beforeExit", () => checkpointBackgroundJobs());

/** Records on a running job the model now being called for it. */
function recordJobModel(id: string, model: string): void {
  const active = activeJobs.get(id);
  if (!active || active.job.model === model) return;
  active.job.model = model;
  try { saveJob(active.job, active.dir); } catch { /* Bookkeeping never stops the work. */ }
}

async function unattendedTurn(message: string, sessionId: string, readOnly: boolean, background = false, models?: () => string[], onToolOutcome?: (outcome: ToolCallOutcome) => void, onModel?: (model: string) => void): Promise<string> {
  const [{ respondToConversation }, { retrieveAgentMemory, loadAgentSituation }, { refreshRepoRegistry }] = await Promise.all([
    import("./conversation-responder.js"), import("../commands/code.js"), import("./repo-registry.js"),
  ]);
  const situation = await loadAgentSituation().catch(() => null);
  const crossRepo = await refreshRepoRegistry(situation?.projectRoot).catch(() => []);
  const memory = await retrieveAgentMemory(message).catch(() => ({ verdict: "insufficient" as const, matches: [] }));
  return respondToConversation(
    { sessionId, turnNumber: 1, message, history: [], memory, situation, crossRepo, background, onToken: () => {}, ...(onToolOutcome ? { onToolOutcome } : {}) },
    // The checker must not act, and its verdict lines must reach us unrewritten.
    { ...(readOnly ? { readOnly: true, rewrite: async () => "", ...(models ? { models } : {}) } : {}), ...(onModel ? { onModel } : {}) },
  );
}

/** The real builder: an unattended Flyd turn with the job budget. */
export async function runJobTurn(message: string, id: string, background = false, onToolOutcome?: (outcome: ToolCallOutcome) => void): Promise<string> {
  return unattendedTurn(message, `job-${id}`, false, background, undefined, onToolOutcome, (model) => recordJobModel(id, model));
}

/**
 * The real checker: a separate, read-only turn that never saw the builder's reasoning, on another model family
 * than chat's (which built it) when one is configured; chat's own models otherwise.
 */
export async function verifyJobTurn(message: string, id: string, background = false): Promise<string> {
  const { chatModelChain, checkerModelChain } = await import("../lib/config.js");
  const models = () => checkerModelChain([chatModelChain()[0]], chatModelChain);
  return unattendedTurn(message, `job-${id}-check`, true, background, models);
}

/** Inbox + notification, so a result is never lost if the chat has closed. */
export async function deliverJob(result: JobResult): Promise<void> {
  const agenda = await import("./agenda.js");
  agenda.recordInbox({ itemId: `job-${result.id}`, task: result.task, status: result.status, result: result.result });
  if (result.status === "failed") {
    await agenda.notifyMac("Flyd", `${result.task.slice(0, 60)} is blocked: I couldn't finish it. Tell me whether to start it again or drop it.`, "blocker", result.task);
    return;
  }
  await agenda.notifyMac("Flyd", `${result.task.slice(0, 60)}: ${result.result.slice(0, 180)}`, result.status === "blocked" ? "blocker" : "deliverable", result.task);
}

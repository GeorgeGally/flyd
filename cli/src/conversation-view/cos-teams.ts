import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { listObjectives } from "../command/cos/objectives.js";
import { outcomeOf } from "../command/cos/outcome.js";
import { sinks } from "../command/cos/plan.js";
import type { Objective, PlannedRun } from "../command/cos/types.js";
import { repliedStillWorking } from "../command/result.js";
import { listDomainRuns } from "../command/store.js";
import type { DomainId, DomainRun } from "../command/types.js";
import { FLYD_DIR } from "../lib/config.js";
import { authorizedNow } from "./cos-jobs.js";
import { collapsed, readCosReply, type TalkText } from "./cos-talk.js";

// How the teams talk to the Chief of Staff, read back from records that already exist: what each objective's plan sent a
// team (its brief), the notes the staff were sent while it ran, and what the team said back (the run's reply, a background
// job's result). Read-only: nothing is written, nothing new is stored. The Chief of Staff is always the same side of the
// thread as in the Chief of Staff tab; the team is the other.

export interface TeamTurn {
  who: "flyd" | "team" | "cos";
  at: string;
  words: TalkText;
  /** The piece of work it belongs to (its run or job), so the thread knows when the topic changes. */
  work: string;
  project?: string;
  /** Flyd gave the team this work itself: the Chief of Staff was never part of it. */
  direct?: boolean;
  status?: "waiting" | "working" | "review" | "blocked" | "done" | "unchecked" | "failed" | "stopped" | "unknown";
}
export interface TeamTalk {
  team: DomainId;
  /** The team as George knows it: FirstMate, Design Mate, Librarian, Life. */
  name: string;
  turns: TeamTurn[];
}

export const TEAM_NAMES: Record<DomainId, string> = { coding: "FirstMate", creative: "Design Mate", knowledge: "Librarian", life: "Life" };
const TEAM_ORDER: DomainId[] = ["coding", "creative", "knowledge", "life"];
const WINDOW_DAYS = 30;
/** The newest pieces of work shown per team. */
export const MAX_WORK_PER_TEAM = 25;

interface JobRecord { id: string; contract?: { task?: string }; startedAt?: string; updatedAt?: string; result?: string; status?: string }

function readJob(id: string, jobsDir: string): JobRecord | null {
  if (!/^[\w.-]+$/.test(id)) return null;
  try { return JSON.parse(readFileSync(join(jobsDir, `${id}.json`), "utf8")) as JobRecord; } catch { return null; }
}

function projectName(run: DomainRun | null, objective: Objective | undefined, planned?: PlannedRun): string | undefined {
  const named = planned?.project?.name ?? run?.request.project?.name ?? objective?.brief?.project?.name ?? objective?.project?.name;
  if (named?.trim()) return named.trim();
  const root = planned?.project?.root ?? run?.request.project?.root ?? objective?.project?.root;
  return root ? basename(root.replace(/\/+$/, "")) || undefined : undefined;
}

/** A note to a team without the boilerplate Flyd's notes carry. */
function sayable(body: string): string {
  return body.split(/\n{2,}/)
    .filter((part) => !/^(?:This is Flyd's own note\b|Flyd has had no word\b|Reply to this note\b|Original outcome:|This work stopped or its state is unclear\b)/.test(part.trim()))
    .join("\n\n").trim();
}

/** What the team said back for a run: its reply, else why it did not finish. */
function teamWords(run: DomainRun): string {
  const reply = run.result?.brief ? readCosReply(run.result.brief).words : "";
  if (reply) return reply;
  if (run.status === "failed" && run.failure) return `Didn't work out: ${run.failure}`;
  return "";
}

function waitsOnHim(objective: Objective, planned: PlannedRun): boolean {
  const wait = objective.status === "needs_george" ? objective.waitingOn : undefined;
  if (wait?.kind === "accept") return sinks(objective).some((run) => run.key === planned.key);
  if (wait?.kind === "unconfirmed") return planned.state === "unknown";
  return !!wait?.runId && wait.runId === planned.ref;
}

/** Where one run or job stands. Only a current plan entry of a verified objective is done. */
function statusOf(status: string | undefined, objective?: Objective, planned?: PlannedRun, stillWorking = false): TeamTurn["status"] {
  if (objective?.status === "cancelled" || planned?.state === "dropped" || planned?.state === "cancelled" || status === "cancelled" || status === "interrupted") return "stopped";
  if (status === "failed" || planned?.state === "failed") return "failed";
  if (objective?.status === "done") {
    if (planned?.validFor !== (objective.briefRevision ?? 0)) return "unchecked";
    const outcome = outcomeOf(objective);
    return outcome === "verified" ? "done" : outcome === "short" ? "failed" : "unchecked";
  }
  if (status === "needs_decision" || status === "blocked" || (objective && planned && waitsOnHim(objective, planned))) return "blocked";
  if (stillWorking) return "working";
  if (status === "completed" || status === "ok" || status === "short") return planned ? "review" : "unchecked";
  if (status === "queued") return "waiting";
  if (status === "accepted" || status === "working" || status === "incomplete" || status === "running" || status === "verifying") return "working";
  return "unknown";
}

export class CosTeamsReader {
  constructor(private readonly options: { commandDir?: string; jobsDir?: string; now?: () => number }) {}

  teams(): TeamTalk[] {
    const now = (this.options.now ?? Date.now)();
    const jobsDir = this.options.jobsDir ?? join(FLYD_DIR, "jobs");
    const recent = (iso: string | undefined): boolean => { const at = Date.parse(iso ?? ""); return Number.isFinite(at) && now - at < WINDOW_DAYS * 86_400_000; };
    const shown = authorizedNow(listDomainRuns(this.options.commandDir), listObjectives(this.options.commandDir));
    const runs = new Map(shown.runs.map((run) => [run.id, run]));
    const work = new Map<DomainId, Map<string, TeamTurn[]>>();
    const asks = new Map<string, Objective>();
    const add = (team: DomainId, key: string, turn: Omit<TeamTurn, "work" | "words"> & { text: string }): void => {
      const words = collapsed(turn.text);
      if (!words.text) return;
      const byWork = work.get(team) ?? new Map<string, TeamTurn[]>();
      byWork.set(key, [...(byWork.get(key) ?? []), {
        who: turn.who, at: turn.at, words, work: key,
        ...(turn.project ? { project: turn.project } : {}),
        ...(turn.status ? { status: turn.status } : {}),
        ...(turn.direct ? { direct: true } : {}),
      }]);
      work.set(team, byWork);
    };
    const fromRun = (team: DomainId, run: DomainRun, project: string | undefined, brief: string | undefined, objective?: Objective, planned?: PlannedRun): void => {
      const status = statusOf(run.status, objective, planned, repliedStillWorking(run.result));
      if (objective) asks.set(run.id, objective);
      const direct = !objective;
      add(team, run.id, { who: "cos", at: run.request.createdAt || objective?.createdAt || run.createdAt, text: brief || run.request.intendedOutcome, status, direct, ...(project ? { project } : {}) });
      for (const message of run.messages ?? []) {
        // Status chases and cancel notes are bookkeeping; a correction, decision or comment is what was said.
        const text = message.kind === "question" || message.kind === "cancel" ? "" : sayable(message.body);
        if (text) add(team, run.id, { who: "cos", at: message.at, text, status, direct, ...(project ? { project } : {}) });
      }
      const said = teamWords(run);
      if (said) add(team, run.id, { who: "team", at: run.updatedAt, text: said, status, direct, ...(project ? { project } : {}) });
    };

    const covered = new Set<string>();
    for (const objective of shown.objectives) {
      if (!recent(objective.createdAt)) continue;
      for (const planned of objective.plan ?? []) {
        const project = projectName(null, objective, planned);
        if (planned.ref?.startsWith("job:")) {
          const job = readJob(planned.ref.slice(4), jobsDir);
          if (!job) continue;
          const status = statusOf(job.status, objective, planned);
          asks.set(planned.ref, objective);
          add(planned.team, planned.ref, { who: "cos", at: job.startedAt ?? objective.createdAt, text: planned.sent ?? planned.outcome, status, ...(project ? { project } : {}) });
          if (job.result?.trim()) add(planned.team, planned.ref, { who: "team", at: job.updatedAt ?? job.startedAt ?? objective.createdAt, text: job.result, status, ...(project ? { project } : {}) });
        } else if (planned.ref && !planned.ref.startsWith("crew:")) {
          const run = runs.get(planned.ref);
          if (!run) continue;
          covered.add(run.id);
          fromRun(planned.team, run, projectName(run, objective, planned), planned.sent ?? planned.outcome, objective, planned);
        }
      }
      for (const id of objective.runs) {
        const run = runs.get(id);
        if (run && !covered.has(run.id)) { covered.add(run.id); fromRun(run.request.domain, run, projectName(run, objective), undefined, objective); }
      }
    }
    // Work a team was given before the Chief of Staff existed, or without it, still has its brief and its reply. Bookkeeping notes (Flyd's own, self-improvement, system) are not talk.
    for (const run of runs.values()) {
      if (covered.has(run.id) || run.request.objectiveId || !recent(run.createdAt)) continue;
      if (run.request.domain === "coding" || (run.request.source && run.request.source !== "chat" && run.request.source !== "view")) continue;
      fromRun(run.request.domain, run, projectName(run, undefined), undefined);
    }

    const teams: TeamTalk[] = [];
    for (const team of TEAM_ORDER) {
      const byWork = work.get(team);
      if (!byWork) continue;
      const newest = [...byWork.entries()]
        .map(([key, turns]) => ({ key, turns, last: Math.max(...turns.map((turn) => Date.parse(turn.at) || 0)) }))
        .sort((a, b) => b.last - a.last)
        .slice(0, MAX_WORK_PER_TEAM);
      const asked = new Set<string>();
      for (const { key, turns } of [...newest].reverse()) {
        const objective = asks.get(key);
        if (!objective || asked.has(objective.id)) continue;
        const words = collapsed(objective.words);
        if (!words.text) continue;
        asked.add(objective.id);
        const { project, status } = turns[0]!;
        turns.unshift({ who: "flyd", at: objective.createdAt, words, work: key, ...(project ? { project } : {}), ...(status ? { status } : {}) });
      }
      // Run and job ids mean nothing to George: the page only needs to tell one piece of work from another.
      const turns = newest.flatMap((entry, n) => entry.turns.map((turn) => ({ ...turn, work: String(n) }))).sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
      if (turns.length) teams.push({ team, name: TEAM_NAMES[team], turns });
    }
    return teams;
  }
}

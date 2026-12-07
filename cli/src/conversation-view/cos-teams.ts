import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { listObjectives } from "../command/cos/objectives.js";
import type { Objective, PlannedRun } from "../command/cos/types.js";
import { listDomainRuns } from "../command/store.js";
import type { DomainId, DomainRun } from "../command/types.js";
import { FLYD_DIR } from "../lib/config.js";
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
  status?: "waiting" | "working" | "review" | "blocked" | "done" | "failed" | "stopped" | "unknown";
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

function statusOf(run: DomainRun, objective?: Objective): TeamTurn["status"] {
  if (objective?.status === "cancelled" || run.status === "cancelled") return "stopped";
  if (objective?.status === "needs_george" || run.status === "needs_decision") return "blocked";
  if (run.status === "failed" || (objective?.status === "done" && objective.finalOutcome?.state === "short")) return "failed";
  if (objective?.status === "done" && objective.finalOutcome?.state === "verified") return "done";
  const reported = readCosReply(run.result?.raw?.at(-1) ?? run.result?.detailedReport ?? "").status?.toLowerCase().replace(/[\s-]+/g, "_");
  if (reported === "still_working" || reported === "working") return "working";
  if (run.status === "completed") return "review";
  if (run.status === "queued") return "waiting";
  if (run.status === "accepted" || run.status === "working" || run.status === "incomplete") return "working";
  return "unknown";
}

function plannedStatus(run: PlannedRun): TeamTurn["status"] {
  if (run.state === "queued" || run.state === "dispatching") return "waiting";
  if (run.state === "completed") return "review";
  if (run.state === "failed") return "failed";
  if (run.state === "dropped" || run.state === "cancelled") return "stopped";
  return "unknown";
}

function jobStatus(status: string | undefined): TeamTurn["status"] {
  if (status === "ok" || status === "done") return "done";
  if (status === "short" || status === "blocked") return "blocked";
  if (status === "failed") return "failed";
  if (status === "cancelled") return "stopped";
  if (status === "running" || status === "verifying") return "working";
  if (status === "queued") return "waiting";
  return "unknown";
}

export class CosTeamsReader {
  constructor(private readonly options: { commandDir?: string; jobsDir?: string; now?: () => number }) {}

  teams(): TeamTalk[] {
    const now = (this.options.now ?? Date.now)();
    const jobsDir = this.options.jobsDir ?? join(FLYD_DIR, "jobs");
    const recent = (iso: string | undefined): boolean => { const at = Date.parse(iso ?? ""); return Number.isFinite(at) && now - at < WINDOW_DAYS * 86_400_000; };
    const runs = new Map(listDomainRuns(this.options.commandDir).map((run) => [run.id, run]));
    const work = new Map<DomainId, Map<string, TeamTurn[]>>();
    const add = (team: DomainId, key: string, turn: Omit<TeamTurn, "work" | "words"> & { text: string }): void => {
      const words = collapsed(turn.text);
      if (!words.text) return;
      const byWork = work.get(team) ?? new Map<string, TeamTurn[]>();
      byWork.set(key, [...(byWork.get(key) ?? []), {
        who: turn.who, at: turn.at, words, work: key,
        ...(turn.project ? { project: turn.project } : {}),
        ...(turn.status ? { status: turn.status } : {}),
      }]);
      work.set(team, byWork);
    };
    const fromRun = (team: DomainId, run: DomainRun, project: string | undefined, brief: string | undefined, objective?: Objective): void => {
      const status = statusOf(run, objective);
      if (objective) add(team, run.id, { who: "flyd", at: objective.createdAt, text: objective.words, status });
      add(team, run.id, { who: "cos", at: run.request.createdAt || objective?.createdAt || run.createdAt, text: brief || run.request.intendedOutcome, status, ...(project ? { project } : {}) });
      for (const message of run.messages ?? []) {
        // Status chases and cancel notes are bookkeeping; a correction, decision or comment is what was said.
        const text = message.kind === "question" || message.kind === "cancel" ? "" : sayable(message.body);
        if (text) add(team, run.id, { who: "cos", at: message.at, text, status, ...(project ? { project } : {}) });
      }
      const said = teamWords(run);
      if (said) add(team, run.id, { who: "team", at: run.updatedAt, text: said, status, ...(project ? { project } : {}) });
    };

    const covered = new Set<string>();
    for (const objective of listObjectives(this.options.commandDir)) {
      if (!recent(objective.createdAt)) continue;
      for (const planned of objective.plan ?? []) {
        const project = projectName(null, objective, planned);
        if (planned.ref?.startsWith("job:")) {
          const job = readJob(planned.ref.slice(4), jobsDir);
          const key = planned.ref;
          const status = job ? jobStatus(job.status) : plannedStatus(planned);
          add(planned.team, key, { who: "flyd", at: objective.createdAt, text: objective.words, status });
          add(planned.team, key, { who: "cos", at: job?.startedAt ?? objective.createdAt, text: planned.sent ?? planned.outcome, status, ...(project ? { project } : {}) });
          if (job?.result?.trim()) add(planned.team, key, { who: "team", at: job.updatedAt ?? job.startedAt ?? objective.createdAt, text: job.result, status: jobStatus(job.status), ...(project ? { project } : {}) });
        } else if (planned.ref && !planned.ref.startsWith("crew:")) {
          const run = runs.get(planned.ref);
          if (run) covered.add(run.id);
          if (run) fromRun(planned.team, run, projectName(run, objective, planned), planned.sent ?? planned.outcome, objective);
          else {
            const status = plannedStatus(planned);
            add(planned.team, planned.ref, { who: "flyd", at: objective.createdAt, text: objective.words, status });
            add(planned.team, planned.ref, { who: "cos", at: objective.updatedAt, text: planned.sent ?? planned.outcome, status });
          }
        } else if (!planned.ref) {
          const key = `${objective.id}:${planned.key}`;
          const status = plannedStatus(planned);
          add(planned.team, key, { who: "flyd", at: objective.createdAt, text: objective.words, status });
          add(planned.team, key, { who: "cos", at: objective.updatedAt, text: planned.sent ?? planned.outcome, status });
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
      // Run and job ids mean nothing to George: the page only needs to tell one piece of work from another.
      const turns = newest.flatMap((entry, n) => entry.turns.map((turn) => ({ ...turn, work: String(n) }))).sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
      if (turns.length) teams.push({ team, name: TEAM_NAMES[team], turns });
    }
    return teams;
  }
}

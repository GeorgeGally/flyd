import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstmateTasksOfRun, type TaskRecord } from "../command/run-closure.js";
import { listDomainRuns, mutateDomainRun } from "../command/store.js";
import type { DomainRun, RunModel } from "../command/types.js";
import { firstmateHome } from "../lib/firstmate-home.js";
import { parseBacklog } from "./artefact.js";
import { readMeta } from "./stale-calls.js";

// Which model ran a FirstMate run, read from the metadata of the tasks it is for. FirstMate removes that file when
// it cleans a task up, so the window keeps what it has read on the run itself.

/** Older runs have no task left to read and are not on the Switchboard. */
const RECENT_MS = 14 * 24 * 60 * 60_000;

const recent = (run: DomainRun, now: number) => run.transport.kind === "firstmate" && Date.parse(run.updatedAt) >= now - RECENT_MS;

const ran = ({ harness, model }: RunModel) => `${harness ?? ""} ${model ?? ""}`;

const withKept = (run: DomainRun, fresh: RunModel[]): RunModel[] =>
  [...new Map([...(run.models ?? []), ...fresh].map((entry) => [ran(entry), entry])).values()];

/** What the metadata of a run's tasks records: the model (never "default", which names no model) and an OpenCode harness. */
export function taskModels(run: DomainRun, entries: ReadonlyMap<string, TaskRecord>, home: string): RunModel[] {
  const found = new Map<string, RunModel>();
  for (const task of firstmateTasksOfRun(run, entries)) {
    const { model, harness } = readMeta(home, task);
    const named = model && model !== "default" ? model : undefined;
    if (!named && harness !== "opencode") continue;
    const entry = { ...(named ? { model: named } : {}), ...(harness ? { harness } : {}) };
    found.set(ran(entry), entry);
  }
  return [...found.values()];
}

/** Keeps each recent run's recorded models on the run; a task already cleaned up leaves what was kept alone. */
export function rememberRunModels(entries: ReadonlyMap<string, TaskRecord>, options: { home?: string; dir?: string; now?: number } = {}): void {
  const home = options.home ?? firstmateHome();
  for (const run of listDomainRuns(options.dir)) {
    if (!recent(run, options.now ?? Date.now())) continue;
    const models = withKept(run, taskModels(run, entries, home));
    if (!models.some((entry) => entry.model) || JSON.stringify(models) === JSON.stringify(run.models)) continue;
    mutateDomainRun(run.id, (current) => current && { ...current, models }, options.dir);
  }
}

/** The runs with what their tasks record right now; nothing is written. Unreadable records leave a run as it is. */
export function withRunModels(runs: DomainRun[], home = firstmateHome(), now = Date.now()): DomainRun[] {
  const record = (file: string) => {
    try { return readFileSync(join(home, "data", file), "utf8"); } catch { return ""; }
  };
  const entries = new Map([...parseBacklog(record("done-archive.md")), ...parseBacklog(record("backlog.md"))]);
  return runs.map((run) => {
    if (!recent(run, now)) return run;
    const models = withKept(run, taskModels(run, entries, home));
    return models.length ? { ...run, models } : run;
  });
}

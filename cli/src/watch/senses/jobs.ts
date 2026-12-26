// Jobs: scheduled work that keeps failing (his Hermes jobs, Flyd's own agenda). Merged work not running yet is the
// delivery sense's (watch/senses/delivery.ts).
// From Hermes it reads only each job's name, schedule, status and error class, and the first line of its run files;
// never a prompt or a result.

import { existsSync, readdirSync, readFileSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Fact, Sense, SenseReading } from "../facts.js";

/** Runs in a row a job must fail before it is worth anything. */
export const FAILING_RUNS = 3;

interface HermesJob {
  id?: string; name?: string; enabled?: boolean; last_status?: string; last_error?: string | null;
  schedule?: { display?: string }; schedule_display?: string;
}

/** "RuntimeError: HTTP 404: anthropic/… is no longer available" → "HTTP 404, the model is no longer available". The class of error, not its payload. Pure. */
export function errorClass(error: string | null | undefined): string {
  const text = String(error ?? "");
  const status = /\bHTTP (\d{3})\b/.exec(text)?.[1];
  const retired = /no longer (?:available|supported)|deprecated|not found.*model|model.*not found|does not exist/i.test(text);
  const kind = /^([A-Z]\w*(?:Error|Exception))\b/.exec(text)?.[1];
  return [status ? `HTTP ${status}` : kind ?? "an error", retired ? "the model it names is no longer available" : ""].filter(Boolean).join(", ");
}

function firstLine(path: string): string {
  const fd = openSync(path, "r");
  try { const buffer = Buffer.alloc(200); const read = readSync(fd, buffer, 0, 200, 0); return buffer.subarray(0, read).toString("utf8").split("\n")[0] ?? ""; }
  finally { closeSync(fd); }
}

/** Failed runs in a row, newest first, and when the first of them ran, from the names and headers of its run files. */
export function failingStreak(dir: string): { runs: number; since?: string } {
  if (!existsSync(dir)) return { runs: 0 };
  const files = readdirSync(dir).filter((name) => /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.md$/.test(name)).sort().reverse();
  let runs = 0;
  let since: string | undefined;
  for (const name of files) {
    let header = "";
    try { header = firstLine(join(dir, name)); } catch { break; }
    if (!/\(FAILED\)\s*$/.test(header)) break;
    runs++;
    const [day, time] = name.replace(/\.md$/, "").split("_") as [string, string];
    since = new Date(`${day}T${time.replace(/-/g, ":")}`).toISOString();
  }
  return { runs, ...(since ? { since } : {}) };
}

export function readHermesJobs(home = homedir()): Fact[] {
  const path = join(home, ".hermes", "cron", "jobs.json");
  if (!existsSync(path)) return [];
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { jobs?: HermesJob[] | Record<string, HermesJob> };
  const jobs = Array.isArray(parsed.jobs) ? parsed.jobs : Object.values(parsed.jobs ?? {});
  return jobs.flatMap((job): Fact[] => {
    if (!job.enabled || job.last_status !== "error" || !job.id || !job.name) return [];
    const streak = failingStreak(join(home, ".hermes", "cron", "output", job.id));
    if (streak.runs < FAILING_RUNS) return [];
    const schedule = job.schedule_display ?? job.schedule?.display ?? "";
    return [{
      key: `job:hermes:${job.id}`, sense: "jobs", kind: "broke", severity: 2, subject: job.name, since: streak.since ?? new Date().toISOString(),
      title: `Your Hermes job "${job.name.slice(0, 80)}" keeps failing.`,
      detail: `${streak.runs} runs in a row have failed (${errorClass(job.last_error)}). Schedule: ${schedule || "unknown"}.`,
      evidenceRefs: [`hermes-job:${job.id}`], data: { runs: streak.runs, error: errorClass(job.last_error) },
    }];
  });
}

/** Flyd's own scheduled items that have not worked for three runs in a row. */
export async function readAgendaFailures(): Promise<Fact[]> {
  const { readAgenda } = await import("../../runtime/agenda.js");
  return readAgenda().flatMap((item): Fact[] => {
    if (!item.enabled || (item.missed ?? 0) < FAILING_RUNS) return [];
    return [{
      key: `job:agenda:${item.id}`, sense: "jobs", kind: "broke", severity: 2, subject: item.task.slice(0, 60),
      since: item.retry?.firstFailedAt ?? item.lastRunAt ?? new Date().toISOString(),
      title: `Your scheduled "${item.task.replace(/\s+/g, " ").slice(0, 80)}" has not worked for ${item.missed} runs in a row.`,
      detail: `Repeats ${item.repeat}. Last run ${item.lastRunAt ?? "never"}.`, evidenceRefs: [`agenda:${item.id}`], data: { missed: item.missed },
    }];
  });
}

export function jobsSense(deps: { home?: string } = {}): Sense {
  return {
    id: "jobs",
    everyMs: 30 * 60_000,
    async read(): Promise<SenseReading> {
      const facts: Fact[] = [];
      const failures: string[] = [];
      try { facts.push(...readHermesJobs(deps.home)); } catch (error) { failures.push(`hermes: ${error instanceof Error ? error.message : String(error)}`); }
      try { facts.push(...await readAgendaFailures()); } catch (error) { failures.push(`agenda: ${error instanceof Error ? error.message : String(error)}`); }
      // An unreadable part never reads as "all clear": its loops stay as they were.
      return { status: failures.length === 2 ? "unknown" : "ok", ...(failures.length ? { reason: failures.join("; ") } : {}), facts, cursor: null,
        keep: [...(failures.some((line) => line.startsWith("hermes")) ? ["job:hermes:"] : []), ...(failures.some((line) => line.startsWith("agenda")) ? ["job:agenda:"] : [])] };
    },
  };
}

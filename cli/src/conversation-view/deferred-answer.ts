import { createHash, randomBytes } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface DeferredAnswer {
  /** The run that answered, or the objective when none did. Earlier answers were keyed by it. */
  runId: string;
  /** The report this answer delivers; the key when present, so two objectives ending on one run each keep theirs. */
  reportId?: string;
  sessionId: string;
  turnId: string;
  text: string;
  at: string;
}

export function deferredAnswersDir(): string {
  return join(homedir(), ".flyd", "view", "deferred-answers");
}

function pathOf(key: string, dir: string): string {
  return join(dir, `${createHash("sha256").update(key).digest("hex")}.json`);
}

function sameTurn(path: string, answer: DeferredAnswer): boolean {
  try {
    const found = JSON.parse(readFileSync(path, "utf8")) as Partial<DeferredAnswer>;
    return found.turnId === answer.turnId && found.sessionId === answer.sessionId;
  } catch { return false; }
}

/**
 * The record is both the delivery and its marker. Linking it is atomic and never replaces an earlier delivery.
 * `already` when this answer, or an earlier one for the same turn under its run-id key, is on disk; a failed write throws.
 */
export function deliverDeferredAnswer(answer: DeferredAnswer, dir = deferredAnswersDir()): "written" | "already" {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const key = answer.reportId ?? answer.runId;
  const path = pathOf(key, dir);
  if (existsSync(path)) return "already";
  if (answer.reportId) {
    // Written before answers were keyed by report: the same turn's file there is this answer, said already. Another
    // turn's file there is a different objective that ended on the same run, and does not answer this one.
    const legacy = pathOf(answer.runId, dir);
    if (existsSync(legacy) && sameTurn(legacy, answer)) return "already";
  }
  const temporary = join(dir, `.${createHash("sha256").update(key).digest("hex")}.${randomBytes(8).toString("hex")}.tmp`);
  writeFileSync(temporary, JSON.stringify(answer), { mode: 0o600, flag: "wx" });
  try {
    linkSync(temporary, path);
    return "written";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return "already";
    throw error;
  } finally {
    unlinkSync(temporary);
  }
}

export function readDeferredAnswers(dir = deferredAnswersDir()): DeferredAnswer[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name.endsWith(".json")).flatMap((name) => {
    try {
      const value: unknown = JSON.parse(readFileSync(join(dir, name), "utf8"));
      if (!value || typeof value !== "object") return [];
      if (!("runId" in value) || typeof value.runId !== "string" || !("sessionId" in value) || typeof value.sessionId !== "string" || !("turnId" in value) || typeof value.turnId !== "string" || !("text" in value) || typeof value.text !== "string" || !("at" in value) || typeof value.at !== "string") return [];
      const reportId = "reportId" in value && typeof value.reportId === "string" ? { reportId: value.reportId } : {};
      return [{ runId: value.runId, ...reportId, sessionId: value.sessionId, turnId: value.turnId, text: value.text, at: value.at }];
    } catch { return []; }
  });
}

/** Deletes the answers delivered up to the chat erasure, and any for a run whose words were erased. Returns how many. */
export function purgeChatErasedDeferredAnswers(erasedAt: string, erasedRuns: ReadonlySet<string>, dir = deferredAnswersDir()): number {
  if (!existsSync(dir) || !Number.isFinite(Date.parse(erasedAt))) return 0;
  let removed = 0;
  for (const name of readdirSync(dir).filter((entry) => entry.endsWith(".json"))) {
    const path = join(dir, name);
    try {
      const value = JSON.parse(readFileSync(path, "utf8")) as { runId?: unknown; at?: unknown };
      const at = typeof value.at === "string" ? Date.parse(value.at) : NaN;
      // An answer whose time cannot be read is treated as older than the erasure.
      if (!(at > Date.parse(erasedAt)) || (typeof value.runId === "string" && erasedRuns.has(value.runId))) {
        unlinkSync(path);
        removed++;
      }
    } catch { /* Unreadable records are never shown; an operator audits them. */ }
  }
  return removed;
}

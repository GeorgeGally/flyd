import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deferredAnswersDir } from "./deferred-answer.js";

// The whole result of a piece of work, kept beside the chat answer that sums it up.

const REPORT_ID = /^[0-9a-f]{64}$/;

export function reportsDir(answerDir = deferredAnswersDir()): string {
  return join(answerDir, "..", "reports");
}

function reportId(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Keeps the report and returns where it is and the link the chat shows for it. */
export function keepFullReport(key: string, text: string, dir = reportsDir()): { path: string; link: string } {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const id = reportId(key);
  const path = join(dir, `${id}.md`);
  writeFileSync(path, text, { mode: 0o600 });
  return { path, link: `[Full report](/report?id=${id})` };
}

export function dropFullReport(key: string, dir = reportsDir()): void {
  rmSync(join(dir, `${reportId(key)}.md`), { force: true });
}

export function readFullReport(id: string, dir = reportsDir()): string | null {
  if (!REPORT_ID.test(id)) return null;
  try { return readFileSync(join(dir, `${id}.md`), "utf8"); } catch { return null; }
}

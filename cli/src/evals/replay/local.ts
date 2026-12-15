import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { captureTurn } from "./capture.js";
import { scoreTurn } from "./score.js";
import { REPLAY_PATHS, type ReplayCase } from "./types.js";

// Real cases stay on George's Mac. This repository is public, so nothing from
// them is printed, thrown or written: only how many passed and failed.

/** FLYD_REPLAY_DIR, else ~/.flyd/evals/replay. Named outright: tests point FLYD_DIR at a throwaway home. */
export function localReplayDir(): string {
  return process.env.FLYD_REPLAY_DIR?.trim() || join(homedir(), ".flyd", "evals", "replay");
}

/** Words that must never appear in a committed fixture, one per line; `#` starts a comment. Null when there is no list. */
export function denyList(dir = localReplayDir()): string[] | null {
  const path = join(dir, "deny-list.txt");
  if (!existsSync(path)) return null;
  return readFileSync(path, "utf8").split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
}

/** Which of the denied terms a text holds, as whole words in any case. Pure. */
export function deniedTerms(text: string, terms: string[]): string[] {
  return terms.filter((term) => new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "iu").test(text));
}

export interface LocalCounts { files: number; cases: number; passed: number; failed: number; unreadable: number }

/** Every case in `*.json` (one case or a list per file), on both paths. Scripted calls stay read-only. */
export async function runLocalCases(dir = localReplayDir()): Promise<LocalCounts> {
  const counts: LocalCounts = { files: 0, cases: 0, passed: 0, failed: 0, unreadable: 0 };
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")).sort() : [];
  for (const name of names) {
    counts.files += 1;
    let cases: ReplayCase[];
    try {
      const parsed = JSON.parse(readFileSync(join(dir, name), "utf8")) as ReplayCase | ReplayCase[];
      cases = Array.isArray(parsed) ? parsed : [parsed];
      if (cases.some((item) => typeof item?.message !== "string" || !item.expect || typeof item.expect !== "object")) throw new Error("not a case");
    } catch {
      counts.unreadable += 1;
      continue;
    }
    for (const testCase of cases) {
      counts.cases += 1;
      for (const path of testCase.paths ?? REPLAY_PATHS) {
        try {
          counts[scoreTurn(testCase, await captureTurn(testCase, path)).length ? "failed" : "passed"] += 1;
        } catch {
          counts.failed += 1;
        }
      }
    }
  }
  return counts;
}

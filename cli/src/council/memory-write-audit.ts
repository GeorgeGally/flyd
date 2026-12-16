import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../intelligence/event-store.js";
import { RAW_DIR } from "../lib/config.js";
import { parse } from "../lib/frontmatter.js";
import { assessCurationWrite } from "./memory-write-gate.js";
import { chatBefore, memoryPaths, readMemoryEntries, type MemoryPaths } from "./memory-store.js";

export interface MemoryWriteAudit {
  evaluated: number;
  wouldAutoAdd: number;
  wouldHold: number;
  heldByReason: Record<string, number>;
  /** Local evidence inventory, not an accuracy or user satisfaction claim. */
  evidenceCoverage: { originalEvent: number; originalCapture: number; otherOrMissing: number };
}

/**
 * Retrospective, read-only proxy over actual local curated memory + source IDs.
 * No names or personal text in its output; no model calls and no persistence.
 * A useful historical intake estimate, not a substitute for blinded outcome
 * comparison on consented real conversations.
 */
export function auditMemoryWrites(
  paths: MemoryPaths = memoryPaths(),
  options: { rawDir?: string; dbPath?: string } = {},
): MemoryWriteAudit {
  const result: MemoryWriteAudit = {
    evaluated: 0, wouldAutoAdd: 0, wouldHold: 0,
    heldByReason: {}, evidenceCoverage: { originalEvent: 0, originalCapture: 0, otherOrMissing: 0 },
  };
  const entries = readMemoryEntries(paths, false);
  let sources: Record<string, string[]> = {};
  try { sources = JSON.parse(readFileSync(paths.sources, "utf8")) as Record<string, string[]>; }
  catch { /* legitimate unsourced hand-edits */ }
  const dbPath = options.dbPath ?? defaultIntelligenceDbPath();
  const store = existsSync(dbPath) ? new IntelligenceEventStore({ path: dbPath }) : null;
  const capture = (ref: string): string | null => {
    if (!/^cap:[a-zA-Z0-9_-]{3,150}$/.test(ref)) return null;
    const file = join(options.rawDir ?? RAW_DIR, ref.slice(4) + ".md");
    try {
      const content = parse(readFileSync(file, "utf8"));
      return content.metadata.source === "cli" && content.metadata.provenance !== "outside"
        ? content.body.slice(0, 2_500) : null;
    } catch { return null; }
  };
  try {
    for (const entry of entries) {
      // User-pinned content is established authority; not a candidate for
      // a model-generated automatic write.
      if (entry.tier === "pinned") continue;
      const refs = sources[entry.id] ?? [];
      const originalEvent = refs.some(ref => /^(?:event:(?:\d+|[a-f0-9-]{36})|j:[a-f0-9-]{36})$/i.test(ref));
      const originalCapture = refs.some(ref => ref.startsWith("cap:"));
      if (originalEvent) result.evidenceCoverage.originalEvent++;
      else if (originalCapture) result.evidenceCoverage.originalCapture++;
      else result.evidenceCoverage.otherOrMissing++;
      const op = { op: "add" as const, text: entry.text, section: entry.section, sources: refs };
      // Leave out its own entry so the audit measures the intake decision,
      // without inventing a duplicate conflict with itself.
      const verdict = assessCurationWrite(op, entries.filter(item => item.id !== entry.id),
        ref => store?.getByEventReference(ref) ?? null, capture, event => store ? chatBefore(store, event) : []);
      result.evaluated++;
      if (verdict.decision === "safe_add") result.wouldAutoAdd++;
      else {
        result.wouldHold++;
        result.heldByReason[verdict.reason] = (result.heldByReason[verdict.reason] ?? 0) + 1;
      }
    }
  } finally { store?.close(); }
  return result;
}

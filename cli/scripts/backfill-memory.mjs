#!/usr/bin/env node
/**
 * One-off: save what George already said about himself and his people that the
 * memory gate would save today. Safe to run again: a second run finds nothing new.
 *
 * It reads his own chat messages since --since, on this Mac only (no model, no
 * network). Without --apply it prints the changes and writes nothing to memory.
 * With --apply it first copies MEMORY.md and memory-sources.json to
 * <file>.backup-<time>, then writes a receipt that undoes the whole run.
 *
 * Usage: node cli/scripts/backfill-memory.mjs [--since YYYY-MM-DD] [--counts] [--apply]
 *        node cli/scripts/backfill-memory.mjs --undo <receipt.json>
 * --counts prints totals only, without his words. Run `npm run build` in cli/ first.
 * Environment: FLYD_DIR (default ~/.flyd), FLYD_MEMORY_DIR.
 */
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  since: { type: "string", default: "2026-12-04" }, apply: { type: "boolean", default: false },
  counts: { type: "boolean", default: false }, undo: { type: "string" },
} });
const { backfillStatements, undoBackfill } = await import("../dist/council/memory-backfill.js");

if (values.undo) {
  const { undone, kept } = undoBackfill(values.undo);
  console.log(`Undone: ${undone}. Left alone because they changed since: ${kept}.`);
} else {
  const since = new Date(`${values.since}T00:00:00`);
  if (Number.isNaN(since.getTime())) { console.error(`Not a date: ${values.since}`); process.exit(2); }
  const run = backfillStatements({ since, apply: values.apply });
  if (!values.counts) {
    for (const entry of run.added) console.log(`+ [${entry.section}] ${entry.text}`);
    for (const entry of run.removed) console.log(`- [${entry.section}] ${entry.text}`);
  }
  console.log(`Messages read: ${run.messages}. Notes found: ${run.proposed}. To add: ${run.added.length}. To archive for room or age: ${run.removed.length}.`);
  console.log(`Held: ${Object.entries(run.held).map(([why, count]) => `${why} ${count}`).join(", ") || "none"}.`);
  if (run.applied) console.log(`Written. Backup: ${run.applied.backup}\nUndo with: --undo ${run.applied.receipt}`);
  else console.log(values.apply ? "Nothing to write." : "Dry run: nothing was written. Add --apply to write it.");
}

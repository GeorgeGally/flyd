#!/usr/bin/env node
/**
 * One-off: bring the "Who he is" section of MEMORY.md down to the essentials.
 *
 * Step 1 asks the Librarian's configured model for a plan, prints the section
 * before and after, and saves the plan. It writes nothing to memory.
 *   node cli/scripts/consolidate-profile.mjs --plan <plan.json>
 * Step 2 applies exactly that plan, after copying MEMORY.md and
 * memory-sources.json to <file>.backup-<time>. It refuses if the section changed.
 *   node cli/scripts/consolidate-profile.mjs --apply <plan.json>
 * To put everything back:
 *   node cli/scripts/consolidate-profile.mjs --undo <receipt.json>
 *
 * Run `npm run build` in cli/ first. Environment: FLYD_DIR (default ~/.flyd), FLYD_MEMORY_DIR.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { plan: { type: "string" }, apply: { type: "string" }, undo: { type: "string" } } });
if ([values.plan, values.apply, values.undo].filter(Boolean).length !== 1) {
  console.error("Use one of --plan <file>, --apply <file> or --undo <receipt>.");
  process.exit(2);
}
if (values.undo) {
  const { undoBackfill } = await import("../dist/council/memory-backfill.js");
  const { undone, kept } = undoBackfill(values.undo);
  console.log(`Undone: ${undone}. Left alone because they changed since: ${kept}.`);
} else {
  const { applyConsolidation, planConsolidation } = await import("../dist/council/memory-consolidation.js");
  if (values.apply) {
    const done = applyConsolidation(JSON.parse(readFileSync(values.apply, "utf8")));
    console.log(`Written. Backup: ${done.backup}\nUndo with: --undo ${done.receipt}`);
  } else {
    const { query } = await import("../dist/lib/llm.js");
    const plan = await planConsolidation({ complete: (prompt) => query(prompt, undefined, undefined, undefined, undefined, { json: true, source: "scripts/consolidate-profile" }) });
    writeFileSync(values.plan, `${JSON.stringify(plan, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    for (const line of plan.before.filter((text) => !plan.after.includes(text))) console.log(`- ${line}`);
    for (const line of plan.after.filter((text) => !plan.before.includes(text))) console.log(`+ ${line}`);
    console.log(`Lines: ${plan.before.length} -> ${plan.after.length}. Refused steps: ${plan.refused.length}.`);
    console.log(`Nothing was written to memory. Read the plan, then: --apply ${values.plan}`);
  }
}

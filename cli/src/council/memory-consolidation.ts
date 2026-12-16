// One-off: bring "Who he is" down to the essentials.
//
// The section rides in front of every answer, so it should hold what a close
// friend would never forget and nothing else. The Librarian's model only
// chooses which lines repeat each other and which are detail; code checks that
// a merged line invents nothing. Every retired line stays in the archive and
// as a daily note, so recall still finds it.
import { memoryPaths, readMemoryEntries, readMemorySources, applyMemoryOps, type MemoryEntry, type MemoryOp, type MemoryPaths } from "./memory-store.js";
import { applyWithBackup, rehearse, type AppliedRun } from "./memory-backfill.js";

const SECTION = "Who he is";
export const ESSENTIAL_LINES = 15;

export interface ConsolidationPlan {
  /** The section's entry ids when the plan was made. */
  basis: string[];
  merge: Array<{ ids: string[]; text: string }>;
  retire: string[];
  /** The section before and after, for reading. */
  before: string[];
  after: string[];
  /** Lines the plan leaves exactly as they were. */
  keep: string[];
  refused: string[];
}

const sectionOf = (paths: MemoryPaths): MemoryEntry[] => readMemoryEntries(paths, false).filter((entry) => entry.section === SECTION);

export function consolidationPrompt(entries: MemoryEntry[]): string {
  return [
    "You are Flyd's Librarian. These lines say who George is and are read before every answer, so only the essentials belong here.",
    `Bring them down to about ${ESSENTIAL_LINES} lines: where and how he lives, what he does, how his mind works, how he wants to be spoken to and helped, what he loves.`,
    "- merge: lines that belong together become one sentence under 220 characters. Use only words from those lines and keep every name and number. At most 8 lines each.",
    "- retire: detail, one-off observations and anything another line already says. They stay searchable.",
    "- Leave a line out of both lists to keep it. Never touch a pinned line.",
    "",
    ...entries.map((entry) => `[${entry.id}]${entry.tier === "pinned" ? " (pinned)" : ""} ${entry.text}`),
    "",
    'Reply with JSON only: {"merge": [{"ids": ["..."], "text": "..."}], "retire": ["..."]}',
  ].join("\n");
}

function opsFor(plan: Pick<ConsolidationPlan, "merge" | "retire">, paths: MemoryPaths): MemoryOp[] {
  const entries = new Map(sectionOf(paths).map((entry) => [entry.id, entry]));
  const sources = readMemorySources(paths);
  const note = (id: string): MemoryOp[] => {
    const entry = entries.get(id);
    return entry ? [{ op: "daily_note", text: entry.text, ...(sources[id]?.length ? { sources: sources[id] } : {}) }] : [];
  };
  return [
    ...plan.merge.flatMap((item): MemoryOp[] => [{ op: "merge", ids: item.ids, text: item.text }, ...item.ids.flatMap(note)]),
    ...plan.retire.flatMap((id): MemoryOp[] => [{ op: "archive", id, reason: "detail, not essential to who he is" }, ...note(id)]),
  ];
}
const OPTIONS = { undoable: true, quiet: true, mergeRelated: true } as const;

export async function planConsolidation(deps: { complete(prompt: string): Promise<string>; paths?: MemoryPaths }): Promise<ConsolidationPlan> {
  const paths = deps.paths ?? memoryPaths();
  const entries = sectionOf(paths);
  const json = (await deps.complete(consolidationPrompt(entries))).match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error("The Librarian returned no plan; nothing was written.");
  const reply = JSON.parse(json) as { merge?: Array<{ ids?: unknown; text?: unknown }>; retire?: unknown[] };
  const free = new Set(entries.filter((entry) => entry.tier !== "pinned").map((entry) => entry.id));
  const take = (ids: unknown): string[] => (Array.isArray(ids) ? ids.map(String) : []).filter((id) => free.delete(id));
  const merge = (reply.merge ?? []).map((item) => ({ ids: take(item.ids), text: String(item.text ?? "") })).filter((item) => item.ids.length > 1);
  const retire = take(reply.retire);
  const { after, refused } = rehearse(paths, (copy) => {
    const refused = applyMemoryOps(opsFor({ merge, retire }, copy), { paths: copy, ...OPTIONS }).rejected;
    return { after: sectionOf(copy).map((entry) => entry.text), refused };
  });
  const before = entries.map((entry) => entry.text);
  const touched = new Set([...merge.flatMap((item) => item.ids), ...retire]);
  return { basis: entries.map((entry) => entry.id), merge, retire, before, after, refused, keep: entries.filter((entry) => !touched.has(entry.id)).map((entry) => entry.text) };
}

/** Apply a plan that was read first. It must still describe the section it was made from. */
export function applyConsolidation(plan: ConsolidationPlan, options: { paths?: MemoryPaths } = {}): AppliedRun {
  const paths = options.paths ?? memoryPaths();
  if (sectionOf(paths).map((entry) => entry.id).join() !== plan.basis.join()) throw new Error(`"${SECTION}" has changed since this plan was made; plan it again. Nothing was written.`);
  const { backup, receipt } = applyWithBackup("consolidation", paths, () => applyMemoryOps(opsFor(plan, paths), { paths, ...OPTIONS }));
  return { backup, receipt };
}

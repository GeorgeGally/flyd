import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { queryTerms } from "../context/candidates.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../intelligence/event-store.js";
import { RAW_DIR } from "../lib/config.js";
import { parse } from "../lib/frontmatter.js";
import { removeFromQueue } from "../lib/ingest.js";
import { dropForgottenIndexEntries } from "../lib/qmd.js";
import { dropSuperseded, readSuperseded } from "../lib/raw-supersession.js";
import { memoryPaths, readMemoryEntries, readMemorySources } from "./memory-store.js";
import { splitSentences } from "./memory-write-gate.js";

// Forgetting a fact. The MEMORY.md line is only one copy: saving it also wrote a note to the raw archive, which is
// indexed and queued, and the chat where he said it is searched too. Retiring the line alone let the fact come back
// from any of those in a later chat, so they go with it, and what cannot go is reported.

export interface Forgotten {
  /** Saved notes deleted from the raw archive, with their queue and index entries. */
  notes: number;
  /** Chat messages recall no longer reads. Their text stays in the event store. */
  chats: number;
  /** Lines taken out of the daily notes. */
  daily: number;
  /** Copies that could still bring it back, in plain words. */
  remains: string[];
}

const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, " ").trim();

interface SavedNote { file: string; body: string }

function savedNotes(): SavedNote[] {
  if (!existsSync(RAW_DIR)) return [];
  return readdirSync(RAW_DIR).filter((file) => file.endsWith(".md")).flatMap((file) => {
    try { return [{ file, body: parse(readFileSync(join(RAW_DIR, file), "utf8")).body.trim() }]; } catch { return []; }
  });
}

/** Whether `told` adjoining sentences of the text say the fact: every number in it, and nearly all its other subject words. Pure. */
export function saysFact(text: string, fact: string, told = 1): boolean {
  const wanted = queryTerms(fact);
  if (wanted.length < 2) return plain(text).includes(plain(fact));
  const numbers = wanted.filter((term) => /\d/.test(term));
  const sentences = splitSentences(text);
  return sentences.some((_, at) => {
    const said = new Set(queryTerms(sentences.slice(at, at + told).join(" ")));
    return numbers.every((term) => said.has(term)) && wanted.filter((term) => said.has(term)).length >= wanted.length * 0.9;
  });
}

/** The one saved note his words point at (its file name, or a phrase in it), when no MEMORY.md line holds the fact. */
export function savedNoteFor(match: string): SavedNote | undefined {
  const name = basename(match.trim());
  const found = savedNotes().filter((note) => note.file === name || (splitSentences(note.body).length === 1 && plain(note.body).includes(plain(match))));
  return new Set(found.map((note) => plain(note.body))).size === 1 ? found[0] : undefined;
}

/** The notes that are this fact and nothing else, with the older ones they replaced, and cited ones that also say more. */
function copiesOf(fact: string, refs: string[]): { own: string[]; mixed: string[] } {
  const cited = new Set(refs.filter((ref) => ref.startsWith("cap:")).map((ref) => `${ref.slice(4)}.md`));
  const notes = savedNotes();
  const own = new Set<string>();
  const mixed: string[] = [];
  for (const note of notes) {
    if (plain(note.body) === plain(fact) || (cited.has(note.file) && splitSentences(note.body).length === 1)) own.add(note.file);
    else if (cited.has(note.file) && saysFact(note.body, fact)) mixed.push(note.file);
  }
  // A note this one replaced holds an older value of the same fact, and is hidden only while this one stands.
  const replaced = Object.entries(readSuperseded());
  for (const file of own) for (const [older, { by }] of replaced) if (by === file) own.add(older);
  return { own: [...own], mixed };
}

function forgetDailyLines(fact: string, dir: string): number {
  if (!existsSync(dir)) return 0;
  const archive = memoryPaths().archive;
  let removed = 0;
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".md"))) {
    const path = join(dir, file);
    const lines = readFileSync(path, "utf8").split("\n");
    const gone = lines.filter((line) => line.startsWith("- ") && saysFact(line.slice(2), fact));
    if (!gone.length) continue;
    const kept = lines.filter((line) => !gone.includes(line));
    mkdirSync(dirname(archive), { recursive: true, mode: 0o700 });
    appendFileSync(archive, gone.map((line) => `- [forgotten daily-note line, ${file}] ${line.slice(2)}\n`).join(""), { encoding: "utf8", mode: 0o600 });
    removed += lines.length - kept.length;
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, kept.join("\n"), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, path);
  }
  return removed;
}

/** Chat messages that say the fact leave recall, except one another remembered line rests on. */
function forgetChat(fact: string): { hidden: number; kept: number } {
  if (!existsSync(defaultIntelligenceDbPath())) return { hidden: 0, kept: 0 };
  const sources = readMemorySources();
  const needed = new Set(readMemoryEntries(undefined, false).flatMap((entry) => sources[entry.id] ?? []).map((ref) => ref.replace(/^j:/, "event:")));
  const store = new IntelligenceEventStore();
  try {
    const archive = memoryPaths().archive;
    return store.withholdConversations((said) => saysFact(said, fact, 2), (refs) => refs.some((ref) => needed.has(ref)), (said) => {
      mkdirSync(dirname(archive), { recursive: true, mode: 0o700 });
      appendFileSync(archive, `- [forgotten chat message] ${said.replace(/\s*\n\s*/g, " / ")}\n`, { encoding: "utf8", mode: 0o600 });
    });
  } finally { store.close(); }
}

/**
 * Remove every other copy of a fact he asked to have forgotten, once its MEMORY.md line is gone. `refs` are the
 * sources that line had. `notesOnly` is for undoing a save: the chat it came from stays searchable.
 */
export async function forgetCopies(fact: string, refs: string[], options: { notesOnly?: boolean } = {}): Promise<Forgotten> {
  const result: Forgotten = { notes: 0, chats: 0, daily: 0, remains: [] };
  const step = async (copy: string, run: () => void | Promise<void>): Promise<void> => {
    try { await run(); } catch (error) { result.remains.push(`${copy} (${error instanceof Error ? error.message : String(error)})`); }
  };
  await step("the saved note", async () => {
    const { own, mixed } = copiesOf(fact, refs);
    result.remains.push(...mixed.map((file) => `a longer saved note that also says other things (${file})`));
    for (const file of own) {
      rmSync(join(RAW_DIR, file), { force: true });
      result.notes += 1;
    }
    if (!own.length) return;
    await step("the copy waiting to be filed", () => removeFromQueue(own));
    await step("the record of what that note replaced", () => dropSuperseded(own));
    await step("the note's entry in the search index", () => dropForgottenIndexEntries());
  });
  if (options.notesOnly) return result;
  await step("a line in the daily notes", () => { result.daily = forgetDailyLines(fact, memoryPaths().dailyDir); });
  await step("the chat messages that say it", () => {
    const { hidden, kept } = forgetChat(fact);
    result.chats = hidden;
    if (kept) result.remains.push(`${kept} chat message${kept === 1 ? "" : "s"} that something else in memory rests on`);
  });
  return result;
}

/** What went and what is left, for the answer to tell him. Pure. */
export function describeForgotten({ notes, chats, daily, remains }: Forgotten): string {
  const count = (n: number, what: string): string[] => n ? [`${n} ${what}${n === 1 ? "" : "s"}`] : [];
  const gone = [...count(notes, "saved note"), ...count(daily, "daily-note line")];
  return [
    gone.length ? `Deleted with it: ${gone.join(" and ")}.` : "",
    chats ? `${chats} chat message${chats === 1 ? " that says" : "s that say"} it will no longer be searched.` : "",
    remains.length ? `NOT removed, so it could still come back; tell him plainly: ${remains.join("; ")}.` : "",
    "The text of the original chat is not erased.",
  ].filter(Boolean).join(" ");
}

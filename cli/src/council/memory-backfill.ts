// One-off: what George already said that the write gate would save today.
//
// It reads his own chat messages since a day, turns plain statements about
// himself and his people into notes by rule (no model, nothing leaves the
// Mac), and puts each through the same gate as any automatic write. A dry run
// works on a throwaway copy; applying keeps a backup and one receipt that
// undoes the whole run.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { readUserProfile } from "../lib/user-profile.js";
import { readJournalSince, type JournalTurn } from "./journal.js";
import { alreadySays, ownText, RELATIONS, statements, type ChatTurn } from "./memory-own-words.js";
import { applyMemoryOps, chatBefore, memoryPaths, readMemoryEntries, readMemoryUndoReceipts, undoCuratedAddition, type ApplyReceipt, type MemoryEntry, type MemoryOp, type MemoryPaths } from "./memory-store.js";

type Add = Extract<MemoryOp, { op: "add" }>;

const RELATION = RELATIONS.join("|");
/** Things that stay true, unlike "I want", "I think" or "I have a question". */
const HABIT: Record<string, string> = {
  prefer: "prefers", like: "likes", love: "loves", hate: "hates", dislike: "dislikes", live: "lives", work: "works",
  speak: "speaks", own: "owns", drink: "drinks", eat: "eats", play: "plays", "grew up": "grew up", "was born": "was born",
};
const HABITS = Object.keys(HABIT).join("|");
/** Points at something in the chat, so it means nothing on its own. */
const POINTING = /\b(?:this|that|these|those|it|its|them|they|the one|you|your|here|there|now|today|tonight|tomorrow|yesterday|how|what|when|which|one)\b/i;
const TRAIT = /^(?:an?\s|from\s|based\s|born\s|left|right|allergic|married|vegan|vegetarian|colou?rblind|dyslexic)/i;
const NOT_A_NAME = /^(?:yes|no|nope|ok|okay|sure|thanks|idk|dunno|nothing|none|unknown|skip|stop|wait|hi|hello|lol|true|right|correct|exactly)$/i;
const titled = (text: string): string => text.replace(/(^|[\s-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase());
const tidy = (text: string): string => text.replace(/\s+/g, " ").replace(/[\s.!,]+$/, "").trim();

/** Candidate notes in one message. The gate decides; this only writes them down. */
export function notesFrom(message: string, before: () => readonly ChatTurn[]): Array<Pick<Add, "section" | "text">> {
  const own = ownText(message);
  if (!own) return [];
  const notes: Array<Pick<Add, "section" | "text">> = [];
  const add = (section: string, text: string) => notes.push({ section, text: tidy(text) });
  for (const said of statements(own).map((clause) => tidy(clause.replace(/^(?:and|also|so|well|btw|by the way|fyi|no|nope|yes|yeah)\b[\s,]*/i, "")))) {
    const length = said.split(" ").length;
    if (length > 16) continue;
    const habit = said.match(new RegExp(`^i\\s+(?:(don'?t|do not|never)\\s+)?(?:(?:really|usually|always)\\s+)?(${HABITS})\\s+(.+)$`, "i"));
    if (habit && !POINTING.test(habit[3]!) && !/^(?:the|to)\b/i.test(habit[3]!)) {
      const verb = habit[2]!.toLowerCase();
      add("Who he is", `George ${habit[1] ? `does not ${verb}` : HABIT[verb]} ${habit[3]}`);
    }
    const trait = said.match(/^i(?:'?m| am)\s+(.+)$/i);
    if (trait && TRAIT.test(trait[1]!) && !POINTING.test(trait[1]!)) add("Who he is", `George is ${trait[1]}`);
    const named = said.match(new RegExp(`\\bmy (${RELATION})(?:'?s name is| is (?:called|named)| (?=[A-Z]\\p{Ll}))\\s*([\\p{L}'-]+)`, "iu"));
    // "my wife Orsolya" names her only when the name is written as one.
    if (named && !NOT_A_NAME.test(named[2]!) && (/(?:name is|called|named)/i.test(named[0]) || /^\p{Lu}/u.test(named[2]!))) add("People", `George's ${named[1]!.toLowerCase()} is called ${titled(named[2]!)}`);
    const relative = said.match(new RegExp(`^my (${RELATION})\\s+((?:is|was born|lives|works|likes|loves|hates|speaks|teaches|makes|comes)\\s+.+)$`, "i"));
    if (relative && !POINTING.test(relative[2]!) && !/^is (?:called|named|\w+ing)\b/i.test(relative[2]!)) add("People", `George's ${relative[1]!.toLowerCase()} ${relative[2]}`);
    const whose = said.match(new RegExp(`^([A-Z][\\p{L}'-]+(?: [A-Z][\\p{L}'-]+)?) is my (${RELATION})\\b`, "u"));
    if (whose) add("People", `${whose[1]} is George's ${whose[2]}`);
  }
  const answer = tidy(own.replace(/^\s*(?:no|nope|nah|yes|yeah|actually)\b[\s,.!]*/i, "").replace(/^(?:she's|he's|its|it's|she is|he is)\s+/i, ""));
  if (/^[\p{L}'-]+(?: [\p{L}'-]+){0,2}$/u.test(answer) && !NOT_A_NAME.test(answer)) {
    const earlier = before();
    const last = earlier.at(-1);
    const asked = last ? `${last.user}\n${last.assistant}` : "";
    const relations = RELATIONS.filter((relation) => earlier.some((turn) => new RegExp(`\\b${relation}\\b`, "i").test(turn.user)));
    for (const relation of relations) {
      if (/\b(?:nationality|what country|where(?:'s| is)? (?:she|he) from)\b/i.test(asked)) add("People", `George's ${relation} is ${titled(answer)}`);
      else if (/\b(?:name|called)\b/i.test(asked)) add("People", `George's ${relation} is called ${titled(answer)}`);
    }
  }
  return notes;
}

/** Run something against a private throwaway copy of the memory files. */
export function rehearse<T>(paths: MemoryPaths, run: (copy: MemoryPaths) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "flyd-memory-rehearsal-"));
  try {
    const from = dirname(paths.sources);
    for (const path of [paths.memory, paths.archive, paths.sources, join(from, "memory-vetoes.json"), join(from, "memory-undo.json")]) {
      if (existsSync(path)) copyFileSync(path, join(dir, basename(path)));
    }
    return run(memoryPaths(dir));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export interface AppliedRun { backup: string; receipt: string }

/** Copy the memory files aside, make the change, then leave one receipt that undoes all of it. */
export function applyWithBackup(name: string, paths: MemoryPaths, run: () => ApplyReceipt): AppliedRun & { result: ApplyReceipt } {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = `${paths.memory}.backup-${stamp}`;
  mkdirSync(dirname(paths.memory), { recursive: true, mode: 0o700 });
  for (const path of [paths.memory, paths.sources]) {
    writeFileSync(`${path}.backup-${stamp}`, existsSync(path) ? readFileSync(path) : "", { flag: "wx", mode: 0o600 });
  }
  const result = run();
  const receipt = join(dirname(paths.sources), `memory-${name}-${stamp}.json`);
  writeFileSync(receipt, JSON.stringify({ undoTokens: result.undoTokens ?? [] }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return { backup, receipt, result };
}

/** Undo a whole run, newest change first. Entries he has changed since are his and are kept. */
export function undoBackfill(receipt: string, paths: MemoryPaths = memoryPaths()): { undone: number; kept: number } {
  const { undoTokens } = JSON.parse(readFileSync(receipt, "utf8")) as { undoTokens: string[] };
  const retired = new Set(readMemoryUndoReceipts(paths).filter((item) => item.kind === "retired").map((item) => item.token));
  const undone = [...undoTokens].reverse().sort((a, b) => Number(retired.has(a)) - Number(retired.has(b))).filter((token) => undoCuratedAddition(token, paths).status === "undone").length;
  return { undone, kept: undoTokens.length - undone };
}

export interface BackfillRun {
  messages: number;
  proposed: number;
  added: MemoryEntry[];
  /** Entries that had to leave MEMORY.md to make room, or were long unconfirmed. They go to the archive. */
  removed: MemoryEntry[];
  held: Record<string, number>;
  applied?: AppliedRun;
}

export function backfillStatements(options: { since: Date; paths?: MemoryPaths; apply?: boolean }): BackfillRun {
  const paths = options.paths ?? memoryPaths();
  const turns = readJournalSince(options.since.toISOString(), undefined, 100_000).filter((turn) => /^[0-9a-f]{8}-/i.test(turn.id));
  const known = [...(readUserProfile()?.split("\n") ?? []).map((line) => line.replace(/^\s*-\s*/, "").trim()).filter((line) => line && !line.startsWith("#"))];
  const ops = new Map<string, Add>();
  const store = new IntelligenceEventStore();
  let knownAlready = 0;
  try {
    const before = (turn: JournalTurn) => () => {
      const event = store.getByEventReference(`event:${turn.id}`);
      return event ? chatBefore(store, event) : [];
    };
    // Newest first, so when he has changed his mind the latest statement is the one saved.
    for (const turn of [...turns].reverse()) {
      for (const note of notesFrom(turn.user, before(turn))) {
        const key = note.text.toLowerCase();
        if (known.some((line) => alreadySays(line, note.text))) { knownAlready += 1; continue; }
        const earlier = ops.get(key);
        ops.set(key, { op: "add", ...(earlier ?? note), sources: [...(earlier?.sources ?? []), `event:${turn.id}`].slice(0, 12) });
      }
    }
  } finally { store.close(); }

  const held: Record<string, number> = knownAlready ? { already_known: knownAlready } : {};
  const run = (target: MemoryPaths): { receipt: ApplyReceipt; added: MemoryEntry[]; removed: MemoryEntry[] } => {
    const was = readMemoryEntries(target, false);
    const receipt = applyMemoryOps([...ops.values()], { paths: target, auto: true, quiet: true });
    const is = readMemoryEntries(target, false);
    const missing = (from: MemoryEntry[], others: MemoryEntry[]) => from.filter((entry) => !others.some((other) => other.id === entry.id));
    return { receipt, added: missing(is, was), removed: missing(was, is) };
  };
  const outcome = rehearse(paths, run);
  for (const line of outcome.receipt.rejected) {
    const reason = line.match(/held \((\w+)\)/)?.[1] ?? (/duplicate/.test(line) ? "already_known" : /user rejected/.test(line) ? "rejected_by_user" : "other");
    held[reason] = (held[reason] ?? 0) + 1;
  }
  const result: BackfillRun = { messages: turns.length, proposed: ops.size + knownAlready, added: outcome.added, removed: outcome.removed, held };
  if (options.apply && outcome.added.length) {
    const { backup, receipt } = applyWithBackup("backfill", paths, () => run(paths).receipt);
    result.applied = { backup, receipt };
  }
  return result;
}

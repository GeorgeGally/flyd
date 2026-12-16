// What the Librarian saved from George's own words, told to him once.
//
// A save in the background would otherwise be invisible. The next chat turn
// gets a short brief, and only an answer that really mentions it counts as
// telling him. Nothing here notifies him or holds private text: the receipt is
// an id and the words are read from memory at the time.
import { markUndoReceiptsTold, memoryPaths, readMemoryEntries, readMemoryUndoReceipts, type MemoryPaths } from "./memory-store.js";

/** After this it is old news; the memory and its undo receipt stay. */
const NOTICE_HOURS = 48;
const NOTICE_MAX = 3;

export interface SavedNotice { items: Array<{ token: string; text: string }> }

export function selectSavedNotice(now = new Date(), paths: MemoryPaths = memoryPaths()): SavedNotice | null {
  const fresh = readMemoryUndoReceipts(paths).filter((item) =>
    !item.kind && !item.told && now.getTime() - Date.parse(item.createdAt) <= NOTICE_HOURS * 3_600_000);
  if (!fresh.length) return null;
  const entries = new Map(readMemoryEntries(paths).map((entry) => [entry.id, entry.text]));
  const items = fresh.flatMap((item) => {
    const text = entries.get(item.entryId);
    return text ? [{ token: item.token, text }] : [];
  }).slice(-NOTICE_MAX);
  return items.length ? { items } : null;
}

export function savedNoticeBrief(notice: SavedNotice): string {
  return [
    `Saved to memory since he last wrote, from his own words: ${notice.items.map((item) => `"${item.text}"`).join("; ")}.`,
    "If the moment fits, end your answer with one short line saying so in plain words (\"Noted: you prefer short replies.\"). No explanation of memory. If he says to undo it or that it is wrong, call remember with action=\"undo\", or action=\"reject\" with the note as match.",
  ].join(" ");
}

const tokens = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const SMALL = new Set(["george", "is", "am", "are", "was", "the", "and", "his", "her", "has", "had", "you", "your", "a", "an", "of", "to", "in", "on", "at", "it", "he", "she", "my", "i"]);

/** What distinguishes a note: its longer words, or for a very short note its numbers and small non-grammar words. */
const distinguishing = (text: string): Set<string> => {
  const all = tokens(text).filter((word) => !SMALL.has(word));
  const long = all.filter((word) => word.length >= 4);
  return new Set(long.length ? long : all);
};

/** Mark what the answer he saw actually told him about. */
export function markSavedNoticeShown(notice: SavedNotice, answer: string, paths: MemoryPaths = memoryPaths()): void {
  const lines = answer.split(/(?<=[.!?])\s+|\n+/).filter((line) => /\b(?:noted|saved|remember(?:ed)?|keep that|got it)\b/i.test(line));
  const told = notice.items.filter((item) => {
    const note = distinguishing(item.text);
    return note.size > 0 && lines.some((line) => new Set(tokens(line)).size > 0 &&
      [...new Set(tokens(line))].filter((word) => note.has(word)).length >= Math.min(2, note.size));
  });
  if (told.length) markUndoReceiptsTold(told.map((item) => item.token), paths);
}

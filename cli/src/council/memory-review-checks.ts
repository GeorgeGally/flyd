// Held memories, used instead of stored.
//
// The write gate holds two kinds of note for George instead of saving them:
// facts about people and notes that may contradict what memory says. Each is
// kept only as a pointer to the message where he said it, and expires after
// 60 days. Rather than ask him to review a queue, Flyd checks one in passing
// when a later conversation touches it: one short line, never stated as fact.
// His answer saves it (as user-confirmed) or drops it. Unanswered items are
// not asked again for a cooldown period and still expire on their own.
import type { IntelligenceEventStore } from "../intelligence/event-store.js";
import {
  applyMemoryOps, memoryPaths, pendingMemoryReviews, readMemoryEntries, writePendingMemoryReviews,
  type MemoryPaths, type PendingMemoryReview,
} from "./memory-store.js";
import { factKey } from "./memory-write-gate.js";

/** How long after asking before the same item may be raised again. */
export const REVIEW_ASK_COOLDOWN_DAYS = 14;
/** How long an asked question stays open for his reply in the next turns. */
export const REVIEW_AWAITING_HOURS = 2;

export interface ReviewCheck {
  review: PendingMemoryReview;
  /** His own sentence the held note came from. */
  excerpt: string;
  /** "ask": raise it now. "awaiting": already asked; settle it if this message answers. */
  mode: "ask" | "awaiting";
}

const STOP = new Set(["the", "and", "for", "but", "with", "that", "this", "there", "then", "they", "them", "what", "when", "where", "which", "from", "about", "into", "have", "has", "had", "been", "does", "did", "will", "would", "could", "should", "can", "are", "was", "were", "you", "your", "our", "his", "her", "she", "him", "its", "not", "just", "also", "like", "really", "think", "know", "want", "need", "going", "get", "got", "yes", "yeah", "okay", "flyd", "george", "today", "now"]);
const terms = (value: string): Set<string> =>
  new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length >= 3 && !STOP.has(word)));

const DAY = 86_400_000;

/** The user's own words behind a held pointer, or null if the original is gone. */
function originalText(review: PendingMemoryReview, store: IntelligenceEventStore): string | null {
  const ref = review.sourceRef.replace(/^j:/, "event:");
  const event = store.getByEventReference(ref);
  if (!event || event.erased || event.redacted || !["chat.cognition", "conversation.import"].includes(event.sourceId)) return null;
  const user = (event.payload?.conversation as { user?: unknown } | undefined)?.user;
  return typeof user === "string" && user.trim() ? user : null;
}

/** The sentence of the original that shares most with this message, and how much it shares. */
function bestSentence(original: string, message: Set<string>): { sentence: string; shared: number } {
  let best = { sentence: "", shared: 0 };
  for (const sentence of original.split(/(?<=[.!?])\s+|\n+/)) {
    const shared = [...terms(sentence)].filter(word => message.has(word)).length;
    if (shared > best.shared) best = { sentence: sentence.trim(), shared };
  }
  return best;
}

/**
 * At most one held item for this turn. An item asked about in the last two
 * hours comes first (his reply may settle it); otherwise the one whose
 * original sentence shares at least two words with what he just said.
 * Only event-backed pointers are used; capture-backed ones expire as before.
 */
export function selectReviewCheck(
  message: string, store: IntelligenceEventStore, now = new Date(), paths: MemoryPaths = memoryPaths(),
): ReviewCheck | null {
  const items = pendingMemoryReviews(paths);
  if (!items.length) return null;
  const said = terms(message);
  const asked = (item: PendingMemoryReview) => item.askedAt ? now.getTime() - Date.parse(item.askedAt) : Infinity;
  const awaiting = items
    .filter(item => asked(item) <= REVIEW_AWAITING_HOURS * 3_600_000)
    .sort((a, b) => asked(a) - asked(b))[0];
  if (awaiting) {
    const original = originalText(awaiting, store);
    if (original) return { review: awaiting, excerpt: (bestSentence(original, said).sentence || original).slice(0, 220), mode: "awaiting" };
  }
  let pick: ReviewCheck | null = null;
  let pickShared = 1;
  for (const item of items) {
    if (asked(item) < REVIEW_ASK_COOLDOWN_DAYS * DAY) continue;
    const original = originalText(item, store);
    if (!original) continue;
    const best = bestSentence(original, said);
    if (best.shared > pickShared) {
      pick = { review: item, excerpt: best.sentence.slice(0, 220), mode: "ask" };
      pickShared = best.shared;
    }
  }
  return pick;
}

/** What the answer is told. Never a fact: his past words, to check in one line. */
export function reviewCheckBrief(check: ReviewCheck): string {
  const { review, excerpt } = check;
  const when = review.createdAt.slice(0, 10);
  const why = review.reason === "possible_conflict"
    ? "it may contradict what memory currently says"
    : "it is about a person, which is never saved without his OK";
  const tools = `If his reply confirms or corrects it, call remember with action="confirm", match="${review.id}" and text = one self-contained note in his terms (the corrected version if he corrected it). If he says it's wrong or no longer true, call remember with action="dismiss", match="${review.id}".`;
  if (check.mode === "awaiting") {
    return [
      `Held memory you already asked him about (${when}, his words: "${excerpt}").`,
      `If this message answers it, settle it. ${tools} If it doesn't, leave it: don't ask again and don't mention it.`,
    ].join(" ");
  }
  return [
    `Held memory, not saved because ${why}. On ${when} he said: "${excerpt}".`,
    "It bears on this turn. If it fits, check it with him in one short, natural line inside your answer (e.g. \"still the case that …?\"). Never state it as a fact, never explain memory, and skip it entirely if the moment is wrong.",
    tools,
  ].join(" ");
}

/** Record that Flyd raised this item, starting the cooldown. */
export function markReviewAsked(id: string, now = new Date(), paths: MemoryPaths = memoryPaths()): void {
  const items = pendingMemoryReviews(paths);
  if (!items.some(item => item.id === id)) return;
  writePendingMemoryReviews(items.map(item => item.id === id ? { ...item, askedAt: now.toISOString() } : item), paths);
}

/**
 * George confirmed (or corrected) a held item: save his version as
 * user-confirmed, archive what it replaces if it was held as a conflict,
 * and drop the pointer.
 */
export function confirmReview(id: string, text: string, paths: MemoryPaths = memoryPaths(), now = new Date()): { status: "saved" | "missing" | "rejected"; detail?: string } {
  const items = pendingMemoryReviews(paths);
  const review = items.find(item => item.id === id);
  if (!review) return { status: "missing" };
  const note = text.trim();
  if (!note) return { status: "rejected", detail: "a confirmed memory needs its text" };
  const ops: Parameters<typeof applyMemoryOps>[0] = [];
  if (review.reason === "possible_conflict") {
    const key = factKey(note);
    for (const entry of key ? readMemoryEntries(paths, false) : []) {
      if (entry.section === review.section && factKey(entry.text) === key && entry.text.toLowerCase() !== note.toLowerCase()) {
        ops.push({ op: "archive", id: entry.id, reason: "superseded by George's confirmation", userConfirmed: true });
      }
    }
  }
  ops.push({ op: "add", section: review.section, text: note, userConfirmed: true, sources: [review.sourceRef, "user:confirmed-held-review"] });
  const result = applyMemoryOps(ops, { paths, now });
  if (!result.added) return { status: "rejected", detail: result.rejected.join("; ") || "not added" };
  writePendingMemoryReviews(items.filter(item => item.id !== id), paths);
  return { status: "saved" };
}

/** George said it's wrong or no longer true: drop the pointer. His original message is untouched. */
export function dismissReview(id: string, paths: MemoryPaths = memoryPaths()): boolean {
  const items = pendingMemoryReviews(paths);
  if (!items.some(item => item.id === id)) return false;
  writePendingMemoryReviews(items.filter(item => item.id !== id), paths);
  return true;
}

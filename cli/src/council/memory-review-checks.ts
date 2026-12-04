// Held memories, used instead of stored.
//
// The write gate holds two kinds of note for George instead of saving them:
// facts about people and notes that may contradict what memory says. Each is
// kept only as a pointer to the message where he said it, and expires after
// 60 days. Rather than ask him to review a queue, Flyd checks one in passing
// when a later conversation touches it: one short line, never stated as fact.
// His answer saves it (as user-confirmed) or drops it. Unanswered items are
// not asked again for a cooldown period and still expire on their own.
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import {
  applyMemoryOps, clearMemoryVeto, memoryPaths, pendingMemoryReviews, readMemoryEntries, writePendingMemoryReviews,
  type MemoryPaths, type PendingMemoryReview,
} from "./memory-store.js";
import { factKey, splitSentences } from "./memory-write-gate.js";

/** How long after asking before the same item may be raised again. */
export const REVIEW_ASK_COOLDOWN_DAYS = 14;
/** How long an asked question stays open for his reply in the next turns. */
export const REVIEW_AWAITING_HOURS = 2;

export interface ReviewCheck {
  review: PendingMemoryReview;
  /** His own sentence the held note came from (or his whole message, capped, for older pointers). */
  excerpt: string;
  /** When he said it (the original message's time, not when it was held). */
  saidAt: string;
  /** "ask": raise it now. "awaiting": already asked; settle it if this message answers. */
  mode: "ask" | "awaiting";
}

const STOP = new Set(["the", "and", "for", "but", "with", "that", "this", "there", "then", "they", "them", "what", "when", "where", "which", "from", "about", "into", "have", "has", "had", "been", "does", "did", "will", "would", "could", "should", "can", "are", "was", "were", "you", "your", "our", "his", "her", "she", "him", "its", "not", "just", "also", "like", "really", "think", "know", "want", "need", "going", "get", "got", "yes", "yeah", "okay", "flyd", "george", "today", "now"]);
const terms = (value: string): Set<string> =>
  new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length >= 3 && !STOP.has(word)));

const DAY = 86_400_000;

/** The user's own words behind a held pointer, and when he said them; null if the original is gone. */
function original(review: PendingMemoryReview, store: IntelligenceEventStore): { text: string; at: string } | null {
  const ref = review.sourceRef.replace(/^j:/, "event:");
  const event = store.getByEventReference(ref);
  if (!event || event.erased || event.redacted || !["chat.cognition", "conversation.import"].includes(event.sourceId)) return null;
  const user = (event.payload?.conversation as { user?: unknown } | undefined)?.user;
  return typeof user === "string" && user.trim() ? { text: user, at: event.capturedAt } : null;
}

/**
 * The part of his message that was held. Pointers record the sentence index;
 * older ones without it use the whole message (capped) rather than guessing
 * a sentence, which could ask about something else entirely.
 */
function heldExcerpt(review: PendingMemoryReview, text: string): string {
  const sentences = splitSentences(text);
  const chosen = review.sentence !== undefined && review.sentence >= 0 && review.sentence < sentences.length
    ? sentences[review.sentence]
    : text.trim();
  return chosen.length > 280 ? chosen.slice(0, 279) + "…" : chosen;
}

const shared = (a: string, b: Set<string>): number => [...terms(a)].filter(word => b.has(word)).length;

/**
 * At most one held item for this turn. An item asked about in the last two
 * hours comes first (his reply may settle it); otherwise the one whose held
 * sentence shares at least two words with what he just said.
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
    const source = original(awaiting, store);
    if (source) return { review: awaiting, excerpt: heldExcerpt(awaiting, source.text), saidAt: source.at, mode: "awaiting" };
  }
  let pick: ReviewCheck | null = null;
  let pickShared = 1;
  for (const item of items) {
    if (asked(item) < REVIEW_ASK_COOLDOWN_DAYS * DAY) continue;
    const source = original(item, store);
    if (!source) continue;
    const excerpt = heldExcerpt(item, source.text);
    const overlap = shared(excerpt, said);
    if (overlap > pickShared) {
      pick = { review: item, excerpt, saidAt: source.at, mode: "ask" };
      pickShared = overlap;
    }
  }
  return pick;
}

/**
 * Did the emitted answer actually check the held item? Flyd may skip it when
 * the moment is wrong; only a visible question about it starts the cooldown
 * and the window in which his reply can settle it.
 */
export function answerAskedAbout(check: ReviewCheck, answer: string): boolean {
  const excerptTerms = terms(check.excerpt);
  return answer.split(/(?<=[.!?])\s+|\n+/).some(sentence =>
    sentence.includes("?") && shared(sentence, excerptTerms) >= Math.min(2, excerptTerms.size));
}

/** What the answer is told. Never a fact: his past words, to check in one line. */
export function reviewCheckBrief(check: ReviewCheck): string {
  const { review, excerpt } = check;
  const when = check.saidAt.slice(0, 10);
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
 * user-confirmed, then archive what it replaces if it was held as a
 * conflict, and drop the pointer. Nothing is archived unless his version is
 * in memory first, so a refused save can never leave memory with neither.
 */
/** A model's proposed memory text is not proof George confirmed it.
 * Confirmation must follow a question Flyd actually emitted and a direct
 * user reply this turn. Novel details must be in that reply, not invented
 * by the model. No userMessage means no confirmation authority. */
function reviewReplyAuthorized(
  review: PendingMemoryReview, userMessage: string | undefined, action: "confirm" | "dismiss",
  now: Date, originalText: string,
  proposed?: string,
): boolean {
  if (!userMessage?.trim() || !review.askedAt) return false;
  const age = now.getTime() - Date.parse(review.askedAt);
  if (!Number.isFinite(age) || age < 0 || age > REVIEW_AWAITING_HOURS * 3_600_000) return false;
  const words = userMessage.trim();
  const yes = /^(?:yes|yeah|yep|yup|correct|exactly|right|indeed|that's right|that is right|sure|affirmative)\b/i;
  const correction = /^(?:no[, ]|nope\b|actually\b|not quite\b|it(?:'s| is) (?:now|actually)\b|yes,? but\b)/i;
  const dismiss = /^(?:no\b|nope\b|not true\b|incorrect\b|wrong\b|forget (?:that|it)\b|dismiss\b|drop (?:that|it)\b)/i;
  if (action === "dismiss") return dismiss.test(words);
  if (!(yes.test(words) || correction.test(words))) return false;
  const note = proposed?.trim() ?? "";
  if (!note) return false;
  const oldTerms = terms(originalText), replyTerms = terms(words);
  const novel = [...terms(note)].filter(term => !oldTerms.has(term));
  return novel.every(term => replyTerms.has(term));
}

export function confirmReview(id: string, text: string, paths: MemoryPaths = memoryPaths(), now = new Date(), userMessage?: string): { status: "saved" | "missing" | "rejected"; detail?: string } {
  const items = pendingMemoryReviews(paths);
  const review = items.find(item => item.id === id);
  if (!review) return { status: "missing" };
  const originalStore = new IntelligenceEventStore();
  let excerpt = "";
  try {
    const source = original(review, originalStore);
    if (!source) return { status: "rejected", detail: "original user message was erased or unavailable" };
    excerpt = heldExcerpt(review, source.text);
  } finally { originalStore.close(); }
  if (!reviewReplyAuthorized(review, userMessage, "confirm", now, excerpt, text))
    return { status: "rejected", detail: "no verified recent affirmative/corrective reply supports this memory" };
  const note = text.replace(/\s+/g, " ").trim();
  if (!note) return { status: "rejected", detail: "a confirmed memory needs its text" };
  const already = readMemoryEntries(paths, false).some(entry => entry.text.toLowerCase() === note.toLowerCase());
  if (!already) {
    const added = applyMemoryOps([{ op: "add", section: review.section, text: note, userConfirmed: true, sources: [review.sourceRef, "user:confirmed-held-review"] }], { paths, now });
    if (!added.added) return { status: "rejected", detail: added.rejected.join("; ") || "not added" };
  }
  // A failed save MUST NOT remove an earlier veto. Direct, verified user
  // confirmation is independent authority only after the save succeeds.
  clearMemoryVeto(note, paths);
  if (review.reason === "possible_conflict") {
    const key = factKey(note);
    const superseded = (key ? readMemoryEntries(paths, false) : []).filter(entry =>
      entry.section === review.section && factKey(entry.text) === key && entry.text.toLowerCase() !== note.toLowerCase());
    if (superseded.length) {
      applyMemoryOps(superseded.map(entry => ({ op: "archive" as const, id: entry.id, reason: "superseded by George's confirmation", userConfirmed: true })), { paths, now });
    }
  }
  writePendingMemoryReviews(pendingMemoryReviews(paths).filter(item => item.id !== id), paths);
  return { status: "saved" };
}

/** George said it's wrong or no longer true: drop the pointer. His original message is untouched. */
export function dismissReview(id: string, paths: MemoryPaths = memoryPaths(), now = new Date(), userMessage?: string): boolean {
  const items = pendingMemoryReviews(paths);
  const review = items.find(item => item.id === id);
  if (!review) return false;
  const store = new IntelligenceEventStore();
  let excerpt = "";
  try {
    const source = original(review, store);
    if (!source) return false;
    excerpt = heldExcerpt(review, source.text);
  } finally { store.close(); }
  if (!reviewReplyAuthorized(review, userMessage, "dismiss", now, excerpt)) return false;
  writePendingMemoryReviews(items.filter(item => item.id !== id), paths);
  return true;
}

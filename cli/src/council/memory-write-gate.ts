import type { StoredEvent } from "../intelligence/event-store.js";
import type { MemoryEntry, MemoryOp } from "./memory-store.js";

/** Conservative reversible-write classifier: no authority granted to future actions. */
export interface CurationWriteDecision {
  decision: "safe_add" | "hold";
  reason: "new_grounded_reversible_fact" | "not_additive" | "protected_personal_or_people_page"
    | "sensitive_or_external_effect" | "missing_original_source"
    | "insufficient_original_support" | "possible_conflict";
  evidenceRef?: string;
}

const SAFE_SECTIONS = new Set(["Facts", "Decisions"]);
// Whole words only: short words such as "son" or "visa" must not match inside other words.
const SENSITIVE = /\b(?:medical|health|therapy|medication|prescription|password|credential|token|secret|bank|account number|income|salary|debt|card number|address|legal|lawsuit|immigration|citizenship|visa|sex|sexual|religion|religious|vot(?:e|es|ed|ing)|wife|husband|partner|girlfriend|boyfriend|son|daughter|sister|brother|father|mother|relationship|sick|illness|cancer|surgery|hospital|clinic|doctor|disorder|rehab|addict(?:ed|ion)?|divorce[ds]?|separated|dating|affair|lawyer|attorney|sued|police|arrest(?:ed)?|gay|lesbian|bisexual|transgender|church|mosque|disabilit(?:y|ies)|disabled|adhd|autism|autistic|dementia|grief|grieving|funeral|suicid\w*|overdose)\b/i;
// Stems: match any word that starts with these letters (e.g. pregnant, political, therapist).
const SENSITIVE_STEM = /\b(?:diagnos|pregnan|politic|therap|psych|depress|anxiet|anxious|medicat|miscarr|infertil|mental|chemo|bankrupt|lawsuit|religio)\w*/i;
// Third-person pronouns mean the note is about a person, which is never a safe automatic Fact.
const PERSON_PRONOUN = /\b(?:he|she|him|her|his|hers|himself|herself)\b/i;
const NEGATION = /\b(?:not|no|never|none|nobody|nothing|neither|nor|without|cannot)\b|n't\b/i;
const EFFECTS = /\b(?:(?:send|sending|sent|emailed|messaged)\s+(?:an?\s+)?(?:email|message)?|paid|charged|transferred money|published|deleted|removed access|account closed|booked|signed|spent)\b/i;
const PERSONAL_SUBJECT = /^(?:George\b|He\b|She\b|My\b|[A-Z][a-z]+\s+[A-Z][a-z]+\s+(?:is|has|works|lives|wants|likes|prefers)\b)/;
const CHANGE = /\b(?:changed|changes|now|instead|previously|formerly|no longer|moved|switched|replaced|revised|updated|different|used to)\b/i;
const MONEY = /(?:\$\s?\d|\b(?:USD|SGD|IDR|Rp|rupiah|dollars?)\s?\d)/i;
const STOP = new Set(["the", "this", "that", "there", "then", "they", "them", "what", "when", "where", "which", "with", "from", "because", "about", "into", "have", "been", "does", "will", "would", "could", "should", "george", "flyd", "says", "said", "used", "their", "your", "ours", "always", "now", "are", "was"]);
const words = (value: string): string[] =>
  [...new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => word.length >= 4 && !STOP.has(word)))];

/** Treat "uses"/"use" and "visit"/"visiting" as the same word, but not "confirmed"/"cancelled". */
const plain = (word: string): string => word.length > 3 && !word.endsWith("ss") ? word.replace(/s$/, "") : word;
const sameWord = (a: string, b: string): boolean =>
  plain(a) === plain(b) ||
  (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5) && Math.abs(a.length - b.length) <= 3);
/** Every token in a source sentence, so short forms ("use", "pc", "9am", "12") can be matched. */
const sourceTerms = (value: string): string[] => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const SHORT_STOP = new Set(["a", "an", "the", "is", "am", "are", "was", "be", "in", "on", "at", "to", "of", "for", "and", "or", "by", "as", "it", "its", "we", "i", "us", "our", "my", "so", "do", "has", "had", "have", "per", "via", "all", "any", "too", "yet", "but", "now", "out", "up"]);
/**
 * Words a summary most often gets wrong and the four-letter filter drops:
 * every number ("12", "9am", "2026") and every other short word ("mac", "pc").
 */
const exactTerms = (value: string): string[] =>
  [...new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => /\d/.test(word) || (word.length <= 3 && !SHORT_STOP.has(word))))];

/** Split an original message into sentences (shared with the held-memory checks). */
export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map(sentence => sentence.trim()).filter(Boolean);
}

/** Capitalised words that start People entries but are not names. */
const NOT_NAMES = new Set(["The", "A", "An", "My", "His", "Her", "Their", "Our", "Your", "This", "That", "These", "Those", "He", "She", "They", "George", "Old", "New", "Mr", "Mrs", "Ms", "Dr", "Pak", "Bu", "Ibu", "Mbak", "Mas", "Bapak", "Uncle", "Aunt", "Auntie", "Cousin"]);

/** First real name in each People entry, kept with its capital: "Made" is a name, "made" is not. */
function knownPeople(existing: readonly MemoryEntry[]): Set<string> {
  const names = new Set<string>();
  for (const item of existing) {
    if (item.section.toLowerCase() !== "people") continue;
    for (const token of item.text.match(/\b[A-Z][\p{L}'-]{1,30}/gu) ?? []) {
      const name = token.replace(/'s$/, "");
      if (NOT_NAMES.has(name)) continue;
      names.add(name);
      break;
    }
  }
  return names;
}

/**
 * A source sentence supports the note only when every content word of the note appears in
 * that one sentence and both say the same thing about negation. Sharing a few words is not
 * support: "should not join" and "wants to join" share the words but say the opposite.
 */
function sentenceSupports(note: string, original: string): boolean {
  const noteWords = words(note);
  const exact = exactTerms(note);
  if (noteWords.length + exact.length < 2) return false;
  const noteNegated = NEGATION.test(note);
  for (const sentence of splitSentences(original)) {
    const sourceWords = sourceTerms(sentence);
    if (!noteWords.every(word => sourceWords.some(other => sameWord(word, other)))) continue;
    if (!exact.every(word => sourceWords.includes(word))) continue;
    if (NEGATION.test(sentence) === noteNegated) return true;
  }
  return false;
}

export function factKey(value: string): string | null {
  const normalized = value.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  const match = normalized.match(/^(.{3,75}?)\s+(is|was|are|were|has|have|uses|prefers|wants|needs|lives|works|costs|starts|ends|runs|owns)\b/u);
  if (!match) return null;
  return match[1].trim() + ":" + match[2].replace(/^(was|were)$/, "is").replace(/^are$/, "is");
}

function canonicalRef(ref: string): string | null {
  if (/^event:(?:\d+|[0-9a-f-]{36})$/i.test(ref)) return ref;
  if (/^j:[0-9a-f-]{36}$/i.test(ref)) return "event:" + ref.slice(2);
  return null;
}

/** Source identity and original user speech must support a reversible addition. */
export function assessCurationWrite(
  op: MemoryOp,
  existing: readonly MemoryEntry[],
  lookup: (ref: string) => StoredEvent | null,
  readCapture?: (ref: string) => string | null,
): CurationWriteDecision {
  if (op.op !== "add") return { decision: "hold", reason: "not_additive" };
  if (!SAFE_SECTIONS.has(op.section)) return { decision: "hold", reason: "protected_personal_or_people_page" };
  const text = op.text?.trim() ?? "";
  if (!text || text.length > 220 || SENSITIVE.test(text) || SENSITIVE_STEM.test(text) || EFFECTS.test(text) || MONEY.test(text)) {
    return { decision: "hold", reason: "sensitive_or_external_effect" };
  }
  if (PERSONAL_SUBJECT.test(text) || PERSON_PRONOUN.test(text)) return { decision: "hold", reason: "protected_personal_or_people_page" };
  const people = knownPeople(existing);
  if (people.size && (text.match(/\b[A-Z][\p{L}'-]{1,30}/gu) ?? []).some(word => people.has(word.replace(/'s$/, "")))) {
    return { decision: "hold", reason: "protected_personal_or_people_page" };
  }
  if (CHANGE.test(text)) return { decision: "hold", reason: "possible_conflict" };
  const key = factKey(text);
  if (key && existing.some(item => {
    const theirs = factKey(item.text);
    return theirs === key && item.text.toLowerCase() !== text.toLowerCase();
  })) return { decision: "hold", reason: "possible_conflict" };
  const sources = Array.isArray(op.sources) ? op.sources : [];
  let hadOriginal = false;
  for (const source of sources.slice(0, 12)) {
    const ref = typeof source === "string" ? canonicalRef(source) : null;
    let user: unknown;
    if (ref) {
      const event = lookup(ref);
      if (!event || event.erased || event.redacted ||
          !["chat.cognition", "conversation.import"].includes(event.sourceId)) continue;
      user = (event.payload?.conversation as { user?: unknown } | undefined)?.user;
    } else if (typeof source === "string" && /^cap:[a-zA-Z0-9_-]{3,150}$/.test(source)) {
      // Captures are separately user-authored originals, not assistant claims.
      // The caller verifies the file provenance is not "outside".
      user = readCapture?.(source);
    }
    if (typeof user !== "string" || !user.trim()) continue;
    hadOriginal = true;
    if (sentenceSupports(text, user)) {
      return { decision: "safe_add", reason: "new_grounded_reversible_fact", evidenceRef: ref ?? source };
    }
  }
  return { decision: "hold", reason: hadOriginal ? "insufficient_original_support" : "missing_original_source" };
}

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
const SENSITIVE = /\b(?:diagnos(?:is|ed)|medical|health|therapy|medication|prescription|password|credential|token|secret|bank|account number|income|salary|debt|card number|address|legal|lawsuit|immigration|citizenship|visa|pregnan|sex life|religion|politic|vot(?:e|ing)|wife|husband|partner|girlfriend|boyfriend|son|daughter|sister|brother|father|mother|relationship)\b/i;
const EFFECTS = /\b(?:(?:send|sending|sent|emailed|messaged)\s+(?:an?\s+)?(?:email|message)?|paid|charged|transferred money|published|deleted|removed access|account closed|booked|signed|spent)\b/i;
const PERSONAL_SUBJECT = /^(?:George\b|He\b|She\b|My\b|[A-Z][a-z]+\s+[A-Z][a-z]+\s+(?:is|has|works|lives|wants|likes|prefers)\b)/;
const CHANGE = /\b(?:changed|changes|now|instead|previously|formerly|no longer|moved|switched|replaced|revised|updated|different|used to)\b/i;
const MONEY = /(?:\$\s?\d|\b(?:USD|SGD|IDR|Rp|rupiah|dollars?)\s?\d)/i;
const STOP = new Set(["the", "this", "that", "there", "then", "they", "them", "what", "when", "where", "which", "with", "from", "because", "about", "into", "have", "been", "does", "will", "would", "could", "should", "george", "flyd", "says", "said", "used", "their", "your", "ours", "always", "now", "are", "was"]);
const words = (value: string): string[] =>
  [...new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => word.length >= 4 && !STOP.has(word)))];

function factKey(value: string): string | null {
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
  if (!text || text.length > 220 || SENSITIVE.test(text) || EFFECTS.test(text) || MONEY.test(text)) {
    return { decision: "hold", reason: "sensitive_or_external_effect" };
  }
  if (PERSONAL_SUBJECT.test(text)) return { decision: "hold", reason: "protected_personal_or_people_page" };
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
    const originalWords = new Set(words(user));
    const candidateWords = words(text);
    const shared = candidateWords.filter(word => originalWords.has(word)).length;
    if (candidateWords.length && shared >= Math.min(2, candidateWords.length)) {
      return { decision: "safe_add", reason: "new_grounded_reversible_fact", evidenceRef: ref ?? source };
    }
  }
  return { decision: "hold", reason: hadOriginal ? "insufficient_original_support" : "missing_original_source" };
}

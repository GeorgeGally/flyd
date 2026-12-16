import { createHash, randomUUID } from "node:crypto";
import { assessCurationWrite, splitSentences } from "./memory-write-gate.js";
import { canStandFor, type ChatTurn } from "./memory-own-words.js";
import { effectiveLegacyClaim, effectiveLegacyText, isGovernedLegacyFact, readEffectiveKnowledge } from "../cognition/effective-knowledge.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath, type StoredEvent } from "../intelligence/event-store.js";
import type { EffectiveKnowledge } from "../cognition/effective-knowledge.js";
import { groundedProperty } from "../cognition/knowledge-facts.js";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FLYD_DIR, RAW_DIR } from "../lib/config.js";
import { parse as parseFrontmatter } from "../lib/frontmatter.js";

// Tiered, curated memory (after firstmate's stow tiers and Letta's core vs
// deferred memory). Scripts own the mechanics here; the Archivist only
// proposes operations.
//
//   USER.md            who George is — pinned, never decays (lib/user-profile.ts)
//   MEMORY.md          standing facts, decisions, commitments — always in context
//     - aging:      <!--a:YYYY-MM-DD--> must be re-proven within 30 days
//     - perishable: <!--p:YYYY-MM-DD--> names its own expiry; stale after 7 days
//   memory/YYYY-MM-DD.md  daily notes — searched on demand, never injected
//   memory-archive.md     cold tier — retired entries with provenance, never deleted

export type Tier = "aging" | "perishable" | "pinned";

/** "Shipped" holds dated notes of fixes and finished work: what got done, not a lesson and not how he is ("Lately"). */
export const MEMORY_SECTIONS = ["Who he is", "Lately", "Shipped", "Commitments", "Decisions", "Projects", "People", "Facts"] as const;
export type MemorySection = (typeof MEMORY_SECTIONS)[number];

export interface MemoryEntry {
  id: string;
  section: string;
  text: string;
  tier: Tier;
  /** Last-reinforced local date, YYYY-MM-DD. */
  date: string;
}

export interface MemoryPaths {
  memory: string;
  archive: string;
  dailyDir: string;
  sources: string;
}

export function memoryPaths(dir = process.env.FLYD_MEMORY_DIR?.trim() || FLYD_DIR): MemoryPaths {
  return {
    memory: join(dir, "MEMORY.md"),
    archive: join(dir, "memory-archive.md"),
    dailyDir: join(dir, "memory"),
    sources: join(dir, "memory-sources.json"),
  };
}

export const AGING_DAYS = 30;
export const PERISHABLE_DAYS = 7;
// Enduring identity and relationships are still revisable on contradiction,
// but lack of fresh mention alone is not evidence they became false.
export const ENDURING_MEMORY_SECTIONS = new Set(["Who he is", "People"]);
/** Hard ceiling so MEMORY.md stays a map, not a journal. */
export const MEMORY_BUDGET_CHARS = 16_000;

/**
 * "Shipped" is history the repos also keep, and it grows every day: under one shared budget it
 * filled half the file and pushed out Facts, Decisions and who George is. It keeps its own share.
 */
export const SHIPPED_BUDGET_CHARS = 3_000;

/** Under budget pressure, what a friend would forget first: project detail before who George is. */
const EVICTION_ORDER = ["Shipped", "Projects", "Facts", "Decisions", "Commitments", "Lately", "People", "Who he is"];

export function localDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function entryId(text: string): string {
  return createHash("sha1").update(text.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex").slice(0, 6);
}

const ENTRY = /^- (.+?)\s*<!--([apu]):(\d{4}-\d{2}-\d{2})-->\s*$/;

export function parseMemory(text: string): MemoryEntry[] {
  const entries: MemoryEntry[] = [];
  let section = "Facts";
  for (const line of text.split("\n")) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      section = heading[1];
      continue;
    }
    const entry = line.match(ENTRY);
    if (entry) {
      entries.push({ id: entryId(entry[1]), section, text: entry[1], tier: entry[2] === "p" ? "perishable" : entry[2] === "u" ? "pinned" : "aging", date: entry[3] });
    }
  }
  return entries;
}

export function renderMemory(entries: MemoryEntry[]): string {
  const sections = [...MEMORY_SECTIONS, ...new Set(entries.map((entry) => entry.section).filter((name) => !(MEMORY_SECTIONS as readonly string[]).includes(name)))];
  const body = sections.flatMap((section) => {
    const inSection = entries.filter((entry) => entry.section === section);
    if (inSection.length === 0) return [];
    return [`## ${section}`, ...inSection.map((entry) => `- ${entry.text} <!--${entry.tier === "perishable" ? "p" : entry.tier === "pinned" ? "u" : "a"}:${entry.date}-->`), ""];
  });
  return [
    "# Flyd memory",
    "",
    "<!-- Curated by Flyd's Librarian. Standing facts, decisions, and commitments about George's world.",
    "Edit freely; the markers record tier and last-confirmed date. Retired entries go to memory-archive.md. -->",
    "",
    ...body,
  ].join("\n").replace(/\n+$/, "\n");
}

/** Librarian j:<UUID> is the canonical chat event's original UUID, not a
 * separate permission to retain content after chat.cognition erasure. */
function canonicalOriginalReference(ref: string): string | null {
  if (ref.startsWith("event:")) return ref;
  if (/^j:[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(ref)) return "event:" + ref.slice(2);
  return null;
}

/** Older JSONL journal ids were not canonical UUIDs. No stable source
 * survives those entries after chat-source erasure, so treat them as at-risk
 * instead of mistaking them for independent authored evidence. */
function legacyJournalSource(ref: string): boolean {
  return /^j:[a-zA-Z0-9._:-]{1,150}$/.test(ref) && canonicalOriginalReference(ref) === null;
}

/** Whether everything behind a line is original chat, so that erasing the chat must take the line too. */
const restsOnOriginals = (refs: string[]): boolean =>
  refs.length > 0 && refs.every(ref => canonicalOriginalReference(ref) !== null || legacyJournalSource(ref));

/** The same chat up to a message, oldest first, so a short answer can be read with its question. */
export function chatBefore(store: IntelligenceEventStore, event: StoredEvent): ChatTurn[] {
  return store.conversationWindow(event.sequence, 10).filter(turn => turn.sequence < event.sequence).flatMap(turn => {
    const said = turn.payload?.conversation as { user?: unknown; assistant?: unknown } | undefined;
    return typeof said?.user === "string" ? [{ user: said.user, assistant: typeof said.assistant === "string" ? said.assistant : "" }] : [];
  });
}

/** A retired line in memory-archive.md. The text may itself hold a dash, so the section is the last part before the tier. */
const ARCHIVED = /^- (.+) — ([^—,\n]+), (aging|perishable|pinned), last confirmed (\d{4}-\d{2}-\d{2})/;

/** Whether one line's provenance still stands: machine claims backed only by chat originals need one of them intact. */
function refsSurvive(refs: string[], store: IntelligenceEventStore | null, unreadable: boolean): boolean {
  // Unsourced, user-edited, and independently sourced authorial text is
  // retained; a machine claim backed *only* by events fails closed.
  if (!refs.length) return true;
  // A store that will not open cannot show that chat was never erased.
  const revoked = unreadable || (!!store && store.latestTombstone("chat.cognition") !== null);
  const originalOnly = refs.every(ref => canonicalOriginalReference(ref) ||
    (legacyJournalSource(ref) && revoked));
  if (!originalOnly) return true;
  if (!store) return false;
  return refs.some(ref => {
    const id = canonicalOriginalReference(ref);
    if (!id) return false;
    const original = store.getByEventReference(id);
    return !!original && !original.erased && !original.redacted && !!original.payload;
  });
}

/** A revoked original must not be reintroduced by machine-curated legacy prose. */
export function survivingSourced<T>(
  lines: T[], refsOf: (line: T) => string[], store: IntelligenceEventStore | null,
  unreadable = !store,
): T[] {
  return lines.filter(line => refsSurvive(refsOf(line), store, unreadable));
}

/** What a merged line was made from: each original's id and own source refs (never text); null when never merged. */
const mergeKey = (id: string): string => `merge:${id}`;
function mergedFrom(sources: Record<string, string[]>, id: string): Array<{ id: string; refs: string[] }> | null {
  return sources[mergeKey(id)]?.map(part => ({ id: part.slice(0, part.indexOf("=")), refs: part.slice(part.indexOf("=") + 1).split(",").filter(Boolean) })) ?? null;
}

/** A merged line holds words from every original, so it stands only while each original's own sources do. */
const mergeIntact = (sources: Record<string, string[]>, id: string, store: IntelligenceEventStore | null, unreadable: boolean): boolean =>
  (mergedFrom(sources, id) ?? []).every(part => refsSurvive(part.refs, store, unreadable));

export function readMemoryEntries(paths = memoryPaths(), effective = true, snapshot?: EffectiveKnowledge): MemoryEntry[] {
  const entries = existsSync(paths.memory) ? parseMemory(readFileSync(paths.memory, "utf8")) : [];
  if (!effective || !entries.length) return entries;
  const sources = readSources(paths);
  const needsOriginals = entries.some(entry =>
    [sources[entry.id] ?? [], ...(mergedFrom(sources, entry.id) ?? []).map(part => part.refs)].some(restsOnOriginals));
  let store: IntelligenceEventStore | null = null;
  let unreadable = false;
  if (needsOriginals && existsSync(defaultIntelligenceDbPath())) {
    try { store = new IntelligenceEventStore(); } catch { unreadable = true; /* fail closed for event-only claims */ }
  }
  try {
    // Reuse the one canonical snapshot connection for both claims and source
    // validity when possible, instead of opening SQLite twice per turn.
    const view = snapshot ?? (unreadable ? undefined : readEffectiveKnowledge(store ?? undefined));
    const surviving = survivingSourced(entries, entry => sources[entry.id] ?? [], store, unreadable)
      .filter(entry => mergeIntact(sources, entry.id, store, unreadable));
    // Without a view no correction or retraction can be checked. Reading is all
    // this does, so hidden lines stay in the file.
    if (!view) return surviving.filter(entry => !groundedProperty(entry.text));
    return surviving
      .filter(entry => !isGovernedLegacyFact(entry.text, view) || effectiveLegacyClaim(entry.text, view))
      .map(entry => {
        const claim = effectiveLegacyClaim(entry.text, view);
        return claim ? { ...entry, text: effectiveLegacyText(entry.text, view), canonicalRef: `event:${claim.claimId}` } : entry;
      });
  } finally { store?.close(); }
}

/**
 * Remove only machine-curated entries whose *entire* surviving provenance was
 * the canonical event spine and whose originals are now erased/unavailable.
 * Does not touch authored/unsourced entries, mixed-source facts or the original
 * event history. Called by the Librarian's maintenance pass, not a prompt read.
 * This is one legacy-copies sweep component; archives/QMD/skills have their
 * own independent cleanup obligations and cannot be marked swept here.
 */
export function purgeRevokedCuratedMemory(
  store: IntelligenceEventStore, paths = memoryPaths(),
): number {
  if (!existsSync(paths.memory) || !existsSync(paths.sources)) return 0;
  const entries = readMemoryEntries(paths, false);
  const sources = readSources(paths);
  const remove = new Set<string>();
  const parts: Array<{ id: string; refs: string[] }> = [];
  for (const entry of entries) {
    const made = mergedFrom(sources, entry.id);
    if (made) {
      if (mergeIntact(sources, entry.id, store, false)) continue;
      remove.add(entry.id);
      parts.push(...made.filter(part => refsSurvive(part.refs, store, false)));
      continue;
    }
    const refs = sources[entry.id] ?? [];
    if (refs.length && !refsSurvive(refs, store, false)) remove.add(entry.id);
  }
  if (!remove.size) return 0;
  const archivedLines = existsSync(paths.archive) ? readFileSync(paths.archive, "utf8").split("\n") : [];
  const surviving = entries.filter(entry => !remove.has(entry.id));
  const brought: MemoryEntry[] = [];
  const count = remove.size;
  for (const part of parts) {
    if (surviving.some(item => item.id === part.id) || brought.some(item => item.id === part.id)) continue;
    const same = entries.find(item => item.id === part.id && remove.has(part.id));
    const line = same ? null : [...archivedLines].reverse().map(text => text.match(ARCHIVED)).find(match => match && entryId(match[1]!) === part.id);
    if (same) brought.push(same);
    else if (line) brought.push({ id: part.id, section: line[2]!, text: line[1]!, tier: line[3] as Tier, date: line[4]! });
    else continue;
    remove.delete(part.id);
    sources[part.id] = part.refs;
  }
  for (const id of remove) { delete sources[id]; delete sources[mergeKey(id)]; }
  for (const part of brought) delete sources[mergeKey(part.id)];
  // Atomic writes preserve all non-retracted user-edited/unsourced entries.
  // Erased material is removed, NEVER appended to memory-archive.md.
  atomicWrite(paths.memory, renderMemory([...surviving, ...brought]));
  atomicWrite(paths.sources, JSON.stringify(sources, null, 2) + "\n");
  return count;
}

/**
 * Scrub identifiable, provenance-linked retired memory lines after original
 * source revocation. Old archives without resolvable provenance remain
 * quarantined/legacy — never guess that a user-authored line can be deleted.
 */
export function purgeRevokedArchivedMemory(
  store: IntelligenceEventStore, paths = memoryPaths(),
): number {
  if (!existsSync(paths.archive) || !existsSync(paths.sources)) return 0;
  const sources = readSources(paths);
  const revokedChat = store.latestTombstone("chat.cognition") !== null;
  const lines = readFileSync(paths.archive, "utf8").split("\n");
  let removed = 0;
  const surviving = lines.filter(line => {
    const match = line.match(ARCHIVED);
    if (!match) return true;
    const refs = sources[entryId(match[1]!)] ?? [];
    if (!refs.length || !refs.every(ref => canonicalOriginalReference(ref) ||
      (legacyJournalSource(ref) && revokedChat))) return true;
    const originalSurvives = refs.some(ref => {
      const id = canonicalOriginalReference(ref);
      if (!id) return false;
      const evidence = store.getByEventReference(id);
      return !!evidence && !evidence.erased && !evidence.redacted && !!evidence.payload;
    });
    if (originalSurvives) return true;
    removed++;
    return false;
  });
  if (removed) atomicWrite(paths.archive, surviving.join("\n"));
  return removed;
}

/** Drop daily-note lines whose only provenance is chat that has since been erased. Unsourced lines and lines with another surviving source stay. */
export function purgeRevokedDailyNotes(store: IntelligenceEventStore, paths = memoryPaths()): number {
  if (!existsSync(paths.dailyDir)) return 0;
  let removed = 0;
  for (const file of readdirSync(paths.dailyDir).filter(name => name.endsWith(".md"))) {
    const path = join(paths.dailyDir, file);
    const lines = readFileSync(path, "utf8").split("\n");
    const kept = lines.filter(line => {
      if (!line.startsWith("- ")) return true;
      const refs = line.match(NOTE_SOURCES)?.[1]?.split(", ") ?? [];
      if (refsSurvive(refs, store, false)) return true;
      removed += 1;
      return false;
    });
    if (kept.length !== lines.length) atomicWrite(path, kept.join("\n"));
  }
  return removed;
}

function atomicWrite(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

/** Which originals each entry came from, by entry id. Read-only: for saying where a note came from. */
export function readMemorySources(paths = memoryPaths()): Record<string, string[]> {
  return readSources(paths);
}

function readSources(paths: MemoryPaths): Record<string, string[]> {
  try {
    return JSON.parse(readFileSync(paths.sources, "utf8")) as Record<string, string[]>;
  } catch {
    return {};
  }
}

/** Explicit user vetoes are opaque hashes, not another copy of private text.
 * They stop the Librarian from re-adding a rejected inference after curation. */
function memoryVetoHash(text: string): string {
  return createHash("sha256").update(text.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex");
}

function vetoPath(paths: MemoryPaths): string {
  return join(dirname(paths.sources), "memory-vetoes.json");
}

function readMemoryVetoes(paths: MemoryPaths): Set<string> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(vetoPath(paths), "utf8"));
    return new Set(Array.isArray(parsed)
      ? parsed.filter((hash): hash is string => typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash))
      : []);
  } catch { return new Set(); }
}

/** A later explicit "remember this" may override the exact previous veto. */
export function clearMemoryVeto(text: string, paths = memoryPaths()): void {
  const vetoes = readMemoryVetoes(paths);
  if (!vetoes.delete(memoryVetoHash(text))) return;
  atomicWrite(vetoPath(paths), JSON.stringify([...vetoes].sort()) + "\n");
}

const UNDO_LIMIT = 500;

export interface MemoryUndoReceipt {
  token: string;
  entryId: string;
  textDigest: string;
  createdAt: string;
  /** "stated": he said it in the chat and Flyd saved it there. "retired": a merge or an archive. Otherwise an automatic addition. */
  kind?: "stated" | "retired";
  /** Entries to bring back from memory-archive.md, by id: the receipt never holds their text. */
  restores?: string[];
  /** He has been told, or never needs to be. */
  told?: boolean;
}

/** A pending review contains NO inferred personal statement. COS can revisit
 * original evidence when permission/context makes that appropriate. */
export interface PendingMemoryReview {
  id: string;
  section: string;
  reason: "protected_personal_or_people_page" | "possible_conflict";
  sourceRef: string;
  createdAt: string;
  /** When Flyd last checked this with George in conversation (one ask, then a cooldown). */
  askedAt?: string;
  /** Index of the sentence in his original message that the held note came from. */
  sentence?: number;
}

/** The sentence of the original that shares most words with the held note (undefined if none do). */
function heldSentenceIndex(note: string, original: string): number | undefined {
  const words = (value: string) => new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length >= 3));
  const noteWords = words(note);
  let best: { index: number; shared: number } | undefined;
  splitSentences(original).forEach((sentence, index) => {
    const shared = [...words(sentence)].filter(word => noteWords.has(word)).length;
    if (shared > 0 && (!best || shared > best.shared)) best = { index, shared };
  });
  return best?.index;
}
function pendingMemoryReviewPath(paths: MemoryPaths): string {
  return join(dirname(paths.sources), "memory-review-pointers.json");
}
export function pendingMemoryReviews(paths = memoryPaths()): PendingMemoryReview[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(pendingMemoryReviewPath(paths), "utf8"));
    return Array.isArray(parsed)
      ? parsed.filter((x): x is PendingMemoryReview =>
          !!x && typeof x === "object" && typeof x.id === "string" &&
          /^[a-f0-9]{32}$/.test(x.id) && typeof x.sourceRef === "string" &&
          typeof x.section === "string" &&
          (x.reason === "protected_personal_or_people_page" || x.reason === "possible_conflict") &&
          typeof x.createdAt === "string").slice(-200)
      : [];
  } catch { return []; }
}

/** Rewrite the held-review list (used when George confirms, dismisses or is asked about one). */
export function writePendingMemoryReviews(items: PendingMemoryReview[], paths = memoryPaths()): void {
  atomicWrite(pendingMemoryReviewPath(paths), JSON.stringify(items.slice(-200), null, 2) + "\n");
}

/** Remove held source pointers after revocation, expiry or disappearance.
 * No inferred private statement is stored, and no re-review is possible
 * without a surviving permitted original. */
export function prunePendingMemoryReviews(
  store: IntelligenceEventStore, paths = memoryPaths(), rawDir = RAW_DIR, now = new Date(),
): number {
  const items = pendingMemoryReviews(paths);
  if (!items.length) return 0;
  const keep = items.filter(item => {
    const age = now.getTime() - Date.parse(item.createdAt);
    if (!Number.isFinite(age) || age > 60 * 86_400_000) return false;
    const canonical = canonicalOriginalReference(item.sourceRef);
    if (canonical) {
      const original = store.getByEventReference(canonical);
      return !!original && !original.erased && !original.redacted &&
        !!original.payload && ["chat.cognition", "conversation.import"].includes(original.sourceId);
    }
    if (/^cap:[a-zA-Z0-9_-]{3,150}$/.test(item.sourceRef)) {
      try {
        const raw = parseFrontmatter(readFileSync(join(rawDir, item.sourceRef.slice(4) + ".md"), "utf8"));
        return raw.metadata.source === "cli" && raw.metadata.provenance !== "outside";
      } catch { return false; }
    }
    return false;
  });
  if (keep.length !== items.length) {
    atomicWrite(pendingMemoryReviewPath(paths), JSON.stringify(keep, null, 2) + "\n");
  }
  return items.length - keep.length;
}

function memoryUndoPath(paths: MemoryPaths): string {
  return join(dirname(paths.sources), "memory-undo.json");
}

export function readMemoryUndoReceipts(paths: MemoryPaths): MemoryUndoReceipt[] {
  try {
    const data: unknown = JSON.parse(readFileSync(memoryUndoPath(paths), "utf8"));
    if (!Array.isArray(data)) return [];
    return data.filter((item): item is MemoryUndoReceipt => {
      if (!item || typeof item !== "object") return false;
      const x = item as Partial<MemoryUndoReceipt>;
      return typeof x.token === "string" && /^[0-9a-f-]{36}$/i.test(x.token) &&
        typeof x.entryId === "string" && /^[0-9a-f]{6}$/.test(x.entryId) &&
        typeof x.textDigest === "string" && /^[0-9a-f]{64}$/.test(x.textDigest) &&
        typeof x.createdAt === "string" &&
        (x.restores === undefined || Array.isArray(x.restores) && x.restores.every(id => /^[0-9a-f]{6}$/.test(String(id))));
    }).slice(-UNDO_LIMIT);
  } catch { return []; }
}

/** Note that he was told about these, so they are not mentioned again. */
export function markUndoReceiptsTold(tokens: readonly string[], paths = memoryPaths()): void {
  const history = readMemoryUndoReceipts(paths);
  if (!history.some(item => tokens.includes(item.token) && !item.told)) return;
  atomicWrite(memoryUndoPath(paths), JSON.stringify(history.map(item => tokens.includes(item.token) ? { ...item, told: true } : item), null, 2) + "\n");
}

/** Remembers, as an opaque hash, that he undid the retiring of this entry. */
const keepHash = (id: string): string => memoryVetoHash(`keep:${id}`);

/**
 * Bring back what a merge or an archive retired, from memory-archive.md. An
 * original erased since is gone from there too, so it cannot return. The
 * entries are then left alone by later automatic tidying.
 */
function undoRetirement(selected: MemoryUndoReceipt, history: MemoryUndoReceipt[], paths: MemoryPaths): { status: "undone" | "not_found" | "modified"; entryId?: string } {
  const entries = readMemoryEntries(paths, false);
  const sources = readSources(paths);
  const restores = selected.restores ?? [];
  const merged = entries.find(item => item.id === selected.entryId);
  // A merged line he has since edited or removed is his; leave it and its originals alone.
  if (!restores.includes(selected.entryId) && (!merged || merged.tier === "pinned" || memoryVetoHash(merged.text) !== selected.textDigest)) return { status: "modified" };
  const retired = new Map<string, MemoryEntry>();
  for (const line of existsSync(paths.archive) ? readFileSync(paths.archive, "utf8").split("\n") : []) {
    const match = line.match(ARCHIVED);
    if (!match || !restores.includes(entryId(match[1]!))) continue;
    retired.set(entryId(match[1]!), { id: entryId(match[1]!), section: match[2]!, text: match[1]!, tier: match[3] as Tier, date: localDay(new Date()) });
  }
  const back = [...retired.values()].filter(item => !entries.some(entry => entry.id === item.id));
  if (!back.length) return { status: "not_found" };
  const remaining = entries.filter(item => restores.includes(item.id) || item.id !== selected.entryId);
  if (!restores.includes(selected.entryId)) { delete sources[selected.entryId]; delete sources[mergeKey(selected.entryId)]; }
  const vetoes = readMemoryVetoes(paths);
  for (const id of restores) vetoes.add(keepHash(id));
  atomicWrite(vetoPath(paths), JSON.stringify([...vetoes].sort()) + "\n");
  atomicWrite(paths.memory, renderMemory([...remaining, ...back]));
  atomicWrite(paths.sources, JSON.stringify(sources, null, 2) + "\n");
  atomicWrite(memoryUndoPath(paths), JSON.stringify(history.filter(item => item.token !== selected.token), null, 2) + "\n");
  try { logMemoryUsage(paths, { action: "undo", at: new Date().toISOString() }); }
  catch { /* local metric best-effort */ }
  return { status: "undone", entryId: selected.entryId };
}

/**
 * Undo one automatic change. "latest" is the newest thing saved and "tidy" the
 * newest merge or archive, so a quiet tidy never hides what he was just told.
 *
 * Exact-content undo of one model-added local fact. Never rewrites user-owned
 * USER/TASTE, older edited entries, or the original source conversation.
 * Veto prevents the next Librarian cycle from restoring the rejected claim.
 */
export function undoCuratedAddition(token: string | "latest" | "tidy" = "latest", paths = memoryPaths()): {
  status: "undone" | "not_found" | "modified";
  entryId?: string;
} {
  const history = readMemoryUndoReceipts(paths);
  const newest = (retired: boolean) => [...history].reverse().find(item => (item.kind === "retired") === retired);
  const selected = token === "latest" ? newest(false) : token === "tidy" ? newest(true) : history.find(item => item.token === token);
  if (!selected) return { status: "not_found" };
  if (selected.kind === "retired") return undoRetirement(selected, history, paths);
  const entries = readMemoryEntries(paths, false);
  const entry = entries.find(item => item.id === selected.entryId);
  const sources = readSources(paths);
  const currentRefs = sources[selected.entryId] ?? [];
  // The user may have independently confirmed the same text after the
  // machine added it. That changes ownership even if the digest did not.
  if (!entry || memoryVetoHash(entry.text) !== selected.textDigest
    || selected.kind !== "stated" && (entry.tier === "pinned"
    || currentRefs.some(ref => ref.startsWith("user:explicit-")))
    || currentRefs.includes("user:explicit-correction")) return { status: "modified" };
  const remaining = entries.filter(item => item.id !== selected.entryId);
  delete sources[selected.entryId];
  const vetoes = readMemoryVetoes(paths);
  vetoes.add(selected.textDigest);
  // Commit the veto before the text disappears so curation cannot resurrect it.
  atomicWrite(vetoPath(paths), JSON.stringify([...vetoes].sort()) + "\n");
  atomicWrite(paths.memory, renderMemory(remaining));
  atomicWrite(paths.sources, JSON.stringify(sources, null, 2) + "\n");
  atomicWrite(memoryUndoPath(paths), JSON.stringify(history.filter(item => item.token !== selected.token), null, 2) + "\n");
  try { logMemoryUsage(paths, { action: "undo", at: new Date().toISOString() }); }
  catch { /* local metric best-effort */ }
  return { status: "undone", entryId: selected.entryId };
}

type MemoryUsageRecord =
  | { action: "curation"; at: string; added: number; held: Record<string, number> }
  | { action: "undo"; at: string };

function usagePath(paths: MemoryPaths): string {
  return join(dirname(paths.sources), "memory-write-usage.jsonl");
}

function logMemoryUsage(paths: MemoryPaths, record: MemoryUsageRecord): void {
  mkdirSync(dirname(usagePath(paths)), { recursive: true, mode: 0o700 });
  appendFileSync(usagePath(paths), JSON.stringify(record) + "\n", { encoding: "utf8", mode: 0o600 });
}

/** Aggregate LOCAL usage only: no original content, names, queries or evidence refs. */
export function memoryWriteUsage(paths = memoryPaths()): {
  passes: number; added: number; undos: number; held: Record<string, number>;
} {
  const summary = { passes: 0, added: 0, undos: 0, held: {} as Record<string, number> };
  let raw = "";
  try { raw = readFileSync(usagePath(paths), "utf8"); } catch { return summary; }
  for (const line of raw.trim().split("\n").slice(-10_000)) {
    try {
      const record = JSON.parse(line) as Partial<MemoryUsageRecord> & { held?: Record<string, unknown>; added?: number };
      if (record.action === "undo") { summary.undos++; continue; }
      if (record.action !== "curation") continue;
      summary.passes++;
      if (Number.isFinite(record.added)) summary.added += Math.max(0, record.added!);
      for (const [reason, count] of Object.entries(record.held ?? {})) {
        if (!/^[a-z_]{3,65}$/.test(reason) || typeof count !== "number" || !Number.isFinite(count)) continue;
        summary.held[reason] = (summary.held[reason] ?? 0) + Math.max(0, count);
      }
    } catch { /* torn line from a crash or old schema */ }
  }
  return summary;
}

function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);
}

export function staleEntries(entries: MemoryEntry[], now: Date): MemoryEntry[] {
  return entries.filter((entry) => memoryEntryIsStale(entry, now));
}

export function memoryEntryIsStale(entry: { date?: string; tier?: Tier; section?: string }, now: Date): boolean {
  if (entry.tier === "pinned" || entry.tier !== "perishable" && ENDURING_MEMORY_SECTIONS.has(entry.section ?? "")) return false;
  return !entry.date || !Number.isFinite(Date.parse(entry.date))
    || daysBetween(entry.date, localDay(now)) >= (entry.tier === "perishable" ? PERISHABLE_DAYS : AGING_DAYS);
}

export type MemoryOp =
  | { op: "add"; section: string; text: string; tier?: Tier; sources?: string[]; userConfirmed?: boolean }
  | { op: "update"; id: string; text: string; sources?: string[]; userConfirmed?: boolean }
  | { op: "reinforce"; id: string; sources?: string[] }
  | { op: "archive"; id: string; reason: string; userConfirmed?: boolean }
  /** Several entries that say much the same become one line; the originals go to the archive. */
  | { op: "merge"; ids: string[]; text: string }
  | { op: "daily_note"; text: string; sources?: string[] };

export interface ApplyReceipt {
  added: number;
  updated: number;
  reinforced: number;
  archived: number;
  merged: number;
  notes: number;
  rejected: string[];
  /** Opaque receipts for reverting what was saved, merged or retired. */
  undoTokens?: string[];
}

/**
 * Apply proposed operations. Unknown ids, empty text, and duplicates are
 * rejected rather than guessed; retiring an entry always archives it with
 * provenance. Entries left stale long past their clock retire on their own so
 * memory cannot grow without bound when curation stalls.
 */
export function applyMemoryOps(ops: MemoryOp[], options: {
  now?: Date; paths?: MemoryPaths; auto?: boolean; rawDir?: string;
  /** Keep undo receipts for a write he asked for. */
  undoable?: boolean;
  /** Do not tell him about these in chat. */
  quiet?: boolean;
  /** Entries may be merged because they are related, not only because they repeat each other. */
  mergeRelated?: boolean;
} = {}): ApplyReceipt {
  const now = options.now ?? new Date();
  const paths = options.paths ?? memoryPaths();
  const today = localDay(now);
  const entries = readMemoryEntries(paths,false);
  const knowledge = readEffectiveKnowledge();
  const sources = readSources(paths);
  const vetoes = readMemoryVetoes(paths);
  let vetoesChanged = false;
  const receipt: ApplyReceipt = { added: 0, updated: 0, reinforced: 0, archived: 0, merged: 0, notes: 0, rejected: [] };
  const automatic = options.auto === true;
  const originalStore = automatic ? new IntelligenceEventStore() : null;
  let mergeStore = null as IntelligenceEventStore | null;
  /** Where entries came from, by kind: erasing one kind must never leave its words in a line that also rests on another. */
  const evidenceKind = (refs: string[]): string => [...new Set(refs.map(ref => {
    const original = canonicalOriginalReference(ref);
    if (!original) return ref.split(":")[0]!;
    const store = originalStore ?? (mergeStore ??= new IntelligenceEventStore());
    return store.getByEventReference(original)?.sourceId ?? "missing";
  }))].sort().join("+");
  const readOriginalCapture = (ref: string): string | null => {
    if (!/^cap:[a-zA-Z0-9_-]{3,150}$/.test(ref)) return null;
    const file = join(options.rawDir ?? RAW_DIR, ref.slice(4) + ".md");
    if (!existsSync(file)) return null;
    try {
      const parsed = parseFrontmatter(readFileSync(file, "utf8"));
      if (parsed.metadata.provenance === "outside" || parsed.metadata.source !== "cli") return null;
      return parsed.body.slice(0, 2_500);
    } catch { return null; }
  };
  const undoReceipts: MemoryUndoReceipt[] = [];
  const heldPointers: PendingMemoryReview[] = [];
  const gateHolds: Record<string, number> = {};
  const archived: Array<{ entry: MemoryEntry; reason: string }> = [];
  const notes: string[] = [];
  const evict = (entry: MemoryEntry, reason: string) => {
    archived.push({ entry, reason });
    receipt.archived += 1;
    if (automatic || options.undoable) undoReceipts.push({
      token: randomUUID(), entryId: entry.id, textDigest: memoryVetoHash(entry.text),
      createdAt: now.toISOString(), kind: "retired", restores: [entry.id], told: true,
    });
  };
  const byId = () => new Map(entries.map((entry, index) => [entry.id, index]));
  const addSources = (id: string, more?: string[]) => {
    if (!more?.length) return;
    sources[id] = [...new Set([...(sources[id] ?? []), ...more])].slice(-12);
  };

  for (const op of ops) {
    if (automatic && op.op === "archive") {
      const entry = entries.find(item => item.id === op.id);
      const why = entry && vetoes.has(keepHash(entry.id)) ? "kept_apart_by_user"
        : entry && entry.tier !== "pinned" && memoryEntryIsStale(entry, now) ? "" : "not_stale";
      if (why) {
        gateHolds[why] = (gateHolds[why] ?? 0) + 1;
        receipt.rejected.push(`archive: automatic write held (${why})`);
        continue;
      }
    } else if (automatic && op.op !== "reinforce" && op.op !== "merge") {
      const gate = assessCurationWrite(op, entries, ref => originalStore?.getByEventReference(ref) ?? null, readOriginalCapture,
        event => originalStore ? chatBefore(originalStore, event) : []);
      if (gate.decision !== "safe_add") {
        gateHolds[gate.reason] = (gateHolds[gate.reason] ?? 0) + 1;
        if (op.op === "add" && (gate.reason === "protected_personal_or_people_page" || gate.reason === "possible_conflict")) {
          const evidence = (op.sources ?? []).find(ref => {
            if (typeof ref !== "string") return false;
            const canonical = canonicalOriginalReference(ref);
            if (canonical) {
              const original = originalStore?.getByEventReference(canonical);
              return !!original && !original.erased && !original.redacted &&
                ["chat.cognition", "conversation.import"].includes(original.sourceId) &&
                typeof (original.payload?.conversation as { user?: unknown } | undefined)?.user === "string";
            }
            return ref.startsWith("cap:") && readOriginalCapture(ref) !== null;
          });
          if (evidence) {
            // Which sentence of his message the held note came from: an index, never text,
            // so a later check asks about the right thing in a multi-sentence message.
            const canonical = canonicalOriginalReference(evidence);
            const said = canonical
              ? (originalStore?.getByEventReference(canonical)?.payload?.conversation as { user?: unknown } | undefined)?.user
              : readOriginalCapture(evidence);
            const sentence = typeof said === "string" && op.text ? heldSentenceIndex(op.text, said) : undefined;
            heldPointers.push({
              id: createHash("sha256").update([op.section, op.text, evidence].join("\0")).digest("hex").slice(0, 32),
              section: op.section, reason: gate.reason, sourceRef: evidence, createdAt: now.toISOString(),
              ...(sentence === undefined ? {} : { sentence }),
            });
          }
        }
        receipt.rejected.push(op.op + ": automatic write held (" + gate.reason + "); user correction/approval or source review required");
        continue;
      }
    }
    const index = "id" in op ? byId().get(op.id) : undefined;
    const text = "text" in op ? op.text : index === undefined ? "" : entries[index].text;
    if (["add","update","reinforce","daily_note"].includes(op.op) && (isGovernedLegacyFact(text,knowledge) || index !== undefined && isGovernedLegacyFact(entries[index].text,knowledge))) {
      receipt.rejected.push(`${op.op}: this fact is governed by canonical knowledge; retain the source as evidence`);
      continue;
    }
    switch (op.op) {
      case "add": {
        const text = op.text?.replace(/\s+/g, " ").trim();
        if (!text) { receipt.rejected.push("add: empty text"); break; }
        const id = entryId(text);
        if (byId().has(id)) { receipt.rejected.push(`add: duplicate of [${id}]`); break; }
        if (vetoes.has(memoryVetoHash(text))) {
          if (!op.userConfirmed) {
            receipt.rejected.push("add: user rejected this inferred memory; explicit user override required");
            break;
          }
          // The caller has verified a new, explicit user confirmation.
          // Remove only this exact veto as part of the successful addition,
          // never in advance of writing the replacement memory.
          vetoes.delete(memoryVetoHash(text));
          vetoesChanged = true;
        }
        const section = (MEMORY_SECTIONS as readonly string[]).find((name) => name.toLowerCase() === String(op.section ?? "").toLowerCase()) ?? "Facts";
        entries.push({ id, section, text, tier: op.userConfirmed && op.tier === "pinned" ? "pinned" : op.tier === "perishable" || section === "Lately" ? "perishable" : "aging", date: today });
        addSources(id, op.sources);
        if (automatic || options.undoable) undoReceipts.push({
          token: randomUUID(), entryId: id, textDigest: memoryVetoHash(text),
          createdAt: now.toISOString(), ...(automatic ? {} : { kind: "stated" as const }),
          // What he said in the chat is confirmed there, by the answer itself.
          ...(options.quiet || !automatic ? { told: true } : {}),
        });
        receipt.added += 1;
        break;
      }
      case "update": {
        const text = op.text?.replace(/\s+/g, " ").trim();
        if (index === undefined || !text) { receipt.rejected.push(`update: unknown [${op.id}] or empty text`); break; }
        if (!op.userConfirmed && vetoes.has(memoryVetoHash(text))) {
          receipt.rejected.push("update: user rejected this inferred memory; explicit user override required");
          break;
        }
        const previous = entries[index];
        const next = { ...previous, id: entryId(text), text, date: today };
        entries[index] = next;
        if (op.userConfirmed) {
          // The user's correction is independent of a later-erased source,
          // and the rejected earlier phrasing must not be relearned.
          const newHash = memoryVetoHash(text);
          const oldHash = memoryVetoHash(previous.text);
          // A direct correction also reverses a previous veto on its new
          // wording; re-confirming unchanged text never rejects itself.
          if (vetoes.delete(newHash)) vetoesChanged = true;
          if (oldHash !== newHash && !vetoes.has(oldHash)) {
            vetoes.add(oldHash);
            vetoesChanged = true;
          }
          sources[next.id] = ["user:explicit-correction", ...(op.sources ?? [])].slice(-12);
        } else {
          sources[next.id] = [...(sources[previous.id] ?? []), ...(op.sources ?? [])].slice(-12);
        }
        const madeOf = sources[mergeKey(previous.id)];
        if (next.id !== previous.id) { delete sources[previous.id]; delete sources[mergeKey(previous.id)]; }
        if (madeOf && !op.userConfirmed) sources[mergeKey(next.id)] = madeOf;
        archived.push({ entry: previous, reason: `superseded by [${next.id}]` });
        receipt.updated += 1;
        break;
      }
      case "reinforce": {
        if (index === undefined) { receipt.rejected.push(`reinforce: unknown [${op.id}]`); break; }
        entries[index] = { ...entries[index], date: today };
        addSources(op.id, op.sources);
        receipt.reinforced += 1;
        break;
      }
      case "archive": {
        if (index === undefined) { receipt.rejected.push(`archive: unknown [${op.id}]`); break; }
        const [entry] = entries.splice(index, 1);
        if (op.userConfirmed) {
          vetoes.add(memoryVetoHash(entry.text));
          vetoesChanged = true;
        }
        archived.push({ entry, reason: op.reason || "retired" });
        if ((automatic || options.undoable) && !op.userConfirmed) undoReceipts.push({
          token: randomUUID(), entryId: entry.id, textDigest: memoryVetoHash(entry.text),
          createdAt: now.toISOString(), kind: "retired", restores: [entry.id], told: true,
        });
        receipt.archived += 1;
        break;
      }
      case "merge": {
        const ids = [...new Set(Array.isArray(op.ids) ? op.ids.map(String) : [])];
        const merging = ids.flatMap(id => entries.find(entry => entry.id === id) ?? []);
        const text = op.text?.replace(/\s+/g, " ").trim() ?? "";
        const id = entryId(text);
        const why = merging.length !== ids.length || ids.length < 2 || ids.length > 8 ? "unknown_or_too_few_entries"
          : ids.some(item => vetoes.has(keepHash(item))) ? "kept_apart_by_user"
          : merging.some(entry => entry.tier === "pinned") ? "pinned_by_user"
          : new Set(merging.map(entry => entry.section)).size > 1 ? "different_sections"
          : new Set(merging.map(entry => evidenceKind(sources[entry.id] ?? []))).size > 1 ? "different_evidence"
          : text.length > 220 || vetoes.has(memoryVetoHash(text)) || entries.some(entry => entry.id === id && !ids.includes(id))
            || !canStandFor(text, merging.map(entry => entry.text), options.mergeRelated) ? "not_the_same_fact" : "";
        if (why) {
          gateHolds[why] = (gateHolds[why] ?? 0) + 1;
          receipt.rejected.push(`merge: held (${why})`);
          break;
        }
        const newest = merging.reduce((a, b) => b.date > a.date ? b : a);
        const at = entries.indexOf(merging[0]!);
        const kept = { ...newest, id, text, tier: merging.some(entry => entry.tier === "aging") ? "aging" as const : "perishable" as const };
        const refs = [...new Set(merging.flatMap(entry => sources[entry.id] ?? []))].slice(-24);
        const parts = merging.flatMap(entry => mergedFrom(sources, entry.id) ?? [{ id: entry.id, refs: sources[entry.id] ?? [] }]);
        sources[mergeKey(id)] = parts.map(part => `${part.id}=${part.refs.join(",")}`);
        entries.splice(at, 0, kept);
        for (const entry of merging) entries.splice(entries.indexOf(entry), 1);
        // The originals keep their own sources, so erasing a chat still reaches them in the archive.
        if (refs.length) sources[id] = refs;
        for (const entry of merging) if (entry.id !== id) archived.push({ entry, reason: `merged into [${id}]` });
        undoReceipts.push({
          token: randomUUID(), entryId: id, textDigest: memoryVetoHash(text), createdAt: now.toISOString(),
          kind: "retired", restores: ids, told: true,
        });
        receipt.merged += 1;
        break;
      }
      case "daily_note": {
        const text = op.text?.replace(/\s+/g, " ").trim();
        if (!text) { receipt.rejected.push("daily_note: empty text"); break; }
        notes.push(`- ${text}${op.sources?.length ? ` (${op.sources.join(", ")})` : ""}`);
        receipt.notes += 1;
        break;
      }
      default:
        receipt.rejected.push(`unknown op ${JSON.stringify(op).slice(0, 60)}`);
    }
  }

  mergeStore?.close();
  originalStore?.close();

  // Backstop decay: twice past its clock and still unconfirmed means retire.
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    // A relationship or stable identity is not disproved by 60 days of silence.
    // Explicit archive/update operations and the global memory budget still apply.
    if (entry.tier === "pinned" || entry.tier === "aging" && ENDURING_MEMORY_SECTIONS.has(entry.section)) continue;
    const limit = (entry.tier === "perishable" ? PERISHABLE_DAYS : AGING_DAYS) * 2;
    if (daysBetween(entry.date, today) >= limit) {
      entries.splice(index, 1);
      evict(entry, `unconfirmed for ${limit}+ days`);
    }
  }

  // Budget: retire the least essential, oldest-confirmed entries until MEMORY.md fits.
  // What this pass just wrote or confirmed is evicted last, so a full file
  // cannot archive a new entry (say, a fresh "Shipped" note) the moment it lands.
  const touched = new Set(entries.filter((entry) => entry.date === today).map((entry) => entry.id));
  const rank = (entry: MemoryEntry) => { const index = EVICTION_ORDER.indexOf(entry.section); return (index === -1 ? 0 : index) + (touched.has(entry.id) ? EVICTION_ORDER.length : 0) + (entry.tier === "pinned" ? EVICTION_ORDER.length * 2 : 0); };
  const shippedChars = () => entries.filter((entry) => entry.section === "Shipped").reduce((sum, entry) => sum + entry.text.length + 20, 0);
  while (shippedChars() > SHIPPED_BUDGET_CHARS) {
    const shipped = entries.filter((entry) => entry.section === "Shipped");
    const oldest = shipped.reduce((a, b) => (rank(b) < rank(a) || (rank(b) === rank(a) && b.date < a.date) ? b : a));
    entries.splice(entries.indexOf(oldest), 1);
    evict(oldest, "over the Shipped share of memory (oldest confirmation)");
  }
  while (renderMemory(entries).length > MEMORY_BUDGET_CHARS && entries.length > 0) {
    // User-requested memory cannot be silently discarded to fit a prompt.
    // It stays stored, while bounded context selection decides what to show.
    const eligible = entries.filter(entry => entry.tier !== "pinned");
    if (!eligible.length) break;
    const oldest = eligible.reduce((a, b) => (rank(b) < rank(a) || (rank(b) === rank(a) && b.date < a.date) ? b : a));
    entries.splice(entries.indexOf(oldest), 1);
    evict(oldest, "over memory budget (oldest confirmation)");
  }

  // Write-ahead receipt: a local automatic addition may never become visible
  // before its exact, durable undo identity exists. A crash leaving only the
  // receipt is harmless; the undo API checks the current entry and text hash.
  if (undoReceipts.length) {
    const history = readMemoryUndoReceipts(paths);
    atomicWrite(memoryUndoPath(paths), JSON.stringify([...history, ...undoReceipts].slice(-UNDO_LIMIT), null, 2) + "\n");
    receipt.undoTokens = undoReceipts.map(item => item.token);
  }
  if (heldPointers.length) {
    const existing = pendingMemoryReviews(paths);
    const merged = new Map(existing.map(item => [item.id, item]));
    // Holding the same thing again must not reset the "already asked" cooldown.
    for (const item of heldPointers) {
      const askedAt = merged.get(item.id)?.askedAt;
      merged.set(item.id, askedAt ? { ...item, askedAt } : item);
    }
    atomicWrite(pendingMemoryReviewPath(paths), JSON.stringify([...merged.values()].slice(-200), null, 2) + "\n");
  }
  atomicWrite(paths.memory, renderMemory(entries));
  atomicWrite(paths.sources, `${JSON.stringify(sources, null, 2)}\n`);
  // The veto must never be cleared before the newly confirmed note is durable.
  if (vetoesChanged) atomicWrite(vetoPath(paths), JSON.stringify([...vetoes].sort()) + "\n");
  // Usage statistics are diagnostic, not an authority boundary. A broken
  // telemetry sink must never make a successful memory write fail/retry.
  if (automatic) {
    try { logMemoryUsage(paths, { action: "curation", at: now.toISOString(), added: receipt.added, held: gateHolds }); }
    catch { /* local metric best-effort */ }
  }
  if (archived.length) {
    mkdirSync(dirname(paths.archive), { recursive: true, mode: 0o700 });
    appendFileSync(paths.archive, [
      `\n## ${now.toISOString()} archivist`,
      ...archived.map(({ entry, reason }) => `- ${entry.text} — ${entry.section}, ${entry.tier}, last confirmed ${entry.date}; ${reason}`),
      "",
    ].join("\n"), { encoding: "utf8", mode: 0o600 });
  }
  if (notes.length) {
    mkdirSync(paths.dailyDir, { recursive: true, mode: 0o700 });
    appendFileSync(join(paths.dailyDir, `${today}.md`), `${notes.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });
  }
  return receipt;
}

/**
 * Prompt ceiling for MEMORY.md. A file at MEMORY_BUDGET_CHARS renders about a
 * quarter longer once every entry carries its authority prefix, so a
 * within-budget file reaches the prompt whole.
 */
export const MEMORY_PROMPT_MAX_CHARS = Math.round(MEMORY_BUDGET_CHARS * 1.25);

function promptLine(entry: MemoryEntry, now: Date): string {
  const ref = (entry as MemoryEntry & {canonicalRef?:string}).canonicalRef;
  return `- [${entry.tier === "pinned" ? "user_confirmed_memory" : "curated_memory"}; ${entry.date}; ${entry.tier}${memoryEntryIsStale(entry, now) ? "; possibly stale" : ""}; ${ref ?? `MEMORY.md:${entry.id}`}] ${entry.text}`;
}

/**
 * Keep authority, date and source identity in every surface's compiled
 * context. Over `maxChars`, the largest section drops its oldest-confirmed
 * entry one at a time; every section keeps at least its newest entry.
 */
export function memoryPromptText(paths = memoryPaths(), now = new Date(), maxChars = MEMORY_PROMPT_MAX_CHARS, snapshot?: EffectiveKnowledge): string | null {
  const entries = readMemoryEntries(paths, true, snapshot);
  if (entries.length === 0) return null;
  const groups = MEMORY_SECTIONS
    .map((section) => ({ section, kept: entries.filter((entry) => entry.section === section), omitted: 0 }))
    .filter((group) => group.kept.length > 0);
  const renderGroup = (group: (typeof groups)[number]) => [
    `## ${group.section}`,
    ...group.kept.map((entry) => promptLine(entry, now)),
    ...(group.omitted ? [`- …(${group.omitted} older entr${group.omitted === 1 ? "y" : "ies"} in MEMORY.md)`] : []),
  ].join("\n");
  const render = () => groups.map(renderGroup).join("\n\n");
  let text = render();
  while (text.length > maxChars) {
    const pool = groups.filter((group) => group.kept.length > 1);
    if (pool.length === 0) break;
    const target = pool.reduce((a, b) => (renderGroup(b).length > renderGroup(a).length ? b : a));
    const oldest = target.kept.reduce((a, b) => (b.date < a.date ? b : a));
    target.kept.splice(target.kept.indexOf(oldest), 1);
    target.omitted += 1;
    text = render();
  }
  return text;
}

export interface DailyNote {
  /** Local day it was written, YYYY-MM-DD. */
  date: string;
  text: string;
  sources: string[];
}

/** The references a note ends with: "(event:12, cap:2026-09-26-01)". A link or an aside in brackets is part of the note. */
const NOTE_SOURCES = /\s*\(((?:j\d+|[a-z]+:(?!\/\/)[^\s,()]+)(?:, (?:j\d+|[a-z]+:(?!\/\/)[^\s,()]+))*)\)$/;

/** Every daily note, newest day first, as it stands now: corrected facts corrected, notes resting only on erased chat gone. */
export function readDailyNotes(paths = memoryPaths(), snapshot?: EffectiveKnowledge): DailyNote[] {
  if (!existsSync(paths.dailyDir)) return [];
  const notes = readdirSync(paths.dailyDir).filter((name) => name.endsWith(".md")).sort().reverse().flatMap((file) =>
    readFileSync(join(paths.dailyDir, file), "utf8").split("\n").filter((line) => line.startsWith("- ")).map((line): DailyNote => {
      const sources = line.match(NOTE_SOURCES)?.[1]?.split(", ") ?? [];
      return { date: file.replace(/\.md$/, ""), text: line.slice(2).replace(NOTE_SOURCES, "").trim(), sources };
    }));
  if (!notes.length) return notes;
  let store: IntelligenceEventStore | null = null;
  let unreadable = false;
  if (notes.some((note) => restsOnOriginals(note.sources)) && existsSync(defaultIntelligenceDbPath())) {
    try { store = new IntelligenceEventStore(); } catch { unreadable = true; }
  }
  try {
    const surviving = survivingSourced(notes, (note) => note.sources, store, unreadable);
    if (!surviving.some((note) => groundedProperty(note.text))) return surviving;
    const view = snapshot ?? (unreadable ? undefined : readEffectiveKnowledge(store ?? undefined));
    if (!view) return surviving.filter((note) => !groundedProperty(note.text));
    return surviving.map((note) => ({ ...note, text: effectiveLegacyText(note.text, view) })).filter((note) => note.text);
  } finally { store?.close(); }
}

/** Daily notes matching any query term, newest first — on-demand recall, never injected. */
export function searchDailyNotes(query: string, paths = memoryPaths(), limit = 12): string[] {
  const terms = query.toLowerCase().split(/\W+/).filter((term) => term.length > 2);
  if (terms.length === 0) return [];
  return readDailyNotes(paths)
    .map((note) => `${note.date}: ${note.text}${note.sources.length ? ` (${note.sources.join(", ")})` : ""}`)
    .filter((line) => terms.some((term) => line.toLowerCase().includes(term)))
    .slice(0, limit);
}

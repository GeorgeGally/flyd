import { FLYD_OWN_TURN } from "../council/journal.js";
import { memoryEntryIsStale, readDailyNotes, readMemoryEntries, survivingSourced } from "../council/memory-store.js";
import { splitSentences } from "../council/memory-write-gate.js";
import { describeProject, readProjects } from "../council/projects.js";
import { effectiveLegacyClaim, effectiveLegacyText, isGovernedLegacyFact, readEffectiveKnowledge, type EffectiveKnowledge } from "../cognition/effective-knowledge.js";
import { groundedProperty } from "../cognition/knowledge-facts.js";
import { flydsOwnSession, IntelligenceEventStore, type StoredEvent } from "../intelligence/event-store.js";
import { readUserProfile } from "../lib/user-profile.js";

// One list of everything George has told Flyd, and one word ranker over it.
// `recall` answers from it; anything that has to choose what a turn needs can
// start from the same list. Nothing here calls a model or leaves the Mac.
//
// Every source is read through its effective view, so a corrected value shows
// only as corrected and erased words do not come back through another copy.

export type CandidateKind = "profile" | "memory" | "project" | "claim" | "note" | "chat" | "archive";

export interface ContextCandidate {
  /** Unique within one list, and stable while the source is unchanged. */
  id: string;
  kind: CandidateKind;
  /** Where it came from, in words the model can weigh. */
  label: string;
  text: string;
  /** Words around it (its section, the turns beside it): they help it match, for less than its own. */
  context?: string;
  /** ISO date or time it was said or last confirmed. */
  date?: string;
  /** Reference that opens the original. */
  source?: string;
  /** About something finished: it still answers, below what is live. */
  settled?: boolean;
  /** Other candidates whose whole text is already in `context`. */
  shows?: string[];
}

export interface RankedCandidate extends ContextCandidate { score: number }

/** Words that carry no subject: they matched everything and ranked nothing. */
const STOP_WORDS = new Set(`
a an the this that these those there here it its itself i im ive id ill me my mine myself we us our ours you your yours youre he him his she her hers
they them their theirs one ones is isnt am are arent was wasnt were be been being do does doesnt did didnt done doing dont have has had havent having
will would wont can cant could should shall might must and or but if so as at by for from in into of off on onto out over to up down with without
about than then too also just very really only not no nor yes yeah ok okay hey hi please thanks what whats when whens where wheres which who whos whom
whose why how hows get gets got getting go goes going gone let lets like want wants wanted need needs say says said saying tell tells told know knows
knew think thinks thought remember recall mean again any some all both each every much many more most other another thing things stuff something anything
now still ever george
`.trim().split(/\s+/));

const words = (text: string): string[] => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/['’]s\b/g, "").replace(/['’]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];

/** One form for a word's plain endings, so "lives" finds "living". */
function stem(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  let root = word.endsWith("ies") ? `${word.slice(0, -3)}y` : /[^sui]s$/.test(word) ? word.slice(0, -1) : word;
  const bare = root.replace(/(?:ing|ed)$/, "");
  if (bare.length >= 3 && /[aeiouy]/.test(bare)) root = bare;
  if (root.length > 3) root = root.replace(/e$/, "");
  return root.replace(/([^aeiou])\1$/, "$1").replace(/y$/, "i");
}

const terms = (text: string): string[] => words(text).filter((word) => !STOP_WORDS.has(word)).map(stem);

/** The same words, as written: the full-text search matches whole words by prefix, which a stem would miss ("famili" for "family"). */
function searchWords(query: string): string[] {
  return [...new Set(words(query).filter((word) => !STOP_WORDS.has(word)))];
}

/** The words of a question that say what it is about, each once. */
export function queryTerms(query: string): string[] {
  return [...new Set(terms(query))];
}

/**
 * What a question asks with, and the words the fact is usually written with.
 * Only words that mean the same thing: "partner" for "wife" finds business partners.
 */
const WRITTEN_AS = new Map(Object.entries({
  live: "based", home: "based live", owe: "owed unpaid outstanding", mum: "mother mom", mom: "mother mum", mother: "mum mom", dad: "father", father: "dad",
}).map(([asked, written]) => [stem(asked), written.split(" ").map(stem)]));
const WRITTEN_AS_WEIGHT = 0.7;

const KIND_WEIGHT: Record<CandidateKind, number> = { claim: 1.2, profile: 1.15, memory: 1.15, project: 1.1, note: 1, chat: 1, archive: 0.95 };
const CONTEXT_WEIGHT = 0.4;
const QUESTION = /\?\s*$|^\s*(?:and |so |ok |but )?(?:what|when|where|which|who|whose|why|how)(?:['’]?s)?\b/i;

/**
 * Best first; candidates that share no subject word with the query are left
 * out. Rare words count for more, long texts for less, and a candidate that
 * covers more of the question beats one that repeats a single word of it.
 */
export function rankCandidates(query: string, candidates: readonly ContextCandidate[], options: { limit?: number; now?: Date } = {}): RankedCandidate[] {
  const wanted = queryTerms(query);
  if (!wanted.length || !candidates.length) return [];
  const now = (options.now ?? new Date()).getTime();
  const read = candidates.map((candidate) => ({ candidate, own: terms(candidate.text), around: new Set(terms(candidate.context ?? "")) }));
  const averageLength = read.reduce((sum, item) => sum + item.own.length, 0) / read.length || 1;
  const rarity = (term: string) => {
    const holding = read.filter((item) => item.around.has(term) || item.own.includes(term)).length;
    return Math.log(1 + (read.length - holding + 0.5) / (holding + 0.5));
  };
  const asked = wanted.map((term) => ({
    worth: rarity(term),
    forms: [{ word: term, weight: rarity(term) }, ...(WRITTEN_AS.get(term) ?? []).map((word) => ({ word, weight: rarity(word) * WRITTEN_AS_WEIGHT }))],
  }));
  const whole = asked.reduce((sum, { worth }) => sum + worth, 0);

  const scored = read.flatMap(({ candidate, own, around }, index) => {
    let score = 0;
    let covered = 0;
    const lengthPenalty = 0.5 + 0.5 * own.length / averageLength;
    for (const { worth, forms } of asked) {
      const best = Math.max(...forms.map(({ word, weight }) => {
        const count = own.filter((other) => other === word).length / lengthPenalty + (around.has(word) ? CONTEXT_WEIGHT : 0);
        return weight * count * 2.2 / (count + 1.2);
      }));
      if (!best) continue;
      score += best;
      covered += worth;
    }
    if (!score) return [];
    score *= (0.5 + 0.5 * covered / whole) * KIND_WEIGHT[candidate.kind];
    if (candidate.kind === "chat" && QUESTION.test(candidate.text)) {
      // Asking about something is not telling it, and the same question again tells nothing at all.
      score *= own.every((word) => wanted.includes(word)) ? 0.2 : 0.6;
    }
    if (candidate.settled) score *= 0.8;
    const at = candidate.date ? Date.parse(candidate.date) : NaN;
    if (Number.isFinite(at)) score *= 1 + 0.1 * Math.exp(-Math.max(0, now - at) / (60 * 86_400_000));
    return [{ ...candidate, score, index, key: own.join(" ") }];
  }).sort((a, b) => b.score - a.score || a.index - b.index);

  const limit = options.limit ?? 12;
  const kept: RankedCandidate[] = [];
  const seen = new Set<string>();
  const shown = new Set<string>();
  for (const { index: _index, key, ...item } of scored) {
    if (kept.length >= limit) break;
    if (shown.has(item.id) || (key && seen.has(key))) continue;
    seen.add(key);
    item.shows?.forEach((id) => shown.add(id));
    kept.push(item);
  }
  return kept;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const clip = (text: string, max: number): string => text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;

/** Up to `max` characters of `text`, starting near the first word the question asked about. */
function excerpt(text: string, query: string, max: number): string {
  const line = oneLine(text);
  if (line.length <= max) return line;
  const wanted = new Set(queryTerms(query));
  const first = [...line.matchAll(/[\p{L}\p{N}'’]+/gu)].find((match) => terms(match[0]).some((term) => wanted.has(term)))?.index ?? 0;
  const start = first < max * 0.7 ? 0 : line.lastIndexOf(" ", Math.min(first - max / 4, line.length - max)) + 1;
  return `${start ? "…" : ""}${clip(line.slice(start), max)}`;
}

/** One line for the model: where it came from, what it says, and what was said around it. */
export function describeCandidate(candidate: ContextCandidate, query = ""): string {
  const day = candidate.date?.slice(0, 10);
  const head = [candidate.label, day, candidate.source].filter(Boolean).join("; ");
  if (candidate.kind !== "chat") return `- [${head}] ${excerpt(candidate.text, query, 600)}`;
  return `- [${head}] George said: "${excerpt(candidate.text, query, 500)}"${candidate.context ? ` (around it: ${candidate.context})` : ""}`;
}

const BESIDE_CHARS = 160;
const BEYOND_CHARS = 80;
/** Turns further apart than this are not one exchange, even in the same window. */
const EXCHANGE_MS = 12 * 60 * 60 * 1000;
const RECENT_TURNS = 1_000;
const OLDER_MATCHES = 50;

function quote(who: string, text: string, max: number, fromEnd = false): string {
  const line = oneLine(text);
  if (!line) return "";
  return `${who}: "${fromEnd && line.length > max ? `…${line.slice(-max).trimStart()}` : clip(line, max)}"`;
}

interface Turn { sequence: number; at: string; sessionId: string; user: string; assistant: string }

/** George's own turn with Flyd; null for erased turns and the ones Flyd briefed for itself in his name. */
function ownTurn(event: StoredEvent, correct: (text: string) => string): Turn | null {
  if (event.erased || event.redacted) return null;
  const conversation = event.payload?.conversation as { sessionId?: unknown; user?: unknown; assistant?: unknown } | undefined;
  if (typeof conversation?.user !== "string") return null;
  const sessionId = typeof conversation.sessionId === "string" ? conversation.sessionId : "";
  if (flydsOwnSession(sessionId) || FLYD_OWN_TURN.test(conversation.user)) return null;
  const user = correct(conversation.user);
  if (!user.trim()) return null;
  return { sequence: event.sequence, at: event.capturedAt, sessionId, user, assistant: typeof conversation.assistant === "string" ? correct(conversation.assistant) : "" };
}

function chatCandidates(store: IntelligenceEventStore, query: string, view: EffectiveKnowledge | undefined): ContextCandidate[] {
  // His old words are not rewritten: a sentence that has since been corrected is left out.
  const outdated = (sentence: string): boolean => {
    const fact = groundedProperty(sentence);
    if (!fact) return false;
    if (!view) return true;
    const current = effectiveLegacyClaim(sentence, view);
    return current ? current.value !== fact.value && !current.disputed : isGovernedLegacyFact(sentence, view);
  };
  const correct = (text: string): string => {
    const sentences = splitSentences(text);
    const kept = sentences.filter((sentence) => !outdated(sentence));
    return kept.length === sentences.length ? text : kept.join(" ");
  };
  const turns = new Map<number, Turn>();
  const add = (event: StoredEvent) => {
    const turn = turns.has(event.sequence) ? null : ownTurn(event, correct);
    if (turn) turns.set(turn.sequence, turn);
  };
  store.recentConversations(RECENT_TURNS).forEach(add);
  // Anything older is reached by its words, with the turns on either side.
  const older = query ? store.searchConversations(searchWords(query), [], OLDER_MATCHES).filter((event) => !turns.has(event.sequence)) : [];
  for (const event of older) store.conversationWindow(event.sequence, 2).forEach(add);

  const ordered = [...turns.values()].sort((a, b) => a.sequence - b.sequence);
  const sessions = new Map<string, Turn[]>();
  for (const turn of ordered) {
    const key = turn.sessionId || `event:${turn.sequence}`;
    sessions.set(key, [...(sessions.get(key) ?? []), turn]);
  }
  const candidates: ContextCandidate[] = [];
  for (const session of sessions.values()) {
    session.forEach((turn, index) => {
      const near = (offset: number) => {
        const other = session[index + offset];
        return other && Math.abs(Date.parse(other.at) - Date.parse(turn.at)) <= EXCHANGE_MS ? other : undefined;
      };
      // Two turns either side: "Tamsin" answers "what's her name?", which follows talk of his wife.
      const beside = [-2, -1, 1, 2].flatMap((offset) => {
        const other = near(offset);
        return other ? [{ turn: other, offset, max: Math.abs(offset) === 1 ? BESIDE_CHARS : BEYOND_CHARS }] : [];
      });
      const said = ({ turn: other, offset, max }: (typeof beside)[number]) => [
        quote(offset < 0 ? "George before" : "George next", other.user, max),
        // The end of Flyd's reply is what he was answering.
        offset < 0 ? quote("Flyd", other.assistant, max, true) : "",
      ];
      const context = [
        ...beside.filter((item) => item.offset < 0).flatMap(said),
        quote("Flyd replied, unverified", turn.assistant, BESIDE_CHARS),
        ...beside.filter((item) => item.offset > 0).flatMap(said),
      ].filter(Boolean).join(" / ");
      candidates.push({
        id: `chat:${turn.sequence}`, kind: "chat", label: "chat", text: turn.user, date: turn.at, source: `event:${turn.sequence}`,
        ...(context ? { context } : {}),
        shows: beside.filter((item) => oneLine(item.turn.user).length <= item.max).map((item) => `chat:${item.turn.sequence}`),
      });
    });
  }
  return candidates.sort((a, b) => b.date!.localeCompare(a.date!) || Number(b.id.slice(5)) - Number(a.id.slice(5)));
}

function profileCandidates(correct: (text: string) => string): ContextCandidate[] {
  let section = "";
  return (readUserProfile(undefined, Infinity) ?? "").split("\n").flatMap((line, index) => {
    const heading = line.match(/^#+\s+(.+)$/);
    if (heading) { section = heading[1]!.trim(); return []; }
    const text = correct(line.replace(/^\s*[-*]\s+/, "").trim());
    return text ? [{ id: `profile:${index}`, kind: "profile" as const, label: "his profile", text, context: section }] : [];
  });
}

/** The references the Librarian ends a project fact with: "[j:…]" or "[done:repo@sha]". */
const FACT_SOURCES = /\s*\[([a-z]+:(?!\/\/)[^\s,\]]+(?:, ?[a-z]+:(?!\/\/)[^\s,\]]+)*)\]$/;

function projectCandidates(store: IntelligenceEventStore | undefined, view: EffectiveKnowledge | undefined): ContextCandidate[] {
  return readProjects(undefined, true, view).flatMap((project) => {
    const { facts: noted = [], ...card } = project;
    const facts = survivingSourced(noted, (fact) => fact.match(FACT_SOURCES)?.[1]?.split(/, ?/) ?? [], store ?? null);
    // A name with nothing known about it is a leftover job title, not a project he described.
    if (!project.what && !project.now && !project.next && !project.due && !facts.length) return [];
    const shared = { kind: "project" as const, label: "his projects", date: project.updated, ...(project.status === "done" ? { settled: true } : {}) };
    return [
      { ...shared, id: `project:${project.id}`, text: describeProject({ ...card, repos: [] }).replace("; no code)", ")") },
      ...facts.map((fact, index) => ({ ...shared, id: `project:${project.id}:${index}`, text: `${project.name}: ${fact.replace(FACT_SOURCES, "")}` })),
    ];
  });
}

/** Git state is about a checkout, not something he said; topics are scraps of chat the chat itself already holds. */
const GIT_STATE = new Set(["branch", "dirty", "latest_commit"]);

function claimCandidates(view: EffectiveKnowledge | undefined): ContextCandidate[] {
  return (view?.state.current ?? []).filter((claim) => !claim.entityId.startsWith("topic:") && !GIT_STATE.has(claim.attribute)).map((claim) => ({
    id: `claim:${claim.claimId}`, kind: "claim" as const, label: "current fact", date: claim.capturedAt, source: `event:${claim.claimId}`,
    text: `${claim.entityId.replace(/^\w+:/, "")} ${claim.attribute.replace(/_/g, " ")}: ${claim.value}${claim.disputed ? " (disputed; sources disagree)" : ""}`,
  }));
}

/** A source that cannot be read gives nothing; it never takes the others down with it. */
function attempt<T>(read: () => T[]): T[] {
  try { return read(); } catch { return []; }
}

/**
 * Everything he told Flyd, as it stands now. `query` only widens chat beyond
 * the newest turns; ranking is the caller's next step.
 */
export function collectCandidates(options: { query?: string; now?: Date } = {}): ContextCandidate[] {
  const now = options.now ?? new Date();
  let store: IntelligenceEventStore | undefined;
  let view: EffectiveKnowledge | undefined;
  try { store = new IntelligenceEventStore(); } catch { /* No event store: chat is unreadable and governed facts are unproven. */ }
  try {
    try { if (store) view = readEffectiveKnowledge(store); } catch { /* As above. */ }
    const correct = (text: string): string => view ? effectiveLegacyText(text, view) : groundedProperty(text) ? "" : text;
    return [
      ...claimCandidates(view),
      ...attempt(() => profileCandidates(correct)),
      ...attempt(() => readMemoryEntries(undefined, true, view).map((entry) => ({
        id: `memory:${entry.id}`, kind: "memory" as const, text: entry.text, context: entry.section, date: entry.date,
        label: `curated ${entry.section.toLowerCase()}${memoryEntryIsStale(entry, now) ? ", possibly stale" : ""}`,
      }))),
      ...attempt(() => projectCandidates(store, view)),
      ...attempt(() => readDailyNotes(undefined, view).map((note, index) => ({
        id: `note:${note.date}:${index}`, kind: "note" as const, label: "daily note", text: note.text, date: note.date,
      }))),
      ...attempt(() => store ? chatCandidates(store, options.query ?? "", view) : []),
    ];
  } finally { store?.close(); }
}

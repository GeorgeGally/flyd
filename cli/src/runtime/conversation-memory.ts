import { randomUUID } from "crypto";
import { existsSync } from "fs";
import { lstat, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "fs/promises";
import { dirname, join, resolve } from "path";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { FLYD_DIR, PROJECT } from "../lib/config.js";
import { parse as parseFrontmatter, serialize } from "../lib/frontmatter.js";
import { extractKeywords } from "../lib/retrieval.js";
import { interpretAgentInput } from "./input-interpreter.js";
import type { MemoryEvidence, MemoryMatchSummary } from "./types.js";

interface ConversationExchange {
  user: string;
  assistant: string;
  recordedAt: string;
  handoff?: ActionableOutcome;
}

export interface ActionableOutcome {
  outcome: string;
  sourceSessionId: string;
  sourceTurn: number;
  recordedAt: string;
}

interface ConversationRecord {
  version: 1;
  id: string;
  project: string;
  projectPath: string;
  startedAt: string;
  updatedAt: string;
  title: string;
  exchanges: ConversationExchange[];
}

interface ConversationMemorySessionOptions {
  flydDir?: string;
  id?: string;
  now?: () => Date;
  project?: string;
  projectPath?: string;
}

interface ConversationRetrievalOptions {
  flydDir?: string;
  excludeSessionId?: string;
  now?: () => Date;
  projectPath?: string;
}

export interface ConversationMemorySession {
  id: string;
  recordTurn(turn: { user: string; assistant: string; handoff?: ActionableOutcome }): Promise<void>;
}

export const CONTINUITY_QUESTION =
  /(?:\b(?:what were we (?:just )?talking about|what did we (?:just )?(?:discuss|talk about)|before this|previous conversation|last conversation|earlier conversation|where did we leave off)\b|^(?:continue|conrtinue|carry on|keep going)(?:\s+(?:with\s+)?(?:that|it|this))?[.!]?$)/i;
const MAX_SCANNED_SESSIONS = 100;
const MAX_MATCHES = 3;
const MAX_EXCERPT_CHARS = 6_000;
const MAX_MERGED_EVIDENCE_CHARS = 12_000;
const MAX_ACTION_AGE_MS = 24 * 60 * 60 * 1_000;
const ACTION_AMBIGUITY_WINDOW_MS = 5 * 60 * 1_000;
const LOW_INFORMATION_TERMS = new Set([
  "chat", "current", "currently", "hello", "latest", "recent", "thanks", "thank", "today",
]);

export function extractMemoryKeywords(query: string): string[] {
  return extractKeywords(query).filter((keyword) => !LOW_INFORMATION_TERMS.has(keyword));
}

function cleanInline(value: string, maximum = 100): string {
  return value.replace(/\s+/g, " ").trim().slice(0, maximum);
}

function sessionTitle(message: string): string {
  return cleanInline(message, 80) || "Conversation";
}

function safeSessionId(id: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Error("Invalid conversation session ID");
  return id;
}

function stateDirectory(flydDir: string): string {
  return join(flydDir, "conversations");
}

function statePath(flydDir: string, id: string): string {
  return join(stateDirectory(flydDir), `${id}.json`);
}

function transcriptPath(flydDir: string, id: string): string {
  return join(flydDir, "raw", `conversation-${id}.md`);
}

function wikiIndexPath(flydDir: string, id: string): string {
  return join(flydDir, "wiki", "conversations", `${id}.md`);
}

async function atomicWrite(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporaryPath = `${path}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(temporaryPath, content, { encoding: "utf8", mode: 0o600 });
  await rename(temporaryPath, path);
}

function transcriptMarkdown(record: ConversationRecord): string {
  const exchanges = record.exchanges.map((exchange) => [
    `## ${exchange.recordedAt}`,
    "",
    "**George**",
    "",
    exchange.user,
    "",
    "**Flyd**",
    "",
    exchange.assistant,
  ].join("\n")).join("\n\n");

  return serialize({
    type: "flyd-conversation-transcript",
    source: "flyd-cli",
    epistemic_status: "source_evidence",
    promoted: false,
    session_id: record.id,
    project: record.project,
    project_path: record.projectPath,
    started_at: record.startedAt,
    updated_at: record.updatedAt,
  }, `# ${record.title}\n\n${exchanges}`);
}

function wikiIndexMarkdown(record: ConversationRecord): string {
  const userStatements = record.exchanges.map((exchange) =>
    `- ${exchange.recordedAt}: ${cleanInline(exchange.user, 800)}`
  ).join("\n");
  const topics = extractMemoryKeywords(record.exchanges.map((exchange) => exchange.user).join(" "))
    .slice(0, 16);

  return serialize({
    type: "conversation-index",
    source: `raw/conversation-${record.id}.md`,
    epistemic_status: "source_evidence",
    promoted: false,
    session_id: record.id,
    project: record.project,
    started_at: record.startedAt,
    updated_at: record.updatedAt,
    tags: topics,
  }, [
    `# ${record.title}`,
    "",
    "This is an index of what George said in a Flyd conversation. It is source evidence, not promoted long-term truth.",
    "",
    "## George said",
    "",
    userStatements,
  ].join("\n"));
}

async function persistRecord(flydDir: string, record: ConversationRecord): Promise<void> {
  await Promise.all([
    atomicWrite(transcriptPath(flydDir, record.id), transcriptMarkdown(record)),
    atomicWrite(wikiIndexPath(flydDir, record.id), wikiIndexMarkdown(record)),
  ]);
  // The canonical JSON is the commit point used for executable handoff recovery.
  await atomicWrite(statePath(flydDir, record.id), `${JSON.stringify(record, null, 2)}\n`);
}

export function createConversationMemorySession(
  options: ConversationMemorySessionOptions = {},
): ConversationMemorySession {
  const flydDir = options.flydDir ?? FLYD_DIR;
  const now = options.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const generatedId = `${startedAt.replace(/[^0-9]/g, "").slice(0, 17)}-${randomUUID()}`;
  const id = safeSessionId(options.id ?? generatedId);
  let record: ConversationRecord = {
    version: 1,
    id,
    project: cleanInline(options.project ?? PROJECT.name, 500),
    projectPath: cleanInline(options.projectPath ?? PROJECT.path, 2_000),
    startedAt,
    updatedAt: startedAt,
    title: "Conversation",
    exchanges: [],
  };

  return {
    id,
    async recordTurn(turn) {
      const recordedAt = now().toISOString();
      const candidate: ConversationRecord = {
        ...record,
        title: record.exchanges.length === 0 ? sessionTitle(turn.user) : record.title,
        updatedAt: recordedAt,
        exchanges: [
          ...record.exchanges,
          {
            user: turn.user,
            assistant: turn.assistant,
            recordedAt,
            ...(turn.handoff ? { handoff: turn.handoff } : {}),
          },
        ],
      };
      await persistRecord(flydDir, candidate);
      record = candidate;
    },
  };
}

/**
 * The terminal JSON/wiki/raw files predate per-turn consent provenance.
 * On deletion of chat.cognition, they can no longer be authoritative
 * evidence and must not be replayed, including if new chat consent renews.
 */
function legacyConversationReadable(flydDir: string): boolean {
  const path = join(flydDir, "intelligence.sqlite");
  if (!existsSync(path)) return true;
  let store: IntelligenceEventStore | undefined;
  try {
    store = new IntelligenceEventStore({ path });
    return store.latestTombstone("chat.cognition") === null;
  } catch { return false; }
  finally { store?.close(); }
}

/**
 * Erase only verified Flyd-generated terminal copies older than the source
 * tombstone. User documents, unknown formats, symlinks, and post-erasure
 * sessions are preserved. A separate QMD refresh is still required to
 * physically discard search embeddings from the former files.
 */
export async function purgeLegacyTerminalConversationCopies(
  cutoffIso: string,
  flydDir = FLYD_DIR,
): Promise<{ sessions: number; files: number; held: number }> {
  const receipt = { sessions: 0, files: 0, held: 0 };
  if (!Number.isFinite(Date.parse(cutoffIso))) return receipt;
  const root = stateDirectory(flydDir);
  const names = await readdir(root).catch(() => [] as string[]);
  const generated = async (path: string, type: string, id: string): Promise<boolean> => {
    try {
      if (!(await lstat(path)).isFile()) return false;
      const entry = parseFrontmatter(await readFile(path, "utf8"));
      return entry.metadata.type === type && entry.metadata.session_id === id;
    } catch { return false; }
  };
  for (const name of names) {
    if (!/^[A-Za-z0-9._-]+\.json$/.test(name)) continue;
    const path = join(root, name);
    try {
      if (!(await lstat(path)).isFile()) { receipt.held++; continue; }
      const record = JSON.parse(await readFile(path, "utf8")) as ConversationRecord;
      const id = name.slice(0, -5);
      if (record.version !== 1 || record.id !== id || !Array.isArray(record.exchanges)
        || !Number.isFinite(Date.parse(record.updatedAt))
        || record.updatedAt > cutoffIso
        || record.exchanges.some(turn => !turn || !Number.isFinite(Date.parse(turn.recordedAt)) || turn.recordedAt > cutoffIso)) {
        receipt.held++; continue;
      }
      // Only explicitly tagged generated mirrors may be removed.
      const raw = transcriptPath(flydDir, id);
      const wiki = wikiIndexPath(flydDir, id);
      const remove: string[] = [path];
      if (await generated(raw, "flyd-conversation-transcript", id)) remove.push(raw);
      else if (await lstat(raw).then(() => true).catch(() => false)) receipt.held++;
      if (await generated(wiki, "conversation-index", id)) remove.push(wiki);
      else if (await lstat(wiki).then(() => true).catch(() => false)) receipt.held++;
      for (const file of remove) {
        await unlink(file);
        receipt.files++;
      }
      receipt.sessions++;
    } catch {
      receipt.held++;
    }
  }
  recordCache.delete(root);
  return receipt;
}

// Only the terminal chat writes these records (none since late September),
// yet every turn on every surface re-read all of them. Every write renames a
// file into the directory, so its mtime says when the parsed set is stale.
const recordCache = new Map<string, { mtimeNs: bigint; records: ConversationRecord[] }>();

async function readRecords(flydDir: string): Promise<ConversationRecord[]> {
  if (!legacyConversationReadable(flydDir)) return [];
  const directory = stateDirectory(flydDir);
  let mtimeNs: bigint;
  try { mtimeNs = (await stat(directory, { bigint: true })).mtimeNs; } catch { return []; }
  const cached = recordCache.get(directory);
  if (cached && cached.mtimeNs === mtimeNs) return [...cached.records];
  const records = await readRecordsFrom(directory);
  recordCache.set(directory, { mtimeNs, records });
  return [...records];
}

async function readRecordsFrom(directory: string): Promise<ConversationRecord[]> {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".json"))
    .sort()
    .slice(-MAX_SCANNED_SESSIONS);
  const records = await Promise.all(names.map(async (name) => {
    try {
      const parsed = JSON.parse(await readFile(join(directory, name), "utf8")) as ConversationRecord;
      if (parsed.version !== 1 || !parsed.id || !Array.isArray(parsed.exchanges)) return null;
      return parsed;
    } catch {
      return null;
    }
  }));

  return records
    .filter((record): record is ConversationRecord => record !== null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export async function retrieveRecentActionableOutcome(
  options: ConversationRetrievalOptions = {},
): Promise<ActionableOutcome | null> {
  const flydDir = options.flydDir ?? FLYD_DIR;
  const now = options.now?.() ?? new Date();
  const projectPath = resolve(options.projectPath ?? PROJECT.path);
  const records = (await readRecords(flydDir))
    .filter((record) => record.id !== options.excludeSessionId)
    .filter((record) => resolve(record.projectPath) === projectPath);
  const candidates: ActionableOutcome[] = [];
  for (const record of records) {
    for (let index = record.exchanges.length - 1; index >= 0; index -= 1) {
      const exchange = record.exchanges[index];
      const recordedAt = exchange.handoff?.recordedAt ?? exchange.recordedAt;
      const age = now.getTime() - new Date(recordedAt).getTime();
      if (!Number.isFinite(age) || age < 0 || age > MAX_ACTION_AGE_MS) continue;
      if (exchange.handoff) {
        candidates.push(exchange.handoff);
        continue;
      }
      const input = interpretAgentInput(exchange.user);
      if (input.kind === "coding") {
        candidates.push({
          outcome: input.outcome,
          sourceSessionId: record.id,
          sourceTurn: index,
          recordedAt: exchange.recordedAt,
        });
      }
    }
  }
  const seenOutcomes = new Set<string>();
  const unique = candidates
    .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))
    .filter((candidate) => {
      if (seenOutcomes.has(candidate.outcome)) return false;
      seenOutcomes.add(candidate.outcome);
      return true;
    });
  const latest = unique[0];
  if (!latest) return null;
  const competing = unique[1];
  if (competing && new Date(latest.recordedAt).getTime() - new Date(competing.recordedAt).getTime() < ACTION_AMBIGUITY_WINDOW_MS) {
    return null;
  }
  return latest;
}

const MAX_SCANNED_CHAT_TURNS = 400;

/**
 * The chat window and every other surface record each turn on the event spine
 * (chat.cognition), not as terminal records, so without these threads a fresh
 * session's "where did we leave off" only ever found the last terminal chat.
 */
function readChatThreads(flydDir: string): ConversationRecord[] {
  const path = join(flydDir, "intelligence.sqlite");
  if (!existsSync(path)) return [];
  let store: IntelligenceEventStore | undefined;
  try {
    store = new IntelligenceEventStore({ path });
    const threads = new Map<string, ConversationRecord>();
    for (const event of store.recentConversations(MAX_SCANNED_CHAT_TURNS).reverse()) {
      const turn = event.payload?.conversation as
        { sessionId?: unknown; user?: unknown; assistant?: unknown; projectIds?: unknown } | undefined;
      if (!turn || typeof turn.user !== "string") continue;
      const id = typeof turn.sessionId === "string" && turn.sessionId ? turn.sessionId : event.correlationId ?? `event-${event.sequence}`;
      const projects = Array.isArray(turn.projectIds) ? turn.projectIds.filter((p): p is string => typeof p === "string") : [];
      const thread = threads.get(id) ?? {
        version: 1 as const, id, project: "", projectPath: "", startedAt: event.capturedAt,
        updatedAt: event.capturedAt, title: sessionTitle(turn.user), exchanges: [],
      };
      for (const project of projects) {
        const name = project.replace(/^project:/, "");
        if (!thread.project.split(" ").includes(name)) thread.project = `${thread.project} ${name}`.trim();
      }
      thread.updatedAt = event.capturedAt;
      thread.exchanges.push({
        user: turn.user,
        assistant: typeof turn.assistant === "string" ? turn.assistant : "",
        recordedAt: event.capturedAt,
      });
      threads.set(id, thread);
    }
    return [...threads.values()];
  } catch {
    return [];
  } finally {
    store?.close();
  }
}

function countKeywordMatches(record: ConversationRecord, keywords: string[]): number {
  const content = [record.project, ...record.exchanges.map((exchange) => exchange.user)]
    .join("\n")
    .toLowerCase();
  return keywords.reduce((score, keyword) => score + (content.includes(keyword) ? 1 : 0), 0);
}

function selectedExchanges(
  record: ConversationRecord,
  keywords: string[],
  continuityQuestion: boolean,
): ConversationExchange[] {
  if (continuityQuestion) {
    const first = record.exchanges.slice(0, 3);
    const recent = record.exchanges.slice(-7);
    return [ ...new Map([ ...first, ...recent ].map((exchange) => [ exchange.recordedAt, exchange ])).values() ];
  }

  const matched = record.exchanges.filter((exchange) => {
    const content = exchange.user.toLowerCase();
    return keywords.some((keyword) => content.includes(keyword));
  });
  return matched.length > 0 ? matched.slice(-6) : record.exchanges.slice(-4);
}

function evidenceMatch(
  record: ConversationRecord,
  keywords: string[],
  continuityQuestion: boolean,
  now: Date,
): MemoryMatchSummary {
  const exchanges = selectedExchanges(record, keywords, continuityQuestion);
  const transcript = exchanges.map((exchange) => {
    const user = `George: ${cleanInline(exchange.user, 1_000)}`;
    if (!continuityQuestion) return user;
    return `${user}\nUnverified prior Flyd response: ${cleanInline(exchange.assistant, 1_000)}`;
  }).join("\n\n");
  const excerpt = [
    `Previous Flyd conversation: ${record.title}`,
    `Started ${record.startedAt}; last updated ${record.updatedAt}.`,
    transcript,
  ].join("\n").slice(0, MAX_EXCERPT_CHARS);
  const age = now.getTime() - new Date(record.updatedAt).getTime();

  return {
    id: `conversation:${record.id}`,
    path: `conversations/${record.id}`,
    excerpt,
    stale: age > 90 * 24 * 60 * 60 * 1_000,
    kind: "conversation",
    authority: continuityQuestion ? "conversation_context" : "user_observation",
    outcome: "unknown",
    updatedAt: record.updatedAt,
  };
}

export async function retrieveRecentConversationEvidence(
  query: string,
  options: ConversationRetrievalOptions = {},
): Promise<MemoryEvidence> {
  const flydDir = options.flydDir ?? FLYD_DIR;
  const continuityQuestion = CONTINUITY_QUESTION.test(query);
  const keywords = extractMemoryKeywords(query);
  if (!continuityQuestion && keywords.length === 0) {
    return { verdict: "insufficient", matches: [] };
  }
  const records = [...await readRecords(flydDir), ...readChatThreads(flydDir)]
    .filter((record) => record.id !== options.excludeSessionId)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  const ranked = continuityQuestion
    ? records
      .filter((record) => record.exchanges.some((exchange) => !CONTINUITY_QUESTION.test(exchange.user.trim())))
      .slice(0, 1)
    : records
      .map((record) => ({ record, score: countKeywordMatches(record, keywords) }))
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score || right.record.updatedAt.localeCompare(left.record.updatedAt))
      .slice(0, MAX_MATCHES)
      .map(({ record }) => record);

  const matches = ranked.map((record) =>
    evidenceMatch(record, keywords, continuityQuestion, options.now?.() ?? new Date())
  );
  return {
    verdict: matches.length > 0 ? "partial" : "insufficient",
    matches,
  };
}

function supportsTrustedClaim(match: MemoryMatchSummary): boolean {
  return match.authority === "user_confirmed"
    || match.authority === "verified_outcome"
    || match.authority === "durable_memory";
}

function canonicalMemoryKey(match: MemoryMatchSummary): string {
  const normalizedPath = match.path.replace(/\.md$/, "");
  if (normalizedPath.startsWith("conversations/")) return `conversation:${normalizedPath}`;
  return `${match.kind ?? "archive"}:${normalizedPath}`;
}

export function mergeAgentMemoryEvidence(
  query: string,
  evidence: MemoryEvidence[],
  maximum = 8,
): MemoryEvidence {
  let matches = evidence.flatMap((item) => item.matches);
  if (CONTINUITY_QUESTION.test(query)) {
    matches = matches
      .filter((match) => match.kind === "conversation")
      .sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? ""))
      .slice(0, 1);
  } else {
    const seen = new Set<string>();
    matches = matches.filter((match) => {
      const key = canonicalMemoryKey(match);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, maximum);
  }

  let remainingCharacters = MAX_MERGED_EVIDENCE_CHARS;
  matches = matches.flatMap((match) => {
    if (remainingCharacters <= 0) return [];
    const excerpt = match.excerpt.slice(0, remainingCharacters);
    remainingCharacters -= excerpt.length;
    return [{ ...match, excerpt }];
  });

  return {
    verdict: matches.some(supportsTrustedClaim)
      ? "sufficient"
      : matches.length > 0 ? "partial" : "insufficient",
    matches,
  };
}

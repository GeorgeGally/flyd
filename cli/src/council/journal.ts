import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import type { TurnUnderstanding } from "../runtime/conversation-presence.js";
import { defaultIntelligenceDbPath, IntelligenceEventStore, type StoredEvent } from "../intelligence/event-store.js";

// One continuous record of what George and Flyd said, across launches. Chat
// sessions are disposable; the journal is what the Archivist curates from and
// what the next conversation can pick up. A restart is a non-event.

export interface JournalTurn {
  id: string;
  at: string;
  user: string;
  assistant: string;
  sessionId?: string;
  turnNumber?: number;
  projectIds?: string[];
  /** Short "name: outcome" lines for tools the turn used. */
  tools?: string[];
  surface?: string;
  understanding?: TurnUnderstanding;
}

export function journalDir(): string {
  return process.env.FLYD_JOURNAL_DIR?.trim() || join(FLYD_DIR, "journal");
}

function dayFile(date: Date, dir: string): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return join(dir, `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.jsonl`);
}

export function appendJournalTurn(
  turn: Omit<JournalTurn, "id" | "at"> & { at?: Date },
  dir = journalDir(),
): JournalTurn {
  const at = turn.at ?? new Date();
  const entry: JournalTurn = {
    id: `${at.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: at.toISOString(),
    user: turn.user,
    assistant: turn.assistant,
    ...(turn.tools?.length ? { tools: turn.tools } : {}),
    ...(turn.surface ? { surface: turn.surface } : {}),
    ...(turn.understanding ? { understanding: turn.understanding } : {}),
  };
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  appendFileSync(dayFile(at, dir), `${JSON.stringify(entry)}\n`, { encoding: "utf8", mode: 0o600 });
  return entry;
}

/**
 * Physical legacy-files sweep for a specifically erased chat source. Historical
 * JSONL had no source label per line; preserve any non-conversation records
 * and post-erasure turns, remove only attributable old chat entries.
 * This file sweep is separate from canonical SQLite and MUST NOT be
 * reported as proof that every other archive/QMD/export was cleaned.
 */
export function purgeLegacyJournalBefore(cutoffIso: string, dir = journalDir()): number {
  if (!existsSync(dir) || !Number.isFinite(Date.parse(cutoffIso))) return 0;
  let removed = 0;
  for (const name of readdirSync(dir)) {
    if (!/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)) continue;
    const path = join(dir, name);
    try {
      if (!lstatSync(path).isFile()) continue;
      const lines = readFileSync(path, "utf8").split("\n");
      const kept: string[] = [];
      let removedFromFile = 0;
      for (const line of lines) {
        if (!line.trim()) continue;
        let row: Record<string, unknown>;
        try { row = JSON.parse(line) as Record<string, unknown>; }
        catch { kept.push(line); continue; }
        const isChat = typeof row.user === "string" && typeof row.assistant === "string";
        // An unknown timestamp on an attributable legacy chat is unsafe:
        // don't let it survive an explicit full-source erasure.
        if (isChat && (typeof row.at !== "string" || row.at <= cutoffIso)) { removed++; removedFromFile++; continue; }
        kept.push(line);
      }
      if (!removedFromFile) continue;
      if (!kept.length) { unlinkSync(path); continue; }
      const temp = path + "." + process.pid + ".erase.tmp";
      writeFileSync(temp, kept.join("\n") + "\n", { encoding: "utf8", mode: 0o600 });
      renameSync(temp, path);
    } catch { /* inaccessible file: keep outstanding erasure work visible */ }
  }
  return removed;
}

/** Turns strictly after `sinceIso`, oldest first. */
function turnsFromFile(sinceIso: string | null, dir: string, limit: number): JournalTurn[] {
  if (!existsSync(dir)) return [];
  const sinceDay = sinceIso ? sinceIso.slice(0, 10) : "";
  const turns: JournalTurn[] = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".jsonl")).sort()) {
    // Day files older than the cursor's day cannot hold newer turns (local vs UTC may differ by a day).
    if (sinceDay && file.slice(0, 10) < shiftDay(sinceDay, -1)) continue;
    for (const line of readFileSync(join(dir, file), "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const turn = JSON.parse(line) as JournalTurn;
        if (!sinceIso || turn.at > sinceIso) turns.push(turn);
      } catch {
        // A torn final line from a crash is skipped, never fatal.
      }
    }
  }
  turns.sort((a, b) => a.at.localeCompare(b.at));
  return turns.slice(-limit);
}

/** Words that open a turn Flyd wrote for itself (a background job, a review, a scheduled task), not George. */
export const FLYD_OWN_TURN = /^(?:Background job you took on for George:|You are checking work someone else did for George|You are reviewing work|Scheduled task George set up)/;

/** One conversation turn from the spine, or nothing when it isn't George talking to Flyd. */
function spineTurn(event: StoredEvent): JournalTurn | null {
  if (event.erased || !event.payload) return null;
  const value = event.payload.conversation;
  if (!value || typeof value !== "object") return null;
  const conversation = value as Record<string, unknown>;
  if (typeof conversation.user !== "string" || typeof conversation.assistant !== "string") return null;
  // Every conversation George had with Flyd (the window, the terminal, mobile), never the
  // turns Flyd ran for itself: scheduled jobs and background work it briefed in his name.
  const sessionId = typeof conversation.sessionId === "string" ? conversation.sessionId : "";
  if (sessionId.startsWith("agenda-") || sessionId.startsWith("landing-") || FLYD_OWN_TURN.test(conversation.user)) return null;
  return {
    id: event.id,
    at: event.capturedAt,
    user: conversation.user,
    assistant: conversation.assistant,
    ...(sessionId ? { sessionId } : {}),
    ...(typeof conversation.turnNumber === "number" ? { turnNumber: conversation.turnNumber } : {}),
    ...(Array.isArray(conversation.projectIds) ? { projectIds: conversation.projectIds.filter((id): id is string => typeof id === "string") } : {}),
    surface: sessionId.startsWith("view:") ? "conversation-view" : "cli",
  };
}

/**
 * Conversation turns from the event spine, read a page at a time in SQL: after
 * `sinceIso` the oldest `limit`, else the newest `limit`. Never the whole log.
 */
function viewTurnsFromEventSpine(sinceIso: string | null, limit: number): JournalTurn[] {
  const path = defaultIntelligenceDbPath();
  if (!existsSync(path)) return [];
  const store = new IntelligenceEventStore({ path });
  try {
    const turns: JournalTurn[] = [];
    const page = Math.min(Math.max(limit * 2, 50), 1000);
    let after = sinceIso ?? undefined;
    let before: string | undefined;
    while (turns.length < limit) {
      const events = store.readSourcePage("chat.cognition", sinceIso ? { after: after!, limit: page } : { ...(before ? { before } : {}), limit: page });
      for (const event of events) {
        const turn = spineTurn(event);
        if (turn) turns.push(turn);
      }
      if (events.length < page) break;
      if (sinceIso) after = events.at(-1)!.capturedAt;
      else before = events.at(-1)!.capturedAt;
    }
    const sorted = turns.sort((x, y) => x.at.localeCompare(y.at));
    return sinceIso ? sorted.slice(0, limit) : sorted.slice(-limit);
  } finally {
    store.close();
  }
}

/**
 * Legacy JSONL chat has no per-turn source grants. After the canonical chat
 * source has EVER been erased, old unlabelled journal files cannot be safely
 * replayed. A later renewed source writes new canonical events instead.
 * We fail closed on these legacy copies rather than silently resurrecting
 * a deleted conversation from a different local reader.
 */
function legacyJournalReadable(): boolean {
  const path = defaultIntelligenceDbPath();
  if (!existsSync(path)) return true;
  try {
    const store = new IntelligenceEventStore({ path });
    try { return store.latestTombstone("chat.cognition") === null; }
    finally { store.close(); }
  } catch { return false; }
}

/**
 * Turns after `sinceIso`, oldest first: a reader that advances a cursor to the last turn it
 * took must take the oldest `limit`, or a backlog longer than one batch is skipped for good.
 * With no cursor, the newest `limit`.
 */
export function readJournalSince(sinceIso: string | null, dir?: string, limit = 400): JournalTurn[] {
  const legacy = dir !== undefined || legacyJournalReadable()
    ? turnsFromFile(sinceIso, dir ?? journalDir(), sinceIso ? Infinity : limit) : [];
  const view = dir === undefined ? viewTurnsFromEventSpine(sinceIso, limit) : [];
  const turns = [...legacy, ...view].sort((a, b) => a.at.localeCompare(b.at));
  return sinceIso ? turns.slice(0, limit) : turns.slice(-limit);
}

/** The most recent turns, for continuity across launches. */
export function recentJournal(count: number, dir?: string): JournalTurn[] {
  const legacyDir = dir ?? journalDir();
  const legacy: JournalTurn[] = [];
  const includeLegacy = dir !== undefined || legacyJournalReadable();
  if (includeLegacy && existsSync(legacyDir)) {
    const files = readdirSync(legacyDir).filter((name) => name.endsWith(".jsonl")).sort().slice(-3);
    for (const file of files) {
      for (const line of readFileSync(join(legacyDir, file), "utf8").split("\n")) {
        if (!line.trim()) continue;
        try { legacy.push(JSON.parse(line) as JournalTurn); } catch { /* torn line */ }
      }
    }
  }
  const view = dir === undefined ? viewTurnsFromEventSpine(null, count) : [];
  return [...legacy, ...view].sort((a, b) => a.at.localeCompare(b.at)).slice(-count);
}

function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

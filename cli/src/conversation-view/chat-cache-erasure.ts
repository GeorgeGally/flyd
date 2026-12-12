import { existsSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../intelligence/event-store.js";

/**
 * Canonical source-revocation generation for private view caches. The cache
 * stores hash keys, but its VALUES contain the original conversation and must
 * not outlive a chat-source erasure. Never treat a failed source check as an
 * implicit grant to reuse a previously captured value.
 */
export function chatCacheEpoch(): string {
  if (!existsSync(defaultIntelligenceDbPath())) return "no-source-database";
  let store: IntelligenceEventStore | undefined;
  try {
    store = new IntelligenceEventStore();
    return store.latestTombstone("chat.cognition")?.erasedAt ?? "no-chat-erasure";
  } catch {
    return "source-unavailable";
  } finally {
    try { store?.close(); } catch { /* closed / unavailable */ }
  }
}

/**
 * Remove user-speech-derived view caches and their interrupted atomic writes.
 * Run after the canonical tombstone is committed; running twice is harmless.
 * This intentionally does not touch logs, screenshots, other private files or
 * conversations kept by another application.
 */
export function purgeErasedChatViewCaches(root = join(homedir(), ".flyd", "view")): number {
  if (!existsSync(root)) return 0;
  let names: string[] = [];
  try { names = readdirSync(root); } catch { return 0; }
  let removed = 0;
  for (const name of names) {
    if (!/^(?:summaries|interpretations)\.json(?:\.[0-9]+\.tmp)?$/.test(name)) continue;
    try { rmSync(join(root, name)); removed++; } catch { /* retry next sweep */ }
  }
  return removed;
}

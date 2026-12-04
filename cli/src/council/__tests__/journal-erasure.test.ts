import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { appendJournalTurn, purgeLegacyJournalBefore, readJournalSince, recentJournal } from "../journal.js";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("does not replay old unscoped JSONL chat after canonical source erasure, even if source is renewed", () => {
  const root = mkdtempSync(join(tmpdir(), "flyd-journal-erasure-"));
  roots.push(root);
  vi.stubEnv("FLYD_DIR", root);
  vi.stubEnv("FLYD_JOURNAL_DIR", join(root, "journal"));
  appendJournalTurn({ user: "A private old conversation about a lighthouse.", assistant: "I saw it." }, join(root, "journal"));
  expect(readJournalSince(null).some(turn => turn.user.includes("lighthouse"))).toBe(true);
  const store = new IntelligenceEventStore();
  try {
    store.eraseSource("chat.cognition");
    expect(readJournalSince(null)).toEqual([]);
    expect(recentJournal(12)).toEqual([]);
    store.renewSource("chat.cognition");
    expect(readJournalSince(null)).toEqual([]);
    // Only explicitly supplied fixture directories bypass this runtime guard.
    expect(readJournalSince(null, join(root, "journal")).length).toBe(1);
    expect(purgeLegacyJournalBefore(store.latestTombstone("chat.cognition")!.erasedAt, join(root, "journal"))).toBe(1);
    expect(purgeLegacyJournalBefore(store.latestTombstone("chat.cognition")!.erasedAt, join(root, "journal"))).toBe(0);
    expect(readJournalSince(null, join(root, "journal"))).toEqual([]);
  } finally { store.close(); }
});

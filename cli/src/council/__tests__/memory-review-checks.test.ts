import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runPersonalTool } from "../../runtime/personal-tools.js";
import { applyMemoryOps, memoryPaths, pendingMemoryReviews, readMemoryEntries } from "../memory-store.js";
import { markReviewAsked, reviewCheckBrief, selectReviewCheck } from "../memory-review-checks.js";

const roots: string[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "flyd-held-review-"));
  roots.push(dir);
  vi.stubEnv("FLYD_DIR", dir);
  vi.stubEnv("FLYD_MEMORY_DIR", dir);
  const store = new IntelligenceEventStore();
  const curator = new CognitiveCurator(store);
  let session = 0;
  const source = (message: string) => "event:" + curator.recordConversationTurn({ sessionId: "held-" + session++, user: message, assistant: "Noted." });
  return { store, source, paths: memoryPaths(dir) };
}
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("held memories are checked in conversation, not queued", () => {
  it("raises a held People item only when the conversation touches it, then settles it on his confirmation", async () => {
    const { store, source, paths } = fixture();
    try {
      const ref = source("Sam is moving to Ubud next month. Anyway, back to the market layout.");
      expect(applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [ref] }], { paths, auto: true }).added).toBe(0);
      const [held] = pendingMemoryReviews(paths);
      expect(held.reason).toBe("protected_personal_or_people_page");

      expect(selectReviewCheck("What time does the venue open on Saturday?", store, new Date(), paths)).toBeNull();
      const check = selectReviewCheck("Can Sam still help with setup once she's in Ubud?", store, new Date(), paths);
      expect(check).toMatchObject({ mode: "ask", excerpt: "Sam is moving to Ubud next month." });
      const brief = reviewCheckBrief(check!);
      expect(brief).toContain(held.id);
      expect(brief).toContain("Never state it as a fact");
      expect(brief).not.toContain("back to the market layout");

      const reply = await runPersonalTool("remember", { action: "confirm", match: held.id, text: "Sam moves to Ubud in January." });
      expect(reply).toContain("Saved as confirmed");
      expect(readMemoryEntries(paths, false)).toContainEqual(expect.objectContaining({ section: "People", text: "Sam moves to Ubud in January." }));
      expect(pendingMemoryReviews(paths)).toEqual([]);
    } finally { store.close(); }
  });

  it("asks once, keeps it open for his reply, then stays quiet until the cooldown passes", () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [source("Sam is moving to Ubud next month.")] }], { paths, auto: true });
      const [held] = pendingMemoryReviews(paths);
      const asked = new Date("2026-12-04T10:00:00Z");
      markReviewAsked(held.id, asked, paths);
      expect(selectReviewCheck("yes", store, new Date(asked.getTime() + HOUR), paths)?.mode).toBe("awaiting");
      expect(selectReviewCheck("Sam in Ubud plans", store, new Date(asked.getTime() + 3 * HOUR), paths)).toBeNull();
      expect(selectReviewCheck("Sam in Ubud plans", store, new Date(asked.getTime() + 15 * DAY), paths)?.mode).toBe("ask");

      // Holding the same note again must not restart the question.
      applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [source("Sam is moving to Ubud next month.")] }], { paths, auto: true });
      expect(pendingMemoryReviews(paths).find(item => item.id === held.id)?.askedAt).toBe(asked.toISOString());
    } finally { store.close(); }
  });

  it("a confirmed contradiction replaces the old fact; a dismissed one changes nothing", async () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([{ op: "add", section: "Facts", text: "Launch date is December 12." }], { paths });
      applyMemoryOps([{ op: "add", section: "Facts", text: "Launch date is now January 9.", sources: [source("Launch date is now January 9.")] }], { paths, auto: true });
      const [conflict] = pendingMemoryReviews(paths);
      expect(conflict.reason).toBe("possible_conflict");
      await runPersonalTool("remember", { action: "confirm", match: conflict.id, text: "Launch date is January 9." });
      expect(readMemoryEntries(paths, false).map(entry => entry.text)).toEqual(["Launch date is January 9."]);

      applyMemoryOps([{ op: "add", section: "Facts", text: "Launch date is now February 2.", sources: [source("Launch date is now February 2?")] }], { paths, auto: true });
      const [second] = pendingMemoryReviews(paths);
      expect(await runPersonalTool("remember", { action: "dismiss", match: second.id })).toContain("Dropped");
      expect(pendingMemoryReviews(paths)).toEqual([]);
      expect(readMemoryEntries(paths, false).map(entry => entry.text)).toEqual(["Launch date is January 9."]);
    } finally { store.close(); }
  });

  it("never raises a held item whose original conversation was erased", () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [source("Sam is moving to Ubud next month.")] }], { paths, auto: true });
      store.eraseSource("chat.cognition");
      expect(selectReviewCheck("Is Sam in Ubud yet?", store, new Date(), paths)).toBeNull();
    } finally { store.close(); }
  });
});

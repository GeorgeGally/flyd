import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runPersonalTool } from "../../runtime/personal-tools.js";
import { applyMemoryOps, memoryPaths, pendingMemoryReviews, readMemoryEntries } from "../memory-store.js";
import { answerAskedAbout, confirmReview, markReviewAsked, reviewCheckBrief, selectReviewCheck } from "../memory-review-checks.js";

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

      markReviewAsked(held.id);
      const reply = await runPersonalTool("remember", { action: "confirm", match: held.id, text: "Sam moves to Ubud in January." }, { userMessage: "Yes, Sam moves to Ubud in January." });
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
      markReviewAsked(conflict.id);
      await runPersonalTool("remember", { action: "confirm", match: conflict.id, text: "Launch date is January 9." }, { userMessage: "Yes, January 9 is correct." });
      expect(readMemoryEntries(paths, false).map(entry => entry.text)).toEqual(["Launch date is January 9."]);

      applyMemoryOps([{ op: "add", section: "Facts", text: "Launch date is now February 2.", sources: [source("Launch date is now February 2?")] }], { paths, auto: true });
      const [second] = pendingMemoryReviews(paths);
      markReviewAsked(second.id);
      expect(await runPersonalTool("remember", { action: "dismiss", match: second.id }, { userMessage: "No, that's wrong." })).toContain("Dropped");
      expect(pendingMemoryReviews(paths)).toEqual([]);
      expect(readMemoryEntries(paths, false).map(entry => entry.text)).toEqual(["Launch date is January 9."]);
    } finally { store.close(); }
  });

  it("asks about the sentence that was held, not another sentence of the same message", () => {
    const { store, source, paths } = fixture();
    try {
      const ref = source("The market moves to Block42 in December. Sam is moving to Ubud next month.");
      applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [ref] }], { paths, auto: true });
      expect(pendingMemoryReviews(paths)[0].sentence).toBe(1);
      expect(selectReviewCheck("Block42 market setup for December", store, new Date(), paths)).toBeNull();
      expect(selectReviewCheck("Is Sam still around before Ubud?", store, new Date(), paths)?.excerpt).toBe("Sam is moving to Ubud next month.");
    } finally { store.close(); }
  });

  it("dates the check by when he said it, not when it was held", () => {
    const { store, source, paths } = fixture();
    try {
      const ref = source("Sam is moving to Ubud next month.");
      applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [ref] }], { paths, auto: true, now: new Date("2027-03-01T00:00:00Z") });
      const check = selectReviewCheck("Sam and Ubud", store, new Date("2027-03-02T00:00:00Z"), paths)!;
      const said = store.getByEventReference(ref)!.capturedAt.slice(0, 10);
      expect(reviewCheckBrief(check)).toContain(`On ${said} he said`);
      expect(said).not.toBe("2027-03-01");
    } finally { store.close(); }
  });

  it("only counts as asked when the answer visibly asks about it", () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [source("Sam is moving to Ubud next month.")] }], { paths, auto: true });
      const check = selectReviewCheck("Sam in Ubud", store, new Date(), paths)!;
      expect(answerAskedAbout(check, "Setup starts at 7. Is Sam still moving to Ubud next month?")).toBe(true);
      expect(answerAskedAbout(check, "Setup starts at 7. Want me to draft the vendor list?")).toBe(false);
      expect(answerAskedAbout(check, "Sam can help until she moves to Ubud.")).toBe(false);
    } finally { store.close(); }
  });

  it("confirming text he once rejected saves it and only then replaces the old fact", () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([{ op: "add", section: "Facts", text: "Launch date is January 9." }], { paths });
      const rejected = readMemoryEntries(paths, false)[0].id;
      applyMemoryOps([{ op: "archive", id: rejected, reason: "rejected by user", userConfirmed: true }], { paths });
      applyMemoryOps([{ op: "add", section: "Facts", text: "Launch date is December 12." }], { paths });
      applyMemoryOps([{ op: "add", section: "Facts", text: "Launch date is now January 9.", sources: [source("Launch date is now January 9.")] }], { paths, auto: true });
      const [held] = pendingMemoryReviews(paths);
      markReviewAsked(held.id, new Date(), paths);
      expect(confirmReview(held.id, "Launch date is January 9.", paths, new Date(), "Yes, January 9 is correct.").status).toBe("saved");
      expect(readMemoryEntries(paths, false).map(entry => entry.text)).toEqual(["Launch date is January 9."]);
      expect(pendingMemoryReviews(paths)).toEqual([]);
    } finally { store.close(); }
  });

  it("does not let a model confirm or dismiss a held fact without a recent user reply", async () => {
    const { store, source, paths } = fixture();
    try {
      const ref = source("Sam is moving to Ubud next month.");
      applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [ref] }], { paths, auto: true });
      const held = pendingMemoryReviews(paths)[0]!;
      const bogus = await runPersonalTool("remember", { action: "confirm", match: held.id, text: "Sam moves to Singapore tomorrow." });
      expect(bogus).toContain("Not saved");
      expect(await runPersonalTool("remember", { action: "dismiss", match: held.id })).toContain("Not dismissed");
      markReviewAsked(held.id, new Date(), paths);
      const invented = await runPersonalTool("remember", { action: "confirm", match: held.id, text: "Sam moves to Singapore tomorrow." }, { userMessage: "Yes, that's true." });
      expect(invented).toContain("Not saved");
      expect(pendingMemoryReviews(paths)).toHaveLength(1);
      expect(readMemoryEntries(paths, false)).toEqual([]);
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

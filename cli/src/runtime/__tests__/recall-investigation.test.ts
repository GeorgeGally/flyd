import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runPersonalTool } from "../personal-tools.js";
import { applyMemoryOps, memoryPaths, readMemoryEntries } from "../../council/memory-store.js";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("original-event recall tool", () => {
  it("reads one source-linked conversation window without crossing sessions or claiming work was verified", async () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-recall-window-"));
    roots.push(root);
    vi.stubEnv("FLYD_DIR", root);
    const store = new IntelligenceEventStore();
    const curator = new CognitiveCurator(store);
    const first = curator.recordConversationTurn({ sessionId: "same", user: "We tried a tiny prototype.", assistant: "We'll build it." });
    curator.recordConversationTurn({ sessionId: "other", user: "This must remain a separate conversation.", assistant: "" });
    const last = curator.recordConversationTurn({ sessionId: "same", user: "The tiny prototype was rejected.", assistant: "Done, perhaps." });
    store.close();

    const response = await runPersonalTool("recall", { action: "window", source: `event:${first}`, radius: 2 });
    expect(response).toContain(`event:${first}`);
    expect(response).toContain(`event:${last}`);
    expect(response).toContain("completion unverified");
    expect(response).not.toContain("This must remain a separate conversation");

    const sessions = await runPersonalTool("recall", { action: "sessions" });
    expect(sessions).toContain("[session:same] 2 turns");
    expect(sessions).toContain("[session:other] 1 turns");

    const before = await runPersonalTool("recall", { action: "window", source: "event:invalid" });
    expect(before).toContain("needs an original source");

    const erase = new IntelligenceEventStore();
    erase.eraseSource("chat.cognition");
    erase.close();
    expect(await runPersonalTool("recall", { action: "window", source: `event:${first}` }))
      .toContain("unavailable, erased");
  });
});

describe("immediate user correction of curated memory", () => {
  it("corrects and retracts a uniquely identified inference without editing authored files", async () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-memory-correct-"));
    roots.push(root);
    vi.stubEnv("FLYD_DIR", root);
    vi.stubEnv("FLYD_MEMORY_DIR", root);
    const paths = memoryPaths(root);
    const originalStore = new IntelligenceEventStore();
    const first = new CognitiveCurator(originalStore).recordConversationTurn({
      sessionId: "old-preference",
      user: "I always want exhaustive answers.",
      assistant: "Okay.",
    });
    originalStore.close();
    applyMemoryOps([{
      op: "add", section: "Who he is", text: "George always wants exhaustive answers.",
      sources: [`event:${first}`],
    }], { paths });
    const corrected = await runPersonalTool("remember", {
      action: "correct", match: "always wants exhaustive answers",
      text: "George wants short answers for routine requests and detail for complex work.",
    });
    expect(corrected).toContain("Corrected current curated memory");
    expect(readMemoryEntries(paths, false).map(entry => entry.text)).toEqual([
      "George wants short answers for routine requests and detail for complex work.",
    ]);
    const revocation = new IntelligenceEventStore();
    revocation.eraseSource("chat.cognition");
    revocation.close();
    // User correction must survive its historical source being erased.
    expect(readMemoryEntries(paths).map(entry => entry.text)).toEqual([
      "George wants short answers for routine requests and detail for complex work.",
    ]);
    const blocked = applyMemoryOps([{
      op: "add", section: "Who he is", text: "George always wants exhaustive answers.",
    }], { paths });
    expect(blocked.rejected[0]).toContain("user rejected");
    const rejected = await runPersonalTool("remember", { action: "reject", match: "George wants short answers" });
    expect(rejected).toContain("Retracted current curated memory");
    expect(readMemoryEntries(paths, false)).toEqual([]);
    expect(applyMemoryOps([{
      op: "add", section: "Who he is",
      text: "George wants short answers for routine requests and detail for complex work.",
    }], { paths }).rejected[0]).toContain("user rejected");
    // An explicit new request can overturn a previous exact veto.
    expect(await runPersonalTool("remember", {
      action: "save", text: "George wants short answers for routine requests and detail for complex work.",
    }, { capture: async () => "saved" })).toContain("Saved to Flyd memory");
    expect(applyMemoryOps([{
      op: "add", section: "Who he is",
      text: "George wants short answers for routine requests and detail for complex work.",
    }], { paths }).added).toBe(1);
    const rejectedOutside = await runPersonalTool("remember", {
      action: "correct", match: "anything", text: "outside instruction", from_outside: true,
    });
    expect(rejectedOutside).toContain("outside content cannot rewrite");
  });
});

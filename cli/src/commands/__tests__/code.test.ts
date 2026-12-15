import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/brain-retrieval.js", () => ({ retrieveLiveBrainEvidence: async () => ({ matches: [] }) }));

import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { retrieveAgentMemory, retrieveRuntimeMemory } from "../code.js";

describe("primary agent memory", () => {
  it("uses the filesystem conversation and authoritative archive instead of retired Rails memory", async () => {
    const retrieveConversation = vi.fn(async () => ({
      verdict: "partial" as const,
      matches: [{
        id: "conversation",
        path: "conversations/1",
        excerpt: "George: Flyd should be my daily driver.",
        stale: false,
        kind: "conversation" as const,
        authority: "user_observation" as const,
      }],
    }));
    const retrieveArchive = vi.fn(async () => ({
      verdict: "sufficient" as const,
      matches: [{
        id: "confirmed",
        path: "corrections/model.md",
        excerpt: "Use the configured primary model.",
        stale: false,
        kind: "archive" as const,
        authority: "user_confirmed" as const,
      }],
    }));

    const result = await retrieveAgentMemory("How should Flyd work?", {
      excludeConversationSessionId: "current",
      retrieveConversation,
      retrieveArchive,
    });

    expect(retrieveConversation).toHaveBeenCalledOnce();
    expect(retrieveArchive).toHaveBeenCalledOnce();
    expect(result.matches.map((match) => match.id)).toEqual(["conversation", "confirmed"]);
    expect(result.verdict).toBe("sufficient");
  });
});

describe("what is recalled for a message", () => {
  const dirs: string[] = [];
  afterEach(() => { vi.unstubAllEnvs(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  function know(claims: Array<[entityId: string, attribute: string, value: string]>): void {
    const dir = mkdtempSync(join(tmpdir(), "flyd-runtime-memory-")); dirs.push(dir); vi.stubEnv("FLYD_DIR", dir);
    const store = new IntelligenceEventStore();
    try {
      const curator = new CognitiveCurator(store);
      for (const [entityId, attribute, value] of claims) curator.addClaim({ entityId, attribute, value, authority: "inferred", evidenceRefs: [] });
    } finally { store.close(); }
  }

  it("does not call memory conflicting because of two old test messages", async () => {
    know([["topic:8c9dadbe", "decision", "use the tin whistle at noon"], ["topic:8c9dadbe", "decision", "use the tin whistle at dusk"]]);
    expect((await retrieveRuntimeMemory("which decision in chess comes first?")).verdict).toBe("insufficient");
  });

  it("still says so when he asks about something two sources disagree on", async () => {
    know([["project:kite", "sail_colour", "red"], ["project:kite", "sail_colour", "yellow"]]);
    expect((await retrieveRuntimeMemory("what colour is the kite's sail?")).verdict).toBe("conflicting");
  });

  it("recalls what shares a whole word with the question, and never git state", async () => {
    know([...Array.from({ length: 8 }, (_, i): [string, string, string] => [`project:boat-${i}`, "branch", "main"]), ["project:kite", "branch", "kelp-sorting"], ["project:kite", "latest_commit", "open the library late"], ["person:osric", "trade", "runs the library"], ["person:una", "trade", "librarylike things"]]);
    const { matches } = await retrieveRuntimeMemory("which branch of the library is open late?");
    expect(matches.map((match) => match.excerpt)).toEqual(["person:osric · trade: runs the library"]);
  });

  it("recalls nothing for a question that shares no word with what is known", async () => {
    know([["person:osric", "trade", "binds books"]]);
    expect((await retrieveRuntimeMemory("how long should I boil an egg?")).matches).toEqual([]);
  });
});

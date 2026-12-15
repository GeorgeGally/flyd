import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("../../lib/brain-retrieval.js", () => ({
  retrieveLiveBrainEvidence: async () => ({
    matches: [1, 2, 3, 4].map(i => ({
      id: "brain:" + i, confidence: 0.9 - i / 100, epistemicStatus: "curated",
      content: { excerpt: "Curated dictation note " + i, path: "notes/" + i + ".md" },
      confidenceProfile: { freshness: 0.5 },
    })),
  }),
}));

import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { CognitiveCurator } from "../curator/curator.js";
import { ingestKnowledgeCorrection } from "../curator/knowledge-repair.js";
import { queryMemory } from "../memory.js";

const dirs: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("memory conversation hits", () => {
  it("keeps reranked memory when many recent turns mention a query term", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-memory-")); dirs.push(dir); vi.stubEnv("FLYD_DIR", dir);
    const store = new IntelligenceEventStore();
    try {
      const curator = new CognitiveCurator(store);
      for (let i = 0; i < 10; i++) curator.recordConversationTurn({ sessionId: "s" + i, user: "Flyd chat turn " + i, assistant: "" });
    } finally { store.close(); }
    const result = await queryMemory({ text: "status of flyd dictation", limit: 8, useJev: false });
    expect(result.relevant).toHaveLength(8);
    expect(result.relevant.filter(r => r.id.startsWith("brain:"))).toHaveLength(4);
    expect(result.relevant.filter(r => r.id.startsWith("conversation:"))).toHaveLength(4);
    expect(result.relevant[0].id).toBe("brain:1");
  });
});

describe("what the world model gives a question", () => {
  const PROJECT = "project:paperboat";
  const UNRELATED = [
    "how long should I boil an egg?",
    "what is a good name for a goldfish?",
    "which decision in chess comes first?",
    "can you recommend a constraint solver for a puzzle?",
    "tell me a fact about the moon",
  ];
  function seed(write: (curator: CognitiveCurator, store: IntelligenceEventStore) => void): void {
    const dir = mkdtempSync(join(tmpdir(), "flyd-claims-")); dirs.push(dir);
    vi.stubEnv("FLYD_DIR", dir); vi.stubEnv("FLYD_KNOWLEDGE_REPAIR", "active");
    const store = new IntelligenceEventStore();
    try { write(new CognitiveCurator(store), store); } finally { store.close(); }
  }
  const scraps = (curator: CognitiveCurator) => {
    const scrap = { parentEntityId: PROJECT, authority: "inferred" as const, evidenceRefs: [] };
    curator.addClaim({ ...scrap, entityId: "topic:0f1e2d3c", attribute: "fact:aa11", value: "the awning is now striped" });
    curator.addClaim({ ...scrap, entityId: "topic:4b5a6978", attribute: "constraint", value: "the oars must be varnished twice" });
    // Someone trying a command twice with different values, long ago.
    for (const value of ["use the tin whistle at noon", "use the tin whistle at dusk"]) {
      curator.addClaim({ ...scrap, entityId: "topic:8c9dadbe", attribute: "decision", value });
    }
    curator.addRelation({ fromId: "topic:4b5a6978", type: "requires", toId: "topic:0f1e2d3c", evidenceRefs: [] });
  };

  it.each(UNRELATED)("gives no topic scrap and no dispute for: %s", async (text) => {
    seed(scraps);
    for (const scope of [{}, { projectIds: [PROJECT] }]) {
      const memory = await queryMemory({ text, ...scope, temporalFrame: "mixed", includeHistorical: true, useJev: false });
      expect(memory.current).toEqual([]);
      expect(memory.historical).toEqual([]);
      expect(memory.conflicts).toEqual([]);
      expect(memory.gaps).toEqual([]);
    }
  });

  it("keeps a corrected fact for every question, whatever the project in play and however many claims match", async () => {
    seed((curator, store) => {
      scraps(curator);
      for (let i = 0; i < 12; i++) curator.addClaim({ entityId: PROJECT, attribute: `fold_${i}`, value: "scored by hand", authority: "inferred", evidenceRefs: [] });
      ingestKnowledgeCorrection("Wexcombe deadline is 2031-02-01", "first", store);
      ingestKnowledgeCorrection("Correction: Wexcombe deadline is 2031-03-09", "second", store);
    });
    const memory = await queryMemory({ text: "how long should I boil an egg?", projectIds: [PROJECT], limit: 4, useJev: false });
    expect(memory.current.filter((claim) => claim.repairId).map((claim) => claim.value)).toEqual(["2031-03-09"]);
    expect(memory.current.filter((claim) => !claim.repairId)).toHaveLength(4);
  });

  const known = (curator: CognitiveCurator) => {
    for (const [entityId, attribute, value] of [
      ["person:osric", "trade", "binds books"],
      ["preference:ferry", "sailing", "the early one"],
      [PROJECT, "paper_weight", "300 gsm"],
    ]) curator.addClaim({ entityId, attribute, value, authority: "user_confirmed", evidenceRefs: [] });
  };

  it("matches the rest by the words of the question, beside the project in play", async () => {
    seed(known);
    const ask = async (text: string, projectIds?: string[]) =>
      (await queryMemory({ text, projectIds, useJev: false })).current.map((claim) => claim.entityId);
    expect(await ask("what does Osric do?")).toEqual(["person:osric"]);
    expect(await ask("who binds a book?")).toEqual(["person:osric"]);
    expect(await ask("what does Osric do?", [PROJECT])).toEqual([PROJECT, "person:osric"]);
  });

  it("never comes back empty when no word matches and something is known", async () => {
    seed((curator) => { scraps(curator); known(curator); });
    const memory = await queryMemory({ text: "how long should I boil an egg?", useJev: false });
    expect(memory.current.map((claim) => claim.entityId)).toEqual(["person:osric", "preference:ferry", PROJECT]);
  });

  it.each([undefined, ["project:seagull"]])("gives no other checkout's branch or commit to an unrelated question (project in play: %s)", async (projectIds) => {
    seed((curator) => {
      known(curator);
      for (const [attribute, value] of [["branch", "fm/sail-rig"], ["latest_commit", "abc1234 patch the mast"]]) {
        curator.addClaim({ entityId: PROJECT, attribute, value, authority: "inferred", evidenceRefs: [] });
      }
    });
    const memory = await queryMemory({ text: "how long should I boil an egg?", projectIds, useJev: false });
    expect(memory.current.map((claim) => claim.attribute).sort()).toEqual(["paper_weight", "sailing", "trade"]);
  });

  it("raises a real disagreement only when the question is about it", async () => {
    seed((curator) => {
      for (const value of ["red", "yellow"]) curator.addClaim({ entityId: PROJECT, attribute: "sail_colour", value, authority: "user_confirmed", evidenceRefs: [] });
    });
    const conflicts = async (text: string) => (await queryMemory({ text, projectIds: [PROJECT], useJev: false })).conflicts;
    expect(await conflicts("how long should I boil an egg?")).toEqual([]);
    expect((await conflicts("what colour is the sail?"))[0]?.claims.sort()).toEqual(["red", "yellow"]);
  });

  it.each(["agenda-morning", "job-0a1b2c3d"])("never shows a %s prompt that is already stored as his words", async (sessionId) => {
    seed((curator) => {
      curator.recordConversationTurn({ sessionId, user: "Gather kayak rental prices for the harbour", assistant: "Twelve an hour." });
      curator.recordConversationTurn({ sessionId: "view:window:a", user: "the kayak rental is by the old pier", assistant: "Noted." });
    });
    const memory = await queryMemory({ text: "kayak rental at the harbour", useJev: false });
    const said = memory.relevant.map((item) => item.content).filter((text) => text.startsWith("User:"));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("old pier");
  });
});

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../event-store.js";

const roots: string[] = [];
function fixture(): { store: IntelligenceEventStore; path: string } {
  const root = mkdtempSync(join(tmpdir(), "flyd-fts-"));
  roots.push(root);
  const path = join(root, `history-${randomUUID()}.sqlite`);
  return { store: new IntelligenceEventStore({ path }), path };
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("original conversation FTS5", () => {
  it("ranks original user speech, and never searches invented assistant replies", () => {
    const { store } = fixture();
    try {
      const curator = new CognitiveCurator(store);
      const first = curator.recordConversationTurn({
        sessionId: "earlier",
        user: "The Verdigris prototype uses a paper membrane.",
        assistant: "I will remember that.",
        projectIds: ["project-a"],
      });
      curator.recordConversationTurn({
        sessionId: "later",
        user: "A quick update about an unrelated project.",
        assistant: "I secretly invented the Verdigris prototype here.",
        projectIds: ["project-b"],
      });
      expect(store.searchConversations(["Verdigris"]).map(hit => hit.sequence)).toEqual([first]);
      expect(store.searchConversations(["Verdigris"], ["project-b"])).toEqual([]);
      expect(store.searchConversations(["Verdigris"], ["project-a"]).map(hit => hit.sequence)).toEqual([first]);
      expect(store.searchConversations(["nonexistentword"])).toEqual([]);
    } finally { store.close(); }
  });

  it("never returns a prompt Flyd wrote for its own job or schedule as something George said", () => {
    const { store } = fixture();
    try {
      const curator = new CognitiveCurator(store);
      const his = curator.recordConversationTurn({ sessionId: "view:window:a", user: "The Verdigris kite needs a longer tail.", assistant: "" });
      for (let i = 0; i < 12; i++) {
        curator.recordConversationTurn({ sessionId: `job-${i}`, user: "Background job you took on for George: Verdigris Verdigris Verdigris", assistant: "" });
        curator.recordConversationTurn({ sessionId: `agenda-${i}`, user: "Scheduled task George set up earlier (daily): Verdigris Verdigris", assistant: "" });
      }
      const noSession = curator.recordConversationTurn({ sessionId: "", user: "Verdigris again, from an older surface.", assistant: "" });
      // Filtered before the limit: stored robot prompts must not crowd his words out.
      expect(store.searchConversations(["Verdigris"], [], 4).map((event) => event.sequence).sort()).toEqual([his, noSession].sort());
      expect(store.recentConversations(4).map((event) => event.sequence)).toEqual([noSession, his]);
      expect(store.conversationSessions().map((session) => session.sessionId).filter((id) => /^(?:job|agenda)-/.test(id))).toEqual([]);
    } finally { store.close(); }
  });

  it("shows only surrounding turns in the same session and preserves original order", () => {
    const { store } = fixture();
    try {
      const curator = new CognitiveCurator(store);
      const a = curator.recordConversationTurn({ sessionId: "s1", user: "We chose a quiet radio station.", assistant: "" });
      curator.recordConversationTurn({ sessionId: "other", user: "A secret unrelated conversation.", assistant: "" });
      const b = curator.recordConversationTurn({ sessionId: "s1", user: "We rejected the loud artwork.", assistant: "" });
      const c = curator.recordConversationTurn({ sessionId: "s1", user: "We kept the quiet artwork.", assistant: "" });
      expect(store.conversationWindow(b, 1).map(item => item.sequence)).toEqual([a, b, c]);
      expect(store.conversationSessions().find(s => s.sessionId === "s1")?.turns).toBe(3);
      expect(store.conversationWindow(1000000)).toEqual([]);
    } finally { store.close(); }
  });

  it("backfills once and atomically drops FTS copies on source erasure and restart", () => {
    const { store, path } = fixture();
    const curator = new CognitiveCurator(store);
    const seq = curator.recordConversationTurn({
      sessionId: "sensitive",
      user: "Rare personal memory about the Sycamore lantern.",
      assistant: "",
    });
    expect(store.searchConversations(["Sycamore"]).map(event => event.sequence)).toEqual([seq]);
    store.close();

    const restarted = new IntelligenceEventStore({ path });
    try {
      expect(restarted.searchConversations(["Sycamore"])).toHaveLength(1);
      expect(restarted.eraseSource("chat.cognition").affectedSequences).toContain(seq);
      expect(restarted.searchConversations(["Sycamore"])).toEqual([]);
      expect(restarted.conversationWindow(seq)).toEqual([]);
      expect(restarted.conversationSessions()).toEqual([]);
      expect(restarted.getBySequence(seq)?.payload).toBeUndefined();
    } finally { restarted.close(); }

    const finalStore = new IntelligenceEventStore({ path });
    try {
      expect(finalStore.searchConversations(["Sycamore"])).toEqual([]);
    } finally { finalStore.close(); }
  });

  it("traces decisions to original evidence and retracts Curator descendants on source erasure", () => {
    const { store } = fixture();
    try {
      const curator = new CognitiveCurator(store);
      const original = curator.recordConversationTurn({
        sessionId: "decision",
        user: "We decided the exhibition should be quiet.",
        assistant: "We will build it.",
      });
      const decision = curator.addClaim({
        entityId: "project:exhibition", attribute: "decision", value: "quiet",
        authority: "inferred", evidenceRefs: [`event:${original}`],
      });
      const consequence = curator.addClaim({
        entityId: "project:exhibition", attribute: "outcome", value: "reviewed",
        authority: "inferred", evidenceRefs: [`event:${decision}`],
      });
      expect(store.traceEvent(`event:${original}`).map(event => event.sequence))
        .toEqual([original, decision, consequence]);
      expect(store.traceEvent(`event:${consequence}`).map(event => event.sequence))
        .toEqual([original, decision, consequence]);
      store.eraseSource("chat.cognition");
      expect(store.getBySequence(decision)?.erased).toBe(true);
      expect(store.getBySequence(consequence)?.erased).toBe(true);
      expect(store.traceEvent(`event:${original}`)).toEqual([]);
      expect(store.traceEvent(`event:${decision}`)).toEqual([]);
    } finally { store.close(); }
  });

  it("does not execute FTS operators embedded in user queries", () => {
    const { store } = fixture();
    try {
      const curator = new CognitiveCurator(store);
      curator.recordConversationTurn({ sessionId: "safe", user: "Our northstar design was approved.", assistant: "" });
      expect(() => store.searchConversations(['northstar" OR nothing :'], [], 4)).not.toThrow();
      expect(store.searchConversations(["northstar"]).length).toBe(1);
    } finally { store.close(); }
  });
});

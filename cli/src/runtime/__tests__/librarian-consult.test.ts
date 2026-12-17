import { describe, expect, it, vi } from "vitest";
import type { ContextCandidate } from "../../context/candidates.js";
import type { ConversationTurn } from "../agent-session.js";
import { respondToConversation } from "../conversation-responder.js";
import { consultLibrarian, consultQuery, conversationTurns, keepLookups } from "../librarian-consult.js";

// Every name and fact here is invented.
vi.setConfig({ testTimeout: 20_000 });
const record = (text: string): ContextCandidate => ({ kind: "memory", id: "MEMORY.md:1", text, authority: "user_confirmed" } as unknown as ContextCandidate);
const turns: ConversationTurn[] = [{ role: "user", content: "which sailmaker did we pick for the jib?" }, { role: "assistant", content: "Pennard." }];

describe("what the Librarian is asked", () => {
  it("is his words, with the message before them when they only point back", () => {
    expect(consultQuery("what did the harbour quote for winter storage?", turns)).toBe("what did the harbour quote for winter storage?");
    expect(consultQuery("and the second one?", turns)).toContain("sailmaker");
  });

  it("comes back with what is on record, or says plainly that nothing is", async () => {
    expect(await consultLibrarian("what did the harbour quote for winter storage?", [], async () => [record("Harbour quoted 310 for winter storage.")])).toContain("Harbour quoted 310");
    expect(await consultLibrarian("what did the harbour quote for winter storage?", [], async () => [])).toContain("say you have no record of it");
  });

  it("never claims there is no record when the search failed or took too long", async () => {
    expect(await consultLibrarian("what did the harbour quote?", [], async () => { throw new Error("locked"); })).toBe("");
    vi.useFakeTimers();
    try {
      const slow = consultLibrarian("what did the harbour quote?", [], () => new Promise(() => undefined));
      await vi.advanceTimersByTimeAsync(2_100);
      expect(await slow).toBe("");
    } finally { vi.useRealTimers(); }
  });
});

describe("what he and Flyd looked up before", () => {
  const looked = (index: number): ConversationTurn[] => [
    { role: "user", content: `question ${index}` },
    { role: "assistant", content: `answer ${index}`, lookups: [{ name: "recall", input: { query: `q${index}` }, result: `result ${index}` }] },
  ];

  it("stays in front of his next message, for the last few replies only", () => {
    const { turns: sent, lead, outside } = conversationTurns([1, 2, 3, 4].flatMap(looked));
    expect(sent.map((turn) => turn.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant", "user", "assistant"]);
    expect(JSON.stringify(sent)).not.toContain("result 1");
    expect(sent[4]!.content).toContain("result 2");
    expect(sent[4]!.content).toMatch(/question 3$/);
    expect(lead).toContain("result 4");
    expect(outside).toBe(false);
  });

  it("knows when any of it came from outside", () => {
    expect(conversationTurns([{ role: "user", content: "x" }, { role: "assistant", content: "y", lookups: [{ name: "read_url", input: {}, result: "page words" }] }]).outside).toBe(true);
  });

  it("treats carried file and shell output as outside content, and hides key-shaped text", () => {
    for (const name of ["bash", "read_file"]) {
      expect(conversationTurns([{ role: "user", content: "x" }, { role: "assistant", content: "y", lookups: [{ name, input: {}, result: "fetched" }] }]).outside).toBe(true);
    }
    const [kept] = keepLookups([{ name: "read_file", input: {}, result: "key sk-abcdefghijklmnop1234 end" }]);
    expect(kept!.result).toBe("key [hidden] end");
  });

  it("keeps the newest within a bound", () => {
    const kept = keepLookups(Array.from({ length: 10 }, (_, index) => ({ name: "grep", input: {}, result: `${index} note `.repeat(600) })));
    expect(kept.map((item) => item.result[0])).toEqual(["6", "7", "8", "9"]);
    expect(kept.reduce((sum, item) => sum + item.result.length, 0)).toBeLessThanOrEqual(6_000);
  });
});

describe("one chat turn", () => {
  it("consults the Librarian unasked, sends the real conversation, and keeps what it looked up", async () => {
    const consult = vi.fn(async () => "\n<librarian>\nHarbour quoted 310 for winter storage.\n</librarian>\n");
    const kept: unknown[] = [];
    let prompt = "";
    let history: unknown;
    const reply = await respondToConversation({
      message: "what was the storage quote?", history: turns, memory: { verdict: "insufficient", matches: [] }, situation: null,
      onToken: () => undefined, onLookups: (lookups) => kept.push(...lookups),
    }, {
      readOnly: true, consult,
      // However the fast reader labels it, the answer is the model's own.
      routeTurn: async () => ({ route: "delegate", source: "jev", confidence: 0.99, decided: true, needsCode: false, domain: "knowledge" }),
      runAgentLoop: async (_system, sent, _tools, call, _model, _iterations, options) => {
        prompt = sent; history = options?.history;
        await call("list_files", { path: "." });
        return "<final>310 for the winter.</final>";
      },
    });
    expect(reply).toBe("310 for the winter.");
    expect(consult).toHaveBeenCalledWith("what was the storage quote?", expect.anything());
    expect(prompt).toContain("Harbour quoted 310");
    expect(prompt).not.toContain("which sailmaker did we pick");
    expect(history).toEqual(turns);
    expect(kept).toMatchObject([{ name: "list_files" }]);
  });
});

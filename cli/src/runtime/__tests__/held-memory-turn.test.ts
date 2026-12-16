import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { applyMemoryOps, memoryPaths, pendingMemoryReviews, readMemoryEntries, readMemoryUndoReceipts } from "../../council/memory-store.js";
import { respondToConversation } from "../conversation-responder.js";

vi.setConfig({ testTimeout: 30_000 });
const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function heldPeopleItem() {
  const dir = mkdtempSync(join(tmpdir(), "flyd-held-turn-"));
  roots.push(dir);
  vi.stubEnv("FLYD_DIR", dir);
  vi.stubEnv("FLYD_MEMORY_DIR", dir);
  const store = new IntelligenceEventStore();
  const ref = "event:" + new CognitiveCurator(store).recordConversationTurn({ sessionId: "earlier", user: "Sam is moving to Ubud next month.", assistant: "Noted." });
  store.close();
  const paths = memoryPaths(dir);
  applyMemoryOps([{ op: "add", section: "People", text: "Sam is moving to Ubud next month.", sources: [ref] }], { paths, auto: true });
  return { paths, held: pendingMemoryReviews(paths)[0] };
}

const answerRoute = async () => ({ route: "answer" as const, source: "jev" as const, confidence: 1, decided: true, needsCode: false });

describe("held memory in a real chat turn", () => {
  it("on an answer route, the check reaches the prompt, remember is offered, and his reply settles it", async () => {
    const { paths, held } = heldPeopleItem();
    let firstTools: string[] = [];
    let firstPrompt = "";
    await respondToConversation({
      message: "Can Sam still help with the market setup before Ubud?",
      sessionId: "held-1", turnNumber: 1, history: [],
      memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
    }, {
      routeTurn: answerRoute,
      runAgentLoop: async (system, prompt, tools) => {
        firstTools = tools.map(tool => tool.name);
        firstPrompt = system + "\n" + prompt;
        return "<final>Probably, yes. Is Sam still moving to Ubud next month?</final>";
      },
      persistReceipt: async (input) => input as never,
    });
    expect(firstTools).toContain("remember");
    expect(firstPrompt).toContain(held.id);
    expect(firstPrompt).toContain("Sam is moving to Ubud next month.");
    await vi.waitFor(() => expect(pendingMemoryReviews(paths)[0]?.askedAt).toBeTruthy());

    let settled = "";
    await respondToConversation({
      message: "Yes, she moves in January.",
      sessionId: "held-1", turnNumber: 2,
      history: [{ role: "user", content: "Can Sam still help with the market setup before Ubud?" }, { role: "assistant", content: "Probably, yes. Is Sam still moving to Ubud next month?" }],
      memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
    }, {
      routeTurn: answerRoute,
      runAgentLoop: async (system, prompt, tools, onToolCall) => {
        expect(tools.map(tool => tool.name)).toContain("remember");
        expect(system + prompt).toContain("already asked him");
        settled = await onToolCall("remember", { action: "confirm", match: held.id, text: "Sam moves to Ubud in January." });
        return "<final>Got it.</final>";
      },
      persistReceipt: async (input) => input as never,
    });
    expect(settled).toContain("Saved as confirmed");
    expect(readMemoryEntries(paths, false)).toContainEqual(expect.objectContaining({ section: "People", text: "Sam moves to Ubud in January." }));
    expect(pendingMemoryReviews(paths)).toEqual([]);
  });

  it("a skipped check is not marked asked, and an unrelated turn raises no held check", async () => {
    const { paths, held } = heldPeopleItem();
    await respondToConversation({
      message: "Can Sam still help with the market setup before Ubud?",
      sessionId: "held-2", turnNumber: 1, history: [],
      memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
    }, {
      routeTurn: answerRoute,
      runAgentLoop: async () => "<final>Yes, setup starts at 7.</final>",
      persistReceipt: async (input) => input as never,
    });
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(pendingMemoryReviews(paths)[0].askedAt).toBeUndefined();

    let prompt = "";
    await respondToConversation({
      message: "What time does the venue open on Saturday?",
      sessionId: "held-3", turnNumber: 1, history: [],
      memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
    }, {
      routeTurn: answerRoute,
      runAgentLoop: async (system, sent) => { prompt = system + "\n" + sent; return "<final>9am.</final>"; },
      persistReceipt: async (input) => input as never,
    });
    expect(prompt).not.toContain(held.id);
  });
});

describe("what the Librarian saved from his words", () => {
  it("reaches the next answer once, and is not repeated after he was told", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-saved-turn-"));
    roots.push(dir);
    vi.stubEnv("FLYD_DIR", dir);
    vi.stubEnv("FLYD_MEMORY_DIR", dir);
    const store = new IntelligenceEventStore();
    const ref = "event:" + new CognitiveCurator(store).recordConversationTurn({ sessionId: "earlier", user: "I prefer short replies", assistant: "Sure." });
    store.close();
    const paths = memoryPaths(dir);
    applyMemoryOps([{ op: "add", section: "Who he is", text: "George prefers short replies", sources: [ref] }], { paths, auto: true });
    const ask = async (turnNumber: number, answer: string) => {
      let sent = "";
      await respondToConversation({
        message: "What time does the venue open on Saturday?", sessionId: "saved-1", turnNumber, history: [],
        memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
      }, {
        routeTurn: answerRoute,
        runAgentLoop: async (system, prompt) => { sent = system + "\n" + prompt; return `<final>${answer}</final>`; },
        persistReceipt: async (input) => input as never,
      });
      return sent;
    };
    expect(await ask(1, "9am.")).toContain("Saved to memory since he last wrote");
    expect(await ask(2, "9am. Noted: you prefer short replies.")).toContain("Saved to memory since he last wrote");
    await vi.waitFor(() => expect(readMemoryUndoReceipts(paths)[0]?.told).toBe(true));
    expect(await ask(3, "9am.")).not.toContain("Saved to memory since he last wrote");
  });
});

// George told Flyd his wife is Singaporean and named Erica. Both turns
// read as answers, remember was out of sight, and Flyd said "Got it" while
// nothing was kept.
describe("facts he states on an answer turn", () => {
  it("are saved to memory when Flyd files them with remember", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-stated-fact-"));
    roots.push(dir);
    vi.stubEnv("FLYD_MEMORY_DIR", dir);
    const said = [
      { message: "nope. Singaporean", asked: "guess her nationality", guessed: "Indonesian, only because you once had me pull together Indonesian boutique brands to send her.", fact: "George's wife is Singaporean." },
      { message: "Erica", asked: "whats her name?", guessed: "I don't know her name.", fact: "George's wife is named Erica." },
    ];
    for (const [turn, { message, asked, guessed, fact }] of said.entries()) {
      let saved = "";
      await respondToConversation({
        message, sessionId: "stated-facts", turnNumber: turn + 1,
        history: [{ role: "user", content: asked }, { role: "assistant", content: guessed }],
        memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
      }, {
        routeTurn: answerRoute,
        runAgentLoop: async (system, prompt, tools, onToolCall) => {
          expect(tools.map(tool => tool.name)).toContain("remember");
          expect(system + prompt).toMatch(/fact about himself, his life or his people, save it with remember/);
          saved = await onToolCall("remember", { action: "save", text: fact });
          return "<final>Got it.</final>";
        },
        persistReceipt: async (input) => input as never,
      });
      expect(saved).toBe(`Saved to Flyd memory: ${fact}`);
    }
    expect(readMemoryEntries(memoryPaths(dir), false).filter(entry => entry.section === "Facts").map(entry => entry.text))
      .toEqual(said.map(({ fact }) => fact));
  });
});

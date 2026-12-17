import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { respondToConversation } from "../conversation-responder.js";

beforeEach(() => {

  vi.stubEnv("FLYD_COS", "1");
  // The compatibility crew path, so nothing reaches a real FirstMate home.
  vi.stubEnv("FLYD_FIRSTMATE", "0");
});
afterEach(() => { vi.unstubAllEnvs(); });
vi.setConfig({ testTimeout: 20_000 });

const REPLY = '[Captain is replying from Flyd to ask:1795451753594-23670eac — his note: "the hero"; your answer began: "Want the crew to fix the hero spacing?". His reply follows.]\n\nYes';

async function turn(message: string, route: "delegate" | "answer", history: Array<{ role: "user" | "assistant"; content: string }> = []) {
  const seen: { iterations?: number; toolCallBudget?: number; tools: string[]; result?: string; reply?: string } = { tools: [] };
  seen.reply = await respondToConversation({
    message, history, memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
  }, {
    readOnly: true,
    routeTurn: async () => ({ route, source: "jev", confidence: 0.99, decided: true, needsCode: false, domain: route === "delegate" ? "coding" : "general" }),
    runAgentLoop: async (_system, _prompt, tools, onToolCall, _model, maxIterations, options) => {
      seen.iterations = maxIterations;
      seen.toolCallBudget = options?.toolCallBudget;
      seen.tools = tools.map((tool) => tool.name);
      if (route === "delegate") seen.result = await onToolCall("hand_off", { words: "Fix the hero spacing", notes: "the hero spacing matches the rest" });
      return "<final>On it.</final>";
    },
  });
  return seen;
}

describe("a short reply in the conversation", () => {
  it("gets the same room as any other message, however Jev reads it", async () => {
    const offered = [{ role: "user" as const, content: "did Sam email about Friday?" }, { role: "assistant" as const, content: "He did. Want me to check your calendar and draft the reply?" }];
    for (const message of ["go ahead", "not now", "the second one", REPLY]) {
      for (const route of ["answer", "delegate"] as const) {
        const seen = await turn(message, route, offered);
        expect(seen.iterations, message).toBeGreaterThan(2);
        expect(seen.toolCallBudget, message).toBeGreaterThan(1);
        expect(seen.tools, message).toEqual(expect.arrayContaining(["recall", "web_search", "remember", "hand_off"]));
      }
    }
  });

  it("can hand work over, and the reply he is given is kept", async () => {
    const seen = await turn(REPLY, "delegate");
    // Recorded, as this is a read-only evaluation run; never skipped for how the message was read.
    expect(seen.result).toMatch(/hand_off .*Fix the hero spacing/);
    expect(seen.reply).toBe("On it.");
  });
});

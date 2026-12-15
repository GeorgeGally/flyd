import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shelvedWorkForChat } from "../../command/cos/steer.js";
import { respondToConversation } from "../conversation-responder.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-shelved-chat-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_COS = "1";
  vi.stubEnv("FLYD_ROOM", "0");
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_COS;
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

function shelve() {
  const at = new Date().toISOString();
  const id = "obj-shelved-article";
  const words = "read this article, and lets work on a plan: https://x.com/frederickjames/status/2132464555163083148";
  const dir = join(home, "command", "objectives");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({
    id, revision: 3, createdAt: at, updatedAt: at,
    origin: { surface: "chat", sessionId: "view:window:abc", turnId: "ask:1" }, answerTurn: true,
    words, flydNotes: "", contextRefs: [], status: "done", runs: [`${id}-r1`], reportIds: [`${id}:short`],
    brief: { team: "knowledge", outcome: "Read the article and write a plan", doneWhen: ["the plan is sourced"], decisions: { comesBack: [], settledByPolicy: [] } },
    plan: [{ key: "r1", team: "knowledge", outcome: "Read the article and write a plan", doneWhen: ["the plan is sourced"], state: "completed", attempt: 1, validFor: 0, ref: `${id}-r1` }],
    finalOutcome: { state: "short", reportId: `${id}:short`, briefRevision: 0, at, evidenceRefs: [`domain-run:${id}-r1`] },
    parked: { at, reason: "Acceptance shortfall: The fact-checker's web search failed and the plan was not checked.", failure: true },
    shelvedRerun: { at, reason: "evidence gap or tool refusal since fixed" },
  }));
  return id;
}

describe("a chat answer sees earlier shelved work from this chat", () => {
  it("gives the answer its state and points at the automatic retry", () => {
    const id = shelve();
    const record = shelvedWorkForChat("the other two niches -> hmmm... like what? i don't see those as apps?", "George: read this article", "view:window:abc", new Date());
    expect(record).toContain("read this article");
    expect(record).toContain("Acceptance shortfall");
    expect(record).toContain("Automatic retry");
    expect(record).toContain("Do not improvise a different answer");
    expect(shelvedWorkForChat("what apps did you mean by those niches", "", "view:window:other", new Date())).toBe("");
    expect(shelvedWorkForChat("How's your day going?", "", "view:window:abc", new Date())).not.toBe("");
    expect(id).toBe("obj-shelved-article");
  });

  it("feeds the shelved state into the prompt that builds the chat answer", async () => {
    shelve();
    let system = "";
    await respondToConversation({
      message: "the other two niches -> hmmm... like what? i don't see those as apps?",
      sessionId: "view:window:abc", turnNumber: 2,
      history: [{ role: "user", content: "read this article, and lets work on a plan" }, { role: "assistant", content: "Which niches did you mean?" }],
      memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
    }, {
      readOnly: true,
      routeTurn: async () => ({ route: "answer", source: "jev", confidence: 1, decided: true, needsCode: false }),
      runAgentLoop: async (given) => { system = given; return "<final>That earlier plan was shelved and is being retried.</final>"; },
      persistReceipt: async (input) => input as never,
    });
    expect(system).toContain("Earlier work for this request was shelved or failed");
    expect(system).toContain("Acceptance shortfall");
    expect(system).toContain("Automatic retry");
    expect(system).toContain("Do not improvise a different answer");
  });
});

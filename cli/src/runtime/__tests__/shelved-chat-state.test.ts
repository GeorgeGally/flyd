import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workIndexLines } from "../../command/cos/steer.js";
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
  const words = "read this article, and lets work on a plan: https://example.com/tide-tables";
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

// Work that fell short used to add its own block ordering the answer to talk
// about it, on every turn of the chat that asked. It is now one line in the
// work index: there when he asks, silent when he does not.
describe("work that fell short is a line in the index, never an order", () => {
  it("says what it was, that it fell short and why, in one line", () => {
    shelve();
    const lines = workIndexLines(new Date());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("read this article");
    expect(lines[0]).toContain("fell short: The fact-checker's web search failed and the plan was not checked.");
    expect(lines[0]).not.toContain("\n");
  });

  it.each(["the other two niches -> hmmm... like what?", "How's your day going?"])("leaves \"%s\" to be answered as asked, in the chat that asked for the work", async (message) => {
    shelve();
    let system = "";
    let prompt = "";
    await respondToConversation({
      message, sessionId: "view:window:abc", turnNumber: 2,
      history: [{ role: "user", content: "read this article, and lets work on a plan" }, { role: "assistant", content: "Which niches did you mean?" }],
      memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
    }, {
      readOnly: true,
      routeTurn: async () => ({ route: "answer", source: "jev", confidence: 1, decided: true, needsCode: false }),
      runAgentLoop: async (given, asked) => { system = given; prompt = asked; return "<final>tide tables and kiln logs.</final>"; },
      persistReceipt: async (input) => input as never,
    });
    const sent = `${system}\n${prompt}`;
    expect(sent.split("The fact-checker's web search failed")).toHaveLength(2);
    expect(sent).not.toContain("Do not improvise");
    expect(sent).not.toContain("Earlier work for this request");
  });
});

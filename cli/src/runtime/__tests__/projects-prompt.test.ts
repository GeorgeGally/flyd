import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyProjectOps } from "../../council/projects.js";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { respondToConversation } from "../conversation-responder.js";

// What reaches the model about his projects, on both ways a turn is routed. Every project here is invented.
let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-projects-prompt-"));
  vi.stubEnv("FLYD_DIR", home);
  vi.stubEnv("FLYD_PROJECTS_PATH", join(home, "projects.json"));
  applyProjectOps([
    { op: "upsert", name: "Northwind", what: "Online kite shop", status: "launching", due: "2026-10-04", facts: ["Invoice 41 is unpaid"] },
    { op: "upsert", name: "Juniper", what: "Garden planner", facts: ["Seed list has 12 rows"] },
    { op: "upsert", name: "Halcyon", what: "Reports site", facts: ["Contact is Priya"] },
  ], { knownRepos: [] });
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

async function sent(path: "fast" | "room", message: string, history: Array<{ role: "user" | "assistant"; content: string }> = []): Promise<string> {
  let seen = "";
  await respondToConversation({
    message, history, sessionId: "view:window:a", turnNumber: 2,
    memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
  }, {
    readOnly: true,
    routeTurn: async () => path === "fast" ? { route: "answer", source: "jev", confidence: 1, decided: true, needsCode: false } : null,
    // The reading keeps everything it was offered, so whatever could reach the answer does.
    readRoom: async (input) => {
      const use = input.knowledge.map((item) => item.id);
      return { need: "ask", mode: "companion", route: "answer", stance: "Answer", avoid: "", length: "short", use, raise: null, act: null, gap: null, cover: [] };
    },
    runAgentLoop: async (system, prompt) => { seen = `${system}\n${JSON.stringify(prompt)}`; return "<final>Fine.</final>"; },
    persistReceipt: async (input) => input as never,
  });
  return seen;
}

describe.each(["fast", "room"] as const)("his projects in the %s prompt", (path) => {
  it("lists them all but gives no facts when he talks about something else", async () => {
    const prompt = await sent(path, "where should I eat tonight?");
    expect(prompt).toContain("[northwind] Northwind (product, launching, due 2026-10-04) — Online kite shop");
    expect(prompt).not.toMatch(/Invoice 41|12 rows|Priya/);
  });

  it("gives the facts of both projects he compares, and of the one a follow-up is about", async () => {
    const both = await sent(path, "compare Northwind and Juniper");
    expect(both).toContain("Invoice 41 is unpaid");
    expect(both).toContain("Seed list has 12 rows");
    expect(both).not.toContain("Priya");
    const followUp = await sent(path, "and who is the contact there?", [{ role: "user", content: "how is Halcyon going?" }, { role: "assistant", content: "Second round." }]);
    expect(followUp).toContain("Contact is Priya");
    expect(followUp).not.toContain("Invoice 41");
  });
});

// Only the confident path carries earlier turns into the prompt; a room reading does not show them.
describe("earlier conversation in the prompt", () => {
  it("never shows a stored schedule prompt as something he said", async () => {
    const curator = new CognitiveCurator();
    try {
      curator.recordConversationTurn({ sessionId: "agenda-1", user: "Scheduled task George set up earlier (weekdays): harvest the marmalade report", assistant: "Done." });
      curator.recordConversationTurn({ sessionId: "view:window:b", user: "I made marmalade with blood oranges", assistant: "Lovely." });
    } finally { curator.close(); }
    const prompt = await sent("fast", "what did I say about marmalade?");
    expect(prompt).toContain("blood oranges");
    expect(prompt).not.toContain("harvest the marmalade report");
  });
});

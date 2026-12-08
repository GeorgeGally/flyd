import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildConversationPrompt } from "../conversation-responder.js";
import { entryId, memoryPaths, renderMemory, type MemoryEntry } from "../../council/memory-store.js";
import { peoplePath } from "../../people/people.js";

// Invented people only, in the test sandbox home.
const note = (section: string, text: string, date = "2026-12-01"): MemoryEntry => ({ id: entryId(text), section, text, tier: "aging", date });
const ask = (message: string, projectTurn: boolean) =>
  buildConversationPrompt({ message, history: [], memory: { verdict: "insufficient", matches: [] }, situation: null } as never, undefined, { projectTurn });

beforeEach(() => {
  const paths = memoryPaths();
  mkdirSync(dirname(paths.memory), { recursive: true });
  writeFileSync(paths.memory, renderMemory([
    note("People", "Tomas Vale is the studio's fabrication partner."),
    note("People", "Chris Jones has two children."),
    note("People", "Chris Smith is planning a trip."),
    note("Commitments", "Send Tomas Vale the revised enclosure drawings by 2026-12-10.", "2026-12-05"),
  ]));
  mkdirSync(dirname(peoplePath()), { recursive: true });
  writeFileSync(peoplePath(), JSON.stringify({ version: 1, people: [] }));
});

describe("what a chat turn is told about the people it names", () => {
  for (const projectTurn of [false, true]) {
    it(`gives the resolved person and their commitments on record (${projectTurn ? "work" : "companion"} turn)`, () => {
      const { prompt, grounding } = ask("what did I promise Tomas?", projectTurn);
      expect(prompt).toContain("<people>");
      expect(prompt).toContain("### Tomas Vale (matched on first name only)");
      expect(prompt.slice(prompt.indexOf("<people>"), prompt.indexOf("</people>")).length).toBeLessThan(3000);
      expect(prompt).toContain("Send Tomas Vale the revised enclosure drawings by 2026-12-10.");
      expect(prompt).toContain("never infer one or a due date");
      // The names it may repeat are grounded by this turn's own evidence.
      expect(grounding).toContain("Tomas Vale");
    });
  }
  it("tells it to ask which Chris, and holds back both people's notes from that block", () => {
    const { prompt } = ask("what did I promise Chris?", false);
    const block = prompt.slice(prompt.indexOf("<people>"), prompt.indexOf("</people>"));
    expect(block).toContain('"Chris" could be Chris Jones or Chris Smith');
    expect(block).not.toMatch(/two children|planning a trip/);
  });
  it("adds nothing to a turn that names nobody he knows", () => {
    expect(ask("what's the weather doing?", false).prompt).not.toContain("<people>");
  });
});

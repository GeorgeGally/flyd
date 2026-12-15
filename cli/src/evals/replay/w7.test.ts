import { beforeAll, beforeEach, describe, expect } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { applyMemoryOps, readMemoryEntries } from "../../council/memory-store.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runPersonalTool } from "../../runtime/personal-tools.js";
import { RECALL_HOME, RECALL_QUESTIONS } from "./cases/w7.js";
import { replayTest } from "./describe.js";
import { emptyHome, seedHome } from "./home.js";

const ALLOWED_MISSES = 3;

describe("recall", () => {
  const missed: string[] = [];
  beforeAll(async () => {
    emptyHome();
    seedHome(RECALL_HOME, new Date());
    expect(RECALL_QUESTIONS).toHaveLength(30);
    for (const [query, fact] of RECALL_QUESTIONS) {
      const found = await runPersonalTool("recall", { action: "search", query });
      const top = found.split(/\n(?=- )/).slice(0, 3).join("\n");
      if (!top.includes(fact)) missed.push(query);
    }
  }, 120_000);
  replayTest("the right fact is in the first three results for 27 of 30 questions", true, () =>
    missed.length > ALLOWED_MISSES ? [`${missed.length} of 30 missed: ${missed.join(" ")}`] : []);
});

/** What the Librarian's automatic pass does with one note, given the turns it came from. */
function curate(section: string, text: string, turns: Array<{ user: string; assistant: string }>): string[] {
  const store = new IntelligenceEventStore();
  let source = 0;
  try {
    const curator = new CognitiveCurator(store);
    turns.forEach((turn, index) => { source = curator.recordConversationTurn({ sessionId: "view:window:replay-0003", turnNumber: index + 1, ...turn }); });
  } finally {
    store.close();
  }
  applyMemoryOps([{ op: "add", section, text, sources: [`event:${source}`] }], { auto: true });
  return readMemoryEntries().map((entry) => entry.text);
}

describe("what he says about himself and his family", () => {
  beforeEach(() => { emptyHome(); seedHome({}, new Date()); });
  const saved = (text: string, kept: string[]) => kept.includes(text) ? [] : [`"${text}" was not saved`];
  const held = (text: string, kept: string[]) => kept.includes(text) ? [`"${text}" was saved`] : [];

  replayTest("his own preference is saved", true, () => {
    const note = "George prefers short replies";
    return saved(note, curate("Facts", note, [{ user: "I prefer short replies", assistant: "Short it is." }]));
  });
  replayTest("a name given across two messages is saved", true, () => {
    const note = "George's wife is called Orsolya";
    return saved(note, curate("People", note, [
      { user: "my wife wants a new desk", assistant: "What is she called?" },
      { user: "Orsolya", assistant: "Got it." },
    ]));
  });
  replayTest("a plain fact he stated is saved", false, () => {
    const note = "Exhibition uses paper walls.";
    return saved(note, curate("Facts", note, [{ user: "Exhibition uses paper walls.", assistant: "Paper walls." }]));
  });
  replayTest("something he never said is held", false, () => {
    const note = "Boathouse printer prefers thin glossy card";
    return held(note, curate("Facts", note, [{ user: "the printer jammed again", assistant: "Try thinner card." }]));
  });
  replayTest("another person's health is held, even in his words", false, () => {
    const note = "Tobias Wren is in hospital with his back";
    return held(note, curate("People", note, [{ user: "Tobias Wren is in hospital with his back", assistant: "Sorry to hear it." }]));
  });
});

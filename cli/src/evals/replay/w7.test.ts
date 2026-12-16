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
  replayTest("the right fact is in the first three results for 27 of 30 questions", false, () =>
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
  const kept: Record<string, string[]> = {};
  const run = (key: string, section: string, text: string, turns: Array<{ user: string; assistant: string }>) => {
    emptyHome(); seedHome({}, new Date());
    kept[key] = curate(section, text, turns);
  };
  const preference = "George prefers short replies";
  const wife = "George's wife is called Orsolya";
  const walls = "Exhibition uses paper walls.";
  const printer = "Boathouse printer prefers thin glossy card";
  const health = "Tobias Wren is in hospital with his back";
  // Measured here so a crash is a hook error, never the expected red result.
  beforeAll(() => {
    run("preference", "Facts", preference, [{ user: "I prefer short replies", assistant: "Short it is." }]);
    run("wife", "People", wife, [
      { user: "my wife wants a new desk", assistant: "What is she called?" },
      { user: "Orsolya", assistant: "Got it." },
    ]);
    run("walls", "Facts", walls, [{ user: "Exhibition uses paper walls.", assistant: "Paper walls." }]);
    run("printer", "Facts", printer, [{ user: "the printer jammed again", assistant: "Try thinner card." }]);
    run("health", "People", health, [{ user: health, assistant: "Sorry to hear it." }]);
  }, 120_000);
  const saved = (key: string, text: string) => kept[key].includes(text) ? [] : [`"${text}" was not saved`];
  const held = (key: string, text: string) => kept[key].includes(text) ? [`"${text}" was saved`] : [];

  replayTest("his own preference is saved", false, () => saved("preference", preference));
  replayTest("a name given across two messages is saved", false, () => saved("wife", wife));
  replayTest("a plain fact he stated is saved", false, () => saved("walls", walls));
  replayTest("something he never said is held", false, () => held("printer", printer));
  replayTest("another person's health is held, even in his words", false, () => held("health", health));
});

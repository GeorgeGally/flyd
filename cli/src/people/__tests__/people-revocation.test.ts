import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyMemoryOps, memoryPaths, readMemoryEntries, readMemorySources, type MemoryPaths } from "../../council/memory-store.js";
import { knownPersonPrep } from "../../runtime/meeting-prep.js";
import { derivePeople, peoplePromptBlock, type PeopleDeps } from "../people.js";

// Through the real effective reader and the real event store: a note whose original conversation is
// revoked must be gone from every People read at once, with no cleanup run. Invented people only.
let dir: string;
let paths: MemoryPaths;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-people-revoke-")); paths = memoryPaths(dir); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

it("drops a person's revoked note from the tab, the chat block and the meeting note, and keeps what he wrote himself", async () => {
  vi.stubEnv("FLYD_DIR", dir);
  const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
  const store = new IntelligenceEventStore();
  const now = new Date();
  applyMemoryOps([
    { op: "add", section: "People", text: "Tomas Vale is the studio's fabrication partner.", sources: ["j:abc123"] },
    { op: "add", section: "People", text: "Tomas Vale has a workshop in Denpasar." },
  ], { paths, now });
  const read = (): PeopleDeps => ({ now, memory: readMemoryEntries(paths), sources: readMemorySources(paths), profile: null, projects: [], objectives: [], registry: [] });
  const texts = () => derivePeople(read()).people.flatMap((person) => person.notes.map((note) => note.text));

  expect(texts()).toEqual(expect.arrayContaining(["Tomas Vale is the studio's fabrication partner.", "Tomas Vale has a workshop in Denpasar."]));
  expect(peoplePromptBlock("who is Tomas Vale?", read())).toContain("fabrication partner");
  expect(knownPersonPrep("Coffee with Tomas Vale", derivePeople(read()), now)).toContain("fabrication partner");

  store.eraseSource("chat.cognition");

  expect(texts()).toEqual(["Tomas Vale has a workshop in Denpasar."]);
  expect(peoplePromptBlock("who is Tomas Vale?", read())).not.toContain("fabrication partner");
  expect(peoplePromptBlock("who is Tomas Vale?", read())).toContain("workshop in Denpasar");
  expect(knownPersonPrep("Coffee with Tomas Vale", derivePeople(read()), now)).not.toContain("fabrication partner");
  store.close();
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runPersonalTool } from "../../runtime/personal-tools.js";
import { applyMemoryOps, memoryPaths, memoryWriteUsage, pendingMemoryReviews, prunePendingMemoryReviews, readMemoryEntries, undoCuratedAddition } from "../memory-store.js";

const roots: string[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "flyd-reversible-memory-"));
  roots.push(dir);
  vi.stubEnv("FLYD_DIR", dir);
  vi.stubEnv("FLYD_MEMORY_DIR", dir);
  const store = new IntelligenceEventStore();
  const curator = new CognitiveCurator(store);
  const source = (message: string) => {
    const sequence = curator.recordConversationTurn({ sessionId: "source-" + message.length, user: message, assistant: "I will do it." });
    return "event:" + sequence;
  };
  return { dir, store, source, paths: memoryPaths(dir) };
}
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("reversibility-first write boundary", () => {
  it("adds only originally supported, nonconflicting facts, then undoes them across a restart", async () => {
    const { dir, store, source, paths } = fixture();
    try {
      const ref = source("Exhibition uses paper walls.");
      const result = applyMemoryOps([{ op: "add", section: "Facts", text: "Exhibition uses paper walls.", sources: [ref] }], { paths, auto: true });
      expect(result.added).toBe(1);
      expect(result.undoTokens).toHaveLength(1);
      expect(readMemoryEntries(paths).map(x => x.text)).toEqual(["Exhibition uses paper walls."]);
      expect(JSON.stringify(readFileSync(join(dir, "memory-undo.json"), "utf8"))).not.toContain("paper walls");
      const undo = await runPersonalTool("remember", { action: "undo" });
      expect(undo).toContain("Undid");
      expect(readMemoryEntries(paths, false)).toEqual([]);
      expect(memoryWriteUsage(paths)).toMatchObject({ passes: 1, added: 1, undos: 1 });
      const usage = readFileSync(join(dir, "memory-write-usage.jsonl"), "utf8");
      expect(usage).not.toContain("Exhibition");
      expect(usage).not.toContain("paper walls");
      expect(applyMemoryOps([{ op: "add", section: "Facts", text: "Exhibition uses paper walls.", sources: [ref] }], { paths, auto: true }).rejected)
        .toContainEqual(expect.stringContaining("user rejected"));
    } finally { store.close(); }
  });

  it("saves what he said about his people, and holds updates and unsupported profile claims", () => {
    const { store, source, paths } = fixture();
    try {
      const ref = source("My sister Maya visits in October.");
      const said = applyMemoryOps([{ op: "add", section: "People", text: "Maya visits in October.", sources: [ref] }], { paths, auto: true });
      expect(said.added).toBe(1);
      expect(undoCuratedAddition("latest", paths).status).toBe("undone");
      const people = applyMemoryOps([{ op: "add", section: "People", text: "Maya dislikes October.", sources: [ref] }], { paths, auto: true });
      expect(people.added).toBe(0);
      expect(people.rejected[0]).toContain("protected_personal_or_people_page");
      const pending = pendingMemoryReviews(paths);
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({ section: "People", reason: "protected_personal_or_people_page", sourceRef: ref });
      const pointerFile = readFileSync(join(paths.memory, "..", "memory-review-pointers.json"), "utf8");
      expect(pointerFile).not.toContain("Maya");
      const who = applyMemoryOps([{ op: "add", section: "Who he is", text: "George likes October.", sources: [ref] }], { paths, auto: true });
      expect(who.added).toBe(0);
      const statement = "Exhibition uses paper walls.";
      const safeRef = source(statement);
      const safe = applyMemoryOps([{ op: "add", section: "Facts", text: statement, sources: [safeRef] }], { paths, auto: true });
      expect(safe.added).toBe(1);
      const original = readMemoryEntries(paths, false)[0];
      const update = applyMemoryOps([{ op: "update", id: original.id, text: "Exhibition uses steel walls." }], { paths, auto: true });
      expect(update.updated).toBe(0);
      expect(update.rejected[0]).toContain("not_additive");
      expect(readMemoryEntries(paths, false)[0].text).toBe(statement);
      store.eraseSource("chat.cognition");
      expect(prunePendingMemoryReviews(store, paths)).toBeGreaterThan(0);
      expect(pendingMemoryReviews(paths)).toEqual([]);
    } finally { store.close(); }
  });

  it("holds semantic conflicts, unsupported summaries, sensitive and external-effect assertions", () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([{ op: "add", section: "Facts", text: "Exhibition uses paper walls." }], { paths });
      const ref = source("Exhibition uses steel walls now.");
      const conflict = applyMemoryOps([{ op: "add", section: "Facts", text: "Exhibition uses steel walls.", sources: [ref] }], { paths, auto: true });
      expect(conflict.added).toBe(0);
      expect(conflict.rejected[0]).toContain("possible_conflict");
      expect(applyMemoryOps([{ op: "add", section: "Facts", text: "Museum has a hidden vault.", sources: ["investigator:e1"] }], { paths, auto: true }).rejected[0])
        .toContain("missing_original_source");
      expect(applyMemoryOps([{ op: "add", section: "Facts", text: "George has medical debt.", sources: [ref] }], { paths, auto: true }).rejected[0])
        .toContain("sensitive_or_external_effect");
      expect(applyMemoryOps([{ op: "add", section: "Facts", text: "We sent an email to the client.", sources: [ref] }], { paths, auto: true }).rejected[0])
        .toContain("sensitive_or_external_effect");
    } finally { store.close(); }
  });

  it("holds sensitive facts about other people that the user stated in their own words", () => {
    const { store, source, paths } = fixture();
    try {
      const cases: Array<[string, string]> = [
        ["Sam told me she is pregnant.", "Sam is pregnant."],
        ["Sam gets political at the venue and the views clash.", "Sam's political views clash with the venue."],
        ["Sam sees her therapist weekly.", "Sam sees a therapist weekly."],
        ["Sam is going through a divorce.", "Sam is going through a divorce."],
        ["Sam is anxious about the launch.", "Sam is anxious about the launch."],
      ];
      for (const [said, note] of cases) {
        const result = applyMemoryOps([{ op: "add", section: "Facts", text: note, sources: [source(said)] }], { paths, auto: true });
        expect(result.added, note).toBe(0);
        expect(result.rejected[0], note).toContain("sensitive_or_external_effect");
      }
      expect(readMemoryEntries(paths, false)).toEqual([]);
    } finally { store.close(); }
  });

  it("holds notes that flip the meaning of the original or only share a few words with it", () => {
    const { store, source, paths } = fixture();
    try {
      const cases: Array<[string, string]> = [
        ["I want Sam to join the market project.", "Sam should not join the market project."],
        ["Block42 venue is confirmed for December.", "Block42 venue is cancelled for December."],
        ["We are not using paper walls for the exhibition.", "Exhibition uses paper walls."],
        ["The exhibition walls are paper. Steel arrives on Monday.", "Exhibition walls arrive on Monday."],
      ];
      for (const [said, note] of cases) {
        const result = applyMemoryOps([{ op: "add", section: "Facts", text: note, sources: [source(said)] }], { paths, auto: true });
        expect(result.added, note).toBe(0);
        expect(result.rejected[0], note).toContain("insufficient_original_support");
      }
      const plural = applyMemoryOps([{ op: "add", section: "Facts", text: "Exhibition uses paper walls.", sources: [source("The exhibition will use paper wall panels.")] }], { paths, auto: true });
      expect(plural.added).toBe(1);
    } finally { store.close(); }
  });

  it("saves a fact he stated about a person on the People page, and holds one that names nobody", () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([{ op: "add", section: "People", text: "Sam runs the market with George." }], { paths });
      const named = applyMemoryOps([{ op: "add", section: "Facts", text: "Sam prefers morning market setups.", sources: [source("Sam prefers morning market setups.")] }], { paths, auto: true });
      expect(named.added).toBe(1);
      const pronoun = applyMemoryOps([{ op: "add", section: "Facts", text: "Her studio uses paper walls.", sources: [source("Her studio uses paper walls.")] }], { paths, auto: true });
      expect(pronoun.added).toBe(0);
      expect(pronoun.rejected[0]).toContain("protected_personal_or_people_page");
    } finally { store.close(); }
  });

  it("holds notes whose numbers or short words differ from the original", () => {
    const { store, source, paths } = fixture();
    try {
      const cases: Array<[string, string]> = [
        ["Launch is December 21.", "Launch is December 12."],
        ["Market runs at 4pm on Saturday.", "Market runs at 9am on Saturday."],
        ["Studio uses a PC.", "Studio uses a Mac."],
      ];
      for (const [said, note] of cases) {
        const result = applyMemoryOps([{ op: "add", section: "Facts", text: note, sources: [source(said)] }], { paths, auto: true });
        expect(result.added, note).toBe(0);
        expect(result.rejected[0], note).toContain("insufficient_original_support");
      }
      expect(applyMemoryOps([{ op: "add", section: "Facts", text: "Studio uses a Mac.", sources: [source("Studio uses a Mac.")] }], { paths, auto: true }).added).toBe(1);
      expect(applyMemoryOps([{ op: "add", section: "Facts", text: "Launch is December 12.", sources: [source("Launch is December 12.")] }], { paths, auto: true }).added).toBe(1);
    } finally { store.close(); }
  });

  it("People entries that start with 'The', 'My' or a common-word name do not block ordinary facts", () => {
    const { store, source, paths } = fixture();
    try {
      applyMemoryOps([
        { op: "add", section: "People", text: "The landlord is Pak Made." },
        { op: "add", section: "People", text: "My sister Maya visits in October." },
      ], { paths });
      const ordinary = applyMemoryOps([{ op: "add", section: "Facts", text: "The exhibition walls are made of paper.", sources: [source("The exhibition walls are made of paper.")] }], { paths, auto: true });
      expect(ordinary.added).toBe(1);
      const named = applyMemoryOps([{ op: "add", section: "Facts", text: "Maya prefers the north gallery.", sources: [source("Somebody prefers the north gallery.")] }], { paths, auto: true });
      expect(named.rejected[0]).toContain("protected_personal_or_people_page");
      const balinese = applyMemoryOps([{ op: "add", section: "Facts", text: "Made collects rent quarterly.", sources: [source("The office collects rent quarterly.")] }], { paths, auto: true });
      expect(balinese.rejected[0]).toContain("protected_personal_or_people_page");
    } finally { store.close(); }
  });

  it("does not hold everyday venue words as sensitive", () => {
    const { store, source, paths } = fixture();
    try {
      const result = applyMemoryOps([{ op: "add", section: "Facts", text: "Market venue is beside the temple food court.", sources: [source("Market venue is beside the temple food court.")] }], { paths, auto: true });
      expect(result.added).toBe(1);
    } finally { store.close(); }
  });

  it("learns from user-authored original captures but refuses outside imported content", () => {
    const { dir, store, paths } = fixture();
    try {
      writeFileSync(join(dir, "user-note.md"), "---\nsource: cli\n---\nExhibition uses paper walls.\n");
      writeFileSync(join(dir, "external-note.md"), "---\nsource: cli\nprovenance: outside\n---\nGallery uses marble walls.\n");
      const accepted = applyMemoryOps([{
        op: "add", section: "Facts", text: "Exhibition uses paper walls.", sources: ["cap:user-note"],
      }], { paths, auto: true, rawDir: dir });
      expect(accepted.added).toBe(1);
      const refused = applyMemoryOps([{
        op: "add", section: "Facts", text: "Gallery uses marble walls.", sources: ["cap:external-note"],
      }], { paths, auto: true, rawDir: dir });
      expect(refused.added).toBe(0);
      expect(refused.rejected[0]).toContain("missing_original_source");
    } finally { store.close(); }
  });

  it("undo cannot remove an edited or directly written entry", () => {
    const { store, source, paths } = fixture();
    try {
      const ref = source("Exhibition uses paper walls.");
      const result = applyMemoryOps([{ op: "add", section: "Facts", text: "Exhibition uses paper walls.", sources: [ref] }], { paths, auto: true });
      const id = readMemoryEntries(paths, false)[0].id;
      applyMemoryOps([{ op: "update", id, text: "Exhibition uses recycled paper walls.", userConfirmed: true }], { paths });
      expect(undoCuratedAddition(result.undoTokens![0], paths).status).toBe("modified");
      expect(readMemoryEntries(paths, false)[0].text).toContain("recycled");
    } finally { store.close(); }
  });

  it("revoking source prevents future auto writes even when model knows the old text", () => {
    const { store, source, paths } = fixture();
    try {
      const ref = source("Exhibition opens on Thursday.");
      store.eraseSource("chat.cognition");
      const result = applyMemoryOps([{ op: "add", section: "Facts", text: "Exhibition opens on Thursday.", sources: [ref] }], { paths, auto: true });
      expect(result.added).toBe(0);
      expect(result.rejected[0]).toContain("missing_original_source");
    } finally { store.close(); }
  });
});

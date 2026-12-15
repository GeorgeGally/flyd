import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyMemoryOps, entryId, memoryPaths, memoryPromptText, purgeRevokedArchivedMemory, purgeRevokedCuratedMemory, readDailyNotes, readMemoryEntries, searchDailyNotes, staleEntries, type MemoryPaths,
} from "../memory-store.js";

describe("tiered memory store", () => {
  let dir: string;
  let paths: MemoryPaths;
  const day = (text: string) => new Date(`${text}T12:00:00`);
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-memory-")); paths = memoryPaths(dir); });
  afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

  it("adds, updates, reinforces and archives with provenance", () => {
    const receipt = applyMemoryOps([
      { op: "add", section: "Commitments", text: "Ship CleanX to the Chrome Web Store by 3 Oct", tier: "perishable", sources: ["j1"] },
      { op: "add", section: "decisions", text: "CleanX uses one-time credit packs, no subscription", sources: ["cap7"] },
      { op: "add", section: "Decisions", text: "CleanX uses one-time credit packs, no subscription" },
      { op: "reinforce", id: "nope" },
    ], { now: day("2026-09-27"), paths });
    expect(receipt).toMatchObject({ added: 2, rejected: [expect.stringContaining("duplicate"), "reinforce: unknown [nope]"] });
    expect(readFileSync(paths.memory, "utf8")).toContain("## Commitments\n- Ship CleanX to the Chrome Web Store by 3 Oct <!--p:2026-09-27-->");

    const id = entryId("CleanX uses one-time credit packs, no subscription");
    applyMemoryOps([{ op: "update", id, text: "CleanX uses three one-time credit packs ($10/$15/$20)", sources: ["j9"] }], { now: day("2026-09-28"), paths });
    const entries = readMemoryEntries(paths);
    expect(entries.map((entry) => entry.text)).toContain("CleanX uses three one-time credit packs ($10/$15/$20)");
    expect(readFileSync(paths.archive, "utf8")).toContain("CleanX uses one-time credit packs, no subscription — Decisions, aging, last confirmed 2026-09-27; superseded by");
    expect(JSON.parse(readFileSync(paths.sources, "utf8"))[entryId("CleanX uses three one-time credit packs ($10/$15/$20)")]).toEqual(["cap7", "j9"]);
  });

  it("flags stale entries by tier and retires long-unconfirmed ones on its own", () => {
    applyMemoryOps([
      { op: "add", section: "Commitments", text: "Call the landlord this week", tier: "perishable" },
      { op: "add", section: "Facts", text: "Studio is in Canggu" },
    ], { now: day("2026-09-01"), paths });
    expect(staleEntries(readMemoryEntries(paths), day("2026-09-09")).map((entry) => entry.text)).toEqual(["Call the landlord this week"]);
    applyMemoryOps([], { now: day("2026-09-20"), paths });
    expect(readMemoryEntries(paths).map((entry) => entry.text)).toEqual(["Studio is in Canggu"]);
    expect(readFileSync(paths.archive, "utf8")).toContain("unconfirmed for 14+ days");
  });

  it("scrubs retired evidence-only copies after revoked conversation without deleting independently sourced archive", async () => {
    vi.stubEnv("FLYD_DIR", dir);
    const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
    const { CognitiveCurator } = await import("../../cognition/curator/curator.js");
    const store = new IntelligenceEventStore();
    const seq = new CognitiveCurator(store).recordConversationTurn({
      sessionId: "archive", user: "We considered a violet prototype.", assistant: "",
    });
    const erasedText = "This violet prototype came from the original chat.";
    const independentText = "An independently sourced studio note.";
    applyMemoryOps([
      { op: "add", section: "Facts", text: erasedText, sources: [`event:${seq}`] },
      { op: "add", section: "Facts", text: independentText, sources: ["cap:independent"] },
    ], { paths });
    applyMemoryOps([
      { op: "archive", id: entryId(erasedText), reason: "archive old note" },
      { op: "archive", id: entryId(independentText), reason: "archive independent note" },
    ], { paths });
    store.eraseSource("chat.cognition");
    expect(purgeRevokedArchivedMemory(store, paths)).toBe(1);
    expect(purgeRevokedArchivedMemory(store, paths)).toBe(0);
    const archive = readFileSync(paths.archive, "utf8");
    expect(archive).not.toContain(erasedText);
    expect(archive).toContain(independentText);
    store.close();
  });

  it("revocation removes legacy short journal-sourced machine memories without deleting independent authored notes", async () => {
    vi.stubEnv("FLYD_DIR", dir);
    const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
    const store = new IntelligenceEventStore();
    applyMemoryOps([
      { op: "add", section: "People", text: "An old machine summary copied from legacy chat.", sources: ["j:abc123"] },
      { op: "add", section: "Who he is", text: "An independent authored and unsourced note." },
    ], { paths });
    expect(readMemoryEntries(paths).map(x => x.text)).toContain("An old machine summary copied from legacy chat.");
    store.eraseSource("chat.cognition");
    expect(readMemoryEntries(paths).map(x => x.text)).not.toContain("An old machine summary copied from legacy chat.");
    expect(purgeRevokedCuratedMemory(store, paths)).toBe(1);
    expect(readMemoryEntries(paths, false).map(x => x.text)).toEqual(["An independent authored and unsourced note."]);
    store.close();
  });

  it("hides legacy journal claims and uncheckable project facts, without deleting them, while the event store will not open", () => {
    vi.stubEnv("FLYD_DIR", dir);
    applyMemoryOps([
      { op: "add", section: "People", text: "An old machine summary copied from legacy chat.", sources: ["j:abc123"] },
      { op: "add", section: "Who he is", text: "An independent authored and unsourced note." },
      { op: "add", section: "Projects", text: "Atlas hosting provider is Heroku" },
    ], { paths });
    writeFileSync(join(dir, "intelligence.sqlite"), "not a database ".repeat(100));
    const before = readFileSync(paths.memory, "utf8");
    expect(readMemoryEntries(paths).map(x => x.text)).toEqual(["An independent authored and unsourced note."]);
    expect(readFileSync(paths.memory, "utf8")).toBe(before);
  });

  it("physically purges only erased original-only curated claims while preserving authored notes and mixed-source facts", async () => {
    vi.stubEnv("FLYD_DIR", dir);
    const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
    const { CognitiveCurator } = await import("../../cognition/curator/curator.js");
    const store = new IntelligenceEventStore();
    const seq = new CognitiveCurator(store).recordConversationTurn({
      sessionId: "limited", user: "We once considered a violet palette.", assistant: "",
    });
    const id = store.getBySequence(seq)!.id;
    applyMemoryOps([
      { op: "add", section: "Who he is", text: "George always wants violet.", sources: [`j:${id}`] },
      { op: "add", section: "Facts", text: "Another fact has an independent note.", sources: [`event:${seq}`, "user:explicit-confirmation"] },
      { op: "add", section: "People", text: "A separate manually edited and authored memory." },
    ], { paths });
    store.eraseSource("chat.cognition");
    expect(purgeRevokedCuratedMemory(store, paths)).toBe(1);
    expect(purgeRevokedCuratedMemory(store, paths)).toBe(0);
    const actual = readFileSync(paths.memory, "utf8");
    expect(actual).not.toContain("George always wants violet");
    expect(actual).toContain("independent note");
    expect(actual).toContain("manually edited and authored");
    expect(JSON.stringify(readFileSync(paths.sources, "utf8"))).not.toContain(entryId("George always wants violet."));
    store.close();
  });

  it("never injects curated claims backed only by revoked original conversation events", async () => {
    vi.stubEnv("FLYD_DIR", dir);
    const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
    const { CognitiveCurator } = await import("../../cognition/curator/curator.js");
    const store = new IntelligenceEventStore();
    const seq = new CognitiveCurator(store).recordConversationTurn({
      sessionId: "old", user: "I used to prefer orange interfaces.", assistant: "",
    });
    const originalId = store.getBySequence(seq)!.id;
    applyMemoryOps([{ op: "add", section: "Who he is", text: "George prefers orange interfaces.", sources: [`j:${originalId}`] }], { paths });
    expect(readMemoryEntries(paths).some(entry => entry.text.includes("orange"))).toBe(true);
    store.eraseSource("chat.cognition");
    expect(readMemoryEntries(paths).some(entry => entry.text.includes("orange"))).toBe(false);
    store.close();
  });

  it("pins only explicitly requested memories through restarts, decay and ordinary budget pressure", () => {
    const text = "The first exhibition opening in spring was a personally significant moment.";
    const now = day("2026-06-01");
    expect(applyMemoryOps([{
      op: "add", section: "Facts", tier: "pinned", text, sources: ["user:explicit-remember"], userConfirmed: true,
    }], { now, paths }).added).toBe(1);
    expect(readFileSync(paths.memory, "utf8")).toContain("<!--u:2026-06-01-->");
    expect(readMemoryEntries(paths, false)[0].tier).toBe("pinned");
    const monthsLater = day("2026-12-01");
    expect(staleEntries(readMemoryEntries(paths), monthsLater)).toEqual([]);
    expect(applyMemoryOps([], { now: monthsLater, paths }).archived).toBe(0);
    expect(memoryPromptText(paths, monthsLater)).toContain(text);
    // A model cannot pin an inferred fact merely by requesting the tier.
    applyMemoryOps([{ op: "add", section: "Facts", tier: "pinned", text: "Ordinary observation." }], { now, paths });
    expect(readMemoryEntries(paths, false).find(x => x.text === "Ordinary observation.")?.tier).toBe("aging");
  });

  it("preserves rare, enduring people and identity context without needing monthly repetition", () => {
    applyMemoryOps([
      { op: "add", section: "People", text: "Sam is an important person in George's life." },
      { op: "add", section: "Who he is", text: "George values making art across disciplines." },
      { op: "add", section: "Facts", text: "Temporary fact no longer re-confirmed." },
    ], { now: day("2026-06-01"), paths });
    const monthsLater = day("2026-10-01");
    expect(staleEntries(readMemoryEntries(paths), monthsLater).map(entry => entry.section)).toEqual(["Facts"]);
    applyMemoryOps([], { now: monthsLater, paths });
    const surviving = readMemoryEntries(paths);
    expect(surviving.map(entry => entry.section).sort()).toEqual(["People", "Who he is"]);
    expect(memoryPromptText(paths, monthsLater)).toContain("Sam is an important person");
  });

  it("keeps prompt provenance and searches daily notes on demand", () => {
    applyMemoryOps([
      { op: "add", section: "People", text: "Maya is George's partner" },
      { op: "daily_note", text: "Discussed moving the studio launch to October", sources: ["j3"] },
    ], { now: day("2026-09-27"), paths });
    expect(memoryPromptText(paths, day("2026-09-27"))).toBe(`## People
- [curated_memory; 2026-09-27; aging; MEMORY.md:${entryId("Maya is George's partner")}] Maya is George's partner`);
    expect(searchDailyNotes("studio launch", paths)).toEqual(["2026-09-27: Discussed moving the studio launch to October (j3)"]);
  });

  it("reads daily notes newest first with their sources", () => {
    applyMemoryOps([{ op: "daily_note", text: "Started the art shelf", sources: ["cap:2026-09-26-01", "doc:cv"] }], { now: day("2026-09-26"), paths });
    applyMemoryOps([{ op: "daily_note", text: "Bought paint (two tins)" }], { now: day("2026-09-27"), paths });
    expect(readDailyNotes(paths)).toEqual([
      { date: "2026-09-27", text: "Bought paint (two tins)", sources: [] },
      { date: "2026-09-26", text: "Started the art shelf", sources: ["cap:2026-09-26-01", "doc:cv"] },
    ]);
  });

  it("parses hand edits and keeps unknown sections", () => {
    writeFileSync(paths.memory, "# Flyd memory\n\n## Travel\n- Prefers aisle seats <!--a:2026-09-20-->\n");
    applyMemoryOps([{ op: "add", section: "Facts", text: "Uses a Mac" }], { now: day("2026-09-27"), paths });
    const text = readFileSync(paths.memory, "utf8");
    expect(text).toContain("## Travel\n- Prefers aisle seats <!--a:2026-09-20-->");
    expect(text).toContain("## Facts\n- Uses a Mac <!--a:2026-09-27-->");
  });
});

describe("budget eviction", () => {
  it("forgets project detail before who George is", async () => {
    const { applyMemoryOps, readMemoryEntries, memoryPaths, MEMORY_BUDGET_CHARS } = await import("../memory-store.js");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const paths = memoryPaths(mkdtempSync(join(tmpdir(), "flyd-budget-")));
    const now = new Date("2026-09-27T10:00:00Z");
    applyMemoryOps([{ op: "add", section: "Who he is", text: "Has ADHD and prefers short, scannable replies." }], { now, paths });
    const filler = Array.from({ length: Math.ceil(MEMORY_BUDGET_CHARS / 90) + 5 }, (_, index) => ({
      op: "add" as const, section: "Projects", text: `Project detail number ${index} about some service wiring that nobody needs to remember forever.`,
    }));
    applyMemoryOps(filler, { now, paths });
    const entries = readMemoryEntries(paths);
    expect(entries.some((entry) => entry.text.startsWith("Has ADHD"))).toBe(true);
    expect(entries.filter((entry) => entry.section === "Projects").length).toBeLessThan(filler.length);
  });

  it("does not archive what this pass just wrote when the file is at budget", async () => {
    const { applyMemoryOps, readMemoryEntries, memoryPaths, MEMORY_BUDGET_CHARS } = await import("../memory-store.js");
    const paths = memoryPaths(mkdtempSync(join(tmpdir(), "flyd-shipped-")));
    const filler = Array.from({ length: Math.ceil(MEMORY_BUDGET_CHARS / 90) + 5 }, (_, index) => ({
      op: "add" as const, section: "Facts", text: `Standing fact number ${index} about something that was true once and still sits here.`,
    }));
    applyMemoryOps(filler, { now: new Date("2026-09-01T10:00:00"), paths });
    applyMemoryOps([{ op: "add", section: "Shipped", text: "Shipped the island filter fix" }], { now: new Date("2026-09-10T10:00:00"), paths });
    expect(readMemoryEntries(paths).some((entry) => entry.text === "Shipped the island filter fix")).toBe(true);
  });
});

describe("the Shipped share", () => {
  it("keeps Shipped to its own share, oldest out first, so it never crowds out facts about George", async () => {
    const { applyMemoryOps, readMemoryEntries, memoryPaths, SHIPPED_BUDGET_CHARS } = await import("../memory-store.js");
    const paths = memoryPaths(mkdtempSync(join(tmpdir(), "flyd-shipped-share-")));
    applyMemoryOps([{ op: "add", section: "Facts", text: "Star sign is Virgo." }], { now: new Date("2026-09-01T10:00:00"), paths });
    const shipped = Array.from({ length: Math.ceil(SHIPPED_BUDGET_CHARS / 60) + 10 }, (_, index) => ({
      op: "add" as const, section: "Shipped", text: `Shipped change number ${String(index).padStart(3, "0")} for some project.`,
    }));
    applyMemoryOps(shipped.slice(0, 10), { now: new Date("2026-09-02T10:00:00"), paths });
    applyMemoryOps(shipped.slice(10), { now: new Date("2026-09-20T10:00:00"), paths });
    const entries = readMemoryEntries(paths);
    const kept = entries.filter((entry) => entry.section === "Shipped");
    expect(kept.reduce((sum, entry) => sum + entry.text.length + 20, 0)).toBeLessThanOrEqual(SHIPPED_BUDGET_CHARS);
    expect(kept.some((entry) => entry.text.includes("number 000"))).toBe(false);
    expect(entries.some((entry) => entry.text === "Star sign is Virgo.")).toBe(true);
  });
});

describe("memory in the prompt", () => {
  it("keeps every section of a full MEMORY.md and trims oldest entries within sections", async () => {
    const { MEMORY_SECTIONS, MEMORY_PROMPT_MAX_CHARS, memoryPromptText, memoryPaths } = await import("../memory-store.js");
    const paths = memoryPaths(mkdtempSync(join(tmpdir(), "flyd-prompt-")));
    const lines = ["# Flyd memory", ""];
    for (const section of MEMORY_SECTIONS) {
      lines.push(`## ${section}`);
      for (let index = 0; index < 40; index += 1) {
        lines.push(`- ${section} entry ${index} with enough words to matter for the prompt budget here <!--a:2026-09-${String((index % 28) + 1).padStart(2, "0")}-->`);
      }
      lines.push("");
    }
    writeFileSync(paths.memory, lines.join("\n"));
    const text = memoryPromptText(paths, new Date("2026-09-30T12:00:00"))!;
    expect(text.length).toBeLessThanOrEqual(MEMORY_PROMPT_MAX_CHARS);
    for (const section of MEMORY_SECTIONS) expect(text).toContain(`## ${section}\n`);
    expect(text).toContain("older entries in MEMORY.md");
    // Newest-confirmed entries survive; the oldest go first.
    expect(text).toContain("Facts entry 27 ");
    expect(text).not.toContain("Facts entry 0 ");
  });
});

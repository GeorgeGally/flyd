import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { investigate, nextArea, parseFindings } from "../investigator.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-investigator-"));
  process.env.FLYD_INVESTIGATOR_DIR = join(home, "state");
  process.env.FLYD_MEMORY_DIR = join(home, "memory");
  process.env.FLYD_USER_PROFILE = join(home, "USER.md");
  process.env.FLYD_INVESTIGATOR = "1";
  process.env.FLYD_DIR = home;
});
afterEach(() => {
  process.env.FLYD_INVESTIGATOR = "0";
  delete process.env.FLYD_DIR;
  rmSync(home, { recursive: true, force: true });
});

describe("investigator", () => {
  it("looks into the thinnest area of his life first, and rotates", () => {
    const profile = "## People\n- Sam is his brother.\n- Lee is his partner.\n## Routines\n- Runs at 6am.\n";
    expect(nextArea(profile, [])).toBe(2);
    expect(nextArea(profile, [], 2)).toBe(3);
  });

  it("keeps only facts that cite evidence it was shown", () => {
    const ops = parseFindings(JSON.stringify({ facts: [
      { section: "People", text: "Sam is George's brother; they have dinner most Sundays.", sources: ["e2"] },
      { section: "Facts", text: "Invented fact.", sources: ["e9"] },
      { section: "Facts", text: "No source." },
    ] }), [{}, { sourceRef: "event:42" }, {}]);
    expect(ops).toEqual([{ op: "add", section: "People", text: "Sam is George's brother; they have dinner most Sundays.", tier: "aging", sources: ["event:42"] }]);
    expect(parseFindings(JSON.stringify({ facts: [{ section: "People", text: "An unsupported calendar guess.", sources: ["e1"] }] }), [{}])).toEqual([]);
  });

  it("persists only memories tied to a surviving original event, never reminder-only guesses", async () => {
    writeFileSync(process.env.FLYD_USER_PROFILE!, "## About me\n- Artist in Cape Town.\n");
    const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
    const { CognitiveCurator } = await import("../../cognition/curator/curator.js");
    const store = new IntelligenceEventStore();
    const source = new CognitiveCurator(store).recordConversationTurn({
      sessionId: "source", user: "I have Sunday dinner with Sam.", assistant: "",
    });
    store.close();
    const complete = vi.fn(async (prompt: string) => {
      expect(prompt).toContain("reminders: Sunday dinner with Sam");
      const linked = prompt.match(/\[e(\d+)\] his notes on "[^"]+": [^\n]*event:\d+/);
      expect(linked).toBeTruthy();
      return JSON.stringify({ facts: [{ section: "People", text: "George has Sunday dinner with Sam.", sources: [`e${linked![1]}`] }] });
    });
    const result = await investigate({
      complete,
      reminders: async () => "Sunday dinner with Sam",
      recall: async () => `- [older] I have Sunday dinner with Sam. (event:${source})`,
      allowed: () => true,
      now: () => new Date("2026-09-27T10:00:00Z"),
    });
    // He said it himself, so it is saved without asking.
    expect(result).toEqual({ status: "done", area: expect.stringContaining("people"), added: 1 });
    const { readMemoryEntries, memoryPaths } = await import("../memory-store.js");
    expect(readMemoryEntries(memoryPaths(process.env.FLYD_MEMORY_DIR!), false).map((entry) => entry.text)).toEqual(["George has Sunday dinner with Sam."]);
    expect((await investigate({ complete, now: () => new Date("2026-09-27T12:00:00Z") })).status).toBe("not_due");
  });
});

describe("investigator consent", () => {
  const now = () => new Date("2026-09-27T10:00:00Z");
  // People is the thinnest area with an empty profile, so reminders would be in scope.
  const sources = () => ({
    reminders: vi.fn(async () => "Pick up Ana from the airport"),
    otherAssistants: vi.fn(async () => "George's sister Ana lives in Athens and visits every October."),
    calendar: vi.fn(async () => "Dinner with Ana — 2026-09-20 19:00"),
  });

  it("reads no reminders, other assistants' notes or calendar, and sends nothing to a model, without his grant", async () => {
    const read = sources();
    const complete = vi.fn(async () => JSON.stringify({ facts: [] }));
    // No grant recorded at all: the real consent file under FLYD_DIR decides, and it defaults to off.
    const result = await investigate({ complete, ...read, now } as Parameters<typeof investigate>[0]);
    expect(read.reminders).not.toHaveBeenCalled();
    expect(read.otherAssistants).not.toHaveBeenCalled();
    expect(read.calendar).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(result.status).toBe("no_evidence");
  });

  it("keeps ungranted sources out of the prompt when his own notes are sent", async () => {
    const read = sources();
    const complete = vi.fn(async () => JSON.stringify({ facts: [] }));
    await investigate({ complete, ...read, recall: async () => "- I fly to Athens in October.", now } as Parameters<typeof investigate>[0]);
    expect(complete).toHaveBeenCalledTimes(1);
    const prompt = String((complete.mock.calls[0] as unknown[])[0]);
    expect(prompt).toContain("I fly to Athens in October");
    expect(prompt).not.toMatch(/airport|lives in Athens|Dinner with Ana/);
    expect(read.reminders).not.toHaveBeenCalled();
    expect(read.otherAssistants).not.toHaveBeenCalled();
    expect(read.calendar).not.toHaveBeenCalled();
  });

  it("reads each source only under its own grant, and stops once it is withdrawn; never the calendar", async () => {
    const { SourceContractRegistry } = await import("../../intelligence/sensors/source-contracts.js");
    const { INVESTIGATOR_SOURCES, investigatorSourceAllowed } = await import("../investigator.js");
    const registry = new SourceContractRegistry();
    for (const contract of Object.values(INVESTIGATOR_SOURCES)) {
      expect(investigatorSourceAllowed(contract.sourceId, registry)).toBe(false);
      expect(registry.status(contract.sourceId)).toBe("disabled");
    }
    registry.setStatus(INVESTIGATOR_SOURCES.reminders.sourceId, "enabled");

    let read = sources();
    let complete = vi.fn(async () => JSON.stringify({ facts: [] }));
    await investigate({ complete, ...read, now, force: true } as Parameters<typeof investigate>[0]);
    expect(read.reminders).toHaveBeenCalledTimes(1);
    expect(read.otherAssistants).not.toHaveBeenCalled();
    expect(read.calendar).not.toHaveBeenCalled();
    expect(String((complete.mock.calls[0] as unknown[])[0])).toContain("reminders: Pick up Ana from the airport");

    registry.setStatus(INVESTIGATOR_SOURCES.reminders.sourceId, "paused");
    registry.setStatus(INVESTIGATOR_SOURCES["other-assistants"].sourceId, "revoked");
    read = sources();
    complete = vi.fn(async () => JSON.stringify({ facts: [] }));
    await investigate({ complete, ...read, now, force: true } as Parameters<typeof investigate>[0]);
    expect(read.reminders).not.toHaveBeenCalled();
    expect(read.otherAssistants).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it("treats an unreadable consent file as no grant", async () => {
    const { mkdirSync } = await import("node:fs");
    const { investigatorSourceAllowed, INVESTIGATOR_SOURCES } = await import("../investigator.js");
    mkdirSync(join(home, "intelligence"), { recursive: true });
    writeFileSync(join(home, "intelligence", "source-consents.json"), "{ not json");
    expect(investigatorSourceAllowed(INVESTIGATOR_SOURCES.reminders.sourceId)).toBe(false);
    expect(investigatorSourceAllowed("calendar.metadata")).toBe(false);
  });
});

describe("archive backfill", () => {
  it("reads everything George ever fed Flyd, once, in batches, keeping only his side of conversations", async () => {
    const { backfillArchive } = await import("../investigator.js");
    const { mkdirSync } = await import("node:fs");
    const raw = join(home, "raw");
    mkdirSync(raw);
    writeFileSync(join(raw, "2026-08-13-profile.md"), "---\nsource: cli\n---\nWriting preference: avoid constructions like 'it's not X, it's Y'.\n");
    writeFileSync(join(raw, "conversation-1.md"), "---\nsource: cli\n---\n**George** my sister Ana visits in October\n**Flyd** Noted, lovely.\n");
    writeFileSync(join(raw, "runtime-event-1.md"), "---\n---\nignored runtime noise here\n");
    const complete = vi.fn(async (prompt: string) => {
      expect(prompt).toContain("avoid constructions like");
      expect(prompt).toContain("George: my sister Ana visits in October");
      expect(prompt).not.toContain("Noted, lovely");
      expect(prompt).not.toContain("runtime noise");
      return JSON.stringify({ facts: [
        { section: "Who he is", text: "Dislikes the phrasing 'it's not X, it's Y'.", sources: ["e1"] },
        { section: "People", text: "Ana is George's sister.", sources: ["e2"] },
      ] });
    });
    // Backfill may investigate people/preferences, but cannot silently turn them into authored profile truth.
    expect(await backfillArchive({ complete, rawDir: raw })).toEqual({ status: "done", read: 2, added: 0 });
    expect(await backfillArchive({ complete, rawDir: raw })).toEqual({ status: "finished", read: 0, added: 0 });
    expect(complete).toHaveBeenCalledTimes(1);
    const { readMemoryEntries, memoryPaths } = await import("../memory-store.js");
    expect(readMemoryEntries(memoryPaths(process.env.FLYD_MEMORY_DIR!), false)).toEqual([]);
  });
});

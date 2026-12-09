import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MemoryEntry } from "../../council/memory-store.js";
import { careItems, carePromptBlock, readCareChat, settleCare, visibleCare, type CareOptions } from "../care.js";
import { derivePeople } from "../people.js";

// Invented people only.
const now = new Date(2026, 11, 8, 10, 0);
const entry = (id: string, section: string, text: string, date = "2026-12-05"): MemoryEntry => ({ id, section, text, date, tier: section === "People" ? "aging" : "perishable" });
const people = [entry("p1", "People", "Tomas Vale is the fabrication partner."), entry("p2", "People", "Nadia Rahim's birthday is 10 December."), entry("p3", "People", "Theo Lin's daughter's birthday is 9 December.")];
const promise = entry("c1", "Commitments", "Send Tomas Vale the drawings by 2026-12-09.");
const view = (memory: MemoryEntry[], sources: Record<string, string[]> = { p2: ["event:1"], p3: ["event:2"] }) => () =>
  derivePeople({ now, memory, sources, profile: null, projects: [], objectives: [], registry: [] });
const options = (memory: MemoryEntry[] = [...people, promise], extra: Partial<CareOptions> = {}): CareOptions => ({
  now, view: view(memory), statePath: join(mkdtempSync(join(tmpdir(), "flyd-care-")), "care.json"), ...extra,
});

afterEach(() => { delete process.env.FLYD_PEOPLE; });

describe("what is worth a line", () => {
  it("raises a dated promise and a confirmed birthday, never someone else's birthday in the same note", () => {
    expect(careItems(view([...people, promise])(), now).map((item) => [item.kind, item.people[0]!.name, item.due])).toEqual([
      ["promise", "Tomas Vale", "2026-12-09"], ["birthday", "Nadia Rahim", "2026-12-10"],
    ]);
  });
  it("says nothing for an unverified birthday, a date outside the window, a stale promise or no date", () => {
    expect(careItems(view(people, {})(), now)).toEqual([]);
    for (const commitment of [
      entry("c", "Commitments", "Send Tomas Vale the drawings by 2026-12-20."),
      entry("c", "Commitments", "Send Tomas Vale the drawings by 2026-12-01."),
      entry("c", "Commitments", "Send Tomas Vale the drawings by 2026-12-09.", "2026-09-01"),
      entry("c", "Commitments", "Send Tomas Vale the drawings."),
    ]) expect(careItems(view([people[0]!, commitment])(), now)).toEqual([]);
  });
});

describe("one line, his to wave away", () => {
  it("keeps one stable chat item per promise, even two on the same day", () => {
    const given = options([people[0]!, promise, entry("c2", "Commitments", "Call Tomas Vale about the invoice by 2026-12-09.")]);
    const first = readCareChat("conversation", given);
    expect(first).toHaveLength(2);
    expect(first[0]!.text).toContain("Due tomorrow, with Tomas Vale");
    expect(readCareChat("conversation", given)).toEqual(first);
  });
  it("stays dropped after a restart, without hiding a different promise on the same day", () => {
    const given = options([people[0]!, promise]);
    expect(settleCare("drop", "Tomas", given)).toContain("Dropped");
    expect(readCareChat("conversation", given)).toEqual([]);
    const other = { ...given, view: view([people[0]!, { ...promise, text: "Call Tomas Vale about the invoice by 2026-12-09." }]) };
    expect(visibleCare(other)).toHaveLength(1);
  });
  it("shows once more, as overdue, what was put off on its due day", () => {
    const given = options([people[0]!, promise], { now: new Date(2026, 11, 9, 10, 0) });
    settleCare("later", "Tomas", given);
    const next = { ...given, now: new Date(2026, 11, 10, 10, 1) };
    expect(readCareChat("conversation", next)[0]!.text).toContain("Overdue, was due yesterday");
    expect(readCareChat("conversation", { ...given, now: new Date(2026, 11, 11, 10, 1) })).toEqual([]);
  });
  it("changes nothing when a name fits two reminders, and takes words from the note instead", () => {
    const given = options([
      entry("a", "People", "Pak Wayan is the builder."), entry("b", "People", "Tomas Vale is the fabrication partner."),
      entry("c", "Commitments", "Pay Pak Wayan by 2026-12-09."), entry("d", "Commitments", "Meet Pak Wayan and Tomas Vale on 2026-12-09."),
    ]);
    expect(settleCare("drop", "Wayan", given)).toContain("nothing was changed");
    expect(visibleCare(given)).toHaveLength(2);
    expect(settleCare("drop", "pay", given)).toContain("Dropped");
    expect(visibleCare(given).map((item) => item.texts[0])).toEqual(["Meet Pak Wayan and Tomas Vale on 2026-12-09."]);
  });
  it("attaches a commitment opening with an action verb to a one-word name", () => {
    const jordan = [entry("j", "People", "Jordan is the printer."), entry("c", "Commitments", "Deliver Jordan the prints by 2026-12-09.")];
    expect(careItems(view(jordan)(), now)).toHaveLength(1);
  });
  it("comes back the next day when put off, and a moved date is a new event", () => {
    const given = options([people[0]!, promise]);
    settleCare("later", "Tomas Vale", given);
    expect(visibleCare(given)).toEqual([]);
    expect(visibleCare({ ...given, now: new Date(2026, 11, 9, 10, 1) })).toHaveLength(1);
    expect(visibleCare({ ...given, view: view([people[0]!, { ...promise, text: "Send Tomas Vale the drawings by 2026-12-10." }]) })).toHaveLength(1);
  });
  it("follows the note when it is withdrawn", () => {
    expect(readCareChat("conversation", options([people[0]!]))).toEqual([]);
  });
  it("raises only today's when asked not to bother him", () => {
    const given = options();
    settleCare("important_only", "", given);
    expect(visibleCare(given)).toEqual([]);
    expect(visibleCare({ ...given, now: new Date(2026, 11, 9, 9, 0) }).map((item) => item.kind)).toEqual(["promise"]);
    settleCare("all", "", given);
    expect(visibleCare(given)).toHaveLength(2);
  });
  it("keeps the way back in view while only important is on and nothing is due", () => {
    const given = options();
    expect(carePromptBlock(options([people[0]!]))).toBe("");
    settleCare("important_only", "", given);
    expect(visibleCare(given)).toEqual([]);
    expect(carePromptBlock(given)).toContain("reminder_all");
    settleCare("all", "", given);
    expect(visibleCare(given)).toHaveLength(2);
  });
  it("does not guess which reminder he means", () => {
    const given = options();
    expect(settleCare("drop", "", given)).toContain("which one");
    expect(visibleCare(given)).toHaveLength(2);
  });
  it("is silent when People is off or its state cannot be read", () => {
    const given = options();
    process.env.FLYD_PEOPLE = "0";
    expect(readCareChat("conversation", given)).toEqual([]);
    delete process.env.FLYD_PEOPLE;
    writeFileSync(given.statePath!, "{ broken");
    expect(readCareChat("conversation", given)).toEqual([]);
  });
});

import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MemoryEntry } from "../../council/memory-store.js";
import type { Project } from "../../council/projects.js";
import { correctPerson, derivePeople, leadName, peoplePromptBlock, personInTitle, prepFor, readPeopleRegistry, resolvePerson, type PeopleDeps } from "../people.js";

// Invented people only: never George's.
const now = new Date("2026-12-08T03:00:00Z");
const entry = (id: string, section: string, text: string, date = "2026-12-01", tier: MemoryEntry["tier"] = "aging"): MemoryEntry => ({ id, section, text, date, tier });
const memory: MemoryEntry[] = [
  entry("a1", "People", "Tomas Vale is the studio's fabrication partner in Denpasar."),
  entry("a2", "People", "Tomas prefers voice notes to long messages.", "2026-11-30"),
  entry("a3", "People", "Chris Jones has two children."),
  entry("a4", "People", "Chris Smith is planning a trip."),
  entry("a5", "People", "Chris asked about the print run."),
  entry("a6", "People", "Nadia — runs the gallery on Jalan Raya; met at the October opening.", "2026-10-01"),
  entry("a7", "People", "Always confirm the venue the day before."),
  entry("c1", "Commitments", "Send Tomas Vale the revised enclosure drawings by 2026-12-10.", "2026-12-05", "perishable"),
  entry("c2", "Commitments", "Reply to Nadia about the January show.", "2026-11-01", "perishable"),
  entry("c3", "Commitments", "Call Chris about the invoice.", "2026-12-06", "perishable"),
  entry("f1", "Facts", "Tomas Vale's workshop closes on Sundays."),
];
const project = (id: string, name: string, people: string[]): Project => ({ id, name, what: "", kind: "creative", status: "active", now: "", people, repos: [], updated: "2026-12-01" });
const projects = [project("lantern", "Lantern", ["Tomas Vale", "Ines (Kiln Co)"]), project("print", "Print Run", ["Chris"])];
const base = (extra: Partial<PeopleDeps> = {}): PeopleDeps => ({
  now, memory, sources: { a1: ["event:11111111-1111-4111-8111-111111111111"] }, profile: "# George\n## People\n- Partner: Maya\n- Theo is my brother\n- Always ask before calling Theo\n## Goals\n- Ship",
  projects, objectives: [], registry: [], registryPath: join(mkdtempSync(join(tmpdir(), "flyd-people-")), "people.json"), ...extra,
});

describe("reading a name out of a line", () => {
  it("takes the person a line is about and says who they are only when the line does", () => {
    expect(leadName("Tomas Vale is the studio's fabrication partner in Denpasar.")).toEqual({ name: "Tomas Vale", relation: "studio's fabrication partner in Denpasar" });
    expect(leadName("Nadia — runs the gallery on Jalan Raya")).toEqual({ name: "Nadia", relation: "runs the gallery on Jalan Raya" });
    expect(leadName("Partner: Maya")).toEqual({ name: "Maya", relation: "partner" });
    expect(leadName("Partner is Maya and she likes the sea.")).toEqual({ name: "Maya", relation: "partner" });
    expect(leadName("Pak Wayan: the landlord's agent")).toEqual({ name: "Wayan", relation: "the landlord's agent" });
    expect(leadName("Erwin is not coming back.")).toEqual({ name: "Erwin" });
    expect(leadName("Sam is moving to Ubud next month.")).toEqual({ name: "Sam" });
  });
  it("does not make a person out of an instruction, a pronoun, a project or a lower-case word", () => {
    for (const line of ["Always ask before calling Theo", "He likes tea.", "The gallery is closed.", "partner is away today", "Never book Mondays"]) expect(leadName(line)).toBeNull();
    expect(leadName("Lantern is due in March.", new Set(["lantern"]))).toBeNull();
  });
});

describe("deriving people from what is already known", () => {
  it("builds each person from memory, profile and projects without anyone being entered by hand", () => {
    const view = derivePeople(base());
    expect(view.people.map((person) => person.name).sort()).toEqual(["Chris Jones", "Chris Smith", "Ines", "Maya", "Nadia", "Theo", "Tomas Vale"]);
    const tomas = view.people.find((person) => person.name === "Tomas Vale")!;
    expect(tomas.relation).toBe("studio's fabrication partner in Denpasar");
    expect(tomas.notes.map((note) => [note.provenance, note.matchedBy])).toEqual([["from your own words", "name"], ["saved note, unverified", "first-name"]]);
    expect(tomas.openLoops).toEqual([expect.objectContaining({ due: "2026-12-10", stale: false, matchedBy: "name" })]);
    expect(tomas.projects).toEqual([{ id: "lantern", name: "Lantern", status: "active" }]);
    expect(view.people.find((person) => person.name === "Maya")!.notes[0]).toMatchObject({ provenance: "your profile", source: "profile" });
    expect(view.inventory).toMatchObject({ memoryPeopleEntries: 7, profilePeopleLines: 3, commitments: 3 });
  });
  it("keeps two people who share a first name apart and attaches a bare first name to neither", () => {
    const view = derivePeople(base());
    expect(view.unresolved).toEqual([{ name: "Chris", notes: 2, candidates: expect.arrayContaining([expect.objectContaining({ name: "Chris Jones" }), expect.objectContaining({ name: "Chris Smith" })]) }]);
    for (const name of ["Chris Jones", "Chris Smith"]) {
      const person = view.people.find((item) => item.name === name)!;
      expect(person.notes).toHaveLength(1);
      expect(person.openLoops).toEqual([]);
      expect(person.projects).toEqual([]);
    }
  });
  it("marks a commitment past its window as possibly out of date instead of hiding or asserting it", () => {
    const nadia = derivePeople(base()).people.find((person) => person.name === "Nadia")!;
    expect(nadia.openLoops).toEqual([expect.objectContaining({ text: "Reply to Nadia about the January show.", stale: true })]);
    expect(nadia.openLoops[0]!.due).toBeUndefined();
  });
  it("links only open, user-worded Objectives and never one owned by a calendar source", () => {
    const view = derivePeople(base({ objectives: [
      { id: "o1", words: "draft the quote for tomas vale", status: "working", surface: "chat" },
      { id: "o2", words: "Research Tomas Vale", status: "working", surface: "agenda" },
      { id: "o3", words: "Thank Tomas Vale", status: "done", surface: "chat" },
    ] }));
    expect(view.people.find((person) => person.name === "Tomas Vale")!.objectives.map((objective) => objective.id)).toEqual(["o1"]);
  });
  it("shows nobody when nothing is known, and drops a person the moment their evidence is gone", () => {
    expect(derivePeople(base({ memory: [], profile: null, projects: [] })).people).toEqual([]);
    const without = derivePeople(base({ memory: memory.filter((item) => !/Nadia/.test(item.text)) }));
    expect(without.people.some((person) => person.name === "Nadia")).toBe(false);
  });
});

describe("resolving a name", () => {
  const view = derivePeople(base());
  it("resolves a full name, a unique first name and a typed lower-case name to one person", () => {
    expect(resolvePerson("Tomas Vale", view)).toMatchObject({ kind: "one", by: "name", person: { name: "Tomas Vale" } });
    expect(resolvePerson("what did i promise tomas?", view)).toMatchObject({ kind: "one", by: "first-name", person: { name: "Tomas Vale" } });
    expect(resolvePerson("who is nadia", view)).toMatchObject({ kind: "one", person: { name: "Nadia" } });
  });
  it("abstains on a shared first name and on a stranger", () => {
    expect(resolvePerson("Chris", view)).toMatchObject({ kind: "many", name: "Chris" });
    expect(resolvePerson("who is Bartholomew?", view)).toEqual({ kind: "none" });
  });
  it("does not read an ordinary word as a person in typed chat", () => {
    const will = derivePeople(base({ memory: [entry("w1", "People", "Will Hart is the printer.")] }));
    expect(resolvePerson("i will call the printer", will)).toEqual({ kind: "none" });
    expect(resolvePerson("ask Will about paper", will)).toMatchObject({ kind: "one", person: { name: "Will Hart" } });
  });
  it("names exactly one person in a calendar title or nobody", () => {
    expect(personInTitle("Coffee with Nadia", view)?.person.name).toBe("Nadia");
    expect(personInTitle("Call with Chris", view)).toBeNull();
    expect(personInTitle("Tomas Vale and Nadia studio visit", view)).toBeNull();
    expect(personInTitle("Dentist", view)).toBeNull();
  });
});

describe("what chat is told", () => {
  it("is empty unless the message names someone known", () => {
    expect(peoplePromptBlock("what is the weather", base())).toBe("");
  });
  it("gives the resolved person, their notes with provenance, and only commitments on record", () => {
    const block = peoplePromptBlock("What did I promise Tomas?", base());
    expect(block).toContain("### Tomas Vale (matched on first name only)");
    expect(block).toContain("Send Tomas Vale the revised enclosure drawings by 2026-12-10. [noted 2026-12-05, date in the note 2026-12-10]");
    expect(block).toContain("[saved note, unverified, noted 2026-11-30, first name only]");
    expect(block).toContain("Projects together: Lantern (active)");
    expect(block).not.toContain("Chris");
    expect(block).not.toContain("Nadia");
  });
  it("says there is no commitment on record instead of leaving room to invent one", () => {
    expect(peoplePromptBlock("what do I owe Maya", base())).toContain("Commitments on record that name them: none.");
  });
  it("gives no private detail for a shared first name, only the instruction to ask which", () => {
    const block = peoplePromptBlock("what did I promise Chris?", base());
    expect(block).toContain('"Chris" could be Chris Jones or Chris Smith');
    expect(block).not.toContain("two children");
    expect(block).not.toContain("planning a trip");
    expect(block).not.toContain("invoice");
  });
});

describe("before a meeting", () => {
  it("offers only recent notes and commitments still in their window", () => {
    const view = derivePeople(base());
    const tomas = prepFor(view.people.find((person) => person.name === "Tomas Vale")!, now);
    expect(tomas.notes).toHaveLength(2);
    expect(tomas.loops).toHaveLength(1);
    const nadia = prepFor(view.people.find((person) => person.name === "Nadia")!, now);
    expect(nadia).toEqual({ notes: [], loops: [] });
  });
});

describe("corrections George makes by hand", () => {
  it("writes nothing until he corrects something, then keeps an alias across a restart", () => {
    const deps = base(); delete deps.registry;
    expect(existsSync(deps.registryPath!)).toBe(false);
    const tomas = derivePeople(deps).people.find((person) => person.name === "Tomas Vale")!;
    expect(correctPerson({ action: "alias", id: tomas.id, value: "Tommy" }, deps)).toEqual({ ok: true });
    expect(readPeopleRegistry(deps.registryPath)).toEqual([expect.objectContaining({ id: tomas.id, name: "Tomas Vale", aliases: ["Tommy"] })]);
    const again = derivePeople({ ...deps, memory: [...memory, entry("a9", "People", "Tommy is back from Java on Friday.", "2026-12-07")] });
    const same = again.people.find((person) => person.id === tomas.id)!;
    expect(same.notes[0]).toMatchObject({ text: "Tommy is back from Java on Friday.", matchedBy: "alias" });
    expect(resolvePerson("ping tommy", again)).toMatchObject({ kind: "one", by: "alias", person: { id: tomas.id } });
  });
  it("settles a shared first name by an alias, and gives it back when the alias is removed", () => {
    const deps = base(); delete deps.registry;
    const jones = derivePeople(deps).people.find((person) => person.name === "Chris Jones")!;
    correctPerson({ action: "alias", id: jones.id, value: "Chris" }, deps);
    const settled = derivePeople(deps);
    expect(settled.unresolved).toEqual([]);
    expect(settled.people.find((person) => person.id === jones.id)!.openLoops).toHaveLength(1);
    expect(settled.people.find((person) => person.name === "Chris Smith")!.openLoops).toEqual([]);
    correctPerson({ action: "unalias", id: jones.id, value: "Chris" }, deps);
    expect(derivePeople(deps).unresolved).toHaveLength(1);
  });
  it("keeps the same person through a rename and refuses a name that belongs to someone else", () => {
    const deps = base(); delete deps.registry;
    const view = derivePeople(deps);
    const nadia = view.people.find((person) => person.name === "Nadia")!;
    const tomas = view.people.find((person) => person.name === "Tomas Vale")!;
    correctPerson({ action: "alias", id: tomas.id, value: "Tommy" }, deps);
    expect(correctPerson({ action: "alias", id: nadia.id, value: "tommy" }, deps)).toMatchObject({ ok: false });
    expect(correctPerson({ action: "alias", id: nadia.id, value: "her" }, deps)).toMatchObject({ ok: false });
    expect(correctPerson({ action: "rename", id: nadia.id, value: "Nadia Rahim" }, deps)).toEqual({ ok: true });
    const renamed = derivePeople(deps).people.find((person) => person.id === nadia.id)!;
    expect(renamed).toMatchObject({ name: "Nadia Rahim", aliases: ["Nadia"] });
    expect(renamed.notes).toHaveLength(1);
  });
  it("hides someone from every read and brings them back", () => {
    const deps = base(); delete deps.registry;
    const theo = derivePeople(deps).people.find((person) => person.name === "Theo")!;
    correctPerson({ action: "hide", id: theo.id }, deps);
    const hidden = derivePeople(deps);
    expect(hidden.people.some((person) => person.name === "Theo")).toBe(false);
    expect(hidden.hidden).toEqual([{ id: theo.id, name: "Theo" }]);
    expect(peoplePromptBlock("how is Theo", deps)).toBe("");
    correctPerson({ action: "unhide", id: theo.id }, deps);
    expect(derivePeople(deps).people.some((person) => person.name === "Theo")).toBe(true);
  });
});

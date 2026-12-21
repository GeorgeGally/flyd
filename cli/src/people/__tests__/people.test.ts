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
    expect(leadName("Pak Wayan: the landlord's agent")).toEqual({ name: "Pak Wayan", relation: "the landlord's agent" });
    expect(leadName("Émile Durand is the framer.")).toEqual({ name: "Émile Durand", relation: "framer" });
    expect(leadName("Wife: Sarah's birthday is in May.")).toEqual({ name: "Sarah", relation: "wife" });
    expect(leadName("Son-Hee Park is the gallerist.")).toEqual({ name: "Son-Hee Park", relation: "gallerist" });
    expect(leadName("Mike (Block42) is the venue contact.")).toEqual({ name: "Mike", relation: "venue contact" });
    expect(leadName("Erwin is not coming back.")).toEqual({ name: "Erwin" });
    expect(leadName("Sam is moving to Ubud next month.")).toEqual({ name: "Sam" });
  });
  it("does not make a person out of an instruction, a pronoun, a project or a lower-case word", () => {
    for (const line of ["Always ask before calling Theo", "He likes tea.", "The gallery is closed.", "partner is away today", "Never book Mondays", "George's wife is Singaporean", "George's wife is South African", "George's wife is New Zealander", "George's wife is Chinese American", "Accountant: needs the Q3 receipts"]) expect(leadName(line)).toBeNull();
    expect(leadName("Lantern is due in March.", new Set(["lantern"]))).toBeNull();
  });
});

describe("deriving people from what is already known", () => {
  it("builds each person from memory, profile and projects without anyone being entered by hand", () => {
    const view = derivePeople(base());
    expect(view.people.map((person) => person.name).sort()).toEqual(["Chris Jones", "Chris Smith", "Ines", "Maya", "Nadia", "Theo", "Tomas Vale"]);
    const tomas = view.people.find((person) => person.name === "Tomas Vale")!;
    expect(tomas.relation).toBe("studio's fabrication partner in Denpasar");
    // "Tomas prefers voice notes" says only "Tomas": it waits for George, it is not assumed to be Tomas Vale.
    expect(tomas.notes.map((note) => [note.provenance, note.matchedBy])).toEqual([["from your own words", "name"]]);
    expect(view.unresolved).toContainEqual(expect.objectContaining({ name: "Tomas", notes: 1, candidates: [{ id: tomas.id, name: "Tomas Vale" }] }));
    expect(tomas.openLoops).toEqual([expect.objectContaining({ due: "2026-12-10", stale: false, matchedBy: "name" })]);
    expect(tomas.projects).toEqual([{ id: "lantern", name: "Lantern", status: "active" }]);
    expect(view.people.find((person) => person.name === "Maya")!.notes[0]).toMatchObject({ provenance: "your profile", source: "profile" });
    expect(view.inventory).toMatchObject({ memoryPeopleEntries: 7, profilePeopleLines: 3, commitments: 3 });
  });
  it("keeps two people who share a first name apart and attaches a bare first name to neither", () => {
    const view = derivePeople(base());
    expect(view.unresolved).toContainEqual(expect.objectContaining({ name: "Chris", notes: 3, candidates: expect.arrayContaining([expect.objectContaining({ name: "Chris Jones" }), expect.objectContaining({ name: "Chris Smith" })]) }));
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
    expect(personInTitle("Tomas Vale and Nadia", view)).toBeNull();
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
    expect(block).not.toContain("voice notes");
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
    expect(tomas.notes).toHaveLength(1);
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
    expect(settled.unresolved.some((item) => item.name === "Chris")).toBe(false);
    expect(settled.people.find((person) => person.id === jones.id)!.openLoops).toHaveLength(1);
    expect(settled.people.find((person) => person.name === "Chris Smith")!.openLoops).toEqual([]);
    correctPerson({ action: "unalias", id: jones.id, value: "Chris" }, deps);
    expect(derivePeople(deps).unresolved.some((item) => item.name === "Chris")).toBe(true);
  });
  it("refuses a name that belongs to someone else, in the file or on record, and a pronoun", () => {
    const deps = base(); delete deps.registry;
    const view = derivePeople(deps);
    const nadia = view.people.find((person) => person.name === "Nadia")!;
    const tomas = view.people.find((person) => person.name === "Tomas Vale")!;
    correctPerson({ action: "alias", id: tomas.id, value: "Tommy" }, deps);
    expect(correctPerson({ action: "alias", id: nadia.id, value: "tommy" }, deps)).toMatchObject({ ok: false });
    expect(correctPerson({ action: "alias", id: nadia.id, value: "her" }, deps)).toMatchObject({ ok: false });
    // Maya is on record but not in the file: her name still cannot be given to Nadia.
    expect(correctPerson({ action: "alias", id: nadia.id, value: "Maya" }, deps)).toMatchObject({ ok: false });
    expect(derivePeople(deps).people.find((person) => person.name === "Maya")!.notes).toHaveLength(1);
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

// Each of these was a way for one person's notes to reach another. Found by independent review.
describe("one person's notes never reach another", () => {
  const view = (entries: MemoryEntry[], extra: Partial<PeopleDeps> = {}) => derivePeople(base({ memory: entries, profile: null, projects: [], sources: {}, ...extra }));
  const only = (v: ReturnType<typeof derivePeople>, name: string) => v.people.find((person) => person.name === name)!;

  it("does not read a first name followed by a different surname as the person he knows", () => {
    const m = [entry("x1", "People", "Chris Jones is a client; he is going through a divorce."), entry("x2", "Commitments", "Send Chris Evans the lawyer's letter.", "2026-12-05", "perishable")];
    const v = view(m);
    expect(only(v, "Chris Jones").openLoops).toEqual([]);
    expect(personInTitle("Coffee with Chris Evans", v)).toBeNull();
    expect(peoplePromptBlock("Who is Chris Evans?", base({ memory: m, profile: null, projects: [] }))).toBe("");
    expect(resolvePerson("who is chris evans", v)).toEqual({ kind: "none" });
  });
  it("treats a hyphenated or joined name as a different name", () => {
    const v = view([entry("x1", "People", "Ann Lee is my accountant."), entry("x2", "People", "Ann-Marie Jones is a gallerist."), entry("x3", "Commitments", "Send Ann-Marie the deck.", "2026-12-05", "perishable")]);
    expect(only(v, "Ann Lee").openLoops).toEqual([]);
    const alone = view([entry("x1", "People", "Ann Lee is my accountant.")]);
    for (const title of ["Lunch with Ann-Marie", "ann@example.com intro", "Annual review", "Ann Lee-Baker wedding"]) expect(personInTitle(title, alone)).toBeNull();
    expect(personInTitle("Lunch with Ann Lee", alone)?.person.name).toBe("Ann Lee");
  });
  it("never assumes a bare first name means the one person with that first name", () => {
    const v = view([entry("x1", "People", "Chris Jones is a client at Acme."), entry("x2", "People", "Chris is my brother; he is going through a divorce.")]);
    expect(only(v, "Chris Jones").notes.map((note) => note.text)).toEqual(["Chris Jones is a client at Acme."]);
    expect(v.people.map((person) => person.name)).toEqual(["Chris Jones"]);
    expect(v.unresolved).toEqual([expect.objectContaining({ name: "Chris", notes: 1 })]);
  });
  it("does not hand a shared first name to the other person when one of them is hidden", () => {
    const m = [entry("x1", "People", "Chris Jones is a client at Acme."), entry("x2", "People", "Chris Baker is my brother."), entry("x3", "People", "Chris is going through a divorce."), entry("x4", "Commitments", "Send Chris the divorce lawyer's number.", "2026-12-05", "perishable")];
    const deps = base({ memory: m, profile: null, projects: [], sources: {} }); delete deps.registry;
    correctPerson({ action: "hide", id: only(derivePeople(deps), "Chris Baker").id }, deps);
    const after = derivePeople(deps);
    expect(after.people.map((person) => person.name)).toEqual(["Chris Jones"]);
    expect(only(after, "Chris Jones").notes).toHaveLength(1);
    expect(only(after, "Chris Jones").openLoops).toEqual([]);
    expect(personInTitle("Call with Chris", after)).toBeNull();
    expect(resolvePerson("Chris", after)).toMatchObject({ kind: "many" });
  });
  it("keeps a hidden person hidden when another line uses only their first name", () => {
    const m = [entry("x1", "People", "Maya Chen is a former tenant."), entry("x2", "People", "Maya is asking for the deposit back."), entry("x3", "Commitments", "Pay Maya Chen back.", "2026-12-05", "perishable")];
    const deps = base({ memory: m, profile: null, projects: [], sources: {} }); delete deps.registry;
    correctPerson({ action: "hide", id: only(derivePeople(deps), "Maya Chen").id }, deps);
    const after = derivePeople(deps);
    expect(after.people).toEqual([]);
    expect(after.unresolved).toEqual([]);
    expect(peoplePromptBlock("what does Maya want", deps)).toBe("");
  });
  it("keeps two people apart who share a name under different titles", () => {
    const v = view([entry("x1", "People", "Pak Wayan: the landlord's agent."), entry("x2", "People", "Bu Wayan: runs the warung; her son is ill.")]);
    expect(v.people.map((person) => person.name).sort()).toEqual(["Bu Wayan", "Pak Wayan"]);
    expect(only(v, "Pak Wayan").notes).toHaveLength(1);
    expect(personInTitle("Meeting with Pak Wayan", v)?.person.name).toBe("Pak Wayan");
    expect(personInTitle("Meeting with Wayan", v)).toBeNull();
  });
  it("gives a new person their own identity when an old record once had their name", () => {
    const deps = base({ memory: [entry("x1", "People", "Sam is my nephew.")], profile: null, projects: [], sources: {}, registry: [{ id: "p-" + "0".repeat(10), name: "Other", aliases: [], updated: "" }] });
    const sam = derivePeople(deps).people[0]!;
    const collided = derivePeople({ ...deps, registry: [{ id: sam.id, name: "Samuel Okafor", aliases: [], updated: "" }], memory: [entry("x1", "People", "Sam is my nephew."), entry("x2", "People", "Samuel Okafor is the surveyor.")] });
    expect(new Set(collided.people.map((person) => person.id)).size).toBe(collided.people.length);
    expect(collided.people.find((person) => person.name === "Samuel Okafor")!.notes.map((note) => note.text)).toEqual(["Samuel Okafor is the surveyor."]);
  });
  it("does not read an ordinary word, an acronym or a longer phrase in a calendar title as a person", () => {
    const v = view([entry("x1", "People", "May Lin is the bookkeeper."), entry("x2", "People", "Will Carter is the printer."), entry("x3", "People", "Long Nguyen is the lawyer."), entry("x4", "People", "Sam is my nephew."), entry("x5", "People", "Nadia Rahim runs the gallery.")]);
    for (const title of ["May Planning", "Will Review", "Long weekend planning", "Sam Altman keynote", "SAM audio workshop", "Nadia birthday dinner planning"]) expect(personInTitle(title, v)).toBeNull();
    expect(peoplePromptBlock("how long will the art review take in may?", base({ memory: [entry("x1", "People", "May Lin is the bookkeeper."), entry("x3", "People", "Long Nguyen is the lawyer.")], profile: null, projects: [] }))).toBe("");
    expect(personInTitle("Lunch with May", v)?.person.name).toBe("May Lin");
    expect(personInTitle("Coffee with Nadia", v)?.person.name).toBe("Nadia Rahim");
    expect(personInTitle("Call Nadia Friday", v)?.person.name).toBe("Nadia Rahim");
  });
  it("survives a malformed project and a malformed memory entry", () => {
    const v = derivePeople(base({ projects: [{ id: "x", name: "X" } as never, null as never, ...projects], memory: [...memory, { id: "bad", section: "People" } as never] }));
    expect(v.people.length).toBeGreaterThan(0);
  });
});

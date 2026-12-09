import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MemoryEntry } from "../../council/memory-store.js";
import { correctPerson, derivePeople, peopleNamedIn, readPeopleRegistry, resolvePerson, type PeopleDeps } from "../people.js";

// Invented people only.
const entry = (id: string, section: string, text: string): MemoryEntry => ({ id, section, text, date: "2026-12-01", tier: "aging" });
const deps = (memory: MemoryEntry[], extra: Partial<PeopleDeps> = {}): PeopleDeps => ({
  now: new Date("2026-12-08T03:00:00Z"), memory, sources: {}, profile: null, projects: [], objectives: [],
  registryPath: join(mkdtempSync(join(tmpdir(), "flyd-people-")), "people.json"), ...extra,
});
const named = (text: string, memory: MemoryEntry[], kind: "typed" | "title" = "typed") =>
  peopleNamedIn(text, derivePeople(deps(memory)), kind).people.map(({ person }) => person.name);

describe("a different name is a different person", () => {
  it("does not read another title, first name or surname as someone known", () => {
    const wayan = [entry("a", "People", "Pak Wayan: the landlord's agent")];
    expect(named("What did I promise Bu Wayan?", wayan)).toEqual([]);
    expect(named("Lunch with Bu Wayan", wayan, "title")).toEqual([]);
    const jordan = [entry("a", "People", "Jordan Lee is the printer.")];
    expect(named("Call with James Jordan", jordan, "title")).toEqual([]);
    expect(named("What did I promise James Jordan?", jordan)).toEqual([]);
    expect(named("Call Jordan", jordan, "title")).toEqual(["Jordan Lee"]);
    expect(named("What did I promise Jordan?", jordan)).toEqual(["Jordan Lee"]);
    const chris = [entry("a", "People", "Chris Jones is the framer.")];
    expect(named("What did I promise Chris O'Brien?", chris)).toEqual([]);
    expect(named("Coffee with Chris van der Berg", chris, "title")).toEqual([]);
  });
  it("matches a dotted title in full", () => {
    const view = derivePeople(deps([entry("a", "People", "Dr Smith is the physio."), entry("c", "Commitments", "Send Dr. Smith the file.")]));
    expect(view.people[0]!.openLoops).toHaveLength(1);
  });
  it("keeps a confirmed first name when a corrected namesake no longer has notes", () => {
    const vale = entry("a", "People", "Tomas Vale is the fabricator.");
    const both = deps([vale, entry("b", "People", "Tomas Reed is the caterer.")]);
    const idOf = (name: string) => derivePeople(both).people.find((person) => person.name === name)!.id;
    expect(correctPerson({ action: "alias", id: idOf("Tomas Reed"), value: "Tommy" }, both)).toEqual({ ok: true });
    const withdrawn = { ...both, memory: [vale] };
    expect(correctPerson({ action: "alias", id: idOf("Tomas Vale"), value: "Tomas" }, withdrawn)).toEqual({ ok: true });
    expect(derivePeople(withdrawn).people[0]!.aliases).toEqual(["Tomas"]);
  });
  it("reopens a confirmed first name when a new namesake appears", () => {
    const first = [entry("a", "People", "Tomas Vale is the fabricator.")];
    const given = deps(first);
    const vale = derivePeople(given).people[0]!;
    expect(correctPerson({ action: "alias", id: vale.id, value: "Tomas" }, given)).toEqual({ ok: true });
    expect(resolvePerson("Tomas", derivePeople(given)).kind).toBe("one");
    const later = { ...given, memory: [...first, entry("b", "People", "Tomas Reed is the caterer."), entry("c", "Commitments", "Pay Tomas the deposit.")] };
    const view = derivePeople(later);
    expect(view.people.flatMap((person) => person.openLoops)).toEqual([]);
    expect(resolvePerson("Tomas", view).kind).toBe("many");
    // Saying so again settles it with both on record.
    expect(correctPerson({ action: "alias", id: vale.id, value: "Tomas" }, later)).toEqual({ ok: true });
    expect(derivePeople(later).people.find((person) => person.id === vale.id)!.openLoops).toHaveLength(1);
  });
  it("lets a reopened first name be given to the new namesake", () => {
    const first = [entry("a", "People", "Tomas Vale is the fabricator.")];
    const given = deps(first);
    const vale = derivePeople(given).people[0]!;
    expect(correctPerson({ action: "alias", id: vale.id, value: "Tomas" }, given)).toEqual({ ok: true });
    const later = { ...given, memory: [...first, entry("b", "People", "Tomas Reed is the caterer."), entry("c", "Commitments", "Pay Tomas the deposit.")] };
    const reed = derivePeople(later).people.find((person) => person.name === "Tomas Reed")!;
    expect(correctPerson({ action: "alias", id: reed.id, value: "Tomas" }, later)).toEqual({ ok: true });
    const view = derivePeople(later);
    expect(view.people.find((person) => person.id === reed.id)!.openLoops).toHaveLength(1);
    expect(view.people.find((person) => person.id === vale.id)!.openLoops).toEqual([]);
    expect(readPeopleRegistry(later.registryPath).find((record) => record.id === vale.id)!.aliases).toEqual([]);
  });
  it("counts a hidden person's other name", () => {
    const memory = [entry("a", "People", "Bob Jones is the plumber.")];
    const registry = [{ id: "p-hidden", name: "Robert Smith", aliases: ["Bob"], hidden: true, updated: "" }];
    expect(peopleNamedIn("What did I promise Bob?", derivePeople(deps(memory, { registry }))).people).toEqual([]);
  });
});

describe("a People file that cannot be read", () => {
  it("is never read as empty or written over", () => {
    const given = deps([entry("a", "People", "Bob Jones is the plumber.")]);
    writeFileSync(given.registryPath!, '{ "people": [], }');
    expect(() => readPeopleRegistry(given.registryPath)).toThrow(/could not be read/);
    expect(correctPerson({ action: "hide", id: "p-x" }, given)).toMatchObject({ ok: false });
    expect(readFileSync(given.registryPath!, "utf8")).toBe('{ "people": [], }');
  });
});

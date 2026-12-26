import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MemoryEntry } from "../../council/memory-store.js";
import { correctPerson, derivePeople, peoplePromptBlock, readPeopleRegistry, type PeopleDeps } from "../people.js";
import { parseMailNote, readMailPeople, type MailRead } from "../mail-people.js";
import { projectPeople } from "../../mobile/people.js";

// Invented people at example.test only: never George's correspondents.
const note = (person: string, about: string[] = [], source = "mail-import"): string => [
  "---", `source: ${source}`, "timestamp: 2026-12-24 15:00:00", "provenance: outside", "confidence: 0.3", "---", "",
  "From George's email (one-off import, 2026-12-24).",
  `Person: ${person}`,
  "About George:", "- Asked about prints.",
  "About them:", ...about.map((line) => `- ${line}`),
  "What interests George:", "- Ceramics.",
].join("\n");

const now = new Date("2026-12-24T03:00:00Z");
const entry = (id: string, section: string, text: string, date = "2026-12-01"): MemoryEntry => ({ id, section, text, date, tier: "aging" });
const dirs: string[] = [];
const temp = (prefix: string): string => { const dir = mkdtempSync(join(tmpdir(), prefix)); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const mail = (people: MailRead["people"]): MailRead => ({ people, notes: people.length, skipped: { noPerson: 0, noName: 0 } });
const base = (extra: Partial<PeopleDeps> = {}): PeopleDeps => ({
  now, sources: {}, profile: null, projects: [], objectives: [], writers: [], registry: [],
  memory: [entry("a1", "People", "Tomas Vale is the studio's fabrication partner."), entry("a0", "People", "Chris Jones has two children."), entry("a2", "People", "Chris asked about the print run.")],
  registryPath: join(temp("flyd-mail-registry-"), "people.json"),
  mail: mail([
    { name: "Ines Moreau", emails: ["ines@example.test"], relation: "the framer in Lyon", about: ["Frames the large prints."], count: 4, first: "2025-02", last: "2026-03" },
    { name: "Chris Brown", emails: ["chris@example.test"], about: [], count: 30, first: "2024-01", last: "2026-11" },
    { name: "Tomas Vale", emails: ["tomas@example.test"], relation: "a supplier", about: ["Sends quotes in euros."], count: 9, first: "2025-06", last: "2026-12" },
  ]),
  ...extra,
});

describe("reading the mail import's notes", () => {
  it("reads who a note is about, how he knows them, and the span of their mail", () => {
    expect(parseMailNote(note("Ines Moreau <Ines@Example.test> — the framer in Lyon. Based on 4 emails, 2025-02 to 2026-03.", ["Frames the large prints."]))).toEqual({
      name: "Ines Moreau", emails: ["ines@example.test"], relation: "the framer in Lyon", about: ["Frames the large prints."], count: 4, first: "2025-02", last: "2026-03",
    });
    expect(parseMailNote(note("Ines Moreau <ines@example.test>. Based on 1 email, 2026-01 to 2026-01."))).toEqual({
      name: "Ines Moreau", emails: ["ines@example.test"], about: [], count: 1, first: "2026-01", last: "2026-01",
    });
  });
  it("tells a note that is not one person apart from a person", () => {
    expect(parseMailNote(note("Ines Moreau <ines@example.test>.", [], "capture"))).toBe("not-mail");
    expect(parseMailNote(note("nobody in particular"))).toBe("no-person");
    expect(parseMailNote(note("ines@example.test <ines@example.test>. Based on 2 emails, 2026-01 to 2026-02."))).toBe("no-name");
  });
  it("joins notes under one full name and keeps a first name alone apart per address", () => {
    const dir = temp("flyd-mail-raw-");
    const put = (file: string, text: string): void => writeFileSync(join(dir, file), text);
    put("2026-12-24-15-00-01-mail.md", note("Ines Moreau <ines@example.test> — the framer. Based on 4 emails, 2025-02 to 2026-03.", ["Frames prints."]));
    put("2026-12-24-15-00-02-mail.md", note("Ines Moreau <studio@example.test>. Based on 2 emails, 2024-05 to 2025-01.", ["Runs a studio."]));
    put("2026-12-24-15-00-03-mail.md", note("Sam <sam@example.test>. Based on 1 email, 2026-01 to 2026-01."));
    put("2026-12-24-15-00-04-mail.md", note("Sam <sam@other.example.test>. Based on 1 email, 2026-02 to 2026-02."));
    put("2026-12-24-15-00-05-mail.md", note("no person line here"));
    put("2026-12-24-15-00-06-capture.md", note("Not Mail <x@example.test>.", [], "capture"));
    put("2026-12-24-15-00-07-mail.md", note("x@example.test <x@example.test>."));
    const read = readMailPeople(dir);
    expect(read.notes).toBe(6);
    expect(read.skipped).toEqual({ noPerson: 1, noName: 1 });
    const ines = read.people.find((person) => person.name === "Ines Moreau")!;
    expect(ines).toEqual({ name: "Ines Moreau", emails: ["ines@example.test", "studio@example.test"], relation: "the framer", about: ["Frames prints.", "Runs a studio."], count: 6, first: "2024-05", last: "2026-03" });
    expect(read.people.filter((person) => person.name === "Sam")).toHaveLength(2);
  });
});

describe("people from email on the People page", () => {
  it("adds everyone the import names, marked from email and unconfirmed, below the people he knows", () => {
    const view = derivePeople(base({ unconfirmedEmail: true }));
    expect(view.people.map((person) => person.name)).toEqual(["Chris Jones", "Tomas Vale", "Chris Brown", "Ines Moreau"]);
    const ines = view.people.find((person) => person.name === "Ines Moreau")!;
    expect(ines.from).toEqual(["your email"]);
    expect(ines.relation).toBe("the framer in Lyon");
    expect(ines.email).toEqual({ addresses: ["ines@example.test"], about: ["Frames the large prints."], count: 4, first: "2025-02", last: "2026-03", confirmed: false });
    expect(view.inventory.mail).toEqual({ notes: 3, people: 3, shown: 3, merged: 1, noPerson: 0, noName: 0, notAName: 0, sharedFirstName: 0, hidden: 0 });
  });
  it("joins the person of the same full name, keeping his own words on how he knows them", () => {
    const tomas = derivePeople(base({ unconfirmedEmail: true })).people.find((person) => person.name === "Tomas Vale")!;
    expect(tomas.from).toEqual(["a saved note", "your email"]);
    expect(tomas.relation).toBe("studio's fabrication partner");
    expect(tomas.email?.addresses).toEqual(["tomas@example.test"]);
  });
  it("never joins on a first name, and an unkept email person takes no first name from anyone", () => {
    const without = derivePeople(base({ mail: mail([]) }));
    const withMail = derivePeople(base({ unconfirmedEmail: true, memory: [...base().memory!, entry("a3", "People", "Wayan — the driver.")],
      mail: mail([...base().mail!.people, { name: "Wayan", emails: ["wayan@example.test"], about: [], count: 2 }]) }));
    // "Chris asked…" waits on Chris Jones alone: Chris Brown, known only from email, is not offered for it.
    expect(without.unresolved).toEqual([expect.objectContaining({ name: "Chris", candidates: [expect.objectContaining({ name: "Chris Jones" })] })]);
    expect(withMail.unresolved).toEqual(without.unresolved);
    expect(withMail.people.filter((person) => person.name === "Wayan")).toEqual([expect.objectContaining({ from: ["a saved note"] })]);
    expect(withMail.inventory.mail?.sharedFirstName).toBe(1);
  });
  it("reaches no prompt and no other reader until he keeps them", () => {
    const deps = base();
    expect(derivePeople(deps).people.map((person) => person.name)).toEqual(["Chris Jones", "Tomas Vale"]);
    expect(derivePeople(deps).people.every((person) => !person.email)).toBe(true);
    expect(peoplePromptBlock("What did Ines Moreau say about the frames?", deps)).toBe("");
  });
  it("keeps one when he confirms them, and then Flyd knows them", () => {
    const deps = base();
    const ines = derivePeople({ ...deps, unconfirmedEmail: true }).people.find((person) => person.name === "Ines Moreau")!;
    expect(correctPerson({ action: "confirm", id: ines.id }, deps)).toEqual({ ok: true });
    const registry = readPeopleRegistry(deps.registryPath);
    expect(registry).toEqual([expect.objectContaining({ id: ines.id, name: "Ines Moreau", confirmed: true, email: true })]);
    const kept = derivePeople({ ...deps, registry });
    expect(kept.people.find((person) => person.name === "Ines Moreau")?.email?.confirmed).toBe(true);
    expect(peoplePromptBlock("What did Ines Moreau say about the frames?", { ...deps, registry })).toContain("### Ines Moreau");
    // Kept, they sort with the people he knows.
    expect(derivePeople({ ...deps, registry, unconfirmedEmail: true }).people.map((person) => person.name)).toEqual(["Chris Jones", "Tomas Vale", "Ines Moreau", "Chris Brown"]);
  });
  it("removes one when he says so, without touching anyone else's first name", () => {
    const deps = base();
    const before = derivePeople({ ...deps, unconfirmedEmail: true });
    const chris = before.people.find((person) => person.name === "Chris Brown")!;
    expect(correctPerson({ action: "hide", id: chris.id }, deps)).toEqual({ ok: true });
    const registry = readPeopleRegistry(deps.registryPath);
    const after = derivePeople({ ...deps, registry, unconfirmedEmail: true });
    expect(after.people.map((person) => person.name)).toEqual(["Chris Jones", "Tomas Vale", "Ines Moreau"]);
    expect(after.hidden).toEqual([{ id: chris.id, name: "Chris Brown" }]);
    expect(after.unresolved).toEqual(before.unresolved);
    expect(after.inventory.mail?.hidden).toBe(1);
  });
  it("has nothing to keep for someone not found in email", () => {
    const deps = base({ mail: mail([]) });
    const tomas = derivePeople(deps).people.find((person) => person.name === "Tomas Vale")!;
    expect(correctPerson({ action: "confirm", id: tomas.id }, deps)).toEqual({ ok: false, error: "Only someone found in your email needs keeping." });
  });
  it("gives the phone the same people, with no addresses", () => {
    const phone = projectPeople(derivePeople(base({ unconfirmedEmail: true })));
    expect(phone.people.find((person) => person.name === "Ines Moreau")).toEqual({
      id: expect.any(String), name: "Ines Moreau", relation: "the framer in Lyon", notes: [], open: [], projects: [], from: ["your email"],
      email: { about: ["Frames the large prints."], count: 4, first: "2025-02", last: "2026-03", confirmed: false },
    });
    expect(JSON.stringify(phone)).not.toContain("@example.test");
  });
});

describe("the default reader", () => {
  it("reads the import notes from the Flyd home only for the People page", () => {
    const raw = join(process.env.FLYD_DIR!, "raw");
    mkdirSync(raw, { recursive: true });
    writeFileSync(join(raw, "2026-12-24-15-00-09-mail.md"), note("Olu Bassey <olu@example.test>. Based on 3 emails, 2026-01 to 2026-06."));
    try {
      const deps = { ...base(), mail: undefined };
      expect(derivePeople(deps).people.map((person) => person.name)).not.toContain("Olu Bassey");
      expect(derivePeople({ ...deps, unconfirmedEmail: true }).people.map((person) => person.name)).toContain("Olu Bassey");
    } finally { rmSync(join(raw, "2026-12-24-15-00-09-mail.md")); }
  });
});

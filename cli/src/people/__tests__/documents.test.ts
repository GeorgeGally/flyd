import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { personDocumentsBlock, searchPersonDocuments } from "../documents.js";

const root = mkdtempSync(join(tmpdir(), "flyd-docs-"));
const quote = '"Pat built the whole thing in a week and it worked first time."';
const letter = `To Whom It May Concern:\n\n${quote}\n\nSincerely yours,\n\nJordan Example\nHead of Testing`;

beforeAll(() => {
  process.env.FLYD_DOCUMENTS_DIR = root;
  writeFileSync(join(root, "letter.txt"), letter);
  writeFileSync(join(root, "letter copy.txt"), letter);
  writeFileSync(join(root, "cv.md"), `Someone else said this.\n\n*"A rare mix."*\n— Jordan Example, Head of Testing\n`);
  writeFileSync(join(root, "other.md"), "Jordan from accounts, no relation.\n");
});
afterAll(() => {
  delete process.env.FLYD_DOCUMENTS_DIR;
  rmSync(root, { recursive: true, force: true });
});

describe("what George's documents say about a person", () => {
  it("puts the letter they signed first, once, then the line quoted from them, with sources", async () => {
    const found = await searchPersonDocuments({ name: "Jordan Example", aliases: [] });
    expect(found.complete).toBe(true);
    expect(found.documents.map((document) => [document.kind, document.source])).toEqual([["signed", "letter.txt"], ["mention", "cv.md"]]);
    expect(found.documents[0]!.excerpt).toContain(quote);
    expect(found.documents[1]!.excerpt).toBe('*"A rare mix."*\n— Jordan Example, Head of Testing');
  });

  it("quotes a line-wrapped testimonial whole, also from a folder kept in git", async () => {
    const lines = ["\u201cThey rebuilt our pipeline in a fortnight,", "and nothing has broken since,", "which we did not expect.\u201d"];
    writeFileSync(join(root, "wrapped.txt"), `Earlier text.\n\n${lines.join("\n")}\n\u2014 Robin\nSample\n`);
    writeFileSync(join(root, "said.txt"), `"Calm under pressure,\nalways," said Robin\nSample.\n`);
    mkdirSync(join(root, "clone", ".git"), { recursive: true });
    writeFileSync(join(root, "clone", "README.md"), "Written by Robin Sample.\n");
    mkdirSync(join(root, "clone", "node_modules"));
    writeFileSync(join(root, "clone", "node_modules", "README.md"), "Packaged by Robin Sample.\n");
    const found = await searchPersonDocuments({ name: "Robin Sample", aliases: [] });
    expect(found.documents.map((document) => [document.source, document.excerpt]).sort()).toEqual([
      ["clone/README.md", "Written by Robin Sample."],
      ["said.txt", '"Calm under pressure,\nalways," said Robin\nSample.'],
      ["wrapped.txt", `${lines.join("\n")}\n\u2014 Robin\nSample`],
    ]);
  });

  it("keeps the name and their own letter in a long file's excerpt", async () => {
    const filler = "Built several things for several clients.\n".repeat(150);
    writeFileSync(join(root, "long.txt"), `${filler}Casey Specimen praised the delivery.\n`);
    writeFileSync(join(root, "pack.txt"), `${filler}\nDear all,\n\nHire them.\n\nSincerely,\n\nCasey Specimen\n`);
    const [signed, mention] = (await searchPersonDocuments({ name: "Casey Specimen", aliases: [] })).documents;
    expect(signed!.excerpt).toBe("Dear all,\n\nHire them.\n\nSincerely,\n\nCasey Specimen");
    expect(mention!.excerpt).toContain("Casey Specimen praised the delivery.");
  });

  it("calls a letter theirs only when their name signs it, even after someone else's", async () => {
    writeFileSync(join(root, "thread.txt"), "Dear Alex,\n\nMy own words.\n\nRegards,\nGeorge\n\nOn Tue, Taylor Fixture wrote:\n\nRegards,\n\nTaylor Fixture wrote:\n");
    writeFileSync(join(root, "two.txt"), "Dear all,\n\nFirst letter.\n\nSincerely,\n\nAlex Other\n\nDear team,\n\nSecond letter.\n\nSincerely,\n\nTaylor Fixture, Director\n\nAppendix.\n");
    const found = (await searchPersonDocuments({ name: "Taylor Fixture", aliases: [] })).documents;
    expect(found.map((document) => [document.source, document.kind])).toEqual([["two.txt", "signed"], ["thread.txt", "mention"]]);
    expect(found[0]!.excerpt).toBe("Dear team,\n\nSecond letter.\n\nSincerely,\n\nTaylor Fixture, Director");
  });

  it("shows the words of a letter however it is closed and signed, and nobody else's", async () => {
    writeFileSync(join(root, "warm.txt"), "Dear George,\n\nSuperb work.\n\nWarm regards,\n\nDr Riley Mock PhD\n");
    writeFileSync(join(root, "mail.txt"), "Hi Riley,\n\nMy own words.\n\nCheers,\nGeorge\n\nHi George,\n\nLoved it.\n\nBest,\nRiley Mock.\n");
    writeFileSync(join(root, "odd.txt"), "Dear George,\n\nA joy to work with.\n\nWith admiration,\n\nRiley Mock\nDirector\n");
    const found = (await searchPersonDocuments({ name: "Riley Mock", aliases: [] })).documents;
    expect(Object.fromEntries(found.map((document) => [document.source, [document.kind, document.excerpt]]))).toEqual({
      "warm.txt": ["signed", "Dear George,\n\nSuperb work.\n\nWarm regards,\n\nDr Riley Mock PhD"],
      "mail.txt": ["signed", "Hi George,\n\nLoved it.\n\nBest,\nRiley Mock."],
      "odd.txt": ["mention", "Dear George,\n\nA joy to work with.\n\nWith admiration,\n\nRiley Mock\nDirector"],
    });
  });

  it("attributes nothing above a name unless a greeting opens a letter nobody else signed", async () => {
    writeFileSync(join(root, "page.txt"), `Alex Other\n\n"Alex's praise."\n\nSam Dummy, Head of Testing\n`);
    writeFileSync(join(root, "deck.txt"), "My own slides.\n\nThank you\nSam Dummy, for the introduction\n");
    writeFileSync(join(root, "note.txt"), "Dear Alex,\n\nPrivate words.\n\nRegards,\nGeorge\n\nSam Dummy, Director\n");
    const found = (await searchPersonDocuments({ name: "Sam Dummy", aliases: [] })).documents;
    expect(found.map((document) => [document.source, document.kind, document.excerpt]).sort()).toEqual([
      ["deck.txt", "mention", "Thank you\nSam Dummy, for the introduction"],
      ["note.txt", "mention", "Sam Dummy, Director"],
      ["page.txt", "mention", "Sam Dummy, Head of Testing"],
    ]);
  });

  it("keeps a formal letter whole when it thanks the reader before closing", async () => {
    const body = "To Whom It May Concern:\n\nGreat work.\n\nThank you.\n\nThanks!\nI would hire them again.\n\nSincerely yours,\n\nAvery Stub\navery@example.com\n+1 555 0100";
    writeFileSync(join(root, "formal.txt"), `${body}\n`);
    const [found] = (await searchPersonDocuments({ name: "Avery Stub", aliases: [] })).documents;
    expect([found!.kind, found!.excerpt]).toEqual(["signed", body]);
  });

  it("does not mistake a list bullet for a signed quote", async () => {
    writeFileSync(join(root, "bullets.md"), `Skills\n\n- Worked with Morgan Placeholder on the\n  launch.\n\n"Never missed a date."\n- Morgan Placeholder\n`);
    const [found] = (await searchPersonDocuments({ name: "Morgan Placeholder", aliases: [] })).documents;
    expect(found!.excerpt).toBe('"Never missed a date."\n- Morgan Placeholder');
  });

  it("never searches on a first name alone", async () => {
    expect((await searchPersonDocuments({ name: "Jordan", aliases: [] })).documents).toEqual([]);
  });

  it("hands a chat question about them the real wording and the file", async () => {
    const memory = [{ id: "m1", section: "People", text: "Jordan Example, Head of Testing, wrote George a reference.", date: "2026-01-01" }];
    const deps = { memory: memory as never, sources: {}, profile: null, projects: [], objectives: [], registry: [] };
    const block = await personDocumentsBlock("What was the testimonial from Jordan Example?", deps);
    expect(block.quotes).toBe(true);
    expect(block.text).toContain(quote);
    expect(block.text).toContain('source="~/Documents/letter.txt"');
    expect((await personDocumentsBlock("Lunch with Jordan Example went well.", deps)).text).toBe("");
    expect((await personDocumentsBlock("Can you send Jordan Example the invoice?", deps)).text).toBe("");
    for (const work of ["Remind me to follow up with Jordan Example tomorrow", "Can you prepare an invoice for Jordan Example?", "Let me know a good time for lunch with Jordan Example"]) {
      expect((await personDocumentsBlock(work, deps)).text).toBe("");
    }
    for (const ask of ["What should I keep in mind about Jordan Example?", "Prep me for my meeting with Jordan Example"]) {
      expect((await personDocumentsBlock(ask, deps)).text).toContain(quote);
    }
  });
});

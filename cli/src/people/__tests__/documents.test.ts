import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

  it("never searches on a first name alone", async () => {
    expect((await searchPersonDocuments({ name: "Jordan", aliases: [] })).documents).toEqual([]);
  });

  it("hands a chat question about them the real wording and the file", async () => {
    const memory = [{ id: "m1", section: "People", text: "Jordan Example, Head of Testing, wrote George a reference.", date: "2026-01-01" }];
    const deps = { memory: memory as never, sources: {}, profile: null, projects: [], objectives: [], registry: [] };
    const block = await personDocumentsBlock("What was the testimonial from Jordan Example?", deps);
    expect(block).toContain(quote);
    expect(block).toContain('source="~/Documents/letter.txt"');
    expect(await personDocumentsBlock("Lunch with Jordan Example went well.", deps)).toBe("");
  });
});

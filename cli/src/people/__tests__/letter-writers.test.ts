import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { knownPersonDocuments, letterSigner, refreshLetterWriters, searchPersonDocuments } from "../documents.js";
import { letterWriters } from "../document-index.js";
import { derivePeople } from "../people.js";
import { runPeopleCommand } from "../../commands/people.js";
import { peopleView, refreshPeopleSources } from "../../council/librarian.js";
import { entryId, memoryPaths, renderMemory, type MemoryEntry } from "../../council/memory-store.js";

const entry = (section: string, text: string): MemoryEntry => ({ id: entryId(text), section, text, tier: "aging", date: "2026-12-01" });

const letter = (signature: string, about = "George") => `To Whom It May Concern:\n\nI am glad to recommend ${about}.\n\nSincerely yours,\n${signature}\n`;
const nothing = { memory: [], sources: {}, profile: null, projects: [], objectives: [], registry: [] };
const person = { name: "Tomas Vale", aliases: [] };
let home: string;
let docs: string;
const put = (path: string, text: string) => {
  mkdirSync(dirname(join(docs, path)), { recursive: true });
  writeFileSync(join(docs, path), text);
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-writers-"));
  docs = join(home, "Documents");
  vi.stubEnv("FLYD_DOCUMENTS_DIR", docs);
  vi.stubEnv("FLYD_DIR", join(home, "flyd"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

describe("letter signers", () => {
  it("reads the full name under the closing, past stray marks and titles", () => {
    expect(letterSigner(letter("!\n\nDr. Nadia Okafor, Director"))).toBe("Nadia Okafor");
    expect(letterSigner(letter("Piet van Houten (Curator)"))).toBe("Piet van Houten");
    expect(letterSigner("Dear George,\n\nSee you.\n\nRegards,\t\r \nTomas\t\r Vale\t\r \n")).toBe("Tomas Vale");
  });

  it("reads the signer under a respectful closing", () => {
    for (const closing of ["Respectfully,", "Respectfully yours,", "Yours respectfully,", "Respectfully submitted,"]) {
      expect(letterSigner(`Dear Officer,\n\nI recommend George.\n\n${closing}\n\nOwen Brandt\n`)).toBe("Owen Brandt");
    }
  });

  it("drops letters and a full stop after the name, not a short surname", () => {
    for (const signed of ["Tomas Vale PhD", "Tomas Vale Ph.D.", "Tomas Vale OBE MBA", "Tomas Vale Jr.", "Tomas Vale."]) {
      expect(letterSigner(letter(signed))).toBe("Tomas Vale");
    }
    expect(letterSigner(letter("Lena Ma"))).toBe("Lena Ma");
    expect(letterSigner(letter("Mary Jane Ma"))).toBe("Mary Jane Ma");
    expect(letterSigner(letter("Mary Jane Ma PhD"))).toBe("Mary Jane Ma");
    for (const signed of ["Mary Jane Vale MA", "Mary Jane Vale MD", "Mary Jane Vale M.D."]) {
      expect(letterSigner(letter(signed))).toBe("Mary Jane Vale");
    }
  });

  it("takes a job title under the closing for nobody", () => {
    expect(letterSigner(letter("Creative Director"))).toBeNull();
    expect(letterSigner(letter("Senior Lecturer"))).toBeNull();
  });

  it("names nobody without a closing, a full name, or a mention of George", () => {
    expect(letterSigner("This verifies that George works here.\n\nTomas Vale\nDirector")).toBeNull();
    expect(letterSigner(letter("Tomas"))).toBeNull();
    expect(letterSigner(letter("The Hiring Team"))).toBeNull();
    expect(letterSigner(letter("George Example"))).toBeNull();
    expect(letterSigner(letter("Tomas Vale", "our supplier"))).toBeNull();
  });
});

describe("People from letters", () => {
  it("refreshes signed recommenders before the read-only People command lists them", async () => {
    put("o visa letters/recommendation.txt", letter("Tomas Vale"));
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await runPeopleCommand();
      expect(output.mock.calls.flat().join("\n")).toContain("Tomas Vale");
      const person = derivePeople(nothing).people.find((one) => one.name === "Tomas Vale")!;
      expect(await knownPersonDocuments(person)).toMatchObject({
        documents: [expect.objectContaining({ source: "o visa letters/recommendation.txt", kind: "signed" })],
      });
    } finally {
      output.mockRestore();
    }
  });

  it("adds the signers of letter files only, and keeps no letter text", async () => {
    put("visa letters/one.txt", letter("Tomas Vale"));
    put("notes/two.txt", letter("Nadia Okafor"));
    await refreshLetterWriters();
    const view = derivePeople(nothing);
    expect(view.people.map((one) => [one.name, one.letters])).toEqual([["Tomas Vale", ["visa letters/one.txt"]]]);
    expect(readFileSync(join(home, "flyd", "people-documents.json"), "utf8")).not.toContain("recommend");
  });

  it("keeps a hidden signer hidden", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    await refreshLetterWriters();
    const registry = [{ id: "p-1", name: "Tomas Vale", aliases: [], hidden: true, updated: "" }];
    expect(derivePeople({ ...nothing, registry }).people).toEqual([]);
  });

  it("stops offering a signer once the letter is edited or deleted", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    await refreshLetterWriters();
    put("letters/one.txt", "Nothing signed here any more.");
    expect(letterWriters()).toEqual([]);
    rmSync(join(docs, "letters/one.txt"));
    await refreshLetterWriters();
    expect(letterWriters()).toEqual([]);
  });
});

describe("a revisit", () => {
  it("does not call a signed letter the whole answer before they were ever looked up", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    await refreshLetterWriters();
    const known = await knownPersonDocuments(person);
    expect(known?.documents.map((one) => one.source)).toEqual(["letters/one.txt"]);
    expect(known?.complete).toBe(false);
  });

  it("has the last files at once, with today's words and nothing deleted", async () => {
    put("a.txt", "Lunch with Tomas Vale went well.");
    put("b.txt", "Tomas Vale sent the drawings.");
    expect(await knownPersonDocuments(person)).toBeNull();
    await searchPersonDocuments(person);
    put("a.txt", "Tomas Vale moved the lunch.");
    rmSync(join(docs, "b.txt"));
    const known = await knownPersonDocuments(person);
    expect(known?.documents.map((one) => one.excerpt)).toEqual(["Tomas Vale moved the lunch."]);
  });
});

describe("letters the first read missed", () => {
  it("reads a signer under a company's own signature block", () => {
    const text = "Dear Sir or Madam,\n\nI write in support of Mr. George Galanakis.\n\nVery truly yours,\n\nRichemont North America, Inc.\n\n_________________________\nLinda Layne\nDirector, Human Resources\n";
    expect(letterSigner(text)).toBe("Linda Layne");
  });

  it("reads a signer past a mark the scanner left before the name", () => {
    expect(letterSigner("Dear Officer,\n\nI recommend George.\n\nYours Faithfully\n\n‘Donna McCallum\nManaging Director\n")).toBe("Donna McCallum");
  });
});

describe("a repeat visit", () => {
  it("checks the letters again without opening an unchanged one", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    const first = await refreshLetterWriters();
    const second = await refreshLetterWriters();
    expect(first.read).toBe(1);
    expect(second).toMatchObject({ scanned: 1, read: 0 });
    expect(letterWriters().map((writer) => writer.name)).toEqual(["Tomas Vale"]);
  });

  it("re-reads only the letter that changed, and the new signer replaces the old", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    put("letters/two.txt", letter("Piet van Houten"));
    await refreshLetterWriters();
    put("letters/one.txt", letter("Nadia Okafor"));
    const read = await refreshLetterWriters();
    expect(read.read).toBe(1);
    expect(letterWriters().map((writer) => writer.name)).toEqual(["Nadia Okafor", "Piet van Houten"]);
  });

  it("finds a letter added to a folder it already knows", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    await refreshLetterWriters();
    put("letters/three.txt", letter("Owen Brandt"));
    await refreshLetterWriters();
    expect(letterWriters().map((writer) => writer.name)).toContain("Owen Brandt");
  });

  it("serves the same summary on a second and third visit without building it again", () => {
    const said: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line: unknown) => { said.push(String(line)); });
    try {
      peopleView();
      said.length = 0;
      peopleView();
      peopleView();
      expect(said.filter((line) => line.includes("summary served from the last read"))).toHaveLength(2);
      expect(said.some((line) => line.includes("rebuilt"))).toBe(false);
    } finally { log.mockRestore(); }
  });
});

describe("a read that failed", () => {
  it("is attempted once across visits and again only after the file changes", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    put("letters/broken.pdf", "not a real word file");
    expect((await refreshLetterWriters()).read).toBe(2);
    expect((await refreshLetterWriters()).read).toBe(0);
    put("letters/broken.pdf", "still not a real word file, now longer");
    expect((await refreshLetterWriters()).read).toBe(1);
    expect(letterWriters().map((writer) => writer.name)).toEqual(["Tomas Vale"]);
  });

  it("keeps a known writer while their changed letter cannot be read, then updates it once it can", async () => {
    put("letters/two.txt", letter("Piet van Houten"));
    put("letters/one.txt", letter("Tomas Vale"));
    await refreshLetterWriters();
    put("letters/one.txt", "");
    const unreadable = await refreshLetterWriters();
    expect(unreadable.read).toBe(1);
    expect(letterWriters().map((writer) => writer.name)).toEqual(["Tomas Vale", "Piet van Houten"]);
    put("letters/one.txt", letter("Nadia Okafor"));
    await refreshLetterWriters();
    expect(letterWriters().map((writer) => writer.name)).toEqual(["Nadia Okafor", "Piet van Houten"]);
  });

  it("finds a top-level letter's writer without losing the letters in folders", async () => {
    put("letter-top.txt", letter("Owen Brandt"));
    put("letters/one.txt", letter("Tomas Vale"));
    await refreshLetterWriters();
    const again = await refreshLetterWriters();
    expect(again).toMatchObject({ scanned: 2, read: 0 });
    expect(letterWriters().map((writer) => writer.name)).toEqual(["Owen Brandt", "Tomas Vale"]);
  });
});

describe("the summary and the Librarian", () => {
  const spoken = (run: () => void): string[] => {
    const said: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line: unknown) => { said.push(String(line)); });
    try { run(); } finally { log.mockRestore(); }
    return said;
  };

  it("rebuilds the summary once a store file changes, then serves it again", () => {
    const paths = memoryPaths();
    mkdirSync(dirname(paths.memory), { recursive: true });
    writeFileSync(paths.memory, renderMemory([entry("People", "Tomas Vale is the studio's fabrication partner.")]));
    expect(peopleView().people.map((one) => one.name)).toEqual(["Tomas Vale"]);
    writeFileSync(paths.memory, renderMemory([entry("People", "Tomas Vale is the studio's fabrication partner."), entry("People", "Nadia Okafor runs the gallery.")]));
    let names: string[] = [];
    const said = spoken(() => { names = peopleView().people.map((one) => one.name).sort(); });
    expect(names).toEqual(["Nadia Okafor", "Tomas Vale"]);
    expect(said.some((line) => line.includes("summary rebuilt"))).toBe(true);
    expect(spoken(() => { peopleView(); }).some((line) => line.includes("served from the last read"))).toBe(true);
  });

  it("re-reads only the changed letter when the Librarian refreshes the sources", async () => {
    put("letters/one.txt", letter("Tomas Vale"));
    await refreshPeopleSources();
    const quiet = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect((await refreshPeopleSources()).read).toBe(0);
      put("letters/two.txt", letter("Owen Brandt"));
      expect((await refreshPeopleSources()).read).toBe(1);
    } finally { quiet.mockRestore(); }
    expect(letterWriters().map((writer) => writer.name)).toEqual(["Tomas Vale", "Owen Brandt"]);
  });
});

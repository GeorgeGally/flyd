import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { knownPersonDocuments, letterSigner, refreshLetterWriters, searchPersonDocuments } from "../documents.js";
import { letterWriters } from "../document-index.js";
import { derivePeople } from "../people.js";
import { runPeopleCommand } from "../../commands/people.js";
import { peopleView } from "../../council/librarian.js";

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

describe("the Librarian owns the People sources", () => {
  it("is the only place that reads the letters index or serves People", () => {
    const source = (file: string): string => readFileSync(join(new URL("../../", import.meta.url).pathname, file), "utf8");
    for (const file of ["conversation-view/server.ts", "commands/people.ts"]) {
      const text = source(file);
      expect(text).not.toContain("people/documents.js");
      expect(text).not.toContain("people/document-index.js");
      expect(text).not.toContain("refreshLetterWriters");
    }
    expect(source("council/librarian.ts")).toContain("refreshLetterWriters");
  });
});

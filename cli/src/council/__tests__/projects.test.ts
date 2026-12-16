import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runLibrarian } from "../librarian.js";
import { applyProjectOps, projectNamed, projectsNamed, projectsPromptBlock, readProjects } from "../projects.js";

let dir: string;
let path: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-projects-")); path = join(dir, "projects.json"); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const now = new Date("2026-09-29T09:00:00");
const knownRepos = ["/Users/g/Documents/cleanx"];

describe("projects", () => {
  it("keeps a project whether or not it has code, and only links repos Flyd knows", () => {
    const receipt = applyProjectOps([
      { op: "upsert", name: "CleanX", what: "Chrome extension that tidies X follows", kind: "product", status: "launching", now: "Polish is done but unmerged; store submission pending", next: "Paid canary run", due: "2026-10-04", repos: ["/Users/g/Documents/cleanx", "/nowhere"] },
      { op: "upsert", name: "GNM invoice", what: "Money GNM owes for delivered work", kind: "client", status: "waiting", now: "Sponsor Erwin left; nobody owns the budget", people: ["Erwin"] },
    ], { knownRepos, now, path });
    expect(receipt).toEqual({ upserted: 2, archived: 0, rejected: ["CleanX: unknown repo /nowhere"] });
    const [cleanx, gnm] = readProjects(path);
    expect(cleanx).toMatchObject({ id: "cleanx", repos: ["/Users/g/Documents/cleanx"], due: "2026-10-04", updated: "2026-09-29" });
    expect(gnm).toMatchObject({ id: "gnm-invoice", repos: [], kind: "client", status: "waiting" });
  });

  it("updates in place, keeps what an update leaves out, and archives as done", () => {
    applyProjectOps([{ op: "upsert", name: "CleanX", what: "Chrome extension", status: "launching", now: "Unmerged", repos: knownRepos }], { knownRepos, now, path });
    applyProjectOps([{ op: "upsert", id: "cleanx", name: "CleanX", now: "Live on the Chrome store" }], { knownRepos, now, path });
    expect(readProjects(path)[0]).toMatchObject({ what: "Chrome extension", now: "Live on the Chrome store", repos: knownRepos });
    applyProjectOps([{ op: "archive", id: "cleanx", reason: "Launched 2 October" }], { knownRepos, now, path });
    expect(readProjects(path)[0]).toMatchObject({ status: "done", now: "Launched 2 October" });
    expect(projectsPromptBlock(path)).toBe("");
  });

  it("tells chat what it knows about each project, and to look in its files when that is not enough", () => {
    applyProjectOps([{ op: "upsert", name: "DIR", what: "AI radio station", kind: "creative", now: "24 mixes done, nothing released" }], { knownRepos, now, path });
    const block = projectsPromptBlock(path, undefined, { message: "how is DIR going?" });
    expect(block).toContain("- [dir] DIR (creative, active; no code) — AI radio station Now: 24 mixes done, nothing released");
    expect(block).toContain("When this doesn't answer him, look in the project's files or git history");
  });

  describe("in the chat prompt", () => {
    const seed = () => applyProjectOps([
      { op: "upsert", name: "Northwind (kite shop)", what: "Online kite shop", kind: "client", status: "launching", now: "Checkout is being tested", next: "Photograph the kites", due: "2026-10-04", facts: ["Invoice 41 is unpaid"], repos: knownRepos },
      { op: "upsert", name: "Juniper", what: "Garden planner", now: "Sketching beds", facts: ["Seed list has 12 rows"] },
      { op: "upsert", name: "Halcyon client work", what: "Reports site", now: "Second round", facts: ["Contact is Priya"] },
    ], { knownRepos, now, path });
    const details = /Invoice 41|12 rows|Priya|Checkout is being tested|Sketching beds|Second round|Photograph/;

    it("lists every live project in one line with its status and due date, and no details he did not ask for", () => {
      seed();
      const block = projectsPromptBlock(path, undefined, { message: "where should I eat tonight?" });
      expect(block).toContain("- [northwind-kite-shop] Northwind (kite shop) (client, launching, due 2026-10-04) — Online kite shop\n");
      expect(block).toContain("- [juniper] Juniper (product, active) — Garden planner\n");
      expect(block).not.toMatch(details);
    });

    it("gives the full facts of every project he names, and only those", () => {
      seed();
      const block = projectsPromptBlock(path, undefined, { message: "compare northwind and Juniper" });
      expect(block).toContain("Invoice 41 is unpaid");
      expect(block).toContain("Seed list has 12 rows");
      expect(block).not.toContain("Priya");
      expect(block.match(/\[juniper\]/g)).toHaveLength(1);
    });

    it("keeps the facts for a follow-up that names nothing, from the last exchange only", () => {
      seed();
      const history = [
        { role: "user" as const, content: "what's up with juniper" }, { role: "assistant" as const, content: "Beds are sketched." },
        { role: "user" as const, content: "who pays late?" }, { role: "assistant" as const, content: "Northwind does." },
        { role: "assistant" as const, content: "Finished earlier: Halcyon client work" },
      ];
      const block = projectsPromptBlock(path, undefined, { message: "how much?", history });
      expect(block).toContain("Invoice 41 is unpaid");
      expect(block).not.toMatch(/12 rows|Priya/);
      // Some callers pass the current message as the newest turn: it is not the last exchange.
      expect(projectsPromptBlock(path, undefined, { message: "how much?", history: [...history.slice(0, 4), { role: "user", content: "how much?" }] })).toContain("Invoice 41 is unpaid");
    });

    it("knows a longer name by its distinctive first word, or by its code folder", () => {
      seed();
      expect(projectsPromptBlock(path, undefined, { message: "how is halcyon going" })).toContain("Contact is Priya");
      expect(projectsPromptBlock(path, undefined, { message: "open the cleanx folder" })).toContain("Invoice 41 is unpaid");
    });

    it("stays an index however much each of 60 live projects carries", () => {
      const names = Array.from({ length: 60 }, (_, i) => `Invented project ${i}`);
      applyProjectOps(names.map((name) => ({ op: "upsert" as const, name, what: "w".repeat(70), now: "n".repeat(200), due: "2026-10-04", facts: Array.from({ length: 8 }, (_, i) => `${i}`.repeat(150)) })), { knownRepos, now, path });
      const block = projectsPromptBlock(path, undefined, { message: "hello" });
      expect(block.length).toBeLessThan(names.length * 160);
      for (const name of names) expect(block).toContain(name);
    });

    it("returns every project a message names, while a badge still needs exactly one", () => {
      seed();
      const all = readProjects(path);
      expect(projectsNamed("Juniper or Northwind?", all).map((project) => project.id)).toEqual(["northwind-kite-shop", "juniper"]);
      expect(projectsNamed("junipers everywhere", all)).toEqual([]);
      expect(projectNamed("Juniper or Northwind?", all)).toBeNull();
    });

    it("names the live project when an archived copy shares its name", () => {
      applyProjectOps([{ op: "upsert", name: "Northwind (kite shop)", what: "Online kite shop" }, { op: "upsert", name: "Northwind", what: "Kites" }, { op: "archive", id: "northwind", reason: "Merged" }], { knownRepos, now, path });
      expect(projectNamed("how is northwind?", readProjects(path))).toBe("Northwind (kite shop)");
    });
  });

  it("is built by the Librarian on its first pass, even with nothing new, and not retried the same day", async () => {
    const complete = vi.fn(async (_prompt: string) => JSON.stringify({
      memory_ops: [], profile_ops: [], observations: [],
      project_ops: [{ op: "upsert", name: "CleanX", what: "Chrome extension", kind: "product", status: "launching", now: "Unmerged polish", repos: knownRepos }],
    }));
    const deps = { complete, projectsPath: path, repos: async () => [{ name: "cleanx", root: knownRepos[0] }], rawDir: join(dir, "none"), now: () => now };
    const result = await runLibrarian(deps);
    expect(result.projects).toEqual({ upserted: 1, archived: 0, rejected: [] });
    expect(complete.mock.calls[0][0]).toContain("He has no project list yet: build it now");
    expect(complete.mock.calls[0][0]).toContain("cleanx: /Users/g/Documents/cleanx");
    expect(readProjects(path).map((project) => project.name)).toEqual(["CleanX"]);
    expect(await runLibrarian({ ...deps, now: () => new Date("2026-09-29T10:00:00") })).toMatchObject({ skipped: "nothing_new" });
  });
});

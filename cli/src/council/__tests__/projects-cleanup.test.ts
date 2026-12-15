import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Project } from "../projects.js";

const script = resolve(process.cwd(), "scripts/cleanup-projects.mjs");
let dir: string;
let path: string;
const project = (over: Partial<Project> & { id: string; name: string }): Project => ({
  what: "", kind: "product", status: "active", now: "", people: [], repos: [], updated: "2026-11-07", ...over,
});
const projects = (): Project[] => [
  project({ id: "flyd", name: "Flyd", what: "Capture-only, search-first memory system.", now: "Busy", repos: ["/w/flyd"], updated: "2026-12-15" }),
  project({ id: "i-m-building-the-kite-gallery", name: "I'm building the kite gallery" }),
  project({ id: "pick-a-kite", name: "Pick a kite", now: "Waiting for his pick" }),
  project({ id: "named-by-him", name: "Orchard", next: "Say what the next step is." }),
  project({ id: "northwind-kite-shop", name: "Northwind (kite shop)", what: "Online kite shop", facts: ["Newest fact", "Shared fact"], people: ["Ada"], repos: ["/w/northwind"], updated: "2026-11-24" }),
  project({ id: "northwind", name: "Northwind", what: "Kites", next: "Photograph the kites", facts: ["shared fact", "Older fact"], people: ["Ada", "Bo"], updated: "2026-11-18" }),
  project({ id: "ruler", name: "Juniper (garden)", what: "Garden planner", repos: ["/w/juniper"], updated: "2026-11-18" }),
  project({ id: "juniper", name: "Juniper (garden)", what: "Garden planner", repos: ["/w/juniper"], updated: "2026-11-23" }),
  // The same short name on two different codebases is two projects.
  project({ id: "atlas", name: "Atlas", what: "Map app", repos: ["/w/atlas"] }),
  project({ id: "atlas-book", name: "Atlas (book)", what: "A book", repos: ["/w/atlas-book"] }),
  project({ id: "old", name: "Old", status: "done", now: "Shipped" }),
];
const run = (...args: string[]) => spawnSync(process.execPath, [script, "--path", path, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir } });
const read = () => (JSON.parse(readFileSync(path, "utf8")) as { projects: Project[] }).projects;
const byId = (id: string) => read().find((item) => item.id === id)!;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-cleanup-"));
  path = join(dir, "projects.json");
  writeFileSync(path, `${JSON.stringify({ projects: projects() }, null, 2)}\n`);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the one-off projects cleanup", () => {
  it("changes nothing unless told to apply", () => {
    const before = readFileSync(path, "utf8");
    for (const args of [[], ["--dry-run"], ["--apply", "--dry-run"]]) {
      const result = run(...args);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Dry run");
      expect(result.stdout).toContain("i-m-building-the-kite-gallery");
    }
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(readdirSync(dir)).toEqual(["projects.json"]);
  });

  it("archives empty job names, merges duplicates and corrects Flyd's entry, keeping every entry and a backup", () => {
    const before = readFileSync(path, "utf8");
    const result = run("--apply");
    expect(result.status, result.stderr).toBe(0);
    expect(read().map((item) => item.id)).toEqual(projects().map((item) => item.id));
    expect(read().filter((item) => item.status !== "done").map((item) => item.id)).toEqual(["flyd", "named-by-him", "northwind-kite-shop", "juniper", "atlas", "atlas-book"]);
    // Archiving does not touch the date, so old junk is not drawn as work finished today.
    expect(byId("pick-a-kite")).toEqual({ ...projects()[2], status: "done" });
    expect(byId("northwind-kite-shop")).toMatchObject({
      what: "Online kite shop", next: "Photograph the kites", people: ["Ada", "Bo"], repos: ["/w/northwind"], facts: ["Newest fact", "Shared fact", "Older fact"],
    });
    expect(byId("northwind")).toMatchObject({ status: "done", now: "Merged into Northwind (kite shop) (northwind-kite-shop)", facts: ["shared fact", "Older fact"] });
    expect(byId("flyd").what).not.toMatch(/capture-only/i);
    expect(byId("flyd")).toMatchObject({ now: "Busy", repos: ["/w/flyd"] });
    const backups = readdirSync(dir).filter((name) => name.startsWith("projects.json.backup-"));
    expect(backups).toHaveLength(1);
    expect(readFileSync(join(dir, backups[0]!), "utf8")).toBe(before);
  });

  it("does nothing the second time", () => {
    run("--apply");
    const after = readFileSync(path, "utf8");
    const files = readdirSync(dir);
    const again = run("--apply");
    expect(again.stdout).toContain("Nothing to clean up");
    expect(readFileSync(path, "utf8")).toBe(after);
    expect(readdirSync(dir)).toEqual(files);
  });

  it("refuses a missing or unreadable list and an unknown option without writing", () => {
    expect(run("--aply").status).toBe(2);
    writeFileSync(path, "{ not json");
    expect(run("--apply").status).toBe(1);
    expect(readFileSync(path, "utf8")).toBe("{ not json");
    rmSync(path);
    expect(run("--apply").status).toBe(1);
    expect(existsSync(path)).toBe(false);
  });
});

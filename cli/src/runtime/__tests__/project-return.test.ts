import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catchUpBlock, projectPicture, projectReturn, readVisits, recordProjectVisit, RETURN_AFTER_MS, type ProjectPicture } from "../project-return.js";

// Everything here is invented.
const DAY = 86_400_000;
const now = new Date("2026-12-25T10:00:00Z");
const empty: ProjectPicture = { changes: [], changeCount: 0, unpulled: 0, uncommitted: 0, stuck: [], next: null };

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "flyd-return-")); vi.stubEnv("FLYD_DIR", home); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
}

function commitAt(repo: string, file: string, subject: string, at: Date): void {
  writeFileSync(join(repo, file), subject, "utf8");
  git(repo, "add", file);
  execFileSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", "commit", "-q", "-m", subject], {
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_DATE: at.toISOString(), GIT_COMMITTER_DATE: at.toISOString() },
  });
}

describe("back on a project", () => {
  it("says nothing while he has been on it lately, and records a visit only when told to", async () => {
    const path = join(home, "visits.json");
    const picture = vi.fn(async () => empty);
    expect(await projectReturn({ root: "/p/logan", label: "Logan" }, { now, path, picture, lastCommitAt: () => new Date(now.getTime() - DAY) })).toBeNull();
    expect(readVisits(path)).toEqual({});
    recordProjectVisit("/p/logan", { now, path });
    expect(readVisits(path)["/p/logan"]?.at).toBe(now.toISOString());
    recordProjectVisit("/p/other", { now, path, readOnly: true });
    expect(readVisits(path)["/p/other"]).toBeUndefined();
    const soon = new Date(now.getTime() + RETURN_AFTER_MS - 60_000);
    expect(await projectReturn({ root: "/p/logan", label: "Logan" }, { now: soon, path, picture })).toBeNull();
    expect(picture).not.toHaveBeenCalled();
  });

  it("catches him up once when he comes back after days away", async () => {
    const path = join(home, "visits.json");
    writeFileSync(path, JSON.stringify({ "/p/logan": { at: new Date(now.getTime() - 5 * DAY).toISOString() } }));
    const picture = vi.fn(async (): Promise<ProjectPicture> => ({ ...empty, changes: ["Add the booking page"], changeCount: 1, uncommitted: 2, stuck: ["Waiting on his answer: Which hero image?"], next: "Answer: Which hero image?" }));
    const block = await projectReturn({ root: "/p/logan", label: "Logan" }, { now, path, picture });
    expect(block).toContain("back on Logan after 5 days away");
    expect(block).toContain('"Add the booking page"');
    expect(block).toContain("2 files with edits not committed");
    expect(block).toContain("Next step on record: Answer: Which hero image?");
    expect(picture).toHaveBeenCalledWith("/p/logan", new Date(now.getTime() - 5 * DAY));
    expect(readVisits(path)["/p/logan"]?.at).toBe(new Date(now.getTime() - 5 * DAY).toISOString());
    recordProjectVisit("/p/logan", { now, path });
    expect(await projectReturn({ root: "/p/logan", label: "Logan" }, { now: new Date(now.getTime() + 60_000), path, picture })).toBeNull();
  });

  it("stands in the last commit for a project never named, and writes nothing when read-only", async () => {
    const path = join(home, "visits.json");
    const block = await projectReturn({ root: "/p/ootd", label: "OOTD" }, { now, path, readOnly: true, picture: async () => empty, lastCommitAt: () => new Date(now.getTime() - 9 * DAY) });
    expect(block).toContain("after 9 days away");
    expect(block).toContain("No commits on this copy since");
    expect(readVisits(path)).toEqual({});
    expect(await projectReturn({ root: "/p/none", label: "None" }, { now, path, lastCommitAt: () => null })).toBeNull();
  });

  it("leaves out what is empty and keeps internal detail out of its words", () => {
    const block = catchUpBlock("Logan", 4 * DAY, new Date(now.getTime() - 4 * DAY), { ...empty, changes: ["a", "b"], changeCount: 7, unpulled: 1 });
    expect(block).toContain("(7 in all)");
    expect(block).toContain("1 commit upstream not pulled");
    expect(block).not.toContain("Stuck:");
    expect(block).not.toContain("Next step on record");
    expect(block).toContain("no commit hashes");
  });

  it("reads the checkout's history since he left, its half-done edits, and the watch's red checks for it", async () => {
    const repo = join(home, "logan");
    mkdirSync(repo);
    git(repo, "init", "-q");
    commitAt(repo, "a.txt", "Start the site", new Date(now.getTime() - 10 * DAY));
    commitAt(repo, "b.txt", "Add the booking page", new Date(now.getTime() - 2 * DAY));
    writeFileSync(join(repo, "a.txt"), "edited", "utf8");
    mkdirSync(join(home, "watch"));
    writeFileSync(join(home, "watch", "loops.json"), JSON.stringify({ loops: [
      { id: "1", factKey: "ci:g/logan:7", sense: "code", subject: "logan CI", state: "told", fact: { title: "CI is failing on logan's main branch.", kind: "broke", data: { repo: "logan" } } },
      { id: "2", factKey: "ci:g/other:7", sense: "code", subject: "other CI", state: "told", fact: { title: "CI is failing on other's main branch.", kind: "broke", data: { repo: "other" } } },
      { id: "3", factKey: "ci:g/logan:8", sense: "code", subject: "logan CI", state: "closed", fact: { title: "Old.", kind: "broke", data: { repo: "logan" } } },
    ], touchpoints: {}, migrated: [] }));
    const picture = await projectPicture(repo, new Date(now.getTime() - 5 * DAY), now);
    expect(picture).toMatchObject({ changes: ["Add the booking page"], changeCount: 1, uncommitted: 1, unpulled: 0, stuck: ["CI is failing on logan's main branch."] });
  });
});

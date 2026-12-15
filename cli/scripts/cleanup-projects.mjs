#!/usr/bin/env node
/**
 * One-off cleanup of Flyd's project list. Safe to run again: a second run finds nothing to do.
 *
 * - archives live entries with nothing but a name (job names once registered as projects)
 * - merges live entries that are the same project under two ids into the most recently updated one
 * - corrects the description of Flyd's own entry
 *
 * Archiving marks an entry done; nothing is removed. Without --apply it only prints what it would do.
 * With --apply it first copies the list to projects.json.backup-<time> beside it.
 *
 * Usage: node cli/scripts/cleanup-projects.mjs [--apply] [--dry-run] [--path <projects.json>]
 * Environment: FLYD_PROJECTS_PATH, FLYD_DIR (default ~/.flyd).
 */
import { copyFileSync, constants, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const FLYD_IS = "George's personal intelligence: one assistant on his Mac and phone that knows his life and work, talks with him, and gets things done.";

const list = (value) => (Array.isArray(value) ? value : []);
const same = (text) => String(text).replace(/\s+/g, " ").trim().toLowerCase();
const shortName = (project) => same(project.name.split("(")[0]) || same(project.name);

/** Nothing says this is a project: a name, at most a status sentence, and no description, code, people, facts, next step or date. */
function isOnlyAName(project) {
  return !project.what?.trim() && !project.next && !project.due
    && !list(project.repos).length && !list(project.people).length && !list(project.facts).length;
}

/** The same full name, or one is the other's short name ("DIR" and "DIR (Dead Internet Radio)"), and not two different codebases. */
function isSameProject(a, b) {
  const named = same(a.name) === same(b.name) || same(a.name) === shortName(b) || same(b.name) === shortName(a);
  const repos = list(a.repos);
  const otherRepos = list(b.repos);
  return named && (!repos.length || !otherRepos.length || repos.some((root) => otherRepos.includes(root)));
}

function union(first, second) {
  const seen = new Set(list(first).map(same));
  return [...list(first), ...list(second).filter((item) => !seen.has(same(item)))];
}

/** Changes `projects` in place and returns one line per change. */
function cleanUp(projects) {
  const changes = [];
  const live = () => projects.filter((project) => project.status !== "done");

  for (const project of live().filter(isOnlyAName)) {
    // The date stays: a fresh one would draw old junk on the board as work finished today.
    project.status = "done";
    changes.push(`archive  ${project.id}`);
  }

  const newestFirst = live().sort((a, b) => String(b.updated ?? "").localeCompare(String(a.updated ?? "")));
  for (const kept of newestFirst) {
    if (kept.status === "done") continue;
    for (const other of newestFirst) {
      if (other === kept || other.status === "done" || !isSameProject(kept, other)) continue;
      for (const field of ["what", "now", "next", "due"]) if (!kept[field] && other[field]) kept[field] = other[field];
      for (const field of ["people", "repos", "facts"]) {
        const merged = union(kept[field], other[field]);
        if (merged.length) kept[field] = merged;
      }
      other.status = "done";
      other.now = `Merged into ${kept.name} (${kept.id})`;
      changes.push(`merge    ${other.id} -> ${kept.id}`);
    }
  }

  const flyd = projects.find((project) => project.id === "flyd");
  if (flyd && /capture-only/i.test(flyd.what ?? "")) {
    flyd.what = FLYD_IS;
    changes.push("correct  flyd (description)");
  }
  return changes;
}

function fail(message, code) {
  console.error(message);
  process.exit(code);
}

let path = process.env.FLYD_PROJECTS_PATH?.trim() || join(process.env.FLYD_DIR?.trim() || join(homedir(), ".flyd"), "projects.json");
let apply = false;
let dryRun = false;
const args = process.argv.slice(2);
while (args.length) {
  const arg = args.shift();
  if (arg === "--apply") apply = true;
  else if (arg === "--dry-run") dryRun = true;
  else if (arg === "--path" && args[0] && !args[0].startsWith("--")) path = args.shift();
  else fail(`Unknown or incomplete option: ${arg}`, 2);
}

let original;
let parsed;
try {
  original = readFileSync(path, "utf8");
  parsed = JSON.parse(original);
} catch (error) {
  fail(`Could not read ${path}: ${error.message}`, 1);
}
if (!Array.isArray(parsed?.projects)) fail(`${path} has no list of projects`, 1);

const liveCount = () => parsed.projects.filter((project) => project.status !== "done").length;
const before = liveCount();
const changes = cleanUp(parsed.projects);
if (!changes.length) {
  console.log("Nothing to clean up.");
} else {
  console.log(changes.join("\n"));
  console.log(`Live projects: ${before} -> ${liveCount()}`);
  if (!apply || dryRun) {
    console.log("Dry run: nothing was written. Add --apply to write it.");
  } else {
    const backup = `${path}.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    copyFileSync(path, backup, constants.COPYFILE_EXCL);
    // Flyd may be running and write the list itself: never put an older copy over its change.
    if (readFileSync(path, "utf8") !== original || readFileSync(backup, "utf8") !== original) fail(`${path} changed while this ran; nothing was written. Run it again.`, 1);
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(parsed, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, path);
    console.log(`Written. Backup: ${backup}`);
  }
}

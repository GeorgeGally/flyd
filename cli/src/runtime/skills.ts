import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FLYD_DIR } from "../lib/config.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";

// Skills: how to do one kind of job well (chase a payment, plan a launch,
// write a message he can send), loaded into a chat turn only when that turn
// is that kind of job. Flyd answered every kind of request from one general
// prompt; a skill brings the specific know-how without making every other
// turn carry it. Same SKILL.md format as George's Claude and OpenCode skills,
// so he can edit them and import his own.

export interface Skill {
  name: string;
  /** When it applies, in a line: this is what a turn is matched against. */
  description: string;
  body: string;
  path: string;
}

export const MAX_SKILL_CHARS = 6_000;
/** Skills matched per turn; more stays out of the matcher. */
export const MAX_MATCHED_SKILLS = 24;

export function skillsHome(): string {
  return process.env.FLYD_SKILLS_DIR?.trim() || join(FLYD_DIR, "skills");
}

/** Skills Flyd ships with, seeded into skillsHome once so George can edit or delete them. */
export function bundledSkillsDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "agent", "flyd-skills");
}

/** Where George's other assistants keep skills he can import. */
export function importSources(): string[] {
  return [join(homedir(), ".claude", "skills"), join(homedir(), ".config", "opencode", "skills")];
}

export function parseSkill(text: string, path: string, maxBodyChars = MAX_SKILL_CHARS): Skill | null {
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return null;
  const field = (key: string) => match[1].match(new RegExp(`^${key}:\\s*(.+)$`, "m"))?.[1].trim().replace(/^["']|["']$/g, "") ?? "";
  const name = field("name");
  const description = field("description");
  if (!name || !description) return null;
  return { name, description: description.slice(0, 400), body: match[2].trim().slice(0, maxBodyChars), path };
}

/** Copy bundled skills George hasn't seen yet; one he deleted stays deleted. */
export function seedSkills(home = skillsHome(), bundled = bundledSkillsDir()): string[] {
  if (!existsSync(bundled)) return [];
  const markerPath = join(home, ".seeded");
  const seeded = new Set(existsSync(markerPath) ? readFileSync(markerPath, "utf8").split("\n").filter(Boolean) : []);
  const added: string[] = [];
  for (const name of readdirSync(bundled)) {
    const source = join(bundled, name, "SKILL.md");
    if (seeded.has(name) || !existsSync(source)) continue;
    const target = join(home, name, "SKILL.md");
    if (!existsSync(target)) {
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
      added.push(name);
    }
    seeded.add(name);
  }
  mkdirSync(home, { recursive: true });
  writeFileSync(markerPath, `${[...seeded].sort().join("\n")}\n`);
  return added;
}

export interface EvaluatedSkillLineage {
  proposalId: string;
  sourceRefs: string[];
  blockHash: string;
}

export function filteredSkillLessonText(
  text: string, lineage: readonly EvaluatedSkillLineage[],
  validSource: (ref: string) => boolean,
): string {
  const byId = new Map(lineage.map(item => [item.proposalId, item]));
  return text.replace(/<!-- flyd-evaluated-lesson:([0-9a-f-]{36}) -->[\s\S]*?<!-- \/flyd-evaluated-lesson:\1 -->/gi,
    (block, id: string) => {
      const record = byId.get(id);
      if (!record || !record.sourceRefs.length ||
          createHash("sha256").update(block).digest("hex") !== record.blockHash ||
          !record.sourceRefs.every(validSource)) return "";
      // The exact accepted block is the only machine-controlled copy.
      return block;
    });
}

export function loadSkills(home = skillsHome()): Skill[] {
  if (!existsSync(home)) return [];
  const files = readdirSync(home, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map(entry => ({
      name: entry.name, file: join(home, entry.name, "SKILL.md"),
      lineage: join(home, entry.name, ".flyd-lessons.json"),
    }));
  let store: IntelligenceEventStore | null = null;
  try {
    return files.flatMap(({ file, lineage }) => {
      try {
        let content = readFileSync(file, "utf8");
        if (content.includes("<!-- flyd-evaluated-lesson:")) {
          let entries: EvaluatedSkillLineage[] = [];
          try {
            const parsed: unknown = JSON.parse(readFileSync(lineage, "utf8"));
            if (Array.isArray(parsed)) entries = parsed.filter(x =>
              x && typeof x === "object" && typeof x.proposalId === "string" &&
              Array.isArray(x.sourceRefs) && typeof x.blockHash === "string");
          } catch { /* no trusted lineage: strip all generated blocks */ }
          if (!store) { try { store = new IntelligenceEventStore(); } catch { /* fail closed */ } }
          const active = store as IntelligenceEventStore | null;
          content = filteredSkillLessonText(content, entries, ref => {
            if (!active) return false;
            const event = active.getByEventReference(ref);
            return !!event?.payload && !event.erased && !event.redacted &&
              !active.isRevoked(event.sourceId);
          });
        }
        const skill = parseSkill(content, file);
        return skill ? [skill] : [];
      } catch { return []; }
    }).sort((a,b)=>a.name.localeCompare(b.name)).slice(0, MAX_MATCHED_SKILLS);
  } finally { (store as IntelligenceEventStore | null)?.close(); }
}

/** Bring one of his Claude/OpenCode skills into Flyd; he chose it, so it's trusted like his own. */
export function importSkill(name: string, home = skillsHome(), sources = importSources()): Skill {
  for (const root of sources) {
    const source = join(root, name, "SKILL.md");
    if (!existsSync(source)) continue;
    const skill = parseSkill(readFileSync(source, "utf8"), source);
    if (!skill) throw new Error(`${source} has no name/description frontmatter`);
    const target = join(home, name, "SKILL.md");
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
    return { ...skill, path: target };
  }
  throw new Error(`No skill named ${name} in ${sources.join(" or ")}`);
}

export function skillPromptBlock(skill: Skill): string {
  return `## How to do this well (${skill.name})\n${skill.body}`;
}

/**
 * Rebuildable privacy sweep: physically strip generated lessons with missing
 * or revoked source lineage. Never touch the user's original SKILL.md body.
 * The hot reader already fails closed even before this maintenance runs.
 * Does not claim to erase remote model histories or backups.
 */
export function purgeRevokedSkillLessons(
  home = skillsHome(), providedStore?: IntelligenceEventStore,
): { removed: number; filesChanged: number } {
  const receipt = { removed: 0, filesChanged: 0 };
  if (!existsSync(home)) return receipt;
  const dirs = readdirSync(home, { withFileTypes: true }).filter(item => item.isDirectory());
  const ownsStore = !providedStore;
  let store: IntelligenceEventStore | null = providedStore ?? null;
  try {
    for (const dir of dirs) {
      const folder = join(home, dir.name);
      const path = join(folder, "SKILL.md");
      const lineagePath = join(folder, ".flyd-lessons.json");
      try {
        // The promoter owns this skill until its two-file transaction ends.
        // A crash leaves the lock for explicit recovery, not a competing
        // sweep that can restore a revoked lesson from an older backup.
        const promotionLock = path + ".flyd-promoting.lock";
        if (existsSync(promotionLock)) {
          let liveOwner = true;
          try {
            const owner = JSON.parse(readFileSync(join(promotionLock, "owner.json"), "utf8")) as { pid?: unknown };
            if (typeof owner.pid !== "number" || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) {
              liveOwner = Date.now() - statSync(promotionLock).mtimeMs < 15 * 60_000;
            } else {
              try { process.kill(owner.pid, 0); }
              catch (error) { liveOwner = (error as NodeJS.ErrnoException).code !== "ESRCH"; }
            }
          } catch {
            // The process may have died between mkdir and writing its owner.
            // Never delete a just-created lock; old ownerless locks are stale.
            liveOwner = Date.now() - statSync(promotionLock).mtimeMs < 15 * 60_000;
          }
          if (liveOwner) continue;
          rmSync(promotionLock, { recursive: true, force: true });
        }
        // Orphaned backups and candidate files contain generated private
        // instructions. They are never needed once no promotion owns a lock.
        for (const name of readdirSync(folder)) {
          if (!/^(?:SKILL\.md\.flyd-(?:backup|temp)-[0-9a-f-]{36}|\.flyd-lessons\.json\.flyd-temp-[0-9a-f-]{36})$/i.test(name)) continue;
          const leftover = join(folder, name);
          if (lstatSync(leftover).isFile() && !lstatSync(leftover).isSymbolicLink())
            rmSync(leftover, { force: true });
        }
        if (!existsSync(path) || !lstatSync(path).isFile() || lstatSync(path).isSymbolicLink()) continue;
        const original = readFileSync(path, "utf8");
        if (!original.includes("<!-- flyd-evaluated-lesson:")) continue;
        if (!store) { try { store = new IntelligenceEventStore(); } catch { /* fail closed */ } }
        let entries: EvaluatedSkillLineage[] = [];
        try {
          const parsed: unknown = JSON.parse(readFileSync(lineagePath, "utf8"));
          if (Array.isArray(parsed)) entries = parsed.filter((item): item is EvaluatedSkillLineage =>
            item && typeof item === "object" && typeof item.proposalId === "string"
              && Array.isArray(item.sourceRefs) && typeof item.blockHash === "string");
        } catch { /* untrusted generated block: eligible for removal */ }
        const valid = (ref: string): boolean => {
          if (!store) return false;
          const event = store.getByEventReference(ref);
          return !!event?.payload && !event.erased && !event.redacted
            && !store.isRevoked(event.sourceId);
        };
        const next = filteredSkillLessonText(original, entries, valid);
        if (next === original) continue;
        const oldCount = (original.match(/<!-- flyd-evaluated-lesson:/g) ?? []).length;
        const newCount = (next.match(/<!-- flyd-evaluated-lesson:/g) ?? []).length;
        const tmp = path + "." + process.pid + ".flyd-erase";
        writeFileSync(tmp, next, { mode: 0o600, flag: "w" });
        // Never overwrite a concurrent hand edit.
        if (readFileSync(path, "utf8") !== original) continue;
        renameSync(tmp, path);
        receipt.removed += oldCount - newCount;
        receipt.filesChanged++;
        const kept = entries.filter(entry => next.includes("<!-- flyd-evaluated-lesson:" + entry.proposalId + " -->"));
        const lineageTemp = lineagePath + "." + process.pid + ".flyd-erase";
        writeFileSync(lineageTemp, JSON.stringify(kept, null, 2) + "\n", { mode: 0o600, flag: "w" });
        renameSync(lineageTemp, lineagePath);
      } catch { /* fail closed on read; preserve unknown/user files */ }
    }
  } finally { if (ownsStore) store?.close(); }
  return receipt;
}

export function describeSkills(skills = loadSkills()): string {
  return skills.length ? skills.map((skill) => `- ${skill.name}: ${skill.description}`).join("\n") : "No skills yet.";
}

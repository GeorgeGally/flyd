import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { clearSharedRecalls } from "../../cognition/memory.js";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { ingestKnowledgeCorrection } from "../../cognition/curator/knowledge-repair.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { clearWorldModelReplayCache } from "../../intelligence/world/replay-cache.js";
import type { ReplayHome, ReplayWork } from "./types.js";

// Each case starts from an empty Flyd home. The home is the throwaway one
// vitest.setup.ts makes; anything else is refused, so a replay can never read,
// write or clear George's real ~/.flyd.

export const REPLAY_SESSION = "window:replay-0001";
/** The project Flyd was started in. Production passes one on every turn, and memory is narrowed to it. */
export const REPLAY_PROJECT = "replay";

/** The throwaway root every store in this process points into. */
export function replaySandbox(): string {
  const flydDir = process.env.FLYD_DIR ?? "";
  const root = dirname(flydDir);
  if (basename(flydDir) !== "flyd-home" || !basename(root).startsWith("flyd-test-home-") || dirname(root) !== tmpdir().replace(/\/$/, "")) {
    throw new Error("A replay only runs in the throwaway home vitest.setup.ts makes");
  }
  return root;
}

/** Kept between cases: the test model config, and the index folders a library may hold open. */
const KEPT = new Set(["models.json", "cache", "config"]);

export function emptyHome(): string {
  const root = replaySandbox();
  for (const name of readdirSync(root)) if (!KEPT.has(name)) rmSync(join(root, name), { recursive: true, force: true });
  clearSharedRecalls();
  clearWorldModelReplayCache();
  mkdirSync(process.env.FLYD_DIR!, { recursive: true });
  return root;
}

const daysBefore = (now: Date, days: number): string => new Date(now.getTime() - days * 86_400_000).toISOString();

function objectiveRecord(work: ReplayWork, now: Date): Record<string, unknown> {
  const at = daysBefore(now, work.daysAgo);
  const reportId = `${work.id}:final`;
  const base = {
    id: work.id, revision: 1, createdAt: at, updatedAt: at, general: true,
    origin: { surface: "chat", sessionId: `view:${REPLAY_SESSION}` },
    words: work.words, flydNotes: "", contextRefs: [],
  };
  if (work.state === "open") return { ...base, status: "intake", runs: [], reportIds: [] };
  const result = work.result ?? work.outcome;
  return {
    ...base, status: "done", runs: [], reportIds: [reportId],
    brief: { team: "knowledge", outcome: work.outcome, doneWhen: ["it is done"], decisions: { comesBack: [], settledByPolicy: [] } },
    finalOutcome: { state: work.state === "short" ? "short" : "verified", reportId, briefRevision: 0, at, evidenceRefs: [] },
    told: [{ id: `report:${reportId}`, kind: "done", line: result, text: result, at }],
    ...(work.state === "short" ? { parked: { at, reason: `Acceptance shortfall: ${result}`, failure: true } } : {}),
  };
}

export function seedHome(home: ReplayHome, now: Date): void {
  const today = now.toISOString().slice(0, 10);
  if (home.profile) writeFileSync(process.env.FLYD_USER_PROFILE!, home.profile);
  if (home.memory) {
    const dir = process.env.FLYD_MEMORY_DIR!;
    mkdirSync(dir, { recursive: true });
    const text = Object.entries(home.memory)
      .map(([section, lines]) => [`## ${section}`, ...lines.map((line) => `- ${line} <!--u:${today}-->`), ""].join("\n")).join("\n");
    writeFileSync(join(dir, "MEMORY.md"), `# Memory\n\n${text}`);
  }
  if (home.projects) {
    writeFileSync(process.env.FLYD_PROJECTS_PATH!, JSON.stringify({
      projects: home.projects.map((project) => ({
        id: project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name: project.name, what: project.what, now: project.now,
        kind: "product", status: "active", people: [], repos: [], updated: today,
        ...(project.facts ? { facts: project.facts } : {}), ...(project.due ? { due: project.due } : {}),
      })),
    }));
  }
  if (home.work?.length) {
    const dir = join(process.env.FLYD_COMMAND_DIR!, "objectives");
    mkdirSync(dir, { recursive: true });
    for (const work of home.work) writeFileSync(join(dir, `${work.id}.json`), JSON.stringify(objectiveRecord(work, now)));
  }
  // Work results are only shown beside a canonical event store, so every home has one.
  const store = new IntelligenceEventStore();
  try {
    const curator = new CognitiveCurator(store);
    for (const turn of home.turns ?? []) curator.recordConversationTurn({ ...turn, turnNumber: 1 });
    for (const claim of home.claims ?? []) curator.addClaim({ ...claim, evidenceRefs: [] });
    for (const [index, text] of (home.corrections ?? []).entries()) ingestKnowledgeCorrection(text, `replay-correction-${index}`, store);
  } finally {
    store.close();
  }
}

/** An empty folder standing in for the project Flyd was started in, so no real repository reaches the prompt. */
export function replayProjectRoot(): string {
  const root = join(replaySandbox(), "project");
  if (!existsSync(root)) mkdirSync(root, { recursive: true });
  return root;
}

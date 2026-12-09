import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../../intelligence/event-store.js";
import { join } from "node:path";
import { commandDir, withFileLock, writeJsonFile } from "../store.js";
import type { LeadId } from "./leads.js";
import { LEADS, entourageEnabled } from "./leads.js";
import { readProjects } from "../../council/projects.js";
import { listObjectives, mutateObjective, readObjective } from "../cos/objectives.js";
import { outcomeOf, outcomeWords } from "../cos/outcome.js";
import type { AcceptedCheckpoint } from "./checkpoints.js";
import type { Notebook } from "./notebook.js";
import { notebookLines } from "./notebook.js";
import type { SignalKind } from "./signals.js";

/**
 * What a lead may do on its own rounds, fixed when George accepts the remit.
 * `look`: read signals, repos and files, research. `prepare`: local, reversible
 * work (reproduce, branch, commit on a branch, build, test, draft). Landing on a
 * default branch, outward sends, spending and credentials are never in this set.
 */
export type MayDo = "look" | "prepare";
export const DEFAULT_MAY_DO: Record<LeadId, MayDo[]> = {
  firstmate: ["look", "prepare"],
  "creative-director": ["look", "prepare"],
  librarian: ["look", "prepare"],
  guru: ["look"],
  // Mentor gives judgment and challenge; it does not run another management layer.
  mentor: ["look"],
};
import type { Objective } from "../cos/types.js";

export interface StandingResponsibility {
  id: string;
  /** A new explicit accepted remit gets a new ID; replays of one acceptance keep it. */
  acceptanceId?: string;
  revision: number;
  leadId: LeadId;
  subject: { kind: "project" | "area"; id: string; label: string };
  /** Exact, accepted user intent. Never replace with generated task wording. */
  desiredOutcome: string;
  acceptedFrom: { surface: "chat"; sessionId?: string; turnId?: string };
  state: "active" | "paused" | "revoked";
  standards: string[];
  createdAt: string;
  updatedAt: string;
  objectiveIds: string[];
  /** Leader's explicit, bounded decisions; original result evidence stays in CoS. */
  decisions: Array<{ objectiveId: string; reportId?: string; at: string; decision: string; evidenceRef: string }>;
  /** Explicit user accepted, once-only reviews; never a generated permission to act. */
  checkpoints?: AcceptedCheckpoint[];
  /** A due date is optional: lack of one is not a mandate to poll every tick. */
  nextCheckpoint?: string;
  /** Accepted round permissions. Absent on R5 records: treated as `look` only. */
  mayDo?: MayDo[];
  /** Signals this lead watches; absent means the lead's defaults. */
  watching?: SignalKind[];
  /** The lead's working notebook: open threads, attempts, last round. */
  notebook?: Notebook;
}

const ID = /^ent-[a-f0-9]{24}$/;
const STANDING = /\b(?:look after|take care of|take responsibility|be responsible for|own (?:the |my |our )?|keep .{1,90} moving|manage .{1,90} for me|keep track of)\b/i;
const REFUSAL = /\b(?:do not|don\x27t|didn\x27t|never|shouldn\x27t|wouldn\x27t|not|without|instead of|stop|avoid)\b.{0,70}\b(?:look after|take care of|take responsibility|be responsible for|own|keep|manage|track)\b/i;
/** Asking politely is an instruction too; hypothetical questions are not. */
const POLITE_DIRECT_REQUEST = /^(?:(?:hi|hey|ok|okay)[,\s]+)?(?:flyd[,\s]+)?(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:look after|take care of|take responsibility for|be responsible for|own|keep|manage|keep track of)\b/i;

function pathOf(id: string, dir = commandDir()): string {
  if (!ID.test(id)) throw new Error("Invalid responsibility id");
  return join(dir, "entourage", id + ".json");
}

function labelOf(label: string): string {
  return label.trim().replace(/\s+/g, " ").slice(0, 120);
}

export function responsibilityId(lead: LeadId, kind: StandingResponsibility["subject"]["kind"], subjectId: string): string {
  return "ent-" + createHash("sha256").update([lead, kind, subjectId.trim().toLowerCase()].join("\0")).digest("hex").slice(0, 24);
}

/** A revoked user-chat source can never remain an active leadership authority. */
function latestChatErasure(): string | undefined {
  if (!existsSync(defaultIntelligenceDbPath())) return;
  const store = new IntelligenceEventStore();
  try { return store.latestTombstone("chat.cognition")?.erasedAt; }
  finally { store.close(); }
}

function erasedByChat(record: StandingResponsibility, erasedAt?: string): boolean {
  return Boolean(erasedAt && Date.parse(record.createdAt) <= Date.parse(erasedAt));
}

export function readResponsibility(id: string, dir = commandDir()): StandingResponsibility | null {
  try {
    const record = JSON.parse(readFileSync(pathOf(id, dir), "utf8")) as StandingResponsibility;
    if (!record || !record.id || !record.desiredOutcome || erasedByChat(record, latestChatErasure())) return null;
    return record;
  } catch { return null; }
}

/** Scrub this derived CoS portfolio on source erasure, not merely hide it in the UI. */
export function purgeChatErasedResponsibilities(dir = commandDir()): number {
  const erasedAt = latestChatErasure();
  if (!erasedAt) return 0;
  const folder = join(dir, "entourage");
  if (!existsSync(folder)) return 0;
  let count = 0;
  for (const name of readdirSync(folder).filter((entry) => /^ent-[a-f0-9]{24}\.json$/.test(entry))) {
    const path = join(folder, name);
    withFileLock(path, () => {
      try {
        const current = JSON.parse(readFileSync(path, "utf8")) as StandingResponsibility;
        if (!current.desiredOutcome || !erasedByChat(current, erasedAt)) return;
        const scrubbed: StandingResponsibility = {
          id: current.id, leadId: current.leadId, revision: current.revision + 1,
          subject: { kind: "area", id: "erased", label: "" },
          desiredOutcome: "", acceptedFrom: { surface: "chat" }, state: "revoked",
          standards: [], createdAt: current.createdAt, updatedAt: new Date().toISOString(),
          objectiveIds: [], decisions: [],
        };
        writeJsonFile(path, scrubbed);
        count += 1;
      } catch { /* Corrupt records remain unreadable and need an operator audit. */ }
    });
  }
  return count;
}


/**
 * Chat erasure removes the user's words from CoS's objective files, not merely their UI projection: every Objective
 * asked for in chat, the window or LIVE up to the erasure becomes an opaque cancelled shell, kept so a replay of its
 * id finds it closed, and so does every round Objective opened under a remit by then. Objectives from other origins
 * are never touched. Repeated sweeps are harmless, including after a crash: already scrubbed shells are selected
 * again so their event-store descendants are retracted too.
 */
export function purgeChatErasedObjectives(erasedAt: string, dir = commandDir()): number {
  if (!Number.isFinite(Date.parse(erasedAt))) return 0;
  const affected = chatObjectivesErasedBy(erasedAt, dir);
  if (affected.length && existsSync(defaultIntelligenceDbPath())) {
    const store = new IntelligenceEventStore();
    try { store.retractObjectiveDerivedEvidence(affected.map(item => item.id)); }
    finally { store.close(); }
  }
  let count = 0;
  for (const snapshot of affected) {
    if (snapshot.words === ERASED_WORDS) continue;
    mutateObjective(snapshot.id, (current) => {
      if (!current || !chatOrigin(current) || current.createdAt > erasedAt || current.words === ERASED_WORDS) return null;
      count += 1;
      return {
        id: current.id, revision: current.revision, createdAt: current.createdAt,
        updatedAt: current.updatedAt, origin: { surface: current.origin.surface },
        words: ERASED_WORDS, flydNotes: "", contextRefs: [], status: "cancelled",
        runs: [], reportIds: [],
      };
    }, dir);
  }
  return count;
}

/** What a scrubbed Objective's words read as. */
export const ERASED_WORDS = "(source erased)";

/**
 * Origins whose Objectives chat erasure scrubs: chat, the window and LIVE, and a lead's rounds, which work under a
 * remit only chat can accept and carry a brief written from his remit words.
 */
export const CHAT_ERASED_SURFACES: readonly Objective["origin"]["surface"][] = ["chat", "view", "live", "round"];

function chatOrigin(objective: Objective): boolean {
  return Boolean(objective.origin && CHAT_ERASED_SURFACES.includes(objective.origin.surface));
}

/** Objectives asked for in chat, the window or LIVE, or opened by a round, no later than the erasure, scrubbed or not. */
export function chatObjectivesErasedBy(erasedAt: string, dir = commandDir()): Objective[] {
  return listObjectives(dir).filter(objective => objective?.id && chatOrigin(objective) && objective.createdAt <= erasedAt);
}

export function listResponsibilities(dir = commandDir()): StandingResponsibility[] {
  const folder = join(dir, "entourage");
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => /^ent-[a-f0-9]{24}\.json$/.test(name)).flatMap((name) => {
    const result = readResponsibility(name.slice(0, -5), dir);
    return result ? [result] : [];
  }).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function mutateResponsibility(
  id: string,
  change: (current: StandingResponsibility | null) => StandingResponsibility | null,
  dir = commandDir(),
): StandingResponsibility | null {
  const path = pathOf(id, dir);
  return withFileLock(path, () => {
    const current = readResponsibility(id, dir);
    const next = change(current);
    if (!next) return current;
    if (next.id !== id) throw new Error("Responsibility cannot change identity");
    const saved = { ...next, revision: (current?.revision ?? -1) + 1, updatedAt: new Date().toISOString() };
    writeJsonFile(path, saved);
    return saved;
  });
}

function projectSubject(label: string): StandingResponsibility["subject"] {
  const projects = readProjects();
  const matched = projects.filter((project) => project.id.toLowerCase() === label.toLowerCase() || project.name.toLowerCase() === label.toLowerCase());
  if (matched.length !== 1) throw new Error(matched.length ? "That project is ambiguous; specify its exact name" : "No matching registered project. Name an existing project or accept this explicitly as an area");
  if (matched[0]!.status === "done" || matched[0]!.status === "paused") throw new Error("That project is not active");
  return { kind: "project", id: matched[0]!.id, label: matched[0]!.name };
}

/** The actual user message (not model arguments) is the sole acceptance of a standing remit. */
/** George's own message assigns an ongoing remit outright (no confirmation needed). */
export function explicitAssignment(words: string): boolean {
  const text = words.trim();
  return STANDING.test(text) && !(/\?\s*$/.test(text) && !POLITE_DIRECT_REQUEST.test(text)) && !REFUSAL.test(text) && !HYPOTHETICAL.test(text);
}
const HYPOTHETICAL = /^\s*(?:hypothetically|suppose|imagine|what if|quote:|example:)/i;

export function acceptResponsibility(input: {
  leadId: LeadId;
  subjectKind: "project" | "area";
  subject: string;
  userWords: string;
  sessionId?: string;
  turnId?: string;
  standards?: string[];
  mayDo?: MayDo[];
}, dir = commandDir()): StandingResponsibility {
  if (!explicitAssignment(input.userWords))
    throw new Error("This does not explicitly assign standing responsibility; use an ordinary hand_off instead");
  return recordAcceptance(input, dir);
}

/**
 * Record an accepted remit. Callers prove acceptance: either George's own message is an
 * explicit assignment, or he confirmed a stated proposal on his next turn.
 */
export function recordAcceptance(input: {
  leadId: LeadId;
  subjectKind: "project" | "area";
  subject: string;
  userWords: string;
  sessionId?: string;
  turnId?: string;
  standards?: string[];
  mayDo?: MayDo[];
}, dir = commandDir()): StandingResponsibility {
  if (!entourageEnabled()) throw new Error("Entourage is disabled; existing CoS work continues");
  if (!LEADS[input.leadId]) throw new Error("Unknown entourage leader");
  const words = input.userWords.trim();
  if (!words || HYPOTHETICAL.test(words)) throw new Error("There is no acceptance in George's own words");
  const mayDo = input.mayDo?.length ? [...new Set(input.mayDo)] : DEFAULT_MAY_DO[input.leadId];
  const label = labelOf(input.subject);
  if (label.length < 2 || label.length > 120) throw new Error("Name the exact subject of the responsibility");
  const subject = input.subjectKind === "project" ? projectSubject(label)
    : { kind: "area" as const, id: label.toLowerCase(), label };
  // Do not use an inferred, longer model-generated outcome as permission.
  const id = responsibilityId(input.leadId, subject.kind, subject.id);
  const now = new Date().toISOString();
  const saved = mutateResponsibility(id, (current) => {
    if (current?.state === "revoked") {
      // A new explicit assignment can reopen the responsibility; a stale background tick cannot.
      return { ...current, acceptanceId: randomUUID(), state: "active", desiredOutcome: words, mayDo, standards: input.standards?.slice(0, 8) ?? [], acceptedFrom: { surface: "chat", ...(input.sessionId ? { sessionId: input.sessionId } : {}), ...(input.turnId ? { turnId: input.turnId } : {}) }, nextCheckpoint: undefined };
    }
    if (current && current.state === "active" && current.desiredOutcome === words && sameSet(current.mayDo ?? ["look"], mayDo)) return null;
    return {
      ...(current ?? { id, leadId: input.leadId, subject, createdAt: now, objectiveIds: [], decisions: [], revision: 0 }),
      acceptanceId: randomUUID(), state: "active" as const, desiredOutcome: words, mayDo, standards: input.standards?.slice(0, 8) ?? [],
      acceptedFrom: { surface: "chat" as const, ...(input.sessionId ? { sessionId: input.sessionId } : {}), ...(input.turnId ? { turnId: input.turnId } : {}) },
      updatedAt: now,
    };
  }, dir);
  if (!saved) throw new Error("Could not record accepted responsibility");
  return saved;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item) => b.includes(item));
}

export function updateResponsibilityState(id: string, state: "active" | "paused" | "revoked", dir = commandDir()): StandingResponsibility | null {
  return mutateResponsibility(id, (current) => current && current.state !== state
    ? { ...current, state, ...(state !== "active" ? { nextCheckpoint: undefined, checkpoints: current.checkpoints?.map((item) => item.state === "pending" || (state === "revoked" && item.state === "queued") ? { ...item, state: "cancelled" as const } : item) } : {}) } : null, dir);
}

export function linkResponsibilityObjective(id: string, objectiveId: string, dir = commandDir()): StandingResponsibility | null {
  return mutateResponsibility(id, (current) => current && current.state === "active" && !current.objectiveIds.includes(objectiveId)
    ? { ...current, objectiveIds: [...current.objectiveIds, objectiveId].slice(-100) } : null, dir);
}

export function recordLeaderDecision(id: string, objectiveId: string, decision: string,
  options: { at?: string; reportId?: string } = {}, dir = commandDir()): void {
  mutateResponsibility(id, (current) => {
    if (!current || current.state !== "active" || current.decisions.some((entry) =>
      options.reportId ? entry.reportId === options.reportId : entry.objectiveId === objectiveId && !entry.reportId)) return null;
    return { ...current, decisions: [...current.decisions, { objectiveId,
      ...(options.reportId ? { reportId: options.reportId } : {}), at: options.at ?? new Date().toISOString(),
      decision: decision.slice(0, 500), evidenceRef: "objective:" + objectiveId }].slice(-100) };
  }, dir);
}

export function findResponsibilityBySubject(label: string, dir = commandDir()): StandingResponsibility[] {
  const key = labelOf(label).toLowerCase();
  return listResponsibilities(dir).filter((item) => item.id === label || item.subject.id.toLowerCase() === key || item.subject.label.toLowerCase() === key);
}

/** Concise accountable portfolio; refs remain authoritative and closed objectives aren't counted as success by status alone. */
export function responsibilityStatus(responsibility: StandingResponsibility, dir = commandDir()): string {
  const linked = responsibility.objectiveIds.slice(-12).map((id) => readObjective(id, dir)).filter((o): o is NonNullable<typeof o> => Boolean(o));
  const outcomes = linked.map((objective) => objective.id + ": " + outcomeWords(outcomeOf(objective)));
  const decisions = responsibility.decisions.slice(-3).map((entry) => entry.decision);
  return [
    LEADS[responsibility.leadId].name + " owns " + responsibility.subject.label + " (" + responsibility.state + ").",
    "Accepted goal: " + responsibility.desiredOutcome,
    ...(linked.length ? ["Known work: " + outcomes.join("; ")] : ["No objectives have been linked yet."]),
    ...(decisions.length ? ["Lead decisions: " + decisions.join("; ")] : []),
    "May do on its own: " + (responsibility.mayDo ?? ["look"]).map((item) => item === "look" ? "look into things" : "prepare work on branches and drafts (never land, send or spend)").join("; ") + ".",
    ...(notebookLines(responsibility.notebook).length ? ["Open threads:", ...notebookLines(responsibility.notebook)] : []),
    ...(responsibility.notebook?.lastRound ? ["Last round: " + responsibility.notebook.lastRound.at + " — " + responsibility.notebook.lastRound.decision] : []),
    ...(responsibility.checkpoints?.some((item) => item.state === "pending") ?
      ["Next accepted checkpoint: " + [...responsibility.checkpoints].filter((item) => item.state === "pending").sort((a,b) => a.scheduledAt.localeCompare(b.scheduledAt))[0]!.scheduledAt] : []),
  ].join("\n");
}

export function activeResponsibility(id: string, dir = commandDir()): StandingResponsibility | null {
  const current = readResponsibility(id, dir);
  return current?.state === "active" ? current : null;
}

/** Never steer or resurrect work from a superseded or unversioned remit. */
export function standingAcceptanceCurrent(
  objective: Pick<import("../cos/types.js").Objective, "responsibilityId" | "standingAcceptanceId">,
  dir = commandDir(),
): boolean {
  if (!objective.responsibilityId) return true;
  const accepted = activeResponsibility(objective.responsibilityId, dir);
  return !!accepted?.acceptanceId && objective.standingAcceptanceId === accepted.acceptanceId;
}

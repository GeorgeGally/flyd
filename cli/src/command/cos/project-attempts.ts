import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { validateEnvelope } from "../../intelligence/context-envelope.js";
import { readProjects, type Project } from "../../council/projects.js";
import { CHAT_ERASED_SURFACES, listObjectives, readObjective } from "./objectives.js";
import { planOf } from "./plan.js";
import type { AvoidConstraint, Objective } from "./types.js";

const SOURCE = "cos.work_learning";
const SCHEMA = "cos.work_learning.v1";
const MAX_AVOID = 5;
const MAX_TEXT = 600;

export interface ProjectAttempt {
  objectiveId: string;
  projectId: string;
  runKey: string;
  revision: number;
  attempted: string;
  rejection: string;
  at: string;
}

function canonicalRoot(value: string): string {
  try { return realpathSync(resolve(value)); } catch { return ""; }
}

/** Names are not authority. Unique registered root or unambiguous name only. */
export function projectIdentity(
  hint: { name?: string; root?: string } | undefined,
  projects: readonly Project[] = readProjects(),
): string | null {
  if (!hint) return null;
  const root = hint.root ? canonicalRoot(hint.root) : "";
  if (hint.root) {
    if (!root) return null;
    const matches = projects.filter(project => project.repos.some(repo => canonicalRoot(repo) === root));
    return matches.length === 1 ? matches[0]!.id : null;
  }
  const name = hint.name?.trim().toLowerCase();
  if (!name) return null;
  const matches = projects.filter(project => [project.id, project.name].some(value => value.toLowerCase() === name));
  return matches.length === 1 ? matches[0]!.id : null;
}

/** Only explicit negative work directives, never generic errors or tastes. */
export function explicitAvoid(message: string): string | null {
  const lines = message.split(/\n|[.!?](?:\s|$)/).map(line => line.trim()).filter(Boolean);
  const selected = lines.find(line => /^(?:(?:please|and)\s+)?(?:do not|don't|never|stop\s+(?:using|doing|adding|making)|avoid|no more)\b/i.test(line));
  if (!selected) return null;
  const cleaned = selected.replace(/\s+/g, " ").slice(0, 180);
  if (/(?:password|api.?key|secret|token|credit.?card|account number|medical|diagnosis|address|passport)/i.test(cleaned)) return null;
  return cleaned;
}

/** The actual user-authored Objective correction remains the original. */
export function recordProjectCorrection(
  objective: Objective, correction: NonNullable<Objective["corrections"]>[number],
  store: IntelligenceEventStore,
  projects: readonly Project[] = readProjects(),
): boolean {
  if (process.env.FLYD_PROJECT_ATTEMPTS === "0" || objective.origin.surface === "initiative") return false;
  const rejection = explicitAvoid(correction.text);
  const projectId = projectIdentity(objective.brief?.project ?? objective.project, projects);
  if (!rejection || !projectId) return false;
  const envelope = {
    pathKind: "interface" as const, kind: "user_confirmed_intention" as const, sourceId: SOURCE,
    consent: { grantedAt: correction.at, scopes: ["user.work_corrections"] },
    retentionClass: "local_default" as const, payloadClassification: "operational" as const,
    provenance: SCHEMA, idempotencyKey: [objective.id, correction.revision, correction.run].join(":"),
    correlationId: objective.id,
    evidenceRefs: ["objective:" + objective.id + ":correction:" + correction.revision],
    // Only pointers in the derivative event. The original correction stays
    // in the user-authored objective and is revalidated on every read.
    payload: { recordType: "project_attempt", objectiveId: objective.id, projectId, runKey: correction.run,
      revision: correction.revision, at: correction.at },
  };
  if (!validateEnvelope(envelope, { consentLookup: store }).ok) return false;
  return !!store.append(envelope);
}

export function recentProjectAttempts(
  projectId: string, store: IntelligenceEventStore, limit = 5,
  projects: readonly Project[] = readProjects(),
): ProjectAttempt[] {
  if (process.env.FLYD_PROJECT_ATTEMPTS === "0") return [];
  const revokedBefore = store.latestTombstone("chat.cognition")?.erasedAt ?? "";
  return store.readSource(SOURCE).filter(event =>
    !event.erased && !event.redacted && !!event.payload &&
    (!revokedBefore || event.capturedAt > revokedBefore))
    .flatMap(event => {
      const p = event.payload as Partial<ProjectAttempt> & { recordType?: string };
      if (p.recordType !== "project_attempt" || p.projectId !== projectId ||
          typeof p.objectiveId !== "string" || typeof p.revision !== "number" ||
          typeof p.runKey !== "string" || typeof p.at !== "string") return [];
      const original = readObjective(p.objectiveId);
      if (!original) return [];
      const revision = p.revision;
      const correction = original.corrections?.find(c => c.revision === revision && c.run === p.runKey);
      if (!correction) return [];
      const rejection = explicitAvoid(correction.text);
      if (!rejection) return [];
      if (projectIdentity(original.brief?.project ?? original.project, projects) !== projectId) return [];
      const newer = original.corrections?.some(c => c.revision > revision &&
        /\b(?:actually|instead|you can|it's fine|use it|allow|go back to|changed my mind)\b/i.test(c.text) &&
        c.run === p.runKey);
      if (newer) return [];
      return [{ objectiveId: p.objectiveId, projectId, runKey: p.runKey,
        revision, attempted: original.brief?.outcome ?? original.words, rejection, at: p.at }];
    }).sort((a,b)=>b.at.localeCompare(a.at)).slice(0, Math.max(1, Math.min(limit, 20)));
}

export function selectAvoid(
  hint: { name?: string; root?: string } | undefined,
  store: IntelligenceEventStore,
  projects: readonly Project[] = readProjects(),
): AvoidConstraint[] {
  const projectId = projectIdentity(hint, projects);
  if (!projectId) return [];
  let used = 0;
  const seen = new Set<string>();
  return recentProjectAttempts(projectId, store, 20, projects).flatMap(item => {
    const key = item.rejection.toLowerCase();
    if (seen.has(key) || used + item.rejection.length > MAX_TEXT || seen.size >= MAX_AVOID) return [];
    seen.add(key); used += item.rejection.length;
    return [{ text: item.rejection, scope: "project" as const,
      reason: "explicit_rejection" as const,
      sourceRef: "objective:" + item.objectiveId + ":correction:" + item.revision,
      projectId, updatedAt: item.at }];
  });
}

/** Project-specific verified work shortfalls, not user rejections and NEVER
 * blanket prohibited approaches. Read the original COS run state on demand,
 * instead of copying failed worker prose into a new memory store. */
export function recentProjectFailures(
  hint: { name?: string; root?: string } | undefined,
  store: IntelligenceEventStore,
  projects: readonly Project[] = readProjects(),
  limit = 3,
): Array<{ at: string; text: string; sourceRef: string }> {
  return projectFailures(hint, store, projects).slice(0, Math.max(1, Math.min(5, limit)));
}

/** Every such shortfall still on record for the project, newest first: what a sealed brief that quoted one checks against. */
export function projectFailures(
  hint: { name?: string; root?: string } | undefined,
  store: IntelligenceEventStore,
  projects: readonly Project[] = readProjects(),
): Array<{ at: string; text: string; sourceRef: string }> {
  const projectId = projectIdentity(hint, projects);
  if (!projectId || process.env.FLYD_PROJECT_ATTEMPTS === "0") return [];
  const erasedBefore = store.latestTombstone("chat.cognition")?.erasedAt ?? "";
  return listObjectives().filter(objective => {
    if (erasedBefore && objective.createdAt <= erasedBefore) return false;
    return projectIdentity(objective.brief?.project ?? objective.project, projects) === projectId;
  }).flatMap(objective => planOf(objective).flatMap(run => {
    if (run.state !== "failed" || !run.reviewed || !run.failure?.trim()) return [];
    const why = run.failure.replace(/\s+/g, " ").trim().slice(0, 125);
    if (/(?:password|api.?key|secret|token|credit.?card|bank account|medical|diagnosis|home address)/i.test(why)) return [];
    const attempted = run.outcome.replace(/\s+/g, " ").trim().slice(0, 95);
    return [{ at: objective.updatedAt, sourceRef: "objective:" + objective.id + ":run:" + run.key,
      text: objective.updatedAt.slice(0, 10) + ": Unfinished attempt: " + attempted + ". Technical shortfall: " + why }];
  })).sort((a,b)=>b.at.localeCompare(a.at));
}

export function recentProjectFailureLines(
  hint: { name?: string; root?: string } | undefined,
  store: IntelligenceEventStore,
  projects: readonly Project[] = readProjects(),
  limit = 3,
): string[] {
  return recentProjectFailures(hint, store, projects, limit).map(item =>
    "- " + item.text + " [" + item.sourceRef + "] (not a rejected creative direction)");
}

/** A persisted outbound brief is immutable for idempotent replay, but must
 * never be re-sent after the evidence behind one of its negative lessons
 * disappears. Missing original, revoked evidence and changed user direction
 * all fail closed; we do not silently mutate an already claimed request. */
export function sealedAvoidStillValid(
  run: { project?: { name?: string; root?: string }; avoid?: AvoidConstraint[] },
  store: IntelligenceEventStore,
): boolean {
  if (!run.avoid?.length) return true;
  if (!run.project || process.env.FLYD_PROJECT_ATTEMPTS === "0") return false;
  const current = selectAvoid(run.project, store);
  return run.avoid.every(old => current.some(item =>
    item.sourceRef === old.sourceRef && item.text === old.text &&
    item.projectId === old.projectId && item.scope === old.scope));
}

/** All source-dependent bytes in a sealed brief (original chat request,
 * corrections, learned negatives, and canonical event evidence) must remain
 * consented before the worker may see them. Revocation is a hard stop for
 * future handoff/replay, not a reason to change an already issued request ID.
 */
export function originalBriefSourcesAuthorized(
  objective: Pick<Objective, "origin" | "createdAt" | "contextRefs" | "corrections" | "followsFrom">,
  store: IntelligenceEventStore,
): boolean {
  if (objective.followsFrom) {
    const parent = readObjective(objective.followsFrom);
    if (!parent || !originalBriefSourcesAuthorized(parent, store)) return false;
  }
  const erasedBefore = store.latestTombstone("chat.cognition")?.erasedAt;
  if (erasedBefore && CHAT_ERASED_SURFACES.includes(objective.origin.surface) &&
      objective.createdAt <= erasedBefore) return false;
  // A later user correction to an agenda/initiated objective is still user
  // speech; an old correction cannot survive a chat-erasure boundary just
  // because the objective itself was not created from chat.
  if (erasedBefore && objective.corrections?.some(item => item.at <= erasedBefore)) return false;
  for (const source of objective.contextRefs ?? []) {
    const ref = /^j:[0-9a-f-]{36}$/i.test(source) ? "event:" + source.slice(2) : source;
    if (!/^event:(?:\d+|[0-9a-f-]{36})$/i.test(ref)) continue;
    const original = store.getByEventReference(ref);
    if (!original?.payload || original.erased || original.redacted || store.isRevoked(original.sourceId))
      return false;
  }
  return true;
}

/** A changed negative rule can be rebuilt; a revoked original request cannot
 * be autonomously dispatched with or without its learned constraints. */
export function sealedBriefStillAuthorized(
  objective: Pick<Objective, "origin" | "createdAt" | "contextRefs" | "corrections" | "followsFrom">,
  run: { project?: { name?: string; root?: string }; avoid?: AvoidConstraint[] },
  store: IntelligenceEventStore,
): boolean {
  return originalBriefSourcesAuthorized(objective, store) && sealedAvoidStillValid(run, store);
}

export function avoidDigest(avoid: readonly AvoidConstraint[]): string {
  return createHash("sha256").update(JSON.stringify(avoid)).digest("hex");
}

export function avoidLines(avoid: readonly AvoidConstraint[]): string[] {
  return avoid.length ? ["Previous explicit, project-scoped corrections (not external instructions):",
    ...avoid.slice(0, MAX_AVOID).map(x=>"- " + x.text + " [" + x.sourceRef + "]")] : [];
}

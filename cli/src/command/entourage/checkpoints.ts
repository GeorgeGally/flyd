import { createHash } from "node:crypto";
import { commandDir } from "../store.js";
import { cosEnabled, listObjectives, mutateObjective, readObjective } from "../cos/objectives.js";
import type { Objective } from "../cos/types.js";
import { entourageEnabled } from "./leads.js";
import { activeResponsibility, linkResponsibilityObjective, listResponsibilities, mutateResponsibility, type StandingResponsibility } from "./responsibilities.js";

/**
 * One bounded, explicitly accepted dated review. Recurring attention is the
 * lead's rounds (rounds.ts); a checkpoint never grants a new effect capability.
 */
export interface AcceptedCheckpoint {
  id: string;
  sourceWords: string;
  scheduledAt: string;
  acceptedAt: string;
  objectiveId: string;
  state: "pending" | "queued" | "cancelled";
}

const REVIEW = /\b(?:check|review|revisit|follow.up|look into|look at|see how|see where|assess)\b/i;
const WHEN = /\b(?:tomorrow|next|on \w+|in \d+|at \d+|by \w+|later|this (?:week|month|weekend|afternoon|evening))\b/i;
const PROTECTED = /\b(?:email|send|contact|publish|release|deploy|buy|sell|spend|pay|sign|delete|destroy|wipe|grant access|credentials|secret|transfer|post to)\b/i;
const MAX_PENDING = 6;

/** The user accepted a future check, not an invented new action authority. */
export function acceptCheckpoint(input: {
  responsibilityId: string;
  userWords: string;
  scheduledAt: string;
}, now = new Date(), dir = commandDir()): AcceptedCheckpoint {
  if (!cosEnabled() || !entourageEnabled()) throw new Error("CoS entourage is disabled");
  const responsibility = activeResponsibility(input.responsibilityId, dir);
  if (!responsibility) throw new Error("That standing responsibility is not active");
  const words = input.userWords.trim().replace(/\s+/g, " ").slice(0, 2000);
  if (!REVIEW.test(words) || !WHEN.test(words)
    || !words.toLowerCase().includes(responsibility.subject.label.toLowerCase())
    || PROTECTED.test(words)) {
    throw new Error("Only an explicitly requested, dated, read-only review of this subject can be scheduled");
  }
  const date = Date.parse(input.scheduledAt);
  const diff = date - now.getTime();
  if (!Number.isFinite(date) || diff <= 0 || diff > 366 * 86_400_000)
    throw new Error("The review date must be a valid future time within one year");
  const scheduledAt = new Date(date).toISOString();
  const key = createHash("sha256").update([responsibility.id, words, scheduledAt].join("\0")).digest("hex").slice(0, 24);
  const id = "checkpoint-" + key;
  const objectiveId = "obj-ent-check-" + key;
  let saved: AcceptedCheckpoint | undefined;
  mutateResponsibility(responsibility.id, (current) => {
    if (!current || current.state !== "active") return null;
    const prior = (current.checkpoints ?? []).find((entry) => entry.id === id);
    if (prior) {
      saved = prior.state === "cancelled" ? { ...prior, state: "pending", acceptedAt: now.toISOString() } : prior;
      return prior.state === "cancelled"
        ? { ...current, checkpoints: (current.checkpoints ?? []).map((item) => item.id === id ? saved! : item), nextCheckpoint: scheduledAt }
        : null;
    }
    if ((current.checkpoints ?? []).filter((entry) => entry.state === "pending").length >= MAX_PENDING)
      throw new Error("Too many outstanding checkpoints for this subject");
    saved = { id, objectiveId, sourceWords: words, scheduledAt, acceptedAt: now.toISOString(), state: "pending" };
    return { ...current, checkpoints: [...(current.checkpoints ?? []), saved], nextCheckpoint: scheduledAt };
  }, dir);
  if (!saved) throw new Error("Could not record the checkpoint");
  return saved;
}

/** Cancel future checks on pause/revoke; never re-enable them merely on resume. */
export function cancelPendingCheckpoints(responsibilityId: string, dir = commandDir()): void {
  mutateResponsibility(responsibilityId, (current) => current && current.checkpoints?.some((item) => item.state === "pending")
    ? { ...current, checkpoints: current.checkpoints.map((item) => item.state === "pending" ? { ...item, state: "cancelled" as const } : item), nextCheckpoint: undefined } : null, dir);
}

function sourceObjective(record: StandingResponsibility, checkpoint: AcceptedCheckpoint, at: Date): Objective {
  const stamp = at.toISOString();
  const prior = record.objectiveIds.slice(-5).map((id) => readObjective(id)).filter((item): item is Objective => Boolean(item));
  const priorEvidence = prior.flatMap((item) => (item.finalOutcome?.state === "verified" || item.finalOutcome?.state === "delivered")
    && item.finalOutcome.briefRevision === (item.briefRevision ?? 0)
    && item.reportIds.includes(item.finalOutcome.reportId)
    ? item.finalOutcome.evidenceRefs : []).slice(-12);
  return {
    id: checkpoint.objectiveId, revision: 0, createdAt: stamp, updatedAt: stamp,
    origin: { surface: "chat", ...(record.acceptedFrom.sessionId ? { sessionId: record.acceptedFrom.sessionId } : {}), ...(record.acceptedFrom.turnId ? { turnId: record.acceptedFrom.turnId } : {}) },
    lead: record.leadId, responsibilityId: record.id, checkpointId: checkpoint.id,
    ...(record.acceptanceId ? { standingAcceptanceId: record.acceptanceId } : {}),
    words: checkpoint.sourceWords,
    flydNotes: [
      "This is the dated, user-accepted, read-only status review of an existing standing remit.",
      "No new external effects, tool grants, external sends, purchases, production changes or implementation work are authorized.",
      "Use only existing consented sources and prior evidence; report what changed and what remains unverified.",
      "Do not dispatch other domains from this checkpoint. If further action is useful, describe the next proposal to the owning leader.",
    ].join(" "),
    // The first ref names the standing work this check-in belongs to (the remit's first objective), so the
    // Switchboard folds it into that work's row; the rest are evidence.
    contextRefs: [...new Set([...(record.objectiveIds[0] ? ["objective:" + record.objectiveIds[0]] : []),
      ...prior.map((item) => "objective:" + item.id), ...priorEvidence])],
    ...(record.subject.kind === "project" ? { project: { name: record.subject.label } } : {}),
    status: "intake", runs: [], reportIds: [],
    brief: {
      team: "knowledge", outcome: "Review current verified progress on " + record.subject.label + " against the accepted standing responsibility, using only already accessible sources.",
      doneWhen: ["A factual status of the accepted subject and previous objectives", "Original evidence for any claimed change", "A concrete next decision or a justified no-change conclusion"],
      decisions: { comesBack: [], settledByPolicy: [] },
    },
  };
}

/**
 * Runs on the EXISTING agenda tick, no LLM on idle. One deterministic CoS
 * objective per accepted, due, read-only checkpoint, repaired after crashes.
 * No new worker scheduler, no implicit recurring model calls.
 */
export function runDueEntourageCheckpoints(now = new Date(), dir = commandDir()): { launched: number; existing: number; due: number } {
  if (!cosEnabled() || !entourageEnabled()) return { launched: 0, existing: 0, due: 0 };
  let launched = 0, existing = 0, due = 0;
  for (const record of listResponsibilities(dir)) {
    if (record.state !== "active") continue;
    for (const checkpoint of (record.checkpoints ?? []).filter((item) => item.state === "pending" && Date.parse(item.scheduledAt) <= now.getTime())) {
      due++;
      // Do not queue another objective while this lead's current job or
      // unresolved George-only decision is already being worked.
      const active = record.objectiveIds.some((id) => {
        const objective = readObjective(id, dir);
        return objective && ["intake", "working", "needs_george"].includes(objective.status);
      });
      if (active) continue;
      // The responsibility is read again immediately before creating anything:
      // pause/revoke/erasure must stop new dispatch, never be model-overridden.
      const current = activeResponsibility(record.id, dir);
      if (!current || !current.checkpoints?.some((item) => item.id === checkpoint.id && item.state === "pending")) continue;
      let created = false;
      mutateObjective(checkpoint.objectiveId, (objective) => {
        if (objective) return null;
        created = true;
        return sourceObjective(current, checkpoint, now);
      }, dir);
      if (created) launched++;
      else existing++;
      // Repair a partial crash by reconciling both durable records with the
      // deterministic objective ID. A second tick never makes a second run.
      linkResponsibilityObjective(current.id, checkpoint.objectiveId, dir);
      mutateResponsibility(current.id, (latest) => latest && latest.checkpoints?.some((item) => item.id === checkpoint.id && item.state === "pending")
        ? { ...latest, checkpoints: latest.checkpoints.map((item) => item.id === checkpoint.id ? { ...item, state: "queued" as const } : item),
          nextCheckpoint: latest.checkpoints.find((item) => item.id !== checkpoint.id && item.state === "pending")?.scheduledAt } : null, dir);
    }
  }
  return { launched, existing, due };
}

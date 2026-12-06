import { listObjectives } from "./objectives.js";
import type { Objective } from "./types.js";

/**
 * Flyd↔CoS shared inbox is a source-linked VIEW, not a second task ledger or
 * a room of always-running chatbots. Its only mutable state remains on Objectives.
 */
export interface FlydCosInboxItem {
  id: string;
  direction: "flyd_to_cos" | "cos_to_flyd";
  handling: "input" | "working" | "settled";
  kind: "request" | "decision" | "outcome" | "exception";
  objectiveId: string;
  sourceRevision: number;
  reportId?: string;
  at: string;
  /** Bounded internal summary; not a separate memory or execution instruction. */
  summary: string;
}

const clip = (value: string): string => value.replace(/\s+/g, " ").trim().slice(0, 220);

/** Derive the current exchange from CoS authority. No extra persistent queue. */
export function projectFlydCosInbox(objectives: readonly Objective[]): FlydCosInboxItem[] {
  const items: FlydCosInboxItem[] = [];
  for (const objective of objectives) {
    const base = { objectiveId: objective.id, sourceRevision: objective.revision, at: objective.updatedAt };
    if (objective.status === "intake" || objective.status === "working") {
      items.push({ ...base, id: "to-cos:" + objective.id,
        direction: "flyd_to_cos", handling: objective.status === "intake" ? "input" : "working",
        kind: "request", summary: clip(objective.words) });
      continue;
    }
    if (objective.status === "needs_george" && objective.waitingOn) {
      items.push({ ...base,
        id: "from-cos:decision:" + objective.waitingOn.reportId,
        direction: "cos_to_flyd", handling: "input", kind: "decision",
        reportId: objective.waitingOn.reportId, summary: clip(objective.waitingOn.question),
      });
      continue;
    }
    if (objective.status === "done" || objective.status === "cancelled") {
      const verified = objective.finalOutcome;
      items.push({ ...base, id: "from-cos:outcome:" + (verified?.reportId ?? objective.id),
        direction: "cos_to_flyd", handling: "settled",
        kind: objective.status === "cancelled" ? "exception" : "outcome",
        ...(verified?.reportId ? { reportId: verified.reportId } : {}),
        summary: objective.status === "cancelled"
          ? clip(objective.intakeFailed?.reason ?? "Work cancelled or could not start")
          : verified ? verified.state + ": " + clip(objective.words) : "Unverified closure: " + clip(objective.words),
      });
    }
  }
  return items.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/** Internal/diagnostic read. CoS objectives, not this projection, own decisions and writes. */
export function readFlydCosInbox(dir?: string): FlydCosInboxItem[] {
  return projectFlydCosInbox(listObjectives(dir));
}

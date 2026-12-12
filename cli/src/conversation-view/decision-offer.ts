import { createHash } from "node:crypto";
import { WAIT_ANSWERS, type Objective, type Waiting } from "../command/cos/types.js";

/**
 * Read-only, source-owned presentation of a CoS human wait.
 *
 * This object does NOT authorize a reply, permission, model call or worker
 * effect. Clients must use the existing authenticated /api/send decision path,
 * where Objective/report/brief/source authorization is checked again.
 */
export interface DecisionOfferView {
  schema: "flyd.decision-offer.v1";
  presentationId: string;
  objectiveId: string;
  reportId: string;
  objectiveRevision: number;
  briefRevision: number;
  kind: Waiting["kind"];
  question: string;
  sourceVersion?: string;
  runId?: string;
  options: Array<{
    id: string;
    label: string;
    /** A UI affordance, not a capability grant. */
    mode: "existing_wait_answer";
  }>;
  /** Safe to show a response control, NOT proof that an effect is authorized. */
  canRespond: boolean;
}

function choiceId(objective: Objective, waiting: Waiting, label: string, index: number): string {
  return createHash("sha256").update(JSON.stringify([
    objective.id, waiting.reportId, objective.briefRevision ?? 0,
    waiting.runId ?? "", waiting.sourceVersion ?? "", index, label,
  ])).digest("hex").slice(0, 24);
}

/** Pure projection: caller must separately verify consent, session and project scope. */
export function projectDecisionOffer(objective: Objective): DecisionOfferView | null {
  const waiting = objective.waitingOn;
  if (objective.status !== "needs_george" || !waiting || objective.snooze) return null;
  if (waiting.briefRevision !== undefined && waiting.briefRevision !== (objective.briefRevision ?? 0)) return null;
  if (!objective.reportIds.includes(waiting.reportId) &&
      !(objective.pendingReport?.id === waiting.reportId && objective.pendingReport.committedWait === true)) return null;
  if (!waiting.question.trim()) return null;

  // Only existing deterministic wait-answer vocabulary can become controls.
  // Arbitrary model-written options and free-text decisions remain plain text.
  const accepted = WAIT_ANSWERS[waiting.kind];
  const shown = waiting.options?.length ? waiting.options : [...accepted];
  // Static wording is insufficient authority: unknown hand-off retries can
  // re-trigger external effects. Limit the first slice to bounded internal
  // status/acceptance choices. Other wait kinds require a typed effect policy.
  // Some static answers are still effectful: accept/try-again can rerun a
  // paid booking or external workflow, and stuck/nudge can dispatch messages.
  // Only deterministic status-only answers are one-tap; everything else is
  // a normal explicit conversation requiring the original authority gate.
  const statusOnly = (label: string): boolean =>
    waiting.kind === "accept" ? label === "Take it as it is"
      : waiting.kind === "stuck" ? label === "Park it" || label === "It\'s ongoing"
        : false;
  const consistent = accepted.length > 0 && shown.length === accepted.length &&
    shown.every((label, index) => label === accepted[index]);
  const options = consistent
    ? accepted.flatMap((label, index) => statusOnly(label) ? [{
      id: choiceId(objective, waiting, label, index),
      label,
      mode: "existing_wait_answer" as const,
    }] : [])
    : [];
  return {
    schema: "flyd.decision-offer.v1",
    presentationId: `cos:offer:${objective.id}:${waiting.reportId}`,
    objectiveId: objective.id,
    reportId: waiting.reportId,
    objectiveRevision: objective.revision,
    briefRevision: objective.briefRevision ?? 0,
    kind: waiting.kind,
    question: waiting.question,
    ...(waiting.runId ? { runId: waiting.runId } : {}),
    ...(waiting.sourceVersion ? { sourceVersion: waiting.sourceVersion } : {}),
    options,
    canRespond: options.length > 0,
  };
}

/**
 * Resolve a UI choice only against a CURRENT authoritative Objective.
 * The returned label must still go through the existing authenticated CoS
 * steering path. Never send directly to a domain run from this helper.
 */
export function resolveDecisionOfferChoice(
  objective: Objective, presentationId: string, choiceIdToResolve: string,
  expectedRevision: number,
): string | null {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== objective.revision) return null;
  const view = projectDecisionOffer(objective);
  if (!view || view.presentationId !== presentationId || !view.canRespond) return null;
  return view.options.find((option) => option.id === choiceIdToResolve)?.label ?? null;
}

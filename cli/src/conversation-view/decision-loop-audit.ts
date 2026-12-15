import type { Objective } from "../command/cos/types.js";
import { projectDecisionOffer } from "./decision-offer.js";

/**
 * Source-derived, content-free operational counters. This is NOT a second
 * Objective ledger, quality verdict, telemetry upload, or proof of screen
 * rendering. Only feed source-authorized Objectives from the canonical owner.
 */
export interface DecisionLoopAudit {
  schema: "flyd.decision-loop-audit.v1";
  objectives: number;
  working: number;
  openWaits: number;
  supportedOneTapWaits: number;
  unsupportedOrFreeformWaits: number;
  pendingDecisions: number;
  deliveredDecisions: number;
  refusedDecisions: number;
  finalVerified: number;
  finalDelivered: number;
  finalShort: number;
  finalUnverified: number;
  finalAcceptedAsIs: number;
  closedWithoutFinalProof: number;
  /** These facts cannot be determined from Objective files alone. */
  deviceRendered: "unmeasured";
  userRead: "unknown";
  providerEffectDelivered: "not_inferred";
}

/** Only a pure read over current Objective state. Derived after authorization. */
export function measureDecisionLoop(objectives: readonly Objective[]): DecisionLoopAudit {
  const count = (f: (item: Objective) => boolean) => objectives.filter(f).length;
  const receipts = objectives.flatMap(objective => objective.decisionReceipts ?? []);
  const waits = objectives.filter(objective =>
    objective.status === "needs_george" && Boolean(objective.waitingOn) && !objective.snooze);
  return {
    schema: "flyd.decision-loop-audit.v1",
    objectives: objectives.length,
    working: count(item => item.status === "working" || item.status === "intake"),
    openWaits: waits.length,
    supportedOneTapWaits: waits.filter(item => projectDecisionOffer(item)?.canRespond).length,
    unsupportedOrFreeformWaits: waits.filter(item => !projectDecisionOffer(item)?.canRespond).length,
    pendingDecisions: receipts.filter(r => r.state === "pending").length,
    deliveredDecisions: receipts.filter(r => r.state === "delivered").length,
    refusedDecisions: receipts.filter(r => r.state === "refused").length,
    finalVerified: count(item => item.finalOutcome?.state === "verified"),
    finalDelivered: count(item => item.finalOutcome?.state === "delivered"),
    finalShort: count(item => item.finalOutcome?.state === "short"),
    finalUnverified: count(item => item.finalOutcome?.state === "unverified"),
    finalAcceptedAsIs: count(item => item.finalOutcome?.state === "accepted_as_is"),
    closedWithoutFinalProof: count(item => ["done", "cancelled"].includes(item.status) &&
      !item.finalOutcome),
    deviceRendered: "unmeasured",
    userRead: "unknown",
    providerEffectDelivered: "not_inferred",
  };
}

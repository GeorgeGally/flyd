import type { Objective } from "./types.js";

/**
 * An objective being closed is not evidence that its result met acceptance. `delivered` is finished work with no known
 * defect that was not fully checked: merged code, say, which landed but was never seen working for him.
 */
export type VerifiedOutcome = "verified" | "delivered" | "short" | "unverified" | "accepted_as_is";
export type ObjectiveOutcome = VerifiedOutcome | "unknown" | "open" | "cancelled";

/** Pure read of the durable final receipt. Old ambiguous work deliberately remains unknown. */
export function outcomeOf(objective: Pick<Objective, "status" | "briefRevision" | "finalOutcome" | "reportIds" | "parked" | "verificationRetry" | "takenAsIs">): ObjectiveOutcome {
  if (objective.status === "cancelled") return "cancelled";
  if (objective.status !== "done") return "open";
  const receipt = objective.finalOutcome;
  if (receipt) {
    // A receipt from a previous accepted brief can never validate the current one,
    // nor may an old parked state overrule it after a correction.
    if (receipt.briefRevision !== (objective.briefRevision ?? 0) || !objective.reportIds.includes(receipt.reportId)) return "unknown";
    return receipt.state;
  }
  // Historical records can establish known negative outcomes, but never infer positive verification.
  if (objective.verificationRetry?.attempts === 2) return "unverified";
  if (objective.parked?.failure && /^acceptance shortfall:/i.test(objective.parked.reason)) return "short";
  if (objective.takenAsIs) return "accepted_as_is";
  return "unknown";
}

export function outcomeWords(outcome: ObjectiveOutcome): string {
  switch (outcome) {
    case "verified": return "verified complete";
    case "delivered": return "delivered; not independently checked";
    case "short": return "closed with an acceptance shortfall";
    case "unverified": return "closed without independent verification";
    case "accepted_as_is": return "accepted as is (not verified)";
    case "cancelled": return "cancelled";
    case "open": return "under way";
    case "unknown": return "closed; verification unknown";
  }
}

export interface IndependentDesignInput {
  brief: string;
  doneWhen: string[];
  avoid: string[];
  originalEvidence: string[];
  screenshots: string[];
  creatorFamily: string;
}

export interface IndependentDesignVerdict {
  modelFamily: string;
  /** The actual inspected current screenshots, not just reference imagery. */
  viewedScreenshots: string[];
  check: {
    brief: boolean; doneWhen: boolean; avoidedRejectedDirections: boolean;
    visualEvidence: boolean; artifacts: boolean;
  };
  reason?: string;
  /** Provider invoice value, null if the subscription doesn't expose dollars. */
  actualUsd: number | null;
}

export interface IndependentDesignReceipt {
  status: "accepted" | "rejected" | "unverified";
  reviewerFamily?: string;
  reason: string;
  actualUsd: number | null;
}

/** A different model family is useful but does NOT replace original evidence
 * or a screenshot of the ACTUAL candidate. This makes no network calls.
 */
export async function assessIndependentDesign(
  input: IndependentDesignInput,
  review?: (input: IndependentDesignInput) => Promise<IndependentDesignVerdict>,
): Promise<IndependentDesignReceipt> {
  if (!review) return { status: "unverified", reason: "no approved independent visual checker configured", actualUsd: null };
  if (!input.screenshots.length || input.screenshots.some(path => !path.trim()))
    return { status: "unverified", reason: "no current candidate screenshots", actualUsd: null };
  let verdict: IndependentDesignVerdict;
  try { verdict = await review(input); }
  catch { return { status: "unverified", reason: "independent visual checker unavailable", actualUsd: null }; }
  if (!verdict.modelFamily || verdict.modelFamily === input.creatorFamily)
    return { status: "unverified", reason: "reviewer is not a different model family", actualUsd: null };
  if (!verdict.viewedScreenshots?.length ||
      input.screenshots.some(path => !verdict.viewedScreenshots.includes(path)))
    return { status: "unverified", reason: "reviewer did not inspect all current screenshots", actualUsd: null };
  if (!verdict.check || Object.values(verdict.check).length !== 5 ||
      Object.values(verdict.check).some(value => typeof value !== "boolean"))
    return { status: "unverified", reason: "checker omitted required binary acceptance evidence", actualUsd: null };
  if (verdict.actualUsd !== null && (!Number.isFinite(verdict.actualUsd) || verdict.actualUsd < 0))
    return { status: "unverified", reason: "invalid provider cost receipt", actualUsd: null };
  const accepted = Object.values(verdict.check).every(Boolean);
  return {
    status: accepted ? "accepted" : "rejected",
    reviewerFamily: verdict.modelFamily,
    reason: accepted ? "independent visual and evidence checks passed" : (verdict.reason ?? "independent checker found a missing requirement").slice(0, 220),
    actualUsd: verdict.actualUsd,
  };
}

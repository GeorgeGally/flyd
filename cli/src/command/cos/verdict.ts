// What the Chief of Staff's final review means. The reviewer (a model) says three things about finished work; code decides
// what follows. Missing proof is never a reason to send work back: only a defect the reviewer can name is.

/** The reviewer's reading of a finished result. */
export interface ReviewVerdict {
  /** It does what he asked. */
  addresses: boolean;
  /** Something in the result that is wrong or missing from the work itself. */
  defect: string | null;
  /** What nobody has checked yet, as it would follow "not checked": "on your phone", "no screenshots". */
  unproven: string | null;
  /** The reviewer's own sentence to him. */
  review?: string;
}

export interface Settled {
  /** `retry` names its defect; `short` misses the ask with nothing named to fix, so it is told rather than redone. */
  state: "verified" | "delivered" | "retry" | "short";
  defect?: string;
  /** The one line he is told beside a delivered result. */
  caveat?: string;
}

/** Said when the reviewer names nothing unchecked on landed code: landing is not use. */
const UNUSED = "in real use";
const PLACE = /^(?:on|in|with|against|at|from|under|after|for|over|by)\b/i;

function notChecked(unproven: string): string {
  const what = unproven.replace(/[.\s]+$/, "");
  return PLACE.test(what) ? `not checked ${what[0]!.toLowerCase()}${what.slice(1)}` : `not checked: ${what}`;
}

/**
 * What happens to a reviewed result. `facts` is Flyd's own reading of the pull requests it names (`pullProof`): merged
 * code is done and merged, never verified, since green checks do not show it working for him. Pure.
 */
export function settleVerdict({ addresses, defect, unproven }: ReviewVerdict, { facts = "" }: { facts?: string } = {}): Settled {
  if (defect) return { state: "retry", defect };
  if (!addresses) return { state: "short" };
  if (/: merged;/.test(facts)) {
    const checks = /\bnot passed\b/.test(facts) ? ", though not every check passed" : "";
    return { state: "delivered", caveat: `Done and merged${checks}; ${notChecked(unproven ?? UNUSED)}.` };
  }
  if (!unproven) return { state: "verified" };
  const line = notChecked(unproven);
  return { state: "delivered", caveat: `${line[0]!.toUpperCase()}${line.slice(1)}.` };
}

function named(value: unknown): string | null {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return !text || /^(?:none|null|nothing|n\/a|no)\.?$/i.test(text) ? null : text;
}

/** The reviewer's reply, or null when it does not answer whether the work does what he asked. Pure. */
export function readVerdict(raw: string): ReviewVerdict | null {
  try {
    const parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, unknown> | null;
    if (typeof parsed?.addresses !== "boolean") return null;
    return { addresses: parsed.addresses, defect: named(parsed.defect), unproven: named(parsed.unproven), review: named(parsed.review) ?? "" };
  } catch {
    return null;
  }
}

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

const PROOF = String.raw`(?:proof|evidence|screenshots?|pictures?|recordings?)`;
const PROOF_MISSING = new RegExp(String.raw`\b(?:no|without|missing|lacks?|lacking)\s+(?:any\s+|a\s+|the\s+)?(?:visual\s+|independent\s+|direct\s+)?${PROOF}\b|\b${PROOF}\s+(?:is|are|was|were)\s+(?:missing|absent|not\s+(?:shown|provided|attached|included|supplied))\b|^(?:i|we)?\s*(?:can(?:no|['’])t|could\s*n(?:o|['’])t|unable to)\s+(?:confirm|verify)\b`, "i");
const CUT_OFF = /\b(?:cuts? off|cut short|truncated|incomplete (?:copy|text)|(?:ends|stops) (?:mid|abruptly))\b/i;

/**
 * A named defect that is really Flyd's own limit is not the work's: proof called missing though the result carries some,
 * or an ending called cut off when Flyd cut the copy. It becomes what was not checked. Pure.
 */
export function fairVerdict(verdict: ReviewVerdict, given: { proof: boolean; cut: boolean }): ReviewVerdict {
  const { defect } = verdict;
  if (!defect || !(given.proof && PROOF_MISSING.test(defect)) && !(given.cut && CUT_OFF.test(defect))) return verdict;
  return { ...verdict, addresses: true, defect: null, unproven: verdict.unproven ?? "in real use" };
}

/** What the reviewer says of each "done when" point: one not met with its reason is a defect, one it could not check is unproven. */
function points(value: unknown): { defect: string | null; unproven: string | null } {
  const read = (Array.isArray(value) ? value : []).flatMap((item) => {
    const given = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return [{ state: String(given.state ?? ""), why: named(given.why) }];
  });
  const of = (state: string) => read.filter((item) => item.state === state).flatMap((item) => item.why ?? []).join("; ") || null;
  return { defect: of("not_met"), unproven: of("not_checked") };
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
    const each = points(parsed.points);
    return { addresses: parsed.addresses, defect: named(parsed.defect) ?? each.defect, unproven: named(parsed.unproven) ?? each.unproven, review: named(parsed.review) ?? "" };
  } catch {
    return null;
  }
}

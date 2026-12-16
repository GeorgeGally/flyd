// How a team's result travels on from the record: whole to whoever checks it, and as text (with a path to the rest) to
// the team asked to finish it. A copy Flyd had to cut says so, so nobody takes Flyd's cut for the team's gap.

/** A result is copied whole up to here; only something far longer than any real report is cut. */
export const REVIEW_COPY = 60_000;
/** A retry carries this much of the earlier result itself; the rest is at the path it names. */
export const PRIOR_COPY = 12_000;

const CUT = "[Flyd cut this copy here";

/** The text whole, or its opening and ending around a line saying what Flyd left out and where the rest is. Pure. */
export function copyOf(text: string, limit = REVIEW_COPY, path?: string): string {
  if (text.length <= limit) return text;
  const tail = Math.floor(limit / 4);
  const head = limit - tail;
  return `${text.slice(0, head)}\n${CUT}: ${text.length - limit} more characters exist between this line and the next part${path ? `; the whole result is at ${path}` : ""}. The cut is Flyd's, never a gap in the result.]\n${text.slice(-tail)}`;
}

/** Whether a copy was cut by `copyOf`. Pure. */
export function wasCut(copy: string): boolean {
  return copy.includes(CUT);
}

/** Opens the earlier result in a retry's brief; always its last part (`withoutPriorResult`). */
const PRIOR_RESULT = "Your earlier result (already on record; keep what still holds):";

/** The last part of a retry's brief: what the team sent before, as text, and where earlier replies can be read. Pure. */
export function priorResult(latest: string, path?: string, earlier: string[] = []): string {
  return [
    PRIOR_RESULT,
    copyOf(latest, PRIOR_COPY, path),
    ...(path ? [`Full record: ${path}`] : []),
    ...(earlier.length ? [`Replies before it: ${earlier.join(", ")}`] : []),
  ].join("\n");
}

/** A brief without the earlier result it quotes: what the work is asked to do, never what it already did. Pure. */
export function withoutPriorResult(brief: string): string {
  const at = brief.indexOf(PRIOR_RESULT);
  return at < 0 ? brief : brief.slice(0, at).trim();
}

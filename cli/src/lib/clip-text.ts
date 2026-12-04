// Text shortened for a card, a status line or a point: it ends where a thought ends, never on "…" and never mid-word.
// The whole text is always kept elsewhere (the original reply, the job's result), so a shortened line loses nothing.

const SENTENCE_END = /[.!?]["”')\]]*(?=\s|$)/g;
/** A word that cannot end a sentence: left hanging after a cut, it makes the line read as cut off. */
const HANGING = /[\s,;:–—-]+(?:and|or|but|plus|then|with|to|for|from|of|in|on|at|by|the|a|an|whether|as|than|that|which|who|is|are|was|were|be|it|its|so)$/i;

function endsOfSentences(text: string): number[] {
  return [...text.matchAll(SENTENCE_END)].map((match) => match.index! + match[0].length);
}

/**
 * `text` as it is when it fits `limit`. Otherwise it is cut at the last sentence end within `limit`; a first sentence
 * longer than that is kept whole up to `hardLimit`; a longer run-on is cut at its last clause break (or word) and closed
 * with a full stop. Never adds an ellipsis. Pure.
 */
export function clipAtThought(text: string, limit: number, hardLimit = Math.ceil(limit * 1.25)): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= limit) return flat;
  const ends = endsOfSentences(flat);
  const within = ends.filter((end) => end <= limit).at(-1);
  if (within) return flat.slice(0, within).trim();
  const whole = ends.find((end) => end <= hardLimit);
  if (whole) return flat.slice(0, whole).trim();
  const head = flat.slice(0, limit);
  const clause = Math.max(head.lastIndexOf(", "), head.lastIndexOf("; "), head.lastIndexOf(": "), head.lastIndexOf(" — "), head.lastIndexOf(" – "));
  let cut = clause > limit / 2 ? head.slice(0, clause) : head.lastIndexOf(" ") > limit / 2 ? head.slice(0, head.lastIndexOf(" ")) : head;
  cut = cut.replace(/[\s,;:–—-]+$/, "");
  while (HANGING.test(cut)) cut = cut.replace(HANGING, "");
  return `${cut.replace(/[.…]+$/, "")}.`;
}

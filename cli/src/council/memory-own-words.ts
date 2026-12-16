// Did George say this about himself or his people?
//
// A note about a person may be saved without asking only when his own words
// carry it: the right subject, every content word, the same yes or no, and
// nothing guessed, quoted, pasted or asked. An answer given across messages
// ("What is she called?" "Orsolya") counts when only one person can be meant.
// Flyd's side of a chat never supplies a fact, only what a short answer refers to.

export interface ChatTurn { user: string; assistant: string }

export const RELATIONS = ["wife", "husband", "partner", "girlfriend", "boyfriend", "son", "daughter", "sister", "brother", "father", "mother", "dad", "mum", "mom", "parents", "cousin", "uncle", "aunt", "niece", "nephew", "grandmother", "grandfather", "kids", "children"];
const RELATION = new Set(RELATIONS);
/** Any sign that a note is about somebody other than George. */
const SOMEONE_ELSE = new RegExp(`\\b(?:${RELATIONS.join("|")}|he|she|they|him|her|his|hers|their|friend|colleague|boss|neighbou?r|client|child|baby|ex|team|someone|somebody|roommate|flatmate|family|people)s?\\b`, "i");

const FIRST_PERSON = new Set(["i", "me", "my", "mine", "myself", "we", "us", "our", "ours"]);
/** Words that may stand between a subject and what is said about it without changing who it is about. */
const FILLER = new Set(["is", "am", "are", "was", "were", "be", "been", "being", "has", "have", "had", "having", "do", "does", "did", "not", "never", "always", "usually", "really", "also", "still", "just", "quite", "very", "a", "an", "the", "currently", "often", "sometimes", "generally", "definitely", "absolutely", "actually", "much", "so", "who", "s", "called", "named", "name", "all"]);
/** Words a note adds that carry no fact of their own. */
const NO_FACT = new Set([...FILLER, "george", "flyd", "in", "on", "at", "to", "of", "for", "and", "or", "by", "as", "it", "its", "with", "that", "this", "his", "her", "their", "he", "she", "they"]);
NO_FACT.delete("not"); NO_FACT.delete("never");
/** Said of "my X" without making X somebody else. */
const PLAIN_ADJECTIVE = new Set(["own", "dear", "lovely", "beautiful", "older", "younger", "big", "little"]);
const JOINERS = new Set(["and", "or", "then", "while", "because", "when"]);
const UNSURE = /\b(?:maybe|might|perhaps|if|unless|guess|suppose|imagine|pretend|jok(?:e|ing)|kidding|probably|possibly|wish|would(?! rather)|could|said|says|told|thinks|thought|reckons|claims|heard)\b/i;
const NEGATED = /\b(?:not|no|never|none|nobody|nothing|neither|nor|without)\b/i;
const PRONOUN = /\b(?:he|she|him|her|his|hers)\b/i;
const ASKS = /\?|\b(?:guess|what|whats|who|whos|which|where)\b/i;
const NAMING = /\b(?:call|called|name|names|named|who|whos)\b/i;
const PASTED = /^\s*(?:from|subject|sent|to|cc|date):\s|\bwrote:\s*$|forwarded message|\bunsubscribe\b|```/im;
const MAX_OWN_MESSAGE = 2_500;

const straight = (text: string): string => text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');

/** One spelling for contractions and possessives, so "I don't" and "George does not" compare. */
function plain(text: string): string {
  return straight(text)
    .replace(/\bcan(?:'t|not)\b/gi, "can not").replace(/\bwon't\b/gi, "will not").replace(/n't\b/gi, " not")
    .replace(/\b(do|does|did|is|are|was|were|has|have|had)nt\b/gi, "$1 not")
    .replace(/\bim\b/gi, "I am").replace(/\bive\b/gi, "I have")
    .replace(/'d rather\b/gi, " would rather").replace(/'(?:m|re|ve|ll|d|s)\b/gi, "");
}
const tokens = (text: string): string[] => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];
/** With commas kept: "I called my brother, Tobias was out" does not name his brother. */
const tokensAndCommas = (text: string): string[] => plain(text).match(/[\p{L}\p{N}]+|,/gu) ?? [];

/** What he wrote himself: nothing pasted, no quoted lines or passages, and only his side of a saved chat. Null when the message is somebody else's text. */
export function ownText(message: string): string | null {
  const text = straight(message);
  if (text.length > MAX_OWN_MESSAGE || PASTED.test(text)) return null;
  const lines = text.split("\n");
  const savedChat = lines.some((line) => /^\*\*Flyd\*\*/.test(line));
  return lines
    .filter((line) => !/^\s*>/.test(line) && (!savedChat || /^\*\*George\*\*/.test(line)))
    .map((line) => line.replace(/^\*\*George\*\*\s*/, "")).join("\n")
    .replace(/"[^"\n]*\s[^"\n]*"/g, " … ").trim() || null;
}

/** The statements in a message: questions, hedges and reported speech are not statements. */
export function statements(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => !/\?\s*$/.test(sentence) && !UNSURE.test(plain(sentence)))
    .flatMap((sentence) => sentence.split(/\b(?:but|although|though|whereas|except)\b|[;:…]/i))
    .map((clause) => clause.trim()).filter(Boolean);
}

const stem = (word: string): string => word.length > 3 && !word.endsWith("ss") ? word.replace(/s$/, "") : word;
const SAME_PERSON: Record<string, string> = { mum: "mother", mom: "mother", dad: "father" };
const person = (word: string): string => SAME_PERSON[word] ?? word;
/** A name must match exactly; other words may differ in ending ("restore", "restores"). */
function same(note: string, source: string): boolean {
  const a = note.toLowerCase(), b = source.toLowerCase();
  if (stem(a) === stem(b) || person(a) === person(b)) return true;
  if (note !== a || a.length < 5 || b.length < 5) return false;
  return a.slice(0, 5) === b.slice(0, 5) && Math.abs(a.length - b.length) <= 3;
}

interface Note {
  content: string[];
  /** Every word of the note, so its own small words ("in", "of") may sit between the parts. */
  all: Set<string>;
  /** Who it is about: George, "George's <thing>", or somebody named. */
  kind: "self" | "his" | "named";
  /** The word after each "George's". */
  owned: string[];
  mentionsGeorge: boolean;
  negated: boolean;
}

function readNote(text: string): Note | null {
  const note = straight(text);
  if (/^(?:he|she|they|it|his|her|their)\b/i.test(note)) return null;
  const content = tokens(note).filter((word) => !NO_FACT.has(word.toLowerCase()) && !/^(?:not|never)$/i.test(word));
  if (!content.length) return null;
  const owned = [...note.matchAll(/\bGeorge's\s+(.+)/g)].flatMap((match) =>
    tokens(match[1]!).find((word) => !NO_FACT.has(word.toLowerCase())) ?? []);
  return {
    content, owned, all: new Set(tokens(note).map((word) => word.toLowerCase()).filter((word) => !JOINERS.has(word))),
    kind: /^George's\b/.test(note) ? "his" : /^George\b/.test(note) ? "self" : "named",
    mentionsGeorge: /\bGeorge\b(?!')/.test(note.replace(/^George\b/, "")),
    negated: NEGATED.test(plain(note)),
  };
}

const places = (word: string, clause: string[]): number[] => clause.flatMap((said, index) => same(word, said) ? [index] : []);
const between = (clause: string[], a: number, b: number): string[] => clause.slice(Math.min(a, b) + 1, Math.max(a, b));
const onlyFiller = (words: string[], extra: (word: string) => boolean = () => false): boolean =>
  words.every((word) => FILLER.has(word.toLowerCase()) || extra(word));

/** "my sister", "my older sister", "I have a sister"; never "my wife's sister" or "my friend's wife". */
function isOwn(word: string, clause: string[], note: Note): boolean {
  return places(word, clause).some((at) => {
    if (/\b(?:i|we) (?:have|have got|got) (?:an?|one) $/i.test(`${clause.slice(0, at).join(" ")} `)) return true;
    for (let index = at - 1; index >= 0 && index >= at - 3; index -= 1) {
      const said = clause[index]!;
      if (/^(?:my|our)$/i.test(said)) return true;
      if (!PLAIN_ADJECTIVE.has(said.toLowerCase()) && !(note.content.some((item) => same(item, said)) && !RELATION.has(said.toLowerCase()))) return false;
    }
    return false;
  });
}

/** No other statement is joined into the stretch of words the note was taken from. */
function unbroken(content: string[], clause: string[], anchor: number): boolean {
  const at = content.map((word) => places(word, clause).sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor))[0]!);
  const span = clause.slice(Math.min(anchor, ...at), Math.max(anchor, ...at) + 1);
  const other = (word: string) => word.length >= 4 && !NO_FACT.has(word.toLowerCase()) && !JOINERS.has(word.toLowerCase()) && !content.some((item) => same(item, word));
  return !(span.some((word) => JOINERS.has(word.toLowerCase())) && span.some(other));
}

function clauseSupports(note: Note, text: string): boolean {
  const clause = tokensAndCommas(text);
  const small = (word: string) => FILLER.has(word.toLowerCase()) || (note.all.has(word.toLowerCase()) && word.length < 4);
  if (NEGATED.test(plain(text)) !== note.negated) return false;
  if (!note.content.every((word) => places(word, clause).length)) return false;
  if (!note.owned.every((word) => isOwn(word, clause, note))) return false;
  if (note.mentionsGeorge && !clause.some((word) => FIRST_PERSON.has(word.toLowerCase()))) return false;
  const [first, second] = note.content as [string, string?];
  if (note.kind === "self") {
    return places(first, clause).some((at) => {
      let subject = at - 1;
      while (subject >= 0 && small(clause[subject]!)) subject -= 1;
      return subject >= 0 && /^(?:i|we)$/i.test(clause[subject]!) && unbroken(note.content, clause, subject);
    });
  }
  if (!second) return false;
  // "Tobias is George's carpenter" may be said either way round: "my carpenter Tobias".
  const swappable = note.kind === "named" && note.owned.length > 0;
  return places(first, clause).some((subject) => places(note.kind === "named" && swappable ? note.owned[0]! : second, clause).some((said) =>
    (said > subject || swappable)
    && onlyFiller(between(clause, subject, said), (word) => /^my$/i.test(word) || small(word) || note.content.some((item) => same(item, word)))
    && unbroken(note.content, clause, subject)));
}

const relationsIn = (text: string): Set<string> => new Set(tokens(text).map((word) => word.toLowerCase()).filter((word) => RELATION.has(word)));
const only = (found: Set<string>, relation: string): boolean => found.size === 1 && found.has(relation);

/** The one relative a short answer or "she" can mean, or nothing. */
function meant(relation: string, before: readonly ChatTurn[]): boolean {
  const last = before.at(-1);
  if (!last) return false;
  const hisOwn = before.some((turn) => isOwn(relation, tokens(ownText(turn.user) ?? ""), { content: [], all: new Set(), kind: "his", owned: [], mentionsGeorge: false, negated: false }));
  if (!hisOwn) return false;
  const exchange = `${last.user}\n${last.assistant}`;
  const named = relationsIn(exchange);
  if (named.size) return only(named, relation);
  if (!PRONOUN.test(exchange)) return false;
  for (const turn of [...before].reverse()) {
    const found = relationsIn(turn.user);
    if (found.size) return only(found, relation);
  }
  return false;
}

function answerSupports(note: Note, original: string, text: string, before: readonly ChatTurn[]): boolean {
  const relation = note.owned[0]?.toLowerCase();
  if (note.kind !== "his" || !relation || !RELATION.has(relation) || note.owned.length > 1) return false;
  const rest = note.content.slice(1);
  if (!rest.length || !meant(relation, before)) return false;
  const last = before.at(-1)!;
  const exchange = `${last.user}\n${last.assistant}`;
  const short = tokens(text).length <= 6;
  return statements(text.replace(/^\s*(?:no|nope|nah|yes|yeah|yep|actually)\b[\s,.!]*/i, "")).some((said) => {
    const clause = tokens(said);
    if (NEGATED.test(plain(said)) !== note.negated || !rest.every((word) => places(word, clause).length)) return false;
    if (short && ASKS.test(exchange) && (!NAMING.test(straight(original)) || NAMING.test(exchange))
      && clause.every((word) => FILLER.has(word.toLowerCase()) || PRONOUN.test(word) || /^its?$/i.test(word) || rest.some((item) => same(item, word)))) return true;
    const start = clause.findIndex((word) => !FILLER.has(word.toLowerCase()));
    if (start < 0 || !/^(?:he|she)$/i.test(clause[start]!)) return false;
    return places(rest[0]!, clause).some((at) => at > start && onlyFiller(between(clause, start, at))) && unbroken(rest, clause, start);
  });
}

/** Whether his message, with the chat before it (oldest first), says what the note says. */
export function heSaid(note: string, message: string, before: () => readonly ChatTurn[] = () => []): boolean {
  const read = readNote(note);
  const text = ownText(message);
  if (!read || !text) return false;
  if (read.content.length >= (read.kind === "self" ? 1 : 2) && statements(text).some((clause) => clauseSupports(read, clause))) return true;
  return read.kind === "his" && answerSupports(read, note, text, before());
}

/** About George and nobody else, so even a private fact is his to have saved. */
export function aboutOnlyGeorge(note: string): boolean {
  const text = straight(note);
  return /^George\b(?!')/.test(text) && !SOMEONE_ELSE.test(text) && !/\b[A-Z][a-z]+/.test(text.slice("George".length));
}

const contentOf = (text: string): string[] => tokens(text).filter((word) => !NO_FACT.has(word.toLowerCase()));
const covers = (a: string[], b: string[]): boolean => b.every((word) => a.some((item) => same(word, item)));

/** Everything the new note says is already in this one. */
export function alreadySays(existing: string, note: string): boolean {
  return NEGATED.test(plain(existing)) === NEGATED.test(plain(note)) && covers(contentOf(existing), contentOf(note))
    && (/^George\b(?!')/.test(straight(existing)) === /^George\b(?!')/.test(straight(note)));
}

const FACT = /^(.{3,75}?)\s+(is|was|are|were|has|have|uses|prefers|likes|wants|needs|lives|works|starts|ends|costs)\s+(.+)$/;
/** A place that can hold one value at a time: where he lives, a name, a nationality. */
function slot(verb: string, value: string): string {
  if (/^(?:lives|works|starts|ends|costs)$/.test(verb)) return verb;
  if (/^(?:called|named)\b/.test(value)) return "name";
  return /^[A-Z]\p{L}+(?:an|ese|ish|ch)$/u.test(value.replace(/[.!]$/, "")) ? "nationality" : "";
}

/** Both cannot be true, as far as the wording shows. Several likes or traits of one person are not a conflict. */
export function contradicts(existing: string, note: string): boolean {
  const a = straight(existing).match(FACT), b = straight(note).match(FACT);
  const words = [contentOf(existing).filter((word) => !/^(?:not|never)$/i.test(word)), contentOf(note).filter((word) => !/^(?:not|never)$/i.test(word))] as const;
  if (NEGATED.test(plain(existing)) !== NEGATED.test(plain(note))) return covers(words[0], words[1]) || covers(words[1], words[0]);
  if (!a || !b || a[1]!.toLowerCase() !== b[1]!.toLowerCase()) return false;
  const verb = (value: string) => value.replace(/^(?:was|are|were)$/, "is").replace(/^have$/, "has");
  if (verb(a[2]!) !== verb(b[2]!) || alreadySays(existing, note) || alreadySays(note, existing)) return false;
  const [before, after] = [slot(verb(a[2]!), a[3]!), slot(verb(b[2]!), b[3]!)];
  if (before || after) return before === after;
  const value = contentOf(a[3]!);
  return contentOf(b[3]!).some((word) => value.some((item) => same(word, item)));
}

const distinct = (text: string): string[] => [...new Set((straight(text).match(/\b(?:\d[\p{L}\p{N}]*|[A-Z][\p{L}'-]+)/gu) ?? [])
  .map((word) => word.replace(/'s$/, "")).filter((word) => !/^(?:The|A|An|George)$/.test(word)))];

/**
 * One line may stand for several when it uses only their words, keeps every
 * name, number and yes or no, and (unless `related` is enough) they say much the same.
 */
export function canStandFor(merged: string, originals: readonly string[], related = false): boolean {
  const said = originals.map(contentOf);
  const text = contentOf(merged);
  if (!text.length || !covers(said.flat(), text)) return false;
  if (originals.some((item) => NEGATED.test(plain(item)) !== NEGATED.test(plain(merged)))) return false;
  const kept = new Set(tokens(merged).map((word) => word.toLowerCase()));
  if (!originals.every((item) => distinct(item).every((word) => kept.has(word.toLowerCase())))) return false;
  if (related) return true;
  return said.every((words) => {
    const shared = words.filter((word) => said[0]!.some((item) => same(word, item))).length;
    return shared / Math.max(1, Math.min(words.length, said[0]!.length)) > 0.5 || shared === Math.min(words.length, said[0]!.length);
  });
}

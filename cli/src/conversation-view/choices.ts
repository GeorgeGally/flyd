import { itemAsks, itemQuestion } from "./executive.js";
import { inFlydsVoice } from "./flyd-voice.js";
import { quoted } from "./replies.js";
import { capitalise, clip, inline, SALUTATION, sentences } from "./summaries.js";
import type { ConversationMessage } from "./types.js";

// A reply that ends by asking him something, read as a choice he can make
// with one tap: the question in a sentence, and its options. Options come
// only from the question itself, never a Yes / No it did not offer; one that
// offers a numbered set ("Want me to add all
// three?") is all of them, any one of them, or none; "A or B?" is A and B; a
// list under "Which do you want?" is one button per item. An open question
// has no options, only his own words. A list whose items are themselves
// questions ("Still waiting on you: whether to …; whether …") is not a choice
// among them: it is several questions, put to him one at a time and answered
// together. Only the reply's closing words count: a question it raised and
// answered along the way is not put to him. Pure.

export interface ChoiceStep {
  /** One question, in Flyd's words. */
  question: string;
  /** One tap each; empty when only his own words can answer. */
  options: string[];
}

export interface ReplyChoice {
  /** The question, one sentence, in Flyd's words; over several, what they are about. */
  question: string;
  /** One tap each, in order; empty when only his own words can answer, or when there are steps. */
  options: string[];
  /** Several questions asked at once: one at a time, and one reply that answers them all. */
  steps?: ChoiceStep[];
  /** The ask is "pick the ones you want": any number of the options, not just one. */
  multiple?: boolean;
  objectiveId?: string;
  expectedReportId?: string;
  /** Inert pointer to current rendered design evidence, not an option grant. */
  designReview?: { objectiveId: string };
  /** Source-fenced deterministic actions; a client label has no effect authority. */
  decisionOffer?: {
    offerKey: string;
    objectiveRevision: number;
    actions: Array<{ id: string; label: string }>;
  };
}

/** At most this many options; more is a list to read, not a choice to make. */
const MAX_OPTIONS = 6;
const OPTION_CHARS = 48;
/** A question shorter than this is read with the sentence before it. */
const SHORT_QUESTION = 40;
/** A closing sentence that asks without a question mark. */
const ASK_IMPERATIVE = /^(?:(?:please\s+)?(?:let me know|tell me|pick|choose)\b|your (?:call|decision|pick)\b)/i;
/** A question that asks which, what or how: answered by naming, never by yes or no. */
const OPEN_WORD = /^(?:which|what|how|where|when|who|whom|whose|why)\b/i;
/** Asks about a set the reply listed: "all three", "both", "these". */
const ABOUT_SET = /\b(?:all|both|these|them|each|any of|one of|which)\b/i;
/** Lead-ins that only make the question polite; the alternatives follow them. */
const LEAD_IN = /^(?:so,?\s+|then,?\s+|and\s+)?(?:do you want me to|would you like me to|want me to|should i|shall i|should we|shall we|do you want to|would you like to|do you want|would you like|do you prefer|would you prefer|prefer|is it)\s+/i;

/** A numbered option the reply listed: its number, what it is called, and all it says. */
interface Listed {
  number?: string;
  label: string;
  text: string;
}

const LIST_ITEM = /^\s*(?:(\d+)[.)]|[-*+])\s+(.*)$/;
const TABLE_ROW = /^\s*\|(.*)\|\s*$/;
const TABLE_RULE = /^\s*\|[\s:|-]*-[\s:|-]*\|?\s*$/;

/** What a listed item is called: its bold lead-in, else its first clause, short. */
export function labelOf(text: string): string {
  const bold = /^\*\*(.+?)\*\*/.exec(text.trim());
  const said = inline(bold ? bold[1]! : text).replace(/[:.]+$/, "").trim();
  const clause = bold ? said : said.split(/\s+[—–-]\s+|:\s|(?<=[a-z])\.\s/)[0]!.trim();
  return clip(capitalise(clause), OPTION_CHARS);
}

/** The cells of a Markdown table row. */
function cells(row: string): string[] {
  return TABLE_ROW.exec(row)![1]!.split("|").map((cell) => cell.trim());
}

/** The items of a list or table that runs over these lines, or [] when they are something else. */
function listed(lines: string[]): Listed[] {
  const rows = lines.filter((line) => line.trim());
  if (rows.length >= 3 && rows.every((line) => TABLE_ROW.test(line)) && TABLE_RULE.test(rows[1]!)) {
    return rows.slice(2).map((row) => {
      const [first = "", second = ""] = cells(row);
      const number = /^#?(\d+)\.?$/.exec(first)?.[1];
      const text = number ? second : first;
      return { ...(number ? { number } : {}), label: labelOf(text), text: inline(text).trim() };
    }).filter((item) => item.label);
  }
  // Top-level items only; a nested line belongs to the item above it.
  const items = rows.filter((line) => !/^\s{2,}/.test(line) || !LIST_ITEM.test(line)).map((line) => LIST_ITEM.exec(line));
  if (items.length === 0 || items.some((item) => !item)) return [];
  return items.map((item) => ({ ...(item![1] ? { number: item![1] } : {}), label: labelOf(item![2]!), text: inline(item![2]!).trim() })).filter((item) => item.label);
}

/** The reply's blocks: runs of lines between blank lines, code blocks dropped. */
function blocksOf(text: string): string[][] {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").filter((line) => line.trim()))
    .filter((block) => block.length > 0);
}

/** A block is a list, a table, a heading, or prose. */
function isListBlock(block: string[]): boolean {
  return listed(block).length > 0;
}

/** The numbered set nearest above the question: a numbered list, or a table whose rows are numbered. */
function numberedSet(blocks: string[][]): Listed[] {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const items = listed(blocks[index]!);
    if (items.length >= 2 && items.every((item) => item.number)) return items;
  }
  return [];
}

/** The closing ask: the reply's last prose sentence, or the lead-in of a list it ends on. */
function closingAsk(blocks: string[][]): { sentence: string; context: string; after: Listed[]; before: string[][] } | null {
  let end = blocks.length - 1;
  let after: Listed[] = [];
  // A reply that ends on its options: the question is the line just above them.
  if (end >= 0 && isListBlock(blocks[end]!)) {
    after = listed(blocks[end]!);
    end -= 1;
  }
  const block = blocks[end];
  if (!block) return null;
  // A lead-in on the line right above its list ("Which do you want:\n1. …") sits in the same block.
  let lines = block;
  if (after.length === 0) {
    const firstItem = block.findIndex((line) => LIST_ITEM.test(line));
    if (firstItem > 0 && listed(block.slice(firstItem)).length >= 2) {
      after = listed(block.slice(firstItem));
      lines = block.slice(0, firstItem);
    }
  }
  const last = lines.at(-1)!;
  if (/^\s*(?:#|\|)/.test(last) || LIST_ITEM.test(last)) return null;
  const said = sentences(inline(last.replace(/^\s*>\s*/, "")).replace(SALUTATION, ""));
  const sentence = (said.at(-1) ?? "").replace(SALUTATION, "").trim();
  if (!sentence) return null;
  // "A or B?" alone says nothing; the sentence before it on the same line says what about.
  const context = sentence.length < SHORT_QUESTION && said.length > 1 ? said.at(-2)!.replace(SALUTATION, "").trim() : "";
  return { sentence, context, after, before: blocks.slice(0, end) };
}

/** "Should I merge now or wait for checks?": the alternatives, when each is short. */
function alternatives(question: string): string[] {
  if (!/\?["”')\]]*$/.test(question.trim())) return [];
  if (PICK_ONES.test(question)) return [];
  const bare = question.replace(/[?:.]+$/, "").replace(LEAD_IN, "");
  if (/\bor (?:not|so|something|anything|otherwise)\b/i.test(bare)) return [];
  const parts = bare.split(/,\s*(?:or\s+)?|\s+or\s+/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 4 || parts.some((part) => part.split(/\s+/).length > 7)) return [];
  if (!/\bor\b/i.test(bare)) return [];
  return parts.map((part) => clip(capitalise(part), OPTION_CHARS));
}

/** "all three" → "Yes, all three"; "both" → "Yes, both". */
function yesToAll(question: string): string {
  const all = /\ball (two|three|four|five|six|\d+|of them)\b/i.exec(question);
  if (all) return `Yes, all ${all[1]!.toLowerCase()}`;
  return /\bboth\b/i.test(question) ? "Yes, both" : "Yes, all of them";
}

const PICK_ONES = /\b(?:pick|choose|select)\s+(?:the\s+)?ones\b|\bwhich\s+ones\b|\bany\s+of\s+(?:these|those)\b|\bas\s+many\s+as\b|\ball\s+that\s+apply\b/i;

/** One option per listed item: "Only 1: Press feedback". */
function onlyOne(item: Listed): string {
  return clip(`Only ${item.number ? `${item.number}: ` : ""}${item.label}`, OPTION_CHARS + 8);
}

/** One question as a step: the alternatives it names, else nothing to tap (he answers in his own words). */
function stepOf(text: string): ChoiceStep {
  const question = itemQuestion(text);
  const either = alternatives(question);
  if (either.length) return { question, options: either };
  return { question, options: [] };
}

/**
 * "Which do you want:" or "Do you want me to:" over a list asks him to pick; "Here's what changed:" or
 * "Next steps:" over a list is a report.
 */
function leadInAsks(sentence: string): boolean {
  if (!/:$/.test(sentence)) return false;
  const bare = sentence.replace(/:$/, " ");
  // "Which do you want:" asks; "Where things stand:" and "What changed:" are headings.
  const question = OPEN_WORD.test(bare) && QUESTION_VERB.test(bare.replace(OPEN_WORD, ""));
  return LEAD_IN.test(bare) || question || ASK_IMPERATIVE.test(bare);
}

/** The verb that makes "which/what/how…" a question to him rather than a heading. */
const QUESTION_VERB = /\b(?:you|do|does|did|should|shall|would|could|can|will|is|are|was|were)\b/i;

/** The choice a reply puts to him, or null when its closing words ask him nothing. */
export function choiceOf(text: string): ReplyChoice | null {
  const blocks = blocksOf(text);
  const ask = closingAsk(blocks);
  if (!ask) return null;
  const { sentence, context, after, before } = ask;
  // A list of questions asks, whatever its lead-in ("Still waiting on you:").
  const listAsks = after.length >= 2 && after.every((item) => itemAsks(item.text));
  const asks = /\?["”')\]]*$/.test(sentence) || ASK_IMPERATIVE.test(sentence) || (after.length >= 2 && (leadInAsks(sentence) || (listAsks && /:$/.test(sentence))));
  if (!asks) return null;
  const question = capitalise(inFlydsVoice([context, sentence.replace(/:$/, "?")].filter(Boolean).join(" ")));
  const lead = sentence.replace(LEAD_IN, "");
  // Questions listed under it are asked one at a time, not offered as answers.
  if (listAsks) {
    return { question: question.replace(/\?$/, ""), options: [], steps: after.map((item) => stepOf(item.text)) };
  }
  // Options listed under the question are the choice.
  if (after.length >= 2 && after.length <= MAX_OPTIONS) return { question, options: after.map((item) => item.label), ...(PICK_ONES.test(sentence) ? { multiple: true } : {}) };
  const either = alternatives(sentence);
  if (either.length) return { question, options: either };
  const set = numberedSet(before);
  if (OPEN_WORD.test(lead) || OPEN_WORD.test(sentence) || ASK_IMPERATIVE.test(sentence)) {
    // The set becomes buttons only when the ask is about choosing among it ("which of these", "pick the ones").
    if ((ABOUT_SET.test(sentence) || PICK_ONES.test(sentence)) && set.length >= 2 && set.length <= MAX_OPTIONS) {
      return { question, options: set.map((item) => item.label), ...(PICK_ONES.test(sentence) ? { multiple: true } : {}) };
    }
    if (PICK_ONES.test(sentence)) return null;
    return { question, options: [] };
  }
  // A yes-or-no question about a numbered set: all of it, one of it, or none.
  if (ABOUT_SET.test(sentence) && set.length >= 2 && set.length <= MAX_OPTIONS - 2) {
    return { question, options: [yesToAll(sentence), ...set.map(onlyOne), "No"] };
  }
  // Buttons come only from the question's own options: never a Yes/No it did not offer.
  return { question, options: [] };
}

/** Whether a question is put as yes or no: it names no answers of its own and asks neither which nor what. Pure. */
export function asksYesOrNo(asked: { question: string; options: string[] }): boolean {
  if (asked.options.length) return false;
  const last = sentences(asked.question).at(-1) ?? asked.question;
  return /\?["”')\]]*$/.test(last) && !OPEN_WORD.test(last) && !OPEN_WORD.test(last.replace(LEAD_IN, ""));
}

/** A note that reads as his answer to whatever was just asked: yes, no, go ahead, hold off. */
const ANSWER_LIKE = /^(?:yes|yeah|yep|yup|no|nope|nah|sure|ok(?:ay)?|go(?:\s+(?:ahead|for it))?|do it|don['’]?t|please do|approved?|agreed|both|all of them|none|neither|hold(?:\s+off)?|wait|skip(?:\s+it)?|lgtm|ship it)\b/i;

/** Whether a new message of his (not a reply in a thread) answers the question just put to him. */
function answersIt(message: ConversationMessage, choice: ReplyChoice | null): boolean {
  const said = inline(message.text).trim();
  if (ANSWER_LIKE.test(said)) return true;
  const lower = said.toLowerCase();
  return choice?.options.some((option) => lower.startsWith(option.toLowerCase())) ?? false;
}

/**
 * The reply still waiting on his choice: the newest assistant message that
 * asks him something Flyd's model did not judge routine, until he answers it.
 * His answer is his reply to it, anything he typed into the session itself,
 * or a note that reads as an answer ("yes", "go ahead", one of its options).
 * A question Flyd answered for him by one of his standing rules, unless he
 * took that back, is no longer his: of several asked at once, only the ones
 * Flyd left him stay. A note about something else does not answer it: the
 * question stays put until he does. Pure.
 */
export function openChoice(
  messages: ConversationMessage[],
  routine: (message: ConversationMessage) => boolean = () => false,
): { message: ConversationMessage; choice: ReplyChoice } | null {
  const flyds = answeredForHim(messages);
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role === "user" || routine(message)) continue;
    const asked = choiceOf(message.text);
    if (!asked) continue;
    if (answered(messages, message, asked)) return null;
    const choice = leftToHim(asked, flyds.get(choiceTarget(message)));
    return choice ? { message, choice } : null;
  }
  return null;
}

/**
 * The questions Flyd answered for him by his standing rules and he has not
 * taken back, as each answer quotes them, by the reply that asked. Pure.
 */
export function answeredForHim(messages: ConversationMessage[]): Map<string, Set<string>> {
  const answered = new Map<string, Set<string>>();
  const takenBack = new Set<string>();
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== "user" || !message.replyTo) continue;
    const asked = `${message.replyTo}\n${message.replyQuote ?? ""}`;
    if (message.undoes) takenBack.add(asked);
    else if (message.answeredFor !== undefined && !takenBack.has(asked)) answered.set(message.replyTo, (answered.get(message.replyTo) ?? new Set()).add(message.replyQuote ?? ""));
  }
  return answered;
}

/** The choice without the questions Flyd already answered for him, or null when none is left. */
function leftToHim(choice: ReplyChoice, answered: Set<string> | undefined): ReplyChoice | null {
  if (!answered?.size) return choice;
  // An answer that quotes no question answered the reply whole.
  if (answered.has("")) return null;
  const settled = (question: string) => answered.has(quoted(question));
  if (!choice.steps) return settled(choice.question) ? null : choice;
  const steps = choice.steps.filter((step) => !settled(step.question));
  if (steps.length === choice.steps.length) return choice;
  if (steps.length === 0) return null;
  return steps.length === 1 ? { question: steps[0]!.question, options: steps[0]!.options } : { ...choice, steps };
}

/**
 * Whether he has answered a reply's choice since it came: his newest reply to
 * it (unless he took Flyd's answer back), anything he typed into the session
 * itself, or a note that reads as an answer. Pure.
 */
export function answered(messages: ConversationMessage[], reply: ConversationMessage, choice: ReplyChoice): boolean {
  const target = choiceTarget(reply);
  let replied: boolean | undefined;
  for (let index = messages.length - 1; index > messages.indexOf(reply); index -= 1) {
    const message = messages[index]!;
    if (message.role !== "user") continue;
    if (message.replyTo) {
      if (message.answeredFor === undefined && message.replyTo === target && replied === undefined) replied = !message.undoes;
      continue;
    }
    // Typed into the session itself, which saw its own question: whatever he said, the session has its answer.
    if (!/^(?:note|ask):/.test(message.id)) return true;
    if (answersIt(message, choice)) return true;
  }
  return replied === true;
}

/**
 * The reply without its closing question, when the question stands alone as
 * its last paragraph: the card under the reply asks it, so Flyd's briefing
 * does not say it twice. Anything else is left as written. Pure.
 */
export function withoutClosingAsk(text: string): string {
  const paragraphs = text.trimEnd().split(/\n\s*\n/);
  const last = paragraphs.at(-1)!.trim();
  if (paragraphs.length < 2 || last.includes("\n") || LIST_ITEM.test(last) || !/\?["”')\]]*$/.test(last)) return text;
  return paragraphs.slice(0, -1).join("\n\n");
}

/** Where his answer to a reply goes: the question it answers, else the reply itself. */
export function choiceTarget(message: ConversationMessage): string {
  return message.answers ?? message.id;
}

/** The answers a decision names, the one Flyd recommends first. */
export interface NamedAnswers {
  options: string[];
  recommended?: string;
}

/** A one-word answer Flyd asks him to say ("Say merge"); anything else after "say" is not an answer to tap. */
const SAID_WORD = /^(yes|no|go|merge|ok|okay|ship|land|stop|wait|continue|proceed|approve|skip|hold|leave|retry|restart|publish|deploy|push|keep|drop|cancel)\b(?=\s*(?:$|[,;.!]|\s(?:to|so|and|if|or|now)\b))/i;
const SAID_QUOTED = /^['"‘“]([^'"‘’“”]{1,60})['"’”]/;
/** "…, or tell me to leave it unmerged", "… or say 'wait'", "yes or no": the other answer. */
const SAID_OTHER = /,?\s+or\s+(?:just\s+)?(?:(tell me to|say|reply)\s+)?/gi;
const RECOMMENDS = /\b(?:which i recommend|i recommend (?:it|that|this)|\(recommended\b|recommended\))/i;

/** The answer said right after "say"/"reply"/"tell me to": a quoted phrase, a known one-word answer, or a short clause. */
function saidAnswer(rest: string, clause: boolean): string {
  const quoted = SAID_QUOTED.exec(rest);
  if (quoted) return clip(capitalise(quoted[1]!.trim()), OPTION_CHARS);
  const word = SAID_WORD.exec(rest);
  if (word) return capitalise(word[1]!.toLowerCase());
  if (!clause) return "";
  // "tell me to leave it unmerged": the clause up to its end, when it is short.
  const said = rest.split(/[;,.!?]|\s+(?:so|because|which|and I(?:'|’)ll)\s/i)[0]!.trim();
  if (!said || OPEN_WORD.test(said) || /^(?:whether|if)\b/i.test(said) || said.split(/\s+/).length > 7) return "";
  return clip(capitalise(said), OPTION_CHARS);
}

/**
 * Flyd's own words for what he needs to do, read as the answers they name:
 * "Say merge, and I'll merge both updates; I recommend it." is Merge,
 * recommended; "Say yes to merge it, which I recommend, or tell me to leave it
 * unmerged." is Yes (recommended) and Leave it unmerged. Only a first sentence
 * that opens by telling him what to say counts; anything else (pick a design,
 * say when, decide whether) is his own words to give, and null. Pure.
 */
export function saidAnswers(text: string): NamedAnswers | null {
  const first = sentences(inline(text).trim())[0] ?? "";
  const opening = /^(?:just\s+)?(?:say|reply(?:\s+with)?|answer)\s+/i.exec(first);
  if (!opening) return null;
  const rest = first.slice(opening[0].length);
  const one = saidAnswer(rest, false);
  if (!one) return null;
  let two = "";
  let other: RegExpMatchArray | undefined;
  for (const match of rest.matchAll(SAID_OTHER)) {
    two = saidAnswer(rest.slice(match.index! + match[0].length), !!match[1]);
    if (two) { other = match; break; }
  }
  const before = other ? rest.slice(0, other.index) : rest;
  const options = two && two.toLowerCase() !== one.toLowerCase() ? [one, two] : [one];
  const recommended = RECOMMENDS.test(before) ? one : two && RECOMMENDS.test(rest.slice(other!.index!)) ? two : undefined;
  return ordered({ options, ...(recommended ? { recommended } : {}) });
}

/** The recommended answer first. */
function ordered(answers: NamedAnswers): NamedAnswers {
  const { options, recommended } = answers;
  if (!recommended || !options.includes(recommended)) return { options };
  return { options: [recommended, ...options.filter((option) => option !== recommended)], recommended };
}

/**
 * The small fixed set of answers a decision put to him names, from the first
 * of these words that names any: a question with its own options, or Flyd's
 * own "say merge" wording. An open question,
 * several questions at once, or a pick-any-number list names none: those are
 * his own words to give. Pure.
 */
export function namedAnswers(...texts: Array<string | undefined>): NamedAnswers | null {
  for (const text of texts) {
    if (!text?.trim()) continue;
    const asked = choiceOf(text);
    if (asked && !asked.steps && !asked.multiple && asked.options.length) return { options: asked.options };
    const said = saidAnswers(text);
    if (said) return said;
  }
  return null;
}

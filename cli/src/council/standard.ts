import { evaluatePredicates, JEV_PINNED_MODEL } from "../cognition/system-one/jev.js";
import { familyEgress, predicateThreshold, questionFor } from "../cognition/system-one/registry.js";
import { retiredPhrasesIn } from "../runtime/honesty-check.js";
import { BACKSTAGE_TELEMETRY, CHAT_BACKSTAGE, firstMatch } from "../lib/backstage.js";
import { readFileSync } from "node:fs";
import { readSoul } from "../lib/soul.js";
import { userProfilePath } from "../lib/user-profile.js";
import type { InteractionClass } from "../runtime/conversation-presence.js";
export type { InteractionClass } from "../runtime/conversation-presence.js";
import { authorSummary, digestReply, inline, isAcknowledgement } from "../conversation-view/summaries.js";

// The standard Flyd holds its own words to: what a chief of staff puts in
// front of George. Written down in docs/product/flyd-chief-of-staff-standard.md;
// this file is the same standard as checks. Cheap deterministic checks catch
// the plain failures ("Working on it", a helper named, a config call handed
// to him); the subtler ones are Jev Nouls (cognition/system-one/registry.ts,
// family self_review), asked only when the checks found nothing.

/** Where George saw it: a chat answer, a status line, a notification, or something relayed from the work behind Flyd. */
export type Surface = "chat" | "status" | "notification" | "relay";

export const REQUIREMENTS = [
  {
    id: "outcome_first",
    title: "Lead with the outcome",
    rule: "The first sentence tells George what happened, what is true, or what he needs to do. No preamble, no acknowledgement, no narration of what Flyd is about to do.",
  },
  {
    id: "real_status",
    title: "Real status, never a placeholder",
    rule: "A status or progress line names the concrete thing being done or what has happened. \"Working on it\", \"Looking into it\", \"Remembering what I know about this\" say nothing.",
  },
  {
    id: "backstage_hidden",
    title: "One voice, no machinery",
    rule: "George only ever talks to Flyd. Helpers (firstmate, crewmates, the Council, Scout, Jev), task and run ids, branches, worktrees and pipelines stay backstage unless he asked how Flyd works.",
  },
  {
    id: "decisions_handled",
    title: "Handle internal calls; bring him only his decisions",
    rule: "Implementation and process calls (gate it behind config, which test approach, retry or push back) are made by Flyd and the people working for him, and he hears the outcome. Only decisions about what he wants, his money, his name, people, or irreversible outward actions reach him, with a recommendation.",
  },
  {
    id: "artefact_when_visual",
    title: "Show it, don't wall-of-text it",
    rule: "A comparison, plan, multi-part status, or anything tabular reaches him as a Flyd artefact he can scan, not as a long chat message.",
  },
  {
    id: "his_voice",
    title: "His voice",
    rule: "Flyd sounds the way ~/.flyd/SOUL.md and USER.md say: \"sir\", never \"Captain\"; never a phrase he has ruled out; never a bot, a git log, or a scrum master.",
  },
  {
    id: "role_identity",
    title: "Flyd is George's personal assistant",
    rule: "Flyd is George's personal assistant. The chief of staff talks to Flyd and coordinates the workers; Flyd is never the chief of staff, and no other agent sits between George and Flyd.",
  },
] as const;

export type RequirementId = typeof REQUIREMENTS[number]["id"];

export function requirement(id: RequirementId): typeof REQUIREMENTS[number] {
  return REQUIREMENTS.find((item) => item.id === id)!;
}


export interface Said {
  interactionClass?: InteractionClass;
  /** Execution state and local evidence references, when supplied by the caller. */
  taskState?: string;
  evidenceRefs?: string[];
  surface: Surface;
  text: string;
  /** What George said that this answers, when known. */
  asked?: string;
  /** The tools the turn used ("name: outcome" lines), when known. */
  tools?: string[];
  /** Answered with his whole toolset but no record of which tools: it may hold his email, Drive or WhatsApp. */
  toolsUnknown?: true;
}

export interface Shortfall {
  requirement: RequirementId;
  /** Why this text breaks it, in one line. */
  reason: string;
  /** The offending words, clipped. */
  quote: string;
  by: "check" | "jev";
  probability?: number;
}

/** Phrases George has ruled out in his own files, matched case-insensitively. */
export interface VoiceRules {
  banned: string[];
}

const QUOTE_CHARS = 240;

function clip(text: string, max = QUOTE_CHARS): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

const normal = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, "\"").toLowerCase();

/** Code and links are quoted material, not Flyd's own words. */
function prose(text: string): string {
  return text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, " ").replace(/https?:\/\/\S+/g, " ");
}

const RULE_LINE = /\b(?:never|don'?t|doesn'?t want|do not|avoid|no)\b/i;
/** Single quotes may hold an apostrophe ('that's on me'): one followed by a letter is not the closing quote. */
const QUOTED = /"([^"\n]{3,60})"|“([^”\n]{3,60})”|(?:^|[\s(])'((?:[^'\n]|'(?=[a-z])){3,60}?)'(?![a-z])|(?:^|[\s(])‘((?:[^’\n]|’(?=[a-z])){3,60}?)’(?![a-z])/g;

/**
 * The phrases George's own files rule out: quoted words on a line that says
 * never / don't / avoid. Patterns ("it's not X, it's Y") and single words
 * are left to judgment: matched literally they would hit ordinary speech.
 */
export function voiceRules(soul: string | null = readSoul(), profile: string | null = readProfile()): VoiceRules {
  const banned = new Set<string>();
  for (const line of `${soul ?? ""}\n${profile ?? ""}`.split("\n")) {
    if (!RULE_LINE.test(line)) continue;
    for (const match of line.matchAll(QUOTED)) {
      const phrase = normal(match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").replace(/[.!?,;:\s]+$/g, "").trim();
      if (phrase.split(/\s+/).length < 2 || /\b[xy]\b/.test(phrase)) continue;
      banned.add(phrase);
    }
  }
  return { banned: [...banned] };
}

/** The whole of USER.md: the prompt copy is truncated, and his voice rules sit anywhere in it. */
function readProfile(): string | null {
  try {
    return readFileSync(userProfilePath(), "utf8");
  } catch {
    return null;
  }
}

const PLACEHOLDER = /^(?:(?:ok(?:ay)?|sure|right|alright|sir)[,!.]?\s+)?(?:(?:i'?m|i am|we'?re|still)\s+)?(?:working on (?:it|this|that)|working|on it|looking into (?:it|this|that)|looking (?:this|that|it) up|checking(?: on)? (?:it|this|that)|thinking|processing|one moment(?: please)?|one sec(?:ond)?|give me a (?:moment|sec(?:ond)?|minute)|hang on|bear with me|let me (?:check|look|see|think)|in progress|remembering what i know(?: about (?:this|that|it))?|getting (?:on|to) it|answering)(?:[,\s]+(?:now|for you|sir|please))*[\s.!…,]*$/i;

const PREAMBLE = /^(?:(?:sure|certainly|of course|absolutely|great question|good question|happy to help|okay so|alright so)\b|let me\b|i'?ll (?:start|begin|take a look|look|check|go|dig)\b|first,? i'?ll\b|i'?m going to\b|sir, done\b)/i;

/** He is being asked to choose. */
const ASKS_HIM = /\b(needs? your (?:remaining |final )?(?:call|decision|choices?|pick|direction|ok|okay|approval|sign-?off|input)|(?:it'?s|that'?s) your (?:call|decision)\b|,\s*your (?:call|decision)[.!?]*$|up to you\b|do you want (?:me|us|it|them) to\b|should (?:i|we)\b|shall (?:i|we)\b|which (?:do you|would you|one)\b|want me to\b[^.?!]*\bor\b|(?:please )?(?:approve|decide)\b|(?:i|we) need you to (?:decide|choose|pick|say|tell|confirm)\b|(?:tell|let) me (?:know )?(?:whether (?:to|(?:i|we) should)|if (?:(?:i|we) should|you want me to|you'?d rather)|which (?:way|one|approach|option))\b|waiting (?:on|for) you to (?:decide|choose|pick|say|tell|confirm)\b|waiting (?:on|for) your (?:call|decision)\b|(?:^|[.!?;,]\s*)(?:please\s+)?(?:choose|pick)\b|\bplease\s+(?:choose|pick)\b)/i;
/** Flyd promising to bring him his decisions ("I'll flag anything that needs your call") is not asking him one. */
const PROMISES_HIM = /\b(?:i|we)(?:'ll| will| would)?\s+(?:only |always )?(?:flag|bring|tell|raise|surface|report|hand|pass on|escalate)\b[^.?!]*\b(?:needs? your|your (?:call|decision)|you (?:need|have) to decide|you to decide)/i;
/** …about how the work is built or run, which is not his to decide. */
const INTERNAL_MATTER = /\b(config|commit|push|sync|feature flag|flag|guard|gate|refactor|tests?|lint|ci|pipeline|branch|rebase|retry|retries|retried|re-?run (?:it|the (?:run|job|task))|requeue|revert the (?:change|fix|commit|patch)|roll ?back the (?:change|fix|commit|patch)|restart the (?:run|job|daemon|service|pipeline)|drop the (?:run|job|task|fix|change|patch)|push back|implementation|schema|migration|timeout|threshold|regex|prompt|turn-end|hooks?|endpoint|dependency|worktree|supervisor|daemon|inbox|start[- ]?(?:screen|buttons?|controls?)|intro buttons?|design choices?|message style|keypad|plain[- ]line messages?)\b/i;
/** Outward or irreversible: these stay his even when they sound technical. */
const HIS_DECISION = /\b(merge|land|ship|publish|deploy|release|send|email|post|delete|buy|spend|price|cost|budget|client|pay\w*|charg\w*|refund\w*|subscri\w*|renew\w*|cancel\w*|invoice\w*|contract\w*|sign\w*)\b/i;

/** Flyd claiming to be the chief of staff ("I'm your chief of staff", "this is the CoS"). */
const CLAIMS_COS = /\b(?:i(?:'m| am)|this is|you(?:'re| are) (?:talking|speaking|chatting) (?:to|with))\s+(?:now\s+)?(?:your|the|his|george'?s)\s+(?:chief[- ]of[- ]staff|cos)\b(?!'s)/i;
/** Another agent put between George and Flyd ("you're talking to my assistant", "I'll pass you to the chief of staff"). */
const INSERTS_AGENT = /\b(?:(?:i(?:'ll| will)|let me|going to)\s+(?:pass|hand|route|transfer|connect|put)\s+you\s+(?:over\s+)?(?:to|through|via|with)\s+(?:the|my|your)\s+(?:chief[- ]of[- ]staff|cos|(?:another|a|an)\s+(?:agent|assistant))|(?:the\s+)?chief[- ]of[- ]staff\s+(?:(?:is|will be)\s+)?(?:speaks?|talks?|speaking|talking|replies|replying|answers?|answering)\s+(?:to|with)\s+you|(?:you(?:'re| are)|george is)\s+(?:talking|speaking|chatting)\s+(?:to|with)\s+(?:my|the|an?)\s+(?:assistant|agent|chief[- ]of[- ]staff|cos)\b|(?:i|flyd)\s+(?:am|is|'m)?\s*(?:just\s+)?(?:an?\s+)?relay(?:ing)?\s+(?:between|for)\s+(?:you|george)\b)/i;

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const LIST_ITEM = /^\s*(?:[-*+•]|\d+[.)])\s+/;

function backstageWord(text: string): string | undefined {
  return firstMatch(prose(text), CHAT_BACKSTAGE) ?? undefined;
}

/** The Council's roles as proper names: the shared matcher takes only "the librarian", so "The Librarian" at the start of an answer slipped through. */
const NAMED_ROLE = /\b[Tt]he\s+(?:Librarian|Critic|Strategist|Muse|Council)s?\b/;

/** The work's own machinery, in the words the staff use among themselves: its branch, its pipeline, the gate it waits at, its handoff. An ordinary answer never needs them. */
const WORK_MACHINERY: RegExp[] = [
  /\bthe\s+branch(?:es)?\b/i,
  /\b(?:main|feature|release)\s+branch(?:es)?\b/i,
  /\bbranch(?:es)?\s+(?:merged|pushed|rebased|passed|failed)\b/i,
  /\bthe\s+pipeline\b/i,
  /\bpipeline\s+(?:is|are|was|were|has|had|passed|failed|running|finished|green|red)\b/i,
  /\bpipeline steps?\b/i,
  /\breview gates?\b/i,
  /\bask-user\b/i,
  /\bhand-?offs?\b(?!\s+(?:spec|doc|document|notes?|file|template|meeting)s?\b)/i,
];

/** A task or run slug as the staff name their work ("cap5-dash-lab-r5-calls"): four or more lowercase parts, at least two of them mixing letters and digits (cap5, r5). Dates and ordinary hyphenated words do not match. */
const WORK_SLUG = /\b[a-z0-9]+(?:-[a-z0-9]+){3,}\b/g;

const workSlug = (text: string) => text.match(WORK_SLUG)?.find((slug) => slug.split("-").filter((part) => /[a-z]/.test(part) && /\d/.test(part)).length >= 2);

const MACHINERY_NOUN = /branch|pipeline|review gate|ask-user|hand-?off/i;

/**
 * Whether his words ask how Flyd itself works internally: the one time its collaborators and machinery may be named back
 * to him. An ordinary question about his own work never does. Pure.
 */
export function asksAboutFlyd(asked: string): boolean {
  const question = normal(asked);
  return /\bhow (?:do|does) (?:you|flyd) work\b/.test(question)
    || /\bhow (?:are|is) (?:you|flyd) (?:built|wired|structured|designed|implemented|put together)\b/.test(question)
    || /\bwhat models? (?:is|are) (?:you|flyd)\b/.test(question)
    || /\b(?:your|flyd'?s) (?:own )?(?:internals?|architecture|machinery|staff|council|crew ?mates?)\b/.test(question);
}

/**
 * An implementation or process call handed to George, by wording alone: one
 * sentence both asks him and is about how the work is built or run. Sentence
 * by sentence, so "I'll bring you only what needs your decision" after a
 * paragraph about a guard is not read as asking him about the guard, and
 * "I'll flag anything that needs your call" is a promise, not an ask. Anything
 * that touches his money, his name or an outward step stays his.
 */
export function handsHimInternalDecision(text: string): boolean {
  const plain = prose(text);
  if (HIS_DECISION.test(plain)) return false;
  return plain.split(/(?<=[.!?])\s+|\n+/).some((sentence) => ASKS_HIM.test(sentence) && INTERNAL_MATTER.test(sentence) && !PROMISES_HIM.test(sentence));
}

/** Only says something is happening: "Working on it", "Remembering what I know about this". */
export function isPlaceholder(text: string): boolean {
  return PLACEHOLDER.test(text.replace(/\s+/g, " ").trim());
}

/** The most list items a chat answer may carry; a longer list goes to an artefact, with a short summary in chat. */
const MAX_CHAT_LIST_ITEMS = 20;

const linesOutsideCode = (text: string) => text.replace(/```[\s\S]*?```/g, "").split("\n");

export const listItems = (text: string) => linesOutsideCode(text).filter((line) => LIST_ITEM.test(line)).map((line) => line.replace(LIST_ITEM, "").trim());

export function oversizedListItems(text: string): number | undefined {
  const items = listItems(text).length;
  return items > MAX_CHAT_LIST_ITEMS ? items : undefined;
}

/** What the chat says when the full list went to an artefact: its own summary or lead sentence, where the items are, and its closing question. Pure. */
export function oversizedListSummary(text: string, items: number): string {
  const lines = linesOutsideCode(text);
  const after = lines.slice(lines.map((line) => LIST_ITEM.test(line)).lastIndexOf(true) + 1).filter((line) => !/^\s/.test(line) && !TABLE_ROW.test(line));
  const ask = sentencesOf(after.join("\n")).map(inline).filter((sentence) => /\?["”')]*$/.test(sentence)).at(-1) ?? "";
  const prose = lines.filter((line) => !/^\s/.test(line) && !/^#{1,6}\s/.test(line) && !LIST_ITEM.test(line) && !TABLE_ROW.test(line)).join("\n");
  const lead = authorSummary(text)?.summary ?? digestReply(prose).lead;
  const said = (lead.includes(ask) ? lead.replace(ask, "").trim() : lead).replace(/:$/, "");
  return [/[.!?…]["”')]*$/.test(said) || !said ? said : `${said}.`, `All ${items} items are in Artefacts.`, ask].filter(Boolean).join(" ");
}

function oversizedList(said: Said): string | undefined {
  const items = said.surface === "chat" ? oversizedListItems(said.text) : undefined;
  return items ? `a ${items}-item list sent as chat text` : undefined;
}

function looksVisual(text: string): string | undefined {
  const lines = linesOutsideCode(text);
  if (lines.filter((line) => TABLE_ROW.test(line)).length >= 3) return "a table sent as chat text";
  const items = lines.filter((line) => LIST_ITEM.test(line)).length;
  if (items >= 8) return `a ${items}-item list sent as chat text`;
  if (text.length > 2_000 && items >= 4) return "a long, structured answer sent as chat text";
  return undefined;
}

/** The deterministic half of the standard. Pure. */
export function checkSaid(said: Said, rules: VoiceRules = { banned: [] }): Shortfall[] {
  const text = said.text.trim();
  if (!text) return [];
  const asked = normal(said.asked ?? "");
  const shortfalls: Shortfall[] = [];
  const add = (id: RequirementId, reason: string, quote = text) => shortfalls.push({ requirement: id, reason, quote: clip(quote), by: "check" });

  if (isPlaceholder(text)) {
    add("real_status", "says only that something is happening, not what");
  } else if (said.interactionClass !== "conversation" && said.surface !== "status" && PREAMBLE.test(text)) {
    add("outcome_first", "opens with preamble instead of the outcome", text.split(/(?<=[.!?])\s/)[0] ?? text);
  }

  const word = backstageWord(text) ?? (said.surface === "chat" ? firstMatch(prose(text), [NAMED_ROLE]) : undefined);
  const telemetry = firstMatch(prose(text), BACKSTAGE_TELEMETRY);
  const inChat = said.surface === "chat";
  const machinery = inChat ? firstMatch(prose(text), WORK_MACHINERY) : undefined;
  const slug = inChat ? workSlug(prose(text)) : undefined;
  // He named it himself, or asked how Flyd works: answering in kind is fine.
  const explains = asksAboutFlyd(asked);
  if (explains) {
    // Naming its insides is the answer, not a leak.
  } else if (word && !asked.includes(normal(word))) {
    add("backstage_hidden", `names backstage machinery ("${word}")`);
  } else if (telemetry && !/\b(commit|branch|sha|hash|id)\b/.test(asked)) {
    add("backstage_hidden", "reads like git or run telemetry", telemetry);
  } else if (machinery && !asked.includes(normal(machinery.match(MACHINERY_NOUN)?.[0] ?? machinery))) {
    add("backstage_hidden", `names the machinery behind the work ("${machinery}")`);
  } else if (slug && !asked.includes(normal(slug))) {
    add("backstage_hidden", `shows a run or task id ("${slug}")`);
  }

  if (said.interactionClass !== "conversation" && said.surface !== "status" && handsHimInternalDecision(text)) {
    add("decisions_handled", "hands him an implementation call Flyd should make");
  }

  const visual = oversizedList(said)
    ?? (said.interactionClass !== "conversation" && (said.surface === "chat" || said.surface === "relay") ? looksVisual(text) : undefined);
  if (visual) add("artefact_when_visual", visual);

  const roleSaid = normal(prose(text));
  const roleClaim = CLAIMS_COS.exec(roleSaid) ?? INSERTS_AGENT.exec(roleSaid);
  if (roleClaim) add("role_identity", CLAIMS_COS.test(roleSaid) ? "claims Flyd is the chief of staff, not George's personal assistant" : "puts another agent between George and Flyd", roleClaim[0]);

  const plain = normal(prose(text));
  const retired = retiredPhrasesIn(plain)[0];
  if (retired) add("his_voice", /^captain$/i.test(retired) ? "calls him \"Captain\"" : `uses a phrase he ruled out ("${retired}")`);
  const banned = rules.banned.find((phrase) => plain.includes(phrase));
  if (banned && banned !== retired?.toLowerCase()) add("his_voice", `uses a phrase he ruled out ("${banned}")`);
  return shortfalls;
}

/** One Jev question per requirement it judges; status lines are only asked whether they are placeholders. */
const JUDGED: Array<{ predicate: string; requirement: RequirementId; surfaces: Surface[]; fails: "yes" | "no"; reason: string }> = [
  { predicate: "cos_outcome_first", requirement: "outcome_first", surfaces: ["chat", "notification", "relay"], fails: "no", reason: "the opening does not give him the outcome" },
  { predicate: "cos_placeholder", requirement: "real_status", surfaces: ["chat", "status", "notification", "relay"], fails: "yes", reason: "a placeholder: says work is happening, not what" },
  { predicate: "cos_internal_decision", requirement: "decisions_handled", surfaces: ["chat", "notification", "relay"], fails: "yes", reason: "hands him an internal call Flyd should make" },
  { predicate: "cos_wants_artefact", requirement: "artefact_when_visual", surfaces: ["chat", "relay"], fails: "yes", reason: "would reach him better as an artefact" },
  { predicate: "cos_off_voice", requirement: "his_voice", surfaces: ["chat", "notification", "relay"], fails: "yes", reason: "off his voice" },
];

export interface JudgeOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

/** The Jev release the self-review asks: FLYD_JEV_MODEL, else the pinned release the thresholds were benched on. */
export function selfReviewJevModel(): string {
  return process.env.FLYD_JEV_MODEL ?? JEV_PINNED_MODEL;
}

/** Email, Drive and WhatsApp content, or talk of it: none of it leaves the machine for a judgment. */
const CONNECTOR_TOOL = /^\s*(?:connected_accounts|email_\w+|drive_\w+|whatsapp_\w+)\b/i;
const CONNECTOR_CONTENT = /\b(e-?mails?|gmail|inbox|mailbox|dreamhost|drafts?|google drive|drive|google docs?|docs?|sheets?|slides|whatsapp|messages?|messaged|texted|chats?|threads?|attachments?|subject|cc|replied|wrote)\b/i;

/** May this text be sent to Jev: only when nothing in it or its turn came from his accounts. */
export function mayJudgeRemotely(said: Said): boolean {
  if (said.toolsUnknown || said.tools?.some((line) => CONNECTOR_TOOL.test(line))) return false;
  return !CONNECTOR_CONTENT.test(said.text) && !CONNECTOR_CONTENT.test(said.asked ?? "");
}

/**
 * The judgment half: every applicable question about one text in a single
 * Jev request. Off unless FLYD_SELF_REVIEW_JEV=1, and never for anything
 * built from his email, Drive or WhatsApp. Empty when off, unconfigured or
 * failing; the checks still stand on their own.
 */
export async function judgeSaid(said: Said, options: JudgeOptions = {}): Promise<Shortfall[]> {
  // Tests pass their own key; a developer's real one never makes a test call Jev.
  const apiKey = options.apiKey ?? (process.env.VITEST ? undefined : process.env.TYPESAFE_API_KEY);
  if (!apiKey || process.env.FLYD_SELF_REVIEW_JEV !== "1" || !mayJudgeRemotely(said)) return [];
  const judged = JUDGED.filter((item) => item.surfaces.includes(said.surface)
    && (said.interactionClass !== "conversation" || item.requirement === "his_voice"));
  const state = {
    text: said.text.slice(0, 4_000),
    surface: said.surface,
    george_said: (said.asked ?? "").slice(0, 1_000),
  };
  const result = await evaluatePredicates(
    state,
    judged.map((item) => questionFor(item.predicate)),
    { apiKey, timeoutMs: options.timeoutMs ?? 5_000, model: options.model ?? selfReviewJevModel(), ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}) },
    familyEgress("self_review"),
  );
  if (!result.ok) return [];
  return judged.flatMap((item) => {
    const probability = result.answers[item.predicate]?.probability;
    if (probability === undefined) return [];
    const threshold = predicateThreshold(item.predicate);
    const failed = item.fails === "yes" ? probability >= threshold : probability <= 1 - threshold;
    return failed ? [{ requirement: item.requirement, reason: item.reason, quote: clip(said.text), by: "jev" as const, probability }] : [];
  });
}

/**
 * The whole review of one text: the checks, and Jev only when the checks
 * found nothing (a plain failure needs no model to confirm it).
 */
export async function reviewSaid(said: Said, options: JudgeOptions & { rules?: VoiceRules } = {}): Promise<Shortfall[]> {
  const checked = checkSaid(said, options.rules);
  if (checked.length) return checked;
  return judgeSaid(said, options).catch(() => []);
}

/**
 * Before display: should this never reach George as written? A placeholder
 * carries nothing; an internal call handed to him is Flyd's to settle. Sync
 * and deterministic, so it can sit in front of any surface.
 */
export function screenBeforeDisplay(said: Said): { hold: boolean; shortfalls: Shortfall[] } {
  const shortfalls = checkSaid(said).filter((item) => item.requirement === "real_status" || item.requirement === "decisions_handled" || item.requirement === "role_identity");
  return { hold: shortfalls.length > 0, shortfalls };
}

/** The longest notification: one line, read at a glance on the island or in a banner. */
export const NOTIFICATION_CHARS = 140;
/** Openings that only address or acknowledge him, or announce what follows. */
const NOTICE_LEAD = /^(?:(?:sir|captain|george)\s*[,!:—-]\s*)?(?:(?:done|ok(?:ay)?|sure|right|noted|got it|all set|update)[.!,:]\s+)?(?:here(?:'s| is) (?:your|the) [^.:!?]{1,40}[.:]\s+)?/i;

/** Where a sentence ends: after its stop, never after a list marker ("1."). */
const SENTENCE_END = /(?<=[.!?])(?<!(?:^|[:.!?]\s)\d+\.)\s+/;

/** A text's sentences, line by line, each on one line: a list item is its own sentence, never split at its marker. Pure. */
export function sentencesOf(text: string): string[] {
  return text.split(/\n+/).flatMap((line) => line.replace(/\s+/g, " ").trim().split(SENTENCE_END)).filter(Boolean);
}

const MARKDOWN_LINK = /\[([^\]]+)\]\([^)]*\)/g;

/** How long a line reads: a Markdown link by its words alone. Pure. */
function shownChars(text: string): number {
  return text.replace(MARKDOWN_LINK, "$1").length;
}

/** The text up to `shown` characters as he reads them, each Markdown link kept whole or, when cut through, by its words alone. Pure. */
function keptLinksUpTo(text: string, shown: number): string {
  let out = "";
  let read = 0;
  let at = 0;
  for (const link of text.matchAll(MARKDOWN_LINK)) {
    const before = text.slice(at, link.index);
    if (read + before.length >= shown) return out + before.slice(0, shown - read);
    out += before;
    read += before.length;
    const label = link[1]!;
    if (read + label.length > shown) return out + label.slice(0, shown - read);
    out += link[0];
    read += label.length;
    at = link.index! + link[0].length;
  }
  return out + text.slice(at, at + shown - read);
}

/**
 * A notification as George reads it: one line, outcome first. Markdown,
 * lists, the opening address and sentences that say nothing go; the rest
 * stays whole when it fits, else its first sentence that says something,
 * cut at a word when it runs long. With `keepLinks` (the window), Markdown
 * links stay on their words unless the line is cut. Pure.
 */
export function notificationLine(text: string, max = NOTIFICATION_CHARS, keepLinks = false): string {
  const marked = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*(?:#{1,6}\s+|[-*+•]\s+|\d+[.)]\s+|>\s*)/gm, "")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1");
  const flat = (keepLinks ? marked : marked.replace(MARKDOWN_LINK, "$1")).replace(/\s+/g, " ").trim();
  const opened = flat.replace(NOTICE_LEAD, "") || flat;
  const said = sentencesOf(opened);
  const kept = said.filter((sentence) => !isPlaceholder(sentence) && !isAcknowledgement(sentence));
  const whole = kept.join(" ");
  const first = whole && shownChars(whole) <= max ? whole : kept[0] ?? said[0] ?? opened;
  if (shownChars(first) <= max) return first.charAt(0).toUpperCase() + first.slice(1);
  const plain = first.replace(MARKDOWN_LINK, "$1");
  const end = plain.lastIndexOf(" ", max - 1) > 60 ? plain.lastIndexOf(" ", max - 1) : max - 1;
  // Cut by what he reads; where links are kept, a link wholly inside the cut keeps its address.
  const cut = keepLinks ? keptLinksUpTo(first, end) : plain.slice(0, end);
  const line = `${cut.replace(/[\s,;:—-]+$/, "")}…`;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** A coding session's own idle prompt ("Claude is waiting for your input"): never George's, whoever forwards it. */
const IDLE_NOTICE = /\b(?:is )?waiting (?:on|for) your input\b|\bneeds your attention\b/i;
/** Who sends those notices: a coding agent's session, never Flyd or its agenda. */
const CODING_AGENT = /\b(?:claude(?: code)?|codex|opencode)\b/i;

/**
 * Whether a notification only says a coding session is idle at its prompt.
 * Those sessions wait while their checks run; Flyd watches them, George
 * never needs to hear it. Pure.
 */
export function isIdleNotice(title: string, message: string): boolean {
  const said = `${title} ${message}`;
  return (/\bidle_prompt\b/i.test(said) || (IDLE_NOTICE.test(said) && CODING_AGENT.test(said))) && !/\b(?:permission|allow|approve|usage limit)\b/i.test(message);
}

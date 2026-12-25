/**
 * People: who is in George's life, read out of what Flyd already knows.
 *
 * Nothing here is a second memory. A person is a name that leads an entry in MEMORY.md's People
 * section, a bullet under USER.md's People heading, a name on a project, the full name signed
 * under a letter about George in his documents, or someone his mail import wrote a note about.
 * Someone found only in that mail is unconfirmed: they are drawn on the People page, marked as
 * from email, and reach nothing else until George keeps them. Their notes, open
 * loops, projects and Objectives are joined at read time from those stores, through the stores'
 * own effective readers, so a correction or a revoked source disappears from every People read
 * without any cleanup of its own.
 *
 * The only thing People keeps is identity George has corrected by hand (people.json): an alias, a
 * new display name, or "this is not a person". Until he corrects something, no file is written and
 * a person's id is derived from their name.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import { assertNotRealFlydHome } from "../lib/test-home-guard.js";
import { readUserProfile } from "../lib/user-profile.js";
import { memoryEntryIsStale, memoryPaths, parseMemory, readMemoryEntries, readMemorySources, type MemoryEntry } from "../council/memory-store.js";
import { projectsPath, readProjects, type Project } from "../council/projects.js";
import { listObjectives } from "../command/cos/objectives.js";
import { letterWriters, type LetterWriter } from "./document-index.js";
import { readMailPeople, type MailPerson, type MailRead } from "./mail-people.js";

export type MatchedBy = "name" | "alias" | "first-name";

export interface PersonNote {
  text: string;
  /** Local day the note was last confirmed; a profile line has none. */
  date?: string;
  source: "memory" | "profile" | "project";
  /** Where the words came from, said plainly. Never an invented citation. */
  provenance: "from your own words" | "saved note, unverified" | "your profile" | "project record";
  matchedBy: MatchedBy;
}

export interface PersonLoop {
  text: string;
  date: string;
  /** Only when the commitment's own text carries exactly one date. */
  due?: string;
  /** Not re-confirmed inside its window: shown on request, never raised proactively. */
  stale: boolean;
  matchedBy: MatchedBy;
}

export interface PersonObjective { id: string; words: string; status: string }

/** Where Flyd learned of someone, said plainly on the page. */
export type PersonSource = "your own words" | "a saved note" | "your profile" | "a project" | "a letter in your documents" | "your email";

/** What the mail import wrote about someone. Read from its notes, never from mail. */
export interface PersonEmail {
  addresses: string[];
  about: string[];
  count: number;
  first?: string;
  last?: string;
  /** George kept them. Until then they are unconfirmed and only the People page shows them. */
  confirmed: boolean;
}

export interface PersonView {
  id: string;
  name: string;
  aliases: string[];
  /** How George knows them, only when a note says so in so many words. */
  relation?: string;
  notes: PersonNote[];
  openLoops: PersonLoop[];
  projects: { id: string; name: string; status: string }[];
  objectives: PersonObjective[];
  /** Letters they signed, as paths from his documents folder. */
  letters: string[];
  /** Every kind of place they were found, in the order above. */
  from: PersonSource[];
  email?: PersonEmail;
  lastEvidence?: string;
}

/** A first name that more than one known person answers to. Nothing private is attached to either. */
export interface UnresolvedName { name: string; candidates: { id: string; name: string }[]; notes: number; /** Hidden people who answer to it too. */ others?: number }

export interface PeopleView {
  people: PersonView[];
  unresolved: UnresolvedName[];
  hidden: { id: string; name: string }[];
  /** One-word aliases a newer namesake has reopened: nobody's until George gives them again. */
  lapsed: { id: string; alias: string }[];
  /** Who each first name could mean, counted over everyone including the hidden. */
  firstNames: FirstName[];
  inventory: {
    memoryPeopleEntries: number; profilePeopleLines: number; projectPeople: number; commitments: number; attributed: number; unattributed: number;
    /** Mail-import notes read, and why any did not become someone on the page. Counts only. */
    mail?: { notes: number; people: number; shown: number; merged: number; noPerson: number; noName: number; notAName: number; sharedFirstName: number; hidden: number };
  };
}

export interface PersonRecord {
  id: string; name: string; aliases: string[]; hidden?: boolean; updated: string;
  /** George kept someone Flyd knew only from his email. */
  confirmed?: boolean;
  /** Known only from email when George corrected them: hiding them leaves everyone else's first name alone. */
  email?: boolean;
  /** For a one-word alias: who else answered to it when George gave it. Someone new reopens the question. */
  namesakes?: Record<string, string[]>;
}

/** people.json is there but cannot be read: reading it as empty would unhide people and lose corrections. */
export class PeopleRegistryError extends Error {}

export interface PeopleDeps {
  now?: Date;
  memory?: MemoryEntry[];
  sources?: Record<string, string[]>;
  profile?: string | null;
  projects?: Project[];
  objectives?: { id: string; words: string; status: string; surface?: string }[];
  registry?: PersonRecord[];
  registryPath?: string;
  writers?: LetterWriter[];
  mail?: MailRead;
  /**
   * Also everyone the mail import names that George has not kept: for the People page and its
   * corrections only. Every other reader leaves it off, so unconfirmed mail reaches no prompt.
   */
  unconfirmedEmail?: boolean;
}

export type Resolution =
  | { kind: "one"; person: PersonView; by: MatchedBy }
  | { kind: "many"; name: string; candidates: { id: string; name: string }[] }
  | { kind: "none" };

// ---- Identity George has corrected by hand

export function peoplePath(): string {
  return process.env.FLYD_PEOPLE_PATH?.trim() || join(process.env.FLYD_DIR?.trim() || FLYD_DIR, "people.json");
}

export function readPeopleRegistry(path = peoplePath()): PersonRecord[] {
  const unreadable = (): PeopleRegistryError => new PeopleRegistryError(`Your People corrections file could not be read (${path}). Fix or move it; nothing was changed.`);
  let parsed: { people?: unknown };
  try { parsed = JSON.parse(readFileSync(path, "utf8")) as { people?: unknown }; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw unreadable();
  }
  if (!parsed || !Array.isArray(parsed.people)) throw unreadable();
  const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && !!item.trim()) : [];
  return parsed.people.flatMap((item): PersonRecord[] => {
    const record = (item ?? {}) as Partial<PersonRecord>;
    if (typeof record.id !== "string" || typeof record.name !== "string" || !record.name.trim()) return [];
    const namesakes = Object.entries(record.namesakes && typeof record.namesakes === "object" ? record.namesakes : {}).map(([alias, ids]) => [alias, strings(ids)] as const);
    return [{
      id: record.id, name: record.name.trim(), aliases: strings(record.aliases),
      ...(record.hidden === true ? { hidden: true } : {}),
      ...(record.confirmed === true ? { confirmed: true } : {}),
      ...(record.email === true ? { email: true } : {}),
      ...(namesakes.length ? { namesakes: Object.fromEntries(namesakes) } : {}),
      updated: typeof record.updated === "string" ? record.updated : "",
    }];
  });
}

function writePeopleRegistry(records: PersonRecord[], path: string): void {
  assertNotRealFlydHome(path);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify({ version: 1, people: records }, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

// ---- Reading a name out of a line

const HONORIFICS = new Set(["Mr", "Mrs", "Ms", "Dr", "Prof", "Pak", "Bu", "Ibu", "Mbak", "Mas", "Bapak", "Uncle", "Aunt", "Auntie", "Cousin"]);
/** Capitalised words that open a line without being anyone's name. */
const NOT_NAMES = new Set(["The", "A", "An", "My", "His", "Her", "Their", "Our", "Your", "This", "That", "These", "Those", "He", "She", "They", "We", "I", "It",
  "George", "Flyd", "Old", "New", "Always", "Never", "When", "If", "Ask", "Do", "Don't", "No", "Not", "Everyone", "Someone", "Nobody", "People", "Family", "Friends",
  "Team", "Client", "Clients", "Partner", "Wife", "Husband", "Mum", "Mom", "Dad", "Mother", "Father", "Brother", "Sister", "Son", "Daughter", "Landlord", "Boss",
  "Accountant", "Lawyer", "Doctor", "Manager", "Friend", "Mentor", "Neighbour", "Neighbor", "Assistant", "Collaborator", "Girlfriend", "Boyfriend", "Cofounder", "Co-founder",
  "Also", "And", "But", "For", "With", "In", "On", "At"]);
// A name word starts with a capital in any script that has them and ends on a letter, so "Sarah's" is read as Sarah.
const NAME_WORD = "\\p{Lu}[\\p{L}'’-]*\\p{L}";
const NAME = `${NAME_WORD}(?:\\s+${NAME_WORD}){0,2}`;
const TITLED = `(?:(?:${[...HONORIFICS].join("|")})\\.?\\s+)?${NAME}`;
const SAYS = "is|was|has|had|works|worked|lives|lived|said|says|mentioned|wants|wanted|likes|prefers|runs|ran|owns|moved|moves|will|and|joined|left|needs|asked|knows|introduced|leads|manages|does|did|can|cannot|should|owes|helps|helped";
const LEAD = new RegExp(`^(${TITLED})(?=['’]s\\b|\\s*[:—–,(]|\\s+-\\s|\\s+(?:${SAYS})\\b)`, "u");
const ROLES = "best friend|business partner|studio partner|co-?founder|partner|wife|husband|girlfriend|boyfriend|brother|sister|mother|mum|mom|father|dad|son|daughter|friend|boss|manager|landlord|accountant|lawyer|assistant|neighbou?r|client|collaborator|mentor|cousin|uncle|aunt";
// "Son-Hee Park" is a name, not a son: a hyphen only separates a role from a name with space around it.
const ROLE_LEAD = new RegExp(`^(?:(?:my|his|george's)\\s+)?(${ROLES})(?:\\s*(?:is\\b|:|—|–)\\s*|\\s+-\\s+)`, "iu");
// Read case-sensitively, apart from the role before it: a name is capitalised, "away today" is not.
const NAME_AFTER_ROLE = new RegExp(`^(${TITLED})(?![\\p{L}])`, "u");
/** "His wife is Singaporean" says where she is from, not her name. */
const NATIONALITIES = new Set("african american argentinian asian australian austrian balinese belgian brazilian british canadian chilean chinese colombian croatian czech danish dutch egyptian english european filipino finnish french german greek hungarian indian indonesian iranian irish israeli italian japanese javanese kenyan korean lebanese malaysian mexican moroccan nigerian norwegian pakistani peruvian polish portuguese romanian russian scottish singaporean slovak spanish swedish swiss taiwanese thai turkish ukrainian vietnamese welsh zimbabwean zealander south north new".split(" "));
/** First names that are also ordinary words: they count only where the text gives a reason to read them as a name. */
const WORD_NAMES = new Set(["will", "mark", "may", "made", "rose", "art", "grace", "hope", "bill", "sue", "pat", "rob", "max", "june", "april", "sky", "joy", "dawn", "frank", "jack", "nick", "guy", "angel", "faith", "summer", "page", "chase", "drew", "wade", "lane", "dean", "ray", "gene", "bob", "don", "ken", "red", "van", "sunny", "baby", "long", "young", "rich", "bali", "sam"]);
/** Capitalised words that may follow a name without being a surname. */
const CALENDAR_WORDS = new Set(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "i"]);
/** Words that can follow a first name without starting a longer name or phrase about something else. */
const AFTER_NAME = new Set(["is", "was", "has", "had", "will", "would", "can", "said", "says", "wants", "wanted", "asked", "needs", "about", "and", "or", "on", "at", "for", "to", "the", "a", "an", "in", "with", "from", "by", "of",
  "today", "tomorrow", "tonight", "yet", "again", "back", "now", "too", "if", "when", "that", "this", "his", "her", "their", "my", "me", "i", "we", "it", "before", "after", "next", "last", "re", "soon", "later", "first"]);
/** Words that, before a lower-case first name George typed, make it read as someone. */
const BEFORE_NAME = new Set(["promise", "promised", "owe", "owed", "told", "tell", "ask", "asked", "with", "to", "for", "from", "about", "is", "was", "call", "called", "email", "emailed", "message", "messaged", "meet", "meeting", "met", "see", "saw", "and", "of", "text", "texted", "ping", "remind", "has", "did", "does", "will", "thank", "know", "knows", "on"]);
const TITLE_BEFORE = new Set(["with", "w/", "and", "&", "+", "for", "to", "meet", "call", "vs", "x"]);

/** Capitalised words that may stand before a first name without being that person's own first name. */
const LEADS_IN = new Set([...BEFORE_NAME, ...TITLE_BEFORE, ...AFTER_NAME, ...CALENDAR_WORDS, "send", "sent", "pay", "give", "show", "help", "visit", "invite", "book", "brief", "update", "chase", "follow", "follow-up", "reply", "submit", "deliver", "renew", "finish", "prepare", "draft", "share", "forward", "bring", "confirm", "check", "write", "ring", "phone", "zoom", "remember",
  "lunch", "coffee", "dinner", "breakfast", "drinks", "sync", "catchup", "catch-up", "chat", "review", "intro", "interview", "session", "walk", "planning", "hi", "hey", "thanks", "thank", "dear", "can", "should", "would", "could", "what", "who", "how", "when", "where", "why", "are", "have", "get", "got", "also", "then", "so", "but", "if"]);
const HONORIFICS_LOWER = new Set([...HONORIFICS].map((title) => title.toLowerCase()));

interface Lead { name: string; relation?: string }

const tokens = (name: string): string[] => name.split(/\s+/).filter(Boolean);
const titled = (name: string): boolean => HONORIFICS.has(tokens(name)[0]!.replace(/\.$/, "")) && tokens(name).length > 1;
/** The given name: "Chris" of "Chris Jones", "Wayan" of "Pak Wayan". */
function firstNameOf(name: string): string {
  const parts = tokens(name);
  return titled(name) ? parts[1]! : parts[0]!;
}
/** One bare word with no title: on its own it cannot tell two people apart. */
const isBare = (name: string): boolean => tokens(name).length === 1;
const tidyName = (raw: string): string => tokens(raw.replace(/['’]s$/, "")).map((part, at) => at === 0 ? part.replace(/\.$/, "") : part).join(" ");

/** The person a line is about, when its opening says so. A line that only mentions someone has no lead. */
export function leadName(text: string, notPeople: ReadonlySet<string> = new Set()): Lead | null {
  const line = typeof text === "string" ? text.trim() : "";
  const role = ROLE_LEAD.exec(line);
  const afterRole = role ? NAME_AFTER_ROLE.exec(line.slice(role[0].length))?.[1] : undefined;
  if (role && afterRole) {
    const name = tidyName(afterRole);
    if (!NOT_NAMES.has(firstNameOf(name)) && !name.toLowerCase().split(/[\s-]+/).every((word) => NATIONALITIES.has(word)) && !notPeople.has(name.toLowerCase())) return { name, relation: role[1]!.toLowerCase() };
  }
  const lead = LEAD.exec(line);
  if (!lead) return null;
  const name = tidyName(lead[1]!);
  if (NOT_NAMES.has(firstNameOf(name)) || (!titled(name) && HONORIFICS.has(tokens(name)[0]!)) || notPeople.has(name.toLowerCase())) return null;
  // "Mike (Block42) is…": the bracket is where he is from, not who he is.
  const rest = line.slice(lead[0].length).replace(/^['’]s\b/, "").trim().replace(/^\([^)]*\)\s*/, "");
  const relation = /^(?:is|was)\s+(?:(?:my|his|george's|an?|the)\s+)?(.{3,120}?)[.!?]?$/i.exec(rest)?.[1]
    ?? /^[:—–,-]\s*(.{3,120}?)[.!?]?$/.exec(rest)?.[1]
    // "runs the gallery" says who they are to him as well as "is the gallerist" does.
    ?? /^((?:runs|works|leads|manages|owns)\s.{3,110}?)[.!?]?$/.exec(rest)?.[1];
  // "is moving to Ubud" says what they are doing, not who they are.
  const describes = relation && !/^(?:not\b|\w+ing\b|going\b|coming\b|about to\b)/i.test(relation) ? relation.trim() : undefined;
  return { name, ...(describes ? { relation: describes } : {}) };
}

function personIdFor(name: string): string {
  return "p-" + createHash("sha1").update(name.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex").slice(0, 10);
}

// ---- Finding a name in text

/** memory: his curated prose, capitals as written. typed: what he typed in chat. title: a calendar title, where capitals mean nothing. */
type TextKind = "memory" | "typed" | "title";
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const compiled = new Map<string, RegExp>();
function finder(name: string, insensitive: boolean): RegExp {
  const key = (insensitive ? "i:" : "s:") + name;
  let pattern = compiled.get(key);
  if (!pattern) {
    const source = escapeRegExp(name).replace(/\s+/g, "\\s+");
    pattern = new RegExp(titled(name) ? source.replace("\\s+", "\\.?\\s+") : source, insensitive ? "giu" : "gu");
    if (compiled.size < 5000) compiled.set(key, pattern);
  }
  pattern.lastIndex = 0;
  return pattern;
}

/**
 * Whether the letters found at [start, end) are this name, and not part of another name or word.
 * A name joined to more letters by a hyphen, apostrophe, dot or @ is a different name ("Ann-Marie",
 * "ann@…"). One bare word is held to more: followed by another capitalised word it is someone
 * else's full name ("Chris Evans" is not Chris Jones), and where capitals cannot be trusted it
 * needs the words around it to read as a person.
 */
function standsAsName(text: string, start: number, end: number, value: string, kind: TextKind, single: boolean): boolean {
  const before = text.slice(0, start), after = text.slice(end), found = text.slice(start, end);
  if (/[\p{L}\p{N}]$/u.test(before) || /[\p{L}\p{N}][-'’.@_]$/u.test(before)) return false;
  if (/^[\p{L}\p{N}]/u.test(after) || /^[-@_][\p{L}\p{N}]/u.test(after) || /^['’](?!s(?![\p{L}]))\p{L}/u.test(after)) return false;
  // "SAM audio workshop" is an acronym, not Sam.
  if (kind !== "memory" && found.length > 2 && found === found.toUpperCase() && value !== value.toUpperCase() && text !== text.toUpperCase()) return false;
  if (!single) return true;
  const next = /^['’]s\b/.test(after) ? "" : (/^[\s,;:]*([^\s,;:]+)/.exec(after)?.[1] ?? "").replace(/[^\p{L}\p{N}/&+]+$/u, "");
  const previous = (/([^\s]+)[\s]*$/.exec(before)?.[1] ?? "").toLowerCase().replace(/^[^\p{L}\p{N}/&+]+|[^\p{L}\p{N}/&+]+$/gu, "");
  // "Bu Wayan" is not Pak Wayan: a title that is not part of the name found makes it someone else.
  if (HONORIFICS_LOWER.has(previous)) return false;
  // "James Jordan" is not Jordan: a capitalised word right before it, that is no ordinary lead-in, is a first name.
  const joined = /(\p{Lu}[\p{L}'’-]*)[ \t]+$/u.exec(before)?.[1];
  if (joined && !LEADS_IN.has(joined.toLowerCase())) return false;
  const surnameAfter = /^[\s,;:]*(?:van|von|de|da|del|der|den|di|le|la|al|bin)\s+(?:(?:der|den|de|la)\s+)?\p{Lu}/u.test(after);
  const nextIsSurname = surnameAfter || (/^\p{Lu}(?:\p{Ll}|['’]\p{Lu})/u.test(next) && !CALENDAR_WORDS.has(next.toLowerCase()));
  const wordy = WORD_NAMES.has(value.toLowerCase());
  if (kind === "memory") return !nextIsSurname;
  if (surnameAfter) return false;
  const nextFits = !next || AFTER_NAME.has(next.toLowerCase()) || /^\d/.test(next) || /^[/&+]$/.test(next) || CALENDAR_WORDS.has(next.toLowerCase());
  if (kind === "title") {
    // Title Case hides which word is a name: anything but a small word after it starts a phrase about something else.
    if (!nextFits) return false;
    return !wordy || TITLE_BEFORE.has(previous);
  }
  const opens = !before.trim() || /[.!?]\s*$/.test(before);
  if (found === value) {
    // He capitalised it as a name. At the start of a sentence a capital proves nothing for a word like "Will".
    if (nextIsSurname) return false;
    return !(wordy && opens);
  }
  if (wordy) return false;
  return (opens || BEFORE_NAME.has(previous)) && nextFits;
}

interface Named { id: string; value: string; by: MatchedBy }
/** A first name and everyone who answers to it: `ids` can be shown; `others` are hidden or have nothing on record. */
export interface FirstName { name: string; ids: string[]; others: number }
interface Found { people: Map<string, MatchedBy>; firsts: Map<string, FirstName> }

/**
 * Who a piece of text names. A full name or a confirmed alias names one person. A bare first name
 * is only reported, with everyone it could mean; the caller decides what a first name is worth.
 */
function namesIn(text: string, names: Named[], firsts: FirstName[], kind: TextKind): Found {
  const people = new Map<string, MatchedBy>();
  const found = new Map<string, FirstName>();
  if (typeof text !== "string" || !text) return { people, firsts: found };
  let rest = text;
  const blank = (start: number, end: number): void => { rest = rest.slice(0, start) + " ".repeat(end - start) + rest.slice(end); };
  const occurrences = (value: string, single: boolean): [number, number][] => {
    const spans: [number, number][] = [];
    const pattern = finder(value, kind !== "memory");
    for (let match = pattern.exec(rest); match; match = pattern.exec(rest)) {
      if (!match[0]) { pattern.lastIndex++; continue; }
      if (standsAsName(rest, match.index, match.index + match[0].length, value, kind, single)) spans.push([match.index, match.index + match[0].length]);
    }
    return spans;
  };
  // Longest names first, so "Chris Jones" is taken before "Chris" is considered.
  for (const entry of [...names].sort((a, b) => b.value.length - a.value.length)) {
    const spans = occurrences(entry.value, isBare(entry.value));
    if (!spans.length) continue;
    if (!people.has(entry.id)) people.set(entry.id, entry.by);
    for (const [start, end] of spans) blank(start, end);
  }
  for (const first of firsts) {
    if (occurrences(first.name, true).length) found.set(first.name.toLowerCase(), first);
  }
  return { people, firsts: found };
}

function profilePeopleLines(profile: string | null): string[] {
  if (!profile) return [];
  const lines: string[] = [];
  let inside = false;
  for (const line of profile.split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) { inside = /^people\b/i.test(heading[1]!); continue; }
    const bullet = /^\s*-\s+(.+?)\s*$/.exec(line);
    if (inside && bullet) lines.push(bullet[1]!);
  }
  return lines;
}

function defaultObjectives(): { id: string; words: string; status: string; surface?: string }[] {
  // Read only: People never opens, changes or closes an Objective.
  try {
    return listObjectives().map((objective) => ({ id: objective.id, words: objective.words, status: objective.status, surface: objective.origin?.surface }));
  } catch { return []; }
}

const oneLine = (value: string, max: number): string => value.replace(/\s+/g, " ").trim().slice(0, max);

/** Everyone Flyd can name from what it already holds, with what it holds about them. */
export function derivePeople(deps: PeopleDeps = {}): PeopleView {
  const now = deps.now ?? new Date();
  const memory = (deps.memory ?? readMemoryEntries()).filter((entry) => entry && typeof entry.text === "string" && typeof entry.section === "string");
  const sources = deps.sources ?? readMemorySources();
  let profile: string | null = null;
  if (deps.profile !== undefined) profile = deps.profile;
  else { try { profile = readUserProfile(undefined, Infinity); } catch { profile = null; } }
  // A hand-edited projects file can hold anything: one bad record must not take People down.
  const projects = (deps.projects ?? readProjects()).filter((project) => project && typeof project.name === "string" && typeof project.id === "string");
  const objectives = (deps.objectives ?? defaultObjectives()).filter((objective) => objective && typeof objective.words === "string");
  const registry = deps.registry ?? readPeopleRegistry(deps.registryPath);
  const notPeople = new Set(projects.flatMap((project) => [project.name.toLowerCase(), project.id.toLowerCase()]));

  const peopleEntries = memory.filter((entry) => entry.section.toLowerCase() === "people");
  const commitments = memory.filter((entry) => entry.section.toLowerCase() === "commitments");
  const profileLines = profilePeopleLines(profile);
  const projectNames = projects.flatMap((project) => (Array.isArray(project.people) ? project.people : [])
    .filter((person): person is string => typeof person === "string").map((person) => ({ project, raw: person })));

  // 1. Every name some line is about.
  type Evidence = { lead: Lead; note?: Omit<PersonNote, "matchedBy">; project?: Project; letter?: string; mail?: MailPerson };
  const evidence: Evidence[] = [];
  let unattributed = 0;
  for (const entry of peopleEntries) {
    const lead = leadName(entry.text, notPeople);
    if (!lead) { unattributed++; continue; }
    const sourced = (sources[entry.id] ?? []).length > 0;
    evidence.push({ lead, note: { text: entry.text, date: entry.date, source: "memory", provenance: sourced ? "from your own words" : "saved note, unverified" } });
  }
  for (const line of profileLines) {
    const lead = leadName(line, notPeople);
    if (!lead) { unattributed++; continue; }
    evidence.push({ lead, note: { text: line, source: "profile", provenance: "your profile" } });
  }
  const wholeName = new RegExp(`^(${TITLED})$`, "u");
  for (const { project, raw } of projectNames) {
    // "Mike (Block42)" names Mike; the bracket is where he is from, not part of his name.
    const match = wholeName.exec(raw.replace(/\s*\([^)]*\)\s*/g, " ").trim())?.[1];
    const name = match ? tidyName(match) : undefined;
    if (!name || NOT_NAMES.has(firstNameOf(name)) || notPeople.has(name.toLowerCase())) { unattributed++; continue; }
    evidence.push({ lead: { name }, project });
  }

  for (const writer of deps.writers ?? letterWriters()) {
    if (!notPeople.has(writer.name.toLowerCase())) evidence.push({ lead: { name: writer.name }, letter: writer.source });
  }

  // Someone the mail import wrote about joins the person of the same full name, and is someone of
  // their own otherwise. Not yet kept, they are read for the People page alone.
  const lower = (name: string): string => name.toLowerCase();
  const standing = registry.filter((record) => !record.email || record.confirmed);
  const confirmedNames = new Set(registry.filter((record) => record.confirmed && !record.hidden).flatMap((record) => [record.name, ...record.aliases]).map(lower));
  const mail: MailRead = deps.mail ?? (deps.unconfirmedEmail || confirmedNames.size ? readMailPeople() : { people: [], notes: 0, skipped: { noPerson: 0, noName: 0 } });
  const mailCount = { notAName: 0, sharedFirstName: 0, hidden: 0 };
  const knownKeys = new Set([...evidence.map((item) => lower(item.lead.name)), ...standing.flatMap((record) => [record.name, ...record.aliases]).map(lower)]);
  const bareMail = new Map<string, number>();
  for (const one of mail.people) if (isBare(one.name)) bareMail.set(lower(one.name), (bareMail.get(lower(one.name)) ?? 0) + 1);
  const weakKeys = new Set<string>();
  for (const one of mail.people) {
    const key = lower(one.name);
    // A mail header names the sender, so "George" there is a George, not a line about him.
    if ((NOT_NAMES.has(firstNameOf(one.name)) && firstNameOf(one.name) !== "George") || (!titled(one.name) && HONORIFICS.has(tokens(one.name)[0]!)) || notPeople.has(key)) { mailCount.notAName++; continue; }
    // A first name alone that anyone else goes by could be either of them: never joined on a guess.
    if (isBare(one.name) && ((bareMail.get(key) ?? 0) > 1 || (knownKeys.has(key) && !confirmedNames.has(key)))) { mailCount.sharedFirstName++; continue; }
    if (!knownKeys.has(key)) {
      if (!deps.unconfirmedEmail && !confirmedNames.has(key)) continue;
      if (!confirmedNames.has(key)) weakKeys.add(key);
    } else if (!deps.unconfirmedEmail && !confirmedNames.has(key)) continue;
    evidence.push({ lead: { name: one.name, ...(one.relation ? { relation: one.relation } : {}) }, mail: one });
  }
  const weakItem = (item: Evidence): boolean => !!item.mail && weakKeys.has(lower(item.lead.name));

  // 2. Names become people. A corrected identity wins; otherwise the name is the person.
  type Identity = { id: string; name: string; aliases: string[] };
  // A one-word alias holds only while the people who answer to it are the ones George was choosing
  // between. A new namesake makes the bare word ambiguous again.
  const fullNamed = [
    ...registry.filter((record) => !isBare(record.name)).map((record) => ({ id: record.id, name: record.name })),
    ...evidence.filter((item) => !weakItem(item) && !isBare(item.lead.name) && !registry.some((record) => [record.name, ...record.aliases].some((name) => name.toLowerCase() === item.lead.name.toLowerCase())))
      .map((item) => ({ id: personIdFor(item.lead.name), name: item.lead.name })),
  ];
  const stands = (record: PersonRecord, alias: string): boolean => !isBare(alias) || fullNamed.every((other) =>
    other.id === record.id || firstNameOf(other.name).toLowerCase() !== alias.toLowerCase() || !!record.namesakes?.[alias.toLowerCase()]?.includes(other.id));
  const visible = registry.filter((record) => !record.hidden).map((record) => ({ ...record, aliases: record.aliases.filter((alias) => stands(record, alias)) }));
  const hiddenRecords = registry.filter((record) => record.hidden);
  const hiddenNames = new Set(hiddenRecords.flatMap((record) => [record.name, ...record.aliases]).map((name) => name.toLowerCase()));
  const byName = new Map<string, Identity>();
  for (const record of visible) {
    const person = { id: record.id, name: record.name, aliases: record.aliases };
    for (const name of [record.name, ...record.aliases]) byName.set(name.toLowerCase(), person);
  }
  const registryIds = new Set(registry.map((record) => record.id));
  for (const item of evidence) {
    const key = item.lead.name.toLowerCase();
    if (hiddenNames.has(key) || byName.has(key)) continue;
    // A record that was renamed keeps its old id; a new person with that old name must not share it.
    const plain = personIdFor(item.lead.name);
    byName.set(key, { id: registryIds.has(plain) ? personIdFor(item.lead.name + " #2") : plain, name: item.lead.name, aliases: [] });
  }
  const identities = [...new Map([...byName.values()].map((person) => [person.id, person])).values()];
  // Someone known only from mail George has not kept takes no first name from anyone else.
  const strongIds = new Set(evidence.filter((item) => !weakItem(item)).flatMap((item) => byName.get(lower(item.lead.name))?.id ?? []));
  const weakIds = new Set(evidence.filter(weakItem).flatMap((item) => byName.get(lower(item.lead.name))?.id ?? []).filter((id) => !strongIds.has(id)));

  // 3. A bare first name that someone with a longer name also answers to is nobody's until George
  //    says so. Hidden people still count: hiding one Chris does not hand "Chris" to the other.
  const answersTo = (first: string, except?: string): { shown: Identity[]; others: number } => ({
    shown: identities.filter((person) => person.id !== except && !weakIds.has(person.id) && !isBare(person.name) && firstNameOf(person.name).toLowerCase() === first.toLowerCase()),
    others: hiddenRecords.filter((record) => !record.email).filter((record) => firstNameOf(record.name).toLowerCase() === first.toLowerCase() || record.aliases.some((alias) => alias.toLowerCase() === first.toLowerCase())).length,
  });
  const pending = new Map<string, { name: string; candidates: Identity[]; others: number; notes: number }>();
  const held = new Set<string>();
  for (const person of identities) {
    if (!isBare(person.name) || registryIds.has(person.id) || weakIds.has(person.id)) continue;
    const namesakes = answersTo(person.name, person.id);
    if (!namesakes.shown.length && !namesakes.others) continue;
    held.add(person.id);
    pending.set(person.name.toLowerCase(), { name: person.name, candidates: namesakes.shown, others: namesakes.others, notes: 0 });
  }
  const kept = identities.filter((person) => !held.has(person.id));
  const names: Named[] = kept.filter((person) => !(weakIds.has(person.id) && isBare(person.name))).flatMap((person) => [
    { id: person.id, value: person.name, by: "name" as const },
    ...person.aliases.map((alias) => ({ id: person.id, value: alias, by: "alias" as const })),
  ]);
  const claimed = new Set(names.map((entry) => entry.value.toLowerCase()));
  const firstNames = (shownIds: ReadonlySet<string>): FirstName[] => {
    const firsts = new Map<string, FirstName>();
    for (const person of kept) {
      if (isBare(person.name) || weakIds.has(person.id)) continue;
      const first = firstNameOf(person.name);
      // A first name George has given to someone as an alias, or that is someone's whole name, is theirs.
      if (claimed.has(first.toLowerCase())) continue;
      const entry = firsts.get(first.toLowerCase()) ?? { name: first, ids: [], others: answersTo(first).others };
      if (shownIds.has(person.id)) entry.ids.push(person.id); else entry.others++;
      firsts.set(first.toLowerCase(), entry);
    }
    return [...firsts.values()];
  };

  const views = new Map<string, PersonView>(kept.map((person) => [person.id, {
    id: person.id, name: person.name, aliases: person.aliases, notes: [], openLoops: [], projects: [], objectives: [], letters: [], from: [],
  }]));
  const SOURCES: PersonSource[] = ["your own words", "a saved note", "your profile", "a project", "a letter in your documents", "your email"];
  const found = (view: PersonView, source: PersonSource): void => {
    if (!view.from.includes(source)) view.from = [...view.from, source].sort((a, b) => SOURCES.indexOf(a) - SOURCES.indexOf(b));
  };
  let attributed = 0;
  for (const item of evidence) {
    const key = item.lead.name.toLowerCase();
    if (hiddenNames.has(key)) { if (item.mail) mailCount.hidden++; continue; }
    const identity = byName.get(key);
    if (!identity) continue;
    if (held.has(identity.id)) { pending.get(key)!.notes++; continue; }
    const view = views.get(identity.id);
    if (!view) continue;
    const matchedBy: MatchedBy = identity.name.toLowerCase() === key ? "name" : "alias";
    attributed++;
    if (item.note) {
      view.notes.push({ ...item.note, matchedBy });
      if (item.lead.relation && !view.relation) view.relation = oneLine(item.lead.relation, 120);
      found(view, item.note.source === "profile" ? "your profile" : item.note.provenance === "from your own words" ? "your own words" : "a saved note");
    }
    if (item.letter) { view.letters.push(item.letter); found(view, "a letter in your documents"); }
    if (item.project) found(view, "a project");
    if (item.project && !view.projects.some((project) => project.id === item.project!.id)) {
      view.projects.push({ id: item.project.id, name: item.project.name, status: item.project.status });
    }
    if (item.mail) {
      const one = item.mail;
      const was = view.email;
      const record = registry.find((entry) => entry.id === identity.id);
      view.email = {
        addresses: [...new Set([...(was?.addresses ?? []), ...one.emails])],
        about: [...new Set([...(was?.about ?? []), ...one.about])],
        count: (was?.count ?? 0) + one.count,
        ...((was?.first ?? one.first) ? { first: [was?.first, one.first].filter((month): month is string => !!month).sort()[0] } : {}),
        ...((was?.last ?? one.last) ? { last: [was?.last, one.last].filter((month): month is string => !!month).sort().at(-1) } : {}),
        confirmed: !!record?.confirmed || confirmedNames.has(key),
      };
      found(view, "your email");
    }
  }
  // Mail is the weakest word on how he knows someone: it fills in only where nothing else does.
  for (const item of evidence) {
    const view = item.mail && item.lead.relation ? views.get(byName.get(lower(item.lead.name))?.id ?? "") : undefined;
    if (view && !view.relation && !hiddenNames.has(lower(item.lead.name))) view.relation = oneLine(item.lead.relation!, 120);
  }

  // 4. Commitments and Objectives that name them in full, or by a name George confirmed. A bare
  //    first name attaches to nobody; it is listed for him to settle. Read, never copied.
  const everyone = new Set(kept.map((person) => person.id));
  const allFirsts = firstNames(everyone);
  for (const entry of commitments) {
    const found = namesIn(entry.text, names, allFirsts, "memory");
    const dates = [...entry.text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1]!);
    for (const [id, matchedBy] of found.people) {
      views.get(id)?.openLoops.push({ text: entry.text, date: entry.date, ...(dates.length === 1 ? { due: dates[0] } : {}), stale: memoryEntryIsStale(entry, now), matchedBy });
    }
    for (const first of found.firsts.values()) {
      const waiting = pending.get(first.name.toLowerCase()) ?? { name: first.name, candidates: kept.filter((person) => first.ids.includes(person.id)), others: first.others, notes: 0 };
      waiting.notes++;
      pending.set(first.name.toLowerCase(), waiting);
    }
  }
  for (const objective of objectives) {
    // Meeting research is a source-owned agenda Objective; its lifetime belongs to that source.
    // An initiative Objective holds a generated brief, not his words.
    if (objective.surface === "agenda" || objective.surface === "initiative" || objective.surface === "round" || !["intake", "working", "needs_george"].includes(objective.status)) continue;
    const found = namesIn(objective.words, names, [], "typed");
    for (const id of found.people.keys()) views.get(id)?.objectives.push({ id: objective.id, words: oneLine(objective.words, 160), status: objective.status });
  }

  const unkept = (view: PersonView): boolean => !!view.email && !view.email.confirmed && view.from.length === 1;
  const people = [...views.values()]
    // An identity with nothing behind it any more is not shown: a person is what Flyd can show for them.
    .filter((view) => view.notes.length || view.openLoops.length || view.projects.length || view.objectives.length || view.letters.length || view.email)
    .map((view) => {
      const dates = [...view.notes.map((note) => note.date), ...view.openLoops.map((loop) => loop.date)].filter((date): date is string => !!date).sort();
      view.notes.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      view.openLoops.sort((a, b) => Number(a.stale) - Number(b.stale) || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
      return { ...view, ...(dates.length ? { lastEvidence: dates.at(-1)! } : {}) };
    })
    // Everyone George knows first; then those known only from mail he has not kept, the most written to first.
    .sort((a, b) => Number(unkept(a)) - Number(unkept(b))
      || (unkept(a) && unkept(b) ? (b.email!.count - a.email!.count) || (b.email!.last ?? "").localeCompare(a.email!.last ?? "") : 0)
      || (b.lastEvidence ?? "").localeCompare(a.lastEvidence ?? "") || a.name.localeCompare(b.name));
  const shown = new Set(people.map((person) => person.id));
  const firsts = firstNames(shown);
  // A hidden person's other name still points at them too.
  for (const first of firsts) first.others = Math.max(first.others, answersTo(first.name).others);
  // A held bare name is a first name too: asked about, it can only mean its candidates, if it is clear which.
  for (const waiting of pending.values()) {
    if (firsts.some((first) => first.name.toLowerCase() === waiting.name.toLowerCase())) continue;
    firsts.push({ name: waiting.name, ids: waiting.candidates.filter((person) => shown.has(person.id)).map((person) => person.id), others: waiting.others + waiting.candidates.filter((person) => !shown.has(person.id)).length });
  }

  return {
    people,
    unresolved: [...pending.values()].map((waiting) => ({
      name: waiting.name, notes: waiting.notes, others: waiting.others,
      candidates: waiting.candidates.filter((person) => shown.has(person.id)).map((person) => ({ id: person.id, name: person.name })),
    })).filter((waiting) => waiting.notes > 0 && waiting.candidates.length > 0),
    hidden: hiddenRecords.map((record) => ({ id: record.id, name: record.name })),
    lapsed: registry.flatMap((record) => record.aliases.filter((alias) => !stands(record, alias)).map((alias) => ({ id: record.id, alias }))),
    firstNames: firsts,
    inventory: {
      memoryPeopleEntries: peopleEntries.length, profilePeopleLines: profileLines.length, projectPeople: projectNames.length,
      commitments: commitments.length, attributed, unattributed,
      ...(deps.unconfirmedEmail ? { mail: {
        notes: mail.notes, people: mail.people.length,
        shown: people.filter((person) => person.email).length, merged: people.filter((person) => person.email && person.from.length > 1).length,
        noPerson: mail.skipped.noPerson, noName: mail.skipped.noName, ...mailCount,
      } } : {}),
    },
  };
}

/**
 * Everyone a typed line or a calendar title names. A first name counts only when exactly one
 * person on record answers to it and nobody hidden does; otherwise it is reported as ambiguous.
 */
export function peopleNamedIn(text: string, view: PeopleView, kind: "typed" | "title" = "typed"): { people: { person: PersonView; by: MatchedBy }[]; ambiguous: UnresolvedName[] } {
  const names: Named[] = view.people.flatMap((person) => [
    { id: person.id, value: person.name, by: "name" as const },
    ...person.aliases.map((alias) => ({ id: person.id, value: alias, by: "alias" as const })),
  ]);
  const found = namesIn(text, names, view.firstNames, kind);
  const byId = new Map(view.people.map((person) => [person.id, person]));
  const people = new Map(found.people);
  const ambiguous: UnresolvedName[] = [];
  for (const first of found.firsts.values()) {
    const fresh = first.ids.filter((id) => !people.has(id));
    // Someone with that first name is already named in full: the bare name adds nobody.
    if (fresh.length < first.ids.length) continue;
    if (first.ids.length === 1 && first.others === 0) people.set(first.ids[0]!, "first-name");
    else if (first.ids.length) ambiguous.push({ name: first.name, notes: 0, others: first.others, candidates: first.ids.map((id) => ({ id, name: byId.get(id)!.name })) });
  }
  return { people: [...people.entries()].flatMap(([id, by]) => byId.has(id) ? [{ person: byId.get(id)!, by }] : []), ambiguous };
}

/** One name to one person, or an honest "more than one" or "nobody". Never a guess. */
export function resolvePerson(query: string, view: PeopleView = derivePeople()): Resolution {
  // A lone name typed as the whole question is a name whatever its capitals.
  const named = peopleNamedIn(query, view, tokens(query.trim()).length <= 3 && !/[?.!]/.test(query) ? "title" : "typed");
  if (named.people.length === 1 && !named.ambiguous.length) return { kind: "one", person: named.people[0]!.person, by: named.people[0]!.by };
  if (named.ambiguous.length) return { kind: "many", name: named.ambiguous[0]!.name, candidates: named.ambiguous[0]!.candidates };
  if (named.people.length > 1) return { kind: "many", name: query.trim(), candidates: named.people.map(({ person }) => ({ id: person.id, name: person.name })) };
  return { kind: "none" };
}

/** Titles Flyd never prepares for unasked, whoever they name. */
export const NOT_PREPARED = /\b(?:birthday|holiday|focus time|all.day|doctor|dentist|medical|therapy|hospital|clinic|surgery|funeral|court|lawyer|out of office)\b/i;

const BY_WORDS: Record<MatchedBy, string> = { "name": "", "alias": " (a name you gave for them)", "first-name": " (matched on first name only)" };

function personBlock(person: PersonView, by: MatchedBy): string {
  const lines = [`### ${person.name}${BY_WORDS[by]}`];
  lines.push(`How George knows them: ${person.relation ?? "not recorded"}`);
  for (const note of person.notes.slice(0, 4)) {
    lines.push(`- ${oneLine(note.text, 200)} [${note.provenance}${note.date ? `, noted ${note.date}` : ""}]`);
  }
  if (person.openLoops.length) {
    lines.push("Commitments on record that name them:");
    for (const loop of person.openLoops.slice(0, 4)) {
      lines.push(`- ${oneLine(loop.text, 200)} [noted ${loop.date}${loop.due ? `, date in the note ${loop.due}` : ", no date in the note"}${loop.stale ? ", not re-confirmed since: may be out of date" : ""}]`);
    }
  } else lines.push("Commitments on record that name them: none.");
  if (person.objectives.length) lines.push("Open work that names them: " + person.objectives.slice(0, 3).map((objective) => `${objective.words} (${objective.status})`).join("; "));
  if (person.projects.length) lines.push("Projects together: " + person.projects.map((project) => `${project.name} (${project.status})`).join(", "));
  if (person.letters.length) lines.push("Signed a letter on file in his documents.");
  return lines.join("\n");
}

/**
 * What this turn's prompt is told about the people George's message names. Empty unless he names
 * someone Flyd knows, so an ordinary turn costs one cheap parse and no extra context.
 */
export function peoplePromptBlock(message: string, deps: PeopleDeps = {}): string {
  if (!message.trim() || process.env.FLYD_PEOPLE === "0") return "";
  // A cheap first look, before the effective read opens the event store: does he name anyone at all?
  if (!deps.memory) {
    const paths = memoryPaths();
    const raw = existsSync(paths.memory) ? parseMemory(readFileSync(paths.memory, "utf8")) : [];
    const rough = derivePeople({ ...deps, memory: raw, sources: {}, objectives: [], projects: deps.projects ?? readProjects(projectsPath(), false) });
    const maybe = peopleNamedIn(message, rough);
    if (!maybe.people.length && !maybe.ambiguous.length) return "";
  }
  const view = derivePeople(deps);
  const named = peopleNamedIn(message, view);
  if (!named.people.length && !named.ambiguous.length) return "";
  // Two people at most, a few lines each: this rides on top of the turn's memory budget.
  const blocks = named.people.slice(0, 2).map(({ person, by }) => personBlock(person, by));
  const unsure = named.ambiguous.map((item) =>
    `"${item.name}" could be ${[...item.candidates.map((candidate) => candidate.name), ...(item.others ? ["someone else"] : [])].join(" or ")}. Ask George which one before saying anything about any of them; do not pick.`);
  return [
    "\n<people>",
    "Who George's message names, resolved from his own memory, profile and projects. For questions about who someone is or what he promised them, answer from this block. A promise that is not listed here is not on record: say so, and never infer one or a due date. Say where a note is unverified or matched on a first name only when it matters to the answer.",
    ...blocks, ...unsure,
    "</people>\n",
  ].join("\n");
}

/** Notes may be offered before a meeting only while fresh; the relationship itself does not go stale. */
export const PROACTIVE_NOTE_DAYS = 30;

/** What Flyd may say unasked before meeting someone: recent notes and commitments still in their window. */
export function prepFor(person: PersonView, now: Date): { notes: PersonNote[]; loops: PersonLoop[] } {
  const fresh = (date?: string): boolean => {
    if (!date) return false;
    const age = now.getTime() - Date.parse(date + "T00:00:00Z");
    return Number.isFinite(age) && age >= -86_400_000 && age <= PROACTIVE_NOTE_DAYS * 86_400_000;
  };
  return {
    notes: person.notes.filter((note) => note.source === "memory" && fresh(note.date)).slice(0, 3),
    loops: person.openLoops.filter((loop) => !loop.stale).slice(0, 3),
  };
}

/** The one known person a calendar title names. Two people, or a name two people share, is nobody. */
export function personInTitle(title: string, view: PeopleView): { person: PersonView; by: MatchedBy } | null {
  const named = peopleNamedIn(title, view, "title");
  return named.people.length === 1 && !named.ambiguous.length ? named.people[0]! : null;
}

// ---- Corrections George makes by hand

export type PeopleCorrection =
  | { action: "alias"; id: string; value: string }
  | { action: "unalias"; id: string; value: string }
  | { action: "hide"; id: string }
  | { action: "unhide"; id: string }
  /** Keep someone Flyd knows from his email: they are no longer unconfirmed. */
  | { action: "confirm"; id: string };

const cleanName = (value: unknown): string => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 60) : "";

/** Identity only. What is known about someone is corrected in chat, through memory's own gate. */
export function correctPerson(change: PeopleCorrection, deps: PeopleDeps = {}): { ok: true } | { ok: false; error: string } {
  const path = deps.registryPath ?? peoplePath();
  let registry: PersonRecord[];
  try { registry = deps.registry ?? readPeopleRegistry(path); }
  catch (error) { return { ok: false, error: (error as Error).message }; }
  const view = derivePeople({ ...deps, registry, unconfirmedEmail: true });
  let record = registry.find((item) => item.id === change.id);
  const shown = view.people.find((item) => item.id === change.id);
  if (!record) {
    if (!shown) return { ok: false, error: "That person is not on record any more." };
    record = { id: shown.id, name: shown.name, aliases: [...shown.aliases], updated: "", ...(shown.from.length === 1 && shown.from[0] === "your email" ? { email: true } : {}) };
    registry.push(record);
  }
  // Another person's own name can never become this person's: that would move their notes here.
  const taken = (name: string): boolean =>
    registry.some((other) => other.id !== record!.id && [other.name, ...other.aliases].some((value) => value.toLowerCase() === name.toLowerCase()))
    || view.people.some((other) => other.id !== record!.id && [other.name, ...other.aliases].some((value) => value.toLowerCase() === name.toLowerCase()));
  if (change.action === "alias") {
    const value = cleanName(change.value);
    if (value.length < 2 || !/\p{L}/u.test(value)) return { ok: false, error: "Give a name." };
    // A pronoun or an everyday word as a name would attach every line that uses it.
    if (/^(?:he|she|him|her|his|hers|they|them|me|you|i|we|us|the|and|a|an|it|my)$/i.test(value)) return { ok: false, error: `"${value}" is too common a word to be a name for one person.` };
    for (const stale of view.lapsed) {
      if (stale.id === record.id || stale.alias.toLowerCase() !== value.toLowerCase()) continue;
      const former = registry.find((item) => item.id === stale.id)!;
      former.aliases = former.aliases.filter((alias) => alias !== stale.alias);
      delete former.namesakes?.[value.toLowerCase()];
    }
    if (taken(value)) return { ok: false, error: `"${value}" already belongs to someone else. Remove it there first.` };
    if (![record.name, ...record.aliases].some((name) => name.toLowerCase() === value.toLowerCase())) record.aliases.push(value);
    if (isBare(value)) {
      record.namesakes = {
        ...record.namesakes,
        [value.toLowerCase()]: [...registry, ...view.people].filter((other) => other.id !== record!.id && !isBare(other.name) && firstNameOf(other.name).toLowerCase() === value.toLowerCase()).map((other) => other.id),
      };
    }
  } else if (change.action === "unalias") {
    record.aliases = record.aliases.filter((name) => name.toLowerCase() !== cleanName(change.value).toLowerCase());
  } else if (change.action === "hide") record.hidden = true;
  else if (change.action === "unhide") delete record.hidden;
  else if (change.action === "confirm") {
    if (!shown?.email) return { ok: false, error: "Only someone found in your email needs keeping." };
    record.confirmed = true;
  }
  else return { ok: false, error: "Unknown correction." };
  record.updated = (deps.now ?? new Date()).toISOString();
  writePeopleRegistry(registry, path);
  return { ok: true };
}

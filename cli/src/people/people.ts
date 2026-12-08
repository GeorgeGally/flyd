/**
 * People: who is in George's life, read out of what Flyd already knows.
 *
 * Nothing here is a second memory. A person is a name that leads an entry in MEMORY.md's People
 * section, a bullet under USER.md's People heading, or a name on a project. Their notes, open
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
import { readUserProfile } from "../lib/user-profile.js";
import { memoryEntryIsStale, memoryPaths, parseMemory, readMemoryEntries, readMemorySources, type MemoryEntry } from "../council/memory-store.js";
import { projectsPath, readProjects, type Project } from "../council/projects.js";
import { listObjectives } from "../command/cos/objectives.js";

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
  lastEvidence?: string;
}

/** A first name that more than one known person answers to. Nothing private is attached to either. */
export interface UnresolvedName { name: string; candidates: { id: string; name: string }[]; notes: number }

export interface PeopleView {
  people: PersonView[];
  unresolved: UnresolvedName[];
  hidden: { id: string; name: string }[];
  inventory: { memoryPeopleEntries: number; profilePeopleLines: number; projectPeople: number; commitments: number; attributed: number; unattributed: number };
}

export interface PersonRecord { id: string; name: string; aliases: string[]; hidden?: boolean; updated: string }

export interface PeopleDeps {
  now?: Date;
  memory?: MemoryEntry[];
  sources?: Record<string, string[]>;
  profile?: string | null;
  projects?: Project[];
  objectives?: { id: string; words: string; status: string; surface?: string }[];
  registry?: PersonRecord[];
  registryPath?: string;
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
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { people?: unknown };
    if (!Array.isArray(parsed.people)) return [];
    return parsed.people.flatMap((item): PersonRecord[] => {
      const record = item as Partial<PersonRecord>;
      if (typeof record.id !== "string" || typeof record.name !== "string" || !record.name.trim()) return [];
      return [{
        id: record.id, name: record.name.trim(),
        aliases: Array.isArray(record.aliases) ? record.aliases.filter((alias): alias is string => typeof alias === "string" && !!alias.trim()) : [],
        ...(record.hidden === true ? { hidden: true } : {}),
        updated: typeof record.updated === "string" ? record.updated : "",
      }];
    });
  } catch { return []; }
}

function writePeopleRegistry(records: PersonRecord[], path: string): void {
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
  "Team", "Client", "Clients", "Partner", "Wife", "Husband", "Mum", "Mom", "Dad", "Brother", "Sister", "Son", "Daughter", "Landlord", "Boss", "Also", "And", "But", "For", "With", "In", "On", "At"]);
const NAME_WORD = "[A-Z][\\p{L}'’-]*[\\p{L}]";
const NAME = `${NAME_WORD}(?:\\s+${NAME_WORD}){0,2}`;
const SAYS = "is|was|has|had|works|worked|lives|lived|said|says|mentioned|wants|wanted|likes|prefers|runs|ran|owns|moved|moves|will|and|joined|left|needs|asked|knows|introduced|leads|manages|does|did|can|cannot|should|owes|helps|helped";
const LEAD = new RegExp(`^(?:(${[...HONORIFICS].join("|")})\\.?\\s+)?(${NAME})(?=['’]s\\b|\\s*[:—–,(]|\\s+-\\s|\\s+(?:${SAYS})\\b)`, "u");
const ROLES = "best friend|business partner|co-?founder|partner|wife|husband|girlfriend|boyfriend|brother|sister|mother|mum|mom|father|dad|son|daughter|friend|boss|manager|landlord|accountant|lawyer|assistant|neighbou?r|client|collaborator|mentor|cousin|uncle|aunt|studio partner";
const ROLE_LEAD = new RegExp(`^(?:(?:my|his|george's)\\s+)?(${ROLES})\\s*(?:is|:|—|–|-)\\s*`, "iu");
// Read case-sensitively, apart from the role before it: a name is capitalised, "away today" is not.
const NAME_AFTER_ROLE = new RegExp(`^(?:(?:${[...HONORIFICS].join("|")})\\.?\\s+)?(${NAME})(?![\\p{L}])`, "u");
/** First names that are also ordinary words: in typed chat they count only when capitalised. */
const WORD_NAMES = new Set(["will", "mark", "may", "made", "rose", "art", "grace", "hope", "bill", "sue", "pat", "rob", "max", "june", "april", "sky", "joy", "dawn", "frank", "jack", "nick", "guy", "angel", "faith", "summer", "page", "chase", "drew", "wade", "lane", "dean", "ray", "gene", "bob", "don", "ken", "rich", "red", "van", "sunny", "baby"]);

interface Lead { name: string; relation?: string }

/** The person a line is about, when its opening says so. A line that only mentions someone has no lead. */
export function leadName(text: string, notPeople: ReadonlySet<string> = new Set()): Lead | null {
  const line = text.trim();
  const role = ROLE_LEAD.exec(line);
  const afterRole = role ? NAME_AFTER_ROLE.exec(line.slice(role[0].length))?.[1] : undefined;
  if (role && afterRole && !NOT_NAMES.has(afterRole.split(/\s+/)[0]!)) {
    return { name: afterRole.trim(), relation: role[1]!.toLowerCase() };
  }
  const lead = LEAD.exec(line);
  if (!lead) return null;
  const name = lead[2]!.trim();
  const first = name.split(/\s+/)[0]!;
  if (NOT_NAMES.has(first) || HONORIFICS.has(first) || notPeople.has(name.toLowerCase())) return null;
  const rest = line.slice(lead[0].length).replace(/^['’]s\b/, "").trim();
  const relation = /^(?:is|was)\s+(?:(?:my|his|george's|an?|the)\s+)?(.{3,120}?)[.!?]?$/i.exec(rest)?.[1]
    ?? /^[:—–,(-]\s*(.{3,120}?)[).!?]?$/.exec(rest)?.[1]
    // "runs the gallery" says who they are to him as well as "is the gallerist" does.
    ?? /^((?:runs|works|leads|manages|owns)\s.{3,110}?)[.!?]?$/.exec(rest)?.[1];
  // "is moving to Ubud" says what they are doing, not who they are.
  const describes = relation && !/^(?:not\b|\w+ing\b|going\b|coming\b|about to\b)/i.test(relation) ? relation.trim() : undefined;
  return { name, ...(describes ? { relation: describes } : {}) };
}

function personIdFor(name: string): string {
  return "p-" + createHash("sha1").update(name.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex").slice(0, 10);
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function wholeName(name: string, flags: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, flags);
}

interface Known { id: string; name: string; names: { value: string; by: MatchedBy }[] }

interface Mentions { people: Map<string, MatchedBy>; ambiguous: Map<string, string[]> }

/**
 * Who a piece of text names. A full name or an alias names one person. A bare first name names a
 * person only when exactly one known person answers to it; otherwise it is reported as ambiguous
 * and attached to nobody. `typed` is for words George typed or a calendar title, where capitals
 * cannot be trusted.
 */
function mentionsIn(text: string, known: Known[], typed = false): Mentions {
  const people = new Map<string, MatchedBy>();
  const ambiguous = new Map<string, string[]>();
  let rest = text;
  const flags = typed ? "iu" : "u";
  // Longest names first, so "Chris Jones" is taken before "Chris" is considered.
  const full = known.flatMap((person) => person.names.map((name) => ({ person, ...name })))
    .sort((a, b) => b.value.length - a.value.length);
  for (const entry of full) {
    const single = !/\s/.test(entry.value);
    const pattern = wholeName(entry.value, single && typed && WORD_NAMES.has(entry.value.toLowerCase()) ? "u" : flags);
    if (!pattern.test(rest)) continue;
    if (!people.has(entry.person.id)) people.set(entry.person.id, entry.by);
    rest = rest.replace(new RegExp(pattern.source, pattern.flags + "g"), " ");
  }
  const byFirst = new Map<string, Known[]>();
  for (const person of known) {
    const parts = person.name.split(/\s+/);
    if (parts.length < 2) continue;
    const first = parts[0]!;
    byFirst.set(first.toLowerCase(), [...(byFirst.get(first.toLowerCase()) ?? []), person]);
  }
  for (const [first, candidates] of byFirst) {
    const display = candidates[0]!.name.split(/\s+/)[0]!;
    const pattern = wholeName(display, typed && !WORD_NAMES.has(first) ? "iu" : "u");
    if (!pattern.test(rest)) continue;
    const fresh = candidates.filter((person) => !people.has(person.id));
    if (candidates.length === 1) { if (fresh.length) people.set(fresh[0]!.id, "first-name"); }
    // Someone with that first name is already named in full: the bare name adds nobody.
    else if (fresh.length === candidates.length) ambiguous.set(display, candidates.map((person) => person.id));
  }
  return { people, ambiguous };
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
  const memory = deps.memory ?? readMemoryEntries();
  const sources = deps.sources ?? readMemorySources();
  let profile: string | null = null;
  if (deps.profile !== undefined) profile = deps.profile;
  else { try { profile = readUserProfile(undefined, Infinity); } catch { profile = null; } }
  const projects = deps.projects ?? readProjects();
  const objectives = deps.objectives ?? defaultObjectives();
  const registry = deps.registry ?? readPeopleRegistry(deps.registryPath);
  const notPeople = new Set(projects.flatMap((project) => [project.name.toLowerCase(), project.id.toLowerCase()]));

  const peopleEntries = memory.filter((entry) => entry.section.toLowerCase() === "people");
  const commitments = memory.filter((entry) => entry.section.toLowerCase() === "commitments");
  const profileLines = profilePeopleLines(profile);
  const projectNames = projects.flatMap((project) => project.people.map((person) => ({ project, raw: person })));

  // 1. Every name some line is about.
  type Evidence = { lead: Lead; note?: Omit<PersonNote, "matchedBy">; project?: Project };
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
  for (const { project, raw } of projectNames) {
    // "Mike (Block42)" names Mike; the bracket is where he is from, not part of his name.
    const cleaned = raw.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    const name = new RegExp(`^(?:(?:${[...HONORIFICS].join("|")})\\.?\\s+)?(${NAME})$`, "u").exec(cleaned)?.[1];
    if (!name || NOT_NAMES.has(name.split(/\s+/)[0]!) || notPeople.has(name.toLowerCase())) { unattributed++; continue; }
    evidence.push({ lead: { name }, project });
  }

  // 2. Names become people. A corrected identity wins; otherwise the name is the person.
  const visible = registry.filter((record) => !record.hidden);
  const hiddenNames = new Set(registry.filter((record) => record.hidden).flatMap((record) => [record.name, ...record.aliases]).map((name) => name.toLowerCase()));
  const byName = new Map<string, { id: string; name: string; aliases: string[] }>();
  for (const record of visible) {
    const person = { id: record.id, name: record.name, aliases: record.aliases };
    for (const name of [record.name, ...record.aliases]) byName.set(name.toLowerCase(), person);
  }
  for (const item of evidence) {
    const key = item.lead.name.toLowerCase();
    if (hiddenNames.has(key) || byName.has(key)) continue;
    byName.set(key, { id: personIdFor(item.lead.name), name: item.lead.name, aliases: [] });
  }
  const identities = [...new Map([...byName.values()].map((person) => [person.id, person])).values()];

  // 3. A bare first name folds into the one person it can mean, or stays unresolved.
  const multi = identities.filter((person) => /\s/.test(person.name));
  const foldInto = new Map<string, string>();
  const unresolvedNames = new Map<string, { id: string; name: string }[]>();
  for (const person of identities) {
    if (/\s/.test(person.name) || registry.some((record) => record.id === person.id)) continue;
    const candidates = multi.filter((other) => other.name.split(/\s+/)[0]!.toLowerCase() === person.name.toLowerCase());
    if (candidates.length === 1) foldInto.set(person.id, candidates[0]!.id);
    else if (candidates.length > 1) unresolvedNames.set(person.id, candidates.map((other) => ({ id: other.id, name: other.name })));
  }
  const kept = identities.filter((person) => !foldInto.has(person.id) && !unresolvedNames.has(person.id));
  const known: Known[] = kept.map((person) => ({
    id: person.id, name: person.name,
    names: [{ value: person.name, by: "name" as const }, ...person.aliases.map((alias) => ({ value: alias, by: "alias" as const }))],
  }));

  const views = new Map<string, PersonView>(kept.map((person) => [person.id, {
    id: person.id, name: person.name, aliases: person.aliases, notes: [], openLoops: [], projects: [], objectives: [],
  }]));
  const unresolvedCount = new Map<string, number>();
  let attributed = 0;
  for (const item of evidence) {
    const key = item.lead.name.toLowerCase();
    if (hiddenNames.has(key)) continue;
    const identity = byName.get(key);
    if (!identity) continue;
    if (unresolvedNames.has(identity.id)) { unresolvedCount.set(identity.id, (unresolvedCount.get(identity.id) ?? 0) + 1); continue; }
    const folded = foldInto.get(identity.id);
    const view = views.get(folded ?? identity.id);
    if (!view) continue;
    const matchedBy: MatchedBy = folded ? "first-name" : identity.name.toLowerCase() === key ? "name" : "alias";
    attributed++;
    if (item.note) {
      view.notes.push({ ...item.note, matchedBy });
      // Only a line that names them outright says who they are.
      if (item.lead.relation && !view.relation && matchedBy !== "first-name") view.relation = oneLine(item.lead.relation, 120);
    }
    if (item.project && !view.projects.some((project) => project.id === item.project!.id)) {
      view.projects.push({ id: item.project.id, name: item.project.name, status: item.project.status });
    }
  }

  // 4. Commitments and Objectives that name them. Read, never copied.
  for (const entry of commitments) {
    const found = mentionsIn(entry.text, known);
    const dates = [...entry.text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1]!);
    for (const [id, matchedBy] of found.people) {
      views.get(id)?.openLoops.push({ text: entry.text, date: entry.date, ...(dates.length === 1 ? { due: dates[0] } : {}), stale: memoryEntryIsStale(entry, now), matchedBy });
    }
  }
  for (const objective of objectives) {
    // Meeting research is a source-owned agenda Objective; its lifetime belongs to that source.
    // An initiative Objective holds a generated brief, not his words.
    if (objective.surface === "agenda" || objective.surface === "initiative" || !["intake", "working", "needs_george"].includes(objective.status)) continue;
    const found = mentionsIn(objective.words, known, true);
    for (const id of found.people.keys()) views.get(id)?.objectives.push({ id: objective.id, words: oneLine(objective.words, 160), status: objective.status });
  }

  const people = [...views.values()]
    // An identity with nothing behind it any more is not shown: a person is what Flyd can show for them.
    .filter((view) => view.notes.length || view.openLoops.length || view.projects.length || view.objectives.length)
    .map((view) => {
      const dates = [...view.notes.map((note) => note.date), ...view.openLoops.map((loop) => loop.date)].filter((date): date is string => !!date).sort();
      view.notes.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      view.openLoops.sort((a, b) => Number(a.stale) - Number(b.stale) || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
      return { ...view, ...(dates.length ? { lastEvidence: dates.at(-1)! } : {}) };
    })
    .sort((a, b) => (b.lastEvidence ?? "").localeCompare(a.lastEvidence ?? "") || a.name.localeCompare(b.name));

  return {
    people,
    unresolved: [...unresolvedNames.entries()].map(([id, candidates]) => ({
      name: identities.find((person) => person.id === id)!.name, candidates, notes: unresolvedCount.get(id) ?? 0,
    })),
    hidden: registry.filter((record) => record.hidden).map((record) => ({ id: record.id, name: record.name })),
    inventory: {
      memoryPeopleEntries: peopleEntries.length, profilePeopleLines: profileLines.length, projectPeople: projectNames.length,
      commitments: commitments.length, attributed, unattributed,
    },
  };
}

function knownFrom(view: PeopleView): Known[] {
  return view.people.map((person) => ({
    id: person.id, name: person.name,
    names: [{ value: person.name, by: "name" as const }, ...person.aliases.map((alias) => ({ value: alias, by: "alias" as const }))],
  }));
}

/** Everyone a typed line or a calendar title names, and every name in it that could be more than one person. */
export function peopleNamedIn(text: string, view: PeopleView): { people: { person: PersonView; by: MatchedBy }[]; ambiguous: UnresolvedName[] } {
  const found = mentionsIn(text, knownFrom(view), true);
  const ambiguous: UnresolvedName[] = [...found.ambiguous.entries()].map(([name, ids]) => ({
    name, candidates: ids.map((id) => ({ id, name: view.people.find((person) => person.id === id)!.name })), notes: 0,
  }));
  // A first name George has only ever written bare, and that two people share, is ambiguous too.
  for (const unresolved of view.unresolved) {
    if (!ambiguous.some((item) => item.name.toLowerCase() === unresolved.name.toLowerCase())
      && wholeName(unresolved.name, WORD_NAMES.has(unresolved.name.toLowerCase()) ? "u" : "iu").test(text)
      && !unresolved.candidates.some((candidate) => found.people.has(candidate.id))) ambiguous.push(unresolved);
  }
  return {
    people: [...found.people.entries()].map(([id, by]) => ({ person: view.people.find((person) => person.id === id)!, by })),
    ambiguous,
  };
}

/** One name to one person, or an honest "more than one" or "nobody". Never a guess. */
export function resolvePerson(query: string, view: PeopleView = derivePeople()): Resolution {
  const named = peopleNamedIn(query, view);
  if (named.people.length === 1 && !named.ambiguous.length) return { kind: "one", person: named.people[0]!.person, by: named.people[0]!.by };
  if (named.ambiguous.length) return { kind: "many", name: named.ambiguous[0]!.name, candidates: named.ambiguous[0]!.candidates };
  if (named.people.length > 1) return { kind: "many", name: query.trim(), candidates: named.people.map(({ person }) => ({ id: person.id, name: person.name })) };
  return { kind: "none" };
}

const BY_WORDS: Record<MatchedBy, string> = { "name": "", "alias": " (a name you gave for them)", "first-name": " (matched on first name only)" };

function personBlock(person: PersonView, by: MatchedBy): string {
  const lines = [`### ${person.name}${BY_WORDS[by]}`];
  lines.push(`How George knows them: ${person.relation ?? "not recorded"}`);
  for (const note of person.notes.slice(0, 6)) {
    lines.push(`- ${oneLine(note.text, 240)} [${note.provenance}${note.date ? `, noted ${note.date}` : ""}${note.matchedBy === "first-name" ? ", first name only" : ""}]`);
  }
  if (person.openLoops.length) {
    lines.push("Commitments on record that name them:");
    for (const loop of person.openLoops.slice(0, 6)) {
      lines.push(`- ${oneLine(loop.text, 240)} [noted ${loop.date}${loop.due ? `, date in the note ${loop.due}` : ", no date in the note"}${loop.stale ? ", not re-confirmed since: may be out of date" : ""}]`);
    }
  } else lines.push("Commitments on record that name them: none.");
  if (person.objectives.length) lines.push("Open work that names them: " + person.objectives.slice(0, 4).map((objective) => `${objective.words} (${objective.status})`).join("; "));
  if (person.projects.length) lines.push("Projects together: " + person.projects.map((project) => `${project.name} (${project.status})`).join(", "));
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
  const blocks = named.people.slice(0, 3).map(({ person, by }) => personBlock(person, by));
  const unsure = named.ambiguous.map((item) =>
    `"${item.name}" could be ${item.candidates.map((candidate) => candidate.name).join(" or ")}. Ask George which one before saying anything about either; do not pick.`);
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
  const named = peopleNamedIn(title, view);
  return named.people.length === 1 && !named.ambiguous.length ? named.people[0]! : null;
}

// ---- Corrections George makes by hand

export type PeopleCorrection =
  | { action: "alias"; id: string; value: string }
  | { action: "unalias"; id: string; value: string }
  | { action: "rename"; id: string; value: string }
  | { action: "hide"; id: string }
  | { action: "unhide"; id: string };

const cleanName = (value: unknown): string => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 60) : "";

/** Identity only. What is known about someone is corrected in chat, through memory's own gate. */
export function correctPerson(change: PeopleCorrection, deps: PeopleDeps = {}): { ok: true } | { ok: false; error: string } {
  const path = deps.registryPath ?? peoplePath();
  const registry = deps.registry ?? readPeopleRegistry(path);
  const view = derivePeople({ ...deps, registry });
  let record = registry.find((item) => item.id === change.id);
  if (!record) {
    const person = view.people.find((item) => item.id === change.id);
    if (!person) return { ok: false, error: "That person is not on record any more." };
    record = { id: person.id, name: person.name, aliases: [...person.aliases], updated: "" };
    registry.push(record);
  }
  const taken = (name: string): boolean => registry.some((other) => other.id !== record!.id && [other.name, ...other.aliases].some((value) => value.toLowerCase() === name.toLowerCase()));
  if (change.action === "alias" || change.action === "rename") {
    const value = cleanName(change.value);
    if (value.length < 2 || !/\p{L}/u.test(value)) return { ok: false, error: "Give a name." };
    // A pronoun or an everyday word as a name would attach every line that uses it.
    if (/^(?:he|she|him|her|his|hers|they|them|me|you|i|we|us|the|and|a|an|it|my)$/i.test(value)) return { ok: false, error: `"${value}" is too common a word to be a name for one person.` };
    if (taken(value)) return { ok: false, error: `"${value}" already belongs to someone else. Remove it there first.` };
    if (change.action === "alias") {
      if (![record.name, ...record.aliases].some((name) => name.toLowerCase() === value.toLowerCase())) record.aliases.push(value);
    } else if (value.toLowerCase() !== record.name.toLowerCase()) {
      // The old name stays as an alias, so what was written under it still finds them.
      record.aliases = [...new Set([record.name, ...record.aliases])].filter((name) => name.toLowerCase() !== value.toLowerCase());
      record.name = value;
    }
  } else if (change.action === "unalias") {
    record.aliases = record.aliases.filter((name) => name.toLowerCase() !== cleanName(change.value).toLowerCase());
  } else if (change.action === "hide") record.hidden = true;
  else if (change.action === "unhide") delete record.hidden;
  else return { ok: false, error: "Unknown correction." };
  record.updated = (deps.now ?? new Date()).toISOString();
  writePeopleRegistry(registry, path);
  return { ok: true };
}

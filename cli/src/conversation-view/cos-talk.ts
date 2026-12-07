import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { listObjectives } from "../command/cos/objectives.js";
import type { Objective, Told } from "../command/cos/types.js";
import { outcomeOf, outcomeWords } from "../command/cos/outcome.js";
import { firstmateTasksOfRun, type TaskRecord } from "../command/run-closure.js";
import { listDomainRuns, readDomainRun } from "../command/store.js";
import type { DomainRun } from "../command/types.js";
import { parseBacklog } from "./artefact.js";
import { authorizedNow, cosOwners, namesOwnedWork } from "./cos-jobs.js";
import { parseRecord } from "./firstmate-inbox.js";

// The talk between Flyd and the Chief of Staff, read back in plain words from records that already exist:
// the request, question and decision notes Flyd put in the Chief of Staff's inbox ($FM_HOME/state/inbox, and
// handled/ once taken), the replies it recorded (.replies/<note id>), and Flyd's own run for each request
// (~/.flyd/command/runs) for its project and outcome. It also reads what the Chief of Staff told Flyd without being
// asked: the lines it kept on each objective (~/.flyd/command/objectives, `told`) and Firstmate's own status lines for
// the task behind a request (state/<task>.status), shown in time order as turns marked `initiated`. Read-only: nothing
// is written, nothing new is stored. Work whose originating words were erased is left out, notes and replies included.

export type TalkState = "done" | "working" | "waiting" | "stuck" | "stopped";

/** Words as shown: a short lead, and the whole text behind "Show more" when it is longer. */
export interface TalkText { text: string; more?: string }
export interface TalkTurn {
  who: "flyd" | "cos";
  at: string;
  words: TalkText;
  /** The Chief of Staff said it on its own: a milestone it told Flyd, not a reply to a question. */
  initiated?: true;
  /** Said this many times in a row, shown once. */
  count?: number;
}
export interface TalkEntry {
  /** When Flyd sent the request. */
  at: string;
  /** The latest thing said on it, for ordering. */
  lastAt: string;
  project?: string;
  turns: TalkTurn[];
  outcome: { state: TalkState; label: string; words?: TalkText };
}

const LEAD = 300;
const WHOLE = 6000;
const WINDOW_DAYS = 30;
export const MAX_ENTRIES = 40;

/** Request ids, note ids and the like mean nothing to George. */
function scrub(text: string): string {
  return text
    .replace(/\b(?:domain|obj|desk|flyd)-[A-Za-z0-9][A-Za-z0-9-]{5,}\b/g, "")
    .replace(/\b\d{10}-[A-Za-z0-9]{6}\b/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}

/** A short lead cut at a sentence or word, with the whole text behind it when it is longer. Pure. */
export function collapsed(raw: string): TalkText {
  const whole = scrub(raw).slice(0, WHOLE).trim();
  if (whole.length <= LEAD) return { text: whole };
  const head = whole.slice(0, LEAD);
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("\n"));
  const cut = sentence > LEAD * 0.5 ? sentence + 1 : Math.max(head.lastIndexOf(" "), LEAD * 0.5);
  return { text: `${whole.slice(0, cut).trimEnd()}…`, more: whole };
}

const MARKER = /^(?:CHIEF OF STAFF BRIEF:|Flyd project hint:|DONE WHEN:|Context refs:|Your earlier result|Last attempt:|DECISIONS:|RETURN CONTRACT:)/m;

function section(body: string, start: RegExp): string {
  const found = start.exec(body);
  if (!found) return "";
  const rest = body.slice(found.index + found[0].length);
  const end = MARKER.exec(rest);
  return (end ? rest.slice(0, end.index) : rest).trim();
}

/** The project a request is about: the run's own name for it, else the hint in the note. */
function projectOf(body: string, run: DomainRun | null): string | undefined {
  const named = run?.request.project?.name?.trim();
  if (named) return named;
  const hint = /^Flyd project hint: (.+?)\. Resolve the canonical/m.exec(body)?.[1]?.trim();
  if (hint) {
    const [name, path] = hint.split(" — ");
    if (path && name) return name.includes("/") ? basename(name) : name;
    const folder = basename(hint.replace(/\/+$/, ""));
    return folder && folder !== "nonexistent" ? folder : undefined;
  }
  const root = run?.request.project?.root;
  return root ? basename(root.replace(/\/+$/, "")) : undefined;
}

/** What was asked, in the words the Chief of Staff was given: the brief when there is one, else George's own request. */
function askedWords(body: string, run: DomainRun | null): string {
  const brief = section(body, /^CHIEF OF STAFF BRIEF:/m);
  if (brief) return brief;
  const original = section(body, /^ORIGINAL REQUEST[^\n]*\n/m);
  return original || run?.request.intendedOutcome || "";
}

const REPLY_STATUS = /^\s*status\s*[=:]\s*([a-z_ ]+?)\s*(?:[.:;\n]|$)\s*/i;

function stateWords(status: string): { state: TalkState; label: string } {
  const key = status.toLowerCase().replace(/[\s-]+/g, "_");
  if (key === "completed" || key === "done") return { state: "done", label: "Done" };
  if (key === "needs_decision") return { state: "waiting", label: "Needs your decision" };
  if (key === "failed") return { state: "stuck", label: "Didn't work out" };
  if (key === "cancelled") return { state: "stopped", label: "Stopped" };
  return { state: "working", label: "Still under way" };
}

/** A reply read as plain words: its stated status, and what it said without that preamble (or its brief, when it came as JSON). */
export function readCosReply(body: string): { status?: string; words: string } {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const brief = typeof parsed.brief === "string" ? parsed.brief : "";
      const detail = typeof parsed.detailed_report === "string" ? parsed.detailed_report : "";
      if (brief || detail) {
        return { ...(typeof parsed.status === "string" ? { status: parsed.status } : {}), words: brief && detail && detail !== brief ? `${brief}\n\n${detail}` : brief || detail };
      }
    } catch {
      // Not JSON after all: read it as prose.
    }
  }
  const status = REPLY_STATUS.exec(trimmed);
  return status ? { status: status[1]!, words: trimmed.slice(status[0].length).trim() } : { words: trimmed };
}

interface Seen {
  noteId: string;
  /** The run this note is on: its own request id, or the one a follow-up names before its kind. */
  run: string;
  kind: "request" | "question" | "decision" | "cancel" | "note" | "other";
  at: string;
  body: string;
  taken: boolean;
}

function kindOf(requestId: string, body: string): Seen["kind"] {
  const suffix = /^[^:]+:([a-z_]+):[0-9a-f]+$/.exec(requestId)?.[1];
  if (suffix === "question" || suffix === "decision" || suffix === "cancel") return suffix;
  if (suffix) return "other";
  return /^FLYD DOMAIN REQUEST\b/.test(body) ? "request" : "other";
}

/** Flyd's own note about a worker task or a decision of George's: no request of its own, but the Chief of Staff answered it. */
const OWN_NOTE = /^flyd-(?:task|decision)-/;

/** What such a note says, without its header, return contract or the repeat of George's own words. */
function ownNoteWords(body: string): string {
  const lines = body.split("\n").slice(1).join("\n");
  const cut = /^(?:DONE WHEN:|RETURN CONTRACT:|GEORGE'S OWN WORDS)/m.exec(lines);
  return (cut ? lines.slice(0, cut.index) : lines).trim();
}

/** Flyd's own words on a follow-up note, in a sentence: what it asked or passed on. */
function followUpWords(seen: Seen): string {
  if (seen.kind === "question") return "Flyd asked where this stands.";
  if (seen.kind === "cancel") return "Flyd asked for this to be stopped.";
  const paragraphs = seen.body.split(/\n{2,}/).slice(1)
    .filter((part) => !/^This is Flyd's own note\b/.test(part) && !/^Original outcome:/.test(part) && !/^Reply to this note\b/.test(part));
  return paragraphs.join("\n\n").trim() || "Flyd passed on a decision.";
}

export class CosTalkReader {
  private readonly notes = new Map<string, Seen | null>();
  private readonly replies = new Map<string, { at: string; body: string }>();
  /** The notes whose reply is shown: a reply copied onto several notes shows only on the latest. */
  private readonly answered = new Set<string>();

  constructor(private readonly options: { home: string; commandDir?: string; now?: () => number }) {}

  private backlog(): Map<string, TaskRecord> {
    const read = (file: string): string => { try { return readFileSync(join(this.options.home, "data", file), "utf8"); } catch { return ""; } };
    return new Map([...parseBacklog(read("done-archive.md")), ...parseBacklog(read("backlog.md"))]);
  }

  entries(): TalkEntry[] {
    const now = (this.options.now ?? Date.now)();
    const inbox = join(this.options.home, "state", "inbox");
    const recent = (name: string): boolean => {
      const stamp = Number(/^(\d{9,11})-/.exec(name)?.[1]);
      return !Number.isFinite(stamp) || now - stamp * 1000 < WINDOW_DAYS * 86_400_000;
    };
    const present = new Map<string, { path: string; taken: boolean }>();
    for (const [dir, taken] of [[inbox, false], [join(inbox, "handled"), true]] as const) {
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) if (name.endsWith(".note") && recent(name)) present.set(name, { path: join(dir, name), taken });
    }
    for (const [name, { path, taken }] of present) {
      const held = this.notes.get(name);
      // A note only ever moves into handled/ under its own name: read once, and note when it has been taken.
      if (held !== undefined) { if (held && taken) held.taken = true; continue; }
      try {
        this.notes.set(name, this.read(path, taken));
      } catch {
        // Moved between listing and reading; read next time.
      }
    }
    const replyDir = join(inbox, ".replies");
    const replyNames = existsSync(replyDir) ? readdirSync(replyDir).filter((name) => !name.startsWith(".") && recent(`${name}.note`)) : [];
    for (const name of replyNames) {
      if (this.replies.has(name)) continue;
      try {
        const record = parseRecord(join(replyDir, name));
        const at = record?.header.get("at");
        if (record && at && record.body.trim()) this.replies.set(name, { at, body: record.body });
      } catch {
        // Written as it is read; try again next time.
      }
    }

    const tasks = this.backlog();
    const allRuns = listDomainRuns(this.options.commandDir);
    const allObjectives = listObjectives(this.options.commandDir);
    const shown = authorizedNow(allRuns, allObjectives);
    for (const name of withheld(this.notes, allRuns, allObjectives, shown, tasks)) present.delete(name);
    // Every attempt at one planned run (`<objective>-r1`, `-r1-2`, `-r1-3`) is one piece of work, read as one thread.
    const byRun = new Map<string, Seen[]>();
    for (const [name, seen] of this.notes) {
      if (!seen || !present.has(name)) continue;
      const key = seen.kind === "note" ? seen.run : firstAttempt(seen.run);
      byRun.set(key, [...(byRun.get(key) ?? []), seen]);
    }
    // One reply recorded word for word on several notes at once was one answer: it stays with the latest of them.
    this.answered.clear();
    const owner = new Map<string, Seen>();
    for (const [name, seen] of this.notes) {
      const reply = seen && present.has(name) ? this.replies.get(seen.noteId) : undefined;
      if (!seen || !reply) continue;
      const key = `${reply.at}\n${reply.body.trim()}`;
      const held = owner.get(key);
      if (!held || Date.parse(seen.at) > Date.parse(held.at)) owner.set(key, seen);
    }
    for (const seen of owner.values()) this.answered.add(seen.noteId);
    const entries: TalkEntry[] = [];
    const objectives = shown.objectives.filter((objective) => !objective.answerTurn);
    const objectiveOf = (runId: string): Objective | undefined => objectives.find((candidate) => runId === candidate.id || runId.startsWith(`${candidate.id}-`));
    // What the Chief of Staff told Flyd is on the objective, not on one run: it is shown once, with the objective's latest request.
    const toldWith = new Map<string, { runId: string; at: number }>();
    for (const [runId, notes] of byRun) {
      const objective = objectiveOf(runId);
      const latest = Math.max(...notes.filter((note) => note.kind === "request").map((note) => Date.parse(note.at)));
      if (!objective || !Number.isFinite(latest)) continue;
      const held = toldWith.get(objective.id);
      if (!held || latest > held.at) toldWith.set(objective.id, { runId, at: latest });
    }
    for (const [runId, notes] of byRun) {
      const own = notes.find((note) => note.kind === "note");
      if (own) { entries.push(this.noteEntry(own)); continue; }
      const requests = notes.filter((note) => note.kind === "request").sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      if (!requests.length) continue;
      const objective = objectiveOf(runId);
      const told = objective && toldWith.get(objective.id)?.runId === runId ? objective.told ?? [] : [];
      entries.push(this.entry(requests, notes.filter((note) => note.kind !== "request"), objective, told, tasks));
    }
    const covered = new Set([...toldWith.keys()]);
    // Work with no request note in the inbox (a job, a research task) still has what the Chief of Staff told Flyd about it.
    for (const objective of objectives) {
      const told = (objective.told ?? []).filter((line) => now - Date.parse(line.at) < WINDOW_DAYS * 86_400_000);
      if (covered.has(objective.id) || !told.length) continue;
      entries.push(this.toldEntry(objective, told));
    }
    return entries.sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt)).slice(0, MAX_ENTRIES);
  }

  private read(path: string, taken: boolean): Seen | null {
    const record = parseRecord(path);
    const id = record?.header.get("id");
    const at = record?.header.get("at");
    const requestId = record?.header.get("request_id");
    if (!record || !id || !at || !requestId) return null;
    if (OWN_NOTE.test(requestId) && /^FLYD NOTE\b/.test(record.body)) return { noteId: id, run: requestId, kind: "note", at, body: record.body, taken };
    if (!/^(?:domain|obj)-/.test(requestId)) return null;
    const kind = kindOf(requestId, record.body);
    if (kind === "other") return null;
    return { noteId: id, run: requestId.split(":")[0]!, kind, at, body: record.body, taken };
  }

  /** One piece of work: its first request, every later attempt at it and the follow-ups, each with its reply. */
  private entry(requests: Seen[], followUps: Seen[], objective: Objective | undefined, told: readonly Told[], tasks: ReadonlyMap<string, TaskRecord>): TalkEntry {
    const request = requests[0]!;
    const latest = requests.at(-1)!;
    const runs = new Map(requests.map((note) => [note.run, readDomainRun(note.run, this.options.commandDir) ?? null]));
    const run = runs.get(latest.run) ?? runs.get(request.run) ?? null;
    const asked = collapsed(askedWords(request.body, runs.get(request.run) ?? null));
    const turns: TalkTurn[] = [{ who: "flyd", at: request.at, words: asked }];
    const said: Array<TalkTurn & { status?: string }> = [];
    const askedBefore = new Set([asked.more ?? asked.text]);
    for (const note of [...requests, ...followUps]) {
      if (note.kind === "request" && note !== request) {
        // A retry goes out under the same brief; the Chief of Staff's own "Trying again" says so, so the same ask is not repeated.
        const again = collapsed(askedWords(note.body, runs.get(note.run) ?? null));
        if (!askedBefore.has(again.more ?? again.text)) said.push({ who: "flyd", at: note.at, words: again });
        askedBefore.add(again.more ?? again.text);
      } else if (note !== request) {
        said.push({ who: "flyd", at: note.at, words: collapsed(followUpWords(note)) });
      }
      const reply = this.answered.has(note.noteId) ? this.replies.get(note.noteId) : undefined;
      if (!reply) continue;
      const read = readCosReply(reply.body);
      if (read.words) said.push({ who: "cos", at: reply.at, words: collapsed(read.words), ...(read.status ? { status: read.status } : {}) });
    }
    const status = [...new Set(runs.values())].flatMap((each) => (each ? this.statusLines(each, objective, tasks) : []));
    said.push(...initiatedTurns(told, status));
    said.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const once = saidOnce(said);
    turns.push(...once.map(({ who, at, words, initiated, count }) => ({ who, at, words, ...(initiated ? { initiated } : {}), ...(count ? { count } : {}) })));
    const lastReply = [...once].reverse().find((turn) => turn.who === "cos" && !turn.initiated);
    const lastStatus = [...said].reverse().find((turn) => turn.who === "cos" && !turn.initiated && turn.status)?.status;
    const outcome = this.outcome(run, lastStatus, lastReply, latest.taken);
    const lastAt = turns.reduce((latest, turn) => (Date.parse(turn.at) > Date.parse(latest) ? turn.at : latest), request.at);
    const project = projectOf(request.body, runs.get(request.run) ?? run);
    return { at: request.at, lastAt, ...(project ? { project } : {}), turns, outcome };
  }

  /** Flyd's own note to the Chief of Staff's side and the answer it got. */
  private noteEntry(note: Seen): TalkEntry {
    const turns: TalkTurn[] = [{ who: "flyd", at: note.at, words: collapsed(ownNoteWords(note.body) || "Flyd passed something on.") }];
    const reply = this.answered.has(note.noteId) ? this.replies.get(note.noteId) : undefined;
    const read = reply ? readCosReply(reply.body) : undefined;
    if (reply && read?.words) turns.push({ who: "cos", at: reply.at, words: collapsed(read.words) });
    const outcome = read?.status ? stateWords(read.status) : reply ? { state: "working" as const, label: "Answered, nothing final yet" } : { state: "waiting" as const, label: note.taken ? "Waiting to start" : "Not picked up yet" };
    return { at: note.at, lastAt: turns.at(-1)!.at, turns, outcome };
  }

  /** One work item with nothing in the inbox for it: what Flyd handed over, then what the Chief of Staff told it. */
  private toldEntry(objective: Objective, told: Told[]): TalkEntry {
    const turns: TalkTurn[] = [
      { who: "flyd", at: objective.createdAt, words: collapsed(objective.brief?.outcome ?? objective.words) },
      ...initiatedTurns(told, []).map(({ who, at, words, initiated }) => ({ who, at, words, ...(initiated ? { initiated } : {}) })),
    ];
    const outcome = outcomeOf(objective);
    const state: TalkState = objective.status === "done" ? outcome === "verified" ? "done" : "stopped"
      : objective.status === "cancelled" ? "stopped" : objective.status === "needs_george" ? "waiting" : "working";
    const label = objective.status === "done" && outcome !== "verified" ? outcomeWords(outcome)
      : { done: "Done", stopped: "Stopped", waiting: "Needs your decision", working: "Under way", stuck: "Didn't work out" }[state];
    const project = objective.brief?.project?.name ?? objective.project?.name;
    return { at: objective.createdAt, lastAt: turns.reduce((latest, turn) => (Date.parse(turn.at) > Date.parse(latest) ? turn.at : latest), objective.createdAt), ...(project ? { project } : {}), turns, outcome: { state, label } };
  }

  /** What Firstmate's own status file says for the worker behind a run, as lines the Chief of Staff would pass on. */
  private statusLines(run: DomainRun, objective: Objective | undefined, tasks: ReadonlyMap<string, TaskRecord>): Array<TalkTurn & { status?: string }> {
    const lines: Array<TalkTurn & { status?: string }> = [];
    const told = objective?.told ?? [];
    const quiet = Boolean(objective?.snooze || objective?.ongoing);
    for (const task of firstmateTasksOfRun(run, tasks)) {
      // A task the captain put on hold himself is never raised again.
      if (tasks.get(task)?.hold || !/^[\w.-]+$/.test(task)) continue;
      let text = "";
      try { text = readFileSync(join(this.options.home, "state", `${task}.status`), "utf8"); } catch { continue; }
      for (const said of statusTurns(text)) {
        if (said.problem && quiet) continue;
        if (said.pull && told.some((line) => line.line.includes(said.pull!))) continue;
        if (!said.pull && said.kind === "done" && told.some((line) => line.kind === "done")) continue;
        lines.push({ who: "cos", at: said.at, words: collapsed(said.line), initiated: true });
      }
    }
    return lines;
  }

  private outcome(run: DomainRun | null, replyStatus: string | undefined, lastReply: TalkTurn | undefined, taken: boolean): TalkEntry["outcome"] {
    const brief = run?.result?.brief ? readCosReply(run.result.brief).words : "";
    // The outcome says only what the replies above have not already said.
    const said = (lastReply?.words.more ?? lastReply?.words.text ?? "").slice(0, 60);
    const settled = (status: string): TalkEntry["outcome"] => {
      const { state, label } = stateWords(status);
      const words = brief && !scrub(brief).startsWith(said || "\u0000") ? collapsed(brief) : undefined;
      return { state, label, ...(state !== "working" && words ? { words } : {}) };
    };
    // Flyd's own run says where the work stands; failing that, what the Chief of Staff last said it was.
    if (run) {
      if (run.status === "queued") return { state: "waiting", label: taken ? "Waiting to start" : "Not picked up yet" };
      if (run.status === "accepted" || run.status === "working") return { state: "working", label: "Under way" };
      if (run.status === "incomplete") return { state: "working", label: "Still under way" };
      return settled(run.status);
    }
    if (replyStatus) return settled(replyStatus);
    if (lastReply) return { state: "working", label: "Answered, nothing final yet" };
    return taken ? { state: "working", label: "Under way" } : { state: "waiting", label: "Not picked up yet" };
  }
}

/**
 * The notes that must not be shown: those on work that is not authorised, on an Objective with no record left, or (for
 * Flyd's own notes) naming such work. Flyd's own notes, and notes with no run on record, also go when no newer than
 * the chat erasure.
 */
function withheld(
  notes: ReadonlyMap<string, Seen | null>, runs: DomainRun[], objectives: Objective[],
  shown: ReturnType<typeof authorizedNow>, tasks: ReadonlyMap<string, TaskRecord>,
): string[] {
  const recorded = new Set(runs.map((run) => run.id));
  const allowedRuns = new Set(shown.runs.map((run) => run.id));
  const allowed = new Set(shown.objectives.map((objective) => objective.id));
  const hiddenRuns = runs.filter((run) => !allowedRuns.has(run.id));
  const hiddenObjectives = objectives.filter((objective) => !allowed.has(objective.id));
  const owners = cosOwners(hiddenRuns, hiddenObjectives, tasks);
  const hidden = new Set([
    ...owners.keys(),
    ...hiddenRuns.map((run) => run.id),
    ...hiddenObjectives.flatMap((objective) => [...(objective.runs ?? []), ...(objective.plan ?? []).flatMap((run) => (run.ref ? [run.ref] : []))]),
  ]);
  const gone = (seen: Seen): boolean => {
    if (seen.kind === "note") {
      const task = /^flyd-task-(.+)-[0-9a-f]{16}$/.exec(seen.run)?.[1] ?? "";
      return shown.erased(seen.at) || namesOwnedWork(`${task}\n${seen.body}`, owners);
    }
    if (seen.run.startsWith("obj-")) return !shown.objectives.some((objective) => seen.run === objective.id || seen.run.startsWith(`${objective.id}-`));
    return hidden.has(seen.run) || (!recorded.has(seen.run) && shown.erased(seen.at));
  };
  return [...notes].flatMap(([name, seen]) => (seen && gone(seen) ? [name] : []));
}

/** The first request id of a planned run, from any attempt at it: `<objective>-r1-3` is an attempt at `<objective>-r1`. */
function firstAttempt(runId: string): string {
  return /^(obj-[a-z0-9]+-[0-9a-f]+-r\d+)-\d+$/.exec(runId)?.[1] ?? runId;
}

/**
 * Each thing said once: the same words twice in a row from one side become one turn with a count, and a reply already
 * shown is not shown again when it comes back as a report (that copy only lends its fuller text). Pure.
 */
function saidOnce<T extends TalkTurn & { status?: string }>(said: readonly T[]): T[] {
  const kept: T[] = [];
  const replies = new Map<string, T[]>();
  const whole = (words: TalkText): string => words.more ?? words.text;
  const lead = (words: TalkText): string => whole(words).split("\n\n")[0]!.trim();
  for (const turn of said) {
    if (turn.who === "cos") {
      const mine = whole(turn.words).trim();
      // A copy is the same reply: one text opens the other. Replies that only share a first paragraph differ and both stay.
      const shown = replies.get(lead(turn.words))?.find((each) => {
        const theirs = whole(each.words).trim();
        return mine.startsWith(theirs) || theirs.startsWith(mine);
      });
      if (shown && turn.initiated && !shown.initiated) {
        if (whole(turn.words).length > whole(shown.words).length) shown.words = turn.words;
        continue;
      }
    }
    const prev = kept.at(-1);
    if (prev && prev.who === turn.who && whole(prev.words) === whole(turn.words)) {
      prev.count = (prev.count ?? 1) + 1;
      continue;
    }
    kept.push({ ...turn });
    if (turn.who === "cos") replies.set(lead(turn.words), [...(replies.get(lead(turn.words)) ?? []), kept.at(-1)!]);
  }
  return kept;
}

function initiatedTurns(told: readonly Told[], more: Array<TalkTurn & { status?: string }>): Array<TalkTurn & { status?: string }> {
  return [...told.map((line): TalkTurn => ({ who: "cos", at: line.at, words: collapsed(line.line), initiated: true })), ...more];
}

const STATUS_LINE = /^(working|needs-decision|blocked|paused|done|failed|resolved)\s*((?:\[[^\]]*\]\s*)*):\s*(.*)$/i;
const PULL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;
const MAX_STATUS_TURNS = 6;

/**
 * What a Firstmate status file says that the Chief of Staff would tell Flyd: a pull request up or merged, work done,
 * work stuck, a call that is needed. Working, paused and resolved lines are the worker's own business. Pure.
 */
export function statusTurns(text: string): Array<{ at: string; kind: "done" | "stuck" | "decision"; line: string; pull?: string; problem: boolean }> {
  const found: Array<{ at: string; kind: "done" | "stuck" | "decision"; line: string; pull?: string; problem: boolean }> = [];
  const seen = new Set<string>();
  for (const raw of text.split("\n")) {
    const parsed = STATUS_LINE.exec(raw.trim());
    if (!parsed) continue;
    const state = parsed[1]!.toLowerCase();
    const epoch = Number(/\bat=(\d{9,11})\b/.exec(parsed[2] ?? "")?.[1]);
    if (!Number.isFinite(epoch) || !["done", "blocked", "failed", "needs-decision"].includes(state)) continue;
    const said = parsed[3]!.replace(/\s+/g, " ").trim();
    const pull = PULL.exec(said)?.[0];
    const at = new Date(epoch * 1000).toISOString();
    const key = `${state}:${pull ?? said}`;
    if (!said || seen.has(key)) continue;
    seen.add(key);
    if (state === "done") {
      const line = pull ? (/\bmerged\b/i.test(said) ? `A pull request was merged: ${pull}` : `A pull request is ready: ${pull}`) : `Done: ${said}`;
      found.push({ at, kind: "done", line, ...(pull ? { pull } : {}), problem: false });
    } else if (state === "needs-decision") {
      found.push({ at, kind: "decision", line: `Needs a decision: ${said}`, problem: true });
    } else {
      found.push({ at, kind: "stuck", line: `Stuck: ${said}`, problem: true });
    }
  }
  return found.slice(-MAX_STATUS_TURNS);
}

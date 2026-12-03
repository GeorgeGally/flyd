import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { readDomainRun } from "../command/store.js";
import type { DomainRun } from "../command/types.js";
import { parseRecord } from "./firstmate-inbox.js";

// The talk between Flyd and the Chief of Staff, read back in plain words from records that already exist:
// the request, question and decision notes Flyd put in the Chief of Staff's inbox ($FM_HOME/state/inbox, and
// handled/ once taken), the replies it recorded (.replies/<note id>), and Flyd's own run for each request
// (~/.flyd/command/runs) for its project and outcome. Read-only: nothing is written, nothing new is stored.

export type TalkState = "done" | "working" | "waiting" | "stuck" | "stopped";

/** Words as shown: a short lead, and the whole text behind "Show more" when it is longer. */
export interface TalkText { text: string; more?: string }
export interface TalkTurn { who: "flyd" | "cos"; at: string; words: TalkText }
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
  kind: "request" | "question" | "decision" | "cancel" | "other";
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
  private readonly replies = new Map<string, { at: string; body: string } | null>();

  constructor(private readonly options: { home: string; commandDir?: string; now?: () => number }) {}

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
        this.replies.set(name, record && at && record.body.trim() ? { at, body: record.body } : null);
      } catch {
        // Written as it is read; try again next time.
      }
    }

    const byRun = new Map<string, Seen[]>();
    for (const [name, seen] of this.notes) {
      if (!seen || !present.has(name)) continue;
      byRun.set(seen.run, [...(byRun.get(seen.run) ?? []), seen]);
    }
    const entries: TalkEntry[] = [];
    for (const [runId, notes] of byRun) {
      const request = notes.find((note) => note.kind === "request");
      if (!request) continue;
      entries.push(this.entry(runId, request, notes.filter((note) => note !== request)));
    }
    return entries.sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt)).slice(0, MAX_ENTRIES);
  }

  private read(path: string, taken: boolean): Seen | null {
    const record = parseRecord(path);
    const id = record?.header.get("id");
    const at = record?.header.get("at");
    const requestId = record?.header.get("request_id");
    if (!record || !id || !at || !requestId || !/^(?:domain|obj)-/.test(requestId)) return null;
    const kind = kindOf(requestId, record.body);
    if (kind === "other") return null;
    return { noteId: id, run: requestId.split(":")[0]!, kind, at, body: record.body, taken };
  }

  private entry(runId: string, request: Seen, followUps: Seen[]): TalkEntry {
    const run = readDomainRun(runId, this.options.commandDir) ?? null;
    const turns: TalkTurn[] = [{ who: "flyd", at: request.at, words: collapsed(askedWords(request.body, run)) }];
    const said: Array<TalkTurn & { status?: string }> = [];
    for (const note of [request, ...followUps]) {
      if (note !== request) said.push({ who: "flyd", at: note.at, words: collapsed(followUpWords(note)) });
      const reply = this.replies.get(note.noteId);
      if (!reply) continue;
      const read = readCosReply(reply.body);
      if (read.words) said.push({ who: "cos", at: reply.at, words: collapsed(read.words), ...(read.status ? { status: read.status } : {}) });
    }
    said.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    turns.push(...said.map(({ who, at, words }) => ({ who, at, words })));
    const lastReply = [...said].reverse().find((turn) => turn.who === "cos");
    const lastStatus = [...said].reverse().find((turn) => turn.who === "cos" && turn.status)?.status;
    const outcome = this.outcome(run, lastStatus, lastReply, request.taken);
    const lastAt = turns.reduce((latest, turn) => (Date.parse(turn.at) > Date.parse(latest) ? turn.at : latest), request.at);
    const project = projectOf(request.body, run);
    return { at: request.at, lastAt, ...(project ? { project } : {}), turns, outcome };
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

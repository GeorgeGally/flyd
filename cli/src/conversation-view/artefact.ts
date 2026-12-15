import { plainQuestionFor } from "../intelligence/executive/plain-question.js";
import { recommendationText } from "../intelligence/executive/decision-step.js";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative, sep } from "node:path";
import { FLYD_DIR, PLANS_DIR } from "../lib/config.js";
import { firstmateHome } from "../lib/firstmate-home.js";
import { FLYD_ORIGINATED_TASK } from "../command/types.js";
import { syncFleetFollowups } from "../runtime/fleet-followups.js";
import { readPlans, type Plan } from "../lib/plans.js";
import { reachesGeorge, type GeorgeKind } from "../lib/reaches-george.js";
import { namesBackstage } from "../runtime/honesty-check.js";
import { plainSaid } from "../lib/backstage.js";
import { recordKept } from "../council/reply-review.js";
import type { ArtefactVoice, Said, VoiceItem } from "./artefact-voice.js";
import type { ExecutiveDecisionRecord } from "../intelligence/executive/decision-step.js";
import type { FirstmateChange } from "../intelligence/executive/firstmate-decision.js";
import { readVerdicts } from "../council/reply-review.js";
import { readDomainRun } from "../command/store.js";
import type { StaffWorker } from "../command/fleet-monitor.js";
import type { ShowItem, ShowKind } from "./show.js";
import { plainTitle, saysNothing } from "./plain-words.js";
import { forHim, shortHeadline, staffStatusLine } from "../lib/pa-voice.js";
import { SnapshotGate, type SnapshotGateOptions } from "./snapshot-gate.js";
import { BoardShots, boardShotSrc, publicBoardUrl } from "./board-shots.js";
import { BoardNames, boardKeyOf, boardTitle, isBoardKey, ProjectBoards, viaOpener } from "./liesel.js";
import { ProjectUrls } from "./project-urls.js";
import type { HoldCheck, HoldState } from "./hold-check.js";
import { asksSomething, onlyTells } from "./asks.js";
import type { RetiredCards } from "./retired-cards.js";

// Flyd's artefact: the panel's content, built from four inputs — firstmate's
// fleet snapshot (the authoritative "everything going on"), Flyd's own memory,
// the news, and Flyd's taste. Firstmate's snapshot is read from its bearings
// script; a read that fails is Flyd's own hiccup, so it is logged and never
// shown, and the list he last saw is kept. That list persists and accumulates:
// a refresh adds or updates a row rather than resetting the screen. Everything
// here is bounded, cached and fails soft.

/** One candidate a lab put up to choose between: its desktop page, and its phone view beside it. */
export interface CandidatePreview {
  /** The version's name from the lab's own report: "V10 · Edit the page". */
  label: string;
  /** Its desktop shot, as a path under the lab's directory. */
  image: string;
  /** Its phone shot, when the lab took one. */
  phone?: string;
}

export interface ArtefactRow {
  /** Original evidence for Core judgment; never a display string. */
  sourceDetail?: string;
  choices?: string[];
  references?: Array<{ label: string; url: string }>;
  context?: string;
  label: string;
  /** The plain-language next step or state, whole. */
  detail?: string;
  repo?: string;
  url?: string;
  /** A word or two for its state: "merged", "checks green", "paused". */
  status?: string;
  /** Firstmate's task id, so its screenshots and full title can be found. */
  task?: string;
  /** Exact originating inbox request, when Firstmate's snapshot records it. */
  requestId?: string;
  /** Whether this raw row belongs to Chief of Staff work could not be confirmed: shown, never decided, settled or followed up by Flyd. */
  ownershipUnconfirmed?: boolean;
  /** When the task last reported, as an ISO time. */
  at?: string;
  /** When a call was raised, from the backlog: unlike `at`, a status line never moves it. */
  raised?: string;
  /** When its worker started, as an ISO time. */
  started?: string;
  /** Screenshots the task saved, as paths under its data directory. */
  shots?: string[];
  /** The data directory the screenshots are in, when it is not the task's own (a call's lab, say). */
  shotDir?: string;
  /** The screenshot the task's own last report names, among `shots`: the card leads with it. */
  namedShot?: string;
  /** The candidates a lab made to choose between, when the shots are one per version. */
  previews?: CandidatePreview[];
  /** The Liesel board it asks him to look at, by key, when it names one. */
  board?: string;
  /** When Flyd last pictured that board: the card shows the board itself, ahead of any older screenshot of it. */
  boardShot?: number;
  /** The boards it names, each by its own name ("DIR start control"), by key: its picture and links say which board. */
  boardNames?: Record<string, string>;
  /** Flyd's own words for it, once its model has said them. */
  said?: Said;
  /** The shared decision step's question and recommendation, when George owns it. */
  executiveDecisionId?: string;
  question?: string;
  /** The decisions a hold puts to him, in its own order, each with its alternatives and whether it is done. */
  decisions?: HoldDecision[];
  recommendation?: { option?: string; rationale: string };
  notable?: boolean;
  /** The list still holds it but the latest read no longer reports it: a call shows as settled, never as asking him. */
  ledgerOnly?: boolean;
  /**
   * The call's lifecycle as firstmate names it (`fm-captain-hold.sh open --identity`: its hold-set stamp and answer
   * count): the one identity its decision, its ring and its words are keyed on, whatever its wording does.
   */
  holdIdentity?: string;
  /** The question's identity (questionIdentityOf), fixed when the call is first read, before its words are reworded. */
  questionIdentity?: string;
  /** A call's title exactly as the chief of staff wrote it, kept before its label is said plainly: never rewritten. */
  title?: string;
  /**
   * An old call firstmate still confirms open (the 3-day rule would drop it, its own predicate says it stands): it
   * stays in the list, quietly. It never rings him and is never put to him afresh; closing it is firstmate's.
   */
  quiet?: boolean;
}

export interface FleetArtefact {
  /** When firstmate generated the snapshot, as it reported. */
  generated?: string;
  /** A plain reason the snapshot could not be read; never a made-up feed. Internal only: never shown. */
  unavailable?: string;
  /** Firstmate could not reliably read one or more request bindings. */
  provenanceIncomplete?: boolean;
  /** Captain holds: calls only he can make. */
  calls: ArtefactRow[];
  /** Work moving right now. */
  live: ArtefactRow[];
  /** Work a worker finished that has not landed yet. */
  ready: ArtefactRow[];
  /** Work that landed recently. */
  landed: ArtefactRow[];
  /** Work that stopped: paused, failed, or gone quiet. */
  held: ArtefactRow[];
  /** Queued next. */
  next: ArtefactRow[];
  /** Source changes awaiting or carrying their Core-owned disposition. */
  changes?: FirstmateChange[];
}

export interface ArtefactNews {
  title: string;
  url?: string;
  why?: string;
}

/** A plan George made, already read and bounded: its outcome and its checkable points. */
export interface PlanArtefact {
  id: string;
  headline: string;
  /** Its done_when points, one line, when it has them — a plan in progress shows them. */
  points?: string;
  status?: string;
  at?: string;
}

/** The inputs, already read and bounded. */
export interface ArtefactInputs {
  fleet?: FleetArtefact;
  memories: string[];
  news: ArtefactNews[];
  /** Top taste rules: they shape wording; shown only when nothing else exists. */
  taste: string[];
  /** Plans he made, newest first. */
  plans?: PlanArtefact[];
  /** Work landed on each of the last seven days, oldest first. */
  landedByDay?: DayCount[];
  /** Every piece of work that landed in that same week, newest first. */
  landedWeek?: ArtefactRow[];
}

export interface DayCount {
  /** YYYY-MM-DD. */
  day: string;
  count: number;
}

export const EMPTY_ARTEFACT: ArtefactInputs = { memories: [], news: [], taste: [] };

const emptyFleet = (): FleetArtefact => ({ calls: [], live: [], ready: [], landed: [], held: [], next: [], changes: [] });

const FLEET_UNAVAILABLE = (reason: string): FleetArtefact => ({ ...emptyFleet(), unavailable: reason });

/** The fleet's arrays, in the order the screen reads them. */
type FleetField = "calls" | "live" | "ready" | "landed" | "held" | "next";
const FLEET_FIELDS: FleetField[] = ["calls", "live", "ready", "landed", "held", "next"];
const LIVE_STAFF_STATES = new Set(["working", "in_flight"]);

/** One artefact the screen has shown, kept so a later refresh adds or updates it rather than restarting the list. */
interface LedgerEntry {
  field: FleetField;
  row: ArtefactRow;
  seenAt: number;
  /** When Flyd first saw it: a landed row firstmate gave no time of its own is dated by this. */
  firstSeen?: number;
  ledgerOnly?: boolean;
  /** A call that was put to him as a decision: only such a call stays on as settled once it goes, in the words he last saw. */
  asked?: boolean;
}

/** An artefact's stable name: its task, else its words, so the same work keeps the same place on screen. */
function artefactKey(row: ArtefactRow): string | undefined {
  return row.task ? `task:${row.task}` : row.label ? `label:${row.label}` : undefined;
}

/** A row's place in the list: a call keeps its own, apart from the work it is about, so it stays on once the work moves on. */
function ledgerKey(field: FleetField, row: ArtefactRow): string | undefined {
  const key = artefactKey(row);
  return key && field === "calls" ? `call:${key}` : key;
}

/** How many of each kind the artefact shows; the section says how many more there are. */
export const ARTEFACT_LIMITS = { call: 4, live: 4, ready: 4, landed: 8, waiting: 4, next: 3 } as const;

const str = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const rows = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object") : [];
const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const PR_URL = /https:\/\/github\.com\/[\w.-]+\/([\w.-]+)\/pull\/(\d+)\b/g;

/** The stock line an unreadable ask used to get: it says nothing, so it is never a headline. */
const STOCK_ASK = /^an unresolved choice needs clarification\.?$/i;
const HEADLINE_MAX = 110;

/**
 * A call's headline in a glance: its own words (the task's title when the
 * words say nothing), a pull request as "PR #9" and any other link as its
 * site, and a long ask cut to its first sentence. Pure.
 */
export function callHeadline(text: string | undefined, fallback?: string): string {
  let line = plainTitle((text ?? "").replace(/\s+/g, " ").trim());
  if (!line || STOCK_ASK.test(line)) line = plainTitle((fallback ?? "").replace(/\s+/g, " ").trim());
  line = line.replace(new RegExp(`(?:\\bPR\\s+)?${PR_URL.source}`, "g"), (_url, _repo: string, number: string) => `PR #${number}`)
    .replace(/https?:\/\/(?:www\.)?([^/\s]+)\S*/g, "$1");
  // The question alone heads the card: a "(recommended: …)" aside belongs to the recommendation, said under it.
  const aside = /\s*\((?:recommended|recommend)[:\s][^)]*\)?/i.exec(line);
  if (aside) {
    // One question heads the card: the first clause of a compound one, with its question mark.
    const asked = (line.slice(0, aside.index) + line.slice(aside.index + aside[0].length)).replace(/\b(\w+)\(s\)/g, "$1s").split(/;\s/)[0]!.replace(/[\s,.…]+$/, "").trim();
    if (asked) line = /^(which|what|should|do|does|is|are|can|how|when|where|who)\b/i.test(asked) && !/[?!]$/.test(asked) ? `${asked}?` : asked;
  }
  if (line.length <= HEADLINE_MAX) return line;
  const first = /^.{12,}?[?.!](?=\s|$)/.exec(line)?.[0];
  if (first && first.length <= HEADLINE_MAX + 30) return first;
  // A cut headline ends on a whole clause or word: never on a hanging "and", "or" or "to…".
  const cut = line.slice(0, HEADLINE_MAX).replace(/\s+\S*$/, "");
  const clause = Math.max(cut.lastIndexOf(", "), cut.lastIndexOf("; "));
  const whole = clause > HEADLINE_MAX / 2 ? cut.slice(0, clause) : cut;
  return `${withoutDanglingConnector(whole).replace(/[\s,;:.…]+$/, "")}.`;
}

/** A line with any word joining it to something cut off taken away: "…from the report, and" → "…from the report". Pure. */
export function withoutDanglingConnector(line: string): string {
  const CONNECTORS = /\s+(?:and|or|but|plus|then|with|to|for|from|of|in|on|at|by|the|a|an|whether|as|than|that|which|who)$/i;
  let kept = line.trim();
  for (let word = CONNECTORS.exec(kept); word; word = CONNECTORS.exec(kept)) kept = kept.slice(0, word.index).trim();
  return kept.replace(/[\s,;:.\-–—]+$/, "");
}

function linkLabel(url: string): string {
  const pr = url.match(/github\.com\/[\w.-]+\/([\w.-]+)\/pull\/(\d+)/);
  if (pr) return `${pr[1]} #${pr[2]}`;
  try {
    const host = new URL(url).hostname;
    // A project running on this Mac is opened, not named by its address.
    return /^(?:127\.0\.0\.1|localhost|\[::1\])$/i.test(host) ? "Open" : host;
  } catch {
    return url;
  }
}

function httpUrl(value: unknown): string | undefined {
  const url = str(value);
  return /^https?:\/\//.test(url) ? url : undefined;
}

/** Firstmate's run notes, said plainly: no run ids, no harness words, PRs by number. Pure. */
export function plainStep(doing: string): string {
  let line = str(doing)
    .replace(/\s*(?:·\s*)?\brun:\s*[0-9A-Z]{8,}…?/g, "")
    .replace(/\b(\d+) MERGED\b/g, "#$1 merged");
  line = line
    .replace(PR_URL, (_url, _repo: string, number: string) => (line.includes(`#${number} `) ? "" : `#${number}`))
    .replace(/\s*https?:\/\/\S*…/g, "…")
    .replace(/\s+\|\s+/g, "; ")
    .replace(/\s+([;,.])/g, "$1")
    .replace(/[;,]\s*…$/, "…")
    .replace(/\s*[·|;]\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const said: Array<[RegExp, string]> = [
    // How the staff's work is run is Flyd's to watch: he hears where the work stands, in outcome words.
    [/^harness busy\b.*$/i, "Under way"],
    // No word from whoever is on it is Flyd's to chase quietly, never news for him.
    [/^harness state unavailable\b.*$/i, "Under way"],
    [/^run passed: PR open\b.*$/i, "Ready to land; its checks passed"],
    [/^run failed\b.*$/i, "Hit a snag"],
    [/^run cancelled\b.*$/i, "Stopped before it finished"],
    [/^ready in branch\b.*$/i, "Ready to land"],
  ];
  for (const [pattern, plain] of said) {
    if (pattern.test(line)) {
      line = line.replace(pattern, plain);
      break;
    }
  }
  return capitalise(line);
}

/** A word or two for where finished work stands. Pure. */
export function readyStatus(doing: string): string {
  if (/\bmerged\b/i.test(doing)) return "merged";
  if (/\b(?:checks?|tests?|ci)\b[^.;]*\bgreen\b|\bgreen\b/i.test(doing)) return "checks green";
  if (/\bPR\b|\/pull\/\d+/.test(doing)) return "PR open";
  if (/\bbranch\b/i.test(doing)) return "on its branch";
  return "done";
}

/** firstmate's bearings JSON → the small model the panel needs. Pure. */
export function parseBearings(raw: unknown): FleetArtefact {
  if (!raw || typeof raw !== "object") return FLEET_UNAVAILABLE("it was not valid JSON");
  const data = raw as Record<string, unknown>;
  const schema = str(data.schema);
  if (schema && !schema.startsWith("fm-bearings")) return FLEET_UNAVAILABLE(`unexpected schema ${schema}`);
  const provenanceFields = ["in_flight", "decisions_open", "gates", "landed"];
  const provenanceRows = provenanceFields.flatMap((key) => rows(data[key]));
  const provenanceMissing = (Boolean(schema) && provenanceFields.some((key) => !Array.isArray(data[key]))) || provenanceRows.some((row) => !("request_id" in row) || (row.request_id !== null && typeof row.request_id !== "string"));
  const recorded = new Map(rows(data.recorded_prs).map((row) => [str(row.id), httpUrl(row.url)]));
  const flight = rows(data.in_flight).map((row) => {
    const doing = str(row.doing);
    const url = recorded.get(str(row.id)) ?? doing.match(PR_URL)?.[0];
    return {
      // The worker's own last word stands when the endpoint check could not place it: a
      // finished worker's endpoint is often gone, and finished work is not "no word".
      state: str(row.state) === "unknown" ? /^(paused|done)\b/i.exec(doing)?.[1]!.toLowerCase() ?? "unknown" : str(row.state),
      kind: str(row.kind),
      doing,
      row: {
        label: str(row.name) || str(row.id),
        ...(str(row.id) ? { task: str(row.id) } : {}),
        ...(str(row.request_id) ? { requestId: str(row.request_id) } : {}),
        ...(doing ? { detail: plainStep(doing) } : {}),
        ...(str(row.repo) ? { repo: str(row.repo) } : {}),
        ...(url ? { url } : {}),
      } as ArtefactRow,
    };
  }).filter((entry) => entry.row.label);
  const changes: FirstmateChange[] = flight.map((entry) => ({
    eventId: str(entry.row.task) || entry.row.label,
    ...(entry.row.task ? { taskId: entry.row.task } : {}),
    kind: "fleet_state",
    state: entry.state,
    label: entry.row.label,
    detail: entry.row.url && !entry.doing.includes(entry.row.url) ? [entry.doing, entry.row.url].filter(Boolean).join("\n") : entry.doing,
    evidenceRefs: entry.row.task ? [`firstmate-task:${entry.row.task}`] : [],
  }));
  const inState = (...states: string[]) => flight.filter((entry) => states.includes(entry.state));
  changes.push(...rows(data.decisions_open).map((row): FirstmateChange => ({
    eventId: `decision:${str(row.id) || str(row.summary)}`,
    ...(str(row.id) ? { taskId: str(row.id) } : {}),
    kind: "decision", state: "needs-decision", label: str(row.summary) || str(row.id),
    detail: [str(row.summary), str(row.question), str(row.detail)].filter(Boolean).join("\n"),
    evidenceRefs: str(row.id) ? [`firstmate-task:${str(row.id)}`] : [],
  })));
  const finished = inState("done").map((entry) => ({ ...entry.row, status: entry.kind === "scout" ? "report available" : readyStatus(entry.doing) }));
  const HELD: Record<string, string> = { failed: "failed", unknown: "no word", paused: "paused", parked: "paused", blocked: "paused" };
  return {
    ...(str(data.generated) ? { generated: str(data.generated) } : {}),
    ...(provenanceMissing || rows(data.omitted).some((item) => str(item.surface).startsWith("request provenance")) ? { provenanceIncomplete: true } : {}),
    changes,
    calls: rows(data.decisions_open).map((row) => ({ label: str(row.summary) || str(row.id), ...(str(row.id) ? { task: str(row.id) } : {}), ...(str(row.request_id) ? { requestId: str(row.request_id) } : {}) })).filter((row) => row.label),
    live: inState("working").map((entry) => entry.row),
    ready: finished.filter((row) => row.status !== "merged"),
    landed: [
      ...finished.filter((row) => row.status === "merged"),
      ...rows(data.landed)
        .map((row) => {
          const url = httpUrl(row.artifact);
          const repo = url?.match(/github\.com\/[\w.-]+\/([\w.-]+)\/pull\//)?.[1];
          return {
            label: str(row.what) || str(row.id),
            ...(str(row.id) ? { task: str(row.id) } : {}),
            ...(str(row.request_id) ? { requestId: str(row.request_id) } : {}),
            ...(repo ? { repo } : {}),
            ...(url ? { url } : {}),
            status: "landed",
          };
        })
        .filter((row) => row.label),
    ],
    held: (["failed", "unknown", "paused", "parked", "blocked"] as const).flatMap((state) => inState(state).map((entry) => ({ ...entry.row, status: HELD[state]! }))),
    next: rows(data.gates)
      .map((row) => {
        const blocked = str(row.blocked_by);
        return {
          label: str(row.title) || str(row.id),
          ...(str(row.id) ? { task: str(row.id) } : {}),
          ...(str(row.request_id) ? { requestId: str(row.request_id) } : {}),
          status: blocked && blocked !== "-" ? `blocked by ${blocked}` : "queued",
        };
      })
      .filter((row) => row.label),
  };
}

/**
 * Rows exactly bound to Chief of Staff work are withheld (its objective reports instead). Every other row stays; one whose
 * ownership cannot be confirmed (no request binding while objective work is active, a secondmate child, a row this read
 * did not see, or an unreadable objective record) is marked so, never dropped and never blanks the board.
 */
export function withoutCosFleet(fleet: FleetArtefact, requests: ReadonlySet<string> | null, authoritative: FleetArtefact = fleet): { fleet: FleetArtefact; tasks: Set<string> } {
  const owned = requests ?? new Set<string>();
  const tasks = new Set(FLEET_FIELDS.flatMap((field) => fleet[field].flatMap((row) => row.requestId && owned.has(row.requestId) && row.task ? [row.task] : [])));
  // Bearings prefixes secondmate child IDs with "home/"; their request ownership is not yet available.
  const known = new Set(FLEET_FIELDS.flatMap((field) => authoritative[field].flatMap((row) => row.task ? [row.task] : [])));
  const complete = !fleet.provenanceIncomplete && !authoritative.provenanceIncomplete;
  const confirmed = (row: ArtefactRow) => requests !== null && (!requests.size || Boolean(row.requestId)
    || Boolean(complete && row.task && known.has(row.task) && !row.task.includes("/")));
  const withheld = (row: ArtefactRow) => Boolean(row.requestId && owned.has(row.requestId)) || Boolean(row.task && tasks.has(row.task));
  return { fleet: { ...fleet, ...Object.fromEntries(FLEET_FIELDS.map((field) => [field, fleet[field].filter((row) => !withheld(row)).map((row) => confirmed(row) ? row : { ...row, ownershipUnconfirmed: true })])),
    ...(fleet.changes ? { changes: fleet.changes.filter((change) => !change.taskId || !tasks.has(change.taskId)) } : {}) }, tasks };
}

/** Only the rows whose ownership is confirmed, for anything Flyd decides, settles or follows up on its own. */
function confirmedFleet(fleet: FleetArtefact): FleetArtefact {
  const unconfirmed = new Set(FLEET_FIELDS.flatMap((field) => fleet[field].flatMap((row) => row.ownershipUnconfirmed && row.task ? [row.task] : [])));
  return { ...fleet, ...Object.fromEntries(FLEET_FIELDS.map((field) => [field, fleet[field].filter((row) => !row.ownershipUnconfirmed)])),
    ...(fleet.changes ? { changes: fleet.changes.filter((change) => !change.taskId || !unconfirmed.has(change.taskId)) } : {}) };
}

export interface BacklogEntry {
  title: string;
  repo?: string;
  notes?: string;
  /** Why a hold is open: for a captain hold, the concrete ask. */
  hold?: string;
  /** The day the task was opened, from its `since` tag: how long a hold has waited. */
  since?: string;
  /** The day it finished, for done items. */
  finished?: string;
  /** The pull request (or other link) the row names. */
  url?: string;
  /** The row is checked off: done, archived or closed, whether or not it carries a date. */
  closed?: boolean;
  /** When its captain hold was set (`Captain hold set:` in its body): the start of the call's lifecycle. */
  holdSet?: string;
}

/** Firstmate stores a hold's reason as `fm-hold-v1:<base64>`; its plain words, or nothing when it does not decode. Pure. */
export function holdReason(value: string): string {
  const marked = /^fm-hold-v1:([A-Za-z0-9+/]*={0,2})$/.exec(value.trim());
  if (!marked) return value.startsWith("fm-hold-v1:") ? "" : value;
  try {
    const bytes = Buffer.from(marked[1]!, "base64");
    if (bytes.toString("base64") !== marked[1]) return "";
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\s+/g, " ").trim();
  } catch {
    return "";
  }
}

/** Firstmate's backlog.md rows by task id: the full title bearings shortens. Pure. */
export function parseBacklog(markdown: string): Map<string, BacklogEntry> {
  const entries = new Map<string, BacklogEntry>();
  let current: BacklogEntry | undefined;
  for (const line of markdown.split("\n")) {
    const row = /^- \[([ x])\] ([\w.-]+) - (.+)$/.exec(line.trim());
    if (!row) {
      if (current && /^\s+\S/.test(line)) {
        current.notes = ((current.notes ?? "") + " " + line.trim()).trim().slice(0, 2000);
        // The leading stamp is the lifecycle's own: a repeated hold keeps it.
        const set = /^Captain hold set:\s*(\d{4}-\d{2}-\d{2}T\S+)/.exec(line.trim());
        if (set && !current.holdSet) current.holdSet = set[1]!;
      } else if (/^#/.test(line)) current = undefined;
      continue;
    }
    let rest = row[3]!;
    const tags = new Map<string, string>();
    for (let tag = /\s*\(([\w-]+):? ([^()]*)\)\s*$/.exec(rest); tag; tag = /\s*\(([\w-]+):? ([^()]*)\)\s*$/.exec(rest)) {
      tags.set(tag[1]!.toLowerCase(), tag[2]!.trim());
      rest = rest.slice(0, tag.index);
    }
    const title = rest
      .replace(/\s+blocked-by:\s*\S+/g, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\bdata\/\S+/g, "")
      .replace(/\(\s*\)/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) continue;
    const finished = [tags.get("merged"), tags.get("done"), tags.get("landed")].find((value) => value && /^\d{4}-\d{2}-\d{2}/.test(value));
    const hold = holdReason(tags.get("hold") ?? "");
    const since = tags.get("since");
    const url = rest.match(PR_URL)?.[0] ?? rest.match(URL_IN_PROSE)?.[0];
    current = {
      title,
      ...(url ? { url } : {}),
      ...(tags.get("repo") ? { repo: tags.get("repo") } : {}),
      ...(hold ? { hold } : {}),
      ...(since && /^\d{4}-\d{2}-\d{2}/.test(since) ? { since: since.slice(0, 10) } : {}),
      ...(row[1] === "x" && finished ? { finished: finished.slice(0, 10) } : {}),
      ...(row[1] === "x" ? { closed: true } : {}),
    };
    entries.set(row[2]!, current);
  }
  return entries;
}

/** Bearings' shortened line, said whole when the backlog has it. */
function wholeLabel(label: string, full: string): string {
  if (!label.endsWith("…")) return label;
  const kept = label.slice(0, -1).trimEnd().toLowerCase();
  return full.toLowerCase().startsWith(kept.slice(0, Math.min(kept.length, 24))) ? full : label;
}

/** A row's line that only says a worker exists, or is its raw status line: the worker's own note says it plainly. Pure. */
function saysNoStep(detail: string): boolean {
  return /^(?:under way\.?$|(?:paused|done)\s*\[|(?:parked|blocked)\s+at\b)/i.test(detail);
}

export interface TaskExtra {
  at?: string;
  /** When its worker was started, from the task's own record. */
  started?: string;
  shots?: string[];
  /** When the newest of those screenshots was taken. */
  shotAt?: string;
  /** The candidates those shots are, one per version, named from the lab's report. */
  previews?: CandidatePreview[];
  /** The task's own last status note, whole. */
  note?: string;
  /** The screenshot that note names by its path, among `shots`. */
  namedShot?: string;
  /** The Liesel boards its own files link. */
  boards?: string[];
}

/** The picture a worker's status line names by its path ("… shot at /…/data/task/after-390.png"), among the task's own files. Pure. */
export function namedShotIn(line: string, task: string, files: readonly string[]): string | undefined {
  const named = line.match(/[^\s"'`<>()]+\.(?:png|jpe?g|webp|gif)\b/gi) ?? [];
  for (const path of named) {
    const found = files.find((file) => path === file || path.endsWith(`/${task}/${file}`));
    if (found) return found;
  }
  return undefined;
}

const NOTE_CHARS = 180;

/** A worker's status line as one plain sentence: no state prefix, no file paths. Pure. */
export function statusNote(line: string): string {
  const note = str(line)
    .replace(/^[a-z-]+(?:\s*\[[^\]]*\])*\s*:\s*/i, "")
    .replace(/[;,]?\s*(?:screenshots?|shots?|proof|report)?\s*(?:at\s+)?(?:\/private|\/Users|\/tmp|~)\/[^\s;,]+/gi, "")
    .replace(/\s+([;,.])/g, "$1")
    .trim();
  const plain = plainStep(note);
  if (plain.length <= NOTE_CHARS) return plain;
  // Long notes end at a clause, never mid-word.
  const cut = plain.slice(0, NOTE_CHARS);
  const clause = Math.max(cut.lastIndexOf("; "), cut.lastIndexOf(". "));
  return clause > 60 ? cut.slice(0, clause) : cut.replace(/\s+\S*$/, "");
}

/** Holds that ask him to read or remember something rather than to decide. */
const NOT_A_DECISION = /\bready to read\b|\(report \+ artefact\)|(?:^|:\s)Read:|^Remind (?:the )?captain\b/i;

/** Whether a hold asks him to read or remember something rather than to decide, or only tells him something. Pure. */
function notADecision(row: ArtefactRow): boolean {
  if (NOT_A_DECISION.test(row.label) || Boolean(row.detail && NOT_A_DECISION.test(row.detail))) return true;
  // The hold's own reason is what it puts to him: a reason that only reports something is a notice, not a call.
  // (A settled row keeps the words he was last shown, which need not ask: it is judged by the read that settled it.)
  return !row.ledgerOnly && Boolean(row.detail) && onlyTells(row.detail!, row.choices ?? []) && !asksSomething(row.question ?? "");
}

/** A hold nobody has touched for this long, with nothing to answer, is no longer a call. */
export const STALE_CALL_MS = 3 * 24 * 60 * 60 * 1000;

/** Whether a hold is a decision still waiting on him: not a read-me or reminder, and not an old hold with no question to answer. Pure. */
export function isCurrentDecision(row: ArtefactRow, now: number): boolean {
  if (notADecision(row)) return false;
  const touched = row.at ? Date.parse(row.at) : Number.NaN;
  // Answers of its own keep an undated hold a call; once dated, every call ages out after three days.
  if (Number.isNaN(touched)) return Boolean(row.choices?.length);
  return now - touched <= STALE_CALL_MS;
}

export interface EnrichOptions {
  /** Keep each call's original evidence for Core's judgment (`sourceDetail`): set when the executive decides calls. */
  sourceDetail?: boolean;
  /**
   * Keep calls the 3-day rule would drop, so the staff can still be told to close overtaken ones first; the feed then
   * drops them itself (`withCurrentCalls`). Never a way past the rule: nothing that skips it reaches him.
   */
  keepStaleCalls?: boolean;
}

/**
 * The fleet with every call that is no longer a current decision gone (isCurrentDecision: a read-me, a notice, or an
 * old hold with nothing to answer), and its decision change with it, so Core never weighs one either. The 3-day rule
 * is for calls firstmate cannot vouch for: one its own predicate confirms open (it carries the hold's lifecycle)
 * stays, and once old it stays quietly (`quiet`): listed, never rung, never put to him afresh. Pure.
 */
export function withCurrentCalls(fleet: FleetArtefact, now: number): FleetArtefact {
  if (fleet.unavailable) return fleet;
  const confirmed = (row: ArtefactRow) => Boolean(row.holdIdentity) && !notADecision(row);
  const kept = (row: ArtefactRow) => row.ledgerOnly || isCurrentDecision(row, now) || confirmed(row);
  return withoutDroppedDecisions(fleet, fleet.calls.filter(kept).map((row) => (row.ledgerOnly || isCurrentDecision(row, now) ? row : { ...row, quiet: true })));
}

/** The fleet with these calls kept, and the decision change of every call it no longer holds gone with it, so Core never weighs one. Pure. */
function withoutDroppedDecisions(fleet: FleetArtefact, calls: ArtefactRow[]): FleetArtefact {
  const kept = new Set(calls.flatMap((row) => (row.task ? [row.task] : [])));
  const dropped = new Set(fleet.calls.flatMap((row) => (row.task && !kept.has(row.task) ? [row.task] : [])));
  return {
    ...fleet,
    calls,
    ...(fleet.changes && dropped.size ? { changes: fleet.changes.filter((change) => !(change.kind === "decision" && change.taskId && dropped.has(change.taskId))) } : {}),
  };
}

/** Bearings' rows with the backlog's full words, last-report times and screenshots. Pure. */
export function enrichFleet(fleet: FleetArtefact, backlog: Map<string, BacklogEntry>, extras: Map<string, TaskExtra> = new Map(), now = Date.now(), options: EnrichOptions = {}): FleetArtefact {
  const enrich = (row: ArtefactRow, call = false): ArtefactRow => {
    const entry = row.task ? backlog.get(row.task) : undefined;
    const extra = row.task ? extras.get(row.task) : undefined;
    let next: ArtefactRow = { ...row };
    if (entry && call) next = { ...next, label: entry.title, ...(entry.hold ? { detail: entry.hold, ...(options.sourceDetail ? { sourceDetail: [row.sourceDetail, entry.hold].filter(Boolean).join("\n") } : {}) } : {}) };
    else if (entry) next = { ...next, label: wholeLabel(row.label, entry.title) };
    if (entry?.repo) next.repo = entry.repo;
    const related = next.repo ? [...backlog].filter(([task, other]) => task !== row.task && other.repo === next.repo) : [];
    // A hold names its decisions in prose: each one in a plain line, with its own alternatives, and
    // done when the record shows a landed task that names the same work. Only what still asks him stays.
    if (call && entry?.hold) {
      const held = holdDecisions(entry.hold);
      const decisions = held.length ? decisionProgress(held, related.map(([, other]) => other), entry.since) : [];
      const open = decisions.filter((decision) => !decision.done);
      // Several decisions: the card says each in its own plain line and asks the first one still open.
      // One decision keeps the card's own question, as it always has.
      if (decisions.length > 1) {
        const asked = (open[0] ?? decisions[0])!;
        next.decisions = decisions;
        next.question = asked.question;
        next.choices = asked.options;
        if (asked.recommended) {
          // The hold's aside is a fragment ("island + one sheet"): said as its own short sentence.
          const note = asked.note ? /[.!?]$/.test(asked.note) ? asked.note : `${capitalise(asked.note)}.` : "";
          next.recommendation = { option: asked.recommended, rationale: note };
        }
      } else {
        next.choices = decisionChoices(entry.hold);
      }
      // Nothing is left to answer: it leaves Needs you as settled, never as a decision.
      if (decisions.length && !open.length) next.ledgerOnly = true;
      next.references = reviewLinks(proseLinks(entry.hold), next.url);
    }
    // A report or lab whose board is named only by the call that follows it ("dir-controls-lab-choice")
    // still links that board: the board is where he looks at the work.
    if (!call && entry && row.task && !next.references?.length) {
      const said = [entry.hold, entry.notes, ...[...backlog].filter(([task]) => task.startsWith(`${row.task}-`)).flatMap(([, other]) => [other.hold, other.notes])].filter(Boolean).join(" ");
      const boards = proseLinks(said).filter((url) => LIESEL_BOARD.test(url));
      if (boards.length) next.references = reviewLinks(boards, next.url);
    }
    if (next.repo) {
      next.context = related.slice(-6).map(([, other]) => `${other.finished ? `Finished ${other.finished}` : "Still open"}: ${other.title}. ${other.notes ?? ""}`).join("\n").slice(0, 2400);
    }
    if (call && (entry?.since || entry?.holdSet)) next.raised = entry.since ?? entry.holdSet!.slice(0, 10);
    if (extra?.at) next.at = extra.at;
    // A call no worker reports on dates from when its hold was set: the start of this call, not of its task.
    else if (call && (entry?.holdSet || entry?.since)) next.at = entry.holdSet ?? entry.since;
    if (extra?.started) next.started = extra.started;
    if (extra?.note && next.detail && !call) next.detail = saysNoStep(next.detail) ? extra.note : wholeLabel(next.detail, extra.note);
    if (extra?.shots?.length) {
      next.shots = extra.shots;
      if (extra.namedShot) next.namedShot = extra.namedShot;
    } else if (entry) {
      // No pictures of its own: the lab or report its words point at has them.
      const dir = referencedDirs(entry).find((name) => name !== row.task && extras.get(name)?.shots?.length);
      if (dir) next = { ...next, shots: extras.get(dir)!.shots!, shotDir: dir };
    }
    // A board its own files link (an Imogen task's "posted on http://…:4747/board/…") is where he looks at it.
    if (!next.references?.length && extra?.boards?.length) next.references = reviewLinks(extra.boards, next.url ?? entry?.url);
    const previews = extra?.previews?.length ? extra.previews : next.shotDir ? extras.get(next.shotDir)?.previews : undefined;
    if (previews?.length) next.previews = previews;
    if (!next.url && entry?.url) next.url = entry.url;
    // An update that names its board only in its words ("reply posted on http://127.0.0.1:4747/board/…") links it too.
    const linked = new Set([next.url, ...(next.references ?? []).map((link) => link.url)]);
    const spoken = proseLinks(next.detail ?? "").find((url) => LIESEL_BOARD.test(url) && !linked.has(url));
    if (spoken && ![...linked].some((url) => boardKeyOf(url) === boardKeyOf(spoken))) {
      next.references = [...(next.references ?? []), { label: "Open board", url: spoken }];
    }
    const board = [next.url, ...(next.references ?? []).map((link) => link.url)].map(boardKeyOf).find(Boolean);
    if (board) next.board = board;
    return next;
  };
  if (fleet.unavailable) return fleet;
  return {
    ...withoutDroppedDecisions(fleet, fleet.calls.map((row) => (row.ledgerOnly ? row : enrich(row, true))).filter((row) => (row.ledgerOnly || options.keepStaleCalls ? !notADecision(row) : isCurrentDecision(row, now)))),
    live: fleet.live.map((row) => enrich(row)),
    ready: fleet.ready.map((row) => enrich(row)),
    landed: fleet.landed.map((row) => enrich(row)),
    held: fleet.held.map((row) => enrich(row)),
    next: fleet.next.map((row) => enrich(row)),
  };
}

export function firstmateChangesFromFleet(fleet: FleetArtefact): FirstmateChange[] {
  const changes = new Map<string, FirstmateChange>();
  const add = (change: FirstmateChange) => changes.set(`${change.taskId ?? change.eventId}:${change.state}`, change);
  for (const change of fleet.changes ?? []) add(change);
  for (const row of fleet.calls) {
    if (row.ledgerOnly) continue;
    const original = fleet.changes?.find((change) => change.taskId === row.task && change.kind === "decision");
    add({
      eventId: `decision:${row.task ?? row.label}`,
      ...(row.task ? { taskId: row.task } : {}),
      kind: "decision",
      state: "needs-decision",
      label: row.label,
      detail: [original?.detail, row.sourceDetail ?? row.detail, row.context].filter(Boolean).join("\n"),
      goalContext: row.context,
      // One question, one identity: its hold's lifecycle when firstmate names it, else its raising (callId), never
      // its words or its sibling rows, so an edit elsewhere in the repo never re-files it.
      questionIdentity: questionIdentityOf(row),
      ...(FLYD_ORIGINATED_TASK.test([row.label, row.detail, row.context].filter(Boolean).join("\n")) ? { flydOriginated: true } : {}),
      ...(row.quiet ? { quiet: true } : {}),
      evidenceRefs: row.task ? [`firstmate-task:${row.task}`] : [],
    });
  }
  for (const row of [...fleet.ready, ...fleet.landed]) {
    if (fleet.changes?.some((change) => change.taskId === row.task && change.kind === "fleet_state")) continue;
    add({
      eventId: `result:${row.task ?? row.label}`,
      ...(row.task ? { taskId: row.task } : {}),
      kind: "fleet_state",
      state: "done",
      label: row.label,
      detail: [row.sourceDetail ?? row.detail ?? row.status, row.url].filter(Boolean).join("\n"),
      evidenceRefs: row.task ? [`firstmate-task:${row.task}`] : [],
    });
  }
  for (const row of [...fleet.live, ...fleet.held, ...fleet.next]) {
    if (fleet.changes?.some((change) => change.taskId === row.task && change.kind === "fleet_state")) continue;
    const state = row.status ?? (fleet.live.includes(row) ? "working" : fleet.next.includes(row) ? "queued" : "unknown");
    add({
      eventId: `status:${row.task ?? row.label}`,
      ...(row.task ? { taskId: row.task } : {}),
      kind: "fleet_state",
      state,
      label: row.label,
      detail: row.sourceDetail ?? row.detail ?? "",
      evidenceRefs: row.task ? [`firstmate-task:${row.task}`] : [],
    });
  }
  return [...changes.values()].slice(0, 40);
}

/** Domain runs Flyd held for its own attention after their boss could not settle them, until the run moves on. */
export function heldForAttention(): ArtefactRow[] {
  const rows = new Map<string, ArtefactRow>();
  for (const verdict of readVerdicts()) {
    if (!verdict.held || verdict.shortfalls.length || !verdict.source.startsWith("domain:")) continue;
    const task = verdict.source.slice("domain:".length);
    const run = readDomainRun(task);
    if (!run?.notified || run.updatedAt > verdict.at) continue;
    // A run that finished has nothing left for him: it is done work, told in its own result, not a call.
    const brief = run.status === "completed" ? run.result?.brief?.trim() : "";
    rows.set(task, brief ? { label: brief, task, status: "landed", at: run.updatedAt } : { label: run.request.intendedOutcome, task, status: "needs attention", at: verdict.at });
  }
  return [...rows.values()];
}

export function projectFleetDecisions(fleet: FleetArtefact, decisions: readonly ExecutiveDecisionRecord[], attention: readonly ArtefactRow[] = []): FleetArtefact {
  const byTask = new Map<string, ExecutiveDecisionRecord>();
  for (const decision of decisions) {
    if (!decision.taskId) continue;
    const previous = byTask.get(decision.taskId);
    if (previous?.disposition === "ask_george" && previous.show) continue;
    byTask.set(decision.taskId, decision);
  }
  // A George choice can come from a work row's state as well as from an open decision.
  const askedIn = new Set(fleet.calls.map((row) => row.task));
  const stateRows = [...fleet.live, ...fleet.ready, ...fleet.landed, ...fleet.held, ...fleet.next]
    .filter((row) => row.task && !askedIn.has(row.task) && askedIn.add(row.task));
  // Firstmate's own open decision is a call by definition: its word is the
  // source, and the executive only has a say in how the call is worded.
  const candidates = [
    ...fleet.calls.map((row) => ({ row, firstmate: true })),
    ...stateRows.map((row) => ({ row, firstmate: false })),
  ];
  // A call his standing rules settled for him leaves Needs you: one quiet handled line says what Flyd answered, and he can take it back.
  const handled: ArtefactRow[] = [];
  const settledTasks = new Set<string>();
  // The latest answer per task, unless a later decision put the call to him after all.
  const settledBy = new Map<string, ExecutiveDecisionRecord>();
  for (const decision of decisions) {
    if (!decision.taskId) continue;
    if (decision.disposition === "ask_george" && decision.show) settledBy.delete(decision.taskId);
    else if (decision.settled) settledBy.set(decision.taskId, decision);
  }
  for (const decision of settledBy.values()) {
    if (!decision.settled || decision.settled.takenBack || !decision.taskId) continue;
    // An answer whose note did not arrive is not handled: the call stays his.
    if (decision.action && decision.verification.status !== "verified" && decision.verification.status !== "pending") continue;
    settledTasks.add(decision.taskId);
    if (!decision.settled.line) continue;
    const row = candidates.find((candidate) => candidate.row.task === decision.taskId)?.row;
    handled.push({
      label: decision.settled.line,
      task: decision.taskId,
      status: "handled",
      executiveDecisionId: decision.decisionId,
      at: decision.createdAt,
      ...(row?.repo ? { repo: row.repo } : {}),
    });
  }
  const tasks = candidates.flatMap(({ row }) => row.task ? [row.task] : []);
  const calls = candidates.flatMap(({ row, firstmate }) => {
    if (row.ledgerOnly) return [row];
    if (row.task && settledTasks.has(row.task)) return [];
    const decision = row.task ? byTask.get(row.task) : undefined;
    // An internal call answered and sent back to its boss is not a call on George.
    if (decision?.disposition === "handle_internally" && decision.action) return [];
    const asked = decision?.disposition === "ask_george" && decision.show && decision.question.trim() ? decision : undefined;
    // A rewrite that never came or was not grounded is not a reason to drop
    // Firstmate's decision, nor to show it in Firstmate's own words: it asks
    // him in plain words by fixed rules, or waits while its boss restates it.
    if (!asked) {
      if (!firstmate) return [];
      const plain = plainQuestionFor(row.question ?? row.label, tasks);
      const detail = row.detail ? plainQuestionFor(row.detail, tasks) : null;
      if (plain) return [{ ...row, title: row.title ?? row.label, label: plain, ...(row.question ? { question: plain } : {}), detail: detail ?? undefined }];
      if (row.ownershipUnconfirmed) return [{ ...row, title: row.title ?? row.label }];
      const { question: _question, detail: _detail, choices: _choices, ...held } = row;
      return [{ ...held, label: `A call on ${row.repo ?? "your work"} is waiting; Flyd is getting it restated.` }];
    }
    return [{
      ...row,
      executiveDecisionId: asked.decisionId,
      status: "Needs your choice",
      title: row.title ?? row.label,
      label: asked.question,
      question: asked.question,
      // The executive decision's own grounded options win; a row that already
      // parsed its choices from the hold keeps them rather than losing them to
      // an empty list. A recommendation that names no option is not shown as one.
      choices: asked.options?.length ? asked.options : (row.choices ?? []),
      ...(asked.recommendation?.option ? { recommendation: asked.recommendation, detail: recommendationText(asked.recommendation) } : {}),
    }];
  });
  const verified = [...fleet.ready, ...fleet.landed].flatMap((row) => {
    const decision = row.task ? byTask.get(row.task) : undefined;
    if (decision?.disposition !== "handle_internally" || !decision.show || decision.verification.status !== "verified") return [];
    return [{
      ...row,
      // When the work finished: its own report time, else when Flyd verified it had landed (never invented).
      ...(!row.at && decision.createdAt ? { at: decision.createdAt } : {}),
      executiveDecisionId: decision.decisionId,
      // Finished work keeps its own row: the notification line is only what he is told.
      ...(decision.delivery ? {} : { label: decision.summary, detail: undefined }),
      status: "verified",
      ...(decision.notify ? { notable: true } : {}),
    }];
  });
  const asking = new Set(calls.map((row) => row.task));
  const failed = fleet.held.flatMap((row) => row.status === "failed" && !asking.has(row.task) ? [{ ...row, detail: undefined }] : []);
  // Paused is lifecycle, not a fault: the executive keeps it off his notifications, never off the screen.
  const paused = fleet.held.flatMap((row) => row.status === "paused" && !row.ledgerOnly
    ? [{ ...row, detail: row.detail && saysNoStep(row.detail) ? undefined : row.detail }] : []);
  const finished = attention.filter((row) => row.status === "landed");
  const open = attention.filter((row) => row.status !== "landed");
  const current = (rows: ArtefactRow[]) => rows.filter((row) => !row.ledgerOnly);
  const verifiedTasks = new Set(verified.map((row) => row.task));
  return {
    ...emptyFleet(),
    ...(fleet.generated ? { generated: fleet.generated } : {}),
    ...(fleet.unavailable ? { unavailable: fleet.unavailable } : {}),
    calls,
    live: current(fleet.live),
    ready: current(fleet.ready).filter((row) => !verifiedTasks.has(row.task)),
    next: current(fleet.next),
    landed: [...handled, ...verified, ...current(fleet.landed).filter((row) => !verifiedTasks.has(row.task)), ...finished],
    held: [...failed, ...paused, ...open],
  };
}

/** The firstmate data directories a backlog row's words point at ("report data/gnm-lab/report.md"). Pure. */
export function referencedDirs(entry: BacklogEntry): string[] {
  const text = `${entry.hold ?? ""} ${entry.notes ?? ""}`;
  return [...new Set([...text.matchAll(/\bdata\/([\w-][\w.-]*)\//g)].map((match) => match[1]!))];
}

/** How far back finished work still counts as just landed. */
export const RECENT_DAYS = 3;

/**
 * Work that finished in the last few days, newest first: firstmate moves done
 * rows to its archive, and its snapshot keeps only the last six landings, so
 * the work worth showing (the pictures of it) is found here. Pure.
 */
export function recentlyFinished(entries: Map<string, BacklogEntry>, now: number, days = RECENT_DAYS): Array<{ task: string; entry: BacklogEntry }> {
  const since = new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  return [...entries]
    .map(([task, entry], index) => ({ task, entry, index }))
    .filter(({ entry }) => entry.finished && entry.finished >= since)
    // Same day: the archive's later rows are the newer ones.
    .sort((a, b) => b.entry.finished!.localeCompare(a.entry.finished!) || b.index - a.index)
    .map(({ task, entry }) => ({ task, entry }));
}

/** The option a hold recommends ("1 Evergreen luxe (recommended after round 1: …)"), when it names one. Pure. */
export function recommendedChoice(question: string): string | undefined {
  const match = question.match(/(?:^|:\s*|,\s*)\d+\s+([^,(]+?)\s*\(recommended\b/i);
  return match ? match[1]!.trim() : undefined;
}

/**
 * A hold's question in plain words: who asks and the numbered options gone (the
 * buttons say them), and the file paths and board addresses in brackets with them.
 * "Captain picks the Christmas direction for the site from the lab (board …): 1 …"
 * reads "Pick the Christmas direction for the site from the lab". Pure.
 */
export function plainQuestion(question: string): string {
  let asked = question
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/:\s*1\s[\s\S]*$/, "")
    .replace(/[\s:;,.]+$/, "")
    .trim();
  // "Captain picks …" is said about him; to him it is "Pick …".
  const captain = asked.match(/^(?:the\s+)?captain\s+(\w+)\b/i);
  if (captain) asked = captain[1]!.replace(/(sh|ch|x)es$/i, "$1").replace(/([^s])s$/i, "$1") + asked.slice(captain[0].length);
  return asked ? asked.charAt(0).toUpperCase() + asked.slice(1) : "";
}

export function decisionChoices(question: string): string[] {
  const choices = [...question.matchAll(/(?:^|:\s*|,\s*)(\d+)\s+(.+?)(?=,\s*\d+\s+|,?\s+or a mix\b|$)/g)]
    .map((match) => match[2]!.replace(/\s*\([^)]*\)/g, "").replace(/[.,;]+$/, "").trim());
  return choices.length >= 2 && choices.length <= 8 ? choices : [];
}

/** One decision a hold puts to him, in one plain line with its own alternatives. */
export interface HoldDecision {
  /** What it asks, in one line: "Ship fixes 1-3 from the report first". */
  question: string;
  /** What he can pick, plain: "Yes", "No", "V3 Notch". */
  options: string[];
  /** The option the work recommends, when it names one. */
  recommended?: string;
  /** The recommended option's own words, when it has them: "island + one sheet". */
  note?: string;
  /** What already answered it, from the record of what landed: "Done: … (flyd #238)". */
  done?: string;
}

const RECOMMENDS = /\brecommend/i;

/** Words a check of what a decision says compares: lower case, no punctuation, no bare dashes. */
function words(text: string): string[] {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter((word) => word && word !== "-");
}

/** Commas at the top level only, so a choice's own "(a, b)" stays whole. Pure. */
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (character === "(") depth += 1;
    else if (character === ")") depth = Math.max(0, depth - 1);
    else if (character === "," && depth === 0) { parts.push(text.slice(start, index)); start = index + 1; }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Where the question ends and its alternatives begin: the first colon outside any "(…)", or -1. Pure. */
function topColon(text: string): number {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (character === "(") depth += 1;
    else if (character === ")") depth = Math.max(0, depth - 1);
    else if (character === ":" && depth === 0) return index;
  }
  return -1;
}

/** An option's own aside, with the recommendation clause taken out: "island + one sheet". Pure. */
function aside(raw: string): string | undefined {
  const inside = /\(([^)]*)\)/.exec(raw)?.[1] ?? "";
  const kept = inside.split(/;/)[0]!.replace(/recommend[^;]*/i, "").replace(/[;,\s]+$/, "").trim();
  return kept || undefined;
}

/** "anything beyond news…?", "anything else?", "any more?": asks whether there is more. */
const ANYTHING_MORE = /^(?:is there\s+)?any(?:thing|\s+more|\s+others?)\b[^?]*\?$/i;
/** The one answer to "anything more?" that needs no words of his. */
export const NOTHING_MORE = "No, that's all";

/** "A (aside) or B": the alternatives either side of a top-level "or", when there are two. Pure. */
function splitOr(text: string): string[] {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (character === "(") depth += 1;
    else if (character === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && /^\sor\s/i.test(text.slice(index, index + 4))) {
      const parts = [text.slice(0, index), text.slice(index + 4)].map((part) => part.trim());
      return parts.every(Boolean) && !/\sor\s/i.test(parts[1]!) ? parts : [];
    }
  }
  return [];
}

/** One numbered decision out of a hold's prose, or undefined when there are no words to ask with. Pure. */
function decisionFrom(body: string): HoldDecision | undefined {
  // Where the hold says its material sits belongs to the artefact, not to the decision.
  let text = body.trim();
  for (let trimmed = ""; trimmed !== text;) {
    trimmed = text;
    text = text
      .replace(/[\s,;.]+$/, "")
      .replace(/\s*\(\s*(?:board|lab)\s+[^)\s]*[/.:][^)]*\)$/i, "")
      .replace(/(?:^|[\s,;.]+)(?:board|lab)\s+\S*[/.:]\S*$/i, "");
  }
  text = text.replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  const options: string[] = [];
  // "… - yes/no" asks him to go ahead or not.
  const yesNo = /\s*[-–—]\s*yes\s*\/\s*no\s*$/i.exec(text);
  if (yesNo) { text = text.slice(0, yesNo.index); options.push("Yes", "No"); }
  const colon = yesNo ? -1 : topColon(text);
  const after = colon > 0 ? text.slice(colon + 1) : "";
  let listed = colon > 0 ? splitTop(after) : [];
  // "horoscope source: AstroVed (moon sign) or another": two alternatives joined by "or" alone.
  if (colon > 0 && listed.length < 2 && !/\?\s*$/.test(after)) listed = splitOr(after);
  // "News tab: anything beyond news, weather and horoscope?" asks for more, not a pick among a list.
  const askingMore = colon > 0 && ANYTHING_MORE.test(after.trim());
  if (askingMore) listed = [];
  const asked = colon > 0 && (listed.length >= 2 || options.length) ? text.slice(0, colon) : text;
  let recommended: string | undefined;
  let note: string | undefined;
  // The alternatives after a colon are the choice; the words before it are the question.
  if (listed.length >= 2) {
    for (const raw of listed) {
      // "…, or drop?": the last alternative carries the sentence's "or" and its question mark.
      const option = raw.replace(/\s*\([^)]*\)/g, "").replace(/^or\s+/i, "").replace(/[.;,?]+$/, "").trim();
      if (!option) continue;
      const named = option.charAt(0).toUpperCase() + option.slice(1);
      options.push(named);
      if (!recommended && RECOMMENDS.test(raw)) { recommended = named; note = aside(raw); }
    }
  }
  const question = asked
    .replace(/\s*\([^)]*\)/g, " ")
    .replace(/^[\s,;:.-]+/, "")
    .replace(/[\s,;:.-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!question) return undefined;
  return {
    question: question.charAt(0).toUpperCase() + question.slice(1),
    // One alternative is not a choice: his own words answer it. Asking for anything more has one
    // answer to tap (there is nothing more); anything else is his to say.
    options: options.length >= 2 ? options : askingMore ? [NOTHING_MORE] : [],
    ...(recommended ? { recommended, ...(note ? { note } : {}) } : {}),
  };
}

/**
 * Every decision a hold puts to him, in the hold's own order: "(1) … ; (2) which … of V1, V2, V3"
 * is two decisions, each with its own alternatives. A hold that numbers nothing is one decision. Pure.
 */
export function holdDecisions(hold: string): HoldDecision[] {
  const decisions = (bodies: string[]): HoldDecision[] => bodies.map((body) => decisionFrom(body.replace(/^[\s;,-]+/, ""))).filter((decision): decision is HoldDecision => Boolean(decision));
  const asked = numberedChoice(hold);
  if (asked) return [asked];
  const { items, bracketed } = numberedItems(hold);
  if (items.length < 2) return decisions([hold]);
  const split = decisions(items.map((item) => item.body));
  // "Pick one: 1) Departures 2) Picture desk" numbers answers, not questions: it stays one decision.
  return split.length >= 2 && (!bracketed || items.some(asksOwn)) ? split : decisions([hold]);
}

/** A hold's numbered items, each with where it starts, and whether they are numbered with a bracket only. Pure. */
function numberedItems(hold: string): { items: Array<{ at: number; body: string }>; bracketed: boolean } {
  let items = [...hold.matchAll(/\((\d+)\)\s*([\s\S]*?)(?=\s*\(\d+\)\s|$)/g)].map((match) => ({ at: match.index, body: match[2]! }));
  // "Review and 1. Opinion section: …? 2. Reports band heading: …? 3. …": numbered the other way.
  if (items.length < 2) items = [...hold.matchAll(/(?:^|\s)\d\.\s+([\s\S]*?)(?=\s+\d\.\s|$)/g)].map((match) => ({ at: match.index, body: match[1]! }));
  if (items.length >= 2) return { items, bracketed: false };
  // "Three calls: 1) WhatsApp card: remove it, or keep it; 2) horoscope source: …": numbered with a bracket only.
  items = [...hold.matchAll(/(?:^|[\s:;,])\d+\)\s+([\s\S]*?)(?=[\s;,]+\d+\)\s|$)/g)].map((match) => ({ at: match.index, body: match[1]! }));
  return { items, bracketed: true };
}

/**
 * Whether a numbered item asks its own question: it names its own answers ("remove it, or keep it",
 * "- yes/no", "anything beyond …?"), or it ends on a question mark that is not the sentence's last. Pure.
 */
function asksOwn(item: { body: string }, index: number, items: Array<{ body: string }>): boolean {
  const body = item.body.trim();
  if (index < items.length - 1 && /\?$/.test(body)) return true;
  return Boolean(decisionFrom(body.replace(/^[\s;,-]+/, ""))?.options.length) && /\bor\b|yes\s*\/\s*no|\?/i.test(body);
}

/**
 * One question whose answers are numbered: "Which should I build? 1. Departures 2. Notch?" or
 * "Pick one: 1) Departures 2) Picture desk". Undefined when the numbers are questions of their own. Pure.
 */
export function numberedChoice(hold: string): HoldDecision | undefined {
  const { items } = numberedItems(hold);
  if (items.length < 2 || items.some(asksOwn)) return undefined;
  const lead = hold.slice(0, items[0]!.at).trim().split(/[.!?]\s+(?=\S)/).at(-1) ?? "";
  if (!/[?:]$/.test(lead) || !/^(?:which|what|pick|choose|select)\b|\b(?:want me to|should i|do you want)\b/i.test(lead)) return undefined;
  const options: string[] = [];
  let recommended: string | undefined;
  for (const { body } of items) {
    // "Departures: big type, quiet" describes the answer; its name is the button.
    const option = body.replace(/:[\s\S]*$/, "").replace(/\s*\([^)]*\)/g, "").replace(/(?:[\s,;]+or)?[\s.;,?]*$/i, "").replace(/^or\s+/i, "").trim();
    if (!option) continue;
    const named = option.charAt(0).toUpperCase() + option.slice(1);
    options.push(named);
    if (!recommended && RECOMMENDS.test(body)) recommended = named;
  }
  if (options.length < 2) return undefined;
  const question = lead.replace(/[\s:]+$/, "");
  return { question: question.charAt(0).toUpperCase() + question.slice(1), options, ...(recommended ? { recommended } : {}) };
}

/** Whether two lines share a run of words specific enough to say they are about the same thing. Pure. */
export function sharesRun(a: string, b: string): boolean {
  const one = words(a);
  const other = words(b);
  const shared = (length: number, pick: (slice: string[]) => boolean): boolean => {
    for (let start = 0; start + length <= one.length; start += 1) {
      const slice = one.slice(start, start + length);
      if (!pick(slice)) continue;
      for (let at = 0; at + length <= other.length; at += 1) {
        if (slice.every((word, index) => other[at + index] === word)) return true;
      }
    }
    return false;
  };
  // Three words carrying a number name one piece of work ("fixes 1-3 from"); so does a named
  // thing with its number ("v3 notch"). A run of plain words is any two tasks' shared phrasing.
  return shared(3, (slice) => slice.some((word) => /\d/.test(word)))
    || shared(2, (slice) => slice.some((word) => /\d/.test(word) && /\p{L}/u.test(word)) && slice.every((word) => word.length > 1));
}

/** A report or lab the work wrote up for him to read: what raised a decision, never what answered it. Pure. */
function writeUp(task: { title: string; notes?: string; url?: string }): boolean {
  const said = `${task.title} ${task.notes ?? ""}`;
  return /\(report \+ artefact\)|\bready to read\b/i.test(said)
    || /^\s*(?:lab|report|research|scout)\b/i.test(task.title)
    || /(?:^|\/)data\/\S+\.(?:md|html)$/i.test(task.url ?? "");
}

/**
 * The decisions with whichever of them a landed change has already answered marked done: a
 * task that landed (finished, with its PR or other link) on or after the day the hold was raised,
 * and names the same work, says so plainly ("Done: … (flyd #238)") — from the backlog's own
 * record, never invented. The report or lab that raised the decision never answers it. Pure.
 */
export function decisionProgress(decisions: readonly HoldDecision[], tasks: ReadonlyArray<{ title: string; notes?: string; url?: string; finished?: string }>, since?: string): HoldDecision[] {
  const landed = tasks.filter((task) => task.finished && task.url && (!since || task.finished >= since) && !writeUp(task));
  return decisions.map((decision) => {
    // Its own words and the things it offers to pick: the landed work names one of them.
    const about = [decision.question, ...decision.options].join(" ");
    const answered = landed.find((task) => sharesRun(about, `${task.title} ${task.notes ?? ""}`));
    if (!answered) return decision;
    return { ...decision, done: `Done: ${answered.title}${answered.url ? ` (${linkLabel(answered.url)})` : ""}` };
  });
}

/** The seven days "landed this week" covers, oldest first, as YYYY-MM-DD. Pure. */
function weekDays(now: number): string[] {
  return Array.from({ length: 7 }, (_unused, back) => new Date(now - (6 - back) * 86_400_000).toISOString().slice(0, 10));
}

/** How much landed on each of the last seven days, from the backlog's finish dates. Pure. */
export function landedByDay(backlog: Map<string, BacklogEntry>, now: number): DayCount[] {
  const days: DayCount[] = weekDays(now).map((day) => ({ day, count: 0 }));
  for (const entry of backlog.values()) {
    const day = days.find((slot) => slot.day === entry.finished);
    if (day) day.count += 1;
  }
  return days;
}

/** Every piece of work that landed in that week, newest first, one row each. Pure. */
export function weekLandedRows(entries: Map<string, BacklogEntry>, now: number): ArtefactRow[] {
  const week = new Set(weekDays(now));
  return [...entries]
    .filter(([, entry]) => Boolean(entry.finished && week.has(entry.finished)))
    .sort((a, b) => (b[1].finished ?? "").localeCompare(a[1].finished ?? ""))
    .map(([task, entry]) => ({
      label: entry.title,
      task,
      status: "landed",
      at: entry.finished!,
      ...(entry.repo ? { repo: entry.repo } : {}),
      ...(entry.url ? { url: entry.url } : {}),
    }));
}

const IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
/** A task's written files: its report and notes, where the boards it posted to are named. */
const TEXT_FILE = new Set([".md", ".txt", ".json"]);
export const SHOTS_PER_TASK = 4;
/** Smaller than this is an icon or a texture, not a picture of the work. */
const MIN_SHOT_BYTES = 12_000;

export type Device = "phone" | "tablet" | "desktop";

/** What a screenshot's name says it was taken on, when it says. Pure. */
export function deviceOf(path: string): Device | undefined {
  const name = path.toLowerCase().split("/").pop() ?? "";
  const width = (widths: string) => new RegExp(`(?:^|[^0-9])(?:${widths})(?:[^0-9]|$)`).test(name);
  const named: Device[] = [];
  if (/phone|mobile|android/.test(name) || width("360|375|390|393|402|412|414|428|430")) named.push("phone");
  if (/ipad|tablet/.test(name) || width("768|810|820|834")) named.push("tablet");
  if (/desk|laptop|wide/.test(name) || width("1024|1080|1200|1280|1366|1440|1512|1536|1600|1680|1728|1920|2560")) named.push("desktop");
  // A name that names more than one screen is a composite ("…-desktop-and-phone.png"): it is its own picture.
  return named.length === 1 ? named[0] : undefined;
}

/**
 * The screenshots worth showing from a task's files: "after" shots before
 * "before" ones, newest first, and when the work was captured on more than one
 * device, the best desktop and phone shots lead so the screen can show the
 * pair. Pure.
 */
const MAX_HASHED_SHOT_BYTES = 8_000_000;

/** A lab's review set: one named shot per version and device ("review/v2-front-page-desktop.png"). */
const REVIEW_SHOT = /^review\/v\d+[-_]/i;
/** Every version of a lab, desktop and phone, but never a wall of them. */
export const REVIEW_SHOTS_MAX = 12;
/** A lab's candidates: one desktop shot per version ("shots/v10-desktop.png"), its phone shot beside it. */
const VERSION_SHOT = /(?:^|\/)shots\/v(\d+)-(desktop|phone)\.png$/i;

/** The version a shot belongs to, and which screen it is; null for anything else. Pure. */
function versionShot(path: string): { version: number; device: string } | null {
  const match = VERSION_SHOT.exec(path);
  return match ? { version: Number(match[1]), device: match[2]!.toLowerCase() } : null;
}

/**
 * The candidates a set of version shots is, one per version in version order,
 * named from the lab's report ("| 10 | Edit the page | …"), with the phone shot
 * beside the desktop one. Pure.
 */
export function labPreviews(shots: string[], report: string): CandidatePreview[] {
  const names = new Map<string, string>();
  for (const row of report.split("\n")) {
    const cells = /^\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|/.exec(row);
    if (cells && !names.has(cells[1]!)) names.set(cells[1]!, cells[2]!.replace(/\s+/g, " ").trim());
  }
  const versions = new Map<number, { desktop?: string; phone?: string }>();
  for (const shot of shots) {
    const found = versionShot(shot);
    if (!found) continue;
    const held = versions.get(found.version) ?? {};
    if (found.device === "desktop") held.desktop = shot;
    else held.phone = shot;
    versions.set(found.version, held);
  }
  return [...versions]
    .filter(([, held]) => Boolean(held.desktop))
    .sort(([a], [b]) => a - b)
    .map(([version, held]) => {
      const name = names.get(String(version));
      return { label: name ? `V${version} · ${name}` : `V${version}`, image: held.desktop!, ...(held.phone ? { phone: held.phone } : {}) };
    });
}

export function pickShots(files: Array<{ path: string; mtime: number; size?: number; hash?: string }>): string[] {
  // What the captain sent in (his screenshots, his artwork) is the ask, not the work.
  const all = files.filter((file) => IMAGE.has(extname(file.path).toLowerCase()) && (file.size === undefined || file.size >= MIN_SHOT_BYTES) && !/captain/i.test(file.path));
  // A lab that left a review set is judged on it alone: every version, in version order, so
  // the choice is between the versions themselves, not whichever crops were taken last.
  const review = all.filter((file) => REVIEW_SHOT.test(file.path))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  if (review.length) return review.slice(0, REVIEW_SHOTS_MAX).map((file) => file.path);
  // A lab that saved one shot per version is judged the same way: every candidate,
  // in version order, desktop before the phone beside it.
  const versions = all.filter((file) => versionShot(file.path))
    .sort((a, b) => {
      const one = versionShot(a.path)!;
      const two = versionShot(b.path)!;
      return one.version - two.version || one.device.localeCompare(two.device);
    });
  if (new Set(versions.map((file) => versionShot(file.path)!.version)).size >= 2) return versions.slice(0, REVIEW_SHOTS_MAX * 2).map((file) => file.path);
  // The same picture saved twice (a copy under another name) is shown once.
  const seen = new Set<string>();
  const images = all.filter((file) => !file.hash || (!seen.has(file.hash) && Boolean(seen.add(file.hash))));
  // "Before" shots and references come last: they are not the work.
  const score = (path: string) => (/\bafter\b|after[-_]/i.test(path) ? 0 : /\bbefore\b|before[-_]|reference|inspiration/i.test(path) ? 2 : 1);
  const ranked = [...images].sort((a, b) => score(a.path) - score(b.path) || b.mtime - a.mtime).map((file) => file.path);
  const lead = (["desktop", "phone"] as const).map((device) => ranked.find((path) => deviceOf(path) === device)).filter((path): path is string => Boolean(path));
  const ordered = lead.length === 2 ? [...lead, ...ranked.filter((path) => !lead.includes(path))] : ranked;
  return ordered.slice(0, SHOTS_PER_TASK);
}

/** A commitment older than this is not news to him. */
const MEMORY_FRESH_MS = 7 * 86_400_000;

/** The one line Flyd carries from its own memory: the newest open commitment still fresh. Pure. */
export function memoryHighlights(markdown: string, now = Date.now()): string[] {
  const section = markdown.split(/^##\s+Commitments\s*$/m)[1]?.split(/^##\s+/m)[0];
  if (!section) return [];
  const lines = section
    .split("\n")
    .filter((entry) => {
      const noted = /<!--p:(\d{4}-\d{2}-\d{2})-->/.exec(entry)?.[1];
      return !noted || now - Date.parse(noted) < MEMORY_FRESH_MS;
    })
    .map((entry) => entry.replace(/<!--[\s\S]*?-->/g, "").trim())
    .filter((entry) => entry.startsWith("- "));
  const line = lines.at(-1);
  return line ? [line.slice(2).trim()] : [];
}

/** The newest relevant item from the scout edition. Pure. */
export function newsHighlights(raw: unknown): ArtefactNews[] {
  if (!raw || typeof raw !== "object") return [];
  const items = rows((raw as Record<string, unknown>).items).filter((item) => str(item.kind) === "worth" || str(item.kind) === "relevant" || !str(item.kind));
  return items.slice(0, 1).map((item) => ({ title: str(item.title), url: httpUrl(item.url), why: str(item.why) || undefined })).filter((item) => item.title);
}

export function tasteHighlights(markdown: string): string[] {
  return markdown
    .split("\n")
    .filter((line) => /^- /.test(line))
    .map((line) => line.replace(/<!--[\s\S]*?-->/g, "").slice(2).trim())
    .filter(Boolean)
    .slice(0, 3);
}

/** When the work a row names last moved, for ordering newest first; 0 when it says nothing. Pure. */
function rowMovedAt(row: ArtefactRow): number {
  const at = row.at ?? row.started ?? row.raised;
  const moved = at ? Date.parse(at) : Number.NaN;
  return Number.isNaN(moved) ? 0 : moved;
}

/** The rows of one kind the artefact shows, this read's rows first and newest of them leading. Pure. */
export function shownRows(list: ArtefactRow[] | undefined, limit: number): ArtefactRow[] {
  return [...(list ?? [])].sort((a, b) => (a.ledgerOnly ? 1 : 0) - (b.ledgerOnly ? 1 : 0) || newestFirst(a, b)).slice(0, limit);
}

function newestFirst(a: ArtefactRow, b: ArtefactRow): number {
  return rowMovedAt(b) - rowMovedAt(a) || (b.shots?.length ? 1 : 0) - (a.shots?.length ? 1 : 0);
}

/** The calls the artefact shows, newest first: up to its limit of open ones, and every settled one in its own place. Pure. */
function shownCalls(list: ArtefactRow[] | undefined): ArtefactRow[] {
  const open = new Set(shownRows(list?.filter((row) => !row.ledgerOnly), ARTEFACT_LIMITS.call));
  return [...(list ?? [])].sort(newestFirst).filter((row) => row.ledgerOnly || open.has(row));
}

/** What a panel item is to George, by its kind: his calls, finished work, and otherwise where work stands. Pure. */
export function aboutItem(item: ShowItem): GeorgeKind {
  if (item.decision || item.kind === "call") return "decision";
  return item.kind === "landed" ? "deliverable" : "status";
}

/** A fleet row as George would take it: work that stopped by failing is the staff's to repair, work gone quiet theirs to chase. Pure. */
function aboutRow(kind: keyof typeof ARTEFACT_LIMITS, row: ArtefactRow): GeorgeKind {
  if (kind === "call") return "decision";
  if (kind === "landed") return "deliverable";
  if (row.status === "failed") return "fault";
  return row.status === "no word" ? "silence" : "status";
}

/**
 * A panel item as the gate (lib/reaches-george.ts) lets it through, in its
 * plain words: none when its headline is Flyd's own to handle, and its detail
 * only when that may reach him too. Pure.
 */
export function gatedItem(item: ShowItem | undefined, about?: GeorgeKind): ShowItem | undefined {
  if (!item) return undefined;
  const kind = about ?? aboutItem(item);
  const headline = reachesGeorge({ kind, text: item.headline }, "panel");
  if (!headline.reach) return undefined;
  const { detail, ...shown } = item;
  const said = detail ? reachesGeorge({ kind, text: detail }, "panel") : undefined;
  // Staff names, branches, ids and handoffs never reach the screen: a headline says where the work stands instead, a detail is dropped.
  const plain = plainSaid(headline.line);
  const quiet = item.kind !== "call" && namesBackstage(plain);
  if (quiet && !QUIET_HEADLINE[item.kind]) return undefined;
  const line = quiet ? QUIET_HEADLINE[item.kind]! : plain;
  const told = said?.reach ? plainSaid(said.line) : "";
  return { ...shown, headline: line, ...(told && !namesBackstage(told) ? { detail: told } : {}) };
}

/** Where a piece of work stands, when its own headline would name the machinery even said plainly. A call keeps its question (the decision is his); anything else is Flyd's to keep. */
const QUIET_HEADLINE: Partial<Record<ShowKind, string>> = { live: "Under way", ready: "Ready to land", landed: "Finished", waiting: "Waiting", next: "Queued" };

/** How many of each kind the fleet holds, before the artefact's limits: held work only as far as the gate shows it. Pure. */
export function fleetCounts(fleet: FleetArtefact | undefined): Partial<Record<ShowKind, number>> {
  if (!fleet || fleet.unavailable) return {};
  return {
    call: fleet.calls.filter((row) => !row.ledgerOnly).length,
    live: fleet.live.length,
    ready: fleet.ready.length,
    landed: fleet.landed.length,
    waiting: fleet.held.filter((row) => reachesGeorge({ kind: aboutRow("waiting", row), text: row.label }, "panel").reach).length,
    next: fleet.next.length,
  };
}

export interface ComposeOptions {
  /** His own name for a repository's project, when Flyd knows it. */
  project?: (repo: string) => string | undefined;
}

/** Where the page loads a task's screenshot from; the server serves only listed ones. */
export function shotSrc(task: string, file: string): string {
  return `/api/artefact-shot?task=${encodeURIComponent(task)}&file=${encodeURIComponent(file)}`;
}

/** "Flyd: drag and drop…" under the Flyd project reads "Drag and drop…". */
function withoutProject(label: string, names: string[]): string {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const bare = label.replace(new RegExp(`^${escaped}\\s*:\\s+`, "i"), "");
    if (bare !== label && bare) return capitalise(bare);
  }
  return label;
}

/**
 * A row's card: a board named in its words reads on the address the phone opens, and its
 * "Open board" button goes through Flyd's opener, which starts Liesel first when it is down. Pure.
 */
function rowItem(kind: ShowKind, id: string, row: ArtefactRow, options: ComposeOptions): ShowItem | undefined {
  const item = loopbackRowItem(kind, id, row, options);
  if (!item) return undefined;
  const detail = [item.detail ? publicBoardUrl(item.detail) : "", row.ownershipUnconfirmed ? "ownership unconfirmed" : ""].filter(Boolean).join(" · ");
  return {
    ...item,
    ...(detail ? { detail } : {}),
    ...(item.links ? { links: item.links.map((link) => namedBoardLink(link, row.boardNames)) } : {}),
  };
}

/** A board's picture, said by the board's own name; with none known, by the work it is for. Pure. */
function boardLabel(key: string, names: Record<string, string> | undefined, headline: string): string {
  const name = names?.[key];
  if (name) return boardTitle(name);
  const work = headline.length > 60 ? `${headline.slice(0, headline.lastIndexOf(" ", 59) > 30 ? headline.lastIndexOf(" ", 59) : 59)}…` : headline;
  return `Board for ${work}`;
}

/** A card link as Flyd shows it: a board goes through Flyd's opener and says which board it opens. Pure. */
function namedBoardLink(link: { label: string; url: string }, names: Record<string, string> | undefined): { label: string; url: string } {
  const key = boardKeyOf(link.url);
  const opened = viaOpener(link);
  const name = key ? names?.[key] : undefined;
  return name ? { ...opened, label: `Open ${boardTitle(name)}` } : opened;
}

/** One fleet row as a panel item; a call carries its question to answer. Pure. */
function loopbackRowItem(kind: ShowKind, id: string, row: ArtefactRow, options: ComposeOptions): ShowItem | undefined {
  const project = row.repo ? options.project?.(row.repo) ?? row.repo : undefined;
  const names = [project, row.repo].filter((name): name is string => Boolean(name));
  // A worker's status line to its supervisor ("note applied in place (… #8d9aa6) verified headless 1440/834/390") is never what he reads.
  const own = row.said?.line && !saysNothing(row.said.line) ? row.said.line : row.detail;
  const detail = own && staffStatusLine(own) ? undefined : own;
  const sourceHeadline = plainTitle(withoutProject(row.label, names), project);
  // A question with options leads with the question in plain words, and under it the work it is about.
  const asked = kind === "call" ? row.question ?? (row.choices?.length && row.detail ? plainQuestion(row.detail) : "") : "";
  const recommended = row.recommendation?.option ?? (asked ? recommendedChoice(row.detail ?? "") : undefined);
  // A headline is a short complete phrase: a long question, one carrying a link, or a label cut with an
  // ellipsis is never the headline (the question is still asked in full below it).
  const cutShort = (text: string) => /…|\.\.\.|https?:\/\//.test(text) || text.length > 90;
  const titled = row.said?.headline && !cutShort(row.said.headline) ? row.said.headline : shortHeadline(withoutProject(row.label, names)) || sourceHeadline;
  // Several questions are listed one per line under the headline: the headline names them all, not the first.
  const several = (row.decisions?.length ?? 0) > 1;
  const headline = forHim(asked && !several && !cutShort(asked) ? asked : several && !row.said?.headline ? `${row.decisions!.filter((one) => !one.done).length || row.decisions!.length} questions on ${titled}` : plainTitle(titled, project));
  if (!headline) return undefined;
  return {
    id: `${kind}:${id}`,
    kind,
    ...(row.executiveDecisionId ? { executiveDecisionId: row.executiveDecisionId } : {}),
    ...(kind === "call" ? { questionIdentity: questionIdentityOf(row) } : {}),
    ...(kind === "call" && row.quiet ? { quiet: true } : {}),
    headline,
    why: "",
    ...(kind === "call" && row.task ? { decision: { task: row.task, ...((row.title ?? row.label) ? { title: row.title ?? row.label } : {}), ...(row.executiveDecisionId ? { decisionId: row.executiveDecisionId } : {}), question: row.question ?? row.detail ?? row.label, choices: row.choices ?? [], ...(recommended ? { recommended } : {}), ...(row.decisions?.length ? { decisions: row.decisions } : {}) } } : {}),
    // Several listed questions need no line restating the work's name under the headline.
    ...(asked ? (several && !row.said?.line && !row.recommendation?.option ? {} : { detail: row.recommendation?.option ? recommendationText(row.recommendation) : row.said?.line || sourceHeadline }) : detail ? { detail } : {}),
    ...(row.at ? { at: row.at } : {}),
    ...(row.started ? { started: row.started } : {}),
    // The picture its update names comes first; otherwise a board he is asked to look at is shown
    // as it stands now, since the task's own pictures of it are older.
    ...(row.board && row.boardShot && !(row.namedShot && row.shots?.includes(row.namedShot))
      ? { shots: [{ src: boardShotSrc(row.board, row.boardShot), label: boardLabel(row.board, row.boardNames, headline) }] }
      : (row.shotDir ?? row.task) && row.shots?.length
        ? { shots: row.shots.map((file) => ({ src: shotSrc(row.shotDir ?? row.task!, file), label: file.split("/").pop()! })) }
        : {}),
    ...((row.shotDir ?? row.task) && row.previews?.length
      ? { previews: row.previews.map((preview) => ({ label: preview.label, image: shotSrc(row.shotDir ?? row.task!, preview.image), ...(preview.phone ? { phone: shotSrc(row.shotDir ?? row.task!, preview.phone) } : {}) })) }
      : {}),
    ...(row.status ? { status: row.status } : {}),
    ...(project ? { project } : {}),
    ...(row.task ? { task: row.task } : {}),
    ...withLink(row.url),
    ...(row.references?.length ? { links: [...(row.url ? [{ label: LIESEL_BOARD.test(row.url) ? "Open board" : LAVISH_REVIEW.test(row.url) ? "Open design review" : linkLabel(row.url), url: row.url }] : []), ...row.references.filter((link) => link.url !== row.url)] } : {}),
  };
}

/**
 * A link written in prose, without the punctuation after it: "on http://127.0.0.1:4747/board/e4dc…: Monza, …"
 * is the board, not "…/board/e4dc…:", which Liesel answers as a board that does not exist.
 */
const URL_IN_PROSE = /https?:\/\/[^\s<>()\]]+[^\s<>()\].,;:!?'"”’]/g;

/** The links a line of prose names, each without the punctuation after it. Pure. */
export function proseLinks(text: string): string[] {
  return text.match(URL_IN_PROSE) ?? [];
}

/** A Liesel board (its own review surface) and a Lavish review page. */
/** A board on this Mac's Liesel, on loopback or the tailnet origin a board was published on. */
const LIESEL_BOARD = /^https?:\/\/[^/\s]+:4747\/board\//i;
const LAVISH_REVIEW = /^https?:\/\/(?:127\.0\.0\.1|localhost):4387\/session\//i;

/**
 * The links a hold names, each once: two links that open the same review are one, and a
 * project's Liesel board is the design review whenever there is one, ahead of any Lavish
 * page. The card's own link is not said again. Pure.
 */
export function reviewLinks(urls: readonly string[], own?: string): Array<{ label: string; url: string }> {
  const unique = [...new Set(urls.map((url) => url.replace(/[.;:]+$/, "")))].filter((url) => url !== own);
  const board = unique.some((url) => LIESEL_BOARD.test(url)) || (own ? LIESEL_BOARD.test(own) : false);
  const kept = unique.filter((url) => !(board && LAVISH_REVIEW.test(url)));
  const isReview = (url: string) => LIESEL_BOARD.test(url) || LAVISH_REVIEW.test(url);
  // One review link, the board first: "Open board" for Liesel, "Open design review" for a Lavish page.
  const review = kept.filter(isReview).sort((a, b) => Number(LIESEL_BOARD.test(b)) - Number(LIESEL_BOARD.test(a)))[0];
  const ownIsReview = own ? isReview(own) : false;
  return [
    ...(review && !ownIsReview ? [{ label: LIESEL_BOARD.test(review) ? "Open board" : "Open design review", url: review }] : []),
    ...kept.filter((url) => !isReview(url)).map((url) => ({ label: "Open reference", url })),
  ];
}

function withLink(url: string | undefined): Partial<ShowItem> {
  return url ? { links: [{ label: linkLabel(url), url }] } : {};
}

/** Every call the fleet holds for him, past the panel's limit, each with its question. Pure. */
export function callItems(fleet: FleetArtefact | undefined, options: ComposeOptions = {}): ShowItem[] {
  if (!fleet || fleet.unavailable) return [];
  return fleet.calls.filter((row) => !row.ledgerOnly).flatMap((row, index) => gatedItem(rowItem("call", `call-${row.task ?? index}`, row, options)) ?? []);
}

/** Every job a worker is on right now, the longest running first. Pure. */
export function underwayItems(fleet: FleetArtefact | undefined, options: ComposeOptions = {}): ShowItem[] {
  if (!fleet || fleet.unavailable) return [];
  const since = (row: ArtefactRow) => (row.started ? Date.parse(row.started) : Number.POSITIVE_INFINITY);
  return [...fleet.live].sort((a, b) => since(a) - since(b)).flatMap((row, index) => gatedItem(rowItem("live", `live-${row.task ?? index}`, row, options)) ?? []);
}

/** How many finished jobs the Done list carries; the page shows a few and a "Show all" for the rest. */
export const DONE_LIMIT = 40;

/** Work that landed, newest first, one line each. Pure. */
export function doneItems(fleet: FleetArtefact | undefined, options: ComposeOptions = {}, limit = DONE_LIMIT): ShowItem[] {
  if (!fleet || fleet.unavailable) return [];
  const when = (row: ArtefactRow) => (row.at ? Date.parse(row.at) : 0);
  return [...fleet.landed].sort((a, b) => when(b) - when(a)).slice(0, limit)
    .flatMap((row, index) => gatedItem(rowItem("landed", `landed-${row.task ?? index}`, row, options)) ?? []);
}

/** Finished work that waits to land, newest first, one line each. Pure. */
export function readyItems(fleet: FleetArtefact | undefined, options: ComposeOptions = {}): ShowItem[] {
  if (!fleet || fleet.unavailable) return [];
  const when = (row: ArtefactRow) => (row.at ? Date.parse(row.at) : 0);
  // Whether it is worth his screen is Flyd's judgment (importance-judge.ts), not its age.
  return [...fleet.ready].sort((a, b) => when(b) - when(a))
    .flatMap((row, index) => rowItem("ready", `ready-${row.task ?? index}`, row, options) ?? []);
}

/** Work that stopped — paused, failed, gone quiet — newest first, one line each. Pure. */
export function heldItems(fleet: FleetArtefact | undefined, options: ComposeOptions = {}): ShowItem[] {
  if (!fleet || fleet.unavailable) return [];
  const when = (row: ArtefactRow) => (row.at ? Date.parse(row.at) : 0);
  return [...fleet.held].sort((a, b) => when(b) - when(a))
    .flatMap((row, index) => gatedItem(rowItem("waiting", `held-${row.task ?? index}`, row, options), aboutRow("waiting", row)) ?? []);
}

/** Work queued next, in the fleet's own order, one line each. Pure. */
export function nextItems(fleet: FleetArtefact | undefined, options: ComposeOptions = {}): ShowItem[] {
  if (!fleet || fleet.unavailable) return [];
  return fleet.next.flatMap((row, index) => rowItem("next", `next-${row.task ?? index}`, row, options) ?? []);
}

/** Every piece of work that landed this week, uncapped, newest first, one line each. Pure. */
export function weekLandedItems(inputs: ArtefactInputs | undefined, options: ComposeOptions = {}): ShowItem[] {
  return (inputs?.landedWeek ?? []).flatMap((row, index) => rowItem("landed", `landed-week-${row.task ?? index}`, row, options) ?? []);
}

/** When a task's worker was started: firstmate stamps its spawn as `spawn_gen=s<epoch>.…` in the task's meta. Pure. */
export function workerStarted(meta: string): string | undefined {
  const epoch = /^spawn_gen=s(\d{9,11})\b/m.exec(meta)?.[1];
  return epoch ? new Date(Number(epoch) * 1000).toISOString() : undefined;
}

/** How many plans the artefact shows at once. */
export const PLAN_LIMIT = 3;
/** Points a plan's card line carries before it stops being glanceable. */
const PLAN_POINTS = 4;
const PLAN_POINTS_CHARS = 240;

/** How long a plan stays on the panel after it was made. */
const PLAN_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;
const PLAN_CLOSED = new Set(["done", "abandoned"]);

/** The plans he made this week that are still open, bounded for the panel: outcome, and the checkable points when it has them. Pure. */
export function planArtefacts(plans: Plan[], now: number): PlanArtefact[] {
  return plans.filter((plan) => {
    const created = Date.parse(plan.created);
    return !PLAN_CLOSED.has(plan.status.toLowerCase()) && now - created < PLAN_SHOWN_MS;
  }).map((plan) => {
    const line = plan.phases.flatMap((phase) => phase.doneWhen).slice(0, PLAN_POINTS).join("; ").slice(0, PLAN_POINTS_CHARS);
    return {
      id: plan.filename,
      headline: plan.outcome || plan.topic,
      ...(line ? { points: line } : {}),
      ...(plan.status ? { status: plan.status } : {}),
      ...(plan.created ? { at: plan.created } : {}),
    };
  });
}

/** A call the fleet no longer reports: its card stays where it was, with nothing left to do. */
const SETTLED_CALL = "Settled, nothing needed.";

/** Compose the panel's items from the inputs, in priority order, each one through the gate. Pure. */
export function composeArtefact(inputs: ArtefactInputs, options: ComposeOptions = {}): ShowItem[] {
  const items: ShowItem[] = [];
  const shown = (item: ShowItem | undefined, about?: GeorgeKind): void => {
    const gated = gatedItem(item, about);
    if (gated) items.push(gated);
  };
  const add = (kind: ShowKind, id: string, headline: string, why: string, extra: Partial<ShowItem> = {}): void => {
    if (headline) shown({ id: `${kind}:${id}`, kind, headline, why, ...extra });
  };
  const fromRow = (kind: ShowKind, id: string, row: ArtefactRow, about: GeorgeKind): void => {
    const item = rowItem(kind, id, row, options);
    if (!item || kind !== "call" || !row.ledgerOnly) {
      shown(item, about);
      return;
    }
    const { decision: _decision, status: _status, ...settled } = item;
    shown({ ...settled, kind: "clear", detail: SETTLED_CALL }, about);
  };
  const rowsOf = (kind: keyof typeof ARTEFACT_LIMITS, list: ArtefactRow[] | undefined): void => {
    (kind === "call" ? shownCalls(list) : shownRows(list, ARTEFACT_LIMITS[kind])).forEach((row, index) =>
      fromRow(row.status === "report available" ? "news" : kind, `${kind}-${row.task ?? index}`, row, aboutRow(kind, row)));
  };

  const fleet = inputs.fleet;
  rowsOf("call", fleet?.calls);
  rowsOf("live", fleet?.live);
  rowsOf("ready", fleet?.ready);
  rowsOf("landed", fleet?.landed);
  rowsOf("waiting", fleet?.held);
  rowsOf("next", fleet?.next);
  const beforeMemory = items.length;
  inputs.memories.slice(0, 1).forEach((line, index) => add("news", `memory-${index}`, line, "from your memory"));
  const memoryCount = items.length - beforeMemory;
  inputs.news.slice(0, 1).forEach((item, index) => add("news", `news-${index}`, item.title, item.why || "from the news", withLink(item.url)));
  // Plans he made come last: they wait on his /land, so they never lead urgent work.
  (inputs.plans ?? []).slice(0, PLAN_LIMIT).forEach((plan) => add("plan", plan.id, plan.headline, "a plan you made", {
    ...(plan.points ? { detail: plan.points } : {}),
    ...(plan.status ? { status: plan.status } : {}),
    ...(plan.at ? { at: plan.at } : {}),
  }));
  // A lone memory line is not a screen: drop it when nothing else earned a place beside it.
  if (items.length === memoryCount) items.splice(beforeMemory, memoryCount);
  return items;
}

const VOICED: Array<[keyof Pick<FleetArtefact, "calls" | "live" | "ready" | "landed" | "held">, keyof typeof ARTEFACT_LIMITS, string]> = [
  ["calls", "call", "needs you"],
  ["live", "live", "under way"],
  ["ready", "ready", "waiting to land"],
  ["landed", "landed", "landed"],
  ["held", "waiting", "held up"],
];

function voiceItem(row: ArtefactRow, kind: string): VoiceItem {
  return {
    kind: row.status === "report available" ? "report available" : kind,
    title: row.label,
    ...(row.detail ? { detail: row.detail } : {}),
    ...(row.status ? { status: row.status } : {}),
    ...(row.repo ? { project: row.repo } : {}),
    ...(row.context ? { context: row.context } : {}),
  };
}

/** The rows the artefact can show, each with Flyd's words when it has them; and the rows still unsaid. */
export function withVoice(
  fleet: FleetArtefact,
  said: (item: VoiceItem) => Said | undefined,
  lastSaid: (kind: string, task: string) => Said | undefined = () => undefined,
): { fleet: FleetArtefact; unsaid: VoiceItem[] } {
  if (fleet.unavailable) return { fleet, unsaid: [] };
  const next: FleetArtefact = { ...fleet };
  const unsaid: VoiceItem[] = [];
  for (const [field, limit, kind] of VOICED) {
    // Every call and every job under way is said: the conversation lists them all, not just the panel's few.
    const shown = new Set(shownRows(fleet[field], field === "calls" || field === "live" ? Number.POSITIVE_INFINITY : ARTEFACT_LIMITS[limit]));
    next[field] = fleet[field].map((row) => {
      if (!shown.has(row)) return row;
      const item = voiceItem(row, kind);
      const words = said(item);
      if (!words) unsaid.push(item);
      const showing = words ?? (row.task ? lastSaid(item.kind, row.task) : undefined);
      return showing ? { ...row, said: showing } : row;
    });
  }
  return { fleet: next, unsaid };
}

/** No more than this many landed rows from one project, so one busy repository never fills the screen. */
export const LANDED_PER_REPO = 3;

/**
 * Recently finished work with something to see or open — pictures, its own link, a board
 * or its project's running URL — as landed rows, the most recent first. A picture is never required. Pure.
 */
export function landedRows(recent: Array<{ task: string; entry: BacklogEntry }>, extras: Map<string, TaskExtra>, runsAt: (repo: string | undefined) => boolean = () => false): ArtefactRow[] {
  const at = (task: string) => extras.get(task)?.shotAt ?? extras.get(task)?.at ?? "";
  const perRepo = new Map<string, number>();
  const shown = ({ task, entry }: { task: string; entry: BacklogEntry }) => {
    const extra = extras.get(task);
    return Boolean(extra?.shots?.length || extra?.boards?.length || entry.url || runsAt(entry.repo));
  };
  return recent
    .filter(shown)
    .sort((a, b) => at(b.task).localeCompare(at(a.task)))
    .filter(({ entry }) => {
      const seen = perRepo.get(entry.repo ?? "") ?? 0;
      perRepo.set(entry.repo ?? "", seen + 1);
      return seen < LANDED_PER_REPO;
    })
    .map(({ task, entry }) => ({
      label: entry.title,
      task,
      status: "landed",
      ...(entry.repo ? { repo: entry.repo } : {}),
      ...(entry.url ? { url: entry.url } : {}),
    }));
}

function reason(error: unknown): string {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/Command failed:[^\n]*/gi, " ")
    .replace(/(?:^|[\s("'=])(?:~|\/)[^\s;,)'"]*/g, " ");
  return message.replace(/\s+/g, " ").trim().slice(0, 120) || "no reason given";
}

/** After a job reports, how long to wait for its other records to settle before reading the fleet again. */
const REPORT_SETTLE_MS = 2_000;
/** The fleet is read at most this often when jobs report: the bearings script is not free. */
const REPORT_GAP_MS = 15_000;
/** How long the bearings script may take before its read is abandoned; it runs long on a loaded machine. */
const FLEET_READ_TIMEOUT_MS = 60_000;
/** The most a read is given however slow the last one was. */
const FLEET_READ_MAX_TIMEOUT_MS = 180_000;
/** How long the last good read stands in for reads that fail: transient failures change nothing on screen. */
const FLEET_LAST_GOOD_MS = 30 * 60_000;

/** A finished fleet read is served to every caller this long: refreshes that land together share one run. */
const FLEET_CACHE_MS = 5_000;
/** After a slow fleet read, the next unforced one waits this many times as long as it took… */
const FLEET_SLOW_FACTOR = 3;
/** …but never longer than this. */
const FLEET_MAX_BACKOFF_MS = 10 * 60_000;

/** What one fleet read gave: the fleet, and whether the script itself failed (a stand-in may be shown). */
export interface FleetRead {
  fleet: FleetArtefact;
  failed: boolean;
}

/**
 * One bearings run at a time for the whole process, by script: every feed and every
 * client shares it. Under vitest a feed's reads are never cached unless a test passes its own gate.
 */
const fleetGates = new Map<string, SnapshotGate<FleetRead>>();
function sharedFleetGate(script: string): SnapshotGate<FleetRead> {
  let gate = fleetGates.get(script);
  if (!gate) {
    const timings: SnapshotGateOptions = process.env.VITEST
      ? { cacheMs: 0, slowFactor: 0, maxBackoffMs: 0 }
      : { cacheMs: FLEET_CACHE_MS, slowFactor: FLEET_SLOW_FACTOR, maxBackoffMs: FLEET_MAX_BACKOFF_MS };
    gate = new SnapshotGate<FleetRead>(timings);
    fleetGates.set(script, gate);
  }
  return gate;
}

/** A read's time limit: three times the last good read's duration, never under the default nor over the bound. Pure. */
export function fleetReadTimeout(lastDurationMs: number | undefined): number {
  return Math.min(FLEET_READ_MAX_TIMEOUT_MS, Math.max(FLEET_READ_TIMEOUT_MS, 3 * (lastDurationMs ?? 0)));
}

/** How long a stopped script tree is given after SIGTERM before SIGKILL. */
const FLEET_KILL_GRACE_MS = 2_000;
/** How often a stopped tree is checked for processes still alive. */
const FLEET_EXIT_POLL_MS = 200;
/** The most a read waits for a SIGKILLed tree to be gone before it gives up and logs it. */
const FLEET_EXIT_MAX_WAIT_MS = 60_000;

/** Every process's parent, from `ps` (macOS and Linux alike); empty when ps cannot be read. */
async function parentsByPid(): Promise<Map<number, number>> {
  const parents = new Map<number, number>();
  try {
    const { stdout: out } = await promisify(execFile)("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", timeout: 5_000, maxBuffer: 4 * 1024 * 1024 });
    for (const line of out.split("\n")) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number);
      if (pid && Number.isFinite(ppid)) parents.set(pid, ppid!);
    }
  } catch {
    // No ps: only the process group is signalled.
  }
  return parents;
}

/** Adds every live descendant of the known pids to them. */
async function addDescendants(known: Set<number>): Promise<void> {
  const parents = await parentsByPid();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [pid, ppid] of parents) {
      if (known.has(ppid) && !known.has(pid)) {
        known.add(pid);
        grew = true;
      }
    }
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Runs the bearings script in its own process group. On timeout the whole tree is
 * stopped - its group and every descendant found by walking parent pids, since
 * firstmate's own timeouts put children in groups of their own - with SIGTERM, then
 * SIGKILL. The read does not settle until every process of that tree has exited, so
 * a timed-out run stays in flight and the next read can never start beside it.
 * Rejects with why it failed, carrying no command line.
 */
function runFleetScript(script: string, timeoutMs: number, complete: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(script, ["--json", "--all-in-flight", ...(complete ? ["--all-decisions", "--all-queued", "--all-landed"] : [])], { detached: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      reject(error);
      return;
    }
    const out: Buffer[] = [];
    let outBytes = 0;
    let err = "";
    let failure: string | undefined;
    /** Every process of the tree seen so far, once it is being stopped. */
    const tree = new Set<number>();
    let stopping: Promise<void> | undefined;
    const signalTree = (signal: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, signal);
      } catch {
        // The group is gone.
      }
      for (const pid of tree) {
        try {
          process.kill(pid, signal);
        } catch {
          // Already gone.
        }
      }
    };
    const treeGone = async (): Promise<void> => {
      const deadline = Date.now() + FLEET_KILL_GRACE_MS + FLEET_EXIT_MAX_WAIT_MS;
      let killed = false;
      const termAt = Date.now();
      for (;;) {
        await addDescendants(tree);
        for (const pid of tree) if (!alive(pid)) tree.delete(pid);
        if (!tree.size) return;
        if (!killed && Date.now() - termAt >= FLEET_KILL_GRACE_MS) {
          killed = true;
          signalTree("SIGKILL");
        } else if (killed) {
          signalTree("SIGKILL");
        }
        if (Date.now() >= deadline) {
          console.warn(`[view] fleet snapshot: ${tree.size} process(es) still running after SIGKILL; giving up on them`);
          return;
        }
        await new Promise((wake) => setTimeout(wake, FLEET_EXIT_POLL_MS));
      }
    };
    const stop = (why: string) => {
      failure ??= why;
      if (stopping) return;
      if (child.pid) tree.add(child.pid);
      stopping = (async () => {
        // Walk the tree before the shell dies, while its children still name it as their parent.
        await addDescendants(tree);
        signalTree("SIGTERM");
        await treeGone();
      })();
    };
    const timer = setTimeout(() => stop(`timed out after ${Math.round(timeoutMs / 1000)}s`), timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > 4 * 1024 * 1024) stop("its output was too large");
      else out.push(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (err.length < 2_000) err += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (failure) {
        const why = failure;
        void (stopping ?? Promise.resolve()).then(() => reject(new Error(why)));
        return;
      }
      if (code === 0) return resolve(Buffer.concat(out).toString("utf8"));
      const said = err.trim().split("\n").at(-1) ?? "";
      reject(new Error(`${signal ? `killed by ${signal}` : `exited ${code}`}${said ? `: ${said}` : " with nothing on stderr"}`));
    });
  });
}

/** The snapshot's JSON, read past any stray lines printed around it. */
function bearingsJson(out: string): unknown {
  try {
    return JSON.parse(out);
  } catch (error) {
    const start = out.indexOf("{");
    const end = out.lastIndexOf("}");
    if (start < 0 || end <= start) throw error;
    return JSON.parse(out.slice(start, end + 1));
  }
}
/** How long an artefact the screen has shown stays once nothing reports it, before it ages out. */
const LEDGER_KEEP_MS = RECENT_DAYS * 86_400_000;

/**
 * Whether the staff's record of a pending call's task says it was overtaken
 * (see overtaken.ts), and the note that tells the staff to close one that was.
 */
export interface OvertakenCheck {
  /** What overtook the call, or undefined while it may still be live. */
  check(entry: BacklogEntry | undefined, row: ArtefactRow, entries: Map<string, BacklogEntry>): string | undefined | Promise<string | undefined>;
  /** Tells the staff to close it; rejects when they did not take the note. */
  close(row: ArtefactRow, why: string): Promise<void>;
}

/**
 * One raising of a call: when it was raised and what it asks, then its task.
 * A status line never changes it; the call reopened with what changed does. Pure.
 */
export function callId(row: ArtefactRow): string {
  const asked = createHash("sha256").update(`${row.raised ?? ""}\0${row.detail ?? row.label}`).digest("hex").slice(0, 12);
  return `${asked}-${row.task ?? ""}`;
}

/**
 * The one identity of the question a call puts to him: its task and hold lifecycle (`hold:<task>#<identity>`) when
 * firstmate names it, else its raising (`call:<callId>`). Its executive decision, its island ring and its card words
 * are all keyed on this, so a reworded or re-read call is the same call. Pure.
 */
export function questionIdentityOf(row: ArtefactRow): string {
  if (row.task && row.holdIdentity) return `hold:${row.task}#${row.holdIdentity}`;
  return row.questionIdentity ?? `call:${callId(row)}`;
}

/** Each open call with its question's identity fixed, before its words are reworded for him. Pure. */
export function pinnedQuestions(fleet: FleetArtefact): FleetArtefact {
  if (fleet.unavailable) return fleet;
  return { ...fleet, calls: fleet.calls.map((row) => (row.ledgerOnly ? row : { ...row, questionIdentity: questionIdentityOf(row) })) };
}

/** Runs the bearings script and reads the other three inputs. Bounded; never throws. */
export class ArtefactFeed {
  private inputs: ArtefactInputs = EMPTY_ARTEFACT;
  /** Screenshots the page may load, by task: only files listed here are ever served. */
  private shots = new Map<string, Set<string>>();
  private timer?: NodeJS.Timeout;
  private started = false;
  private watcher?: FSWatcher;
  private soon?: NodeJS.Timeout;
  private lastRefresh = 0;
  /** A job reported while the fleet was being read: read it again when that read is done. */
  private again = false;
  private refreshing?: Promise<boolean>;
  private generation = 0;
  /** The artefacts the screen has shown, so a refresh adds or updates them rather than resetting the view. */
  private readonly ledger = new Map<string, LedgerEntry>();
  private ledgerLoaded = false;
  /** The last words Flyd said for each task on screen, shown while new ones are asked for. */
  private lastSaid = new Map<string, Said>();
  private readonly listeners = new Set<() => void>();
  /** Calls already found overtaken and closed with the staff, by callId: kept out of Needs you. */
  private readonly overtaken = new Map<string, string>();
  /** The last good bearings JSON, when it was read and how long the read took. */
  private good?: { raw: unknown; at: number; durationMs?: number };
  private gate?: SnapshotGate<FleetRead>;
  /** Pictures of the Liesel boards the cards name; under vitest none unless a test passes them. */
  private boardShots?: BoardShots | null;
  /** The boards projects keep in their own `.liesel` folders; none under vitest unless a test passes them. */
  private projectBoards?: ProjectBoards | null;
  /** The boards a card names now: only their pictures are ever served. */
  private boardKeys = new Set<string>();
  /** The boards an open run's card names now (the jobs column's last render): their pictures are served too. */
  private runBoardKeys = new Set<string>();
  /** Each board's own name, from its board.json; none under vitest unless a test passes them. */
  private boardNameSource?: BoardNames | null;
  /** Where each project runs on this Mac (~/.flyd/project-urls.json); none under vitest unless a test passes them. */
  private projectUrlSource?: ProjectUrls | null;

  /** Notices and replies use the same decision owner as polled fleet changes. */
  decide(changes: FirstmateChange[]): Promise<ExecutiveDecisionRecord[]> | null {
    return this.options.decideChanges?.(changes) ?? null;
  }

  constructor(
    private readonly options: {
      home?: string;
      memoryFile?: string;
      newsFile?: string;
      tasteFile?: string;
      /** The plans folder; under vitest the real one is never read unless a test passes this. */
      plansDir?: string;
      /** The persisted artefact list; under vitest a temp file is used unless a test passes this. */
      artefactsFile?: string;
      /** Flyd's model, to say each row in its own words. */
      voice?: ArtefactVoice;
      /** Every FirstMate change must receive a Core decision before it can reach a surface. */
      decideChanges?: (changes: FirstmateChange[]) => Promise<ExecutiveDecisionRecord[]>;
      /** Requests already represented by an objective, from their exact durable transport ids. */
      cosRequests?: () => ReadonlySet<string> | null;
      /** Reads whether old calls were overtaken; without it every call is shown. */
      overtaken?: OvertakenCheck;
      /** Asks firstmate whether each call is still open, and names its lifecycle (hold-check.ts); without it the snapshot is trusted. */
      holds?: HoldCheck;
      /** Settles Flyd's own runs whose firstmate task the record shows closed (command/run-closure.ts), on every read. */
      settleRuns?: (entries: Map<string, BacklogEntry>) => unknown;
      /** The cards George said are old (retired-cards.ts): never shown again. */
      retired?: RetiredCards;
      /** Every worker the staff is running now (Core's staff watch): the snapshot itself lists only the first twenty. */
      workers?: () => readonly StaffWorker[];
      intervalMs?: number;
      timeoutMs?: number;
      /** The fleet read's gate; by default the one this process shares for the bearings script. */
      fleetGate?: SnapshotGate<FleetRead>;
      /** Pictures of the boards cards name; by default ~/.flyd/view/board-shots, none under vitest. */
      boards?: BoardShots;
      /** The boards projects keep in `.liesel`; by default from ~/.easel/state.json, none under vitest. */
      projectBoards?: ProjectBoards;
      /** Each board's own name; by default from the board files ~/.easel/state.json lists, none under vitest. */
      boardNames?: BoardNames;
      /** Where each project runs on this Mac; by default ~/.flyd/project-urls.json, none under vitest. */
      projectUrls?: ProjectUrls;
    } = {},
  ) {}

  private boards(): BoardShots | undefined {
    if (this.boardShots === undefined) {
      this.boardShots = this.options.boards ?? (process.env.VITEST ? null : new BoardShots());
      // A board pictured since the last read shows on its card at once, without reading the fleet again.
      this.boardShots?.onChange(() => {
        if (!this.inputs.fleet) return;
        this.inputs = { ...this.inputs, fleet: this.withBoards(this.inputs.fleet) };
        for (const listener of this.listeners) listener();
      });
    }
    return this.boardShots ?? undefined;
  }

  /** A board's own name ("DIR start control"), by key, or undefined when it has none or none can be read. */
  boardName(key: string): string | undefined {
    if (this.boardNameSource === undefined) this.boardNameSource = this.options.boardNames ?? (process.env.VITEST ? null : new BoardNames());
    return this.boardNameSource?.nameOf(key);
  }

  /** Where the page loads a picture of a board a run names; asks for one when it is missing or old. Undefined until pictured. */
  boardPicture(key: string): string | undefined {
    const boards = this.boards();
    if (!boards || !isBoardKey(key)) return undefined;
    const picture = boards.want(key);
    return picture ? boardShotSrc(key, picture.at) : undefined;
  }

  /** The boards the jobs column's open runs name now: only their pictures are served, beside the cards' own. */
  setRunBoards(keys: Iterable<string>): void {
    this.runBoardKeys = new Set([...keys].filter(isBoardKey));
  }

  /** Each row's boards, by their own names, so its picture and links say which board. */
  private withBoardNames(fleet: FleetArtefact): FleetArtefact {
    if (fleet.unavailable) return fleet;
    const named = (row: ArtefactRow): ArtefactRow => {
      const keys = [row.board, ...[row.url, ...(row.references ?? []).map((link) => link.url)].map(boardKeyOf)].filter((key): key is string => Boolean(key));
      const names = Object.fromEntries(keys.flatMap((key) => { const name = this.boardName(key); return name ? [[key, name]] : []; }));
      return Object.keys(names).length ? { ...row, boardNames: names } : row;
    };
    return { ...fleet, calls: fleet.calls.map(named), live: fleet.live.map(named), ready: fleet.ready.map(named), landed: fleet.landed.map(named), held: fleet.held.map(named), next: fleet.next.map(named) };
  }

  /** Each card that names a board carries when its picture was taken; a missing or old picture is taken again. */
  private withBoards(given: FleetArtefact): FleetArtefact {
    const fleet = this.withBoardNames(this.withProjectBoards(this.withProjectUrls(given)));
    const boards = this.boards();
    if (!boards || fleet.unavailable) return fleet;
    const keys = new Set<string>();
    const pictured = (row: ArtefactRow): ArtefactRow => {
      if (!row.board) return row;
      keys.add(row.board);
      const picture = boards.want(row.board);
      return picture ? { ...row, boardShot: picture.at } : row;
    };
    this.boardKeys = keys;
    return { ...fleet, calls: fleet.calls.map(pictured), live: fleet.live.map(pictured), ready: fleet.ready.map(pictured), landed: fleet.landed.map(pictured), held: fleet.held.map(pictured), next: fleet.next.map(pictured) };
  }

  private projectUrls(): ProjectUrls | undefined {
    if (this.projectUrlSource === undefined) this.projectUrlSource = this.options.projectUrls ?? (process.env.VITEST ? null : new ProjectUrls());
    return this.projectUrlSource ?? undefined;
  }

  /**
   * A finished card with no link of its own (a local-only ship: no PR, no board) opens its
   * project where it runs now ("logan" → http://127.0.0.1:3002), from ~/.flyd/project-urls.json.
   */
  private withProjectUrls(fleet: FleetArtefact): FleetArtefact {
    const urls = this.projectUrls();
    if (fleet.unavailable || !urls) return fleet;
    const opened = (row: ArtefactRow): ArtefactRow => {
      if (row.url || row.board || row.references?.some((link) => LIESEL_BOARD.test(link.url))) return row;
      const url = urls.urlFor(row.repo);
      return url ? { ...row, url } : row;
    };
    return { ...fleet, ready: fleet.ready.map(opened), landed: fleet.landed.map(opened) };
  }

  /**
   * A card on a project that keeps a Liesel board (`<project>/.liesel/board.json`) links that
   * board when it names none of its own, beside any link it already has.
   * A card whose own link is already a board keeps it.
   */
  private withProjectBoards(fleet: FleetArtefact): FleetArtefact {
    if (fleet.unavailable) return fleet;
    if (this.projectBoards === undefined) this.projectBoards = this.options.projectBoards ?? (process.env.VITEST ? null : new ProjectBoards());
    const projects = this.projectBoards;
    if (!projects) return fleet;
    const linked = (row: ArtefactRow): ArtefactRow => {
      if (row.board || !row.repo || (row.url && LIESEL_BOARD.test(row.url))) return row;
      const key = projects.keyFor(row.repo);
      if (!key) return row;
      // Only the link: the card keeps its own pictures, since the board is the project's, not this card's.
      return { ...row, references: [{ label: "Open board", url: `http://127.0.0.1:4747/board/${key}` }, ...(row.references ?? [])] };
    };
    return { ...fleet, calls: fleet.calls.map(linked), live: fleet.live.map(linked), ready: fleet.ready.map(linked), landed: fleet.landed.map(linked), held: fleet.held.map(linked), next: fleet.next.map(linked) };
  }

  /** The absolute path of a board's picture a card names, or null for anything else. */
  boardShotPath(key: string): string | null {
    if (!this.boardKeys.has(key) && !this.runBoardKeys.has(key)) return null;
    return this.boards()?.picture(key)?.path ?? null;
  }

  current(): ArtefactInputs {
    return this.inputs;
  }

  onRefresh(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Under vitest the real firstmate home and Flyd dir are never read. */
  private paths() {
    const home = this.options.home ?? firstmateHome();
    return {
      home,
      backlog: join(home, "data", "backlog.md"),
      archive: join(home, "data", "done-archive.md"),
      memory: this.options.memoryFile ?? join(FLYD_DIR, "MEMORY.md"),
      news: this.options.newsFile ?? join(FLYD_DIR, "scout", "edition-latest.json"),
      taste: this.options.tasteFile ?? join(FLYD_DIR, "TASTE.md"),
      plans: this.options.plansDir ?? (process.env.VITEST ? join(home, "no-plans") : PLANS_DIR),
    };
  }

  private static async text(file: string): Promise<string> {
    try {
      return await readFile(file, "utf8");
    } catch {
      return "";
    }
  }

  /** Where the last good snapshot is kept, beside the artefact list, so a restart or a second view shares it. */
  private lastGoodPath(): string {
    return join(dirname(this.ledgerPath()), "fleet-last-good.json");
  }

  /** The last good read, from memory or disk, while it is recent enough to stand in for a failed one. */
  private lastGood(now: number): { raw: unknown; at: number } | undefined {
    if (!this.good) {
      try {
        const stored = JSON.parse(readFileSync(this.lastGoodPath(), "utf8")) as { raw?: unknown; at?: unknown; durationMs?: unknown };
        if (stored.raw && Number.isFinite(Number(stored.at))) {
          this.good = { raw: stored.raw, at: Number(stored.at), durationMs: Number(stored.durationMs) || undefined };
        }
      } catch {
        // No good read kept yet.
      }
    }
    return this.good && now - this.good.at <= FLEET_LAST_GOOD_MS ? this.good : undefined;
  }

  private keepGood(raw: unknown, at: number, durationMs: number): void {
    this.good = { raw, at, durationMs };
    try {
      const file = this.lastGoodPath();
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(this.good), { mode: 0o600 });
      renameSync(temp, file);
    } catch (error) {
      console.warn(`[view] could not keep the fleet snapshot: ${reason(error)}`);
    }
  }

  private fleetScript(): string {
    return join(this.paths().home, "bin", "fm-bearings-snapshot.sh");
  }

  private fleetGate(): SnapshotGate<FleetRead> {
    this.gate ??= this.options.fleetGate ?? sharedFleetGate(this.fleetScript());
    return this.gate;
  }

  /**
   * Through the shared gate: a caller that comes while a run is in flight shares it, one that
   * comes just after gets its result, and after a slow run the script waits before it runs again.
   * `fresh` (an answer being checked against the fleet) skips only that back-off.
   */
  private readFleet(fresh = false): Promise<FleetRead> {
    return this.fleetGate().read(() => this.readFleetOnce(), { fresh });
  }

  private async readFleetOnce(): Promise<FleetRead> {
    const script = this.fleetScript();
    const started = Date.now();
    this.lastGood(started);
    const timeout = this.options.timeoutMs ?? fleetReadTimeout(this.good?.durationMs);
    try {
      const ownership = this.options.cosRequests?.();
      const raw = bearingsJson(await runFleetScript(script, timeout, ownership === null || (ownership?.size ?? 0) > 0));
      const fleet = parseBearings(raw);
      if (fleet.unavailable) throw new Error(fleet.unavailable);
      this.keepGood(raw, Date.now(), Date.now() - started);
      const requestIds = this.options.cosRequests?.();
      const eligible = confirmedFleet(withoutCosFleet(fleet, requestIds === undefined ? new Set() : requestIds).fleet);
      if (!process.env.VITEST) {
        try {
          syncFleetFollowups(eligible.held.flatMap((row) => row.task ? [{ id: row.task, task: row.label, status: row.status ?? "" }] : []));
        } catch (error) {
          console.warn(`[view] fleet follow-ups not filed: ${reason(error)}`);
        }
      }
      return { fleet, failed: false };
    } catch (error) {
      // A read that failed is Flyd's own hiccup: the reason goes to Flyd's log, never to George.
      // While the last good read is recent it stands in unchanged, so a transient failure makes
      // nothing vanish and come back (and no call ring the island again).
      const good = this.lastGood(Date.now());
      const standIn = good ? parseBearings(good.raw) : undefined;
      if (good && standIn && !standIn.unavailable) {
        console.warn(`[view] fleet snapshot unreadable: ${reason(error)}; showing the read from ${Math.round((Date.now() - good.at) / 1000)}s ago`);
        return { fleet: standIn, failed: true };
      }
      console.warn(`[view] fleet snapshot unreadable: ${reason(error)}`);
      return { fleet: FLEET_UNAVAILABLE("unreadable"), failed: true };
    }
  }

  /** Where the artefact list is kept, so the screen survives a restart and never resets under him. */
  private ledgerPath(): string {
    if (this.options.artefactsFile) return this.options.artefactsFile;
    if (process.env.VITEST) return join(this.paths().home, "artefacts.json");
    return join(FLYD_DIR, "view", "artefacts.json");
  }

  /** Loads the list once, so the first screen after a restart is the one he last saw. */
  private loadLedger(): void {
    if (this.ledgerLoaded) return;
    this.ledgerLoaded = true;
    try {
      const stored = JSON.parse(readFileSync(this.ledgerPath(), "utf8")) as { rows?: unknown };
      for (const raw of Array.isArray(stored.rows) ? stored.rows : []) {
        const entry = raw as { field?: unknown; seenAt?: unknown; firstSeen?: unknown; row?: unknown; ledgerOnly?: unknown; asked?: unknown };
        const field = str(entry.field) as FleetField;
        const row = entry.row as ArtefactRow;
        if (!FLEET_FIELDS.includes(field) || !row || typeof row !== "object" || !row.label) continue;
        const key = ledgerKey(field, row);
        const seenAt = Number(entry.seenAt) || 0;
        if (key) this.ledger.set(key, { field, row, seenAt, firstSeen: Number(entry.firstSeen) || seenAt, ledgerOnly: entry.ledgerOnly === true, asked: entry.asked === true });
      }
    } catch {
      // No list yet, or an unreadable one: start empty rather than fail the screen.
    }
  }

  private saveLedger(): void {
    try {
      const file = this.ledgerPath();
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify({ rows: [...this.ledger.values()] }), { mode: 0o600 });
      renameSync(temp, file);
    } catch (error) {
      console.warn(`[view] could not save the artefact list: ${reason(error)}`);
    }
  }

  /** Folds a fresh read into the list: rows are added or updated in place, and only age out once reported no more. */
  private mergeLedger(incoming: FleetArtefact, now: number, prune: boolean): FleetArtefact {
    const merged = new Map<string, LedgerEntry>();
    for (const field of FLEET_FIELDS) {
      for (const row of incoming[field]) {
        const key = ledgerKey(field, row);
        const known = key ? this.ledger.get(key) : undefined;
        // A call keeps the question it was last known as by its hold's lifecycle: a read where firstmate cannot say leaves it the same question.
        const carried = field === "calls" && !row.questionIdentity && known?.row.questionIdentity?.startsWith("hold:") ? { ...row, questionIdentity: known.row.questionIdentity } : row;
        if (key && !merged.has(key)) merged.set(key, { field, row: carried, seenAt: now, firstSeen: known?.firstSeen || known?.seenAt || now, ledgerOnly: false, asked: known?.asked === true });
      }
    }
    for (const [key, entry] of this.ledger) {
      if (merged.has(key) || (prune && entry.field === "calls" && !entry.asked)) continue;
      merged.set(key, { ...entry, ...(prune ? { ledgerOnly: true } : {}) });
    }
    if (prune) for (const [key, entry] of merged) if (now - entry.seenAt > LEDGER_KEEP_MS) merged.delete(key);
    this.ledger.clear();
    for (const [key, entry] of merged) this.ledger.set(key, entry);
    return { ...this.ledgerFleet(incoming.generated), changes: incoming.changes, ...(incoming.provenanceIncomplete ? { provenanceIncomplete: true } : {}) };
  }

  /** The accumulated list as the fleet the screen reads, this read's rows first, ledger-only rows after. */
  private ledgerFleet(generated?: string): FleetArtefact {
    const fleet: FleetArtefact = { ...emptyFleet(), ...(generated ? { generated } : {}) };
    for (const entry of this.ledger.values()) {
      // A landed row with no time of its own is dated by when Flyd first saw it, so it sorts and ages honestly.
      const dated = entry.field === "landed" && !entry.row.at && entry.firstSeen ? { ...entry.row, at: new Date(entry.firstSeen).toISOString() } : entry.row;
      fleet[entry.field].push(entry.ledgerOnly ? { ...dated, ledgerOnly: true } : dated);
    }
    return fleet;
  }

  /** The absolute path of a screenshot the artefact listed, or null for anything else. */
  shotPath(task: string, file: string): string | null {
    if (!this.shots.get(task)?.has(file)) return null;
    return join(this.paths().home, "data", task, file);
  }

  /** Each task's last report time and its screenshots, newest "after" shots first. Bounded. */
  private async extras(tasks: string[]): Promise<Map<string, TaskExtra>> {
    const { home } = this.paths();
    const extras = new Map<string, TaskExtra>();
    await Promise.all(tasks.filter((task) => /^[\w.-]+$/.test(task) && !task.startsWith(".")).map(async (task) => {
      const extra: TaskExtra = {};
      const status = join(home, "state", `${task}.status`);
      try {
        const started = workerStarted(await readFile(join(home, "state", `${task}.meta`), "utf8"));
        if (started) extra.started = started;
      } catch {
        // No record of the worker: no start time to show.
      }
      let last = "";
      try {
        extra.at = (await stat(status)).mtime.toISOString();
        last = (await readFile(status, "utf8")).trim().split("\n").at(-1) ?? "";
        if (last) extra.note = statusNote(last);
        const boards = proseLinks(last).filter((url) => LIESEL_BOARD.test(url));
        if (boards.length) extra.boards = boards.slice(0, 4);
      } catch {
        // No status file: no time or note to show.
      }
      const dir = join(home, "data", task);
      try {
        const names = (await readdir(dir, { recursive: true })).slice(0, 400);
        const files = await Promise.all(names
          .filter((name) => IMAGE.has(extname(name).toLowerCase()) && name.split(sep).length <= 3)
          .map(async (name) => {
            const info = await stat(join(dir, name));
            // Same bytes under two names is one picture: hashed so the card never shows it twice.
            const hash = info.size <= MAX_HASHED_SHOT_BYTES ? createHash("sha1").update(await readFile(join(dir, name))).digest("hex") : undefined;
            return { path: relative(dir, join(dir, name)).split(sep).join("/"), mtime: info.mtimeMs, size: info.size, ...(hash ? { hash } : {}) };
          }));
        const picked = pickShots(files);
        // The picture his update names is the one it is about: first, even where the pick left it out.
        const named = namedShotIn(last, task, files.map((file) => file.path));
        const shots = named ? [named, ...picked.filter((path) => path !== named)] : picked;
        if (named) extra.namedShot = named;
        if (shots.length) {
          extra.shots = shots;
          // A lab's report names its versions; the shots alone would leave a choice between file names.
          const previews = labPreviews(shots, await readFile(join(dir, "report.md"), "utf8").catch(() => ""));
          if (previews.length) extra.previews = previews;
          extra.shotAt = new Date(Math.max(...files.filter((file) => shots.includes(file.path)).map((file) => file.mtime))).toISOString();
          // Without a status report, when its pictures were taken says how recent it is.
          extra.at ??= extra.shotAt;
        }
      } catch {
        // No data directory: no screenshots.
      }
      try {
        // Its written files say which boards it posted to: the folder and one level of subfolders, never a deep walk.
        const top = await readdir(dir, { withFileTypes: true });
        const nested = await Promise.all(top.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules").slice(0, 8)
          .map(async (folder) => (await readdir(join(dir, folder.name))).slice(0, 100).map((name) => join(folder.name, name))));
        const names = [...top.filter((entry) => !entry.isDirectory()).map((entry) => entry.name), ...nested.flat()]
          .filter((name) => TEXT_FILE.has(extname(name).toLowerCase())).slice(0, 24);
        const boards = new Set<string>(extra.boards);
        for (const name of names) {
          const info = await stat(join(dir, name));
          if (info.size > 256_000) continue;
          for (const url of proseLinks(await readFile(join(dir, name), "utf8"))) if (LIESEL_BOARD.test(url)) boards.add(url);
        }
        if (boards.size) extra.boards = [...boards].slice(0, 4);
      } catch {
        // No data directory: no boards.
      }
      if (extra.at || extra.shots || extra.started || extra.boards) extras.set(task, extra);
    }));
    return extras;
  }

  /** The workers the staff watch sees running and the snapshot left out, as rows for the Working group. */
  private staffLive(fleet: FleetArtefact): ArtefactRow[] {
    const seen = new Set(FLEET_FIELDS.filter((field) => field !== "calls").flatMap((field) => fleet[field].flatMap((row) => (row.task ? [row.task] : []))));
    return (this.options.workers?.() ?? []).flatMap((worker): ArtefactRow[] => {
      if (!worker.id || seen.has(worker.id) || !LIVE_STAFF_STATES.has(worker.state)) return [];
      seen.add(worker.id);
      return [{
        label: worker.name || worker.id,
        task: worker.id,
        ...(worker.doing ? { detail: plainStep(worker.doing) } : {}),
        ...(worker.since ? { started: worker.since } : {}),
      }];
    });
  }

  /**
   * Reads everything again. `fresh` (after George acts) waits for a refresh in progress and
   * then reads past the slow-run back-off, so what he just did shows; it still shares a run in flight.
   */
  async refresh({ fresh = false }: { fresh?: boolean } = {}): Promise<boolean> {
    if (fresh) return this.refreshForDecision();
    if (this.refreshing) {
      this.again = true;
      return this.refreshing;
    }
    return this.startRefresh(false);
  }

  /** An answer is checked against a read started after it arrived, unless one ended moments ago. */
  async refreshForDecision(): Promise<boolean> {
    if (this.refreshing) await this.refreshing;
    if (this.refreshing) return this.refreshing;
    return this.startRefresh(true);
  }

  private startRefresh(fresh: boolean): Promise<boolean> {
    this.refreshing = this.refreshOnce(fresh).finally(() => { this.refreshing = undefined; });
    return this.refreshing;
  }

  private async refreshOnce(fresh = false): Promise<boolean> {
    this.again = false;
    this.lastRefresh = Date.now();
    try {
      const { backlog, archive, memory, news, taste, plans: plansDir } = this.paths();
      const [{ fleet: bearings, failed: fleetReadFailed }, backlogText, archiveText, memoryText, newsText, tasteText] = await Promise.all([
        this.readFleet(fresh),
        ArtefactFeed.text(backlog),
        ArtefactFeed.text(archive),
        ArtefactFeed.text(memory),
        ArtefactFeed.text(news),
        ArtefactFeed.text(taste),
      ]);
      // Flyd's to repair, never his to read: recorded, and read again on the next tick.
      if (bearings.unavailable) recordKept("fleet read", { kind: "fault", handle: "repair" }, bearings.unavailable);
      let newsRaw: unknown;
      try {
        newsRaw = JSON.parse(newsText);
      } catch {
        newsRaw = undefined;
      }
      // Done rows move to the archive; the live backlog wins for a task in both.
      const entries = new Map([...parseBacklog(archiveText), ...parseBacklog(backlogText)]);
      const requestIds = this.options.cosRequests?.();
      const requests = requestIds ?? new Set<string>();
      const provenanceUncertain = requestIds === null || (requests.size > 0 && (bearings.provenanceIncomplete === true || fleetReadFailed));
      // Flyd's own runs whose task the record closed stop asking before anything is decided or drawn.
      if (this.options.settleRuns && !bearings.unavailable && !provenanceUncertain) {
        try {
          await this.options.settleRuns(entries);
        } catch (error) {
          console.warn(`[view] could not settle closed runs: ${reason(error)}`);
        }
      }
      const listed = [bearings.calls, bearings.live, bearings.ready, bearings.landed, bearings.held, bearings.next]
        .flat().map((row) => row.task).filter((task): task is string => Boolean(task));
      // Finished work is shown whether or not the fleet read succeeded: a failed read never empties the screen.
      const recent = recentlyFinished(entries, Date.now()).filter(({ task }) => !listed.includes(task)).slice(0, 30);
      const referenced = bearings.calls.flatMap((row) => {
        const entry = row.task ? entries.get(row.task) : undefined;
        return entry ? referencedDirs(entry) : [];
      });
      const extras = await this.extras([...new Set([...listed, ...recent.map(({ task }) => task), ...referenced])]);
      this.shots = new Map([...extras].map(([task, extra]) => [task, new Set(extra.shots ?? [])]));
      const urls = this.projectUrls();
      const withRecent: FleetArtefact = { ...bearings, landed: [...bearings.landed, ...landedRows(recent, extras, (repo) => Boolean(urls?.urlFor(repo)))] };
      // The screen is an accumulating list, persisted: a refresh adds or updates rows, and a read that fails drops nothing.
      this.loadLedger();
      const merged = this.mergeLedger(withRecent, Date.now(), !bearings.unavailable && !provenanceUncertain);
      const content = bearings.unavailable && !FLEET_FIELDS.some((field) => merged[field].length) ? FLEET_UNAVAILABLE("unreadable") : merged;
      const owned = withoutCosFleet(provenanceUncertain ? { ...content, provenanceIncomplete: true } : content, requestIds === null ? null : requests, bearings);
      // Every call is checked before it can reach him: is it still open (firstmate's own predicate, and its subject not
      // already landed), was it overtaken (the staff are told to close it), did he retire it, and is it still a current
      // decision (the 3-day rule). The staff hear about overtaken calls even when the 3-day rule then hides them.
      const allQuestions = enrichFleet(owned.fleet, entries, extras, Date.now(), { sourceDetail: Boolean(this.options.decideChanges), keepStaleCalls: true });
      const live = await this.withLiveHolds(allQuestions, bearings.unavailable ? undefined : bearings);
      const enriched = pinnedQuestions(withCurrentCalls(this.withoutRetired(await this.withoutOvertaken(live, entries)), Date.now()));
      const decided = this.options.decideChanges
        ? projectFleetDecisions(enriched, await this.options.decideChanges(firstmateChangesFromFleet(confirmedFleet(enriched))).catch((error: unknown) => {
          console.warn(`[view] executive decision step failed: ${reason(error)}`);
          return [];
        }), heldForAttention().filter((row) => {
          const run = row.task ? readDomainRun(row.task) : null;
          return !run?.transport.requestId || !requests.has(run.transport.requestId);
        }))
        : enriched;
      // Every worker the staff is running, not only the twenty the snapshot lists.
      const running = decided.unavailable ? [] : this.staffLive(withRecent);
      if (running.length) {
        decided.live = [...decided.live, ...running.filter((row) => !row.task || !owned.tasks.has(row.task)).map((row) => requestIds === null || requests.size ? { ...row, ownershipUnconfirmed: true } : row)];
      }
      decided.calls = decided.calls.map((row) => ({ ...row, title: row.title ?? row.label, label: callHeadline(row.label, row.task ? entries.get(row.task)?.title : undefined) }));
      for (const row of decided.calls) {
        const entry = row.ledgerOnly ? undefined : this.ledger.get(ledgerKey("calls", row) ?? "");
        if (entry) Object.assign(entry, { asked: true, row });
      }
      this.saveLedger();
      const voice = this.options.voice;
      const generation = ++this.generation;
      // Flyd's own words for each row, after the executive has decided what may show: its wording
      // never changes what reaches George, only how it reads (no commit subjects, no task ids).
      const { fleet, unsaid } = voice ? this.voiced(voice, decided) : { fleet: decided, unsaid: [] };
      const visibleEntries = new Map([...entries].filter(([task]) => !owned.tasks.has(task)));
      this.inputs = {
        fleet: this.withBoards(fleet),
        ...(bearings.unavailable || decided.unavailable ? {} : { landedByDay: landedByDay(visibleEntries, Date.now()), landedWeek: weekLandedRows(visibleEntries, Date.now()) }),
        memories: memoryHighlights(memoryText),
        news: newsHighlights(newsRaw),
        taste: tasteHighlights(tasteText),
        plans: planArtefacts(readPlans(plansDir), Date.now()),
      };
      for (const listener of this.listeners) listener();
      if (voice && unsaid.length) void this.say(voice, decided, unsaid, generation);
      return !fleetReadFailed;
    } finally {
      if (this.again) this.refreshSoon();
    }
  }

  /**
   * Each call as firstmate's record stands now, asked when it would be shown (hold-check.ts): a call its open
   * predicate says is closed, or whose task or pull request the fresh read lists as landed (the board's own
   * hygiene), settles; one still open carries its lifecycle identity. "Absent" and "cannot tell" keep it.
   */
  private async withLiveHolds(fleet: FleetArtefact, read?: FleetArtefact): Promise<FleetArtefact> {
    if (fleet.unavailable) return fleet;
    const landed = read ? read.landed.filter((row) => !row.ledgerOnly) : [];
    const landedTasks = new Set(landed.flatMap((row) => (row.task ? [row.task] : [])));
    const landedUrls = new Set(landed.flatMap((row) => (row.url ? [row.url] : [])));
    const check = this.options.holds;
    const states = await Promise.all(fleet.calls.map(async (row): Promise<HoldState | undefined> => {
      if (row.ledgerOnly || !row.task) return undefined;
      if (landedTasks.has(row.task) || (row.url && landedUrls.has(row.url))) return { state: "closed" };
      return check ? check.state(row.task).catch((): HoldState => ({ state: "unknown" })) : undefined;
    }));
    return this.settleCalls(fleet, (row, index) => states[index]?.state === "closed", (row, index) => {
      const state = states[index];
      return state?.state === "open" && state.identity ? { ...row, holdIdentity: state.identity } : row;
    });
  }

  /** The fleet without the calls George said are old (retired-cards.ts). */
  private withoutRetired(fleet: FleetArtefact): FleetArtefact {
    const retired = this.options.retired;
    if (!retired || fleet.unavailable) return fleet;
    return this.settleCalls(fleet, (row) => !row.ledgerOnly && retired.has(row));
  }

  /**
   * The fleet with the calls `closed` picks settled: one he was asked stays on as settled, any other goes, and its
   * decision change never reaches Core. The rest are kept, as `keep` gives them.
   */
  private settleCalls(fleet: FleetArtefact, closed: (row: ArtefactRow, index: number) => boolean, keep: (row: ArtefactRow, index: number) => ArtefactRow = (row) => row): FleetArtefact {
    const settled = new Set<string>();
    const calls = fleet.calls.flatMap((row, index) => {
      if (!closed(row, index)) return [keep(row, index)];
      if (row.task) settled.add(row.task);
      return this.ledger.get(ledgerKey("calls", row) ?? "")?.asked ? [{ ...row, ledgerOnly: true }] : [];
    });
    if (!settled.size) return { ...fleet, calls };
    return {
      ...fleet,
      calls,
      ...(fleet.changes ? { changes: fleet.changes.filter((change) => !(change.kind === "decision" && change.taskId && settled.has(change.taskId))) } : {}),
    };
  }

  /**
   * The fleet with the calls the work has moved past settled: George is never
   * asked a question the record already answers. Each is closed with the
   * staff once.
   */
  private async withoutOvertaken(fleet: FleetArtefact, entries: Map<string, BacklogEntry>): Promise<FleetArtefact> {
    const check = this.options.overtaken;
    if (!check || fleet.unavailable) return fleet;
    const calls = fleet.calls.filter((row) => !row.ledgerOnly && !row.ownershipUnconfirmed).map((row) => ({ row, call: callId(row) }));
    for (const call of this.overtaken.keys()) if (!calls.some((item) => item.call === call)) this.overtaken.delete(call);
    const verdicts = await Promise.all(calls.map(async ({ row, call }) => {
      if (!row.task) return undefined;
      const known = this.overtaken.get(call);
      if (known) return known;
      const why = await check.check(entries.get(row.task), row, entries);
      if (!why) return undefined;
      // A call the staff were not told to close stays in front of him.
      const closed = await check.close(row, why).then(() => true, () => false);
      if (!closed) return undefined;
      this.overtaken.set(call, why);
      return why;
    }));
    const closed = new Set<ArtefactRow>();
    calls.forEach(({ row }, index) => { if (verdicts[index]) closed.add(row); });
    const closedTasks = new Set([...closed].map((row) => row.task));
    return {
      ...fleet,
      // The staff's own decision change for a settled call never reaches Core either.
      ...(fleet.changes ? { changes: fleet.changes.filter((change) => !(change.kind === "decision" && closedTasks.has(change.taskId))) } : {}),
      calls: fleet.calls.flatMap((row) => {
        if (!closed.has(row)) return [row];
        return this.ledger.get(ledgerKey("calls", row) ?? "")?.asked ? [{ ...row, ledgerOnly: true }] : [];
      }),
    };
  }

  /**
   * A job reported (firstmate appends a status line, or records a new worker):
   * the fleet is read again within seconds, not at the next two-minute tick.
   */
  private refreshSoon(): void {
    if (this.soon) return;
    // Never sooner than the fleet gate allows: after a slow read, reports wait out its back-off.
    const wait = Math.max(REPORT_SETTLE_MS, this.lastRefresh + REPORT_GAP_MS - Date.now(), this.fleetGate().nextRunAt() - Date.now());
    this.soon = setTimeout(() => {
      this.soon = undefined;
      void this.refresh();
    }, wait);
    this.soon.unref?.();
  }

  /** Reads the fleet again as soon as a job reports; start() does this, and tests call it directly. */
  followReports(): void {
    try {
      this.watcher = watch(join(this.paths().home, "state"), (_event, name) => {
        if (name && /\.(?:status|meta)$/.test(String(name))) this.refreshSoon();
      });
      this.watcher.on("error", () => {
        this.watcher?.close();
        this.watcher = undefined;
      });
      this.watcher.unref?.();
    } catch {
      // No state folder to watch: the timer alone keeps the fleet fresh.
    }
  }

  /** Asks Flyd's model for the rows it has not said yet, then shows its words. */
  private async say(voice: ArtefactVoice, enriched: FleetArtefact, unsaid: VoiceItem[], generation: number): Promise<void> {
    if (!(await voice.request(unsaid))) return;
    if (generation === this.generation) {
      this.inputs = { ...this.inputs, fleet: this.withBoards(this.voiced(voice, enriched).fleet) };
      for (const listener of this.listeners) listener();
    }
  }

  private voiced(voice: ArtefactVoice, enriched: FleetArtefact): { fleet: FleetArtefact; unsaid: VoiceItem[] } {
    const result = withVoice(enriched, (item) => voice.said(item), (kind, task) => this.lastSaid.get(`${kind}:${task}`));
    this.lastSaid = new Map(VOICED.flatMap(([field, , kind]) => result.fleet[field]
      .flatMap((row) => (row.task && row.said ? [[`${voiceItem(row, kind).kind}:${row.task}`, row.said] as [string, Said]] : []))));
    return result;
  }

  /** Start the background refresh; a no-op under vitest unless a test asks with `force`. */
  start({ force = false }: { force?: boolean } = {}): void {
    if ((process.env.VITEST && !force) || this.started) return;
    this.started = true;
    void this.refresh().finally(() => this.scheduleTick());
    this.followReports();
  }

  /**
   * The next background refresh, timed from when the last one ended: never while one runs,
   * and never before the fleet gate's back-off after a slow read.
   */
  private scheduleTick(): void {
    if (!this.started) return;
    if (this.timer) clearTimeout(this.timer);
    const wait = Math.max(this.options.intervalMs ?? 120_000, this.fleetGate().nextRunAt() - Date.now());
    this.timer = setTimeout(() => {
      this.timer = undefined;
      // A refresh already running (a report, an answer) stands for this tick.
      const running = this.refreshing ?? this.refresh();
      void running.catch(() => undefined).finally(() => this.scheduleTick());
    }, wait);
    this.timer.unref?.();
  }

  stop(): void {
    this.started = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.soon) clearTimeout(this.soon);
    this.soon = undefined;
    this.watcher?.close();
    this.watcher = undefined;
  }
}

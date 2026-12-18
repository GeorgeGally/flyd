import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, sep } from "node:path";
import { checkSaid } from "../council/standard.js";
import { labAwaitingReview } from "../command/design.js";
import { labsDir } from "../command/design-mate.js";
import { commandDir, listDomainRuns } from "../command/store.js";
import type { DomainRun } from "../command/types.js";
import { FLYD_DIR } from "../lib/config.js";
import { INITIATIVE_CURATED_CONTRACT, SourceContractRegistry } from "../intelligence/sensors/source-contracts.js";
import { initiativeSourcesCurrent, currentInitiativeEvidence, type CurrentInitiativeEvidence } from "../runtime/initiative/source-validity.js";
import type { InitiativeSource } from "../runtime/initiative/candidates.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { outcomeReviewCandidates, type OutcomeReviewCandidate } from "../intelligence/outcomes/outcome-review.js";
import { sourceLabel } from "../lib/source-label.js";
import { firstmateHome } from "../lib/firstmate-home.js";
import { railImageSrc } from "./rail.js";
import { saysNothing } from "./plain-words.js";
import { applyStoryMedia, scheduleStoryClips, scheduleStoryMedia, scheduleStorySources, storyClips, storySources, storyUrls } from "./story-media.js";
import { clip, inline, sentences } from "./summaries.js";
import type { DayCount } from "./artefact.js";
import { monitorObjectsFromSources, type SemanticObject } from "./semantic.js";
import { providerTrouble, readScoutRun, type ProviderTrouble, type ScoutRun } from "../council/scout-run.js";
import { readSourceHealth, type ScoutSourceHealth } from "../council/scout-metrics.js";

// Flyd's left column: what Flyd itself is doing, as cards. Its own background
// work (watching the news, reading back its answers, keeping memory, running
// scheduled tasks and jobs) comes from the records it already keeps; anything
// else that does or decides something for him writes one line to the activity
// record below. Pure where it can be: the same files and clock always give the
// same panel, and nothing here names the machinery behind a card.

export type ActivityKind = "watching" | "decided" | "reviewed" | "news" | "memory" | "routine" | "work" | "done" | "held" | "noted";

/** One story behind a news card: its headline, how it was marked, a one-line gist, and where it came from. */
export interface ActivityStory {
  title: string;
  mark?: StoryMark;
  gist?: string;
  url: string;
  source?: string;
  /** Event identity, corroborating links and epistemic confidence from Scout. */
  storyId?: string;
  evidenceUrls?: string[];
  confidence?: "multi-source" | "single-source";
  evidenceStatus?: "corroborated" | "single-source" | "unverified" | "contradicted";
  updatedFrom?: string;
  evidenceSnippets?: string[];
  evidenceCheckedAt?: string;
  /** Its number in the latest edition: only an edition story can be told "more" or "less" like it. */
  n?: number;
  /** Same-origin picture, once the article's og:image has been fetched and kept. Never a remote URL. */
  image?: string;
  /** Same-origin favicon, when one was fetched. */
  icon?: string;
  /** When the article says it was published. */
  published?: string;
  /** Reading time in minutes, when the article says. */
  minutes?: number;
  /** He asked to keep it. */
  saved?: boolean;
  /** How the card should show it. Absent on an ordinary article. */
  media?: "stat" | "gif" | "video" | "image" | "quote" | "thread";
  /** The number on a stat card. */
  figure?: string;
  /** The words on a quote card. */
  quote?: string;
  attribution?: string;
  /** Same-origin GIF, played on hover. Never a remote URL. */
  clip?: string;
}

export type StoryMark = "Hot" | "Worth a look" | "Skip" | "Rabbit hole";

// Editions before the hot/worth/skip verdicts said must and relevant; both vocabularies read the same.
const STORY_MARKS: Record<string, StoryMark> = {
  hot: "Hot", must: "Hot", worth: "Worth a look", relevant: "Worth a look", skip: "Skip", rabbit_hole: "Rabbit hole", wildcard: "Rabbit hole",
};

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  /** What Flyd did or is doing, in a few plain words. */
  title: string;
  /** One line of detail, when there is one worth saying. */
  line?: string;
  /** The fuller outcome behind the card, shown only when he opens it. */
  detail?: string;
  /** The actual stories behind a news card, shown only when he opens it. */
  stories?: ActivityStory[];
  /** Complete decorated stories for the News page, when activity cards omit media. */
  newsStories?: ActivityStory[];
  at: string;
}

export interface ActivityPanel {
  /** Under way this minute, newest first. */
  now: ActivityItem[];
  /** What it did or decided lately, newest first. */
  recent: ActivityItem[];
  /** How much it did on each of the last seven days, oldest first: the column's little chart. */
  week: DayCount[];
  /** Firstmate jobs as canonical semantic Activities. These stay one object across phases. */
  semantic?: SemanticObject[];
  /** Durable watches. Quiet watches remain here even when no check is running. */
  monitors?: SemanticObject[];
  /** Finished design labs waiting for his look, as Activities ready for review. */
  reviews?: SemanticObject[];
  /** Whether the news is working, said without his asking: feeds, the last edition, the morning brief. */
  news?: NewsStatus;
}

/** The news, at a glance: one plain line, and a warning when something he relies on stopped. */
export interface NewsStatus {
  /** Feeds are on and have sources to read. */
  running: boolean;
  line: string;
  /** The morning brief has not run, or the news writer's model calls are failing. */
  warning?: string;
}

export interface NewsStatusInputs {
  /** FLYD_SCOUT=0 turns the news off. */
  enabled: boolean;
  /** scout/sources.json, as read. */
  sources: unknown;
  /** scout/edition-latest.json, as read. */
  edition: unknown;
  /** morning.json: the brief prepared before he is up. */
  morning: unknown;
  /** The news writer's last recorded run (scout/run-state.json). */
  run: ScoutRun | null;
  health?: ScoutSourceHealth | null;
  /** The agenda log, oldest first: the launchd runner's record of each scout run. */
  log: string[];
}

/** From this local hour a morning brief not yet prepared today is late. */
const BRIEF_LATE_HOUR = 8;

const TROUBLE_SAID: Record<ProviderTrouble, string> = {
  out_of_credit: "The news writer's model account is out of credit, so the news has stopped updating.",
  usage_limit: "The news writer has hit its model usage limit, so the news has stopped updating.",
  refused: "The news writer's model key was refused, so the news has stopped updating.",
  unreachable: "The news writer can't reach its model, so the news has stopped updating.",
  failed: "The news writer's last run failed, so the news may be out of date.",
};

function clockAt(at: number): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function dayAt(at: number): string {
  return new Date(at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

/** "A", "A and B", "A, B and C", "A, B and C, and 2 more": at most three names. */
function someNames(names: string[], total: number): string {
  const shown = names.slice(0, 3);
  const listed = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0] ?? "";
  const more = total - shown.length;
  return more > 0 ? `${listed}, and ${more} more` : listed;
}

/**
 * A warning only for feeds that truly failed: a feed that answered with
 * nothing recent answered, and Reddit's throttling (about one subreddit a
 * minute for an anonymous reader) is its normal limit, never a warning alone.
 */
export function failingFeedsWarning(health: ScoutSourceHealth): string | undefined {
  const failed = health.failed ?? 0;
  if (health.attempted < 4 || failed === 0 || failed < health.attempted / 3) return undefined;
  const names = Array.isArray(health.failedNames) ? health.failedNames.filter((name) => typeof name === "string" && name) : [];
  const which = names.length ? ` (${someNames(names, failed)})` : "";
  const throttled = health.redditRateLimited
    ? ` Reddit also held back ${health.redditRateLimited === 1 ? "1 subreddit" : `${health.redditRateLimited} subreddits`}, which is its normal limit, not a fault.`
    : "";
  return `${failed} of the ${health.attempted} news sources it read failed last time${which}, so those feeds are being missed.${throttled}`;
}

/** Feeds on or off, the last edition and morning brief, and what stopped, from the records Flyd keeps. Pure. */
export function newsStatus(inputs: NewsStatusInputs, now: number): NewsStatus {
  const today = localDay(new Date(now));
  const sources = Array.isArray(inputs.sources) ? inputs.sources as Array<{ status?: unknown }> : [];
  const active = sources.filter((source) => source?.status === "active").length;
  const running = inputs.enabled && active > 0;
  const edition = inputs.edition as { date?: unknown; generatedAt?: unknown; items?: unknown } | null;
  const editionAt = typeof edition?.generatedAt === "string" ? Date.parse(edition.generatedAt) : Number.NaN;
  const stories = Array.isArray(edition?.items) ? edition.items.length : 0;
  const morning = inputs.morning as { day?: unknown; preparedAt?: unknown } | null;
  const briefAt = typeof morning?.preparedAt === "string" ? Date.parse(morning.preparedAt) : Number.NaN;
  const briefToday = morning?.day === today && !Number.isNaN(briefAt);

  const feeds = !inputs.enabled ? "News is switched off."
    : !running ? "News has no feeds running."
      : inputs.health && Number.isFinite(inputs.health.attempted) && inputs.health.attempted > 0
        ? `News feeds answered from ${inputs.health.answered} of ${inputs.health.attempted} sources.`
        : `News feeds are running from ${active} ${active === 1 ? "source" : "sources"}.`;
  const editionSaid = Number.isNaN(editionAt) ? "There's no news edition yet"
    : edition?.date === today ? `Today's edition came in at ${clockAt(editionAt)} with ${stories} ${stories === 1 ? "story" : "stories"}`
      : `The last edition was ${dayAt(editionAt)}`;
  const briefSaid = briefToday ? `your morning brief was ready at ${clockAt(briefAt)}`
    : Number.isNaN(briefAt) ? "there's no morning brief yet" : `the last morning brief was ${dayAt(briefAt)}`;
  const line = inputs.enabled ? `${feeds} ${editionSaid}, and ${briefSaid}.` : feeds;

  // The news writer is failing when its newest failure is newer than anything it last got through.
  let worked = Number.isNaN(editionAt) ? 0 : editionAt;
  let failed = 0;
  let trouble: ProviderTrouble | undefined;
  const failure = (at: number, kind: ProviderTrouble) => {
    if (at > failed) {
      failed = at;
      trouble = kind;
    }
  };
  if (inputs.run) {
    const at = Date.parse(inputs.run.at);
    if (!Number.isNaN(at)) {
      if (inputs.run.ok) worked = Math.max(worked, at);
      else failure(at, inputs.run.trouble ?? "failed");
    }
  }
  for (const raw of inputs.log) {
    const match = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z) scout( failed)?: (.*)$/.exec(raw.trim());
    if (!match) continue;
    const at = Date.parse(match[1]!);
    if (Number.isNaN(at)) continue;
    if (match[2]) failure(at, providerTrouble(match[3]!));
    else if (/(?:^|; )(?:evolved|edition|watch):/.test(match[3]!)) worked = Math.max(worked, at);
  }
  const warnings: string[] = [];
  if (inputs.enabled && trouble && failed > worked) warnings.push(TROUBLE_SAID[trouble]);
  const feedsWarning = inputs.enabled && inputs.health ? failingFeedsWarning(inputs.health) : undefined;
  if (feedsWarning) warnings.push(feedsWarning);
  if (inputs.enabled && !briefToday && new Date(now).getHours() >= BRIEF_LATE_HOUR) warnings.push("This morning's brief hasn't run.");
  return { running, line, ...(warnings.length ? { warning: warnings.join(" ") } : {}) };
}

/**
 * One line in `~/.flyd/activity/records.jsonl`. This is the interface for work
 * that has no log of its own: watching the staff, a decision made on his
 * behalf. A `now` record with a `key` is under way until a later record with
 * the same key says `done`; a record without a key is a one-off.
 */
export interface ActivityRecord {
  key?: string;
  kind: ActivityKind;
  title: string;
  line?: string;
  /** The actual stories behind a news card, each with its own link and the kind it was picked as, shown only when he opens it. */
  stories?: Array<Omit<ActivityStory, "mark"> & { kind?: string }>;
  state?: "now" | "done";
  /** Full provenance; a new initiative is hidden if any parent changes or loses consent. */
  sourceRefs?: InitiativeSource[];
  /** Optional longer line for inspectable findings, still subject to plain-word checks. */
  detail?: string;
  /** The same finding in a sentence or two, for Flyd to say first in chat (runtime/noticed.ts). */
  say?: string;
  at?: string;
  /** Ambient content stops being relevant after this time; a card is not a week-long alert. */
  expiresAt?: string;
}

/** A `now` record nobody ended is stale after this long: the thing that wrote it is gone. */
export const NOW_MAX_AGE_MS = 30 * 60 * 1000;
/** How far back the column looks. */
export const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_RECENT = 14;
const LINE_LIMIT = 140;
/** How much of the outcome behind a card is kept for when he opens it. */
const DETAIL_LIMIT = 240;

export function activityRecordPath(dir = FLYD_DIR): string {
  return join(dir, "activity", "records.jsonl");
}

/**
 * Permission revocation must hide *previously prepared* private cards as well
 * as stopping new Calendar reads. Keep this pure for ActivityReader and tests.
 * Personal care has no right to retain UI visibility after its source is off.
 */
export function visibleCareRecords(
  records: unknown[],
  policy: { careEnabled: boolean; meetingEnabled: boolean },
): unknown[] {
  return records.filter((raw) => {
    if (!raw || typeof raw !== "object") return true;
    const key = (raw as Partial<ActivityRecord>).key;
    if (typeof key !== "string" || !key.startsWith("care:")) return true;
    if (!policy.careEnabled) return false;
    if (key.startsWith("care:meeting:") && !policy.meetingEnabled) return false;
    return true;
  });
}

/** Additional per-read revocation gate for self-started initiative cards. */
export function visibleInitiativeRecords(
  records: unknown[],
  policy: { enabled: boolean; publicResearchEnabled?: boolean; mandateEnabled?: boolean; current: (sources: InitiativeSource[]) => boolean },
): unknown[] {
  return records.filter(raw => {
    const rec = raw as Partial<ActivityRecord> | null;
    if (!rec || typeof rec.key !== "string" || !rec.key.startsWith("initiative:")) return true;
    if (!policy.enabled || (rec.key.startsWith("initiative:research:") && !policy.publicResearchEnabled)
      || (rec.key.startsWith("initiative:cos:") && (!policy.publicResearchEnabled || !policy.mandateEnabled))) return false;
    return Array.isArray(rec.sourceRefs) && policy.current(rec.sourceRefs);
  });
}

/** Appends one record; never throws, because writing a card must not fail the work it describes. */
export function recordActivity(record: ActivityRecord, dir = FLYD_DIR, now = new Date()): void {
  try {
    const path = activityRecordPath(dir);
    mkdirSync(join(dir, "activity"), { recursive: true });
    appendFileSync(path, `${JSON.stringify({ ...record, at: record.at ?? now.toISOString() })}\n`);
  } catch {
    // The column simply lacks the card.
  }
}

const KINDS = new Set<string>(["watching", "decided", "reviewed", "news", "memory", "routine", "work", "noted"]);

/** Whether a line names the machinery behind the work: those words never reach a card. */
function leaks(text: string): boolean {
  return checkSaid({ surface: "status", interactionClass: "work_status", text }).some((item) => item.requirement === "backstage_hidden");
}

/** Free text from a record, a job or an agenda task is shown only when it names no machinery. */
function plainLine(text: string | undefined): string | undefined {
  const lead = clip(sentences(inline(text ?? "").replace(/^\W+/, ""))[0] ?? "", LINE_LIMIT).trim();
  if (!lead) return undefined;
  return leaks(lead) ? undefined : /[.!?…]$/.test(lead) ? lead : `${lead}.`;
}

/**
 * The fuller text behind a card, plain and bounded: the whole outcome, not only
 * its first sentence. Sentences that name the machinery stay out, exactly as on
 * the card's own line, and nothing is kept when it would only repeat that line.
 */
function detailBehind(text: string | undefined, line: string | undefined): string | undefined {
  if (!line) return undefined;
  const said = clip(sentences(inline(text ?? "")).filter((one) => !leaks(one)).join(" "), DETAIL_LIMIT).trim();
  const bare = (one: string): string => one.replace(/[.!?…\s]+$/, "").toLowerCase();
  return said && bare(said) !== bare(line) ? said : undefined;
}

/** What a scheduled task is called: its words up to the colon ("Morning brief: …"), else its first sentence. */
function taskName(task: string): string | undefined {
  const head = /^(.{3,60}?)(?::| [—–-] )/.exec(inline(task))?.[1];
  if (!head) return plainLine(task);
  return plainLine(`${head.replace(/\bfor George\b/, "for you")}.`);
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

interface LogEntry {
  at: string;
  group: string;
  kind: ActivityKind;
  title: string;
  line?: string;
  /** Flyd keeping itself in order (reading back its answers, its memory, its own fixes): shown only when he asks how Flyd works. */
  upkeep?: true;
}

/** One line of the agenda log, said plainly; the lines that only report upkeep are dropped. */
export function activityFromLogLine(raw: string): LogEntry | null {
  const match = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z) (.*)$/.exec(raw.trim());
  if (!match) return null;
  const at = match[1]!;
  const text = match[2]!;
  let found: RegExpExecArray | null;
  if ((found = /^self-review: reviewed, (\d+) reviewed, (\d+) short/.exec(text))) {
    const reviewed = Number(found[1]);
    const short = Number(found[2]);
    if (!reviewed) return null;
    return {
      at, group: "reviewed", kind: "reviewed", title: "Read back its own answers", upkeep: true,
      line: short ? `${plural(reviewed, "recent answer")} checked; ${short} to do better on.` : `${plural(reviewed, "recent answer")} checked; all held up.`,
    };
  }
  if ((found = /^scout: watch: (\d+) must-know/.exec(text))) {
    const count = Number(found[1]);
    return { at, group: "watch-news", kind: "news", title: "Watched the news for you", line: count ? `${plural(count, "story", "stories")} you should not miss.` : "Nothing urgent." };
  }
  if ((found = /^scout: edition: (\d+) items/.exec(text))) {
    const count = Number(found[1]);
    return count ? { at, group: "edition", kind: "news", title: "Put together today's news", line: `${plural(count, "story", "stories")} from your sources.` } : null;
  }
  if ((found = /^council: (\d+) turns, (\d+) captures, (\d+) advisories/.exec(text))) {
    const turns = Number(found[1]);
    const notes = Number(found[2]);
    const thoughts = Number(found[3]);
    if (!turns && !notes && !thoughts) return null;
    const read = [turns ? plural(turns, "conversation") : "", notes ? plural(notes, "note") : ""].filter(Boolean).join(" and ");
    return {
      at, group: "memory", kind: "memory", title: "Kept its memory of you up to date", upkeep: true,
      line: `${read ? `Read ${read}` : "Read what was new"}${thoughts ? `; ${plural(thoughts, "thing")} worth your attention.` : "."}`,
    };
  }
  if (/^investigator: done/.test(text)) {
    return { at, group: "gaps", kind: "memory", title: "Filled gaps in what it knows about you", upkeep: true };
  }
  if (/^self-improve: dispatched/.test(text)) {
    return { at, group: "improve", kind: "decided", title: "Started fixing something it noticed in itself", upkeep: true };
  }
  if ((found = /^(ok|failed|error) [0-9a-f]{8} (.+)$/.exec(text))) {
    const line = taskName(found[2]!);
    return {
      at, group: `task:${found[2]!.slice(0, 40)}`, kind: "routine",
      title: found[1] === "ok" ? "Ran a scheduled task" : "A scheduled task didn't finish",
      ...(line ? { line } : {}),
    };
  }
  return null;
}

interface JobFile {
  id?: unknown;
  status?: unknown;
  startedAt?: unknown;
  updatedAt?: unknown;
  contract?: { task?: unknown };
  result?: unknown;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function stamp(value: unknown): string | undefined {
  const raw = text(value);
  return raw && !Number.isNaN(Date.parse(raw)) ? raw : undefined;
}

/** A background job, as Flyd says it: under way, or how it ended. */
export function activityFromJob(job: JobFile, now: number): { item: ActivityItem; live: boolean } | null {
  const id = text(job.id);
  const status = text(job.status);
  const asked = text(job.contract?.task);
  const task = plainLine(asked);
  const updated = stamp(job.updatedAt) ?? stamp(job.startedAt);
  if (!id || !status || !updated) return null;
  const running = status === "running" || status === "verifying";
  if (running) {
    // A job left "running" by a crashed process is not under way.
    if (now - Date.parse(updated) > NOW_MAX_AGE_MS) return null;
    const detail = detailBehind(asked, task);
    return { live: true, item: { id: `job:${id}`, kind: "work", title: "Working on a job for you", ...(task ? { line: task } : {}), ...(detail ? { detail } : {}), at: stamp(job.startedAt) ?? updated } };
  }
  const outcome = plainLine(text(job.result));
  const title = status === "ok" ? "Finished a job for you" : status === "failed" || status === "blocked" ? "A job couldn't be finished" : status === "short" ? "Finished a job, with something left open" : "Stopped a job before it finished";
  const line = status === "ok" ? outcome ?? task : task ?? outcome;
  const detail = detailBehind(text(job.result), line);
  const kind = status === "ok" || status === "short" ? "done" : "held";
  return { live: false, item: { id: `job:${id}`, kind, title, ...(line ? { line } : {}), ...(detail ? { detail } : {}), at: updated } };
}

/** Keyed watching records become durable semantic Monitors instead of expiring Activities. */
export function monitorsFromActivityRecords(records: unknown[]): SemanticObject[] {
  const sources: Array<{ id: string; title: string; condition?: string; detail?: string; at: string; state?: "quiet" | "changed" | "needs_you" | "failed" | "resolved" }> = [];
  records.forEach((raw) => {
    const record = raw as Partial<ActivityRecord> | null;
    const key = text(record?.key);
    const title = text(record?.title);
    const at = stamp(record?.at);
    if (!record || record.kind !== "watching" || !key || !title || !at) return;
    const line = plainLine(record.line);
    const lower = `${title} ${line ?? ""}`.toLowerCase();
    const state =
      record.state === "done" ? "resolved"
      : /(?:failed|error|couldn.t|unreachable)/.test(lower) ? "failed"
      : /(?:needs you|your decision|waiting for you)/.test(lower) ? "needs_you"
      : /(?:changed|new |update|alert|found|must-know)/.test(lower) ? "changed"
      : "quiet";
    sources.push({ id: key, title: title.trim(), ...(line ? { condition: line } : {}), at, state });
  });
  return monitorObjectsFromSources(sources);
}

/**
 * One quiet, bounded request for feedback on an independently verified result.
 * It is NOT a new task, and cannot authorize an action. All wording passes
 * the same presentation guard as existing activity cards.
 */
export function verifiedOutcomeReviewObjects(candidates: readonly OutcomeReviewCandidate[]): SemanticObject[] {
  return candidates.flatMap((candidate): SemanticObject[] => {
    const subject = plainLine(candidate.summary);
    if (!subject || leaks(subject)) return [];
    const id = "outcome-review:" + candidate.decisionId;
    return [{
      id, kind: "activity", lifecycle: "active",
      subject: subject.slice(0, LINE_LIMIT),
      summary: "The result was independently checked. Was it useful?",
      evidence: candidate.url ? [{ kind: "web", ref: candidate.url, label: "View result" }] : [],
      actions: [
        { id: id + ":helpful", kind: "choose", label: "Helpful", value: "helpful" },
        { id: id + ":not_helpful", kind: "choose", label: "Not helpful", value: "not_helpful" },
      ],
      source: { showItemId: id },
      activity: { phase: "ready" },
      createdAt: candidate.at, updatedAt: candidate.at,
    }];
  });
}

/** Records, newest word per key: the one-offs as written, the keyed ones as they last stood. */
export function activityFromRecords(records: unknown[], now: number): { now: ActivityItem[]; done: ActivityItem[] } {
  const latest = new Map<string, ActivityRecord & { at: string }>();
  records.forEach((raw, index) => {
    const record = raw as Partial<ActivityRecord> | null;
    const title = text(record?.title);
    const at = stamp(record?.at);
    if (!record || !title || !at || typeof record.kind !== "string" || !KINDS.has(record.kind)) return;
    const key = text(record.key) ?? `once:${index}`;
    const before = latest.get(key);
    if (!before || Date.parse(at) >= Date.parse(before.at)) latest.set(key, { ...record, title, at, kind: record.kind });
  });
  const live: ActivityItem[] = [];
  const done: ActivityItem[] = [];
  for (const [key, record] of latest) {
    if (record.expiresAt && (!Number.isFinite(Date.parse(record.expiresAt)) || now >= Date.parse(record.expiresAt))) continue;
    const stories = recordStories(record.stories);
    if (Array.isArray(record.stories) && record.stories.length && localDay(new Date(record.at)) !== localDay(new Date(now))) continue;
    const line = plainLine(record.line);
    const detail = record.detail
      ? detailBehind(record.detail, line)
      : stories.length ? undefined : detailBehind(record.line, line);
    const item: ActivityItem = { id: `record:${key}`, kind: record.kind, title: record.title.trim(), ...(line ? { line } : {}), ...(detail ? { detail } : {}), ...(stories.length ? { stories } : {}), at: record.at };
    if (record.state === "now") {
      if (now - Date.parse(record.at) <= NOW_MAX_AGE_MS) live.push(item);
    } else {
      done.push(item);
    }
  }
  return { now: live, done };
}

/** How long a finished lab he never answered keeps asking for his look. */
export const LAB_REVIEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const IMAGE = /\.(?:png|jpe?g|webp|gif)$/i;

/**
 * Finished design labs he has not answered yet, each one Activity ready for
 * his review: the lab's own link to open it and its screenshots to look at.
 * Screenshots are offered only from where the window may serve them. Pure.
 */
export function labReviews(runs: readonly DomainRun[], now: number, imageRoots: readonly string[] = [firstmateHome(), FLYD_DIR]): SemanticObject[] {
  return runs.flatMap((run): SemanticObject[] => {
    const at = stamp(run.updatedAt) ?? stamp(run.createdAt);
    if (!at || now - Date.parse(at) > LAB_REVIEW_WINDOW_MS || !labAwaitingReview(run, runs)) return [];
    const pointers = [...(run.result?.artifacts ?? []), ...(run.result?.evidence ?? [])].map((pointer) => pointer.trim()).filter(Boolean);
    // A lab Design Mate keeps on disk opens through the window's file route; the page adds its token.
    const page = pointers.find((pointer) => isAbsolute(pointer) && /\.html$/i.test(pointer) && pointer.startsWith(labsDir() + sep));
    const link = pointers.find((pointer) => /^https?:\/\//i.test(pointer)) ?? (page ? `/rail-file${page.split("/").map((part) => encodeURIComponent(part)).join("/")}` : undefined);
    const shots = [...new Set(pointers.filter((pointer) => isAbsolute(pointer) && IMAGE.test(pointer) && imageRoots.some((root) => pointer.startsWith(root + sep))))];
    const asked = plainLine(run.request.intendedOutcome)?.replace(/\.$/, "");
    const summary = "Ready for your review.";
    const detail = detailBehind(run.result?.brief, summary);
    return [{
      id: `lab:${run.id}`,
      kind: "activity",
      lifecycle: "active",
      subject: asked ?? "The design lab",
      summary,
      ...(detail ? { detail } : {}),
      ...(run.request.project?.name ? { project: run.request.project.name } : {}),
      evidence: [
        ...(link ? [{ kind: "web" as const, ref: link, label: "Open the lab" }] : []),
        ...shots.map((shot) => ({ kind: "image" as const, ref: railImageSrc(shot), label: shot.split("/").pop()! })),
      ],
      actions: [],
      source: { showItemId: `lab:${run.id}`, ref: run.id },
      activity: { phase: "ready", started: run.createdAt },
      createdAt: run.createdAt,
      updatedAt: at,
    }];
  });
}

export interface ActivityInputs {
  log: string[];
  jobs: JobFile[];
  records: unknown[];
  /** The stories behind today's news cards: the day's edition, and the watch's must-knows. */
  news?: NewsStories;
  /** Flyd's handed-off domain runs: finished design labs among them wait for his review. */
  runs?: DomainRun[];
  /** He asked how Flyd works: its own upkeep shows too. Off by default, so his screen carries only his business. */
  upkeep?: boolean;
}

/** Whether his words ask how Flyd works, the one time its own upkeep is his business (lib/backstage.ts). */
export { asksHowFlydWorks } from "../lib/backstage.js";

/** The stories a news card opens onto, each bound to the day it belongs to. */
export interface NewsStories {
  edition?: { day: string; stories: ActivityStory[] };
  watch?: { day: string; stories: ActivityStory[] };
}

/** One story from a scout edition item, a flash row, or a stored record, in the terms a news card shows it. Pure. */
function storyOf(raw: unknown): ActivityStory | null {
  const item = raw as Record<string, unknown> | null;
  const title = typeof item?.title === "string" ? item.title.replace(/\s+/g, " ").trim() : "";
  const url = typeof item?.url === "string" ? item.url.trim() : "";
  let parsedUrl: URL;
  try { parsedUrl = new URL(url); } catch { return null; }
  if (!title || !["http:", "https:"].includes(parsedUrl.protocol) || parsedUrl.hostname === "example.com" || parsedUrl.hostname.endsWith(".example.com")) return null;
  const said = typeof item?.why === "string" ? item.why : typeof item?.gist === "string" ? item.gist : "";
  // A line that only names the story ("The thread itself.") is dropped: the card says nothing rather than filler.
  const gist = saysNothing(said) ? "" : said.replace(/\s+/g, " ").trim();
  const source = typeof item?.source === "string" ? sourceLabel(item.source.trim(), url) : "";
  const mark = typeof item?.kind === "string" ? STORY_MARKS[item.kind] : undefined;
  const media = typeof item?.media === "string" && item.media !== "article" && ["stat", "gif", "video", "image", "quote", "thread"].includes(item.media)
    ? item.media as ActivityStory["media"] : undefined;
  const figure = typeof item?.figure === "string" ? item.figure.replace(/\s+/g, " ").trim().slice(0, 32) : "";
  const quote = typeof item?.quote === "string" ? item.quote.replace(/\s+/g, " ").trim().slice(0, 280) : "";
  const attribution = typeof item?.attribution === "string" ? item.attribution.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  return {
    title, url, ...(mark ? { mark } : {}), ...(gist ? { gist } : {}), ...(source ? { source } : {}),
    ...(media ? { media } : {}), ...(figure ? { figure } : {}), ...(quote ? { quote } : {}), ...(attribution ? { attribution } : {}),
  };
}

/** The stories a record carries for its card, kept only when each has a headline and a real link. */
function recordStories(raw: unknown): ActivityStory[] {
  return Array.isArray(raw) ? raw.map(storyOf).filter((story): story is ActivityStory => story !== null) : [];
}

/** The stories in a scout edition file, or none when it is for another day. Pure. */
export function editionStories(raw: unknown, day: string): { day: string; stories: ActivityStory[] } | undefined {
  const data = raw as { date?: unknown; items?: unknown } | null;
  if (!data || typeof data !== "object" || data.date !== day || !Array.isArray(data.items)) return undefined;
  const stories = data.items.flatMap((raw): ActivityStory[] => {
    const story = storyOf(raw);
    if (!story) return [];
    const n = (raw as { n?: unknown } | null)?.n;
    return [typeof n === "number" && Number.isInteger(n) && n > 0 ? { ...story, n } : story];
  });
  return stories.length ? { day, stories } : undefined;
}

/** The must-know stories the watch kept for a day. Pure. */
export function flashStories(rows: unknown[], day: string): { day: string; stories: ActivityStory[] } | undefined {
  const stories = rows
    .filter((row) => (row as { date?: unknown } | null)?.date === day)
    .map(storyOf)
    .filter((item): item is ActivityStory => item !== null);
  return stories.length ? { day, stories } : undefined;
}

const byNewest = (a: ActivityItem, b: ActivityItem): number => Date.parse(b.at) - Date.parse(a.at);

const localDay = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** How much Flyd did on each of the last seven local days, oldest first. Pure. */
export function activityByDay(items: ActivityItem[], now: number): DayCount[] {
  const today = new Date(now);
  const days: DayCount[] = [];
  for (let back = 6; back >= 0; back -= 1) days.push({ day: localDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - back)), count: 0 });
  for (const item of items) {
    const slot = days.find((each) => each.day === localDay(new Date(item.at)));
    if (slot) slot.count += 1;
  }
  return days;
}

/** The panel: what is under way, then what it did lately. Pure. */
export function composeActivity(inputs: ActivityInputs, now: number): ActivityPanel {
  const live: ActivityItem[] = [];
  const done: ActivityItem[] = [];
  const written = activityFromRecords(inputs.records, now);
  // A record's own word supersedes the log line that would otherwise repeat it (the news brief).
  const covered = new Set([...written.now, ...written.done].map((item) => `${item.kind}|${item.title}`));
  // Upkeep that repeats every few minutes shows once, as its latest run.
  const seen = new Set<string>();
  // The stories behind a news run, only while the card is the day they belong to.
  const storiesOf = (group: string, at: string): ActivityStory[] => {
    const day = localDay(new Date(at));
    const found = group === "edition" ? inputs.news?.edition : group === "watch-news" ? inputs.news?.watch : undefined;
    return found && found.day === day ? found.stories : [];
  };
  for (const raw of [...inputs.log].reverse()) {
    const entry = activityFromLogLine(raw);
    if (!entry || (entry.upkeep && !inputs.upkeep) || seen.has(entry.group) || covered.has(`${entry.kind}|${entry.title}`)) continue;
    seen.add(entry.group);
    const stories = storiesOf(entry.group, entry.at);
    done.push({ id: `log:${entry.group}:${entry.at}`, kind: entry.kind, title: entry.title, ...(entry.line ? { line: entry.line } : {}), ...(stories.length ? { stories } : {}), at: entry.at });
  }
  for (const job of inputs.jobs) {
    const made = activityFromJob(job, now);
    if (made) (made.live ? live : done).push(made.item);
  }
  live.push(...written.now);
  done.push(...written.done);
  const monitors = monitorsFromActivityRecords(inputs.records);
  const reviews = labReviews(inputs.runs ?? [], now);
  const liveIds = new Set(live.map((item) => item.id));
  const cutoff = now - RECENT_WINDOW_MS;
  const nowItems = live.sort(byNewest);
  const windowed = done.filter((item) => !liveIds.has(item.id) && Date.parse(item.at) >= cutoff && Date.parse(item.at) <= now + 60_000).sort(byNewest);
  return {
    now: nowItems,
    recent: windowed.slice(0, MAX_RECENT),
    week: activityByDay([...nowItems, ...windowed], now),
    monitors,
    ...(reviews.length ? { reviews } : {}),
  };
}

function lines(path: string, keep: number): string[] {
  try {
    return readFileSync(path, "utf8").split("\n").filter(Boolean).slice(-keep);
  } catch {
    return [];
  }
}

function jsonLines(path: string, keep: number): unknown[] {
  return lines(path, keep).flatMap((line) => {
    try {
      return [JSON.parse(line) as unknown];
    } catch {
      return [];
    }
  });
}

/** One JSON file's content, or null when it is absent or unreadable. */
function oneJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    return null;
  }
}

export interface ActivityReaderOptions {
  dir?: string;
  /** Where Flyd's domain runs are kept: the command layer's own by default, `<dir>/command` when dir is given. */
  commandDir?: string;
  pollMs?: number;
  now?: () => number;
}

/** Reads the records Flyd already keeps and tells the page when the panel changed. */
export class ActivityReader {
  private readonly dir: string;
  private readonly commandDir: string;
  private readonly pollMs: number;
  private readonly now: () => number;
  private panels: { plain: ActivityPanel; upkeep: ActivityPanel } | null = null;
  private signature = "";
  private readonly listeners = new Set<() => void>();
  private timer: NodeJS.Timeout | undefined;

  constructor(options: ActivityReaderOptions = {}) {
    this.dir = options.dir ?? FLYD_DIR;
    this.commandDir = options.commandDir ?? (options.dir ? join(options.dir, "command") : commandDir());
    this.pollMs = options.pollMs ?? 15_000;
    this.now = options.now ?? Date.now;
  }

  private jobs(): JobFile[] {
    const folder = join(this.dir, "jobs");
    if (!existsSync(folder)) return [];
    const newest = readdirSync(folder)
      .filter((name) => name.endsWith(".json"))
      .map((name) => ({ name, at: statSync(join(folder, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
      .slice(0, 12);
    return newest.flatMap(({ name }) => {
      try {
        return [JSON.parse(readFileSync(join(folder, name), "utf8")) as JobFile];
      } catch {
        return [];
      }
    });
  }

  /** Where this reader's records live, including cached story pictures. */
  directory(): string {
    return this.dir;
  }

  /** Re-reads everything; returns whether the panel changed. */
  refresh(): boolean {
    const now = this.now();
    const day = localDay(new Date(now));
    const scout = join(this.dir, "scout");
    const editionFile = oneJson(join(scout, "edition-latest.json"));
    let initiativeEvidence: CurrentInitiativeEvidence | undefined;
    const careRecords = visibleCareRecords(jsonLines(activityRecordPath(this.dir), 300), {
      careEnabled: process.env.FLYD_PROACTIVE_CARE !== "0",
      meetingEnabled: process.env.FLYD_PROACTIVE_CARE !== "0"
        && process.env.FLYD_PERSONAL_BRIEFING !== "0"
        && new SourceContractRegistry({ path: join(this.dir, "intelligence", "source-consents.json") })
          .status("calendar.meeting-prep") === "enabled",
    });
    const inputs: ActivityInputs = {
      log: lines(join(this.dir, "logs", "agenda.log"), 600),
      jobs: this.jobs(),
      // Re-evaluate every parent source before showing an idea, even if it
      // was prepared on a prior tick. A revised/revoked parent hides it.
      records: visibleInitiativeRecords(careRecords, {
        publicResearchEnabled: new SourceContractRegistry({ path: join(this.dir, "intelligence", "source-consents.json") })
          .status("initiative.public-research") === "enabled",
        mandateEnabled: new SourceContractRegistry({ path: join(this.dir, "intelligence", "source-consents.json") })
          .status("initiative.mandate") === "enabled",
        enabled: process.env.FLYD_INITIATIVE !== "0" && process.env.FLYD_INITIATIVE !== "off"
          && process.env.FLYD_INITIATIVE !== "shadow"
          && new SourceContractRegistry({ path: join(this.dir, "intelligence", "source-consents.json") })
            .status(INITIATIVE_CURATED_CONTRACT.sourceId) === "enabled",
        current: (sources) => {
          initiativeEvidence ??= currentInitiativeEvidence(this.dir);
          return initiativeSourcesCurrent(sources, initiativeEvidence);
        },
      }),
      news: {
        edition: editionStories(editionFile, day),
        watch: flashStories(jsonLines(join(scout, "flash.jsonl"), 200), day),
      },
      runs: listDomainRuns(this.commandDir),
    };
    const news = newsStatus({
      enabled: process.env.FLYD_SCOUT !== "0",
      sources: oneJson(join(scout, "sources.json")),
      edition: editionFile,
      morning: oneJson(join(this.dir, "morning.json")),
      run: readScoutRun(scout),
      health: readSourceHealth(scout),
      log: inputs.log,
    }, now);
    // A verified effect is eligible for one explicit usefulness review.
    // Read the canonical spine only when it already exists: no new memory
    // source or database is created merely to render the page.
    let reviewCards: SemanticObject[] = [];
    const intelligencePath = join(this.dir, "intelligence.sqlite");
    if (existsSync(intelligencePath)) {
      let store: IntelligenceEventStore | undefined;
      try {
        store = new IntelligenceEventStore({ path: intelligencePath });
        reviewCards = verifiedOutcomeReviewObjects(outcomeReviewCandidates(store, new Date(now)));
      } catch { /* A broken local store never hides other activity. */ }
      finally { store?.close(); }
    }
    const shown = applyStoryMedia(composeActivity(inputs, now), this.dir);
    const shownUpkeep = applyStoryMedia(composeActivity({ ...inputs, upkeep: true }, now), this.dir);
    const panel = { ...shown, reviews: [...(shown.reviews ?? []), ...reviewCards], news };
    const upkeep = { ...shownUpkeep, reviews: [...(shownUpkeep.reviews ?? []), ...reviewCards], news };
    const onStored = () => {
      if (this.refresh()) for (const each of this.listeners) each();
    };
    scheduleStoryMedia(storyUrls(panel), { dir: this.dir, onStored });
    scheduleStorySources(storySources(editionFile), { dir: this.dir, onStored });
    scheduleStoryClips(storyClips(editionFile), { dir: this.dir, onStored });
    const signature = JSON.stringify([panel, upkeep]);
    this.panels = { plain: panel, upkeep };
    if (signature === this.signature) return false;
    this.signature = signature;
    return true;
  }

  /** The panel; with upkeep (he asked how Flyd works) Flyd's own upkeep shows too. */
  current(upkeep = false): ActivityPanel {
    if (!this.panels) this.refresh();
    return upkeep ? this.panels!.upkeep : this.panels!.plain;
  }

  /** Calls back when the panel changes; polls only while someone listens. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    if (!this.timer) {
      this.current();
      this.timer = setInterval(() => {
        if (this.refresh()) for (const each of this.listeners) each();
      }, this.pollMs);
      this.timer.unref?.();
    }
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size && this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    };
  }
}

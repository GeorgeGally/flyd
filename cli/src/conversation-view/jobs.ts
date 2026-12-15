import { basename } from "node:path";
import { boardKeyOf, boardTitle, viaOpener } from "./liesel.js";
import { applyProjectOps, projectId, readProjects, type Project, type ProjectKind } from "../council/projects.js";
import type { DomainRun, DomainRunStatus } from "../command/types.js";
import { workStateOfRun, type WorkState } from "../lib/work-state.js";
import { namesBackstage } from "../runtime/honesty-check.js";
import { plainSaid } from "../lib/backstage.js";
import { bannedFor, forHim, statusSaid } from "../lib/pa-voice.js";
import { plainTitle } from "./plain-words.js";
import { digestHash, type DigestSource, type JobDigest } from "./job-digest.js";
import { namedAnswers, type NamedAnswers } from "./choices.js";
import { holdDecisions, numberedChoice, type HoldDecision } from "./artefact.js";
import type { ShowItem, ShowScreen } from "./show.js";
import { movingRank, placeOf, placeRank, STATE_WORDS, type Place } from "./placement.js";
import { asksSomething } from "./asks.js";
import { cardSource, fallbackWords, jargonIn, placeholderLine, type CardSource, type CardWords } from "./card-words.js";

/**
 * A job is a project George is moving, not one delegated run. Runs, conversations
 * and artefacts group under it. Status comes from those records: a run that
 * needs a decision, a run that is open, a project marked waiting or done.
 * `project.now` is not a status.
 */

/** Where a job sits: the one placement rule (placement.ts). */
export type JobGroup = Place;

export interface JobArtifact {
  label: string;
  kind: "file" | "image" | "pr" | "url";
  /** A same-origin or https URL. A file that only exists on disk has no href. */
  href?: string;
}

export interface JobThread {
  id: string;
  title: string;
  at: string;
  kind: "conversation" | "run";
  /** The whole entry as one sentence, never cut short: what the Timeline says when he opens it. */
  full?: string;
}

/** What changed, then what he needs to do: one sentence each, said to him. */
export interface JobDigestView {
  changed: string;
  needed: string;
  link?: string;
}

export interface Job {
  id: string;
  group: JobGroup;
  state: string;
  title: string;
  /** Its title is the chief of staff's own words, as written: the page shows it without saying it in his words. */
  verbatim?: true;
  /** Client, or the one-line what, shown beside the state. */
  project: string;
  /** Its newest moment: its own records, and any conversation named for its project (the column's order). */
  at: string;
  /**
   * When its own records last said something, never moved by a conversation that names its project:
   * where the timeline says it. A message there is placed once and never moves (script-timeline.ts).
   */
  toldAt?: string;
  started?: string;
  next: string;
  /** "you" when the next action is his; otherwise the run's owner. */
  owner: string;
  /** The decision, when the group is needs. */
  ask: string;
  questionIdentity?: string;
  expectedReportId?: string;
  /** Exact Objective brief revision of a source-owned approval. */
  expectedBriefRevision?: number;
  because: string;
  shots: Array<{ src: string; label: string }>;
  links: Array<{ label: string; url: string }>;
  files: Array<{ label: string }>;
  threads: JobThread[];
  digest: JobDigestView | null;
  /** The show item's decision, when the job needs one, so the job opens on its decisions. */
  decision?: ShowItem["decision"];
  /** The few answers the decision names, one tap each, the recommended one first. Absent for an open question. */
  choices?: string[];
  /** The answer Flyd recommends, when it names one. */
  recommended?: string;
  /** How each answer reads on its button, by the answer it sends: "Merge" reads "Go ahead". An answer not in it reads as it is. */
  labels?: Record<string, string>;
  /** Several numbered questions in one ask, each with its own answers: one card each on the open job. */
  decisions?: HoldDecision[];
  /** The domain run an answer given on this job reaches. Absent when the run has finished and cannot take one. */
  domainRun?: string;
  /** A call Flyd answered for him by one of his standing rules; his own answer takes it back. */
  handled?: { decisionId: string; task: string };
  /** Finished, with nothing of its own to say yet (its words only "finished"): kept on the board, shown nowhere. */
  bare?: true;
}

export interface JobRun {
  id: string;
  cosObjective?: boolean;
  status: string;
  transport?: DomainRun["transport"]["kind"];
  source?: DomainRun["request"]["source"];
  carriesGeorgesWords?: boolean;
  generated?: boolean;
  phase?: string;
  project?: string;
  outcome: string;
  owner: string;
  updatedAt: string;
  started?: string;
  /** When its outcome settled, from its report: how long finished work has been waiting. */
  settled?: string;
  question?: string;
  questionIdentity?: string;
  expectedReportId?: string;
  /** Exact Objective brief revision of a source-owned approval. */
  expectedBriefRevision?: number;
  /** A still-open CoS decision remains current until its objective resolves it. */
  persistentDecision?: boolean;
  options?: string[];
  recommended?: string;
  report?: string;
  artifacts: string[];
  /** Where the work stands, as read once from its reply (lib/work-state.ts); from its status when it carries none. */
  work?: WorkState;
  /** Why it asks nothing any more (command/run-closure.ts): firstmate closed its task, or George said it is old. */
  closed?: string;
}

export interface JobSession {
  id: string;
  title: string;
  project?: string;
  updatedAt: string;
}

export interface JobReport {
  project?: string;
  title: string;
  text: string;
  link?: string;
  at?: string;
}

export interface JobBoard {
  jobs: Job[];
  fleetKnown: boolean;
  /** Named by a run or a conversation, and not on the project list yet. */
  inferred: Array<{ name: string; kind: ProjectKind }>;
  /** Artefacts with no stored reading. The column does not distil these while drawing. */
  pending: DigestSource[];
  /** Cards built from a worker's status line with no plain words stored yet: the server has them said, never while drawing. */
  untranslated: CardSource[];
}

const DAY = 24 * 60 * 60 * 1000;
const DONE_KEEP_DAYS = 21;
/** Finished work waits on his look for a day, then it is done work: the same for a fleet row as for a run. */
export const READY_KEEP_MS = DAY;
/** An open run that has not moved for this long is not work under way, whatever its record still says. */
const QUIET_RUN_MS = DAY;
/** How long an unanswered run's question stays his before it ages out. */
const ASK_KEEP_MS = 3 * DAY;
const REPORT_CHARS = 240;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/** A reading that says his answer is not wanted: "Nothing is waiting on you", "Nothing to decide here". */
const NOTHING_WANTED = /\bnothing (?:to decide|(?:is )?(?:waiting|needed|wanted) (?:on|from) you|needs you)\b/i;
/** Words that say nothing waits on him, in any of the ways a held-up card's reading puts it. */
const NOTHING_FOR_HIM = /\bnothing (?:here |else |more )?(?:needs|is needed from|is waiting on|for you to act on|to act on|for you)(?: you| your)?\b|\bno (?:work|action) for you\b|\bneeds no action\b/i;
/** Words that leave the next move with Flyd: an offer if he still wants it, or Flyd checking and coming back first. */
const FLYD_MOVES_NEXT = /\bif you (?:still )?want\b|\bwon'?t keep asking\b|\bonly if\b|\bI'?ll (?:check|look into|find out)\b|\bbring you the (?:specific )?(?:question|decision|choice)\b|\bonce I have the details\b|\bnever reached the team\b/i;
/** A group's own state word, when its signal names none. */
const STATE: Record<JobGroup, string> = { needs: STATE_WORDS.asks, moving: STATE_WORDS.quiet, done: STATE_WORDS.landed };

export function jobKey(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return slug.replace(/capfive|capfire|cap5/g, "cap5");
}

/** One line, cut at a word with "…" when it is long: never mid-word ("Do you want me to r"). Pure. */
const one = (value: string, max = 200) => {
  const line = value.replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.lastIndexOf(" ", max - 1);
  return `${line.slice(0, cut > max / 2 ? cut : max - 1).replace(/[\s,;:–—-]+$/, "")}…`;
};

/** A run's brief as one whole sentence to him: the staff framing gone, nothing cut. Pure. */
export function runSentence(outcome: string): string {
  let text = outcome.replace(/\s+/g, " ").trim();
  const card = BRIEF_FRAME.test(text) ? /\bcard titled\s+["“]([^"”]+)/i.exec(text) : null;
  if (card) text = card[1]!;
  for (let pass = 0; pass < 3 && BRIEF_FRAME.test(text); pass += 1) text = text.replace(BRIEF_FRAME, "");
  return forHim(plainTitle(text)).replace(/…$/, "");
}

/** Hand-off framing Flyd wrote for its staff, never for him: "Answer George's question, reading whatever code is needed, and change nothing:". */
const BRIEF_FRAME = /^(?:answer (?:george's|your|the captain's|his) question\b[^:]*|act on (?:george's|your|the captain's|his) answer to|update the work from (?:george's|your|his) follow-up on|answer to pending decision [\w.-]+)\s*:\s*/i;

/**
 * A run's name as he would say it: the subject, not the brief Flyd gave its
 * staff. "Answer George's question…: George got a card titled \"Answer to
 * pending decision jev-firstmate-review: Review Jev decision log: did Jev…\""
 * reads "Review Jev decision log". Pure.
 */
export function runTitle(outcome: string): string {
  const text = runSentence(outcome);
  // The subject before a colon is the name; the rest is the brief's detail.
  const head = /^([^:?]{8,80}):\s/.exec(text)?.[1];
  return one(head ?? text, 90);
}


export function jobRunFromDomain(run: DomainRun): JobRun {
  const report = [run.result?.brief, run.result?.detailedReport].filter((part): part is string => Boolean(part?.trim())).join("\n\n");
  // Only a question the run left open is put to him: its brief is a report, never a question.
  const question = run.result?.unresolvedQuestions.find((item) => item.trim());
  return {
    id: run.id,
    status: run.status,
    transport: run.transport.kind,
    source: run.request.source,
    ...(run.request.carriesGeorgesWords ? { carriesGeorgesWords: true } : {}),
    ...(run.request.generated ? { generated: true } : {}),
    ...(run.phase ? { phase: run.phase } : {}),
    ...(run.request.project?.name ? { project: run.request.project.name } : {}),
    outcome: one(run.request.intendedOutcome || run.request.originalMessage),
    owner: run.owner,
    updatedAt: run.updatedAt,
    ...(run.createdAt ? { started: run.createdAt } : {}),
    ...(run.report?.since ? { settled: run.report.since } : {}),
    // His question is never cut: it is shown whole and wraps.
    ...(question ? { question: one(question, 4_000) } : {}),
    questionIdentity: question ?? run.request.intendedOutcome ?? run.request.originalMessage,
    ...(report ? { report } : {}),
    // A board its evidence names is where he looks at the options, so it is one of its links.
    artifacts: [...new Set([...(run.result?.artifacts ?? []), ...(run.result?.evidence ?? []).filter((ref) => boardKeyOf(ref))])],
    ...(() => { const work = run.result?.workState ?? workStateOfRun(run.status, run.result); return work ? { work } : {}; })(),
    ...(run.closedBy ? { closed: run.closedBy.reason } : {}),
  };
}

interface Signal {
  group: JobGroup;
  /** Its own state word, when the group's does not say it. */
  state?: string;
  at: string;
  started?: string;
  next: string;
  owner: string;
  ask: string;
  questionIdentity?: string;
  expectedReportId?: string;
  /** Exact Objective brief revision of a source-owned approval. */
  expectedBriefRevision?: number;
  persistentDecision?: boolean;
  options?: string[];
  recommended?: string;
  because: string;
  decision?: ShowItem["decision"];
  domainRun?: string;
  handled?: Job["handled"];
  quiet?: true;
  /** The hash of this signal's own report, so its card reads its own digest and never another item's. */
  reportHash?: string;
  /** The staff's own words this card came from (a worker's status line), when it is not his decision: said plainly before he reads it. */
  raw?: { title: string; line: string; thread?: string; keep?: boolean; asked?: boolean };
  /** The pictures and links its own item or run carried: a decision card shows only these, never another item's. */
  shots?: Job["shots"];
  links?: Job["links"];
}

/** His move first; within Moving, work under way before work that waits. */
function rank(group: JobGroup, state = ""): number {
  return placeRank(group) * 2 + (group === "moving" ? movingRank(state) : 0);
}

/**
 * A run's card carries its staff words, to be said plainly. A question for him
 * in plain words keeps them and only its title is said; a decision with no
 * question of its own, or one asked in developer words, is said plainly too,
 * so the Needs you column never shows the staff's line. A run with no words of
 * its own sends nothing to be said: the board's placeholder is not a line.
 */
function runSignal(run: JobRun, now: number): Signal | null {
  const signal = runSignalOf(run, now);
  if (!signal) return signal;
  if (signal.group === "done" && run.cosObjective && run.artifacts.some(boardKeyOf)) {
    return { ...signal, next: runSentence(run.outcome.split(/\n|(?<=[.!?])\s+/)[0] ?? "") };
  }
  const question = run.question?.trim() ?? "";
  const keep = Boolean(question) && !jargonIn(question);
  const line = question && !keep ? question : run.outcome;
  if (!line) return signal;
  return { ...signal, raw: { title: runTitle(run.outcome) || run.project || "", line, thread: run.id, ...(keep ? { keep } : {}), ...(line === question ? { asked: true } : {}) } };
}

function runSignalOf(run: JobRun, now: number): Signal | null {
  // Flyd's own notes (project placement, check-ins) and self-improvement work are its bookkeeping: whatever became of
  // one, an internal check failing included, it is never a card for George. A flyd note carrying his own words still shows.
  if (run.source === "self-improvement" || (run.source === "flyd" && !run.carriesGeorgesWords)) return null;
  const at = run.updatedAt;
  // Where the work stands is the one work state its reply was read into; its status alone says how it is held.
  const read = run.work ?? workStateOfRun(run.status as DomainRunStatus);
  // Finished work waits on him for a day from when it settled; after that it is done, PR or not.
  const work = read === "ready" && now - Date.parse(run.settled ?? at) > READY_KEEP_MS ? "landed" : read;
  const placed = (fact: Parameters<typeof placeOf>[0]) => { const { place, state } = placeOf(fact); return { group: place, state }; };
  // Closed in firstmate's record, or retired by his own word: it never asks again.
  if (run.closed) return work === "ready" || work === "landed" ? { ...placed("closed"), at, next: run.outcome || "Done", owner: "", ask: "", because: `Run ${run.id} was closed: ${run.closed}` } : null;
  if (work === "needs_you") {
    if (run.source === "flyd") return null;
    // An ask left three days is stale: it is no longer his.
    if (!run.persistentDecision && now - Date.parse(at) > ASK_KEEP_MS) return null;
    return { ...placed("asks"), at, next: run.question || run.outcome || "A decision is open", owner: "you", ask: run.question || run.outcome, questionIdentity: run.questionIdentity, expectedReportId: run.expectedReportId,
      ...(run.expectedBriefRevision !== undefined ? { expectedBriefRevision: run.expectedBriefRevision } : {}),
      ...(run.persistentDecision ? { persistentDecision: true } : {}), ...(run.options?.length ? { options: run.options, recommended: run.recommended } : {}), because: `Run ${run.id} is waiting on a decision`, ...(run.phase === "done" ? {} : { domainRun: run.id }) };
  }
  // Who on the staff does the work is Flyd's business: the card says only whether it is his move or Flyd's.
  if (run.status === "queued") return { ...placed("queued"), at, next: run.outcome || "Queued", owner: "Flyd", ask: "", because: `Run ${run.id} is queued` };
  if (run.status === "incomplete") return { ...placed("quiet"), at, next: run.outcome || "Not finished yet", owner: "Flyd", ask: "", because: `Run ${run.id} is ${run.status}` };
  if (work === "blocked") return { ...placed("blocked"), at, next: run.outcome || "Not finished yet", owner: "Flyd", ask: "", because: `Run ${run.id} is ${run.status}` };
  if (work === "moving") {
    if (run.transport === "firstmate") return null;
    if (now - Date.parse(at) > QUIET_RUN_MS) return { ...placed("quiet"), at, next: run.outcome || "Waiting", owner: "Flyd", ask: "", because: `Run ${run.id} has gone quiet` };
    return { ...placed("running"), at, ...(run.started ? { started: run.started } : {}), next: run.outcome || "Under way", owner: "Flyd", ask: "", because: `Run ${run.id} is ${run.status}` };
  }
  if (work === "ready") {
    if (run.source === "flyd") return null;
    return { ...placed("ready"), at, next: run.outcome || STATE_WORDS.ready, owner: "you", ask: run.question || run.outcome, questionIdentity: run.questionIdentity, because: `Run ${run.id} is ready to land` };
  }
  if (work === "landed") return { ...placed("landed"), at, next: run.outcome || "Landed", owner: "", ask: "", because: `Run ${run.id} completed` };
  return null;
}

/** What a fleet item says about its work, for the one placement rule. */
function itemFact(item: ShowItem, now: number): Parameters<typeof placeOf>[0] | null {
  if (item.kind === "call") return "asks";
  // A finished worker's row waits on his look for a day, as a run does; after that it is done work, not his to do.
  if (item.kind === "ready") return item.at && now - Date.parse(item.at) > READY_KEEP_MS ? "landed" : item.status === "report available" ? "report" : "ready";
  if (item.kind === "live") return "running";
  if (item.kind === "next") return "queued";
  if (item.kind === "waiting") return item.status === "paused" ? "paused" : "quiet";
  if (item.kind === "landed") return "landed";
  return null;
}

function dayNumber(iso: string, now: number): number {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return Infinity;
  return (now - parsed) / DAY;
}

interface Bucket {
  id: string;
  title: string;
  project: string;
  /** The project's own name, when the card belongs to one: what its plain words lead with. */
  name?: string;
  signals: Signal[];
  shots: Job["shots"];
  links: Job["links"];
  files: Job["files"];
  threads: JobThread[];
  reports: DigestSource[];
}

export function jobsFrom(input: {
  projects?: Project[];
  runs?: JobRun[];
  sessions?: JobSession[];
  reports?: JobReport[];
  show?: ShowScreen;
  digests?: JobDigest[];
  /** Plain words stored for cards built from staff status lines (card-words.ts). Given, every such card is said plainly or generically, never as written. */
  cardWords?: Map<string, CardWords>;
  /** Lines the model has given up on: a question among them is put to him exactly as asked, with its answers. */
  exhausted?: Set<string>;
  exists?: (path: string) => boolean;
  /** A Liesel board's own name ("DIR start control"), by key, so its picture and link say which board it is. */
  boardName?: (key: string) => string | undefined;
  /** Where the page loads a picture of a board an open run names, by key; undefined until Flyd has pictured it. Never asked for finished work. */
  boardPicture?: (key: string) => string | undefined;
  now?: number;
  /** Also list projects with nothing running. Off for the column: a project row is a filter, not work. */
  idle?: boolean;
}): JobBoard {
  const now = input.now ?? Date.now();
  const exists = input.exists ?? (() => false);
  const projects = input.projects ?? [];
  const known = new Map(projects.map((project) => [jobKey(project.name), project]));
  for (const project of projects) known.set(jobKey(project.id), project);
  // A fleet row names its project by repo path, and a project's name need not match its repo's folder.
  const projectOfRepo = (path: string): string | undefined => {
    const folder = basename(path).toLowerCase();
    return projects.find((project) => project.repos.some((repo) => basename(repo).toLowerCase() === folder))?.name;
  };
  const buckets = new Map<string, Bucket>();
  const inferred: JobBoard["inferred"] = [];
  const seenInferred = new Set<string>();

  const bucketFor = (name: string, fallbackTitle?: string): Bucket => {
    const key = jobKey(name);
    const project = known.get(key);
    const mapKey = project ? jobKey(project.id) : key;
    let bucket = buckets.get(mapKey);
    if (bucket) return bucket;
    const title = project?.name || fallbackTitle || name;
    const id = project?.id || key;
    bucket = { id, title, project: project ? labelOf(project) : "", ...(project || !fallbackTitle ? { name: project?.name ?? basename(name) } : {}), signals: [], shots: [], links: [], files: [], threads: [], reports: [] };
    buckets.set(project ? jobKey(project.id) : key, bucket);
    // A fallback title is a worker's headline, not a project's name: it may label the card but never registers a project.
    if (!project && !fallbackTitle && !seenInferred.has(key) && key) {
      seenInferred.add(key);
      inferred.push({ name: title, kind: "product" });
    }
    return bucket;
  };

  for (const project of projects) {
    if (project.status === "done" && dayNumber(project.updated, now) > DONE_KEEP_DAYS) continue;
    bucketFor(project.name);
  }

  const activeProjects = new Map<string, Bucket[]>();
  const markActive = (name: string, bucket: Bucket) => {
    const key = jobKey(name);
    const projectKey = jobKey(known.get(key)?.id ?? name);
    const active = activeProjects.get(projectKey) ?? [];
    active.push(bucket);
    activeProjects.set(projectKey, active);
  };
  // Its bucket, not its name now: a card's name may be settled later, and its Timeline entry must ask for the same words as the card.
  const runThreads = new Map<JobThread, { group: JobGroup; bucket: Bucket; state: string; title: string; line: string }>();
  for (const run of input.runs ?? []) {
    const signal = runSignal(run, now);
    if (!signal) continue;
    const name = run.project;
    if (!name && signal.group === "done" && !run.cosObjective) continue;
    const title = runTitle(signal.raw ? run.outcome : signal.next) || name || "Untitled run";
    const running = signal.group === "moving" && signal.state === STATE_WORDS.running;
    const bucket = (running || signal.group === "needs")
      ? lone(buckets, `run:${run.id}`, title)
      : name ? bucketFor(name) : lone(buckets, run.id, title);
    if ((running || signal.group === "needs") && name) { bucket.project = name; bucket.name = name; markActive(name, bucket); }
    bucket.signals.push(signal);
    const full = runSentence(signal.raw ? run.outcome : signal.next);
    const thread: JobThread = { id: run.id, title, at: run.updatedAt, kind: "run", ...(full && full !== title ? { full } : {}) };
    bucket.threads.push(thread);
    if (signal.raw) runThreads.set(thread, { group: signal.group, bucket, state: signal.state ?? STATE[signal.group], title: signal.raw.title, line: signal.raw.line });
    const ownShots: Job["shots"] = [];
    const ownLinks: Job["links"] = [];
    for (const artifact of artifactsOf(run.artifacts, exists)) {
      if (!artifact.href) { bucket.files.push({ label: artifact.label }); continue; }
      // A board the run put its options on is named and pictured, so the card shows what he is choosing between.
      const key = boardKeyOf(artifact.href);
      const name = key ? input.boardName?.(key) : undefined;
      const link = viaOpener({ label: artifact.label, url: artifact.href });
      ownLinks.push(name ? { ...link, label: `Open ${boardTitle(name)}` } : link);
      const picture = key && (signal.group === "needs" || running) ? input.boardPicture?.(key) : undefined;
      if (picture) ownShots.push({ src: picture, label: name ? boardTitle(name) : `Board for ${title}` });
    }
    bucket.shots.push(...ownShots);
    bucket.links.push(...ownLinks);
    signal.shots = ownShots;
    signal.links = ownLinks;
    if ((run.report?.length ?? 0) >= REPORT_CHARS) {
      signal.reportHash = digestHash(run.report!);
      bucket.reports.push({ hash: signal.reportHash, project: bucket.title, title, text: run.report!, link: bucket.links[0]?.url });
    }
  }

  for (const session of input.sessions ?? []) {
    if (!session.project) continue;
    const bucket = bucketFor(session.project);
    bucket.threads.push({ id: session.id, title: session.title || "Conversation", at: session.updatedAt, kind: "conversation" });
  }

  for (const item of showItems(input.show)) {
    // An old call firstmate still holds open stays his: an unanswered ask is never parked.
    const fact = itemFact(item, now);
    if (!fact) continue;
    const { place: group, state: placedState } = placeOf(fact);
    // Every running worker is its own card: two on one project are two, and a project's open call never hides one.
    const name = item.project && (projectOfRepo(item.project) ?? item.project);
    // A call Flyd answered for him is its own quiet line, so his take-back reaches that one answer.
    const handled = item.kind === "landed" && item.status === "handled" && item.executiveDecisionId ? { decisionId: item.executiveDecisionId, task: item.task ?? "" } : undefined;
    const bucket = name && item.kind !== "live" && !handled ? bucketFor(name, item.headline) : lone(buckets, item.id, item.headline);
    if (name) bucket.name ??= projectOfRepo(name) ?? basename(name);
    if (item.kind === "live" && name) { bucket.project = basename(name); markActive(bucket.project, bucket); }
    // A staff status line ("Checks green: PR ready for review…") is said as what it means for him.
    const detail = item.detail && (statusSaid(item.detail) ?? item.detail);
    const ask = group === "needs" ? (item.decision?.question || detail || item.headline) : "";
    const state = handled ? STATE_WORDS.handled : group === "done" ? undefined : placedState;
    const signal: Signal = {
      group,
      ...(state ? { state } : {}),
      at: item.at || item.started || "",
      ...(item.started ? { started: item.started } : {}),
      // "Under way" says nothing the Working group has not.
      next: item.kind === "live" && /^under way\.?$/i.test(item.detail ?? "") ? "" : detail || item.headline,
      owner: group === "needs" ? "you" : "Flyd",
      ask,
      because: `Fleet ${item.kind}: ${item.id}`,
      ...(group === "needs" && item.decision ? { decision: item.decision } : {}),
      ...(group === "needs" && item.questionIdentity ? { questionIdentity: item.questionIdentity } : {}),
      ...(handled ? { handled } : {}),
      ...(item.kind === "call" && item.quiet ? { quiet: true as const } : {}),
      // A call or a decision is his and keeps its question, with only its title said plainly; a handled line is Flyd's own.
      ...(!handled ? { raw: { title: item.headline, line: (item.detail && !placeholderLine(item.detail) ? item.detail : "") || item.headline, ...(item.kind === "call" || item.decision ? { keep: true } : {}) } } : {}),
    };
    bucket.signals.push(signal);
    signal.shots = (item.shots ?? []).filter((shot) => shot.src).map((shot) => ({ src: shot.src, label: shot.label }));
    signal.links = [...(item.links ?? []), ...(item.open ? [item.open] : [])]
      .filter((link) => !link.closed && link.url).map((link) => ({ label: link.label || "Open", url: link.url }));
    bucket.shots.push(...signal.shots);
    bucket.links.push(...signal.links);
    if ((item.detail?.length ?? 0) >= REPORT_CHARS) {
      signal.reportHash = digestHash(item.detail!);
      bucket.reports.push({ hash: signal.reportHash, project: bucket.title, title: item.headline, text: item.detail!, link: bucket.links[0]?.url });
    }
  }

  for (const report of input.reports ?? []) {
    if (report.text.trim().length < REPORT_CHARS) continue;
    const name = report.project;
    if (!name) continue;
    const bucket = bucketFor(name);
    bucket.reports.push({ hash: digestHash(report.text), project: bucket.title, title: report.title, text: report.text, ...(report.link ? { link: report.link } : {}) });
  }

  // An ask is his only while it is current: a quiet (old) call or an ask over three days old is never put to him.
  for (const bucket of buckets.values()) {
    bucket.signals = bucket.signals.filter((signal) => signal.group !== "needs" || (!signal.quiet && (signal.persistentDecision || !(now - Date.parse(signal.at) > ASK_KEEP_MS))));
  }

  for (const [key, active] of activeProjects) {
    const project = buckets.get(key);
    if (!project || project.signals.length) continue;
    for (const bucket of active) {
      bucket.threads.push(...project.threads);
      bucket.reports.push(...project.reports);
    }
  }

  const digests = input.digests ?? [];
  const stored = new Set(digests.map((digest) => digest.hash));
  const jobs: Job[] = [];
  const pending: DigestSource[] = [];
  const untranslated: CardSource[] = [];
  const timeline: CardSource[] = [];
  const noticed = new Set<Job>();
  // A shown run's Timeline entry is said in his words too, never as the staff wrote it: a stored reading in full, else the generic line alone.
  const said = (thread: JobThread, card?: CardSource): JobThread => {
    const item = input.cardWords && runThreads.get(thread);
    if (!item) return thread;
    const project = item.bucket.name ?? "";
    const own = cardSource(project, item.state, item.title, item.line);
    const source = card && cardSource(card.project, card.state, card.title, card.line).key === own.key ? card : own;
    const stored = input.cardWords!.get(source.key);
    if (!stored) timeline.push(source);
    const { full: _full, ...rest } = thread;
    return { ...rest, title: (stored ?? fallbackWords(project, item.group, item.state, true, item.title || item.line)).title, ...(stored ? { full: stored.body } : {}) };
  };
  for (const bucket of buckets.values()) {
    const project = projects.find((item) => item.id === bucket.id);
    if (!bucket.signals.length && activeProjects.has(jobKey(bucket.id))) continue;
    // A project with nothing running is not work under way: it is found under Projects, never as a Waiting card.
    if (!bucket.signals.length && project && input.idle) bucket.signals.push(idleSignal(project));
    if (!bucket.signals.length) continue;
    const lead = [...bucket.signals].sort((a, b) => rank(a.group, a.state) - rank(b.group, b.state) || Date.parse(b.at) - Date.parse(a.at))[0]!;
    const paused = bucket.signals.filter((signal) => signal.state === "Paused").length;
    const state = lead.state ?? STATE[lead.group];
    const at = [...bucket.signals.map((signal) => signal.at), ...bucket.threads.map((thread) => thread.at)].filter(Boolean).sort().at(-1) ?? "";
    const toldAt = bucket.signals.map((signal) => signal.at).filter(Boolean).sort().at(-1);
    if (lead.group === "done" && dayNumber(at || project?.updated || "", now) > DONE_KEEP_DAYS) continue;
    const readable = readableReports(bucket, lead);
    const digest = newestDigest(digests, readable);
    for (const source of bucket.reports) {
      if (readable.has(source.hash) && !stored.has(source.hash) && !pending.some((item) => item.hash === source.hash)) pending.push(source);
    }
    const { shots, links } = cardMedia(bucket, lead);
    const digestSaid = digestView(digest, lead.ask);
    // A run that asks several numbered questions at once puts each to him on its own card.
    const numbered = lead.group === "needs" && !lead.decision && lead.ask ? holdDecisions(lead.ask) : [];
    const several = numbered.length > 1 ? numbered : null;
    const listed = lead.group === "needs" && !lead.decision && lead.ask ? numberedChoice(lead.ask) : undefined;
    const answers = lead.group === "needs" && !several ? (listed ?? answersOf(lead, digestSaid)) : null;
    // The buttons he taps read in his words ("Merge" reads "Go ahead") and still send the answer as named; answers that cannot be said plainly are left to his own words.
    const shownAnswers = answers && plainAnswers(answers.options);
    const decisionLabels = lead.decision?.choices.length ? plainAnswers(lead.decision.choices) : null;
    const severalLabels = several?.map((decision) => plainAnswers(decision.options));
    const shownState = paused && (paused > 1 || state !== "Paused") ? `${state === "Paused" ? "" : `${state} · `}${paused} paused` : state;
    // A card built from the staff's status line is said in his words, once (card-words.ts); until then, generically, and its Timeline entry says the same. A card with its own question and answers keeps them together.
    const asks = Boolean(several || listed || answers?.options.length);
    // A call's words are its question's, read once per question (its hold's lifecycle), however it is reworded; a card
    // where his answer is wanted that asks him nothing is read as the notice it is.
    const identity = lead.questionIdentity && /^(?:hold|call):/.test(lead.questionIdentity) ? lead.questionIdentity : undefined;
    // Only a call is put to him by its own words: a run waiting on him says so by its record, whatever its line says.
    const wantsAnswer = lead.group === "needs" && Boolean(identity) && !/^(?:ready for you|report ready)$/i.test(state);
    // A call or decision the chief of staff put to him is shown in its own words, as written: Flyd never rewrites it.
    const verbatim = Boolean(lead.raw?.keep && lead.group === "needs" && lead.decision?.question && lead.because.startsWith("Fleet "));
    const raw = input.cardWords && lead.raw && !verbatim ? cardSource(bucket.name ?? "", state, lead.raw.title, lead.raw.line, shownAnswers ? answers!.options.map((option) => shownAnswers[option]!) : undefined, { ...(identity ? { identity } : {}), wantsAnswer }) : undefined;
    // A call that only tells him something is a notice, not a need: it is told as done, never filed under Needs you or Todo.
    // So is one whose stored reading says nothing is wanted from him.
    const reading = raw ? input.cardWords!.get(raw.key) : undefined;
    const notice = lead.group === "needs" && !lead.persistentDecision && !asks && (raw?.asks === false || Boolean(reading && NOTHING_WANTED.test(reading.body)));
    // Needs you is decided by the record (an open call, a run's unresolved question), never by the words of a reading.
    const group: JobGroup = notice ? "done" : lead.group;
    const fallback = fallbackWords(bucket.name ?? "", group, state, raw?.asks !== false, bucket.title || lead.next);
    const named = raw ? input.cardWords!.get(raw.key) ?? fallback : undefined;
    // A question with its own answers keeps its words while they are plain; asked in developer words, it is said plainly and its answers stay. Only a question the run put to him is ever shown as asked: a staff status line never is.
    const unread = Boolean(raw && group === "needs" && lead.raw?.asked && jargonIn(lead.ask) && !input.cardWords!.has(raw.key) && input.exhausted?.has(raw.key));
    const words = lead.raw?.keep || unread || (asks && !jargonIn(lead.ask)) ? undefined : named;
    // Its answers wait for a stored reading that puts the question to him: never buttons without the question they answer.
    const blind = Boolean(words && asks && !input.cardWords!.has(raw!.key));
    const labels = blind ? {} : { ...decisionLabels, ...Object.assign({}, ...(severalLabels ?? []).map((said) => said ?? {})), ...shownAnswers };
    if (raw && !input.cardWords!.has(raw.key) && !untranslated.some((item) => item.key === raw.key)) untranslated.push(raw);
    // A card always says what is under way: with no project name and no words of its own to give, it is not shown at all.
    if (group === "moving" && !bucket.name && named && !named.title) continue;
    if (raw && words && !lead.raw!.thread) bucket.threads.push({ id: `note:${raw.key}`, title: words.title, ...(input.cardWords!.has(raw.key) ? { full: words.body } : {}), at: lead.at || at, kind: "run" });
    jobs.push(shownPlainly({
      id: bucket.id,
      group,
      state: notice ? STATE.done : shownState,
      title: verbatim ? lead.decision!.title || lead.raw!.title || bucket.title : named ? named.title : bucket.title,
      ...(verbatim ? { verbatim: true as const } : {}),
      project: bucket.project,
      at,
      ...(toldAt ? { toldAt } : {}),
      ...(lead.started ? { started: lead.started } : {}),
      // The question is said once: a next line that only repeats it is left out.
      next: words ? (group === "needs" ? "" : words.body) : sameWords(lead.next, lead.ask) ? "" : shownLine(lead.next, group),
      owner: notice ? "" : lead.owner,
      ask: notice ? "" : verbatim ? lead.ask : words ? (group === "needs" ? words.body : "") : lead.ask && forHim(plainSaid(lead.ask)),
      ...(lead.expectedReportId ? { expectedReportId: lead.expectedReportId } : {}),
      ...(lead.expectedBriefRevision !== undefined ? { expectedBriefRevision: lead.expectedBriefRevision } : {}),
      ...(lead.questionIdentity ? { questionIdentity: lead.questionIdentity } : {}),
      because: lead.because,
      shots: shots.slice(0, 4),
      links: links.slice(0, 4),
      files: bucket.files.slice(0, 6),
      threads: bucket.threads.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 8).map((thread) => said(thread, raw)),
      digest: digestSaid,
      ...(lead.decision ? { decision: blind || !decisionLabels ? { ...lead.decision, choices: [], recommended: undefined } : lead.decision } : {}),
      ...(several && !blind ? { decisions: several.map((decision, index) => (severalLabels![index] ? decision : { ...decision, options: [], recommended: undefined })) } : {}),
      ...(shownAnswers && !blind ? { choices: answers!.options, ...(answers!.recommended ? { recommended: answers!.recommended } : {}) } : {}),
      ...(Object.keys(labels).some((option) => labels[option] !== option) ? { labels } : {}),
      ...(lead.domainRun ? { domainRun: lead.domainRun } : {}),
      ...(lead.handled ? { handled: lead.handled } : {}),
    }, fallback, unread));
    // A finished card with nothing of its own to say yet (only "finished", no picture, link or digest) is bare: no surface shows it.
    const told = jobs.at(-1)!;
    if (told.group === "done" && !told.handled && told.title === fallback.title && !told.shots.length && !told.links.length && !told.digest) told.bare = true;
    if (notice) noticed.add(told);
  }
  // A notice is overtaken by anything newer on its project: what it told him ("the FX panel still shows the old design") is no longer current.
  for (const told of noticed) {
    const about = subjectOf(told);
    if (about && jobs.some((other) => other !== told && subjectOf(other) === about && Date.parse(other.at) > Date.parse(told.at))) told.bare = true;
  }
  jobs.sort((a, b) => rank(a.group, a.state) - rank(b.group, b.state) || Date.parse(b.at) - Date.parse(a.at));
  // An older card saying the same as a newer one is never shown.
  const asked = new Set<string>();
  const current = jobs.filter((job) => {
    if (job.group !== "needs") return true;
    // A card with no project is told apart by its title, so two unregistered repos' generic asks both stay.
    const words = `${job.domainRun?.startsWith("obj-") ? job.domainRun : job.project || job.title}|${(job.ask || job.next || job.title).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
    if (asked.has(words)) return false;
    asked.add(words);
    return true;
  });
  return { jobs: current, fleetKnown: Boolean(input.show?.read), inferred, pending: pending.slice(0, 8), untranslated: [...untranslated, ...timeline].filter((source, index, all) => all.findIndex((item) => item.key === source.key) === index) };
}

/**
 * The answers a decision waiting on him names, so the card can take them in one
 * tap: a fleet call's own options when it asks one thing, else the run's
 * question, else what Flyd said he needs to do ("Say merge, and I'll …"). A
 * call that asks several things at once, or an open question, names none. Pure.
 */
function answersOf(lead: Signal, digest: JobDigestView | null): NamedAnswers | null {
  if (lead.options?.length) return { options: lead.options, ...(lead.recommended && lead.options.includes(lead.recommended) ? { recommended: lead.recommended } : {}) };
  const decision = lead.decision;
  if (decision) {
    if (decision.steps?.length || (decision.decisions?.length ?? 0) > 1) return null;
    if (!decision.choices.length) return namedAnswers(lead.ask, digest?.needed);
    const recommended = decision.recommended && decision.choices.includes(decision.recommended) ? decision.recommended : undefined;
    return { options: recommended ? [recommended, ...decision.choices.filter((choice) => choice !== recommended)] : decision.choices, ...(recommended ? { recommended } : {}) };
  }
  return namedAnswers(lead.ask, digest?.needed);
}

/**
 * A stored reading as he reads it: to him, two sentences. Readings stored
 * before Flyd spoke to him directly are turned to "you" here; the old "means"
 * line only restated the other two and is not shown. A "needed" that is the
 * card's own question again is not said twice. Pure.
 */
export function digestView(digest: JobDigest | null | undefined, ask = ""): JobDigestView | null {
  if (!digest) return null;
  const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const changed = forHim(digest.changed);
  let needed = forHim(digest.needed);
  if (needed && ((ask && same(needed, forHim(plainSaid(ask)))) || same(needed, changed))) needed = "";
  if (!changed && !needed) return null;
  return { changed, needed, ...(digest.link ? { link: digest.link } : {}) };
}

/** Whether two lines say the same words, one perhaps cut short. Pure. */
function sameWords(a: string, b: string): boolean {
  const words = (text: string) => text.toLowerCase().replace(/…/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const x = words(a);
  const y = words(b);
  return Boolean(x && y) && (x === y || x.startsWith(y) || y.startsWith(x));
}

/** An answer that only goes ahead with the work, in the staff's word for it: "Merge", "Land it", "Ship now". Nothing else may follow. */
const GO_AHEAD = /^(?:yes[,.!]?\s+)?(?:merge|land|ship)(?:\s+(?:it|this|that|them|the\s+pr|pr\s*#?\d*|(?:in)?to\s+main|onto\s+main|on\s+main))*(\s+now)?[.!]?$/i;

/**
 * How one answer reads on its button: "Merge" reads "Go ahead", "Merge now"
 * reads "Go ahead now", "Wait for checks" reads "Wait". Only the label: the
 * button still sends the answer as named. Null when it still talks like a developer. Pure.
 */
export function plainAnswer(option: string): string | null {
  const go = GO_AHEAD.exec(option.trim());
  const said = go ? `Go ahead${go[1] ? " now" : ""}` : option;
  if (!jargonIn(said) && !bannedFor(said)) return said;
  // "Wait for checks" is still "Wait" to him.
  const hold = /^(?:wait|hold off|not yet)\b/i.exec(said.trim())?.[0];
  return hold ? hold.charAt(0).toUpperCase() + hold.slice(1) : null;
}

/** Each answer's label, by the answer it sends; null when any cannot be said plainly or two would read the same. Pure. */
function plainAnswers(options: string[]): Record<string, string> | null {
  const said = options.map(plainAnswer);
  if (said.some((option) => option === null) || new Set(said.map((option) => option!.toLowerCase())).size !== said.length) return null;
  return Object.fromEntries(options.map((option, index) => [option, said[index]!]));
}

/** Developer words or a banned phrase in a line he would read, or null. Pure. */
function unfit(text: string | undefined): string | null {
  return text ? jargonIn(text) ?? bannedFor(text) : null;
}

/**
 * The card as he reads it, checked once more on what is shown: a title, line,
 * question or Timeline entry that still carries developer words or a banned
 * phrase is said with its state's plain line instead. A fleet decision is
 * drawn from its own question, so its ask is left to it. Pure but for the log.
 */
function shownPlainly(job: Job, fallback: CardWords, asked = false): Job {
  const caught: string[] = [];
  const check = <T extends string | undefined>(text: T, instead: string): T | string => {
    const found = unfit(text);
    if (!found) return text;
    caught.push(found);
    return instead;
  };
  const answered = asked || Boolean(job.decisions?.length || job.decision);
  const ask = answered ? job.ask : check(job.ask, job.group === "needs" ? fallback.body : "") as string;
  const { choices: _choices, recommended: _recommended, labels: _labels, ...unasked } = job;
  const shown: Job = {
    ...(ask === job.ask ? job : unasked),
    // A title never opens on stray punctuation (": DIR request…" when a project name came back empty).
    title: (check(job.title, fallback.title) as string).replace(/^[\s:;,.\-–—|·]+/, ""),
    next: check(job.next, job.group === "needs" ? "" : fallback.body) as string,
    ask,
    threads: job.threads.map((thread) => {
      if (thread.kind !== "run") return thread;
      const title = check(thread.title, fallback.title) as string;
      const full = thread.full && unfit(thread.full) ? (caught.push(unfit(thread.full)!), undefined) : thread.full;
      const { full: _full, ...rest } = thread;
      return { ...rest, title, ...(full ? { full } : {}) };
    }),
  };
  if (caught.length) console.warn(`[jobs] said plainly instead of showing: ${caught.map((word) => JSON.stringify(word)).join(", ")}`);
  return shown;
}

/** What a card says when its own words would name the staff or how the work is run. */
const QUIET_LINE: Record<Exclude<JobGroup, "needs">, string> = { moving: "Under way", done: "Done" };

/** A card's line as he may see it: the relay check holds back staff names, branches and ids. A decision keeps its question, said plainly: the call is his. Pure. */
function shownLine(line: string, group: JobGroup): string {
  if (!line) return line;
  const plain = forHim(plainSaid(line));
  return group !== "needs" && namesBackstage(plain) ? QUIET_LINE[group] : plain;
}

function labelOf(project: Project): string {
  if (project.kind === "client") return "Client";
  // A bare kind ("product") says nothing to him: the card names the project instead.
  return project.what && project.what.length <= 42 ? project.what : "";
}

function idleSignal(project: Project): Signal {
  const at = project.updated;
  if (project.status === "done") return { group: "done", at, next: "Closed", owner: "", ask: "", because: "The project is closed" };
  if (project.status === "waiting" || project.status === "paused") {
    return { ...placedAs("paused"), at, next: project.next || "Paused. No next step is written down.", owner: "you", ask: "", because: `Project status is ${project.status}` };
  }
  return { ...placedAs("quiet"), at, next: project.next || "Nothing is moving this.", owner: "you", ask: "", because: "No open run" };
}

/** What a card is about: its project, else the name its plain title leads with ("DIR: the FX panel…"). Pure. */
function subjectOf(job: Job): string {
  const named = job.project || (/^([^:]{2,40}):\s/.exec(job.title)?.[1] ?? "");
  return named.trim().toLowerCase();
}

function placedAs(fact: Parameters<typeof placeOf>[0]): { group: JobGroup; state: string } {
  const { place, state } = placeOf(fact);
  return { group: place, state };
}

function lone(buckets: Map<string, Bucket>, id: string, title: string): Bucket {
  const existing = buckets.get(id);
  if (existing) return existing;
  const bucket: Bucket = { id, title: one(title, 140) || "Untitled", project: "", signals: [], shots: [], links: [], files: [], threads: [], reports: [] };
  buckets.set(id, bucket);
  return bucket;
}

function showItems(show: ShowScreen | undefined): ShowItem[] {
  if (!show) return [];
  return [show.calls, show.ready, show.underway, show.next, show.held, show.done, show.landedWeek].flatMap((list) => list ?? []);
}

function artifactsOf(paths: string[], exists: (path: string) => boolean): JobArtifact[] {
  const out: JobArtifact[] = [];
  for (const ref of paths) {
    if (/^https?:\/\//i.test(ref)) {
      const pr = /github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.test(ref);
      out.push({ label: pr ? "Pull request" : safeHost(ref), kind: pr ? "pr" : "url", href: ref });
      continue;
    }
    if (!ref.startsWith("/") && !ref.startsWith("~")) continue;
    if (!exists(ref)) continue;
    out.push({ label: basename(ref), kind: IMAGE.test(ref) ? "image" : "file" });
  }
  return out;
}

function safeHost(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "Link"; }
}

function uniqueLinks(links: Job["links"]): Job["links"] {
  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  });
}

function uniqueShots(shots: Job["shots"]): Job["shots"] {
  const seen = new Set<string>();
  return shots.filter((shot) => {
    if (seen.has(shot.src)) return false;
    seen.add(shot.src);
    return true;
  });
}

/** Two things never read the same: a label said again is told apart by its place ("Open board", "Open board · 2"). Pure. */
function distinctLabels<T extends { label: string }>(list: T[]): T[] {
  const count = new Map<string, number>();
  return list.map((entry) => {
    const key = entry.label.trim().toLowerCase();
    const seen = (count.get(key) ?? 0) + 1;
    count.set(key, seen);
    return seen > 1 ? { ...entry, label: `${entry.label} · ${seen}` } : entry;
  });
}

/**
 * The pictures and links a card shows. A decision shows only what its own question
 * carried, the thing being decided first: another item on the same project (a
 * finished lab, a paused job) is never pictured beside it, and a decision with no
 * picture of its own shows none. Any other card leads with its own and then the
 * project's. Each is shown once, and no two read the same. Pure.
 */
function cardMedia(bucket: Bucket, lead: Signal): { shots: Job["shots"]; links: Job["links"] } {
  const own = lead.group === "needs";
  const shots = uniqueShots(own ? lead.shots ?? [] : [...(lead.shots ?? []), ...bucket.shots]);
  const links = uniqueLinks(own ? lead.links ?? [] : [...(lead.links ?? []), ...bucket.links]);
  return { shots: distinctLabels(shots), links: distinctLabels(links) };
}

/**
 * The reports a card's lead item may be read by. A lead with its own report
 * reads only that report: a project card leading on the Week page PR never
 * shows the WhatsApp card's reading because both are Flyd work. A Needs-you
 * lead without one reads none, so a held decision is never told in another
 * item's words. Any other lead reads only its project's own reports, never one
 * that belongs to another item. Only these are ever sent to the model. Pure.
 */
function readableReports(bucket: Bucket, lead: Signal): Set<string> {
  if (lead.reportHash) return new Set([lead.reportHash]);
  if (lead.group === "needs") return new Set();
  const owned = new Set(bucket.signals.flatMap((signal) => (signal.reportHash ? [signal.reportHash] : [])));
  return new Set(bucket.reports.map((report) => report.hash).filter((hash) => !owned.has(hash)));
}

/** The newest stored reading among the reports a card may read. Matched by report only: a reading stored under the same project name may be any of its items'. Pure. */
function newestDigest(digests: JobDigest[], hashes: Set<string>): JobDigest | undefined {
  return digests
    .filter((digest) => hashes.has(digest.hash))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
}

export interface JobEdit {
  op: "create" | "rename" | "close";
  id?: string;
  name?: string;
}

/** George's own create, rename or close. Writes the project list and returns the job. */
export function editJob(edit: JobEdit, options: { path: string; now?: number }): { job: Job | null; error?: string } {
  const name = one(edit.name ?? "", 60);
  const written = { knownRepos: [] as string[], path: options.path, ...(options.now ? { now: new Date(options.now) } : {}) };
  let id = edit.id ?? "";
  if (edit.op === "create") {
    if (!name) return { job: null, error: "A job needs a name." };
    id = projectId(name);
    applyProjectOps([{ op: "upsert", name, kind: "product", status: "active", what: "", next: "Say what the next step is." }], written);
  } else if (edit.op === "rename") {
    if (!edit.id || !name) return { job: null, error: "Rename needs the job and a name." };
    if (!readProjects(options.path).some((project) => project.id === edit.id)) return { job: null, error: "That job is not on the list." };
    applyProjectOps([{ op: "upsert", id: edit.id, name }], written);
  } else {
    if (!edit.id) return { job: null, error: "Close needs the job." };
    // Only a project closes from here: a run or a call settles when it is answered.
    if (!readProjects(options.path).some((project) => project.id === edit.id)) return { job: null, error: "Only a project can be closed here. Answer this one, or tell Flyd to drop it." };
    applyProjectOps([{ op: "archive", id: edit.id, reason: "Closed" }], written);
  }
  const board = jobsFrom({ projects: readProjects(options.path), now: options.now, idle: true });
  const job = board.jobs.find((item) => item.id === id) ?? null;
  return job ? { job } : { job: null, error: "That job is not on the list." };
}

import { readFullReport } from "./full-report.js";
import { LASTING_SESSION, markWindowClosed, markWindowOpen } from "./window-presence.js";
import { listItems, oversizedListItems } from "../council/standard.js";
import { recommendationText } from "../intelligence/executive/decision-step.js";
import { PreparationStore } from "../runtime/preparation-store.js";
import { renderPreparationPage } from "./preparation-page.js";
import { RoutineArtefacts } from "./routines.js";
import { appendConfirmedTodos } from "../work/work-hypothesis/confirmed-todos.js";
import { MAX_TODO_CHARS, readTodos, tickTodo, type TodoRow } from "./todos.js";
import { renderRoutinesPage } from "./routines-page.js";
import { renderSettingsPage } from "./settings-page.js";
import { renderNoticedPage } from "./noticed-page.js";
import { changeNoticed, isClock, isNoticedKind, noticedView, setStopped } from "../runtime/noticed.js";
import { renderWhatsAppPage } from "./whatsapp-page.js";
import { boardUrls, isBoardKey, LieselLauncher } from "./liesel.js";
import { renderOpenBoardPage } from "./open-board-page.js";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { recordRenderReceipt, renderRevision } from "./render-receipts.js";
import { projectDecisionOffer, resolveDecisionOfferChoice } from "./decision-offer.js";
import { measureDecisionLoop } from "./decision-loop-audit.js";
import { originalBriefSourcesAuthorized } from "../command/cos/project-attempts.js";
import { existsSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { projectFirstmateWork, readWorkMedia, workCanvasEnabled, type WorkCanvasProjection } from "./work-canvas.js";
import { FLYD_DIR } from "../lib/config.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { recordExplicitOutcomeReview } from "../intelligence/outcomes/outcome-review.js";
import { firstmateHome } from "../lib/firstmate-home.js";
import { answerHtml } from "./answer-form.js";
import { renderCaptainMarkdown, renderMarkdown } from "./markdown.js";
import { renderPage } from "./page.js";
import { renderRailPage } from "./rail-page.js";
import { currentPage, type CurrentPage } from "./site-changes.js";
import { readTaste, restoreRule, rewordRule, vetoRule } from "../council/taste.js";
import { syncTasteSkills } from "../council/taste-skills.js";
import { projectsPath, readProjects } from "../council/projects.js";
import { commandDir, listDomainRuns, readDomainRun } from "../command/store.js";
import { cosEnabled } from "../command/cos/enabled.js";
import { listObjectives, readObjective } from "../command/cos/objectives.js";
import type { CosReport } from "../command/cos/types.js";
import { activeDomainRuns, messageId, sendRunMessage } from "../command/messages.js";
import { renderTastePage } from "./taste-page.js";
import { isViewTheme, readViewTheme, writeViewTheme } from "./view-theme.js";
import type { PlanUsageReader } from "./plan-usage.js";
import { IslandRung, islandStatusOf, statusOf } from "./status.js";
import { authorSummary, digestReply, isActionable, isRoutine, isRoutineAnswer, askedForArtefact, replyArtefact, ReplySummarizer, SUMMARY_MIN_CHARS, type ReplyArtefact, type SummarySource } from "./summaries.js";
import { QuestionGone, type ReplyStatus, type ConversationMessage, type ConversationSnapshot, type ConversationSource, type Exchange, type FileUpload, type ImageUpload } from "./types.js";
import { HELD_READING, type AnswerInterpreter } from "./interpret.js";
import type { ArtefactJudge } from "./artefact-judge.js";
import type { SemanticJudge } from "./semantic-judge.js";
import { protectedFromImportance, type ImportanceJudge } from "./importance-judge.js";
import { activityObjectsFromShow, artifactObjectsFromShow, decisionObjectsFromShow, composeSemanticSnapshot, needsGeorge, semanticEvents, semanticFocus, semanticObjectsFromShow, type SemanticObject } from "./semantic.js";
import { jevHealthNotice } from "../cognition/system-one/health.js";
import { inFlydsVoice } from "./flyd-voice.js";
import { handledBy, renderBriefing, stateOf } from "./executive.js";
import { deliver, reportFromReply } from "../runtime/delivery.js";
import { condense, fitsAtAGlance, georgeMarkdown, staffLine, type GeorgeLine } from "./for-george.js";
import { cardIntentOf } from "./card-intent.js";
import { showOf, situationOf, titleOf, type ShowProject, type ShowScreen } from "./show.js";
import { editJob, jobRunFromDomain, jobsFrom, type Job, type JobReport } from "./jobs.js";
import { authorizedCosJobRuns, authorizedNow, authorizedWork, cosDecisionRun, readCosOwners, readCosReports } from "./cos-jobs.js";
import { readDigests, scheduleDigest } from "./job-digest.js";
import { exhaustedCardWords, readCardWords, scheduleCardWords } from "./card-words.js";
import { ArtefactFeed, composeArtefact, type ArtefactInputs, type ArtefactRow } from "./artefact.js";
import type { WhatsAppPairing } from "../connectors/whatsapp-pairing.js";
import { boxesOf, closedLinks, withClosedLinks, type Box, type BoxReadings } from "./boxes.js";
import type { Rail, RailState } from "./rail.js";
import { composeRail, conversationPreviews, loopbackPage, normalizeLoopback, PHONE_VIEWPORT, outcomeFirst, phoneCommentNote, phoneWork, RAIL_CARD_TITLES, railImageSrc, railServer, spoken, type RailArtefact, type RailNotice, type RailPreview, plainNote } from "./rail.js";
import { Workshop } from "./workshop.js";
import { plainSaid } from "../lib/backstage.js";
import { asksHowFlydWorks, type ActivityPanel, type ActivityReader } from "./activity.js";
import { openArticleChat } from "./article-chat.js";
import { storyAsset, toggleSavedStory } from "./story-media.js";
import { composeMemory, type MemoryReader } from "./memory.js";
import { withFollowUps } from "./follow-ups.js";
import { liveWords } from "./living.js";
import { answerNote, artefactAsk, PASSAGE_CHARS, passageNote, replyNote, undoNote } from "./replies.js";
import { matchCommand } from "./commands.js";
import { FirstmateInbox, withCommandMarker } from "./firstmate-inbox.js";
import { CosTalkReader } from "./cos-talk.js";
import { CosTeamsReader } from "./cos-teams.js";
import { answered, answeredForHim, choiceOf, choiceTarget, labelOf, openChoice, withoutClosingAsk, type ReplyChoice } from "./choices.js";
import { PreviewProbe } from "./preview-probe.js";
import type { MachinesBoard } from "./machines.js";
import { MachineSetupReader, type MachineSetup } from "./machine-setup.js";
import { toolsWords } from "./machine-words.js";
import type { WeatherReader } from "./weather.js";
import type { WeekReader } from "./week.js";
import { ComposerPredictions, eligibleDraft, boundedPredictionMessages } from "./composer-predictions.js";
import { ComposerDrafts, draftKey } from "./drafts.js";
import { ClearedChats, clearableSession } from "./cleared.js";
import { concernKind, readStaffView, type StaffView } from "../command/fleet-monitor.js";
import { labsDir } from "../command/design-mate.js";
import { WorkspaceRoutes } from "../workspace/routes.js";
import { WorkspaceStore, workspaceEnabled } from "../workspace/store.js";
import { reachesGeorge } from "../lib/reaches-george.js";
import { noteSaid, screenOutgoing } from "../council/reply-review.js";
import { stripCommitIds } from "../runtime/honesty-check.js";
import { expandScrawl, fileScrawl } from "./scrawl-capture.js";
import { NoticeBoard, noticeLine, noticeOf, type NoticeInput } from "./notices.js";
import { decisionNoteId, CardNotes } from "./card-notes.js";
import { findInspirations, inspirationTerms, type Inspiration } from "./inspirations.js";
import { organisationGraph } from "./organisation.js";
import { switchboard } from "./switchboard.js";
import { withRunModels } from "./run-models.js";
import { listJobs } from "../runtime/background-jobs.js";

// Loopback-only view. Explicit composer typing may request a bounded model
// completion; predictions cannot invoke the source's send or dispatch work.

/** Where the organisation diagram renderer (Pele) is served from: this server, never a CDN. */
const PELE_ESM_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../node_modules/pele/dist/esm");

export const VIEW_HOST = "127.0.0.1";
export const DEFAULT_VIEW_PORT = 4818;

const SHOT_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
/** What a fleet deliverable or review board page may load from firstmate's data tree. */
const RAIL_FILE_TYPES: Record<string, string> = {
  ...SHOT_TYPES,
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};
const HEARTBEAT_MS = 15_000;
/** Optional, reversible typed decision UI. Existing text steering stays authoritative. */
function decisionLoopEnabled(): boolean { return process.env.FLYD_DECISION_LOOP === "1"; }
/** How often the island's status stream checks that it still follows the live session. */
const STATUS_SESSION_CHECK_MS = 5_000;
/** Text plus up to four attachments (screenshots or documents), base64-encoded; a 32MB document is ~43MB encoded. */
const MAX_SEND_BODY_BYTES = 192 * 1024 * 1024;
/** One attachment, base64-encoded, as it is added to the box. */
const MAX_DRAFT_ATTACHMENT_BYTES = 48 * 1024 * 1024;
/** Reply steps kept in the column's Artefacts: the newest few. */
const MAX_REPLY_ARTEFACTS = 3;
const sameQuestion = (left: unknown, right: unknown): boolean => {
  const normalize = (value: unknown) => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  const question = normalize(left);
  return Boolean(question) && question === normalize(right);
};
/** A note older than this is not chased for a missing artefact: opening the window never replays the backlog. */
const ARTEFACT_CHASE_MAX_AGE_MS = 24 * 60 * 60_000;
/** Model summaries are only asked for the newest replies; older ones use what is cached. */
const SUMMARIZE_NEWEST = 20;
/** The exchanges a conversation is drawn with at first; the rest of its history waits above, loaded as he scrolls up. */
export const STREAM_EXCHANGES = 150;
/** How many more exchanges each scroll to the top brings. */
export const EARLIER_EXCHANGES = 100;

export interface RenderedMessage {
  id: string;
  /** Source-validated revision used only for foreground desktop render telemetry. */
  renderRevision?: string;
  role: ConversationMessage["role"];
  html: string;
  /** Image ids; the page loads each from /api/image. */
  images?: string[];
  /** Names of documents attached to the message. */
  files?: string[];
  /** The screenshot behind the answer (on a question, behind its inline outcome), as a same-origin src. */
  shots?: string[];
  /** The web page the answer changed, as a button that opens it. */
  page?: { label: string; url: string };
  /** For a long reply: what to read first. `html` is then the rest of the reply. */
  summary?: { html: string; source: SummarySource | "flyd" | "brief"; pending?: boolean };
  /** The model's summary of a reply that carries its own, when FLYD_SUMMARY_ALWAYS asks for both. */
  compare?: { html: string; pending?: boolean };
  /** The reply's list is over the chat's limit: `html` is the whole reply, kept folded under its summary. */
  folded?: true;
  /** The reply hands the captain something to act on: the page never folds it behind its summary. */
  expanded?: boolean;
  artifact?: ReplyArtefact;
  /** Routine chatter (an acknowledgement, a status ping): the page mutes it. */
  routine?: boolean;
  /**
   * Finished work the reply carries, drawn as a compact card (card-intent.ts):
   * the page it changed, or a picture of what landed. One line, what kind of
   * news it is, its link; the words wait behind "more". A reply without one has
   * no card: it reads as a message, its question's buttons under it.
   */
  card?: { kind: "landed" | "blocker" | "note"; line: string; sub?: string; url?: string };
  timestamp?: string;
  /** Flyd said this first: the kind he can stop from here. */
  noticed?: ConversationMessage["noticed"];
  /** The quiet line under one of Flyd's replies: live while it works, then finished and kept. */
  status?: ReplyStatus;
  waiting?: string;
  waitingFailed?: boolean;
  settled?: boolean;
  /** Under a settled outcome: what is still being done on this message. */
  doing?: string;
  answers?: string;
  aside?: boolean;
  /** His reply to an answer: the question it replies to, and his words there as quoted. */
  replyTo?: string;
  replyQuote?: string;
  /** A note to firstmate: sent, or read by firstmate. */
  receipt?: "sent" | "read";
  /** The reply asks him something he has not answered yet: its question, options, and where his answer goes. */
  choice?: ReplyChoice & { replyTo: string; session?: string };
  /** Flyd answered a question for him by this standing rule of his; `undone` once he took it back. */
  answeredFor?: string;
  undone?: boolean;
}

export interface SummaryOptions {
  summarizer?: ReplySummarizer;
  /** Flyd's own reading of firstmate's answer to one of his notes. */
  interpreter?: AnswerInterpreter;
  /** Flyd's call on replies whose steps the rules leave unclear: artefact or text. */
  artefacts?: ArtefactJudge;
  /** Jev's bounded semantic decision layer; shadow-only while ShowItem still renders the UI. */
  semantic?: SemanticJudge;
  importance?: ImportanceJudge;
  /** Also summarise replies that carry their own "» " summary, to compare. */
  always?: boolean;
  /** Called when a requested summary arrives (or fails), so the stream can push it. */
  onSummary?: () => void;
}

/** What artefact view needs beyond the conversation: who answers, his projects, and Flyd's artefact. */
export interface ShowOptions {
  assistant?: string;
  projects?: () => ShowProject[];
  /** Flyd's artefact: firstmate's fleet snapshot, Flyd's memory, the news and its taste. */
  artefact?: () => ArtefactInputs;
  /** Plan usage and weather, for the overview's boxes. */
  readings?: () => BoxReadings;
  /** Flyd's right column: his conversations, their answers and the artefacts beside them. */
  rail?: (snapshot: ConversationSnapshot) => Rail;
  /** Flyd's left column: what it is doing now and has done lately. */
  leftColumn?: (snapshot: ConversationSnapshot) => ActivityPanel;
  /** Whether a page on this machine answers, so a link to one that closed is said in words. */
  live?: (url: string) => string;
  /**
   * Durable jobs for the right column. Set only by the live view. A differ
   * under test does not read the project list or attach jobs.
   */
  jobs?: (snapshot: ConversationSnapshot, show: ShowScreen) => { jobs: Job[]; fleetKnown: boolean };
  /** The Todo tab's list, drawn from the same board. Set only by the live view. */
  todos?: (jobs: Job[]) => TodoRow[] | undefined;
}

interface StreamUpdate {
  /** Every visible message id, in order; the page drops ids not listed. */
  order: string[];
  /** Exchanges older than the drawn ones, still to be loaded as he scrolls up; absent when none are. */
  earlier?: number;
  /** Messages that are new or whose content changed. */
  messages: RenderedMessage[];
  working: boolean;
  project?: string;
  /** While working: what the assistant is doing now, in a few plain words. */
  activity?: string;
  /** A memory save from an article chat, waiting on him. Absent once he has answered. */
  confirm?: { id: string; prompt: string };
  lastActivity?: string;
  context?: { tokens: number; window: number };
  /** Show mode's screen: Flyd's few things, picked from this snapshot. */
  show: ShowScreen;
  /** The overview: Flyd's screen laid out as boxes, calls first. */
  boxes: Box[];
  /** The right column: his conversations with their answers, and artefacts beside them. */
  rail?: Rail;
  /** The left column: what Flyd is doing now and has done lately. */
  leftColumn?: ActivityPanel;
  /** The page the work is on now, kept in the header whenever there is one. */
  page?: CurrentPage;
  /** Jobs George is moving. Present only when the view built them. The page renders these and does not invent a second reading. */
  jobs?: Job[];
  /** Whether a fleet snapshot answered. An empty Working group says so differently when this is false. */
  jobsFleetKnown?: boolean;
  /** What he must do himself. Present only when the view built it. */
  todos?: TodoRow[];
}

/**
 * What he reads first of a reply, whoever wrote the reading: a few short
 * lines at most, never a list or a status card. The full words, links and
 * all, wait behind "more".
 */
function glance(text: string, source: NonNullable<RenderedMessage["summary"]>["source"], pending = false, keepAsk = true): NonNullable<RenderedMessage["summary"]> {
  return { html: renderMarkdown(condense(text, { keepAsk })), source, ...(pending ? { pending: true } : {}) };
}

/** What an older answer said in place of its list, before the chat carried the answer whole. */
const ARTEFACT_POINTER = /\n*The full breakdown is in Artefacts\.\s*$/;

/**
 * An answer as he reads it whole: Flyd's own lead line opens it as plain
 * prose, and an older answer that only pointed at Artefacts reads with the
 * list it kept there. Pure.
 */
function wholeAnswer(message: Pick<ConversationMessage, "text" | "artefact">): string {
  const kept = ARTEFACT_POINTER.test(message.text) ? message.artefact?.trim() : undefined;
  const lead = message.text.replace(ARTEFACT_POINTER, "").trim();
  // The list it kept often opens with the very line the pointer led with: that line is said once.
  const text = !kept ? message.text : kept.startsWith((authorSummary(lead)?.summary ?? lead).trim()) ? kept : `${lead}\n\n${kept}`;
  const authored = authorSummary(text);
  return authored ? [authored.summary, authored.rest].filter(Boolean).join("\n\n") : text;
}

/** With no model reading coming, the reply itself, held to a glance; without its question when a card asks it. */
function briefOf(text: string, keepAsk = true): NonNullable<RenderedMessage["summary"]> {
  return glance(text, "brief", false, keepAsk);
}

/**
 * A relayed update from his staff that Flyd keeps rather than shows him:
 * progress, findings, checks, internal calls, acknowledgements. One that
 * hands him something to act on (rules to paste, steps to carry out) is
 * never kept back.
 */
function absorbed(message: ConversationMessage, handled?: Handled): boolean {
  return message.role === "assistant" && message.aside === true && staffLine(message.text, handled).kind === "absorbed" && !isActionable(message.text);
}

/** Of a reply's questions, the ones Flyd already answered for him. */
type Handled = (text: string) => boolean;

/**
 * The replies whose steps the column's Artefacts keeps, by message id: the
 * newest few the rule calls clear steps or Flyd's judge has called steps or
 * options. The window points only these there.
 */
function railReplies(messages: ConversationMessage[], judge?: ArtefactJudge): Map<string, ReplyArtefact> {
  const kept = new Map<string, ReplyArtefact>();
  for (const message of [...messages].reverse()) {
    if (kept.size >= MAX_REPLY_ARTEFACTS) break;
    if (message.role !== "assistant" || kept.has(message.id)) continue;
    if (message.artefact) {
      const own = replyArtefact(message.artefact)?.artefact;
      kept.set(message.id, oversizedListItems(message.artefact) ? { title: own?.title ?? "Full breakdown", steps: listItems(message.artefact) }
        : own ?? { title: "Full breakdown", steps: artefactLines(message.artefact) });
      continue;
    }
    const call = replyArtefact(message.text);
    if (!call) continue;
    const kind = call.clear ? "steps" : judge?.cached(message.text);
    if (kind === "steps" || kind === "options") kept.set(message.id, replyArtefact(message.text, kind)!.artefact);
  }
  return kept;
}

/** An answer's top-level list items and table body rows, without their markers, the table's header or its divider. */
function artefactLines(body: string): string[] {
  const out: string[] = [];
  let fenced = false;
  let header = true;
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) fenced = !fenced;
    if (fenced || /^```/.test(trimmed)) continue;
    if (/^\|.*\|$/.test(trimmed)) {
      if (/^\|?[\s:|-]+\|?$/.test(trimmed)) continue;
      if (!header) out.push(trimmed.slice(1, -1).split("|").map((cell) => cell.trim()).filter(Boolean).join(" · "));
      header = false;
      continue;
    }
    header = true;
    const item = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item?.[1]?.trim()) out.push(item[1].trim());
  }
  return out;
}

/**
 * The column's cards for those replies: steps as a numbered list, options as
 * a choice whose tap answers the reply with that option, until he has
 * answered it. A reply that closes on its own question is answered in the
 * card under it in the window; its options here are only listed.
 */
export function replyCards(messages: ConversationMessage[], judge?: ArtefactJudge): RailArtefact[] {
  const byId = new Map(messages.map((message) => [message.id, message]));
  return [...railReplies(messages, judge)].map(([id, artifact]) => {
    if (!artifact.options) return { id: `reply:${id}`, title: artifact.title, steps: artifact.steps };
    const message = byId.get(id)!;
    const choice: ReplyChoice = { question: artifact.title, options: artifact.steps.map(labelOf) };
    const open = message.answers !== undefined && !choiceOf(message.text) && !answered(messages, message, choice);
    return { id: `reply:${id}`, title: artifact.title, choice: { ...choice, ...(open ? { replyTo: choiceTarget(message) } : {}) } };
  });
}

/** For each reply, the questions Flyd answered for him, by the notes that answered them. */
function handledIn(messages: ConversationMessage[]): (message: ConversationMessage) => Handled | undefined {
  const answered = answeredForHim(messages);
  return (message) => (message.role === "assistant" ? handledBy(answered.get(choiceTarget(message))) : undefined);
}

/** Turns successive snapshots into minimal updates, rendering only what changed. */
/** Held relays already recorded in this process, so a reload or a reconnect does not record one twice. */
const heldRelays = new Set<string>();
/** What leads an answer to him whose own words may not be shown: the original stays one tap away. */
const HELD_ANSWER = HELD_READING;

/** An answer to him whose own words may not lead: the plain line leads, the original one tap away. */
function heldAnswer(message: ConversationMessage): Pick<RenderedMessage, "summary"> & { body: string } {
  return { body: message.text, summary: { html: renderMarkdown(HELD_ANSWER), source: "flyd" } };
}

export class SnapshotDiffer {
  private readonly sent = new Map<string, string>();
  private semantic: SemanticObject[] = [];
  /** The first message drawn: fixed once chosen, so a new exchange adds at the bottom and none drops off the top. */
  private from?: string;
  private more = 0;

  constructor(private readonly summaries?: SummaryOptions, private readonly show?: ShowOptions, private readonly exchanges = STREAM_EXCHANGES) {}

  /** A page coming back to the same conversation draws again from the message it already had at the top. */
  startAt(id: string): void {
    this.from = id;
  }

  /** He scrolled to the top: the next update brings the exchanges before the drawn ones. */
  showEarlier(count = EARLIER_EXCHANGES): void {
    this.more += count;
  }

  /**
   * Where the drawn part of the conversation starts: the newest exchanges at first (an exchange is his
   * message and what follows it), then as many earlier ones as he has scrolled up to. Pure but for its memory.
   */
  private firstDrawn(messages: ConversationMessage[]): { index: number; earlier: number } {
    const asked = messages.flatMap((message, index) => (message.role === "user" ? [index] : []));
    const startOf = (exchange: number): number => (exchange <= 0 ? 0 : asked[exchange]!);
    const known = this.from === undefined ? -1 : messages.findIndex((message) => message.id === this.from);
    let exchange = known === -1 ? Math.max(0, asked.length - this.exchanges) : asked.filter((index) => index < known).length;
    if (this.more) { exchange = Math.max(0, exchange - this.more); this.more = 0; }
    const index = startOf(exchange);
    this.from = messages[index]?.id;
    return { index, earlier: exchange };
  }

  /** Flyd's own reading of a message, when it has made one: its interpretation of an answer, else its summary. */
  private reading(message: ConversationMessage): string | undefined {
    if (message.answers?.startsWith("note:")) return this.summaries?.interpreter?.cached(message.text);
    const model = this.summaries?.summarizer?.cached(message.text);
    return model && !isRoutineAnswer(model) ? inFlydsVoice(model) : undefined;
  }

  /**
   * Whether a relay from the staff fails the outgoing-answer checks a chat reply
   * passes (backstage machinery, a phrase he ruled out, a placeholder, an
   * internal call handed to him), so it may not reach him as written. Each one
   * held is recorded once for a reviewer (council/reply-review.ts).
   */
  private heldRelay(text: string, asked?: string): boolean {
    const said = inFlydsVoice(text);
    const key = `${asked ?? ""}\u0000${said}`;
    if (heldRelays.has(key)) return true;
    if (screenOutgoing({ surface: "relay", source: "relay:staff", text: said, ...(asked ? { asked } : {}) }).send) return false;
    heldRelays.add(key);
    return true;
  }

  /** Asks Flyd's judge about a reply in the background; the stream re-renders when it answers. */
  private judge(judge: ArtefactJudge, text: string): void {
    void judge.request(text).then(() => this.summaries?.onSummary?.());
  }

  /** Asks Jev for the canonical semantic kind in the background; visual rendering does not wait on it. */
  private judgeSemantic(judge: SemanticJudge, item: import("./show.js").ShowItem): void {
    void judge.request(item).then(() => this.summaries?.onSummary?.());
  }

  /** Starts a model summary in the background; the stream re-renders when it lands. */
  private ask(text: string): void {
    const summaries = this.summaries!;
    void summaries.summarizer!.request(text).then(() => summaries.onSummary?.());
  }

  /**
   * Asks Flyd's interpreter for its own reading of a note firstmate answered,
   * once, in the background; the stream re-renders when it lands. Its reading
   * is Flyd's on every reply, an artefact as much as a paragraph.
   */
  private readAnswer(message: ConversationMessage, snapshot: ConversationSnapshot, newest: boolean): void {
    const interpreter = this.summaries?.interpreter;
    if (!interpreter || !newest || !interpreter.wants(message.text)) return;
    const at = snapshot.messages.findIndex((candidate) => candidate.id === message.answers);
    const before = at >= 0 ? at : snapshot.messages.indexOf(message);
    const summaries = this.summaries!;
    void interpreter
      .request({ question: snapshot.messages[at]?.text ?? "", answer: message.text, recent: snapshot.messages.slice(0, Math.max(0, before)) })
      .then(() => summaries.onSummary?.());
  }

  /**
   * Firstmate's answer to his note, as Flyd tells it: Flyd's interpretation
   * leads, firstmate's own words wait behind "more". Until it lands the lead
   * is the answer's local digest; with none coming, Flyd's whole briefing of it.
   */
  private interpret(message: ConversationMessage, snapshot: ConversationSnapshot, newest: boolean, asked?: string): Pick<RenderedMessage, "summary"> & { body: string } {
    const interpreter = this.summaries?.interpreter;
    const cached = interpreter?.cached(message.text);
    const shown = plainSaid(stripCommitIds(message.text));
    if (cached) {
      // Flyd's reading is the outcome; the reply decides its shape, and he reads its lead line first (runtime/delivery.ts).
      // Flyd's reading passes the same checks the staff's words do before it leads; one that fails gives way to a plain line.
      const reading = plainSaid(inFlydsVoice(cached));
      if (this.heldRelay(reading, asked)) return heldAnswer(message);
      const said = deliver(reportFromReply({
        id: message.id, reading, reply: message.text,
        options: choiceOf(message.text)?.options ?? [], shots: (message.shots ?? []).filter((shot) => shot.startsWith("/")),
      }), "window");
      // With no line of the reading fit to lead, the reading still stands, never the staff's own words.
      return { body: message.text, summary: said.text ? { html: renderMarkdown(said.text), source: "flyd" } : glance(reading, "flyd") };
    }
    this.readAnswer(message, snapshot, newest);
    // An answer to his note is never dropped: staff words that fail the checks wait behind a plain line.
    if (this.heldRelay(shown, asked)) return heldAnswer(message);
    const pending = interpreter?.pending(message.text) ?? false;
    return { body: message.text, summary: pending ? glance(shown, "digest", true) : briefOf(shown) };
  }

  /**
   * A staff update's summary parts, screened like every relay: what leads (Flyd's
   * summary, else the staff's own words while it reads) must pass the outgoing
   * checks, or the update is Flyd's to keep. Never opened by default: the
   * staff's words wait behind "show original". One that answers words he typed
   * is never dropped: a plain line leads, the original one tap away.
   */
  private relaySummary(message: ConversationMessage, newest: boolean, toHim = false, asked?: string): (Pick<RenderedMessage, "summary" | "compare" | "routine" | "expanded"> & { body: string }) | null {
    const parts = this.summarize(message, newest, plainSaid);
    const model = this.summaries?.summarizer?.cached(message.text);
    const said = model && parts.summary?.source === "model" ? inFlydsVoice(model) : message.text;
    if (this.heldRelay(plainSaid(said), asked)) return toHim ? heldAnswer(message) : null;
    return parts;
  }

  /** The summary parts of an assistant reply. Never waits for a model. */
  private summarize(message: ConversationMessage, newest: boolean, say: (text: string) => string = (text) => text): Pick<RenderedMessage, "summary" | "compare" | "routine" | "expanded"> & { body: string } {
    const author = authorSummary(message.text);
    const summarizer = this.summaries?.summarizer;
    const modelFor = (text: string): { text?: string; pending: boolean } => {
      if (!summarizer) return { pending: false };
      const cached = summarizer.cached(text);
      if (cached) return { text: inFlydsVoice(cached), pending: false };
      if (newest && summarizer.wants(text)) this.ask(text);
      return { pending: summarizer.pending(text) };
    };
    if (author) {
      const parts: Pick<RenderedMessage, "summary" | "compare" | "expanded"> & { body: string } = {
        body: author.rest,
        summary: glance(say(author.summary), "author"),
        ...(isActionable(author.rest) ? { expanded: true } : {}),
      };
      if (this.summaries?.always && author.rest.length >= SUMMARY_MIN_CHARS) {
        const model = modelFor(message.text);
        if (model.text || model.pending) parts.compare = { html: model.text ? renderBriefing(model.text) : "", ...(model.pending ? { pending: true } : {}) };
      }
      return parts;
    }
    if (message.text.length < SUMMARY_MIN_CHARS) return { body: message.text, ...(isRoutine(message.text) ? { routine: true } : {}) };
    // Rules to paste, steps to carry out: the summary leads, the reply shows open under it.
    const actionable = isActionable(message.text);
    const model = modelFor(message.text);
    // The model found no outcome, decision or ask: one muted line.
    if (model.text && isRoutineAnswer(model.text) && !actionable) return { body: message.text, routine: true, summary: { html: renderMarkdown(digestReply(message.text, { relay: message.aside === true }).lead), source: "model" } };
    const summary: NonNullable<RenderedMessage["summary"]> = model.text && !isRoutineAnswer(model.text)
      ? glance(say(model.text), "model")
      : model.pending ? glance(say(message.text), "digest", true) : briefOf(say(message.text));
    return { body: message.text, summary, ...(actionable ? { expanded: true } : {}) };
  }

  /**
   * The card for finished work the reply carries (its picture, the page it changed): a landed or stuck relay's
   * own line, else the reply's words as Flyd says them, its question left to the buttons under the card.
   */
  private resultCard(message: ConversationMessage, relay: GeorgeLine | undefined, staffWords: boolean, asks: boolean, asked?: string): RenderedMessage["card"] {
    if (relay?.kind === "landed" || relay?.kind === "blocker") {
      const line = inFlydsVoice(relay.line).replace(/[:;,]$/, "");
      if (relay.kind === "landed") return { kind: "landed", line, ...(relay.url ? { url: relay.url } : {}) };
      return { kind: "blocker", line };
    }
    const voiced = inFlydsVoice(message.text);
    const line = condense(staffWords ? plainSaid(voiced) : voiced, { maxChars: 240, keepAsk: false, dropAsk: asks }).trim();
    // The staff's line passes the same outgoing checks as any relay: a line that fails leaves no card.
    if (!line || (staffWords && this.heldRelay(line, asked))) return undefined;
    return { kind: "note", line };
  }

  /** A reply Flyd's model judged routine (nothing asked, nothing to act on), or one plainly routine. */
  private routine(message: ConversationMessage, handled?: Handled): boolean {
    if (isRoutine(message.text) || absorbed(message, handled)) return true;
    const model = message.answers ? undefined : this.summaries?.summarizer?.cached(message.text);
    return model !== undefined && isRoutineAnswer(model) && !isActionable(message.text);
  }

  next(snapshot: ConversationSnapshot): StreamUpdate {
    const changed: RenderedMessage[] = [];
    const order: string[] = [];
    const seen = new Set<string>();
    const newest = new Set(
      snapshot.messages.filter((message) => message.role === "assistant").slice(-SUMMARIZE_NEWEST).map((message) => message.id),
    );
    // The question a reply put to him, until he answers it.
    const open = openChoice(snapshot.messages, (message) => this.routine(message));
    // The questions Flyd answered for him: each reply shows them handled, not waiting on him.
    const handledOf = handledIn(snapshot.messages);
    // Answers Flyd gave for him that he took back since.
    const undone = new Set<string>();
    const takenBack = new Set<string>();
    for (const message of [...snapshot.messages].reverse()) {
      if (!message.replyTo) continue;
      const asked = `${message.replyTo}\n${message.replyQuote ?? ""}`;
      if (message.undoes) takenBack.add(asked);
      else if (message.answeredFor && takenBack.has(asked)) undone.add(message.id);
    }
    const judge = this.summaries?.artefacts;
    const kept = railReplies(snapshot.messages, judge);
    // The same line relayed again ("still waiting on you: may I delete…" asked twice) is shown once, where it was said last.
    const repeated = new Set<string>();
    const lines = new Set<string>();
    for (const message of [...snapshot.messages].reverse()) {
      if (message.role !== "assistant" || !message.aside) continue;
      // Two independent permissions/results may have identical prose.
      // Text-based staff dedupe must NEVER merge source-owned Objective cards.
      if (/^(?:cos:offer:|cos:outcome:|meeting-prep:|noticed:)/.test(message.id)) continue;
      const said = staffLine(message.text, handledOf(message));
      if (said.kind === "absorbed") continue;
      const key = `${said.kind} ${said.kind === "landed" ? said.url ?? "" : ""} ${said.line.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
      if (lines.has(key)) repeated.add(message.id);
      lines.add(key);
    }
    // Where he last said anything: a question before it is answered or moved past.
    const lastSaid = snapshot.messages.map((message) => message.role).lastIndexOf("user");
    // A long conversation is drawn from its newest exchanges; what came before waits above them.
    const drawn = this.firstDrawn(snapshot.messages);
    let previous: ConversationMessage | undefined = snapshot.messages[drawn.index - 1];
    for (const [index, message] of snapshot.messages.entries()) {
      if (index < drawn.index) continue;
      if (repeated.has(message.id)) continue;
      // Artefact or text is Flyd's call on every reply: the rule decides clear ones, its judge the rest.
      const call = message.role === "assistant" ? replyArtefact(message.text) : undefined;
      // Asked once: a re-render while the verdict is out must not ask again, or each answer re-renders and asks forever.
      if (call && !call.clear && judge && newest.has(message.id) && judge.cached(message.text) === undefined && !judge.pending(message.text)) this.judge(judge, message.text);
      const artifact = kept.get(message.id);
      // No summary is asked for a reply that may yet be an artefact.
      const fresh = newest.has(message.id) && !(call && judge?.pending(message.text));
      // An artefact that answers his note still gets Flyd's reading, which the column speaks in its place of firstmate's words.
      if (artifact && message.answers?.startsWith("note:")) this.readAnswer(message, snapshot, fresh);
      // His staff's chatter is Flyd's to keep; only what landed, his own decisions and real blockers reach him.
      // A reply to words he typed into the session himself answers him, and is never kept back.
      const toHim = previous?.role === "user" && !/^(?:note|ask):/.test(previous.id);
      const asked = toHim ? previous?.text : message.answers ? snapshot.messages.find((candidate) => candidate.id === message.answers)?.text : undefined;
      previous = message;
      const handled = handledOf(message);
      // An authenticated canonical CoS offer/outcome is a source record, not
      // staff chatter to be dropped by heuristic summarization or attention
      // filters. Its presentation must remain recoverable even when failed.
      const canonicalWork = /^(?:cos:offer:|cos:outcome:|meeting-prep:|noticed:)/.test(message.id);
      if (!toHim && !canonicalWork && absorbed(message, handled)) continue;
      // Landed, his call or stuck: a compact card, whether or not it answers something he typed.
      const relay = message.role === "assistant" && message.aside ? staffLine(message.text, handled) : undefined;
      // A relay card's line is the staff's, so it passes the outgoing checks too; a decision stays his whatever its words.
      if (!toHim && !canonicalWork && relay && relay.kind !== "absorbed" && relay.kind !== "decision" && this.heldRelay(relay.line, asked)) continue;
      // An answer to his own question is never muted as routine: firstmate's is told by Flyd, Flyd's own shows whole.
      // A long answer to his own question reads whole in the chat, even when Artefacts keeps a copy; one whose list
      // is over the chat's limit shows its summary, with the whole reply folded under it.
      const folded = message.artefact && oversizedListItems(message.artefact) && !oversizedListItems(message.text) ? message.artefact : undefined;
      const parts: (Pick<RenderedMessage, "summary" | "compare" | "routine" | "expanded"> & { body: string; whole?: true }) | null = canonicalWork ? { body: message.text } : message.form ? { body: message.text } : message.role !== "assistant" ? { body: plainNote(message.text).thread ? plainNote(message.text).words : message.text }
        : folded ? { body: wholeAnswer({ text: folded }), summary: { html: renderMarkdown(message.text), source: "flyd" } }
        : message.whole || ((artifact || message.artefact) && !message.aside && (toHim || message.answers?.startsWith("ask:"))) ? { body: wholeAnswer(message), whole: true }
        : artifact ? { body: authorSummary(message.text)?.rest ?? message.text, summary: { html: renderMarkdown(`**${artifact.title}**: ${artifact.steps.length} ${artifact.options ? "options" : "steps"}, kept in Artefacts.`), source: "flyd" } }
          : relay && relay.kind !== "absorbed" ? { body: message.text, summary: { html: renderMarkdown(georgeMarkdown(relay)), source: "flyd" } }
            : !message.answers ? (message.aside ? this.relaySummary(message, fresh, toHim, asked) : this.summarize(message, fresh))
              : message.answers.startsWith("note:") ? this.interpret(message, snapshot, fresh, asked)
                // Flyd's own answer is the answer: every line of it, however long.
                : { body: wholeAnswer(message), whole: true };
      if (!parts) continue;
      // A question the staff put to him mid-reply is answerable where it stands too, until he has spoken since.
      // Exact CoS card actions use the real waiting report, not inferred
      // question text or whatever work the model guessed was underway.
      const offer = /^cos:offer:(obj-[a-zA-Z0-9-]{1,80}):(.+)$/.exec(message.id);
      const origin = offer ? readObjective(offer[1]!) : null;
      const exact = origin?.status === "needs_george" && !origin.snooze &&
        origin.waitingOn?.reportId === offer?.[2] &&
        (origin.waitingOn?.briefRevision === undefined ||
          origin.waitingOn.briefRevision === (origin.briefRevision ?? 0));
      const typedOffer = decisionLoopEnabled() && exact && origin ? projectDecisionOffer(origin) : null;
      const canonicalChoice = exact && origin?.waitingOn ? {
        question: origin.waitingOn.question, options: decisionLoopEnabled()
          ? typedOffer?.options.map((option) => option.label) ?? []
          : origin.waitingOn.options ?? [],
        ...(typedOffer?.canRespond ? { decisionOffer: {
          offerKey: typedOffer.presentationId, objectiveRevision: typedOffer.objectiveRevision,
          actions: typedOffer.options.map((option) => ({ id: option.id, label: option.label })),
        } } : {}),
        ...(message.designReview?.objectiveId === origin.id &&
          process.env.FLYD_EXPERIENCE_REVIEW !== "0" ? { designReview: { objectiveId: origin.id } } : {}),
        replyTo: message.id, objectiveId: origin.id,
        expectedReportId: origin.waitingOn.reportId,
        ...(origin.waitingOn.briefRevision !== undefined ? {
          expectedBriefRevision: origin.waitingOn.briefRevision,
        } : {}),
      } : undefined;
      // An Objective offer is either authorized by its exact report + brief
      // revision or it has NO action. Never fall back to heuristic old
      // conversation choices for a stale, erased, or replaced canonical offer.
      const choice = offer ? canonicalChoice
        : canonicalChoice ?? (open?.message === message ? { ...open.choice, replyTo: choiceTarget(message) }
          : relay?.kind === "decision" && !open && index > lastSaid ? { question: inFlydsVoice(relay.line), options: relay.options, replyTo: choiceTarget(message) } : undefined);
      // The card under the reply asks its question; Flyd's briefing does not say it again.
      if (choice && parts.summary?.source === "brief") parts.summary = briefOf(stripCommitIds(withoutClosingAsk(message.text)), false);
      if (parts.summary?.source === "brief" && parts.summary.html === renderMarkdown(parts.body)) delete parts.summary;
      const routine = parts.routine === true;
      // Relayed updates are only worth his attention when they carry an outcome, decision or ask.
      if (message.aside && routine && !canonicalWork) continue;
      order.push(message.id);
      seen.add(message.id);
      // Only Flyd's own copies are shown; a relayed update's transcript ids are not.
      const shots = (message.shots ?? []).filter((shot) => shot.startsWith("/")).map(railImageSrc);
      const staffWords = message.aside === true || message.answers?.startsWith("note:") === true;
      // A card only for finished work the reply carries; a question it asks keeps its buttons, card or message.
      const intent = cardIntentOf({ role: message.role, shots, landed: relay?.kind === "landed", ...(message.page ? { page: message.page } : {}), ...(message.form ? { form: message.form } : {}) });
      const card: RenderedMessage["card"] = intent === "result" && !routine && !parts.whole ? this.resultCard(message, relay, staffWords, choice !== undefined, asked) : undefined;
      // The card, or for his staff's words a plain line, is his glance: the reply as written waits behind it, never shown twice.
      if ((card || (staffWords && message.role === "assistant" && !message.form)) && !parts.summary) parts.summary = briefOf(staffWords ? plainSaid(message.text) : message.text);
      // What he has to act on stays open under the card, never folded behind "as written".
      // The staff's own words are never opened by default: Flyd's line leads, the original one tap away.
      const expanded = !staffWords && (parts.expanded === true || (card !== undefined && !artifact && isActionable(message.text)));
      const key = JSON.stringify([message.text, message.images ?? [], message.files ?? [], shots, message.page, parts.summary, parts.compare, artifact, routine, expanded, card, message.waiting, message.waitingFailed, message.settled, message.doing, message.status, message.answers, message.aside, message.replyTo, message.receipt, choice, message.answeredFor, message.form, undone.has(message.id)]);
      if (this.sent.get(message.id) === key) continue;
      this.sent.set(message.id, key);
      changed.push({
        id: message.id,
        role: message.role,
        ...(message.role === "assistant" && /^(?:cos:offer:|cos:outcome:|meeting-prep:)/.test(message.id)
          ? { renderRevision: renderRevision(message) } : {}),
        // His first read is Flyd's briefing; firstmate's own words, links and all, wait behind "more".
        html: message.form ? answerHtml(message.form) : message.role === "user" ? renderCaptainMarkdown(parts.body) : parts.summary || parts.whole ? renderMarkdown(parts.body) : renderBriefing(parts.body, {}, handled),
        ...(message.images?.length ? { images: message.images } : {}),
        ...(message.files?.length ? { files: message.files } : {}),
        ...(shots.length ? { shots } : {}),
        ...(message.page ? { page: message.page } : {}),
        ...(parts.summary ? { summary: parts.summary } : {}),
        ...(folded ? { folded: true as const } : {}),
        ...(parts.compare ? { compare: parts.compare } : {}),
        ...(routine ? { routine: true } : {}),
        ...(expanded ? { expanded: true } : {}),
        ...(artifact ? { artifact } : {}),
        ...(card ? { card } : {}),
        ...(message.timestamp ? { timestamp: message.timestamp } : {}),
        ...(message.role === "assistant" && message.status ? { status: message.status } : {}),
        ...(message.waiting ? { waiting: message.waiting } : {}),
        ...(message.waiting && message.waitingFailed ? { waitingFailed: true } : {}),
        ...(message.waiting && message.settled ? { settled: true, ...(message.doing ? { doing: message.doing } : {}) } : {}),
        ...(message.answers ? { answers: message.answers } : {}),
        ...(message.aside ? { aside: true } : {}),
        ...(message.noticed ? { noticed: message.noticed } : {}),
        ...(message.replyTo ? { replyTo: message.replyTo, ...(message.replyQuote ? { replyQuote: message.replyQuote } : {}) } : {}),
        ...(message.receipt ? { receipt: message.receipt } : {}),
        ...(choice ? { choice } : {}),
        ...(message.answeredFor !== undefined ? { answeredFor: message.answeredFor, ...(undone.has(message.id) ? { undone: true } : {}) } : {}),
      });
    }
    // A reply Flyd is still working on holds its place under its question (the id its answer will take), carrying its
    // live status line and the reply as far as it is written; the answer replaces it in place.
    const drafts = snapshot.replyDraft ?? {};
    for (const questionId of new Set([...Object.keys(snapshot.replyStatus ?? {}), ...Object.keys(drafts)])) {
      const status = snapshot.replyStatus?.[questionId];
      const draft = drafts[questionId] ?? "";
      const at = order.indexOf(questionId);
      if (at < 0) continue;
      const id = questionId.replace(/^ask:/, "answer:");
      if (id === questionId || order.includes(id)) continue;
      order.splice(at + 1, 0, id);
      seen.add(id);
      const key = JSON.stringify(["working", status ?? null, draft]);
      if (this.sent.get(id) === key) continue;
      this.sent.set(id, key);
      changed.push({ id, role: "assistant", html: draft ? renderMarkdown(draft) : "", answers: questionId, ...(status ? { status } : {}) });
    }
    for (const id of [...this.sent.keys()]) if (!seen.has(id)) this.sent.delete(id);
    const artefact = this.show?.artefact?.();
    // Without a reading of the fleet, nothing on the screen may claim that all is quiet (show.ts).
    const known = !artefact || Boolean(artefact.fleet && !artefact.fleet.unavailable);
    const show = showOf(snapshot, {
        ...(this.show?.assistant ? { assistant: this.show.assistant } : {}),
        projects: this.show?.projects?.() ?? [],
        ...(artefact ? { artefact } : {}),
        reading: (message) => this.reading(message),
        muted: (message) => this.routine(message, handledOf(message)),
      });
    // Flyd's judgment on what is his: an item it is sure he would not want leaves the screen.
    const importance = this.summaries?.importance;
    if (importance) {
      const his = snapshot.messages.filter((message) => message.role === "user").slice(-6).map((message) => message.text);
      for (const item of show.items) {
        if (item.kind === "clear" || importance.asked(item) || importance.pending(item)) continue;
        // Redraw only when the answer takes something off his screen; a yes or an unsure changes nothing.
        void importance.request(item, his).then((changed) => { if (changed) this.summaries?.onSummary?.(); });
      }
      const kept = show.items.filter((item) => protectedFromImportance(item) || importance.matters(item) !== false);
      let trimmed = kept.length !== show.items.length;
      if (trimmed) {
        show.items = kept.length || !known ? kept : [{ id: "clear", kind: "clear", headline: "Nothing needs you right now.", why: "I'll flag it when something does" }];
      }
      // A call Flyd is sure is not his leaves the sheet too, and "N need you" counts only what the sheet can open.
      if (show.calls) {
        const calls = show.calls.filter((call) => protectedFromImportance(call) || importance.matters(call) !== false);
        if (calls.length !== show.calls.length) {
          trimmed = true;
          show.counts = { ...show.counts, call: calls.length };
          if (calls.length) show.calls = calls;
          else delete show.calls;
        }
      }
      // The opening line and the tally speak for what is left on the screen, not what the judge took off it.
      if (trimmed) {
        show.title = titleOf(show.items, false, known);
        show.summary = situationOf(show.counts, known);
      }
    }
    const semanticJudge = this.summaries?.semantic;
    if (semanticJudge) {
      for (const item of show.items) if (!item.task && item.kind !== "call" && !item.decision && !semanticJudge.cached(item) && !semanticJudge.pending(item)) this.judgeSemantic(semanticJudge, item);
      show.semantic = semanticObjectsFromShow(show.items, (item) => semanticJudge.cached(item)?.kind);
    }
    const live = this.show?.live ?? (() => "up");
    // Semantic evidence carries whether a local/live link has already closed,
    // so the native manifestation never resurrects a dead decision link.
    if (show.calls) show.calls = show.calls.map((call) => (call.links ? { ...call, links: closedLinks(call.links, live) } : call));
    const visibleSemantic = show.semantic ?? semanticObjectsFromShow(show.items);
    const left = this.show?.leftColumn?.(snapshot);
    // A finished design lab is work waiting for his look, beside the fleet's own.
    show.activities = [...activityObjectsFromShow(show), ...(left?.reviews ?? [])];
    show.decisions = decisionObjectsFromShow(show);
    show.artifacts = artifactObjectsFromShow(show);
    show.monitors = left?.monitors ?? [];
    const semantic = composeSemanticSnapshot({
      visible: visibleSemantic,
      activities: show.activities,
      decisions: show.decisions,
      artifacts: show.artifacts,
      monitors: show.monitors,
    });
    show.events = semanticEvents(this.semantic, semantic);
    // Semantics own state/navigation. Communication plans travel with answer
    // forms and are rendered from their intent, never from the object's kind.
    const screens = semantic;
    show.semantic = screens;
    const focus = semanticFocus(screens);
    show.focus = focus;
    // One list of what needs him: the headline count, the corner count and the
    // sheet that opens it all read this, so they can never disagree.
    show.needs = screens.filter((object) => needsGeorge(object));
    this.semantic = semantic;
    const found = currentPage(snapshot.messages);
    // A page on this machine that stopped answering is not where the work is: the header never offers a dead link.
    const page = found?.local && live(found.url) === "down" ? undefined : found;
    const board = this.show?.jobs?.(snapshot, show);
    const todos = board ? this.show?.todos?.(board.jobs) : undefined;
    return {
      order,
      ...(drawn.earlier ? { earlier: drawn.earlier } : {}),
      messages: changed,
      working: snapshot.working,
      ...(snapshot.project ? { project: snapshot.project } : {}),
      ...(snapshot.working && snapshot.activity ? { activity: snapshot.activity } : {}),
      ...(snapshot.confirm ? { confirm: snapshot.confirm } : {}),
      ...(snapshot.lastActivity ? { lastActivity: snapshot.lastActivity } : {}),
      ...(snapshot.context ? { context: snapshot.context } : {}),
      // The calls sheet says a closed review page in words too.
      show,
      boxes: withClosedLinks(boxesOf(show, this.show?.readings?.() ?? {}), live),
      ...(this.show?.rail ? { rail: this.show.rail(snapshot) } : {}),
      ...(left ? { leftColumn: { ...left, semantic: show.activities } } : {}),
      ...(page ? { page } : {}),
      ...(board ? { jobs: board.jobs, jobsFleetKnown: board.fleetKnown } : {}),
      ...(todos ? { todos } : {}),
    };
  }
}

function isLoopbackHost(hostHeader: string | undefined, port: number): boolean {
  // Rejects DNS-rebinding: a page on another origin that resolves to
  // 127.0.0.1 still sends its own Host header.
  if (!hostHeader) return false;
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(hostHeader.toLowerCase());
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sameToken(given: string | string[] | undefined, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The card a note is about, so one card's notes go in order without holding up another's. */
function cardOf(payload: SendPayload): string {
  const about = payload.about && typeof payload.about === "object" ? payload.about as { task?: unknown; title?: unknown } : undefined;
  return JSON.stringify([payload.decisionTask ?? payload.decision ?? payload.decisionFollowUp ?? payload.domainRun ?? about?.task ?? about?.title ?? payload.replyTo ?? ""]);
}

/** What a message to Flyd may carry, from the composer, a card's chat box or a reply. */
type SendPayload = { session?: unknown; text?: unknown; images?: unknown; files?: unknown; decision?: unknown; decisionFollowUp?: unknown; decisionTask?: unknown; domainRun?: unknown; expectedReportId?: unknown; expectedBriefRevision?: unknown; decisionAction?: unknown; clientId?: unknown; jobTitle?: unknown; replyTo?: unknown; questionText?: unknown; comment?: unknown; about?: unknown; passage?: unknown; scope?: unknown };

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function sseEvent(res: ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export class ConversationViewServer {
  private server: Server | null = null;
  private port = 0;
  /** Each followed session's recent conversation, kept current by its stream; others are read fresh. */
  private readonly predictionContexts = new Map<string, ConversationMessage[]>();
  /**
   * Proof a send came from this server's own page: other origins can POST to
   * loopback, but cannot read the page that carries this token.
   */
  private readonly token = randomBytes(24).toString("hex");
  /** What Flyd and the Chief of Staff have said to each other, read back from their records for the chat screen's tab. */
  private cosTalk?: { home: string; reader: CosTalkReader };
  private readonly cosTeams = new CosTeamsReader({});
  /** Review boards and finished deliverables the fleet left in firstmate's data tree. */
  private readonly workshop = new Workshop(() => join(firstmateHome(), "data"));
  private canvasCache?: WorkCanvasProjection;
  private stopCanvasRefresh?: () => void;
  /** What Core's staff watch found stuck (command/fleet-monitor.ts); nothing under tests unless one sets it. */
  staffView: () => StaffView | null = process.env.VITEST ? () => null : () => readStaffView();
  /** The Machines tab's models, Claude spend and usage left; nothing under tests unless one sets it. */
  machineSetup: () => Promise<MachineSetup | null> = process.env.VITEST ? async () => null : ((reader) => () => reader.read())(new MachineSetupReader());
  private readonly chased = new Set<string>();
  /** Notices that would have been macOS notifications: the island rings for those that need him, the column keeps the rest. */
  readonly notices = new NoticeBoard();
  /** Island items already rung (see IslandRung). */
  private readonly islandRung = new IslandRung();
  /** Sessions known to the open view, so a job can group a conversation on the first paint. */
  private listedSessions: Array<{ id: string; title: string; project?: string; updatedAt: string }> = [];
  /** Open streams redraw once a stored digest lands. Render itself never asks a model. */
  private readonly jobWake = new Set<() => void>();
  /** Each open stream's way to bring the exchanges above what it has drawn, by the id its page was told. */
  private readonly earlierOf = new Map<string, () => void>();
  /** Open streams per conversation, redrawn when it is cleared. */
  private readonly refreshOf = new Map<string, Set<() => void>>();
  /** The jobs the column last drew: a tick on a Flyd ask is checked against these. */
  private boardJobs: Job[] = [];
  private boardJobsAt = 0;
  private islandNeeds: { at: number; jobs: Job[] } | undefined;
  /** His notes from cards: accepted at once, routed in order behind. */
  private readonly cardNotes = new CardNotes();
  /** Opens a card's Liesel board, starting Liesel first when it is down. Tests replace it. */
  lieselBoards = new LieselLauncher();
  private workspace?: WorkspaceRoutes;
  /** "For this chat": one Evidence Engine lookup for the chat's terms; nothing under tests unless one sets it. */
  inspirations: (terms: string[]) => Promise<Inspiration[]> = process.env.VITEST ? async () => [] : (terms) => findInspirations(terms);
  /** His light or dark choice, kept beside the view's other records so a port change never drops it; none under tests unless one sets it. */
  themeFile: string | undefined = process.env.VITEST ? undefined : join(FLYD_DIR, "view", "theme.json");
  /** The scout's folder, where Settings reads and changes his feeds; none under tests unless one sets it. */
  feedsDir: string | undefined = process.env.VITEST ? undefined : (process.env.FLYD_SCOUT_DIR?.trim() || join(FLYD_DIR, "scout"));

  constructor(
    private readonly source: ConversationSource,
    private readonly summaries?: { summarizer?: ReplySummarizer; interpreter?: AnswerInterpreter; artefacts?: ArtefactJudge; semantic?: SemanticJudge; importance?: ImportanceJudge; always?: boolean },
    private readonly plan?: PlanUsageReader,
    private readonly show?: Pick<ShowOptions, "projects">,
    private readonly feed: ArtefactFeed = new ArtefactFeed(),
    private readonly weather?: WeatherReader,
    private readonly predictions = new ComposerPredictions(),
    private readonly drafts = new ComposerDrafts(),
    private readonly previews = new PreviewProbe(),
    /** Flyd's memory stores, read for the column; without it the column shows no memory. */
    private readonly memory?: MemoryReader,
    private readonly routines = new RoutineArtefacts(),
    /** Flyd's own activity records, read for the left column; without it the column is not offered. */
    private readonly activity?: ActivityReader,
    /** WhatsApp pairing for the People page, where the code is drawn. Never shown on the main screen. */
    private readonly whatsapp?: WhatsAppPairing,
    /** The Machines tab's list and readings; without it the tab is empty. */
    private readonly machines?: MachinesBoard,
    /** The Week tab's eight days, hour by hour; without it the tab says it has nothing to show. */
    private readonly week?: WeekReader,
    /** Where each general chat was last cleared from the window; its history is never deleted. */
    private readonly cleared = new ClearedChats(),
  ) {}


  /** Uses the existing single-flight ArtefactFeed; never polls a second fleet monitor. */
  private canvasProjection(): WorkCanvasProjection {
    // Hash images once per actual fleet refresh, not again for every image request.
    if (this.canvasCache) return this.canvasCache;
    return (this.canvasCache = projectFirstmateWork(this.feed.current(), (task, file) => this.feed.shotPath(task, file), firstmateHome()));
  }

  /** Static, read-only Rounds frontend and authenticated First Mate screenshot projection. */
  private async workAction(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!workCanvasEnabled()) { sendJson(res, 404, { error: "not found" }); return; }
    if (req.method !== "GET") { sendJson(res, 405, { error: "read-only work canvas" }); return; }

    const compiledDir = dirname(fileURLToPath(import.meta.url));
    const built = join(compiledDir, "..", "work-canvas");
    const devBuilt = join(compiledDir, "..", "..", "dist", "work-canvas");
    const root = existsSync(join(built, "index.html")) ? built : devBuilt;
    if (url.pathname === "/work" || url.pathname === "/work/") {
      const template = await readFile(join(root, "index.html"), "utf8").catch(() => "");
      if (!template.includes("__FLYD_WORK_TOKEN__")) {
        sendJson(res, 503, { error: "Work canvas assets are not built. Run npm run build in cli." });
        return;
      }
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      res.end(template.replace("__FLYD_WORK_TOKEN__", this.token));
      return;
    }
    if (url.pathname.startsWith("/work/assets/")) {
      const name = url.pathname.slice("/work/assets/".length);
      if (!/^[a-zA-Z0-9_.-]+$/.test(name)) { sendJson(res, 404, { error: "not found" }); return; }
      const type = name.endsWith(".js") ? "text/javascript; charset=utf-8" : name.endsWith(".css") ? "text/css; charset=utf-8" : "";
      if (!type) { sendJson(res, 404, { error: "not found" }); return; }
      const bytes = await readFile(join(root, "assets", name)).catch(() => null);
      if (!bytes) { sendJson(res, 404, { error: "not found" }); return; }
      res.writeHead(200, { "content-type": type, "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" });
      res.end(bytes);
      return;
    }

    if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
      sendJson(res, 403, { error: "missing or wrong token" });
      return;
    }
    if (url.pathname === "/api/work/stamp") {
      const generated = this.feed.current().fleet?.generated;
      sendJson(res, 200, { posted: generated ? Date.parse(generated) || 0 : 0, comments: 0 });
      return;
    }
    if (url.pathname === "/api/work/index") {
      sendJson(res, 200, this.canvasProjection().index);
      return;
    }
    if (url.pathname.startsWith("/api/work/edits/")) {
      // First Mate source attribution is not a Claude transcript; do not invent hunks.
      sendJson(res, 200, []);
      return;
    }
    if (url.pathname.startsWith("/api/work/media/")) {
      const hash = url.pathname.slice("/api/work/media/".length);
      if (!/^[a-f0-9]{64}$/.test(hash)) { sendJson(res, 404, { error: "not found" }); return; }
      const media = this.canvasProjection().media.get(hash);
      const bytes = media ? readWorkMedia(media, firstmateHome()) : null;
      if (!media || !bytes) { sendJson(res, 404, { error: "not found" }); return; }
      res.writeHead(200, { "content-type": media.mime, "cache-control": "private, max-age=120",
        "content-security-policy": "default-src 'none'; sandbox", "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer" });
      res.end(bytes);
      return;
    }
    sendJson(res, 404, { error: "not found" });
  }

  async listen(port = DEFAULT_VIEW_PORT): Promise<number> {
    this.stopCanvasRefresh ??= this.feed.onRefresh(() => { this.canvasCache = undefined; });
    this.feed.start();
    this.weather?.start();
    const server = createServer((req, res) => {
      void this.handle(req, res).catch((error: unknown) => {
        if (!res.headersSent) sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
        else res.end();
      });
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, VIEW_HOST, () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.port = (server.address() as AddressInfo).port;
    return this.port;
  }

  async close(): Promise<void> {
    this.stopCanvasRefresh?.();
    this.stopCanvasRefresh = undefined;
    this.canvasCache = undefined;
    this.predictions.close();
    this.previews.close();
    this.predictionContexts.clear();
    this.feed.stop();
    this.weather?.stop();
    const server = this.server;
    this.server = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!isLoopbackHost(req.headers.host, this.port)) {
      sendJson(res, 403, { error: "forbidden host" });
      return;
    }
    const url = new URL(req.url ?? "/", `http://${VIEW_HOST}:${this.port}`);
    if (WorkspaceRoutes.owns(url.pathname)) {
      // George's own board: only where he can also send, and only when the Workspace is turned on.
      if (!workspaceEnabled() || !this.source.canSend) { sendJson(res, 404, { error: "not found" }); return; }
      this.workspace ??= new WorkspaceRoutes(new WorkspaceStore(), (request) => this.viewPost(request));
      await this.workspace.handle(req, res, url);
      return;
    }
    if (url.pathname.startsWith("/vendor/pele/")) {
      if (req.method !== "GET") { sendJson(res, 405, { error: "method not allowed" }); return; }
      const asset = url.pathname.slice("/vendor/pele/".length);
      if (!/^(?:[a-zA-Z0-9._-]+\/)*[a-zA-Z0-9._-]+\.js$/.test(asset) || asset.split("/").includes("..")) { sendJson(res, 404, { error: "not found" }); return; }
      const path = resolve(PELE_ESM_ROOT, asset);
      if (!path.startsWith(`${PELE_ESM_ROOT}${sep}`)) { sendJson(res, 404, { error: "not found" }); return; }
      const source = await readFile(path).catch(() => null);
      if (!source) { sendJson(res, 404, { error: "not found" }); return; }
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      });
      res.end(source);
      return;
    }
    if (url.pathname === "/work" || url.pathname === "/work/" || url.pathname.startsWith("/work/assets/") || url.pathname.startsWith("/api/work/")) {
      await this.workAction(req, res, url); return;
    }
    if (url.pathname === "/api/preparation") {
      await this.preparationAction(req, res, url); return;
    }
    if (req.method === "GET" && url.pathname === "/preparation") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'", "referrer-policy": "no-referrer" });
      res.end(renderPreparationPage(this.token)); return;
    }
    if (url.pathname === "/api/routines") {
      await this.routineAction(req, res);
      return;
    }
    if (url.pathname === "/api/feeds") {
      await this.feedsAction(req, res);
      return;
    }
    if (url.pathname === "/api/mac-mail") {
      await this.macMailAction(req, res);
      return;
    }
    if (url.pathname === "/api/noticed") {
      await this.noticedAction(req, res);
      return;
    }
    if (req.method === "GET" && (url.pathname === "/settings" || url.pathname === "/noticed")) {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
        "referrer-policy": "no-referrer",
      });
      const page = { token: this.token, theme: readViewTheme(this.themeFile) };
      res.end(url.pathname === "/noticed" ? renderNoticedPage(page) : renderSettingsPage(page));
      return;
    }
    if (url.pathname === "/api/machines") {
      if (req.method === "GET" && !sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      await this.machineAction(req, res);
      return;
    }
    // Local operational diagnosis only. No transcripts, evidence bodies,
    // full reports or user-profile content in this response.
    if (req.method === "GET" && url.pathname === "/api/decision-loop-audit") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      const work = authorizedNow(listDomainRuns(), listObjectives());
      sendJson(res, 200, measureDecisionLoop(work.objectives));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/cos-talk") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      const home = firstmateHome();
      if (this.cosTalk?.home !== home) this.cosTalk = { home, reader: new CosTalkReader({ home }) };
      sendJson(res, 200, { entries: this.cosTalk.reader.entries() });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/switchboard") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      const work = authorizedNow(listDomainRuns(), listObjectives());
      const board = switchboard(work.objectives, withRunModels(work.runs), Date.now(), listJobs());
      this.boardFiles = new Set(board.requests.flatMap((request) => request.node.resultPath ? [request.node.resultPath] : []));
      sendJson(res, 200, board);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/cos-teams") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      sendJson(res, 200, { teams: this.cosTeams.teams() });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/weather") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      sendJson(res, 200, { weather: this.weather?.current() ?? null });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/fresh-news") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      const scout = await import("../council/scout.js");
      sendJson(res, 200, { items: scout.freshStories() });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/inspirations") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      const terms = inspirationTerms(url.searchParams.get("q"));
      const items = await this.inspirations(terms).catch(() => null);
      sendJson(res, items ? 200 : 502, items ? { terms, items } : { error: "Flyd couldn't look that up." });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/week") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      sendJson(res, 200, { week: (await this.week?.current().catch(() => null)) ?? null });
      return;
    }
    if (req.method === "GET" && url.pathname === "/routines") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
        "referrer-policy": "no-referrer",
      });
      res.end(renderRoutinesPage(this.token));
      return;
    }
    if (url.pathname === "/api/people") {
      // George's people: only this window, with its token; a change also only from this origin.
      const origin = req.headers.origin;
      if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) { sendJson(res, 403, { error: "forbidden" }); return; }
      const people = await import("../people/people.js");
      const librarian = await import("../council/librarian.js");
      if (req.method === "GET") {
        try {
          const asked = url.searchParams.get("documents");
          if (asked !== null) {
            const person = librarian.peopleView().people.find((one) => one.id === asked);
            if (!person) { sendJson(res, 404, { error: "not on record" }); return; }
            sendJson(res, 200, await librarian.personDocuments(person, url.searchParams.has("fresh")));
            return;
          }
          // The Librarian keeps the letters read; the answer is drawn from it, never from a fresh scan.
          const stored = librarian.peopleLettersStored();
          const reading = librarian.refreshPeopleSources().catch(() => undefined);
          if (!stored) await Promise.race([reading, new Promise((resolve) => setTimeout(resolve, 3000).unref())]);
          sendJson(res, 200, librarian.peopleView());
        }
        catch (error) { sendJson(res, 500, { error: error instanceof people.PeopleRegistryError ? error.message : "People could not be read" }); }
        return;
      }
      if (req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
      let change: Record<string, unknown>;
      try { change = JSON.parse(await readBody(req, 4 * 1024)) as Record<string, unknown>; } catch { sendJson(res, 400, { error: "invalid request" }); return; }
      if (!change || typeof change !== "object" || Array.isArray(change)) { sendJson(res, 400, { error: "invalid request" }); return; }
      const action = String(change.action ?? "");
      if (!["alias", "unalias", "hide", "unhide", "confirm"].includes(action) || typeof change.id !== "string" || !/^[A-Za-z0-9-]{3,64}$/.test(change.id)) { sendJson(res, 400, { error: "invalid correction" }); return; }
      const outcome = people.correctPerson({ action, id: change.id, value: typeof change.value === "string" ? change.value : "" } as import("../people/people.js").PeopleCorrection);
      if (!outcome.ok) { sendJson(res, 409, { error: outcome.error }); return; }
      librarian.forgetPeopleSummary();
      sendJson(res, 200, librarian.peopleView());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/whatsapp") {
      const origin = req.headers.origin;
      if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) { sendJson(res, 403, { error: "forbidden" }); return; }
      try {
        const body = JSON.parse(await readBody(req, 32 * 1024)) as { name: string; input: Record<string, unknown> };
        const wa = await import("../connectors/whatsapp-tools.js");
        if (!wa.whatsappTools.some(t => t.name === body.name) || !body.input || typeof body.input !== "object") { sendJson(res, 400, { error: "invalid action" }); return; }
        sendJson(res, 200, { result: await wa.runWhatsAppTool(body.name, body.input) });
      } catch { sendJson(res, 400, { error: "WhatsApp action unavailable. Check pairing and Core connection; do not retry an uncertain send." }); }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/whatsapp-pair") {
      const origin = req.headers.origin;
      if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) { sendJson(res, 403, { error: "forbidden" }); return; }
      if (!this.whatsapp) { sendJson(res, 200, { result: { paired: false } }); return; }
      const action = await readBody(req, 1024).then(body => (JSON.parse(body || "{}") as { action?: unknown }).action).catch(() => undefined);
      // "stop": George set the offer aside, so the socket and its code go too.
      if (action === "stop") { this.whatsapp.stop(); sendJson(res, 200, { result: { paired: this.whatsapp.state().paired } }); return; }
      this.whatsapp.start();
      const { paired, error } = this.whatsapp.state();
      sendJson(res, 200, { result: { paired, ...(error ? { error } : {}) } });
      return;
    }
    if (url.pathname === "/api/whatsapp-qr") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) { sendJson(res, 403, { error: "missing or wrong token" }); return; }
      const { qrSvg, PAIRING_PLACEHOLDER_SVG } = await import("../connectors/whatsapp-pairing.js");
      const code = this.whatsapp?.state().code;
      res.writeHead(200, { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'", "x-content-type-options": "nosniff" });
      res.end(code ? qrSvg(code) : PAIRING_PLACEHOLDER_SVG);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/notice") {
      await this.notice(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/cos-render") {
      await this.acknowledgeObjectiveRender(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/send") {
      await this.send(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/clear") {
      await this.clear(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/theme") {
      await this.saveTheme(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/earlier") {
      await this.earlier(req, res);
      return;
    }
    if (req.method === "POST" && (url.pathname === "/api/predict" || url.pathname === "/api/prediction-feedback")) {
      await this.predict(req, res, url.pathname === "/api/prediction-feedback");
      return;
    }
    if (url.pathname === "/api/draft" || url.pathname === "/api/draft/attachment") {
      await this.draft(req, res, url);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/taste") {
      await this.editTaste(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/outcome-review") {
      await this.outcomeReview(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/scout-feedback") {
      await this.scoutFeedback(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/news-told") {
      await this.newsTold(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/story-save") {
      await this.storySave(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/article-chat") {
      await this.articleChat(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/article-confirm") {
      await this.articleConfirm(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/jobs") {
      await this.jobAction(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/todos") {
      await this.todoAction(req, res);
      return;
    }
    if (url.pathname === "/api/design-feedback") {
      if (process.env.FLYD_EXPERIENCE_REVIEW === "0" || !this.source.canSend) {
        sendJson(res, 404, { error: "not found" }); return;
      }
      if (req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
      const origin = req.headers.origin;
      if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) ||
          !sameToken(req.headers["x-flyd-view-token"], this.token)) {
        sendJson(res, 403, { error: "forbidden" }); return;
      }
      if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
        sendJson(res, 415, { error: "expected application/json" }); return;
      }
      try {
        const payload = JSON.parse(await readBody(req, 20 * 1024)) as import("./native-design-feedback.js").NativeDesignFeedbackInput;
        // Session and project scope always come from Flyd's current source,
        // never from the action body. A cross-window replay is not authority.
        if (!payload || typeof payload.session !== "string") {
          sendJson(res, 400, { error: "invalid design feedback" }); return;
        }
        const visible = await this.source.read(payload.session);
        const originalOffer = Array.isArray(visible?.messages) &&
          visible.messages.some(m => m.id === "cos:offer:" + payload.objectiveId + ":" + payload.reportId);
        const saved = typeof payload.objectiveId === "string" ? readObjective(payload.objectiveId)?.nativeDesignFeedback : undefined;
        // A network reply may be lost AFTER acceptance and the old offer was
        // withdrawn. Allow only the original exact receipt to be replayed.
        // The helper still checks current source/project/erasure on every read.
        const exactReplay = saved?.session === payload.session &&
          saved?.submissionId === payload.submissionId &&
          saved?.reportId === payload.reportId;
        if (!originalOffer && !exactReplay) {
          sendJson(res, 409, { error: "That design choice is no longer in this conversation" }); return;
        }
        const { submitNativeDesignFeedback } = await import("./native-design-feedback.js");
        const outcome = await submitNativeDesignFeedback(payload, visible.project);
        const status = outcome.status === "completed" || outcome.status === "failed" || outcome.status === "needs_project" ? 200 :
          outcome.status === "accepted" ? 202 : outcome.status === "invalid" ? 400 : 409;
        sendJson(res, status, outcome);
      } catch {
        sendJson(res, 409, { error: "Visual review unavailable; your notes were not accepted" });
      }
      return;
    }
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "method not allowed" });
      return;
    }
    if (url.pathname.startsWith("/open-board/")) {
      if (process.env.FLYD_LEGACY_LIESEL !== "1") { sendJson(res, 404, { error: "not found" }); return; }
      // The "Open board" button's page: a calm loader while Flyd makes sure Liesel serves the board.
      let key = "";
      try { key = decodeURIComponent(url.pathname.slice("/open-board/".length)); } catch { /* not a key */ }
      if (!isBoardKey(key)) { sendJson(res, 404, { error: "not found" }); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'", "referrer-policy": "no-referrer" });
      res.end(renderOpenBoardPage(key, this.token, readViewTheme(this.themeFile)));
      return;
    }
    if (url.pathname === "/api/open-board") {
      if (process.env.FLYD_LEGACY_LIESEL !== "1") { sendJson(res, 404, { error: "not found" }); return; }
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      const key = url.searchParams.get("board") ?? "";
      const outcome = await this.lieselBoards.open(key);
      // Opening a lab's board through Flyd is what makes Core listen to an old one again, on its next tick.
      if (outcome.state === "ready") {
        try { (await import("../command/design-mate.js")).noteBoardOpened(key); } catch { /* The board still opens. */ }
      }
      sendJson(res, 200, outcome.state === "ready" ? { ...outcome, ...boardUrls(key) } : outcome);
      return;
    }
    if (url.pathname === "/api/design-review") {
      // Read-only, opt-in metadata about actual versioned designs. The
      // authenticated source determines project scope; the caller cannot
      // nominate a project, manifest or path.
      if (process.env.FLYD_EXPERIENCE_REVIEW === "0") {
        sendJson(res, 404, { error: "not found" }); return;
      }
      if (req.method !== "GET") {
        sendJson(res, 405, { error: "method not allowed" }); return;
      }
      if (!sameToken(req.headers["x-flyd-view-token"], this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      const sessionId = url.searchParams.get("session") ?? "";
      const objectiveId = url.searchParams.get("objectiveId") ?? "";
      if (!/^(?:conversation|window:[A-Za-z0-9-]{8,64})$/.test(sessionId) ||
          !/^obj-[A-Za-z0-9-]{1,80}$/.test(objectiveId)) {
        sendJson(res, 400, { error: "invalid design review request" }); return;
      }
      let activeProject: string | undefined;
      try {
        const visible = await this.source.read(sessionId);
        activeProject = visible.project;
      } catch {
        sendJson(res, 404, { error: "design review unavailable" }); return;
      }
      const { projectOwnedDesignReview } = await import("./design-review.js");
      const review = projectOwnedDesignReview({ sessionId, objectiveId, activeProject });
      if (!review) { sendJson(res, 404, { error: "design review unavailable" }); return; }
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'");
      sendJson(res, 200, review);
      return;
    }
    if (url.pathname === "/api/design-artifact") {
      // Local authenticated reading, not a proxy for arbitrary filesystem
      // paths or a second artifact store. HTML is always downloaded rather
      // than executed under the privileged view origin.
      if (!sameToken(req.headers["x-flyd-view-token"], this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" }); return;
      }
      const sessionId = url.searchParams.get("session") ?? "";
      const runId = url.searchParams.get("runId") ?? "";
      const artifactId = url.searchParams.get("artifactId") ?? "";
      if (!/^(?:conversation|window:[A-Za-z0-9-]{8,64})$/.test(sessionId) ||
          !/^[A-Za-z0-9._-]{1,160}$/.test(runId) ||
          !/^[A-Za-z0-9._:-]{1,240}$/.test(artifactId)) {
        sendJson(res, 400, { error: "invalid artifact request" }); return;
      }
      let activeProject: string | undefined;
      try {
        const visible = await this.source.read(sessionId);
        activeProject = visible.project;
      } catch {
        sendJson(res, 404, { error: "artifact unavailable" }); return;
      }
      const { readOwnedDesignArtifact } = await import("../command/design-artifact-access.js");
      const item = readOwnedDesignArtifact({ runId, artifactId, sessionId, activeProject });
      if (!item) { sendJson(res, 404, { error: "artifact unavailable" }); return; }
      const screenshot = item.entry.kind === "screenshot";
      // The manifest authenticates bytes; the MIME must still match them.
      // A mislabeled script/text blob must never be served as image/png.
      if (screenshot && (item.bytes.length < 8 ||
          !item.bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])))) {
        sendJson(res, 404, { error: "artifact unavailable" }); return;
      }
      res.writeHead(200, {
        "content-type": screenshot ? "image/png" : "application/octet-stream",
        "content-disposition": screenshot ? "inline; filename=design-shot.png" : "attachment; filename=design-artifact.html",
        "cache-control": "no-store", "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      });
      res.end(item.bytes);
      return;
    }
    if (url.pathname === "/report") {
      const report = readFullReport(url.searchParams.get("id") ?? "");
      if (report === null) { sendJson(res, 404, { error: "no such report" }); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "referrer-policy": "no-referrer" });
      res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Full report</title><style>body{font:16px/1.5 system-ui;max-width:46em;margin:2em auto;padding:0 1em}pre{white-space:pre-wrap}</style>${renderCaptainMarkdown(report)}`);
      return;
    }
    if (url.pathname === "/whatsapp") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:", "referrer-policy": "no-referrer" });
      res.end(renderWhatsAppPage(this.token)); return;
    }
    if (url.pathname === "/") {
      const workspace = workspaceEnabled() && this.source.canSend;
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        // Inline page only. With the Workspace on, the page may also frame this server's own board frame and
        // nothing else; that frame is sandboxed by its own policy (workspace/routes.ts).
        "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src 'self'; object-src 'none'; base-uri 'none'${workspace ? "; frame-src 'self'" : ""}`,
        "referrer-policy": "no-referrer",
      });
      // One lasting conversation: every window opens the one he last talked in, never a fresh one of its own.
      const lasting = this.source.newSession ? await this.lastingSession() : undefined;
      res.end(renderPage({
        assistantLabel: this.source.assistantLabel,
        ...(workspace ? { workspace: true } : {}),
        theme: readViewTheme(this.themeFile),
        ...(this.source.canSend ? { sendToken: this.token } : {}),
        ...(this.source.newSession ? { newSession: lasting ?? `window:${randomBytes(16).toString("hex")}` } : {}),
      }));
      return;
    }
    if (url.pathname === "/more") {
      // The secondary pages (News, Week, Machines, Projects ...): the main screen links here; it is not the default.
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        // Inline page only; the right column may frame a loopback site it previews.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src 'self'; frame-src 'self' http://127.0.0.1:* http://localhost:*",
      });
      const lasting = this.source.newSession ? await this.lastingSession() : undefined;
      res.end(renderRailPage({
        assistantLabel: this.source.assistantLabel,
        workCanvas: workCanvasEnabled(),
        theme: readViewTheme(this.themeFile),
        ...(this.source.canSend ? { sendToken: this.token } : {}),
        ...(this.source.newSession ? { newSession: lasting ?? `window:${randomBytes(16).toString("hex")}` } : {}),
      }));
      return;
    }
    if (url.pathname === "/taste") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
      });
      res.end(renderTastePage(readTaste(), { token: this.token, projects: readProjects(), theme: readViewTheme(this.themeFile) }));
      return;
    }
    if (url.pathname === "/api/sessions") {
      sendJson(res, 200, { assistantLabel: this.source.assistantLabel, sessions: await this.source.listSessions() });
      return;
    }
    if (url.pathname === "/api/projects") {
      sendJson(res, 200, this.source.projectThreads?.() ?? { ready: true, projects: [] });
      return;
    }
    if (url.pathname === "/api/token") {
      // Lets an open tab recover after the view process restarted with a new
      // token. Other origins cannot read this response (no CORS), and the Host
      // check above stops DNS rebinding.
      sendJson(res, 200, { token: this.token });
      return;
    }
    if (url.pathname === "/api/commands") {
      sendJson(res, 200, { commands: await this.source.commands() });
      return;
    }
    if (url.pathname === "/api/prediction-status") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) { sendJson(res, 403, { error: "missing or wrong token" }); return; }
      sendJson(res, 200, this.predictions.status());
      return;
    }
    if (url.pathname === "/api/note") {
      // Where one note he sent from an artefact stands: "sent", then "read"; and
      // the reply about it, formal or said in firstmate's own chat, so it can land
      // in the card's own thread. A note firstmate has taken but not answered is
      // never reported finished with: it can still gain a reply, so the card keeps
      // asking until one arrives or the note goes from the inbox for good.
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) { sendJson(res, 403, { error: "missing or wrong token" }); return; }
      let id = url.searchParams.get("id") ?? "";
      let said: Record<string, unknown> = {};
      // A note accepted while its route was still being worked out: once routed, the card is told its real id.
      if (id.startsWith("pending:")) {
        const outcome = this.cardNotes.outcome(id);
        if (!outcome) {
          if (this.cardNotes.routing(id)) { sendJson(res, 200, { receipt: "sent" }); return; }
          id = url.searchParams.get("decisionNote") ?? "";
        } else if ("failed" in outcome) {
          sendJson(res, 200, outcome.staleDecision ? { receipt: "sent", ...outcome } : { receipt: "sent", notDelivered: outcome.failed, ...(outcome.refused ? { refused: true } : {}) });
          return;
        } else {
          ({ id, ...said } = outcome);
        }
      }
      if (id.startsWith("decision-note:")) {
        const [, objectiveId, encodedSubmissionId, extra] = id.split(":");
        let submissionId: string | undefined;
        if (encodedSubmissionId && extra === undefined) {
          try { submissionId = decodeURIComponent(encodedSubmissionId); } catch { /* unknown receipt */ }
        }
        const objective = objectiveId && submissionId ? readObjective(objectiveId) : null;
        const decision = objective?.decisionReceipts?.find((item) => item.submissionId === submissionId);
        if (!objective || !decision) { sendJson(res, 200, { receipt: null }); return; }
        const { decisionDeliveryStatus } = await import("../command/cos/steer.js");
        const decisionStatus = decisionDeliveryStatus(objective, decision);
        sendJson(res, 200, { id, decisionStatus });
        return;
      }
      const routedId = id === url.searchParams.get("id") ? {} : { id, ...said };
      const note = (this.source.exchanges?.() ?? []).find((exchange) => exchange.question.id === id);
      const chat = note && !note.answer && this.source.noteAnswer ? await this.source.noteAnswer(id).catch(() => undefined) : undefined;
      const answer = note?.answer ?? chat;
      // With nothing back yet, the card says what is happening to it in the same plain
      // words the conversation uses, so it never sits on "Sent" with nothing after it.
      // A line that only reports the handoff is not progress: it goes through the same gate.
      const failed = note && !answer && note.waitingFailed ? note.waiting ?? "" : "";
      const doing = note && !answer && !failed ? liveWords(note.doing || note.waiting || "") : "";
      sendJson(res, 200, {
        ...routedId,
        receipt: note ? (answer || note.handoff === "taken" || note.question.receipt === "read" ? "read" : "sent") : null,
        ...(answer ? { answer: { text: answer.text, ...(answer.timestamp ? { timestamp: answer.timestamp } : {}) } } : {}),
        ...(doing ? { doing } : {}),
        ...(failed ? { failed } : {}),
        ...(note?.handoff ? { handoff: note.handoff } : {}),
      });
      return;
    }
    if (url.pathname === "/api/plan") {
      sendJson(res, 200, { plan: this.plan?.current() ?? null });
      return;
    }
    if (url.pathname === "/api/image") {
      await this.image(res, url.searchParams.get("session"), url.searchParams.get("id"));
      return;
    }
    if (url.pathname === "/api/artefact-shot") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      await this.artefactShot(res, url.searchParams.get("task") ?? "", url.searchParams.get("file") ?? "");
      return;
    }
    if (url.pathname === "/api/board-shot") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      await this.boardShot(res, url.searchParams.get("board") ?? "");
      return;
    }
    if (url.pathname.startsWith("/rail-file/")) {
      const [, , token = "", ...rest] = url.pathname.split("/");
      if (!sameToken(token, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      let path: string;
      try {
        path = `/${rest.map((part) => decodeURIComponent(part)).join("/")}`;
      } catch {
        sendJson(res, 404, { error: "not found" });
        return;
      }
      await this.railFile(res, path);
      return;
    }
    if (url.pathname === "/api/rail-image") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      await this.railImage(res, url.searchParams.get("path") ?? "");
      return;
    }
    if (url.pathname === "/api/story-image" || url.pathname === "/api/story-icon" || url.pathname === "/api/story-clip") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      const kind = url.pathname === "/api/story-image" ? "image" : url.pathname === "/api/story-icon" ? "icon" : "clip";
      const asset = storyAsset(this.activity?.directory() ?? FLYD_DIR, kind, url.searchParams.get("id") ?? "");
      if (!asset) {
        sendJson(res, 404, { error: "not found" });
        return;
      }
      res.writeHead(200, { "content-type": asset.type, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
      res.end(asset.bytes);
      return;
    }
    if (url.pathname === "/api/status") {
      await this.statusStream(req, res);
      return;
    }
    if (url.pathname === "/api/stream") {
      if (!sameToken(url.searchParams.get("token") ?? undefined, this.token)) {
        sendJson(res, 403, { error: "missing or wrong token" });
        return;
      }
      await this.stream(req, res, url.searchParams.get("session"), url.searchParams.get("from"));
      return;
    }
    sendJson(res, 404, { error: "not found" });
  }

  /**
   * A notice from a local tool (Claude Code's Notification hook, say). No token:
   * the sender is a script, not this page. A browser always names its origin on
   * a cross-site POST and cannot send JSON without one, so a request with an
   * origin, or without a JSON body, is refused; the Host check covers rebinding.
   */
  private async notice(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.headers.origin !== undefined) { sendJson(res, 403, { error: "forbidden" }); return; }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) { sendJson(res, 415, { error: "expected application/json" }); return; }
    let input: NoticeInput;
    try {
      const parsed: unknown = JSON.parse(await readBody(req, 16 * 1024));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      input = parsed as NoticeInput;
    } catch {
      sendJson(res, 400, { error: "expected a JSON object" });
      return;
    }
    const evidence = noticeOf(input);
    if (!evidence) { sendJson(res, 400, { error: "a notice needs a message" }); return; }
    const decisionWork = this.feed.decide([{
      sourceId: "staff.notice",
      eventId: `${evidence.source}:${evidence.session ?? evidence.project ?? ""}:${evidence.message}`,
      kind: "reply", state: "reported", label: evidence.title, detail: evidence.message,
      evidenceRefs: [`notice:${evidence.source}:${evidence.session ?? "unscoped"}`],
    }]);
    if (decisionWork) {
      const decision = (await decisionWork.catch(() => []))[0];
      if (!decision?.show) { sendJson(res, 200, { backstage: true }); return; }
      const message = decision.question
        ? `${decision.question} ${(decision.options ?? []).join(" / ")}${decision.recommendation ? ` ${recommendationText(decision.recommendation)}` : ""}`
        : decision.summary;
      input = { source: "Flyd", message, session: decision.decisionId, kind: decision.notify ? "attention" : "idle" };
      if (this.notices.list().some((notice) => notice.session === decision.decisionId)) {
        sendJson(res, 200, { id: decision.decisionId, duplicate: true }); return;
      }
    }
    const held = this.notices.add(input);
    if (!held) { sendJson(res, 400, { error: "a notice needs a message" }); return; }
    sendJson(res, 200, { id: held.id, kind: held.kind, count: held.count });
  }

  /** "Clear" under the message box: the general chat's window empties; its transcript stays archived. */
  private async clear(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if (!this.source.canSend || (origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" }); return;
    }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) { sendJson(res, 415, { error: "expected application/json" }); return; }
    let session: unknown;
    try { session = (JSON.parse(await readBody(req, 1024)) as { session?: unknown }).session; }
    catch { sendJson(res, 400, { error: "invalid body" }); return; }
    if (!clearableSession(session)) { sendJson(res, 400, { error: "only Flyd's general chat can be cleared" }); return; }
    this.cleared.clear(session);
    for (const refresh of this.refreshOf.get(session) ?? []) refresh();
    sendJson(res, 200, { ok: true });
  }

  /** He scrolled to the top of a long conversation: its stream draws the exchanges before the ones it shows. */
  private async earlier(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" }); return;
    }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) { sendJson(res, 415, { error: "expected application/json" }); return; }
    let stream: unknown;
    try { stream = (JSON.parse(await readBody(req, 1024)) as { stream?: unknown }).stream; }
    catch { sendJson(res, 400, { error: "invalid body" }); return; }
    const more = typeof stream === "string" ? this.earlierOf.get(stream) : undefined;
    if (!more) { sendJson(res, 404, { error: "no such stream" }); return; }
    more();
    sendJson(res, 200, { ok: true });
  }

  /** Suggestions and feedback share the composer's origin, host and token gates. */
  private async predict(req: IncomingMessage, res: ServerResponse, feedback: boolean): Promise<void> {
    const origin = req.headers.origin;
    if (!this.source.canSend || (origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" }); return;
    }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) { sendJson(res, 415, { error: "expected application/json" }); return; }
    let payload: { session?: unknown; draft?: unknown; id?: unknown; event?: unknown; characters?: unknown };
    try { payload = JSON.parse(await readBody(req, 8192)) as typeof payload; }
    catch { sendJson(res, 400, { error: "invalid body" }); return; }
    if (typeof payload.session !== "string" || !payload.session || payload.session.length > 512) { sendJson(res, 400, { error: "expected session" }); return; }
    if (feedback) {
      if (typeof payload.id !== "string" || typeof payload.event !== "string" || (payload.characters !== undefined && (typeof payload.characters !== "number" || !Number.isFinite(payload.characters)))) { sendJson(res, 400, { error: "invalid feedback" }); return; }
      this.predictions.feedback(payload.session, payload.id, payload.event, payload.characters as number | undefined);
      sendJson(res, 200, { ok: true }); return;
    }
    if (typeof payload.draft !== "string" || payload.draft.length > 2000) { sendJson(res, 400, { error: "expected draft" }); return; }
    if (!eligibleDraft(payload.draft)) { sendJson(res, 200, { prediction: null }); return; }
    const local = this.predictions.localPrediction(payload.session, payload.draft);
    if (local) { sendJson(res, 200, { prediction: local }); return; }
    const controller = new AbortController();
    const disconnected = () => { if (!res.writableEnded) controller.abort(); };
    res.once("close", disconnected);
    try {
      const messages = this.predictionContexts.get(payload.session) ?? boundedPredictionMessages((await this.source.read(payload.session)).messages);
      const prediction = await this.predictions.predict({ session: payload.session, draft: payload.draft, messages }, controller.signal);
      if (!controller.signal.aborted) sendJson(res, 200, { prediction });
    } catch { if (!controller.signal.aborted) sendJson(res, 200, { prediction: null }); }
    finally { res.off("close", disconnected); }
  }

  private cachePredictionContext(session: string, messages: ConversationMessage[]): void {
    const recent = boundedPredictionMessages(messages);
    this.predictionContexts.delete(session);
    if (this.predictionContexts.size >= 5) this.predictionContexts.delete(this.predictionContexts.keys().next().value!);
    this.predictionContexts.set(session, recent);
  }

  /** A screenshot a fleet task saved, only when the artefact listed it. */
  private async artefactShot(res: ServerResponse, task: string, file: string): Promise<void> {
    const path = this.feed.shotPath(task, file);
    const type = SHOT_TYPES[extname(file).toLowerCase()];
    if (!path || !type) {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    let data: Buffer;
    try {
      data = await readFile(path);
    } catch {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    res.writeHead(200, { "content-type": type, "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" });
    res.end(data);
  }

  /** The picture Flyd took of a Liesel board a card names; nothing else. */
  private async boardShot(res: ServerResponse, board: string): Promise<void> {
    const path = this.feed.boardShotPath(board);
    let data: Buffer;
    try {
      if (!path) throw new Error("not listed");
      data = await readFile(path);
    } catch {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    // Each new picture has its own address (?v=), so one address always means the same picture.
    res.writeHead(200, { "content-type": "image/png", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
    res.end(data);
  }

  /**
   * The artefact inputs. An unlinked WhatsApp is never offered here: linking it
   * lives on the People page, and the main screen stays his.
   */
  private artefactInputs(): ArtefactInputs {
    return this.feed.current();
  }

  /** Flyd's right column: his questions with their answers, and the artefacts beside them. */
  private rail(snapshot: ConversationSnapshot): Rail {
    const projects = this.show?.projects?.() ?? [];
    const project = (repo: string): string | undefined => {
      const name = repo.toLowerCase();
      return projects.find((entry) => entry.repos.some((path) => path.replace(/\/+$/, "").split("/").pop()!.toLowerCase() === name) || entry.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") === name)?.name;
    };
    // Changes made to a website lead the column's artefacts: the element it changed, and the page to open.
    const sites: RailArtefact[] = showOf(snapshot, { projects }).items
      .filter((item) => item.open)
      .map((item) => ({
        id: item.id,
        title: item.headline,
        line: item.open!.label,
        url: item.open!.url,
        ...(item.shots?.[0] ? { image: item.shots[0].src } : {}),
        ...(item.at ? { at: item.at } : {}),
      }));
    // The same replies the window points here, each once, newest first.
    const reported = replyCards(snapshot.messages, this.summaries?.artefacts);
    const artefacts: RailArtefact[] = [...sites, ...reported, ...composeArtefact(this.artefactInputs(), { project })
      .filter((item) => !item.id.startsWith("call:"))
      .map((item) => ({
        id: item.id,
        title: item.headline,
        ...(item.detail ? { line: item.detail } : {}),
        ...(item.links?.[0]?.url ? { url: item.links[0].url } : {}),
        // The work's own screenshot leads its card, and its own time says when it was done.
        ...(item.shots?.[0]?.src ? { image: item.shots[0].src } : {}),
        ...(item.at ? { at: item.at } : {}),
      }))];
    const interpreter = this.summaries?.interpreter;
    const { boards, deliverables } = this.workshop.current();
    // A Lavish board refuses to be framed; the column frames the page it reviews instead and links the board.
    const board = new Map<string, RailPreview>(boards.map((entry) => {
      const url = normalizeLoopback(entry.url) ?? entry.url;
      // Only a page /rail-file will serve is framed; a board kept elsewhere is linked, never a blank frame.
      const framable = entry.file.startsWith(join(firstmateHome(), "data") + sep);
      return [url, { id: `live:${url}`, kind: "live", url, title: `Review board: ${entry.title}`, line: entry.task ?? entry.title, ...(framable ? { frame: this.railFileSrc(entry.file) } : {}) }];
    }));
    const workshop: RailPreview[] = [
      // A board whose server stopped is gone, not "not running".
      ...[...board.values()].filter((preview) => this.previews.state(preview.url) !== "down"),
      ...deliverables.map((entry): RailPreview => {
        // A saved page whose styles and images came from a local test server is a white box once that server
        // stops: it is listed, not framed. A screenshot the task saved needs no server.
        const stopped = !entry.shot && (entry.assets ?? []).some((origin) => ["down", "checking"].includes(this.previews.state(origin)));
        return {
          id: entry.id,
          kind: "file",
          url: this.railFileSrc(entry.open),
          title: entry.title,
          line: stopped ? `${entry.task} · saved page, not viewable: its test server has stopped` : `${entry.task} · ${entry.kinds.map((kind) => kind.toUpperCase()).join(" + ")}`,
          ...(entry.shot ? { image: entry.shot } : entry.html && !stopped ? { frame: this.railFileSrc(entry.html) } : {}),
          at: new Date(entry.mtimeMs).toISOString(),
        };
      }),
    ];
    // A question still under way says in the column what its line says in the window.
    const lines = new Map(snapshot.messages.filter((message) => message.role === "user" && message.waiting).map((message) => [message.id, message.waiting!]));
    const recorded = (this.source.exchanges?.() ?? []).filter((exchange) => !exchange.question.flydAsked);
    const formal = new Map(recorded.map((exchange) => [exchange.question.id, exchange.answer]));
    const exchanges = withFollowUps(recorded, snapshot.followUps ?? {}, snapshot.working).map((exchange): Exchange & { state?: RailState } => {
      const waiting = !exchange.answer && lines.has(exchange.question.id) ? { ...exchange, waiting: lines.get(exchange.question.id)! } : exchange;
      if (!exchange.question.id.startsWith("note:") || !exchange.answer) return waiting;
      // A note's answer in the column is the reply firstmate recorded for it; a chat paragraph that only
      // seemed to be about it is not shown there, though it still says where the note stands.
      const own = formal.get(exchange.question.id);
      if (own) {
        const seen = exchange.answer;
        return { ...exchange, answer: { ...own, ...(!own.shots?.length && seen.shots?.length ? { shots: seen.shots } : {}), ...(!own.page && seen.page ? { page: seen.page } : {}) } };
      }
      const { answer, ...rest } = exchange;
      const state = stateOf(answer.text);
      return { ...rest, waiting: "", answered: true, state: state === "needs" ? "needs" : state === "underway" ? "underway" : "done" };
    });
    const rail = composeRail(exchanges, artefacts, [...workshop, ...conversationPreviews(snapshot.messages)], {
      kept: new Set(reported.map((card) => card.id)),
      live: (url) => this.previews.state(url),
      phone: phoneWork(snapshot.messages),
      known: (preview) => board.get(preview.url) ?? preview,
      // Which server answers on the page's port: the process, its folder, and whether that is the project's own.
      server: (url) => {
        const served = this.previews.servedBy(url);
        return served ? railServer(url, served, projects, homedir()) : undefined;
      },
      // An answer to a note is told as Flyd tells it in the window; until Flyd has read it, its words without the machine header.
      // Either way it leads with what changed, never a salutation or a bare "done", in a few lines: the whole answer is in the window.
      voice: (answer) => {
        const reading = answer.answers?.startsWith("note:") ? interpreter?.cached(answer.text) : undefined;
        return renderBriefing(condense(outcomeFirst(reading ? inFlydsVoice(reading) : spoken(answer.text), spoken(answer.text))), RAIL_CARD_TITLES);
      },
    });
    const notices: RailNotice[] = this.notices.list().map((notice) => ({
      id: notice.id,
      kind: notice.kind,
      text: noticeLine(notice),
      at: notice.last,
      ...(notice.count > 1 ? { count: notice.count } : {}),
    }));
    const jev = jevHealthNotice();
    if (jev) notices.push(jev);
    return {
      ...rail,
      ...(this.memory ? { memory: composeMemory(this.memory.current(), snapshot.messages, projects) } : {}),
      ...(notices.length ? { notices } : {}),
    };
  }

  /** The result files the organisation picture names right now: the only places outside firstmate's tree the window will open. */
  private resultFiles = new Set<string>();
  /** The result files the Switchboard names right now, opened the same way. */
  private boardFiles = new Set<string>();

  /** The same-origin src of a file in firstmate's data tree; its relative assets resolve under the same prefix. */
  private railFileSrc(path: string): string {
    return `/rail-file/${this.token}${path.split("/").map((part) => encodeURIComponent(part)).join("/")}`;
  }

  /**
   * A deliverable or review board page, served only from firstmate's data
   * tree. HTML runs sandboxed in an opaque origin, so a page the fleet made
   * can never reach this window's token or its API.
   */
  private async railFile(res: ServerResponse, file: string): Promise<void> {
    const type = RAIL_FILE_TYPES[extname(file).toLowerCase()];
    if (!file.startsWith("/") || !type || file.includes("\0")) {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    let real: string;
    let root: string;
    try {
      real = await realpath(file);
      // Firstmate's data tree, or a lab Design Mate built.
      const roots = await Promise.all([join(firstmateHome(), "data"), labsDir()].map((dir) => realpath(dir).catch(() => "")));
      root = roots.find((dir) => dir && real.startsWith(dir + sep)) ?? roots[0]!;
      // A job's delivered result, exactly that file (no folder around it), as the organisation picture links it.
      if (!root || !real.startsWith(root + sep)) {
        const named = await Promise.all([...this.resultFiles, ...this.boardFiles].map((path) => realpath(path).catch(() => "")));
        if (named.includes(real)) root = dirname(real);
      }
    } catch {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    if (!root || !real.startsWith(root + sep)) {
      sendJson(res, 403, { error: "not allowed" });
      return;
    }
    try {
      const data = await readFile(real);
      res.writeHead(200, {
        "content-type": type,
        "cache-control": "private, max-age=30",
        "x-content-type-options": "nosniff",
        ...(type.startsWith("application/pdf") ? {} : { "content-security-policy": "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox" }),
      });
      res.end(data);
    } catch {
      sendJson(res, 404, { error: "not found" });
    }
  }

  /** A screenshot a reply named, served only from firstmate's own tree or Flyd's. */
  private async railImage(res: ServerResponse, file: string): Promise<void> {
    const type = SHOT_TYPES[extname(file).toLowerCase()];
    if (!file.startsWith("/") || !type || file.includes("\0")) {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    let real: string;
    try {
      real = await realpath(file);
    } catch {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    const roots = await Promise.all([firstmateHome(), FLYD_DIR].map((root) => realpath(root).catch(() => root)));
    if (!roots.some((root) => real === root || real.startsWith(root + sep))) {
      sendJson(res, 403, { error: "not allowed" });
      return;
    }
    try {
      const data = await readFile(real);
      res.writeHead(200, { "content-type": type, "cache-control": "private, max-age=60", "x-content-type-options": "nosniff" });
      res.end(data);
    } catch {
      sendJson(res, 404, { error: "not found" });
    }
  }

  /** George rewords, vetoes or restores a learned taste rule from the taste page. */
  /** He has seen today's news on the page: Flyd stops leading with it, as after a morning brief that carried it. */
  private async newsTold(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    const { markNewsTold } = await import("../runtime/session-briefing.js");
    await markNewsTold();
    sendJson(res, 200, { ok: true });
  }

  /** Keep or drop a story he saved from the news. The card already shows the new word; the next read of the column agrees. */
  private async storySave(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    let payload: { url?: unknown };
    try {
      payload = JSON.parse(await readBody(req, 4 * 1024)) as typeof payload;
    } catch {
      sendJson(res, 400, { error: "invalid body" });
      return;
    }
    if (typeof payload.url !== "string" || !/^https?:\/\//i.test(payload.url)) {
      sendJson(res, 400, { error: "expected { url }" });
      return;
    }
    const saved = toggleSavedStory(this.activity?.directory() ?? FLYD_DIR, payload.url);
    sendJson(res, 200, { ok: true, saved });
  }

  /** Open the existing conversation on one article: read it once, then hand back the thread. */
  private async articleChat(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.viewPost(req)) { sendJson(res, 403, { error: "forbidden" }); return; }
    let payload: { url?: unknown; title?: unknown; media?: unknown; text?: unknown; description?: unknown; figure?: unknown; attribution?: unknown };
    try {
      payload = JSON.parse(await readBody(req, 8 * 1024)) as typeof payload;
    } catch {
      sendJson(res, 400, { error: "invalid body" });
      return;
    }
    if (typeof payload.url !== "string" || !/^https?:\/\//i.test(payload.url) || payload.url.length > 2_000) {
      sendJson(res, 400, { error: "expected { url }" });
      return;
    }
    const title = typeof payload.title === "string" ? payload.title.slice(0, 300) : undefined;
    const media = typeof payload.media === "string" && ["quote", "stat", "gif", "video", "image", "thread"].includes(payload.media) ? payload.media : "article";
    const cardText = typeof payload.text === "string" ? payload.text.slice(0, 4_000) : "";
    const figure = typeof payload.figure === "string" ? payload.figure.slice(0, 32) : "";
    const attribution = typeof payload.attribution === "string" ? payload.attribution.slice(0, 80) : "";
    const text = media === "stat" && figure ? `${figure}\n\n${cardText}` : media === "quote" && attribution ? `${cardText}\n\n— ${attribution}` : cardText;
    try {
      const opened = await openArticleChat(this.activity?.directory() ?? FLYD_DIR, payload.url, {
        ...(title ? { title } : {}),
        ...(media !== "article" ? { media, text, description: typeof payload.description === "string" ? payload.description.slice(0, 500) : cardText } : {}),
      });
      sendJson(res, 200, opened);
    } catch (error) {
      sendJson(res, 502, { error: error instanceof Error ? error.message : "could not open that article" });
    }
  }

  /** His yes or no to remembering something from an article chat. */
  private async articleConfirm(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.viewPost(req)) { sendJson(res, 403, { error: "forbidden" }); return; }
    let payload: { id?: unknown; allow?: unknown; sessionId?: unknown };
    try {
      payload = JSON.parse(await readBody(req, 4 * 1024)) as typeof payload;
    } catch {
      sendJson(res, 400, { error: "invalid body" });
      return;
    }
    if (typeof payload.id !== "string" || payload.id.length > 80 || typeof payload.allow !== "boolean" || typeof payload.sessionId !== "string" || payload.sessionId.length > 160) {
      sendJson(res, 400, { error: "expected { id, allow, sessionId }" });
      return;
    }
    if (!this.source.resolveConfirm?.(payload.id, payload.allow, payload.sessionId)) {
      sendJson(res, 404, { error: "nothing is waiting for that" });
      return;
    }
    sendJson(res, 200, { ok: true });
  }

  /** Light or dark, chosen in Preferences (or handed over from a browser's own storage): kept on disk for every page. */
  private async saveTheme(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.viewPost(req)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    const theme = await readBody(req, 1024).then((body) => (JSON.parse(body || "{}") as { theme?: unknown }).theme).catch(() => undefined);
    if (!isViewTheme(theme)) {
      sendJson(res, 400, { error: "theme must be light or dark" });
      return;
    }
    if (!this.themeFile) {
      sendJson(res, 200, { ok: true, kept: false });
      return;
    }
    try {
      writeViewTheme(this.themeFile, theme);
      sendJson(res, 200, { ok: true, kept: true });
    } catch (error) {
      console.warn(`[view] theme not saved: ${error instanceof Error ? error.message : String(error)}`);
      sendJson(res, 500, { error: "theme not saved" });
    }
  }

  private viewPost(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    return (origin === undefined || isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) && sameToken(req.headers["x-flyd-view-token"], this.token);
  }

  /** Authenticated render evidence, never a user read receipt or approval. */
  private async acknowledgeObjectiveRender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.viewPost(req)) { sendJson(res, 403, { error: "forbidden" }); return; }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
      sendJson(res, 415, { error: "expected JSON" }); return;
    }
    let input: { session?: unknown; id?: unknown; revision?: unknown };
    try {
      input = JSON.parse(await readBody(req, 2048)) as typeof input;
    } catch { sendJson(res, 400, { error: "invalid render receipt" }); return; }
    if (!input || typeof input.session !== "string" || typeof input.id !== "string" ||
        typeof input.revision !== "string" ||
        !/^(?:conversation|window:[A-Za-z0-9-]{8,64})$/.test(input.session) ||
        !/^(?:cos:offer:|cos:outcome:|meeting-prep:)/.test(input.id) ||
        !/^[a-f0-9]{32}$/.test(input.revision)) {
      sendJson(res, 400, { error: "invalid render identity" }); return;
    }
    try {
      const snapshot = await this.source.read(input.session);
      const message = this.cleared.visible(input.session, snapshot.messages)
        .find(item => item.id === input.id && item.role === "assistant");
      if (!message || renderRevision(message) !== input.revision) {
        sendJson(res, 409, { error: "stale or unauthorized projection" }); return;
      }
    } catch {
      sendJson(res, 409, { error: "projection unavailable" }); return;
    }
    recordRenderReceipt({
      sessionId: input.session, messageId: input.id, revision: input.revision,
      client: "desktop-view", renderedAt: new Date().toISOString(),
    });
    sendJson(res, 200, { ok: true });
  }

  /** "More like this" or "less like this" on a story in today's news: the same verdict `flyd scout more|less` records. */
  private async scoutFeedback(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    let payload: { n?: unknown; url?: unknown; verdict?: unknown; reason?: unknown };
    try {
      payload = JSON.parse(await readBody(req, 4 * 1024)) as typeof payload;
    } catch {
      sendJson(res, 400, { error: "invalid body" });
      return;
    }
    const { n, url, verdict, reason } = payload;
    if (typeof url !== "string" || !/^https?:\/\//i.test(url) || (verdict !== "more" && verdict !== "less") || (n !== undefined && (typeof n !== "number" || !Number.isInteger(n)))) {
      sendJson(res, 400, { error: "expected { url, verdict: more|less, n? }" });
      return;
    }
    const scout = await import("../council/scout.js");
    // Any story he was shown this week, today's edition or a hot one the watch kept, is found by its link.
    const validReasons: readonly string[] = scout.SCOUT_FEEDBACK_REASONS;
    if (reason !== undefined && (!validReasons.includes(String(reason)) || typeof reason !== "string")) {
      sendJson(res, 400, { error: "invalid feedback reason" }); return;
    }
    const rated = scout.recordScoutFeedback({ url }, verdict, scout.scoutDir(), new Date(), reason as Parameters<typeof scout.recordScoutFeedback>[4]);
    if (!rated) {
      sendJson(res, 404, { error: "not a story from this week's news" });
      return;
    }
    sendJson(res, 200, { ok: true, verdict });
  }

  private async editTaste(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if (origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) {
      sendJson(res, 403, { error: "forbidden origin" });
      return;
    }
    if (!sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "missing or wrong token" });
      return;
    }
    let payload: { action?: unknown; id?: unknown; text?: unknown };
    try {
      payload = JSON.parse(await readBody(req, 16 * 1024)) as typeof payload;
    } catch {
      sendJson(res, 400, { error: "invalid body" });
      return;
    }
    const id = typeof payload.id === "string" ? payload.id : "";
    const done = payload.action === "veto" ? vetoRule(id)
      : payload.action === "restore" ? restoreRule(id)
        : payload.action === "reword" && typeof payload.text === "string" ? rewordRule(id, payload.text)
          : null;
    if (done === null) sendJson(res, 400, { error: "expected { action: veto|restore|reword, id, text? }" });
    else if (!done) sendJson(res, 404, { error: "unknown rule" });
    else {
      // A reworded or vetoed rule changes what agents are told at once.
      try { syncTasteSkills(); } catch { /* the next council pass catches up */ }
      sendJson(res, 200, { ok: true });
    }
  }

  /**
   * The message box's draft: read back when the page loads, kept on every
   * change, and its attachments stored once as they are added.
   */
  private async draft(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.source.canSend) {
      sendJson(res, 405, { error: "read-only" });
      return;
    }
    const origin = req.headers.origin;
    if (origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) {
      sendJson(res, 403, { error: "forbidden origin" });
      return;
    }
    if (!sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "missing or wrong token" });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/draft") {
      sendJson(res, 200, { draft: this.drafts.load(draftKey(url.searchParams.get("key"))) });
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "method not allowed" });
      return;
    }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
      sendJson(res, 415, { error: "expected application/json" });
      return;
    }
    const attachment = url.pathname === "/api/draft/attachment";
    let payload: { key?: unknown; draft?: unknown };
    try {
      payload = JSON.parse(await readBody(req, attachment ? MAX_DRAFT_ATTACHMENT_BYTES : 1024 * 1024)) as typeof payload;
    } catch {
      sendJson(res, 400, { error: "invalid body" });
      return;
    }
    if (attachment) {
      const stored = this.drafts.attach(payload);
      if (stored) sendJson(res, 200, stored);
      else sendJson(res, 400, { error: "expected { name, data } or { mediaType, data }" });
      return;
    }
    if (this.drafts.save(draftKey(payload.key), payload.draft)) sendJson(res, 200, { ok: true });
    else sendJson(res, 400, { error: "expected { key, draft: { text, selectionStart, selectionEnd, attachments } }" });
  }

  private async preparationAction(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" }); return;
    }
    try {
      const requested = url.searchParams.get("session");
      const session = !requested || requested === "latest" ? (await this.source.listSessions())[0]?.id : requested;
      if (!session || session.length > 180) { sendJson(res, 400, { error: "Open a conversation first." }); return; }
      const sessionId = `view:${session}`, store = new PreparationStore();
      store.recoverInterrupted();
      if (req.method === "GET") { sendJson(res, 200, { remits: store.listRemits(sessionId), attempts: store.list(sessionId) }); return; }
      if (req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
      const body = JSON.parse(await readBody(req, 2048));
      if (body?.action === "cancel" && typeof body.id === "string") store.cancel(sessionId, body.id);
      else if (body?.action === "erase") store.erase(sessionId);
      else { sendJson(res, 400, { error: "Invalid preparation control." }); return; }
      sendJson(res, 200, { ok: true });
    } catch { sendJson(res, 400, { error: "Preparation unavailable." }); }
  }

  /** Each run enters the existing router; definitions cannot dispatch tools directly. */
  /** Settings → Feeds: list his feeds, or add, remove, pause or resume one, through the scout's own sources file. */
  private async feedsAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) ||
        !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    if (!this.feedsDir) { sendJson(res, 503, { error: "Feeds aren't available here." }); return; }
    const feeds = await import("../council/scout-feeds.js");
    if (req.method === "GET") { sendJson(res, 200, feeds.listFeeds(this.feedsDir)); return; }
    if (req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
    try {
      const payload = JSON.parse(await readBody(req, 8 * 1024)) as Record<string, unknown> | null;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new feeds.FeedError("That request wasn't understood.");
      const id = typeof payload.id === "string" ? payload.id : "";
      let feed;
      if (payload.action === "add") {
        feed = feeds.addFeed({
          input: typeof payload.input === "string" ? payload.input : "",
          ...(typeof payload.category === "string" ? { category: payload.category } : {}),
          ...(typeof payload.name === "string" ? { name: payload.name } : {}),
        }, this.feedsDir);
      } else if (payload.action === "remove") feed = feeds.removeFeed(id, this.feedsDir);
      else if (payload.action === "pause" || payload.action === "resume") feed = feeds.setFeedStatus(id, payload.action === "pause" ? "paused" : "active", this.feedsDir);
      else throw new feeds.FeedError("That request wasn't understood.");
      sendJson(res, 200, { feed, ...feeds.listFeeds(this.feedsDir) });
    } catch (error) {
      if (error instanceof feeds.FeedError) { sendJson(res, 400, { error: error.message }); return; }
      if (error instanceof SyntaxError) { sendJson(res, 400, { error: "That request wasn't understood." }); return; }
      sendJson(res, 500, { error: "The feeds couldn't be saved. Try again in a moment." });
    }
  }

  /** Settings' Mac Mail switch: George's own choice, off until he turns it on. Only this page changes it. */
  private async macMailAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) ||
        !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    const mail = await import("../connectors/mac-mail.js");
    if (req.method === "GET") { sendJson(res, 200, { enabled: mail.macMailEnabled() }); return; }
    if (req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
    try {
      const payload = JSON.parse(await readBody(req, 1024)) as Record<string, unknown> | null;
      if (!payload || typeof payload.enabled !== "boolean") { sendJson(res, 400, { error: "That request wasn't understood." }); return; }
      mail.setMacMailEnabled(payload.enabled);
      sendJson(res, 200, { enabled: mail.macMailEnabled() });
    } catch (error) {
      if (error instanceof SyntaxError) { sendJson(res, 400, { error: "That request wasn't understood." }); return; }
      sendJson(res, 500, { error: "The switch couldn't be saved. Try again in a moment." });
    }
  }

  /** "Flyd noticed": what he said first and why; which kinds he may raise, and the quiet hours. */
  private async noticedAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) ||
        !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    if (req.method !== "GET" && req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
    try {
      if (req.method === "POST") {
        let body: Record<string, unknown> | null = null;
        try { body = JSON.parse(await readBody(req, 2048)) as Record<string, unknown> | null; } catch { /* answered below */ }
        if ((body?.action === "stop" || body?.action === "start") && isNoticedKind(body.kind)) setStopped(body.kind, body.action === "stop");
        else if (body?.action === "quiet" && isClock(body.from) && isClock(body.to)) {
          const { from, to } = body;
          changeNoticed((state) => ({ ...state, quietFrom: from, quietTo: to }));
        } else { sendJson(res, 400, { error: "That request wasn't understood." }); return; }
      }
      const { posts, ...view } = noticedView();
      sendJson(res, 200, { ...view, posts: posts.map((post) => ({ id: post.id, kind: post.kind, at: post.at, why: post.why, html: renderMarkdown(post.text) })) });
    } catch { sendJson(res, 500, { error: "This couldn't be read or saved. Try again in a moment." }); }
  }

  private async routineAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) ||
        !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    if (req.method === "GET") { sendJson(res, 200, this.routines.list()); return; }
    if (req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
    try {
      const payload = JSON.parse(await readBody(req, 24 * 1024));
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid request");
      if (payload.action === "save") {
        sendJson(res, 200, { routine: this.routines.save(payload) });
        return;
      }
      if (payload.action === "dismiss" && typeof payload.id === "string") this.routines.dismiss(payload.id);
      else if (payload.action === "enabled" && typeof payload.enabled === "boolean") this.routines.enable(payload.enabled);
      else if (payload.action === "erase") this.routines.erase();
      else if (payload.action === "run") {
        if (!this.source.canSend) { sendJson(res, 405, { error: "read-only" }); return; }
        if (typeof payload.id !== "string" || typeof payload.session !== "string" || typeof payload.requestId !== "string" ||
            !Number.isInteger(payload.revision) || !payload.inputs || typeof payload.inputs !== "object" || Array.isArray(payload.inputs)) {
          throw new Error("Invalid run");
        }
        const session = payload.session === "latest" ? (await this.source.listSessions())[0]?.id : payload.session;
        if (!session) throw new Error("Open a conversation before running a routine.");
        const claimed = this.routines.claim(payload.id, payload.revision, session, payload.requestId, payload.inputs);
        if (!claimed.fresh) { sendJson(res, 200, claimed); return; }
        let receipt: string | undefined;
        try { receipt = (await this.source.send(claimed.run.session, claimed.run.text, [], [])).id; }
        catch { /* May have been delivered. Never repeat this run's dispatch. */ }
        sendJson(res, 200, { run: this.routines.settle(claimed.run, receipt) });
        return;
      } else throw new Error("Unknown routine action");
      sendJson(res, 200, { ok: true });
    } catch (error) {
      sendJson(res, 400, { error: error instanceof Error ? error.message : "Routine unavailable" });
    }
  }

  private async send(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.source.canSend) {
      sendJson(res, 405, { error: "read-only" });
      return;
    }
    const origin = req.headers.origin;
    if (origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) {
      sendJson(res, 403, { error: "forbidden origin" });
      return;
    }
    if (!sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "missing or wrong token" });
      return;
    }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
      sendJson(res, 415, { error: "expected application/json" });
      return;
    }
    let payload: SendPayload & { clientId?: unknown; undo?: unknown };
    try {
      payload = JSON.parse(await readBody(req, MAX_SEND_BODY_BYTES)) as typeof payload;
    } catch {
      sendJson(res, 400, { error: "invalid body" });
      return;
    }
    if (payload.undo !== undefined) {
      await this.undo(res, payload.session, payload.undo);
      return;
    }
    // Typed choices are read-only UI hints until revalidated here and again
    // by existing steering. Never accept client-selected answer text or effect.
    if (payload.decisionAction !== undefined) {
      if (!decisionLoopEnabled()) { sendJson(res, 409, { error: "Typed decision actions are not enabled." }); return; }
      const action = payload.decisionAction;
      const a = action && typeof action === "object" && !Array.isArray(action)
        ? action as Record<string, unknown> : null;
      const valid = a && typeof a.offerKey === "string" &&
        /^cos:offer:obj-[a-zA-Z0-9-]{1,80}:.{1,200}$/.test(a.offerKey) &&
        typeof a.actionId === "string" && /^[a-f0-9]{24}$/.test(a.actionId) &&
        Number.isSafeInteger(a.expectedRevision) && typeof payload.session === "string" &&
        typeof payload.clientId === "string" && /^[A-Za-z0-9-]{8,100}$/.test(payload.clientId);
      if (!valid) { sendJson(res, 400, { error: "Invalid decision action" }); return; }
      const offerKey = a!.offerKey as string;
      const objectiveId = /^cos:offer:(obj-[a-zA-Z0-9-]{1,80}):/.exec(offerKey)?.[1];
      const objective = objectiveId ? readObjective(objectiveId) : null;
      if (!objective) { sendJson(res, 409, { staleDecision: true, error: "This decision has closed." }); return; }
      // An exact retry can arrive AFTER the first answer closed its wait.
      // A receipt is the only authority for reporting prior acceptance; its
      // stored action ID prevents changed actions from sharing a submission.
      const previous = objective.decisionReceipts?.find((receipt) => receipt.submissionId === payload.clientId);
      if (previous) {
        const expectedSession = objective.origin.sessionId?.replace(/^view:/, "") ?? "conversation";
        const reportId = offerKey.slice(("cos:offer:" + objective.id + ":").length);
        if (previous.reportId !== reportId || previous.actionId !== a!.actionId ||
            expectedSession !== payload.session) {
          sendJson(res, 409, { staleDecision: true, error: "This decision changed." }); return;
        }
        let authorized = false;
        try {
          const store = new IntelligenceEventStore();
          try { authorized = originalBriefSourcesAuthorized(objective, store); }
          finally { store.close(); }
        } catch { /* Revoked or unknown authority fails closed. */ }
        if (!authorized) { sendJson(res, 403, { error: "This decision's source is no longer available." }); return; }
        if (!objective.general && (objective.project?.name || objective.project?.root)) {
          try {
            const visible = await this.source.read(payload.session as string);
            const active = visible.project?.trim().toLowerCase();
            const names = [objective.project.name, objective.project.root?.replace(/[\\\\/]+$/, "")]
              .filter((item): item is string => Boolean(item)).map((item) => item.trim().toLowerCase());
            if (!active || !names.includes(active)) {
              sendJson(res, 403, { error: "This decision is outside the current project." }); return;
            }
          } catch {
            sendJson(res, 403, { error: "This decision is outside the current project." }); return;
          }
        }
        const { decisionDeliveryStatus } = await import("../command/cos/steer.js");
        const status = decisionDeliveryStatus(objective, previous);
        sendJson(res, status === "pending" ? 202 : status === "refused" || status === "superseded" ? 409 : 200, {
          id: decisionNoteId(objective.id, previous.submissionId), decisionStatus: status,
        });
        return;
      }
      try {
        const visible = await this.source.read(payload.session as string);
        if (!visible.messages.some((message) => message.id === offerKey)) {
          sendJson(res, 403, { error: "This decision is not available in this conversation." }); return;
        }
      } catch {
        sendJson(res, 403, { error: "This decision is not available in this conversation." }); return;
      }
      // Awaiting the client snapshot may have allowed the source to change.
      // Re-read the canonical record immediately before choosing the action.
      const current = readObjective(objective.id);
      const chosen = current && resolveDecisionOfferChoice(current, offerKey, a!.actionId as string, a!.expectedRevision as number);
      if (!current || !chosen || !current.waitingOn) {
        sendJson(res, 409, { staleDecision: true, error: "This decision changed. Review the current choices." }); return;
      }
      // Construct an exact allowlisted note. Otherwise forged fields such as
      // decisionTask, attachments or about could piggyback on an accepted
      // non-effectful choice and reach a different tool path.
      payload = {
        session: payload.session,
        clientId: payload.clientId,
        domainRun: current.id,
        expectedReportId: current.waitingOn.reportId,
        expectedBriefRevision: current.waitingOn.briefRevision,
        questionText: current.waitingOn.question,
        text: chosen,
        decisionAction: { offerKey, actionId: a!.actionId, expectedRevision: a!.expectedRevision },
      };
    }
    // His note from a card is accepted as soon as Core has it; routing it (a decision answer waits
    // for a fresh fleet read) goes on behind, in the order he sent his notes.
    const clientId = typeof payload.clientId === "string" && payload.clientId.length <= 100 ? payload.clientId : undefined;
    if (payload.domainRun !== undefined || payload.decision !== undefined || payload.decisionFollowUp !== undefined || payload.about !== undefined || (payload.replyTo !== undefined && clientId)) {
      const note = { ...payload, clientId };
      // Versioned decisions deduplicate in the objective store, which also checks the submitted content.
      const cacheId = note.expectedReportId === undefined ? clientId : undefined;
      const result = await this.cardNotes.accept(cacheId, cardOf(note), (held) => this.routeNote(note, held as unknown as ServerResponse));
      sendJson(res, result.status, result.body);
      return;
    }
    await this.routeNote(payload, res);
  }

  /** Where one message goes: a card note to its decision, run or job; anything else to its conversation. */
  private async routeNote(payload: SendPayload, res: ServerResponse): Promise<void> {
    const session = typeof payload.session === "string" ? payload.session : undefined;
    const images = payload.images ?? [];
    const validImages = Array.isArray(images) && images.every((image) =>
      typeof image === "object" && image !== null &&
      typeof (image as ImageUpload).mediaType === "string" && typeof (image as ImageUpload).data === "string");
    if (payload.domainRun !== undefined) {
      if (typeof payload.domainRun !== "string" || typeof payload.text !== "string" || !payload.text.trim() || payload.text.length > 4000) {
        sendJson(res, 400, { error: "Enter an answer of at most 4000 characters" });
        return;
      }
      if (!validImages) {
        sendJson(res, 400, { error: "expected images as [{ mediaType, data }]" });
        return;
      }
      const objective = readObjective(payload.domainRun);
      if (objective || payload.expectedReportId !== undefined || (payload.domainRun.startsWith("obj-") && payload.questionText !== undefined)) {
        const waiting = objective?.status === "needs_george" ? objective.waitingOn : undefined;
        const stale = () => sendJson(res, 409, { staleDecision: true, error: waiting
          ? "This decision changed. Review the current choices before answering."
          : "This decision has closed. Your reply was not sent." });
        if (!objective) { stale(); return; }
        if (!cosEnabled()) {
          sendJson(res, 409, { error: "This work is paused with Flyd. Your answer was not sent." });
          return;
        }
        const reportId = payload.expectedReportId;
        if (reportId === undefined && !waiting && payload.questionText === undefined) {
          await this.sendAbout(res, { title: payload.jobTitle ?? objective.words, task: objective.id }, payload.text, images as ImageUpload[], session);
          return;
        }
        if (typeof reportId !== "string" || !reportId) { stale(); return; }
        // His answer to "which project should I build it into?" starts the build itself.
        if (waiting?.reportId === reportId && objective.nativeDesignFeedback?.state === "needs_project") {
          const { chooseNativeProject } = await import("./native-design-feedback.js");
          const chosen = await chooseNativeProject(objective.id, payload.text);
          if (chosen) {
            if (chosen.status === "completed" || chosen.status === "accepted") sendJson(res, 200, { id: chosen.receiptId, message: chosen.message });
            else sendJson(res, 409, { error: chosen.message });
            return;
          }
        }
        const saved = objective.decisionReceipts?.find((item) => item.reportId === reportId &&
          (payload.clientId ? item.submissionId === payload.clientId : item.state !== "refused"));
        if (!saved && (waiting?.reportId !== reportId ||
            (waiting.briefRevision !== undefined && payload.expectedBriefRevision !== waiting.briefRevision) ||
            !sameQuestion(payload.questionText, waiting.question))) { stale(); return; }
        try {
          const paths = new FirstmateInbox({ home: commandDir() }).saveImages(images as ImageUpload[], reportId);
          const { tellWork, decisionDeliveryStatus } = await import("../command/cos/steer.js");
          const runId = saved ? saved.submittedRunId : cosDecisionRun(objective, this.cosReports());
          const outcome = await tellWork({ objectiveId: objective.id, expectedReportId: reportId, kind: "decision", message: payload.text,
            ...(typeof payload.clientId === "string" ? { submissionId: payload.clientId } : {}),
            ...(runId ? { runId } : {}),
            ...(payload.decisionAction && typeof payload.decisionAction === "object" && !Array.isArray(payload.decisionAction) ?
              { actionId: (payload.decisionAction as { actionId: string }).actionId } : {}),
            ...(paths.length ? { contextRefs: paths } : {}) });
          const latest = readObjective(objective.id);
          const receipt = latest?.decisionReceipts?.slice().reverse().find((item) => item.reportId === reportId &&
            (typeof payload.clientId !== "string" || item.submissionId === payload.clientId));
          if (latest && receipt && (outcome.delivered || outcome.reason === "decision_pending" || outcome.reason === "decision_refused")) {
            const decisionStatus = decisionDeliveryStatus(latest, receipt);
            const id = decisionNoteId(latest.id, receipt.submissionId);
            sendJson(res, decisionStatus === "pending" ? 202 : decisionStatus === "refused" ? 409 : 200, { id, decisionStatus });
            return;
          }
          if (outcome.reason === "stale_decision") { stale(); return; }
          sendJson(res, 409, { error: outcome.ask || "Your answer could not be delivered to the right work yet." });
        } catch {
          sendJson(res, 502, { error: "Your answer could not be delivered. Please try again." });
        }
        return;
      }
      const run = activeDomainRuns().find((active) => active.id === payload.domainRun && active.phase !== "done");
      if (run?.request.objectiveId) {
        if (!cosEnabled()) {
          sendJson(res, 409, { error: "This work is paused with the chief of staff. Your answer was not sent." });
          return;
        }
        await this.sendAbout(res, { title: payload.jobTitle ?? run.request.intendedOutcome, task: run.id, detail: payload.questionText }, payload.text, images as ImageUpload[], session);
        return;
      }
      // A run that has moved past the question still hears him; a closed one reaches its job as a normal message.
      if (!run) {
        await this.sendToJob(res, { title: payload.jobTitle ?? readDomainRun(payload.domainRun)?.request.intendedOutcome, task: payload.domainRun, question: payload.questionText }, payload.text, images as ImageUpload[], session);
        return;
      }
      const currentQuestion = run.result?.unresolvedQuestions.find((item) => item.trim()) ?? (run.result?.brief?.trim() || run.request.intendedOutcome || run.request.originalMessage);
      const isDecision = run.status === "needs_decision" && sameQuestion(payload.questionText, currentQuestion);
      if (!isDecision && (images as ImageUpload[]).length) {
        await this.sendToJob(res, { title: payload.jobTitle ?? run.request.intendedOutcome, task: run.id, question: payload.questionText }, payload.text, images as ImageUpload[], session);
        return;
      }
      const kind = isDecision ? "decision" : "correction";
      const body = isDecision ? payload.text : `${typeof payload.questionText === "string" && payload.questionText.trim() ? `About the earlier question: ${payload.questionText.trim()}\n\n` : ""}${payload.text}`;
      const result = await sendRunMessage({ run, kind, body });
      if (!result.delivered) {
        sendJson(res, 502, { error: result.error || "The answer could not be delivered" });
        return;
      }
      const receipt = { id: messageId(run, kind, body), waiting: "Sent to Flyd" };
      if (isDecision && (images as ImageUpload[]).length) {
        await this.sendToJob(res, { title: payload.jobTitle ?? run.request.intendedOutcome, task: run.id, question: payload.questionText }, payload.text, images as ImageUpload[], session, receipt)
          .catch((error: unknown) => this.sendJobResult(res, 502, { error: error instanceof Error ? error.message : String(error) }, receipt));
        return;
      }
      sendJson(res, 200, receipt);
      return;
    }
    if (payload.decision !== undefined) {
      if (typeof payload.text !== "string" || !payload.text.trim() || payload.text.length > 4000) {
        sendJson(res, 400, { error: "Enter an answer of at most 4000 characters" });
        return;
      }
      if (!validImages) {
        sendJson(res, 400, { error: "expected images as [{ mediaType, data }]" });
        return;
      }
      const job = { title: payload.jobTitle, task: payload.decisionTask, question: payload.questionText };
      const owners = typeof payload.decisionTask === "string" ? readCosOwners() : undefined;
      if (owners === null) {
        sendJson(res, 409, { error: "Flyd can't confirm who owns that work just now. Your message was not sent." });
        return;
      }
      if (typeof payload.decisionTask === "string" && owners?.has(payload.decisionTask)) {
        await this.sendToJob(res, job, payload.text, images as ImageUpload[], session, undefined, owners);
        return;
      }
      const call = await this.liveCall(payload.decision, payload.decisionTask, payload.questionText);
      const executive = Boolean(call?.executiveDecisionId);
      if (!call || !this.source.sendDecision) {
        await this.sendToJob(res, call ? { ...job, title: job.title ?? call.label, task: call.task ?? job.task, question: call.question ?? call.detail ?? job.question } : job, payload.text, images as ImageUpload[], session);
        return;
      }
      try {
        const answer = executive ? payload.text.trim() : `Answer to pending decision ${call.task}: ${call.label}\nQuestion: ${call.detail ?? call.label}\n\n${payload.text.trim()}`;
        const sent = await this.source.sendDecision(executive ? answer : withCommandMarker(answer, await this.commandIn(payload.text)), executive ? [] : images as ImageUpload[], executive ? {
          decisionId: call.executiveDecisionId!,
          taskId: call.task ?? "",
          question: call.question ?? call.detail ?? call.label,
          options: call.choices ?? [],
        } : undefined, session);
        if (executive) await this.feed.refresh({ fresh: true }).catch(() => undefined);
        const receipt = { ...sent, ...(executive && /\b(another round|one more round|try again|more options?|more versions?|not quite|not there yet|different direction|iterate|redo)\b/i.test(payload.text) ? { followUp: call.executiveDecisionId } : {}), waiting: executive ? "Flyd is carrying your decision into the work" : "Sent." };
        if (executive && (images as ImageUpload[]).length) {
          await this.sendToJob(res, { ...job, title: job.title ?? call.label, task: call.task ?? job.task, question: call.question ?? call.detail ?? job.question }, payload.text, images as ImageUpload[], session, receipt)
            .catch((error: unknown) => this.sendJobResult(res, 502, { error: error instanceof Error ? error.message : String(error) }, receipt));
          return;
        }
        sendJson(res, 200, receipt);
      } catch (error) {
        if (error instanceof QuestionGone) {
          await this.feed.refresh({ fresh: true }).catch(() => undefined);
          await this.sendToJob(res, { ...job, title: job.title ?? call.label, task: call.task ?? job.task, question: call.question ?? job.question }, payload.text, images as ImageUpload[], session);
          return;
        }
        sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
      }
      return;
    }
    if (payload.decisionFollowUp !== undefined) {
      if (typeof payload.text !== "string" || !payload.text.trim() || payload.text.length > 4000) {
        sendJson(res, 400, { error: "Enter an answer of at most 4000 characters" });
        return;
      }
      if (!validImages) {
        sendJson(res, 400, { error: "expected images as [{ mediaType, data }]" });
        return;
      }
      const call = this.feed.current().fleet?.calls.find((row) => row.executiveDecisionId === payload.decisionFollowUp || row.task === payload.decisionFollowUp);
      const decisionId = typeof payload.decisionFollowUp === "string" ? payload.decisionFollowUp : "";
      const taskId = typeof payload.decisionTask === "string" ? payload.decisionTask : call?.task ?? "";
      const job = { title: payload.jobTitle ?? call?.label, task: taskId, question: payload.questionText ?? call?.question };
      const owners = taskId ? readCosOwners() : undefined;
      if (owners === null) {
        sendJson(res, 409, { error: "Flyd can't confirm who owns that work just now. Your message was not sent." });
        return;
      }
      if (owners?.has(taskId)) {
        await this.sendToJob(res, job, payload.text, images as ImageUpload[], session, undefined, owners);
        return;
      }
      if (!decisionId || !taskId || !this.source.sendDecisionFollowUp || (images as ImageUpload[]).length) {
        await this.sendToJob(res, job, payload.text, images as ImageUpload[], session);
        return;
      }
      try {
        const sent = await this.source.sendDecisionFollowUp(payload.text.trim(), { decisionId, taskId }, session);
        sendJson(res, 200, { ...sent, waiting: "Flyd is carrying your follow-up into the work" });
      } catch (error) {
        if (error instanceof QuestionGone) {
          await this.sendToJob(res, job, payload.text, images as ImageUpload[], session);
          return;
        }
        sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
      }
      return;
    }
    if (payload.comment !== undefined) {
      await this.comment(res, payload.session, payload.comment);
      return;
    }
    if (payload.about !== undefined) {
      if (!validImages) {
        sendJson(res, 400, { error: "expected images as [{ mediaType, data }]" });
        return;
      }
      await this.sendAbout(res, payload.about, payload.text, images as ImageUpload[], typeof payload.session === "string" ? payload.session : undefined);
      return;
    }
    if (payload.passage !== undefined) {
      await this.commentOnPassage(res, payload.session, payload.passage, payload.text);
      return;
    }
    const files = payload.files ?? [];
    const validFiles = Array.isArray(files) && files.every((file) =>
      typeof file === "object" && file !== null &&
      typeof (file as FileUpload).name === "string" && typeof (file as FileUpload).data === "string");
    if (typeof payload.session !== "string" || typeof payload.text !== "string" || !validImages || !validFiles ||
        (!payload.text.trim() && (images as ImageUpload[]).length === 0 && (files as FileUpload[]).length === 0)) {
      sendJson(res, 400, { error: "expected { session, text, images?, files? }" });
      return;
    }
    if (payload.replyTo !== undefined) {
      await this.reply(res, payload.session, payload.replyTo, payload.text, images as ImageUpload[], files as FileUpload[], payload.questionText);
      return;
    }
    try {
      const expanded = await expandScrawl({ text: payload.text, images: images as ImageUpload[] });
      // Where the message box said it goes: a project's name, or "" for the general chat. Absent from older pages.
      const scope = typeof payload.scope === "string" && payload.scope.length <= 80 ? { ...(payload.scope.trim() ? { project: payload.scope.trim() } : {}) } : undefined;
      const sent = await this.source.send(payload.session, expanded.text, expanded.images, files as FileUpload[], undefined, scope);
      if (expanded.bundle) {
        await fileScrawl(expanded.bundle).catch((error: unknown) =>
          console.warn(`[view] Flyd could not file the Scrawl capture: ${error instanceof Error ? error.message : String(error)}`));
      }
      this.predictionContexts.delete(payload.session);
      this.predictions.remember(payload.text);
      let routineSuggestion = false;
      if (!sent.warning && (expanded.images ?? []).length === 0 && (files as FileUpload[]).length === 0) {
        try { routineSuggestion = Boolean(this.routines.observe(payload.session, sent.id, payload.text)); }
        catch { /* A delivered message stays delivered if discovery fails. */ }
      }
      sendJson(res, 200, { ...sent, ...(routineSuggestion ? { routineSuggestion: true } : {}) });
    } catch (error) {
      sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** His comment on a spot of the phone preview: to whoever is doing the work, with the page, viewport and spot. */
  private async comment(res: ServerResponse, session: unknown, raw: unknown): Promise<void> {
    const comment = raw as { url?: unknown; x?: unknown; y?: unknown; element?: unknown; text?: unknown } | null;
    const url = typeof comment?.url === "string" ? loopbackPage(comment.url) : undefined;
    const spot = (value: unknown, max: number): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;
    if (typeof session !== "string" || !comment || !url || !spot(comment.x, PHONE_VIEWPORT.width) || !spot(comment.y, PHONE_VIEWPORT.height) ||
        typeof comment.text !== "string" || !comment.text.trim() || comment.text.length > 4000 ||
        (comment.element !== undefined && (typeof comment.element !== "string" || comment.element.length > 300))) {
      sendJson(res, 400, { error: "expected { session, comment: { url, x, y, element?, text } } on a local page" });
      return;
    }
    try {
      const note = phoneCommentNote({ url, x: comment.x, y: comment.y, text: comment.text, ...(typeof comment.element === "string" && comment.element.trim() ? { element: comment.element.trim() } : {}) });
      const sent = await this.source.send(session, note, [], [], "firstmate");
      sendJson(res, 200, sent);
    } catch (error) {
      sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** His comment on a passage he selected in a message: to firstmate, quoting it and naming the conversation. */
  private async commentOnPassage(res: ServerResponse, session: unknown, raw: unknown, text: unknown): Promise<void> {
    const passage = typeof raw === "object" && raw !== null ? raw as { quote?: unknown; from?: unknown } : {};
    if (typeof session !== "string" || !session || typeof passage.quote !== "string" || !passage.quote.trim() || passage.quote.length > PASSAGE_CHARS ||
        (passage.from !== "user" && passage.from !== "assistant")) {
      sendJson(res, 400, { error: `expected { session, passage: { quote, from: "user" | "assistant" }, text } with a passage of at most ${PASSAGE_CHARS} characters` });
      return;
    }
    if (typeof text !== "string" || !text.trim() || text.length > 4000) {
      sendJson(res, 400, { error: "Enter a comment of at most 4000 characters" });
      return;
    }
    try {
      const title = (await this.source.listSessions()).find((summary) => summary.id === session)?.title;
      const note = passageNote({ quote: passage.quote, from: passage.from, assistant: this.source.assistantLabel, conversation: { id: session, ...(title ? { title } : {}) } }, text);
      sendJson(res, 200, await this.source.send(session, withCommandMarker(note, await this.commandIn(text)), [], [], "firstmate"));
    } catch (error) {
      sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /**
   * His words about one artefact, from the chat box at its foot: straight to
   * firstmate as a note that names the artefact (its title, task and page), so
   * firstmate knows what "this" is without the screen. Images he pasted into
   * the box go with it.
   */
  private async sendAbout(res: ServerResponse, about: unknown, text: unknown, images: ImageUpload[] = [], session?: string, receipt?: Record<string, unknown>, owners?: ReadonlyMap<string, string> | null): Promise<void> {
    const respond = (status: number, result: Record<string, unknown>) => this.sendJobResult(res, status, result, receipt);
    const card = typeof about === "object" && about !== null ? about as { title?: unknown; task?: unknown; url?: unknown; line?: unknown; detail?: unknown } : {};
    const field = (value: unknown) => (typeof value === "string" && value.trim() && value.length <= 2000 ? value.trim() : undefined);
    const content = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 2000) : undefined);
    const title = field(card.title);
    if (!title || (card.task !== undefined && !field(card.task)) || (card.url !== undefined && !field(card.url))
      || (card.line !== undefined && typeof card.line !== "string") || (card.detail !== undefined && typeof card.detail !== "string")) {
      respond(400, { error: "expected { about: { title, task?, url?, line?, detail? }, text }" });
      return;
    }
    if (typeof text !== "string" || (!text.trim() && !images.length) || text.length > 4000) {
      respond(400, { error: "Enter a message of at most 4000 characters" });
      return;
    }
    if (!this.source.sendDecision) {
      respond(405, { error: "read-only" });
      return;
    }
    const task = field(card.task);
    const url = field(card.url);
    const line = content(card.line);
    const detail = content(card.detail);
    const named = [`About the artefact "${title.replace(/\s+/g, " ")}"`, ...(task ? [`Task: ${task}`] : []), ...(url ? [`Page: ${url}`] : []), ...(line ? [`Line: ${line}`] : []), ...(detail ? [`Detail: ${detail}`] : [])].join("\n");
    try {
      const words = text.trim();
      const known = task ? owners === undefined ? readCosOwners() : owners : undefined;
      if (known === null) {
        respond(409, { error: "Flyd can't confirm who owns that work just now. Your message was not sent." });
        return;
      }
      const owner = task ? known?.get(task) : undefined;
      const owned = Boolean(owner);
      if (owned && !cosEnabled()) {
        respond(409, { error: "This work is paused with the chief of staff. Your message was not sent." });
        return;
      }
      const note = owned ? words : words ? withCommandMarker(`${named}\n\n${words}`, await this.commandIn(words)) : named;
      respond(200, { ...await (task ? this.source.sendDecision(note, images, undefined, session, owner ?? task, known, owned ? true : undefined) : this.source.sendDecision(note, images, undefined, session)), waiting: "Sent." });
    } catch (error) {
      respond(502, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /**
   * The open call his answer belongs to, reading the fleet afresh when the page's copy has gone.
   * A question put again under a new id is the same question; a different one on that job is not, so his words never decide it.
   */
  private async liveCall(id: unknown, task: unknown, question: unknown): Promise<ArtefactRow | undefined> {
    const find = () => {
      const calls = this.feed.current().fleet?.calls ?? [];
      return calls.find((row) => ((typeof id === "string" && (row.executiveDecisionId === id || row.task === id)) || (typeof task === "string" && row.task === task))
        && sameQuestion(question, row.question ?? row.detail ?? row.label));
    };
    try {
      if (!await this.feed.refreshForDecision()) return undefined;
    } catch {
      return undefined;
    }
    const call = find();
    return call?.ledgerOnly ? undefined : call;
  }

  /** The question he answered has gone: Flyd deals with that, and his words reach the same job as a normal message. */
  private sendJobResult(res: ServerResponse, status: number, result: Record<string, unknown>, receipt?: Record<string, unknown>): void {
    if (!receipt) return sendJson(res, status, result);
    const pictureFailed = status >= 400;
    const warning = pictureFailed ? "The picture didn't go through; send it again" : result.warning;
    sendJson(res, 200, { ...receipt, ...(warning ? { warning } : {}), ...(pictureFailed ? { pictureFailed } : {}) });
  }

  private async sendToJob(res: ServerResponse, job: { title?: unknown; task?: unknown; question?: unknown }, text: string, images: ImageUpload[], session?: string, receipt?: Record<string, unknown>, owners?: ReadonlyMap<string, string> | null): Promise<void> {
    const named = (value: unknown) => (typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, 300) : undefined);
    const task = named(job.task);
    const question = named(job.question);
    const run = task ? activeDomainRuns().find((active) => active.phase !== "done" && (active.id === task || active.transport.requestId === task || active.transport.externalId === task)) : undefined;
    if (run?.request.objectiveId) {
      if (!cosEnabled()) {
        this.sendJobResult(res, 409, { error: "This work is paused with the chief of staff. Your message was not sent." }, receipt);
        return;
      }
      await this.sendAbout(res, { title: named(job.title) ?? run.request.intendedOutcome, task: run.id, ...(question ? { detail: question } : {}) }, text, images, session, receipt, owners);
      return;
    }
    if (run) {
      try {
        const paths = new FirstmateInbox({ home: commandDir() }).saveImages(images);
        const body = [question ? `About the earlier question: ${question}` : "", text.trim(), ...paths.map((path) => `[image: ${path}]`)].filter(Boolean).join("\n\n");
        const result = await sendRunMessage({ run, kind: "correction", body });
        if (!result.delivered) {
          this.sendJobResult(res, 502, { error: result.error || "The message could not be delivered" }, receipt);
          return;
        }
        this.sendJobResult(res, 200, { id: messageId(run, "correction", body), waiting: "Sent to Flyd" }, receipt);
      } catch (error) {
        this.sendJobResult(res, 502, { error: error instanceof Error ? error.message : String(error) }, receipt);
      }
      return;
    }
    await this.sendAbout(res, { title: named(job.title) ?? question ?? task ?? "Your earlier question", ...(task ? { task } : {}), ...(question ? { detail: question } : {}) }, text, images, session, receipt, owners);
  }

  private async commandIn(words: string): Promise<string | undefined> {
    return matchCommand(words, await this.source.commands())?.name;
  }

  /** His reply to one answer: back to whoever gave it, saying what it answers. */
  private async reply(res: ServerResponse, session: string, replyTo: unknown, text: string, images: ImageUpload[], files: FileUpload[], questionText?: unknown): Promise<void> {
    if (typeof replyTo !== "string" || !text.trim()) {
      sendJson(res, 400, { error: "expected { session, text, replyTo }" });
      return;
    }
    try {
      const snapshot = await this.source.read(session);
      const parent = withFollowUps(this.source.exchanges?.() ?? [], snapshot.followUps ?? {}, snapshot.working)
        .find((exchange) => exchange.question.id === replyTo);
      // A question the session put to him in its own reply, not under a note of his: the answer goes back to that session.
      const asked = parent ? undefined : snapshot.messages.find((message) => message.role === "assistant" && message.id === replyTo);
      const question = (asked && choiceOf(asked.text)?.question) || (typeof questionText === "string" && questionText.trim() ? questionText.trim() : undefined);
      if (!parent && !question) {
        // What he was replying to has gone; what he said goes on as a new message.
        sendJson(res, 200, await this.source.send(session, text, images, files));
        this.predictions.remember(text);
        return;
      }
      const command = await this.commandIn(text);
      const note = withCommandMarker(parent ? replyNote(parent, text) : answerNote(asked ?? { id: replyTo, role: "assistant", text: "" }, question!, text), command);
      const sent = await this.source.send(session, note, images, files, replyTo.startsWith("ask:") && !command ? "flyd" : "firstmate");
      this.predictions.remember(text);
      sendJson(res, 200, sent);
    } catch (error) {
      sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** He takes back an answer Flyd gave for him: the session is told to hold off until he answers. */
  private async undo(res: ServerResponse, session: unknown, noteId: unknown): Promise<void> {
    const note = typeof noteId === "string" ? this.source.exchanges?.().find((exchange) => exchange.question.id === noteId)?.question : undefined;
    if (typeof session !== "string" || !note?.answeredFor || !note.replyTo || !this.source.canSend) {
      sendJson(res, 409, { error: "That answer is no longer here" });
      return;
    }
    try {
      sendJson(res, 200, await this.source.send(session, undoNote(note.replyTo, note.replyQuote ?? "", note.text), [], [], "firstmate"));
    } catch (error) {
      sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private chaseArtefact(session: string, snapshot: ConversationSnapshot): void {
    if (!this.source.canSend) return;
    const exchanges = withFollowUps(this.source.exchanges?.() ?? [], snapshot.followUps ?? {}, snapshot.working);
    const chased = new Set(exchanges.filter((exchange) => exchange.question.flydAsked && exchange.question.replyTo).map((exchange) => exchange.question.replyTo!));
    const now = Date.now();
    for (const exchange of exchanges) {
      const id = exchange.question.id;
      if (!id.startsWith("note:") || exchange.question.flydAsked || this.chased.has(id) || chased.has(id)) continue;
      const askedAt = Date.parse(exchange.question.timestamp ?? "");
      if (!Number.isFinite(askedAt) || now - askedAt > ARTEFACT_CHASE_MAX_AGE_MS) continue;
      if (!exchange.answer || !askedForArtefact(exchange.question.text) || replyArtefact(exchange.answer.text)) continue;
      this.chased.add(id);
      void this.source.send(session, artefactAsk(exchange), [], [], "firstmate")
        .catch((error: unknown) => {
          this.chased.delete(id);
          console.warn(`[view] Flyd could not ask for the artefact: ${error instanceof Error ? error.message : String(error)}`);
        });
      // One ask per pass: a backlog of missed artefacts is chased over later passes, never in a burst.
      break;
    }
  }

  private async image(res: ServerResponse, session: string | null, id: string | null): Promise<void> {
    let image = null;
    try {
      image = session && id ? await this.source.image(session, id) : null;
    } catch {
      image = null;
    }
    if (!image) {
      sendJson(res, 404, { error: "no such image" });
      return;
    }
    res.writeHead(200, {
      "content-type": image.mediaType,
      "content-length": image.data.length,
      "x-content-type-options": "nosniff",
      // An id always names the same bytes.
      "cache-control": "private, max-age=86400, immutable",
    });
    res.end(image.data);
  }

  /**
   * A compact feed for Flyd's notch island: the newest session's status,
   * sent when it changes (and re-checked every 30s so "working" can go stale).
   */
  private async statusStream(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const [session] = await this.source.listSessions();
    if (!session) {
      sendJson(res, 404, { error: "No sessions found" });
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
    let latest: ConversationSnapshot | null = null;
    let sent = "";
    const emit = () => {
      if (!latest) return;
      const current = this.islandRung.once(islandStatusOf(statusOf(latest), this.feed.current().fleet, this.placedNeeds(latest)));
      const found = this.notices.ringing();
      const jev = jevHealthNotice();
      const ringing = (found ? this.islandRung.onceNotice({ id: found.id, text: noticeLine(found) }) : undefined)
        // Provider incidents remain in the feed until recovery. The native
        // client records actual display, including the first connection packet.
        ?? (jev ? { id: jev.id, text: jev.text, category: jev.category } : undefined);
      const status = JSON.stringify({ session: session.id, ...current, ...(ringing ? { notice: ringing } : {}) });
      if (status === sent) return;
      sent = status;
      // What the island and the line under his message say, kept for Flyd's self-review.
      if (current.reply) noteSaid({ surface: "status", text: current.reply.headline });
      res.write(`event: status\ndata: ${status}\n\n`);
    };
    const follower = this.source.follow(session.id, (snapshot) => {
      latest = snapshot;
      emit();
    });
    const stopNotices = this.notices.onChange(emit);
    const stopFeed = this.feed.onRefresh(emit);
    const tick = setInterval(() => {
      emit();
      res.write(": keep-alive\n\n");
    }, 30_000);
    tick.unref?.();
    // Another session became the live one (a new firstmate session took the lock): end this stream, and the
    // island reconnects to that one.
    const moved = setInterval(() => {
      void this.source.listSessions().then(([newest]) => {
        if (newest && newest.id !== session.id) {
          stop();
          res.end();
        }
      }).catch(() => undefined);
    }, STATUS_SESSION_CHECK_MS);
    moved.unref?.();
    const stop = () => {
      clearInterval(tick);
      clearInterval(moved);
      stopNotices();
      stopFeed();
      follower.close();
    };
    req.on("close", stop);
  }

  /**
   * One explicit usefulness rating for a previously verified result.
   * This only writes an observation to the local canonical spine; it can
   * neither run work nor trigger automatic policy promotion.
   */
  private async outcomeReview(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port))
      || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    let decisionId: unknown;
    let verdict: unknown;
    try {
      const raw = JSON.parse(await readBody(req, 1024)) as unknown;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid");
      decisionId = (raw as Record<string, unknown>).decisionId;
      verdict = (raw as Record<string, unknown>).verdict;
    } catch {
      sendJson(res, 400, { error: "expected a result identifier and usefulness rating" });
      return;
    }
    if (typeof decisionId !== "string" || !/^[a-f0-9]{32}$/.test(decisionId)
      || (verdict !== "helpful" && verdict !== "not_helpful")) {
      sendJson(res, 400, { error: "invalid review" });
      return;
    }
    // An empty app must not create a new intelligence DB just for a click.
    const dbPath = join(this.activity?.directory() ?? FLYD_DIR, "intelligence.sqlite");
    if (!existsSync(dbPath)) {
      sendJson(res, 404, { error: "verified result not found" });
      return;
    }
    let store: IntelligenceEventStore | undefined;
    try {
      store = new IntelligenceEventStore({ path: dbPath });
      const outcome = recordExplicitOutcomeReview(store, { decisionId, verdict });
      sendJson(res, outcome === "not_eligible" ? 404 : 200, { status: outcome });
    } catch {
      sendJson(res, 503, { error: "Unable to save review locally" });
    } finally {
      store?.close();
    }
  }

  /** George's create, rename or close. Writes the project list and wakes open streams. */
  private async jobAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    let edit: { op?: string; id?: string; name?: string };
    try {
      edit = JSON.parse(await readBody(req, 8 * 1024)) as { op?: string; id?: string; name?: string };
    } catch {
      sendJson(res, 400, { error: "expected a JSON object" });
      return;
    }
    if (edit.op !== "create" && edit.op !== "rename" && edit.op !== "close") {
      sendJson(res, 400, { error: "expected create, rename or close" });
      return;
    }
    const result = editJob({ op: edit.op, ...(edit.id ? { id: edit.id } : {}), ...(edit.name ? { name: edit.name } : {}) }, { path: projectsPath() });
    if (result.error || !result.job) {
      sendJson(res, 400, { error: result.error ?? "That job is not on the list." });
      return;
    }
    for (const wake of this.jobWake) wake();
    sendJson(res, 200, { job: result.job });
  }

  /** The Machines tab. */
  private async machineAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === "GET") {
      const setup = await this.machineSetup().catch(() => null);
      const view = this.machines?.view() ?? { machines: [] };
      const tools = setup?.latest ? toolsWords(view.machines, setup.latest) : undefined;
      sendJson(res, 200, { ...view, ...(setup ? { setup } : {}), ...(tools ? { tools } : {}) });
      return;
    }
    const origin = req.headers.origin;
    if (req.method !== "POST" || !this.machines) {
      sendJson(res, 405, { error: "method not allowed" });
      return;
    }
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    let edit: { name?: unknown; alias?: unknown };
    try {
      edit = JSON.parse(await readBody(req, 8 * 1024)) as typeof edit;
    } catch {
      sendJson(res, 400, { error: "expected a JSON object" });
      return;
    }
    if (typeof edit?.alias !== "string") {
      sendJson(res, 400, { error: "expected a name and an alias" });
      return;
    }
    const { error } = this.machines.add(typeof edit.name === "string" ? edit.name : "", edit.alias);
    if (error) {
      sendJson(res, 400, { error });
      return;
    }
    sendJson(res, 200, this.machines.view());
  }

  /** The Todo tab's list, from the board the column just drew. A read that fails leaves the page's list as it is. */
  private todoList(jobs: Job[]): TodoRow[] | undefined {
    this.boardJobs = jobs;
    this.boardJobsAt = Date.now();
    try {
      return readTodos(jobs);
    } catch (error) {
      console.error(`[todos] ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  /** Adding to and ticking the Todo tab. The words of a Flyd ask come from the board, never from the page. */
  private async todoAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if ((origin !== undefined && !isLoopbackHost(origin.replace(/^http:\/\//, ""), this.port)) || !sameToken(req.headers["x-flyd-view-token"], this.token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    let edit: { op?: unknown; id?: unknown; text?: unknown };
    try {
      edit = JSON.parse(await readBody(req, 8 * 1024)) as typeof edit;
    } catch {
      sendJson(res, 400, { error: "expected a JSON object" });
      return;
    }
    const text = typeof edit.text === "string" ? edit.text.replace(/\s+/g, " ").trim() : "";
    const id = typeof edit.id === "string" ? edit.id : "";
    try {
      let applied: boolean;
      if (edit.op === "add") {
        if (!text || text.length > MAX_TODO_CHARS) {
          sendJson(res, 400, { error: `Say it in up to ${MAX_TODO_CHARS} characters.` });
          return;
        }
        appendConfirmedTodos([text]);
        applied = true;
      } else if (edit.op === "tick") {
        applied = tickTodo(id, this.boardJobs);
      } else {
        sendJson(res, 400, { error: "expected add or tick" });
        return;
      }
      for (const wake of this.jobWake) wake();
      sendJson(res, applied ? 200 : 404, { ...(applied ? {} : { error: "That item is gone." }), todos: readTodos(this.boardJobs) });
    } catch (error) {
      console.error(`[todos] ${error instanceof Error ? error.message : String(error)}`);
      sendJson(res, 500, { error: "Could not save that." });
    }
  }

  /** His one lasting conversation: the newest one a window started (not an article's or a project thread's). */
  private async lastingSession(): Promise<string | undefined> {
    try {
      const sessions = await this.source.listSessions();
      return sessions.find((session) => LASTING_SESSION.test(session.id))?.id;
    } catch {
      return undefined;
    }
  }

  /**
   * What needs him now, by the one placement rule: the column's own board when a window drew one
   * lately, else the same board built for the island alone (no readings asked for, nothing written).
   */
  private placedNeeds(snapshot: ConversationSnapshot): Job[] {
    if (this.boardJobs.length && Date.now() - this.boardJobsAt < 60_000) return this.boardJobs.filter((job) => job.group === "needs");
    if (this.islandNeeds && Date.now() - this.islandNeeds.at < 5_000) return this.islandNeeds.jobs;
    try {
      const show = showOf(snapshot, { projects: this.show?.projects?.() ?? [], artefact: this.artefactInputs() });
      const jobs = jobsFrom({ projects: readProjects(), runs: this.boardRuns(), show, cardWords: readCardWords(), exhausted: exhaustedCardWords() })
        .jobs.filter((job) => job.group === "needs");
      this.islandNeeds = { at: Date.now(), jobs };
      return jobs;
    } catch (error) {
      console.error(`[island] ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  /** Use only reports recorded for an objective; retain raw legacy work when a report cannot be read. */
  private boardRuns(): ReturnType<typeof jobRunFromDomain>[] {
    const runs = listDomainRuns();
    const objectives = listObjectives();
    // A revoked original Objective may still have a JSON file and child run.
    // Treat the Jobs card as a derived Flyd view, never a bypass for erasure.
    let source: IntelligenceEventStore | undefined;
    try {
      source = new IntelligenceEventStore();
      return authorizedCosJobRuns(runs, objectives, this.cosReports(), source, Date.now(), cosEnabled());
    } catch {
      // If the canonical source cannot be checked, do not reveal any
      // Objective-owned or chat-derived work through the legacy orphan-domain fallback.
      return authorizedWork(runs, objectives).runs.map(jobRunFromDomain);
    } finally {
      source?.close();
    }
  }

  private cosReports(): CosReport[] {
    return readCosReports(join(this.activity?.directory() ?? FLYD_DIR, "intelligence.sqlite"));
  }

  /** One board for the column. Drawing never adds to his projects: only he and the Librarian do. One digest is scheduled, never drawn here. */
  private jobBoard(snapshot: ConversationSnapshot, show: ShowScreen): { jobs: Job[]; fleetKnown: boolean } {
    try {
      const projects = readProjects();
      const runs = this.boardRuns();
      const sessions = this.listedSessions.map((session) => ({
        id: session.id,
        title: session.title,
        ...(session.project ? { project: session.project } : {}),
        updatedAt: session.updatedAt,
      }));
      const reports = this.jobReports(snapshot);
      const exists = (ref: string) => this.jobFileExists(ref);
      const boardName = (key: string) => this.feed.boardName(key);
      const runBoards = new Set<string>();
      const boardPicture = (key: string) => { runBoards.add(key); return this.feed.boardPicture(key); };
      const board = jobsFrom({ projects, runs, sessions, reports, show, digests: readDigests(), cardWords: readCardWords(), exhausted: exhaustedCardWords(), exists, boardName, boardPicture });
      this.feed.setRunBoards(runBoards);
      scheduleDigest(board.pending, { onStored: () => { for (const wake of this.jobWake) wake(); } });
      // A card from a staff status line is said in his words once; render never asks the model.
      scheduleCardWords(board.untranslated, { onStored: () => { for (const wake of this.jobWake) wake(); } });
      return { jobs: board.jobs, fleetKnown: board.fleetKnown };
    } catch (error) {
      console.error(`[jobs] ${error instanceof Error ? error.message : String(error)}`);
      return { jobs: [], fleetKnown: false };
    }
  }

  /** The newest long reply or Claude artefact in this conversation, plus a lab review with something to read. */
  private jobReports(snapshot: ConversationSnapshot): JobReport[] {
    const reports: JobReport[] = [];
    const project = snapshot.project;
    if (project) {
      for (const message of [...snapshot.messages].reverse()) {
        if (message.role !== "assistant") continue;
        const artefact = message.artefact?.trim() ?? "";
        const text = message.text?.trim() ?? "";
        const body = artefact.length >= 240 ? artefact : text;
        if (artefact.length < 240 && text.length < 800) continue;
        reports.push({
          project,
          title: artefact.length >= 240 ? "Artifact" : "From the conversation",
          text: body,
          ...(message.timestamp ? { at: message.timestamp } : {}),
        });
        if (reports.length >= 2) break;
      }
    }
    for (const review of this.activity?.current().reviews ?? []) {
      const text = [review.summary, review.detail].filter((part): part is string => Boolean(part?.trim())).join("\n\n");
      if (text.length < 240) continue;
      const name = review.project || project;
      if (!name) continue;
      const link = review.evidence.find((item) => item.kind === "web" && item.ref)?.ref;
      reports.push({
        project: name,
        title: review.subject || "Lab",
        text,
        ...(link ? { link } : {}),
        ...(review.updatedAt ? { at: review.updatedAt } : {}),
      });
    }
    return reports;
  }

  private jobFileExists(ref: string): boolean {
    const path = ref.startsWith("~/") ? join(homedir(), ref.slice(2)) : ref;
    try { return existsSync(path); } catch { return false; }
  }

  private async stream(req: IncomingMessage, res: ServerResponse, requested: string | null, from: string | null = null): Promise<void> {
    // A session he chose by hand stays; no choice (or "latest") follows whichever holds the lock now.
    const chosen = requested && requested !== "latest" ? requested : null;
    const sessions = await this.source.listSessions();
    this.listedSessions = sessions;
    const session = chosen ? sessions.find((candidate) => candidate.id === chosen) ?? this.source.newSession?.(chosen) : sessions[0];
    if (!session) {
      sendJson(res, 404, { error: chosen ? `No such session: ${chosen}` : "No sessions found" });
      return;
    }
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
    });
    // The page asks for earlier exchanges by this stream's own id.
    const streamId = randomUUID();
    sseEvent(res, "session", { ...session, assistantLabel: this.source.assistantLabel, answersInSession: this.source.answersInSession === true, stream: streamId });

    let latest: ConversationSnapshot | null = null;
    let closed = false;
    // Coding work Core found stuck after chasing it: said over the composer, only in Flyd's own window.
    let staffSent = "";
    const emitStaff = () => {
      if (closed || !this.source.canSend) return;
      let text = "";
      try {
        // Only what he has been told, and only what the gate lets reach him: staff silence stays Flyd's to chase.
        text = (this.staffView()?.concerns ?? []).filter((concern) => concern.toldAt).flatMap((concern) => {
          const gated = reachesGeorge({ kind: concernKind(concern), text: concern.text }, "notice");
          return gated.reach ? [gated.line] : [];
        }).join(" ");
      } catch {
        text = "";
      }
      if (text === staffSent) return;
      staffSent = text;
      sseEvent(res, "staff", { text });
    };
    const differ = new SnapshotDiffer(this.summaries
      ? {
          ...this.summaries,
          // A summary landed: push whatever it changed.
          onSummary: () => {
            if (!closed && latest) emitUpdate(latest);
          },
        }
      : undefined, {
        assistant: this.source.assistantLabel,
        ...this.show,
        artefact: () => this.artefactInputs(),
        readings: () => ({ plan: this.plan?.current() ?? null, weather: this.weather?.current() ?? null }),
        rail: (snapshot) => this.rail(snapshot),
        ...(this.activity ? { leftColumn: (snapshot) => this.activity!.current(asksHowFlydWorks([...snapshot.messages].reverse().find((message) => message.role === "user")?.text ?? "")) } : {}),
        live: (url) => this.previews.state(url),
        jobs: (shot, screen) => this.jobBoard(shot, screen),
        todos: (jobs) => this.todoList(jobs),
      });
    if (from) differ.startAt(from);
    let organisationSignature = "";
    let organisationAt = 0;
    let organisationTimer: ReturnType<typeof setTimeout> | null = null;
    const emitOrganisation = () => {
      if (closed) return;
      const now = Date.now();
      const wait = 1000 - (now - organisationAt);
      if (wait > 0) {
        if (!organisationTimer) {
          organisationTimer = setTimeout(() => {
            organisationTimer = null;
            emitOrganisation();
          }, wait);
          organisationTimer.unref?.();
        }
        return;
      }
      organisationAt = now;
      const work = authorizedNow(listDomainRuns(), listObjectives());
      const organisation = organisationGraph(work.objectives, work.runs, Date.now(), listJobs());
      this.resultFiles = new Set(organisation.nodes.flatMap((node) => node.resultPath ? [node.resultPath] : []));
      const signature = JSON.stringify(organisation);
      if (signature === organisationSignature) return;
      organisationSignature = signature;
      sseEvent(res, "organisation", organisation);
    };
    const emitUpdate = (raw: ConversationSnapshot) => {
      const snapshot = { ...raw, messages: this.cleared.visible(session.id, raw.messages) };
      const update = differ.next(snapshot);
      sseEvent(res, "update", {
        ...update,
        messages: update.messages.map((message) => message.choice
          ? { ...message, choice: { ...message.choice, session: session.id } }
          : message),
      });
      emitOrganisation();
    };
    const redraw = () => { if (!closed && latest) emitUpdate(latest); };
    (this.refreshOf.get(session.id) ?? this.refreshOf.set(session.id, new Set()).get(session.id)!).add(redraw);
    this.earlierOf.set(streamId, () => {
      differ.showEarlier();
      if (!closed && latest) emitUpdate(latest);
    });
    const follower = this.source.follow(
      session.id,
      (snapshot) => {
        latest = snapshot;
        const visible = { ...snapshot, messages: this.cleared.visible(session.id, snapshot.messages) };
        this.cachePredictionContext(session.id, visible.messages);
        this.chaseArtefact(session.id, visible);
        emitUpdate(snapshot);
      },
      (error) => sseEvent(res, "problem", { error: error.message }),
    );
    const stopFeed = this.feed.onRefresh(() => {
      if (!closed && latest) emitUpdate(latest);
    });
    // A previewed page came up or went down: the column's card changes.
    const stopPreviews = this.previews.onChange(() => {
      if (!closed && latest) emitUpdate(latest);
    });
    // A memory landed: the column's "Remembering now" shows it.
    const stopMemory = this.memory?.onChange(() => {
      if (!closed && latest) emitUpdate(latest);
    });
    // A notice came: the column shows it.
    const stopNotices = this.notices.onChange(() => {
      if (!closed && latest) emitUpdate(latest);
    });
    // Flyd did or started something: the left column's cards change.
    const stopActivity = this.activity?.onChange(() => {
      if (!closed && latest) emitUpdate(latest);
    });
    const wakeJobs = () => { if (!closed && latest) emitUpdate(latest); };
    this.jobWake.add(wakeJobs);
    emitStaff();
    // Core reads this before announcing work he started here: an open window shows the reply itself.
    const presence = randomUUID();
    markWindowOpen(presence, session.id);
    let jevNotice = JSON.stringify(jevHealthNotice());
    const heartbeat = setInterval(() => {
      res.write(": keep-alive\n\n");
      emitStaff();
      markWindowOpen(presence, session.id);
      // Core and the view may be different processes. Reuse this heartbeat to
      // pick up credit failures/recovery even when no conversation has changed.
      const currentJevNotice = JSON.stringify(jevHealthNotice());
      if (currentJevNotice !== jevNotice) {
        jevNotice = currentJevNotice;
        if (!closed && latest) emitUpdate(latest);
      }
      emitOrganisation();
    }, HEARTBEAT_MS);
    heartbeat.unref?.();
    // On the live session (not one he chose): another session taking the lock ends this stream, and the page
    // reconnects to that one. A stream he opened on a chosen session stays on it.
    let moved: ReturnType<typeof setInterval> | null = null;
    if (!chosen) {
      moved = setInterval(() => {
        void this.source.listSessions().then((all) => {
          this.listedSessions = all;
          const newest = all[0];
          if (!newest || newest.id === session.id) return;
          if (moved) clearInterval(moved);
          res.end();
        }).catch(() => undefined);
      }, STATUS_SESSION_CHECK_MS);
      moved.unref?.();
    }
    req.on("close", () => {
      closed = true;
      clearInterval(heartbeat);
      if (organisationTimer) clearTimeout(organisationTimer);
      markWindowClosed(presence);
      if (moved) clearInterval(moved);
      stopFeed();
      stopPreviews();
      stopMemory?.();
      stopActivity?.();
      this.jobWake.delete(wakeJobs);
      this.earlierOf.delete(streamId);
      this.refreshOf.get(session.id)?.delete(redraw);
      stopNotices();
      follower.close();
      this.predictionContexts.delete(session.id);
    });
  }
}

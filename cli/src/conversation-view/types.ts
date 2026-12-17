// Contracts for the minimal conversation view (`flyd view`).
//
// The view renders a calm, human-only conversation: the captain's own words
// and the assistant's replies to him. Where those words come from is a
// ConversationSource. v1 ships ClaudeCodeTranscriptSource (firstmate's Claude
// Code transcripts); Flyd's own chat is meant to plug in as another source
// without the server or page changing.

import type { AnswerBody } from "./answer-form.js";
import type { ThreadList } from "./project-threads.js";
import type { ChatScope } from "../runtime/chat-scope.js";
import type { SiteHints, SitePage } from "./site-changes.js";
import type { NoticedKind } from "../runtime/noticed.js";
import type { ReplyStatus } from "./reply-status.js";

export type { ReplyStatus };

export type ConversationRole = "user" | "assistant";

export interface ConversationMessage {
  /** Stable across updates so the page can replace a message in place. */
  id: string;
  role: ConversationRole;
  /** Markdown. The view renders it; sources never produce HTML. */
  text: string;
  /** An answer with a shape Flyd chose; when set, it decides the reply's HTML and `text` is its plain reading. */
  form?: AnswerBody;
  /** Opaque ids of images in the message; fetch them with ConversationSource.image. */
  images?: string[];
  /** Names of documents attached to the message (a PDF, a Word file, notes). */
  files?: string[];
  /** ISO timestamp, when the source knows it. */
  timestamp?: string;
  /** A captain message with no answer yet: what is happening to it, e.g. "Flyd is thinking…". */
  waiting?: string;
  /** The waiting line says the answer failed (an error, an interruption), not that work is under way. */
  waitingFailed?: boolean;
  /** The waiting line is firstmate's outcome, said in its own chat: the work is settled, nothing is under way. */
  settled?: boolean;
  /** Under a settled outcome: what is still being done on this message right now, when work carries on. */
  doing?: string;
  /** The full list or table behind a summarised answer, shown in the Artefacts column rather than the conversation. */
  artefact?: string;
  /** An assistant message that answers the captain message with this id. */
  answers?: string;
  /** The answer carries the result of work Flyd handed off: it reads whole, never cut to its lead lines. */
  whole?: true;
  /** An assistant message relayed from the assistant's own session: not an answer to the captain message above it. */
  aside?: boolean;
  /** An assistant reply to firstmate's supervision (a watcher wake, an operational input) rather than to anything the captain said. */
  wake?: boolean;
  /** Inert, source-owned invitation to inspect existing Design Mate variants.
   * The read endpoint rechecks authorization; this is never an action grant. */
  designReview?: { objectiveId: string };
  /** Inbox notes (by note id) the turn behind this reply handled, read from firstmate's own tool lines. */
  notes?: string[];
  /** On his note to firstmate: the Flyd domain run it opened (its request id), whose formal reply is its answer. */
  run?: string;
  /** Inbox notes whose crew work this turn took the outcome of (its report read, or its PR merged), by note id. */
  reports?: string[];
  /**
   * The screenshot the assistant looked at before giving this reply: a transcript image id as read, then,
   * once kept, the absolute path of Flyd's own copy. On a question, the screenshot behind its inline outcome.
   */
  shots?: string[];
  /** What the turn behind this reply did to a website: pages it opened, CSS rules it wrote, elements it checked. */
  site?: SiteHints;
  /** The web page this reply changed, as a button that opens it. On a question, the page behind its inline outcome. */
  page?: SitePage;
  /** His reply to an answer: the id of the question whose answer it replies to. */
  replyTo?: string;
  /** His words in that question, as the reply quoted them. */
  replyQuote?: string;
  /** A note to firstmate: "sent" while in its inbox, "read" once firstmate acknowledged it (moved it to handled/). */
  receipt?: "sent" | "read";
  /** Flyd gave this answer for him, by a standing rule of his: the rule, in his recorded words. */
  answeredFor?: string;
  flydAsked?: boolean;
  /** Flyd said this first, unasked: what kind of thing it is, so he can stop that kind from the message. */
  noticed?: NoticedKind;
  /** The one quiet line under one of Flyd's replies: what it is doing while it works, then a finished line that stays. */
  status?: ReplyStatus;
  /** He took back the answer Flyd gave for him to the question this replies to. */
  undoes?: boolean;
}

/** A message the captain sent from the view, and its answer once there is one. */
export interface Exchange {
  question: ConversationMessage;
  answer?: ConversationMessage;
  /** Shown under the question while there is no answer. */
  waiting: string;
  /** While Flyd works on it: the line under the reply it is about to give, once there is real progress to say. */
  status?: ReplyStatus;
  /** While Flyd works on it: the reply as far as it is written, shown in place of the answer until the answer lands. */
  draft?: string;
  /** The waiting line says the answer failed, not that work is under way. */
  waitingFailed?: boolean;
  /** The waiting line is the outcome firstmate gave in its own chat, not work under way. */
  settled?: boolean;
  /** Under a settled outcome: what is still being done on this note right now, when work carries on. */
  doing?: string;
  /** A note to firstmate: still in its inbox, or taken (read) by firstmate. */
  handoff?: "queued" | "taken";
  /** When firstmate took the note (moved it to handled/), ISO. */
  takenAt?: string;
  /** Firstmate took the note and has finished with it, though no reply to show names it. */
  answered?: boolean;
}

export interface ConversationSnapshot {
  messages: ConversationMessage[];
  project?: string;
  /** Firstmate's latest chat reply about each note, by the note's question id, in Flyd's voice. */
  followUps?: Record<string, ConversationMessage>;
  /** The assistant is mid-turn: the captain has spoken and no reply has settled yet. */
  working: boolean;
  /** While working: what the assistant is doing now, in a few plain words. */
  activity?: string;
  /** The live status line of each reply being worked on, by the id of the question it answers; only where there is real progress to say. */
  replyStatus?: Record<string, ReplyStatus>;
  /** The reply to each question Flyd is still writing, as far as it has got, by question id. */
  replyDraft?: Record<string, string>;
  /** While working: the notes this turn has picked up, by question id; the activity is about them. */
  workingOn?: string[];
  /** ISO timestamp of the newest activity the source saw, if known. */
  lastActivity?: string;
  /** How full the assistant's context window is, when the source knows. */
  context?: { tokens: number; window: number };
  /** A memory save from an article chat, waiting for him to say yes. */
  confirm?: { id: string; prompt: string; sessionId: string };
}

export interface SessionSummary {
  id: string;
  title: string;
  /** ISO timestamp of the last change. */
  updatedAt: string;
  /** Human project name for the history column; absent conversations appear under General. */
  project?: string;
  /** A page this conversation is about, shown beside the title. */
  link?: { href: string; label: string };
  /** Questions offered when the thread is still empty. */
  starters?: string[];
}

/** An image the captain attaches in the view: base64 bytes and their type. */
export interface ImageUpload {
  mediaType: string;
  data: string;
}

/** A document the captain attaches in the view: its file name and base64 bytes. */
export interface FileUpload {
  name: string;
  data: string;
}

export interface ImageData {
  mediaType: string;
  data: Buffer;
}

/** A message the captain sent from the view, as the source recorded it. */
export interface SentMessage {
  /** The id the message will carry in snapshots once the source reads it back. */
  id: string;
  timestamp: string;
  /** Delivered, but something after delivery went wrong (e.g. the recipient was not woken). */
  warning?: string;
  /** What is happening to it now, in Flyd's words, until the conversation itself says. */
  waiting?: string;
}

/** Who a message goes to when the window already knows: a reply goes back to whoever gave the answer. */
export type Recipient = "firstmate" | "flyd";

export interface ConversationFollower {
  close(): void;
}

export interface ConversationSource {
  /** Display name of the assistant side, e.g. "firstmate" or "Flyd". */
  readonly assistantLabel: string;
  /** Newest first. */
  listSessions(): Promise<SessionSummary[]>;
  read(sessionId: string): Promise<ConversationSnapshot>;
  /**
   * Calls onUpdate with the full current snapshot once at start and again
   * whenever the conversation changes. Snapshots are cheap (human messages
   * only); consumers diff them.
   */
  follow(sessionId: string, onUpdate: (snapshot: ConversationSnapshot) => void, onError?: (error: Error) => void): ConversationFollower;
  /** Whether this source can take the captain's words; the page shows a composer only then. */
  readonly canSend: boolean;
  /** A message sent to any session is answered in that session, not only in the newest one. */
  readonly answersInSession?: boolean;
  /** The empty session a newly opened window starts, before anything is said in it; undefined for an id it does not own. */
  newSession?(sessionId: string): SessionSummary | undefined;
  /**
   * Delivers the captain's message. The returned id appears in a later
   * snapshot once the source can read the message back, so the page can
   * swap its optimistic copy for the real one.
   */
  /** `scope`: where he wrote it from (a project, or the general chat), as the message box showed it. */
  send(sessionId: string, text: string, images?: ImageUpload[], files?: FileUpload[], to?: Recipient, scope?: ChatScope): Promise<SentMessage>;
  sendDecision?(text: string, images?: ImageUpload[], decision?: { decisionId: string; taskId: string; question?: string; options?: string[] }, sessionId?: string, targetTaskId?: string, owners?: ReadonlyMap<string, string>, jobComment?: true): Promise<SentMessage>;
  sendDecisionFollowUp?(text: string, decision: { decisionId: string; taskId: string }, sessionId?: string): Promise<SentMessage>;
  /** Skills and slash commands the captain can run by typing "/" (empty when the source has none). */
  commands(): Promise<Array<{ name: string; description: string }>>;
  /** Bytes of an image named in a message's `images`, or null when unknown. */
  image(sessionId: string, imageId: string): Promise<ImageData | null>;
  /** Every question asked from the window, to firstmate or to Flyd, for the right column. */
  exchanges?(): Exchange[];
  /** His yes or no to a memory save the article chat is holding. */
  resolveConfirm?(id: string, allow: boolean, sessionId: string): boolean;
  /**
   * Firstmate's own-chat answer to one note, when it answered in its own chat
   * rather than with a formal reply: read from the session that was live when
   * the note was sent as well as the newest, so a reply is still found after a
   * newer session has started.
   */
  noteAnswer?(noteId: string): Promise<ConversationMessage | undefined>;
  /** His conversations split by project, when the view keeps them. */
  projectThreads?(): ThreadList;
}

/** The decision was closed or answered between his reading it and his sending. Not his problem: his words still go to the job. */
export class QuestionGone extends Error {}

export type { ChatScope };

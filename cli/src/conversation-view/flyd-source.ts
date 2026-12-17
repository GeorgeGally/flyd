import { discoverCommands, type SlashCommand } from "./commands.js";
import { articleChat, listArticleChats } from "./article-chat.js";
import { workResultsIn, type FlydDesk } from "./flyd-desk.js";
import { readMeetingPrepChat } from "../runtime/meeting-prep.js";
import { readNoticedChat } from "../runtime/noticed.js";
import { readCareChat } from "../people/care.js";
import type { ChatScope, ConversationFollower, ReplyStatus, ConversationMessage, ConversationSnapshot, ConversationSource, Exchange, FileUpload, ImageData, ImageUpload, Recipient, SentMessage, SessionSummary } from "./types.js";

export const FLYD_CONVERSATION_ID = "conversation";
const WINDOW_SESSION = /^window:[A-Za-z0-9-]{8,64}$/;

export class FlydConversationSource implements ConversationSource {
  readonly assistantLabel = "Flyd";
  readonly canSend = true;
  readonly answersInSession = true;
  private readonly pollMs: number;
  private knownSessions = new Set<string>();
  private commandCache?: { at: number; commands: SlashCommand[] };

  constructor(private readonly options: {
    desk: FlydDesk;
    pollMs?: number;
    /** Where opened article threads are kept. Absent, the history is only what he has said. */
    articlesDir?: string;
    resolveDecision?: (decisionId: string, taskId: string, answer: string, question?: string, options?: string[]) => Promise<void>;
    followUpDecision?: (decisionId: string, taskId: string, answer: string) => Promise<void>;
    /** Where "/" looks for skills and commands; default is the user's Claude home. Tests point it at a temp folder. */
    commandRoots?: { claudeHome?: string; projectDir?: string };
  }) {
    this.pollMs = options.pollMs ?? 400;
  }

  async listSessions(): Promise<SessionSummary[]> {
    const sessions = this.options.desk.historySessions();
    const articles = this.options.articlesDir ? listArticleChats(this.options.articlesDir) : [];
    const byId = new Map(sessions.map((session) => [session.id, session]));
    for (const article of articles) {
      const existing = byId.get(article.id);
      // A thread he has already spoken in keeps the article's title and the link back, not the first question.
      byId.set(article.id, existing
        ? { ...existing, title: article.title, ...(article.link ? { link: article.link } : {}) }
        : article);
    }
    const merged = [...byId.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    this.knownSessions = new Set(merged.map((session) => session.id));
    return merged;
  }

  async read(sessionId: string): Promise<ConversationSnapshot> {
    if (!this.isConversationSession(sessionId)) throw new Error(`No such Flyd conversation: ${sessionId}`);
    const exchanges = this.options.desk.exchanges(sessionId);
    // Only real, accepted, same-session entourage outcomes and George-only decisions.
    const project = this.options.desk.project(sessionId);
    const work = workResultsIn(sessionId, project);
    const messages = [...messagesForFlyd(exchanges), ...work, ...readMeetingPrepChat(sessionId, undefined, undefined, undefined, project), ...readCareChat(sessionId), ...readNoticedChat(sessionId)].sort((a, b) =>
      (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
    const replyStatus = replyStatusFor(exchanges);
    const replyDraft = replyDraftFor(exchanges);
    const active = exchanges.filter((exchange) => !exchange.answer && !exchange.waitingFailed).at(-1);
    const confirm = this.options.desk.pendingConfirm(sessionId);
    return {
      messages,
      working: active !== undefined,
      ...(Object.keys(replyStatus).length ? { replyStatus } : {}),
      ...(Object.keys(replyDraft).length ? { replyDraft } : {}),
      ...(project ? { project } : {}),
      ...(confirm ? { confirm } : {}),
      ...(active?.question.timestamp ? { lastActivity: active.question.timestamp } : {}),
    };
  }

  follow(sessionId: string, onUpdate: (snapshot: ConversationSnapshot) => void, onError?: (error: Error) => void): ConversationFollower {
    if (!this.isConversationSession(sessionId)) throw new Error(`No such Flyd conversation: ${sessionId}`);
    let closed = false;
    let previous = "";
    const update = async () => {
      if (closed) return;
      try {
        const snapshot = await this.read(sessionId);
        const next = JSON.stringify(snapshot);
        if (next === previous) return;
        previous = next;
        onUpdate(snapshot);
      } catch (error) {
        onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    };
    void update();
    const timer = setInterval(() => void update(), this.pollMs);
    timer.unref?.();
    return { close: () => { closed = true; clearInterval(timer); } };
  }

  async send(sessionId: string, text: string, images: ImageUpload[] = [], files: FileUpload[] = [], _to?: Recipient, scope?: ChatScope): Promise<SentMessage> {
    if (!this.isConversationSession(sessionId)) throw new Error(`No such Flyd conversation: ${sessionId}`);
    return this.options.desk.ask(text, images, sessionId, files, scope);
  }

  async sendDecisionFollowUp(text: string, decision: { decisionId: string; taskId: string }, sessionId?: string): Promise<SentMessage> {
    if (!this.options.followUpDecision) throw new Error("Decision follow-up is unavailable");
    const session = sessionId && this.isConversationSession(sessionId) ? sessionId : (await this.listSessions())[0]?.id ?? FLYD_CONVERSATION_ID;
    await this.options.followUpDecision(decision.decisionId, decision.taskId, text);
    return this.options.desk.recordDecisionFollowUp(text, session);
  }

  async sendDecision(text: string, images: ImageUpload[] = [], decision?: { decisionId: string; taskId: string; question?: string; options?: string[] }, sessionId?: string, targetTaskId?: string, _owners?: ReadonlyMap<string, string>, jobComment?: true): Promise<SentMessage> {
    const session = sessionId && this.isConversationSession(sessionId) ? sessionId : (await this.listSessions())[0]?.id ?? FLYD_CONVERSATION_ID;
    if (decision && this.options.resolveDecision) {
      if (images.length) throw new Error("Images cannot be attached to a fixed executive decision");
      await this.options.resolveDecision(decision.decisionId, decision.taskId, text, decision.question, decision.options);
      const iteration = /\b(another round|one more round|try again|more options?|more versions?|not quite|not there yet|different direction|iterate|redo)\b/i.test(text);
      return this.options.desk.recordDecisionAnswer(text, decision.question ?? "", iteration, decision.options ?? [], session);
    }
    return this.options.desk.ask(text, images, session, [], undefined, targetTaskId, jobComment);
  }

  /** Skills and commands the "/" menu offers, re-read at most once a minute; a failed read keeps the last list. */
  async commands(): Promise<SlashCommand[]> {
    const now = Date.now();
    if (!this.commandCache || now - this.commandCache.at > 60_000) {
      let commands: SlashCommand[];
      try {
        commands = discoverCommands(this.options.commandRoots ?? {});
      } catch {
        commands = this.commandCache?.commands ?? [];
      }
      this.commandCache = { at: now, commands };
    }
    return this.commandCache.commands;
  }

  async image(_sessionId: string, imageId: string): Promise<ImageData | null> {
    return this.options.desk.image(imageId);
  }

  newSession(sessionId: string): SessionSummary | undefined {
    const article = this.options.articlesDir ? articleChat(this.options.articlesDir, sessionId) : undefined;
    if (article) return article;
    return WINDOW_SESSION.test(sessionId) ? { id: sessionId, title: "New conversation", updatedAt: new Date().toISOString() } : undefined;
  }

  resolveConfirm(id: string, allow: boolean, sessionId: string): boolean {
    return this.options.desk.resolveConfirm(id, allow, sessionId);
  }

  exchanges(): Exchange[] {
    return this.options.desk.exchanges();
  }

  private isConversationSession(sessionId: string): boolean {
    return this.knownSessions.has(sessionId) || WINDOW_SESSION.test(sessionId);
  }
}

export function messagesForFlyd(exchanges: readonly Exchange[]): ConversationMessage[] {
  return exchanges.flatMap(({ question, answer, waiting, waitingFailed, status, draft }) => [
    // Real progress is the reply's own line (see replyStatusFor), and a reply being written is shown in its place
    // (replyDraftFor), so the question's generic waiting line gives way to either.
    { ...question, ...(waiting && !answer && !((status || draft) && !waitingFailed) ? { waiting, ...(waitingFailed ? { waitingFailed: true } : {}) } : {}) },
    ...(answer ? [answer] : []),
  ]);
}

/** The live status line of each question Flyd is answering, by question id; only where there is real progress to say. */
export function replyStatusFor(exchanges: readonly Exchange[]): Record<string, ReplyStatus> {
  return Object.fromEntries(exchanges.filter((exchange) => !exchange.answer && !exchange.waitingFailed && exchange.status).map((exchange) => [exchange.question.id, exchange.status!]));
}

/** The reply to each question Flyd is still writing, as far as it has got, by question id. */
export function replyDraftFor(exchanges: readonly Exchange[]): Record<string, string> {
  return Object.fromEntries(exchanges.filter((exchange) => !exchange.answer && !exchange.waitingFailed && exchange.draft).map((exchange) => [exchange.question.id, exchange.draft!]));
}

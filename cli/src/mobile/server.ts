import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { COOKIE, MobileAuth, type Session } from "./auth.js";
import { MobileRequests } from "./requests.js";
import type { MobileDecisionCard, MobileDecisionIntent, MobileDecisionReceiptStatus } from "./decision-offers.js";
import { renderMarkdown } from "../conversation-view/markdown.js";
import { renderWhatsAppPage } from "../conversation-view/whatsapp-page.js";
import { isUsageLimitError } from "../runtime/model-backoff.js";
import { classifyProviderFailure } from "../lib/llm.js";
import { MOBILE_PNG_ICONS } from "./icons.js";
import { PEOPLE_PAGE, PEOPLE_SCRIPT } from "./people-surface.js";
import type { MobilePeople } from "./people.js";
import { MAIL_PAGE, MAIL_SCRIPT } from "./mail-surface.js";
import { MOBILE_PAGE, LOGIN_PAGE, MOBILE_STYLE, MOBILE_SCRIPT, MOBILE_ICON } from "./surface.js";
import { SERVICE_WORKER, validSubscription } from "./push.js";

export interface MobileServerOptions {
  origin: string;
  /** What the phone calls the machine serving it, such as "your PC". */
  hostLabel?: string;
  auth: MobileAuth;
  requests: MobileRequests;
  /** Read-only projection from the canonical local meeting-prep store, never mobile task authority. */
  meetingCards?(): Array<{ id: string; text: string; html: string; status: string; at: string; kind: "meeting"; target?: string }>;
  /** What Flyd said first in his main conversation on this host, read-only: the watch's posts and the speak-first job's. */
  posts?(): Array<{ id: string; text: string; html: string; status: string; at: string; kind: "noticed"; said: string; seen: boolean }>;
  /** Phone alerts (mobile/push.ts): only on the host whose watch sends them. */
  push?: {
    info(): { key: string; on: boolean; content: "full" | "private" };
    subscribe(subscription: { endpoint: string; p256dh: string; auth: string }): void;
    content(content: "full" | "private"): void;
  };
  /** The phone showed these posts: a receipt, so a post seen here is not pushed at him again elsewhere. */
  seen?(ids: string[]): void;
  /** This host\'s canonical current wait, not a mobile ticket store or Mac sync. */
  decisionCards?(): MobileDecisionCard[];
  /** Status-only actions, resolved again through the original CoS receipt path. */
  decide?(input: MobileDecisionIntent): Promise<"delivered"|"pending"|"stale">;
  /** Read-only exact receipt reconciliation, never another dispatch. */
  decisionReceipt?(input: MobileDecisionIntent): MobileDecisionReceiptStatus;
  answer(text: string, history: Array<{ role: "user" | "assistant"; content: string }>, requestId: string, askUser: (prompt: string) => Promise<boolean>, signal: AbortSignal): Promise<string>;
  /** How long one turn may hold the queue before it settles as unconfirmed. */
  turnTimeoutMs?: number;
  transcribe?(pcm: Buffer): Promise<string>;
  mail?(action: string, input: Record<string, unknown>): Promise<unknown>;
  whatsapp?(name: string, input: Record<string, unknown>): Promise<unknown>;
  /** The people this host knows, read-only. */
  people?(): Promise<MobilePeople>;
  /** Today's news edition, as the desktop shows it. */
  news?(): MobileNews | null;
  /** George's more/less on a story: a local preference write (recordScoutFeedback), not an outward action. False when it is not in today's edition. */
  rateStory?(input: { n: number; url: string; verdict: "more" | "less"; reason?: string }): boolean;
}
export interface MobileNews { date: string; items: Array<{ n: number; title: string; url: string; source: string; why: string; kind: string; evidenceUrls?: string[]; evidenceStatus?: string; updatedFrom?: string; evidenceSnippets?: string[]; evidenceCheckedAt?: string }> }
export class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
function json(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data));
}
async function body(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, "Request too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function parse(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") throw new HttpError(415, "Expected JSON");
  try {
    const value: unknown = JSON.parse((await body(req, 64 * 1024)).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, "Invalid JSON"); }
}
const equal = (a: unknown, b: string): boolean => typeof a === "string" && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Narrow internet adapter. No proxy to the privileged loopback Core/view API. */
export class MobileServer {
  private readonly origin: URL;
  private readonly active = new Set<Promise<void>>();
  private server?: Server;
  private work: Promise<void> = Promise.resolve();
  private queued = new Set<string>();
  private recording = false;
  private peopleBusy = false;
  private mailBusy = false;
  private readonly confirmations = new Map<string, { session: string; requestId: string; prompt: string; resolve: (allow: boolean) => void; timer: ReturnType<typeof setTimeout> }>();
  private closing = false;
  private loginWindow = { start: Date.now(), count: 0 };
  constructor(private readonly options: MobileServerOptions) {
    this.origin = new URL(options.origin);
    if (this.origin.protocol !== "https:" || this.origin.origin !== options.origin || this.origin.username || this.origin.password) {
      throw new Error("FLYD_MOBILE_ORIGIN must be an exact HTTPS origin without a trailing slash");
    }
  }
  async listen(port = 4819): Promise<number> {
    const server = createServer((req, res) => {
      const handling = this.handle(req, res).catch(error => {
        if (!res.headersSent) json(res, error instanceof HttpError ? error.status : 500,
          { error: error instanceof HttpError ? error.message : "Flyd could not complete this request. No automatic retry was made." });
        else res.end();
      }).finally(() => this.active.delete(handling));
      this.active.add(handling);
    });
    server.requestTimeout = 60_000; server.headersTimeout = 10_000; server.maxHeadersCount = 40;
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
    this.server = server;
    this.options.requests.recover();
    return (server.address() as { port: number }).port;
  }
  async close(): Promise<void> {
    this.closing = true;
    for (const id of this.confirmations.keys()) this.resolveConfirm(id, false);
    const server = this.server;
    if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
    // Accepted work survives browser disconnects; service shutdown waits for receipts.
    await Promise.allSettled([...this.active]);
    await this.work;
  }
  private news(): MobileNews | null {
    try { return this.options.news?.() ?? null; } catch { return null; }
  }
  private pushInfo(): { key: string; on: boolean; content: "full" | "private" } | undefined {
    try { return this.options.push?.info(); } catch { return undefined; }
  }
  private posts(): NonNullable<ReturnType<NonNullable<MobileServerOptions["posts"]>>> {
    try { return this.options.posts?.() ?? []; } catch { return []; }
  }
  private decisionCards(): MobileDecisionCard[] {
    // A revoked/unreadable source cannot break the rest of the mobile chat or
    // resurrect a stale card from a prior poll.
    try { return this.options.decisionCards?.() ?? []; } catch { return []; }
  }
  private resolveConfirm(id: string, allow: boolean, session?: string): boolean {
    const pending = this.confirmations.get(id);
    if (!pending || (session !== undefined && session !== pending.session)) return false;
    clearTimeout(pending.timer);
    this.confirmations.delete(id);
    pending.resolve(allow);
    return true;
  }
  private askUser(session: string, requestId: string, prompt: string): Promise<boolean> {
    if (this.closing) return Promise.resolve(false);
    return new Promise(resolve => {
      const id = randomBytes(24).toString("hex");
      const timer = setTimeout(() => this.resolveConfirm(id, false), 3 * 60_000);
      timer.unref?.();
      this.confirmations.set(id, { session, requestId, prompt, resolve, timer });
    });
  }
  private validOrigin(req: IncomingMessage): boolean { return req.headers.origin === this.origin.origin; }
  private csrf(req: IncomingMessage, session: Session): void {
    if (!this.validOrigin(req) || !equal(req.headers["x-flyd-view-token"], session.csrf)) throw new HttpError(403, "Refresh Flyd before trying again");
  }
  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader("Cache-Control", "no-store"); res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (req.headers.host !== this.origin.host) throw new HttpError(421, "Wrong host");
    const url = new URL(req.url ?? "/", this.origin);
    if (url.origin !== this.origin.origin) throw new HttpError(400, "Invalid URL");
    if (req.headers["sec-fetch-site"] === "cross-site") throw new HttpError(403, "Wrong origin");
    const path = url.pathname;
    const asset = (type: string, content: string | Buffer): void => { res.writeHead(200, { "Content-Type": type }); res.end(content); };
    if (req.method === "GET") {
      if (path === "/healthz") { json(res, 200, { ok: true }); return; }
      if (path === "/mobile.css") { asset("text/css", MOBILE_STYLE); return; }
      if (path === "/people.js") { asset("text/javascript", PEOPLE_SCRIPT); return; }
      if (path === "/mail.js") { asset("text/javascript", MAIL_SCRIPT); return; }
      if (path === "/mobile.js") { asset("text/javascript", MOBILE_SCRIPT); return; }
      if (path === "/icon.svg") { asset("image/svg+xml", MOBILE_ICON); return; }
      // Static and personal-content-free, so the browser can fetch it before a session cookie is sent.
      if (path === "/sw.js" && this.options.push) { asset("text/javascript", SERVICE_WORKER); return; }
      const png = MOBILE_PNG_ICONS.get(path);
      if (png) { asset("image/png", png); return; }
      if (path === "/manifest.webmanifest") { json(res, 200, { name: "Flyd", short_name: "Flyd", start_url: "/", display: "standalone", background_color: "#f5f4ef", theme_color: "#f5f4ef", icons: [192, 512].map(size => ({ src: `/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose: "any maskable" })) }); return; }
    }
    if (path === "/auth/login" && req.method === "POST") {
      if (!this.validOrigin(req)) throw new HttpError(403, "Wrong origin");
      if (Date.now() - this.loginWindow.start > 60_000) this.loginWindow = { start: Date.now(), count: 0 };
      if (++this.loginWindow.count > 10) throw new HttpError(429, "Wait a minute before trying another pairing code");
      const value = await parse(req);
      const login = this.options.auth.login(typeof value.code === "string" ? value.code : "");
      if (!login) throw new HttpError(401, "Pairing code expired or already used");
      res.setHeader("Set-Cookie", `${COOKIE}=${login.token}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`);
      json(res, 200, { ok: true }); return;
    }
    const session = this.options.auth.session(req.headers.cookie);
    if (!session) {
      if (req.method === "GET" && path === "/") { asset("text/html; charset=utf-8", LOGIN_PAGE); return; }
      throw new HttpError(401, "Open Flyd and pair this phone to continue");
    }
    if (req.method === "POST") this.csrf(req, session);
    if (req.method === "GET" && path === "/") { asset("text/html; charset=utf-8", MOBILE_PAGE); return; }
    if (req.method === "GET" && path === "/mail") { asset("text/html; charset=utf-8", MAIL_PAGE); return; }
    if (req.method === "GET" && path === "/people") { asset("text/html; charset=utf-8", PEOPLE_PAGE); return; }
    if (req.method === "GET" && path === "/api/people") {
      const failed = "People couldn't be loaded. Try again in a minute.";
      if (!this.options.people) throw new HttpError(503, failed);
      let people: MobilePeople;
      try { people = await this.options.people(); }
      catch (error) { console.error(`[mobile] people: ${error instanceof Error ? error.message : "unreadable"}`); throw new HttpError(500, failed); }
      json(res, 200, { ...people, messages: !!this.options.whatsapp }); return;
    }
    // With no messages account there is nothing to show there, and People was once this address.
    if (req.method === "GET" && path === "/whatsapp" && !this.options.whatsapp) { res.writeHead(302, { Location: "/people" }); res.end(); return; }
    if (req.method === "GET" && path === "/whatsapp") {
      // Existing renderer: use this session's CSRF token, with a nonce for its static script.
      // Provider content is rendered via textContent by this page.
      const { randomBytes } = await import("node:crypto");
      const nonce = randomBytes(24).toString("hex");
      res.setHeader("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'`);
      const page = renderWhatsAppPage(session.csrf, { host: this.options.hostLabel || "your Flyd host" }).replace("<script>", `<script nonce="${nonce}">`)
        .replace("Text retained locally for 30 days.", "Text retained by your Flyd host for 30 days.")
        .replace("Focus here and use Flyd dictation to speak.", "Type here or use your iPhone keyboard microphone.");
      asset("text/html; charset=utf-8", page); return;
    }
    if (req.method === "GET" && path === "/api/state") {
      json(res, 200, { csrf: session.csrf, accountsEnabled: !!this.options.whatsapp, push: this.pushInfo(), host: this.options.hostLabel || "your Flyd host", voice: !!this.options.transcribe,
        news: this.news(),
        confirm: [...this.confirmations.entries()].filter(([, item]) => item.session === session.digest).map(([id, item]) => ({ id, requestId: item.requestId, prompt: item.prompt }))[0],
        requests: [...this.options.requests.list().filter(row => row.status !== "cancelled").slice(-40).map(row => ({ ...row, html: row.answer ? renderMarkdown(row.answer) : undefined })), ...(this.options.meetingCards?.() ?? []), ...this.posts(), ...this.decisionCards()] }); return;
    }
    if (req.method === "POST" && path === "/auth/logout") {
      for (const [id, pending] of this.confirmations) if (pending.session === session.digest) this.resolveConfirm(id, false);
      this.options.auth.revoke(session);
      res.setHeader("Set-Cookie", `${COOKIE}=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`); json(res, 200, { ok: true }); return;
    }
    if (req.method === "POST" && (path === "/api/push/subscribe" || path === "/api/push/settings")) {
      if (!this.options.push) throw new HttpError(404, "Alerts are not offered by this Flyd host");
      const value = await parse(req);
      if (path === "/api/push/settings") {
        if (value.content !== "full" && value.content !== "private") throw new HttpError(400, "Choose full or private");
        this.options.push.content(value.content); json(res, 200, { ok: true }); return;
      }
      const subscription = validSubscription(value);
      if (!subscription) throw new HttpError(400, "That is not a phone alert subscription Flyd can use");
      this.options.push.subscribe(subscription); json(res, 200, { ok: true }); return;
    }
    if (req.method === "POST" && path === "/api/seen") {
      const value = await parse(req);
      const ids = Array.isArray(value.ids) ? value.ids.filter((id): id is string => typeof id === "string" && id.length <= 80).slice(0, 50) : [];
      if (ids.length) { try { this.options.seen?.(ids); } catch { /* a receipt that cannot be written is not the phone's problem */ } }
      json(res, 200, { ok: true }); return;
    }
    if (req.method === "POST" && path === "/api/confirm") {
      const value = await parse(req);
      if (typeof value.id !== "string" || typeof value.allow !== "boolean") throw new HttpError(400, "Invalid confirmation");
      if (!this.resolveConfirm(value.id, value.allow, session.digest)) throw new HttpError(404, "Nothing is waiting for that");
      json(res, 200, { ok: true }); return;
    }
    if (req.method === "POST" && (path === "/api/decision" || path === "/api/decision-status")) {
      if (path === "/api/decision" ? !this.options.decide : !this.options.decisionReceipt)
        throw new HttpError(503, "Decisions are not available on this Flyd host.");
      const value = await parse(req);
      if (typeof value.offerKey !== "string" ||
          !/^cos:offer:obj-[a-zA-Z0-9-]{1,80}:.{1,200}$/.test(value.offerKey) ||
          typeof value.actionId !== "string" || !/^[a-f0-9]{24}$/.test(value.actionId) ||
          !Number.isSafeInteger(value.expectedRevision) ||
          typeof value.submissionId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(value.submissionId))
        throw new HttpError(400, "Invalid decision.");
      const input: MobileDecisionIntent = {
        offerKey:value.offerKey,actionId:value.actionId,
        expectedRevision:value.expectedRevision as number,submissionId:value.submissionId,
      };
      if (path === "/api/decision-status") {
        // Always return a neutral status; never replay the effect or disclose
        // a private Objective's question, project or original source.
        const status: MobileDecisionReceiptStatus = this.options.decisionReceipt!(input);
        json(res, 200, { status });
        return;
      }
      const status = await this.options.decide!(input);
      json(res, status === "delivered" ? 200 : status === "pending" ? 202 : 409,
        { status, ...(status === "stale" ? { error: "This decision changed or lost source authorization." } : {}) });
      return;
    }
    if (req.method === "POST" && path === "/api/send") {
      const value = await parse(req);
      if (typeof value.id !== "string" || typeof value.text !== "string") throw new HttpError(400, "Enter a message");
      const previous = this.options.requests.get(value.id);
      if (!previous && this.queued.size >= 8) throw new HttpError(429, "Flyd is busy; your message has not been submitted");
      let row;
      try { row = this.options.requests.accept(value.id, value.text); }
      catch { throw new HttpError(409, "Invalid request, or request id already used for different text"); }
      if (!previous && !this.queued.has(row.id)) {
        const { id, text } = row; this.queued.add(id);
        this.work = this.work.then(async () => {
          if (this.options.requests.settle(id, "running").status !== "running") return;
          const history = this.options.requests.list().filter(item => item.status === "succeeded" && item.id !== id).slice(-12)
            .flatMap(item => [{ role: "user" as const, content: item.text }, { role: "assistant" as const, content: item.answer ?? "" }]);
          const turn = new AbortController();
          let timer: ReturnType<typeof setTimeout> | undefined;
          const expired = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              turn.abort();
              for (const [key, pending] of this.confirmations) if (pending.requestId === id) this.resolveConfirm(key, false);
              reject(new Error("Turn timed out"));
            }, this.options.turnTimeoutMs ?? 10 * 60_000);
          });
          const askUser = (prompt: string): Promise<boolean> => !turn.signal.aborted && this.options.auth.session(req.headers.cookie)?.digest === session.digest
            ? this.askUser(session.digest, id, prompt) : Promise.resolve(false);
          try { this.options.requests.settle(id, "succeeded", await Promise.race([this.options.answer(text, history, id, askUser, turn.signal), expired])); }
          catch (error) {
            // The phone only hears that it failed, so the host's log is the one place that says why. His words stay out of it.
            const why = error instanceof Error ? `${error.name}: ${error.message}` : "unreadable error";
            console.error(`[mobile] answer failed: ${why.replaceAll(text, "[message]").replace(/\bsk-[\w-]+/g, "[key]").replace(/\s+/g, " ").slice(0, 300)}`);
            const failure = classifyProviderFailure(error);
            this.options.requests.settle(id, "unknown", turn.signal.aborted
              ? "This took too long, so I stopped waiting. Check any account changes before trying again; I haven't retried this request."
              : failure === "quota" || failure === "budget" || isUsageLimitError(error) || /active quota\/outage cooldown/.test(why)
              ? "I can't answer right now: the AI model I use here has reached its usage limit or is unavailable. If you asked me to change something, check it before trying again; I haven't retried this request."
              : "I couldn't confirm the result. Check any account changes before trying again; I haven't retried this request.");
          } finally { clearTimeout(timer); }
        }).catch(() => { /* Persistence failed: restart recovery marks it unknown. Never dispatch it again. */ })
          .finally(() => this.queued.delete(id));
      }
      json(res, 202, { id: row.id, status: row.status }); return;
    }
    if (req.method === "POST" && path === "/api/cancel") {
      const value = await parse(req);
      if (typeof value.id !== "string" || !this.options.requests.cancel(value.id)) throw new HttpError(409, "That message has already started");
      this.queued.delete(value.id);
      json(res, 200, { ok: true }); return;
    }
    if (req.method === "POST" && path === "/api/news/feedback") {
      if (!this.options.rateStory) throw new HttpError(503, "News is not available on this Flyd host");
      const value = await parse(req);
      const { n, url, verdict, reason } = value;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || typeof url !== "string" || !url || (verdict !== "more" && verdict !== "less")) throw new HttpError(400, "Invalid news feedback");
      if (reason !== undefined && (typeof reason !== "string" ||
        !["wrong-topic","repeat","not-new","too-shallow","bad-source","interesting","surprising","already-knew"].includes(reason)))
        throw new HttpError(400, "Invalid news feedback reason");
      if (!this.options.rateStory({ n, url, verdict, ...(reason ? { reason } : {}) })) throw new HttpError(409, "That story is no longer in today's news; refresh and try again");
      json(res, 200, { ok: true, verdict }); return;
    }
    if (req.method === "POST" && path === "/api/transcribe") {
      if (!this.options.transcribe) throw new HttpError(503, "Voice is not configured yet");
      if (this.recording) throw new HttpError(429, "Voice transcription is already running");
      if (req.headers["content-type"] !== "application/octet-stream") throw new HttpError(415, "Expected 24 kHz mono PCM16 audio");
      this.recording = true;
      try {
        const pcm = await body(req, 60 * 24000 * 2);
        if (pcm.length < 1600 || pcm.length % 2) throw new HttpError(400, "No speech captured");
        json(res, 200, { text: await this.options.transcribe(pcm) });
      } finally { this.recording = false; }
      return;
    }
    if (req.method === "POST" && path === "/api/mail") {
      if (!this.options.mail) throw new HttpError(503, "Mail is not connected on this Flyd host yet");
      if (this.mailBusy) throw new HttpError(429, "A mail request is still running. Wait for its result.");
      this.mailBusy = true;
      try {
        const value = await parse(req);
        if (typeof value.action !== "string" || !["accounts", "inbox", "search", "read", "save", "drafts"].includes(value.action) || !value.input || typeof value.input !== "object" || Array.isArray(value.input)) throw new HttpError(400, "Invalid mail action");
        json(res, 200, { result: await this.options.mail(value.action, value.input as Record<string, unknown>) });
      } finally { this.mailBusy = false; }
      return;
    }
    if (req.method === "POST" && path === "/api/whatsapp") {
      if (!this.options.whatsapp) throw new HttpError(503, "Accounts are not enabled on this Flyd host yet");
      if (this.peopleBusy) throw new HttpError(429, "Another account action is running; check its result first");
      this.peopleBusy = true;
      try {
      const value = await parse(req);
      if (typeof value.name !== "string" || !["whatsapp_status", "whatsapp_search", "whatsapp_read", "whatsapp_draft", "whatsapp_send"].includes(value.name) || !value.input || typeof value.input !== "object" || Array.isArray(value.input)) throw new HttpError(400, "Invalid account action");
      json(res, 200, { result: await this.options.whatsapp(value.name, value.input as Record<string, unknown>) });
      }
      finally { this.peopleBusy = false; }
      return;
    }
    throw new HttpError(404, "Not found");
  }
}

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acquireMobileOwner } from "./owner.js";
import { MobileAuth } from "./auth.js";
import { connectPhone, disconnectPhone } from "./companion.js";
import { readMobilePeople } from "./people.js";
import type { MobileServer } from "./server.js";
import { listMeetingPrep, readMeetingPrepChat } from "../runtime/meeting-prep.js";
import { renderMarkdown as renderMeetingCard } from "../conversation-view/markdown.js";
import { NOTICED_KINDS, noticedView } from "../runtime/noticed.js";
import { pushKeys, subscribe } from "./push.js";

/** Flyd's own posts in the lasting conversation, as phone cards, newest 20. */
function readMobilePosts(): Array<{ id: string; text: string; html: string; status: string; at: string; kind: "noticed"; said: string; seen: boolean }> {
  const { posts } = noticedView();
  return posts.slice(0, 20).reverse().map((post) => ({
    id: `noticed:${post.id}`, text: NOTICED_KINDS[post.kind], html: renderMeetingCard(post.text), status: "ready", at: post.at,
    kind: "noticed" as const, said: post.text.replace(/\s+/g, " ").slice(0, 200), seen: Boolean(post.seenAt),
  }));
}

/** The phone's server with its real runtime, for a host of its own or beside the desktop on the Mac. */
export async function createMobileServer({ origin, hostLabel }: { origin: string; hostLabel?: string }): Promise<{ server: MobileServer; close: () => Promise<void> }> {
  const { FLYD_DIR } = await import("../lib/config.js");
  const auth = new MobileAuth(join(FLYD_DIR, "mobile"));
  const [{ IntelligenceEventStore }, { MobileRequests }, { MobileServer: Server }, { respondToConversation }] = await Promise.all([
    import("../intelligence/event-store.js"), import("./requests.js"), import("./server.js"), import("../runtime/conversation-responder.js"),
  ]);
  const accounts = process.env.FLYD_MOBILE_ACCOUNTS === "1", voice = process.env.FLYD_MOBILE_VOICE === "1";
  if (voice && !process.env.OPENAI_API_KEY) throw new Error("Mobile voice needs OPENAI_API_KEY, separately from any non-OpenAI chat key");
  const { chatModelChain, resolveModelConnection } = await import("../lib/config.js");
  resolveModelConnection(chatModelChain()[0]);
  const db = new IntelligenceEventStore(), requests = new MobileRequests(db);
  const mail = accounts ? new (await import("./mail.js")).MobileMail(db) : undefined;
  const scout = await import("../council/scout.js");
  const decisions = process.env.FLYD_DECISION_LOOP === "1" && process.env.FLYD_MOBILE_DECISIONS === "1"
    ? await import("./decision-offers.js") : undefined;
  const { readBuildCommit } = await import("../runtime/delivery-evidence.js");
  const server = new Server({
    origin, auth, requests, hostLabel, people: readMobilePeople, buildCommit: readBuildCommit(fileURLToPath(new URL("../..", import.meta.url))),
    ...(decisions ? { decisionCards: decisions.mobileDecisionCards, decide: decisions.mobileDecisionAction,
      decisionReceipt: decisions.mobileDecisionReceipt } : {}),
    // A canonical-owner's Google meeting attempts also appear in mobile Flyd chat.
    // On a separate remote host with no synchronized authority, this is empty rather than fake.
    meetingCards: () => {
      try {
        const rows = new Map(listMeetingPrep().map(row => [row.key, row]));
        return readMeetingPrepChat("conversation").flatMap(message => {
          const key = message.id.replace(/^meeting-prep:/, "");
          const row = rows.get(key);
          if (!row) return [];
          return [{
            id: message.id, text: row.key === "setup" ? "Google Calendar preparation" : "Meeting prep: " + row.title,
            html: renderMeetingCard(message.text), status: row.status, at: message.timestamp ?? row.createdAt,
            kind: "meeting" as const, ...(row.target ? { target: row.target } : {}),
          }];
        });
      } catch { return []; }
    },
    // What Flyd raised unprompted in his main conversation, with a reply in place and a receipt once shown.
    // On a separate remote host with no copy of this Mac's conversation, this is empty rather than fake.
    posts: () => readMobilePosts(),
    // Alerts only where the watch that sends them runs: this Mac's own Core. A host of its own has no watch yet.
    ...(process.platform === "darwin" && process.env.FLYD_MOBILE_PUSH !== "0" ? { push: {
      info: () => { const state = pushKeys(); return { key: state.publicKey, on: state.subscriptions.length > 0 }; },
      subscribe: (subscription: { endpoint: string; p256dh: string; auth: string }) => { subscribe(subscription); },
    } } : {}),
    seen: (ids: string[]) => { void import("../watch/reach.js").then(({ markSeen }) => markSeen(ids)); },
    // Today's news with the desktop's more/less: a local preference write, no tool or outward action.
    news: () => {
      const edition = scout.latestEdition();
      return edition ? { date: edition.date, items: edition.items.map(({ n, title, url, source, why, kind, evidenceUrls, evidenceStatus, updatedFrom, evidenceSnippets, evidenceCheckedAt }) => ({ n, title, url, source, why, kind, evidenceUrls, evidenceStatus, updatedFrom, evidenceSnippets, evidenceCheckedAt })) } : null;
    },
    rateStory: ({ n, url, verdict, reason }) => scout.latestEdition()?.items.find((item) => item.n === n)?.url === url && Boolean(scout.recordScoutFeedback(n, verdict, scout.scoutDir(), new Date(), reason as Parameters<typeof scout.recordScoutFeedback>[4])),
    ...(mail ? { mail: (action: string, input: Record<string, unknown>) => mail.run(action, input) } : {}),
    answer: (message, history, id, askUser, signal) => respondToConversation({
      surface: "mobile", mobileAccounts: accounts,
      sessionId: "mobile", turnNumber: requests.list().findIndex(row => row.id === id) + 1,
      message, history, memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => {}, askUser, signal,
    }),
    ...(accounts ? { whatsapp: async (name: string, input: Record<string, unknown>) => {
      const { runWhatsAppTool } = await import("../connectors/whatsapp-tools.js");
      return runWhatsAppTool(name, input);
    } } : {}),
    ...(voice ? { transcribe: async (pcm: Buffer): Promise<string> => {
      const { transcribeBufferedAudio } = await import("../transcription.js");
      let text: string | undefined, error: string | undefined;
      await transcribeBufferedAudio([pcm], { send: raw => {
        const result = JSON.parse(String(raw));
        if (result.type === "complete") text = result.text;
        if (result.type === "error") error = result.message;
      } }, { kind: "conversation" }, AbortSignal.timeout(50_000));
      if (error || text === undefined) throw new Error("Voice transcription unavailable");
      return text;
    } } : {}),
  });
  const close = async (): Promise<void> => {
    await server.close();
    if (accounts) { const { whatsappClient } = await import("../connectors/whatsapp.js"); whatsappClient().stop(); }
    db.close();
  };
  return { server, close };
}

/** Separate adapter entry; no Rails, desktop Core launcher or FirstMate startup. */
export async function runMobile(args: string[] = []): Promise<void> {
  process.umask(0o077);
  const dir = join(homedir(), ".flyd");
  if (process.env.FLYD_DIR && resolve(process.env.FLYD_DIR) !== dir) {
    throw new Error("Mobile service requires FLYD_DIR=$HOME/.flyd while legacy home paths are being consolidated. Use a dedicated service user/home.");
  }
  process.env.FLYD_DIR = dir;
  const { FLYD_DIR } = await import("../lib/config.js");
  if (resolve(FLYD_DIR) !== dir) throw new Error("A cached Flyd configuration points at another state directory; launch the mobile entry in a fresh process");
  const privateDir = join(dir, "mobile"), auth = new MobileAuth(privateDir);
  const action = args[0] ?? "serve";
  const pairMinutes = action === "pair" && args.length === 2 && /^\d+$/.test(args[1]!) ? Number(args[1]) : undefined;
  if ((args.length > 1 && pairMinutes === undefined) || !["serve", "pair", "revoke", "connect", "disconnect"].includes(action)) throw new Error("Usage: flyd mobile [connect|disconnect|serve|pair [minutes]|revoke]");
  if (action === "pair") { const minutes = pairMinutes ?? 10; const code = auth.pair(minutes); console.log(`Pairing code (one use, expires in ${minutes} minutes):\n${code}`); return; }
  if (action === "revoke") { auth.revokeAll(); console.log("All mobile sessions and pairing codes revoked."); return; }
  if (action === "connect") {
    const { origin: phone } = connectPhone(dir);
    console.log(`Phone access is on, for your Tailscale devices only.\nOpen ${phone} on the phone once Flyd on this Mac has restarted.\nPairing code (one use, expires in 10 minutes):\n${auth.pair()}`);
    return;
  }
  if (action === "disconnect") { disconnectPhone(dir); console.log("Phone access is off. Restart Flyd to close the phone server."); return; }
  const origin = process.env.FLYD_MOBILE_ORIGIN;
  if (!origin) throw new Error("Set FLYD_MOBILE_ORIGIN to your exact HTTPS origin");
  const port = Number(process.env.FLYD_MOBILE_PORT ?? 4819);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid FLYD_MOBILE_PORT");
  // Refuse a competing local desktop Core before taking ownership.
  const activeCore = await fetch("http://127.0.0.1:4815/health", { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
  if (activeCore) throw new Error("Flyd is already running on this machine. Run `flyd mobile connect` to open it to your phone.");
  const releaseOwner = acquireMobileOwner(dir);
  let close: (() => Promise<void>) | undefined;
  try {
    const mobile = await createMobileServer({ origin, hostLabel: process.env.FLYD_MOBILE_HOST_LABEL?.trim() });
    const { server } = mobile;
    close = mobile.close;
    await server.listen(port);
    console.log(`Flyd mobile listening privately on 127.0.0.1:${port}; HTTPS origin ${origin}`);
    await new Promise<void>(done => {
      const stop = () => { process.off("SIGINT", stop); process.off("SIGTERM", stop); done(); };
      process.on("SIGINT", stop); process.on("SIGTERM", stop);
    });
  } finally {
    try { await close?.(); } finally { releaseOwner(); }
  }
}
// Node names the module by its real path, and the service starts it through the release symlink.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMobile(process.argv.slice(2)).catch(error => { console.error(`Flyd mobile: ${error instanceof Error ? error.message : "could not start"}`); process.exitCode = 1; });
}

// Reach: a message counts as told only when some surface confirms it showed. It is written into his main
// conversation (so the window, the phone page and his reply all see it), then climbs: the window if it is open on
// that conversation, the Flyd app's island if it is listening, and with the app closed the Mac's own notification
// centre. Not confirmed anywhere, it stays unheard: the speak-first job nudges it again, and the next look leads with it.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import type { GeorgeKind } from "../lib/reaches-george.js";
import { changeNoticed, type NoticedPost } from "../runtime/noticed.js";
import { changeWatch, type Surface } from "./loops.js";

export interface ReachDeps {
  path?: string;
  session?: () => Promise<string | undefined>;
  windowOpen?: (session: string) => boolean;
  /** The screened notification path: the app's island when it listens, otherwise the fallback below. */
  notify?: (title: string, line: string, kind: GeorgeKind) => Promise<"shown" | string>;
  /** He has not touched the Mac for a while: the phone is where he is. */
  away?: () => Promise<boolean>;
  /** A push alert to his phone; how many phones took it. */
  push?: (line: string, tag: string) => Promise<number>;
}

/** Away from the Mac: no keyboard or mouse for five minutes (the system's own idle counter; no permission). */
export function macAway(thresholdMs = 5 * 60_000): Promise<boolean> {
  if (process.platform !== "darwin" || process.env.VITEST) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile("/usr/sbin/ioreg", ["-c", "IOHIDSystem", "-d", "4"], { timeout: 5_000, maxBuffer: 4_000_000 }, (error, stdout) => {
      const idle = /"HIDIdleTime" = (\d+)/.exec(String(stdout ?? ""))?.[1];
      resolve(!error && idle !== undefined && Number(idle) / 1e6 > thresholdMs);
    });
  });
}

/** One notification in the Mac's notification centre, with the Flyd app closed. No new permission: macOS's own notifier. */
export function macSystemNotify(title: string, line: string): Promise<boolean> {
  if (process.platform !== "darwin" || process.env.VITEST || process.env.FLYD_NO_NOTIFY === "1") return Promise.resolve(false);
  return new Promise((resolve) => {
    // The words are arguments, never script: nothing in them can run.
    execFile("/usr/bin/osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title.slice(0, 80), line.slice(0, 220)],
      { timeout: 10_000 }, (error) => resolve(!error));
  });
}

export const postId = (key: string, at: string): string => createHash("sha256").update(`${key}|${at}`).digest("hex").slice(0, 16);

async function lastingSession(): Promise<string | undefined> {
  const [{ FlydDesk }, { LASTING_SESSION }] = await Promise.all([import("../conversation-view/flyd-desk.js"), import("../conversation-view/window-presence.js")]);
  return new FlydDesk({ answer: async () => "" }).historySessions().find((session) => LASTING_SESSION.test(session.id))?.id;
}

async function defaultNotify(title: string, line: string, kind: GeorgeKind): Promise<string> {
  const { deliverNotification } = await import("../runtime/agenda.js");
  return deliverNotification(title, line, kind, undefined, { once: true, fallback: macSystemNotify });
}

/** Says one post: written to the chat first, so nothing is lost if every surface fails, then shown where he is. */
export async function say(post: Omit<NoticedPost, "id" | "at" | "session" | "unheard">, kind: GeorgeKind, now: Date, deps: ReachDeps = {}): Promise<{ post: NoticedPost; confirmed: Surface | null; pushed: boolean }> {
  const session = await (deps.session ?? lastingSession)().catch(() => undefined);
  const said: NoticedPost = { ...post, id: postId(post.key, now.toISOString()), at: now.toISOString(), ...(session ? { session } : {}), unheard: true };
  changeNoticed((state) => ({ ...state, posts: [...state.posts, said] }), deps.path);
  let confirmed: Surface | null = null;
  const open = deps.windowOpen ?? (await import("../conversation-view/window-presence.js")).windowOpen;
  let pushed = false;
  if (session && open(session)) confirmed = "window";
  else {
    const line = post.text.split("\n").find((part) => part.trim()) ?? post.text;
    // Away from the Mac, his phone first. A push is not yet "seen": that waits for the phone page's receipt (markSeen).
    if (await (deps.away ?? macAway)().catch(() => false)) {
      const push = deps.push ?? (async (text: string, tag: string) => (await import("../mobile/push.js")).sendPush(text, { tag }));
      pushed = await push(line, said.id).catch(() => 0) > 0;
    }
    if (!pushed) {
      const outcome = await (deps.notify ?? defaultNotify)("Flyd", line, kind).catch(() => "undelivered");
      if (outcome === "shown") confirmed = "mac";
    }
  }
  if (confirmed) {
    changeNoticed((state) => ({ ...state, posts: state.posts.map((item) => { if (item.id !== said.id) return item; const { unheard: _unheard, ...heard } = item; return heard; }) }), deps.path);
    const { unheard: _unheard, ...heard } = said;
    return { post: heard, confirmed, pushed };
  }
  return { post: said, confirmed, pushed };
}

/** The phone showed these posts ("noticed:<id>"): they are heard, and the loops they spoke for count as told on the phone. */
export function markSeen(ids: readonly string[], deps: { path?: string; dir?: string; now?: Date } = {}): number {
  const wanted = new Set(ids.map((id) => id.replace(/^noticed:/, "")));
  const at = (deps.now ?? new Date()).toISOString();
  let marked = 0;
  changeNoticed((state) => ({ ...state, posts: state.posts.map((post) => {
    if (!wanted.has(post.id) || post.seenAt) return post;
    marked++;
    const { unheard: _unheard, ...heard } = post;
    return { ...heard, seenAt: at };
  }) }), deps.path);
  if (marked) {
    changeWatch((state) => ({ ...state, loops: state.loops.map((loop) => loop.said.some((said) => wanted.has(said.postId) && !said.confirmed)
      ? { ...loop, said: loop.said.map((said) => wanted.has(said.postId) && !said.confirmed ? { ...said, confirmed: "phone" as const } : said) } : loop) }), deps.dir);
  }
  return marked;
}

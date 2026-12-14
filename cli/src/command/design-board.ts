import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, copyFileSync, cpSync, existsSync, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, writeSync } from "node:fs";
import { join } from "node:path";
import { LIESEL_LOCAL_ORIGIN, lieselCommand, startLiesel } from "../conversation-view/liesel.js";

// Every lab lands on a Liesel board, where George reviews: each version is a frame shown at desktop,
// iPad and phone size, he pins notes on any of them, and he can mark one as final. Before this a lab
// was only a card in his column, so nothing was ever picked or built. Flyd listens to the board the
// way an agent does (Liesel's own poll): a final becomes a build of that version, and notes become the
// next round, both through the lab's usual follow-up path (command/followup.ts).

export interface LabBoard {
  /** The board on this Mac: http://127.0.0.1:4747/board/<key>. */
  url: string;
  key: string;
  /** The board's folder: board.json beside a copy of each version's page. */
  dir: string;
  /** He ended the board's session; nothing more comes from it. */
  ended?: boolean;
}

/** Runs the liesel CLI with arguments; resolves with what it printed. Injectable for tests. */
export type LieselCli = (args: string[]) => Promise<string>;

/** Liesel's CLI, run with Core's own node: a GUI launch has no PATH to find one. */
export const runLieselCli: LieselCli = (args) => {
  if (process.env.VITEST) return Promise.reject(new Error("no real Liesel under vitest"));
  const { cwd } = lieselCommand();
  const script = join(cwd, "bin", "liesel.js");
  if (!existsSync(script)) return Promise.reject(new Error(`Liesel is not at ${cwd}`));
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [script, ...args], { cwd, timeout: 90_000, maxBuffer: 1 << 20, env: { ...process.env, BROWSER: "none" } }, (error, stdout, stderr) => {
      if (error) reject(new Error(`liesel ${args[0]} ${args[1] ?? ""} failed: ${(stderr || stdout || error.message).trim().slice(0, 300)}`));
      else resolve(`${stdout}\n${stderr}`);
    });
  });
};

/** Whether anything answers on Liesel's port. */
async function lieselAnswers(): Promise<boolean> {
  try {
    const response = await fetch(`${LIESEL_LOCAL_ORIGIN}/`, { signal: AbortSignal.timeout(1500), redirect: "manual" });
    await response.body?.cancel().catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/** Starts Liesel the way Flyd's board opener does (on the phone's address too) when nothing answers yet. */
export async function ensureLiesel(waitMs = 20_000): Promise<void> {
  if (process.env.VITEST || await lieselAnswers()) return;
  startLiesel();
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (await lieselAnswers()) return;
  }
  throw new Error("Liesel did not start");
}

const BOARD_URL = /https?:\/\/[^\s"'<>]+\/board\/([A-Za-z0-9_-]{6,64})/;

function boardFiles(dir: string): string[] {
  try {
    const board = JSON.parse(readFileSync(join(dir, "board.json"), "utf8")) as { items?: Array<{ file?: string }> };
    return (board.items ?? []).map((item) => String(item.file ?? ""));
  } catch {
    return [];
  }
}

export interface BoardInput {
  /** The lab's folder, holding v<n>.html and img/. */
  labDir: string;
  /** The board's name, as George sees it. */
  name: string;
  versions: Array<{ n: number; name: string }>;
  /** The Creative Director's words, posted on the board beside the frames. */
  note?: string;
}

/**
 * Puts a lab on a board: a copy of each version's page (and the pictures it uses) in the lab's
 * board/ folder, one frame per version labelled "V2 · Name", opened without taking over his screen.
 * Safe to run again: a version already on the board is not added twice.
 */
export async function putLabOnBoard(input: BoardInput, cli: LieselCli = runLieselCli, ready: () => Promise<void> = ensureLiesel): Promise<LabBoard> {
  const dir = join(input.labDir, "board");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const images = join(input.labDir, "img");
  if (existsSync(images)) cpSync(images, join(dir, "img"), { recursive: true });
  await ready();
  // Opened first: Liesel names a board only when it creates it, and frames added to an open board appear on it.
  const opened = await cli(["board", "open", dir, "--name", input.name.slice(0, 80), "--no-open"]);
  const key = BOARD_URL.exec(opened)?.[1];
  if (!key) throw new Error("Liesel opened the board but did not say where it is");
  const onBoard = boardFiles(dir);
  for (const version of input.versions) {
    const file = `v${version.n}.html`;
    copyFileSync(join(input.labDir, file), join(dir, file));
    if (!onBoard.includes(file)) await cli(["board", "add", dir, join(dir, file), "--label", `V${version.n} · ${version.name}`]);
  }
  if (input.note?.trim()) await cli(["reply", dir, "--agent-reply", input.note.trim().slice(0, 1500)]).catch(() => undefined);
  return { url: `${LIESEL_LOCAL_ORIGIN}/board/${key}`, key, dir };
}

/** One message from the board, as Liesel's poll hands it over. */
export interface BoardPrompt {
  prompt: string;
  uid?: string;
  prompt_id?: string;
  item?: { id: string; label?: string };
  pin?: { number: number; excerpt?: string };
  thread?: string;
}

/** What George did on a board: marked a version final, and/or pinned notes. Pure. */
export interface BoardFeedback {
  /** The version he marked final, by number. */
  final?: number;
  /** His notes, each with the version and spot it is on. */
  notes: string[];
  /** Ids of the board messages this covers, for a stable follow-up id. */
  ids: string[];
}

const FINAL = /chosen as final/i;

export function readBoardFeedback(prompts: BoardPrompt[]): BoardFeedback {
  let final: number | undefined;
  const notes: string[] = [];
  for (const prompt of prompts) {
    const text = String(prompt.prompt ?? "").trim();
    const item = prompt.item?.id ?? /\(item ([^,)]+)/.exec(text)?.[1] ?? "";
    const version = Number(/^v(\d+)/i.exec(item)?.[1]);
    if (FINAL.test(text)) {
      if (Number.isFinite(version)) final = version;
      continue;
    }
    if (!text) continue;
    const where = [prompt.item?.label || (Number.isFinite(version) ? `V${version}` : ""), prompt.pin?.excerpt ? `on "${prompt.pin.excerpt}"` : ""].filter(Boolean).join(" ");
    notes.push(where ? `${where}: ${text}` : text);
  }
  return { ...(final !== undefined ? { final } : {}), notes, ids: prompts.map((prompt) => prompt.prompt_id || prompt.uid || "").filter(Boolean) };
}

/** Called with what George sent from a board; resolves with the line posted back on the board. */
export type BoardHandler = (feedback: BoardFeedback) => Promise<string>;

export interface BoardWatch {
  runId: string;
  board: LabBoard;
  /** The lab's folder, where what arrives is kept before it is acted on. */
  labDir: string;
  onFeedback: BoardHandler;
  onEnded?: () => void;
}

export interface PollAnswer {
  status?: string;
  code?: string;
  prompts?: BoardPrompt[];
  session_ended?: boolean;
  delivery_id?: string;
  artifact_failures?: unknown[];
}

/** Refuse old, destructive Liesel servers BEFORE asking them for feedback. */
export async function pollBoard(dir: string, signal: AbortSignal): Promise<PollAnswer> {
  const capability = await fetch(`${LIESEL_LOCAL_ORIGIN}/api/feedback/capabilities`, {
    signal, cache: "no-store",
  });
  if (!capability.ok || (await capability.json() as { lease_ack?: boolean }).lease_ack !== true) {
    throw new Error("Liesel needs an upgrade for durable board feedback");
  }
  const file = realpathSync(join(dir, "board.json"));
  const response = await fetch(`${LIESEL_LOCAL_ORIGIN}/api/poll?${new URLSearchParams({
    file, owner: "Flyd", delivery: "lease",
  })}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error(`Liesel feedback poll failed (${response.status})`);
  const answer = await response.json() as PollAnswer;
  if (answer.status === "feedback" && !/^[a-f0-9]{48}$/.test(answer.delivery_id ?? "")) {
    throw new Error("Liesel returned feedback without a durable delivery ID");
  }
  return answer;
}

/** Call only after the exact leased payload has been flushed to the lab journal. */
export async function ackBoard(dir: string, deliveryId: string, signal: AbortSignal): Promise<void> {
  if (!/^[a-f0-9]{48}$/.test(deliveryId)) throw new Error("Invalid Liesel feedback delivery ID");
  const file = realpathSync(join(dir, "board.json"));
  const response = await fetch(`${LIESEL_LOCAL_ORIGIN}/api/feedback/ack`, {
    method: "POST", signal, cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file, delivery_id: deliveryId }),
  });
  if (!response.ok || (await response.json() as { status?: string }).status !== "acknowledged") {
    throw new Error(`Liesel did not confirm feedback receipt (${response.status})`);
  }
}

/**
 * What a board handed over, kept until it has been acted on and answered.
 *
 * Liesel's poll is destructive: once its response is written the notes are gone from Liesel's queue, and it
 * has no acknowledgement to wait for (liesel `src/server.js`: `takeFeedback`, restored only when the response
 * could not be written). So from the moment a poll answers, the lab's folder is the only place the notes
 * exist. Each delivery is written and flushed to `board-feedback.jsonl` before anything acts on it, and what
 * became of it goes to `board-feedback-settled.jsonl`. A delivery with no "replied" line is unfinished, and
 * is taken up again whenever the board is listened to, including after Core restarts.
 *
 * What this cannot recover: a Core that dies after Liesel answered but before the delivery was flushed to
 * disk. On the board those notes show as seen and never answered.
 */
export interface FeedbackReceipt {
  /** The same for the same notes, so a delivery that arrives twice is one piece of work. */
  id: string;
  at: string;
  prompts: BoardPrompt[];
  /** Lease ID survives Flyd restarts and must be ACKed before acting. */
  deliveryId?: string;
}

interface SettledLine { id: string; at: string; state: "handled" | "replied" | "failed" | "abandoned"; line?: string; error?: string }

/** How a delivery stands: what to post back once it was handled, how often handling or posting failed. */
interface ReceiptState { receipt: FeedbackReceipt; line?: string; replied: boolean; abandoned: boolean; failures: number; replyFailures: number }

/** Writes one line and flushes it to disk; throws when it could not. */
export type JournalAppend = (file: string, line: string) => void;

export const durableAppend: JournalAppend = (file, line) => {
  const fd = openSync(file, "a+", 0o600);
  try {
    // A line a crash cut short has no newline: start on a fresh one, or this record is glued to it and lost.
    const { size } = fstatSync(fd);
    const last = Buffer.alloc(1);
    const torn = size > 0 && readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 0x0a;
    writeSync(fd, torn ? `\n${line}` : line);
    fsyncSync(fd);
  } finally { closeSync(fd); }
};

/** Tries at handling a delivery, and at posting its answer, before Flyd says plainly that it could not. */
export const FEEDBACK_ATTEMPTS = 3;

const RECEIVED = "board-feedback.jsonl";
const SETTLED = "board-feedback-settled.jsonl";

function jsonLines<T>(file: string): T[] {
  let text: string;
  try { text = readFileSync(file, "utf8"); } catch { return []; }
  // A line cut short by a crash is not a record.
  return text.split("\n").flatMap((line) => { try { return line.trim() ? [JSON.parse(line) as T] : []; } catch { return []; } });
}

/** The id of a delivery: from its notes' own ids when every note has one, else from its words and the moment it came. */
export function receiptId(runId: string, prompts: BoardPrompt[], at: string): string {
  const ids = prompts.map((prompt) => prompt.prompt_id || prompt.uid || "");
  const key = ids.every(Boolean) ? [...ids].sort().join(",") : `${at}\0${JSON.stringify(prompts)}`;
  return createHash("sha256").update(`${runId}\0${key}`).digest("hex").slice(0, 32);
}

/** Every delivery on record for a lab and how each stands, oldest first. Lines from before deliveries had ids are history only. */
export function feedbackStates(labDir: string): ReceiptState[] {
  const states = new Map<string, ReceiptState>();
  for (const receipt of jsonLines<Partial<FeedbackReceipt>>(join(labDir, RECEIVED))) {
    if (typeof receipt.id !== "string" || !Array.isArray(receipt.prompts) || states.has(receipt.id)) continue;
    states.set(receipt.id, { receipt: receipt as FeedbackReceipt, replied: false, abandoned: false, failures: 0, replyFailures: 0 });
  }
  for (const settled of jsonLines<SettledLine>(join(labDir, SETTLED))) {
    const state = states.get(settled.id);
    if (!state) continue;
    if (settled.state === "handled") state.line = settled.line ?? "";
    else if (settled.state === "replied") state.replied = true;
    else if (settled.state === "abandoned") state.abandoned = true;
    else if (state.line === undefined) state.failures += 1;
    else state.replyFailures += 1;
  }
  return [...states.values()];
}

/** Latest durable delivery state, safe to project into the owned design card. */
export function boardDeliveryHealth(labDir: string): { status: string; detail: string } | null {
  const lines = jsonLines<{ status?: string; detail?: string }>(join(labDir, "board-feedback-health.jsonl"));
  const latest = lines.at(-1);
  return latest && typeof latest.status === "string" && typeof latest.detail === "string"
    ? { status: latest.status.slice(0, 40), detail: latest.detail.slice(0, 180) } : null;
}

/**
 * Keeps one poll open per board Flyd is listening to. What arrives is flushed to the lab's
 * board-feedback.jsonl before anything acts on it, then handed to the lab's handler, and the
 * handler's line is posted back on the board. Anything left unfinished is taken up again first.
 */
export class BoardWatcher {
  private readonly open = new Map<string, AbortController>();
  /** The last listening loop per lab. A new one waits for it to end, so two never act on the same notes at once. */
  private readonly loops = new Map<string, Promise<void>>();
  private readonly health = new Map<string, string>();

  constructor(private readonly options: {
    poll?: typeof pollBoard; ack?: typeof ackBoard;
    cli?: LieselCli; retryMs?: number; append?: JournalAppend;
  } = {}) {}

  private report(watch: BoardWatch, status: string, detail: string): void {
    if (this.health.get(watch.runId) === status) return;
    this.health.set(watch.runId, status);
    this.write(watch, "board-feedback-health.jsonl", {
      status, detail: detail.slice(0, 180), at: new Date().toISOString(),
    });
  }

  watching(): string[] {
    return [...this.open.keys()];
  }

  /** Watches every board in `watches` not already watched, and stops watching any no longer listed. */
  sync(watches: BoardWatch[]): void {
    const wanted = new Set(watches.map((watch) => watch.runId));
    for (const [runId, controller] of this.open) if (!wanted.has(runId)) { controller.abort(); this.open.delete(runId); }
    for (const watch of watches) if (!this.open.has(watch.runId)) this.listen(watch);
  }

  stop(): void {
    for (const controller of this.open.values()) controller.abort();
    this.open.clear();
  }

  private write(watch: BoardWatch, file: string, record: unknown): boolean {
    try {
      (this.options.append ?? durableAppend)(join(watch.labDir, file), `${JSON.stringify(record)}\n`);
      return true;
    } catch (error) {
      console.warn(`[design-board] could not write ${file} for ${watch.runId}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /**
   * Acts on one delivery and posts the answer, each step recorded once it is done. Stops at the first step
   * that fails and leaves the rest for the next pass; returns whether the delivery is finished.
   */
  private async settle(watch: BoardWatch, state: ReceiptState, signal: AbortSignal): Promise<boolean> {
    const { receipt } = state;
    const cli = this.options.cli ?? runLieselCli;
    const stamp = (line: Omit<SettledLine, "id" | "at">) => this.write(watch, SETTLED, { id: receipt.id, at: new Date().toISOString(), ...line });
    if (state.line === undefined) {
      const feedback = readBoardFeedback(receipt.prompts);
      // Notes with no id of their own are still one piece of work: the delivery's id stands in.
      if (!feedback.ids.length) feedback.ids = [receipt.id];
      try {
        state.line = await watch.onFeedback(feedback);
      } catch (error) {
        if (signal.aborted) return false;
        const why = error instanceof Error ? error.message : String(error);
        state.failures += 1;
        stamp({ state: "failed", error: why.slice(0, 300) });
        if (state.failures < FEEDBACK_ATTEMPTS) return false;
        // Out of tries: he is told plainly, and the notes stay on record in the lab's folder.
        state.line = `I couldn't act on that: ${why}`;
      }
      // Recorded even if listening was stopped meanwhile: the work was done, and whoever listens next must not do it again.
      stamp({ state: "handled", line: state.line });
      if (signal.aborted) return false;
    }
    try {
      await cli(["reply", watch.board.dir, "--agent-reply", state.line]);
    } catch (error) {
      if (signal.aborted) return false;
      state.replyFailures += 1;
      stamp({ state: "failed", error: `reply: ${(error instanceof Error ? error.message : String(error)).slice(0, 280)}` });
      // The work itself was done; only the line on the board is missing. Stop trying after a few goes.
      if (state.replyFailures >= FEEDBACK_ATTEMPTS) { state.abandoned = true; stamp({ state: "abandoned" }); return true; }
      return false;
    }
    // Recorded even if listening was stopped meanwhile, or the next listener would post the same line again.
    state.replied = true;
    stamp({ state: "replied" });
    return true;
  }

  private listen(watch: BoardWatch): void {
    const controller = new AbortController();
    const { signal } = controller;
    this.open.set(watch.runId, controller);
    const poll = this.options.poll ?? pollBoard;
    const ack = this.options.ack ?? ackBoard;
    const retryMs = this.options.retryMs ?? 60_000;
    // A wait ends at once when listening is stopped, so a new listener for the same board is not kept behind it.
    const pause = (ms: number) => new Promise<void>((resolve) => {
      if (signal.aborted) { resolve(); return; }
      const timer = setTimeout(done, ms); timer.unref?.();
      function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
      signal.addEventListener("abort", done, { once: true });
    });
    const pending: ReceiptState[] = [];
    const known = new Set<string>();
    // Every unfinished delivery is worked until it is finished. A step that fails is tried again after a
    // pause, and `settle` gives up on a step after FEEDBACK_ATTEMPTS, so this always ends. New notes wait in
    // Liesel meanwhile: asking for more before the last ones are dealt with would only stack them up.
    const work = async () => {
      while (pending.length && !signal.aborted) {
        for (const state of [...pending]) {
          if (signal.aborted) return;
          if (await this.settle(watch, state, signal)) pending.splice(pending.indexOf(state), 1);
        }
        if (pending.length && !signal.aborted) await pause(retryMs);
      }
    };
    const before = this.loops.get(watch.runId);
    const loop = (async () => {
      await before?.catch(() => undefined);
      if (signal.aborted) return;
      // Deliveries not yet finished, oldest first: those a previous Core left behind, then this one's.
      const onRecord = feedbackStates(watch.labDir);
      pending.push(...onRecord.filter((state) => !state.replied && !state.abandoned));
      for (const state of onRecord) known.add(state.receipt.id);
      // On a restart, ACK a journaled lease before replaying its work. If
      // Liesel is offline the payload stays there and work does not race ACK.
      for (const state of onRecord) {
        // Settled receipts cannot be re-ACKed after a later lease completed.
        if (!state.receipt.deliveryId || state.replied || state.abandoned) continue;
        while (!signal.aborted) {
          try {
            await ack(watch.board.dir, state.receipt.deliveryId, signal);
            this.report(watch, "ready", "Liesel feedback journaled and acknowledged");
            break;
          } catch (error) {
            this.report(watch, "ack_retry", error instanceof Error ? error.message : String(error));
            await pause(retryMs);
          }
        }
      }
      while (!signal.aborted) {
        await work();
        if (signal.aborted) break;
        let answer: PollAnswer;
        try {
          answer = await poll(watch.board.dir, signal);
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          this.report(watch, detail.includes("needs an upgrade") ? "requires_upgrade" : "offline", detail);
          if (!signal.aborted) await pause(retryMs);
          continue;
        }
        if (signal.aborted) break;
        if (answer.code) { await pause(retryMs); continue; }
        if (answer.status === "feedback" && answer.prompts?.length) {
          const at = new Date().toISOString();
          const receipt: FeedbackReceipt = {
            id: answer.delivery_id
              ? createHash("sha256").update(`${watch.runId}\0${answer.delivery_id}`).digest("hex").slice(0, 32)
              : receiptId(watch.runId, answer.prompts, at),
            at, prompts: answer.prompts,
            ...(answer.delivery_id ? { deliveryId: answer.delivery_id } : {}),
          };
          // Duplicate lease after lost ACK: the original journal, not a new run.
          if (!known.has(receipt.id)) {
            // Fail closed on ENOSPC: Liesel still owns this unacked payload.
            if (!this.write(watch, RECEIVED, receipt)) {
              this.report(watch, "journal_blocked", "Feedback remains with Liesel; Flyd could not persist it");
              await pause(retryMs);
              continue;
            }
            known.add(receipt.id);
            pending.push({ receipt, replied: false, abandoned: false, failures: 0, replyFailures: 0 });
          }
          if (answer.delivery_id) {
            // Retry this exact ACK before handling *any* journaled note. Going
            // around the poll loop on ACK failure would process pending work
            // without confirmation, or take later feedback out of order.
            while (!signal.aborted) {
              try {
                await ack(watch.board.dir, answer.delivery_id, signal);
                this.report(watch, "ready", "Liesel feedback journaled and acknowledged");
                break;
              } catch (error) {
                this.report(watch, "ack_retry", error instanceof Error ? error.message : String(error));
                await pause(retryMs);
              }
            }
            if (signal.aborted) break;
          } else {
            // Test/legacy injected polls have no durable delivery guarantee.
            this.report(watch, "legacy_unconfirmed", "No server receipt; crash-safe feedback cannot be guaranteed");
          }
          await work();
          if (signal.aborted) break;
        } else if (answer.status === "feedback" && answer.delivery_id) {
          // Fatal render errors have no human notes; record the failure rather
          // than inventing an annotation or silently looping the same lease.
          const saved = this.write(watch, "board-feedback-health.jsonl", {
            status: "render_failed", detail: "Liesel reported an artifact failure",
            at: new Date().toISOString(), failures: answer.artifact_failures ?? [],
          });
          if (!saved) { await pause(retryMs); continue; }
          try { await ack(watch.board.dir, answer.delivery_id, signal); }
          catch { await pause(retryMs); continue; }
        }
        if (answer.session_ended || answer.status === "ended") {
          watch.onEnded?.();
          break;
        }
        if (answer.status !== "feedback") await pause(1_000);
      }
      if (this.open.get(watch.runId) === controller) this.open.delete(watch.runId);
    })();
    this.loops.set(watch.runId, loop);
    void loop.finally(() => { if (this.loops.get(watch.runId) === loop) this.loops.delete(watch.runId); });
  }
}

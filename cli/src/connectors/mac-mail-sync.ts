// Keeps Flyd's local copy of Mail filling and current while Core runs, only while George's Mac Mail switch is on.
// Small, paced slices so the first fill of a large mailbox spreads over a few hours instead of heating the Mac.
// Logs counts and plain reasons only, never mail.

import { blockedReason, syncMacMailArchive, type SyncOptions } from "./mac-mail-archive.js";
import { macMailEnabled } from "./mac-mail.js";

/** How often new mail is picked up. */
const INTERVAL_MS = 10 * 60 * 1000;
/** First look after Core starts, once the rest of startup has settled. */
const FIRST_MS = 2 * 60 * 1000;
/** Work per slice: at most this long, then rest until the next one. */
const SLICE_MS = 20 * 1000;

let timer: NodeJS.Timeout | undefined;
let running = false;
let lastProblem = "";

/** One slice; true when mail is still waiting to be copied. */
export async function macMailSyncTick(options: SyncOptions = {}, enabled: () => boolean = macMailEnabled): Promise<boolean> {
  if (running || !enabled()) return false;
  running = true;
  try {
    const result = await syncMacMailArchive({ budgetMs: SLICE_MS, batch: 50, pauseMs: 250, stop: () => !enabled(), ...options });
    lastProblem = "";
    if (!result.busy && (result.added || result.removed)) {
      console.log(`[Flyd Core] Mail copy: ${result.added} added, ${result.removed} removed, ${result.pending} still to copy`);
    }
    return !result.busy && result.pending > 0;
  } catch (error) {
    const problem = blockedReason(error);
    if (problem !== lastProblem) console.warn(`[Flyd Core] Mail copy paused: ${problem}`);
    lastProblem = problem;
    return false;
  } finally {
    running = false;
  }
}

function schedule(ms: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    // While the first fill is under way, come back sooner than the usual interval.
    void macMailSyncTick().then((more) => { if (timer) schedule(more ? 2 * 60 * 1000 : INTERVAL_MS); });
  }, ms);
  timer.unref?.();
}

export function startMacMailSync(): void {
  if (timer || process.env.VITEST || process.platform !== "darwin") return;
  schedule(FIRST_MS);
}

export function stopMacMailSync(): void {
  if (timer) clearTimeout(timer);
  timer = undefined;
}

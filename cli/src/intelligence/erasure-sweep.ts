import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "./event-store.js";
import type { DomainMessage, DomainRun } from "../command/types.js";
import { ERASED_WORDS } from "../command/entourage/responsibilities.js";

// Chat erasure, after the event store has nulled the chat source's own payloads: the places outside the spine this
// sweep scrubs of chat words, in order. Turn receipts and the window's reply summaries and readings
// (view/summaries.json, view/interpretations.json) are scrubbed too. The Librarian runs it before it reads
// anything to curate; the agenda tick runs it on every pass. A source's pending erasure_sweeps rows are completed
// only once every step for it succeeded, so a failed step is tried again on the next pass. Every step is safe to
// repeat and runs again on every pass while a tombstone stands, which also catches a copy written back late.
//
// Erasure scrubs: records become empty shells or are deleted, never merely hidden by their readers.

/** A copy of erased words Flyd cannot remove, because another program owns where it is kept. */
export interface OutsideCopy {
  place: string;
  count: number;
  why: string;
}

export interface ErasureSweepResult {
  /** The chat erasure swept, when there is one. */
  erasedAt?: string;
  /** Records scrubbed or deleted by this pass, by step. */
  removed: Record<string, number>;
  /** Running work asked to stop by this pass. */
  stopped: { runs: number; jobs: number };
  /** Runs whose stop note could not be sent yet; each pass tries again. The words are gone either way. */
  stopPending: number;
  outsideCopies: OutsideCopy[];
  /** erasure_sweeps rows this pass completed. */
  completed: number;
  /** Steps that failed, by name; their source's rows stay pending. */
  failed: string[];
}

export interface ErasureSweepOptions {
  journalDir?: string;
  /** Sends a run's stop note (command/messages.ts sendRunMessage); a stand-in in tests. */
  send?: (input: { run: DomainRun; kind: "cancel"; body: string; from: "flyd"; idempotencyKey: string }) => Promise<{ delivered: boolean }>;
  /** Fails the named step, for tests of a failed sweep. */
  failStep?: string;
  /** Ends the pass right after the named step, as a crash would, for tests of a sweep cut short. */
  crashAfter?: string;
}

interface ChatSweep {
  erasedAt: string;
  store: IntelligenceEventStore;
  options: ErasureSweepOptions;
  /** Objective ids scrubbed or due to be, filled by the first step. */
  objectives: Set<string>;
  /** Run ids scrubbed or due to be, filled by the first step. */
  runs: Set<string>;
  /** Background job ids working for those runs (a run's specialists), filled by the first step. */
  jobs: Set<string>;
  stopped: { runs: number; jobs: number };
  stopPending: number;
  firstmateRuns: number;
}

/** The note asking a scrubbed run's staff to stop. */
export const STOP_NOTE = "Stop this work. George erased the conversation it came from, so its request is withdrawn and nothing more should be done or sent back for it.";
const STOP_KEY = "source-erased";

const CHAT_SURFACES = ["chat", "view"];

/**
 * Runs carrying words from chat: those of a chat Objective; follow-ups of such a run; and, with no Objective, runs
 * from before the erasure that George asked for in chat or the window, or Flyd notes carrying his words. Unattended
 * work also says source "chat" (every knowledge run does), so a background run is chat only through its Objective
 * or its parent.
 */
function chatRun(run: DomainRun, sweep: ChatSweep): boolean {
  const request = run.request;
  if (request.objectiveId) return sweep.objectives.has(request.objectiveId);
  if (request.parentRequestId && sweep.runs.has(request.parentRequestId)) return true;
  if (run.createdAt > sweep.erasedAt) return false;
  if (request.carriesGeorgesWords) return true;
  return CHAT_SURFACES.includes(request.source ?? "") && !request.background;
}

function erasedRun(run: DomainRun, at: string): DomainRun {
  const { objectiveId, source } = run.request;
  const status = run.status === "completed" || run.status === "cancelled" ? run.status : "cancelled";
  const stops = (run.messages ?? []).filter((message) => message.kind === "cancel" && message.body === STOP_NOTE);
  return {
    id: run.id, owner: run.owner, status, createdAt: run.createdAt, updatedAt: at,
    request: {
      id: run.request.id, domain: run.request.domain, originalMessage: ERASED_WORDS, intendedOutcome: "", doneWhen: [],
      createdAt: run.request.createdAt, ...(objectiveId ? { objectiveId } : {}), ...(source ? { source } : {}),
      ...(run.request.parentRequestId ? { parentRequestId: run.request.parentRequestId } : {}),
      ...(run.request.carriesGeorgesWords ? { carriesGeorgesWords: true } : {}),
      ...(run.request.background ? { background: true } : {}),
    },
    ...(run.specialists?.length ? { specialists: run.specialists.map(({ role, jobId }) => ({ role, jobId })) } : {}),
    transport: { kind: run.transport.kind, requestId: run.transport.requestId, ...(run.transport.externalId ? { externalId: run.transport.externalId } : {}), ...(run.transport.replyCursor ? { replyCursor: run.transport.replyCursor } : {}) },
    ...(stops.length ? { messages: stops } : {}),
    report: { state: "quiet", status, since: run.report?.state === "quiet" && run.report.status === status ? run.report.since : at, at: run.report?.state === "quiet" && run.report.status === status ? run.report.at : at },
    closedBy: { by: "george", reason: "Source erased", evidenceRefs: [], at: run.closedBy?.reason === "Source erased" ? run.closedBy.at : at },
  };
}

/** Staff a stop note can reach (command/messages.ts sendRunMessage); other staff only see the run cancelled. */
function stoppable(run: DomainRun): boolean {
  return (run.request.domain === "coding" && run.transport.kind === "firstmate") || (run.request.domain === "knowledge" && run.owner === "Librarian");
}

/** Whether the run still needs its staff told to stop: it was open when scrubbed and the note has not gone. */
function owesStop(run: DomainRun): boolean {
  return (run.messages ?? []).some((message) => message.kind === "cancel" && message.body === STOP_NOTE && !message.deliveredAt);
}

type Step = { name: string; run: (sweep: ChatSweep) => Promise<number> | number };

/**
 * The chat steps, in order. The first only finds what is to be swept. The window's copies go next, then the event
 * store's derived reports, because the window and the report readers show those records as they are kept. A scrubbed
 * Objective keeps its id, origin and time, and a scrubbed run the ids and flags that select it, so a pass cut short anywhere finds every descendant again on the next one.
 */
const CHAT_STEPS: Step[] = [
  {
    name: "find erased work",
    run: async (sweep) => {
      const [{ chatObjectivesErasedBy }, { listDomainRuns }] = await Promise.all([
        import("../command/entourage/responsibilities.js"), import("../command/store.js"),
      ]);
      for (const objective of chatObjectivesErasedBy(sweep.erasedAt)) sweep.objectives.add(objective.id);
      const runs = listDomainRuns().filter((run) => run?.id && run.request && run.transport);
      // A follow-up is chat through its parent, which may be listed after it: repeat until nothing more is found.
      for (let found = true; found;) {
        found = false;
        for (const run of runs) {
          if (sweep.runs.has(run.id) || !chatRun(run, sweep)) continue;
          sweep.runs.add(run.id);
          found = true;
        }
      }
      for (const run of runs) {
        if (sweep.runs.has(run.id)) for (const specialist of run.specialists ?? []) sweep.jobs.add(specialist.jobId);
      }
      return 0;
    },
  },
  {
    name: "conversation window asks",
    run: async (sweep) => (await import("../conversation-view/flyd-desk.js")).purgeChatErasedAsks(sweep.erasedAt),
  },
  {
    name: "messages Flyd raised",
    run: async (sweep) => (await import("../runtime/noticed.js")).purgeNoticedBefore(sweep.erasedAt),
  },
  {
    // The watch's loops quote what he said he would do, and its words sense remembers when it first saw them.
    name: "things the watch kept from his words",
    run: async (sweep) => (await import("../watch/loops.js")).purgeWordsBefore(sweep.erasedAt),
  },
  {
    // Hash keys are not privacy: derived summary/interpretation VALUES can
    // reproduce the erased user's words even after the event spine is cleared.
    name: "view caches",
    run: async () => (await import("../conversation-view/chat-cache-erasure.js")).purgeErasedChatViewCaches(),
  },
  {
    name: "deferred answers",
    run: async (sweep) => (await import("../conversation-view/deferred-answer.js")).purgeChatErasedDeferredAnswers(sweep.erasedAt, sweep.runs),
  },
  {
    // The Liesel board is served from the same lab's board/ directory, whose
    // HTML and image copies otherwise outlive Objective/report erasure.
    // Repeat every pass to catch late writers; fail the sweep if bytes remain.
    name: "design lab artifacts",
    run: async (sweep) => {
      const { readDomainRun } = await import("../command/store.js");
      const { labDir, DESIGN_MATE } = await import("../command/design-mate.js");
      let removed = 0;
      for (const id of sweep.runs) {
        const run = readDomainRun(id);
        if (run?.owner !== DESIGN_MATE || run.request.domain !== "creative") continue;
        const folder = labDir(id);
        if (!existsSync(folder)) continue;
        rmSync(folder, { recursive: true, force: true });
        if (existsSync(folder)) throw new Error("An erased Design Mate lab remained accessible.");
        removed++;
      }
      return removed;
    },
  },
  {
    // cos.report and work-learning events of each Objective; the objectives step repeats it harmlessly.
    name: "objective reports",
    run: (sweep) => sweep.store.retractObjectiveDerivedEvidence([...sweep.objectives]),
  },
  {
    name: "journal",
    run: async (sweep) => (await import("../council/journal.js")).purgeLegacyJournalBefore(sweep.erasedAt, sweep.options.journalDir),
  },
  {
    name: "terminal conversation copies",
    run: async (sweep) => {
      const { purgeLegacyTerminalConversationCopies } = await import("../runtime/conversation-memory.js");
      return (await purgeLegacyTerminalConversationCopies(sweep.erasedAt)).files;
    },
  },
  {
    // Deleted generated files must also leave QMD's indexed content and vectors, once per erasure.
    name: "memory index",
    run: async (sweep) => {
      if (process.env.VITEST) return 0;
      const receiptPath = join(FLYD_DIR, "council", "memory-index-erasure.json");
      let synced = "";
      try { synced = String((JSON.parse(readFileSync(receiptPath, "utf8")) as { erasedAt?: unknown }).erasedAt ?? ""); }
      catch { /* First reconciliation. */ }
      if (synced === sweep.erasedAt) return 0;
      const { reconcileErasedMemoryIndexes } = await import("../lib/qmd.js");
      const result = await reconcileErasedMemoryIndexes();
      mkdirSync(dirname(receiptPath), { recursive: true, mode: 0o700 });
      writeFileSync(receiptPath, JSON.stringify({ erasedAt: sweep.erasedAt, removed: result.removed, updatedAt: new Date().toISOString() }) + "\n", { encoding: "utf8", mode: 0o600 });
      return result.removed;
    },
  },
  {
    name: "standing work",
    run: async (sweep) => {
      const [{ purgeChatErasedResponsibilities }, { purgeChatErasedProposals }, { purgeChatErasedEntourageMessages }, { purgeChatErasedRenderReceipts }] = await Promise.all([
        import("../command/entourage/responsibilities.js"),
        import("../command/entourage/proposals.js"),
        import("../conversation-view/entourage-chat.js"),
        import("../conversation-view/render-receipts.js"),
      ]);
      const [{ purgeChatErasedLandingTurns }, { readObjective }] = await Promise.all([
        import("../command/cos/landing-turn.js"), import("../command/cos/objectives.js"),
      ]);
      return purgeChatErasedResponsibilities() + purgeChatErasedProposals(sweep.erasedAt) + purgeChatErasedEntourageMessages(sweep.erasedAt)
        + purgeChatErasedRenderReceipts(sweep.erasedAt)
        + purgeChatErasedLandingTurns(sweep.erasedAt, (id) => { try { return readObjective(id)?.createdAt; } catch { return undefined; } });
    },
  },
  {
    name: "domain runs",
    run: async (sweep) => {
      const { listDomainRuns, mutateDomainRun } = await import("../command/store.js");
      const { messageId } = await import("../command/messages.js");
      let count = 0;
      for (const run of listDomainRuns()) {
        if (!sweep.runs.has(run.id)) continue;
        if (run.transport.kind === "firstmate") sweep.firstmateRuns++;
        mutateDomainRun(run.id, (current) => {
          if (!current) return null;
          const at = new Date().toISOString();
          const shell = erasedRun(current, current.updatedAt);
          const open = current.status !== "completed" && current.status !== "cancelled";
          // The stop note is kept before it is sent, so a pass cut short between the two still sends it.
          const stop: DomainMessage | undefined = open && stoppable(current) && !shell.messages?.length
            ? { id: messageId(current, "cancel", STOP_NOTE, STOP_KEY), kind: "cancel", body: STOP_NOTE, at, from: "flyd" } : undefined;
          const { revision: _revision, ...kept } = current;
          if (!stop && JSON.stringify(shell) === JSON.stringify(kept)) return null;
          count++;
          return { ...erasedRun(current, at), ...(stop ? { messages: [stop] } : {}) };
        });
      }
      return count;
    },
  },
  {
    // A note that cannot be sent yet (FirstMate not running) stays owed on the run and goes on a later pass. It does
    // not hold the sweep open: no words remain to remove.
    name: "stop running work",
    run: async (sweep) => {
      const { listDomainRuns } = await import("../command/store.js");
      const send = sweep.options.send ?? (await import("../command/messages.js")).sendRunMessage;
      for (const run of listDomainRuns().filter((item) => sweep.runs.has(item.id) && owesStop(item))) {
        // The scrubbed run is what is sent: the note carries no request or outcome words.
        const outcome = await send({ run, kind: "cancel", body: STOP_NOTE, from: "flyd", idempotencyKey: STOP_KEY })
          .catch(() => ({ delivered: false }));
        if (outcome.delivered) sweep.stopped.runs++;
        else sweep.stopPending++;
      }
      return 0;
    },
  },
  {
    name: "background jobs",
    run: async (sweep) => {
      const { scrubErasedJobs } = await import("../runtime/background-jobs.js");
      const { scrubbed, stopped } = scrubErasedJobs((job) => sweep.jobs.has(job.id) || (job.contract.objectiveId
        ? sweep.objectives.has(job.contract.objectiveId)
        : !job.contract.background && job.startedAt <= sweep.erasedAt));
      sweep.stopped.jobs += stopped;
      return scrubbed;
    },
  },
  {
    // deliverJob filed each finished job's task and result in the agenda inbox; the jobs step left their shells.
    name: "agenda inbox",
    run: async () => {
      const [{ listJobs, ERASED_JOB }, { dropInboxItems }] = await Promise.all([import("../runtime/background-jobs.js"), import("../runtime/agenda.js")]);
      return dropInboxItems(new Set(listJobs().filter((job) => job.contract.task === ERASED_JOB).map((job) => `job-${job.id}`)));
    },
  },
  {
    name: "crew tasks",
    // With the Chief of Staff off, chat dispatches crew work directly, with no Objective (runtime/assistant-tools.ts).
    run: async (sweep) => (await import("../crew/crew.js")).scrubErasedTasks((task) => task.objectiveId
      ? sweep.objectives.has(task.objectiveId)
      : task.source === "chat" && task.createdAt <= sweep.erasedAt),
  },
  {
    // Self-review keeps what George was shown and what he asked: chat replies and his words (journal turns, window
    // asks), job results (agenda entries, notifications), status lines and relays under replies, and run notices
    // (domain:<run>, chosen by run alone: a swept run's notice may be written after the erasure). Self-improvement
    // reads them.
    name: "self-review",
    run: async (sweep) => (await import("../council/reply-review.js")).purgeSelfReviewRows((row) => {
      const source = row.source ?? "";
      if (source.startsWith("domain:")) return sweep.runs.has(source.slice("domain:".length));
      if (!row.at || row.at > sweep.erasedAt) return false;
      return Boolean(row.asked) || /^(journal:|ask:|agenda:|notification|notify|status|relay)/.test(source);
    }),
  },
  {
    // Also retracts each Objective's cos.report and work-learning events from the event store.
    name: "objectives",
    run: async (sweep) => (await import("../command/entourage/responsibilities.js")).purgeChatErasedObjectives(sweep.erasedAt),
  },
];

/**
 * Sweeps the copies of erased chat words. Returns what it removed, what it asked to stop, and the copies only another
 * program can remove. Never throws for a failed step: the step is named in `failed` and tried again next pass.
 */
export async function sweepErasures(options: ErasureSweepOptions = {}): Promise<ErasureSweepResult> {
  const result: ErasureSweepResult = { removed: {}, stopped: { runs: 0, jobs: 0 }, stopPending: 0, outsideCopies: [], completed: 0, failed: [] };
  if (!existsSync(defaultIntelligenceDbPath())) return result;
  const store = new IntelligenceEventStore();
  try {
    const erasedAt = store.latestTombstone("chat.cognition")?.erasedAt;
    if (!erasedAt) return result;
    result.erasedAt = erasedAt;
    const sweep: ChatSweep = { erasedAt, store, options, objectives: new Set(), runs: new Set(), jobs: new Set(), stopped: result.stopped, stopPending: 0, firstmateRuns: 0 };
    for (const step of CHAT_STEPS) {
      try {
        if (options.failStep === step.name) throw new Error(`${step.name} failed`);
        const count = await step.run(sweep);
        if (count) result.removed[step.name] = count;
      } catch (error) {
        result.failed.push(step.name);
        console.warn(`[erasure] ${step.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (options.crashAfter === step.name) return result;
    }
    result.stopPending = sweep.stopPending;
    if (sweep.firstmateRuns) {
      result.outsideCopies.push({
        place: "FirstMate inbox", count: sweep.firstmateRuns,
        why: "FirstMate keeps its own copy of each request it was sent; Flyd asked it to stop that work but cannot delete its notes",
      });
    }
    const pending = store.pendingSweeps("chat.cognition").length;
    if (pending && !result.failed.length) {
      // Only now, once every copy is gone, are the bytes worth compacting away; then the rows close.
      try {
        if (options.failStep === "event store bytes") throw new Error("event store bytes failed");
        store.compactErasedContent();
        result.completed = store.completeSourceSweeps("chat.cognition");
      } catch (error) {
        result.failed.push("event store bytes");
        console.warn(`[erasure] event store bytes: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return result;
  } finally { store.close(); }
}

/** One line for the agenda's log; undefined when the pass changed nothing. */
export function describeSweep(result: ErasureSweepResult): string | undefined {
  const removed = Object.entries(result.removed).map(([name, count]) => `${count} ${name}`);
  const parts = [
    ...(removed.length ? [`scrubbed ${removed.join(", ")}`] : []),
    ...(result.stopped.runs || result.stopped.jobs ? [`asked ${result.stopped.runs} runs and ${result.stopped.jobs} jobs to stop`] : []),
    ...(result.stopPending ? [`${result.stopPending} stop notes still to send`] : []),
    ...(result.completed ? [`closed ${result.completed} erasure sweeps`] : []),
    ...(result.failed.length ? [`will retry ${result.failed.join(", ")}`] : []),
  ];
  if (!parts.length) return undefined;
  const outside = result.outsideCopies.map((copy) => `${copy.count} in ${copy.place}`);
  return `Chat erasure: ${parts.join("; ")}${outside.length ? `; copies Flyd cannot remove: ${outside.join(", ")}` : ""}`;
}

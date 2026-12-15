import type { ObjectiveOutcome } from "../cos/outcome.js";

/**
 * A lead's working notebook for one standing responsibility: what it is watching,
 * the open threads it is carrying, and what it has already tried. Work state and
 * evidence references only; understanding of George stays in Memory 2.0.
 */
export type ThreadState = "open" | "acting" | "waiting_george" | "closed";

export interface ThreadAttempt { objectiveId: string; outcome: ObjectiveOutcome; at: string }

export interface NotebookThread {
  id: string;
  /** Deterministic identity of the thing being tracked, e.g. `ci:<repo>:<workflowId>`. */
  key: string;
  title: string;
  state: ThreadState;
  evidenceRefs: string[];
  attempts: ThreadAttempt[];
  /** The objective currently working on this thread, if any. */
  activeObjectiveId?: string;
  /** Prepared fix branch (FirstMate threads). Never the default branch. */
  branch?: string;
  /** Last signal facts for the thread, small and source-derived. */
  data?: Record<string, unknown>;
  opened: string;
  updated: string;
  /** Why it closed, in one line. */
  closedReason?: string;
}

export interface Notebook {
  threads: NotebookThread[];
  lastRound?: { at: string; revision: string; decision: string };
  nextRoundAt?: string;
  /** Round objectives opened today (George's local day), for the daily cap. */
  today?: { day: string; opened: number };
}

export const MAX_OPEN_THREADS = 20;
const MAX_CLOSED_THREADS = 20;
const MAX_ATTEMPTS = 5;

export function emptyNotebook(): Notebook { return { threads: [] }; }

export function openThreads(notebook: Notebook | undefined): NotebookThread[] {
  return (notebook?.threads ?? []).filter((thread) => thread.state !== "closed");
}

export function threadByKey(notebook: Notebook | undefined, key: string): NotebookThread | undefined {
  return openThreads(notebook).find((thread) => thread.key === key);
}

function trim(threads: NotebookThread[]): NotebookThread[] {
  const open = threads.filter((thread) => thread.state !== "closed");
  const closed = threads.filter((thread) => thread.state === "closed")
    .sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, MAX_CLOSED_THREADS);
  // Over the open cap, the oldest untouched thread closes rather than silently vanishing.
  const sorted = open.sort((a, b) => a.updated.localeCompare(b.updated));
  const overflow = sorted.length > MAX_OPEN_THREADS ? sorted.slice(0, sorted.length - MAX_OPEN_THREADS) : [];
  return [
    ...sorted.slice(overflow.length),
    ...overflow.map((thread) => ({ ...thread, state: "closed" as const, closedReason: "Superseded by newer threads." })),
    ...closed,
  ];
}

export function upsertThread(notebook: Notebook, input: {
  id: string; key: string; title: string; evidenceRefs: string[]; data?: Record<string, unknown>;
}, now: Date): { notebook: Notebook; thread: NotebookThread } {
  const at = now.toISOString();
  const existing = threadByKey(notebook, input.key);
  const thread: NotebookThread = existing
    ? { ...existing, title: input.title.slice(0, 200), updated: at,
        evidenceRefs: [...new Set([...existing.evidenceRefs, ...input.evidenceRefs])].slice(-12),
        ...(input.data ? { data: input.data } : {}) }
    : { id: input.id, key: input.key, title: input.title.slice(0, 200), state: "open", attempts: [],
        evidenceRefs: input.evidenceRefs.slice(-12), opened: at, updated: at, ...(input.data ? { data: input.data } : {}) };
  const threads = trim([...notebook.threads.filter((item) => item.id !== thread.id), thread]);
  return { notebook: { ...notebook, threads }, thread };
}

export function changeThread(notebook: Notebook, id: string, change: (thread: NotebookThread) => NotebookThread, now: Date): Notebook {
  return { ...notebook, threads: trim(notebook.threads.map((thread) => thread.id === id ? { ...change(thread), updated: now.toISOString() } : thread)) };
}

export function closeThread(notebook: Notebook, id: string, reason: string, now: Date): Notebook {
  return changeThread(notebook, id, (thread) => ({ ...thread, state: "closed", activeObjectiveId: undefined, closedReason: reason.slice(0, 200) }), now);
}

export function recordAttempt(thread: NotebookThread, attempt: ThreadAttempt): NotebookThread {
  const others = thread.attempts.filter((item) => item.objectiveId !== attempt.objectiveId);
  return { ...thread, attempts: [...others, attempt].slice(-MAX_ATTEMPTS) };
}

/** Finished attempts that did not reach verified success. */
export function failedAttempts(thread: NotebookThread): number {
  return thread.attempts.filter((item) => item.outcome !== "open" && item.outcome !== "verified" && item.outcome !== "delivered").length;
}

/** Plain lines for status replies, intake continuity and the round judge. */
export function notebookLines(notebook: Notebook | undefined, limit = 6): string[] {
  const open = openThreads(notebook).sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, limit);
  return open.map((thread) => {
    const tried = thread.attempts.length ? "; tried " + thread.attempts.map((item) => item.outcome).join(", ") : "";
    const branch = thread.branch ? "; branch " + thread.branch : "";
    return "- " + thread.title + " (" + thread.state.replace("_", " ") + tried + branch + ")";
  });
}

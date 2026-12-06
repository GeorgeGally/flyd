import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, watch } from "node:fs";
import { join } from "node:path";

/** In-process wake hints only. Canonical CoS and domain state on disk is the authority. */
export type WorkChange = { kind: "objective" | "domain-run"; id: string };
const events = new EventEmitter();
events.setMaxListeners(50);

export function signalWorkChange(change: WorkChange): void {
  events.emit("changed", change);
}
export function onWorkChange(listener: (change: WorkChange) => void): () => void {
  events.on("changed", listener);
  return () => events.off("changed", listener);
}


/**
 * Cross-process wake *hint*: independent CLI/worker processes do not share
 * the EventEmitter. Observe the canonical stores' atomic JSON renames, and
 * only wake for materially different source state. A missed fs.watch event is
 * always recovered by scheduler startup and the existing 15s sweep.
 *
 * No payload from the watcher grants authority or executes work: CoS must
 * re-read and verify its Objective/run under existing locks.
 */
export function watchPersistedWorkChanges(wake: () => void,
  dir: string): () => void {
  const tracked = new Map<string, string>();
  const watchers: Array<{ close(): void }> = [];
  for (const kind of ["objectives", "runs"] as const) {
    const folder = join(dir, kind);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const fingerprint = (name: string): string | null => {
      try {
        const value = JSON.parse(readFileSync(join(folder, name), "utf8")) as Record<string, any>;
        return JSON.stringify(kind === "objectives"
          ? [
              value.status, value.briefRevision, value.waitingOn?.reportId,
              value.finalOutcome?.reportId, value.pendingReport?.id,
              value.pendingCorrections?.length,
              (value.plan ?? []).map((run: Record<string, any>) =>
                [run.key, run.state, run.ref, run.reviewed, run.validFor]),
            ]
          : [
              value.status, value.request?.objectiveId,
              value.result, value.failure,
              (value.messages ?? []).map((item: Record<string, any>) =>
                [item.id, item.kind, item.deliveredAt]),
            ]);
      } catch { return null; }
    };
    try {
      const watcher = watch(folder, (_event, filename) => {
        const name = filename?.toString();
        if (!name || !/^[a-zA-Z0-9._:-]+\.json$/.test(name)) return;
        const next = fingerprint(name);
        if (next === null) return; // Incomplete/removed file cannot dispatch.
        const key = kind + ":" + name;
        if (tracked.get(key) === next) return;
        tracked.set(key, next);
        // Memory only. This is no ledger; a lost event has a poll fallback.
        if (tracked.size > 4096) tracked.delete(tracked.keys().next().value!);
        wake();
      });
      watcher.on("error", () => { /* 15s reconciliation remains safe. */ });
      watchers.push(watcher);
    } catch { /* Unsupported/unavailable watcher leaves normal polling intact. */ }
  }
  return () => { for (const watcher of watchers) watcher.close(); };
}

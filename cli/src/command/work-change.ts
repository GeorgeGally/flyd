import { EventEmitter } from "node:events";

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

import { createHash } from "node:crypto";
import { FirstmateDomainTransport } from "./firstmate.js";
import { commitDomainRun, listDomainRuns } from "./store.js";
import { isSettled } from "./run-state.js";
import type { DomainId, DomainMessage, DomainMessageKind, DomainRun } from "./types.js";

export function activeDomainRuns(domain?: DomainId): DomainRun[] {
  // Flyd's own notes to the staff are not work George's corrections could be about.
  return listDomainRuns().filter((run) => !isSettled(run.status) && run.request.source !== "flyd" && (!domain || run.request.domain === domain));
}

export function messageId(run: Pick<DomainRun, "id">, kind: DomainMessageKind, body: string, idempotencyKey?: string): string {
  const source = `${run.id}\0${kind}\0${body.trim()}`;
  // Preserve legacy message IDs; a scoped correction revision gets its own receipt.
  const digest = createHash("sha256").update(idempotencyKey === undefined ? source : `${source}\0${idempotencyKey}`).digest("hex").slice(0, 20);
  return `${run.id}:${kind}:${digest}`;
}

export interface DomainMessageOutcome {
  delivered: boolean;
  run?: DomainRun;
  reason?: "no_active_run" | "ambiguous_active_runs" | "unsupported_domain" | "delivery_failed";
  error?: string;
}

export async function sendDomainMessage(input: {
  domain: DomainId;
  kind: DomainMessageKind;
  body: string;
  transport?: FirstmateDomainTransport;
}): Promise<DomainMessageOutcome> {
  const body = input.body.trim();
  if (!body) return { delivered: false, reason: "delivery_failed", error: "Empty domain message" };
  const candidates = activeDomainRuns(input.domain);
  if (candidates.length === 0) return { delivered: false, reason: "no_active_run" };
  if (candidates.length !== 1) return { delivered: false, reason: "ambiguous_active_runs" };
  return sendRunMessage({ run: candidates[0]!, kind: input.kind, body, ...(input.transport ? { transport: input.transport } : {}) });
}

/** Delivers one message to a known run's domain boss, once. */
export async function sendRunMessage(input: {
  run: DomainRun;
  kind: DomainMessageKind;
  body: string;
  from?: "flyd";
  idempotencyKey?: string;
  transport?: FirstmateDomainTransport;
}): Promise<DomainMessageOutcome> {
  const { run } = input;
  const body = input.body.trim();
  if (!body) return { delivered: false, reason: "delivery_failed", error: "Empty domain message" };
  const id = messageId(run, input.kind, body, input.idempotencyKey);
  if (run.messages?.some((message) => message.id === id && message.deliveredAt)) return { delivered: true, run };

  const firstmate = run.request.domain === "coding" && run.transport.kind === "firstmate";
  const librarian = run.request.domain === "knowledge" && run.owner === "Librarian";
  if (!firstmate && !librarian) return { delivered: false, run, reason: "unsupported_domain" };

  const pending: DomainMessage = { id, kind: input.kind, body, at: new Date().toISOString(), ...(input.from ? { from: input.from } : {}) };
  // Each write applies only its own change to the run as it is now (command/store.ts), so a message another
  // process added meanwhile survives.
  const withPending = commitDomainRun(run, {
    ...run,
    messages: [...(run.messages ?? []).filter((message) => message.id !== id), pending],
    ...(input.kind !== "comment" ? { updatedAt: pending.at } : {}),
  });

  if (firstmate) {
    try {
      const receipt = await (input.transport ?? new FirstmateDomainTransport()).sendMessage(run, pending);
      const delivered: DomainMessage = { ...pending, deliveredAt: new Date().toISOString(), externalId: receipt.externalId };
      const next: DomainRun = {
        ...withPending,
        messages: withPending.messages!.map((message) => message.id === id ? delivered : message),
        ...(input.kind !== "comment" ? { updatedAt: delivered.deliveredAt! } : {}),
        // A cancel ends the run; one Flyd sent itself (`from`) still takes a finished result that comes in later.
        ...(input.kind === "cancel" ? { status: "cancelled" as const } : {}),
      };
      return { delivered: true, run: commitDomainRun(withPending, next) };
    } catch (error) {
      return { delivered: false, run: withPending, reason: "delivery_failed", error: error instanceof Error ? error.message : String(error) };
    }
  }

  // Native bosses consume durable messages from the DomainRun on their next
  // manager wake. This is still lossless, but is not a live specialist interrupt.
  const delivered: DomainMessage = { ...pending, deliveredAt: new Date().toISOString() };
  const next = { ...withPending, messages: withPending.messages!.map((message) => message.id === id ? delivered : message), ...(input.kind !== "comment" ? { updatedAt: delivered.deliveredAt! } : {}) };
  return { delivered: true, run: commitDomainRun(withPending, next) };
}

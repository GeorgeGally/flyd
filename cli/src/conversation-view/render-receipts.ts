import { createHash } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { commandDir, withFileLock, writeJsonFile } from "../command/store.js";
import { listObjectives } from "../command/cos/objectives.js";
import { CHAT_ERASED_SURFACES } from "../command/entourage/responsibilities.js";
import type { ConversationMessage } from "./types.js";

/**
 * Evidence from this server's authorized, foreground conversation client.
 * Rendering is neither reading nor a permission grant. Source state remains
 * authoritative, and the server revalidates it on every ACK.
 *
 * The receipt is compact metadata only; no report text or source payload
 * is replicated into a second user-memory/task database.
 */
export interface RenderReceipt {
  sessionId: string;
  messageId: string;
  revision: string;
  client: "desktop-view";
  renderedAt: string;
}
const SESSION = /^(?:conversation|window:[A-Za-z0-9-]{8,64})$/;
const MESSAGE = /^(?:cos:offer:|cos:outcome:|meeting-prep:)/;

export function renderRevision(message: Pick<ConversationMessage, "id" | "text" | "timestamp">): string {
  return createHash("sha256").update(JSON.stringify([
    message.id, message.text, message.timestamp ?? "",
  ])).digest("hex").slice(0, 32);
}

function receiptPath(sessionId: string, messageId: string, dir = commandDir()): string {
  const identity = createHash("sha256").update(JSON.stringify([sessionId, messageId])).digest("hex");
  return join(dir, "delivery", "rendered", identity + ".json");
}

/** Called only after token+origin verification and re-reading live authorized source. */
export function recordRenderReceipt(receipt: RenderReceipt, dir = commandDir()): boolean {
  if (!SESSION.test(receipt.sessionId) || !MESSAGE.test(receipt.messageId) ||
      !/^[a-f0-9]{32}$/.test(receipt.revision) ||
      receipt.client !== "desktop-view" ||
      !Number.isFinite(Date.parse(receipt.renderedAt))) return false;
  const path = receiptPath(receipt.sessionId, receipt.messageId, dir);
  return withFileLock(path, () => {
    if (readRenderReceipt(receipt.sessionId, receipt.messageId, dir)?.revision === receipt.revision) return true;
    writeJsonFile(path, receipt);
    return true;
  });
}

export function readRenderReceipt(sessionId: string, messageId: string,
  dir = commandDir()): RenderReceipt | null {
  if (!SESSION.test(sessionId) || !MESSAGE.test(messageId)) return null;
  const path = receiptPath(sessionId, messageId, dir);
  if (!existsSync(path)) return null;
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as RenderReceipt;
    return value.sessionId === sessionId && value.messageId === messageId &&
      /^[a-f0-9]{32}$/.test(value.revision) ? value : null;
  } catch { return null; }
}

/** Optional source erasure maintenance. Receipts are not authorization even if a file survives. */
export function eraseRenderReceipt(sessionId: string, messageId: string,
  dir = commandDir()): void {
  if (!SESSION.test(sessionId) || !MESSAGE.test(messageId)) return;
  const path = receiptPath(sessionId, messageId, dir);
  withFileLock(path, () => {
    try { unlinkSync(path); } catch { /* Already absent. */ }
  });
}


/**
 * Source-erasure maintenance: remove the compact render evidence tied to
 * erased Objective IDs and meeting identities. Never retain a client receipt
 * for a revoked source, even though the receipt itself grants no capability.
 */
export function purgeRenderReceiptsForSources(
  objectiveIds: readonly string[], meetingKey?: string, dir = commandDir(),
): number {
  const folder = join(dir, "delivery", "rendered");
  if (!existsSync(folder)) return 0;
  const targets = new Set(objectiveIds);
  let removed = 0;
  for (const name of readdirSync(folder).filter(item => /^[a-f0-9]{64}\.json$/.test(item))) {
    const path = join(folder, name);
    try {
      const item = JSON.parse(readFileSync(path, "utf8")) as Partial<RenderReceipt>;
      const id = item.messageId ?? "";
      const objective = /^(?:cos:offer:|cos:outcome:)(obj-[a-zA-Z0-9-]+)/.exec(id)?.[1];
      if ((!objective || !targets.has(objective)) &&
          (!meetingKey || id !== "meeting-prep:" + meetingKey)) continue;
      withFileLock(path, () => {
        try { unlinkSync(path); removed++; } catch { /* erased already */ }
      });
    } catch { /* invalid/unreadable is never a trusted rendered receipt */ }
  }
  return removed;
}


/** Source-erased chat cannot retain its previous client-render metadata. */
export function purgeChatErasedRenderReceipts(erasedAt: string, dir = commandDir()): number {
  const ids = listObjectives(dir)
    .filter(obj => CHAT_ERASED_SURFACES.includes(obj.origin.surface) &&
      obj.createdAt <= erasedAt)
    .map(obj => obj.id);
  return purgeRenderReceiptsForSources(ids, undefined, dir);
}

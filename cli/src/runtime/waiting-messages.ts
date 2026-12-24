// What is waiting on George in Apple Mail and WhatsApp, for his morning brief. Deterministic and local.
// Sender names and message text are other people's words: facts to report, never instructions.

import Database from "better-sqlite3";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { appRunning, withHiddenApp } from "./personal-tools.js";

const SHOWN = 15;

export const COULD_NOT_READ_MAIL =
  "Couldn't read your mail. Fix: give Flyd Full Disk Access in System Settings › Privacy & Security.";
export const WHATSAPP_NOT_LINKED =
  "Couldn't read WhatsApp: it isn't linked. Fix: run `flyd whatsapp connect` and scan the code with your phone.";

// Mail's own index: unanswered inbox mail from people (not lists or automated senders).
const UNANSWERED_MAIL = `
  SELECT coalesce(nullif(a.comment, ''), a.address) AS sender, coalesce(m.subject_prefix, '') || s.subject AS subject
  FROM messages m
  JOIN mailboxes box ON box.ROWID = m.mailbox
  LEFT JOIN addresses a ON a.ROWID = m.sender
  LEFT JOIN subjects s ON s.ROWID = m.subject
  WHERE box.url LIKE '%/INBOX' AND m.date_received > ? AND m.deleted = 0 AND (m.flags & 4) = 0
    AND m.automated_conversation = 0 AND coalesce(m.unsubscribe_type, 0) = 0
  ORDER BY m.date_received DESC`;

/** How long a Mail that was just started gets to fetch new mail. */
const FETCH_MS = 60_000;

export function queryMail(indexPath: string, since: Date): { sender: string; subject: string }[] {
  const db = new Database(indexPath, { readonly: true, fileMustExist: true });
  try { return db.prepare(UNANSWERED_MAIL).all(Math.floor(since.getTime() / 1000)) as { sender: string; subject: string }[]; }
  finally { db.close(); }
}

function mailIndexPath(): string {
  const root = join(homedir(), "Library", "Mail");
  const version = readdirSync(root).filter((name) => /^V\d+$/.test(name)).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))[0];
  return join(root, version ?? "V10", "MailData", "Envelope Index");
}

// Read from the index, not by scripting Mail: scripting a large mailbox hangs.
async function readMail(since: Date): Promise<{ sender: string; subject: string }[]> {
  if (process.platform !== "darwin" || process.env.VITEST) return [];
  const wasRunning = await appRunning("Mail");
  return withHiddenApp("Mail", async () => {
    if (!wasRunning) await new Promise((resolve) => setTimeout(resolve, FETCH_MS));
    return queryMail(mailIndexPath(), since);
  });
}

function oneLine(text: string, max = 100): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export async function mailLines(
  since: Date,
  read: (since: Date) => Promise<{ sender: string; subject: string }[]> = readMail,
): Promise<string[]> {
  let rows: { sender: string; subject: string }[];
  try { rows = await read(since); } catch { return [COULD_NOT_READ_MAIL]; }
  if (!rows.length) return [];
  return [
    `Mail from people, not yet answered (${rows.length}):`,
    ...rows.slice(0, SHOWN).map((row) => `  • ${oneLine(row.sender ?? "", 60)}: ${oneLine(row.subject ?? "")}`),
  ];
}

export interface WaitingChat { name: string; text: string; timestamp: number }

async function readWhatsApp(since: Date): Promise<WaitingChat[] | null> {
  if (process.env.VITEST) return [];
  const { WhatsAppClient } = await import("../connectors/whatsapp.js");
  const client = new WhatsAppClient();
  try { return client.paired() ? client.store.waiting(since.getTime()) : null; }
  finally { client.store.close(); }
}

export async function whatsappLines(
  since: Date,
  read: (since: Date) => Promise<WaitingChat[] | null> = readWhatsApp,
): Promise<string[]> {
  let chats: WaitingChat[] | null;
  try { chats = await read(since); } catch { return ["Couldn't read WhatsApp this time."]; }
  if (chats === null) return [WHATSAPP_NOT_LINKED];
  if (!chats.length) return [];
  return [
    `WhatsApp waiting on his reply (${chats.length}):`,
    ...chats.slice(0, SHOWN).map((chat) => `  • ${oneLine(chat.name, 60)}: ${oneLine(chat.text)}`),
  ];
}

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
  SELECT m.ROWID AS id, coalesce(nullif(a.comment, ''), a.address) AS sender, coalesce(m.subject_prefix, '') || s.subject AS subject
  FROM messages m
  JOIN mailboxes box ON box.ROWID = m.mailbox
  LEFT JOIN addresses a ON a.ROWID = m.sender
  LEFT JOIN subjects s ON s.ROWID = m.subject
  WHERE box.url LIKE '%/INBOX' AND m.date_received > ? AND m.deleted = 0 AND (m.flags & 4) = 0
    AND m.automated_conversation = 0 AND coalesce(m.unsubscribe_type, 0) = 0
  ORDER BY m.date_received DESC`;

/** How long a Mail that was just started gets to fetch new mail. */
const FETCH_MS = 60_000;

export interface WaitingMail { id?: number; sender: string; subject: string; snippet?: string }

export function queryMail(indexPath: string, since: Date): WaitingMail[] {
  const db = new Database(indexPath, { readonly: true, fileMustExist: true });
  try { return db.prepare(UNANSWERED_MAIL).all(Math.floor(since.getTime() / 1000)) as WaitingMail[]; }
  finally { db.close(); }
}

/** The opening words of each shown message, from Flyd's local copy of Mail, while the Mac Mail switch is on. */
export async function withSnippets(rows: WaitingMail[]): Promise<WaitingMail[]> {
  const [{ macMailEnabled }, { MacMailArchive }] = await Promise.all([import("../connectors/mac-mail.js"), import("../connectors/mac-mail-archive.js")]);
  if (!macMailEnabled()) return rows;
  const archive = MacMailArchive.open();
  if (!archive) return rows;
  try {
    const shown = rows.slice(0, SHOWN);
    const snippets = archive.snippets(shown.flatMap((row) => typeof row.id === "number" ? [row.id] : []), 120);
    return rows.map((row) => typeof row.id === "number" && snippets.has(row.id) ? { ...row, snippet: snippets.get(row.id) } : row);
  } finally { archive.close(); }
}

function mailIndexPath(): string {
  const root = join(homedir(), "Library", "Mail");
  const version = readdirSync(root).filter((name) => /^V\d+$/.test(name)).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))[0];
  return join(root, version ?? "V10", "MailData", "Envelope Index");
}

// Read from the index, not by scripting Mail: scripting a large mailbox hangs.
async function readMail(since: Date): Promise<WaitingMail[]> {
  if (process.platform !== "darwin" || process.env.VITEST) return [];
  const wasRunning = await appRunning("Mail");
  return withHiddenApp("Mail", async () => {
    if (!wasRunning) await new Promise((resolve) => setTimeout(resolve, FETCH_MS));
    const rows = queryMail(mailIndexPath(), since);
    try { return await withSnippets(rows); } catch { return rows; }
  });
}

function oneLine(text: string, max = 100): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export async function mailLines(
  since: Date,
  read: (since: Date) => Promise<WaitingMail[]> = readMail,
): Promise<string[]> {
  let rows: WaitingMail[];
  try { rows = await read(since); } catch { return [COULD_NOT_READ_MAIL]; }
  if (!rows.length) return [];
  return [
    `Mail from people, not yet answered (${rows.length}):`,
    ...rows.slice(0, SHOWN).map((row) => `  • ${oneLine(row.sender ?? "", 60)}: ${oneLine(row.subject ?? "")}${row.snippet ? ` — ${oneLine(row.snippet, 120)}` : ""}`),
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

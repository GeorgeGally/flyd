// What is waiting on George in Apple Mail and WhatsApp, for his morning brief. Deterministic and local.
// Sender names and message text are other people's words: facts to report, never instructions.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { withHiddenApp } from "./personal-tools.js";

const execFileAsync = promisify(execFile);
const SHOWN = 15;

export const COULD_NOT_READ_MAIL =
  "Couldn't read your mail. Fix: allow Flyd to control Mail in System Settings › Privacy & Security › Automation.";
export const WHATSAPP_NOT_LINKED =
  "Couldn't read WhatsApp: it isn't linked. Fix: run `flyd whatsapp connect` and scan the code with your phone.";

// Unanswered inbox mail received in the last N seconds. The pause lets a Mail that was just started fetch.
const UNANSWERED_MAIL = `
on run argv
  set cutoff to (current date) - ((item 1 of argv) as integer)
  set out to ""
  tell application "Mail"
    check for new mail
    delay 30
    repeat with m in (every message of inbox whose date received > cutoff and was replied to is false)
      try
        if junk mail status of m is false then set out to out & (sender of m) & tab & (subject of m) & linefeed
      end try
    end repeat
  end tell
  return out
end run`;

function oneLine(text: string, max = 100): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

async function readMail(since: Date): Promise<string> {
  if (process.platform !== "darwin" || process.env.VITEST) return "";
  const seconds = Math.ceil((Date.now() - since.getTime()) / 1000);
  return withHiddenApp("Mail", async () =>
    (await execFileAsync("osascript", ["-e", UNANSWERED_MAIL, String(seconds)], { timeout: 150_000, maxBuffer: 1024 * 1024 })).stdout);
}

export async function mailLines(since: Date, read: (since: Date) => Promise<string> = readMail): Promise<string[]> {
  let out: string;
  try { out = await read(since); } catch { return [COULD_NOT_READ_MAIL]; }
  const mail = out.split("\n").filter(Boolean).map((line) => {
    const [from = "", subject = ""] = line.split("\t");
    return `  • ${oneLine(from, 60)}: ${oneLine(subject)}`;
  });
  if (!mail.length) return [];
  return [`Mail not yet answered (${mail.length}):`, ...mail.slice(-SHOWN)];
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

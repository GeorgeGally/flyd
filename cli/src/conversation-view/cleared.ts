import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import type { ConversationMessage } from "./types.js";

// "Clear the chat window": a per-conversation line in time. Messages at or before it
// leave the window; the transcript itself is never touched, so the history stays
// archived, and clearing is undone by removing the line.

/** Only Flyd's general chat can be cleared; a project's thread is never touched from here. */
export function clearableSession(id: unknown): id is string {
  return typeof id === "string" && /^[\w.:-]{1,128}$/.test(id) && !id.startsWith("project:");
}

/** A message that is exactly /clear: the same clear as the link under the box, never a question for Flyd. */
export function isClearCommand(text: unknown): boolean {
  return typeof text === "string" && text.trim().toLowerCase() === "/clear";
}

export class ClearedChats {
  constructor(private readonly file = join(FLYD_DIR, "conversation-view", "cleared.json")) {}

  private read(): Record<string, string> {
    try {
      const data: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  /** When this conversation was last cleared, if ever. */
  at(session: string): string | undefined {
    const value = this.read()[session];
    return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : undefined;
  }

  clear(session: string, now = new Date()): string {
    const all = this.read();
    const at = now.toISOString();
    all[session] = at;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(all), { mode: 0o600 });
    renameSync(tmp, this.file);
    return at;
  }

  /** What the window shows: nothing dated at or before the clear. Undated messages stay. */
  visible(session: string, messages: ConversationMessage[]): ConversationMessage[] {
    const at = this.at(session);
    if (!at) return messages;
    const line = Date.parse(at);
    return messages.filter((message) => !message.timestamp || Date.parse(message.timestamp) > line);
  }
}

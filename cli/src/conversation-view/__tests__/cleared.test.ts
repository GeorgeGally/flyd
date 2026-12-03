import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ClearedChats, clearableSession, isClearCommand } from "../cleared.js";
import { CHAT_SCRIPT } from "../page/chat-script.js";
import type { ConversationMessage } from "../types.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const store = () => { const dir = mkdtempSync(join(tmpdir(), "cleared-")); dirs.push(dir); return new ClearedChats(join(dir, "cleared.json")); };
const msg = (id: string, timestamp?: string): ConversationMessage => ({ id, role: "user", text: id, ...(timestamp ? { timestamp } : {}) } as ConversationMessage);

describe("clearing the general chat window", () => {
  it("hides what came before the clear, keeps what came after, and survives a reopen", () => {
    const chats = store();
    const messages = [msg("a", "2026-12-03T10:00:00Z"), msg("b", "2026-12-03T10:05:00Z")];
    expect(chats.visible("general", messages)).toHaveLength(2);
    chats.clear("general", new Date("2026-12-03T10:06:00Z"));
    const later = [...messages, msg("c", "2026-12-03T10:07:00Z")];
    expect(chats.visible("general", later).map((m) => m.id)).toEqual(["c"]);
    // the transcript itself is untouched
    expect(later).toHaveLength(3);
    // a new store over the same file (a reload) still remembers
    expect(new ClearedChats((chats as unknown as { file: string }).file).visible("general", later).map((m) => m.id)).toEqual(["c"]);
  });

  it("leaves every other conversation alone", () => {
    const chats = store();
    chats.clear("general", new Date("2026-12-03T10:06:00Z"));
    expect(chats.visible("other", [msg("a", "2026-12-03T10:00:00Z")])).toHaveLength(1);
  });

  it("only allows the general chat, never a project thread", () => {
    expect(clearableSession("abc-123")).toBe(true);
    expect(clearableSession("project:flyd")).toBe(false);
    expect(clearableSession("")).toBe(false);
    expect(clearableSession(5)).toBe(false);
  });

  it("treats a typed /clear as the clear, not a question", () => {
    expect(isClearCommand(" /CLEAR ")).toBe(true);
    expect(isClearCommand("/clear now")).toBe(false);
    expect(isClearCommand("clear")).toBe(false);
    // the page sends it to /api/clear (general chat only) and keeps the typed message in the window
    expect(CHAT_SCRIPT).toContain("/^\\/clear$/i.test(text)");
    expect(CHAT_SCRIPT).toContain('current.indexOf("project:") !== 0');
    const chats = store();
    chats.clear("general", new Date("2026-12-04T10:00:00Z"));
    expect(chats.visible("general", [msg("old", "2026-12-04T09:59:00Z"), msg("typed", "2026-12-04T10:00:01Z")]).map((m) => m.id)).toEqual(["typed"]);
  });
});

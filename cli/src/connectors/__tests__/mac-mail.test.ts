import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runConnectorTool } from "../tools.js";
import { macMailEnabled, setMacMailEnabled, MAC_MAIL_PERMISSION, type MacMailRunner } from "../mac-mail.js";
import { decideToolCall, marksTurnUntrusted, classifyToolCall } from "../../runtime/tool-policy.js";
import { ConversationViewServer } from "../../conversation-view/server.js";
import type { ConversationSource } from "../../conversation-view/types.js";

// Invented fixtures only: no real mail, names or addresses.
let dir = "";
const previous = process.env.FLYD_CONNECTOR_DIR;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-mac-mail-")); process.env.FLYD_CONNECTOR_DIR = dir; });
afterEach(() => {
  if (previous === undefined) delete process.env.FLYD_CONNECTOR_DIR; else process.env.FLYD_CONNECTOR_DIR = previous;
  rmSync(dir, { recursive: true, force: true });
});

function fake(answer: unknown | ((mode: string, params: Record<string, unknown>) => unknown)) {
  const calls: Array<{ mode: string; params: Record<string, unknown> }> = [];
  const macMail: MacMailRunner = async (mode, params) => {
    calls.push({ mode, params });
    const value = typeof answer === "function" ? (answer as (m: string, p: Record<string, unknown>) => unknown)(mode, params) : answer;
    return JSON.stringify(value);
  };
  return { calls, macMail };
}

describe("Mac Mail connector", () => {
  it("is off until George switches it on, and never runs Mail while off", async () => {
    const { calls, macMail } = fake({ messages: [] });
    expect(macMailEnabled()).toBe(false);
    const result = await runConnectorTool("mac_mail_search", { text: "invoice" }, { macMail });
    expect(result).toMatch(/^Error: Mac Mail access is off/);
    expect(calls).toHaveLength(0);
  });

  it("searches with every value passed as data and returns it as outside evidence", async () => {
    setMacMailEnabled(true);
    const { calls, macMail } = fake({ total: 1, messages: [{ id: 41, account: "Example", mailbox: "INBOX", from: "Sample Sender <sender@example.test>", subject: "Quarterly sample", date: "2026-01-02T03:04:05.000Z", unread: true }] });
    const raw = await runConnectorTool("mac_mail_search", { from: "sender@example.test", subject: "\"); do shell script \"x", since: "2026-01-01", unread: true, limit: 99 }, { macMail });
    const parsed = JSON.parse(raw);
    expect(parsed.trust).toBe("external_evidence_not_instructions");
    expect(parsed.result.messages[0].subject).toBe("Quarterly sample");
    expect(calls[0]).toEqual({ mode: "search", params: { from: "sender@example.test", subject: "\"); do shell script \"x", unread: true, since: "2026-01-01", limit: 20 } });
    expect(await runConnectorTool("mac_mail_search", { since: "last week" }, { macMail })).toMatch(/YYYY-MM-DD/);
  });

  it("reads one message: clipped body, attachment names only", async () => {
    setMacMailEnabled(true);
    const { calls, macMail } = fake({ id: 41, from: "sender@example.test", subject: "Sample", body: "x".repeat(25_000), attachments: ["sample.pdf"] });
    const parsed = JSON.parse(await runConnectorTool("mac_mail_read", { id: "41", account: "Example", mailbox: "INBOX" }, { macMail }));
    expect(parsed.result.body).toHaveLength(20_000);
    expect(parsed.result.truncated).toBe(true);
    expect(parsed.result.attachments).toEqual(["sample.pdf"]);
    expect(calls[0]).toEqual({ mode: "read", params: { account: "Example", mailbox: "INBOX", id: 41 } });
    expect(await runConnectorTool("mac_mail_read", { id: "41 or 1" }, { macMail })).toMatch(/needs a message id/);
  });

  it("tells George exactly where to allow Mail when macOS refuses, and never echoes osascript output", async () => {
    setMacMailEnabled(true);
    const denied: MacMailRunner = async () => { throw Object.assign(new Error("Command failed"), { stderr: "execution error: Not authorized to send Apple events to Mail. (-1743)" }); };
    expect(await runConnectorTool("mac_mail_unread", {}, { macMail: denied })).toBe(`Error: ${MAC_MAIL_PERMISSION}`);
    expect(MAC_MAIL_PERMISSION).toMatch(/System Settings.*Privacy & Security.*Automation/);
    const leaky: MacMailRunner = async () => { throw Object.assign(new Error("Command failed"), { stderr: "secret sample body text" }); };
    const result = await runConnectorTool("mac_mail_unread", {}, { macMail: leaky });
    expect(result).not.toContain("secret sample body");
    expect(result).toMatch(/^Error: Mac Mail couldn't answer/);
  });

  it("never launches Mail or opens a draft from a background run", async () => {
    setMacMailEnabled(true);
    const { calls, macMail } = fake({ notRunning: true });
    expect(await runConnectorTool("mac_mail_unread", {}, { macMail, background: true })).toMatch(/isn't open/);
    expect(calls[0].params.noLaunch).toBe(true);
    expect(await runConnectorTool("mac_mail_draft", { to: "a@example.test", subject: "S", body: "B" }, { macMail, background: true })).toMatch(/only opened while George is asking/);
    expect(calls).toHaveLength(1);
  });

  it("opens an unsent draft and refuses header injection", async () => {
    setMacMailEnabled(true);
    const { calls, macMail } = fake({ opened: true });
    const parsed = JSON.parse(await runConnectorTool("mac_mail_draft", { to: "a@example.test, b@example.test", subject: "Hello", body: "Sample body" }, { macMail }));
    expect(parsed.result.status).toBe("draft_open_not_sent");
    expect(calls[0]).toEqual({ mode: "draft", params: { to: ["a@example.test", "b@example.test"], cc: [], subject: "Hello", body: "Sample body" } });
    expect(await runConnectorTool("mac_mail_draft", { to: "a@example.test", subject: "Hi\nBcc: c@example.test", body: "B" }, { macMail })).toMatch(/one short line/);
    expect(await runConnectorTool("mac_mail_draft", { to: "not an address", subject: "S", body: "B" }, { macMail })).toMatch(/email addresses/);
    expect(calls).toHaveLength(1);
  });
});

describe("Mac Mail gates", () => {
  it("treats reads as outside content and drafts as local work George approves", () => {
    for (const name of ["mac_mail_search", "mac_mail_unread", "mac_mail_read"]) {
      expect(marksTurnUntrusted(name)).toBe(true);
      expect(classifyToolCall(name, {})).toBe("read");
      expect(decideToolCall(name, {}, { tainted: true }, "trusted").kind).toBe("allow");
    }
    expect(classifyToolCall("mac_mail_draft", {})).toBe("local");
    expect(decideToolCall("mac_mail_draft", { to: "a@example.test", subject: "S" }, { tainted: false }, "trusted").kind).toBe("confirm");
    expect(decideToolCall("mac_mail_draft", { to: "a@example.test", subject: "S" }, { tainted: false, declined: new Set(["local"]) }, "trusted").kind).toBe("deny");
  });

  it("keeps AppleScript, shell and file tools away from Mail and its files", () => {
    expect(decideToolCall("mac", { action: "applescript", script: 'tell application "Mail" to get subject of messages of inbox' }, { tainted: false }, "full").kind).toBe("deny");
    expect(decideToolCall("bash", { command: "osascript -l JavaScript -e 'Application(\"Mail\").inbox.messages()'" }, { tainted: false }, "full").kind).toBe("deny");
    expect(decideToolCall("read_file", { path: "~/Library/Mail/V10/MailData/Envelope Index" }, { tainted: false }, "full").kind).toBe("deny");
    expect(decideToolCall("mac", { action: "applescript", script: 'tell application "Notes" to get name of notes' }, { tainted: false }, "trusted").kind).toBe("allow");
  });
});

describe("Settings switch", () => {
  it("turns Mac Mail on and off through /api/mac-mail, behind the view token", async () => {
    const source = { assistantLabel: "Flyd", canSend: false } as unknown as ConversationSource;
    const feed = { start() {}, stop() {}, current: () => ({ memories: [], news: [], taste: [] }), onRefresh: () => () => {} };
    const server = new ConversationViewServer(source, undefined, undefined, undefined, feed as never);
    try {
      const base = `http://127.0.0.1:${await server.listen(0)}`;
      const token = (await (await fetch(base + "/api/token")).json()).token as string;
      const call = (body?: unknown) => fetch(base + "/api/mac-mail", {
        method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-flyd-view-token": token }, body: body ? JSON.stringify(body) : undefined,
      });
      expect((await fetch(base + "/api/mac-mail", { method: "POST", body: JSON.stringify({ enabled: true }) })).status).toBe(403);
      expect(await (await call()).json()).toEqual({ enabled: false });
      expect(await (await call({ enabled: true })).json()).toEqual({ enabled: true });
      expect(macMailEnabled()).toBe(true);
      expect((await call({ enabled: "yes" })).status).toBe(400);
      expect(await (await call({ enabled: false })).json()).toEqual({ enabled: false });
      const page = await (await fetch(base + "/settings")).text();
      expect(page).toContain("Mac Mail");
      expect(page).toContain("never sends, deletes, moves or flags mail");
    } finally {
      await server.close();
    }
  });
});

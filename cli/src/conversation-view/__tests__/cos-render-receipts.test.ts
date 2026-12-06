import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConversationViewServer, SnapshotDiffer } from "../server.js";
import { readRenderReceipt, recordRenderReceipt, renderRevision } from "../render-receipts.js";
import type { ConversationMessage } from "../types.js";

let home: string | undefined;
const prior = process.env.FLYD_COMMAND_DIR;
afterEach(() => {
  if (prior === undefined) delete process.env.FLYD_COMMAND_DIR;
  else process.env.FLYD_COMMAND_DIR = prior;
  if (home) rmSync(home, { recursive: true, force: true });
  home = undefined;
});

describe("render receipt contract", () => {
  it("changes revision on material content, records only compact metadata, and rejects malformed identity", () => {
    home = mkdtempSync(join(tmpdir(), "flyd-render-receipt-"));
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    const message = { id: "cos:offer:obj-one:r1", text: "Authorize target A?", timestamp: "2026-12-01T00:00:00Z" };
    const a = renderRevision(message);
    expect(a).toMatch(/^[a-f0-9]{32}$/);
    expect(renderRevision({ ...message, text: "Authorize target B?" })).not.toBe(a);
    expect(recordRenderReceipt({ sessionId: "window:12345678", messageId: message.id,
      revision: a, client: "desktop-view", renderedAt: new Date().toISOString() })).toBe(true);
    const recorded = readRenderReceipt("window:12345678", message.id)!;
    expect(recorded).toMatchObject({ revision: a, messageId: message.id, client: "desktop-view" });
    expect(JSON.stringify(recorded)).not.toContain("Authorize target");
    expect(recordRenderReceipt({ ...recorded, sessionId: "not-this-conversation" })).toBe(false);
    expect(recordRenderReceipt({ ...recorded, messageId: "unrelated-notification" })).toBe(false);
  });

  it("exposes current revision only on canonical CoS messages, not ordinary chats", () => {
    const messages: ConversationMessage[] = [
      { id: "cos:offer:obj-one:r1", role: "assistant", text: "Can I proceed?", aside: true },
      { id: "ordinary", role: "assistant", text: "Hello" },
    ];
    const output = new SnapshotDiffer().next({ messages, working: false });
    expect(output.messages.find(m => m.id === messages[0]!.id)?.renderRevision).toBe(renderRevision(messages[0]!));
    expect(output.messages.find(m => m.id === "ordinary")?.renderRevision).toBeUndefined();
    expect(output.order).toContain(messages[0]!.id);
  });

  it("accepts authenticated exact foreground-message revisions and rejects stale, forged or foreign-session ACKs", async () => {
    home = mkdtempSync(join(tmpdir(), "flyd-render-api-"));
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    const current: ConversationMessage = {
      id: "cos:offer:obj-one:r1", role: "assistant", text: "Can I send the proposal?", aside: true,
      timestamp: "2026-12-07T01:00:00Z",
    };
    const source = {
      assistantLabel: "Flyd", canSend: true, answersInSession: true,
      listSessions: async () => [{ id: "conversation", title: "Conversation", updatedAt: new Date().toISOString() }],
      read: async (sessionId: string) => {
        if (sessionId !== "conversation") throw new Error("foreign session");
        return { messages: [current], working: false };
      },
      follow: (_id: string, onUpdate: (s: { messages: ConversationMessage[]; working: boolean }) => void) => {
        onUpdate({ messages: [current], working: false });
        return { close() {} };
      },
      send: async () => ({ id: "u1", role: "user", text: "thanks" }),
      commands: async () => [], image: async () => null,
    };
    const server = new ConversationViewServer(source as never);
    const port = await server.listen(0);
    const address = "http://127.0.0.1:" + port;
    const req = (session: string, revision: string, token?: string) => fetch(address + "/api/cos-render", {
      method: "POST", headers: {
        "content-type": "application/json", ...(token ? { "x-flyd-view-token": token } : {}),
      },
      body: JSON.stringify({ session, id: current.id, revision }),
    });
    try {
      const token = (await (await fetch(address + "/api/token")).json() as { token: string }).token;
      const revision = renderRevision(current);
      expect((await req("conversation", revision)).status).toBe(403);
      expect((await req("window:87654321", revision, token)).status).toBe(409);
      expect((await req("conversation", "f".repeat(32), token)).status).toBe(409);
      expect((await req("conversation", revision, token)).status).toBe(200);
      expect(readRenderReceipt("conversation", current.id)?.revision).toBe(revision);
      current.text = "Can I send the proposal to a DIFFERENT client?";
      expect((await req("conversation", revision, token)).status).toBe(409);
      const next = renderRevision(current);
      expect((await req("conversation", next, token)).status).toBe(200);
      expect(readRenderReceipt("conversation", current.id)?.revision).toBe(next);
    } finally { await server.close(); }
  });
});

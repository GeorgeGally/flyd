import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { ConversationViewServer } from "../server.js";
import type { ConversationSource } from "../types.js";

it("lists, adds, pauses and removes feeds through /api/feeds, behind the view token", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flyd-feeds-api-"));
  const source = { assistantLabel: "Flyd", canSend: false } as unknown as ConversationSource;
  const feed = { start() {}, stop() {}, current: () => ({ memories: [], news: [], taste: [] }), onRefresh: () => () => {} };
  const server = new ConversationViewServer(source, undefined, undefined, undefined, feed as never);
  server.feedsDir = dir;
  try {
    const base = `http://127.0.0.1:${await server.listen(0)}`;
    const token = (await (await fetch(base + "/api/token")).json()).token as string;
    const call = (body?: unknown) => fetch(base + "/api/feeds", {
      method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-flyd-view-token": token }, body: body ? JSON.stringify(body) : undefined,
    });
    expect((await fetch(base + "/api/feeds")).status).toBe(403);
    expect((await fetch(base + "/api/feeds", { method: "POST", headers: { "x-flyd-view-token": token, origin: "https://evil.example" }, body: "{}" })).status).toBe(403);
    expect((await fetch(base + "/settings")).status).toBe(200);

    const listed = await (await call()).json();
    expect(listed.feeds.length).toBeGreaterThan(0);

    const added = await call({ action: "add", input: "r/plotterart_test", category: "Creative Coding" });
    expect(added.status).toBe(200);
    expect((await added.json()).feed).toMatchObject({ id: "reddit:plotterart_test", name: "r/plotterart_test", category: "Creative Coding" });

    const twice = await call({ action: "add", input: "plotterart_test" });
    expect(twice.status).toBe(400);
    expect((await twice.json()).error).toMatch(/already in your feeds/);
    expect((await call({ action: "add", input: "ftp://example.com/feed" })).status).toBe(400);

    expect((await (await call({ action: "pause", id: "reddit:plotterart_test" })).json()).feed.status).toBe("paused");
    const removed = await (await call({ action: "remove", id: "reddit:plotterart_test" })).json();
    expect(removed.feeds.some((entry: { id: string }) => entry.id === "reddit:plotterart_test")).toBe(false);
    expect((await call({ action: "explode" })).status).toBe(400);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

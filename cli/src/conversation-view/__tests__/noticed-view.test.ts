import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAssistantTool } from "../../runtime/assistant-tools.js";
import { changeNoticed, readNoticed, type NoticedPost } from "../../runtime/noticed.js";
import { FlydDesk } from "../flyd-desk.js";
import { FlydConversationSource } from "../flyd-source.js";
import { ConversationViewServer } from "../server.js";
import type { ConversationSource } from "../types.js";

const SESSION = "window:abcdefgh1234";
let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "flyd-noticed-view-")); for (const name of ["FLYD_DIR", "HOME", "FLYD_COMMAND_DIR"]) vi.stubEnv(name, home); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

const post = (over: Partial<NoticedPost> = {}): NoticedPost => ({
  id: "n1", key: "follow:1", kind: "follow_up", at: new Date().toISOString(), session: SESSION,
  text: "Did you get hold of the **sailmaker**? I can draft the message.", why: "On Monday you said: “I'll call the sailmaker”", ...over,
});
const say = (...posts: NoticedPost[]) => changeNoticed((state) => ({ ...state, posts }));

describe("a message Flyd raised, in the chat", () => {
  it("is a message of the conversation, and Flyd remembers raising it when he answers", async () => {
    let history: Array<{ role: string; content: string }> = [];
    const desk = new FlydDesk({ dir: join(home, "asks"), answer: async (_text, turns) => { history = turns; return "Drafted."; } });
    desk.ask("hello", [], SESSION);
    await vi.waitFor(() => expect(desk.exchanges(SESSION)[0]?.answer?.text).toBe("Drafted."));
    say(post({ at: new Date(Date.now() + 1_000).toISOString() }));
    const source = new FlydConversationSource({ desk });
    await source.listSessions();
    expect((await source.read(SESSION)).messages.at(-1)).toMatchObject({ id: "noticed:n1", role: "assistant", noticed: "follow_up" });
    desk.ask("yes, do that", [], SESSION);
    await vi.waitFor(() => expect(history.at(-1)?.content).toContain("sailmaker"));
    expect(history.at(-1)).toMatchObject({ role: "assistant", content: expect.stringContaining("You raised this yourself") });
  });

  it("stops when he says so in chat, and starts again", async () => {
    say(post());
    expect(await runAssistantTool("flyd", { action: "noticed", kind: "follow_up", on: false })).toContain("(follow_up): stopped");
    expect(readNoticed().stopped).toEqual(["follow_up"]);
    expect(await runAssistantTool("flyd", { action: "noticed", kind: "follow_up", on: true })).toContain("(follow_up): on");
    expect(await runAssistantTool("flyd", { action: "noticed", quiet_from: "21:00" })).toMatch(/^Error/);
    expect(await runAssistantTool("flyd", { action: "noticed", quiet_from: "21:00", quiet_to: "08:30" })).toContain("Quiet from 21:00 to 08:30.");
  });
});

describe("the Flyd noticed page", () => {
  it("lists what was raised and why, and changes what may be, behind the view token", async () => {
    say(post({ text: "Due <script>alert(1)</script> today" }));
    const feed = { start() {}, stop() {}, current: () => ({ memories: [], news: [], taste: [] }), onRefresh: () => () => {} };
    const server = new ConversationViewServer({ assistantLabel: "Flyd", canSend: false } as unknown as ConversationSource, undefined, undefined, undefined, feed as never);
    try {
      const base = `http://127.0.0.1:${await server.listen(0)}`;
      const token = (await (await fetch(`${base}/api/token`)).json()).token as string;
      const call = (body?: unknown, headers: Record<string, string> = { "x-flyd-view-token": token }) => fetch(`${base}/api/noticed`, {
        method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      expect((await call(undefined, {})).status).toBe(403);
      expect((await call({ action: "stop", kind: "due" }, { "x-flyd-view-token": token, origin: "https://evil.example" })).status).toBe(403);
      const page = await (await fetch(`${base}/noticed`)).text();
      expect(page).toContain("<h1 id=\"noticed-title\">Flyd noticed</h1>");
      expect(page).toMatch(/href="\/noticed" aria-current="page"/);
      const shown = await (await call()).json();
      expect(shown.posts).toMatchObject([{ kind: "follow_up", why: expect.stringContaining("I'll call the sailmaker") }]);
      expect(shown.posts[0].html).not.toContain("<script>");
      expect((await (await call({ action: "stop", kind: "due" })).json()).kinds.find((kind: { id: string }) => kind.id === "due").on).toBe(false);
      expect((await (await call({ action: "start", kind: "due" })).json()).kinds.every((kind: { on: boolean }) => kind.on)).toBe(true);
      expect(await (await call({ action: "quiet", from: "21:30", to: "08:00" })).json()).toMatchObject({ quietFrom: "21:30", quietTo: "08:00" });
      for (const wrong of [{ action: "stop", kind: "toString" }, { action: "quiet", from: "25:00", to: "08:00" }, { action: "explode" }, []]) expect((await call(wrong)).status).toBe(400);
    } finally { await server.close(); }
  });
});

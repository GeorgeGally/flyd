import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { ConversationViewServer } from "../server.js";
import { renderPage } from "../page.js";
import { renderRailPage } from "../rail-page.js";
import { entryId, memoryPaths, renderMemory, type MemoryEntry } from "../../council/memory-store.js";
import { peoplePath } from "../../people/people.js";

// Invented people only, in the test sandbox home.
const note = (section: string, text: string): MemoryEntry => ({ id: entryId(text), section, text, tier: "aging", date: "2026-12-01" });
beforeEach(() => {
  const paths = memoryPaths();
  mkdirSync(dirname(paths.memory), { recursive: true });
  writeFileSync(paths.memory, renderMemory([note("People", "Tomas Vale is the studio's fabrication partner."), note("Commitments", "Send Tomas Vale the drawings.")]));
  mkdirSync(dirname(peoplePath()), { recursive: true });
  writeFileSync(peoplePath(), JSON.stringify({ version: 1, people: [] }));
});
const feed = { start() {}, stop() {}, current: () => ({ memories: [], news: [], taste: [] }), onRefresh: () => () => {} };
async function withServer(run: (base: string, token: string) => Promise<void>): Promise<void> {
  const server = new ConversationViewServer({ assistantLabel: "Flyd", canSend: false } as never, undefined, undefined, undefined, feed as never);
  try {
    const base = `http://127.0.0.1:${await server.listen(0)}`;
    await run(base, (await (await fetch(base + "/api/token")).json()).token);
  } finally { await server.close(); }
}

it("puts People on the main screen, beside the chat, and points the old rail at it", () => {
  const main = renderPage({ assistantLabel: "Flyd" });
  expect(main).toContain('<a href="/?open=people" data-open="people">');
  expect(main).toContain('id="tab-people"');
  expect(main).toContain('id="panel-people"');
  const more = renderRailPage({ assistantLabel: "Flyd" });
  expect(more).toContain('<a class="irail-link" href="/?open=people">');
  expect(more).not.toContain('<a class="irail-link" href="/whatsapp">');
});

it("serves people only to this window's token, and works with no WhatsApp linked", async () => {
  await withServer(async (base, token) => {
    expect((await fetch(base + "/api/people")).status).toBe(403);
    expect((await fetch(base + "/api/people", { headers: { "x-flyd-view-token": "wrong" } })).status).toBe(403);
    expect((await fetch(base + "/api/people", { headers: { "x-flyd-view-token": token, origin: "https://evil.example" } })).status).toBe(403);
    const view = await (await fetch(base + "/api/people", { headers: { "x-flyd-view-token": token } })).json();
    expect(view.people).toEqual([expect.objectContaining({ name: "Tomas Vale", relation: "studio's fabrication partner", openLoops: [expect.objectContaining({ text: "Send Tomas Vale the drawings." })] })]);
  });
});

it("takes an identity correction from this window only, and refuses anything else", async () => {
  await withServer(async (base, token) => {
    const headers = { "x-flyd-view-token": token, "content-type": "application/json" };
    const id = (await (await fetch(base + "/api/people", { headers })).json()).people[0].id;
    const post = (body: unknown, extra: Record<string, string> = {}) => fetch(base + "/api/people", { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });
    expect((await post({ action: "alias", id, value: "Tommy" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(base + "/api/people", { method: "POST", body: JSON.stringify({ action: "alias", id, value: "Tommy" }) })).status).toBe(403);
    expect((await post({ action: "delete", id })).status).toBe(400);
    expect((await post({ action: "alias", id: "../../etc", value: "x" })).status).toBe(400);
    expect((await post({ action: "alias", id: "p-0000000000", value: "Ghost" })).status).toBe(409);
    const saved = await post({ action: "alias", id, value: "Tommy" });
    expect(saved.status).toBe(200);
    expect((await saved.json()).people[0].aliases).toEqual(["Tommy"]);
    expect((await (await post({ action: "hide", id })).json()).people).toEqual([]);
  });
});

it("answers a second visit from the stored read, with no fresh read asked for", async () => {
  await withServer(async (base, token) => {
    const headers = { "x-flyd-view-token": token };
    const first = await (await fetch(base + "/api/people", { headers })).json();
    const second = await (await fetch(base + "/api/people", { headers })).json();
    expect(second).toEqual(first);
    expect(first.refreshing).toBeUndefined();
    expect(second.people).toEqual([expect.objectContaining({ name: "Tomas Vale" })]);
  });
});

it("waits for the first letters read, so a cold first visit already lists the letter writers", async () => {
  const home = mkdtempSync(join(tmpdir(), "flyd-cold-"));
  const docs = join(home, "Documents");
  mkdirSync(join(docs, "letters"), { recursive: true });
  writeFileSync(join(docs, "letters", "joshua.txt"), "To Whom It May Concern:\n\nI am glad to recommend George.\n\nSincerely yours,\nJoshua Davis\n");
  vi.stubEnv("FLYD_DOCUMENTS_DIR", docs);
  try {
    await withServer(async (base, token) => {
      const view = await (await fetch(base + "/api/people", { headers: { "x-flyd-view-token": token } })).json();
      expect(view.people.map((one: { name: string }) => one.name)).toContain("Joshua Davis");
    });
  } finally { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); }
});

it("lists who the mail import found as from email, and keeps one when asked", async () => {
  const raw = join(process.env.FLYD_DIR!, "raw");
  mkdirSync(raw, { recursive: true });
  const file = join(raw, "2026-12-24-15-00-10-mail.md");
  writeFileSync(file, ["---", "source: mail-import", "provenance: outside", "---", "", "Person: Ines Moreau <ines@example.test> — the framer. Based on 4 emails, 2025-02 to 2026-03.", "About them:", "- Frames the large prints."].join("\n"));
  try {
    await withServer(async (base, token) => {
      const headers = { "x-flyd-view-token": token, "content-type": "application/json" };
      const view = await (await fetch(base + "/api/people", { headers })).json();
      const ines = view.people.find((one: { name: string }) => one.name === "Ines Moreau");
      expect(ines).toEqual(expect.objectContaining({ from: ["your email"], relation: "the framer", email: expect.objectContaining({ confirmed: false, about: ["Frames the large prints."] }) }));
      // Known people come first.
      expect(view.people[0].name).toBe("Tomas Vale");
      const kept = await fetch(base + "/api/people", { method: "POST", headers, body: JSON.stringify({ action: "confirm", id: ines.id }) });
      expect(kept.status).toBe(200);
      expect((await kept.json()).people.find((one: { id: string }) => one.id === ines.id).email.confirmed).toBe(true);
    });
  } finally { rmSync(file, { force: true }); }
});

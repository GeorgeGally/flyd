import Database from "better-sqlite3";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { CACHE_DIR, RAW_DIR } from "../../lib/config.js";
import { closeStore, qmdDbPath, searchLexical, updateRawStrict } from "../../lib/qmd.js";
import { markSuperseded, readSuperseded, supersededPath } from "../../lib/raw-supersession.js";
import { TOOL_FAILURE } from "../../runtime/conversation-responder.js";
import { runPersonalTool } from "../../runtime/personal-tools.js";
import { saysFact } from "../memory-forget.js";
import { readJournalSince } from "../journal.js";
import { applyMemoryOps, memoryPaths, memoryPromptText, readMemoryEntries } from "../memory-store.js";

const PLOT = "George's allotment plot number is 7316, beside the old orchard wall, and he shares the water tap with the Pennywhistle family next door.";
const CAR = "George drives a green 1974 Larkspur estate";

const remember = (input: Record<string, unknown>) => runPersonalTool("remember", input);
const texts = () => readMemoryEntries(undefined, false).map((entry) => entry.text);
const notes = () => existsSync(RAW_DIR) ? readdirSync(RAW_DIR).map((file) => readFileSync(join(RAW_DIR, file), "utf8")).join("\n") : "";
const queue = () => existsSync(join(CACHE_DIR, "ingest-queue.json")) ? readFileSync(join(CACHE_DIR, "ingest-queue.json"), "utf8") : "";

function chat(user: string, assistant = "Got it."): string {
  const store = new IntelligenceEventStore();
  try { return String(new CognitiveCurator(store).recordConversationTurn({ sessionId: "s1", user, assistant })); } finally { store.close(); }
}

beforeEach(async () => {
  await closeStore();
  for (const path of [process.env.FLYD_DIR!, process.env.FLYD_MEMORY_DIR!, qmdDbPath(), `${qmdDbPath()}-wal`, `${qmdDbPath()}-shm`]) rmSync(path, { recursive: true, force: true });
  mkdirSync(process.env.FLYD_DIR!, { recursive: true });
});
afterAll(async () => { await closeStore(); });

describe("forgetting a fact", () => {
  it("takes the line, the saved note, its queue and index entries and the chat that said it, so a later chat cannot find it", async () => {
    await remember({ text: PLOT });
    await remember({ text: CAR });
    chat("My allotment plot number is 7316. It's beside the old orchard wall, I share the water tap with the Pennywhistle family next door.");
    const asked = chat("What's my allotment plot number?", "7316, beside the old orchard wall, sharing the water tap with the Pennywhistle family next door.");
    chat("I drive a green 1974 Larkspur estate");
    const daily = memoryPaths().dailyDir;
    mkdirSync(daily, { recursive: true });
    writeFileSync(join(daily, "2026-12-01.md"), `- ${PLOT}\n- He repotted the fig tree\n`);
    await updateRawStrict();
    expect((await searchLexical("allotment", "flyd-raw")).length).toBe(1);
    expect(queue()).toContain("7316");

    const id = readMemoryEntries(undefined, false).find((entry) => entry.text === PLOT)!.id;
    const said = await remember({ action: "reject", match: `MEMORY.md:${id}` });

    expect(said).toContain("Deleted with it: 1 saved note and 1 daily-note line");
    expect(said).not.toContain("NOT removed");
    expect(texts()).toEqual([CAR]);
    expect(notes()).not.toContain("7316");
    expect(notes()).toContain("Larkspur");
    expect(queue()).not.toContain("7316");
    expect(await searchLexical("allotment", "flyd-raw")).toEqual([]);
    const index = new Database(qmdDbPath(), { readonly: true });
    expect(index.prepare("SELECT COUNT(*) n FROM content WHERE doc LIKE '%7316%'").get()).toEqual({ n: 0 });
    index.close();
    expect(readFileSync(join(daily, "2026-12-01.md"), "utf8")).toBe("- He repotted the fig tree\n");

    const recalled = await runPersonalTool("recall", { query: "allotment plot number" });
    expect(recalled).not.toContain("7316");
    expect(await runPersonalTool("recall", { action: "window", source: `event:${asked}` })).not.toContain("7316");
    expect(readJournalSince(null).map((turn) => turn.user)).toEqual(["I drive a green 1974 Larkspur estate"]);
    expect(await runPersonalTool("recall", { query: "what car do I drive" })).toContain("Larkspur");
  }, 60_000);

  it("deletes a saved note that outlived its line, and says plainly when a longer note still holds the fact", async () => {
    await remember({ text: CAR });
    applyMemoryOps([{ op: "archive", id: readMemoryEntries(undefined, false)[0]!.id, reason: "rejected by user", userConfirmed: true }]);
    expect(await remember({ action: "reject", match: "Larkspur" })).toContain("Deleted with it: 1 saved note");
    expect(notes()).not.toContain("Larkspur");

    writeFileSync(join(RAW_DIR, "2026-12-02-long.md"), "---\nsource: cli\n---\nGeorge drives a green 1974 Larkspur estate to work. He also keeps bees.");
    applyMemoryOps([{ op: "add", section: "Facts", text: `${CAR} to work`, sources: ["cap:2026-12-02-long"] }]);
    const said = await remember({ action: "reject", match: "Larkspur" });
    expect(said).toContain("NOT removed, so it could still come back; tell him plainly: a longer saved note");
    expect(notes()).toContain("keeps bees");
  }, 60_000);

  it("leaves a chat message another memory rests on, and reports it", async () => {
    const seq = chat("I drive a green 1974 Larkspur estate and my sister Ottoline keeps bees");
    applyMemoryOps([
      { op: "add", section: "Facts", text: CAR, sources: ["user:explicit-remember"] },
      { op: "add", section: "People", text: "Ottoline, his sister, keeps bees", sources: [`event:${seq}`] },
    ]);
    expect(await remember({ action: "reject", match: "Larkspur" })).toContain("1 chat message that something else in memory rests on");
    expect(readMemoryEntries().map((entry) => entry.text)).toEqual(["Ottoline, his sister, keeps bees"]);
  });

  it("forgets a corrected fact in its old wording too, and the older note it replaced", async () => {
    await remember({ text: "Odalys's birthday is 3 April" });
    const [older] = readdirSync(RAW_DIR);
    await remember({ action: "correct", match: "Odalys", text: "Odalys's birthday is 9 May" });
    expect(Object.keys(readSuperseded(supersededPath()))).toEqual([older]);
    expect(await runPersonalTool("recall", { query: "Odalys birthday" })).not.toContain("3 April");
    writeFileSync(join(RAW_DIR, "2026-01-01-first.md"), "---\nsource: cli\n---\nOdalys was born on 1 April");
    markSuperseded({ "2026-01-01-first.md": { by: older!, at: "2026-12-01T00:00:00Z", why: "birthday moved" } });
    await remember({ action: "reject", match: "Odalys" });
    expect(readdirSync(RAW_DIR)).toEqual([]);
    expect(readSuperseded(supersededPath())).toEqual({});
  }, 60_000);

  it("does not take a long unrelated sentence that shares subject words for the fact", () => {
    const long = "Yesterday the allotment society met and talked about water rules, fencing, the plot waiting list, the number of volunteers, parking, and the annual picnic, and nobody mentioned any plot number in particular.";
    expect(saysFact(long, "George's allotment plot number is 7316")).toBe(false);
  });

  it("keeps a forgotten daily-note line in memory-archive.md, which answers never read", async () => {
    await remember({ text: PLOT });
    const daily = memoryPaths().dailyDir;
    mkdirSync(daily, { recursive: true });
    writeFileSync(join(daily, "2026-12-02.md"), `- ${PLOT}\n- He repotted the fig tree\n`);
    await remember({ action: "reject", match: "allotment plot" });
    expect(readFileSync(join(daily, "2026-12-02.md"), "utf8")).toBe("- He repotted the fig tree\n");
    expect(readFileSync(memoryPaths().archive, "utf8")).toContain(`[forgotten daily-note line, 2026-12-02.md] ${PLOT}`);
  }, 60_000);

  it("keeps a redacted chat message's text in memory-archive.md and leaves an unrelated one that shares the words and number", async () => {
    await remember({ text: PLOT });
    chat("My allotment plot number is 7316, beside the old orchard wall, and I share the water tap with the Pennywhistle family next door.");
    chat("The allotment society wrote about plot number 7316 being repainted this spring, along with the shed rota and the compost bins.", "Noted the repainting.");
    await remember({ action: "reject", match: "allotment plot" });
    expect(readFileSync(memoryPaths().archive, "utf8")).toContain("[forgotten chat message] My allotment plot number is 7316, beside the old orchard wall");
    expect(await runPersonalTool("recall", { query: "allotment society plot number repainted" })).toContain("repainted");
  }, 60_000);

  it("undoing a save deletes the note it wrote", async () => {
    await remember({ text: CAR });
    expect(await remember({ action: "undo" })).toContain("Undid");
    expect(readdirSync(RAW_DIR)).toEqual([]);
  }, 60_000);

  it("matches a fact on its numbers and nearly all its words, not on a shared topic", () => {
    expect(saysFact("TEST: my allotment plot is number 7316", "George's allotment plot number is 7316")).toBe(true);
    for (const other of ["What's my allotment plot number?", "My allotment plot needs water", "Order 7316 shipped"]) expect(saysFact(other, "George's allotment plot number is 7316")).toBe(false);
  });
});

describe("naming a memory", () => {
  it("takes the id exactly as memory shows it, or bare", async () => {
    applyMemoryOps([{ op: "add", section: "Facts", text: "Odalys's birthday is 3 April", userConfirmed: true }]);
    const shown = /MEMORY\.md:[a-f0-9]{6}/.exec(memoryPromptText()!)![0];
    expect(await remember({ action: "correct", match: shown, text: "Odalys's birthday is 9 May" })).toContain("Corrected");
    expect(texts()).toEqual(["Odalys's birthday is 9 May"]);
    const bare = readMemoryEntries(undefined, false)[0]!.id;
    expect(await remember({ action: "correct", match: bare, text: "Odalys's birthday is 10 May" })).toContain("Corrected");
  });

  it("counts a change that matched nothing, or too much, as a failure", async () => {
    const none = await remember({ action: "reject", match: "MEMORY.md:abc123" });
    expect(none).toMatch(TOOL_FAILURE);
    expect(none).toContain("not evidence that an earlier removal failed");
    applyMemoryOps([{ op: "add", section: "Facts", text: "The red kiln is loud" }, { op: "add", section: "Facts", text: "The blue kiln is slow" }]);
    expect(await remember({ action: "reject", match: "kiln" })).toMatch(TOOL_FAILURE);
    expect(texts()).toHaveLength(2);
  });
});

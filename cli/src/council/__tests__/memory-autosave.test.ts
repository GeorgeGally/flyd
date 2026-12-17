import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { defaultIntelligenceDbPath, IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runPersonalTool } from "../../runtime/personal-tools.js";
import { backfillStatements, undoBackfill } from "../memory-backfill.js";
import { applyConsolidation, planConsolidation } from "../memory-consolidation.js";
import { markSavedNoticeShown, savedNoticeBrief, selectSavedNotice } from "../memory-saved-notice.js";
import {
  applyMemoryOps, entryId, memoryPaths, pendingMemoryReviews, purgeRevokedArchivedMemory, purgeRevokedCuratedMemory, purgeRevokedDailyNotes,
  readMemoryEntries, undoCuratedAddition, type MemoryPaths,
} from "../memory-store.js";

// Every person and fact here is invented.

let dir: string;
const captureGate = vi.hoisted(() => ({ hold: null as Promise<void> | null }));
vi.mock("../../commands/capture.js", () => ({
  runCapture: async () => {
    if (captureGate.hold) await captureGate.hold;
    return "/tmp/cap-test.md";
  },
}));

let paths: MemoryPaths;
let store: IntelligenceEventStore;
let curator: CognitiveCurator;
let turn = 0;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-autosave-"));
  vi.stubEnv("FLYD_DIR", dir);
  vi.stubEnv("FLYD_MEMORY_DIR", dir);
  paths = memoryPaths(dir);
  store = new IntelligenceEventStore();
  curator = new CognitiveCurator(store);
  turn = 0;
});
afterEach(() => {
  store.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

type Said = string | [user: string, flyd: string];
/** Records one chat and returns the reference of its last message. */
function chat(...messages: Said[]): string {
  const sessionId = `view:window:autosave-${turn += 1}`;
  let last = 0;
  messages.forEach((message, index) => {
    const [user, assistant] = typeof message === "string" ? [message, "Noted."] : message;
    last = curator.recordConversationTurn({ sessionId, turnNumber: index + 1, user, assistant });
  });
  return `event:${last}`;
}
const save = (section: string, text: string, ref: string) =>
  applyMemoryOps([{ op: "add", section, text, sources: [ref] }], { paths, auto: true });
const texts = () => readMemoryEntries(paths, false).map((entry) => entry.text);

describe("what George says about himself and his people is saved", () => {
  const cases: Array<[string, string, Said[]]> = [
    ["Who he is", "George prefers short replies", ["I prefer short replies"]],
    ["Who he is", "George lives beside the rice fields", ["I live beside the rice fields, it's loud with frogs"]],
    ["Who he is", "George does not eat mushrooms", ["I don’t eat mushrooms"]],
    ["Who he is", "George has asthma", ["I have asthma"]],
    ["Lately", "George is tired this week", ["I'm tired this week"]],
    ["People", "George's sister Maren lives in Ghent", ["my sister Maren lives in Ghent"]],
    ["People", "Tobias Wren is George's carpenter", ["Tobias Wren is my carpenter"]],
    ["People", "George's wife is called Orsolya", ["my wife's name is Orsolya"]],
    ["People", "George's wife is called Orsolya", [["my wife wants a new desk", "What is she called?"], "Orsolya"]],
    ["People", "George's wife is Hungarian", [
      ["my wife wants a new desk", "Nice. For the studio?"], ["guess her nationality", "Austrian, I'd say."], "nope. Hungarian"]],
    ["People", "George's wife restores wooden boats", [["my wife is busy all week", "With what?"], "she restores wooden boats"]],
  ];
  for (const [section, note, said] of cases) {
    it(`${note} <- ${said.map((item) => typeof item === "string" ? item : item[0]).join(" / ")}`, () => {
      const receipt = save(section, note, chat(...said));
      expect(receipt.rejected).toEqual([]);
      expect(texts()).toEqual([note]);
      expect(receipt.undoTokens).toHaveLength(1);
      expect(undoCuratedAddition("latest", paths).status).toBe("undone");
      expect(texts()).toEqual([]);
    });
  }
});

describe("plain statements the way he types them", () => {
  const saved: Array<[said: string, note: string]> = [
    ["im left handed", "George is left-handed"],
    ["i'm from Riga", "George is from Riga"],
    ["we live in Ghent", "George lives in Ghent"],
    ["i grew up in Riga", "George grew up in Riga"],
    ["i have two kids", "George has two kids"],
    ["we have a dog called Biscuit", "George has a dog called Biscuit"],
    ["i dont like phone calls", "George doesn't like phone calls"],
    ["i used to play the cello", "George used to play the cello"],
    ["I'd rather get a short answer", "George would rather get a short answer"],
    ["btw i have ADHD so keep it short", "George has ADHD"],
    ["my studio is in the old mill", "George's studio is in the old mill"],
    ["my wifes name is Orsolya", "George's wife is named Orsolya"],
    ["my wife Orsolya is Hungarian", "Orsolya is George's wife"],
    ["my wife's birthday is 12 March", "George's wife's birthday is 12 March"],
    ["my wife doesn't eat meat", "George's wife doesn't eat meat"],
    ["my mom is 82", "George's mother is 82"],
    ["my dad was a sailor", "George's father was a sailor"],
    ["i have a sister called Maren", "George's sister is called Maren"],
    ["Tobias is one of my oldest friends, we met in Riga", "Tobias is one of George's oldest friends"],
    ["my accountant is Ilse Marrow", "Ilse Marrow is George's accountant"],
    ["i started Lanternworks with Tobias", "George started Lanternworks with Tobias"],
  ];
  for (const [said, note] of saved) {
    it(`saves "${note}" from "${said}"`, () => expect(save("People", note, chat(said)).rejected).toEqual([]));
  }

  const held: Array<[said: string, note: string]> = [
    ["my sister hates cheese", "George hates cheese"],
    ["my friend's dad was a sailor", "George's father was a sailor"],
    ["my brother lives in Oslo, his wife is a chef", "George's brother is a chef"],
    ["i work with Tobias, my brother is in Oslo", "Tobias is George's brother"],
    ["i called my brother, Tobias was out", "Tobias is George's brother"],
    ["my wife met Orsolya", "George's wife is Orsolya"],
    ["i have a friend with two kids", "George has two kids"],
    ["i have a friend whose sister is called Maren", "George's sister is called Maren"],
    ["i used to eat meat", "George eats meat"],
    ["i want to live in Ghent", "George lives in Ghent"],
    ["i'm in Riga", "George is from Riga"],
    ["i stopped eating eggs", "George eats eggs"],
  ];
  for (const [said, note] of held) {
    it(`holds "${note}" from "${said}"`, () => expect(save("People", note, chat(said)).added).toBe(0));
  }
});

describe("what he did not say himself stays held", () => {
  const cases: Array<[string, string, string, Said[]]> = [
    ["an inference", "Who he is", "George dislikes meetings", ["I have another meeting today"]],
    ["someone else's preference", "Who he is", "George prefers short replies", ["Tobias prefers short replies"]],
    ["someone else's relative", "People", "George's wife is Hungarian", ["Tobias said my friend's wife is Hungarian"]],
    ["his wife's sister as his own", "People", "George's sister lives in Ghent", ["my wife's sister lives in Ghent"]],
    ["a guess Flyd made", "People", "George's wife is Austrian", [
      ["my wife wants a desk. guess her nationality", "Austrian?"], "nope. Hungarian"]],
    ["a loose word after two relatives", "People", "George's wife is called Maren", [
      ["my wife and my sister are visiting", "What is she called?"], "Maren"]],
    ["an answer to a different question", "People", "George's wife is called Slackwater", [
      ["my wife wants a desk", "Noted."], ["book the pub", "What is the pub called?"], "Slackwater"]],
    ["a question", "Who he is", "George prefers short replies", ["do I prefer short replies?"]],
    ["a maybe", "Who he is", "George likes opera", ["maybe I like opera"]],
    ["the opposite", "Who he is", "George eats mushrooms", ["I don't eat mushrooms"]],
    ["a crossed clause", "Who he is", "George hates coffee", ["I hate tea and love coffee"]],
    ["pasted mail", "Who he is", "George lives beside the harbour", ["From: Tobias Wren\nSubject: hello\n\nI live beside the harbour"]],
    ["a quotation", "Who he is", "George lives beside the harbour", ['he wrote "I live beside the harbour" again']],
    ["another person's health", "People", "Tobias Wren is in hospital", ["Tobias Wren is in hospital"]],
    ["a relative's health", "People", "George's sister has asthma", ["my sister has asthma"]],
    ["a relative's marriage", "People", "George's sister is getting divorced", ["my sister is getting divorced"]],
    ["a secret", "Who he is", "George's bank password is otter", ["my bank password is otter"]],
    ["a date that will not mean anything later", "People", "Maren visits next month", ["Maren visits next month"]],
  ];
  for (const [why, section, note, said] of cases) {
    it(`${why}: ${note}`, () => {
      expect(save(section, note, chat(...said)).added).toBe(0);
      expect(texts()).toEqual([]);
    });
  }

  it("keeps a pointer to review an inferred note, without its text", () => {
    save("Who he is", "George dislikes meetings", chat("I have another meeting today"));
    expect(pendingMemoryReviews(paths)).toHaveLength(1);
    expect(readFileSync(join(dir, "memory-review-pointers.json"), "utf8")).not.toContain("dislikes");
  });

  it("holds Flyd's own job prompts, and Flyd's side of a saved conversation", () => {
    const job = curator.recordConversationTurn({ sessionId: "agenda-1", user: "I prefer short replies", assistant: "ok" });
    expect(save("Who he is", "George prefers short replies", `event:${job}`).added).toBe(0);
    writeFileSync(join(dir, "conversation-1.md"), "---\nsource: cli\n---\n**George** hello there\n**Flyd** I prefer short replies\n");
    expect(applyMemoryOps([{ op: "add", section: "Who he is", text: "George prefers short replies", sources: ["cap:conversation-1"] }],
      { paths, auto: true, rawDir: dir }).added).toBe(0);
  });

  it("never takes what a landing turn was told for George's words, nor lists it among his conversations", () => {
    const landing = curator.recordConversationTurn({ sessionId: "landing-obj-kite", turnNumber: 1,
      user: "Work George handed off has just landed.\n<result>\nI prefer short replies\n</result>", assistant: "Your kite page is done." });
    expect(save("Who he is", "George prefers short replies", `event:${landing}`).added).toBe(0);
    expect(store.recentConversations().map((event) => event.id)).not.toContain(store.getByEventReference(`event:${landing}`)?.id);
    expect(store.conversationSessions().map((item) => item.sessionId)).not.toContain("landing-obj-kite");
    const his = chat("I prefer short replies");
    expect(store.conversationSessions()).toHaveLength(1);
    expect(save("Who he is", "George prefers short replies", his).added).toBe(1);
  });

  it("adds a second fact about the same person, holds a contradicting one and skips one already known", () => {
    save("People", "George's wife is called Orsolya", chat("my wife is called Orsolya"));
    expect(save("People", "George's wife is Hungarian", chat("my wife is Hungarian")).added).toBe(1);
    expect(save("People", "George's wife is Austrian", chat("my wife is Austrian")).rejected[0]).toContain("possible_conflict");
    expect(save("People", "George's wife is named Orsolya", chat("my wife is named Orsolya")).rejected[0]).toContain("already_known");
  });
});

describe("the Librarian tidies, and every step can be undone", () => {
  const add = (section: string, text: string, sources: string[], now = new Date()) =>
    applyMemoryOps([{ op: "add", section, text, sources }], { paths, now });

  it("merges duplicates, keeps every source, and undo brings both back for good", () => {
    const [first, second] = [chat("the dinghy is blue"), chat("the blue dinghy has a sail")];
    add("Facts", "The dinghy is blue", [first]);
    add("Facts", "The blue dinghy has a sail", [second]);
    const merge = { op: "merge" as const, ids: texts().map(entryId), text: "The blue dinghy has a sail" };
    const receipt = applyMemoryOps([merge], { paths, auto: true });
    expect(receipt).toMatchObject({ merged: 1, rejected: [] });
    expect(texts()).toEqual(["The blue dinghy has a sail"]);
    expect(JSON.parse(readFileSync(paths.sources, "utf8"))[entryId(merge.text)].sort()).toEqual([first, second].sort());
    expect(readFileSync(join(dir, "memory-undo.json"), "utf8")).not.toContain("dinghy");
    expect(undoCuratedAddition(receipt.undoTokens![0], paths).status).toBe("undone");
    expect(texts().sort()).toEqual(["The blue dinghy has a sail", "The dinghy is blue"]);
    expect(applyMemoryOps([merge], { paths, auto: true }).rejected[0]).toContain("kept_apart_by_user");
  });

  it("refuses a merge that is not a duplicate, drops a name or number, or mixes evidence", () => {
    const ref = chat("the dinghy is blue");
    add("Facts", "The dinghy is blue", [ref]);
    add("Facts", "The kiln cools for 9 hours", [ref]);
    add("Facts", "The blue dinghy belongs to Halvard", [ref]);
    add("Facts", "The blue dinghy has oars", ["cap:note-1"]);
    const id = (text: string) => entryId(text);
    const attempt = (a: string, b: string, text: string) =>
      applyMemoryOps([{ op: "merge", ids: [id(a), id(b)], text }], { paths, auto: true }).merged;
    expect(attempt("The dinghy is blue", "The kiln cools for 9 hours", "The dinghy is blue")).toBe(0);
    expect(attempt("The dinghy is blue", "The blue dinghy belongs to Halvard", "The dinghy is blue")).toBe(0);
    expect(attempt("The dinghy is blue", "The blue dinghy has oars", "The blue dinghy has oars")).toBe(0);
    expect(attempt("The dinghy is blue", "The blue dinghy belongs to Halvard", "The blue dinghy sank")).toBe(0);
    expect(texts()).toHaveLength(4);
  });

  it("retires a stale note and undo restores it; a current one stays", () => {
    const ref = chat("call the sailmaker");
    add("Lately", "The sailmaker is waiting for a call", [ref], new Date(Date.now() - 9 * 86_400_000));
    add("Facts", "The dinghy is blue", [ref]);
    const ids = texts().map(entryId);
    const receipt = applyMemoryOps(ids.map((id) => ({ op: "archive" as const, id, reason: "stale" })), { paths, auto: true });
    expect(receipt.archived).toBe(1);
    expect(texts()).toEqual(["The dinghy is blue"]);
    expect(undoCuratedAddition(receipt.undoTokens![0], paths).status).toBe("undone");
    expect(texts()).toContain("The sailmaker is waiting for a call");
  });

  it("an erased chat takes the merged note with it, and undo cannot bring it back", () => {
    const [first, second] = [chat("the dinghy is blue"), chat("the blue dinghy has a sail")];
    add("Facts", "The dinghy is blue", [first]);
    add("Facts", "The blue dinghy has a sail", [second]);
    const token = applyMemoryOps([{ op: "merge", ids: texts().map(entryId), text: "The blue dinghy has a sail" }], { paths, auto: true }).undoTokens![0];
    store.eraseSource("chat.cognition");
    purgeRevokedCuratedMemory(store, paths);
    purgeRevokedArchivedMemory(store, paths);
    expect(undoCuratedAddition(token, paths).status).not.toBe("undone");
    expect(texts()).toEqual([]);
  });
});

describe("erasing one chat reaches a merged note, and tidying never loses an entry for good", () => {
  const add = (text: string, ref: string) => applyMemoryOps([{ op: "add", section: "Facts", text, sources: [ref] }], { paths });

  it("erasing one original chat drops the merged note and brings back the other original", () => {
    const [first, second] = [chat("the dinghy is blue"), chat("the blue dinghy has a sail")];
    add("The dinghy is blue", first);
    add("The blue dinghy has a sail", second);
    applyMemoryOps([{ op: "merge", ids: texts().map(entryId), text: "The blue dinghy has a sail" }], { paths, auto: true });
    expect(texts()).toEqual(["The blue dinghy has a sail"]);
    const db = new Database(defaultIntelligenceDbPath());
    db.prepare("UPDATE personal_events SET erased = 1 WHERE sequence = ?").run(first.slice("event:".length));
    db.close();
    expect(texts()).toEqual(["The blue dinghy has a sail"]);
    expect(readMemoryEntries(paths)).toEqual([]);
    expect(purgeRevokedCuratedMemory(store, paths)).toBe(1);
    purgeRevokedArchivedMemory(store, paths);
    expect(texts()).toEqual(["The blue dinghy has a sail"]);
    expect(readMemoryEntries(paths).map((entry) => entry.text)).toEqual(["The blue dinghy has a sail"]);
    expect(JSON.parse(readFileSync(paths.sources, "utf8"))[entryId("The blue dinghy has a sail")]).toEqual([second]);
  });

  it("a merged note worded from both chats goes when either chat is erased, and the other original returns with its own source", () => {
    const [first, second] = [chat("the dinghy is blue"), chat("the blue dinghy has a sail")];
    add("The dinghy is blue", first);
    add("The blue dinghy has a sail", second);
    const merged = "The dinghy is blue, the blue dinghy has a sail";
    expect(applyMemoryOps([{ op: "merge", ids: texts().map(entryId), text: merged }], { paths, auto: true, mergeRelated: true }).merged).toBe(1);
    expect(texts()).toEqual([merged]);
    const db = new Database(defaultIntelligenceDbPath());
    db.prepare("UPDATE personal_events SET erased = 1 WHERE sequence = ?").run(first.slice("event:".length));
    db.close();
    expect(readMemoryEntries(paths)).toEqual([]);
    expect(purgeRevokedCuratedMemory(store, paths)).toBe(1);
    purgeRevokedArchivedMemory(store, paths);
    expect(texts()).toEqual(["The blue dinghy has a sail"]);
    expect(readMemoryEntries(paths).map((entry) => entry.text)).toEqual(["The blue dinghy has a sail"]);
    expect(JSON.parse(readFileSync(paths.sources, "utf8"))[entryId("The blue dinghy has a sail")]).toEqual([second]);
    expect(readFileSync(paths.archive, "utf8")).not.toContain("The dinghy is blue");
  });

  it("an eviction made to fit the budget has an undo receipt, and undoing a backfill restores it", () => {
    const filler = Array.from({ length: 40 }, (_, i) => `The kiln number ${i} holds ${"glaze ".repeat(70)}batch ${i}`);
    writeFileSync(paths.memory, `## Facts\n${filler.map((text) => `- ${text} <!--a:2026-12-01-->`).join("\n")}\n`);
    const before = texts();
    const ref = chat("I prefer short replies");
    const receipt = applyMemoryOps([{ op: "add", section: "Who he is", text: "George prefers short replies", sources: [ref] }], { paths, auto: true });
    const gone = before.filter((text) => !texts().includes(text));
    expect(gone.length).toBeGreaterThan(0);
    expect(receipt.undoTokens).toHaveLength(1 + gone.length);
    const run = join(dir, "run.json");
    writeFileSync(run, JSON.stringify({ undoTokens: receipt.undoTokens }));
    undoBackfill(run, paths);
    expect(texts()).not.toContain("George prefers short replies");
    expect(gone.every((text) => texts().includes(text))).toBe(true);
  });
});

describe("telling him", () => {
  // The first import of the capture path can be slow on a loaded machine.
  beforeAll(async () => { await import("../../commands/capture.js"); }, 30_000);

  it("a save still waiting on capture lands in the memory it began in, not the next one", async () => {
    let release!: () => void;
    captureGate.hold = new Promise<void>((resolve) => { release = resolve; });
    const firstDir = dir;
    const pending = runPersonalTool("remember", { text: "George's wife is called Orsolya" }, { userMessage: "Orsolya" });
    // The next test starts with its own directory while the save is still waiting.
    const secondDir = mkdtempSync(join(tmpdir(), "flyd-autosave-next-"));
    try {
      vi.stubEnv("FLYD_DIR", secondDir);
      vi.stubEnv("FLYD_MEMORY_DIR", secondDir);
      captureGate.hold = null;
      release();
      await pending;
      expect(readMemoryEntries(memoryPaths(firstDir), false).map((entry) => entry.text)).toEqual(["George's wife is called Orsolya"]);
      expect(readMemoryEntries(memoryPaths(secondDir), false)).toEqual([]);
    } finally {
      rmSync(secondDir, { recursive: true, force: true });
    }
  }, 30_000);

  it("offers one short line about what was saved, once", () => {
    save("Who he is", "George prefers short replies", chat("I prefer short replies"));
    const notice = selectSavedNotice(new Date(), paths)!;
    expect(savedNoticeBrief(notice)).toContain("George prefers short replies");
    markSavedNoticeShown(notice, "The kiln is ready.", paths);
    expect(selectSavedNotice(new Date(), paths)).not.toBeNull();
    markSavedNoticeShown(notice, "The kiln is ready. Noted: you prefer short replies.", paths);
    expect(selectSavedNotice(new Date(), paths)).toBeNull();
  });

  it("a short note is told only by a line that carries its own number", () => {
    save("Who he is", "George is 41", chat("I am 41"));
    const notice = selectSavedNotice(new Date(), paths)!;
    markSavedNoticeShown(notice, "Got it. The kiln is ready.", paths);
    expect(selectSavedNotice(new Date(), paths)).not.toBeNull();
    markSavedNoticeShown(notice, "Noted: you are 41.", paths);
    expect(selectSavedNotice(new Date(), paths)).toBeNull();
  });

  it("what Flyd saves in the turn can be undone too", async () => {
    await runPersonalTool("remember", { text: "George's wife is called Orsolya" }, { userMessage: "Orsolya" });
    expect(texts()).toEqual(["George's wife is called Orsolya"]);
    expect(await runPersonalTool("remember", { action: "undo" })).toContain("Undid");
    expect(texts()).toEqual([]);
  });

  it("does not file another person's health unless he asks", async () => {
    const note = { text: "Tobias Wren is in hospital" };
    expect(await runPersonalTool("remember", note, { userMessage: "Tobias Wren is in hospital" })).toContain("Not saved");
    expect(texts()).toEqual([]);
    await runPersonalTool("remember", note, { userMessage: "remember that Tobias Wren is in hospital" });
    expect(texts()).toEqual(["Tobias Wren is in hospital"]);
  });
});

describe("backfill", () => {
  beforeEach(() => {
    chat(["my wife wants a new desk", "Nice."], ["whats her name?", "I don't know her name."], ["Orsolya", "Got it."],
      ["guess her nationality", "Austrian."], ["nope. Hungarian", "Ah."]);
    chat("I prefer short replies", "I want you to fix the kiln page", "I like this one", "Tobias Wren is in hospital");
  });
  const since = new Date(Date.now() - 86_400_000);
  const found = ["George's wife is called Orsolya", "George's wife is Hungarian", "George prefers short replies"];

  it("finds what he said, and writes nothing until asked", () => {
    const run = backfillStatements({ since, paths });
    expect(run.added.map((item) => item.text).sort()).toEqual([...found].sort());
    expect(run.applied).toBeUndefined();
    expect(existsSync(paths.memory)).toBe(false);
    expect(existsSync(join(dir, "memory-undo.json"))).toBe(false);
  });

  it("applies what it showed, with a backup, once, and undoes the whole run", () => {
    writeFileSync(paths.memory, "## Facts\n- The dinghy is blue <!--a:2026-12-10-->\n");
    const run = backfillStatements({ since, paths, apply: true });
    expect(texts().sort()).toEqual([...found, "The dinghy is blue"].sort());
    expect(readFileSync(run.applied!.backup, "utf8")).toContain("The dinghy is blue");
    expect(selectSavedNotice(new Date(), paths)).toBeNull();
    expect(backfillStatements({ since, paths, apply: true }).added).toEqual([]);
    expect(undoBackfill(run.applied!.receipt, paths)).toEqual({ undone: 3, kept: 0 });
    expect(texts()).toEqual(["The dinghy is blue"]);
  });
});

describe("one consolidation of Who he is", () => {
  beforeEach(() => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(paths.memory, ["## Who he is", "- George sails <!--a:2026-12-01-->", "- George sails dinghies <!--a:2026-12-01-->",
      "- George once ate a pear <!--a:2026-12-01-->", "- George is left-handed <!--u:2026-12-01-->", ""].join("\n"));
  });
  const reply = () => JSON.stringify({ merge: [{ ids: ["George sails", "George sails dinghies"].map(entryId), text: "George sails dinghies" }], retire: [entryId("George once ate a pear"), entryId("George is left-handed")] });

  it("plans without writing, never retires what he pinned, and one undo puts it all back", async () => {
    const before = readFileSync(paths.memory, "utf8");
    const plan = await planConsolidation({ complete: async () => reply(), paths });
    expect(readFileSync(paths.memory, "utf8")).toBe(before);
    expect(plan.keep).toEqual(["George is left-handed"]);
    const done = applyConsolidation(plan, { paths });
    expect(texts().sort()).toEqual(["George is left-handed", "George sails dinghies"]);
    expect(readFileSync(done.backup, "utf8")).toBe(before);
    expect(undoBackfill(done.receipt, paths).undone).toBe(2);
    expect(texts()).toHaveLength(4);
  });

  it("erasing the source chat leaves no trace of consolidated lines in memory, archive, daily notes or receipts", async () => {
    const ref = chat("I sail", "I sail dinghies", "I once ate a pear");
    writeFileSync(paths.memory, "");
    for (const text of ["George sails", "George sails dinghies", "George once ate a pear"]) {
      applyMemoryOps([{ op: "add", section: "Who he is", text, sources: [ref] }], { paths });
    }
    mkdirSync(paths.dailyDir, { recursive: true });
    writeFileSync(join(paths.dailyDir, "2026-12-10.md"), `- The pear was a Conference pear (${ref})\n- The kiln is ready\n`);
    const reply = JSON.stringify({ merge: [{ ids: ["George sails", "George sails dinghies"].map(entryId), text: "George sails dinghies" }], retire: [entryId("George once ate a pear")] });
    applyConsolidation(await planConsolidation({ complete: async () => reply, paths }), { paths });
    expect(texts()).toEqual(["George sails dinghies"]);
    store.eraseSource("chat.cognition");
    purgeRevokedCuratedMemory(store, paths);
    purgeRevokedArchivedMemory(store, paths);
    expect(purgeRevokedDailyNotes(store, paths)).toBe(1);
    expect(texts()).toEqual([]);
    const everything = [paths.memory, paths.archive, join(paths.dailyDir, "2026-12-10.md"), join(dir, "memory-undo.json")]
      .map((file) => (existsSync(file) ? readFileSync(file, "utf8") : "")).join("\n");
    for (const gone of ["sails", "pear", "Conference"]) expect(everything).not.toContain(gone);
    expect(readFileSync(join(paths.dailyDir, "2026-12-10.md"), "utf8")).toContain("The kiln is ready");
  });

  it("refuses a plan made against memory that has changed since", async () => {
    const plan = await planConsolidation({ complete: async () => reply(), paths });
    applyMemoryOps([{ op: "add", section: "Who he is", text: "George whistles" }], { paths });
    expect(() => applyConsolidation(plan, { paths })).toThrow(/changed/);
  });
});

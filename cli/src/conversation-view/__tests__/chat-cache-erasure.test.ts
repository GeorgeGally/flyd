import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { ReplySummarizer } from "../summaries.js";
import { AnswerInterpreter } from "../interpret.js";
import { chatCacheEpoch, purgeErasedChatViewCaches } from "../chat-cache-erasure.js";

let dir: string;
let formerFlyd: string | undefined;
beforeEach(() => {
  formerFlyd = process.env.FLYD_DIR;
  dir = mkdtempSync(join(tmpdir(), "flyd-chat-cache-erasure-"));
  process.env.FLYD_DIR = dir;
  new IntelligenceEventStore().close();
});
afterEach(() => {
  if (formerFlyd === undefined) delete process.env.FLYD_DIR;
  else process.env.FLYD_DIR = formerFlyd;
  rmSync(dir, { recursive: true, force: true });
});

describe("erased user-chat cache values", () => {
  it("deletes derived cache values but leaves unrelated local files intact", () => {
    const root = join(dir, "view");
    mkdirSync(root, { recursive: true });
    for (const file of ["summaries.json", "interpretations.json", "summaries.json.324.tmp", "unrelated.json"])
      writeFileSync(join(root, file), "private-user-words");
    expect(purgeErasedChatViewCaches(root)).toBe(3);
    expect(purgeErasedChatViewCaches(root)).toBe(0);
    expect(existsSync(join(root, "unrelated.json"))).toBe(true);
    for (const file of ["summaries.json", "interpretations.json", "summaries.json.324.tmp"])
      expect(existsSync(join(root, file))).toBe(false);
  });

  it("retains only new, source-generation-tagged summaries through repeated erasure sweeps", () => {
    const view = join(dir, "view");
    mkdirSync(view, { recursive: true });
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); } finally { store.close(); }
    const epoch = chatCacheEpoch();
    const old = "before erasure", fresh = "after erasure";
    writeFileSync(join(view, "summaries.json"), JSON.stringify({
      [ReplySummarizer.key(old)]: { summary: "private old", provider: "old", at: new Date().toISOString() },
      [ReplySummarizer.key(fresh)]: { summary: "Fresh response", provider: "safe",
        at: new Date().toISOString(), sourceEpoch: epoch },
    }));
    expect(purgeErasedChatViewCaches(view)).toBe(1);
    expect(purgeErasedChatViewCaches(view)).toBe(0);
    const source = new ReplySummarizer({ providers: [], cacheFile: join(view, "summaries.json") });
    expect(source.cached(old)).toBeUndefined();
    expect(source.cached(fresh)).toBe("Fresh response");
    expect(readFileSync(join(view, "summaries.json"), "utf8")).not.toContain("private old");
  });

  it("does not load legacy cache bytes when a tombstone predates process startup", () => {
    const view = join(dir, "view");
    mkdirSync(view, { recursive: true });
    const old = "private old conversation";
    writeFileSync(join(view, "summaries.json"), JSON.stringify({
      [ReplySummarizer.key(old)]: { summary: "Erased text from disk", provider: "old", at: new Date().toISOString() },
    }));
    writeFileSync(join(view, "interpretations.json"), JSON.stringify({
      [AnswerInterpreter.key(old)]: { text: "Erased interpretation", at: new Date().toISOString(), screened: true },
    }));
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); } finally { store.close(); }
    const summarizer = new ReplySummarizer({ providers: [], cacheFile: join(view, "summaries.json") });
    const interpreter = new AnswerInterpreter({
      complete: async () => "new", cacheFile: join(view, "interpretations.json"),
      profile: () => null, memory: () => null,
    });
    expect(summarizer.cached(old)).toBeUndefined();
    expect(interpreter.cached(old)).toBeUndefined();
  });

  it("withdraws an already-cached interpreted answer immediately after erasure", () => {
    const cacheFile = join(dir, "view", "interpretations.json");
    mkdirSync(join(dir, "view"), { recursive: true });
    const answer = "private old answer";
    writeFileSync(cacheFile, JSON.stringify({
      [AnswerInterpreter.key(answer)]: { text: "Sensitive old interpretation", at: new Date().toISOString(), screened: true },
    }));
    const reader = new AnswerInterpreter({ complete: async () => "A new result", cacheFile,
      profile: () => null, memory: () => null });
    expect(reader.cached(answer)).toBe("Sensitive old interpretation");
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); }
    finally { store.close(); }
    expect(reader.cached(answer)).toBeUndefined();
  });

  it("does not let an in-flight model completion restore text after chat revocation", async () => {
    const path = join(dir, "view", "summaries.json");
    let release: (value: string) => void = () => {};
    const awaiting = new Promise<string>(resolve => { release = resolve; });
    const summarizer = new ReplySummarizer({
      providers: [{ name: "controlled", summarize: async () => awaiting }],
      cacheFile: path,
    });
    expect(chatCacheEpoch()).toBe("no-chat-erasure");
    const before = summarizer.request("private original conversation");
    // Ensure its one provider call has actually started before erasure.
    await Promise.resolve();
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); }
    finally { store.close(); }
    purgeErasedChatViewCaches(join(dir, "view"));
    release("private original conversation summarized");
    expect(await before).toBeUndefined();
    expect(summarizer.cached("private original conversation")).toBeUndefined();
    expect(existsSync(path)).toBe(false);
    expect(chatCacheEpoch()).not.toBe("no-chat-erasure");
  });

  it("withdraws an in-memory cache written before the erasure even before a sweep", async () => {
    const path = join(dir, "view", "summaries.json");
    const summarizer = new ReplySummarizer({
      providers: [{ name: "controlled", summarize: async () => "Private answer" }], cacheFile: path,
    });
    expect(await summarizer.request("private original conversation")).toBe("Private answer");
    expect(readFileSync(path, "utf8")).toContain("Private answer");
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); }
    finally { store.close(); }
    expect(summarizer.cached("private original conversation")).toBeUndefined();
  });
});

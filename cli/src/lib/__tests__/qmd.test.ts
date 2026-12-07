import { mkdtempSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addCollection: vi.fn(async () => undefined),
  createStore: vi.fn(),
  listCollections: vi.fn(),
  mkdir: vi.fn(async () => undefined),
  embed: vi.fn(async () => ({ errors: 0 })),
  update: vi.fn(async () => ({
    collections: 1,
    indexed: 1,
    updated: 0,
    unchanged: 0,
    removed: 0,
    needsEmbedding: 1,
  })),
}));

vi.mock("@tobilu/qmd", () => ({ createStore: mocks.createStore }));
vi.mock("fs/promises", () => ({ mkdir: mocks.mkdir }));

describe("QMD Flyd collections", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.listCollections.mockResolvedValue([
      {
        name: "flyd-raw",
        pwd: "/old/flyd/raw",
        glob_pattern: "**/*.md",
        doc_count: 0,
        active_count: 0,
        last_modified: null,
        includeByDefault: true,
      },
    ]);
    mocks.createStore.mockResolvedValue({
      addCollection: mocks.addCollection,
      listCollections: mocks.listCollections,
      update: mocks.update,
      embed: mocks.embed,
    });
  });

  it("repairs Flyd-owned collection paths before a strict refresh", async () => {
    const root = mkdtempSync(join(tmpdir(), "qmd-collection-"));
    vi.stubEnv("FLYD_DIR", root);
    const { updateRawStrict } = await import("../qmd.js");

    await updateRawStrict();

    expect(mocks.addCollection).toHaveBeenCalledWith(
      "flyd-raw",
      { path: join(root, "raw"), pattern: "**/*.md" },
    );
    expect(mocks.addCollection).toHaveBeenCalledWith(
      "flyd-wiki",
      { path: join(root, "wiki"), pattern: "**/*.md" },
    );
    expect(mocks.update).toHaveBeenCalledWith({ collections: [ "flyd-raw" ] });
    rmSync(root, { recursive: true, force: true });
  });
  it("records partial embedding failures and clears them after a successful retry", async () => {
    const root = mkdtempSync(join(tmpdir(), "qmd-failure-"));
    vi.stubEnv("FLYD_DIR", root);
    const { embedRawStrict } = await import("../qmd.js");
    const marker = join(root, "index-status", "embed-failed");
    try {
      mocks.embed.mockResolvedValueOnce({ errors: 2 });
      await expect(embedRawStrict()).rejects.toThrow("2 chunks");
      expect(existsSync(marker)).toBe(true);
      await embedRawStrict();
      expect(existsSync(marker)).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  // Source-erasure plan: the chat erasure sweep reconciles the memory index; a Mac that never built one has nothing to remove.
  it("reconciles nothing, without opening an index, where none was ever built", async () => {
    vi.stubEnv("XDG_CACHE_HOME", mkdtempSync(join(tmpdir(), "qmd-none-")));
    const { reconcileErasedMemoryIndexes } = await import("../qmd.js");
    expect(await reconcileErasedMemoryIndexes()).toEqual({ removed: 0 });
    expect(mocks.createStore).not.toHaveBeenCalled();
  });

  it("removes erased files from both collections of a built index", async () => {
    const cache = mkdtempSync(join(tmpdir(), "qmd-built-"));
    vi.stubEnv("XDG_CACHE_HOME", cache);
    vi.stubEnv("FLYD_DIR", mkdtempSync(join(tmpdir(), "qmd-flyd-")));
    mkdirSync(join(cache, "qmd"), { recursive: true });
    writeFileSync(join(cache, "qmd", "index.sqlite"), "");
    mocks.update.mockResolvedValueOnce({ collections: 2, indexed: 0, updated: 0, unchanged: 0, removed: 3, needsEmbedding: 0 });
    const { reconcileErasedMemoryIndexes } = await import("../qmd.js");
    expect(await reconcileErasedMemoryIndexes()).toEqual({ removed: 3 });
    expect(mocks.update).toHaveBeenCalledWith({ collections: ["flyd-raw", "flyd-wiki"] });
  });
});

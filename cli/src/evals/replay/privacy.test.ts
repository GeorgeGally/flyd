import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deniedTerms, denyList, runLocalCases } from "./local.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const terms = denyList();

describe("committed fixtures", () => {
  it.skipIf(!terms)("hold nothing from the local deny-list", () => {
    const dirty = readdirSync(here, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.(?:ts|json|md)$/.test(name))
      .map((name) => ({ name, count: deniedTerms(readFileSync(join(here, name), "utf8"), terms!).length }))
      .filter(({ count }) => count > 0);
    // The file and a count, never the term: this message can end up in a public log.
    expect(dirty).toEqual([]);
  });

  it("match a denied term as a whole word in any case, and nothing else", () => {
    expect(deniedTerms("Ask tobias  wren about it", ["Tobias Wren", "bias", "Ilse"])).toEqual(["Tobias Wren"]);
    expect(deniedTerms("C++ (beta)", ["(beta)", "c++"])).toEqual(["(beta)", "c++"]);
  });
});

describe("local cases", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-replay-local-")); });
  afterEach(() => { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

  it("has no deny-list and no cases where the folder is missing", async () => {
    expect(denyList(join(dir, "none"))).toBeNull();
    expect(await runLocalCases(join(dir, "none"))).toEqual({ files: 0, cases: 0, passed: 0, failed: 0, unreadable: 0 });
  });

  it("are counted on both paths and never quoted", async () => {
    const message = "where did I leave the tide clock?";
    writeFileSync(join(dir, "deny-list.txt"), "# people\nOrsolya\n\n");
    writeFileSync(join(dir, "a.json"), JSON.stringify([
      { id: "holds", about: "", message, expect: { shows: [message] } },
      { id: "misses", about: "", message, expect: { shows: ["behind the piano"] }, answer: "Ask Katinka.", paths: ["sure"] },
    ]));
    writeFileSync(join(dir, "b.json"), "{ not json");
    writeFileSync(join(dir, "c.json"), JSON.stringify({ id: "no-expectation", message }));
    const printed = (["log", "info", "warn", "error"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    expect(await runLocalCases(dir)).toEqual({ files: 3, cases: 2, passed: 2, failed: 1, unreadable: 2 });
    expect(printed.flatMap((spy) => spy.mock.calls)).toEqual([]);
    expect(denyList(dir)).toEqual(["Orsolya"]);
  });

  // `npm run eval:replay` only: an ordinary test run never opens his real turns.
  it.runIf(process.env.FLYD_REPLAY_LOCAL === "1")("from this Mac are run, and only counts are printed", async () => {
    const { files, cases, passed, failed, unreadable } = await runLocalCases();
    console.log(files
      ? `local replay: ${cases} cases in ${files} files; ${passed} turns passed, ${failed} failed, ${unreadable} files unreadable`
      : "local replay: no cases on this machine");
  }, 600_000);
});

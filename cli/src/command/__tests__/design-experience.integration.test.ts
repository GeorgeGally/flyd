import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FlydDesk } from "../../conversation-view/flyd-desk.js";
import { contextImages, dispatchDesignMate, readContext } from "../design-mate.js";
import { designFollowup } from "../followup.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { writeFileSync } from "node:fs";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
let home: string;
const env = ["FLYD_COMMAND_DIR", "FLYD_LABS_DIR", "FLYD_ASKS_DIR"];
const previous: Record<string, string | undefined> = {};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-experience-"));
  for (const key of env) previous[key] = process.env[key];
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_LABS_DIR = join(home, "labs");
  process.env.FLYD_ASKS_DIR = join(home, "view", "asks");
});
afterEach(() => {
  for (const key of env) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
  rmSync(home, { recursive: true, force: true });
});

describe("real desk image lineage into two design rounds", () => {
  it("retains both pixel payloads and their typed roles, then refuses a deleted original", async () => {
    let capture!: (refs: string[]) => void;
    const attached = new Promise<string[]>((resolve) => { capture = resolve; });
    const desk = new FlydDesk({
      dir: process.env.FLYD_ASKS_DIR!,
      answer: async (_question, _history, _onStep, turn) => {
        capture(turn?.attachmentRefs ?? []);
        return "Working on the design.";
      },
    });
    desk.ask("Redesign this. The first is my inspiration; the second is the current screen.", [
      { mediaType: "image/png", data: PNG.toString("base64") },
      { mediaType: "image/png", data: PNG.toString("base64") },
    ]);
    const paths = await attached;
    expect(paths).toHaveLength(2);
    expect(readdirSync(join(home, "view", "asks", "images"))).toHaveLength(2);
    expect(paths.map((path) => readFileSync(path))).toEqual([PNG, PNG]);

    const first = dispatchDesignMate({
      originalMessage: "Redesign this. The first is my inspiration; the second is the current screen.",
      intendedOutcome: "New checkout design", doneWhen: ["two tested directions"],
      contextRefs: paths,
    });
    const firstSeen = contextImages(readContext(first.id));
    expect(firstSeen.missing).toEqual([]);
    expect(readContext(first.id).references?.map((item) => item.role)).toEqual(["inspiration", "current"]);
    expect(firstSeen.images).toHaveLength(2);
    expect(firstSeen.lines).toEqual(expect.arrayContaining([
      expect.stringContaining("inspiration George supplied"),
      expect.stringContaining("George's own picture of what exists today"),
    ]));
    expect(firstSeen.images.map((value) => Buffer.from(value.split(",")[1]!, "base64")))
      .toEqual([PNG, PNG]);

    const second = await designFollowup(first, "Try a calmer, less glossy direction");
    expect(second.request.parentRequestId).toBe(first.id);
    expect(second.request.contextRefs).toEqual(expect.arrayContaining([
      `domain:${first.id}`, ...paths,
    ]));
    const secondSeen = contextImages(readContext(second.id));
    expect(secondSeen.images).toEqual(firstSeen.images);
    expect(secondSeen.lines).toEqual(firstSeen.lines);

    rmSync(paths[0]!);
    await expect(designFollowup(second, "One more round")).rejects.toThrow(/missing or revoked/);
    // Restoring file bytes is not permission to resurrect erased source context.
    writeFileSync(paths[0]!, PNG);
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); } finally { store.close(); }
    await expect(designFollowup(second, "After erasure")).rejects.toThrow(/sources were revoked/);
  });
});

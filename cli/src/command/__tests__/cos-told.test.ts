import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { Dispatch } from "../cos/dispatch.js";
import { listObjectives, openObjective, readObjective } from "../cos/objectives.js";
import { asksAboutWork, workStatusForQuestion } from "../cos/steer.js";
import { noteTold, pullRequestOf, toldWith } from "../cos/told.js";
import { cosTick } from "../cos/tick.js";
import type { CosReport } from "../cos/types.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-told-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_BACKGROUND_JOBS_DIR = join(home, "jobs");
  process.env.FLYD_COS = "1";
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_BACKGROUND_JOBS_DIR;
  delete process.env.FLYD_COS;
  rmSync(home, { recursive: true, force: true });
});

const brief = (outcome = "Tidy the settings page") => JSON.stringify({
  team: "coding", outcome, done_when: ["it is tidy"],
  project: { name: "flyd", root: home }, decisions: { comes_back: [], settled_by_policy: [] },
});

function harness(dispatch: Dispatch) {
  const said: CosReport[] = [];
  const deps = {
    store: new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") }),
    dispatch, say: async (report: CosReport) => { said.push(report); }, complete: async () => brief(),
  };
  return { said, deps };
}

describe("what the Chief of Staff tells Flyd is kept once", () => {
  it("says 'Started' when work goes out, and not again on later passes", async () => {
    const run = harness(async (_objective, _brief, requestId) => ({ ref: requestId }));
    const objective = openObjective({ words: "tidy the settings page", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(run.deps);
    await cosTick(run.deps);
    await cosTick(run.deps);
    const told = readObjective(objective.id)!.told ?? [];
    expect(told.map((line) => [line.kind, line.line])).toEqual([["took", "I took this as: Tidy the settings page."], ["started", "Started: Tidy the settings page"]]);
  });

  it("never puts a brief's paths or internal wording under his message", async () => {
    for (const outcome of ["In /Users/george/Documents/flyd, update the chat", "Inspect the live CoS task, routing state"]) {
      const run = harness(async (_objective, _brief, requestId) => ({ ref: requestId }));
      const objective = openObjective({ words: "update the chat", flydNotes: "", origin: { surface: "chat" } });
      await cosTick({ ...run.deps, complete: async () => brief(outcome) });
      expect(readObjective(objective.id)!.told?.find((line) => line.kind === "started")?.line).toBe("Started on it");
    }
  });

  it("answers what became of work finished days ago from the whole record, not the agenda alone", () => {
    const at = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const id = "obj-polybot-old";
    const dir = join(home, "command", "objectives");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({
      id, revision: 1, createdAt: at, updatedAt: at, origin: { surface: "chat", sessionId: "window:abcdefgh" },
      words: "Keep track of Polybot and keep improving it, and let me know how the trading is going every hour.",
      flydNotes: "", contextRefs: [], status: "done", runs: [], reportIds: ["report-1"],
      brief: { team: "life", outcome: "Establish Polybot's baseline and configure hourly updates if the path verifies.", doneWhen: ["baseline verified"], decisions: { comesBack: [], settledByPolicy: [] } },
      standingGap: { part: "let me know how the trading is going every hour", blocker: "The local database is from Nov 4.", next: "Tell me whether to check the live state instead and set up the hourly updates from it.", at },
    }));
    const history = "Flyd: I handed Polybot to the Chief of Staff.\nGeorge: what happened to that?";
    expect(asksAboutWork("and then that's the last i heard back? 6 days ago?", history)).toBe(true);
    expect(asksAboutWork("what happened to Polybot?")).toBe(true);
    const record = workStatusForQuestion("and then that's the last i heard back? 6 days ago?", history);
    expect(record).toContain("Keep track of Polybot");
    expect(record).toContain("hourly updates never started");
    expect(record).toContain("Nov 4");
    expect(record).toContain("historical, not current");
  });

  it("reads only a question that names open work or its team as one for the records", async () => {
    const run = harness(async (_objective, _brief, requestId) => ({ ref: requestId }));
    openObjective({ words: "check App Store eligibility", flydNotes: "", origin: { surface: "chat" } });
    await cosTick({ ...run.deps, complete: async () => JSON.stringify({ team: "knowledge", outcome: "Check App Store eligibility", done_when: ["sourced"] }) });
    expect(asksAboutWork("When's the librarian working on App Store eligibility?")).toBe(true);
    expect(asksAboutWork("I mean, why is the library working on it? And why is it stuck?")).toBe(true);
    expect(asksAboutWork("ok that's one, and the others?")).toBe(true);
    for (const chat of ["How's it going?", "How's your day going?", "I'm stuck on this CSS, any ideas?", "What's the weather tomorrow?"]) {
      expect(asksAboutWork(chat)).toBe(false);
    }
  });

  it("keeps a report it sends as one line, even when the tick comes round again", async () => {
    const run = harness(async () => ({ refused: "no team could take it" }));
    const objective = openObjective({ words: "tidy the settings page", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(run.deps);
    await cosTick(run.deps);
    const told = (readObjective(objective.id)!.told ?? []).filter((line) => line.kind !== "took");
    expect(run.said).toHaveLength(1);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ kind: "stuck", line: run.said[0]!.outcome });
    expect(listObjectives()).toHaveLength(1);
  });

  it("records a milestone by its id once, however often it is noted", () => {
    const objective = openObjective({ words: "x", flydNotes: "", origin: { surface: "chat" } });
    expect(noteTold(objective.id, "ready:https://github.com/o/r/pull/7", "ready", "Ready: x, https://github.com/o/r/pull/7")).toBe(true);
    expect(noteTold(objective.id, "ready:https://github.com/o/r/pull/7", "ready", "Ready: x again")).toBe(false);
    expect(readObjective(objective.id)!.told).toHaveLength(1);
    expect(toldWith(readObjective(objective.id)!, "ready:https://github.com/o/r/pull/7", "ready", "again")).toEqual({});
    expect(pullRequestOf("opened https://github.com/o/r/pull/7 today")).toBe("https://github.com/o/r/pull/7");
    expect(pullRequestOf("nothing here")).toBeUndefined();
  });
});

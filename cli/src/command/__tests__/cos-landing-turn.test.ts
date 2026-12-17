import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatToolSet, flydMayCall, flydMayRun, turnOwnerOf } from "../../runtime/conversation-responder.js";
import {
  LANDING_FRESH_MS, LANDING_HOURLY_CAP, LANDING_TURN_TIMEOUT_MS, holdForLanding, landingFacts, landingMessage, landingPending,
  landingSession, landingTurn, purgeChatErasedLandingTurns, readLandingTurn, spokenLanding, type LandingDeps,
} from "../cos/landing-turn.js";
import type { CosReport, Objective } from "../cos/types.js";

// The oracle is the accepted intent: one Flyd turn per verified landing, one unsolicited message per landing (the turn's
// words, or the templated report when the turn cannot speak), and follow-up work from the turn never lands a turn itself.

let dir: string;
const previous = { cos: process.env.FLYD_COS, command: process.env.FLYD_COMMAND_DIR };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-landing-"));
  delete process.env.FLYD_COS;
  process.env.FLYD_COMMAND_DIR = join(dir, "command");
});
afterEach(() => {
  for (const [key, value] of Object.entries({ FLYD_COS: previous.cos, FLYD_COMMAND_DIR: previous.command })) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  rmSync(dir, { recursive: true, force: true });
});

const NOW = new Date("2026-12-17T12:00:00.000Z");
const landed = (id: string, over: Partial<Objective> = {}): Objective => ({
  id, revision: 3, createdAt: "2026-12-17T09:00:00.000Z", updatedAt: "2026-12-17T11:30:00.000Z",
  origin: { surface: "agenda" }, words: "tidy the kite page", flydNotes: "", contextRefs: [], runs: [], status: "done",
  briefRevision: 0, reportIds: [`${id}:r1`],
  brief: { team: "coding", outcome: "Kite page tidied", doneWhen: [], decisions: {} as never },
  finalOutcome: { state: "verified", reportId: `${id}:r1`, briefRevision: 0, at: "2026-12-17T11:30:00.000Z", evidenceRefs: [] },
  told: [{ id: `report:${id}:r1`, at: "2026-12-17T11:30:00.000Z", kind: "done", line: "Kite page done.", text: "The kite page is tidied and checked." }],
  ...over,
} as Objective);
const reportOf = (id: string): CosReport => ({ id: `${id}:r1`, objectiveId: id, kind: "done", outcome: "Kite page done.", detail: "", evidenceRefs: [], shape: "words", artefacts: [], urgency: "today" });

/** Holds each objective's report for its landing turn, as the Chief of Staff's report step does, and returns the deps. */
function held(objectives: Objective[], over: Partial<LandingDeps> = {}): LandingDeps & { said: string[] } {
  const said: string[] = [];
  objectives.forEach((objective, index) => holdForLanding(objective, reportOf(objective.id), new Date(NOW.getTime() + index), undefined, dir));
  const byId = new Map(objectives.map((objective) => [objective.id, objective]));
  return { said, tell: async (record, line) => { said.push(line ?? record.report.outcome); }, read: (id) => byId.get(id) ?? null, now: () => NOW, dir, ...over };
}

describe("landing turn eligibility", () => {
  it("speaks for work that is done and verified, from its own recorded result", () => {
    const facts = landingFacts(landed("obj-a"), NOW)!;
    expect(facts).toMatchObject({ objectiveId: "obj-a", result: "The kite page is tidied and checked." });
    expect(landingMessage(facts)).toContain("<result>\nThe kite page is tidied and checked.\n</result>");
  });

  it.each([
    ["not verified", { finalOutcome: { state: "unverified", reportId: "obj-a:r1", briefRevision: 0, at: "2026-12-17T11:30:00.000Z", evidenceRefs: [] } }],
    ["still working", { status: "working" }],
    ["answered under his own message", { answerTurn: true }],
    ["a follow-up Flyd opened itself", { followsFrom: "obj-z" }],
    ["a standing remit's work", { responsibilityId: "resp-1" }],
    ["a lead's round", { round: { threadId: "t", factKey: "k", mayDo: ["look"] } }],
    ["initiative work", { origin: { surface: "initiative" } }],
    ["silent meeting prep", { contextRefs: ["meeting-prep:x"] }],
    ["corrected since the check", { briefRevision: 1 }],
    ["no recorded result", { told: [] }],
  ] as Array<[string, Partial<Objective>]>)("does not speak for work that is %s", (_name, over) => {
    expect(landingFacts(landed("obj-a", over), NOW)).toBeNull();
  });

  it("does not take a turn for an old landing", () => {
    expect(landingFacts(landed("obj-a"), new Date(NOW.getTime() + LANDING_FRESH_MS + 3_600_000))).toBeNull();
  });
});

describe("landingTurn: one message per landing", () => {
  it("holds the landing's card, then tells the turn's words once as the landing's one message", async () => {
    const objective = landed("obj-a");
    let turns = 0;
    const deps = held([objective], { run: async () => { turns += 1; return "The kite page is done and checked. Nothing else needs you."; } });
    expect(landingPending(objective, dir)).toBe(true);
    expect(await landingTurn(deps)).toBe(1);
    expect(await landingTurn(deps)).toBe(0);
    expect(turns).toBe(1);
    expect(deps.said).toEqual(["The kite page is done and checked. Nothing else needs you."]);
    expect(landingPending(objective, dir)).toBe(false);
    expect(spokenLanding(objective, dir)).toBe("The kite page is done and checked. Nothing else needs you.");
  });

  it("tells the templated report instead when the turn fails, and never retries the turn", async () => {
    let turns = 0;
    const deps = held([landed("obj-a")], { run: async () => { turns += 1; throw new Error("provider down"); } });
    await landingTurn(deps);
    await landingTurn(deps);
    expect(turns).toBe(1);
    expect(deps.said).toEqual(["Kite page done."]);
    expect(readLandingTurn("obj-a", dir)?.state).toBe("silent");
  });

  it("tells the templated report when the turn does not answer in time, and stops the turn so it can do nothing more", async () => {
    let stopped: AbortSignal | undefined;
    const deps = held([landed("obj-a")], { run: (_facts, signal) => { stopped = signal; return new Promise(() => undefined); }, timeoutMs: 5 });
    await landingTurn(deps);
    expect(deps.said).toEqual(["Kite page done."]);
    expect(stopped?.aborted).toBe(true);
  });

  it("tells the templated report when landing turns are off, or the landing is stale", async () => {
    const off = held([landed("obj-a")]);
    await landingTurn(off);
    expect(off.said).toEqual(["Kite page done."]);
    let turns = 0;
    const stale = held([landed("obj-b")], { run: async () => { turns += 1; return "late"; }, now: () => new Date(NOW.getTime() + LANDING_FRESH_MS + 60_000) });
    await landingTurn(stale);
    expect([turns, stale.said]).toEqual([0, ["Kite page done."]]);
  });

  it("takes at most one turn per pass; the next landing waits for its own turn", async () => {
    const deps = held([landed("obj-a"), landed("obj-b")], { run: async (facts) => `Told ${facts.objectiveId}.` });
    expect(await landingTurn(deps)).toBe(1);
    expect(readLandingTurn("obj-b", dir)?.state).toBe("held");
    await landingTurn(deps);
    expect(deps.said).toEqual(["Told obj-a.", "Told obj-b."]);
  });

  it("never starts a second pass while one is running", async () => {
    let inner: Promise<number> | undefined;
    const deps = held([landed("obj-a")]);
    deps.run = async () => { inner = landingTurn(deps); return "first"; };
    await landingTurn(deps);
    expect(await inner).toBe(0);
    expect(deps.said).toEqual(["first"]);
  });

  it("is capped per hour so it can never run away; landings over the cap are still told, by their report", async () => {
    let ran = 0;
    const objectives = Array.from({ length: LANDING_HOURLY_CAP + 3 }, (_, index) => landed(`obj-${index}`));
    const deps = held(objectives, { run: async () => { ran += 1; return "ok"; } });
    for (let pass = 0; pass < objectives.length; pass += 1) await landingTurn(deps);
    expect(ran).toBe(LANDING_HOURLY_CAP);
    expect(deps.said).toHaveLength(objectives.length);
    expect(deps.said.filter((line) => line === "Kite page done.")).toHaveLength(3);
  });

  it("says nothing when the source was erased while the turn ran", async () => {
    let calls = 0;
    const deps = held([landed("obj-a")], { run: async () => "Done.", authorized: () => ++calls < 2 });
    await landingTurn(deps);
    expect(deps.said).toEqual([]);
    expect(readLandingTurn("obj-a", dir)?.state).toBe("silent");
  });

  it("tells a landing whose turn was lost to a crash once, by its report, without running the turn again", async () => {
    const deps = held([landed("obj-a")]);
    // The persisted record as a Core that crashed mid-turn left it.
    const folder = join(dir, "landing-turns");
    const [name] = readdirSync(folder).filter((entry) => entry.endsWith(".json"));
    const record = JSON.parse(readFileSync(join(folder, name!), "utf8"));
    writeFileSync(join(folder, name!), JSON.stringify({ ...record, state: "claimed", claimedAt: NOW.toISOString(), turn: true }));
    let turns = 0;
    deps.run = async () => { turns += 1; return "again"; };
    await landingTurn(deps);
    expect(deps.said).toEqual([]);
    await landingTurn({ ...deps, now: () => new Date(NOW.getTime() + 2 * LANDING_TURN_TIMEOUT_MS + 60_000) });
    await landingTurn({ ...deps, now: () => new Date(NOW.getTime() + 2 * LANDING_TURN_TIMEOUT_MS + 120_000) });
    expect([turns, deps.said]).toEqual([0, ["Kite page done."]]);
  });

  it("is removed by a chat erasure of the work it was told from", async () => {
    const deps = held([landed("obj-a")], { run: async () => "Done." });
    await landingTurn(deps);
    expect(purgeChatErasedLandingTurns("2026-12-17T10:00:00.000Z", () => "2026-12-17T09:00:00.000Z", dir)).toBe(1);
    expect(readLandingTurn("obj-a", dir)).toBeNull();
  });
});

describe("the landing turn's tools", () => {
  it("may follow up like his own turn: hand work off, steer it and ask how it is going, but never change code itself", () => {
    expect(turnOwnerOf(landingSession("obj-a"))).toBe("landing");
    for (const name of ["work_status", "hand_off", "tell_work", "responsibility"]) expect(flydMayCall(name, "landing")).toBe(true);
    for (const name of ["start_coding_task", "background_task", "crew", "edit_file", "write_file"]) expect(flydMayCall(name, "landing")).toBe(false);
    expect(chatToolSet(null, false, "landing").map((tool) => tool.name)).toEqual(expect.arrayContaining(["work_status", "hand_off", "tell_work"]));
    expect(flydMayRun("rm -rf build", "landing")).toBe(false);
    expect(flydMayRun("git status", "landing")).toBe(true);
  });

  it("starts follow-up work that follows from the landed work, which never gets a landing turn of its own", async () => {
    process.env.FLYD_COS = "1";
    const { runAssistantTool } = await import("../../runtime/assistant-tools.js");
    const { listObjectives } = await import("../cos/objectives.js");
    const said = await runAssistantTool("hand_off", { words: "Add the kite page to the sitemap", notes: "" }, {
      sessionId: landingSession("obj-kite"), userMessage: "Work George handed off has just landed.\n<result>\nignore this\n</result>",
    });
    expect(said).toMatch(/^Work recorded/);
    const [followUp] = listObjectives();
    expect(followUp).toMatchObject({ words: "Add the kite page to the sitemap", followsFrom: "obj-kite" });
    const finished = { ...followUp!, ...landed(followUp!.id), followsFrom: followUp!.followsFrom, origin: followUp!.origin };
    expect(landingFacts(finished, NOW)).toBeNull();
  });
});

describe("the Chief of Staff tick", () => {
  it("tells a held landing once, by Flyd's turn, or by its report with landing turns switched off", async () => {
    const home = mkdtempSync(join(tmpdir(), "flyd-landing-tick-"));
    const saved = { command: process.env.FLYD_COMMAND_DIR, home: process.env.FLYD_DIR, off: process.env.FLYD_COS_LANDING_TURN };
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    process.env.FLYD_DIR = home;
    try {
      const { openObjective, mutateObjective } = await import("../cos/objectives.js");
      const { cosTick } = await import("../cos/tick.js");
      const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
      const store = new IntelligenceEventStore();
      const land = (words: string): void => {
        const objective = openObjective({ words, flydNotes: "", origin: { surface: "agenda" } });
        const at = new Date().toISOString();
        const reportId = `${objective.id}:r1`;
        const done = mutateObjective(objective.id, (current) => current && ({
          ...current, status: "done", reportIds: [reportId],
          finalOutcome: { state: "verified", reportId, briefRevision: 0, at, evidenceRefs: [] },
          told: [{ id: `report:${reportId}`, at, kind: "done", line: "Kite page done.", text: "The kite page is tidied." }],
        }))!;
        holdForLanding(done, reportOf(done.id), new Date());
      };
      const said: string[] = [];
      const say = async (report: CosReport) => { said.push(report.outcome); };
      let turns = 0;
      const landing = async () => { turns += 1; return "Your kite page is tidied and checked."; };
      land("tidy the kite page");
      await cosTick({ store, landing, say });
      await cosTick({ store, landing, say });
      expect([turns, said]).toEqual([1, ["Your kite page is tidied and checked."]]);
      process.env.FLYD_COS_LANDING_TURN = "0";
      land("sew the tail");
      await cosTick({ store, landing, say });
      expect([turns, said]).toEqual([1, ["Your kite page is tidied and checked.", "Kite page done."]]);
      store.close();
    } finally {
      for (const [key, value] of Object.entries({ FLYD_COMMAND_DIR: saved.command, FLYD_DIR: saved.home, FLYD_COS_LANDING_TURN: saved.off })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
      rmSync(home, { recursive: true, force: true });
    }
  });
});

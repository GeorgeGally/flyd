import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatToolSet, flydMayAsk, flydMayCall, turnOwnerOf } from "../../runtime/conversation-responder.js";
import { LANDING_FRESH_MS, LANDING_HOURLY_CAP, landingFacts, landingMessage, landingTurn, purgeChatErasedLandingTurns, readLandingTurn, spokenLanding } from "../cos/landing-turn.js";
import type { Objective } from "../cos/types.js";

let dir: string;
const previous = process.env.FLYD_COS;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-landing-")); delete process.env.FLYD_COS; });
afterEach(() => {
  if (previous === undefined) delete process.env.FLYD_COS; else process.env.FLYD_COS = previous;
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

describe("landing turn eligibility", () => {
  it("speaks for work that is done and verified, from its own recorded result", () => {
    const facts = landingFacts(landed("obj-a"), NOW)!;
    expect(facts).toMatchObject({ objectiveId: "obj-a", result: "The kite page is tidied and checked." });
    expect(landingMessage(facts)).toContain("<result>");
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

  it("does not announce old landings", () => {
    expect(landingFacts(landed("obj-a"), new Date(NOW.getTime() + LANDING_FRESH_MS + 3_600_000))).toBeNull();
  });
});

describe("landingTurn", () => {
  it("takes one turn per objective and shows its words once, whatever the number of ticks", async () => {
    const said: string[] = [];
    const run = async () => { said.push("x"); return "The kite page is done and checked. Nothing else needs you."; };
    const objectives = [landed("obj-a")];
    expect(await landingTurn(objectives, { run, now: () => NOW, dir })).toBe(true);
    expect(await landingTurn(objectives, { run, now: () => NOW, dir })).toBe(false);
    expect(said).toHaveLength(1);
    expect(spokenLanding(objectives[0]!, dir)).toBe("The kite page is done and checked. Nothing else needs you.");
  });

  it("starts at most one turn per pass, and never one while another is running", async () => {
    let inner: Promise<boolean> | undefined;
    const objectives = [landed("obj-a"), landed("obj-b")];
    const run = async () => { inner = landingTurn(objectives, { run: async () => "again", now: () => NOW, dir }); return "first"; };
    await landingTurn(objectives, { run, now: () => NOW, dir });
    expect(await inner).toBe(false);
    expect(readLandingTurn("obj-a", dir)?.state).toBe("spoken");
    expect(readLandingTurn("obj-b", dir)).toBeNull();
  });

  it("leaves the templated card when the turn fails or says nothing, and never retries it", async () => {
    const objectives = [landed("obj-a")];
    expect(await landingTurn(objectives, { run: async () => { throw new Error("provider down"); }, now: () => NOW, dir })).toBe(false);
    expect(readLandingTurn("obj-a", dir)?.state).toBe("silent");
    expect(spokenLanding(objectives[0]!, dir)).toBeUndefined();
    let again = 0;
    await landingTurn(objectives, { run: async () => { again += 1; return "late"; }, now: () => NOW, dir });
    expect(again).toBe(0);
  });

  it("is capped per hour so it can never run away", async () => {
    let ran = 0;
    for (let index = 0; index < LANDING_HOURLY_CAP + 3; index += 1) {
      await landingTurn([landed(`obj-${index}`)], { run: async () => { ran += 1; return "ok"; }, now: () => NOW, dir });
    }
    expect(ran).toBe(LANDING_HOURLY_CAP);
  });

  it("says nothing when the source was erased while the turn ran", async () => {
    let calls = 0;
    const objectives = [landed("obj-a")];
    await landingTurn(objectives, { run: async () => "Done.", now: () => NOW, dir, authorized: () => ++calls < 2 });
    expect(readLandingTurn("obj-a", dir)?.state).toBe("silent");
  });

  it("is removed by a chat erasure of the work it was told from", async () => {
    await landingTurn([landed("obj-a")], { run: async () => "Done.", now: () => NOW, dir });
    expect(purgeChatErasedLandingTurns("2026-12-17T10:00:00.000Z", () => "2026-12-17T09:00:00.000Z", dir)).toBe(1);
    expect(readLandingTurn("obj-a", dir)).toBeNull();
  });
});

describe("the landing turn's tools", () => {
  it("is its own kind of turn, which may look at work but never start or steer it", () => {
    expect(turnOwnerOf("landing-obj-a")).toBe("landing");
    expect(flydMayCall("work_status", "landing")).toBe(true);
    for (const name of ["hand_off", "tell_work", "responsibility", "start_coding_task", "background_task", "crew", "pass_on_question"]) {
      expect(flydMayCall(name, "landing")).toBe(false);
    }
    expect(flydMayAsk("domain_work", { action: "ask" }, "landing")).toBe(false);
    const names = chatToolSet(null, false, "landing").map((tool) => tool.name);
    expect(names).toContain("work_status");
    expect(names).not.toContain("hand_off");
    expect(names).not.toContain("tell_work");
  });
});

describe("the Chief of Staff tick", () => {
  it("gives verified work that landed one Flyd turn, once, and none with the switch off", async () => {
    const { mkdtempSync: make } = await import("node:fs");
    const home = make(join(tmpdir(), "flyd-landing-tick-"));
    const saved = { command: process.env.FLYD_COMMAND_DIR, home: process.env.FLYD_DIR, off: process.env.FLYD_COS_LANDING_TURN };
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    process.env.FLYD_DIR = home;
    try {
      const { openObjective, mutateObjective } = await import("../cos/objectives.js");
      const { cosTick } = await import("../cos/tick.js");
      const { IntelligenceEventStore } = await import("../../intelligence/event-store.js");
      const store = new IntelligenceEventStore();
      const objective = openObjective({ words: "tidy the kite page", flydNotes: "", origin: { surface: "agenda" } });
      const at = new Date().toISOString();
      const reportId = `${objective.id}:done`;
      mutateObjective(objective.id, (current) => current && ({
        ...current, status: "done", reportIds: [reportId],
        finalOutcome: { state: "verified", reportId, briefRevision: 0, at, evidenceRefs: [] },
        told: [{ id: `report:${reportId}`, at, kind: "done", line: "Done.", text: "The kite page is tidied." }],
      }));
      let turns = 0;
      const landing = async () => { turns += 1; return "Your kite page is tidied and checked."; };
      process.env.FLYD_COS_LANDING_TURN = "0";
      await cosTick({ store, landing });
      expect(turns).toBe(0);
      delete process.env.FLYD_COS_LANDING_TURN;
      await cosTick({ store, landing });
      await cosTick({ store, landing });
      expect(turns).toBe(1);
      store.close();
    } finally {
      for (const [key, value] of Object.entries({ FLYD_COMMAND_DIR: saved.command, FLYD_DIR: saved.home, FLYD_COS_LANDING_TURN: saved.off })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
      rmSync(home, { recursive: true, force: true });
    }
  });
});

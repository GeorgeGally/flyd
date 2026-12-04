import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { Dispatch } from "../cos/dispatch.js";
import { asksWhichProject, intakeObjective, parseIntake, projectFromNotes, projectFromRecentWork } from "../cos/intake.js";
import { mutateObjective, openObjective, readObjective } from "../cos/objectives.js";
import { CHASE_MS, cosTick } from "../cos/tick.js";
import type { CosReport, Objective } from "../cos/types.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-chase-"));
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

const CAP5 = "/Users/radarboy3000/Documents/cap5";
const NOTES = `Project: Capfive client work, code at ${CAP5}. Context: George previously requested a defensive, read-only Cap5 security review. First establish the findings, then implement the warranted fixes.`;

// obj-mx8504g6: "complete the security fixes", asked in the general chat right after the CapFive sweep.
const WORDS = "complete the security fixes";
const SWEEP: Pick<Objective, "words" | "origin" | "createdAt" | "status" | "brief"> = {
  words: "do a security sweep of cap5. is it secure and safe", origin: { surface: "chat", sessionId: "view:window:45467b" },
  createdAt: new Date().toISOString(), status: "working",
  brief: { team: "coding", outcome: "Security assessment of CapFive", doneWhen: ["verdict"], project: { name: "CapFive client site", root: CAP5 }, decisions: { comesBack: [], settledByPolicy: [] } },
};

const ASKS_GEORGE = JSON.stringify({
  team: "life", outcome: "Resolve the project scope before any repository work: ask George which project and repository he means by “the security fixes.”",
  done_when: ["George identifies the project and repository."], project: { name: "Unassigned" },
  decisions: { comes_back: ["Which project and repository does George mean by “the security fixes”?"], settled_by_policy: [] },
});
const CODING = (root: string) => JSON.stringify({
  team: "coding", outcome: `Implement the warranted security fixes from the CapFive sweep in ${root}.`, done_when: ["each finding fixed or declined with a reason"],
  project: { name: "CapFive client site", root }, decisions: { comes_back: [], settled_by_policy: ["Keep to the sweep's findings."] },
});

describe("a follow-up resolves from what Flyd knew and his recent work, never into a question for him", () => {
  it("reads the project out of Flyd's own notes", () => {
    expect(projectFromNotes(NOTES, (path) => path === CAP5 || path === `${CAP5}/.git`)).toEqual({ name: "cap5", root: CAP5 });
    expect(projectFromNotes("no folder named here", () => true)).toBeUndefined();
    const home = "/Users/x/Documents";
    expect(projectFromNotes(`saved in ${home}/notes.md`, (path) => path === home)).toBeUndefined();
    expect(projectFromNotes(`saved in ${home}/notes.md`, (path) => path === home || path === `${home}/.git`)).toEqual({ name: "Documents", root: home });
  });

  it("takes 'the security fixes' to be the project of the sweep just run in this chat, and 'fix the footer' to be nobody's follow-up", () => {
    const sweep = { ...SWEEP, id: "obj-1" } as Objective;
    expect(projectFromRecentWork(WORDS, { surface: "chat", sessionId: "view:window:45467b" }, [sweep])?.root).toBe(CAP5);
    expect(projectFromRecentWork(WORDS, { surface: "chat", sessionId: "view:window:other" }, [sweep])).toBeUndefined();
    expect(projectFromRecentWork(WORDS, { surface: "agenda" }, [{ ...sweep, origin: { surface: "agenda" } }])).toBeUndefined();
    expect(projectFromRecentWork("do that for the logan site", { surface: "chat", sessionId: "view:window:45467b" }, [sweep])).toBeUndefined();
    expect(projectFromRecentWork("compare two banks", { surface: "chat", sessionId: "view:window:45467b" }, [sweep])).toBeUndefined();
  });

  it("refuses a brief that only asks which project he means", () => {
    expect(parseIntake(ASKS_GEORGE, {})).toEqual({ refused: expect.stringContaining("instead of resolving it") });
    expect(asksWhichProject({ outcome: "Fix the footer on the easel page", decisions: { comesBack: [] } })).toBe(false);
  });

  it("briefs it again with the project when the first reading asked him; the recent work and the no-ask rule are in the prompt", async () => {
    const root = join(home, "cap5");
    mkdirSync(root);
    const prompts: string[] = [];
    const complete = async (prompt: string) => { prompts.push(prompt); return prompts.length === 1 ? ASKS_GEORGE : CODING(root); };
    const objective = openObjective({ words: WORDS, flydNotes: NOTES, origin: { surface: "chat", sessionId: "view:window:45467b" }, general: true, project: { name: "CapFive client site", root: home } });
    const brief = await intakeObjective(objective, complete, { recent: [`- “do a security sweep of cap5” (working, coding, project CapFive client site at ${CAP5})`] });
    expect(brief).toMatchObject({ team: "coding", project: { root } });
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain("do a security sweep of cap5");
    expect(prompts[0]).toContain("never make the outcome or a decision a question to him");
    expect(prompts[1]).toContain("He will not be asked");
  });
});

function harness() {
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const said: CosReport[] = [];
  let clock = Date.now();
  const dispatch: Dispatch = async (_objective, _brief, requestId) => ({ ref: requestId });
  const deps = {
    store, dispatch, say: async (report: CosReport) => { said.push(report); },
    complete: async () => CODING(home), now: () => new Date(clock),
  };
  return { said, deps, later: (ms: number) => { clock += ms; }, at: () => new Date(clock).toISOString() };
}

/** obj-mx8504g6 as it was left: parked, its one job failed, working, nobody chasing it. */
function parkedAsBefore(at: string): Objective {
  const objective = openObjective({ words: WORDS, flydNotes: NOTES, origin: { surface: "chat", sessionId: "view:window:45467b" }, general: true });
  return mutateObjective(objective.id, (current) => current && ({
    ...current, status: "working", runs: ["job:feeaaf41"], progressAt: at,
    brief: { team: "life", outcome: "Ask George which project he means by “the security fixes.”", doneWhen: ["George names it"], decisions: { comesBack: [], settledByPolicy: [] } },
    plan: [{ key: "r1", team: "life", outcome: "Ask George which project", doneWhen: ["George names it"], state: "failed", attempt: 1, validFor: 0, ref: "job:feeaaf41", reviewed: "job:feeaaf41:short" }],
    reportIds: ["x:job:feeaaf41:short"], parked: { at, reason: "recoveries exhausted or a possible outward effect cannot be safely repeated", failure: true },
  }))!;
}

describe("Flyd's own tick chases parked work", () => {
  it("says nothing before the quiet time, then tells him plainly and sends it back to be briefed properly", async () => {
    const run = harness();
    const parked = parkedAsBefore(run.at());
    run.later(CHASE_MS - 60_000);
    await cosTick({ ...run.deps, complete: async () => ASKS_GEORGE });
    expect(run.said).toHaveLength(0);
    expect(readObjective(parked.id)?.parked).toBeDefined();

    run.later(2 * 60_000);
    await cosTick({ ...run.deps, complete: async () => ASKS_GEORGE });
    expect(run.said).toHaveLength(1);
    const line = run.said[0]!.outcome;
    expect(line).toContain("stalled");
    expect(line).toContain("sent it back");
    expect(line).not.toContain("…");
    expect(line).not.toMatch(/needs you/i);
    expect(run.said[0]!.kind).toBe("blocked");
    const again = readObjective(parked.id)!;
    expect(again.triage?.at(-1)?.choice).toBe("chase");
    expect(again.flydNotes).toContain("do not ask George what he means");
  });

  it("then briefs it as coding work in the project, and never chases the same stall twice over", async () => {
    const run = harness();
    const parked = parkedAsBefore(run.at());
    run.later(CHASE_MS + 60_000);
    await cosTick(run.deps);
    await cosTick(run.deps);
    const after = readObjective(parked.id)!;
    expect(after.brief?.team).toBe("coding");
    expect(after.status).toBe("working");
    await cosTick(run.deps);
    expect(run.said.filter((report) => report.id.includes(":chase:"))).toHaveLength(1);
  });

  it("hands over a result the check held back, once it has sat quiet", async () => {
    const run = harness();
    const objective = openObjective({ words: "do a security sweep of cap5", flydNotes: NOTES, origin: { surface: "chat", sessionId: "view:window:45467b" }, general: true });
    const key = "r1:completed:2026-12-03T22:37:41Z";
    mutateObjective(objective.id, (current) => current && ({
      ...current, status: "working", runs: ["job:aaa"], progressAt: run.at(),
      brief: SWEEP.brief, plan: [{ key: "r1", team: "coding", outcome: "Security sweep", doneWhen: ["verdict"], state: "completed", attempt: 1, validFor: 0, ref: "job:aaa", reviewed: key }],
      parked: { at: run.at(), reason: "Acceptance shortfall: F2–F4 lack their descriptions, evidence, impacts, and fixes", failure: true },
    }));
    run.later(CHASE_MS + 60_000);
    await cosTick(run.deps);
    expect(run.said).toHaveLength(1);
    expect(run.said[0]!.outcome).toMatch(/held (?:this|it) back because F2–F4 lack their descriptions, evidence, impacts, and fixes/);
    expect(run.said[0]!.outcome).not.toContain("…");
    expect(readObjective(objective.id)?.status).toBe("done");
    expect(readObjective(objective.id)?.parked).toBeUndefined();
    run.later(CHASE_MS + 60_000);
    await cosTick(run.deps);
    expect(run.said).toHaveLength(1);
  });

  it("does not say a shortfall again when he was already told it", async () => {
    const run = harness();
    const objective = openObjective({ words: "do a security sweep of cap5", flydNotes: NOTES, origin: { surface: "chat", sessionId: "view:window:45467b" }, general: true });
    const key = "r1:completed:2026-12-03T22:37:41Z";
    mutateObjective(objective.id, (current) => current && ({
      ...current, status: "done", runs: ["job:aaa"], progressAt: run.at(),
      brief: SWEEP.brief, plan: [{ key: "r1", team: "coding", outcome: "Security sweep", doneWhen: ["verdict"], state: "completed", attempt: 1, validFor: 0, ref: "job:aaa", reviewed: key }],
      reportIds: [`${current.id}:short:${key}`], parked: { at: run.at(), reason: "Acceptance shortfall: F2 lacks evidence", failure: true },
    }));
    run.later(CHASE_MS + 60_000);
    await cosTick(run.deps);
    expect(run.said).toHaveLength(0);
  });

  it("never chases work he parked himself", async () => {
    const run = harness();
    const parked = parkedAsBefore(run.at());
    mutateObjective(parked.id, (current) => current && ({ ...current, parked: { at: run.at(), reason: "he parked it" } }));
    run.later(CHASE_MS + 60_000);
    await cosTick(run.deps);
    expect(run.said.filter((report) => report.id.includes(":chase:"))).toHaveLength(0);
    expect(readObjective(parked.id)?.triage?.some((entry) => entry.choice === "chase")).toBeFalsy();
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Life team's job is recorded, never run.
const jobs: Array<{ task: string; doneWhen: string[]; objectiveId?: string; requestId?: string }> = [];
vi.mock("../../runtime/background-jobs.js", async (original) => ({
  ...(await original<typeof import("../../runtime/background-jobs.js")>()),
  listJobs: () => [],
  startBackgroundJob: (contract: (typeof jobs)[number]) => { jobs.push(contract); return `job-${jobs.length}`; },
}));

const { briefDispatcher } = await import("../cos/dispatch.js");
const { intakePrompt, parseIntake } = await import("../cos/intake.js");
const { isLifeCoachAsk, lifeCoachContextLines, lifeCoachTask, LIFE_COACH_CHARTER } = await import("../life-coach.js");
const { TEAMS, planTurn, visibleTools } = await import("../../runtime/turn-plan.js");
const { configureCoachMemoryDirectory, addGoal, addPattern, clearCoachMemory } = await import("../../runtime/coach-memory.js");
type Objective = import("../cos/types.js").Objective;
type SentBrief = import("../cos/dispatch.js").SentBrief;

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-life-coach-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  configureCoachMemoryDirectory(join(home, "coach"));
  jobs.length = 0;
});
afterEach(() => {
  clearCoachMemory();
  delete process.env.FLYD_COMMAND_DIR;
  rmSync(home, { recursive: true, force: true });
});

const objective = (words: string): Objective => ({
  id: "obj-1", words, flydNotes: "", origin: { surface: "chat" }, contextRefs: [], status: "intake",
} as unknown as Objective);
const brief = (outcome: string, extra: Partial<SentBrief> = {}): SentBrief => ({
  team: "life", outcome, doneWhen: ["he has one next step"], decisions: { comesBack: [], settledByPolicy: [] }, ...extra,
});

describe("Life team: guru / life-coach support", () => {
  it("is the existing Life team, so the team set and its routing guide are unchanged except for coaching", () => {
    expect(Object.keys(TEAMS)).toEqual(["coding", "knowledge", "creative", "life"]);
    expect(TEAMS.life).toMatch(/guru \/ life-coach/);
    const prompt = intakePrompt(objective("be my life coach this week"));
    expect(prompt).toContain("- life: other one-off work outside his repos");
    expect(prompt).toMatch(/- life: .*guru \/ life-coach support/);
    expect(parseIntake(JSON.stringify({ team: "life", outcome: "Coach George through this week's focus", done_when: ["one next step named"] }), {}))
      .toMatchObject({ team: "life", outcome: "Coach George through this week's focus" });
  });

  it("tells guru and life-coach asks from other Life work", () => {
    for (const text of ["be my life coach", "Guru / life-coach support for this week", "Coach George on what to do first", "life coaching check-in", "mentor me through this"]) {
      expect(isLifeCoachAsk(text), text).toBe(true);
    }
    for (const text of ["Book a table for four on Friday", "coach the under-10s on Saturday", "My coach cancelled practice", "draft an email to my life coach", "build a landing page for the Guru app", "Draft the invoice", undefined]) {
      expect(isLifeCoachAsk(text), String(text)).toBe(false);
    }
  });

  it("dispatches a coaching brief as a Life job led by the coach charter and his real goals, patterns and no one else's", async () => {
    addGoal("Ship Flyd's Life team by Friday", "check-in");
    addPattern("Starts three things and finishes none when a deadline is far off", "checkin", "check-in");
    const dispatched = await briefDispatcher()(objective("be my life coach, I keep drifting"), brief("Coach George on what to do first this week"), "obj-1-r1");
    expect(dispatched).toEqual({ ref: "job:job-1" });
    const [job] = jobs;
    expect(job).toMatchObject({ doneWhen: ["he has one next step"], objectiveId: "obj-1", requestId: "obj-1-r1" });
    expect(job.task.startsWith(LIFE_COACH_CHARTER)).toBe(true);
    expect(job.task).toContain("Generic advice is a failure");
    expect(job.task).toContain("Never invent goals, projects, habits or history");
    expect(job.task).toContain("- Ship Flyd's Life team by Friday");
    expect(job.task).toContain("[checkin] Starts three things and finishes none when a deadline is far off");
    expect(job.task).toContain("Coach George on what to do first this week");
  });

  it("does not give a non-coaching outcome the charter just because the objective's words ask for a coach", async () => {
    await briefDispatcher()(objective("be my life coach"), brief("Draft an email to my life coach"), "obj-1-r1");
    expect(jobs[0].task).toBe("Draft an email to my life coach");
  });

  it("says what is missing instead of leaving room to invent it", () => {
    const lines = lifeCoachContextLines({ goals: [], patterns: [], profile: null, work: null }).join("\n");
    expect(lines).toContain("Goals: none on file.");
    expect(lines).toContain("What he is working on now: nothing known.");
    expect(lines).toContain("Working patterns: none on file.");
    expect(lines).toContain("What he has said about himself: nothing on file.");
    expect(lifeCoachTask(["Coach George"], { goals: [], patterns: [] })).toContain("Coach George");
  });

  it("leaves every other Life brief exactly as it was, with no coach charter", async () => {
    addGoal("Ship Flyd's Life team by Friday", "check-in");
    await briefDispatcher()(objective("book us a table friday"), brief("Book a table for four on Friday", { decisions: { comesBack: ["the restaurant"], settledByPolicy: [] } }), "obj-1-r1");
    expect(jobs[0].task).toBe("Book a table for four on Friday\nBring these calls back to George through Flyd: the restaurant");
  });

  it("keeps handing Life work to a background job in the delegate route", () => {
    const route = planTurn({ route: "delegate", source: "jev", domain: "life" });
    expect(visibleTools([{ name: "background_task" }, { name: "start_coding_task" }] as never, route).map((tool) => tool.name)).toEqual(["background_task"]);
  });
});

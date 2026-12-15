import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runAssistantTool } from "../../runtime/assistant-tools.js";
import { listObjectives, mutateObjective, readObjective } from "../cos/objectives.js";
import { cosTick } from "../cos/tick.js";
import {
  acceptResponsibility, explicitAssignment, listResponsibilities, mutateResponsibility, readResponsibility,
  purgeChatErasedResponsibilities, recordAcceptance, updateResponsibilityState,
} from "../entourage/responsibilities.js";
import { answerTo } from "../entourage/proposals.js";
import { runEntourageRounds, DAILY_ROUND_OBJECTIVES } from "../entourage/rounds.js";
import { checkFixBranch, type Fact, type SignalReading } from "../entourage/signals.js";
import { readEntourageChat } from "../../conversation-view/entourage-chat.js";

const priorFlydDir = process.env.FLYD_DIR;
let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-rounds-"));
  process.env.FLYD_DIR = join(home, "flyd");
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_COS = "1";
  new IntelligenceEventStore().close();
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_COS;
  delete process.env.FLYD_ENTOURAGE;
  if (priorFlydDir === undefined) delete process.env.FLYD_DIR;
  else process.env.FLYD_DIR = priorFlydDir;
  rmSync(home, { recursive: true, force: true });
});

const red = (sha = "aaaaaaa1111", runId = 7): Fact => ({
  key: "ci:george/grafix:42", kind: "regression", title: "CI failing on grafix/main at " + sha.slice(0, 7),
  detail: "Failed jobs: test", evidenceRefs: ["https://github.com/george/grafix/actions/runs/" + runId],
  data: { root: "/repos/grafix", owner: "george", repo: "grafix", defaultBranch: "main", workflowId: 42, sha, jobs: ["test"] },
});
const reading = (...facts: Fact[]): SignalReading[] => [{ kind: "ci", status: "ok", facts }];
const actJudge = (decision = "act") => async (prompt: string) => {
  const key = /"key":"([^"]+)"/.exec(prompt)?.[1] ?? "";
  return JSON.stringify({ decisions: [{ key, decision, title: "CI red on main", message: "CI broke on main.", brief: "Find the cause and fix it with a test." }] });
};
const git = async () => "";
const owner = () => recordAcceptance({ leadId: "firstmate", subjectKind: "area", subject: "Grafix", userWords: "FirstMate, look after Grafix", sessionId: "conversation", turnId: "t1" });

describe("accepting a remit", () => {
  it("accepts outright assignments and turns other phrasings into a proposal George confirms", async () => {
    for (const words of ["FirstMate, Grafix is yours now", "Keep an eye on Grafix", "Don't let Grafix slip - look after it for me"])
      expect(explicitAssignment(words)).toBe(false);
    const proposed = await runAssistantTool("responsibility", { action: "assign", lead: "firstmate", subject: "Grafix", subject_kind: "area" },
      { userMessage: "FirstMate, Grafix is yours now", sessionId: "conversation", turnId: "t1" });
    expect(proposed).toContain("Not yet accepted");
    expect(proposed).toContain("OK?");
    expect(listResponsibilities()).toHaveLength(0);
    // The turn that produced the proposal cannot accept it.
    expect(await runAssistantTool("responsibility", { action: "confirm", subject: "Grafix" }, { userMessage: "yes", sessionId: "conversation", turnId: "t1" }))
      .toContain("no pending proposal");
    const confirmed = await runAssistantTool("responsibility", { action: "confirm", subject: "Grafix" }, { userMessage: "yes", sessionId: "conversation", turnId: "t2" });
    expect(confirmed).toContain("FirstMate now owns Grafix");
    const [remit] = listResponsibilities();
    expect(remit!.desiredOutcome).toBe("FirstMate, Grafix is yours now");
    expect(remit!.mayDo).toEqual(["look", "prepare"]);
    expect(remit!.objectiveIds).toHaveLength(1);
    // Replaying the confirmation creates nothing new.
    await runAssistantTool("responsibility", { action: "confirm", subject: "Grafix" }, { userMessage: "yes", sessionId: "conversation", turnId: "t3" });
    expect(listResponsibilities()).toHaveLength(1);
  });

  it("reads a narrowing yes, a no, and an unclear reply correctly", async () => {
    expect(answerTo("yes but just tell me")).toEqual({ kind: "yes", mayDo: ["look"] });
    expect(answerTo("no thanks").kind).toBe("no");
    expect(answerTo("what would it watch?").kind).toBe("unclear");
    await runAssistantTool("responsibility", { action: "assign", lead: "firstmate", subject: "Grafix", subject_kind: "area" },
      { userMessage: "Keep an eye on Grafix", sessionId: "conversation", turnId: "t1" });
    expect(await runAssistantTool("responsibility", { action: "confirm", subject: "Grafix" }, { userMessage: "hmm, maybe", sessionId: "conversation", turnId: "t2" })).toContain("Nothing changed");
    await runAssistantTool("responsibility", { action: "confirm", subject: "Grafix" }, { userMessage: "ok, but don't fix anything, just tell me", sessionId: "conversation", turnId: "t3" });
    expect(listResponsibilities()[0]!.mayDo).toEqual(["look"]);
  });
});

describe("rounds", () => {
  it("makes no model call when nothing changed, and judges a change exactly once", async () => {
    owner();
    let judged = 0;
    const judge = async (prompt: string) => { judged++; return actJudge("note")(prompt); };
    let t = Date.parse("2026-12-10T01:00:00Z");
    await runEntourageRounds({ signals: async () => reading(), judge, now: () => new Date(t), git });
    for (let i = 0; i < 100; i++) { t += 16 * 60_000; await runEntourageRounds({ signals: async () => reading(), judge, now: () => new Date(t), git }); }
    expect(judged).toBe(0);
    for (let i = 0; i < 5; i++) { t += 16 * 60_000; await runEntourageRounds({ signals: async () => reading(red()), judge, now: () => new Date(t), git }); }
    expect(judged).toBe(1);
    expect(readEntourageChat("conversation")).toHaveLength(0); // a note says nothing
  });

  it("opens one prepare-only round objective on a branch, even on replay or concurrent ticks", async () => {
    owner();
    const deps = { signals: async () => reading(red()), judge: actJudge(), now: () => new Date("2026-12-10T01:00:00Z"), git };
    await Promise.all([runEntourageRounds(deps), runEntourageRounds(deps)]);
    await runEntourageRounds({ ...deps, now: () => new Date("2026-12-10T02:00:00Z") });
    const rounds = listObjectives().filter((item) => item.origin.surface === "round");
    expect(rounds).toHaveLength(1);
    const objective = rounds[0]!;
    expect(objective.lead).toBe("firstmate");
    expect(objective.round?.mayDo).toEqual(["look", "prepare"]);
    expect(objective.round?.branch).toMatch(/^flyd\/round-[a-f0-9]+$/);
    expect(objective.words).toContain("FirstMate's round on Grafix");
    const thread = readResponsibility(objective.responsibilityId!)!.notebook!.threads[0]!;
    expect(thread.state).toBe("acting");
    expect(thread.activeObjectiveId).toBe(objective.id);
  });

  it("downgrades a decision a lead may not reach: Mentor challenges, it does not dispatch", async () => {
    recordAcceptance({ leadId: "mentor", subjectKind: "area", subject: "Art & Tech", userWords: "Mentor, look after Art & Tech", sessionId: "conversation" });
    const finding: Fact = { key: "initiative:c1", kind: "finding", title: "Pricing is below comparable studios", detail: "Known: three peers charge more", evidenceRefs: ["event:abc"] };
    await runEntourageRounds({ signals: async () => [{ kind: "initiative", status: "ok", facts: [finding] }], judge: actJudge(), now: () => new Date("2026-12-10T01:00:00Z"), git });
    expect(listObjectives().filter((item) => item.origin.surface === "round")).toHaveLength(0);
    expect(readEntourageChat("conversation").map((m) => m.text)).toEqual(["CI broke on main."]);
  });

  it("retries a short attempt once, then asks George instead of a third attempt", async () => {
    const remit = owner();
    let t = Date.parse("2026-12-10T01:00:00Z");
    const deps = () => ({ signals: async () => reading(red()), judge: actJudge(), now: () => new Date(t), git });
    const fallShort = (id: string) => mutateObjective(id, (current) => current && ({ ...current, status: "done", parked: { at: new Date(t).toISOString(), reason: "Acceptance shortfall: no test", failure: true } }));
    await runEntourageRounds(deps());
    const first = listObjectives().find((item) => item.origin.surface === "round")!;
    fallShort(first.id);
    t += 16 * 60_000; await runEntourageRounds(deps());
    const rounds = () => listObjectives().filter((item) => item.origin.surface === "round");
    expect(rounds()).toHaveLength(2);
    expect(rounds().find((item) => item.id !== first.id)!.words).toContain("Previous attempt fell short");
    fallShort(rounds().find((item) => item.id !== first.id)!.id);
    t += 16 * 60_000; await runEntourageRounds(deps());
    t += 16 * 60_000; await runEntourageRounds(deps());
    expect(rounds()).toHaveLength(2);
    expect(readResponsibility(remit.id)!.notebook!.threads[0]!.state).toBe("waiting_george");
    expect(readEntourageChat("conversation").at(-1)?.text).toContain("two attempts haven't resolved it");
  });

  it.each(["verified", "delivered"] as const)("tells George a %s fix is ready only once CI passes on the fix branch's exact commit", async (state) => {
    const remit = owner();
    let t = Date.parse("2026-12-10T01:00:00Z");
    const pushes: string[][] = [];
    const recordingGit = async (_root: string, args: string[]) => { pushes.push(args); return ""; };
    await runEntourageRounds({ signals: async () => reading(red()), judge: actJudge(), now: () => new Date(t), git: recordingGit });
    const objective = listObjectives().find((item) => item.origin.surface === "round")!;
    mutateObjective(objective.id, (current) => current && ({ ...current, status: "done", reportIds: ["r1"],
      finalOutcome: { state, reportId: "r1", briefRevision: 0, at: new Date(t).toISOString(), evidenceRefs: [] } }));
    t += 16 * 60_000;
    await runEntourageRounds({ signals: async () => reading(red()), judge: actJudge(), now: () => new Date(t), git: recordingGit });
    expect(pushes.some((args) => args[0] === "push" && args[2] === `refs/heads/${objective.round!.branch}:refs/heads/${objective.round!.branch}`)).toBe(true);
    expect(readEntourageChat("conversation")).toHaveLength(0); // nothing said before CI checks the branch
    const thread = readResponsibility(remit.id)!.notebook!.threads[0]!;
    const checked: Fact = { key: thread.key, kind: "fix_checked", title: thread.title, detail: "ci_resolved", evidenceRefs: ["https://github.com/george/grafix/actions/runs/9"],
      data: { check: { state: "ci_resolved", runId: 9, sha: "bbbb", url: "https://github.com/george/grafix/actions/runs/9" } } };
    t += 16 * 60_000;
    await runEntourageRounds({ signals: async () => reading(red(), checked), judge: actJudge(), now: () => new Date(t), git: recordingGit });
    const said = readEntourageChat("conversation").map((m) => m.text);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("Land it?");
    expect(said[0]).toContain("not that every underlying cause is");
    expect(readResponsibility(remit.id)!.notebook!.threads[0]!.state).toBe("waiting_george");
  });

  it("respects the daily cap, pause and the rollback switch", async () => {
    const remit = owner();
    let t = Date.parse("2026-12-10T01:00:00Z");
    for (let i = 0; i < DAILY_ROUND_OBJECTIVES + 3; i++) {
      const fact = { ...red("sha" + i, i), key: "ci:george/grafix:" + i };
      await runEntourageRounds({ signals: async () => reading(fact), judge: actJudge(), now: () => new Date(t), git });
      // Free the single active slot so only the cap can stop the next one.
      for (const item of listObjectives().filter((o) => o.origin.surface === "round" && o.status !== "cancelled"))
        mutateObjective(item.id, (current) => current && ({ ...current, status: "cancelled" }));
      t += 16 * 60_000;
      await runEntourageRounds({ signals: async () => reading(fact), judge: actJudge(), now: () => new Date(t), git });
      t += 16 * 60_000;
    }
    expect(listObjectives().filter((item) => item.origin.surface === "round")).toHaveLength(DAILY_ROUND_OBJECTIVES);
    updateResponsibilityState(remit.id, "paused");
    const before = listObjectives().length;
    t += 24 * 60 * 60_000;
    await runEntourageRounds({ signals: async () => reading(red("new", 99)), judge: actJudge(), now: () => new Date(t), git });
    expect(listObjectives().length).toBe(before);
    updateResponsibilityState(remit.id, "active");
    process.env.FLYD_ENTOURAGE = "0";
    await runEntourageRounds({ signals: async () => reading(red("new", 99)), judge: actJudge(), now: () => new Date(t), git });
    expect(listObjectives().length).toBe(before);
  });

  for (const narrowed of [false, true]) it(narrowed ? "will not dispatch a round objective once the remit is narrowed" : "dispatches a round objective through ordinary CoS intake", async () => {
    const remit = owner();
    await runEntourageRounds({ signals: async () => reading(red()), judge: actJudge(), now: () => new Date("2026-12-10T01:00:00Z"), git });
    if (narrowed) mutateResponsibility(remit.id, (current) => current && ({ ...current, mayDo: ["look"] }));
    const store = new IntelligenceEventStore({ path: join(home, "narrowed.sqlite") });
    let dispatched = 0;
    try {
      await cosTick({ store, dispatch: async () => { dispatched++; return { ref: "x" }; },
        complete: async () => JSON.stringify({ team: "knowledge", outcome: "Find why CI is red", done_when: ["Cause identified with evidence"], decisions: { comes_back: [], settled_by_policy: [] } }) });
    } finally { store.close(); }
    expect(dispatched).toBe(narrowed ? 0 : 1);
  });

  it("scrubs notebooks and round messages when chat is erased", async () => {
    const remit = owner();
    await runEntourageRounds({ signals: async () => [{ kind: "initiative", status: "ok", facts: [{ key: "initiative:x", kind: "finding", title: "t", detail: "d", evidenceRefs: ["event:1"] }] }],
      judge: actJudge("tell"), now: () => new Date("2026-12-10T01:00:00Z"), git });
    expect(readEntourageChat("conversation")).toHaveLength(1);
    const store = new IntelligenceEventStore();
    try { store.eraseSource("chat.cognition"); } finally { store.close(); }
    purgeChatErasedResponsibilities();
    expect(readResponsibility(remit.id)).toBeNull();
    expect(readEntourageChat("conversation")).toHaveLength(0);
  });

  it("keeps R5 behaviour for direct acceptance", () => {
    expect(() => acceptResponsibility({ leadId: "firstmate", subjectKind: "area", subject: "Grafix", userWords: "Keep an eye on Grafix" })).toThrow();
    expect(acceptResponsibility({ leadId: "firstmate", subjectKind: "area", subject: "Grafix", userWords: "Look after Grafix" }).mayDo).toEqual(["look", "prepare"]);
  });
});

describe("CI fix verification", () => {
  const failing = { workflowId: 42, sha: "fail111", jobs: ["test"] };
  const api = (runs: unknown[], jobs: unknown[]) => (async (url: string) => ({
    ok: true, json: async () => String(url).includes("/jobs") ? { jobs } : { workflow_runs: runs },
  })) as unknown as typeof fetch;
  const run = (sha: string, conclusion = "success") => ({ id: 9, workflow_id: 42, head_branch: "flyd/round-abc", head_sha: sha, status: "completed", conclusion, html_url: "u", created_at: "2026-12-10T00:00:00Z" });

  it("needs the same workflow on the exact head, the failing jobs green, and tests and workflows unchanged", async () => {
    const gitWith = (diff: string) => async (_root: string, args: string[]) => args[0] === "rev-parse" ? "head222" : diff;
    const input = { root: "/r", owner: "george", repo: "grafix", branch: "flyd/round-abc", failing };
    expect((await checkFixBranch(input, { git: gitWith("src/a.ts"), fetch: api([run("head222")], [{ name: "test", conclusion: "success", status: "completed" }]) })).state).toBe("ci_resolved");
    expect((await checkFixBranch(input, { git: gitWith("src/a.ts\nsrc/a.test.ts"), fetch: api([run("head222")], [{ name: "test", conclusion: "success", status: "completed" }]) })).state).toBe("reviewed");
    expect((await checkFixBranch(input, { git: gitWith(".github/workflows/ci.yml"), fetch: api([run("head222")], []) })).state).toBe("reviewed");
    expect((await checkFixBranch(input, { git: gitWith("src/a.ts"), fetch: api([run("older")], []) })).state).toBe("pending");
    expect((await checkFixBranch(input, { git: gitWith("src/a.ts"), fetch: api([run("head222", "failure")], [{ name: "test", conclusion: "failure", status: "completed" }]) })).state).toBe("failed");
    expect((await checkFixBranch(input, { git: gitWith("src/a.ts"), fetch: api([run("head222")], [{ name: "lint", conclusion: "success", status: "completed" }]) })).state).toBe("reviewed");
  });
});

void readObjective;

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatInstruction, offCode, planBrief, planTurn, routeWithJev, type TurnRoute } from "../turn-plan.js";
import { settleReading } from "../turn-stages.js";
import { contractError } from "../tool-contracts.js";
import { sortProblem } from "../../command/cos/routing.js";


beforeEach(() => vi.stubEnv("FLYD_COS", "0"));
afterEach(() => vi.unstubAllEnvs());

describe("turn plan", () => {
  it("sends a problem he reports to someone who investigates and fixes it, never a guess, a question back or a research-only check", () => {
    const message = "Infinitary won't download on my iPhone";
    const stage = (said: string, route: TurnRoute) => settleReading({
      message: said, history: [], now: new Date("2026-12-06T09:00:00Z"), unattended: false, sessionId: "problem",
      fast: { decided: true, route, source: "jev", confidence: 0.9 },
    });
    vi.stubEnv("FLYD_ROUTING_LEARNING", "0");
    expect((stage(message, "answer")).reading?.route).toBe("act");
    expect((stage("the wifi won't connect", "clarify")).reading?.route).toBe("act");
    expect((stage(message, "delegate")).reading?.route).toBe("delegate");
    expect((stage("what time is it in Tokyo?", "answer")).reading?.route).toBe("answer");
    expect((stage("I can't wait to start the new project", "answer")).reading?.route).toBe("answer");
    expect((stage("should I not update yet", "answer")).reading?.route).toBe("answer");
    expect((stage("I can't get it to work", "answer")).reading?.route).toBe("act");

    const research = { team: "knowledge" as const, outcome: "Verify the Infinitary listing's compatibility and availability", doneWhen: ["compatibility is confirmed"], decisions: { comesBack: [], settledByPolicy: [] } };
    const sorted = sortProblem(research, message, () => false);
    expect(sorted.team).toBe("life");
    expect(sorted.outcome).toMatch(/^Sort out the problem he reported .*fix it.*Start from: Verify the Infinitary/);
    expect(sorted.doneWhen).toContain("the problem is fixed, or the verified cause and the exact fix are stated, with what was checked");
    expect(sortProblem({ ...research, project: { root: "/repo" } }, "the build is broken", () => true).team).toBe("coding");
    expect(sortProblem(research, "what does Infinitary cost?")).toBe(research);
    expect(sortProblem(research, "I'm not sure how to install it")).toBe(research);
    expect(sortProblem(research, "don't forget to send it")).toBe(research);
  });

});

describe("what every chat turn is told", () => {
  it("answers him itself, says plainly when it does not know, and hands only real work to the Chief of Staff", () => {
    const told = chatInstruction(true);
    expect(told).toMatch(/answer it yourself, now and in full/);
    expect(told).toMatch(/Never reply with a status line, a hand-off or an offer to look something up in place of the answer/);
    expect(told).toMatch(/If you still don't know, say so plainly/);
    expect(told).toMatch(/Real work.*hand_off now/);
    expect(told).toMatch(/the result will come back here/);
    expect(told).toContain("save it with remember");
  });

  it("names the teams' own tools when the Chief of Staff is off", () => {
    expect(chatInstruction(false)).toContain("start_knowledge_task for research");
    expect(chatInstruction(false)).not.toMatch(/hand_off|work_status|responsibility/);
  });
});

describe("the overlay and LIVE, which have no tools", () => {
  it("ask back on an unclear request, and otherwise add nothing", () => {
    expect(planTurn({ route: "clarify", source: "jev" })!.instruction).toContain("Ask one short question");
    expect(planTurn({ route: "delegate", source: "jev" })!.instruction).toBe("");
    expect(planTurn(null)).toBeNull();
    expect(planBrief(planTurn({ route: "answer", source: "jev" }, ["tomorrow's calendar"])!)).toContain("- tomorrow's calendar");
  });
});

describe("tool contracts", () => {
  it("sends a writing-style request to speaking_style, not memory", () => {
    expect(contractError("remember", { text: "George wants Flyd to talk to him in plain, literal simple English" })).toMatch(/speaking_style/);
    expect(contractError("remember", { text: "George's partner is Maya" })).toBeNull();
    expect(contractError("remember", { text: "George is learning plain English grammar for his kid's school" })).toBeNull();
    expect(contractError("speaking_style", { style: "asd-ste100" })).toBeNull();
  });

  it("won't let a hand-off promise what the crew can't do", () => {
    expect(contractError("start_coding_task", { outcome: "Merge the polish branch and deploy it", done_when: ["x"] })).toMatch(/crew can't do/);
    expect(contractError("start_coding_task", { outcome: "Merge the polish branch and deploy it", done_when: ["x"], after_land: ["deploy"] })).toBeNull();
    expect(contractError("start_coding_task", { outcome: "Push notifications for new mixes", done_when: ["x"] })).toBeNull();
  });
});

describe("project talk isn't code", () => {
  const roots = ["/Users/g/Documents/cleanx"];
  it("lets a turn about the project look in its repo", () => {
    for (const name of ["read_file", "list_files", "grep", "git_log"]) expect(offCode(false, name, { path: "README.md" }, roots), name).toBeNull();
    expect(offCode(false, "bash", { command: "cd /Users/g/Documents/cleanx && ls docs" }, roots)).toBeNull();
    expect(offCode(false, "bash", { command: "ls", repo: "/Users/g/Documents/cleanx" }, roots)).toBeNull();
    expect(offCode(false, "bash", { command: "git log -3" }, roots)).toBeNull();
    expect(offCode(false, "bash", { command: "git status" }, roots)).toBeNull();
  });

  it("still keeps a turn about the project from changing its repo or running its scripts", () => {
    expect(offCode(false, "edit_file", { path: "README.md" }, roots)).toMatch(/^Skipped \(not this turn\)/);
    expect(offCode(false, "write_file", { path: "README.md" }, roots)).toMatch(/^Skipped/);
    for (const command of ["git commit -am x", "git branch new", "cd /Users/g/Documents/cleanx && touch x", "cd /Users/g/Documents/cleanx && npm test", "git status; FOO=1 npm run build", "git status | xargs npm test"]) {
      expect(offCode(false, "bash", { command }, roots), command).toMatch(/^Skipped/);
    }
    expect(offCode(false, "bash", { command: "npm run build", repo: "/Users/g/Documents/cleanx" }, roots)).toMatch(/^Skipped/);
    expect(offCode(false, "bash", { command: "mdfind -name glasses" }, roots)).toBeNull();
    expect(offCode(false, "calendar_events", {}, roots)).toBeNull();
  });

  it("opens the code on a code turn", () => {
    expect(offCode(true, "bash", { command: "cd /Users/g/Documents/cleanx && git log" }, roots)).toBeNull();
    expect(offCode(true, "read_file", { path: "x" }, roots)).toBeNull();
  });
});

describe("what Jev is told", () => {
  it("tells Jev his last message and its answer, however many results landed since", async () => {
    vi.stubEnv("TYPESAFE_API_KEY", "synthetic");
    vi.stubGlobal("fetch", async () => { throw new Error("no network in tests"); });
    try {
      const history = [
        { role: "user", content: "which niches are worth trying?" }, { role: "assistant", content: "The tide-table app." },
        ...[1, 2, 3, 4].map((n) => ({ role: "assistant", content: `Buoy ${n} painted.` })),
      ];
      expect((await routeWithJev("and the others?", history))?.evidence?.input.conversation_recap)
        .toBe("George: which niches are worth trying?\nFlyd: …The tide-table app.\nFlyd: …Buoy 3 painted.\nFlyd: …Buoy 4 painted.");
    } finally { vi.unstubAllGlobals(); }
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseRoom } from "../read-the-room.js";
import { isShortReply, LIGHT_BUDGET, offCode, offRoute, planBrief, planBudget, planTurn, routeWithJev, settleClarify, visibleTools, type TurnRoute } from "../turn-plan.js";
import { readRoomStage } from "../turn-stages.js";
import { contractError } from "../tool-contracts.js";
import { sortProblem } from "../../command/cos/routing.js";

const tools = ["read_file", "bash", "edit_file", "write_file", "web_search", "remember", "todos", "background_task", "start_coding_task", "start_knowledge_task", "speaking_style"].map((name) => ({ name }));
const jev = (route: TurnRoute, domain?: "coding" | "knowledge" | "creative" | "life" | "general") => ({ route, source: "jev" as const, domain });
const names = (plan: ReturnType<typeof planTurn>) => visibleTools(tools, plan).map((tool) => tool.name);

beforeEach(() => vi.stubEnv("FLYD_COS", "0"));
afterEach(() => vi.unstubAllEnvs());

describe("turn plan", () => {
  it("sends a problem he reports to someone who investigates and fixes it, never a guess, a question back or a research-only check", async () => {
    const message = "Infinitary won't download on my iPhone";
    const stage = (said: string, route: TurnRoute) => readRoomStage({
      message: said, unattended: false, sessionId: "problem", allowRoomRead: false,
      fast: { decided: true, route, source: "jev", confidence: 0.9 } as unknown as Parameters<typeof readRoomStage>[0]["fast"],
      roomInput: { message: said, history: [], now: new Date("2026-12-06T09:00:00Z"), core: "", knowledge: [], notes: [] },
    });
    vi.stubEnv("FLYD_ROUTING_LEARNING", "0");
    expect((await stage(message, "answer")).reading?.route).toBe("act");
    expect((await stage("the wifi won't connect", "clarify")).reading?.route).toBe("act");
    expect((await stage(message, "delegate")).reading?.route).toBe("delegate");
    expect((await stage("what time is it in Tokyo?", "answer")).reading?.route).toBe("answer");
    expect((await stage("I can't wait to start the new project", "answer")).reading?.route).toBe("answer");
    expect((await stage("should I not update yet", "answer")).reading?.route).toBe("answer");
    expect((await stage("I can't get it to work", "answer")).reading?.route).toBe("act");
    expect(planBrief(planTurn(jev("act"))!)).toMatch(/say what you checked and what you found/);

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

  it("answers change nothing: change-only tools are out of sight and writes are gated", () => {
    const plan = planTurn(jev("answer"), ["tomorrow's calendar"]);
    expect(names(plan)).toEqual(["read_file", "bash", "web_search", "remember", "todos"]);
    expect(offRoute(plan, "bash", { command: "git log -3" })).toBeNull();
    expect(offRoute(plan, "todos", { action: "list" })).toBeNull();
    expect(offRoute(plan, "bash", { command: "touch x" })).toMatch(/^Skipped \(not this turn\): this turn is for answering/);
    expect(offRoute(plan, "background_task", { task: "keep an eye on the flight" })).toMatch(/^Skipped/);
    expect(planBrief(plan!)).toContain("Your reply must cover, however short it is:\n- tomorrow's calendar");
  });

  it("answers pass on what they can't find out, to an agent that changes nothing, and never offer to look", () => {
    const withPassOn = [...tools, { name: "pass_on_question" }];
    const answer = planTurn(jev("answer"));
    expect(visibleTools(withPassOn, answer).map((tool) => tool.name)).toContain("pass_on_question");
    expect(offRoute(answer, "pass_on_question", { question: "which build is live?", about: "code" })).toBeNull();
    expect(planBrief(answer!)).toMatch(/Never offer to look something up/);
    expect(planBrief(answer!)).toContain("pass_on_question");
    // Asking him what he means comes before passing anything on.
    expect(visibleTools(withPassOn, planTurn(jev("clarify"))).map((tool) => tool.name)).not.toContain("pass_on_question");
  });

  it("hands work off at once: only the hand-offs are in reach, the reading is the crewmate's", () => {
    const plan = planTurn(jev("delegate"));
    expect(names(plan)).toEqual(["background_task", "start_coding_task", "start_knowledge_task"]);
    expect(offRoute(plan, "start_coding_task", { outcome: "clock in the header" })).toBeNull();
    expect(offRoute(plan, "read_file", { path: "screen.ts" })).toMatch(/whoever takes it does the reading/);
    expect(offRoute(plan, "edit_file", { path: "screen.ts" })).toMatch(/^Skipped \(not this turn\)/);
    expect(planBudget({ iterations: 25, toolCalls: 30, answerMs: 1 }, plan)).toEqual({ iterations: 3, toolCalls: 2, answerMs: 1 });
  });

  it("lets a hand-off turn look something up first, and always keeps room for the hand-off", () => {
    vi.stubEnv("FLYD_COS", "1");
    const offered = [...tools, { name: "recall" }, { name: "hand_off" }];
    const plan = planTurn(jev("delegate", "coding"));
    expect(visibleTools(offered, plan).map((tool) => tool.name)).toEqual(["read_file", "bash", "recall", "hand_off"]);
    expect(offRoute(plan, "recall", { query: "teacup" })).toBeNull();
    expect(offRoute(plan, "bash", { command: "git log -3" })).toBeNull();
    for (const command of ["touch x", "npm test"]) expect(offRoute(plan, "bash", { command }), command).toMatch(/^Skipped \(not this turn\)/);
    for (const name of ["edit_file", "web_search"]) expect(offRoute(plan, name, {}), name).toMatch(/^Skipped/);
    expect(plan!.budget!.toolCalls).toBe(5);
    expect(offRoute(plan, "recall", { query: "teacup" }, 3)).toMatch(/hand it off now/i);
    expect(offRoute(plan, "hand_off", { words: "fix it" }, 3)).toBeNull();
    // A short reply only has one call, and that one carries it where it goes.
    expect(visibleTools(offered, planTurn(jev("delegate", "coding"), [], { shortReply: true })).map((tool) => tool.name)).toEqual(["hand_off"]);
  });

  it("narrows a confident delegated turn to its domain boss", () => {
    const coding = planTurn(jev("delegate", "coding"));
    const knowledge = planTurn(jev("delegate", "knowledge"));
    expect(names(coding)).toEqual(["start_coding_task"]);
    expect(names(knowledge)).toEqual(["start_knowledge_task"]);
    expect(offRoute(coding, "start_knowledge_task", { outcome: "research it" })).toMatch(/^Skipped/);
    expect(offRoute(knowledge, "start_coding_task", { outcome: "build it" })).toMatch(/^Skipped/);
  });

  it("hands a creative delegated turn to the designers, never a generic background job", () => {
    const withDesign = [...tools, { name: "start_design_task" }];
    const creative = planTurn(jev("delegate", "creative"));
    expect(visibleTools(withDesign, creative).map((tool) => tool.name)).toEqual(["start_design_task"]);
    expect(offRoute(creative, "start_design_task", { outcome: "five landing heroes", done_when: ["five versions"] })).toBeNull();
    expect(planBrief(creative!)).toContain("a design lab, N versions or a redesign of a page, screen or component goes to start_design_task");
    expect(visibleTools(withDesign, planTurn(jev("delegate", "life"))).map((tool) => tool.name)).toEqual(["background_task"]);
    // Starting designs changes something, so an answer turn keeps it out of sight; acting may start one.
    expect(visibleTools(withDesign, planTurn(jev("answer"))).map((tool) => tool.name)).not.toContain("start_design_task");
    expect(offRoute(planTurn(jev("act")), "start_design_task", { outcome: "a lab" })).toBeNull();
  });

  it("hands a job its own tools can't do to the crew instead of claiming it can't (GNM email)", () => {
    // "ok send checks to hello@goodneighboursmarket.com for the uninvoiced power etc" was read as act;
    // with no email account connected Flyd said it couldn't, then asked George for approval and the totals.
    const plan = planTurn(jev("act"));
    expect(names(plan)).toContain("start_coding_task");
    expect(offRoute(plan, "start_coding_task", { outcome: "Email hello@goodneighboursmarket.com the uninvoiced power totals via the GNM mailer", done_when: ["sent"] })).toBeNull();
    const brief = planBrief(plan!);
    expect(brief).toMatch(/If your own tools can't do it \(no account connected/);
    expect(brief).toMatch(/send email through the project's own mailer and look figures up in its data/);
    expect(brief).toMatch(/Never tell him you can't, never ask his approval for what he just asked for, and never ask him for figures the crew can look up/);
  });

  it("never puts a question of fact to George: a fact gap reroutes in the harness (GNM email)", async () => {
    // "ok send checks to hello@goodneighboursmarket.com for the uninvoiced power etc": the totals are missing, but
    // they are a fact the crew can look up in the project's data, not something only George knows.
    const message = "ok send checks to hello@goodneighboursmarket.com for the uninvoiced power etc";
    const reading = (gap: string) => JSON.stringify({ need: "do", mode: "companion", route: "clarify", gap, cover: ["the email is sent"], stance: "He wants it sent.", avoid: "", length: "short", use: [], raise: null, act: null });
    const room = parseRoom(reading("fact"), { knowledge: [], notes: [], message });
    expect(room).toMatchObject({ route: "clarify", gap: "fact" });
    const stage = (gap: string) => readRoomStage({
      message, unattended: false, sessionId: "gnm", fast: null,
      roomInput: { message, history: [], now: new Date("2026-11-16T09:00:00Z"), core: "", knowledge: [], notes: [] },
      readRoom: async (input) => parseRoom(reading(gap), input),
    });
    const previous = process.env.FLYD_ROUTING_LEARNING;
    process.env.FLYD_ROUTING_LEARNING = "0";
    try {
      expect((await stage("fact")).reading?.route).toBe("delegate");
      // Only he knows a preference: that still asks him.
      expect((await stage("preference")).reading?.route).toBe("clarify");
    } finally {
      if (previous === undefined) delete process.env.FLYD_ROUTING_LEARNING; else process.env.FLYD_ROUTING_LEARNING = previous;
    }
    const fastClarify = { decided: true as const, route: "clarify" as const, confidence: 0.9 } as unknown as Parameters<typeof readRoomStage>[0]["fast"];
    const fastStage = (gap: string | null) => readRoomStage({
      message, unattended: false, sessionId: "gnm", fast: fastClarify,
      roomInput: { message, history: [], now: new Date("2026-11-16T09:00:00Z"), core: "", knowledge: [], notes: [] },
      readRoom: async (input) => parseRoom(gap ? reading(gap) : reading("x"), input),
    });
    process.env.FLYD_ROUTING_LEARNING = "0";
    try {
      const fact = await fastStage("fact");
      expect(fact.reading?.route).toBe("delegate");
      const pref = await fastStage("preference");
      expect(pref.reading?.route).toBe("clarify");
      expect(pref.room).toBeNull();
      expect((await fastStage(null)).reading?.route).toBe("clarify");
    } finally {
      if (previous === undefined) delete process.env.FLYD_ROUTING_LEARNING; else process.env.FLYD_ROUTING_LEARNING = previous;
    }
    expect(settleClarify("clarify", "fact", "ask")).toBe("answer");
    expect(settleClarify("clarify", null, "do")).toBe("clarify");
    expect(settleClarify("act", "fact", "do")).toBe("act");
  });

  it("asks back on an unclear request, without researching first", () => {
    const plan = planTurn(jev("clarify"));
    expect(plan!.instruction).toContain("Ask one short question");
    expect(planBudget({ iterations: 12, toolCalls: 12 }, plan)).toEqual({ iterations: 3, toolCalls: 2 });
  });

  it("answers a status question about handed-off work without offering or allowing a new hand-off", () => {
    vi.stubEnv("FLYD_COS", "1");
    const withCos = [...tools, { name: "hand_off" }, { name: "tell_work" }, { name: "work_status" }];
    const plan = planTurn(jev("answer"), [], { statusQuestion: true });
    expect(visibleTools(withCos, plan).map((tool) => tool.name)).not.toContain("hand_off");
    expect(visibleTools(withCos, plan).map((tool) => tool.name)).toContain("work_status");
    expect(offRoute(plan, "hand_off", { words: "how is the teacup game going?" })).toMatch(/^Skipped \(not this turn\)/);
    expect(offRoute(plan, "responsibility", { action: "assign", subject: "People" })).toMatch(/^Skipped \(not this turn\)/);
    expect(planBrief(plan!)).toContain("work_status");
    expect(planBrief(plan!)).toContain("Start nothing new");
    expect(planBrief(plan!)).not.toMatch(/status question/);
  });

  it("acts with everything; unattended runs and missing readings keep today's behaviour", () => {
    expect(names(planTurn(jev("act")))).toEqual(tools.map((tool) => tool.name));
    expect(offRoute(planTurn(jev("act")), "edit_file", { path: "x" })).toBeNull();
    expect(planBudget({ iterations: 25, toolCalls: 30 }, planTurn(jev("act")))).toEqual({ iterations: 10, toolCalls: 12 });
    expect(planTurn(jev("answer"), [], { unattended: true })).toBeNull();
    expect(planTurn(null)).toBeNull();
    expect(planBudget({ iterations: 12, toolCalls: 12 }, planTurn(jev("answer")))).toEqual({ iterations: 12, toolCalls: 12 });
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

describe("short replies take the light path", () => {
  afterEach(() => vi.unstubAllEnvs());
  const header = '[Captain is replying from Flyd to ask:1795451753594-23670eac — his note: "repeats"; your answer began: "Do you mean the repeated CapFive cards?". His reply follows.]\n\n';
  const fmHeader = '[Captain is replying from Flyd to reply:fm#42 — your question: "Ship the hero fix or wait for review?"; your reply began: "Two options". His answer follows.]\n\n';

  it("knows a yes, a no, a choice pick and an acknowledgement, including his reply to a pending question", () => {
    for (const text of ["Yes", "yes please", "ok go ahead", "Nope.", "not now", "2", "option 2", "the second one", "B", "both", "thanks!", "got it, thanks", "👍", "Sounds good"]) {
      expect(isShortReply(text), text).toBe(true);
    }
    expect(isShortReply(`${header}Yes`)).toBe(true);
    expect(isShortReply(`${fmHeader}the first one`)).toBe(true);
    for (const text of ["no, make it blue", "yes but change the header first", "what's on my calendar?", "Fix the guido extension", `${header}not those, the ones on the phone page`, ""]) {
      expect(isShortReply(text), text).toBe(false);
    }
  });

  it("keeps a yes to work Flyd just offered on the full loop, and the light path for every other short reply", () => {
    const offer = "I've found the thread. Want me to check your calendar and draft the reply?";
    for (const text of ["go ahead", "do it", "yes please", "ship it", "Yes", "sure, thanks", "👍"]) {
      expect(isShortReply(text, offer), text).toBe(false);
    }
    for (const text of ["no", "not now", "thanks", "got it", "option 2", "the second one"]) {
      expect(isShortReply(text, offer), text).toBe(true);
    }
    // A yes/no answer to a question, a pick between choices and an acknowledgement of news stay light.
    expect(isShortReply("yes", "Do you mean the repeated CapFive cards?")).toBe(true);
    expect(isShortReply("the first one", "Two options: ship the hero fix now, or wait for review?")).toBe(true);
    expect(isShortReply("thanks", "The hero fix landed on main.")).toBe(true);
    expect(isShortReply("go ahead", "I can't reach your calendar right now.")).toBe(true);
    expect(isShortReply("go ahead", "I can’t reach your calendar right now.")).toBe(true);
  });

  it("keeps the route and its hand-off, so the reply reaches the same destination, on a tight budget", () => {
    const withPassOn = [...tools, { name: "pass_on_question" }];
    const delegate = planTurn(jev("delegate", "coding"), [], { shortReply: true });
    const full = planTurn(jev("delegate", "coding"));
    expect(delegate).toMatchObject({ route: "delegate", light: true, budget: { iterations: 2, toolCalls: 1 } });
    expect(names(delegate)).toEqual(names(full));
    expect(offRoute(delegate, "start_coding_task", { repo: "/x", outcome: "ship it" })).toBeNull();

    const answer = planTurn(jev("answer"), [], { shortReply: true });
    expect(answer).toMatchObject({ route: "answer", light: true, budget: LIGHT_BUDGET });
    expect(visibleTools(withPassOn, answer).map((tool) => tool.name)).toContain("pass_on_question");
    expect(offRoute(answer, "pass_on_question", { question: "ship it?", about: "code" })).toBeNull();
    expect(planBudget({ iterations: 8, toolCalls: 12, answerMs: 1 }, answer)).toEqual({ iterations: 2, toolCalls: 1, answerMs: 1 });
    expect(planBrief(answer!)).toMatch(/short reply/);

    // With the Chief of Staff on, his answer to work under way still goes on with tell_work.
    vi.stubEnv("FLYD_COS", "1");
    const cos = planTurn(jev("act"), [], { shortReply: true });
    expect(cos).toMatchObject({ light: true, budget: LIGHT_BUDGET });
    expect(offRoute(cos, "tell_work", { kind: "decision", body: "yes" })).toBeNull();
    expect(planTurn(jev("act"))?.light).toBeUndefined();
  });

  it("never applies to unattended runs, which have no plan", () => {
    expect(planTurn(jev("answer"), [], { unattended: true, shortReply: true })).toBeNull();
  });
});

describe("held-memory checks", () => {
  it("lets his answer settle a held memory on routes that hide change tools, and nothing else through", () => {
    for (const route of ["answer", "clarify"] as const) {
      const plan = planTurn(jev(route));
      expect(offRoute(plan, "remember", { action: "confirm", match: "a".repeat(32), text: "x" })).toBeNull();
      expect(offRoute(plan, "remember", { action: "dismiss", match: "a".repeat(32) })).toBeNull();
    }
  });
});

// "nope. Singaporean" and "Erica" read as answer turns, and remember was hidden there.
describe("facts he states", () => {
  it("can be saved on routes that answer him or ask him back, but a hand-off turn stays a hand-off", () => {
    for (const route of ["answer", "clarify"] as const) {
      const plan = planTurn(jev(route));
      expect(names(plan)).toContain("remember");
      expect(offRoute(plan, "remember", { action: "save", text: "George's wife is named Erica." })).toBeNull();
      expect(offRoute(plan, "remember", { action: "correct", match: "George has a wife.", text: "George's wife Erica is Singaporean." })).toBeNull();
      expect(planBrief(plan!)).toMatch(/fact about himself, his life or his people, save it with remember/);
      expect(names(plan)).not.toContain("edit_file");
    }
    const delegate = planTurn(jev("delegate"));
    expect(names(delegate)).not.toContain("remember");
    expect(offRoute(delegate, "remember", { action: "save", text: "x" })).not.toBeNull();
  });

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

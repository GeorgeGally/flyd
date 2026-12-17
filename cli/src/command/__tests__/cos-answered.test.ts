import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { FlydDesk } from "../../conversation-view/flyd-desk.js";
import type { Dispatch } from "../cos/dispatch.js";
import { mutateObjective, openObjective, readObjective } from "../cos/objectives.js";
import { planOf } from "../cos/plan.js";
import { cosTick, sweepOrphanedRuns, type CosTickDeps } from "../cos/tick.js";
import type { Objective } from "../cos/types.js";
import type { sendRunMessage } from "../messages.js";
import { parseDomainResult } from "../result.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import type { DomainResult, DomainRun } from "../types.js";

// Every request Flyd accepts in chat ends with exactly one Flyd message under that request, inside its urgency
// window: the answer, the result, or a plain "I couldn't; here's what I found". Synthetic text modelled on the real
// failures (1–6 Dec): results screened as "status", a rejected prerequisite that stalled for ever, chases that went inert.

const delivered = vi.hoisted(() => ({ kinds: [] as Array<{ key: string; kind?: string; line: string }> }));
vi.mock("../../runtime/delivered.js", () => ({
  deliverOnce: async (reports: Array<{ key: string; kind?: string; line: string }>) => {
    delivered.kinds.push(...reports);
    return { told: reports, shown: reports, screened: [], owed: [], states: {} };
  },
}));

const crewStops = vi.hoisted(() => ({ discarded: [] as string[] }));
vi.mock("../../crew/crew.js", async (original) => ({
  ...(await original<typeof import("../../crew/crew.js")>()),
  discardCrewTask: async (id: string) => { crewStops.discarded.push(id); throw new Error("must not be discarded"); },
}));

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-answered-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  delivered.kinds.length = 0;
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  rmSync(home, { recursive: true, force: true });
});

const decision = (): ExecutiveDecisionRecord => ({
  schema: "flyd.executive-decision.v1", decisionId: "decision-answered", sourceId: "domain.coding", sourceEventId: "event-answered", taskId: "x",
  disposition: "handle_internally", reason: "finished", summary: "Finished.", evidenceRefs: [],
  verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-12-06T00:00:00.000Z",
});

const result = (brief: string): DomainResult => ({
  format: "structured", brief, detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low",
});

const ONE_RUN = JSON.stringify({ team: "knowledge", outcome: "Find out why the app will not download onto his iPhone from the App Store, and what fixes it", done_when: ["the cause is named with a source"] });

/** The iPhone-download shape: a trace and an eligibility check, then a fix that waits on both. */
const CHAIN = () => JSON.stringify({
  team: "coding", outcome: "Get the app downloading onto his iPhone", done_when: ["it installs"], project: { root: home },
  runs: [
    { id: "trace", team: "coding", outcome: "Trace why the download fails", done_when: ["a timeline with evidence"], after: [] },
    { id: "store", team: "knowledge", outcome: "Check App Store eligibility", done_when: ["findings with sources"], after: [] },
    { id: "fix", team: "coding", outcome: "Fix the download", done_when: ["it installs"], after: ["trace", "store"] },
  ],
});

/** Fake teams; the checker answers from `acceptance` (met by default). No `say` is injected: the real path runs. */
function harness(plan: string, options: { acceptance?: string[]; sent?: Array<{ run: string; kind: string }>; answer?: string; prompts?: string[] } = {}) {
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const acceptance = [...(options.acceptance ?? [])];
  const dispatched: string[] = [];
  const dispatch: Dispatch = async (objective, brief, requestId) => {
    if (readDomainRun(requestId)) return { ref: requestId };
    dispatched.push(requestId);
    const at = new Date(now).toISOString();
    createDomainRun({
      id: requestId, owner: "Team", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
      request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
    });
    return { ref: requestId };
  };
  const send = (async ({ run, kind }) => { options.sent?.push({ run: run.id, kind }); return { delivered: true, run }; }) as typeof sendRunMessage;
  let now = Date.now();
  const answerDir = join(home, "deferred-answers");
  const deps: CosTickDeps = {
    store, dispatch, send, answerDir, now: () => new Date(now),
    complete: async (prompt: string) => {
      options.prompts?.push(prompt);
      if (prompt.includes("Flyd handed you this piece")) return plan;
      if (prompt.startsWith("Answer George's question")) return JSON.stringify({ answer: options.answer ?? "" });
      if (prompt.includes("writing the brief for the next step")) return JSON.stringify({ brief: "Use the trace and the findings." });
      return acceptance.shift() ?? JSON.stringify({ addresses: true });
    },
    decide: async () => decision(),
    tell: async () => undefined,
    recoveryJudge: async () => ({ action: "hold" as const, reason: "No safe recovery left" }),
  };
  const finishRun = (id: string, status: DomainRun["status"] = "completed", brief = `${id} done`) =>
    updateDomainRun(id, (run) => ({ ...run, status, updatedAt: new Date(now + 1_000).toISOString(), result: result(brief), ...(status === "failed" ? { failure: "the App Store listing was region-locked" } : {}) }));
  const answers = () => readDeferredAnswers(answerDir);
  const advance = (ms: number) => { now += ms; };
  return { store, deps, finishRun, answers, dispatched, advance, now: () => now };
}

function chatObjective(words: string, urgency?: Objective["urgency"]) {
  return openObjective({ words, flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: `ask:${words}` }, ...(urgency ? { urgency } : {}) });
}

describe("chat is the delivery surface for chat-origin work", () => {
  it("gives the dated result as the team wrote it, without status lines or local paths, and asks no model to reword it", async () => {
    const prompts: string[] = [];
    const h = harness(ONE_RUN, {
      prompts,
      answer: "Paper trading was +$40.88 for Oct 29-Nov 4 UTC. Hourly updates are not currently active. Next is a delivery path. A fourth sentence.\nStarted: Inspect the live task.",
    });
    const { id } = chatObjective("How is Polybot trading?");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "Verified paper baseline: +$40.88 simulated net, Oct 29-Nov 4 UTC.\nStatus: complete\nThe ledger is at /Users/george/project/run.json.");
    await cosTick(h.deps);
    expect(h.answers()[0]?.text).toBe("Verified paper baseline: +$40.88 simulated net, Oct 29-Nov 4 UTC.\nThe ledger is at run.json.");
    expect(prompts.filter((item) => item.startsWith("Answer George's question"))).toEqual([]);
    h.store.close();
  });

  it("keeps a long result with links and lists whole and unreworded, with the warning after it", async () => {
    const long = [
      "The Cloudflare Worker serves the screenshot feature. See [the docs](https://example.com/home/docs).",
      ...Array.from({ length: 200 }, (_, index) => `- option ${index}: https://github.com/o/r/pull/${index}`),
    ].join("\n");
    for (const acceptance of [["not json", "not json"], [JSON.stringify({ addresses: true, unproven: "no source" })]]) {
      for (const answer of ["", "It is ready."]) {
        const h = harness(ONE_RUN, { acceptance: [...acceptance], answer });
        const { id } = chatObjective(`list the options ${acceptance.length} ${answer}`);
        await cosTick(h.deps);
        h.finishRun(`${id}-r1`, "completed", long);
        await cosTick(h.deps);
        const text = h.answers().find((item) => item.turnId === `ask:list the options ${acceptance.length} ${answer}`)?.text ?? "";
        expect(text).toMatch(/\n\n(?:I couldn't check this against what you asked\.|Not checked: no source\.)$/);
        expect(text).toContain(long);
        if (answer) expect(text).not.toContain(answer);
        h.store.close();
      }
    }
  });

  it("leaves commands in fenced and inline code exactly as returned", async () => {
    const code = "Run `rm -rf /tmp/build` first.\n\n```sh\nstatus: keep\nrm -rf /tmp/build\n```";
    const h = harness(ONE_RUN);
    const { id } = chatObjective("how do I clear the build?");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", `${code}\nStatus: complete\nLogs are in /tmp/logs/build.log.`);
    await cosTick(h.deps);
    expect(h.answers()[0]?.text).toBe(`${code}\nLogs are in build.log.`);
    h.store.close();
  });

  it("names the work by his own words in a warning when the brief shows a path", async () => {
    const plan = JSON.stringify({ team: "knowledge", outcome: "In /Users/george/Documents/flyd, update the chat", done_when: ["updated"] });
    const short = JSON.stringify({ addresses: false, defect: "no change in /Users/george/Documents/flyd/chat.ts" });
    const h = harness(plan, { acceptance: [short, short] });
    const { id } = chatObjective("update the chat");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "Looked at the chat.");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1-2`, "completed", "Looked at the chat.");
    await cosTick(h.deps);
    expect(h.answers()[0]?.text).toContain("Looked at the chat.");
    expect(h.answers()[0]?.text).toContain("\n\nStill not right: no change in chat.ts.");
    expect(h.answers()[0]?.text).not.toContain("/Users/");
    h.store.close();
  });

  it("keeps hyphenated lines and the warning, and leaves reference lists out of the chat answer", async () => {
    const plan = JSON.stringify({ team: "knowledge", outcome: "Team-page redesign", done_when: ["redesigned"] });
    const h = harness(plan, { acceptance: [JSON.stringify({ addresses: true, unproven: "no source" })] });
    const { id } = chatObjective("redo the team page");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "Team-wide pricing is $12 a seat. See https://example.com/pricing.");
    updateDomainRun(`${id}-r1`, (run) => ({ ...run, result: { ...run.result!, evidence: ["domain-run:abc"], artifacts: ["/Users/george/lab/index.html"] } }));
    await cosTick(h.deps);
    expect(h.answers()[0]?.text).toBe("Team-wide pricing is $12 a seat. See https://example.com/pricing.\n\nNot checked: no source.");
    h.store.close();
  });

  it("shows each parsed team reply once, never its envelope", async () => {
    const long = `The listing is region-locked ${"because of the storefront ".repeat(15)}setting.`;
    const replies = [
      { reply: `${long}\nChange the storefront.`, shown: `${long}\nChange the storefront.` },
      { reply: JSON.stringify({ status: "completed", brief: "Not eligible yet.", evidence: ["domain-run:abc"] }), shown: "Not eligible yet." },
      { reply: "status: completed\nbrief: Not eligible yet.", shown: "Not eligible yet." },
      { reply: "status: completed\nbrief: Not eligible yet.\nevidence:\n- domain-run:abc\n\n1. Enrol.\n2. Resubmit.", shown: "Not eligible yet.\n\n1. Enrol.\n2. Resubmit." },
      { reply: `Enrol first.\n\n${JSON.stringify({ brief: "Not eligible yet.", evidence: ["domain-run:abc"] })}`, shown: "Not eligible yet.\n\nEnrol first." },
      { reply: JSON.stringify({ status: "completed", brief: "Not eligible yet.", detailed_report: "Not eligible yet. Enrol first." }), shown: "Not eligible yet. Enrol first." },
    ];
    for (const [index, { reply, shown }] of replies.entries()) {
      const h = harness(ONE_RUN);
      const { id } = chatObjective(`am I eligible ${index}?`);
      await cosTick(h.deps);
      h.finishRun(`${id}-r1`);
      // The Librarian keeps its own reply first in `raw`, then each specialist's report (command/librarian.ts).
      const parsed = parseDomainResult(reply).result;
      updateDomainRun(`${id}-r1`, (run) => ({ ...run, result: { ...parsed, raw: [...parsed.raw!, "Retriever: nothing on file."] } }));
      await cosTick(h.deps);
      expect(h.answers().find((item) => item.turnId === `ask:am I eligible ${index}?`)?.text).toBe(shown);
      h.store.close();
    }
  });

  it("answers with the final run's chat copy only, not earlier steps or the team's working", async () => {
    const h = harness(CHAIN());
    const { id } = chatObjective("get it downloading");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "Trace timeline.");
    h.finishRun(`${id}-r2`, "completed", "Eligibility findings.");
    await cosTick(h.deps);
    h.finishRun(`${id}-r3`, "completed", "Round 1: scored 7/10");
    updateDomainRun(`${id}-r3`, (run) => ({ ...run, result: { ...run.result!, chat: "It installs now." } }));
    await cosTick(h.deps);
    expect(h.answers()[0]?.text).toBe("It installs now.");
    h.store.close();
  });

  it("T0: a delegate-route turn that hands off tells him so, and the answer still comes back under his message", async () => {
    vi.stubEnv("FLYD_COS", "1");

    vi.stubEnv("FLYD_FIRSTMATE", "0");
    const { respondToConversation } = await import("../../runtime/conversation-responder.js");
    let deferred = false;
    const reply = await respondToConversation({
      message: "why won't the app download on my iPhone?", history: [], memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
      onDeferred: () => { deferred = true; },
      source: { turnId: "ask:1", sessionId: "window:abcdefgh", surface: "view", text: "why won't the app download on my iPhone?", revision: 0, consentRef: "test", final: true, retention: "local_default" },
      sessionId: "window:abcdefgh",
    }, {
      routeTurn: async () => ({ route: "delegate", source: "jev", confidence: 0.99, decided: true, needsCode: false, domain: "general" }),
      runAgentLoop: async (_system, _prompt, _tools, onToolCall) => {
        await onToolCall("hand_off", { words: "why won't the app download on my iPhone?" });
        return "<final>I've asked for this and will report back here.</final>";
      },
    });
    vi.unstubAllEnvs();
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    const { listObjectives } = await import("../cos/objectives.js");
    expect([reply, deferred, listObjectives().map((objective) => objective.answerTurn)]).toEqual(["I've asked for this and will report back here.", true, [true]]);
  }, 20_000);

  it("T0b: a substantive reply plus a hand-off is kept, and the result later appears under the same turn", async () => {
    vi.stubEnv("FLYD_COS", "1");

    vi.stubEnv("FLYD_FIRSTMATE", "0");
    const { respondToConversation } = await import("../../runtime/conversation-responder.js");
    const kept: Array<boolean | undefined> = [];
    const question = "why won't the app download on my iPhone?";
    const reply = await respondToConversation({
      message: question, history: [], memory: { verdict: "insufficient", matches: [] }, situation: null, onToken: () => undefined,
      onDeferred: (replyKept) => { kept.push(replyKept); },
      source: { turnId: "ask:1", sessionId: "window:abcdefgh", surface: "view", text: question, revision: 0, consentRef: "test", final: true, retention: "local_default" },
      sessionId: "window:abcdefgh",
    }, {
      routeTurn: async () => ({ route: "delegate", source: "jev", confidence: 0.99, decided: true, needsCode: false, domain: "general" }),
      runAgentLoop: async (_system, _prompt, _tools, onToolCall) => {
        await onToolCall("hand_off", { words: question });
        return "<final>The usual cause is a store region mismatch: the app is only listed on some storefronts, so an Apple ID on another store cannot see it. I've asked for the exact cause on your account and will report back here.</final>";
      },
    });
    vi.unstubAllEnvs();
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    const { listObjectives } = await import("../cos/objectives.js");
    expect(reply).toContain("store region mismatch");
    expect(kept).toEqual([true]);
    expect(listObjectives().map((objective) => objective.answerTurn)).toEqual([true]);
  }, 20_000);

  it("T1: a result the checker finds unproven is written under his message whole, never screened", async () => {
    const h = harness(ONE_RUN, { acceptance: [JSON.stringify({ addresses: true, unproven: "The cause is asserted but not independently verified" })] });
    const { id } = chatObjective("why won't the app download on my iPhone?");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "The app is limited to the UK storefront; his Apple ID is on the South African store. Switching region fixes it.");
    await cosTick(h.deps);
    const answers = h.answers();
    expect(answers).toHaveLength(1);
    expect(answers[0]!.text).toContain("South African store");
    expect(readObjective(id)?.status).toBe("done");
    expect(delivered.kinds).toEqual([]);
    h.store.close();
  });

  it("T1b: a final check that cannot be read still gives one plain answer, said as unverified", async () => {
    const h = harness(ONE_RUN, { acceptance: ["not json", "not json"] });
    const { id } = chatObjective("why won't the app download on my iPhone?");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "The app is limited to the UK storefront.");
    await cosTick(h.deps);
    const answers = h.answers();
    expect(answers).toHaveLength(1);
    expect(answers[0]!.text).toContain("UK storefront");
    expect(answers[0]!.text).toMatch(/couldn't check this/);
    expect(readObjective(id)?.status).toBe("done");
    h.store.close();
  });

  it("T2: a failed run ends in one answer saying what was found, not a clipped brief", async () => {
    const prompts: string[] = [];
    const h = harness(ONE_RUN, { prompts });
    const { id } = chatObjective("why won't the app download on my iPhone?");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "failed", "Checked TestFlight and the storefront; the build is not in his region.");
    await cosTick(h.deps);
    const answers = h.answers();
    expect(answers).toHaveLength(1);
    expect(answers[0]!.text).toMatch(/^I couldn't finish/);
    expect(answers[0]!.text).toContain("Find out why the app will not download onto his iPhone from the App Store, and what fixes it");
    expect(answers[0]!.text).toContain("the build is not in his region");
    expect(prompts.some((prompt) => prompt.startsWith("Answer George's question"))).toBe(false);
    expect(readObjective(id)?.status).toBe("done");
    h.store.close();
  });

  it("T2b: work that keeps failing never gives Flyd's own retry instruction as the reason", async () => {
    const h = harness(ONE_RUN);
    delete h.deps.recoveryJudge;
    chatObjective("look into the trader setup");
    for (let step = 0; step < 12 && !h.answers().length; step += 1) {
      await cosTick(h.deps);
      for (const id of h.dispatched) {
        if (readDomainRun(id)?.status !== "working") continue;
        h.finishRun(id, "failed", "Looked at the setup.");
        updateDomainRun(id, (run) => ({ ...run, failure: "CoS found no repo at /Users/george/Documents/trader" }));
      }
    }
    expect(h.dispatched.length).toBeGreaterThan(1);
    expect(h.answers()[0]?.text).toMatch(/^I couldn't finish/);
    expect(h.answers()[0]?.text).not.toMatch(/internal approach|done_when|\/Users\/|CoS/);
    h.store.close();
  });

  it("T3: a cancelled hand-off gets a one-line closing answer, never silence", async () => {
    const session = "window:abcdefgh";
    let objectiveId = "";
    const desk = new FlydDesk({ dir: join(home, "asks"), answer: async (_question, _history, _step, turn) => {
      objectiveId = openObjective({ words: "make the horoscope page darker", flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: turn!.source.sessionId, turnId: turn!.source.turnId } }).id;
      return { deferred: true };
    } });
    desk.ask("make the horoscope page darker", [], session);
    await new Promise((resolve) => setTimeout(resolve, 0));
    mutateObjective(objectiveId, (current) => current && { ...current, status: "working", told: [{ id: "started:r1:1", at: new Date().toISOString(), kind: "started", line: "Started: darken the horoscope page" }] });
    expect(desk.exchanges(session)[0]?.waiting).toBe("Started: darken the horoscope page");
    mutateObjective(objectiveId, (current) => current && { ...current, status: "cancelled" });
    expect(desk.exchanges(session)[0]?.answer?.text).toMatch(/^Stopped/);
  });

  it("T3b: across mixed outcomes, nothing the CoS says is filed as a screened status line", async () => {
    const h = harness(ONE_RUN, { acceptance: [JSON.stringify({ addresses: true, unproven: "no source" }), "not json", "not json"] });
    const short = openObjective({ words: "check the carousel image size", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${short.id}-r1`, "completed", "1080 × 1350.");
    await cosTick(h.deps);
    const failed = openObjective({ words: "find the old email service", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${failed.id}-r1`, "failed", "Searched mail; nothing found.");
    await cosTick(h.deps);
    const unchecked = openObjective({ words: "where is the design board", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finishRun(`${unchecked.id}-r1`, "completed", "It is at ~/.flyd/labs/board.");
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect(delivered.kinds.length).toBeGreaterThanOrEqual(3);
    expect(delivered.kinds.filter((item) => item.kind === "status")).toEqual([]);
    expect([short, failed, unchecked].map(({ id }) => readObjective(id)?.status)).toEqual(["done", "done", "done"]);
    h.store.close();
  });
});

describe("nothing stalls silently", () => {
  it("T4: a rejected prerequisite never stalls the work behind it", async () => {
    const h = harness(CHAIN(), { acceptance: [JSON.stringify({ addresses: false, defect: "the timeline is wrong" })] });
    h.deps.recoveryJudge = async () => ({ action: "rebrief" as const, reason: "Try a different approach" });
    const { id } = chatObjective("so what now? and why aren't you sorting this out");
    await cosTick(h.deps);
    h.finishRun(`${id}-r1`, "completed", "Trace: files and a commit.");
    h.finishRun(`${id}-r2`, "completed", "App Store eligibility findings.");
    await cosTick(h.deps);
    const after = readObjective(id)!;
    const released = planOf(after).find((run) => run.key === "r3")!.state !== "queued";
    expect(released || h.answers().length === 1).toBe(true);
    h.store.close();
  });

  it("T5: a run that never answers is checked on once, then closed with what was found at four times its window", async () => {
    const sent: Array<{ run: string; kind: string }> = [];
    const h = harness(ONE_RUN, { sent });
    const { id } = chatObjective("is the horoscope feed working?", "now");
    await cosTick(h.deps);
    h.advance(31 * 60_000);
    await cosTick(h.deps);
    expect(sent.filter((item) => item.kind === "question")).toHaveLength(1);
    expect(readObjective(id)?.told?.at(-1)?.line).toMatch(/checking on it/i);
    h.advance(31 * 60_000);
    await cosTick(h.deps);
    expect(sent.filter((item) => item.kind === "question")).toHaveLength(1);
    expect(h.answers()).toEqual([]);
    h.advance(60 * 60_000);
    await cosTick(h.deps);
    const answers = h.answers();
    expect(answers).toHaveLength(1);
    expect(answers[0]!.text).toMatch(/^I couldn't finish/);
    expect(readObjective(id)?.status).toBe("done");
    expect(sent.some((item) => item.kind === "cancel")).toBe(true);
    h.store.close();
  });

  it("T5b: a stall close leaves a running crew task and job alone and says so plainly", async () => {
    const sent: Array<{ run: string; kind: string }> = [];
    const h = harness(ONE_RUN, { sent });
    const { id } = chatObjective("is the horoscope feed working?", "now");
    await cosTick(h.deps);
    mutateObjective(id, (current) => current && {
      ...current, runs: [...current.runs, "crew:t9", "job:j9"],
      plan: [...planOf(current),
        { key: "c9", team: "coding", outcome: "Fix the footer", doneWhen: ["fixed"], state: "dispatched", attempt: 1, validFor: 0, ref: "crew:t9" },
        { key: "j9", team: "knowledge", outcome: "Look it up", doneWhen: ["found"], state: "dispatched", attempt: 1, validFor: 0, ref: "job:j9" }],
    });
    // A running coding task stretches the watchdog window to an hour, so the stall close is four hours out.
    h.advance(241 * 60_000);
    await cosTick(h.deps);
    const answers = h.answers();
    expect(answers).toHaveLength(1);
    expect(answers[0]!.text).toContain("I did not stop the work");
    expect(answers[0]!.text).not.toMatch(/crew|background job/i);
    expect(answers[0]!.text).not.toMatch(/I closed it/);
    expect(crewStops.discarded).toEqual([]);
    const plan = planOf(readObjective(id)!);
    expect(plan.filter((run) => run.ref?.includes(":")).map((run) => run.state)).toEqual(["dispatched", "dispatched"]);
    h.store.close();
  });

  it("T6: whatever the teams, checker and executor do, working work is in flight, waiting on him, or answered in time", async () => {
    let seed = 7;
    const random = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };
    for (let trial = 0; trial < 12; trial += 1) {
      const h = harness(random() < 0.5 ? CHAIN() : ONE_RUN, { acceptance: Array.from({ length: 6 }, () => random() < 0.3 ? "not json" : JSON.stringify(random() < 0.5 ? { addresses: true } : { addresses: false, defect: "the wrong page" })) });
      const dispatch = h.deps.dispatch!;
      h.deps.dispatch = async (...args) => { if (random() < 0.15) throw new Error("executor down"); return dispatch(...args); };
      h.deps.recoveryJudge = async () => (random() < 0.5 ? { action: "rebrief" as const, reason: "again" } : { action: "hold" as const, reason: "stop" });
      const { id, createdAt } = chatObjective(`trial ${trial}: so what is it?`, "now");
      for (let step = 0; step < 30; step += 1) {
        await cosTick(h.deps);
        const objective = readObjective(id)!;
        if (objective.status === "working" && planOf(objective).length) {
          const plan = planOf(objective);
          const inFlight = plan.some((run) => ["dispatching", "dispatched", "unknown"].includes(run.state))
            || plan.some((run) => run.state === "queued" && (objective.after?.[run.key] ?? []).every((key) => plan.find((dep) => dep.key === key)?.state === "completed"));
          expect(inFlight).toBe(true);
        }
        if (h.now() - Date.parse(createdAt) > 4 * 30 * 60_000 + 15 * 60_000) expect(["done", "cancelled", "needs_george"]).toContain(objective.status);
        for (const run of planOf(objective)) {
          if (run.state === "dispatched" && run.ref && readDomainRun(run.ref)?.status === "working") {
            const roll = random();
            if (roll < 0.3) h.finishRun(run.ref, "completed", "Found it.");
            else if (roll < 0.45) h.finishRun(run.ref, "failed", "Could not reach it.");
          }
        }
        h.advance(10 * 60_000);
      }
      const answered = h.answers().filter((answer) => answer.turnId === `ask:trial ${trial}: so what is it?`).length;
      expect(answered).toBe(readObjective(id)?.status === "done" ? 1 : 0);
      h.store.close();
    }
  }, 30_000);
});

describe("abandoned runs", () => {
  it("marks a week-quiet run nothing open follows as abandoned, and leaves followed or recent ones at work", () => {
    const at = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
    const run = (id: string, updatedAt: string): DomainRun => ({
      id, owner: "FirstMate", status: "working", createdAt: updatedAt, updatedAt, transport: { kind: "native", requestId: id },
      request: { id, domain: "coding", originalMessage: "Act on Flyd's note", intendedOutcome: "Act on Flyd's note", doneWhen: ["done"], createdAt: updatedAt },
    });
    createDomainRun(run("old-orphan", at(14)));
    createDomainRun(run("recent", at(2)));
    createDomainRun(run("old-followed", at(14)));
    const followed = openObjective({ words: "keep going", flydNotes: "", origin: { surface: "chat" } });
    mutateObjective(followed.id, (current) => current && { ...current, status: "working", runs: ["old-followed"] });
    expect(sweepOrphanedRuns()).toBe(1);
    expect(["old-orphan", "recent", "old-followed"].map((id) => readDomainRun(id)?.status)).toEqual(["cancelled", "working", "working"]);
    expect(sweepOrphanedRuns()).toBe(0);
  });
});

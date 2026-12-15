import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { Dispatch, SentBrief } from "../cos/dispatch.js";
import { openObjective, readObjective } from "../cos/objectives.js";
import { cosTick } from "../cos/tick.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import type { DomainRun } from "../types.js";

let home: string;
const saved = { command: process.env.FLYD_COMMAND_DIR, flyd: process.env.FLYD_HOME };
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-follow-up-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_HOME = home;
});
afterEach(() => {
  if (saved.command === undefined) delete process.env.FLYD_COMMAND_DIR; else process.env.FLYD_COMMAND_DIR = saved.command;
  if (saved.flyd === undefined) delete process.env.FLYD_HOME; else process.env.FLYD_HOME = saved.flyd;
  rmSync(home, { recursive: true, force: true });
});

const OPEN = "Why did the phone say not compatible?";

describe("Chief of Staff follow-up with the Librarian", () => {
  it("goes back once on a short, still open answer, and again when George asks the same question", async () => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const sent: Array<{ id: string; brief: SentBrief }> = [];
    let intake = JSON.stringify({
      team: "coding", outcome: "Explain why the app will not install", done_when: ["the cause is verified"], project: { root: home },
      runs: [
        { id: "check", team: "knowledge", outcome: "Check eligibility", done_when: ["sourced"], after: [] },
        { id: "write", team: "coding", outcome: "Write up the result", done_when: ["the cause is verified"], after: ["check"] },
      ],
    });
    const dispatch: Dispatch = async (objective, brief, requestId) => {
      sent.push({ id: requestId, brief });
      const at = new Date().toISOString();
      return { ref: createDomainRun({
        id: requestId, owner: "Team", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
        request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
      }).run.id };
    };
    let asksAgain = "";
    const deps = {
      store, dispatch,
      complete: async (prompt: string) => {
        if (prompt.includes("Flyd handed you this piece")) {
          return prompt.includes("Questions the Librarian left open") ? JSON.stringify({ ...JSON.parse(intake), asks_again: asksAgain }) : intake;
        }
        if (prompt.includes("writing the brief for the next step")) return JSON.stringify({ brief: "Use the eligibility check." });
        return JSON.stringify({ addresses: false, defect: "the cause is not named" });
      },
      recoveryJudge: async () => ({ action: "hold" as const, reason: "no other approach" }),
      say: async () => {},
      tell: async () => {},
    };
    /** Ticks until the objective closes, finishing every team run; the Librarian always leaves one question open. */
    const work = async (id: string) => {
      for (let pass = 0; pass < 12 && readObjective(id)?.status !== "done"; pass++) {
        await cosTick(deps);
        for (const item of sent) {
          if (readDomainRun(item.id)?.status !== "working") continue;
          updateDomainRun(item.id, (run: DomainRun) => ({ ...run, status: "completed", updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(), result: {
            format: "structured", brief: "The store lists the phone as supported.", detailedReport: "", decisionsMade: [],
            unresolvedQuestions: item.brief.team === "knowledge" ? [OPEN] : [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low",
          } }));
        }
      }
    };

    const first = openObjective({ words: "why can't i download this app?", flydNotes: "", origin: { surface: "chat" } });
    await work(first.id);
    const librarian = sent.filter((item) => item.brief.team === "knowledge");
    expect(librarian).toHaveLength(2);
    expect(librarian[1]!.brief.outcome).toContain(OPEN);
    expect(sent.filter((item) => item.brief.team === "coding")).toHaveLength(2);
    expect(readObjective(first.id)?.status).toBe("done");

    sent.length = 0;
    asksAgain = first.id;
    intake = JSON.stringify({ team: "coding", outcome: "Look into the follow-up", done_when: ["explained"], project: { root: home } });
    const second = openObjective({ words: "why isn't anyone asking the librarian about this?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(deps);
    expect(sent.map((item) => item.brief.team)).toEqual(["knowledge"]);
    expect(sent[0]!.brief.outcome).toContain("The store lists the phone as supported.");
    expect(sent[0]!.brief.outcome).toContain(OPEN);
    expect(readObjective(second.id)?.brief?.runs?.map((run) => run.team)).toEqual(["knowledge", "coding"]);
    store.close();
  });

  it.each([
    { words: "why can't i download this app?", surface: "chat" as const, passes: 2, offered: true },
    { words: "why did the app not publish to my phone?", surface: "chat" as const, passes: 1, offered: true },
    { words: "why can't i download this app?", surface: "initiative" as const, passes: 2, offered: false },
  ])("asks a one-step Librarian $passes time(s) for $surface work “$words”", async ({ words, surface, passes, offered }) => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const sent: string[] = [];
    const prompts: string[] = [];
    const deps = {
      store,
      dispatch: (async (objective, brief, requestId) => {
        sent.push(requestId);
        const at = new Date().toISOString();
        return { ref: createDomainRun({
          id: requestId, owner: "Team", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
          request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
        }).run.id };
      }) satisfies Dispatch,
      complete: async (prompt: string) => {
        if (!prompt.includes("Flyd handed you this piece")) return JSON.stringify({ addresses: false, defect: "the cause is not named" });
        prompts.push(prompt);
        return JSON.stringify({ team: "knowledge", outcome: "Check eligibility", done_when: ["the cause is verified"] });
      },
      recoveryJudge: async () => ({ action: "hold" as const, reason: "no other approach" }),
      say: async () => {},
      tell: async () => {},
    };
    const first = openObjective({ words, flydNotes: "", origin: { surface } });
    for (let pass = 0; pass < 8 && readObjective(first.id)?.status !== "done"; pass++) {
      await cosTick(deps);
      for (const id of sent) {
        if (readDomainRun(id)?.status !== "working") continue;
        updateDomainRun(id, (run: DomainRun) => ({ ...run, status: "completed", updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(), result: {
          format: "structured", brief: "The store lists the phone as supported.", detailedReport: "", decisionsMade: [],
          unresolvedQuestions: [OPEN], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low",
        } }));
      }
    }
    expect(readObjective(first.id)?.status).toBe("done");
    expect(sent).toHaveLength(passes);

    prompts.length = 0;
    openObjective({ words: "any news on that?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(deps);
    expect(prompts.join("\n").includes(`- ${first.id}: he asked`)).toBe(offered);
    store.close();
  });

  it.each([
    { second: "Check the account", asked: ["Check the phone", "Check the account"] },
    { second: "Check why it did not publish", asked: ["Check the phone"] },
  ])("goes back to every parallel Librarian step safe to repeat, once: “$second”", async ({ second, asked }) => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const sent: Array<{ id: string; brief: SentBrief }> = [];
    let asksAgain = "";
    const deps = {
      store,
      dispatch: (async (objective, brief, requestId) => {
        sent.push({ id: requestId, brief });
        const at = new Date().toISOString();
        return { ref: createDomainRun({
          id: requestId, owner: "Team", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
          request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
        }).run.id };
      }) satisfies Dispatch,
      complete: async (prompt: string) => {
        if (prompt.includes("Flyd handed you this piece")) return JSON.stringify(asksAgain ? {
          team: "coding", outcome: "Look into it", done_when: ["explained"], project: { root: home }, asks_again: asksAgain,
        } : {
          team: "coding", outcome: "Explain why the app will not install", done_when: ["the cause is verified"], project: { root: home },
          runs: [
            { id: "phone", team: "knowledge", outcome: "Check the phone", done_when: ["sourced"], after: [] },
            { id: "other", team: "knowledge", outcome: second, done_when: ["sourced"], after: [] },
            { id: "write", team: "coding", outcome: "Write up the result", done_when: ["the cause is verified"], after: ["phone", "other"] },
          ],
        });
        if (prompt.includes("writing the brief for the next step")) return JSON.stringify({ brief: "Use the checks." });
        return JSON.stringify({ addresses: false, defect: "the cause is not named" });
      },
      recoveryJudge: async () => ({ action: "hold" as const, reason: "no other approach" }),
      say: async () => {},
      tell: async () => {},
    };
    const { id } = openObjective({ words: "why can't i download this app?", flydNotes: "", origin: { surface: "chat" } });
    for (let pass = 0; pass < 12 && readObjective(id)?.status !== "done"; pass++) {
      await cosTick(deps);
      for (const item of sent) {
        if (readDomainRun(item.id)?.status !== "working") continue;
        updateDomainRun(item.id, (run: DomainRun) => ({ ...run, status: "completed", updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(), result: {
          format: "structured", brief: "Checked.", detailedReport: "", decisionsMade: [],
          unresolvedQuestions: item.brief.team === "knowledge" ? [`Open after: ${run.request.intendedOutcome.split("\n")[0]}`] : [],
          risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low",
        } }));
      }
    }
    expect(readObjective(id)?.status).toBe("done");
    const followUps = sent.filter((item) => item.brief.team === "knowledge").slice(2).map((item) => item.brief.outcome);
    expect(followUps).toHaveLength(asked.length);
    for (const step of asked) expect(followUps.filter((outcome) => outcome.includes(`Open after: ${step}`))).toHaveLength(1);

    sent.length = 0;
    asksAgain = id;
    openObjective({ words: "any news on that?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(deps);
    for (const step of ["Check the phone", second]) expect(sent[0]!.brief.outcome).toContain(`Open after: ${step}`);
    store.close();
  });
});

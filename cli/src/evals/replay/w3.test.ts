import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import type { Dispatch, SentBrief } from "../../command/cos/dispatch.js";
import { intakePrompt, parseIntake } from "../../command/cos/intake.js";
import { mutateObjective, openObjective, readObjective } from "../../command/cos/objectives.js";
import { outcomeOf, outcomeWords } from "../../command/cos/outcome.js";
import { planOf } from "../../command/cos/plan.js";
import { acceptancePrompt, cosTick, type CosTickDeps } from "../../command/cos/tick.js";
import type { CosBrief, CosReport } from "../../command/cos/types.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../../command/store.js";
import type { DomainRun } from "../../command/types.js";

// W3: finished work is not failed for missing proof, and what Flyd guessed is never held against it.
// Every case is invented (the repo is public); only the shape comes from real failures.

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-replay-w3-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_BACKGROUND_JOBS_DIR = join(home, "jobs");
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_BACKGROUND_JOBS_DIR;
  rmSync(home, { recursive: true, force: true });
});

const WORDS = "make the skater in the kite game 3D and slow the gusts down";
const plan = (team = "knowledge") => JSON.stringify({
  team, outcome: "The skater is 3D and the gusts are slower", project: { name: "kite", root: home },
  done_when: [{ item: "the skater is 3D", source: "make the skater in the kite game 3D" }, { item: "the gusts are slower", source: "slow the gusts down" }],
});
const review = (extra: Record<string, unknown>) => JSON.stringify({ addresses: true, defect: null, unproven: null, review: "", ...extra });

function harness(intake: string, reviews: string[], options: { facts?: string } = {}) {
  const sent: Array<{ id: string; brief: SentBrief }> = [];
  const said: CosReport[] = [];
  const told: string[] = [];
  const prompts: string[] = [];
  const answerDir = join(home, "answers");
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const dispatch: Dispatch = async (objective, brief, requestId) => {
    if (readDomainRun(requestId)) return { ref: requestId };
    sent.push({ id: requestId, brief });
    const at = new Date().toISOString();
    createDomainRun({
      id: requestId, owner: "Team", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
      request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
    });
    return { ref: requestId };
  };
  const deps: CosTickDeps = {
    store, dispatch, answerDir,
    complete: async (prompt) => {
      prompts.push(prompt);
      return prompt.includes("Flyd handed you this piece") ? intake : reviews.shift() ?? review({});
    },
    decide: async (): Promise<ExecutiveDecisionRecord> => ({
      schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "domain.coding", sourceEventId: "e", taskId: "x",
      disposition: "handle_internally", reason: "finished", summary: "The skater is 3D now.", evidenceRefs: [],
      verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-01-01T00:00:00.000Z",
    }),
    tell: async (_run, _decision, key) => { told.push(key); },
    say: async (made) => { said.push(made); },
    proof: async () => ({ facts: options.facts ?? "", quoted: "" }),
    recoveryJudge: async () => ({ action: "rebrief", reason: "Try another way." }),
  };
  const finish = (id: string, status: DomainRun["status"] = "completed", brief = "The skater is 3D and the gusts are slower.") =>
    updateDomainRun(id, (run) => ({
      ...run, status, updatedAt: new Date(Date.parse(run.updatedAt) + 1_000).toISOString(), ...(status === "failed" ? { failure: "the build server was down" } : {}),
      result: { format: "structured", brief, detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" },
    }));
  return { deps, sent, said, told, prompts, answerDir, finish, store };
}

describe("finished work reaches him", () => {
  it("is delivered once with a caveat when only proof is missing, and never sent back", async () => {
    const h = harness(plan(), [review({ unproven: "no screenshots" })]);
    const { id } = openObjective({ words: WORDS, flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finish(`${id}-r1`);
    for (let pass = 0; pass < 3; pass += 1) await cosTick(h.deps);
    const objective = readObjective(id)!;
    expect(outcomeOf(objective)).toBe("delivered");
    expect([h.sent.length, h.said.length + h.told.length, objective.parked]).toEqual([1, 1, undefined]);
    expect(h.said[0]!.outcome).toContain("Not checked: no screenshots.");
    h.store.close();
  });

  it("says merged and green work is done and merged, what was not checked, and nothing about not confirming", async () => {
    const h = harness(plan("coding"), [review({ unproven: "on your watch" })], { facts: "https://github.com/example/kite/pull/4: merged; all 8 checks passed" });
    const { id } = openObjective({ words: WORDS, flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" } });
    await cosTick(h.deps);
    h.finish(`${id}-r1`);
    await cosTick(h.deps);
    expect(outcomeOf(readObjective(id)!)).toBe("delivered");
    const answers = readDeferredAnswers(h.answerDir);
    expect(answers.map((answer) => answer.text)).toEqual(["The skater is 3D and the gusts are slower.\n\nDone and merged; not checked on your watch."]);
    expect(answers[0]!.text).not.toMatch(/can(?:'|no)t confirm|couldn't (?:check|verify)|short of/i);
    h.store.close();
  });

  it("is sent back once for a named defect, and the team is told the defect", async () => {
    const h = harness(plan(), [review({ addresses: false, defect: "the gusts are unchanged" })]);
    const { id } = openObjective({ words: WORDS, flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finish(`${id}-r1`);
    await cosTick(h.deps);
    expect(h.sent.map((item) => item.id)).toEqual([`${id}-r1`, `${id}-r1-2`]);
    expect(h.sent[1]!.brief.outcome).toContain("the gusts are unchanged");
    h.finish(`${id}-r1-2`);
    await cosTick(h.deps);
    expect([h.sent.length, outcomeOf(readObjective(id)!)]).toEqual([2, "verified"]);
    h.store.close();
  });

  it("is given as the team wrote it, with no second model asked to reword it", async () => {
    const h = harness(plan(), []);
    const { id } = openObjective({ words: WORDS, flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" } });
    await cosTick(h.deps);
    h.finish(`${id}-r1`);
    await cosTick(h.deps);
    expect(readDeferredAnswers(h.answerDir)[0]!.text).toBe("The skater is 3D and the gusts are slower.");
    expect(h.prompts.filter((prompt) => prompt.startsWith("Answer George's question"))).toEqual([]);
    expect(h.prompts).toHaveLength(2);
    h.store.close();
  });

  it("still reports work that really failed as failed", async () => {
    for (const words of ["sort the kite shop logo", "find the old kite invoices", "compare two kite clubs"]) {
      const h = harness(plan(), []);
      h.deps.recoveryJudge = async () => ({ action: "hold", reason: "nothing left to try" });
      const { id } = openObjective({ words, flydNotes: "", origin: { surface: "chat" } });
      await cosTick(h.deps);
      h.finish(`${id}-r1`, "failed", "The build server was down.");
      await cosTick(h.deps);
      await cosTick(h.deps);
      expect(outcomeOf(readObjective(id)!)).toBe("short");
      expect(h.said.map((made) => made.outcome)).toEqual([expect.stringMatching(/^I couldn't finish/)]);
      h.store.close();
    }
  });

  it("leaves old work closed short for missing proof closed, rather than starting it again", async () => {
    const h = harness(plan(), []);
    const { id } = openObjective({ words: WORDS, flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    h.finish(`${id}-r1`);
    const reportId = `${id}:short:old`;
    mutateObjective(id, (current) => current && {
      ...current, status: "done", reportIds: [reportId],
      plan: planOf(current).map((run) => ({ ...run, state: "completed", reviewed: "old" })),
      finalOutcome: { state: "short", reportId, briefRevision: 0, at: new Date().toISOString(), evidenceRefs: [] },
      parked: { at: new Date().toISOString(), reason: "Acceptance shortfall: nothing concrete shows it (no file, command output, link or id)", failure: true },
    });
    const before = readObjective(id);
    await cosTick(h.deps);
    expect([h.sent.length, readObjective(id)]).toEqual([1, before]);
    h.store.close();
  });

  it("has its own plain name for delivered work, apart from verified", () => {
    expect(outcomeWords("delivered" as never)).toBe("delivered; not independently checked");
  });
});

describe("what done means comes from his words", () => {
  const notes = "He usually plays on his Apple Watch, so it must run there.";
  const reply = (done: unknown) => JSON.stringify({ team: "knowledge", outcome: "The skater is 3D", done_when: done });
  const brief = (done: unknown, flydNotes = notes) => parseIntake(reply(done), { words: WORDS, flydNotes }) as CosBrief;

  it("keeps an item that quotes him, and sets one that quotes only Flyd's notes aside as an assumption", () => {
    const read = brief([
      { item: "the skater is 3D", source: "Make the skater in the kite game 3D" },
      { item: "it runs on his Apple Watch", source: "He usually plays on his Apple Watch" },
    ]);
    expect(read.doneWhen).toEqual(["the skater is 3D"]);
    expect(read.assumptions).toEqual(["it runs on his Apple Watch"]);
  });

  it("is not fooled by a real quote put against a detail only the notes hold", () => {
    expect(brief([{ item: "the skater is 3D on Apple Watch", source: "make the skater in the kite game 3D" }]).assumptions).toEqual(["the skater is 3D on Apple Watch"]);
  });

  it("sets an item with no quote, or a one-word one, aside, and falls back to what he asked", () => {
    const read = brief(["smooth on every phone", { item: "has a menu", source: "game" }]);
    expect(read.assumptions).toEqual(["smooth on every phone", "has a menu"]);
    expect(read.doneWhen).toEqual([`What was asked for is done: “${WORDS}”`]);
  });

  it("counts what he said later, though it is kept beside Flyd's notes", () => {
    const read = brief([{ item: "the kite is red", source: "also paint the kite red" }], `${notes}\nLater from George (correction): also paint the kite red`);
    expect(read.doneWhen).toEqual(["the kite is red"]);
  });

  it("tells the intake model that Flyd's notes are guesses, and that a point needs his words", () => {
    const prompt = intakePrompt(openObjective({ words: WORDS, flydNotes: notes, origin: { surface: "chat" } }));
    expect(prompt).toMatch(/Flyd's own notes[^\n]*not George's words/);
    expect(prompt).toContain('"source":');
  });

  it("sends the team the guesses as guesses, and shows the reviewer they cannot fail the work", async () => {
    const h = harness(reply([{ item: "the skater is 3D", source: "make the skater in the kite game 3D" }, { item: "it runs on his Apple Watch", source: "plays on his Apple Watch" }]), []);
    const { id } = openObjective({ words: WORDS, flydNotes: notes, origin: { surface: "chat" } });
    await cosTick(h.deps);
    expect(h.sent[0]!.brief.doneWhen).toEqual(["the skater is 3D"]);
    expect(h.sent[0]!.brief.outcome).toMatch(/guesses, not George's words[\s\S]*Apple Watch/);
    const prompt = acceptancePrompt(readObjective(id)!, []);
    expect(prompt).toContain("Done when: the skater is 3D\n");
    expect(prompt).toMatch(/never a defect[^\n]*Apple Watch/);
    expect(prompt).toContain('"addresses":true|false');
    h.store.close();
  });
});

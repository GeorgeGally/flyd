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
        return JSON.stringify({ met: false, missing: "the cause is not verified" });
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
});

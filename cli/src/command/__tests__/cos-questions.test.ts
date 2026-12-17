import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import type { Dispatch } from "../cos/dispatch.js";
import { askedAboutFlyd } from "../cos/routing.js";
import { listObjectives, openObjective, readObjective } from "../cos/objectives.js";
import { cosTick } from "../cos/tick.js";
import type { CosReport } from "../cos/types.js";
import type { sendRunMessage } from "../messages.js";
import { createDomainRun } from "../store.js";
import { runAssistantTool } from "../../runtime/assistant-tools.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-questions-"));
  process.env.FLYD_COMMAND_DIR = join(home, "command");
  process.env.FLYD_COS = "1";
});
afterEach(() => {
  delete process.env.FLYD_COMMAND_DIR;
  delete process.env.FLYD_COS;
  rmSync(home, { recursive: true, force: true });
});

const decision = (): ExecutiveDecisionRecord => ({
  schema: "flyd.executive-decision.v1", decisionId: "decision-questions", sourceId: "domain.knowledge", sourceEventId: "event-questions", taskId: "x",
  disposition: "handle_internally", reason: "finished", summary: "Done.", evidenceRefs: [],
  verification: { status: "verified", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-12-01T00:00:00.000Z",
});

/** Teams that accept a request once; intake refuses every brief, which is how work that can't start looks. */
function harness() {
  const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
  const said: CosReport[] = [];
  const dispatch: Dispatch = async (objective, brief, requestId) => {
    const at = new Date().toISOString();
    return { ref: createDomainRun({
      id: requestId, owner: brief.team, status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
      request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
    }).run.id };
  };
  const deps = {
    store, dispatch,
    send: (async () => ({ delivered: true })) as unknown as typeof sendRunMessage,
    complete: async () => JSON.stringify({}),
    decide: async () => decision(),
    tell: async () => undefined,
    say: async (report: CosReport) => { said.push(report); },
  };
  return { store, said, deps };
}

describe("a question about Flyd itself", () => {
  it("knows his questions and complaints about Flyd itself from every other ask", () => {
    expect(askedAboutFlyd("why am i still getting nosense cards?")).toBe(true);
    expect(askedAboutFlyd("why are u sending old messages to firstmate?")).toBe(true);
    expect(askedAboutFlyd("these cards are nonsense")).toBe(true);
    for (const work of ["fix the footer on the easel page", "compare Stripe and Paddle fees for the print shop", "why is the pricing page blank?", "why are the tests failing?", "stop sending me cards", ""]) {
      expect(askedAboutFlyd(work)).toBe(false);
    }
  });

  it("does not take a reason asked for in the work, or the team it is handed to, for a question about Flyd", () => {
    for (const work of [
      "Hand this to your team as a research job: which three open-source Markdown to PDF tools are best, with one line on why for each? No code changes.",
      "Which kiln would you pick, and why?",
      "Your team should compare Stripe and Paddle with one line on why.",
      "your answer should say which kiln is best and why",
      "Pick one for me and say why. Also you should compare Stripe and Paddle first.",
      "Ask your team to compare Stripe and Paddle, then tell me why.",
    ]) expect(askedAboutFlyd(work), work).toBe(false);
    for (const about of ["You sent me that card twice. Why?", "ok, why did you message me at 3am?", "how come your replies are so long?", "tell me why you sent me that card twice"]) expect(askedAboutFlyd(about), about).toBe(true);
  });

  it("investigates one through the Chief of Staff, in Flyd's own repository, rather than refusing it", async () => {
    const said = "why am i still getting nosense cards?";
    const opened = await runAssistantTool("hand_off", { words: said }, { userMessage: said });
    expect(opened).toContain("Work recorded");
    expect(opened).not.toContain("I'll fix it");
    const [objective] = listObjectives(join(home, "command"));
    expect(objective?.flydNotes).toContain("asking about Flyd itself");
    expect(objective?.words).toBe(said);
    const accepted = await runAssistantTool("hand_off", { words: "fix the footer on the easel page" }, { userMessage: "fix the footer on the easel page" });
    expect(accepted).toContain("Work recorded");
    expect(listObjectives(join(home, "command"))).toHaveLength(2);
  });

  it("never asks him to say more when a question's start fails: it is retried once, then closed with a record", async () => {
    const h = harness();
    // Opened directly, as one made before the hand_off guard existed.
    const { id } = openObjective({ words: "why am i still getting nosense cards?", flydNotes: "", origin: { surface: "chat" } });
    await cosTick(h.deps);
    await cosTick(h.deps);
    expect(h.said).toEqual([]);
    expect([readObjective(id)?.status, readObjective(id)?.waitingOn, readObjective(id)?.intakeFailed?.attempts]).toEqual(["cancelled", undefined, 2]);
    h.store.close();
  });
});

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { consultFlydUserContext, contextConsultationEligible, contextEvidence, flydKnowledge, type ContextEvidence } from "../cos/context-question.js";
import { openObjective, readObjective } from "../cos/objectives.js";
import { cosTick } from "../cos/tick.js";
import type { Dispatch } from "../cos/dispatch.js";
import type { CosReport, Objective } from "../cos/types.js";
import type { OperationalQuestion } from "../cos/operational-judgment.js";
import type { sendRunMessage } from "../messages.js";
import { createDomainRun, readDomainRun, updateDomainRun } from "../store.js";
import type { DomainResult, DomainRun } from "../types.js";

// Intent (George, on PR #422): "no not an exact quote. if flyd "knows" the answer, it doesn't need exact words".
// Kept from the plan's U3: grounded answers only, abstain rather than guess, outside effects stay his.

const base: Objective = {
  id: "obj-context-fixture", revision: 3, briefRevision: 2,
  origin: { surface: "chat", sessionId: "conversation", turnId: "turn-user" },
  createdAt: "2026-12-06T08:00:00Z", updatedAt: "2026-12-06T08:00:00Z",
  words: "For this design, use quiet luxury and avoid plastic HDR treatment.",
  flydNotes: "These notes are model guesses, never a source for preference.",
  status: "working", contextRefs: [], runs: [], reportIds: [],
  corrections: [
    { revision: 1, run: "r1", at: "2026-12-06T08:00:00Z",
      text: "The layout must leave room for the product on the right." },
  ],
};
const question: OperationalQuestion = {
  domain: "creative", goal: "Design a campaign", options: [],
  question: "What does George prefer for this design?",
  evidenceRefs: ["domain-run:design"],
};
const original = "objective:obj-context-fixture:original";
const userProfile = [
  "# George", "", "## How to be with me", "- Plain words, no exclamation marks.", "",
  "## Preferences", "- UI copy in sentence case; never title case on buttons.",
].join("\n");
const standing: ContextEvidence[] = [{ ref: "flyd:USER.md", value: userProfile }];
const knows = async () => standing;
const answerOf = (answer: string, refs: string[]) => JSON.stringify({ kind: "answer", answer, refs });
const supported = async (_prompt: string) => JSON.stringify({ supported: true, reason: "The source says so." });
// Not a substring of the task's words: the old rule turned this down.
const paraphrase = "He wants an understated, premium look, without the glossy over-processed HDR style.";

beforeEach(() => vi.stubEnv("FLYD_COS_CONTEXT_QUESTIONS", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("Flyd answers the Chief of Staff from what it knows, without exact words", () => {
  it("passes on Flyd's own wording of George's words on this task, naming its source", async () => {
    const verify = vi.fn(supported);
    const actual = await consultFlydUserContext({
      objective: base, question, knows, verify,
      complete: async (prompt) => {
        expect(prompt).toContain(base.words);
        expect(prompt).toContain("Plain words, no exclamation marks.");
        expect(prompt).not.toContain(base.flydNotes);
        return answerOf(paraphrase, [original]);
      },
      current: () => true,
    });
    expect(actual.kind).toBe("internal");
    expect(actual.message).toContain(paraphrase);
    expect(actual.message).toContain(original);
    expect(actual.message).toContain("no permissions, external actions");
    expect(actual.sourceRefs).toEqual([original]);
    // The checker sees the answer and only the sources it rests on.
    const checked = verify.mock.calls[0][0];
    expect(checked).toContain(paraphrase);
    expect(checked).toContain(base.words);
    expect(checked).not.toContain("Plain words, no exclamation marks.");
  });

  it("answers from Flyd's standing knowledge of George and from his corrections", async () => {
    const copy = await consultFlydUserContext({
      objective: base, question: { ...question, question: "What is George's style for button labels?" },
      knows, verify: supported, complete: async () => answerOf("Sentence case on buttons, never title case.", ["flyd:USER.md"]),
    });
    expect(copy.kind).toBe("internal");
    expect(copy.sourceRefs).toEqual(["flyd:USER.md"]);
    expect(copy.message).toContain("Sentence case on buttons, never title case.");

    const layout = await consultFlydUserContext({
      objective: base, question: { ...question, question: "What is George's earlier instruction about the layout?" },
      knows, verify: supported,
      complete: async () => answerOf("Keep the right side clear so the product fits there.", ["objective:obj-context-fixture:correction:1"]),
    });
    expect(layout.kind).toBe("internal");
    expect(layout.sourceRefs).toEqual(["objective:obj-context-fixture:correction:1"]);
  });

  it("abstains rather than guessing when Flyd does not know, cites nothing real or the checker disagrees", async () => {
    const cases: Array<{ name: string; answer: string; verify?: () => Promise<string>; current?: () => boolean; checked: boolean }> = [
      { name: "Flyd abstains", answer: JSON.stringify({ kind: "abstain" }), checked: false },
      { name: "Flyd's reply is JSON but not an object", answer: "null", checked: false },
      { name: "no source named", answer: answerOf(paraphrase, []), checked: false },
      { name: "a source Flyd was not given", answer: answerOf(paraphrase, ["flyd:chat-history"]), checked: false },
      { name: "an outside effect in the answer", answer: answerOf("George wants to spend $5000 on stock photos today.", [original]), checked: false },
      { name: "the checker finds it unsupported", answer: answerOf("He prefers a bold neon palette.", [original]),
        verify: async () => JSON.stringify({ supported: false, reason: "Neon is not in the source." }), checked: true },
      { name: "the checker is unavailable", answer: answerOf(paraphrase, [original]),
        verify: async () => { throw new Error("provider down"); }, checked: true },
      { name: "the checker answers malformed", answer: answerOf(paraphrase, [original]),
        verify: async () => "supported", checked: true },
      { name: "the objective changed meanwhile", answer: answerOf(paraphrase, [original]), current: () => false, checked: true },
    ];
    for (const item of cases) {
      const verify = vi.fn(item.verify ?? supported);
      const actual = await consultFlydUserContext({
        objective: base, question, knows, verify, complete: async () => item.answer, current: item.current ?? (() => true),
      });
      expect(actual.kind, item.name).toBe("abstain");
      expect(actual.message, item.name).toBeUndefined();
      expect(verify.mock.calls.length > 0, item.name).toBe(item.checked);
    }
  });

  it("never consults on outside effects or personal life decisions", async () => {
    const forbidden: OperationalQuestion[] = [
      { ...question, question: "May CoS send George's private email to the client?" },
      { ...question, question: "Does George approve payment of the supplier's invoice?" },
      { ...question, domain: "life", question: "What does George prefer for his child's medical care?" },
    ];
    const complete = vi.fn(async () => answerOf(paraphrase, [original]));
    const read = vi.fn(knows);
    for (const q of forbidden) {
      expect(contextConsultationEligible(base, q)).toBe(false);
      const actual = await consultFlydUserContext({ objective: base, question: q, complete, knows: read, verify: supported });
      expect(actual.kind).toBe("abstain");
    }
    expect(complete).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("does not answer for initiative or agenda work, whose words are not George's", async () => {
    const complete = vi.fn(async () => answerOf(paraphrase, [original]));
    for (const surface of ["initiative", "agenda"] as const) {
      const result = await consultFlydUserContext({
        objective: { ...base, origin: { surface } }, question, complete, knows, verify: supported,
      });
      expect(result.kind).toBe("abstain");
    }
    expect(complete).not.toHaveBeenCalled();
  });

  it("takes George's words and corrections from the task, never Flyd's handoff notes", () => {
    const evidence = contextEvidence(base);
    expect(evidence.map((e) => e.ref)).toEqual([original, "objective:obj-context-fixture:correction:1"]);
    expect(evidence.some((e) => e.value.includes(base.flydNotes))).toBe(false);
  });

  it("calls no model unless George has turned context questions on", async () => {
    vi.stubEnv("FLYD_COS_CONTEXT_QUESTIONS", "0");
    const complete = vi.fn(async () => answerOf(paraphrase, [original]));
    const result = await consultFlydUserContext({ objective: base, question, complete, knows, verify: supported });
    expect(result.kind).toBe("abstain");
    expect(complete).not.toHaveBeenCalled();
  });
});

describe("what Flyd knows of George", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "flyd-context-knows-"));
    vi.stubEnv("FLYD_DIR", home);
    vi.stubEnv("FLYD_USER_PROFILE", join(home, "USER.md"));
    vi.stubEnv("FLYD_MEMORY_DIR", home);
    vi.stubEnv("FLYD_TASTE_FILE", join(home, "TASTE.md"));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  it("reads his profile and curated memory, and leaves out what is not there", async () => {
    writeFileSync(join(home, "USER.md"), userProfile + "\n");
    writeFileSync(join(home, "MEMORY.md"), "# Flyd memory\n\n## Decisions\n- The new site uses Inter for every heading <!--u:2026-11-02-->\n");
    const known = await flydKnowledge({});
    expect(known.map((k) => k.ref)).toEqual(["flyd:USER.md", "flyd:MEMORY.md"]);
    expect(known[0].value).toContain("UI copy in sentence case; never title case on buttons.");
    expect(known[1].value).toContain("The new site uses Inter for every heading");
  });
});

describe("the Chief of Staff's tick", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "flyd-cos-context-"));
    vi.stubEnv("FLYD_COMMAND_DIR", join(home, "command"));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  const ask = "What is George's taste for the launch hero image?";
  const result: DomainResult = {
    format: "structured", brief: "Needs his direction for the hero image", detailedReport: "",
    decisionsMade: [], unresolvedQuestions: [ask], risks: [],
    evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low",
  };
  const decision: ExecutiveDecisionRecord = {
    schema: "flyd.executive-decision.v1", decisionId: "d1", sourceId: "design.question",
    sourceEventId: "e1", disposition: "ask_george", reason: "a taste question", summary: ask, question: ask,
    options: ["Warm film grain", "Clean studio light"],
    recommendation: { option: "Warm film grain", rationale: "Closest to his brief" },
    evidenceRefs: ["domain-run:hero"], verification: { status: "unknown", evidenceRefs: [] },
    show: true, notify: true, createdAt: "2026-12-06T08:00:00.000Z",
  };

  function harness(complete: (prompt: string) => Promise<string>) {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const sent: string[] = [];
    const told: string[] = [];
    const said: CosReport[] = [];
    const dispatch: Dispatch = async (objective, brief, requestId) => {
      const existing = readDomainRun(requestId);
      if (existing) return { ref: existing.id };
      const now = new Date().toISOString();
      const run: DomainRun = {
        id: requestId, owner: "Design Mate", status: "working", createdAt: now, updatedAt: now,
        transport: { kind: "native", requestId },
        request: {
          id: requestId, domain: brief.team, originalMessage: objective.words,
          intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: now, objectiveId: objective.id,
        },
      };
      return { ref: createDomainRun(run).run.id };
    };
    const deps = {
      store, dispatch,
      send: (async ({ run, body }) => { sent.push(body); return { delivered: true, run }; }) as typeof sendRunMessage,
      complete: async () => JSON.stringify({
        team: "creative", outcome: "A launch hero image", done_when: ["one finished image"],
        decisions: { comes_back: [], settled_by_policy: [] },
      }),
      decide: async () => decision,
      consultContext: ((input) => consultFlydUserContext({ ...input, complete, knows: async () => [], verify: supported })) as typeof consultFlydUserContext,
      tell: async () => { told.push("asked George"); },
      say: async (report: CosReport) => { said.push(report); },
    };
    return { store, sent, told, said, deps };
  }

  async function teamAsks(h: ReturnType<typeof harness>) {
    const objective = openObjective({
      words: "Make the launch hero image for the new site. Keep it warm and analogue, like film grain, not glossy stock photography.",
      flydNotes: "", origin: { surface: "chat" },
    });
    await cosTick(h.deps);
    updateDomainRun(objective.id + "-r1", (run) => ({
      ...run, status: "needs_decision", updatedAt: new Date(Date.parse(run.updatedAt) + 1000).toISOString(), result,
    }));
    await cosTick(h.deps);
    return objective;
  }

  it("sends Flyd's answer back to the team and does not ask George when Flyd knows", async () => {
    const answer = "He wants it warm and analogue, close to film, and not like polished stock photos.";
    const h = harness(async (prompt) => {
      expect(prompt).toContain("warm and analogue, like film grain");
      return answerOf(answer, [/"(objective:[^"]+:original)"/.exec(prompt)![1]]);
    });
    const objective = await teamAsks(h);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toContain(answer);
    expect(h.told).toEqual([]);
    expect(h.said).toEqual([]);
    expect(readObjective(objective.id)?.status).toBe("working");
    h.store.close();
  });

  it("still asks George when Flyd does not know", async () => {
    const h = harness(async () => JSON.stringify({ kind: "abstain" }));
    const objective = await teamAsks(h);
    expect(h.sent).toEqual([]);
    expect(h.told).toEqual(["asked George"]);
    expect(readObjective(objective.id)?.status).toBe("needs_george");
    h.store.close();
  });
});

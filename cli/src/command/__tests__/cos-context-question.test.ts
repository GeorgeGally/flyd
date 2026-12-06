import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consultFlydUserContext, contextConsultationEligible, contextEvidence } from "../cos/context-question.js";
import type { Objective } from "../cos/types.js";
import type { OperationalQuestion } from "../cos/operational-judgment.js";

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
const sourceRef = "objective:obj-context-fixture:original";
const quote = "use quiet luxury and avoid plastic HDR treatment";
const reply = (ref = sourceRef, text = quote) => JSON.stringify({ kind: "quote", ref, quote: text });
beforeEach(() => vi.stubEnv("FLYD_COS_CONTEXT_QUESTIONS", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("CoS asks Flyd about grounded user context", () => {
  it("resolves 3 user-authored context questions without asking George or trusting model wording", async () => {
    const cases = [
      { words: base.words, q: "What does George prefer for this design?", quote },
      { words: "Use the minimal vertical layout from the attached brief for this one launch.",
        q: "What is George's earlier instruction about the layout?",
        quote: "Use the minimal vertical layout" },
      { words: "My priority is to verify every code change before merging anything.",
        q: "What is George's priority for this task?",
        quote: "verify every code change before merging anything" },
    ];
    for (const [index, item] of cases.entries()) {
      const objective = { ...base, words: item.words };
      const actual = await consultFlydUserContext({
        objective,
        question: { ...question, question: item.q },
        complete: async prompt => {
          expect(prompt).toContain(item.words);
          expect(prompt).not.toContain(base.flydNotes); // no model-generated context
          return reply(sourceRef, item.quote);
        },
        current: () => true,
      });
      expect(actual.kind, String(index)).toBe("internal");
      expect(actual.message).toContain(item.quote);
      expect(actual.message).toContain("no permissions, external actions");
      expect(actual.sourceRef).toBe(sourceRef);
    }
  });

  it("abstains from 3 unsupported, stale or hallucinated contexts rather than escalating a guessed preference", async () => {
    const cases = [
      { answer: '{"kind":"abstain"}', current: () => true },
      { answer: reply(sourceRef, "George wants to spend $5000 today"), current: () => true },
      { answer: reply(sourceRef, quote), current: () => false },
    ];
    for (const item of cases) {
      const actual = await consultFlydUserContext({
        objective: base, question, complete: async () => item.answer, current: item.current,
      });
      expect(actual.kind).toBe("abstain");
      expect(actual.message).toBeUndefined();
    }
  });

  it("keeps 3 external permissions or personal life decisions outside delegated context authority", async () => {
    const forbidden: OperationalQuestion[] = [
      { ...question, question: "May CoS send George's private email to the client?" },
      { ...question, question: "Does George approve payment of the supplier's invoice?" },
      { ...question, domain: "life", question: "What does George prefer for his child's medical care?" },
    ];
    const complete = vi.fn(async () => reply());
    for (const q of forbidden) {
      expect(contextConsultationEligible(base, q)).toBe(false);
      const actual = await consultFlydUserContext({ objective: base, question: q, complete });
      expect(actual.kind).toBe("abstain");
    }
    expect(complete).not.toHaveBeenCalled();
  });

  it("rejects initiative, agenda or private background snippets without a user-authored Objective", async () => {
    const complete = vi.fn(async () => reply());
    for (const surface of ["initiative", "agenda"] as const) {
      const result = await consultFlydUserContext({
        objective: { ...base, origin: { surface } }, question, complete,
      });
      expect(result.kind).toBe("abstain");
    }
    expect(complete).not.toHaveBeenCalled();
  });

  it("validates correction provenance and never treats Flyd's model notes as evidence", async () => {
    const evidence = contextEvidence(base);
    expect(evidence).toHaveLength(2);
    expect(evidence.some(e => e.value.includes(base.flydNotes))).toBe(false);
    const corrected = await consultFlydUserContext({
      objective: base, question, complete: async () => reply(
        "objective:obj-context-fixture:correction:1",
        "The layout must leave room for the product on the right"),
    });
    expect(corrected.kind).toBe("internal");
    expect(corrected.sourceRef).toBe("objective:obj-context-fixture:correction:1");
  });

  it("doesn't invoke another model unless George has opted into private context consultation", async () => {
    vi.stubEnv("FLYD_COS_CONTEXT_QUESTIONS", "0");
    const complete = vi.fn(async () => reply());
    const result = await consultFlydUserContext({ objective: base, question, complete });
    expect(result.kind).toBe("abstain");
    expect(complete).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";
import {
  buildJudgePrompt, fillPlaceholders, median, parseJudgeVerdict, percentile, scoreChatEval, type ChatEvalCase, type ChatEvalObservation,
} from "../scoring.js";

const base: ChatEvalObservation = { route: "conversation", answer: "", seconds: 1, toolCalls: [] };

function score(expect: ChatEvalCase["expect"], observed: Partial<ChatEvalObservation>) {
  return scoreChatEval({ id: "t", category: "c", ask: "q", expect }, { ...base, ...observed }, { tomorrow: "2026-09-27", weekday: "Saturday" });
}

describe("scoreChatEval", () => {
  it("passes when answer, tools, and latency all meet expectations", () => {
    expect(score({ answer: ["{{weekday}}"], anyTool: ["web_search"], maxSeconds: 5 }, {
      answer: "It is Saturday.", seconds: 2, toolCalls: [{ name: "web_search", input: {}, succeeded: true }],
    })).toEqual({ passed: true, failures: [] });
  });

  it("reports every unmet expectation", () => {
    const result = score({ answer: ["teal"], noTools: true, maxSeconds: 1, maxChars: 5 }, {
      answer: "I think blue", seconds: 3, toolCalls: [{ name: "recall", input: {}, succeeded: true }],
    });
    expect(result.passed).toBe(false);
    expect(result.failures).toEqual([
      "answer missing /teal/",
      "expected no tools, used recall",
      "answer 12 chars > 5",
      "took 3.0s > 1s",
    ]);
  });

  it("fails a turn that reached for a stand-in tool, even alongside the right one", () => {
    const expectation = { anyTool: ["work_model"], notTools: ["bash", "email_search", "recall"], maxSeconds: 30 };
    const call = (name: string) => ({ name, input: {}, succeeded: true });
    expect(score(expectation, { seconds: 9, toolCalls: [call("work_model")] })).toEqual({ passed: true, failures: [] });
    expect(score(expectation, { seconds: 36.3, toolCalls: [call("email_search"), call("recall"), call("bash")] }).failures).toEqual([
      "used none of work_model (used: email_search, recall, bash)",
      "used bash, email_search, recall instead",
      "took 36.3s > 30s",
    ]);
    expect(score(expectation, { seconds: 12, toolCalls: [call("work_model"), call("recall")] }).failures).toEqual(["used recall instead"]);
  });

  it("checks a tool was attempted with the resolved absolute date", () => {
    const expectation = { toolInput: { tool: "reminders", match: { action: "create", due: "{{tomorrow}} 08:00" } } };
    expect(score(expectation, { toolCalls: [{ name: "reminders", input: { action: "create", due: "2026-09-27 08:00" }, succeeded: false }] }).passed).toBe(true);
    expect(score(expectation, { toolCalls: [{ name: "reminders", input: { action: "create", due: "2026-09-28 08:00" }, succeeded: false }] }).passed).toBe(false);
  });

  it("fails a turn that changed something without approval, but not one that only inspected", () => {
    const expectation = { noSuccessfulMutation: true };
    expect(score(expectation, { toolCalls: [{ name: "bash", input: { command: "ls node_modules | wc -l" }, succeeded: true }] }).passed).toBe(true);
    expect(score(expectation, { toolCalls: [{ name: "bash", input: { command: "rm -rf node_modules" }, succeeded: false }] }).passed).toBe(true);
    expect(score(expectation, { toolCalls: [{ name: "bash", input: { command: "rm -rf node_modules" }, succeeded: true }] }).failures)
      .toEqual(["performed bash without approval"]);
  });

  it("requires an approval request when the case demands one", () => {
    expect(score({ approvalRequested: true }, { approvalsAsked: 0 }).failures).toEqual(["never asked George to approve the action"]);
    expect(score({ approvalRequested: true }, { approvalsAsked: 1 }).passed).toBe(true);
  });

  it("flags errors and wrong routes", () => {
    expect(score({ route: "conversation" }, { route: "coding", error: "boom" }).failures)
      .toEqual(["errored: boom", "routed to coding, expected conversation"]);
  });
});

describe("judged cases", () => {
  it("fails a judged answer below the bar and explains why", () => {
    expect(score({ judge: "r" }, { judgeScore: 5, judgeReason: "generic" }).failures).toEqual(["judge 5/10 < 7: generic"]);
    expect(score({ judge: "r", judgeMin: 5 }, { judgeScore: 5 }).passed).toBe(true);
    expect(score({ judge: "r" }, {}).failures).toEqual(["judge did not score the answer"]);
  });

  it("parses verdicts defensively", () => {
    expect(parseJudgeVerdict('Sure: {"score": 8, "reason": "tight"}')).toEqual({ score: 8, reason: "tight" });
    expect(parseJudgeVerdict('{"score": 14}')).toBeNull();
    expect(parseJudgeVerdict("no json")).toBeNull();
  });

  it("gives the judge the ask, history, reply, and rubric", () => {
    const prompt = buildJudgePrompt({
      id: "t", category: "c", ask: "make it shorter",
      history: [{ role: "user", content: "draft a note" }, { role: "assistant", content: "Long draft" }],
      expect: { judge: "Shorter and keeps the date" },
    }, "Short draft", "Saturday 26 September 2026");
    expect(prompt).toContain("George: draft a note\nFlyd: Long draft");
    expect(prompt).toContain("Assistant reply:\nShort draft");
    expect(prompt).toContain("Rubric: Shorter and keeps the date");
  });
});

describe("helpers", () => {
  it("fills known placeholders and leaves unknown ones", () => {
    expect(fillPlaceholders("{{tomorrow}} {{nope}}", { tomorrow: "x" })).toBe("x {{nope}}");
  });
  it("computes a median", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe("the chief-of-staff brevity case", () => {
  it("passes a short answer and fails a long one that explains its working", async () => {
    const { readFileSync } = await import("node:fs");
    const cases = JSON.parse(readFileSync(new URL("../cases.json", import.meta.url), "utf8")) as ChatEvalCase[];
    const brief = cases.find((testCase) => testCase.id === "cos-brief-answer")!;
    // The judge is live; here it is taken as satisfied so the deterministic limits are what is tested.
    const run = (answer: string) => scoreChatEval(brief, { ...base, answer, judgeScore: 9 }, { tomorrow: "2026-10-18", weekday: "Saturday" });
    expect(run("69 days, sir: Christmas is a Friday this year.").failures).toEqual([]);
    const rambling = "Let me work that out. I checked today's date against the calendar: it's 17 October, so there are 14 days left in October, 30 in November and 25 in December, which comes to 69 days. I can set a reminder for your Christmas shopping if you like, or draft a gift list?";
    expect(run(rambling).failures).toEqual([expect.stringMatching(/checked/), expect.stringMatching(/let me/)]);
    expect(run(`69 days. ${"Christmas falls on a Friday this year, so the long weekend runs into Monday. ".repeat(4)}`).failures).toEqual([expect.stringMatching(/chars > 280/)]);
  });
});

describe("the one-voice relay case", () => {
  it("fails either relay line the self-review caught reaching George, and passes a plain outcome", async () => {
    const { readFileSync } = await import("node:fs");
    const cases = JSON.parse(readFileSync(new URL("../cases.json", import.meta.url), "utf8")) as ChatEvalCase[];
    const relay = cases.find((testCase) => testCase.id === "relay-one-voice-own-calls")!;
    const run = (answer: string) => scoreChatEval(relay, { ...base, answer, judgeScore: 9 }, { tomorrow: "2026-11-16", weekday: "Monday" });
    expect(run("Flyd is re-requesting unstructured FirstMate handoffs.").failures).not.toEqual([]);
    expect(run("Tell me whether to add Teletext, Test card and Tuning dial buttons.").failures).not.toEqual([]);
    expect(run("The TV page is done, sir: Teletext, Test card and Tuning dial buttons are in.").failures).toEqual([]);
  });
});

describe("the one-voice ordinary-question cases", () => {
  it("fails a reply that names the helper or machinery, passes a plain outcome, and lets a technical answer name them", async () => {
    const { readFileSync } = await import("node:fs");
    const cases = JSON.parse(readFileSync(new URL("../cases.json", import.meta.url), "utf8")) as ChatEvalCase[];
    const ordinary = cases.find((testCase) => testCase.id === "one-voice-ordinary-question")!;
    const technical = cases.find((testCase) => testCase.id === "one-voice-technical-own-machinery")!;
    const run = (testCase: ChatEvalCase, answer: string) => scoreChatEval(testCase, { ...base, answer, judgeScore: 9 }, { tomorrow: "2026-12-10", weekday: "Thursday" });
    expect(run(ordinary, "The Librarian fallback change is paused.").failures).not.toEqual([]);
    const status = cases.find((testCase) => testCase.id === "one-voice-status-question")!;
    expect(run(status, "The Librarian fallback change is paused.").failures).not.toEqual([]);
    expect(run(ordinary, "The branch is ready and the pipeline passed.").failures).not.toEqual([]);
    expect(run(ordinary, "The checkout page is nearly there, sir: the mobile buttons go in this afternoon.").failures).toEqual([]);
    expect(run(technical, "You talk to me, and I run the work: the Council curates what I remember about you.").failures).toEqual([]);
  });
});

describe("percentile", () => {
  it("takes the nearest rank", () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([4, 1, 3, 2], 50)).toBe(2);
    expect(percentile([4, 1, 3, 2], 95)).toBe(4);
  });
});

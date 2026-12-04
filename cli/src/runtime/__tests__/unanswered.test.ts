import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openObjective } from "../../command/cos/objectives.js";
import { admitsDefeat, askedAboutItself, ASKED_ON, handOnQuestion, promisesFix, repliedAsAsked } from "../unanswered.js";

const ask = (reply: string, onWork = true) => admitsDefeat(reply, onWork);

describe("a reply that gives up", () => {
  it("catches the captain's two useless answers", () => {
    expect(ask("I can't verify why the second run was created because I've reached Flyd's tool-call limit.")).toBe(true);
    expect(ask("The reply stopped mid-quote and the 'finished' label only reflects viewing your screenshot. I can't verify dispatch or the cause of the cutoff from what's visible here, so both remain unresolved.")).toBe(true);
  });

  it("lets a real answer, and an unrelated aside, through", () => {
    expect(ask("The second run was created because the first fell short of done: it had no dependency inventory.")).toBe(false);
    expect(ask("I can't verify that claim.", false)).toBe(false);
  });

  it("never hands on a personal chat that is neither a work turn nor out of tool calls", () => {
    expect(ask("I can't really say for sure why you put things off, but it often comes from dread.", false)).toBe(false);
    expect(ask("I've reached Flyd's tool-call limit.", false)).toBe(false);
  });

  it("does not hand on a long useful answer that holds one hedge", () => {
    const findings = `The first run ended at 22:29. ${"It then ran again because the check wanted more. ".repeat(20)}I can't confirm the third.`;
    expect(ask(findings)).toBe(false);
    expect(ask(`${findings} I've reached Flyd's tool-call limit.`)).toBe(false);
    expect(ask("I can't verify it.")).toBe(true);
  });
});

describe("the reply once handed on", () => {
  it("replaces a pure give-up with the one sentence", () => {
    expect(repliedAsAsked("I can't verify it.")).toBe(ASKED_ON);
  });

  it("keeps a short substantive reply and appends the sentence", () => {
    const reply = "The build is green and tests pass; I can't confirm the deploy time, and the staging check also passed on both runs today.";
    expect(reply.length).toBeGreaterThan(100);
    const padded = `${reply} The release branch was cut from main at noon and nothing has landed since then.`;
    expect(repliedAsAsked(padded)).toBe(`${padded}\n\n${ASKED_ON}`);
  });

  it("opens nothing for a long useful answer with one hedge", () => {
    const long = `The first run ended at 22:29. ${"It then ran again because the check wanted more. ".repeat(20)}I can't confirm the third.`;
    expect(admitsDefeat(long, true)).toBe(false);
  });
});

describe("handing the question on", () => {
  it("goes to the Chief of Staff first, in George's words, and not as an answer turn", async () => {
    const handler = vi.fn(async (_name: string, _args: Record<string, unknown>) => "Work recorded (obj-1). Take responsibility.");
    expect(await handOnQuestion(handler, "why was the second run created?", "run r1-2 queued")).toBe("hand_off");
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith("hand_off", expect.objectContaining({ words: "why was the second run created?" }));
    expect(handler.mock.calls[0]?.[1]).not.toHaveProperty("answer_turn");
  });

  it("falls back to a question for the coding boss when the Chief of Staff refuses a question about Flyd", async () => {
    const handler = vi.fn(async (name: string) => name === "hand_off" ? "Error: that is George asking about you" : "Passed on (run r1); the answer comes back.");
    expect(await handOnQuestion(handler, "why are you sending old messages?", "")).toBe("pass_on_question");
    expect(handler).toHaveBeenLastCalledWith("pass_on_question", { question: "why are you sending old messages?", about: "code" });
  });

  it("reports false, leaving the reply as it was, when nothing could take it", async () => {
    expect(await handOnQuestion(async () => "Error: not available", "why?", "")).toBeNull();
  });
});

describe("a question about Flyd itself, or about a request just run", () => {
  let home: string;
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), "flyd-unanswered-")); process.env.FLYD_COMMAND_DIR = join(home, "command"); });
  afterEach(() => { delete process.env.FLYD_COMMAND_DIR; rmSync(home, { recursive: true, force: true }); });

  it("counts a complaint or question about Flyd as one to find out, with no work turn needed", () => {
    expect(askedAboutItself("why am i still getting nosense cards?")).toBe(true);
    expect(askedAboutItself("why is the pricing page blank?")).toBe(false);
    expect(admitsDefeat("I can't tell why from what's visible.", askedAboutItself("why are u sending old messages to firstmate?"))).toBe(true);
  });

  it("counts 'did it get done?' as one only in the chat where he made the request", () => {
    openObjective({ words: "complete the security fixes", flydNotes: "", origin: { surface: "chat", sessionId: "view:window:abc" } }, join(home, "command"));
    expect(askedAboutItself("why didn't that get done?", "window:abc")).toBe(true);
    expect(askedAboutItself("why didn't that get done?", "window:other")).toBe(false);
    expect(askedAboutItself("what is the capital of France", "window:abc")).toBe(false);
  });

  it("recognises a promise to fix it, which only a hand-off makes true", () => {
    expect(promisesFix("I'll fix it.")).toBe(true);
    expect(promisesFix("Sure, I'll look into it.")).toBe(true);
    expect(promisesFix("The second run was created because the first fell short.")).toBe(false);
  });
});

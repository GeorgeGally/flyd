import { describe, expect, it } from "vitest";
import { clipAtThought } from "../clip-text.js";

describe("clipAtThought", () => {
  it("leaves text that fits, and cuts a long one after its last whole sentence", () => {
    expect(clipAtThought("It is fixed.", 100)).toBe("It is fixed.");
    expect(clipAtThought("The page loads. The footer is centred. The header still jumps on scroll when the menu opens.", 45)).toBe("The page loads. The footer is centred.");
  });

  it("keeps a long first sentence whole rather than stopping it mid-quote", () => {
    const sentence = "The reply stopped mid-quote because the summary cut the sentence at two hundred and twenty characters instead of at the end of it.";
    const out = clipAtThought(sentence, 100);
    expect(out).toBe(sentence);
  });

  it("closes a run-on at a clause with a full stop, never an ellipsis or a hanging word", () => {
    const runOn = "the deals page now loads the newest twelve deals first, and pages the rest in as you scroll down the list of every single deal we have ever had and more";
    const out = clipAtThought(runOn, 80, 90);
    expect(out).not.toContain("…");
    expect(out.endsWith(".")).toBe(true);
    expect(out).not.toMatch(/\b(?:and|or|the|to|of|with)\.$/);
    expect(runOn.startsWith(out.slice(0, -1))).toBe(true);
  });
});

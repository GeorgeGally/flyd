import { describe, expect, it } from "vitest";
import { promisesFix } from "../unanswered.js";

describe("a promise to put something right", () => {
  it("is recognised, because only a hand-off or a started job makes it true", () => {
    expect(promisesFix("I'll fix it.")).toBe(true);
    expect(promisesFix("Sure, I'll look into it.")).toBe(true);
    expect(promisesFix("The second run was created because the first fell short.")).toBe(false);
  });
});

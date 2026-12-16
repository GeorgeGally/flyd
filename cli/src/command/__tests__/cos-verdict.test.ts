import { describe, expect, it } from "vitest";
import { fairVerdict, readVerdict, settleVerdict, type ReviewVerdict } from "../cos/verdict.js";

// The reviewer says what it saw; this pure function decides what happens. Invented results, shaped like real shortfalls.
const verdict = (extra: Partial<ReviewVerdict> = {}): ReviewVerdict => ({ addresses: true, defect: null, unproven: null, ...extra });

describe("settling a review", () => {
  it.each([
    "no screenshots", "on your watch", "with a real payment", "no source for the second table", "the install was not shown",
    "no test output attached", "on a slow connection", "with the live feed", "no link to the report", "no timeline with evidence",
  ])("delivers work whose only gap is proof (%s), with one caveat and no retry", (unproven) => {
    const settled = settleVerdict(verdict({ unproven }));
    expect(settled.state).toBe("delivered");
    expect(settled.caveat).toContain(unproven);
    expect(settled.defect).toBeUndefined();
  });

  it("sends work back only for a named defect, even beside missing proof", () => {
    expect(settleVerdict(verdict({ addresses: false, defect: "bars unchanged" }))).toEqual({ state: "retry", defect: "bars unchanged" });
    expect(settleVerdict(verdict({ defect: "the button does nothing", unproven: "no screenshots" }))).toEqual({ state: "retry", defect: "the button does nothing" });
  });

  it("closes work short, without a retry, when it misses the ask and no defect is named", () => {
    expect(settleVerdict(verdict({ addresses: false }))).toEqual({ state: "short" });
    expect(settleVerdict(verdict({ addresses: false, unproven: "no screenshots" })).state).toBe("short");
  });

  it("never calls merged and green verified", () => {
    const merged = { facts: "https://github.com/example/shop/pull/1: merged; all 8 checks passed" };
    expect(settleVerdict(verdict(), merged)).toEqual({ state: "delivered", caveat: "Done and merged; not checked in real use." });
    expect(settleVerdict(verdict({ unproven: "on your watch" }), merged)).toEqual({ state: "delivered", caveat: "Done and merged; not checked on your watch." });
    expect(settleVerdict(verdict(), { facts: "https://github.com/example/shop/pull/1: merged; 1 of 8 checks read not passed" }).caveat)
      .toBe("Done and merged, though not every check passed; not checked in real use.");
  });

  it("verifies checked work with nothing left open", () => {
    expect(settleVerdict(verdict())).toEqual({ state: "verified" });
  });
});

describe("reading the reviewer's reply", () => {
  it("takes the three fields, and treats empty or 'none' as nothing found", () => {
    expect(readVerdict('{"addresses":true,"defect":"none","unproven":""}')).toEqual({ addresses: true, defect: null, unproven: null, review: "" });
    expect(readVerdict('```json\n{"addresses":false,"defect":"bars unchanged","unproven":null,"review":"The bars are the same."}\n```'))
      .toEqual({ addresses: false, defect: "bars unchanged", unproven: null, review: "The bars are the same." });
  });

  it("refuses a reply without the answer, the old pass or fail shape included", () => {
    for (const raw of ["not json", "null", '{"met":false,"missing":"no source"}', '{"defect":"x"}']) expect(readVerdict(raw)).toBeNull();
  });
});

describe("what the reviewer may hold against the work", () => {
  it("turns proof called missing into an open point only when proof was supplied", () => {
    const missing = verdict({ addresses: false, defect: "no screenshots" });
    expect(settleVerdict(fairVerdict(missing, { proof: true, cut: false })).state).toBe("delivered");
    expect(fairVerdict(missing, { proof: false, cut: false })).toEqual(missing);
  });

  it("keeps a defect that is not about missing pictures even when a picture was supplied", () => {
    for (const defect of ["no evidence the checkout form validates", "can't confirm the prices were updated", "missing proof the email sends"]) {
      const real = verdict({ addresses: false, defect });
      expect(fairVerdict(real, { proof: true, cut: false })).toEqual(real);
    }
  });

  it("never blames the work for Flyd's own cut, and keeps a real defect", () => {
    expect(fairVerdict(verdict({ addresses: false, defect: "the report is cut off" }), { proof: false, cut: true }).defect).toBeNull();
    const real = verdict({ addresses: false, defect: "the button does nothing" });
    expect(fairVerdict(real, { proof: true, cut: true })).toEqual(real);
  });

  it("reads a point not met as the defect, and one not checked as unproven", () => {
    expect(readVerdict('{"addresses":false,"defect":null,"points":[{"point":"a","state":"not_met","why":"no prices"},{"point":"b","state":"not_checked","why":"on a phone"},{"point":"c","state":"met","why":"fine"}]}'))
      .toMatchObject({ defect: "no prices", unproven: "on a phone" });
  });
});

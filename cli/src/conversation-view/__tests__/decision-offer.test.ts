import { describe, expect, it } from "vitest";
import type { Objective, Waiting } from "../../command/cos/types.js";
import { projectDecisionOffer, resolveDecisionOfferChoice } from "../decision-offer.js";

function objective(overrides: Partial<Objective> = {}, waitOverrides: Partial<Waiting> = {}): Objective {
  const wait: Waiting = {
    kind: "accept", reportId: "report-1", briefRevision: 2,
    question: "Try again or drop the work?", at: "2026-12-12T00:00:00Z",
    ...waitOverrides,
  };
  return {
    id: "obj-test", revision: 5, status: "needs_george",
    briefRevision: 2, reportIds: ["report-1"], waitingOn: wait,
    ...overrides,
  } as Objective;
}

describe("source-owned decision offer", () => {
  it("projects the exact existing response vocabulary, not new permissions", () => {
    const obj = objective();
    const offer = projectDecisionOffer(obj)!;
    expect(offer.presentationId).toBe("cos:offer:obj-test:report-1");
    expect(offer.options.map((x) => x.label)).toEqual(["Take it as it is"]);
    expect(resolveDecisionOfferChoice(obj, offer.presentationId, offer.options[0]!.id, 5))
      .toBe("Take it as it is");
  });

  it("does not manufacture buttons for freeform agent questions", () => {
    const offer = projectDecisionOffer(objective({}, {
      kind: "question", options: ["Send contract now"], question: "Can I send the contract?",
    }))!;
    expect(offer.canRespond).toBe(false);
    expect(offer.options).toEqual([]);
  });

  it("never one-taps effectful requeue or worker nudge even with a static label", () => {
    const accepted = projectDecisionOffer(objective())!;
    expect(accepted.options.map(action => action.label)).toEqual(["Take it as it is"]);
    expect(accepted.options.some(action => action.label === "Try another way")).toBe(false);
    const stuck = projectDecisionOffer(objective({}, { kind: "stuck" }))!;
    expect(stuck.options.map(action => action.label)).toEqual(["Park it", "It's ongoing"]);
    expect(stuck.options.some(action => action.label === "Nudge")).toBe(false);
  });

  it("never one-taps generic retries or unconfirmed effect replay", () => {
    for (const kind of ["retry", "unconfirmed"] as const) {
      const offer = projectDecisionOffer(objective({}, { kind }))!;
      expect(offer.canRespond).toBe(false);
      expect(offer.options).toEqual([]);
    }
  });

  it("does not promote arbitrary model options to allowed controls", () => {
    const offer = projectDecisionOffer(objective({}, { options: ["Deploy now", "Delete"] }))!;
    expect(offer.canRespond).toBe(false);
  });

  it("does not show uncommitted, stale or snoozed waits", () => {
    expect(projectDecisionOffer(objective({ reportIds: [] }))).toBeNull();
    expect(projectDecisionOffer(objective({ briefRevision: 3 }))).toBeNull();
    expect(projectDecisionOffer(objective({ status: "working" }))).toBeNull();
    expect(projectDecisionOffer(objective({ snooze: { at: "", until: "", reportId: "report-1" } }))).toBeNull();
  });

  it("allows a committed pending report only while the authoritative wait survives", () => {
    expect(projectDecisionOffer(objective({
      reportIds: [], pendingReport: { id: "report-1", token: "claim", at: "2026-12-12T00:00:00Z", committedWait: true },
    }))).not.toBeNull();
    expect(projectDecisionOffer(objective({
      reportIds: [], pendingReport: { id: "report-1", token: "claim", at: "2026-12-12T00:00:00Z" },
    }))).toBeNull();
  });

  it("rejects stale revisions, forged choices and a withdrawn offer", () => {
    const obj = objective();
    const offer = projectDecisionOffer(obj)!;
    const action = offer.options[0]!.id;
    expect(resolveDecisionOfferChoice(obj, offer.presentationId, action, 4)).toBeNull();
    expect(resolveDecisionOfferChoice(obj, offer.presentationId, "fake", 5)).toBeNull();
    expect(resolveDecisionOfferChoice(obj, "cos:offer:obj-other:report-1", action, 5)).toBeNull();
    expect(resolveDecisionOfferChoice(objective({ status: "done" }), offer.presentationId, action, 5)).toBeNull();
    expect(resolveDecisionOfferChoice(objective({ briefRevision: 3 }), offer.presentationId, action, 5)).toBeNull();
  });

  it("fails closed across 64 stale-state and mismatched submission combinations", () => {
    const seed = objective();
    const good = projectDecisionOffer(seed)!;
    const choice = good.options[0]!.id;
    const invalidStates: Array<Partial<Objective>> = [
      { status: "working" }, { status: "done" }, { status: "cancelled" },
      { briefRevision: 3 }, { reportIds: [] },
      { snooze: { until: "2026-12-13T00:00:00Z", at: "2026-12-12T00:00:00Z" } },
      { waitingOn: undefined }, { waitingOn: { ...seed.waitingOn!, reportId: "report-2" } },
    ];
    const mismatches = [
      ["cos:offer:obj-other:report-1", choice, 5],
      [good.presentationId, "000000000000000000000000", 5],
      [good.presentationId, choice, 4],
      [good.presentationId, choice, 6],
      [good.presentationId, choice, -1],
      [good.presentationId, choice, Number.NaN],
      [good.presentationId, choice, 0.5],
      [good.presentationId, choice, Number.MAX_SAFE_INTEGER + 1],
    ] as const;
    for (const state of invalidStates) for (const [id, action, revision] of mismatches) {
      const changed = objective(state);
      expect(resolveDecisionOfferChoice(changed, id, action, revision)).toBeNull();
    }
  });

  it("binds opaque option identity to exact report, run and source version", () => {
    const first = projectDecisionOffer(objective({}, { runId: "run-a", sourceVersion: "v1" }))!;
    const second = projectDecisionOffer(objective({}, { runId: "run-b", sourceVersion: "v1" }))!;
    const third = projectDecisionOffer(objective({}, { runId: "run-a", sourceVersion: "v2" }))!;
    expect(first.options[0]!.id).not.toBe(second.options[0]!.id);
    expect(first.options[0]!.id).not.toBe(third.options[0]!.id);
  });
});

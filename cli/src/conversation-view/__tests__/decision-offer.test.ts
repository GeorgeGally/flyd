import { describe, expect, it } from "vitest";
import type { Objective, Waiting } from "../../command/cos/types.js";
import { projectDecisionOffer, resolveDecisionOfferChoice } from "../decision-offer.js";

function objective(overrides: Partial<Objective> = {}, waitOverrides: Partial<Waiting> = {}): Objective {
  const wait: Waiting = {
    kind: "retry", reportId: "report-1", briefRevision: 2,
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
    expect(offer.options.map((x) => x.label)).toEqual(["Try another way", "Drop it"]);
    expect(resolveDecisionOfferChoice(obj, offer.presentationId, offer.options[0]!.id, 5))
      .toBe("Try another way");
  });

  it("does not manufacture buttons for freeform agent questions", () => {
    const offer = projectDecisionOffer(objective({}, {
      kind: "question", options: ["Send contract now"], question: "Can I send the contract?",
    }))!;
    expect(offer.canRespond).toBe(false);
    expect(offer.options).toEqual([]);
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

  it("binds opaque option identity to exact report, run and source version", () => {
    const first = projectDecisionOffer(objective({}, { runId: "run-a", sourceVersion: "v1" }))!;
    const second = projectDecisionOffer(objective({}, { runId: "run-b", sourceVersion: "v1" }))!;
    const third = projectDecisionOffer(objective({}, { runId: "run-a", sourceVersion: "v2" }))!;
    expect(first.options[0]!.id).not.toBe(second.options[0]!.id);
    expect(first.options[0]!.id).not.toBe(third.options[0]!.id);
  });
});

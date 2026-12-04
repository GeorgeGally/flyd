import { describe, expect, it } from "vitest";
import { assessIndependentDesign, type IndependentDesignInput } from "../design-independent-acceptance.js";

const input: IndependentDesignInput = {
  brief: "Build the approved layout", doneWhen: ["Has desktop and phone screenshots"],
  avoid: ["Do not add blue glow"], originalEvidence: ["event:123"],
  screenshots: ["/sandbox/candidate-desktop.png", "/sandbox/candidate-phone.png"],
  creatorFamily: "claude",
};
describe("independent design acceptance", () => {
  it("does not silently start an additional paid API call", async () => {
    expect(await assessIndependentDesign(input)).toMatchObject({
      status: "unverified", actualUsd: null, reason: "no approved independent visual checker configured",
    });
  });
  it("does not mistake Opus reviewing Opus for independent visual acceptance", async () => {
    expect(await assessIndependentDesign(input, async () => ({
      modelFamily: "claude", viewedScreenshots: input.screenshots,
      check: { brief:true, doneWhen:true, avoidedRejectedDirections:true, visualEvidence:true, artifacts:true },
      actualUsd:null,
    }))).toMatchObject({ status: "unverified" });
  });
  it("requires the actual candidate screenshots and all five independently verified criteria", async () => {
    const reviewed = await assessIndependentDesign(input, async () => ({
      modelFamily: "gpt", viewedScreenshots: [input.screenshots[0]!],
      check: { brief:true, doneWhen:true, avoidedRejectedDirections:true, visualEvidence:true, artifacts:true },
      actualUsd: null,
    }));
    expect(reviewed).toMatchObject({ status:"unverified", reason:"reviewer did not inspect all current screenshots" });
    const rejected = await assessIndependentDesign(input, async () => ({
      modelFamily: "gpt", viewedScreenshots: input.screenshots,
      check: { brief:true, doneWhen:true, avoidedRejectedDirections:false, visualEvidence:true, artifacts:true },
      reason: "Still uses a rejected blue glow.", actualUsd: null,
    }));
    expect(rejected).toMatchObject({ status: "rejected" });
    const passed = await assessIndependentDesign(input, async () => ({
      modelFamily: "gpt", viewedScreenshots: input.screenshots,
      check: { brief:true, doneWhen:true, avoidedRejectedDirections:true, visualEvidence:true, artifacts:true },
      actualUsd: null,
    }));
    expect(passed).toMatchObject({ status: "accepted", reviewerFamily: "gpt", actualUsd:null });
  });
});

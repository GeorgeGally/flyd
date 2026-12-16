import { describe, expect, it } from "vitest";
import { buildRuntimeTaskRequest } from "../delegation-request.js";

describe("RuntimeTaskRequest", () => {
  it("captures intent without creating execution authority", () => {
    const request = buildRuntimeTaskRequest({
      intent: "Fix the scheduler freshness bug",
      projectRoot: "/work/bloom",
      observationRefs: ["obs-1", "obs-1", "obs-2"],
      contextSnapshot: { current_project: "bloom" },
    });

    expect(request.intendedOutcome).toBe("Fix the scheduler freshness bug");
    expect(request.taskIntent).toBe("ship");
    expect(request.projectRoot).toBe("/work/bloom");
    expect(request.observationRefs).toEqual(["obs-1", "obs-2"]);
    expect(request.confirmationRequired).toBe(true);

    // Authority belongs to TaskGrant, not to an intent/request payload.
    expect(request).not.toHaveProperty("grant");
    expect(request).not.toHaveProperty("writeAllowed");
    expect(request).not.toHaveProperty("networkAllowed");
    expect(request).not.toHaveProperty("completionContract");
  });

  it("uses read-oriented capabilities for scout requests", () => {
    const request = buildRuntimeTaskRequest({
      intent: "Investigate why pulls stopped",
      taskIntent: "scout",
    });

    expect(request.taskIntent).toBe("scout");
    expect(request.requestedCapabilities).toEqual(["analysis", "review"]);
    expect(request.requestedCapabilities).not.toContain("implementation");
  });

  it("rejects empty task outcomes", () => {
    expect(() => buildRuntimeTaskRequest({ intent: "   " })).toThrow(/intended outcome/i);
  });
});

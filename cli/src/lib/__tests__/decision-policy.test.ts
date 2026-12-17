import { afterEach, describe, expect, it, vi } from "vitest";
import { decisionPolicyBlock, decisionPolicyVersion, DECISION_POLICY_VERSION } from "../decision-policy.js";

afterEach(() => vi.unstubAllEnvs());

describe("proportional decision guidance", () => {
  it("stays one short block", () => {
    expect(decisionPolicyBlock().split(/\s+/).length).toBeLessThan(160);
    expect(decisionPolicyVersion()).toBe(DECISION_POLICY_VERSION);
  });

  it("can roll back on an existing process without cached policy state", () => {
    vi.stubEnv("FLYD_OPTIMISTIC_DECISIONS", "0");
    expect(decisionPolicyBlock()).toBe("");
    expect(decisionPolicyVersion()).toBeUndefined();
    vi.stubEnv("FLYD_OPTIMISTIC_DECISIONS", "1");
    expect(decisionPolicyVersion()).toBe(DECISION_POLICY_VERSION);
  });
});

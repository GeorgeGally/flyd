import { describe, expect, it } from "vitest";
import { intakePrompt } from "../cos/intake.js";
import type { Objective } from "../cos/types.js";

describe("Google Calendar CoS intake data boundary", () => {
  it("does not treat calendar-derived research as George's direct request or export private profile", () => {
    const item: Objective = {
      id: "obj-meeting-privacy", revision: 1, createdAt: "2026-12-06T10:00:00Z", updatedAt: "2026-12-06T10:00:00Z",
      origin: { surface: "agenda", sessionId: "conversation" },
      status: "intake", words: "Research public Acme Labs discussion",
      flydNotes: "Public-only research.", contextRefs: ["meeting-prep:abcd"], general: true,
      runs: [], reportIds: [],
    };
    const prompt = intakePrompt(item, {
      profile: "PRIVATE_USER_PROFILE_NOT_AUTHORIZED",
      work: "PRIVATE_PROJECT_PATH_NOT_AUTHORIZED",
      recent: ["PRIVATE_PREVIOUS_WORK_NOT_AUTHORIZED"],
      attempts: ["PRIVATE_PROJECT_REJECTION_NOT_AUTHORIZED"],
    });
    expect(prompt).toContain("Authorized pre-meeting public research");
    expect(prompt).toContain("Research public Acme Labs discussion");
    expect(prompt).not.toContain("George's exact words");
    for (const secret of ["PRIVATE_USER_PROFILE_NOT_AUTHORIZED", "PRIVATE_PROJECT_PATH_NOT_AUTHORIZED",
      "PRIVATE_PREVIOUS_WORK_NOT_AUTHORIZED", "PRIVATE_PROJECT_REJECTION_NOT_AUTHORIZED"]) {
      expect(prompt).not.toContain(secret);
    }
  });
});

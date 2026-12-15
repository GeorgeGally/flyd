import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SourceContractRegistry, GOOGLE_MEETING_PREP_CONTRACT, GOOGLE_MEETING_RESEARCH_CONTRACT } from "../../intelligence/sensors/source-contracts.js";
import { mutateObjective, readObjective } from "../../command/cos/objectives.js";
import {
  meetingKey, publicMeetingTarget, readMeetingPrep, readMeetingPrepChat,
  runGoogleMeetingPrep, meetingPrepConsent, retryGoogleMeetingPrep, purgeMeetingPrep, looksLikeProfessionalMeeting,
} from "../meeting-prep.js";
import type { GoogleCalendarOccurrence } from "../../connectors/google-calendar.js";

const cosReports = vi.hoisted(() => ({ rows: [] as Array<{ id: string; outcome: string }> }));
vi.mock("../../conversation-view/cos-jobs.js", () => ({ readCosReports: () => cosReports.rows }));

const now = new Date("2026-12-06T07:00:00Z");
const occurrence: GoogleCalendarOccurrence = {
  accountId: "personal", calendarId: "primary", id: "event-1",
  title: "Call with Acme Labs",
  startsAt: "2026-12-07T07:00:00Z", endsAt: "2026-12-07T08:00:00Z",
  occurrence: "2026-12-07T07:00:00Z", revision: "first",
};
let dir: string;
let registry: SourceContractRegistry;

beforeEach(() => {
  vi.stubEnv("FLYD_MEETING_INTELLIGENCE", "1");
  dir = mkdtempSync(join(tmpdir(), "flyd-meeting-prep-"));
  registry = new SourceContractRegistry({ path: join(dir, "consents.json") });
  meetingPrepConsent(registry);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

function consentResearch() {
  registry.setStatus(GOOGLE_MEETING_PREP_CONTRACT.sourceId, "enabled");
  registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
}

describe("Google Calendar → CoS → Flyd chat preparation", () => {
  it("does not read calendar events without explicit local consent, but shows a truthful setup card", async () => {
    const list = vi.fn(async () => [occurrence]);
    const result = await runGoogleMeetingPrep({ now, dir, registry, list });
    expect(result.blocked).toBe(1);
    expect(list).not.toHaveBeenCalled();
    const shown = readMeetingPrepChat("conversation", dir, now, registry);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.text).toContain("not authorized");
  });

  it("does not pretend missing public research permission is a successful attempt", async () => {
    registry.setStatus(GOOGLE_MEETING_PREP_CONTRACT.sourceId, "enabled");
    const run = await runGoogleMeetingPrep({ now, dir, registry, list: async () => [occurrence] });
    expect(run.started).toBe(0);
    expect(readMeetingPrep(meetingKey(occurrence), dir)?.status).toBe("needs_permission");
    expect(readMeetingPrepChat("conversation", dir, now, registry)[0]?.text).toContain("permission");
  });

  it("creates exactly one source-owned CoS objective and one persistent chat item on replay/restart", async () => {
    consentResearch();
    const deps = { now, dir, registry, list: async () => [occurrence] };
    expect((await runGoogleMeetingPrep(deps)).started).toBe(1);
    expect((await runGoogleMeetingPrep(deps)).started).toBe(0);
    const row = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(row.status).toBe("preparing");
    expect(row.objectiveId).toMatch(/^obj-meeting-/);
    expect(readObjective(row.objectiveId!, dir)?.words).toContain("Acme Labs");
    const chat = readMeetingPrepChat("conversation", dir, now, registry);
    expect(chat).toHaveLength(1);
    expect(chat[0]?.id).toBe("meeting-prep:" + meetingKey(occurrence));
    expect(chat[0]?.text).toContain("Preparing");
    expect(readMeetingPrepChat("window:random", dir, now, registry)).toEqual([]);
    expect(readMeetingPrepChat("window:12345678", dir, now, registry)).toHaveLength(1);
    // The globally authorized meeting card stays in general Flyd chat even if
    // the current conversation is focused on a project.
    expect(readMeetingPrepChat("window:12345678", dir, now, registry, "another project")).toHaveLength(1);
  });

  it.each([["delivered", "ready"], ["verified", "ready"], ["unverified", "partial"]] as const)(
    "reads a %s CoS result as %s", async (state, expected) => {
      consentResearch();
      const deps = { now, dir, registry, list: async () => [occurrence] };
      await runGoogleMeetingPrep(deps);
      const row = readMeetingPrep(meetingKey(occurrence), dir)!;
      cosReports.rows = [{ id: "report-1", outcome: "Acme Labs makes invented widgets." }];
      mutateObjective(row.objectiveId!, current => current && ({
        ...current, status: "done", reportIds: ["report-1"],
        finalOutcome: { state, reportId: "report-1", briefRevision: 0, at: now.toISOString(), evidenceRefs: [] },
      }), dir);
      await runGoogleMeetingPrep(deps);
      cosReports.rows = [];
      expect(readMeetingPrep(meetingKey(occurrence), dir)?.status).toBe(expected);
    });

  it("shows CoS failure instead of silently dropping the attempt", async () => {
    consentResearch();
    const deps = { now, dir, registry, list: async () => [occurrence] };
    await runGoogleMeetingPrep(deps);
    const row = readMeetingPrep(meetingKey(occurrence), dir)!;
    mutateObjective(row.objectiveId!, current => current && ({
      ...current, status: "cancelled", intakeFailed: { at: now.toISOString(), reason: "Research provider unavailable", attempts: 2 },
    }), dir);
    expect((await runGoogleMeetingPrep(deps)).updated).toBe(1);
    expect(readMeetingPrepChat("conversation", dir, now, registry)[0]?.text).toContain("Research provider unavailable");
    expect(readMeetingPrep(meetingKey(occurrence), dir)?.status).toBe("failed");
  });

  it("never reuses an erased CoS objective after research consent is re-granted", async () => {
    consentResearch();
    const deps = { now, dir, registry, list: async () => [occurrence] };
    await runGoogleMeetingPrep(deps);
    const previous = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(previous.objectiveId).toBeTruthy();
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "disabled");
    await runGoogleMeetingPrep(deps);
    expect(readMeetingPrep(meetingKey(occurrence), dir)?.status).toBe("needs_permission");
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const resumed = await runGoogleMeetingPrep(deps);
    expect(resumed.started).toBe(1);
    const next = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(next.objectiveId).not.toBe(previous.objectiveId);
    expect(next.attempt).toBe(1);
    expect(readObjective(next.objectiveId!, dir)?.status).toBe("intake");
  });

  it("keeps a failed calendar-read diagnostic, with no invented meeting", async () => {
    registry.setStatus(GOOGLE_MEETING_PREP_CONTRACT.sourceId, "enabled");
    const response = await runGoogleMeetingPrep({ now, dir, registry, list: async () => { throw new Error("API 429"); } });
    expect(response.blocked).toBe(1);
    const chat = readMeetingPrepChat("conversation", dir, now, registry);
    expect(chat).toHaveLength(1);
    expect(chat[0]?.text).toContain("API 429");
    expect(chat[0]?.text).not.toContain("Acme");
  });

  it("retracts a cancelled meeting and never crosses project/other sessions", async () => {
    consentResearch();
    const list = async () => [occurrence];
    await runGoogleMeetingPrep({ now, dir, registry, list });
    await runGoogleMeetingPrep({ now, dir, registry, list: async () => [] });
    expect(readMeetingPrep(meetingKey(occurrence), dir)?.status).toBe("cancelled");
    expect(readMeetingPrepChat("conversation", dir, now, registry)).toEqual([]);
  });

  it("turns unfinished preparation into a visible missed-meeting failure after an offline gap", async () => {
    consentResearch();
    await runGoogleMeetingPrep({ now, dir, registry, list: async () => [occurrence] });
    const late = new Date("2026-12-07T07:01:00Z");
    await runGoogleMeetingPrep({ now: late, dir, registry, list: async () => [] });
    expect(readMeetingPrep(meetingKey(occurrence), dir)?.status).toBe("failed");
    expect(readMeetingPrepChat("window:12345678", dir, late, registry)[0]?.text).toContain("before the meeting began");
  });

  it("requires an explicit retry and rechecks the real event before starting a new CoS attempt", async () => {
    consentResearch();
    const list = async () => [occurrence];
    await runGoogleMeetingPrep({ now, dir, registry, list });
    const row = readMeetingPrep(meetingKey(occurrence), dir)!;
    mutateObjective(row.objectiveId!, current => current && ({
      ...current, status: "cancelled", intakeFailed: { at: now.toISOString(), reason: "Research unavailable", attempts: 2 },
    }), dir);
    await runGoogleMeetingPrep({ now, dir, registry, list });
    const started = await retryGoogleMeetingPrep(meetingKey(occurrence), { now, dir, registry, list });
    expect(started).toContain("new CoS research attempt");
    expect(readMeetingPrep(meetingKey(occurrence), dir)?.attempt).toBe(1);
    expect(readMeetingPrep(meetingKey(occurrence), dir)?.objectiveId).not.toBe(row.objectiveId);
    const second = await retryGoogleMeetingPrep(meetingKey(occurrence), { now, dir, registry, list });
    expect(second).toContain("already preparing");
    expect(readMeetingPrepChat("conversation", dir, now, registry)).toHaveLength(1);
  });

  it("purges calendar-derived meeting records on revoked source permission", async () => {
    consentResearch();
    await runGoogleMeetingPrep({ now, dir, registry, list: async () => [occurrence] });
    expect(readMeetingPrep(meetingKey(occurrence), dir)).not.toBeNull();
    registry.setStatus(GOOGLE_MEETING_PREP_CONTRACT.sourceId, "revoked");
    await runGoogleMeetingPrep({ now, dir, registry, list: async () => [occurrence] });
    expect(readMeetingPrep(meetingKey(occurrence), dir)).toBeNull();
    expect(readMeetingPrepChat("conversation", dir, now, registry)[0]?.text).toContain("not authorized");
  });

  it("expires calendar attempt state after the retention window", async () => {
    consentResearch();
    await runGoogleMeetingPrep({ now, dir, registry, list: async () => [occurrence] });
    expect(purgeMeetingPrep(dir, new Date("2026-12-23T00:00:00Z"))).toBe(1);
    expect(readMeetingPrep(meetingKey(occurrence), dir)).toBeNull();
  });

  it("shows a visible failed attempt for ambiguous business meetings without external research", async () => {
    consentResearch();
    const ambiguous = { ...occurrence, id: "event-ambiguous", title: "Call with John" };
    const result = await runGoogleMeetingPrep({
      now, dir, registry, list: async () => [ambiguous],
    });
    expect(result.started).toBe(0);
    expect(result.updated).toBe(1);
    const card = readMeetingPrepChat("conversation", dir, now, registry);
    expect(card).toHaveLength(1);
    expect(card[0]?.text).toContain("could not identify");
    expect(readMeetingPrep(meetingKey(ambiguous), dir)?.objectiveId).toBeUndefined();
    expect(looksLikeProfessionalMeeting("Doctor appointment")).toBe(false);
    expect(looksLikeProfessionalMeeting("Weekly team sync")).toBe(false);
    expect(publicMeetingTarget("Client call with Toyota")).toBe("Toyota");
  });


  it("reserves one Google research attempt across concurrent calendar scans, without duplicate CoS objectives", async () => {
    consentResearch();
    const list = async () => [occurrence];
    const deps = { now, dir, registry, list };
    const results = await Promise.all([runGoogleMeetingPrep(deps), runGoogleMeetingPrep(deps)]);
    expect(results.reduce((n, item) => n + item.started, 0)).toBe(1);
    const row = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(row.attempt).toBe(0);
    expect(row.objectiveId).toMatch(/^obj-meeting-/);
    expect(readObjective(row.objectiveId!, dir)).not.toBeNull();
  });

  it("reserves one *new* attempt for simultaneous explicit retries", async () => {
    consentResearch();
    const deps = { now, dir, registry, list: async () => [occurrence] };
    await runGoogleMeetingPrep(deps);
    const old = readMeetingPrep(meetingKey(occurrence), dir)!;
    mutateObjective(old.objectiveId!, current => current && ({
      ...current, status: "cancelled", intakeFailed: { at: now.toISOString(), reason: "No sources", attempts: 1 },
    }), dir);
    await runGoogleMeetingPrep(deps);
    const replies = await Promise.all([
      retryGoogleMeetingPrep(meetingKey(occurrence), deps),
      retryGoogleMeetingPrep(meetingKey(occurrence), deps),
    ]);
    expect(replies.filter(reply => reply.includes("new CoS research attempt"))).toHaveLength(1);
    expect(replies.filter(reply => reply.includes("already preparing"))).toHaveLength(1);
    const updated = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(updated.attempt).toBe(1);
    expect(updated.objectiveId).not.toBe(old.objectiveId);
  });

  it("never replays an older ready/preparing card in the interval after a grant is revoked then re-granted", async () => {
    consentResearch();
    const deps = { now, dir, registry, list: async () => [occurrence] };
    await runGoogleMeetingPrep(deps);
    expect(readMeetingPrepChat("conversation", dir, now, registry)).toHaveLength(1);
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "disabled");
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    // Calendar sweep has not run yet. The old permission generation is not
    // a reason to resurrect even a previously visible source-derived card.
    expect(readMeetingPrepChat("conversation", dir, now, registry)).toEqual([]);
    await runGoogleMeetingPrep(deps);
    expect(readMeetingPrepChat("conversation", dir, now, registry)).toHaveLength(1);
  });

  it("does not reuse an old CoS Objective ID after full source erasure resets the numeric attempt counter", async () => {
    consentResearch();
    const { purgeMeetingPrep, meetingAttemptIsCurrent } = await import("../meeting-prep.js");
    const deps = { now, dir, registry, list: async () => [occurrence] };
    await runGoogleMeetingPrep(deps);
    const first = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(first.attempt).toBe(0);
    expect(first.attemptId).toMatch(/^[a-f0-9-]{36}$/);
    expect(first.objectiveId).toMatch(/^obj-meeting-/);
    expect(purgeMeetingPrep(dir, now, true)).toBe(1);
    expect(readMeetingPrep(meetingKey(occurrence), dir)).toBeNull();
    await runGoogleMeetingPrep(deps);
    const next = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(next.attempt).toBe(0); // Counter deliberately reused.
    expect(next.consentEpoch).toBe(first.consentEpoch); // Grant unchanged.
    expect(next.attemptId).not.toBe(first.attemptId);
    expect(next.objectiveId).not.toBe(first.objectiveId);
    expect(meetingAttemptIsCurrent(first, dir, registry)).toBe(false);
    expect(meetingAttemptIsCurrent(next, dir, registry)).toBe(true);
    expect(readObjective(next.objectiveId!, dir)).not.toBeNull();
  });

  it("fences a stale attempt after consent is re-granted even when the meeting revision is unchanged", async () => {
    consentResearch();
    const deps = { now, dir, registry, list: async () => [occurrence] };
    await runGoogleMeetingPrep(deps);
    const old = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(old.consentEpoch).toMatch(/^[a-f0-9]{64}$/);
    const { meetingAttemptIsCurrent } = await import("../meeting-prep.js");
    expect(meetingAttemptIsCurrent(old, dir, registry)).toBe(true);
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "disabled");
    expect(meetingAttemptIsCurrent(old, dir, registry)).toBe(false);
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    expect(meetingAttemptIsCurrent(old, dir, registry)).toBe(false);
    await runGoogleMeetingPrep(deps);
    const updated = readMeetingPrep(meetingKey(occurrence), dir)!;
    expect(updated.consentEpoch).not.toBe(old.consentEpoch);
    expect(updated.objectiveId).not.toBe(old.objectiveId);
    expect(meetingAttemptIsCurrent(old, dir, registry)).toBe(false);
    expect(meetingAttemptIsCurrent(updated, dir, registry)).toBe(true);
  });

  it("refuses ambiguous/private events and doesn't public-search a single first name", () => {
    expect(publicMeetingTarget("Call with Acme Labs")).toBe("Acme Labs");
    expect(publicMeetingTarget("Call with John")).toBeNull();
    expect(publicMeetingTarget("Doctor appointment with John Smith")).toBeNull();
    expect(publicMeetingTarget("School pickup")).toBeNull();
  });
});

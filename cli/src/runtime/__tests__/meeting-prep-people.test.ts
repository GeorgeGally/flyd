import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SourceContractRegistry, GOOGLE_MEETING_PREP_CONTRACT, GOOGLE_MEETING_RESEARCH_CONTRACT } from "../../intelligence/sensors/source-contracts.js";
import { listObjectives } from "../../command/cos/objectives.js";
import { meetingKey, meetingPrepConsent, readMeetingPrep, saveMeetingPrep, readMeetingPrepChat, runGoogleMeetingPrep } from "../meeting-prep.js";
import type { GoogleCalendarOccurrence } from "../../connectors/google-calendar.js";
import type { MemoryEntry } from "../../council/memory-store.js";
import { derivePeople, type PeopleView } from "../../people/people.js";

// Invented people only.
const now = new Date("2026-12-06T07:00:00Z");
const event = (id: string, title: string, revision = "first"): GoogleCalendarOccurrence => ({
  accountId: "personal", calendarId: "primary", id, title,
  startsAt: "2026-12-07T07:00:00Z", endsAt: "2026-12-07T08:00:00Z", occurrence: "2026-12-07T07:00:00Z", revision,
});
const note = (id: string, section: string, text: string, date = "2026-12-01", tier: MemoryEntry["tier"] = "aging"): MemoryEntry => ({ id, section, text, date, tier });
const memory: MemoryEntry[] = [
  note("p1", "People", "Nadia Rahim runs the gallery on Jalan Raya."),
  note("p2", "People", "Chris Jones has two children."),
  note("p3", "People", "Chris Smith is planning a trip."),
  note("p4", "People", "Ossian Berg is the printer in Sanur.", "2026-08-01"),
  note("c1", "Commitments", "Send Nadia Rahim the January hanging plan by 2026-12-09.", "2026-12-05", "perishable"),
];
const viewOf = (entries: MemoryEntry[]): PeopleView => derivePeople({ now, memory: entries, sources: {}, profile: null, projects: [], objectives: [], registry: [] });
let dir: string;
let registry: SourceContractRegistry;
beforeEach(() => {
  vi.stubEnv("FLYD_MEETING_INTELLIGENCE", "1");
  dir = mkdtempSync(join(tmpdir(), "flyd-meeting-people-"));
  registry = new SourceContractRegistry({ path: join(dir, "consents.json") });
  meetingPrepConsent(registry);
  registry.setStatus(GOOGLE_MEETING_PREP_CONTRACT.sourceId, "enabled");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
const run = (events: GoogleCalendarOccurrence[], entries = memory) => runGoogleMeetingPrep({ now, dir, registry, list: async () => events, people: () => viewOf(entries) });
const shown = (entries = memory) => readMeetingPrepChat("conversation", dir, now, registry, undefined, () => viewOf(entries));

describe("a Google meeting with someone George already knows", () => {
  it("is prepared from his own notes, with no research permission, Objective or outside request", async () => {
    const coffee = event("e1", "Coffee with Nadia");
    expect(await run([coffee])).toMatchObject({ detected: 1, started: 0, blocked: 0 });
    expect(readMeetingPrep(meetingKey(coffee), dir)).toMatchObject({ status: "known", title: "Coffee with Nadia" });
    expect(listObjectives(dir)).toEqual([]);
    const card = shown();
    expect(card).toHaveLength(1);
    expect(card[0]!.text).toContain("**Before Coffee with Nadia**");
    expect(card[0]!.text).toContain("From your own notes on Nadia Rahim (matched on first name):");
    expect(card[0]!.text).toContain("Nadia Rahim runs the gallery on Jalan Raya (noted 2026-12-01, unverified)");
    expect(card[0]!.text).toContain("On record: Send Nadia Rahim the January hanging plan by 2026-12-09 (noted 2026-12-05)");
  });

  it("keeps nothing about the person in the meeting record: only the title, time and revision", async () => {
    await run([event("e1", "Coffee with Nadia")]);
    const stored = readdirSync(join(dir, "meeting-prep")).map((name) => readFileSync(join(dir, "meeting-prep", name), "utf8")).join("\n");
    expect(stored).toContain("Coffee with Nadia");
    expect(stored).not.toMatch(/gallery|hanging plan|Rahim/);
  });

  it("no longer answers a first-name business call with a could-not-identify failure", async () => {
    const call = event("e2", "Call with Nadia");
    await run([call]);
    expect(readMeetingPrep(meetingKey(call), dir)?.status).toBe("known");
    expect(shown()[0]!.text).not.toMatch(/failed|could not identify/i);
  });

  it("still fails honestly for a shared first name, and shows neither person's notes", async () => {
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const call = event("e3", "Call with Chris");
    await run([call]);
    expect(readMeetingPrep(meetingKey(call), dir)?.status).toBe("failed");
    const text = shown().map((item) => item.text).join("\n");
    expect(text).toContain("could not identify");
    expect(text).not.toMatch(/two children|planning a trip/);
  });

  it("ignores a personal event that names nobody he knows, and a medical one whoever it names", async () => {
    expect(await run([event("e4", "Lunch with Bartholomew"), event("e5", "Dentist with Nadia")])).toMatchObject({ detected: 0 });
    expect(shown()).toEqual([]);
  });

  it("with nothing recent to say, handles the meeting exactly as before: ignored if personal, a visible failure if business", async () => {
    expect(await run([event("e6", "Coffee with Ossian Berg")])).toMatchObject({ detected: 0 });
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const call = event("e8", "Call with Ossian");
    await run([call]);
    expect(readMeetingPrep(meetingKey(call), dir)?.status).toBe("failed");
    expect(shown().map((item) => item.text).join("\n")).toContain("could not identify");
  });

  it("switches off with FLYD_PEOPLE=0 and leaves the old failure visible", async () => {
    vi.stubEnv("FLYD_PEOPLE", "0");
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const call = event("e2", "Call with Nadia");
    await run([call]);
    expect(readMeetingPrep(meetingKey(call), dir)?.status).toBe("failed");
    expect(shown().map((item) => item.text).join("\n")).toMatch(/could not identify/);
  });

  it("does not show a different person's notes for a first name with another surname, or a hyphenated one", async () => {
    await run([event("e9", "Coffee with Nadia Evans"), event("e10", "Lunch with Nadia-Rose")]);
    expect(shown()).toEqual([]);
    expect(listObjectives(dir)).toEqual([]);
  });

  it("drops a note from the next draw once it is corrected or gone, without any cleanup run", async () => {
    await run([event("e1", "Coffee with Nadia")]);
    expect(shown()[0]!.text).toContain("gallery");
    const corrected = memory.map((entry) => entry.id === "p1" ? { ...entry, text: "Nadia Rahim runs the bookshop in Ubud." } : entry);
    expect(shown(corrected)[0]!.text).not.toContain("gallery");
    expect(shown(corrected)[0]!.text).toContain("bookshop");
    expect(shown(memory.filter((entry) => !/Nadia/.test(entry.text)))).toEqual([]);
  });

  it("disappears when Calendar permission is withdrawn", async () => {
    await run([event("e1", "Coffee with Nadia")]);
    registry.setStatus(GOOGLE_MEETING_PREP_CONTRACT.sourceId, "disabled");
    expect(shown().some((item) => /Nadia/.test(item.text))).toBe(false);
  });

  it("stays visible when research permission is on, and is cancelled when the meeting is removed", async () => {
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const coffee = event("e1", "Coffee with Nadia");
    await run([coffee]);
    expect(shown()).toHaveLength(1);
    expect(listObjectives(dir)).toEqual([]);
    await run([]);
    expect(readMeetingPrep(meetingKey(coffee), dir)?.status).toBe("cancelled");
    expect(shown()).toEqual([]);
  });

  it("never sends someone he knows for outside research, even when the title looks like a business meeting", async () => {
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const meeting = event("e7", "Meeting with Nadia Rahim");
    expect(await run([meeting])).toMatchObject({ started: 0 });
    expect(listObjectives(dir)).toEqual([]);
    expect(readMeetingPrep(meetingKey(meeting), dir)).toMatchObject({ status: "known" });
    const text = shown()[0]!.text;
    expect(text).toContain("From your own notes on Nadia Rahim:");
    expect(text).not.toMatch(/Preparing|research/i);
  });

  it("shows the note while Calendar permission is on, so its absence afterwards means something", async () => {
    await run([event("e1", "Coffee with Nadia")]);
    expect(shown().some((item) => /Nadia/.test(item.text))).toBe(true);
  });
});

describe("what the review found", () => {
  it("leaves an already researched briefing in place when notes about the person appear", async () => {
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const call = event("e9", "Meeting with Nadia Rahim");
    await run([call], []);
    const before = readMeetingPrep(meetingKey(call), dir)!;
    expect(before.status).toBe("preparing");
    await run([call]);
    expect(readMeetingPrep(meetingKey(call), dir)).toMatchObject({ status: "preparing", objectiveId: before.objectiveId });
  });

  it("shows his own notes once research for that meeting has failed", async () => {
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const call = event("e11", "Meeting with Nadia Rahim");
    await run([call], []);
    const key = meetingKey(call);
    saveMeetingPrep(key, (record) => ({ ...record!, status: "failed" }), dir);
    await run([call]);
    expect(readMeetingPrep(key, dir)).toMatchObject({ status: "known" });
  });

  it("sends no name out when who he knows cannot be read", async () => {
    registry.setStatus(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId, "enabled");
    const call = event("e10", "Meeting with Nadia Rahim");
    await runGoogleMeetingPrep({ now, dir, registry, list: async () => [call], people: () => { throw new Error("unreadable"); } });
    expect(readMeetingPrep(meetingKey(call), dir)).toMatchObject({ status: "failed" });
    expect(listObjectives(dir)).toEqual([]);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveAccount } from "../accounts.js";
import { clearGoogleTokens, GOOGLE_CALENDAR_EVENTS_SCOPE, GOOGLE_SCOPES, type Http } from "../google.js";
import { readUpcomingGoogleCalendar, parseGoogleCalendarEvent } from "../google-calendar.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-google-calendar-"));
  vi.stubEnv("FLYD_CONNECTOR_DIR", dir);
  clearGoogleTokens();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
  clearGoogleTokens();
});
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
const now = new Date("2026-12-06T07:00:00Z");
const base = { id: "abc", summary: "Call with Acme Labs", status: "confirmed", start: { dateTime: "2026-12-07T10:00:00+08:00" }, end: { dateTime: "2026-12-07T11:00:00+08:00" } };

describe("read-only Google Calendar connection", () => {
  it("requires explicitly granted Calendar scope even when Gmail and Drive are connected", async () => {
    saveAccount({ id: "personal", email: "user@example.com", provider: "google" },
      { clientId: "client", refreshToken: "secret", scopes: GOOGLE_SCOPES });
    const http = vi.fn(async () => json({})) as unknown as Http;
    await expect(readUpcomingGoogleCalendar({ accountId: "personal", now, http })).rejects.toThrow("Calendar");
    expect(http).not.toHaveBeenCalled();
  });

  it("pages through recurring instances, keeps source/occurrence identity and skips private/all-day events", async () => {
    saveAccount({ id: "personal", email: "user@example.com", provider: "google" },
      { clientId: "client", refreshToken: "secret", scopes: [...GOOGLE_SCOPES, GOOGLE_CALENDAR_EVENTS_SCOPE] });
    let count = 0;
    const http = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes("/token")) return json({ access_token: "access", expires_in: 3600 });
      expect(u).toContain("calendar/v3/calendars/primary/events");
      const query = new URL(u).searchParams;
      expect(query.get("singleEvents")).toBe("true");
      expect(query.get("timeMin")).toBe(now.toISOString());
      count++;
      return count === 1
        ? json({ items: [base, { ...base, id: "private", visibility: "private" }], nextPageToken: "page2" })
        : json({ items: [
            { ...base, id: "recurring", originalStartTime: { dateTime: "2026-12-07T10:00:00+08:00" }, updated: "2026-12-06T08:00:00Z" },
            { ...base, id: "all-day", start: { date: "2026-12-07" } },
          ] });
    }) as unknown as Http;
    const events = await readUpcomingGoogleCalendar({ accountId: "personal", now, withinHours: 48, http });
    expect(count).toBe(2);
    expect(events).toHaveLength(2);
    expect(events.map(e => e.id)).toEqual(["abc", "recurring"]);
    expect(events[1]?.occurrence).toBe("2026-12-07T10:00:00+08:00");
    expect(events[1]?.revision).toContain("2026-12-06T08:00:00Z");
  });

  it("keeps one nonrecurring event identity across reschedules, while recurring instances keep originalStartTime", () => {
    const first = parseGoogleCalendarEvent(base, "personal")!;
    const moved = parseGoogleCalendarEvent({
      ...base, start: { dateTime: "2026-12-07T14:00:00+08:00" },
      end: { dateTime: "2026-12-07T15:00:00+08:00" },
    }, "personal")!;
    expect(first.occurrence).toBe("abc");
    expect(moved.occurrence).toBe(first.occurrence);
    expect(moved.revision).not.toBe(first.revision);
    const recurring = parseGoogleCalendarEvent({
      ...base, id: "recurring-1",
      originalStartTime: { dateTime: "2026-12-07T10:00:00+08:00" },
    }, "personal")!;
    const movedRecurring = parseGoogleCalendarEvent({
      ...base, id: "recurring-1",
      start: { dateTime: "2026-12-07T14:00:00+08:00" },
      end: { dateTime: "2026-12-07T15:00:00+08:00" },
      originalStartTime: { dateTime: "2026-12-07T10:00:00+08:00" },
    }, "personal")!;
    expect(movedRecurring.occurrence).toBe(recurring.occurrence);
    expect(movedRecurring.revision).not.toBe(recurring.revision);
  });

  it("doesn't prepare events whose identity or start time isn't reliable", () => {
    expect(parseGoogleCalendarEvent({ ...base, summary: "" }, "personal")).toBeNull();
    expect(parseGoogleCalendarEvent({ ...base, status: "cancelled" }, "personal")).toBeNull();
    expect(parseGoogleCalendarEvent({ ...base, visibility: "private" }, "personal")).toBeNull();
    expect(parseGoogleCalendarEvent({ ...base, start: { date: "2026-12-07" } }, "personal")).toBeNull();
  });
});

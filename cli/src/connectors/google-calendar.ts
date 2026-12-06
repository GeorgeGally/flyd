import { accounts, secret, type GoogleSecret } from "./accounts.js";
import { GOOGLE_CALENDAR_EVENTS_SCOPE, googleRequest, type Http } from "./google.js";

/** Read-only upcoming Google Calendar occurrence, not a personal-memory fact. */
export interface GoogleCalendarOccurrence {
  accountId: string;
  calendarId: string;
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  /** Stable for a recurring occurrence across changes to its start time. */
  occurrence: string;
  revision: string;
}

type GoogleEvent = {
  id?: string;
  summary?: string;
  status?: string;
  visibility?: string;
  eventType?: string;
  updated?: string;
  sequence?: number;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  originalStartTime?: { dateTime?: string; date?: string };
};
type GooglePage = { items?: GoogleEvent[]; nextPageToken?: string };

export function calendarEnabledAccountIds(): string[] {
  return accounts().filter((account) => account.provider === "google" &&
    secret<GoogleSecret>(account.id).scopes.includes(GOOGLE_CALENDAR_EVENTS_SCOPE)).map((account) => account.id);
}

export function parseGoogleCalendarEvent(event: GoogleEvent, accountId: string, calendarId = "primary"): GoogleCalendarOccurrence | null {
  if (!event.id || !event.summary || event.status === "cancelled" ||
    event.visibility === "private" || event.eventType === "outOfOffice" ||
    event.eventType === "focusTime" || event.eventType === "workingLocation" ||
    !event.start?.dateTime || !event.end?.dateTime) return null;
  const start = Date.parse(event.start.dateTime);
  const end = Date.parse(event.end.dateTime);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  // A non-recurring event keeps its Google event ID when moved; keying the
  // occurrence to its mutable start would create an unrelated second card.
  // Recurring instances instead retain originalStartTime across reschedules.
  const occurrence = event.originalStartTime?.dateTime ?? event.originalStartTime?.date ?? event.id;
  return {
    accountId, calendarId, id: event.id, title: event.summary.trim().slice(0, 180),
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    occurrence,
    revision: [event.updated ?? "", event.sequence ?? 0, event.start.dateTime].join(":"),
  };
}

export async function readUpcomingGoogleCalendar(options: {
  now?: Date;
  withinHours?: number;
  accountId?: string;
  http?: Http;
} = {}): Promise<GoogleCalendarOccurrence[]> {
  const now = options.now ?? new Date();
  const hours = Math.min(168, Math.max(1, options.withinHours ?? 48));
  const start = now.toISOString(), end = new Date(now.getTime() + hours * 3600_000).toISOString();
  const ids = options.accountId ? [options.accountId] : calendarEnabledAccountIds();
  const result: GoogleCalendarOccurrence[] = [];
  for (const id of ids) {
    const granted = secret<GoogleSecret>(id).scopes;
    if (!granted.includes(GOOGLE_CALENDAR_EVENTS_SCOPE)) throw new Error("Google Calendar read permission missing; reconnect account for Calendar");
    let pageToken: string | undefined;
    for (let page = 0; page < 5; page++) {
      const params = new URLSearchParams({
        timeMin: start, timeMax: end, singleEvents: "true", showDeleted: "false",
        orderBy: "startTime", maxResults: "100",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const response = await googleRequest(id, "calendar", "calendars/primary/events?" + params.toString(), {}, options.http);
      const data = await response.json() as GooglePage;
      if (!Array.isArray(data.items)) throw new Error("Google Calendar returned invalid event data");
      for (const event of data.items) {
        const parsed = parseGoogleCalendarEvent(event, id);
        if (parsed && Date.parse(parsed.startsAt) >= now.getTime()) result.push(parsed);
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
      if (page === 4) throw new Error("Google Calendar event result exceeded the safe pagination limit");
    }
  }
  return result.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 100);
}

/** Google-first meeting intelligence: one durable CoS-owned attempt and one Flyd-chat projection. */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { commandDir, withFileLock, writeJsonFile, listDomainRuns, mutateDomainRun } from "../command/store.js";
import { listObjectives, mutateObjective, readObjective } from "../command/cos/objectives.js";
import type { Objective } from "../command/cos/types.js";
import { SourceContractRegistry, GOOGLE_MEETING_PREP_CONTRACT, GOOGLE_MEETING_RESEARCH_CONTRACT } from "../intelligence/sensors/source-contracts.js";
import { calendarEnabledAccountIds, readUpcomingGoogleCalendar, type GoogleCalendarOccurrence } from "../connectors/google-calendar.js";
import { readCosReports } from "../conversation-view/cos-jobs.js";
import { defaultIntelligenceDbPath, IntelligenceEventStore } from "../intelligence/event-store.js";
import { retractPublicMeetingJobs } from "./background-jobs.js";
import { quietReport } from "../command/report.js";
import type { ConversationMessage } from "../conversation-view/types.js";
import { purgeRenderReceiptsForSources } from "../conversation-view/render-receipts.js";
import { derivePeople, NOT_PREPARED, personInTitle, prepFor, type PeopleView } from "../people/people.js";

/** "known": the title names one person George already knows. Nothing is researched and nothing about them is stored here; what Flyd knows is read from memory when the chat line is drawn. */
export type MeetingPrepStatus = "preparing" | "ready" | "partial" | "failed" | "needs_connection" | "needs_permission" | "unknown" | "cancelled" | "known";
export interface MeetingPrepRecord {
  key: string;
  status: MeetingPrepStatus;
  title: string;
  target?: string;
  eventRevision?: string;
  startsAt?: string;
  objectiveId?: string;
  /** A new explicit retry gets a new CoS objective, while the chat card keeps its identity. */
  attempt?: number;
  /** Immutable reservation ID; unlike the counter it never repeats after erasure. */
  attemptId?: string;
  /** Exact consent generation that reserved this research attempt. */
  consentEpoch?: string;
  /** Source-owned crash-recoverable derivative cleanup, before new dispatch. */
  cleanupPending?: true;
  result?: string;
  reason?: string;
  createdAt: string;
  updatedAt: string;
}
type MeetingPrepDeps = {
  now?: Date;
  /** Who George knows, for telling a meeting with one of them from a stranger's. Read locally; never sent anywhere. */
  people?: () => PeopleView;
  list?: () => Promise<GoogleCalendarOccurrence[]>;
  dir?: string;
  registry?: SourceContractRegistry;
};
export const meetingKey = (input: Pick<GoogleCalendarOccurrence, "accountId" | "calendarId" | "id" | "occurrence">): string =>
  createHash("sha256").update([input.accountId, input.calendarId, input.id, input.occurrence].join("\0")).digest("hex").slice(0, 40);
const sourceDir = (dir = commandDir()): string => join(dir, "meeting-prep");
const sourcePath = (key: string, dir = commandDir()): string => {
  if (!/^[0-9a-f]{40}$/.test(key) && key !== "setup") throw new Error("Invalid meeting preparation key");
  return join(sourceDir(dir), key + ".json");
};
const clean = (value: string, n = 2000): string => value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const nowIso = (at: Date): string => at.toISOString();

export function readMeetingPrep(key: string, dir = commandDir()): MeetingPrepRecord | null {
  try { return JSON.parse(readFileSync(sourcePath(key, dir), "utf8")) as MeetingPrepRecord; }
  catch { return null; }
}
export function saveMeetingPrep(key: string, update: (current: MeetingPrepRecord | null) => MeetingPrepRecord, dir = commandDir()): MeetingPrepRecord {
  const path = sourcePath(key, dir);
  return withFileLock(path, () => {
    const current = readMeetingPrep(key, dir);
    const next = update(current);
    if (next.key !== key) throw new Error("Meeting prep identity cannot change");
    if (next !== current) writeJsonFile(path, next);
    return next;
  });
}
export function listMeetingPrep(dir = commandDir()): MeetingPrepRecord[] {
  const folder = sourceDir(dir);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => /^(?:[a-f0-9]{40}|setup)\.json$/.test(name))
    .flatMap((name) => { try { const item = readMeetingPrep(name.slice(0, -5), dir); return item ? [item] : []; } catch { return []; } });
}

/** The only owned derivative erasure path: scrub the source's CoS objective,
 * domain runs, job payloads and correlated canonical report events. Never erase
 * another objective or the global cos.report source. */
export function retractMeetingPrepDerivatives(row: MeetingPrepRecord, dir = commandDir()): void {
  if (dir !== commandDir()) return;
  // A reschedule or manual retry creates a new deterministic Objective id; the
  // latest attempt points to only one of them. Erasure must follow the original
  // source identity through EVERY historical sibling, not just the current id.
  const ref = "meeting-prep:" + row.key;
  const objectives = listObjectives(dir).filter(objective =>
    objective.origin.surface === "agenda" && objective.contextRefs.includes(ref));
  const ids = [...new Set([
    ...objectives.map(objective => objective.id),
    ...(row.objectiveId ? [row.objectiveId] : []),
  ])];
  const targets = new Set(ids);
  const at = new Date().toISOString();
  for (const id of ids) {
    // A minimal tombstone, not a spread. Otherwise adaptations, told lines,
    // plans, pending decisions and reviews retain source-derived strings.
    mutateObjective(id, current => current ? {
      id: current.id, revision: current.revision, createdAt: current.createdAt, updatedAt: at,
      origin: { surface: "agenda" }, words: "[Source-erased Google meeting research]",
      flydNotes: "", contextRefs: [ref], general: true,
      status: "cancelled", runs: [], reportIds: [],
      parked: { at, reason: "Google Calendar meeting source erased" },
    } : null, dir);
  }
  for (const run of listDomainRuns(dir).filter(item =>
    item.request.objectiveId && targets.has(item.request.objectiveId))) {
    mutateDomainRun(run.id, current => current ? {
      id: current.id, request: {
        id: current.request.id, domain: current.request.domain,
        source: "system", createdAt: current.request.createdAt,
        originalMessage: "[source erased]", intendedOutcome: "[source erased]",
        doneWhen: [], objectiveId: current.request.objectiveId,
      },
      owner: current.owner, status: "cancelled",
      createdAt: current.createdAt, updatedAt: at,
      transport: { kind: current.transport.kind, requestId: current.transport.requestId },
      phase: "done", report: quietReport("cancelled", at),
    } : null, dir);
  }
  retractPublicMeetingJobs(row.key);
  // Revoked source cannot retain even compact client render acknowledgements.
  purgeRenderReceiptsForSources(ids, row.key, dir);
  if (ids.length) {
    const db = new IntelligenceEventStore();
    try { db.retractObjectiveDerivedEvidence(ids); } finally { db.close(); }
  }
}

/** Calendar-derived transport state is short-lived, unlike durable CoS execution receipts. */
export function purgeMeetingPrep(dir = commandDir(), at = new Date(), all = false): number {
  let deleted = 0;
  const cutoff = at.getTime() - 14 * 86_400_000;
  for (const row of listMeetingPrep(dir)) {
    if (row.key === "setup") continue;
    const ageReference = row.startsAt ?? row.createdAt;
    if (!all && Date.parse(ageReference) >= cutoff) continue;
    try {
      const path = sourcePath(row.key, dir);
      withFileLock(path, () => {
        // The read/list snapshot may be stale when another process reserved
        // a new attempt. Re-check expiry inside the source lock.
        const current = readMeetingPrep(row.key, dir);
        const age = current?.startsAt ?? current?.createdAt;
        if (!current || (!all && age && Date.parse(age) >= cutoff)) return;
        retractMeetingPrepDerivatives(current, dir);
        unlinkSync(path);
        deleted++;
      });
    } catch { /* Keep the source receipt for a later, complete erasure attempt. */ }
  }
  return deleted;
}

/** Fail closed: unrelated/private appointments and ambiguous single names are not public research targets. */
export function publicMeetingTarget(title: string): string | null {
  const raw = clean(title, 180);
  if (/\b(?:family|birthday|doctor|dentist|medical|therapy|school|pickup|private|personal|holiday|focus time|out of office)\b/i.test(raw)) return null;
  const match = /^(?:intro(?:duction)?|client call|business meeting|meeting|call|pitch|demo|review)\s+(?:with\s+|for\s+|[-–:]\s*)([A-Z][\p{L}\p{N}&'. -]{4,78})$/iu.exec(raw);
  if (!match) return null;
  const target = clean(match[1]!, 80).replace(/\s+(?:meeting|call|demo)$/i, "").trim();
  if (/\b(?:team|weekly|daily|catchup|catch-up|sync|internal)\b/i.test(target)) return null;
  // A single first name is ambiguous. A single-word organization is only
  // admissible when the calendar title explicitly labels a business purpose.
  if (target.split(/\s+/).length < 2 &&
    !/^(?:client call|business meeting|pitch|demo)\b/i.test(raw)) return null;
  return target;
}

/**
 * What George already knows about the one person a meeting title names: recent notes and
 * commitments still in their window, from his own memory. Read at the moment it is shown, so a
 * corrected, retired or revoked note is gone from the next draw. Null when the title names nobody
 * for sure, or there is nothing recent enough to offer unasked.
 */
export function knownPersonPrep(title: string, view: PeopleView, now: Date): string | null {
  if (NOT_PREPARED.test(title)) return null;
  const named = personInTitle(title, view);
  if (!named) return null;
  const { notes, loops } = prepFor(named.person, now);
  if (!notes.length && !loops.length) return null;
  const lines = [
    ...notes.map((note) => clean(note.text.replace(/[.!?]+$/, ""), 180) + " (noted " + note.date + (note.provenance === "saved note, unverified" ? ", unverified" : "") + ")."),
    ...loops.map((loop) => "On record: " + clean(loop.text.replace(/[.!?]+$/, ""), 180) + " (noted " + loop.date + ")."),
  ];
  return "From your own notes on " + named.person.name + (named.by === "first-name" ? " (matched on first name)" : "") + ":\n\n" + lines.join("\n\n");
}

/** Honest local diagnostic without sending ambiguous event details to public search. */
export function looksLikeProfessionalMeeting(title: string): boolean {
  const raw = clean(title, 180);
  if (/\b(?:family|birthday|doctor|dentist|medical|therapy|school|pickup|private|personal|holiday|out of office|weekly|daily|internal|team sync)\b/i.test(raw))
    return false;
  return /\b(?:meeting|call (?:with|for)|client call|business call|intro(?:duction)?|pitch|demo|presentation|interview|workshop|kickoff|partner call)\b/i.test(raw);
}

function newRecord(key: string, status: MeetingPrepStatus, title: string, at: Date, extra: Partial<MeetingPrepRecord> = {}): MeetingPrepRecord {
  return { key, status, title, createdAt: nowIso(at), updatedAt: nowIso(at), ...extra };
}
function recordSetup(status: "needs_connection" | "needs_permission" | "failed", reason: string, at: Date, dir: string): void {
  saveMeetingPrep("setup", (old) => ({
    ...(old ?? newRecord("setup", status, "Google Calendar", at)),
    status, title: "Google Calendar", reason: clean(reason, 350), updatedAt: nowIso(at),
  }), dir);
}

export function meetingConsentEpoch(registry = new SourceContractRegistry()): string | undefined {
  const calendar = registry.grantEpoch(GOOGLE_MEETING_PREP_CONTRACT.sourceId);
  const research = registry.grantEpoch(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId);
  return calendar && research
    ? createHash("sha256").update(calendar + ":" + research).digest("hex") : undefined;
}

export function meetingAttemptIsCurrent(record: {
  key?: string; sourceKey?: string; target?: string; eventRevision?: string;
  attempt?: number; attemptId?: string; consentEpoch?: string;
}, dir = commandDir(), registry = new SourceContractRegistry()): boolean {
  const key = record.key ?? record.sourceKey;
  if (!key || !/^[a-f0-9]{40}$/.test(key)) return false;
  const current = readMeetingPrep(key, dir);
  if (!record.consentEpoch || !record.attemptId || !current || current.cleanupPending ||
      current.status !== "preparing" ||
      current.target !== record.target || current.eventRevision !== record.eventRevision ||
      current.attempt !== record.attempt ||
      current.attemptId !== record.attemptId ||
      current.consentEpoch !== record.consentEpoch ||
      meetingConsentEpoch(registry) !== record.consentEpoch) return false;
  // A cancelled/finished Objective cannot authorize a straggling public
  // worker even if the Calendar source row has not yet been reconciled.
  const objective = current.objectiveId ? readObjective(current.objectiveId, dir) : null;
  return !objective || !["done", "cancelled"].includes(objective.status);
}

export function meetingPrepConsent(registry = new SourceContractRegistry()): { calendar: boolean; research: boolean } {
  if (!registry.status(GOOGLE_MEETING_PREP_CONTRACT.sourceId)) registry.register(GOOGLE_MEETING_PREP_CONTRACT);
  if (!registry.status(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId)) registry.register(GOOGLE_MEETING_RESEARCH_CONTRACT);
  return {
    calendar: registry.status(GOOGLE_MEETING_PREP_CONTRACT.sourceId) === "enabled",
    research: registry.status(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId) === "enabled",
  };
}

export function meetingResearchObjectiveId(record: Pick<MeetingPrepRecord, "key" | "eventRevision" | "attempt" | "attemptId" | "consentEpoch">): string {
  return "obj-meeting-" + createHash("sha256")
    .update(JSON.stringify([record.key, record.eventRevision, record.attempt ?? 0,
      record.attemptId ?? "legacy", record.consentEpoch ?? "legacy"]))
    .digest("hex").slice(0, 24);
}

/**
 * A superseding attempt first fences old workers under the source lock, then
 * retracts old derivatives *before* the new Objective may be created.
 * cleanupPending survives process death and is resumed by the agenda sweep.
 * Parallel observers may join but cannot dispatch until cleanup commits.
 */
function finishResearchReservation(record: MeetingPrepRecord, at: Date, dir: string,
  registry = new SourceContractRegistry()): boolean {
  const path = sourcePath(record.key, dir);
  let matching = false;
  // Cleanup is only local Objective/job/report erasure, not a remote call.
  // Hold the source's existing lock across it: two processes can never both
  // retract siblings after the new generation has begun dispatching.
  withFileLock(path, () => {
    const current = readMeetingPrep(record.key, dir);
    if (!current || current.objectiveId !== record.objectiveId ||
        current.attempt !== record.attempt ||
        current.consentEpoch !== record.consentEpoch ||
        current.attemptId !== record.attemptId ||
        current.eventRevision !== record.eventRevision) return;
    matching = true;
    if (!current.cleanupPending) return;
    retractMeetingPrepDerivatives(current, dir);
    writeJsonFile(path, { ...current, cleanupPending: undefined, updatedAt: nowIso(at) });
  });
  return matching && meetingAttemptIsCurrent(record, dir, registry);
}

function createResearchObjective(record: MeetingPrepRecord, at: Date, dir: string,
  registry = new SourceContractRegistry()): string {
  const id = meetingResearchObjectiveId(record);
  // Make source validation + Objective creation indivisible relative to
  // source-local cleanup, cancellation and purge. Otherwise an eraser can
  // miss an Objective created just after its derivative scan.
  withFileLock(sourcePath(record.key, dir), () => {
    if (!meetingAttemptIsCurrent(record, dir, registry)) return;
    // Source-owned deterministic CoS objective: replay never duplicates it.
    mutateObjective(id, (current): Objective | null => current ? null : ({
    id, revision: 0, createdAt: nowIso(at), updatedAt: nowIso(at),
    origin: { surface: "agenda", sessionId: "conversation" },
    words: "Research publicly available discussion about " + record.target + " from the last 30 days, for a concise professional meeting briefing. Include Reddit, Hacker News, YouTube and X if actually available; clearly list unavailable sources. Cite real URLs, distinguish publication dates from underlying event dates, and recommend three informed questions. This is read-only; no outreach.",
    flydNotes: "A separately authorized, automatically scheduled pre-meeting PUBLIC identity research objective. CoS owns research and independent checking. Do not disclose calendar event title, date, invite, attendee email or other private meeting metadata to external providers. Return sourced facts or a candid partial/failed outcome. Flyd chat owns the only user-facing result.",
    contextRefs: ["meeting-prep:" + record.key], general: true, status: "intake", runs: [], reportIds: [],
    }), dir);
  });
  return id;
}

const holdsBriefing = (record: MeetingPrepRecord): boolean =>
  ["preparing", "ready", "partial"].includes(record.status) || !!record.result;

function updateFromObjective(record: MeetingPrepRecord, at: Date, dir: string): MeetingPrepRecord {
  if (!record.objectiveId || record.status !== "preparing") return record;
  const objective = readObjective(record.objectiveId, dir);
  if (!objective) return { ...record, status: "unknown", reason: "CoS objective is missing; no research success can be confirmed.", updatedAt: nowIso(at) };
  if (objective.status === "cancelled" || objective.intakeFailed) return {
    ...record, status: "failed", reason: clean(objective.intakeFailed?.reason ?? "CoS could not complete meeting research"),
    updatedAt: nowIso(at),
  };
  if (objective.status === "needs_george") return {
    ...record, status: "partial", reason: "Research needs a decision; CoS has not verified the briefing.",
    updatedAt: nowIso(at),
  };
  if (objective.status !== "done") return record;
  const reportId = objective.finalOutcome?.reportId ?? objective.reportIds.at(-1);
  const report = reportId ? readCosReports(defaultIntelligenceDbPath()).find((r) => r.id === reportId) : undefined;
  const verified = objective.finalOutcome?.state === "verified" || objective.finalOutcome?.state === "delivered";
  const result = clean(report?.outcome ?? "", 2800);
  return { ...record, status: verified && result ? "ready" : "partial",
    result: result || undefined,
    reason: verified ? undefined : "CoS finished without independently verified evidence; treat this as partial or unverified.",
    updatedAt: nowIso(at) };
}

/** Reconciles eligible Google meetings; dispatch is durable, actual model work belongs to existing CoS ticks. */
export async function runGoogleMeetingPrep(deps: MeetingPrepDeps = {}): Promise<{ detected: number; started: number; updated: number; blocked: number }> {
  const counts = { detected: 0, started: 0, updated: 0, blocked: 0 };
  if (process.env.FLYD_MEETING_INTELLIGENCE === "0") return counts;
  const at = deps.now ?? new Date(), dir = deps.dir ?? commandDir();
  const source = deps.registry ?? new SourceContractRegistry();
  // Default-off until at least one separate opt-in, but once authorized Flyd
  // needs no extra environment flag or manual scheduling command.
  if (process.env.FLYD_MEETING_INTELLIGENCE !== "1" &&
      source.status(GOOGLE_MEETING_PREP_CONTRACT.sourceId) !== "enabled" &&
      source.status(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId) !== "enabled" &&
      !listMeetingPrep(dir).length) return counts;
  purgeMeetingPrep(dir, at);
  const consent = meetingPrepConsent(source);
  const consentEpoch = consent.research ? meetingConsentEpoch(source) : undefined;
  if (!consent.calendar) {
    purgeMeetingPrep(dir, at, true);
    recordSetup("needs_permission", "Google Calendar preparation is not authorized. Use flyd care enable-google after choosing your account.", at, dir);
    return { ...counts, blocked: 1 };
  }
  if (!deps.list) {
    try {
      if (!calendarEnabledAccountIds().length) {
        purgeMeetingPrep(dir, at, true);
        recordSetup("needs_connection", "Google Calendar is not connected. Use flyd accounts google-calendar <id> for a read-only OAuth grant.", at, dir);
        return { ...counts, blocked: 1 };
      }
    } catch {
      recordSetup("failed", "Google account credentials could not be read. Reconnect the selected account.", at, dir);
      return { ...counts, blocked: 1 };
    }
  }
  let events: GoogleCalendarOccurrence[];
  try {
    events = await (deps.list ?? (() => readUpcomingGoogleCalendar({ now: at })))();
  } catch (error) {
    recordSetup("failed", "Calendar read failed: " + (error instanceof Error ? error.message : "unknown Google Calendar error"), at, dir);
    return { ...counts, blocked: 1 };
  }
  // Complete or fail persisted attempts even when their meeting has since started.
  // Never leave a "Preparing" card indefinitely because a device was offline.
  for (const previous of listMeetingPrep(dir)) {
    if (previous.key === "setup" || previous.status !== "preparing") continue;
    // Crash between the single-file reservation and CoS creation: the
    // deterministic source-owned Objective is recreated on the next sweep,
    // without starting another provider request.
    if (previous.objectiveId && previous.cleanupPending) {
      finishResearchReservation(previous, at, dir, source);
    }
    if (previous.objectiveId && !readObjective(previous.objectiveId, dir) &&
        meetingAttemptIsCurrent(previous, dir, source)) {
      createResearchObjective(previous, at, dir, source);
    }
    let resolved = updateFromObjective(previous, at, dir);
    if (resolved.status === "preparing" && previous.startsAt && Date.parse(previous.startsAt) <= at.getTime()) {
      resolved = { ...resolved, status: "failed", reason: "CoS did not finish the briefing before the meeting began.",
        updatedAt: nowIso(at) };
    }
    if (resolved.status !== previous.status || resolved.result !== previous.result) {
      saveMeetingPrep(previous.key, () => resolved, dir);
      counts.updated++;
    }
  }
  // No stale diagnostic once Google Calendar can be read. Keep one persisted card with accurate current state.
  const setup = readMeetingPrep("setup", dir);
  if (setup && setup.status !== "cancelled") saveMeetingPrep("setup", old => ({ ...old!, status: "cancelled", updatedAt: nowIso(at) }), dir);
  const present = new Set<string>();
  let peopleView: PeopleView | undefined;
  const people = (): PeopleView => peopleView ??= (deps.people ?? (() => derivePeople({ now: at })))();
  for (const event of events) {
    const target = publicMeetingTarget(event.title);
    // A meeting with someone George knows is prepared from his own notes, locally, and is never
    // sent for outside research, whatever the title looks like. That holds only while there is
    // something recent to show: with nothing to say, the meeting is handled as it always was, so
    // a failure stays visible. Only the title, time and revision are kept, as for any meeting.
    // A briefing already researched for this same event is left alone, not erased.
    const researched = readMeetingPrep(meetingKey(event), dir);
    const hasResearch = !!researched?.objectiveId && researched.eventRevision === event.revision && holdsBriefing(researched);
    let known = false;
    // If who he knows cannot be read, no new name goes out: it might be one of theirs.
    let unreadable = false;
    if (process.env.FLYD_PEOPLE !== "0" && !hasResearch) {
      try { known = knownPersonPrep(event.title, people(), at) !== null; } catch { unreadable = true; }
    }
    if (!target && !known && !looksLikeProfessionalMeeting(event.title)) continue;
    const key = meetingKey(event);
    present.add(key);
    counts.detected++;
    const existing = readMeetingPrep(key, dir);
    if (known) {
      if (!existing || existing.status !== "known" || existing.eventRevision !== event.revision) {
        saveMeetingPrep(key, previous => {
          if (previous?.objectiveId) retractMeetingPrepDerivatives(previous, dir);
          return {
            ...newRecord(key, "known", clean(event.title, 180), at, {
              startsAt: event.startsAt, eventRevision: event.revision, attempt: (previous?.attempt ?? -1) + 1,
            }),
            ...(previous ? { createdAt: previous.createdAt } : {}),
          };
        }, dir);
        counts.updated++;
      }
      continue;
    }
    if (!target || unreadable) {
      // An invitation with only "Meeting" or an ambiguous name must produce
      // a visible, source-owned failure, not a silent skipped job or a query
      // containing private calendar metadata. The user can supply a PUBLIC
      // target in Flyd chat without granting broad attendee access.
      if (!existing || existing.status !== "failed" || existing.eventRevision !== event.revision) {
        saveMeetingPrep(key, previous => {
          if (previous?.objectiveId) retractMeetingPrepDerivatives(previous, dir);
          return {
            ...newRecord(key, "failed", clean(event.title, 180), at, {
              startsAt: event.startsAt, eventRevision: event.revision,
              attempt: (previous?.attempt ?? -1) + 1,
              reason: unreadable
                ? "Your People records could not be read, so nothing was sent to outside research."
                : "CoS could not identify an unambiguous public company or person. No private calendar details were sent to outside research. Tell Flyd the public name to prepare this meeting.",
            }),
            ...(previous ? { createdAt: previous.createdAt } : {}),
          };
        }, dir);
        counts.updated++;
      }
      continue;
    }
    // A revoked research grant invalidates prior public-source claims and pending
    // work; do not leave stale READY content in Flyd chat after authorization ends.
    if (existing && !consent.research) {
      if (existing.status !== "needs_permission") {
        saveMeetingPrep(key, current => {
          if (!current || current.status === "needs_permission") return current!;
          // Source lock prevents a concurrent retry from becoming the new
          // authority between erasure and withdrawal of the old attempt.
          retractMeetingPrepDerivatives(current, dir);
          return { ...current, status: "needs_permission", objectiveId: undefined,
            result: undefined, reason: "Public meeting research permission is disabled; no new searches are authorized.",
            updatedAt: nowIso(at) };
        }, dir);
        counts.updated++;
      }
      counts.blocked++;
      continue;
    }
    if (existing && existing.eventRevision === event.revision &&
        (existing.status === "needs_permission" || !consent.research ||
         (existing.attemptId && existing.consentEpoch && existing.consentEpoch === consentEpoch)) &&
        existing.status !== "cancelled") {
      if (existing.status !== "needs_permission" || !consent.research) {
        const next = updateFromObjective(existing, at, dir);
        if (next.status !== existing.status || next.result !== existing.result) {
          saveMeetingPrep(key, () => next, dir);
          counts.updated++;
        }
        continue;
      }
      // Research consent was granted *after* a blocked attempt. Start it once
      // instead of leaving the user with a permanently stale "needs permission" card.
    }
    // Old derivative cleanup runs after one locked winner reserves the next
    // generation. Never do it from an obsolete pre-lock snapshot, or a losing
    // concurrent process could erase the new winner's Objective.
    const status: MeetingPrepStatus = consent.research ? "preparing" : "needs_permission";
    // Reservation and its deterministic Objective pointer are committed in the
    // SAME locked source record. Parallel scans/retries of the same generation
    // join it; a crash before CoS creation is repaired from this record.
    let reserved = false;
    const attempt = saveMeetingPrep(key, previous => {
      if (consentEpoch && previous?.status === "preparing" &&
          previous.eventRevision === event.revision &&
          previous.target === target && previous.consentEpoch === consentEpoch &&
          previous.attemptId) {
        return previous;
      }
      reserved = true;
      const next = {
        ...newRecord(key, status, clean(event.title, 180), at, {
          startsAt: event.startsAt, target, eventRevision: event.revision,
          attempt: (previous?.attempt ?? -1) + 1,
          attemptId: randomUUID(),
          ...(consentEpoch ? { consentEpoch } : {}),
          ...(previous?.objectiveId ? { cleanupPending: true as const } : {}),
          ...(!consent.research ? { reason: "Public research permission is not enabled. Use flyd care enable-google-research." } : {}),
        }),
        ...(previous ? { createdAt: previous.createdAt } : {}),
      };
      return status === "preparing" ? { ...next, objectiveId: meetingResearchObjectiveId(next) } : next;
    }, dir);
    if (!consent.research) { counts.blocked++; continue; }
    if (!finishResearchReservation(attempt, at, dir, source)) { counts.blocked++; continue; }
    try {
      // Safe after a crash or an earlier concurrent winner: creating this
      // exact source-derived Objective is idempotent. No duplicate spend.
      createResearchObjective(attempt, at, dir, source);
      if (reserved) counts.started++;
      if (!process.env.VITEST && reserved) void import("../command/cos/tick.js").then(({ cosTick }) => cosTick()).catch(() => undefined);
    } catch (error) {
      saveMeetingPrep(key, old => old && old.objectiveId === attempt.objectiveId &&
          old.attempt === attempt.attempt && old.attemptId === attempt.attemptId &&
          old.consentEpoch === attempt.consentEpoch
        ? { ...old, status: "failed",
          reason: clean("CoS dispatch failed: " + (error instanceof Error ? error.message : "unknown error"), 450),
          updatedAt: nowIso(at) } : old!, dir);
      counts.blocked++;
    }
  }
  // A removed/rescheduled instance must not show an old actionable briefing.
  for (const row of listMeetingPrep(dir)) {
    if (row.key === "setup" || !row.startsAt || Date.parse(row.startsAt) <= at.getTime()) continue;
    if (present.has(row.key) || row.status === "cancelled") continue;
    // A scan may be narrower than historical records; cancel only meetings within this read horizon.
    if (Date.parse(row.startsAt) < at.getTime() + 48 * 3600_000) {
      saveMeetingPrep(row.key, old => {
        if (!old || old.status === "cancelled" ||
            old.attempt !== row.attempt || old.attemptId !== row.attemptId ||
            old.consentEpoch !== row.consentEpoch ||
            old.eventRevision !== row.eventRevision) return old!;
        retractMeetingPrepDerivatives(old, dir);
        return { ...old, status: "cancelled", result: undefined,
          reason: "Meeting removed or no longer in the calendar.", updatedAt: nowIso(at) };
      }, dir);
      counts.updated++;
    }
  }
  return counts;
}

/** Explicit user retry only: re-check the current Calendar event and both grants before starting another paid/research attempt. */
export async function retryGoogleMeetingPrep(key: string, deps: MeetingPrepDeps = {}): Promise<string> {
  const at = deps.now ?? new Date(), dir = deps.dir ?? commandDir();
  const old = readMeetingPrep(key, dir);
  if (!old || key === "setup" || !old.target) return "No specific meeting attempt matches that request.";
  const consent = meetingPrepConsent(deps.registry);
  if (!consent.calendar || !consent.research) return "Google Calendar or public research permission is disabled; nothing was retried.";
  let events: GoogleCalendarOccurrence[];
  try { events = await (deps.list ?? (() => readUpcomingGoogleCalendar({ now: at })))(); }
  catch (error) { return "Cannot retry: Google Calendar could not be checked (" + (error instanceof Error ? error.message : "unknown error") + ")."; }
  const event = events.find(item => meetingKey(item) === key && publicMeetingTarget(item.title) === old.target);
  if (!event) return "That meeting is no longer confirmed in the upcoming Google Calendar window; nothing was retried.";
  if (process.env.FLYD_PEOPLE !== "0" && !(holdsBriefing(old) && old.eventRevision === event.revision)) {
    let known: boolean;
    try { known = knownPersonPrep(event.title, (deps.people ?? (() => derivePeople({ now: at })))(), at) !== null; }
    catch { return "Your People records could not be read, so nothing was sent to outside research."; }
    if (known) return "That meeting is with someone you know; it is prepared from your own notes, with no outside research.";
  }
  const consentEpoch = meetingConsentEpoch(deps.registry);
  if (!consentEpoch) return "Google research grants have changed; no new work was started.";
  let reserved = false;
  const attempt = saveMeetingPrep(key, current => {
    // The earlier eligibility check happened outside the lock. A concurrent
    // explicit retry already reserved the next generation: join it instead of
    // launching (or charging for) another research run.
    if (!current || current.target !== old.target ||
        current.eventRevision !== old.eventRevision && current.eventRevision !== event.revision) {
      return current!;
    }
    if (current.status === "preparing") return current;
    if (current.attempt !== old.attempt || current.attemptId !== old.attemptId ||
        current.status !== old.status || current.consentEpoch !== old.consentEpoch) return current;
    reserved = true;
    const next = {
      ...current, attempt: (current.attempt ?? 0) + 1,
      attemptId: randomUUID(), status: "preparing" as const,
      startsAt: event.startsAt, eventRevision: event.revision,
      consentEpoch, cleanupPending: true as const, reason: undefined,
      result: undefined, updatedAt: nowIso(at),
    };
    return { ...next, objectiveId: meetingResearchObjectiveId(next) };
  }, dir);
  if (!reserved) {
    return attempt.status === "preparing"
      ? "CoS is already preparing this meeting. No duplicate research was started."
      : "Meeting status changed during retry; no second research attempt was started.";
  }
  if (!finishResearchReservation(attempt, at, dir, deps.registry)) {
    return "Meeting consent or attempt changed during retry; no research was started.";
  }
  try {
    createResearchObjective(attempt, at, dir, deps.registry);
    if (!process.env.VITEST) void import("../command/cos/tick.js").then(({ cosTick }) => cosTick()).catch(() => undefined);
    return "A new CoS research attempt was started. The existing Flyd chat card will update with its result or failure.";
  } catch (error) {
    saveMeetingPrep(key, current => current && current.objectiveId === attempt.objectiveId &&
        current.attempt === attempt.attempt && current.attemptId === attempt.attemptId &&
        current.consentEpoch === consentEpoch
      ? { ...current, status: "failed", reason: "CoS could not retry: " +
          clean(error instanceof Error ? error.message : "unknown error", 400), updatedAt: nowIso(at) }
      : current!, dir);
    return "Retry failed; the reason has been recorded on the meeting's Flyd chat card.";
  }
}

/** One stable chat item per actual attempt; no new notifications and no separate inbox. */
export function readMeetingPrepChat(sessionId: string, dir = commandDir(), now = new Date(), registry?: SourceContractRegistry, activeProject?: string, people?: () => PeopleView): ConversationMessage[] {
  // A general, source-authorized Google briefing remains visible while a
  // user is in a project thread. It never grants project access or changes
  // source scope. The cards use the same canonical Google authorization gate
  // below, and stay in Flyd chat rather than a separate activity panel.
  if (!/^(?:conversation|window:[A-Za-z0-9-]{8,64})$/.test(sessionId) ||
      process.env.FLYD_MEETING_INTELLIGENCE === "0") return [];
  // Chat polling must never re-register source contracts and rewrite the consent file.
  const source = registry ?? new SourceContractRegistry();
  const consent = {
    calendar: source.status(GOOGLE_MEETING_PREP_CONTRACT.sourceId) === "enabled",
    research: source.status(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId) === "enabled",
  };
  const currentEpoch = consent.research ? meetingConsentEpoch(source) : undefined;
  // Read once per draw and only when a meeting is on record. It is a read of current memory, so
  // nothing about a person outlives the note it came from.
  let peopleView: PeopleView | null | undefined;
  const localPrep = (row: MeetingPrepRecord): string | null => {
    if (row.key === "setup" || !consent.calendar || process.env.FLYD_PEOPLE === "0") return null;
    if (peopleView === undefined) { try { peopleView = (people ?? (() => derivePeople({ now })))(); } catch { peopleView = null; } }
    return peopleView ? knownPersonPrep(row.title, peopleView, now) : null;
  };
  return listMeetingPrep(dir).filter((row) =>
    row.status !== "cancelled" &&
    (row.key === "setup" || (consent.calendar &&
      (!row.startsAt || Date.parse(row.startsAt) >= now.getTime() - 24 * 3600_000) &&
      // An old READY card must never reappear in the short interval after
      // research consent was revoked then re-granted, before agenda sweep.
      // Prepared from his own notes alone: no research result, Objective or research consent behind it.
      (!consent.research || row.status === "needs_permission" || (row.status === "known" && !row.objectiveId && !row.result) ||
        // Purely local "could not identify the public target" diagnostics
        // carry no research result, Objective or prior consent generation.
        // Keep these useful failure cards without reviving any old brief.
        (row.status === "failed" && !row.result && !row.objectiveId && !row.consentEpoch) ||
        (currentEpoch !== undefined && row.consentEpoch === currentEpoch)))))
    .flatMap((row): ConversationMessage[] => {
      const name = row.key === "setup" ? "Google Calendar" : clean(row.title, 120);
      if (row.status === "known") {
        const own = localPrep(row);
        // Nothing recent to offer, or the person is no longer on record: say nothing at all.
        const starts = row.startsAt && Number.isFinite(Date.parse(row.startsAt))
          ? "Starts " + new Date(row.startsAt).toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" }) + ".\n\n" : "";
        return own ? [{ id: "meeting-prep:" + row.key, role: "assistant", text: "**Before " + name + "**\n\n" + starts + own, timestamp: row.createdAt }] : [];
      }
      const researched = row.key !== "setup" && !consent.research
        ? "**Meeting preparation needs permission** — " + name +
          "\n\nPublic research permission is disabled. I cannot show prior findings or continue research without it."
        : row.status === "ready" ? "**Briefing ready** — " + name + "\n\n" + (row.result ?? "Sources confirmed.")
        : row.status === "partial" ? "**Briefing partially ready** — " + name + "\n\n" + (row.result ?? "") + "\n\n" + (row.reason ?? "Some evidence could not be verified.")
        : row.status === "preparing" ? "**Preparing for " + name + "**\n\nCoS is checking recent public discussion. This card will update with the briefing or a reason it failed."
        : row.status === "needs_connection" || row.status === "needs_permission" ? "**Meeting preparation needs access** — " + (row.reason ?? "Permission is missing.")
        : row.status === "unknown" ? "**Meeting preparation interrupted** — " + (row.reason ?? "Checking the previous attempt.")
        : "**Meeting preparation failed** — " + name + "\n\n" + (row.reason ?? "The attempt did not succeed.") + "\n\nAsk Flyd to retry once the issue is fixed.";
      return [{ id: "meeting-prep:" + row.key, role: "assistant", text: researched, timestamp: row.createdAt }];
    })
    .sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
}

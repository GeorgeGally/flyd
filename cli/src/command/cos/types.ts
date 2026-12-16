import type { DeliveryShape } from "../../runtime/delivery.js";
import type { BriefDecisions, DomainId } from "../types.js";
import type { LeadId } from "../entourage/leads.js";

// The Chief of Staff's own records (split plan "Contracts"; on unless FLYD_COS=0).

/** A run that didn't finish is a wait on George (`needs_george`, `retry`), never a terminal state of its own. */
export type ObjectiveStatus = "intake" | "working" | "needs_george" | "done" | "cancelled";

/** A negative work constraint proved by original user correction; never a model's invented taste. */
export interface AvoidConstraint {
  text: string;
  scope: "project" | "objective" | "global";
  reason: "explicit_rejection" | "verified_repeat_failure" | "scoped_taste";
  sourceRef: string;
  projectId: string;
  updatedAt: string;
}

/** One sourced line of what Flyd knows that a team is told with its brief (cos/team-context.ts). */
export interface KnownLine {
  kind: "chat" | "memory" | "taste" | "tried";
  text: string;
  /** Where it came from: `event:<id>`, `MEMORY.md:<id>`, `TASTE.md:<id>` or `objective:<id>:run:<key>`. */
  source: string;
}

/** One run intake plans: a team's brief, and the runs (by key) it waits on. */
export interface RunBrief {
  /** "r1", "r2", …: the run's key in its objective; its first request id is `<objective>-<key>`. */
  key: string;
  team: DomainId;
  outcome: string;
  doneWhen: string[];
  /** Points intake wrote that George never said: told to the team as guesses, never grounds to fail the work. */
  assumptions?: string[];
  project?: { name?: string; root?: string };
  /** Evidence-linked negative instructions, scoped to this job and project. */
  avoid?: AvoidConstraint[];
  after: string[];
}

/** What intake decided: the team, the brief it writes them, and the decisions field. */
export interface CosBrief {
  /** The earlier objective whose open question intake read him as asking again. */
  asksAgain?: string;
  /** The final run's team (the only one, for one-team work). */
  team: DomainId;
  /** The objective's own outcome and done_when: what acceptance checks the finished work against. */
  outcome: string;
  /** Each point quotes George's words or a recorded result; anything else is in `assumptions` (cos/intake.ts). */
  doneWhen: string[];
  assumptions?: string[];
  project?: { name?: string; root?: string };
  avoid?: AvoidConstraint[];
  decisions: BriefDecisions;
  /** Work that needs more than one team: the runs known now, in plan order. Absent for one-team work (one run). */
  runs?: RunBrief[];
  /** What the Chief of Staff took his request to be, in one plain sentence, told back so he can see the reading. */
  took?: string;
  /** A routing rule that settled the team after intake's model read it (cos/routing.ts); absent when the model's choice stands. */
  teamRule?: import("./routing.js").TeamRule;
}

/**
 * Where a planned run stands. `dispatching` is written before the executor is called, so a restart reconciles it by
 * request id rather than sending it twice; `unknown` is one its executor could not answer for: it is never re-sent on its
 * own, each pass looks again, and past `UNCONFIRMED_MS` it becomes George's call (send it again, or drop it).
 */
export type PlannedRunState = "queued" | "dispatching" | "dispatched" | "unknown" | "completed" | "failed" | "dropped" | "cancelled";

/** A run of an objective's plan (v8 Phase 6), kept on the objective. */
export interface PlannedRun extends Omit<RunBrief, "after"> {
  state: PlannedRunState;
  /** Dispatches so far; attempt n > 1 goes out as `<objective>-<key>-<n>`, so a re-run is never replayed as the old one. */
  attempt: number;
  /** The executor's record once dispatched: a DomainRun id, or "job:<id>" / "crew:<id>". */
  ref?: string;
  dispatching?: { pid: number; at: string };
  /** The brief as dispatched (a join's synthesis, a correction, the failure it is re-briefed with), kept for replay. */
  sent?: string;
  /** Fingerprint of the sealed negative constraints when this attempt started. */
  avoidDigest?: string;
  /** The sourced context sealed into `sent` with this attempt; replayed only while each source still stands. */
  known?: KnownLine[];
  /** The objective's `briefRevision` this run's result holds for; an older one is kept and never delivered. */
  validFor: number;
  /** Stable fingerprint of an internal question CoS already answered/sent back, so a second worker update cannot loop silently. */
  operationalQuestionId?: string;
  /** Earlier results it was re-run over, attached as prior work. */
  prior?: string[];
  /** Why its last attempt failed, carried into its one re-brief. */
  failure?: string;
  /** Its one alternative is used. */
  adapted?: boolean;
  /** The settled result already reviewed (`<ref>:<status>:<updatedAt>`), so each result is reviewed and told once. */
  reviewed?: string;
  /** Left mid-dispatch by a pass that died, and asked again by its request id. */
  reconciled?: boolean;
  /** Its team reported a second result after the first was kept; the first stands. */
  reportedTwice?: boolean;
  /** A question of its that waits for George to answer another run's first (`<ref>:<status>:<updatedAt>`). */
  heldQuestion?: string;
  /** Flyd stopped waiting on it after silence, without George saying so: a finished result that comes in later corrects what he was told. */
  closedQuiet?: true;
  /** When it was left `unknown`, so the wait to confirm it is bounded. */
  unknownAt?: string;
}

/** One adaptation the Chief of Staff made on its own, with why, so `work_status` can explain it. */
export interface Adaptation {
  run: string;
  at: string;
  action: "rebrief" | "cancel" | "add" | "drop";
  reason: string;
}

export type DecisionReceipt = { reportId: string; submissionId: string; digest: string; submittedRunId?: string; /** UI action fingerprint, not authorization. */ actionId?: string } & (
  | { state: "pending"; runId: string; sourceVersion: string; message: string; token: string; leaseUntil: number }
  | { state: "delivered"; note?: string; late?: true; source?: { runId: string; version: string } }
  | { state: "refused" }
);

/** What the Chief of Staff told Flyd on its own, in one plain line, kept on the objective: the Chief of Staff tab reads it back. */
export type ToldKind = "took" | "started" | "ready" | "done" | "stuck" | "decision" | "review" | "again";
export interface Told {
  id: string; at: string; kind: ToldKind; line: string;
  /** A finished report's whole result, for the chat card that shows it; `line` stays the one-line telling. */
  text?: string;
}

export interface Objective {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  origin: { surface: "chat" | "view" | "agenda" | "live" | "initiative" | "round"; sessionId?: string; turnId?: string };
  /** A lead's own round opened this objective under an accepted remit: generated, never George's words. */
  round?: { threadId: string; factKey: string; branch?: string; mayDo: ("look" | "prepare")[] };
  /** Flyd opened this itself to fix what that objective found; it never opens another from its own result. */
  followsFrom?: string;
  /** This objective answers a conversation turn rather than announcing work. */
  answerTurn?: true;
  /** George's exact words on user-authored objectives; for initiative-origin this is a generated scoped brief. */
  words: string;
  /** Initiative origin is not a chat utterance; original mandate is this event ID. */
  initiative?: { candidateId: string; sourceRevision: string; mandateEventId: string; researchEventId: string; readOnly: true };
  /** What Flyd knew and judged at handoff (project, people, taste, urgency). */
  flydNotes: string;
  contextRefs: string[];
  urgency?: "now" | "today" | "whenever";
  /** The project Flyd was in when he asked, a hint for intake. */
  project?: { name?: string; root?: string };
  /** That project is only where Flyd was running or working, not one he chose. */
  inheritedProject?: boolean;
  /** He asked in Flyd's general chat, not a project's: the work is for a project only if his words name one. */
  general?: boolean;
  status: ObjectiveStatus;
  /** Closing line FirstMate leaves on a request it closed as shipped. */
  closedNote?: string;
  /** One accountable leader; not a new dispatch team or capability grant. */
  lead?: LeadId;
  /** How the team and lead were chosen, with the rule and its reason (cos/routing.ts `routeWork`). */
  routing?: import("./routing.js").Routing;
  /** Accepted standing remit that outlives this one objective. */
  responsibilityId?: string;
  /** A one-shot, explicitly scheduled user checkpoint. Not an autonomous authority. */
  checkpointId?: string;
  /** The explicit user acceptance whose initial work is authorized; later reassignments supersede it. */
  standingAcceptanceId?: string;
  /** Professional review before the independent final checker, tied to this exact result and brief revision. */
  leaderReview?: { reportId: string; briefRevision: number; lead: LeadId; met: boolean; checked: boolean; missing: string; decision: string; at: string };
  /** Risk-tiered second-model pre-dispatch review. Not an action authorization. */
  preflight?: import("./preflight.js").PreflightReview;
  /** The one clarifying question intake asked him, when his words could not be read any other way; never a second. */
  clarified?: { question: string; at: string };
  /** When the Chief of Staff went back to the Librarian by itself: once per objective. */
  librarianFollowUp?: string;
  /** Set once intake has decided; a restart dispatches it again by the same request id instead of asking again. */
  brief?: CosBrief;
  /** DomainRun ids, or "job:<id>" / "crew:<id>" for background jobs and the compatibility crew, as dispatched. */
  runs: string[];
  /** The plan (v8 Phase 6): absent until intake has briefed it. */
  plan?: PlannedRun[];
  /** Each planned run's dependencies, by key, inside this objective. */
  after?: Record<string, string[]>;
  /** The revision of what he asked for: bumped by each correction (`revision` counts every write). */
  briefRevision?: number;
  /** His corrections, in order, with the run each one targeted. */
  corrections?: Array<{ revision: number; run: string; text: string; at: string }>;
  adaptations?: Adaptation[];
  /** Decisions accepted against a specific displayed report, retained for submission replay. */
  decisionReceipts?: DecisionReceipt[];
  /** User-authored, source-linked screenshot choice, in the Objective itself. */
  nativeDesignFeedback?: {
    session: string;
    reportId: string;
    runId: string;
    briefRevision: number;
    manifestDigest: string;
    labRound: number;
    submissionId: string;
    digest: string;
    kind: "revise" | "pick";
    version: number;
    notes: Array<{ version: number; device: "desktop" | "phone"; x: number; y: number; text: string }>;
    draft: string;
    /** "failed" gives the choice back to him; "needs_project" waits for where to build his pick. */
    state: "pending" | "completed" | "failed" | "needs_project";
    attempts?: number;
    project?: { name?: string; root?: string };
    at: string;
    result?: string;
  };
  /** Accepted correction messages awaiting idempotent delivery to their domain runs. */
  pendingCorrections?: Array<{ revision: number; runId: string; text: string }>;
  /** What it waits on George for, once asked (v8 Phase 7): every wait carries a question, and his reply resumes it. */
  waitingOn?: Waiting;
  /** He set the wait aside until then: nothing is raised again before, and the rest of the work carries on. */
  snooze?: { until: string; reportId?: string; at: string };
  /** When anything last moved: a run sent or settled, his reply. */
  progressAt?: string;
  /** What the Chief of Staff chose each time it went quiet for a day, with why. */
  triage?: Array<{ at: string; choice: "nudge" | "park" | "ongoing" | "asked" | "chase"; reason: string }>;
  /** Set aside, or waiting on something outside Flyd's control: never chased, unless `failure` (the system parked it after a shortfall or exhausted recovery). */
  parked?: { at: string; reason: string; failure?: true };
  /** Meant to run continuously: never treated as stuck. */
  ongoing?: boolean;
  /** He took a result that fell short as it is (its finals' reviewed keys): delivered without another check. */
  takenAsIs?: string;
  reportIds: string[];
  /** Its closing answer was corrected later, so the correction shows in his chat beside the answer under his message. */
  corrected?: true;
  /** Each milestone and report the Chief of Staff told Flyd, once each (by id), oldest first. */
  told?: Told[];
  /** Durable exclusive claim for one report delivery; lease allows recovery after process death. */
  pendingReport?: {
    id: string;
    token: string;
    at: string;
    /** Narrow intent for deterministic crash recovery, never a second task state. */
    targetStatus?: ObjectiveStatus;
    briefRevision?: number;
    verifiedState?: "verified" | "delivered" | "short" | "unverified" | "accepted_as_is";
    /** Set only in the same Objective write that first makes this wait actionable. */
    committedWait?: true;
    wait?: { kind: WaitKind; question: string; recommendation?: string; runId?: string; sourceVersion?: string };
  };
  /** Independent acceptance recorded with the terminal report at the current brief revision. */
  finalOutcome?: { state: "verified" | "delivered" | "short" | "unverified" | "accepted_as_is"; reportId: string; briefRevision: number; at: string; evidenceRefs: string[] };
  /** Bounded delayed retry when the final reviewer cannot answer; never a false completed state. */
  verificationRetry?: { reportId: string; after: string; attempts: number };
  /** The ongoing part of George's ask that the finished work did not set up, with its one concrete blocker and next step. */
  standingGap?: { part: string; blocker: string; next: string; at: string };
  /** Follow-up objective carrying on the standing part when no concrete blocker was named. */
  standingFollowUp?: string;
  /** On older records only: closed work was once re-run by itself after a fixed evidence gap. Nothing writes it now. */
  shelvedRerun?: { at: string; reason: string };
  /** Intake taken by a process, so two ticks never brief it twice; a claim older than the lease is taken over. */
  claim?: { pid: number; at: string };
  /** Intake attempts that failed; one retry, then the objective is closed with `intakeFailed` rather than asking George. */
  /** Redacted error-recovery telemetry; never raw exception text or secrets. */
  recoveryFailures?: { stage: string; count: number; firstAt: string; lastAt: string };
  intakeAttempts?: number;
  /** Why it was closed unstarted: a record for the history, never a card that waits on him. */
  intakeFailed?: { at: string; reason: string; attempts: number };
}

/**
 * What a wait is for, so his reply resumes the right thing. Each kind takes its own answers (`WAIT_ANSWERS`):
 * - `intake`: work that couldn't start; any words, briefed again with them.
 * - `run`: a run's own call; passed to that run.
 * - `question`: a wait raised with nothing asked yet; any words, passed to the run that asks, if any.
 * - `retry`: a run that didn't finish; try another way (with his words) or drop it.
 * - `accept`: a result that fell short of done; take it as it is, or try another way.
 * - `stuck`: work gone quiet; nudge it, park it, or it's ongoing.
 * - `unconfirmed`: a run whose hand-over was never confirmed; send it again, or drop it.
 */
export type WaitKind = "run" | "retry" | "accept" | "intake" | "stuck" | "question" | "unconfirmed";

/** The options each wait offers; an empty list takes his words as they are. */
export const WAIT_ANSWERS: Record<WaitKind, readonly string[]> = {
  intake: [],
  run: [],
  question: [],
  retry: ["Try another way", "Drop it"],
  accept: ["Take it as it is", "Try another way"],
  stuck: ["Nudge", "Park it", "It's ongoing"],
  unconfirmed: ["Send it again", "Drop it"],
};

export interface Waiting {
  reportId: string;
  /** Version of the accepted Objective brief that authorized this exact ask. */
  briefRevision?: number;
  runId?: string;
  sourceVersion?: string;
  kind: WaitKind;
  question: string;
  /** What the team recommends, in its own words: advice he reads beside the question, never an approval. */
  recommendation?: string;
  options?: string[];
  at: string;
  /** When he was reminded of it, once. */
  remindedAt?: string;
}

export type CosReportKind = "done" | "decision" | "blocked" | "credential" | "irreversible";

export interface CosReport {
  id: string;
  objectiveId: string;
  kind: CosReportKind;
  /** L0: one line, outcome first. */
  outcome: string;
  /** On delivered work, the one line saying what was not checked; `outcome` carries it too. */
  caveat?: string;
  /** Corrects an answer he already had (work that finished after Flyd stopped waiting): a message of its own. */
  correction?: true;
  /** L1: what matters and why. */
  detail: string;
  recommendation?: string;
  options?: string[];
  /** L2: DomainResult, artefacts, screenshots. */
  evidenceRefs: string[];
  shape: DeliveryShape;
  artefacts: string[];
  urgency: "now" | "today" | "whenever";
}

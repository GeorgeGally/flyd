import type { GeorgeKind } from "../lib/reaches-george.js";
import type { WorkState } from "../lib/work-state.js";
import { DOMAIN_IDS } from "./cos/routing.js";

export { DOMAIN_IDS };
export type DomainId = typeof DOMAIN_IDS[number];

export type DomainRunStatus =
  | "queued"
  | "accepted"
  | "working"
  | "needs_decision"
  | "completed"
  /** Legacy: a reply that missed the layered contract was once kept open as this; such runs are read again. */
  | "incomplete"
  | "failed"
  | "cancelled";

export type InformationLossRisk = "low" | "medium" | "high";

/** The calls a brief says come back to George, and those his known policy settles without him. */
export interface BriefDecisions {
  comesBack: string[];
  settledByPolicy: string[];
}

/** The brief's decisions as its team reads them. Pure. */
export function decisionsLines(decisions?: BriefDecisions): string[] {
  if (!decisions) return [];
  return [
    ...(decisions.comesBack.length ? [`Bring these calls back to George through Flyd: ${decisions.comesBack.join("; ")}`] : []),
    ...(decisions.settledByPolicy.length ? [`Settle these yourself by his known policy, without asking: ${decisions.settledByPolicy.join("; ")}`] : []),
  ];
}

export interface DomainRequest {
  id: string;
  domain: DomainId;
  originalMessage: string;
  intendedOutcome: string;
  doneWhen: string[];
  createdAt: string;
  /**
   * "view": George's own message from the conversation window's desk; the window itself shows its reply.
   * "flyd": Flyd's own note to the staff (a worker check-in, a call to close, a note about a task): never announced to
   * George, never chased as a handoff of its own, and never a candidate for his live corrections.
   */
  source?: "chat" | "self-improvement" | "system" | "view" | "flyd";
  /** A "flyd" note that carries George's own words: its failure is his to hear and see, unlike Flyd's bookkeeping. */
  carriesGeorgesWords?: boolean;
  /** The conversation-window session a "view" request was sent from. */
  session?: string;
  /** The conversation turn for a delegated answer. */
  turnId?: string;
  project?: { name?: string; root?: string };
  contextRefs?: string[];
  parentRequestId?: string;
  /** The Chief of Staff objective this run serves (command/cos/); its report is the objective's, never the run's own. */
  objectiveId?: string;
  /** The brief's decisions field: which calls come back to George, and which his known policy settles. */
  decisions?: BriefDecisions;
  skill?: { name: string; body: string };
  /** Flyd wrote `originalMessage` itself: it is not George's wording and carries no authority of his. */
  generated?: true;
  /** Started by unattended work: its specialist jobs never open an app George has closed. */
  background?: boolean;
}

/** A FirstMate task title or detail saying Flyd or the Chief of Staff asked for it. */
export const FLYD_ORIGINATED_TASK = /\b(?:flyd self-improvement|self-improvement for flyd|from flyd\b|flyd's note\b|flyd domain-)\b/i;

/** Whether Flyd or its Chief of Staff started this request itself, rather than George. */
export function flydOriginatedRequest(request: Pick<DomainRequest, "source" | "generated" | "carriesGeorgesWords">): boolean {
  return request.source === "self-improvement" || request.generated === true || (request.source === "flyd" && !request.carriesGeorgesWords);
}

export interface DomainRecommendation {
  action: string;
  reasoning?: string;
  confidence?: number;
}

export interface SpecialistOutput {
  specialist?: string;
  outcome: string;
  evidence?: string[];
  artifacts?: string[];
  raw?: string;
}

export interface DomainResult {
  /** Whether the domain boss honoured the layered machine handoff contract. */
  format: "structured" | "raw";
  brief: string;
  /** What chat shows in place of the brief and report, when those hold the team's own working. */
  chat?: string;
  recommendation?: DomainRecommendation;
  detailedReport: string;
  decisionsMade: string[];
  unresolvedQuestions: string[];
  risks: string[];
  evidence: string[];
  artifacts: string[];
  specialistOutputs: SpecialistOutput[];
  raw: string[];
  informationLossRisk: InformationLossRisk;
  /** Where the work stands, read from the reply once when it was judged (lib/work-state.ts); every surface reads this. */
  workState?: WorkState;
}

export interface DomainTransport {
  kind: "firstmate" | "native";
  requestId: string;
  externalId?: string;
  replyCursor?: string;
}

export type DomainMessageKind = "comment" | "correction" | "decision" | "priority_change" | "question" | "cancel";

export interface DomainMessage {
  id: string;
  kind: DomainMessageKind;
  body: string;
  /** Flyd's own note to the boss rather than George's wording; it carries his delegated authority for routine calls only. */
  from?: "flyd";
  at: string;
  deliveredAt?: string;
  externalId?: string;
}

export interface DomainSpecialistRun {
  role: string;
  jobId: string;
}

/** A model recorded as having run a piece of work, and the program it ran in when that is recorded too. */
export interface RunModel {
  model?: string;
  harness?: string;
}

export interface DomainRun {
  id: string;
  request: DomainRequest;
  owner: string;
  status: DomainRunStatus;
  createdAt: string;
  updatedAt: string;
  transport: DomainTransport;
  phase?: string;
  specialists?: DomainSpecialistRun[];
  /** What ran it, as recorded (a FirstMate task's own metadata, the design team's answering model); never a configured default. */
  models?: RunModel[];
  messages?: DomainMessage[];
  result?: DomainResult;
  failure?: string;
  /** When its staff's model first answered: the work is really under way (Design Mate). */
  startedAt?: string;
  /**
   * Why a handed-over note is still queued, in words George can read ("waiting for FirstMate to be running"); set only
   * while FirstMate is not running to take it, and cleared once it is (command/firstmate.ts).
   */
  waiting?: string;
  /** Legacy: why an older reply was once marked short of a handoff contract Flyd no longer applies. Cleared by the next reply. */
  incompleteReason?: string;
  /** When Flyd last asked the staff for a clear status; at most one such ask is open until a reply is read. */
  statusAskedAt?: string;
  /** What became of telling George this run's latest outcome (command/report.ts): the one record every reader uses. */
  report?: RunReport;
  /** Legacy, still written for one release: read `report` instead. */
  notified?: boolean;
  /** Legacy, still written for one release: read `report` (state "shown") instead. The line George was actually sent for this run and the decision behind it; absent when it was settled quietly or held. */
  told?: { line: string; decisionId: string };
  /** Bumped by every write (command/store.ts `mutateDomainRun`); absent on runs written before it. */
  revision?: number;
  /**
   * Why this run asks nothing of George any more (command/run-closure.ts): firstmate closed the task it was for, or
   * George himself said it is old or moot. Set once; every surface that would put the run to him reads it.
   */
  closedBy?: RunClosure;
}

export interface RunClosure {
  by: "firstmate" | "george";
  /** In plain words: "its task flyd-held-up-redesign was closed", or his own words. */
  reason: string;
  evidenceRefs: string[];
  at: string;
}

/**
 * Where telling George one outcome of a run has got to (command/report.ts):
 * due → reviewing → sending → shown, or quiet (nothing for him), screened (the notification gate kept it from him),
 * held → sending | withdrawn, owed → sending | gave_up.
 */
export type ReportState = "due" | "reviewing" | "quiet" | "held" | "sending" | "shown" | "screened" | "owed" | "gave_up" | "withdrawn";

export interface RunReport {
  state: ReportState;
  /** The run's status when this outcome settled: the report is about that outcome only. */
  status: DomainRunStatus;
  /** When the outcome settled (written with it); names this report among the run's later ones. */
  since: string;
  /** When it entered its current state. */
  at: string;
  /** Quiet because Flyd sent the work back to its boss: the boss's next reply is reviewed afresh, even if it says the same. */
  sentBack?: boolean;
  /** Reviews that failed before one could finish. */
  tries?: number;
  /** The delivery record's key (runtime/delivered.ts), once there is a line to tell. */
  key?: string;
  /** The line to tell, once there is one; the line he saw when shown. */
  line?: string;
  kind?: GeorgeKind;
  work?: string;
  evidenceRefs?: string[];
  decisionId?: string;
}

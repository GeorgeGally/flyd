import { randomUUID } from "node:crypto";
import { validateEnvelope } from "../../intelligence/context-envelope.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";
import { reportFromRun, unfitForHim } from "../../runtime/delivery.js";
import { plainLine } from "../../lib/reaches-george.js";
import { clipAtThought } from "../../lib/clip-text.js";
import { TEAMS } from "../../runtime/turn-plan.js";
import { sendRunMessage } from "../messages.js";
import { readDomainRun } from "../store.js";
import { judgeOperationalQuestion, operationalQuestionKey, type OperationalQuestion, type OperationalDisposition } from "./operational-judgment.js";
import { judgeRecovery, type RecoveryInput, type RecoveryDisposition } from "./recovery.js";
import { recordDslRollout } from "./decision-workflows/rollout-audit.js";
import { resolveStrategicQuestion, type StrategicDecision } from "./strategic-judgment.js";
import { cameBack, isAtWork } from "../run-state.js";
import { shownLine } from "../report.js";
import type { DomainRun } from "../types.js";
import { dispatchBrief, type Dispatch, type Dispatched, type SentBrief } from "./dispatch.js";
import { avoidDigest, avoidLines, originalBriefSourcesAuthorized, sealedBriefStillAuthorized, selectAvoid } from "./project-attempts.js";
import { askedAboutFlyd, intakeObjective, readRun, type Complete } from "./intake.js";
import { cosEnabled, listObjectives, mutateObjective, readObjective } from "./objectives.js";
import { noteTold, pullRequestOf, toldKindOf, toldWith } from "./told.js";
import { decisionSourceVersion, flushPendingCorrections, flushPendingDecision } from "./steer.js";
import { awaitsDecision, backTo, crewReadyReportId, isActive, isGone, isValid, maxActive, planFromBrief, planOf, planRequestId, releasable, requeue, sinks } from "./plan.js";
import { WAIT_ANSWERS, type Adaptation, type CosReport, type CosReportKind, type Objective, type PlannedRun, type RunBrief, type WaitKind } from "./types.js";
import type { VerifiedOutcome } from "./outcome.js";
import { LEADS, leadForWork, leaderReviewPrompt, entourageEnabled, type LeadId } from "../entourage/leads.js";
import { activeResponsibility, recordLeaderDecision } from "../entourage/responsibilities.js";
import { claimDecisionHandover, acknowledgeHandover, releaseHandoverClaim } from "../entourage/decisions.js";
import { recordEntourageChat } from "../../conversation-view/entourage-chat.js";

// The Chief of Staff's tick (on by default; FLYD_COS=0 rolls it back). Called from the command tick, and
// kicked at once by hand_off. For each objective it:
// - in intake: briefs it (one JSON query, kept on the objective) into a plan of runs;
// - working: reconciles runs a dead process left `dispatching` (by request id, never blindly), reviews each run that
//   settles (the executive review every run gets: a send-back stays with its boss), gives a failed run its one
//   alternative, releases queued runs whose dependencies are done while fewer than FLYD_COS_MAX_ACTIVE are active (a
//   join's brief written from its dependencies' results), and, once every run holds for the latest revision and the
//   result meets done_when, writes the one `cos.report` George is told.
// Intake that fails or is refused becomes a `blocked` report; it never fails silently. Every report that waits on George
// names its wait (`WaitKind`), and the wait offers only the answers that kind accepts (`WAIT_ANSWERS`).

export const COS_REPORT_SOURCE = "cos.report";
const COS_REPORT_SCHEMA = "cos.report.v1";
/** A process's claim on an objective's intake, or on a run it is dispatching; an older one (it died) is taken over. */
const CLAIM_LEASE_MS = 2 * 60_000;
/** How long a run whose hand-over can't be confirmed is looked for again before it becomes George's call. */
export const UNCONFIRMED_MS = 15 * 60_000;

export interface CosTickDeps {
  /** One JSON query: intake, a join's brief, and (unless `check` is given) the acceptance check. */
  complete?: Complete;
  /** The acceptance check, given the models that built the result: by default another family than theirs. */
  check?: (prompt: string, builtBy: string[]) => Promise<string>;
  /** An existing lead reviews qualitative fit before independent acceptance; injectable for tests. */
  leadReview?: (prompt: string, lead: LeadId) => Promise<string>;
  dispatch?: Dispatch;
  /** Fast, authority-vetted operational judgment, injectable for offline tests. */
  operationalJudge?: (question: OperationalQuestion) => Promise<OperationalDisposition>;
  /** Flyd's private higher-reasoning review for exceptional internal ambiguity. */
  strategicJudge?: (question: OperationalQuestion, reason: string) => Promise<StrategicDecision>;
  /** Bounded recovery judgment, injectable for offline tests. */
  recoveryJudge?: (input: RecoveryInput) => Promise<RecoveryDisposition>;
  /** The executive review of a settled run (scheduler.ts `decideRun`). */
  decide?: (run: DomainRun) => Promise<ExecutiveDecisionRecord>;
  /** Tells George a reviewed run's report (scheduler.ts `tellRun`). */
  tell?: (run: DomainRun, decision: ExecutiveDecisionRecord, key: string) => Promise<unknown>;
  /** Tells George a report with no run behind it: a refused intake, a background job's result. */
  say?: (report: CosReport) => Promise<unknown>;
  /** Passes a message on to a run (messages.ts `sendRunMessage`). */
  send?: typeof sendRunMessage;
  store?: IntelligenceEventStore;
  answerDir?: string;
  now?: () => Date;
}

function openStore(store?: IntelligenceEventStore): IntelligenceEventStore {
  return store ?? new IntelligenceEventStore(process.env.VITEST && !process.env.FLYD_DIR ? { path: ":memory:" } : {});
}

/** Records a report once, under its id. Returns false when it was recorded already. */
export function recordCosReport(report: CosReport, store: IntelligenceEventStore, now = new Date()): boolean {
  if (store.findByIdempotencyKey(COS_REPORT_SOURCE, report.id)) return false;
  const envelope = {
    pathKind: "interface" as const, kind: "observation" as const, sourceId: COS_REPORT_SOURCE,
    consent: { grantedAt: now.toISOString(), scopes: ["delivery"] }, retentionClass: "local_default" as const,
    payloadClassification: "operational" as const, provenance: `cos:${COS_REPORT_SCHEMA}`, idempotencyKey: report.id,
    correlationId: report.objectiveId, evidenceRefs: report.evidenceRefs, policyVersion: COS_REPORT_SCHEMA, payload: { report },
  };
  const validation = validateEnvelope(envelope, { consentLookup: store });
  if (!validation.ok) throw new Error(`cos.report rejected: ${validation.detail}`);
  store.append(envelope);
  return true;
}

/** The objective's reports, oldest first. */
export function cosReports(objectiveId: string, store: IntelligenceEventStore): CosReport[] {
  const erasedAt = store.latestTombstone("chat.cognition")?.erasedAt;
  const objective = erasedAt ? readObjective(objectiveId) : null;
  if (erasedAt && (!objective || (["chat", "view", "live"].includes(objective.origin.surface)
    && objective.createdAt <= erasedAt))) return [];
  return store.readSource(COS_REPORT_SOURCE)
    .map((event) => event.payload?.report as CosReport | undefined)
    .filter((report): report is CosReport => report?.objectiveId === objectiveId);
}

function plainReport(objective: Objective, kind: CosReportKind, outcome: string, key: string): CosReport {
  return { id: `${objective.id}:${key}`, objectiveId: objective.id, kind, outcome, detail: "", evidenceRefs: [`objective:${objective.id}`], shape: "words", artefacts: [], urgency: objective.urgency ?? "whenever" };
}

function shortWords(words: string): string {
  const line = words.replace(/\s+/g, " ").trim();
  return line.length > 60 ? clipAtThought(line, 60, 100).replace(/\.+$/, "") : line;
}

/** The objective's work in a few words, for a report's lead line. */
function workOf(objective: Objective): string {
  return shortWords(objective.brief?.outcome ?? objective.words);
}

/**
 * One report, recorded on the objective and told; nothing when it was told already. A report that leaves the objective
 * waiting on George records what it waits on (`wait`), so his reply resumes it; any other ends the wait.
 */
async function report(objective: Objective, made: CosReport, deps: CosTickDeps, store: IntelligenceEventStore, tell: () => Promise<unknown>, status: Objective["status"], wait?: { kind: WaitKind; question?: string; runId?: string; sourceVersion?: string }, answerNote?: string, finalOutcome?: VerifiedOutcome): Promise<void> {
  if (objective.reportIds.includes(made.id)) return;
  // A derived report is itself a copy of user-authored intent. Do not append
  // it to the separate event spine after the original chat was erased.
  if (objective.responsibilityId && !originalBriefSourcesAuthorized(objective, store)) return;
  const options = made.options?.length ? made.options : wait ? [...WAIT_ANSWERS[wait.kind]] : [];
  // A durable claim prevents concurrent schedulers from sending the same report.
  // The claim expires after process loss; retrying uses the same delivery key,
  // which the existing delivery ledger must deduplicate.
  const token = randomUUID();
  const now = deps.now?.() ?? new Date();
  let acquired = false;
  mutateObjective(objective.id, (current) => {
    if (!current || current.reportIds.includes(made.id)) return null;
    const pending = current.pendingReport;
    if (pending && pending.id === made.id && now.getTime() - Date.parse(pending.at) < CLAIM_LEASE_MS) return null;
    acquired = true;
    return { ...current, pendingReport: { id: made.id, token, at: now.toISOString() } };
  });
  if (!acquired) return;
  // Record the report before any external delivery, so a crash cannot erase
  // the fact that this outcome was selected.
  recordCosReport(made, store, now);
  const silentMeetingPrep = objective.origin.surface === "agenda" && objective.contextRefs.some((ref) => ref.startsWith("meeting-prep:"));
  const handover = !silentMeetingPrep && status === "needs_george" && wait
    ? claimDecisionHandover(objective, {
      kind: wait.kind, question: wait.question ?? made.outcome, options,
      reportId: made.id, ...(wait.runId ? { runId: wait.runId } : {}),
      ...(wait.sourceVersion ? { sourceVersion: wait.sourceVersion } : {}),
    }) : null;
  try {
    const answering = objective.answerTurn && objective.origin.turnId && objective.origin.sessionId && (status === "done" || status === "working");
    if (answering) {
      const refs = planOf(objective).filter((run) => run.ref).map((run) => run.ref!);
      const finished = status === "done";
      // A result that fell short is already said whole, as one thread, in its own outcome.
      const said = finished ? (made.kind === "blocked" ? made.outcome : await answerFrom(objective, refs.map((ref) => resultText(ref)).filter(Boolean).join("\n\n") || made.detail || made.outcome, deps)) : made.outcome;
      const { deliverDeferredAnswer } = await import("../../conversation-view/deferred-answer.js");
      deliverDeferredAnswer({ runId: finished ? refs.at(-1) ?? objective.id : `${objective.id}:${made.id}`, sessionId: objective.origin.sessionId!.replace(/^view:/, ""), turnId: objective.origin.turnId!, text: finished && answerNote ? `${said}\n\n${answerNote}` : said, at: now.toISOString() }, deps.answerDir);
    }
    const chatOnly = Boolean(objective.responsibilityId && !objective.answerTurn);
    if (chatOnly) {
      // Leaders never speak through Mac notifications or Activity cards. Flyd's
      // conversation owns the result/decision; unrelated worker chatter is silent.
      const relevant = (status === "done" || status === "needs_george") && (!handover || handover.notify)
        && originalBriefSourcesAuthorized(objective, store);
      if (relevant) {
        const sessionId = objective.origin.sessionId?.replace(/^view:/, "") || "conversation";
        const text = finalOutcome === "accepted_as_is" ? made.outcome + " (accepted as is; not independently verified)"
          : made.outcome;
        const saved = recordEntourageChat({
          reportId: made.id, objectiveId: objective.id, sessionId,
          briefRevision: objective.briefRevision ?? 0, kind: status === "needs_george" ? "decision" : "outcome",
          text, at: now.toISOString(),
        });
        // A standing responsibility without an originating window lands in Flyd's
        // general chat, not a separate notification or an invisible backstage log.
        // Source/brief authorization and report dedupe still gate the projection.
        void saved;
      }
    } else if (!silentMeetingPrep && (!answering || status !== "done") && (!handover || handover.notify)) {
      await tell();
    }
    if (handover?.token) acknowledgeHandover(handover.key, handover.token, now);
  } catch (error) {
    if (handover?.token) releaseHandoverClaim(handover.key, handover.token);
    // Keep the durable claim until its lease expires; then the same keyed
    // delivery is retried. Never mark a failed send as reported.
    throw error;
  }
  mutateObjective(objective.id, (current) => {
    if (!current || current.pendingReport?.token !== token) return null;
    const { waitingOn: _waiting, snooze: _snooze, ...rest } = current;
    const waiting = status === "needs_george" && wait
      ? { waitingOn: { reportId: made.id, kind: wait.kind, ...(wait.runId ? { runId: wait.runId } : {}), ...(wait.sourceVersion ? { sourceVersion: wait.sourceVersion } : {}), question: wait.question ?? made.outcome, ...(options.length ? { options } : {}), at: new Date().toISOString() } }
      : status === "needs_george" ? { ...(current.waitingOn ? { waitingOn: current.waitingOn } : {}), ...(current.snooze ? { snooze: current.snooze } : {}) } : {};
    return {
      ...rest, ...waiting, pendingReport: undefined, status: current.status === "cancelled" ? current.status : status,
      reportIds: current.reportIds.includes(made.id) ? current.reportIds : [...current.reportIds, made.id],
      ...(finalOutcome && status === "done" && (current.briefRevision ?? 0) === (objective.briefRevision ?? 0)
        ? { finalOutcome: { state: finalOutcome, reportId: made.id, briefRevision: current.briefRevision ?? 0, at: now.toISOString(), evidenceRefs: made.evidenceRefs } } : {}),
      ...toldWith(current, `report:${made.id}`, toldKindOf(made, status), made.outcome, now),
    };
  });
}

/** The result as George's answer: status lines dropped, then said briefly in Flyd's voice; the trimmed text when the rewrite fails. */
async function answerFrom(objective: Objective, raw: string, deps: CosTickDeps): Promise<string> {
  const trimmed = raw.split("\n").filter((line) => !/^\s*(?:status|run(?: id)?|team|owner)\s*[:\-]/i.test(line)).join("\n").trim().slice(0, 6000);
  try {
    const said = JSON.parse((await (deps.complete ?? defaultComplete)(`Say this result to George as the answer to his question, in a few plain sentences in Flyd's own first-person voice. Keep every fact, name and number; drop status lines, team names and process. Reply as JSON: {"answer": "..."}.\n\nHis question: ${objective.words}\n\nResult:\n${trimmed}`)).replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, unknown>;
    const answer = typeof said.answer === "string" ? said.answer.trim() : "";
    return answer || trimmed;
  } catch { return trimmed; }
}

/** The result as it came back, whole and plain: the latest leads, earlier results of the same request follow in the one message. */
async function heldResult(finals: PlannedRun[]): Promise<string> {
  const { listJobs } = await import("../../runtime/background-jobs.js");
  const jobs = finals.some((run) => run.ref?.startsWith("job:")) ? listJobs() : [];
  const crew = await crewTasks(finals);
  const thread = finals.flatMap((run) => [run.ref, ...[...(run.prior ?? [])].reverse()]).filter((ref): ref is string => Boolean(ref));
  const texts = thread.map((ref) => resultText(ref, jobs, crew)).filter(Boolean);
  if (!texts.length) return "";
  const [latest, ...earlier] = texts;
  return [latest, ...(earlier.length ? [`Earlier results of the same request:\n${earlier.join("\n\n---\n\n")}`] : [])].join("\n\n").slice(0, 6000);
}

/** The wait for work that couldn't start: his words brief it again — unless he asked about Flyd, which is never work and never asks him for more. */
function couldntStart(objective: Objective): string {
  if (askedAboutFlyd(objective.words)) return `I couldn't answer “${shortWords(objective.words)}”; no work was started for it.`;
  return `I couldn't get “${shortWords(objective.words)}” started; tell me a bit more and I'll set it going.`;
}

async function blocked(objective: Objective, reason: string, deps: CosTickDeps, store: IntelligenceEventStore, kind: "intake" | "retry", key: string, work?: string): Promise<void> {
  if (readObjective(objective.id)?.status === "cancelled") return;
  // One plain sentence: what happened, and the answers it takes. The reason stays on the record.
  const outcome = kind === "intake" ? couldntStart(objective) : `I couldn't hand over “${shortWords(work ?? objective.words)}”. Try another way, or drop it?`;
  const made = { ...plainReport(objective, "blocked", outcome, key), detail: reason, options: [...WAIT_ANSWERS[kind]] };
  await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "needs_george", { kind });
}

/** Under the objective's lock: the plan as it is now, changed; null writes nothing. The first write keeps an older objective's plan. */
function mutatePlan(id: string, change: (objective: Objective, plan: PlannedRun[]) => Partial<Objective> | null): Objective | null {
  let changed = false;
  const saved = mutateObjective(id, (current) => {
    if (!current) return null;
    const plan = planOf(current).map((run) => ({ ...run }));
    const next = change(current, plan);
    if (!next) return null;
    changed = true;
    return { ...current, plan, progressAt: new Date().toISOString(), ...next };
  });
  return changed ? saved : null;
}

/** One run of the plan changed in place; null leaves it. */
function changeRun(id: string, key: string, change: (run: PlannedRun, objective: Objective) => Partial<PlannedRun> | null, more?: (objective: Objective) => Partial<Objective>): Objective | null {
  return mutatePlan(id, (objective, plan) => {
    const index = plan.findIndex((run) => run.key === key);
    if (index < 0) return null;
    const next = change(plan[index]!, objective);
    if (!next) return null;
    plan[index] = { ...plan[index]!, ...next };
    return more ? more(objective) : {};
  });
}

function adaptation(run: string, action: Adaptation["action"], reason: string): Adaptation {
  return { run, at: new Date().toISOString(), action, reason };
}

/** A durable role is not permission to reanimate a revoked or cancelled checkpoint. */
function standingAuthorized(objective: Objective): boolean {
  if (!objective.responsibilityId) return true;
  const remit = activeResponsibility(objective.responsibilityId);
  if (!remit) return false;
  // Every remit-owned job must identify the exact user acceptance which
  // authorized it; unversioned legacy jobs fail closed after reassignment.
  if (!objective.standingAcceptanceId || remit.acceptanceId !== objective.standingAcceptanceId) return false;
  // A rollout rollback also blocks queued, not-yet-dispatched autonomous checks.
  if (objective.checkpointId && !entourageEnabled()) return false;
  if (!objective.checkpointId) return true;
  return Boolean(remit.checkpoints?.some((item) => item.id === objective.checkpointId && item.state === "queued"));
}

/** How long a wait for more words on work that never started stays open: after this it is closed, not asked again. */
export const INTAKE_WAIT_MS = 24 * 60 * 60_000;

/**
 * Intake failed. The first failure is released to be tried again on the next pass; the second closes the objective as
 * cancelled with `intakeFailed` on it — a record, never a card that waits on George. Nothing is told to him.
 */
function intakeFailed(id: string, reason: string, now: Date): void {
  mutateObjective(id, (current) => {
    if (!current || current.status !== "intake") return null;
    const { claim: _claim, ...rest } = current;
    const attempts = (current.intakeAttempts ?? 0) + 1;
    if (attempts < 2) return { ...rest, intakeAttempts: attempts };
    return { ...rest, intakeAttempts: attempts, status: "cancelled", intakeFailed: { at: now.toISOString(), reason, attempts } };
  });
}

async function intake(objective: Objective, deps: CosTickDeps, store: IntelligenceEventStore, now: Date): Promise<void> {
  // Claimed, so a second process ticking at once never briefs it as well.
  const claimed = mutateObjective(objective.id, (current) => {
    if (!current || current.status !== "intake") return null;
    if (current.claim && current.claim.pid !== process.pid && now.getTime() - Date.parse(current.claim.at) < CLAIM_LEASE_MS) return null;
    return { ...current, claim: { pid: process.pid, at: now.toISOString() } };
  });
  if (!claimed || claimed.claim?.pid !== process.pid || claimed.status !== "intake") return;
  if (!standingAuthorized(claimed)) return;
  let brief = claimed.brief;
  if (!brief) {
    const read = await intakeObjective(claimed, deps.complete ?? defaultComplete).catch((error: unknown) => ({ refused: error instanceof Error ? error.message : String(error) }));
    if ("refused" in read) return intakeFailed(claimed.id, read.refused, now);
    brief = read;
  }
  // Optional, bounded independent review before any domain work is dispatched.
  // It cannot grant permission or change the requested outcome; it only adds safe acceptance checks.
  const reviewed = process.env.FLYD_COS_PREFLIGHT === "1" && !claimed.preflight
    ? await (async () => {
      const { reviewCoSPlan } = await import("./preflight.js");
      const checker = deps.check ?? defaultCheck;
      const [{ quickModelChain, checkerModelChain }, { modelFamily }] = await Promise.all([
        import("../../lib/config.js"), import("../../runtime/model-routing.js"),
      ]);
      // An intake may have failed over. A checker is independently validated
      // only if its family differs from EVERY eligible intake model family.
      const possibleBuilders = quickModelChain();
      const independent = checkerModelChain(possibleBuilders, () => []).filter(model =>
        possibleBuilders.every(builder => modelFamily(builder) !== modelFamily(model)));
      return reviewCoSPlan(claimed, brief, prompt => independent.length
        ? checker(prompt, possibleBuilders)
        : Promise.reject(new Error("No independent checker family was configured; the preflight was not verified")), now);
    })()
    : null;
  if (reviewed?.receipt.status === "unavailable") {
    const explanation = "Independent pre-dispatch review was unavailable: " +
      reviewed.receipt.issues.join("; ").slice(0, 380);
    // When explicit preflight is enabled, never mark unavailable review as
    // passed and quietly dispatch a high-impact plan. One automatic retry
    // preserves autonomy; a second failure becomes a truthful blocked receipt.
    if ((claimed.intakeAttempts ?? 0) < 1) {
      intakeFailed(claimed.id, explanation, now);
    } else {
      mutateObjective(claimed.id, current => {
        if (!current || current.status !== "intake") return null;
        const { claim: _claim, ...rest } = current;
        return { ...rest, preflight: reviewed.receipt, status: "cancelled",
          intakeAttempts: (current.intakeAttempts ?? 0) + 1,
          intakeFailed: { at: now.toISOString(), reason: explanation,
            attempts: (current.intakeAttempts ?? 0) + 1 } };
      });
    }
    return;
  }
  if (reviewed?.receipt.status === "blocked") {
    mutateObjective(claimed.id, current => {
      if (!current || current.status !== "intake") return null;
      const { claim: _claim, ...rest } = current;
      return { ...rest, preflight: reviewed.receipt, status: "cancelled",
        intakeFailed: { at: now.toISOString(),
          reason: "Independent plan review blocked dispatch: " + reviewed.receipt.issues.join("; ").slice(0, 400),
          attempts: 1 } };
    });
    return;
  }
  const made = reviewed?.brief ?? brief;
  const owner = claimed.responsibilityId ? activeResponsibility(claimed.responsibilityId)?.leadId : undefined;
  const lead = owner ?? claimed.lead ?? (entourageEnabled() ? leadForWork(claimed.words, made) : undefined);
  mutateObjective(claimed.id, (current) => {
    if (!current || current.status !== "intake") return null;
    const { claim: _claim, ...rest } = current;
    return { ...rest, lead, brief: made,
      ...(reviewed ? { preflight: reviewed.receipt } : {}),
      ...planFromBrief({ brief: made, briefRevision: rest.briefRevision ?? 0 }), status: "working" };
  });
}

/** The brief a run is sent: its outcome with what the work before it found, his corrections, its earlier result and why it was redone. */
function sentBrief(objective: Objective, run: PlannedRun, found?: { synthesis: string; refs: string[] }): SentBrief {
  const plan = planOf(objective);
  const deps = (objective.after?.[run.key] ?? []).map((key) => plan.find((other) => other.key === key)).filter((other): other is PlannedRun => Boolean(other?.ref));
  const refs = [...deps.map((dep) => linkOf(dep.ref!)), ...(run.prior ?? []).map(linkOf)];
  const text = run.sent ?? [
    run.outcome,
    ...(found?.synthesis ? [`What the work before this found:\n${found.synthesis}`] : []),
    ...(found && found.refs.length > 1 ? [`Full results: ${found.refs.join(", ")}`] : []),
    ...(objective.corrections?.length ? [`George's corrections since he asked:\n${objective.corrections.map((item) => `- ${item.text}`).join("\n")}`] : []),
    ...(run.prior?.length ? ["Your earlier result is attached as prior work; keep what still holds."] : []),
    ...(run.failure ? [`Last attempt: ${run.failure}. Take that into account this time.`] : []),
    ...(run.avoid?.length ? [avoidLines(run.avoid).join("\n")] : []),
  ].join("\n\n");
  return {
    team: run.team, outcome: text, doneWhen: run.doneWhen, ...(run.project ? { project: run.project } : {}),
    ...(run.avoid?.length ? { avoid: run.avoid } : {}),
    decisions: objective.brief?.decisions ?? { comesBack: [], settledByPolicy: [] }, ...(refs.length ? { contextRefs: [...new Set(refs)] } : {}),
  };
}

function linkOf(ref: string): string {
  return ref.includes(":") ? ref : `domain-run:${ref}`;
}

/** A run's retained result as text: a domain run's layered result, a job's, or a crew task's summary. */
function resultText(ref: string, jobs?: Array<{ id: string; result?: string }>, crew?: Array<{ id: string; summary?: string; diffStat?: string }>): string {
  if (ref.startsWith("job:")) return jobs?.find((job) => job.id === ref.slice(4))?.result ?? "";
  if (ref.startsWith("crew:")) { const task = crew?.find((found) => found.id === ref.slice(5)); return [task?.summary, task?.diffStat].filter(Boolean).join("\n\n"); }
  const result = readDomainRun(ref)?.result;
  if (!result) return "";
  // Keep source references visible to CoS review and downstream briefs;
  // they are claims to inspect, not automatic proof of a successful effect.
  return [
    result.brief,
    ...((result.evidence ?? []).length ? [`Evidence references:\n${(result.evidence ?? []).slice(0, 24).join("\n")}`] : []),
    ...((result.artifacts ?? []).length ? [`Artifact references:\n${(result.artifacts ?? []).slice(0, 24).join("\n")}`] : []),
    result.detailedReport,
  ].filter((part) => part.trim()).join("\n\n");
}

/** Asks the executor where a run left `dispatching` stands, by its request id; one that can't answer leaves it `unknown`. */
async function reconcile(objective: Objective, run: PlannedRun, deps: CosTickDeps, store: IntelligenceEventStore): Promise<void> {
  if (!sealedBriefStillAuthorized(objective, run, store)) {
    // Might have reached the executor before the crash. Never replay stale
    // original bytes just to discover whether it started.
    await dispatched(objective.id, run.key, { unknown: "Sealed correction evidence was revoked; cannot safely replay" }, deps, store, true);
    return;
  }
  const answer = await (deps.dispatch ?? dispatchBrief)(objective, sentBrief(objective, run), planRequestId(objective.id, run), { replay: true })
    .catch((error: unknown): Dispatched => ({ unknown: error instanceof Error ? error.message : String(error) }));
  await dispatched(objective.id, run.key, answer, deps, store, true);
}

/** Records what the executor answered for a run: its receipt, `unknown`, or a refusal (a blocked report). */
async function dispatched(id: string, key: string, answer: Dispatched, deps: CosTickDeps, store: IntelligenceEventStore, reconciled = false): Promise<void> {
  if ("ref" in answer) {
    const ref = answer.ref;
    const recorded = changeRun(id, key, () => ({ state: "dispatched", ref, dispatching: undefined, unknownAt: undefined, ...(reconciled ? { reconciled: true } : {}) }), (objective) => {
      const runs = objective.runs.includes(ref) ? objective.runs : [...objective.runs, ref];
      // Found after all: a wait on whether it was handed over is over once nothing else is unconfirmed.
      const settled = objective.status === "needs_george" && objective.waitingOn?.kind === "unconfirmed" && !planOf(objective).some((run) => run.key !== key && run.state === "unknown");
      const began = planOf(objective).find((run) => run.key === key);
      const said = began ? toldWith(objective, `started:${key}:${began.attempt}`, began.attempt > 1 ? "again" : "started", `${began.attempt > 1 ? "Trying again" : "Started"}: ${shortWords(began.outcome)}`) : {};
      return settled ? { runs, status: backTo(objective), waitingOn: undefined, snooze: undefined, parked: undefined, ...said }
        : objective.parked?.reason.startsWith("Unconfirmed handoff") ? { runs, parked: undefined, ...said } : { runs, ...said };
    });
    // He cancelled while it was being sent: the run is stopped as well.
    const run = recorded?.status === "cancelled" && !ref.includes(":") ? readDomainRun(ref) : null;
    if (run) await (deps.send ?? sendRunMessage)({ run, kind: "cancel", body: "George cancelled this." }).catch(() => undefined);
    return;
  }
  if ("unknown" in answer) {
    // Never sent again on its own: each pass looks for it again, and past UNCONFIRMED_MS it is parked (`confirm`).
    changeRun(id, key, () => ({ state: "unknown", dispatching: undefined, failure: answer.unknown, unknownAt: new Date().toISOString() }));
    return;
  }
  const refused = changeRun(id, key, () => ({ state: "failed", dispatching: undefined, failure: answer.refused }));
  const run = refused && planOf(refused).find((found) => found.key === key);
  if (refused) await blocked(refused, answer.refused, deps, store, "retry", `dispatch:${key}:${run?.attempt ?? ""}`, run?.outcome);
}

/**
 * A run whose hand-over was never confirmed: looked for again by its request id each pass (never sent again on its
 * own), and once it has stayed unconfirmed for UNCONFIRMED_MS, it is parked with a truthful status.
 * A late receipt still unblocks the same objective, without ever blindly repeating an external effect.
 */
async function confirm(objective: Objective, run: PlannedRun, deps: CosTickDeps, store: IntelligenceEventStore, now: Date): Promise<void> {
  const answer: Dispatched = sealedBriefStillAuthorized(objective, run, store)
    ? await (deps.dispatch ?? dispatchBrief)(objective, sentBrief(objective, run), planRequestId(objective.id, run), { replay: true })
      .catch((error: unknown): Dispatched => ({ unknown: error instanceof Error ? error.message : String(error) }))
    : { unknown: "Sealed correction evidence was revoked; no replay permitted" };
  if ("ref" in answer) return dispatched(objective.id, run.key, answer, deps, store, true);
  const since = Date.parse(run.unknownAt ?? "");
  // Left unknown before the wait was bounded: the bound starts now.
  if (!Number.isFinite(since)) { changeRun(objective.id, run.key, (current) => current.state === "unknown" && !current.unknownAt ? { unknownAt: now.toISOString() } : null); return; }
  if (now.getTime() - since < UNCONFIRMED_MS) return;
  const current = readObjective(objective.id);
  if (!current || current.waitingOn || !["working", "needs_george"].includes(current.status)) return;
  const made: CosReport = { ...plainReport(current, "blocked", `I could not verify whether “${shortWords(run.outcome)}” was handed over, so I held it to avoid duplicating the action.`, `unconfirmed:${run.key}:${run.attempt}`), detail: run.failure ?? "" };
  await report(current, made, deps, store, async () => (deps.say ?? defaultSay)(made), "working");
  mutateObjective(current.id, (latest) => latest && ({
    ...latest, parked: { at: now.toISOString(), reason: "Unconfirmed handoff: do not resend without evidence" },
  }));
}


/** A dispatched run that has settled: reviewed once, then completed, re-briefed once, or raised with George. */
async function settle(objective: Objective, run: PlannedRun, deps: CosTickDeps, store: IntelligenceEventStore, decisions: Map<string, ExecutiveDecisionRecord>): Promise<void> {
  const ref = run.ref!;
  if (ref.startsWith("job:")) {
    const { listJobs } = await import("../../runtime/background-jobs.js");
    const job = listJobs().find((record) => record.id === ref.slice(4));
    if (!job || ["queued", "running", "verifying"].includes(job.status)) return;
    const key = `${ref}:${job.status}`;
    if (run.reviewed === key) return;
    if (job.status === "ok") return completed(objective, run, key);
    const why = job.status === "short" || job.status === "blocked" ? plainLine(job.unresolved?.[0] ?? /(?:short on|blocked on): (.+?)\.?\s*$/.exec(job.result ?? "")?.[1] ?? "") : "";
    // A one-off job may have acted outside (booked, sent, bought): it is never run again on its own.
    return failed(objective, run, key, why, job.result ?? job.lastError ?? "", deps, store, false);
  }
  // Older crew tasks deliver their own notices; new objective-owned tasks report through the CoS.
  // A crew run is never sent again on its own after failure.
  if (ref.startsWith("crew:")) {
    const { readTask } = await import("../../crew/crew.js");
    const task = readTask(ref.slice(5));
    if (!task || task.status === "running" || task.status === "verifying") return;
    const key = `${ref}:${task.status}`;
    if (run.reviewed === key) return;
    if (task.status === "ready" && task.objectiveId === objective.id) {
      const outcome = `${shortWords(run.outcome)} is ready for your /land; it has not been merged yet.`;
      const made = { ...plainReport(objective, "decision", outcome, key), id: crewReadyReportId(objective.id, ref), detail: task.summary ?? "", evidenceRefs: [linkOf(ref)] };
      await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "needs_george", { kind: "run", question: outcome });
      if (readObjective(objective.id)?.reportIds.includes(made.id)) changeRun(objective.id, run.key, () => ({ reviewed: key }));
      return;
    }
    if (task.status === "ready" || task.status === "landed") return completed(objective, run, key);
    if (task.status === "discarded") { changeRun(objective.id, run.key, () => ({ state: "cancelled", reviewed: key })); return; }
    return failed(objective, run, key, plainLine(task.failure ?? ""), task.summary ?? task.failure ?? "", deps, store, false);
  }
  const domain = readDomainRun(ref);
  if (!domain) return;
  if (domain.status === "cancelled") { changeRun(objective.id, run.key, () => ({ state: "cancelled" })); return; }
  if (!domain.result || !cameBack(domain.status)) {
    // Back at work after his decision: the objective is working again unless something else still waits on him.
    if (isAtWork(domain.status) && run.reviewed?.includes(":needs_decision:")) {
      changeRun(objective.id, run.key, () => ({ reviewed: undefined }), (current) => (
        current.status === "needs_george" && !planOf(current).some((other) => other.state === "failed") && !awaitsDecision(current)
          ? { status: "working", waitingOn: undefined, snooze: undefined } : {}
      ));
    }
    return;
  }
  const key = `${ref}:${domain.status}:${domain.updatedAt}`;
  if (run.reviewed === key) return;
  // Overtaken by a correction: kept as prior work and run again, never reviewed or delivered.
  if (domain.status === "completed" && run.validFor !== (objective.briefRevision ?? 0)) return completed(objective, run, key);
  // Told already (before a restart could record it): recorded as told, never said again.
  // Only a line he was shown counts (command/report.ts): a screened or held one was never his.
  const shown = shownLine(domain);
  const told = shown ? { line: shown } : null;
  const decision = told ? null : await (deps.decide ?? defaultDecide)(domain);
  // Sent back to its boss: it stays working, and the boss's next reply is reviewed afresh.
  if (decision?.action && decision.verification.status === "verified") return;
  // A domain's needs_decision is NOT evidence that George must decide. CoS
  // first attempts a grounded, authorized internal answer or investigation.
  // A model's disposition is never an execution grant, and unknown outward
  // effects are not retried here. Exact delivered messages are idempotent.
  if (domain.status === "needs_decision" && !told) {
    const question: OperationalQuestion = {
      domain: run.team,
      goal: objective.brief?.outcome ?? objective.words,
      question: decision?.disposition === "ask_george" ? decision.question : domain.result?.unresolvedQuestions[0] ?? domain.result?.brief ?? "",
      options: decision?.disposition === "ask_george" ? decision.options : [],
      ...(decision?.disposition === "ask_george" && decision.recommendation.option ? { recommendation: decision.recommendation.option } : {}),
      evidenceRefs: decision?.evidenceRefs ?? [],
    };
    const currentQuestionKey = operationalQuestionKey(question);
    const resolution = await (deps.operationalJudge ?? judgeOperationalQuestion)({
      ...question,
      previousResolution: run.operationalQuestionId === currentQuestionKey,
    });
    const strategic = resolution.kind === "reason"
      ? await (deps.strategicJudge ?? resolveStrategicQuestion)(question, resolution.reason)
      : undefined;
    const internal = resolution.kind === "internal" ? resolution : strategic?.kind === "internal" ? strategic : null;
    if (internal) {
      const sent = await (deps.send ?? sendRunMessage)({ run: domain, kind: "decision", from: "flyd", body: internal.message })
        .catch(() => ({ delivered: false, run: undefined }));
      if (sent.delivered) {
        changeRun(objective.id, run.key, () => ({
          operationalQuestionId: currentQuestionKey,
          reviewed: `${ref}:${domain.status}:${sent.run?.updatedAt ?? domain.updatedAt}`,
        }), (current) => toldWith(current, `question:${key}:${run.attempt}:${currentQuestionKey}`, "review", `${shortWords(run.outcome)}: the team asked ${shortWords(question.question) || "a question"}. I answered it myself and sent it back to carry on.`));
        return;
      }
      // A failed send is retried by its stable message ID, not as user approval.
      return;
    }
    if (strategic?.kind === "hold") {
      // A failed private reasoning attempt does not become a technical
      // implementation decision for George. Keep the objective inspectable.
      const made = { ...plainReport(objective, "blocked",
        `I could not safely resolve “${shortWords(question.question)}”.`,
        `strategic:${currentQuestionKey}`), detail: strategic.reason };
      changeRun(objective.id, run.key, () => ({ reviewed: key }));
      await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "working");
      mutateObjective(objective.id, (current) => current && ({
        ...current, parked: { at: new Date().toISOString(), reason: strategic.reason },
      }));
      return;
    }
  }
  if (decision) decisions.set(ref, decision);
  if (domain.status === "completed") {
    const pull = run.validFor === (objective.briefRevision ?? 0) ? pullRequestOf(resultText(ref)) : undefined;
    if (pull) noteTold(objective.id, `ready:${pull}`, "ready", `Ready: ${shortWords(run.outcome)}, ${pull}`);
    return completed(objective, run, key);
  }
  if (domain.status === "failed") return failed(objective, run, key, plainLine(domain.failure ?? domain.result.brief ?? ""), domain.result.brief, deps, store, true);
  // A call only he can make: told now, while the rest of the objective carries on.
  const id = `${objective.id}:${key}`;
  const made = told ? { ...plainReport(objective, "decision", told.line, ""), id, evidenceRefs: [`domain-run:${ref}`] } : runReport(objective, domain, decision!, id);
  await report(objective, made, deps, store, async () => told ? undefined : (deps.tell ?? defaultTell)(domain, decision!, `cos:${id}`), "needs_george", { kind: "run", runId: domain.id, sourceVersion: decisionSourceVersion(domain) });
  changeRun(objective.id, run.key, (current) => current.reviewed === run.reviewed ? { reviewed: key } : null);
}

function runReport(objective: Objective, run: DomainRun, decision: ExecutiveDecisionRecord, id: string): CosReport {
  const shaped = reportFromRun(run, decision);
  return {
    id, objectiveId: objective.id, kind: shaped.kind, outcome: shaped.outcome, detail: shaped.detail,
    ...(shaped.recommendation ? { recommendation: shaped.recommendation } : {}), ...(shaped.options?.length ? { options: shaped.options } : {}),
    evidenceRefs: [`domain-run:${run.id}`, ...decision.evidenceRefs], shape: shaped.shape, artefacts: shaped.artefacts, urgency: objective.urgency ?? shaped.urgency,
  };
}

/** A completed run: kept as done, or, when a correction overtook it, kept as prior work and run again; never delivered stale. */
function completed(objective: Objective, run: PlannedRun, key: string): void {
  changeRun(objective.id, run.key, (current, now) => current.validFor === (now.briefRevision ?? 0) ? { state: "completed", reviewed: key } : requeue(current));
}

/**
 * Recovery is an executive judgment, not an arbitrary "second failure → George"
 * rule. No possible outward effect or one-off job is retried blindly.
 * When exhausted, preserve a truthful blocked result and park the objective;
 * never ask George to pick a debugging tactic.
 */
async function failed(objective: Objective, run: PlannedRun, key: string, why: string, detail: string, deps: CosTickDeps, store: IntelligenceEventStore, retryable: boolean): Promise<void> {
  const reason = why && !unfitForHim(why).length ? why : "";
  const recoveryInput: RecoveryInput = {
    objective, run,
    failure: reason || "A team could not finish the work.",
    retryable,
    effectKnownInternal: retryable && !run.ref?.includes(":"),
  };
  const recovery = deps.recoveryJudge
    ? await deps.recoveryJudge(recoveryInput)
    : await judgeRecovery(recoveryInput, {
        store,
        onDslResult: (mode, candidate, comparison) => {
          // Observable rollout with zero raw source/model content. Telemetry
          // must never turn a safe CoS judgment into an error.
          try { recordDslRollout(store, recoveryInput, mode, candidate, comparison); }
          catch { /* audit failures cannot authorize an effect */ }
        },
        current: () => {
          const latest = readObjective(objective.id);
          const currentRun = latest && planOf(latest).find((entry) => entry.key === run.key);
          return Boolean(latest && currentRun &&
            (latest.briefRevision ?? 0) === (objective.briefRevision ?? 0) &&
            currentRun.attempt === run.attempt && currentRun.state === run.state &&
            ["working", "needs_george"].includes(latest.status));
        },
      });
  // The objective or run may have changed while System-1 was deciding.
  // Never apply an old decision to a corrected brief.
  const latest = readObjective(objective.id);
  const currentRun = latest && planOf(latest).find((candidate) => candidate.key === run.key);
  if (!latest || !currentRun ||
      (latest.briefRevision ?? 0) !== (objective.briefRevision ?? 0) ||
      currentRun.attempt !== run.attempt || currentRun.state !== run.state) return;
  if (recovery.action === "rebrief") {
    changeRun(objective.id, run.key,
      (current) => current.reviewed === key ? null : requeue(current, {
        adapted: true,
        failure: recovery.reason + (reason ? " Last failure: " + reason : ""),
      }),
      (current) => ({
        adaptations: [...(current.adaptations ?? []), adaptation(run.key, "rebrief", recovery.reason)],
        ...toldWith(current, `rebrief:${key}:${run.attempt}`, "review", `${shortWords(run.outcome)} didn't work the first time${reason ? `: ${reason}` : ""}. I'm trying another way.`),
      }));
    return;
  }
  const work = shortWords(run.outcome);
  const outcome = reason ? `${work} could not be completed: ${reason}.` : `${work} could not be completed.`;
  const made: CosReport = {
    ...plainReport(objective, "blocked", outcome, key), detail,
    evidenceRefs: run.ref ? [linkOf(run.ref)] : [],
  };
  changeRun(objective.id, run.key, () => ({ state: "failed", reviewed: key }));
  // The result remains inspectable in Jobs. There is no "Try another way?"
  // prompt: the safe recovery budget is exhausted, not George's judgment.
  await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "working");
  mutateObjective(objective.id, (current) => current && ({
    ...current, parked: { at: new Date().toISOString(), reason: recovery.reason, failure: true },
  }));
}

/** Runs dispatched and not yet settled, across every open objective. */
function activeNow(): number {
  return listObjectives().filter((objective) => OPEN.has(objective.status)).flatMap(planOf).filter(isActive).length;
}

const OPEN = new Set<Objective["status"]>(["intake", "working", "needs_george"]);

/** What the work a run waits on found: a join's synthesis (or one dependency's result), links to each, and what the join changed. */
interface Found { synthesis: string; refs: string[]; cancel: Array<{ key: string; reason: string }>; add: RunBrief[] }

export function joinPrompt(objective: Objective, run: PlannedRun, results: Array<{ run: PlannedRun; text: string }>, queued: PlannedRun[]): string {
  return [
    "You are Flyd's Chief of Staff, writing the brief for the next step of George's work from the results of the steps it waits on.",
    `George's exact words: ${objective.words}`,
    `This step (${run.team}): ${run.outcome}`,
    `Done when: ${run.doneWhen.join("; ")}`,
    "",
    "Results it builds on:",
    ...results.map(({ run: dep, text }) => `--- ${dep.key} (${dep.team}): ${dep.outcome}\n${text.slice(0, 4_000) || "(no written result)"}`),
    ...(queued.length ? ["", "Steps queued but not started:", ...queued.map((other) => `- ${other.key} (${other.team}): ${other.outcome}`)] : []),
    "",
    "brief: what this step needs from those results, short and concrete, in his terms. cancel: queued steps these results make pointless (none is usual). then: steps that should follow this one now that the results are in (none is usual).",
    'Return JSON only: {"brief":"...","cancel":[{"id":"...","reason":"..."}],"then":[{"team":"coding|knowledge|creative|life","outcome":"...","done_when":["..."]}]}',
  ].join("\n");
}

/**
 * What the work a run waits on found. One dependency: its retained result. Several: a join, written in one query from
 * their retained results; when that can't be written, their own results stand in, so a model outage never stalls it.
 */
async function foundBefore(objective: Objective, run: PlannedRun, deps: CosTickDeps): Promise<Found | undefined> {
  const plan = planOf(objective);
  const depKeys = objective.after?.[run.key] ?? [];
  if (!depKeys.length) return undefined;
  const { listJobs } = await import("../../runtime/background-jobs.js");
  const jobs = depKeys.some((key) => plan.find((found) => found.key === key)?.ref?.startsWith("job:")) ? listJobs() : [];
  const crew = await crewTasks(depKeys.flatMap((key) => plan.filter((found) => found.key === key)));
  const results = depKeys.map((key) => plan.find((found) => found.key === key)!).map((dep) => ({ run: dep, text: resultText(dep.ref!, jobs, crew) }));
  const refs = results.map(({ run: dep }) => linkOf(dep.ref!));
  const own = results.map(({ run: dep, text }) => results.length > 1 ? `${dep.outcome}: ${text.slice(0, 1_500)}` : text.slice(0, 4_000)).join("\n\n");
  if (results.length === 1) return { synthesis: own, refs, cancel: [], add: [] };
  const queued = plan.filter((other) => other.state === "queued" && other.key !== run.key && !depKeys.includes(other.key));
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse((await (deps.complete ?? defaultComplete)(joinPrompt(objective, run, results, queued))).replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, unknown>;
  } catch {
    // Their own results stand in for the synthesis.
  }
  const synthesis = String(parsed.brief ?? "").trim();
  if (!synthesis) return { synthesis: own, refs, cancel: [], add: [] };
  const cancel = (Array.isArray(parsed.cancel) ? parsed.cancel : []).flatMap((item) => {
    const given = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const key = String(given.id ?? "");
    return queued.some((other) => other.key === key) ? [{ key, reason: String(given.reason ?? "").trim() || "the joined results made it pointless" }] : [];
  });
  const project = objective.brief?.project ?? {};
  let next = plan.length;
  const add = (Array.isArray(parsed.then) ? parsed.then : []).slice(0, 3).flatMap((item) => {
    const read = readRun((item && typeof item === "object" ? item : {}) as Record<string, unknown>, `r${next + 1}`, [run.key], project);
    if ("refused" in read || !Object.hasOwn(TEAMS, read.team)) return [];
    next += 1;
    return [read];
  });
  return { synthesis, refs, cancel, add };
}

/**
 * FirstMate-style supervision at the CoS/domain boundary: a domain saying
 * "completed" is not yet evidence that its result is safe to build on.
 * Check each upstream result against that *run's* doneWhen before releasing
 * a dependent run. The receipt lives on the existing planned run and is
 * fenced by its reviewed result identity, not in a second orchestration store.
 */
async function verifiedDependencies(objective: Objective, candidate: PlannedRun, deps: CosTickDeps, store: IntelligenceEventStore, now: Date): Promise<boolean> {
  for (const key of objective.after?.[candidate.key] ?? []) {
    const latest = readObjective(objective.id);
    if (!latest || !["working", "needs_george"].includes(latest.status)) return false;
    const upstream = planOf(latest).find((run) => run.key === key);
    if (!upstream || !isValid(upstream, latest) || !upstream.reviewed) return false;
    const previous = upstream.dependencyAcceptance?.reviewed === upstream.reviewed
      ? upstream.dependencyAcceptance : undefined;
    if (previous?.status === "accepted") continue;
    if (previous?.status === "rejected") return false;
    // One bounded, delayed recheck after a verifier outage, never every scheduler tick.
    if (previous?.status === "unknown" && (previous.attempts ?? 1) >= 2) return false;
    if (previous?.status === "unknown" && Number.isFinite(Date.parse(previous.checkedAt ?? "")) &&
        now.getTime() - Date.parse(previous.checkedAt!) < 10 * 60_000) return false;
    const scoped: Objective = {
      ...latest,
      ...(latest.brief ? { brief: { ...latest.brief, outcome: upstream.outcome, doneWhen: upstream.doneWhen } } : {}),
    };
    const verdict = await accept(scoped, [upstream], deps);
    const receipt = {
      reviewed: upstream.reviewed,
      status: !verdict.checked ? "unknown" as const : verdict.met ? "accepted" as const : "rejected" as const,
      ...(verdict.missing ? { missing: verdict.missing } : {}),
      checkedAt: now.toISOString(),
      attempts: (previous?.attempts ?? 0) + 1,
    };
    let recorded = false;
    mutatePlan(objective.id, (current, plan) => {
      const run = plan.find((entry) => entry.key === key);
      if (!run || run.state !== "completed" || !run.reviewed ||
          run.reviewed !== upstream.reviewed || run.validFor !== (current.briefRevision ?? 0)) return null;
      run.dependencyAcceptance = receipt;
      recorded = true;
      return {};
    });
    if (!recorded) return false;
    if (!verdict.checked) {
      // No duplicate work and no fabricated success when the reviewer is down.
      mutateObjective(objective.id, (current) => current && !current.parked
        ? { ...current, parked: { at: new Date().toISOString(), reason: "I cannot yet verify a prerequisite for the next team." } }
        : null);
      return false;
    }
    if (verdict.met && previous?.status === "unknown") {
      mutateObjective(objective.id, (current) => current?.parked?.reason === "I cannot yet verify a prerequisite for the next team."
        ? { ...current, parked: undefined } : null);
    }
    if (!verdict.met) {
      // The ordinary CoS recovery policy owns bounded rebriefing and parking.
      await failed(latest, upstream, upstream.reviewed, verdict.missing || "A prerequisite did not meet its acceptance criteria.", "", deps, store, !upstream.ref?.includes(":"));
      return false;
    }
  }
  return true;
}

/** Dispatches queued runs whose dependencies are done, while fewer than the limit are active. Each by its own request id. */
async function release(id: string, deps: CosTickDeps, store: IntelligenceEventStore, now: Date): Promise<void> {
  const initial = readObjective(id);
  if (!initial || !standingAuthorized(initial)) return;
  for (const candidate of releasable(initial)) {
    const objective = readObjective(id);
    if (!objective || !["working", "needs_george"].includes(objective.status)) return;
    if (activeNow() >= maxActive()) return;
    if (!(await verifiedDependencies(objective, candidate, deps, store, now))) continue;
    const join = await foundBefore(readObjective(id) ?? objective, candidate, deps);
    // Written `dispatching` before the executor is called, with the brief it is sent: a restart replays exactly this.
    const claimed = mutatePlan(id, (current, plan) => {
      const run = plan.find((found) => found.key === candidate.key);
      if (!run || run.state !== "queued" || !["working", "needs_george"].includes(current.status)) return null;
      const byKey = new Map(plan.map((entry) => [entry.key, entry]));
      if (!(current.after?.[run.key] ?? []).every((key) => {
        const parent = byKey.get(key);
        return Boolean(parent && isValid(parent, current) &&
          parent.reviewed && parent.dependencyAcceptance?.reviewed === parent.reviewed &&
          parent.dependencyAcceptance.status === "accepted");
      })) return null;
      const attempt = run.attempt + 1;
      // Revalidate at the actual outbound boundary. An erasure or changed
      // instruction between intake and release cannot leak a stale avoid.
      const effectiveAvoid = run.project && process.env.FLYD_PROJECT_ATTEMPTS !== "0"
        ? selectAvoid(run.project, store) : [];
      Object.assign(run, { state: "dispatching", attempt, avoid: effectiveAvoid,
        dispatching: { pid: process.pid, at: now.toISOString() }, validFor: current.briefRevision ?? 0 });
      run.sent = sentBrief(current, { ...run, sent: undefined }, join).outcome;
      run.avoidDigest = avoidDigest(run.avoid ?? []);
      const adaptations = [...(current.adaptations ?? [])];
      for (const cut of join?.cancel ?? []) {
        const other = plan.find((found) => found.key === cut.key);
        if (other?.state !== "queued") continue;
        other.state = "cancelled";
        adaptations.push(adaptation(cut.key, "cancel", cut.reason));
      }
      const after = { ...(current.after ?? {}) };
      for (const added of join?.add ?? []) {
        if (plan.some((found) => found.key === added.key)) continue;
        const { after: waits, ...rest } = added;
        plan.push({ ...rest, state: "queued", attempt: 0, validFor: current.briefRevision ?? 0 });
        after[added.key] = waits;
        adaptations.push(adaptation(added.key, "add", `Added after the results it waits on came in: ${added.outcome}`));
      }
      return { adaptations, after };
    });
    const run = claimed && planOf(claimed).find((found) => found.key === candidate.key);
    if (!claimed || !run || run.state !== "dispatching" || run.dispatching?.pid !== process.pid) continue;
    if (!standingAuthorized(claimed)) {
      changeRun(id, run.key, (current) => current.state === "dispatching" && current.dispatching?.pid === process.pid
        ? { state: "queued", dispatching: undefined } : null);
      continue;
    }
    if (!sealedBriefStillAuthorized(claimed, run, store)) {
      if (!originalBriefSourcesAuthorized(claimed, store)) {
        // Chat/request consent was erased. Never loop this request through
        // requeue, even after dropping all optional learned negatives.
        changeRun(id, run.key, current => current.state === "dispatching" &&
          current.attempt === run.attempt && current.dispatching?.pid === process.pid
          ? { state: "failed", dispatching: undefined, failure: "Original request evidence was erased; no dispatch authorized" }
          : null, () => ({ parked: { at: now.toISOString(),
            reason: "Original request was erased; require fresh user authority to dispatch" } }));
      } else {
        // Only a derived avoid was withdrawn. This attempt never left the
        // process, so a later tick can safely create a fresh request ID.
        changeRun(id, run.key, current => current.state === "dispatching" &&
          current.attempt === run.attempt && current.dispatching?.pid === process.pid
          ? { state: "queued", sent: undefined, avoid: [], avoidDigest: undefined, dispatching: undefined }
          : null);
      }
      continue;
    }
    let answer: Dispatched;
    try {
      answer = await (deps.dispatch ?? dispatchBrief)(claimed, sentBrief(claimed, run), planRequestId(id, run));
    } catch {
      // Whether it reached the team is unknown: left `dispatching`, the next pass reconciles it by request id.
      continue;
    }
    await dispatched(id, run.key, answer, deps, store);
  }
}

export function acceptancePrompt(objective: Objective, finals: Array<{ run: PlannedRun; text: string }>): string {
  return [
    "You are Flyd's Chief of Staff. Before George hears his work is done, check the finished result against what done means.",
    `George's exact words: ${objective.words}`,
    `The outcome: ${objective.brief?.outcome ?? objective.words}`,
    `Done when: ${(objective.brief?.doneWhen ?? []).join("; ")}`,
    ...(objective.lead ? [`Accountable leader: ${LEADS[objective.lead].name}. Their standards: ${LEADS[objective.lead].standards.join("; ")}. Leader judgment is not independent proof.`] : []),
    ...(objective.corrections?.length ? [`His corrections since: ${objective.corrections.map((item) => item.text).join("; ")}`] : []),
    "",
    "A worker saying done, a plausible summary, or an unverified reference is not independent proof. Judge each criterion against the concrete result and supporting evidence; if missing or contradictory, return met:false.",
    "The finished result:",
    ...finals.map(({ run, text }) => `--- ${run.team}: ${run.outcome}\n${text.slice(0, 6_000) || "(no written result)"}`),
    "",
    'Return JSON only: {"met":true|false,"missing":"what is still missing, in his terms, when not met"}',
  ].join("\n");
}

/**
 * Whether the finished result meets done_when. A reply that can't be read is asked once more; still unreadable, the
 * result is not counted as met: it is unchecked (`checked: false`), and CoS retries once before holding it as unverified.
 */
async function accept(objective: Objective, finals: PlannedRun[], deps: CosTickDeps): Promise<{ met: boolean; missing: string; checked: boolean }> {
  const { listJobs } = await import("../../runtime/background-jobs.js");
  const jobs = finals.some((run) => run.ref?.startsWith("job:")) ? listJobs() : [];
  const crew = await crewTasks(finals);
  const prompt = acceptancePrompt(objective, finals.map((run) => ({ run, text: resultText(run.ref!, jobs, crew) })));
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const parsed = JSON.parse((deps.check ? await deps.check(prompt, await builders(finals)) : deps.complete ? await deps.complete(prompt) : await defaultCheck(prompt, await builders(finals))).replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, unknown>;
      if (typeof parsed.met === "boolean") return { met: parsed.met, missing: plainLine(String(parsed.missing ?? "")), checked: true };
    } catch {
      // Unreadable or failed: asked once more below.
    }
  }
  return { met: false, missing: "", checked: false };
}

/** Existing domain leader's own professional judgment, retained with the source revision. */
async function reviewWithLead(objective: Objective, finals: PlannedRun[], reportId: string, deps: CosTickDeps, now: Date):
  Promise<NonNullable<Objective["leaderReview"]> | null> {
  if (!entourageEnabled() || !objective.responsibilityId || !objective.lead) return null;
  const previous = objective.leaderReview;
  if (previous?.checked && previous.reportId === reportId && previous.briefRevision === (objective.briefRevision ?? 0) && previous.lead === objective.lead) return previous;
  const jobs = finals.some((run) => run.ref?.startsWith("job:")) ? (await import("../../runtime/background-jobs.js")).listJobs() : [];
  const crew = await crewTasks(finals);
  const prompt = leaderReviewPrompt(objective.lead, objective.brief?.outcome ?? objective.words,
    objective.brief?.doneWhen ?? [], finals.map((run) => resultText(run.ref!, jobs, crew)));
  let checked = false;
  let met = false;
  let missing = "";
  let decision = "";
  try {
    const raw = await (deps.leadReview ? deps.leadReview(prompt, objective.lead) : (deps.complete ?? defaultComplete)(prompt));
    const parsed = JSON.parse(raw.replace(/^`{3}(?:json)?\s*|\s*`{3}$/g, "")) as Record<string, unknown>;
    if (typeof parsed.met === "boolean") {
      checked = true; met = parsed.met; missing = plainLine(String(parsed.missing ?? "")).slice(0, 400);
      decision = plainLine(String(parsed.decision ?? "")).slice(0, 500);
    }
  } catch { /* Unavailable judgment never becomes an invented approval. */ }
  const current: NonNullable<Objective["leaderReview"]> = {
    reportId, briefRevision: objective.briefRevision ?? 0, lead: objective.lead, met, checked,
    missing, decision, at: now.toISOString(),
  };
  mutateObjective(objective.id, (record) => record && record.briefRevision === current.briefRevision
    && ["working", "needs_george"].includes(record.status) ? { ...record, leaderReview: current } : null);
  if (checked && objective.responsibilityId) recordLeaderDecision(objective.responsibilityId, objective.id,
    decision || (met ? "Accepted the specialist result for independent verification." : "Rejected the specialist result: " + missing), { reportId });
  return current;
}

/**
 * The one delivery: only once every run holds for the latest revision (the delivery rule, in code), and the result
 * meets done_when. Short of it, the final run gets its one alternative; after that, George gets one decision.
 */
async function finish(id: string, deps: CosTickDeps, store: IntelligenceEventStore, decisions: Map<string, ExecutiveDecisionRecord>, now: Date): Promise<void> {
  const objective = readObjective(id);
  if (!objective || !["working", "needs_george"].includes(objective.status)) return;
  const plan = planOf(objective);
  const live = plan.filter((run) => !isGone(run));
  // Every run dropped or cancelled (the crew task he discarded, say): nothing is left to deliver.
  if (!live.length && plan.length) { mutateObjective(id, (current) => current && ["working", "needs_george"].includes(current.status) ? { ...current, status: "cancelled", waitingOn: undefined, snooze: undefined } : null); return; }
  if (!live.length || !live.every((run) => isValid(run, objective))) return;
  const finals = sinks(objective);
  const reportId = `${id}:${finals.map((run) => run.reviewed).join("+")}`;
  const finalsKey = finals.map((run) => run.reviewed).join("+");
  const shortKey = `short:${finalsKey}`;
  if (objective.reportIds.includes(reportId)) return;
  const retry = objective.verificationRetry?.reportId === reportId ? objective.verificationRetry : undefined;
  if (retry && (retry.attempts >= 2 || now.getTime() < Date.parse(retry.after))) return;
  // He took a result that fell short as it is: delivered without asking the check again.
  const taken = objective.takenAsIs === finalsKey;
  if (!taken && objective.reportIds.includes(`${id}:${shortKey}`)) return;
  const leader = taken ? null : await reviewWithLead(objective, finals, reportId, deps, now);
  const verdict = taken ? { met: true, missing: "", checked: true }
    : leader && !leader.checked ? { met: false, missing: "", checked: false }
    : leader && !leader.met ? { met: false, missing: leader.missing || "The accountable leader rejected the quality of the result", checked: true }
    : await accept(objective, finals, deps);
  if (!verdict.checked) {
    // The model checker itself may be temporarily down. Give it one later
    // chance, without hammering it on every 15-second CoS tick or bothering
    // George with an internal verifier outage.
    if ((retry?.attempts ?? 0) < 1) {
      mutateObjective(id, (current) => current && ["working", "needs_george"].includes(current.status)
        ? { ...current, verificationRetry: { reportId, attempts: 1, after: new Date(now.getTime() + 5 * 60_000).toISOString() } }
        : null);
      return;
    }
    // Twice unreadable is a retained, inspectable *unverified* outcome, not done.
    mutateObjective(id, (current) => current && current.verificationRetry?.reportId === reportId
      ? { ...current, verificationRetry: { reportId, attempts: 2, after: now.toISOString() } }
      : null);
    const { listJobs } = await import("../../runtime/background-jobs.js");
    const jobs = finals.some((run) => run.ref?.startsWith("job:")) ? listJobs() : [];
    const crew = await crewTasks(finals);
    const seen = finals.length === 1 && finals[0]!.ref && !finals[0]!.ref.includes(":") ? readDomainRun(finals[0]!.ref) : null;
    const told = (seen && shownLine(seen)) || finals.every((run) => run.ref?.startsWith("crew:") && crew.some((task) => task.id === run.ref?.slice(5) && !task.objectiveId));
    const said = told && !objective.answerTurn ? "" : await heldResult(finals);
    const note = `${workOf(objective)} was reported finished, but I couldn't verify it against what you asked for.`;
    const made: CosReport = {
      ...plainReport(objective, "blocked", said ? `${said}\n\n${note}` : note, "unchecked:" + reportId), id: reportId,
      detail: finals.map((run) => resultText(run.ref!, jobs, crew)).filter(Boolean).join("\n\n"), evidenceRefs: finals.map((run) => linkOf(run.ref!)),
    };
    await report(objective, made, deps, store, async () => told ? undefined : (deps.say ?? defaultSay)(made), "done", undefined, undefined, "unverified");
    return;
  }
  if (retry) {
    mutateObjective(id, (current) => current && current.verificationRetry?.reportId === reportId
      ? { ...current, verificationRetry: undefined } : null);
  }
  if (!verdict.met) {
    const missing = verdict.missing || "it does not yet meet what done means";
    const retry = finals.find((run) => run.ref && !run.ref.startsWith("job:") && !run.ref.startsWith("crew:"));
    if (retry) {
      const resolution = await (deps.recoveryJudge ?? judgeRecovery)({
        objective, run: retry, failure: "Acceptance shortfall: " + missing,
        retryable: true, effectKnownInternal: !retry.ref?.includes(":"),
      });
      if (resolution.action === "rebrief") {
        changeRun(id, retry.key, (current) => current.state === "completed"
          ? requeue(current, { adapted: true, failure: resolution.reason + " Shortfall: " + missing })
          : null,
        (current) => ({
          adaptations: [...(current.adaptations ?? []), adaptation(retry.key, "rebrief", resolution.reason)],
        }));
        return;
      }
    }
    // What came back is his to read, whole, even though it fell short: never only a short "still incomplete" while the
    // objective sits `working`.
    const said = await heldResult(finals);
    const note = `${workOf(objective)} came back short of what you asked for: ${missing}.`;
    const made: CosReport = {
      ...plainReport(objective, "blocked", said ? `${said}\n\n${note}` : `${note}`, shortKey),
      detail: said, evidenceRefs: finals.map((run) => linkOf(run.ref!)),
    };
    // He is told, not asked: the result is his, the shortfall is stated in it, and the objective is closed with the
    // shortfall kept (`parked`) rather than left `working` for ever.
    await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "done", undefined, undefined, "short");
    mutateObjective(id, (current) => current && ({
      ...current, parked: { at: new Date().toISOString(), reason: "Acceptance shortfall: " + missing, failure: true },
    }));
    return;
  }
  const final = finals.length === 1 && finals[0]!.ref && !finals[0]!.ref.includes(":") ? readDomainRun(finals[0]!.ref) : null;
  if (final) {
    // Told already (before a restart could record it): recorded as told, never said again.
    const shown = shownLine(final);
    if (shown) {
      const made = { ...plainReport(objective, "done", shown, ""), id: reportId, evidenceRefs: [`domain-run:${final.id}`] };
      return report(objective, made, deps, store, async () => undefined, "done", undefined, undefined, taken ? "accepted_as_is" : "verified");
    }
    const decision = decisions.get(final.id) ?? await (deps.decide ?? defaultDecide)(final);
    const made = runReport(objective, final, decision, reportId);
    return report(objective, made, deps, store, async () => (deps.tell ?? defaultTell)(final, decision, `cos:${reportId}`), "done", undefined, undefined, taken ? "accepted_as_is" : "verified");
  }
  const { listJobs } = await import("../../runtime/background-jobs.js");
  const jobs = finals.some((run) => run.ref?.startsWith("job:")) ? listJobs() : [];
  const crew = await crewTasks(finals);
  const made: CosReport = {
    ...plainReport(objective, "done", `${workOf(objective)} is done.`, ""), id: reportId,
    detail: finals.map((run) => resultText(run.ref!, jobs, crew)).filter(Boolean).join("\n\n"), evidenceRefs: finals.map((run) => linkOf(run.ref!)),
  };
  // Only a legacy crew task can have told him its work is ready itself.
  const toldItself = finals.every((run) => run.ref?.startsWith("crew:") && crew.some((task) => task.id === run.ref?.slice(5) && !task.objectiveId));
  await report(objective, made, deps, store, async () => toldItself ? undefined : (deps.say ?? defaultSay)(made), "done", undefined, undefined, taken ? "accepted_as_is" : "verified");
}

/** The crew tasks behind any of these runs, for their results. */
async function crewTasks(runs: PlannedRun[]): Promise<Array<{ id: string; summary?: string; diffStat?: string; objectiveId?: string }>> {
  if (!runs.some((run) => run.ref?.startsWith("crew:"))) return [];
  const { listTasks } = await import("../../crew/crew.js");
  return listTasks();
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** A working objective, one pass: reconcile, settle, finish, release. */
async function advance(id: string, deps: CosTickDeps, store: IntelligenceEventStore, now: Date, pendingRunId?: string): Promise<void> {
  const decisions = new Map<string, ExecutiveDecisionRecord>();
  const start = readObjective(id);
  if (!start || !standingAuthorized(start)) return;
  for (const run of planOf(start)) {
    // Left `dispatching` by a pass that died (this process's own earlier pass, or a dead or long-silent one).
    const left = run.dispatching;
    if (run.state === "dispatching" && (!left || left.pid === process.pid || !alive(left.pid) || now.getTime() - Date.parse(left.at) > CLAIM_LEASE_MS)) {
      await reconcile(start, run, deps, store);
    }
  }
  for (const run of planOf(readObjective(id) ?? start)) {
    if (run.state === "unknown") await confirm(readObjective(id) ?? start, run, deps, store, now);
  }
  for (const run of planOf(readObjective(id) ?? start)) {
    if (run.state === "dispatched" && run.ref && run.ref !== pendingRunId) await settle(readObjective(id) ?? start, run, deps, store, decisions);
    // A second result after the first was kept: the first stands, and work_status can say so.
    if (run.state === "completed" && run.ref && !run.ref.includes(":") && !run.reportedTwice) {
      const domain = readDomainRun(run.ref);
      if (domain?.status === "completed" && `${run.ref}:completed:${domain.updatedAt}` !== run.reviewed) changeRun(id, run.key, () => ({ reportedTwice: true }));
    }
  }
  await finish(id, deps, store, decisions, now);
  await release(id, deps, store, now);
  await attend(id, deps, store, now);
}

/** How long parked work sits before Flyd's own tick chases it, and how many times it chases before it stops. */
export const CHASE_MS = 30 * 60_000;
const MAX_CHASES = 2;
/** Work parked longer ago than this is history, not something to start chasing now. */
const CHASE_WINDOW_MS = 72 * 60 * 60_000;

/** Why work is parked, in a sentence he can read: never a status code, never cut off mid-thought. */
function plainWhy(reason: string): string {
  if (/recoveries exhausted|cannot be safely repeated/i.test(reason)) return "it hit a problem the team could not get past";
  const said = plainLine(reason.replace(/^acceptance shortfall:\s*/i, "")).replace(/\s+/g, " ").trim();
  return said && !unfitForHim(said).length ? clipAtThought(said, 200).replace(/[.!?]+$/, "") : "it stopped without a result";
}

/**
 * Parked work that has sat quiet is chased by Flyd's own tick, not left for George to notice: a result the check held
 * back is handed to him as it stands; work whose team failed internally is briefed again once; anything else is asked
 * about again. He is told plainly what is stuck and what is being done (a status line, never a question). True when
 * this pass chased it.
 */
async function chase(objective: Objective, deps: CosTickDeps, store: IntelligenceEventStore, now: Date): Promise<boolean> {
  const parked = objective.parked;
  if (!parked?.failure || objective.ongoing || objective.snooze) return false;
  const chases = (objective.triage ?? []).filter((entry) => entry.choice === "chase");
  if (chases.length >= MAX_CHASES) return false;
  const since = Math.max(Date.parse(parked.at) || 0, Date.parse(chases.at(-1)?.at ?? "") || 0);
  if (now.getTime() - since < CHASE_MS || now.getTime() - (Date.parse(parked.at) || 0) > CHASE_WINDOW_MS) return false;
  const work = workOf(objective);
  const why = plainWhy(parked.reason);
  const at = now.toISOString();
  const plan = planOf(objective);
  const finals = sinks(objective);
  const key = `chase:${chases.length + 1}`;
  const say = (outcome: string, detail = ""): CosReport => ({ ...plainReport(objective, "blocked", outcome, key), detail });
  const note = (action: string, settled = false) => mutateObjective(objective.id, (current) => current && ({
    ...current, ...(settled ? { parked: undefined } : {}), progressAt: at, triage: [...(current.triage ?? []), { at, choice: "chase" as const, reason: action }],
  }));

  // The result is in and only the check held it back: it is his, as it stands.
  if (finals.length && finals.every((run) => run.state === "completed")) {
    if (objective.reportIds.some((id) => id.startsWith(`${objective.id}:short:`))) return false;
    const said = await heldResult(finals);
    const made = say(said ? `${said}\n\nI held this back because ${why}; it is the result as it stands.` : `${work} finished, but I held it back because ${why}. It is in Jobs as it stands.`, said);
    await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "done");
    note("told the held result", true);
    return true;
  }
  // A team failed on its own and nothing it did reached outside: briefed again, once, from what Flyd already knew.
  const failedRuns = plan.filter((run) => run.state === "failed");
  if (!chases.length && failedRuns.length && plan.every((run) => ["failed", "completed", "dropped", "cancelled"].includes(run.state)) && failedRuns.every((run) => !run.ref || run.ref.startsWith("job:"))) {
    const made = say(`${work} stalled: ${why}. I've sent it back to be set up again and will tell you when it moves.`);
    await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "working");
    mutateObjective(objective.id, (current) => {
      if (!current || current.status !== "working" || !current.parked) return null;
      const { parked: _parked, brief: _brief, plan: _plan, after: _after, claim: _claim, ...rest } = current;
      return {
        ...rest, status: "intake", runs: [], after: {}, intakeAttempts: 0, progressAt: at,
        flydNotes: `${current.flydNotes}\nAn earlier try stalled (${why}). Brief it properly this time from the project Flyd names above; do not ask George what he means.`.trim(),
        triage: [...(current.triage ?? []), { at, choice: "chase" as const, reason: "briefed again" }],
      };
    });
    return true;
  }
  // Otherwise the teams still holding it are asked where it stands.
  let asked = "";
  for (const run of plan.filter((entry) => entry.state === "dispatched" && entry.ref && !entry.ref.includes(":"))) {
    const domain = readDomainRun(run.ref!);
    if (!domain || domain.status === "needs_decision" || domain.transport.kind === "firstmate") continue;
    const sent = await (deps.send ?? sendRunMessage)({ run: domain, kind: "question", from: "flyd", body: "Where does this stand? It has been stuck." }).catch(() => ({ delivered: false }));
    if (sent.delivered) asked = domain.owner;
  }
  const made = say(`${work} is still stuck: ${why}. ${asked ? `I've asked ${asked} where it stands.` : `I'm keeping an eye on it${chases.length + 1 < MAX_CHASES ? " and will chase it again" : ""}.`}`);
  await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "working");
  note(asked ? `asked ${asked}` : "kept watch");
  return true;
}

/** Work with no progress this long is settled by the Chief of Staff: chased, parked, or put to George when it can't tell. */
export const STUCK_MS = 24 * 60 * 60_000;

/** When anything last moved on it: its own record, the last triage, or its teams' runs. */
function lastProgress(objective: Objective): number {
  const marks = [objective.progressAt ?? objective.createdAt, objective.triage?.at(-1)?.at ?? "",
    ...planOf(objective).flatMap((run) => (run.ref && !run.ref.includes(":") ? [readDomainRun(run.ref)?.updatedAt ?? ""] : []))];
  return Math.max(...marks.map((mark) => Date.parse(mark)).filter(Number.isFinite));
}

/**
 * What waits on George, and what has gone quiet (v8 Phase 7). A snoozed wait raises nothing until its time, then comes
 * back once. A wait with no question gets one ("X is waiting on you for Y"). Work quiet for a day is settled here:
 * nudged (FirstMate's runs are chased by the fleet monitor; the Librarian gets a note), parked when it waits on
 * something outside, or, when that can't be told, one decision for George. Staff silence alone never reaches him.
 */
async function attend(id: string, deps: CosTickDeps, store: IntelligenceEventStore, now: Date): Promise<void> {
  const objective = readObjective(id);
  if (!objective || !["working", "needs_george"].includes(objective.status)) return;
  const work = workOf(objective);
  if (objective.snooze) {
    if (now.getTime() < Date.parse(objective.snooze.until)) return;
    const waiting = objective.waitingOn;
    if (waiting && objective.status === "needs_george" && waiting.reportId === objective.snooze.reportId) {
      const made: CosReport = { ...plainReport(objective, "decision", `Back as you asked: ${waiting.question}`, `back:${objective.snooze.until}`), ...(waiting.options ? { options: waiting.options } : {}) };
      return report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "needs_george", { kind: waiting.kind, question: waiting.question, runId: waiting.runId, sourceVersion: waiting.sourceVersion });
    }
    mutateObjective(id, (current) => current && { ...current, snooze: undefined });
    return;
  }
  if (objective.status === "needs_george") {
    // Work that never started and asked for more words a day ago is let go: it is closed with a record, not kept as a card.
    if (!planOf(objective).length && objective.waitingOn?.kind === "intake" && now.getTime() - Date.parse(objective.waitingOn.at) > INTAKE_WAIT_MS) {
      mutateObjective(id, (current) => {
        if (!current || current.status !== "needs_george" || current.waitingOn?.kind !== "intake" || planOf(current).length) return null;
        const { claim: _claim, waitingOn: _waiting, snooze: _snooze, ...rest } = current;
        return { ...rest, status: "cancelled", intakeFailed: { at: now.toISOString(), reason: "no answer when asked for more", attempts: current.intakeAttempts ?? 1 } };
      });
      return;
    }
    if (objective.waitingOn) return;
    // Nothing planned: it never started, so the only answer it can take is more about what he wants.
    if (!planOf(objective).length) {
      const made = plainReport(objective, "blocked", couldntStart(objective), `waiting:${objective.progressAt ?? objective.updatedAt}`);
      return report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "needs_george", { kind: "intake" });
    }
    const asked = planOf(objective).map((run) => (run.ref && !run.ref.includes(":") ? readDomainRun(run.ref) : null)).find((run) => run?.status === "needs_decision");
    const question = plainLine(asked?.result?.unresolvedQuestions[0] ?? "");
    const made = plainReport(objective, "decision", `“${work}” is waiting on you for ${question && !unfitForHim(question).length ? question.replace(/[.?!]+$/, "") : "a decision"}.`, `waiting:${objective.progressAt ?? objective.updatedAt}`);
    return report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "needs_george", { kind: asked ? "run" : "question", runId: asked?.id, sourceVersion: asked ? decisionSourceVersion(asked) : undefined });
  }
  if (await chase(objective, deps, store, now)) return;
  if (objective.parked || objective.ongoing || now.getTime() - lastProgress(objective) < STUCK_MS) return;
  // An unconfirmed run has its own bound (`confirm`), so it is never chased here.
  const out = planOf(objective).filter((run) => ["dispatching", "dispatched"].includes(run.state));
  if (!out.length) return;
  let cannotTell = "";
  let nudged = "";
  let parked = "";
  for (const run of out) {
    if (run.state !== "dispatched" || !run.ref) { cannotTell = "a team never confirmed it has the work"; continue; }
    if (run.ref.startsWith("job:")) { cannotTell = "a one-off job has been running for a day"; continue; }
    if (run.ref.startsWith("crew:")) { parked = "the crew's outcome will be reviewed when it is ready"; continue; }
    const domain = readDomainRun(run.ref);
    if (!domain) { cannotTell = "a run's record is missing"; continue; }
    if (domain.status === "needs_decision") continue;
    if (domain.transport.kind === "firstmate") { nudged = "FirstMate is being chased for it"; continue; }
    const sent = await (deps.send ?? sendRunMessage)({ run: domain, kind: "question", from: "flyd", body: "Where does this stand? It has been quiet for a day." }).catch(() => ({ delivered: false }));
    if (sent.delivered) nudged = `${domain.owner} was asked where it stands`;
    else cannotTell = `${domain.owner} can't be asked where it stands`;
  }
  const at = now.toISOString();
  if (cannotTell) {
    // An unknown lifecycle is an operator problem, not a choice for George.
    // Park the specific uncertainty for investigation; never re-dispatch an
    // action whose external effect might already have happened.
    const made: CosReport = { ...plainReport(objective, "blocked", `“${work}” is held up while I verify its status.`, `stuck:${at}`), detail: cannotTell };
    await report(objective, made, deps, store, async () => (deps.say ?? defaultSay)(made), "working");
    mutateObjective(id, (current) => current && ({
      ...current, triage: [...(current.triage ?? []), { at, choice: "park", reason: cannotTell }],
      parked: { at, reason: cannotTell },
    }));
    return;
  }
  const choice = nudged ? "nudge" : parked ? "park" : null;
  if (!choice) return;
  const reason = nudged || parked;
  mutateObjective(id, (current) => current && {
    ...current, triage: [...(current.triage ?? []), { at, choice, reason }], ...(choice === "park" ? { parked: { at, reason } } : {}),
  });
}

const defaultComplete: Complete = async (prompt) => (await import("../../lib/llm.js")).quickQuery(prompt, { json: true, source: "command/cos/tick" });

/** The models that built a result, by the team that ran each final step: coding on the crew's, creative on design's, the rest on chat's. */
async function builders(finals: PlannedRun[]): Promise<string[]> {
  const [{ chatModelChain }, { modelRoutes, routeTarget }] = await Promise.all([import("../../lib/config.js"), import("../../runtime/model-routing.js")]);
  const first = (read: () => string | undefined) => { try { return read(); } catch { return undefined; } };
  return [...new Set(finals.flatMap((run) => {
    const model = run.team === "coding" ? first(() => { const route = modelRoutes("crew")[0]; return route && routeTarget("crew", route); })
      : run.team === "creative" ? first(() => { const route = modelRoutes("design")[0]; return route && routeTarget("design", route); })
      : first(() => chatModelChain()[0]);
    return model ? [model] : [];
  }))];
}

/** Acceptance on another model family than the builders' when one is configured; otherwise the quick models, as before. */
const defaultCheck = async (prompt: string, builtBy: string[]): Promise<string> => {
  const [{ quickQuery }, { checkerModelChain, quickModelChain }] = await Promise.all([import("../../lib/llm.js"), import("../../lib/config.js")]);
  return quickQuery(prompt, { json: true, chain: checkerModelChain(builtBy, quickModelChain), source: "command/cos/tick" });
};
const defaultDecide = async (run: DomainRun): Promise<ExecutiveDecisionRecord> => (await import("../scheduler.js")).decideRun(run, sendRunMessage);
const defaultTell = async (run: DomainRun, decision: ExecutiveDecisionRecord, key: string): Promise<unknown> => (await import("../scheduler.js")).tellRun(run, decision, { key });

/** A report with no run behind it, told once as its own line. */
const defaultSay = async (made: CosReport): Promise<unknown> => (await import("../../runtime/delivered.js")).deliverOnce([{
  key: `cos:${made.id}`, line: made.outcome, kind: made.kind === "done" ? "deliverable" : made.kind === "blocked" ? "status" : "decision", evidenceRefs: made.evidenceRefs,
}]);

let ticking = false;

/** One pass over the open objectives. A no-op when rolled back with FLYD_COS=0 (unless a test passes its own deps). */
export async function cosTick(deps: CosTickDeps = {}): Promise<void> {
  if (ticking || (!cosEnabled() && !deps.dispatch)) return;
  ticking = true;
  const store = openStore(deps.store);
  try {
    const now = deps.now?.() ?? new Date();
    for (const objective of listObjectives()) {
      try {
        if (objective.contextRefs.some(ref => ref.startsWith("meeting-prep:"))) {
          const { GOOGLE_MEETING_PREP_CONTRACT, GOOGLE_MEETING_RESEARCH_CONTRACT, SourceContractRegistry } =
            await import("../../intelligence/sensors/source-contracts.js");
          const source = new SourceContractRegistry();
          const allowed = source.status(GOOGLE_MEETING_PREP_CONTRACT.sourceId) === "enabled" &&
            source.status(GOOGLE_MEETING_RESEARCH_CONTRACT.sourceId) === "enabled";
          if (!allowed) {
            if (objective.status === "intake" || objective.status === "working" || objective.status === "needs_george") {
              mutateObjective(objective.id, current => current &&
                ({ ...current, status: "cancelled",
                  parked: { at: now.toISOString(), reason: "Google meeting research consent absent or revoked." } }));
            }
            continue;
          }
        }
        if (objective.status === "intake") await intake(objective, deps, store, now);
        const current = readObjective(objective.id);
        if (current && (current.status === "working" || current.status === "needs_george")) {
          // Accepted steering is durable; replay it before observing executor results.
          if (!(await flushPendingCorrections(current.id, deps.send ?? sendRunMessage))) continue;
          const pendingRunId = await flushPendingDecision(current, deps.send ?? sendRunMessage, now);
          await advance(current.id, deps, store, now, pendingRunId);
        }
      } catch {
        // One objective's failure never stops the others; it is tried again next tick.
      }
    }
  } finally {
    ticking = false;
    if (deps.store === undefined) store.close();
  }
}

import { existsSync } from "node:fs";
import { commandDir } from "../command/store.js";
import { followupObjectiveId, listObjectives } from "../command/cos/objectives.js";
import { readDomainRun } from "../command/store.js";
import { cosBridgeEnabled } from "../command/cos/enabled.js";
import { landingPending, spokenLanding } from "../command/cos/landing-turn.js";
import { originalBriefSourcesAuthorized } from "../command/cos/project-attempts.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../intelligence/event-store.js";
import type { CosReport, Objective } from "../command/cos/types.js";
import type { ConversationMessage } from "./types.js";

// The exclusive mobile owner is another authorized surface of the same
// Objective spine; it may read only its own session, never desktop windows.
const SAFE_SESSION = /^(?:conversation|mobile|window:[A-Za-z0-9-]{8,64})$/;

function ownsSession(objective: Objective, sessionId: string, activeProject?: string): boolean {
  const origin = objective.origin.sessionId?.replace(/^view:/, "") ?? "conversation";
  if (origin !== sessionId) return false;
  // An unrelated project thread cannot receive another project's work.
  // General-chat work may still surface in the original session after the
  // user switches projects; it does not become project-private.
  // A name-less project rooted in a private checkout is still a project.
  // General chat and unrelated projects must not receive its derived cards.
  if (!objective.general && (objective.project?.name || objective.project?.root)) {
    if (!activeProject) return false;
    const normalized = activeProject.trim().toLowerCase();
    const root = objective.project?.root?.replace(/[\\/]+$/, "");
    // A checkout basename is not globally unique: two clients can both
    // have a repo named "web". Require the exact configured project scope.
    const allowed = [objective.project?.name, root]
      .filter((part): part is string => Boolean(part))
      .some(part => part.trim().toLowerCase() === normalized);
    if (!allowed) return false;
  }
  return true;
}

/**
 * The current human wait / unattended result is derived from the existing
 * CoS Objective. No new task store, message delivery queue or permission
 * authority: all cards disappear when their source is superseded or erased.
 *
 * Chat-turn completions remain the exclusive responsibility of the existing
 * deferred-answer path (#431): never add a second unsolicited final message.
 */
export function readCosObjectiveChat(sessionId: string, dir = commandDir(),
  activeProject?: string): ConversationMessage[] {
  if (!cosBridgeEnabled() || !SAFE_SESSION.test(sessionId)) return [];
  // No canonical source store means authorization is unknown, not granted.
  // Never reproject old Objective/entourage content from JSON alone.
  if (!existsSync(defaultIntelligenceDbPath())) return [];
  let store: IntelligenceEventStore;
  try { store = new IntelligenceEventStore(); }
  catch { return []; }
  try {
    const messages: ConversationMessage[] = [];
    const chatErasedAt = store?.latestTombstone("chat.cognition")?.erasedAt;
    // One canonical report spine, not a new decision/evidence store.
    const reports = new Map<string, CosReport>();
    if (process.env.FLYD_DECISION_LOOP === "1") {
      for (const event of store.readSource("cos.report")) {
        const report = event.payload?.report as CosReport | undefined;
        if (report?.id && report?.objectiveId) reports.set(report.id, report);
      }
    }
    const objectives = listObjectives(dir);
    // A real board response already launched a source-linked follow-up. Don't
    // keep showing the earlier decision as unanswered while CoS is handling
    // the new version; this is one conversation, not two requests for approval.
    // Restrict suppression to a genuinely adopted, same-owner board child.
    const continuing = new Set<string>();
    for (const child of objectives) {
      if (child.origin.surface !== "view" ||
          !["working", "needs_george", "done"].includes(child.status) ||
          !child.id.startsWith("obj-followup-") ||
          !child.runs.some(id => followupObjectiveId(id) === child.id) ||
          !ownsSession(child, sessionId, activeProject) ||
          (chatErasedAt && child.createdAt <= chatErasedAt) ||
          !originalBriefSourcesAuthorized(child, store)) continue;
      for (const ref of child.contextRefs) {
        const parent = /^objective:(obj-[A-Za-z0-9-]{1,80})$/.exec(ref)?.[1];
        if (parent) continuing.add(parent);
      }
    }
    for (const objective of objectives) {
      // Source-erased chat must not reappear through a newly derived card,
      // even if the Objective file or an old rendering receipt survived.
      if (chatErasedAt && ["chat", "view", "live"].includes(objective.origin.surface) &&
          objective.createdAt <= chatErasedAt) continue;
      if (!["chat", "view", "live", "initiative", "agenda"].includes(objective.origin.surface) ||
          objective.contextRefs.some(ref => ref.startsWith("meeting-prep:")) ||
          objective.responsibilityId || !ownsSession(objective, sessionId, activeProject) ||
          (store && !originalBriefSourcesAuthorized(objective, store))) continue;
      const waiting = objective.waitingOn;
      // Native first-party design feedback is already an accepted user answer
      // on the canonical Objective. Never show the old "choose" controls again
      // or invite a second route while the child Creative run is being made.
      const nativeAnswer = objective.nativeDesignFeedback;
      // A failed round, or a pick still waiting for its project, leaves the question with him.
      if (waiting && nativeAnswer?.reportId === waiting.reportId &&
          nativeAnswer.state !== "failed" && nativeAnswer.state !== "needs_project") {
        if (nativeAnswer.state === "pending") {
          messages.push({
            id: "cos:native-review:" + objective.id + ":" + waiting.reportId,
            role: "assistant", aside: true,
            text: "Your visual feedback is saved. The next design round has not been confirmed yet.",
            timestamp: nativeAnswer.at,
          });
        }
        continue;
      }
      if (objective.status === "needs_george" && waiting && !objective.snooze &&
          !continuing.has(objective.id) &&
          (waiting.briefRevision === undefined || waiting.briefRevision === (objective.briefRevision ?? 0))) {
        const offerIsRecorded = objective.reportIds.includes(waiting.reportId) ||
          objective.pendingReport?.id === waiting.reportId;
        if (!offerIsRecorded) continue;
        // The report was persisted before a pending wait can be committed.
        // Immutable id follows the exact offer, not its phrasing.
        const choices = waiting.options?.length ? "\n\n" + waiting.options.join(" / ") : "";
        const report = reports.get(waiting.reportId);
        // Model advice is displayed as opinion, never an effect grant.
        // Absent or mismatched reports cannot invent certainty.
        const groundedReport = report?.objectiveId === objective.id ? report : undefined;
        // The decision must explain its stakes, not merely display a number
        // of evidence records. Only the SAME committed report may supply facts.
        // Never turn report-written options into automatically executable ones.
        const singleLine = (value: string, limit: number) =>
          value.replace(/\s+/g, " ").trim().slice(0, limit);
        const context = groundedReport?.outcome?.trim() && groundedReport.outcome.trim() !== waiting.question.trim()
          ? "\n\nResult: " + singleLine(groundedReport.outcome, 220) : "";
        const why = groundedReport?.detail?.trim()
          ? "\n\nWhy: " + singleLine(groundedReport.detail, 440) : "";
        const advised = waiting.recommendation?.trim() || groundedReport?.recommendation?.trim();
        const recommendation = advised
          ? "\n\nTeam recommendation (not an approval): " + singleLine(advised, 280)
          : "";
        const evidence = groundedReport?.evidenceRefs?.length
          ? "\n\nEvidence records: " + groundedReport.evidenceRefs.length + " (inspect the source report for details)."
          : "";
        // An inert hint only. The browser must still ask the canonical,
        // authenticated owner for current real version metadata/PNG bytes.
        const failed = nativeAnswer?.reportId === waiting.reportId && nativeAnswer.state === "failed"
          ? "The next design round didn't start, so your choice is still here. " + (nativeAnswer.result ?? "") + "\n\n" : "";
        const hasDesignReview = process.env.FLYD_EXPERIENCE_REVIEW !== "0" &&
          !(nativeAnswer?.reportId === waiting.reportId && nativeAnswer.state === "needs_project") &&
          objective.runs.some(id => {
            const run = readDomainRun(id);
            return run?.owner === "Design Mate" && run.status === "completed" &&
              run.request.objectiveId === objective.id &&
              run.result?.artifacts.some(path => /manifest-[a-f0-9]{24}\.json$/.test(path));
          });
        messages.push({
          id: "cos:offer:" + objective.id + ":" + waiting.reportId,
          role: "assistant", aside: true,
          text: (failed + waiting.question + context + why + recommendation + choices + evidence).slice(0, 3000),
          timestamp: waiting.at,
          ...(hasDesignReview ? { designReview: { objectiveId: objective.id } } : {}),
        });
        continue;
      }
      if (objective.answerTurn && !objective.corrected) continue; // #431 owns the one final answer.
      if (objective.status === "done" && objective.finalOutcome &&
          (objective.briefRevision ?? 0) === objective.finalOutcome.briefRevision &&
          objective.reportIds.includes(objective.finalOutcome.reportId)) {
        // Landed work waits for Flyd's landing turn, then shows what it said: one message for this landing.
        if (landingPending(objective, dir)) continue;
        const said = objective.told?.find(item => item.id === "report:" + objective.finalOutcome!.reportId);
        const description = spokenLanding(objective, dir) || said?.text?.trim() || said?.line?.trim() ||
          "Work finished, but I could not recover the result text. Ask me to inspect it.";
        messages.push({
          id: "cos:outcome:" + objective.id, role: "assistant", aside: true,
          text: description, timestamp: objective.finalOutcome.at,
        });
      } else if (objective.status === "cancelled" && objective.intakeFailed) {
        messages.push({
          id: "cos:outcome:" + objective.id, role: "assistant", aside: true,
          text: "I couldn't start this request. " + objective.intakeFailed.reason.slice(0, 320),
          timestamp: objective.intakeFailed.at,
        });
      }
    }
    return messages.sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? "") ||
      a.id.localeCompare(b.id));
  } finally {
    store?.close();
  }
}

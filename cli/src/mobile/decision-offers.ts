import { listObjectives, readObjective } from "../command/cos/objectives.js";
import { decisionDeliveryStatus, tellWork } from "../command/cos/steer.js";
import { originalBriefSourcesAuthorized } from "../command/cos/project-attempts.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { projectDecisionOffer, resolveDecisionOfferChoice } from "../conversation-view/decision-offer.js";
import { readCosObjectiveChat } from "../conversation-view/cos-objective-chat.js";
import { renderMarkdown } from "../conversation-view/markdown.js";

/**
 * Read-only snapshot of mobile-owner objectives. This does NOT synchronize
 * a remote Mac: it works only when this service is itself the one canonical
 * writer of the Objective source and the offer originated in mobile chat.
 */
export interface MobileDecisionCard {
  id: string;
  kind: "decision";
  status: "ready";
  at: string;
  text: string;
  html: string;
  revision: number;
  actions: Array<{ id: string; label: string }>;
}
function enabled(): boolean {
  return process.env.FLYD_DECISION_LOOP === "1" && process.env.FLYD_MOBILE_DECISIONS === "1";
}
export function mobileDecisionCards(): MobileDecisionCard[] {
  if (!enabled()) return [];
  // This source-owned projection enforces chat erasure, project/session scope,
  // canonical event DB availability and original brief/source authorization.
  const messages = readCosObjectiveChat("mobile");
  if (!messages.length) return [];
  const byId = new Map(listObjectives().map(objective => [objective.id, objective]));
  const cards: MobileDecisionCard[] = [];
  for (const message of messages) {
    if (!message.id.startsWith("cos:offer:")) continue;
    const objective = [...byId.values()].find(obj => message.id.startsWith(`cos:offer:${obj.id}:`));
    if (!objective || objective.origin.sessionId?.replace(/^view:/, "") !== "mobile") continue;
    const offer = projectDecisionOffer(objective);
    if (!offer?.canRespond || offer.presentationId !== message.id) continue;
    cards.push({
      id: message.id, kind: "decision", status: "ready",
      at: message.timestamp ?? objective.updatedAt,
      text: offer.question, html: renderMarkdown(message.text),
      revision: offer.objectiveRevision,
      actions: offer.options.map(item=>({id:item.id,label:item.label})),
    });
  }
  return cards;
}

/** Single-owner, authenticated caller only. No arbitrary words/effects. */
export type MobileDecisionReceiptStatus = "delivered" | "pending" | "missing" | "stale";
export interface MobileDecisionIntent {
  offerKey: string;
  actionId: string;
  expectedRevision: number;
  submissionId: string;
}
/** Exact-read reconciliation is NEVER a dispatch. A lost HTTP ACK may be
 * checked repeatedly without sending even a status-only action again. */
export function mobileDecisionReceipt(input: MobileDecisionIntent): MobileDecisionReceiptStatus {
  if (!enabled() || !/^cos:offer:obj-[a-zA-Z0-9-]{1,80}:.{1,200}$/.test(input.offerKey)
      || !/^[0-9a-f]{24}$/.test(input.actionId)
      || !Number.isSafeInteger(input.expectedRevision)
      || !/^[A-Za-z0-9_-]{8,100}$/.test(input.submissionId)) return "stale";
  const objective = listObjectives().find(item => input.offerKey.startsWith(`cos:offer:${item.id}:`));
  if (!objective || objective.origin.sessionId?.replace(/^view:/, "") !== "mobile" ||
      !objective.general && (objective.project?.name || objective.project?.root)) return "stale";
  try {
    const store = new IntelligenceEventStore();
    try { if (!originalBriefSourcesAuthorized(objective, store)) return "stale"; }
    finally { store.close(); }
  } catch { return "stale"; }
  const receipt = objective.decisionReceipts?.find(item => item.submissionId === input.submissionId);
  if (!receipt) return readCosObjectiveChat("mobile").some(message => message.id === input.offerKey)
    ? "missing" : "stale";
  const reportId = input.offerKey.slice(("cos:offer:" + objective.id + ":").length);
  if (receipt.reportId !== reportId || receipt.actionId !== input.actionId) return "stale";
  const status = decisionDeliveryStatus(objective, receipt);
  return status === "delivered" || status === "delivered_late" ? "delivered" :
    status === "pending" ? "pending" : "stale";
}

export async function mobileDecisionAction(input: {
  offerKey: string;
  actionId: string;
  expectedRevision: number;
  submissionId: string;
}): Promise<"delivered" | "pending" | "stale"> {
  if (!enabled()) return "stale";
  if (!/^cos:offer:obj-[a-zA-Z0-9-]{1,80}:.{1,200}$/.test(input.offerKey)
      || !/^[0-9a-f]{24}$/.test(input.actionId)
      || !Number.isSafeInteger(input.expectedRevision)
      || !/^[A-Za-z0-9_-]{8,100}$/.test(input.submissionId)) return "stale";
  const objective = listObjectives().find(item => input.offerKey.startsWith(`cos:offer:${item.id}:`));
  if (!objective || objective.origin.sessionId?.replace(/^view:/, "") !== "mobile") return "stale";
  // The phone is a general-chat surface. An old private-project receipt must
  // never be discoverable through an exact replay after the user switches.
  if (!objective.general && (objective.project?.name || objective.project?.root)) return "stale";
  // A lost HTTP ACK may arrive after the UI offer was withdrawn. Only exact
  // durable receipts (including action ID) may acknowledge a prior delivery.
  const receipt = objective.decisionReceipts?.find(item => item.submissionId === input.submissionId);
  if (receipt) {
    const reportId = input.offerKey.slice(("cos:offer:" + objective.id + ":").length);
    if (receipt.reportId !== reportId || receipt.actionId !== input.actionId) return "stale";
    let authorized = false;
    try {
      const store = new IntelligenceEventStore();
      try { authorized = originalBriefSourcesAuthorized(objective, store); }
      finally { store.close(); }
    } catch { return "stale"; }
    if (!authorized) return "stale";
    const status = decisionDeliveryStatus(objective, receipt);
    return status === "delivered" || status === "delivered_late" ? "delivered" :
      status === "pending" ? "pending" : "stale";
  }
  // Trust no client-supplied choice, project, question or effect. The CURRENT
  // canonical source must project the exact actionable offer in this session.
  if (!readCosObjectiveChat("mobile").some(message=>message.id===input.offerKey)) return "stale";
  const fresh = readObjective(objective.id);
  const choice = fresh && resolveDecisionOfferChoice(fresh, input.offerKey, input.actionId, input.expectedRevision);
  if (!choice || !fresh?.waitingOn) return "stale";
  const result = await tellWork({
    objectiveId: fresh.id, expectedReportId: fresh.waitingOn.reportId,
    message: choice, kind: "decision", actionId: input.actionId,
    submissionId: input.submissionId,
  });
  if (result.delivered) return "delivered";
  return result.reason === "decision_pending" ? "pending" : "stale";
}

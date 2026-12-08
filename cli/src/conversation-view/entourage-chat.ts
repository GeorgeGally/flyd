import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { commandDir, withFileLock, writeJsonFile } from "../command/store.js";
import { readObjective, listObjectives } from "../command/cos/objectives.js";
import { pendingDecisionHandovers } from "../command/entourage/decisions.js";
import { activeResponsibility, readResponsibility, standingAcceptanceCurrent } from "../command/entourage/responsibilities.js";
import { readDomainRun } from "../command/store.js";
import { decisionSourceVersion } from "../command/cos/steer.js";
import { originalBriefSourcesAuthorized } from "../command/cos/project-attempts.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../intelligence/event-store.js";
import type { ConversationMessage } from "./types.js";

export interface ChatResult {
  reportId: string;
  /** Empty for a lead's round message, which belongs to a notebook thread instead. */
  objectiveId: string;
  responsibilityId?: string;
  acceptanceId?: string;
  threadId?: string;
  sessionId: string;
  at: string;
  kind: "decision" | "outcome";
  briefRevision: number;
  text: string;
}

/** Reuse locked CoS operational state, not an independent activity / notification channel. */
function chatFolder(dir = commandDir()): string {
  return join(dir, "entourage", "chat");
}

function pathFor(reportId: string, dir = commandDir()): string {
  return join(chatFolder(dir), createHash("sha256").update(reportId).digest("hex").slice(0, 40) + ".json");
}

export const SAFE_SESSION = /^(?:conversation|window:[A-Za-z0-9-]{8,64})$/;

/**
 * Kept whole; `already` when this report was recorded before. A session id the reader cannot match lands in Flyd's
 * general chat rather than nowhere. A record that cannot be written, or input with nothing to say, is `failed`.
 */
export function recordEntourageChat(input: ChatResult, dir = commandDir()): "written" | "already" | "failed" {
  if (!input.reportId || !input.objectiveId || !input.text.trim()) return "failed";
  const sessionId = SAFE_SESSION.test(input.sessionId) ? input.sessionId : "conversation";
  const path = pathFor(input.reportId, dir);
  return withFileLock(path, () => {
    if (existsSync(path)) return "already" as const;
    writeJsonFile(path, { ...input, sessionId });
    return "written" as const;
  });
}

/**
 * A lead's round message (a finding, a prepared fix, a question) tied to its notebook
 * thread rather than an objective. Same folder, same once-only write, same erasure.
 */
export function recordRoundMessage(input: {
  responsibilityId: string; acceptanceId: string; threadId: string; reportId: string;
  sessionId: string; kind: "decision" | "outcome"; text: string; at: string;
}, dir = commandDir()): boolean {
  if (!SAFE_SESSION.test(input.sessionId) || !input.reportId || !input.responsibilityId || !input.threadId || !input.text.trim()) return false;
  const path = pathFor(input.reportId, dir);
  return withFileLock(path, () => {
    if (existsSync(path)) return false;
    writeJsonFile(path, { ...input, objectiveId: "", briefRevision: 0, text: input.text.slice(0, 4000) });
    return true;
  });
}

function roundMessageCurrent(item: ChatResult, dir: string, activeProject?: string): boolean {
  if (!item.responsibilityId || !item.threadId) return false;
  // Erased, revoked or re-accepted remits retract their round messages.
  const remit = readResponsibility(item.responsibilityId, dir);
  if (!remit || remit.state === "revoked" || !remit.acceptanceId || remit.acceptanceId !== item.acceptanceId) return false;
  const thread = remit.notebook?.threads.find((entry) => entry.id === item.threadId);
  if (!thread) return false;
  // A question stops showing once the thread has moved on.
  if (item.kind === "decision" && thread.state !== "waiting_george") return false;
  if (activeProject && remit.subject.label.toLowerCase() !== activeProject.toLowerCase()) return false;
  return true;
}

/** Derived user-visible chat messages: no fake staff presence and never cross-session. */
export function readEntourageChat(sessionId: string, dir = commandDir(), activeProject?: string): ConversationMessage[] {
  if (!SAFE_SESSION.test(sessionId)) return [];
  const folder = chatFolder(dir);
  const messages: ConversationMessage[] = [];
  const alreadyShown = new Set<string>();
  // No canonical source store means authorization is unknown, not granted.
  // Never reproject old Objective/entourage content from JSON alone.
  if (!existsSync(defaultIntelligenceDbPath())) return [];
  let store: IntelligenceEventStore;
  try { store = new IntelligenceEventStore(); }
  catch { return []; }
  try {
  for (const name of (existsSync(folder) ? readdirSync(folder) : []).filter((name) => /^[a-f0-9]{40}\.json$/.test(name))) {
    try {
      const item = JSON.parse(readFileSync(join(folder, name), "utf8")) as ChatResult;
      if (item.sessionId !== sessionId || !item.reportId || !item.text) continue;
      if (!item.objectiveId) {
        if (!roundMessageCurrent(item, dir, activeProject)) continue;
        messages.push({ id: "entourage:" + name.slice(0, -5), role: "assistant", text: item.text, timestamp: item.at, aside: true });
        continue;
      }
      // Revocation/erasure of the accepted originating responsibility removes its derived chat content.
      const objective = readObjective(item.objectiveId, dir);
      if (!objective?.responsibilityId || !objective.reportIds.includes(item.reportId)
        || (objective.briefRevision ?? 0) !== item.briefRevision) continue;
      if (store && !originalBriefSourcesAuthorized(objective, store)) continue;
      // Saved results obey the same project boundary as outstanding decisions.
      // A previous reply from project A must not appear in project B merely
      // because the latest turn changed this conversation's project.
      if (activeProject) {
        const owned = readResponsibility(objective.responsibilityId, dir);
        const subjects = [owned?.subject.label, objective.project?.name].filter((s): s is string => Boolean(s));
        if (!subjects.some(subject => subject.toLowerCase() === activeProject.toLowerCase())) continue;
      }
      if (item.kind === "decision" && (!standingAcceptanceCurrent(objective, dir)
        || objective.status !== "needs_george" || objective.waitingOn?.reportId !== item.reportId)) continue;
      if (item.kind === "decision") alreadyShown.add(item.reportId);
      messages.push({
        id: "entourage:" + name.slice(0, -5),
        role: "assistant",
        text: item.text, timestamp: item.at, aside: true,
      });
    } catch { /* An incomplete file cannot claim that an outcome was told. */ }
  }
  // An unanswered decision belongs to the *accepted responsibility*, not
  // the originating chat window. Its current CoS waitingOn state is
  // authoritative. Reproject in a later conversation without another send.
  const objectives = listObjectives(dir);
  const byId = new Map(objectives.map((objective) => [objective.id, objective]));
  for (const group of pendingDecisionHandovers(objectives)) {
    if (group.objectiveIds.some((id) => {
      const wait = byId.get(id)?.waitingOn;
      return wait && alreadyShown.has(wait.reportId);
    })) continue;
    const valid = group.objectiveIds.map((id) => byId.get(id)).find((objective) => {
      if (!objective?.responsibilityId || !standingAcceptanceCurrent(objective, dir)
        || !objective.waitingOn || (store && !originalBriefSourcesAuthorized(objective, store))) return false;
      // A pending personal/business decision may follow George to a new
      // general chat, but must not intrude into an unrelated project thread.
      if (activeProject) {
        const owned = activeResponsibility(objective.responsibilityId, dir)!;
        const names = [owned.subject.label, objective.project?.name].filter((value): value is string => Boolean(value));
        if (!names.some((name) => name.toLowerCase() === activeProject.toLowerCase())) return false;
      }
      const wait = objective.waitingOn;
      if (wait.kind === "run" && wait.runId && wait.sourceVersion) {
        const actual = readDomainRun(wait.runId, dir);
        if (!actual || decisionSourceVersion(actual) !== wait.sourceVersion) return false;
      }
      return true;
    });
    if (!valid?.waitingOn) continue;
    messages.push({
      id: "entourage:pending:" + group.key,
      role: "assistant",
      text: "Still needs your decision: " + valid.waitingOn.question,
      timestamp: valid.waitingOn.at, aside: true,
    });
  }
  } finally { store?.close(); }
  return messages.sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? "") || a.id.localeCompare(b.id));
}

/** Remove derived chat outcomes whenever their original user source has been erased. */
export function purgeChatErasedEntourageMessages(erasedAt: string, dir = commandDir()): number {
  const folder = chatFolder(dir);
  if (!existsSync(folder)) return 0;
  let removed = 0;
  for (const name of readdirSync(folder).filter((item) => /^[a-f0-9]{40}\.json$/.test(item))) {
    const path = join(folder, name);
    try {
      const item = JSON.parse(readFileSync(path, "utf8")) as ChatResult;
      if (!item.objectiveId) {
        // A round message is derived from a remit accepted in chat; erased with it.
        const remit = item.responsibilityId ? readResponsibility(item.responsibilityId, dir) : null;
        if (!remit || item.at <= erasedAt) { unlinkSync(path); removed += 1; }
        continue;
      }
      const original = readObjective(item.objectiveId, dir);
      if (original && original.createdAt <= erasedAt) { unlinkSync(path); removed += 1; }
    } catch { /* Keep unreadable records out of projection; operator can audit. */ }
  }
  return removed;
}

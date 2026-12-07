import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { commandDir, withFileLock, writeJsonFile } from "../store.js";
import { listObjectives, readObjective } from "../cos/objectives.js";
import type { Objective, Waiting } from "../cos/types.js";
import { standingAcceptanceCurrent } from "./responsibilities.js";

/**
 * Only a durable delivery claim for George-only decisions. CoS objectives remain
 * authoritative for the question and answer; this is not another work queue.
 */
interface DecisionHandover {
  key: string;
  notifiedAt?: string;
  claim?: { token: string; at: string };
  updatedAt: string;
  objectiveIds: string[];
  state: "open" | "resolved" | "withdrawn";
}
const CLAIM_MS = 2 * 60_000;
// This is defence in depth, NOT the basis for declaring an approval shareable.
const EXTERNAL = /\b(?:send|email|message|notify|invite|call|publish|post|deploy|release|ship to production|merge|push|pay|refund|purchase|buy|invoice|transfer|contact|negotiate|outreach|delete|destroy|erase|grant|authorize|approve|permission|credential|password|secret|access token|contract|sign|legal|liability|production|live site|data export|submit|upload|share|schedule)\b/i;
const VISUAL_CHOICE = /^(?:which|what)\s+(?:visual|design|creative|art|colour|color|layout|typography|style|brand)\b.*\?$/i;
const DESIGN_PREFERENCE = /^(?:should we use|do you prefer|would you prefer)\b.*\b(?:design|visual|direction|colour|color|layout|typography|style)\b.*\?$/i;
function canSharePreference(objective: Pick<Objective, "words" | "brief" | "flydNotes" | "plan" | "corrections">, wait: Pick<Waiting, "kind" | "question" | "options">): boolean {
  // No language-model inferred action/recipient is authority for a shared
  // approval. Only narrowly recognized, non-effectful *preferences* may
  // share an answer; all unknown and action-bearing decisions are isolated.
  if (wait.kind !== "run" && wait.kind !== "question") return false;
  const combined = [
    wait.question, objective.words, objective.flydNotes,
    objective.brief?.outcome ?? "",
    ...(objective.brief?.runs ?? []).flatMap(run => [run.outcome, ...run.doneWhen]),
    ...(objective.plan ?? []).flatMap(run => [run.outcome, run.sent ?? "", ...run.doneWhen]),
    ...(objective.corrections ?? []).map(item => item.text),
    ...(wait.options ?? []),
  ].join(" ");
  return !EXTERNAL.test(combined) &&
    (VISUAL_CHOICE.test(wait.question.trim()) || DESIGN_PREFERENCE.test(wait.question.trim()));
}

function file(dir = commandDir()): string {
  return join(dir, "entourage", "decision-handover.json");
}
function normalized(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}
function read(path: string): DecisionHandover[] {
  if (!existsSync(path)) return [];
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as DecisionHandover[];
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

/** No coalescing unrelated/externally sensitive authorizations. Unknown scope always stays separate. */
export function decisionHandoverKey(objective: Pick<Objective, "id" | "responsibilityId" | "standingAcceptanceId" | "project" | "words" | "flydNotes" | "brief" | "plan" | "corrections">, wait: Pick<Waiting, "kind" | "question" | "options"> & Partial<Pick<Waiting, "reportId" | "runId" | "sourceVersion">>): string {
  const question = normalized(wait.question);
  // Unknown scopes and all effectful approvals get an objective-unique key.
  // Include the accepted remit revision so a new mandate never inherits an
  // older George-only answer just because the wording happens to be identical.
  const scope = objective.responsibilityId && canSharePreference(objective, wait)
    ? [objective.responsibilityId, objective.standingAcceptanceId ?? "",
        objective.project?.root ?? objective.project?.name ?? "",
        normalized(objective.brief?.outcome ?? objective.words)].join("|")
    : [objective.id, wait.reportId ?? "", wait.runId ?? "", wait.sourceVersion ?? ""].join("|");
  return createHash("sha256").update(JSON.stringify([scope, wait.kind, question, (wait.options ?? []).map(normalized)])).digest("hex").slice(0, 32);
}

/** Claim the one user-facing ask before delivery, so a second objective/tick cannot double-ask. */
export function claimDecisionHandover(objective: Objective,
  wait: Pick<Waiting, "kind" | "question" | "options"> & Partial<Pick<Waiting, "reportId" | "runId" | "sourceVersion">>,
  now = new Date(), dir = commandDir()):
  { key: string; token?: string; notify: boolean } {
  const key = decisionHandoverKey(objective, wait);
  const path = file(dir);
  let token: string | undefined;
  withFileLock(path, () => {
    const existing = read(path);
    const active = existing.find((item) => item.key === key && item.state === "open");
    const stillWaiting = active?.objectiveIds.some((id) => {
      const previous = readObjective(id, dir);
      return previous?.status === "needs_george" && previous.waitingOn
        && decisionHandoverKey(previous, previous.waitingOn) === key;
    }) ?? false;
    // A prior unanswered question is not lost. But once nobody is waiting any
    // longer, the same wording on a later genuine new issue may be raised again.
    const recent = active && now.getTime() - Date.parse(active.updatedAt) < CLAIM_MS;
    const retained = active && (recent || stillWaiting) ? active : undefined;
    // A crash after an external notification but before its ACK is
    // ambiguous. Never auto-ring the identical unanswered decision again:
    // its canonical Objective waitingOn remains visible in Flyd chat. Only
    // explicit failure (releaseHandoverClaim) permits another attempt.
    const mayClaim = !retained?.notifiedAt && !retained?.claim;
    if (mayClaim) token = randomUUID();
    const updated: DecisionHandover = {
      ...(retained ?? { key, state: "open", objectiveIds: [] }), updatedAt: now.toISOString(),
      objectiveIds: [...new Set([...(retained?.objectiveIds ?? []), objective.id])],
      ...(token ? { claim: { token, at: now.toISOString() } } : {}),
    };
    writeJsonFile(path, [...existing.filter((item) => item.key !== key), updated].slice(-500));
  });
  return { key, ...(token ? { token } : {}), notify: Boolean(token) };
}

export function acknowledgeHandover(key: string, token: string, now = new Date(), dir = commandDir()): boolean {
  const path = file(dir);
  return withFileLock(path, () => {
    const rows = read(path);
    const entry = rows.find((item) => item.key === key && item.state === "open" && item.claim?.token === token);
    if (!entry) return false;
    writeJsonFile(path, rows.map((item) => item === entry
      ? { ...entry, claim: undefined, notifiedAt: now.toISOString(), updatedAt: now.toISOString() } : item));
    return true;
  });
}

export function releaseHandoverClaim(key: string, token: string, dir = commandDir()): void {
  const path = file(dir);
  withFileLock(path, () => {
    const rows = read(path);
    const entry = rows.find((item) => item.key === key && item.claim?.token === token);
    if (entry) writeJsonFile(path, rows.map((item) => item === entry ? { ...entry, claim: undefined } : item));
  });
}

export function settleHandover(key: string, dir = commandDir()): void {
  const path = file(dir);
  withFileLock(path, () => {
    const rows = read(path);
    const entry = rows.find((item) => item.key === key && item.state === "open");
    if (entry) writeJsonFile(path, rows.map((item) => item === entry ? { ...entry, state: "resolved" as const, claim: undefined } : item));
  });
}

/** Only exact, same-scope decisions share one user answer. The worker still revalidates its own source version. */
export function waitingPeers(objective: Objective, wait: Waiting, objects = listObjectives()): Objective[] {
  const key = decisionHandoverKey(objective, wait);
  return objects.filter((other) => other.id !== objective.id && other.status === "needs_george" && other.waitingOn
    && standingAcceptanceCurrent(other) && decisionHandoverKey(other, other.waitingOn) === key);
}

/** Read-only projection: no idle card, no notification lane. One current question per actual approval scope. */
export function pendingDecisionHandovers(objects = listObjectives()): Array<{ key: string; question: string; objectiveIds: string[] }> {
  const grouped = new Map<string, { key: string; question: string; objectiveIds: string[] }>();
  for (const objective of objects) {
    if (objective.status !== "needs_george" || !objective.waitingOn || !standingAcceptanceCurrent(objective) ||
        (objective.waitingOn.briefRevision !== undefined &&
         objective.waitingOn.briefRevision !== (objective.briefRevision ?? 0))) continue;
    const key = decisionHandoverKey(objective, objective.waitingOn);
    const previous = grouped.get(key);
    if (previous) previous.objectiveIds.push(objective.id);
    else grouped.set(key, { key, question: objective.waitingOn.question, objectiveIds: [objective.id] });
  }
  return [...grouped.values()];
}

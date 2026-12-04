import { createHash } from "node:crypto";
import { IntelligenceEventStore, type StoredEvent } from "../event-store.js";
import { validateEnvelope } from "../context-envelope.js";
import { readObjective } from "../../command/cos/objectives.js";
import { explicitAvoid } from "../../command/cos/project-attempts.js";

export const DREAM_WORK_PROPOSAL_SOURCE = "dream.work_proposals";
const MIN_CORRECTIONS = 3;
const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0,24);

/** Quiet, source-only proposal; not a memory fact, a skill patch or a user notification. */
export interface DreamWorkProposal {
  kind: "repeated_project_rejection";
  projectId: string;
  signature: string;
  supportCount: number;
  evidenceRefs: string[];
  consumer: "cos";
  createdAt: string;
}

function liveOriginal(event: StoredEvent, erasedBefore: string): {
  projectId: string; signature: string; sourceRef: string;
} | null {
  const p = event.payload as { recordType?: unknown; objectiveId?: unknown;
    revision?: unknown; projectId?: unknown; runKey?: unknown } | undefined;
  if (event.erased || event.redacted || !p || p.recordType !== "project_attempt" ||
      typeof p.objectiveId !== "string" || typeof p.revision !== "number" ||
      typeof p.projectId !== "string" || typeof p.runKey !== "string" ||
      !event.payload || event.capturedAt <= erasedBefore) return null;
  const original = readObjective(p.objectiveId);
  const correction = original?.corrections?.find(x=>x.revision===p.revision && x.run===p.runKey);
  const text = correction && explicitAvoid(correction.text);
  if (!text || (original?.brief?.project?.name ?? original?.project?.name) === undefined) return null;
  const normalized = text.toLowerCase().replace(/\s+/g, " ");
  return { projectId: p.projectId, signature: hash([p.projectId, normalized].join(":")),
    sourceRef: "event:" + event.sequence };
}

/**
 * Reuse the existing night cycle: no new scheduler and no second memory
 * writer. Three DISTINCT original corrections form one COS review pointer.
 * Never turn a model-reported failure or a repeated user ask into "user fixed it".
 */
export function proposeDreamWorkLearning(
  store: IntelligenceEventStore,
  now = new Date(),
): number {
  if (process.env.FLYD_DREAM_PROPOSALS !== "1") return 0;
  const erasedBefore = store.latestTombstone("chat.cognition")?.erasedAt ?? "";
  const records = store.readSource("cos.work_learning")
    .flatMap(event => {
      const original = liveOriginal(event, erasedBefore);
      return original ? [original] : [];
    });
  const grouped = new Map<string, Array<{ projectId: string; sourceRef: string; signature: string }>>();
  for (const record of records) {
    const arr = grouped.get(record.signature) ?? [];
    arr.push(record); grouped.set(record.signature, arr);
  }
  let written = 0;
  for (const [signature, group] of grouped) {
    const unique = [...new Map(group.map(x=>[x.sourceRef, x])).values()];
    if (unique.length < MIN_CORRECTIONS) continue;
    const evidenceRefs = unique.slice(-10).map(x=>x.sourceRef);
    const payload: DreamWorkProposal = {
      kind: "repeated_project_rejection", projectId: unique[0]!.projectId,
      signature, supportCount: unique.length, evidenceRefs,
      consumer: "cos", createdAt: now.toISOString(),
    };
    const envelope = {
      pathKind: "executive" as const, kind: "proposed_action" as const,
      sourceId: DREAM_WORK_PROPOSAL_SOURCE,
      consent: { grantedAt: now.toISOString(), scopes: ["work_learning"] },
      retentionClass: "local_default" as const, payloadClassification: "operational" as const,
      provenance: "dream:work-proposal.v1",
      idempotencyKey: "project:" + signature + ":" + (unique.length >= 10 ? 10 : unique.length >= 5 ? 5 : 3),
      evidenceRefs, payload: { recordType: "dream_work_proposal", ...payload },
    };
    if (!validateEnvelope(envelope, { consentLookup: store }).ok) continue;
    if (store.findByIdempotencyKey(DREAM_WORK_PROPOSAL_SOURCE, envelope.idempotencyKey)) continue;
    if (store.append(envelope)) written++;
  }
  return written;
}

export function pendingDreamWorkProposals(store: IntelligenceEventStore): DreamWorkProposal[] {
  const erasedBefore = store.latestTombstone("chat.cognition")?.erasedAt ?? "";
  return store.readSource(DREAM_WORK_PROPOSAL_SOURCE)
    .filter(event => !event.erased && !event.redacted && !!event.payload)
    .flatMap(event => {
      const p = event.payload as { recordType?: string } & Partial<DreamWorkProposal>;
      if (p.recordType !== "dream_work_proposal" || !p.evidenceRefs?.length ||
          !p.evidenceRefs.every(ref => {
            const evidence = store.getByEventReference(ref);
            if (!evidence?.payload || evidence.erased || evidence.redacted ||
                evidence.sourceId !== "cos.work_learning" || store.isRevoked(evidence.sourceId)) return false;
            const current = liveOriginal(evidence, erasedBefore);
            return !!current && current.signature === p.signature && current.projectId === p.projectId;
          })) return [];
      return [{ kind: "repeated_project_rejection" as const, projectId: p.projectId!,
        signature: p.signature!, supportCount: p.supportCount!,
        evidenceRefs: p.evidenceRefs, consumer: "cos" as const,
        createdAt: p.createdAt! }];
    });
}

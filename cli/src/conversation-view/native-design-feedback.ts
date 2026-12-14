import { createHash } from "node:crypto";
import { listObjectives, mutateObjective, readObjective } from "../command/cos/objectives.js";
import { readDomainRun } from "../command/store.js";
import { answerFromBoard } from "../command/design-mate.js";
import { projectOwnedDesignReview } from "./design-review.js";
import type { Objective } from "../command/cos/types.js";

/**
 * A first-party, source-bound human note. The Objective is the one owner of
 * acceptance, authorization and retry state; no second ticket/board database.
 */
export interface NativeDesignFeedbackInput {
  session: string;
  objectiveId: string;
  reportId: string;
  runId: string;
  briefRevision: number;
  manifestDigest: string;
  labRound: number;
  submissionId: string;
  kind: "revise" | "pick";
  version: number;
  notes: Array<{ version: number; device: "desktop" | "phone"; x: number; y: number; text: string }>;
  draft?: string;
}
export type NativeFeedbackReceipt = NonNullable<Objective["nativeDesignFeedback"]>;
export type NativeFeedbackResult =
  | { status: "accepted" | "completed"; message: string; receiptId: string }
  | { status: "stale" | "invalid" | "busy"; message: string };

const inProgress = new Set<string>();
const SESSION = /^(?:conversation|window:[A-Za-z0-9-]{8,64})$/;
const ID = /^[A-Za-z0-9-]{8,100}$/;
const RUN = /^[A-Za-z0-9._-]{1,160}$/;
const OBJ = /^obj-[A-Za-z0-9-]{1,80}$/;
const SHA = /^[a-f0-9]{64}$/;

function normalize(input: NativeDesignFeedbackInput): NativeDesignFeedbackInput | null {
  if (!input || typeof input !== "object" || !SESSION.test(input.session) ||
      !OBJ.test(input.objectiveId) || typeof input.reportId !== "string" ||
      !input.reportId || input.reportId.length > 200 || !RUN.test(input.runId) ||
      !SHA.test(input.manifestDigest) || !ID.test(input.submissionId) ||
      !Number.isSafeInteger(input.briefRevision) || input.briefRevision < 0 ||
      !Number.isSafeInteger(input.labRound) || input.labRound < 1 ||
      !Number.isSafeInteger(input.version) || input.version < 1 ||
      !["revise", "pick"].includes(input.kind) ||
      !Array.isArray(input.notes) || input.notes.length > 12 ||
      (input.draft !== undefined && (typeof input.draft !== "string" || input.draft.length > 3000))) return null;
  const notes = [];
  for (const note of input.notes) {
    if (!note || typeof note !== "object" ||
        !Number.isSafeInteger(note.version) || note.version < 1 ||
        !["desktop", "phone"].includes(note.device) ||
        !Number.isSafeInteger(note.x) || note.x < 0 || note.x > 100 ||
        !Number.isSafeInteger(note.y) || note.y < 0 || note.y > 100 ||
        typeof note.text !== "string" || !note.text.trim() || note.text.length > 600) return null;
    notes.push({ version: note.version, device: note.device, x: note.x, y: note.y, text: note.text.trim() });
  }
  const draft = (input.draft ?? "").trim();
  if (input.kind === "revise" && !notes.length && !draft) return null;
  if (notes.reduce((sum, note) => sum + note.text.length, draft.length) > 3500) return null;
  return { ...input, notes, draft };
}

function scopeOf(objective: Objective): string | undefined {
  return objective.project?.name ?? objective.project?.root;
}
function digest(input: NativeDesignFeedbackInput): string {
  return createHash("sha256").update(JSON.stringify([
    input.session, input.objectiveId, input.reportId, input.runId, input.briefRevision,
    input.manifestDigest, input.labRound, input.submissionId, input.kind, input.version,
    input.notes, input.draft ?? "",
  ])).digest("hex");
}
function wordsOf(receipt: NativeFeedbackReceipt, review: NonNullable<ReturnType<typeof projectOwnedDesignReview>>): string[] {
  const chosen = review.variants.find(v => v.version === receipt.version);
  if (!chosen) return [];
  const notes = receipt.notes.map(note =>
    `V${note.version} / ${note.device} / ${note.x}% across, ${note.y}% down: ${note.text}`);
  if (receipt.draft) notes.push(`Regarding V${receipt.version} · ${chosen.name}: ${receipt.draft}`);
  if (receipt.kind === "revise") notes.unshift(`Refine V${receipt.version} · ${chosen.name} in another round.`);
  return notes;
}

/**
 * Reconcile one accepted record. This may be repeated after process death:
 * Design Mate's deterministic followup ID, domain-run replay and objective
 * adoption all converge on the same child, not another worker.
 */
export async function replayNativeDesignFeedback(objectiveId: string): Promise<NativeFeedbackResult> {
  const objective = readObjective(objectiveId);
  const receipt = objective?.nativeDesignFeedback;
  if (!objective || !receipt) return { status: "stale", message: "No current review receipt" };
  if (inProgress.has(objectiveId)) {
    return { status: "accepted", message: "Feedback is already being delivered", receiptId: receipt.submissionId };
  }
  inProgress.add(objectiveId);
  try {
    const review = projectOwnedDesignReview({
      sessionId: receipt.session, objectiveId,
      ...(scopeOf(objective) ? { activeProject: scopeOf(objective) } : {}),
    });
    if (!review || review.reportId !== receipt.reportId ||
        review.briefRevision !== receipt.briefRevision ||
        review.manifestDigest !== receipt.manifestDigest ||
        review.runId !== receipt.runId || review.labRound !== receipt.labRound ||
        !review.variants.some(v => v.version === receipt.version) ||
        receipt.notes.some(n => !review.variants.some(v => v.version === n.version))) {
      return { status: "stale", message: "The original design source is no longer current" };
    }
    if (receipt.state === "completed") {
      return { status: "completed", message: receipt.result ?? "Previously accepted", receiptId: receipt.submissionId };
    }
    const run = readDomainRun(receipt.runId);
    if (!run || run.status !== "completed" || run.request.objectiveId !== objectiveId)
      return { status: "stale", message: "The original design run is no longer available" };
    const notes = wordsOf(receipt, review);
    const outcome = await answerFromBoard(run, {
      ...(receipt.kind === "pick" ? { final: receipt.version } : {}),
      notes, ids: [receipt.submissionId],
    });
    if (/^I couldn't start that:/.test(outcome)) {
      return { status: "accepted", message: outcome, receiptId: receipt.submissionId };
    }
    mutateObjective(objectiveId, current => {
      if (!current || current.nativeDesignFeedback?.submissionId !== receipt.submissionId ||
          current.nativeDesignFeedback.digest !== receipt.digest) return null;
      return { ...current, nativeDesignFeedback: {
        ...receipt, state: "completed", result: outcome.slice(0, 400),
      } };
    });
    return { status: "completed", message: outcome, receiptId: receipt.submissionId };
  } catch {
    // The source remains on the Objective. Core's next scheduler pass can
    // replay the same deterministic receipt. Never claim a new lab ran.
    return { status: "accepted", message: "Feedback recorded; design continuation is awaiting retry", receiptId: receipt.submissionId };
  } finally {
    inProgress.delete(objectiveId);
  }
}

export async function submitNativeDesignFeedback(
  raw: NativeDesignFeedbackInput,
  activeProject?: string,
): Promise<NativeFeedbackResult> {
  const input = normalize(raw);
  if (!input) return { status: "invalid", message: "Invalid or oversized visual feedback" };
  const old = readObjective(input.objectiveId);
  if (!old) return { status: "stale", message: "The design decision is no longer available" };
  const same = old.nativeDesignFeedback;
  const hash = digest(input);
  if (same) {
    if (same.reportId !== input.reportId || same.submissionId !== input.submissionId ||
        same.digest !== hash) return { status: "busy", message: "This design already has an accepted answer" };
    // Even a successful ACK is no authority to resurface erased or foreign
    // project data. Replay through current source authorization first.
    const authorized = projectOwnedDesignReview({
      objectiveId: input.objectiveId, sessionId: input.session,
      ...(activeProject ? { activeProject } : {}),
    });
    if (!authorized || authorized.reportId !== same.reportId ||
        authorized.manifestDigest !== same.manifestDigest) {
      return { status: "stale", message: "The original design is no longer authorized" };
    }
    return replayNativeDesignFeedback(input.objectiveId);
  }
  const review = projectOwnedDesignReview({
    sessionId: input.session, objectiveId: input.objectiveId,
    ...(activeProject ? { activeProject } : {}),
  });
  if (!review || review.reportId !== input.reportId ||
      review.runId !== input.runId || review.manifestDigest !== input.manifestDigest ||
      review.labRound !== input.labRound || review.briefRevision !== input.briefRevision ||
      !review.variants.some(v => v.version === input.version) ||
      input.notes.some(n => !review.variants.some(v => v.version === n.version))) {
    return { status: "stale", message: "The original design changed. Review the current result." };
  }
  const receipt: NativeFeedbackReceipt = {
    session: input.session, reportId: input.reportId,
    runId: input.runId, briefRevision: input.briefRevision,
    manifestDigest: input.manifestDigest, labRound: input.labRound,
    submissionId: input.submissionId, digest: hash, kind: input.kind,
    version: input.version, notes: input.notes, draft: input.draft ?? "",
    state: "pending", at: new Date().toISOString(),
  };
  let accepted = false;
  const recorded = mutateObjective(input.objectiveId, current => {
    if (!current || current.nativeDesignFeedback ||
        current.status !== "needs_george" ||
        current.waitingOn?.reportId !== input.reportId ||
        (current.briefRevision ?? 0) !== input.briefRevision) return null;
    accepted = true;
    return { ...current, nativeDesignFeedback: receipt };
  });
  if (!accepted || !recorded) {
    const now = readObjective(input.objectiveId)?.nativeDesignFeedback;
    if (now && now.submissionId === input.submissionId && now.digest === hash)
      return replayNativeDesignFeedback(input.objectiveId);
    return { status: "busy", message: "This decision already changed or was answered" };
  }
  return replayNativeDesignFeedback(input.objectiveId);
}

/** Called from Core's existing Design Mate tick, not a separate background service. */
export async function resumeNativeDesignFeedback(): Promise<void> {
  const pending = listObjectives().filter(o =>
    o.nativeDesignFeedback?.state === "pending").slice(0, 15);
  for (const objective of pending) {
    await replayNativeDesignFeedback(objective.id);
  }
}

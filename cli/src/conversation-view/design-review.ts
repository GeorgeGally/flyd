import { readDomainRun } from "../command/store.js";
import { readObjective } from "../command/cos/objectives.js";
import { DESIGN_MATE, boardOpenedAt, labDir, readLab } from "../command/design-mate.js";
import { isBoardKey } from "./liesel.js";
import { join } from "node:path";
import { readOwnedDesignManifest } from "../command/design-artifact-access.js";
import { boardDeliveryHealth } from "../command/design-board.js";
import type { DesignArtifactEntry } from "../command/design-artifacts.js";

/** Only source-backed, versioned existing work; never a second decision or
 * a user-facing capability grant. Private paths and image bytes are omitted. */
export interface DesignReviewView {
  schema: "flyd.design-review.v1";
  objectiveId: string;
  runId: string;
  labRound: number;
  manifestDigest: string;
  briefRevision: number;
  reportId?: string;
  title: string;
  /** A user pick is not permission to write: this only tells the UI whether a project root exists. */
  canBuild: boolean;
  /** Current board feedback delivery status, never an action authority. */
  feedbackDelivery?: { status: string; message: string };
  state: "reviewable" | "no_preview" | "short" | "unverified";
  recommendation?: { version: number; reason: string; provenance: "creative-director" };
  /** Current existing Liesel board; not a second approval route. */
  board?: { key: string; label: "Open review" };
  variants: Array<{
    version: number;
    name: string;
    idea: string;
    critique?: string;
    quality: "pass" | "findings" | "unverified" | "not_run";
    desktop?: { artifactId: string; digest: string; bytes: number };
    phone?: { artifactId: string; digest: string; bytes: number };
  }>;
}

const line = (value: string, limit: number) =>
  value.replace(/\s+/g, " ").trim().slice(0, limit);

const image = (entries: readonly DesignArtifactEntry[], version: number,
  format: "desktop" | "phone") => {
  const entry = entries.find(item => item.version === version &&
    item.kind === "screenshot" && item.label.endsWith(" · " + format));
  return entry ? { artifactId: entry.artifactId, digest: entry.digest, bytes: entry.bytes } : undefined;
};

export function projectOwnedDesignReview(input: {
  objectiveId: string;
  sessionId: string;
  activeProject?: string;
}): DesignReviewView | null {
  if (!/^obj-[A-Za-z0-9-]{1,80}$/.test(input.objectiveId)) return null;
  const objective = readObjective(input.objectiveId);
  if (!objective || !["needs_george", "done", "working"].includes(objective.status)) return null;
  // A long Objective may have multiple design rounds: newest settled DomainRun
  // wins, but equal revision times are ambiguous and must not be guessed.
  const candidates = [...new Set(objective.runs)].flatMap(id => {
    const run = readDomainRun(id);
    return run && run.status === "completed" && run.owner === DESIGN_MATE &&
      run.request.objectiveId === objective.id && run.request.domain === "creative" &&
      (run.result?.artifacts ?? []).some(path => /manifest-[a-f0-9]{24}\.json$/.test(path))
      ? [run] : [];
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!candidates.length || (candidates.length > 1 &&
      candidates[0]!.updatedAt === candidates[1]!.updatedAt)) return null;
  const run = candidates[0]!;
  const manifest = readOwnedDesignManifest({ runId: run.id, sessionId: input.sessionId,
    ...(input.activeProject ? { activeProject: input.activeProject } : {}) });
  if (!manifest || manifest.objectiveId !== objective.id) return null;
  const lab = readLab(run.id);
  if (!lab || !Array.isArray(lab.versions) || !lab.versions.length ||
      !Number.isSafeInteger(lab.round) || lab.round < 1) return null;
  const versions = lab.versions.filter(version =>
    Number.isSafeInteger(version.n) && version.n > 0 &&
    typeof version.name === "string" && typeof version.idea === "string")
    .sort((a, b) => a.n - b.n).slice(0, 3);
  if (!versions.length || new Set(versions.map(v => v.n)).size !== versions.length) return null;
  const variants: DesignReviewView["variants"] = versions.map(version => {
    const desktop = image(manifest.artifacts, version.n, "desktop");
    const phone = image(manifest.artifacts, version.n, "phone");
    const page = manifest.artifacts.find(item => item.kind === "page" && item.version === version.n);
    const proof = version.quality;
    // A "pass" flag without an executed, source-matched check is not proof.
    // The Creative Director's own numeric score never upgrades it.
    const quality = version.qualityGate === "findings" || proof?.status === "findings"
      ? "findings" as const : version.qualityGate === "pass" &&
          proof?.status === "pass" && proof.sourceDigest === page?.digest &&
          Array.isArray(proof.checks) && proof.checks.some(check =>
            check.status === "pass" && check.sourceDigest === page.digest)
        ? "pass" as const : proof ? "unverified" as const : "not_run" as const;
    return {
      version: version.n, name: line(version.name, 80), idea: line(version.idea, 240),
      ...(version.critique ? { critique: line(version.critique, 380) } : {}),
      quality,
      ...(desktop ? { desktop } : {}),
      ...(phone ? { phone } : {}),
    };
  });
  const sameWait = objective.status === "needs_george" &&
    objective.waitingOn &&
    (objective.waitingOn.briefRevision === undefined ||
      objective.waitingOn.briefRevision === (objective.briefRevision ?? 0)) &&
    (objective.reportIds.includes(objective.waitingOn.reportId) ||
      (objective.pendingReport?.id === objective.waitingOn.reportId &&
       objective.pendingReport.committedWait));
  const state: DesignReviewView["state"] =
    !variants.some(v => v.desktop) ? "no_preview" :
      variants.some(v => v.quality === "findings") ? "short" :
        variants.some(v => v.quality === "unverified" || v.quality === "not_run") ? "unverified" :
          "reviewable";
  const best = lab.pick;
  const selected = variants.find(v => v.version === best);
  const current = readObjective(objective.id);
  if (!current || current.revision !== objective.revision) return null;
  return {
    schema: "flyd.design-review.v1", objectiveId: objective.id, runId: run.id,
    labRound: lab.round, manifestDigest: manifest.contentsDigest,
    briefRevision: objective.briefRevision ?? 0,
    ...(sameWait ? { reportId: objective.waitingOn!.reportId } : {}),
    title: line(run.request.intendedOutcome, 120), canBuild: !!run.request.project?.root, state, variants,
    ...(process.env.FLYD_LEGACY_LIESEL === "1" ? feedbackDeliveryForLab(labDir(run.id), {
      runUpdatedAt: run.updatedAt, boardPresent: Boolean(lab.board && !lab.board.ended),
      reopenedAt: boardOpenedAt(run.id),
    }) : {}),
    ...(process.env.FLYD_LEGACY_LIESEL === "1" && lab.board && !lab.board.ended && isBoardKey(lab.board.key) &&
      lab.board.dir === join(labDir(run.id), "board")
      ? { board: { key: lab.board.key, label: "Open review" as const } } : {}),
    ...(selected ? { recommendation: {
      version: selected.version, reason: line(selected.critique || selected.idea, 200),
      provenance: "creative-director" as const,
    } } : {}),
  };
}

/** Only stable user-facing words: never leak filesystem paths from transport errors. */
function feedbackDeliveryForLab(
  dir: string,
  board: { runUpdatedAt: string; boardPresent: boolean; reopenedAt: number },
): Pick<DesignReviewView, "feedbackDelivery"> {
  const state = boardDeliveryHealth(dir)?.status;
  const messages: Record<string, string> = {
    requires_upgrade: "Liesel needs an upgrade before Flyd can safely receive your feedback.",
    offline: "The review board is offline. Your feedback has not reached Flyd.",
    ack_retry: "Your notes are retained by Liesel, but Flyd could not confirm receipt yet.",
    journal_blocked: "Your notes are retained by Liesel; Flyd could not save a durable copy.",
    legacy_unconfirmed: "Feedback delivery was not confirmed by Liesel.",
    render_failed: "The review board reported a rendering failure.",
  };
  if (state && messages[state]) {
    return { feedbackDelivery: { status: state, message: messages[state] } };
  }
  const cutoff = Date.now() - 21 * 86_400_000;
  if (board.boardPresent && Date.parse(board.runUpdatedAt) < cutoff &&
      !(board.reopenedAt >= cutoff)) {
    return { feedbackDelivery: {
      status: "expired",
      message: "This board is no longer actively listened to. Open review to resume its listener before sending notes.",
    } };
  }
  return {};
}

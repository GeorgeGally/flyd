import { basename, dirname, isAbsolute } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import { readDomainRun, isDomainRunId } from "./store.js";
import { DESIGN_MATE, labDir } from "./design-mate.js";
import { readObjective } from "./cos/objectives.js";
import { originalBriefSourcesAuthorized } from "./cos/project-attempts.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { readAuthorizedDesignArtifact, type DesignArtifactEntry } from "./design-artifacts.js";

/**
 * Exact Objective-owned read boundary. Never accept a filename, project or
 * source authorization from the remote caller. activeProject must be resolved
 * by the authenticated conversation source, not by a query parameter.
 */
export function readOwnedDesignArtifact(input: {
  runId: string;
  artifactId: string;
  sessionId: string;
  activeProject?: string;
}): { entry: DesignArtifactEntry; bytes: Buffer } | null {
  if (!isDomainRunId(input.runId) || input.artifactId.length > 240) return null;
  const run = readDomainRun(input.runId);
  if (!run || run.owner !== DESIGN_MATE || run.request.domain !== "creative" ||
      run.status !== "completed" || !run.request.objectiveId) return null;
  const objective = readObjective(run.request.objectiveId);
  if (!objective || (objective.origin.sessionId?.replace(/^view:/, "") ?? "conversation") !== input.sessionId)
    return null;
  if (!objective.general && (objective.project?.name || objective.project?.root)) {
    const active = input.activeProject?.trim().toLowerCase();
    const names = [objective.project.name, objective.project.root?.replace(/[\\/]+$/, "")]
      .filter((name): name is string => Boolean(name)).map(name => name.trim().toLowerCase());
    if (!active || !names.includes(active)) return null;
  }
  const manifests = (run.result?.artifacts ?? []).filter(path =>
    /^manifest-[0-9a-f]{24}\.json$/.test(basename(path)));
  if (manifests.length !== 1) return null;
  const path = manifests[0]!;
  try {
    if (dirname(realpathSync(path)) !== realpathSync(labDir(run.id))) return null;
    const store = new IntelligenceEventStore();
    try {
      const current = readObjective(objective.id);
      if (!current || current.revision !== objective.revision) return null;
      const sources = [...new Set([...(current.contextRefs ?? []), ...(run.request.contextRefs ?? [])])];
      const localSourcesStillPresent = () => (run.request.contextRefs ?? []).every(ref => {
        if (!isAbsolute(ref)) return true;
        // Removing an attached original must revoke its derived local artifact.
        try { return lstatSync(ref).isFile(); } catch { return false; }
      });
      const sourceAuthorized = () => {
        const latest = readObjective(current.id);
        return !!latest && latest.revision === current.revision &&
          localSourcesStillPresent() &&
          originalBriefSourcesAuthorized({ ...latest, contextRefs: sources }, store);
      };
      return readAuthorizedDesignArtifact({
        manifestPath: path, runId: run.id, objectiveId: current.id,
        artifactId: input.artifactId, sources: run.request.contextRefs ?? [],
        sourceAuthorized,
      });
    } finally { store.close(); }
  } catch { return null; }
}

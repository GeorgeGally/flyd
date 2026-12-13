import { basename, dirname, isAbsolute } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import { readDomainRun, isDomainRunId } from "./store.js";
import { DESIGN_MATE, labDir } from "./design-mate.js";
import { readObjective } from "./cos/objectives.js";
import { originalBriefSourcesAuthorized } from "./cos/project-attempts.js";
import { IntelligenceEventStore } from "../intelligence/event-store.js";
import { inspectDesignArtifactManifest, readAuthorizedDesignArtifact,
  type DesignArtifactEntry, type DesignArtifactManifest } from "./design-artifacts.js";
import type { DomainRun } from "./types.js";
import type { Objective } from "./cos/types.js";

/** Read-only source boundary: resolve everything from the current owning
 * DomainRun and Objective. Never take a file path or project from the client. */
export type OwnedDesignScope = {
  runId: string;
  sessionId: string;
  activeProject?: string;
};

interface AuthorizedDesign {
  run: DomainRun;
  objective: Objective;
  manifestPath: string;
  sources: readonly string[];
  sourceAuthorized(): boolean;
}

function withOwnedDesign<T>(input: OwnedDesignScope,
  read: (owned: AuthorizedDesign) => T | null): T | null {
  if (!isDomainRunId(input.runId)) return null;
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
  const manifestPath = manifests[0]!;
  try {
    if (dirname(realpathSync(manifestPath)) !== realpathSync(labDir(run.id))) return null;
    const store = new IntelligenceEventStore();
    try {
      const current = readObjective(objective.id);
      if (!current || current.revision !== objective.revision) return null;
      const sources = [...new Set([...(current.contextRefs ?? []), ...(run.request.contextRefs ?? [])])];
      const localSourcesStillPresent = () => (run.request.contextRefs ?? []).every(ref => {
        if (!isAbsolute(ref)) return true;
        try { return lstatSync(ref).isFile(); } catch { return false; }
      });
      const sourceAuthorized = () => {
        const latest = readObjective(current.id);
        return !!latest && latest.revision === current.revision &&
          localSourcesStillPresent() &&
          originalBriefSourcesAuthorized({ ...latest, contextRefs: sources }, store);
      };
      return read({ run, objective: current, manifestPath,
        sources: run.request.contextRefs ?? [], sourceAuthorized });
    } finally { store.close(); }
  } catch { return null; }
}

/** Verified manifest metadata is suitable for a minimal, read-only UI card.
 * This does not authorize future reads; every byte request checks again. */
export function readOwnedDesignManifest(input: OwnedDesignScope): DesignArtifactManifest | null {
  return withOwnedDesign(input, owned =>
    inspectDesignArtifactManifest({
      path: owned.manifestPath, expectedRunId: owned.run.id,
      objectiveId: owned.objective.id, sources: owned.sources,
      sourceAuthorized: owned.sourceAuthorized,
    }));
}

/** Exact Objective-owned byte read. Never accept a filename, project or source
 * authorization from the remote caller; HTML is not trusted active content. */
export function readOwnedDesignArtifact(input: OwnedDesignScope & {
  artifactId: string;
}): { entry: DesignArtifactEntry; bytes: Buffer } | null {
  if (!input.artifactId || input.artifactId.length > 240) return null;
  return withOwnedDesign(input, owned =>
    readAuthorizedDesignArtifact({
      manifestPath: owned.manifestPath, runId: owned.run.id,
      objectiveId: owned.objective.id, artifactId: input.artifactId,
      sources: owned.sources, sourceAuthorized: owned.sourceAuthorized,
    }));
}

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";

/**
 * Immutable, local-only evidence references for already-owned Design Mate
 * files. These are NOT an artifact database, permission grant or public URL.
 * Use the owning Objective and its source policy before exposing bytes.
 */
export type DesignArtifactKind = "page" | "screenshot" | "comparison";
export interface DesignArtifactEntry {
  artifactId: string;
  version: number;
  kind: DesignArtifactKind;
  label: string;
  relativePath: string;
  digest: string;
  bytes: number;
  sourceScope: "private-local";
}
export interface DesignArtifactManifest {
  schema: "flyd.design-artifacts.v1";
  runId: string;
  objectiveId?: string;
  createdAt: string;
  /** Hashes identify sources without publishing private paths or mailbox data. */
  sourceRefDigests: string[];
  artifacts: DesignArtifactEntry[];
  /** Digest of canonical entry content; independent of timestamp and file name. */
  contentsDigest: string;
}

const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
function canonicalFile(lab: string, child: string): string {
  const full = join(lab, child);
  if (!existsSync(full) || !lstatSync(full).isFile()) throw new Error("Artifact is missing or not a regular file.");
  const resolved = realpathSync(full);
  if (!resolved.startsWith(lab + sep)) throw new Error("Artifact escaped the lab.");
  return resolved;
}
export function makeDesignArtifactManifest(input: {
  labFolder: string;
  runId: string;
  objectiveId?: string;
  sources?: string[];
  versions: Array<{ n: number; name: string; page: string; desktop: string; phone: string }>;
  comparison?: string;
  now?: () => Date;
}): { path: string; manifest: DesignArtifactManifest } {
  const lab = realpathSync(input.labFolder);
  if (!lstatSync(lab).isDirectory()) throw new Error("Artifact lab is not a directory.");
  if (!/^[A-Za-z0-9._-]{1,160}$/.test(input.runId)) throw new Error("Invalid design run.");
  const artifacts: DesignArtifactEntry[] = [];
  for (const version of input.versions) {
    if (!Number.isSafeInteger(version.n) || version.n < 1) throw new Error("Invalid version.");
    for (const [kind, child, suffix] of [
      ["page", version.page, "page"],
      ["screenshot", version.desktop, "desktop"],
      ["screenshot", version.phone, "phone"],
    ] as const) {
      const full = canonicalFile(lab, child);
      const bytes = readFileSync(full);
      if (!bytes.length || bytes.length > 40_000_000) throw new Error("Artifact is empty or too large.");
      const digest = sha(bytes);
      const rel = relative(lab, full);
      artifacts.push({ artifactId: `${input.runId}:v${version.n}:${suffix}:${digest.slice(0, 16)}`,
        version: version.n, kind, label: `V${version.n} · ${version.name.slice(0, 80)} · ${suffix}`,
        relativePath: rel, digest, bytes: bytes.length, sourceScope: "private-local" });
    }
  }
  if (input.comparison) {
    const full = canonicalFile(lab, input.comparison);
    const bytes = readFileSync(full), digest = sha(bytes);
    artifacts.push({ artifactId: `${input.runId}:comparison:${digest.slice(0, 16)}`,
      version: 0, kind: "comparison", label: "Design alternatives",
      relativePath: relative(lab, full), digest, bytes: bytes.length, sourceScope: "private-local" });
  }
  const contentsDigest = sha(JSON.stringify(artifacts));
  const manifest: DesignArtifactManifest = {
    schema: "flyd.design-artifacts.v1",
    runId: input.runId,
    ...(input.objectiveId ? { objectiveId: input.objectiveId } : {}),
    createdAt: (input.now ?? (() => new Date()))().toISOString(),
    sourceRefDigests: [...new Set((input.sources ?? []).map(ref => sha(ref)).slice(0, 32))],
    artifacts, contentsDigest,
  };
  const path = join(lab, `manifest-${contentsDigest.slice(0, 24)}.json`);
  if (existsSync(path)) {
    // Repeated handover after a crash reuses the original immutable receipt.
    // Never return a newly timestamped in-memory object that disagrees with disk.
    const existing = inspectDesignArtifactManifest({ path, expectedRunId: input.runId,
      objectiveId: input.objectiveId, sourceAuthorized: () => true });
    if (!existing || existing.contentsDigest !== contentsDigest) throw new Error("Existing artifact receipt is invalid.");
    return { path, manifest: existing };
  }
  writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  return { path, manifest };
}

/**
 * Explicit access fence for local consumers. Checks retained Objective/source
 * authorization at read time and verifies EACH content digest on read. An
 * erased source, changed file, symlink or foreign Objective yields nothing.
 */
export function inspectDesignArtifactManifest(input: {
  path: string;
  expectedRunId: string;
  objectiveId?: string;
  sourceAuthorized: () => boolean;
}): DesignArtifactManifest | null {
  if (!input.sourceAuthorized()) return null;
  try {
    const file = realpathSync(input.path), lab = dirname(file);
    if (!/^manifest-[0-9a-f]{24}\.json$/.test(basename(file))) return null;
    if (!lstatSync(input.path).isFile()) return null;
    const value = JSON.parse(readFileSync(file, "utf8")) as DesignArtifactManifest;
    if (value.schema !== "flyd.design-artifacts.v1" || value.runId !== input.expectedRunId
      || (input.objectiveId && value.objectiveId !== input.objectiveId)
      || !Array.isArray(value.artifacts) || value.artifacts.length > 64) return null;
    if (sha(JSON.stringify(value.artifacts)) !== value.contentsDigest
      || !basename(file).includes(value.contentsDigest.slice(0, 24))) return null;
    for (const item of value.artifacts) {
      if (!item || !/^[0-9a-f]{64}$/.test(item.digest)) return null;
      const full = canonicalFile(lab, item.relativePath);
      const bytes = readFileSync(full);
      if (sha(bytes) !== item.digest || bytes.length !== item.bytes) return null;
    }
    return input.sourceAuthorized() ? value : null;
  } catch { return null; }
}

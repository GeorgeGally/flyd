import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Only source evidence for the existing Design Mate / CoS checker; never a competing approval. */
export type DesignQualityStatus = "pass" | "findings" | "unavailable" | "not_run";
export interface DesignQualityCheck {
  method: "browser-journeys" | "impeccable-detector";
  status: DesignQualityStatus;
  sourceDigest: string;
  evidenceRef?: string;
  reason: string;
}
export interface DesignQualityEvidence {
  schema: "flyd.design-quality.v1";
  sourceDigest: string;
  checks: DesignQualityCheck[];
  status: DesignQualityStatus;
  /** An absent or unexecuted check can never make an Objective verified. */
  independentHumanProof: false;
}
/**
 * A mandatory check cannot be silently treated as optional just because the
 * adapter was unavailable. The gate is distinct from the tool's diagnostic
 * summary because disabled optional detectors may be legitimately not_run.
 */
export function assessDesignQualityGate(
  evidence: DesignQualityEvidence,
  required: readonly DesignQualityCheck["method"][],
): "pass" | "findings" | "unverified" {
  if (evidence.schema !== "flyd.design-quality.v1" ||
      !/^[0-9a-f]{64}$/.test(evidence.sourceDigest) ||
      !Array.isArray(evidence.checks) || required.length === 0) return "unverified";
  if (evidence.status === "findings") return "findings";
  if (evidence.status === "unavailable") return "unverified";
  const found = new Set<DesignQualityCheck["method"]>();
  for (const check of evidence.checks) {
    if (found.has(check.method) || check.sourceDigest !== evidence.sourceDigest ||
        !["pass", "findings", "unavailable", "not_run"].includes(check.status))
      return "unverified";
    found.add(check.method);
  }
  // Actual defects take precedence over an unavailable independent check.
  if (evidence.checks.some(check => check.status === "findings")) return "findings";
  if (evidence.checks.some(check => check.status === "unavailable") ||
      required.some(method => !evidence.checks.some(check => check.method === method && check.status === "pass")))
    return "unverified";
  return "pass";
}

type RunTool = (script: string, args: string[], env: NodeJS.ProcessEnv) =>
  { status: number | null; stdout: string; error?: Error };

const safeEnv = (): NodeJS.ProcessEnv => {
  // Do not pass connected source tokens, model credentials, private environment,
  // or provider secrets to external browsers or third-party detectors.
  const out: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL",
    "PLAYWRIGHT", "CHROME", "IMPECCABLE_BIN", "IMPECCABLE_ALLOW_LOCAL_TOOL"]) {
    if (process.env[key] !== undefined) out[key] = process.env[key];
  }
  out.CI = "1";
  return out;
};
const defaultRunner: RunTool = (script, args, env) => {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8", timeout: 90_000, maxBuffer: 256_000, env,
  });
  return { status: result.status, stdout: result.stdout ?? "", ...(result.error ? { error: result.error } : {}) };
};
function resultOf(method: DesignQualityCheck["method"], digest: string,
  result: ReturnType<RunTool>, reportFile: string): DesignQualityCheck {
  if (result.error || result.status === null) return {
    method, sourceDigest: digest, status: "unavailable", reason: "The checker did not complete.",
  };
  let receipt: { outcome?: unknown; overall?: unknown; source?: { sha256?: string } };
  try { receipt = JSON.parse(result.stdout); }
  catch { return { method, sourceDigest: digest, status: "unavailable", reason: "No valid checker receipt." }; }
  // Disallow spoofed clean output from the wrong source. Browser reports the
  // HTML digest. The detector CLI only scans a chosen exact local path.
  if (method === "browser-journeys" && receipt.source?.sha256 !== digest)
    return { method, sourceDigest: digest, status: "unavailable", reason: "Source digest mismatch." };
  const isPass = result.status === 0 && (receipt.overall === "pass" || receipt.outcome === "pass");
  const isFinding = result.status === 2 && (receipt.overall === "fail" || receipt.outcome === "findings");
  return {
    method, sourceDigest: digest,
    status: isPass ? "pass" : isFinding ? "findings" : "unavailable",
    ...(isPass || isFinding ? { evidenceRef: reportFile } : {}),
    reason: isPass ? "Executed checks reported no primary findings."
      : isFinding ? "Executed checks reported findings."
        : "The checker did not prove a usable result.",
  };
}

/**
 * Optional, local-only quality checks on a Design Mate-owned HTML lab.
 * Doesn't launch browsers unless the operator explicitly enables both flags.
 * No model call, new task or permission. Outputs remain under the lab folder.
 */
export function inspectDesignPage(input: {
  page: string;
  labFolder: string;
  version: number;
  run?: RunTool;
}): DesignQualityEvidence {
  const page = realpathSync(input.page);
  const lab = realpathSync(input.labFolder);
  if (!page.startsWith(lab + sep) || !statSync(page).isFile() || !/\.html?$/i.test(page))
    throw new Error("Quality source must be a real HTML page inside its own lab.");
  const digest = createHash("sha256").update(readFileSync(page)).digest("hex");
  const unavailable = (method: DesignQualityCheck["method"], reason: string): DesignQualityCheck => ({
    method, sourceDigest: digest, status: "unavailable", reason,
  });
  const skipped = (method: DesignQualityCheck["method"], reason: string): DesignQualityCheck => ({
    method, sourceDigest: digest, status: "not_run", reason,
  });
  if (process.env.FLYD_DESIGN_QUALITY !== "on")
    return { schema: "flyd.design-quality.v1", sourceDigest: digest,
      checks: [skipped("browser-journeys", "Design quality is disabled."),
        skipped("impeccable-detector", "Design quality is disabled.")],
      status: "not_run", independentHumanProof: false };
  const path = join(lab, "quality", `v${input.version}`);
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const runner = input.run ?? defaultRunner;
  const checks: DesignQualityCheck[] = [];
  if (process.env.FLYD_ALLOW_LOCAL_BROWSER === "1") {
    const script = fileURLToPath(new URL("../../scripts/design-journeys.mjs", import.meta.url));
    if (!existsSync(script)) checks.push(unavailable("browser-journeys", "Browser runner is missing."));
    else {
      const receipt = join(path, "browser", "journey.json");
      const execution = runner(script, [page, "--out", join(path, "browser")], safeEnv());
      checks.push(resultOf("browser-journeys", digest, execution, receipt));
    }
  } else checks.push(skipped("browser-journeys", "Explicit local browser authorization is absent."));
  if (process.env.IMPECCABLE_ALLOW_LOCAL_TOOL === "1" && process.env.IMPECCABLE_BIN) {
    const script = fileURLToPath(new URL("../../scripts/design-detector.mjs", import.meta.url));
    if (!existsSync(script)) checks.push(unavailable("impeccable-detector", "Detector adapter is missing."));
    else {
      const receipt = join(path, "detector", "detector-receipt.json");
      const execution = runner(script, [page, "--out", join(path, "detector")], safeEnv());
      checks.push(resultOf("impeccable-detector", digest, execution, receipt));
    }
  } else checks.push(skipped("impeccable-detector", "No explicitly approved local Detector."));
  // Tools may have run while a designer was still writing the source. Never
  // trust success from a prior byte revision, even with a valid tool receipt.
  const afterDigest = createHash("sha256").update(readFileSync(page)).digest("hex");
  if (afterDigest !== digest) {
    return { schema: "flyd.design-quality.v1", sourceDigest: afterDigest,
      checks: checks.map(item => ({ ...item, status: "unavailable", evidenceRef: undefined,
        sourceDigest: afterDigest, reason: "Design page changed during verification." })),
      status: "unavailable", independentHumanProof: false };
  }
  const statuses = checks.map(item => item.status);
  return {
    schema: "flyd.design-quality.v1", sourceDigest: digest, checks,
    status: statuses.includes("findings") ? "findings"
      : statuses.includes("unavailable") ? "unavailable"
        : statuses.every(status => status === "pass") ? "pass" : "not_run",
    independentHumanProof: false,
  };
}

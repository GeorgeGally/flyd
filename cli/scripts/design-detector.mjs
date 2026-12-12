#!/usr/bin/env node
/**
 * Explicit, isolated-by-policy (NOT OS sandboxed) adapter for Impeccable's
 * deterministic Detector. Never installs a package or uses npx: the operator
 * must provide an already-installed local binary and opt in to running it.
 *
 * IMPECCABLE_ALLOW_LOCAL_TOOL=1 IMPECCABLE_BIN=/abs/path/impeccable \
 *   node scripts/design-detector.mjs /abs/path/to/UI --out /tmp/detector-evidence
 *
 * Uses documented exit codes: 0 clean, 2 primary findings, 1 unavailable.
 * No code content is printed into Flyd chat; exact raw JSON stays local only
 * if explicitly requested with --out. External executable network behavior
 * requires a separate human security assessment / OS isolation.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const target = process.argv[2];
const at = process.argv.indexOf("--out");
const outDir = at < 0 ? null : process.argv[at + 1];
const receipt = {
  schema: "flyd.design-detector.v1",
  at: new Date().toISOString(),
  source: null,
  tool: { name: "impeccable", command: "detect --json", installedExplicitly: true },
  outcome: "unavailable",
  proof: { rendered: false, realUser: false, macNative: false, modelIndependent: true },
  rawEvidence: null,
  reason: "",
};
function finish(code) {
  if (outDir) {
    mkdirSync(outDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(outDir, "detector-receipt.json"), JSON.stringify(receipt, null, 2) + "\n", { mode: 0o600 });
  }
  process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
  process.exitCode = code;
}
function unavailable(reason) {
  receipt.reason = String(reason).slice(0, 220);
  finish(1);
}
if (!target || target.startsWith("-") || at >= 0 && (!outDir || outDir.startsWith("-"))) {
  unavailable("Supply a local UI file or folder and an optional --out directory.");
} else if (process.env.IMPECCABLE_ALLOW_LOCAL_TOOL !== "1" || !process.env.IMPECCABLE_BIN) {
  unavailable("Explicit local detector opt-in and IMPECCABLE_BIN are required; no automatic install.");
} else {
  try {
    const root = realpathSync(resolve(target));
    const bin = realpathSync(resolve(process.env.IMPECCABLE_BIN));
    if (!existsSync(root) || !statSync(root).isFile() && !statSync(root).isDirectory())
      throw new Error("Target must be an existing file or directory.");
    if (!statSync(bin).isFile()) throw new Error("Detector executable must be an existing local file.");
    receipt.source = { name: basename(root), kind: statSync(root).isDirectory() ? "directory" : "file" };
    // A third-party detector must never inherit Flyd's Gmail, provider,
    // OAuth, personal source, or model credentials just to inspect CSS.
    const allowedEnv = ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL",
      "NODE_ENV", "XDG_CONFIG_HOME", "XDG_CACHE_HOME"];
    const safeEnv = Object.fromEntries(allowedEnv.flatMap(key =>
      process.env[key] === undefined ? [] : [[key, process.env[key]]]));
    const result = spawnSync(bin, ["detect", "--json", root], {
      cwd: statSync(root).isDirectory() ? root : resolve(root, ".."),
      encoding: "utf8", timeout: 60_000, maxBuffer: 512_000,
      env: { ...safeEnv, CI: "1", NO_COLOR: "1" },
    });
    if (result.error) throw new Error(result.error.code === "ETIMEDOUT" ? "Detector timed out." : "Detector could not run.");
    if (![0, 1, 2].includes(result.status)) throw new Error("Detector produced an unrecognized exit status.");
    if (result.status === 1) throw new Error("Detector did not scan every requested target.");
    if (!result.stdout?.trim()) throw new Error("Detector returned no JSON evidence.");
    const parsed = JSON.parse(result.stdout);
    if (!parsed || typeof parsed !== "object") throw new Error("Detector JSON was not a structured scan result.");
    receipt.outcome = result.status === 0 ? "pass" : "findings";
    receipt.reason = result.status === 0 ? "No primary findings reported (advisories may remain)." : "Detector reported primary findings.";
    receipt.rawEvidence = { sha256: createHash("sha256").update(result.stdout).digest("hex"),
      ...(outDir ? { file: "detector.json" } : {}) };
    if (outDir) {
      mkdirSync(outDir, { recursive: true, mode: 0o700 });
      writeFileSync(join(outDir, "detector.json"), result.stdout, { mode: 0o600 });
    }
    finish(result.status);
  } catch (error) {
    unavailable(error instanceof Error ? error.message : "Detector result could not be validated.");
  }
}

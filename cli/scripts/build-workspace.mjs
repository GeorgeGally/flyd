// Builds the Workspace board (Excalidraw in a sandboxed frame) into Flyd dist. Its dependencies live in
// vendor/workspace-ui with their own lockfile, so Flyd Core's dependency graph does not grow.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const vendor = join(dirname(fileURLToPath(import.meta.url)), "..", "vendor", "workspace-ui");
function run(command, args) {
  const p = spawnSync(command, args, { cwd: vendor, stdio: "inherit" });
  if (p.error) throw p.error;
  if (p.status !== 0) throw new Error(`Workspace board build failed: ${command} (${p.status})`);
}
if (!existsSync(join(vendor, "node_modules", "esbuild"))) {
  run(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"]);
}
// The build itself refuses any dependency that is not permissively licensed.
run(process.execPath, ["build.mjs"]);

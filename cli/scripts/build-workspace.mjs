// Builds the Workspace board (Excalidraw in a sandboxed frame) into Flyd dist. Its dependencies live in
// vendor/workspace-ui with their own lockfile, so Flyd Core's dependency graph does not grow.
//
// The Workspace is an extra beside the chat (FLYD_WORKSPACE_ENABLED=0 turns it off), so a failure here (no network for the first install,
// say) must not stop Core from building: it is reported and the build goes on. With the board missing, its
// address answers "not built; run npm run build". FLYD_WORKSPACE_BUILD=required makes a failure fatal.
import { existsSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const vendor = join(dirname(fileURLToPath(import.meta.url)), "..", "vendor", "workspace-ui");
function run(command, args) {
  const p = spawnSync(command, args, { cwd: vendor, stdio: "inherit" });
  if (p.error) throw p.error;
  if (p.status !== 0) throw new Error(`${command} ${args.join(" ")} exited ${p.status}`);
}
const mtime = (path) => { try { return statSync(path).mtimeMs; } catch { return 0; } };
try {
  // Installed afresh when nothing is installed, or when the lockfile is newer than the last install.
  const installed = mtime(join(vendor, "node_modules", ".package-lock.json"));
  if (!installed || mtime(join(vendor, "package-lock.json")) > installed) {
    run(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"]);
  }
  // The build itself refuses any dependency that is not permissively licensed.
  run(process.execPath, ["build.mjs"]);
} catch (error) {
  const why = error instanceof Error ? error.message : String(error);
  if (process.env.FLYD_WORKSPACE_BUILD === "required") { console.error(`Workspace board build failed: ${why}`); process.exit(1); }
  console.warn(`postbuild: Workspace board NOT built (${why}). Flyd Core is unaffected; the Workspace stays unavailable until \`npm run build\` succeeds here.`);
}

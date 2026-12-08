// Builds the Workspace board into Flyd's dist: one script, one stylesheet and Excalidraw's own fonts, all
// served by Flyd itself so the board works with no network. Refuses to build if any package in the lockfile
// carries a licence outside the permissive set.
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "..", "dist", "workspace-ui");

const PERMISSIVE = new Set(["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "Unlicense", "CC0-1.0", "Zlib", "OFL-1.1", "BlueOak-1.0.0", "Python-2.0"]);
/** A licence expression passes when every AND part is permissive, or any OR choice is. */
export function permissive(expression) {
  const text = String(expression || "").trim();
  if (!text) return false;
  const names = text.replace(/[()]/g, " ").split(/\s+(?:AND|OR|WITH)\s+/i).map((part) => part.trim()).filter(Boolean);
  // A bracketed expression is not taken apart: every licence it names must be permissive.
  if (/[()]/.test(text) && /\bAND\b/i.test(text) && /\bOR\b/i.test(text)) return names.every((name) => PERMISSIVE.has(name));
  if (/\bWITH\b/i.test(text)) return false;
  return text.replace(/[()]/g, " ").split(/\s+OR\s+/i).some((choice) => choice.split(/\s+AND\s+/i).every((part) => PERMISSIVE.has(part.trim())));
}

// Packages whose lockfile entry states no licence, checked by hand at this exact version. A new version, or
// another package without a stated licence, fails the build until someone reads its licence and adds it here.
const CHECKED_BY_HAND = {
  "fuzzy@0.1.3": "MIT", // LICENSE-MIT in the package; package.json uses the old "licenses" array
  "khroma@2.1.0": "MIT", // its license file and readme ("MIT © Fabio Spampinato, Andrew Maney")
};

const lock = JSON.parse(await readFile(join(here, "package-lock.json"), "utf8"));
const refused = [];
const notices = [];
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path || entry.dev) continue;
  const name = path.replace(/^.*node_modules\//, "");
  const licence = entry.license || CHECKED_BY_HAND[`${name}@${entry.version}`];
  if (!permissive(licence)) refused.push(`${name}@${entry.version}: ${licence || "no licence stated"}`);
  notices.push(`${name}@${entry.version} — ${licence}`);
}
if (refused.length) throw new Error(`Workspace build refused: not permissively licensed:\n${refused.join("\n")}`);

await mkdir(out, { recursive: true });
await esbuild.build({
  entryPoints: { board: join(here, "src", "frame.js") },
  outdir: out,
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  conditions: ["production"],
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
  define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
  logLevel: "warning",
});
// Excalidraw fetches its canvas fonts from EXCALIDRAW_ASSET_PATH/fonts/. Every family but Xiaolai
// (12 MB of CJK glyphs, which fall back to the system font).
await mkdir(join(out, "fonts"), { recursive: true });
for (const family of ["Assistant", "Cascadia", "ComicShanns", "Excalifont", "Liberation", "Lilita", "Nunito", "Virgil"]) {
  await cp(join(here, "node_modules", "@excalidraw", "excalidraw", "dist", "prod", "fonts", family), join(out, "fonts", family), { recursive: true });
}
await writeFile(join(out, "THIRD-PARTY-NOTICES.txt"), [
  "Flyd Workspace board: packages built into this bundle, from vendor/workspace-ui/package-lock.json.",
  "The fonts under fonts/ ship with @excalidraw/excalidraw and keep their own licences (see that package).",
  "Each package's own licence text is in its folder under vendor/workspace-ui/node_modules after `npm ci`.",
  "The frame is derived from Liesel's Excalidraw embedding (MIT, Copyright (c) 2026 George Gally, Kun Chen).",
  "", ...notices.sort(), "",
].join("\n"));
console.log(`postbuild: Workspace board built (${notices.length} packages, all permissively licensed)`);

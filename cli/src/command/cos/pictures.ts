import { readFileSync, realpathSync, statSync } from "node:fs";
import { basename, extname, isAbsolute, join, relative } from "node:path";
import { homedir } from "node:os";

// The pictures a finished result names as its proof, opened read-only for the Chief of Staff's reviewer. Only files inside
// the work's own folders are opened: a result's text is a claim, and may not send any other picture on this Mac to a model.

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
const NAMED = /(?:~|\.{1,2})?[\w@%+=./-]+\.(?:png|jpe?g|webp)\b/gi;
const MAX_BYTES = 3_500_000;
export const MAX_PICTURES = 6;

export interface Picture { name: string; data: string }

function inside(root: string, path: string): boolean {
  const from = relative(root, path);
  return from !== "" && !from.startsWith("..") && !isAbsolute(from);
}

/** The local pictures `text` names that are inside `roots`, opened, and the names of those that could not be. */
export function localPictures(text: string, roots: string[]): { shown: Picture[]; named: string[] } {
  const real = roots.flatMap((root) => { try { return [realpathSync(root)]; } catch { return []; } });
  const shown = new Map<string, Picture>();
  const named = new Set<string>();
  for (const [found] of text.replace(/https?:\/\/\S+/g, " ").matchAll(NAMED)) {
    const path = found.startsWith("~/") ? join(homedir(), found.slice(2)) : found;
    const opened = (isAbsolute(path) ? [path] : real.map((root) => join(root, path))).some((candidate) => {
      try {
        const file = realpathSync(candidate);
        const type = TYPES[extname(file).toLowerCase()];
        const { size } = statSync(file);
        if (!type || !size || size > MAX_BYTES || !real.some((root) => inside(root, file))) return false;
        if (shown.has(file)) return true;
        if (shown.size >= MAX_PICTURES) return false;
        shown.set(file, { name: basename(file), data: `data:${type};base64,${readFileSync(file).toString("base64")}` });
        return true;
      } catch { return false; }
    });
    if (!opened) named.add(basename(path));
  }
  const seen = new Set([...shown.values()].map((picture) => picture.name));
  return { shown: [...shown.values()], named: [...named].filter((name) => !seen.has(name)) };
}

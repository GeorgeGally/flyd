/**
 * What the last read of George's documents found, so People can draw at once: who signed a letter
 * and which files named someone. Paths and signer names only, never a file's words. A writer is
 * offered only while the letter is unchanged; anything else waits for the next read.
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";

export interface LetterWriter { name: string; /** Path from the documents folder. */ source: string; stamp: string }
export interface LetterFile { source: string; stamp: string }
export interface DocumentIndex {
  root: string;
  writers?: LetterWriter[];
  /** Every letter file the last read looked at, signed or not: a later visit checks these again. */
  letters?: LetterFile[];
  /** The folders those letters were found in, so a later visit looks there and nowhere else. */
  roots?: string[];
  /** When his whole documents folder was last walked, to find letters in a new place. */
  walkedAt?: string;
  seen: Record<string, string[]>;
}

export function documentsRoot(): string | null {
  const set = process.env.FLYD_DOCUMENTS_DIR?.trim();
  if (set) return set;
  // A test never reads George's real documents.
  return process.env.VITEST ? null : join(homedir(), "Documents");
}

export const stampOf = (info: { mtimeMs: number; size: number }): string => `${info.mtimeMs}:${info.size}`;

export const documentIndexPath = (): string => join(process.env.FLYD_DIR?.trim() || FLYD_DIR, "people-documents.json");

export function readDocumentIndex(root: string): DocumentIndex {
  try {
    const held = JSON.parse(readFileSync(documentIndexPath(), "utf8")) as DocumentIndex;
    if (held.root === root && held.seen && typeof held.seen === "object") return held;
  } catch { /* nothing read yet */ }
  return { root, seen: {} };
}

export function writeDocumentIndex(index: DocumentIndex): void {
  try {
    const path = documentIndexPath();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(index) + "\n", { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, path);
  } catch { /* the next read finds it again */ }
}

export function letterWriters(): LetterWriter[] {
  const root = documentsRoot();
  if (!root || process.env.FLYD_PEOPLE === "0") return [];
  return (readDocumentIndex(root).writers ?? []).filter((writer) => {
    try { return stampOf(statSync(join(root, writer.source))) === writer.stamp; } catch { return false; }
  });
}

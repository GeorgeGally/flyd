/**
 * People George has corresponded with, read from the notes a mail import left in his raw archive.
 *
 * Each import note (frontmatter `source: mail-import`) is about one correspondent and opens with a
 * line like `Person: Jane Doe <jane@example.test> — the framer in Ubud. Based on 12 emails,
 * 2025-01 to 2026-11.` Nothing here reads mail: only those notes, which are already on disk. What
 * they say is what an import made of his mail, so a person found only here is shown as from email
 * and unconfirmed until George keeps them.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";

export interface MailPerson {
  name: string;
  /** Every address the import gave for this name, lower-case. */
  emails: string[];
  /** How the import said George knows them, when it did. */
  relation?: string;
  /** The note's "About them" lines. */
  about: string[];
  /** How many emails the import read for them, summed across addresses. */
  count: number;
  /** First and last month of their mail, YYYY-MM. */
  first?: string;
  last?: string;
}

/** Why an import note did not become someone on the People page. Counts only, never names. */
export interface MailSkipped { noPerson: number; noName: number }

export interface MailRead { people: MailPerson[]; notes: number; skipped: MailSkipped }

const EMPTY: MailRead = { people: [], notes: 0, skipped: { noPerson: 0, noName: 0 } };

export function mailNotesDir(): string | null {
  const flydDir = process.env.FLYD_DIR?.trim();
  // A test never reads George's real archive.
  if (!flydDir && process.env.VITEST) return null;
  return join(flydDir || FLYD_DIR, "raw");
}

const PERSON = /^Person:\s*(.+?)\s*<([^<>\s]+@[^<>\s]+)>\s*(.*)$/m;
const SPAN = /Based on (\d+) emails?, (\d{4}-\d{2}) to (\d{4}-\d{2})\.?\s*$/;

function frontmatterSource(text: string): string | undefined {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
  return block ? /^source:\s*(.+?)\s*$/m.exec(block)?.[1] : undefined;
}

function aboutLines(body: string): string[] {
  const lines: string[] = [];
  let inside = false;
  for (const line of body.split(/\r?\n/)) {
    const heading = /^([^-\s][^:]{0,60}):\s*$/.exec(line);
    if (heading) { inside = /^about them$/i.test(heading[1]!.trim()); continue; }
    const bullet = /^\s*-\s+(.+?)\s*$/.exec(line);
    if (inside && bullet) lines.push(bullet[1]!.slice(0, 400));
  }
  return lines;
}

/** One import note read into a correspondent, or why it is not one. */
export function parseMailNote(text: string): MailPerson | "not-mail" | "no-person" | "no-name" {
  if (frontmatterSource(text) !== "mail-import") return "not-mail";
  const person = PERSON.exec(text);
  if (!person) return "no-person";
  const name = person[1]!.replace(/\s+/g, " ").replace(/^["'“]+|["'”]+$/g, "").trim();
  // An address standing in for a name, or a name with no letters, cannot be shown as a person.
  if (!name || name.includes("@") || !/\p{L}/u.test(name)) return "no-name";
  const rest = person[3]!;
  const relation = /^[—–-]\s*(.+?)\.\s*(?:Based on\b|$)/.exec(rest)?.[1]?.trim();
  const span = SPAN.exec(rest);
  return {
    name, emails: [person[2]!.toLowerCase()], about: aboutLines(text),
    ...(relation ? { relation: relation.slice(0, 120) } : {}),
    count: span ? Number(span[1]) : 0,
    ...(span ? { first: span[2], last: span[3] } : {}),
  };
}

let held: { key: string; read: MailRead } | null = null;

/**
 * Every correspondent in the import notes. Two notes under the same full name are one person, as a
 * full name is everywhere else in People; a first name alone joins nothing.
 */
export function readMailPeople(dir: string | null = mailNotesDir()): MailRead {
  if (!dir || process.env.FLYD_PEOPLE === "0") return EMPTY;
  let files: string[];
  let key: string;
  try {
    files = readdirSync(dir).filter((file) => file.endsWith(".md") && file.includes("-mail")).sort();
    // The raw archive is append-only: the folder changes when a note is added or taken away.
    key = `${dir}|${statSync(dir).mtimeMs}|${files.length}`;
  } catch { return EMPTY; }
  if (held?.key === key) return held.read;
  const byName = new Map<string, MailPerson>();
  const skipped: MailSkipped = { noPerson: 0, noName: 0 };
  let notes = 0;
  for (const file of files) {
    let text: string;
    try { text = readFileSync(join(dir, file), "utf8"); } catch { continue; }
    const read = parseMailNote(text);
    if (read === "not-mail") continue;
    notes++;
    if (read === "no-person") { skipped.noPerson++; continue; }
    if (read === "no-name") { skipped.noName++; continue; }
    const single = read.name.split(" ").length === 1;
    // A first name alone could be anyone: each address stays its own person.
    const at = single ? `${read.name.toLowerCase()}|${read.emails[0]}` : read.name.toLowerCase();
    const same = byName.get(at);
    if (!same) { byName.set(at, read); continue; }
    for (const email of read.emails) if (!same.emails.includes(email)) same.emails.push(email);
    for (const line of read.about) if (!same.about.includes(line)) same.about.push(line);
    same.relation ??= read.relation;
    same.count += read.count;
    if (read.first && (!same.first || read.first < same.first)) same.first = read.first;
    if (read.last && (!same.last || read.last > same.last)) same.last = read.last;
  }
  const result: MailRead = { people: [...byName.values()], notes, skipped };
  held = { key, read: result };
  return result;
}

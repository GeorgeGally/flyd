import { extractKeywords } from "../lib/retrieval.js";

export type ContextRoute = "companion" | "work" | "recall";
const LIMITS: Record<ContextRoute, { profile: number; memory: number }> = {
  companion: { profile: 6_000, memory: 6_000 },
  work: { profile: 4_000, memory: 4_000 },
  recall: { profile: 6_000, memory: 12_000 },
};

/**
 * What holds whatever he asks: who he is, his people, what he promised. "What should I cook?" shares no word with
 * "he doesn't eat meat", so these fill the room that lines matching his words leave. The newest are kept first.
 */
const STANDING = ["who he is", "about me", "people", "commitments", "lately", "routines", "goals"];

// These sections are explicit instructions and must never be shortened.
const PROTECTED = new Set(["constraints", "how to be with me", "instructions", "safety", "preferences"]);
const ASSISTANT_VERBS = "call|tell|ask|share|send|write|speak|say|mention|use|keep|give|stop|avoid|feed|push|proceed|apologi[sz]e|need|be";
const INSTRUCTION = new RegExp(`^\\s*[-*]?\\s*(?:(?:always|never|must|do not|don['’]t)\\s+(?:${ASSISTANT_VERBS})|use|keep|give|stop|avoid|be)\\b`, "i");

export function isProfileInstruction(text: string): boolean { return INSTRUCTION.test(text); }

interface Line { section: string; text: string; mandatory: boolean; score: number }

function lines(text: string, keywords: string[], profile: boolean): Line[] {
  let section = "";
  let aboutCount = 0;
  const out: Line[] = [];
  for (const raw of text.split("\n")) {
    const heading = /^##\s+(.+)/.exec(raw);
    if (heading) { section = heading[1]!.trim(); continue; }
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const mandatory = profile && (PROTECTED.has(section.toLowerCase()) || isProfileInstruction(line) || (section === "About me" && aboutCount++ < 2));
    const low = line.toLowerCase();
    const score = keywords.filter((word) => low.includes(word)).length;
    out.push({ section, text: line, mandatory, score });
  }
  return out;
}

function identity(text: string): string {
  return text.replace(/^[-*]\s*/, "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, "").replace(/\s+/g, " ").toLowerCase().trim();
}

function selectedLines(items: Line[], cap: number, seen: Set<string>): string {
  const chosen = items.filter((item) => item.mandatory);
  for (const item of chosen) seen.add(identity(item.text));
  let length = chosen.reduce((sum, item) => sum + item.text.length + item.section.length + 4, 0);
  for (const item of items.filter((item) => !item.mandatory && item.score > 0).sort((a, b) => b.score - a.score)) {
    const key = identity(item.text);
    if (seen.has(key) || length + item.text.length > cap) continue;
    chosen.push(item); seen.add(key); length += item.text.length + item.section.length + 4;
  }
  const dated = (item: Line): string => /(20\d{2}-\d{2}-\d{2})\D*$/.exec(item.text)?.[1] ?? "";
  const standing = STANDING.flatMap((section) => items.filter((item) => !item.mandatory && item.section.toLowerCase() === section)
    .sort((a, b) => dated(b).localeCompare(dated(a))));
  for (const item of standing) {
    const key = identity(item.text);
    if (seen.has(key) || length + item.text.length > cap) continue;
    chosen.push(item); seen.add(key); length += item.text.length + item.section.length + 4;
  }
  return chosen.map((item) => `[${item.section}] ${item.text}`).join("\n");
}

export function budgetPersonalContext(input: { profile: string; memory: string; query: string; route: ContextRoute }): string {
  const keywords = extractKeywords(input.query);
  if (/\b(?:vent(?:ing)?|long day|tired|exhausted|overwhelmed)\b/i.test(input.query)) keywords.push("tired", "exhaust", "stress", "rough", "burnout");
  const limits = LIMITS[input.route];
  const seen = new Set<string>();
  const profile = selectedLines(lines(input.profile, keywords, true), limits.profile, seen);
  const memory = selectedLines(lines(input.memory, keywords, false), limits.memory, seen);
  return [profile ? `## George's profile (USER.md; explicit instructions take priority)\n${profile}` : "", memory ? `## Flyd memory (curated, possibly stale)\n${memory}` : ""].filter(Boolean).join("\n\n");
}

/** A reply over its room, cut in the middle: how it starts and how it ends (often an offer) are what he follows up. */
function clipMiddle(text: string, room: number): string {
  if (text.length <= room) return text;
  const mark = "\n(…cut…)\n";
  const tail = Math.floor((room - mark.length) / 3);
  return `${text.slice(0, room - mark.length - tail)}${mark}${text.slice(-tail)}`;
}

/**
 * The conversation as the model reads it. Every message of his stays whole. The answer to his last one and the
 * last thing Flyd said always stay, clipped if long; the other replies fill what room is left, newest first, and
 * from the first that does not fit every older one goes, so the thread has no hole in it.
 */
export function budgetHistory<T extends { role: string; content: string }>(history: T[], route: ContextRoute): T[] {
  const cap = route === "work" ? 8_000 : 12_000;
  const roles = history.map((turn) => turn.role);
  const anchors = new Set([
    roles.indexOf("assistant", roles.lastIndexOf("user") + 1),
    roles.lastIndexOf("assistant"),
  ].filter((index) => index >= 0));
  const turns = history.map((turn, index) => anchors.has(index) ? { ...turn, content: clipMiddle(turn.content, Math.floor(cap / anchors.size)) } : turn);
  let used = [...anchors].reduce((sum, index) => sum + turns[index]!.content.length, 0);
  let full = false;
  const kept: T[] = [];
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    if (!anchors.has(index)) {
      if (turn.role !== "user") full ||= used + turn.content.length > cap;
      if (turn.role !== "user" && full) continue;
      used += turn.content.length;
    }
    kept.push(turn);
  }
  return kept.reverse();
}

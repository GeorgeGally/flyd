import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { commandDir, withFileLock, writeJsonFile } from "../store.js";
import type { LeadId } from "./leads.js";
import type { MayDo } from "./responsibilities.js";

/**
 * A stated, not-yet-accepted remit. Flyd says the deal in one sentence; George's
 * own next message accepts, edits or declines it. A model's arguments never accept.
 */
export interface RemitProposal {
  sessionId: string;
  turnId?: string;
  leadId: LeadId;
  subjectKind: "project" | "area";
  subject: string;
  /** George's words that prompted the proposal: the remit's accepted intent. */
  words: string;
  mayDo: MayDo[];
  at: string;
}

const TTL_MS = 24 * 60 * 60_000;
const YES = /^\s*(?:y|yes|yep|yeah|yup|ok|okay|sure|go|go ahead|do it|deal|please do|sounds good|perfect|great|correct|that'?s right|confirmed?)\b[\s.!,]*(?:thanks|thank you|please)?[\s.!]*$/i;
const NO = /^\s*(?:no|nope|nah|don'?t|do not|cancel|never ?mind|stop|not now)\b/i;
const JUST_LOOK = /\b(?:just|only)\s+(?:tell|look|watch|flag|report|let me know)\b|\bdon'?t\s+(?:fix|change|touch|prepare)\b|\bno fixing\b/i;

function file(dir = commandDir()): string { return join(dir, "entourage", "proposals.json"); }

function read(path: string): RemitProposal[] {
  if (!existsSync(path)) return [];
  try { const rows = JSON.parse(readFileSync(path, "utf8")) as RemitProposal[]; return Array.isArray(rows) ? rows : []; }
  catch { return []; }
}

export function proposeRemit(proposal: RemitProposal, dir = commandDir()): RemitProposal {
  const path = file(dir);
  withFileLock(path, () => {
    const now = Date.parse(proposal.at);
    const rows = read(path).filter((item) => item.sessionId !== proposal.sessionId && now - Date.parse(item.at) < TTL_MS);
    writeJsonFile(path, [...rows, proposal].slice(-50));
  });
  return proposal;
}

export type Answer = { kind: "yes"; mayDo?: MayDo[] } | { kind: "no" } | { kind: "unclear" };

/** Read George's own reply to a stated proposal. Ambiguity is never acceptance. */
export function answerTo(words: string): Answer {
  const text = words.trim();
  if (!text) return { kind: "unclear" };
  if (JUST_LOOK.test(text) && /^\s*(?:y|yes|yep|yeah|ok|okay|sure|go|do it|fine)\b/i.test(text)) return { kind: "yes", mayDo: ["look"] };
  if (YES.test(text)) return { kind: "yes" };
  if (NO.test(text)) return { kind: "no" };
  return { kind: "unclear" };
}

/** The pending proposal for this chat, if it is from an earlier turn and still fresh. */
export function pendingProposal(sessionId: string, turnId: string | undefined, now = new Date(), dir = commandDir()): RemitProposal | null {
  const found = read(file(dir)).find((item) => item.sessionId === sessionId);
  if (!found || now.getTime() - Date.parse(found.at) >= TTL_MS) return null;
  // The same turn that produced the proposal cannot also accept it.
  if (turnId && found.turnId === turnId) return null;
  return found;
}

export function clearProposal(sessionId: string, dir = commandDir()): void {
  const path = file(dir);
  withFileLock(path, () => {
    const rows = read(path);
    if (rows.some((item) => item.sessionId === sessionId)) writeJsonFile(path, rows.filter((item) => item.sessionId !== sessionId));
  });
}

/** Drops every proposal made in chat up to the chat erasure: each keeps his words. Returns the proposals dropped. */
export function purgeChatErasedProposals(erasedAt: string, dir = commandDir()): number {
  const path = file(dir);
  let dropped = 0;
  withFileLock(path, () => {
    const rows = read(path);
    const kept = rows.filter((item) => !(Date.parse(item.at) <= Date.parse(erasedAt)));
    dropped = rows.length - kept.length;
    if (dropped) writeJsonFile(path, kept);
  });
  return dropped;
}

/** One plain sentence stating the deal. */
export function proposalSentence(name: string, subject: string, mayDo: MayDo[], watching: string): string {
  const doing = mayDo.includes("prepare")
    ? "look into problems and prepare fixes or drafts on branches"
    : "look into things and tell you what matters";
  return `${name} will look after ${subject}: ${watching ? "watch " + watching + ", " : ""}${doing}. It won't land, send, publish or spend anything without you. OK?`;
}

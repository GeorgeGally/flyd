import { readAgenda } from "../../runtime/agenda.js";
import { activeResponsibility, listResponsibilities } from "../entourage/responsibilities.js";
import type { Objective } from "./types.js";

const STANDING_CADENCE = /\b(?:every|each)\s+(?:hour|day|morning|evening|night|week|month)\b|\b(?:hourly|daily|weekly|monthly|regular(?:ly)?\s+(?:updates?|reports?|checks?))\b/i;
const STANDING_TRACK = /\b(?:keep track of|keep an eye on|keep (?:it|this|things?|\w+)\s+(?:improving|going|running|updated)|watch (?:over|it|for)|monitor)\b/i;

const STOP = new Set(["keep", "track", "improving", "every", "hour", "hours", "hourly", "daily", "weekly", "monthly", "regular", "updates", "update", "report", "reports", "know", "going", "about", "there", "their", "them", "they", "this", "that", "with", "from", "into", "what", "when", "will", "have", "been", "want", "need", "please", "george", "flyd", "make", "sure", "going"]);

const BLOCKER = /\b(?:stale|outdated|old database|last updated|from\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|not running|isn't running|not configured|never (?:started|configured|set up|ran)|didn'?t start|did not start|cannot|can'?t|couldn'?t|blocked|unavailable|no access|missing|unverified|not verified|only if|not checked|wasn'?t checked|stopped|optimistic|paper (?:trading|baseline)|simulated)\b/i;

export interface StandingAsk {
  part: string;
  cadence: string;
  tokens: string[];
  recurring: boolean;
  tracking: boolean;
}

function subjectTokens(text: string): string[] {
  return [...new Set((text.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []).filter((word) => !STOP.has(word)))];
}

function sharesToken(tokens: string[], text: string): boolean {
  if (!tokens.length) return true;
  const haystack = text.toLowerCase();
  return tokens.some((token) => haystack.includes(token));
}

function cadenceOf(part: string): string {
  if (/\b(?:every\s+hour|hourly)\b/i.test(part)) return "hourly";
  if (/\b(?:every\s+day|each day|daily)\b/i.test(part)) return "daily";
  if (/\b(?:every\s+week|each week|weekly)\b/i.test(part)) return "weekly";
  if (/\b(?:every\s+month|each month|monthly)\b/i.test(part)) return "monthly";
  return "regular";
}

export function standingAskOf(objective: Pick<Objective, "words" | "origin" | "round">): StandingAsk | undefined {
  if (objective.round || objective.origin.surface === "round" || objective.origin.surface === "initiative") return undefined;
  const words = objective.words.replace(/\s+/g, " ").trim();
  if (!words) return undefined;
  const recurring = STANDING_CADENCE.test(words)
    && /\b(?:let me know|tell me|update|updates|report|reports|brief|notify|send|check|keep|track|watch|monitor|show me|message me)\b/i.test(words);
  const tracking = STANDING_TRACK.test(words);
  if (!recurring && !tracking) return undefined;
  const sentences = words.split(/(?<=[.!?])\s+/);
  const clause = sentences.find((sentence) => STANDING_CADENCE.test(sentence) || STANDING_TRACK.test(sentence)) ?? words;
  const part = clause.replace(/\s+/g, " ").trim().slice(0, 220);
  return { part, cadence: cadenceOf(part), tokens: subjectTokens(words), recurring, tracking };
}

export function standingSatisfied(objective: Pick<Objective, "words" | "origin" | "round" | "responsibilityId">, ask: StandingAsk): boolean {
  if (ask.recurring) {
    if (process.env.VITEST && !process.env.FLYD_DIR && !process.env.FLYD_AGENDA_DIR) return false;
    let items: ReturnType<typeof readAgenda> = [];
    try { items = readAgenda(); } catch { items = []; }
    const hasAgenda = items.some((item) => item.enabled && item.repeat !== "none" && sharesToken(ask.tokens, item.task));
    if (!hasAgenda) return false;
  }
  if (ask.tracking) {
    const linked = objective.responsibilityId ? activeResponsibility(objective.responsibilityId) : null;
    if (linked) return true;
    let owned: ReturnType<typeof listResponsibilities> = [];
    try { owned = listResponsibilities(); } catch { owned = []; }
    const hasRemit = owned.some((item) => item.state === "active"
      && (sharesToken(ask.tokens, `${item.subject.label} ${item.desiredOutcome}`) || sharesToken(ask.tokens, item.desiredOutcome)));
    if (!hasRemit) return false;
  }
  return true;
}

export function standingBlockerFrom(result: string, missing = ""): string {
  const short = missing.replace(/\s+/g, " ").trim();
  if (short) return short.slice(0, 200).replace(/[.!?]+$/, "") + ".";
  const sentences = result.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  const found = sentences.find((sentence) => BLOCKER.test(sentence));
  if (!found) return "";
  const clean = found.split(/;\s*/)[0]!.replace(/\s+/g, " ").trim().slice(0, 200).replace(/[.!?]+$/, "");
  return clean ? `${clean}.` : "";
}

export function standingNextStep(blocker: string, cadence: string): string {
  const label = cadence === "regular" ? "regular" : cadence;
  if (/\b(?:stale|outdated|old|last updated|from\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|paper|simulated|optimistic|database)\b/i.test(blocker)) {
    return `Tell me whether to check the live state instead and set up the ${label} updates from it.`;
  }
  return `Tell me how you want to proceed so I can set up the ${label} updates.`;
}

function withStop(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function standingGapNote(gap: NonNullable<Objective["standingGap"]>): string {
  const cadence = cadenceOf(gap.part) === "regular" ? "regular" : cadenceOf(gap.part);
  const blocker = withStop(gap.blocker);
  const next = withStop(gap.next);
  const lead = `The ${cadence} updates never started.`;
  return blocker.toLowerCase().startsWith(lead.toLowerCase()) ? `${blocker} ${next}` : `${lead} ${blocker} ${next}`;
}

export function standingFollowUpNote(objective: Pick<Objective, "words" | "standingFollowUp">): string {
  if (!objective.standingFollowUp) return "";
  const ask = standingAskOf({ words: objective.words, origin: { surface: "chat" } });
  const cadence = ask?.cadence === "regular" || !ask ? "regular" : ask.cadence;
  return `I'm still carrying on with the ${cadence} updates until they are running or I can name what blocks them.`;
}

export function standingNoteOf(objective: Pick<Objective, "words" | "standingGap" | "standingFollowUp">): string {
  if (objective.standingGap) return standingGapNote(objective.standingGap);
  return standingFollowUpNote(objective);
}

export function standingRecordLine(objective: Pick<Objective, "words" | "standingGap" | "standingFollowUp">): string {
  if (objective.standingGap) return `Standing part not done (${objective.standingGap.part}): ${standingGapNote(objective.standingGap)}`;
  if (objective.standingFollowUp) return `Standing part still being carried on: ${standingFollowUpNote(objective)}`;
  return "";
}

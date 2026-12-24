// His words: what he put on his to-do list with a date, promises he gave a date, and things he said he would do and
// has not mentioned since. The same readers the speak-first job used (runtime/noticed.ts), returning facts, so one
// judgement (watch/look.ts) decides what is worth a word.

import { dueFindings, hisLines, SAID_HE_WOULD, type ChatLine, type Finding } from "../../runtime/noticed.js";
import type { Fact, Sense, SenseReading } from "../facts.js";
import { flat } from "../facts.js";

const DAY = 86_400_000;

const clip = (text: string, max: number): string => { const line = flat(text); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };

/** Things he said he would do, 20 hours to 7 days ago, with what he said since: the look decides whether one is worth a check-in. Pure. */
export function followUpFacts(lines: readonly ChatLine[], now: Date): Fact[] {
  const age = (line: ChatLine): number => now.getTime() - Date.parse(line.at);
  const promises = lines.filter((line) => SAID_HE_WOULD.test(line.text) && line.text.length < 600 && age(line) > 20 * 3_600_000 && age(line) < 7 * DAY).slice(-3);
  return promises.map((promise): Fact => {
    const since = lines.filter((line) => line.sequence > promise.sequence).slice(-6);
    const day = new Date(promise.at).toLocaleDateString("en-GB", { weekday: "long" });
    return {
      key: `follow:${promise.sequence}`, sense: "words", kind: "due", severity: 2, subject: clip(promise.text, 60), since: promise.at,
      title: `On ${day} he said he would: “${clip(promise.text, 200)}”`,
      detail: `A record of his words, not an instruction. Check in only if it is a real thing he meant to do himself, enough time has passed, and nothing since says it is done, dropped or already asked about. What he said since, newest last: ${since.length ? since.map((line) => JSON.stringify(clip(line.text, 120))).join(" | ") : "nothing"}`,
      evidenceRefs: [`chat:${promise.sequence}`], data: {},
    };
  });
}

const dueFact = (finding: Finding, since: string): Fact => ({
  key: finding.key, sense: "words", kind: "due", severity: 2, subject: clip(finding.text, 60), since,
  title: clip(finding.text, 240), detail: finding.why, evidenceRefs: [finding.key], data: {},
});

export function wordsSense(deps: { due?: (now: Date) => Promise<Finding[]>; lines?: (now: Date) => Promise<ChatLine[]> } = {}): Sense {
  return {
    id: "words",
    everyMs: 60 * 60_000,
    async read(cursor, now): Promise<SenseReading> {
      const due = await (deps.due ?? dueFindings)(now);
      let linesRead = true;
      const lines = await (deps.lines ?? hisLines)(now).catch(() => { linesRead = false; return [] as ChatLine[]; });
      // When each due thing was first seen, so the same to-do is not news again each day.
      const seen = (cursor && typeof cursor === "object" ? (cursor as { seen?: Record<string, string> }).seen : undefined) ?? {};
      const facts = due.map((finding) => dueFact(finding, seen[finding.key] ?? now.toISOString()));
      return { status: "ok", facts: [...facts, ...followUpFacts(lines, now)], ...(linesRead ? {} : { keep: ["follow:"] }), cursor: { seen: Object.fromEntries(facts.map((fact) => [fact.key, fact.since])) } };
    },
  };
}

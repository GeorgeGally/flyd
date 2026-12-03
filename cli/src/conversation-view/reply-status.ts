import { isPlaceholderStatus, relayStatus, type InFlightTool } from "./status-text.js";

// The one quiet line under each of Flyd's replies: what it is doing while the turn runs, then a finished line that
// stays. It is built only from real progress (the tool calls and turn states the desk is told about), phrased in
// plain words. While working it says nothing until a real step is seen; a step is never invented. Pure and dependency-light:
// the desk stores the result and the page draws it.

/** A reply's status line: updating while Flyd works, then finished and kept. */
export interface ReplyStatus {
  text: string;
  state: "working" | "done";
}

const MAX_CHARS = 90;
const FINISHED = " · finished";

/** Turn states every reply goes through; they say nothing George could tie to anything. */
const GENERIC = /^(?:working out what you need|thinking(?: it through)?|reading your message)$/i;
/** What a tool-less fallback or a model switch would leak: raw tool names, model ids and plumbing. */
const JARGON = /^(?:using |switching to )|[a-z]+_[a-z_]+|(?:^|\s)(?:https?:\/\/|\/Users\/|~\/)/i;

/** A step in plain words, or `""` when it is a placeholder, a bare turn state or jargon. Never invents one. */
export function statusStep(step: string, tool?: InFlightTool): string {
  const line = relayStatus(step.replace(/\s+/g, " ").trim(), tool).replace(/[.…]+$/, "").trim();
  if (!line || isPlaceholderStatus(line) || GENERIC.test(line) || JARGON.test(line)) return "";
  return line.length > MAX_CHARS ? `${line.slice(0, MAX_CHARS - 1).trimEnd()}…` : line;
}

/** Gerunds Flyd's steps open with, and the plain past they become once the work is done. */
const PAST: Record<string, string> = {
  searching: "Searched", reading: "Read", looking: "Looked", checking: "Checked", creating: "Created", drafting: "Drafted",
  making: "Made", thinking: "Thought", writing: "Wrote", scheduling: "Scheduled", getting: "Got", starting: "Started",
  opening: "Opened", finding: "Found", sending: "Sent", building: "Built", fixing: "Fixed", updating: "Updated",
  adding: "Added", editing: "Edited", saving: "Saved", comparing: "Compared", confirming: "Confirmed", reviewing: "Reviewed",
  working: "Worked", remembering: "Remembered", listing: "Listed", asking: "Asked",
};

/** "Searching the web: F1 results" → "Searched the web: F1 results"; a step that is not a gerund is kept as it is. */
function pastOf(step: string): string {
  const [first = "", ...rest] = step.split(" ");
  const past = PAST[first.toLowerCase()];
  return past ? [past, ...rest].join(" ") : step;
}

/** Steps that only take in what George sent: looking at it proves no work was done, so it never earns "finished". */
const INTAKE_ONLY = /^(?:looking at (?:your|the) screenshots?|reading your (?:message|document|documents|file|files))$/i;

/**
 * The line a finished reply keeps: its last real step in the past, then "finished". "finished" claims work was done,
 * so it appears only after a step that did some; a reply with no step, or only one that took in his message
 * (a screenshot looked at), says a plain "Replied".
 */
export function finishedStatus(lastStep: string | undefined): ReplyStatus {
  const step = lastStep?.trim();
  if (!step || INTAKE_ONLY.test(step.replace(/[.…]+$/, ""))) return { text: "Replied", state: "done" };
  return { text: `${pastOf(step).replace(/[.…]+$/, "")}${FINISHED}`, state: "done" };
}

/** The line shown while Flyd works: its latest real step, or nothing yet. */
export function workingStatus(step: string | undefined): ReplyStatus | undefined {
  return step ? { text: step, state: "working" } : undefined;
}

/** A line stored with a finished reply, read back; anything else is dropped. */
export function storedStatus(value: unknown): ReplyStatus | undefined {
  return typeof value === "string" && value.trim() && value.length <= MAX_CHARS + FINISHED.length + 1
    ? { text: value, state: "done" }
    : undefined;
}

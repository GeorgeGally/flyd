import { createHash } from "node:crypto";
import { billsPerCall, modelRoutes, refuseOpenCodeRule, refusePayPerUse } from "../runtime/model-routing.js";
import { boundedOutputTokens, boundedThinking, deepseekShortAnswer } from "../runtime/claude-thinking.js";
import { cutOffReply, readClaudeReply } from "../runtime/claude-reply.js";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ClaudeUsage } from "../lib/claude-spend.js";
import { opencodeEndpoint, opencodeHeaders } from "../runtime/opencode-headers.js";
import { namesBackstage } from "../runtime/honesty-check.js";
import { plainSaid } from "../lib/backstage.js";
import { clipAtThought } from "../lib/clip-text.js";
import { chatCacheEpoch } from "./chat-cache-erasure.js";

// Plain-English summaries of the assistant's replies, so the captain can read
// the outcome first and open the full reply only when he wants it.
//
// A summary is what the reply comes to for him in at most three short lines,
// outcome first, its links and numbers kept. Staff chatter (progress, review
// findings, check status, internal calls, an acknowledgement) is marked
// routine so the view can mute it and the island can stay quiet.
//
// A reply can carry its own summary: its leading lines that start with "» "
// (up to about three sentences). Any other long reply gets a short summary
// from OpenCode Go, then a configured fallback, cached on disk and asked
// for at most once per reply; until then, and without a provider,
// digestReply() builds one locally from the reply's lead sentence and every
// point or paragraph it reports. FLYD_SUMMARY_ALWAYS=1 also asks the model for
// replies that carry their own summary, to compare the two.
// PRIVACY: this sends the reply text to that provider. FLYD_VIEW_SUMMARIES=0
// turns model summaries off; "» " summaries never leave the machine.

/** What a model answers for a reply with no outcome, decision or ask. */
export const ROUTINE = "ROUTINE";

/** Whether a model's answer is ROUTINE, however it dressed it ("ROUTINE.", "**Routine**"). */
export function isRoutineAnswer(text: string): boolean {
  return text.replace(/[^a-z]/gi, "").toUpperCase() === ROUTINE;
}

export const SUMMARY_PROMPT =
  "You are Flyd, George's personal assistant. Tell him at a glance what the reviewed work report means for him. " +
  "Say at most three short lines of plain prose, never a list, a heading or a table. " +
  "Lead with the outcome: what landed or went live, else the decision only he can make, else what is stuck and what happens next. " +
  "The chief of staff and teams settle routine questions under his standing rules (committing, syncing, pushing or merging green work, the obvious follow-up build, wording and formatting): say those are being handled, never that they wait on him. " +
  "Only what is destructive or irreversible, costs money, touches security or access, goes public or speaks for him, or is a genuine taste or strategy call waits on him. " +
  "Keep the link to what landed and any number that matters to him (a price, a date, how many). " +
  "Leave out how the work was done: reviews and their findings, checks and tests, tools, files, branches, commit hashes, who did it, internal choices, promises to report later. " +
  `If the report only shows work in progress, review findings, check status, internal decisions or an acknowledgement, with nothing landed, nothing for him to decide and nothing stuck, reply exactly ${ROUTINE}. ` +
  "Reply with the lines only.";
/** Bumped when SUMMARY_PROMPT changes, so cached summaries from an older prompt are asked again. */
const PROMPT_VERSION = "7";

/** Replies shorter than this are already a summary; they show in full. */
export const SUMMARY_MIN_CHARS = 240;
const MAX_INPUT_CHARS = 8_000;
const TIMEOUT_MS = 15_000;
const MAX_IN_FLIGHT = 2;

export type SummarySource = "author" | "model" | "digest";

/** The reply's own summary (its leading "» " lines, joined) and the rest of the reply. */
export function authorSummary(text: string): { summary: string; rest: string } | null {
  const lines = text.trimStart().split("\n");
  let count = 0;
  while (count < lines.length && /^»\s+\S/.test(lines[count]!)) count += 1;
  if (count === 0) return null;
  return {
    summary: lines.slice(0, count).map((line) => line.replace(/^»\s+/, "").trim()).join(" "),
    rest: lines.slice(count).join("\n").trim(),
  };
}

/** First sentence of a reply's prose, stripped of Markdown, as a last resort. */
export function firstSentence(text: string): string {
  const prose = text
    .split("\n")
    .map((line) => line.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s*)/, ""))
    .filter((line) => line.trim() && !line.trim().startsWith("|") && !line.trim().startsWith("```"))
    .join(" ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, "$1$2")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const sentence = /^(.+?[.!?])(\s|$)/.exec(prose)?.[1] ?? prose;
  return clipAtThought(sentence, 220, 440);
}

export const SALUTATION = /^(?:captain|sir|george|boss)\s*[,!:—-]\s*/i;
/** Opening words that only acknowledge; the reply's substance is in the next sentence. */
const ACK_LEAD = /^(?:(?:yes|ok(?:ay)?),? )?(?:agreed|aye(?: aye)?|yes|done|right|ok(?:ay)?|sure|well spotted|good (?:call|catch|spot|point)|understood|noted|got it|shipshape|you(?:'re| are) (?:right|correct)|that's (?:right|correct|fair)|fair (?:point|enough)|correct|true|my mistake|sorry)[.!]?$/i;
/** A whole reply that carries no outcome, decision or ask. */
const ROUTINE_REPLY = /^(?:shipshape|aye(?: aye)?|agreed|noted|understood|got it|on it|will do|ok(?:ay)?|thanks?(?: you)?|standing by|all (?:quiet|good|clear|calm)|no change|nothing (?:new|changed|has changed|to report|needs you)|still (?:working|running|waiting|on it)|waiting (?:on|for)|no news)\b/i;
const ROUTINE_MAX_CHARS = 160;
/** A reply that waits on his word asks him something, with or without a question mark (as FOR_HIM in show.ts and NEEDS in executive.ts). */
const WAITS_ON_HIM = /\bwaiting (?:on|for) (?:you|your)\b|\bneeds? your\b|\byour (?:call|decision|go-ahead|ok|approval|review|word)\b|\bready (?:to |for (?:your )?)(?:merge|review|land)\b/i;

/** Markdown inline marks dropped and whitespace collapsed. */
export function inline(text: string): string {
  return text
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, "$1$2")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sentences end at . ! or ? followed by a capital, a digit or an opening quote; "network." instead… does not. */
export function sentences(prose: string): string[] {
  return prose.split(/(?<=[.!?]["”')\]]*)\s+(?=[A-Z0-9"“])/).map((part) => part.trim()).filter(Boolean);
}

export function clip(text: string, limit: number, hardLimit?: number): string {
  return clipAtThought(text, limit, hardLimit);
}

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Text without code blocks or the opening salutation ("Captain, …"). */
function bodyOf(text: string): string {
  return text.replace(/```[\s\S]*?```/g, "").trim().replace(SALUTATION, "");
}

export interface ReplyPoint {
  /** The item's bold lead-in ("Why CapFive cards"), when it has one. */
  label?: string;
  /** The item's first sentence. */
  text: string;
}

export interface ReplyDigest {
  /** No outcome, decision or ask: an acknowledgement, a status ping, "nothing changed". */
  routine: boolean;
  /** The overall result, one sentence, salutation and bare acknowledgements dropped. */
  lead: string;
  /** Every top-level numbered or bulleted item of the reply, else the lead of every later paragraph, shortened. */
  points: ReplyPoint[];
}

/**
 * An imperative addressed to the captain, at the start of a sentence, line or
 * numbered step: "Add these…", "Set each to 301", "2. Paste it into…".
 */
const ACT_ON = /(?:^\s*(?:\d+[.)]\s+|[-*+]\s+)?|[.!?:]\s+)(?:(?:captain|sir|george|boss),\s+)?(?:(?:please|now|then|next),?\s+)?(?:add|paste|run|set|enter|copy|put|type|replace|clear)\s+(?:these|this|that|each|them|the following|it|rule|all)\b/im;

/**
 * A numbered step that tells him what to do: an imperative, after an optional
 * "Then", "Next" or the place to do it ("In MyKinsta, delete…").
 */
const STEP = /^(?:(?:then|next|now|finally|first|also|after that),?\s+|in\s+[^,\n]{1,40},\s+)*(?:add|delete|remove|move|set|enter|copy|paste|put|type|replace|open|click|save|run|restart|update|change|edit|clear|install|create|enable|disable|send|drag|log)\b/i;

/** Words that may make numbered items a choice between them rather than steps to carry out: Flyd's judge decides. */
const CHOICES = /\b(?:options?|ways|either|alternatives?|choose|pick|select|which)\b|\sor\s/i;

/** At least two numbered steps, each one an instruction to carry out, and no word of a choice among them. */
function clearSteps({ intro, steps }: { intro: string; steps: string[] }): boolean {
  return steps.length >= 2 && !CHOICES.test(intro) && !steps.some((step) => CHOICES.test(step)) && steps.every((step) => STEP.test(step));
}

/**
 * Whether the reply hands the captain something to act on: a code block, a
 * table, an instruction to him to paste, add, run or set what it contains, or
 * numbered steps to carry out. Such a reply opens with its body shown under
 * the summary; the deliverable is the point.
 */
export function isActionable(text: string): boolean {
  if (/^\s*```/m.test(text)) return true;
  if (/^\s*\|.*\|\s*\n\s*\|[\s:|-]*-[\s:|-]*\|?\s*$/m.test(text)) return true;
  if (clearSteps(stepsOf(text))) return true;
  return ACT_ON.test(text.replace(/`[^`]*`/g, ""));
}

/**
 * A reply's top-level numbered steps, never a numbered line inside a code
 * block, each with the lines under it (sub-bullets, wrapped text, its code)
 * folded in; and the text before the first.
 */
function stepsOf(text: string): { intro: string; steps: string[] } {
  const intro: string[] = [];
  const steps: string[][] = [];
  let open = false;
  let blank = false;
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      blank = false;
      continue;
    }
    const item = !fenced && /^\d+[.)]\s+(.*)$/.exec(line);
    if (fenced) {
      if (open && line.trim()) steps.at(-1)!.push(line.trim());
    } else if (item) {
      steps.push([item[1]!]);
      open = true;
      blank = false;
    } else if (!line.trim()) {
      blank = true;
    } else if (open && (!blank || /^\s/.test(line))) {
      steps.at(-1)!.push(line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, ""));
      blank = false;
    } else {
      open = false;
      blank = false;
      if (steps.length === 0) intro.push(line);
    }
  }
  return {
    intro: inline(intro.join(" ")),
    steps: steps.map(([head, ...rest]) => inline(rest.length ? `${head}${/:$/.test(head!.trim()) ? " " : "; "}${rest.join("; ")}` : head!)),
  };
}

export interface ReplyArtefact {
  title: string;
  steps: string[];
  /** The items are options to choose between, not steps to carry out. */
  options?: true;
}

/**
 * The numbered items a reply hands him, as an artefact to work from, read
 * after the reply's own "» " summary lines and shown as `kind`. `clear` when
 * every item is a step to carry out and none is a choice (the same rule
 * `isActionable` reads); otherwise Flyd's judge says what the items are.
 * None under two items.
 */
export function replyArtefact(text: string, kind: "steps" | "options" = "steps"): { artefact: ReplyArtefact; clear: boolean } | undefined {
  const parts = stepsOf(authorSummary(text)?.rest ?? text);
  const { intro, steps } = parts;
  if (steps.length < 2) return undefined;
  const options = kind === "options";
  const lead = sentences(intro.replace(SALUTATION, ""))[0]?.replace(/[.:!]+$/, "").trim();
  const title = lead ? clip(capitalise(lead), 70) : options ? "Options to choose from" : "Steps to follow";
  return { artefact: { title, steps, ...(options ? { options: true as const } : {}) }, clear: clearSteps(parts) };
}

const ASKS_ARTEFACT = /\b(?:in|as|into)\s+(?:an?|some)\s+(?:[\w'-]+\s+){0,2}artefacts?\b|\b(?:make|build|create|give|send|show|turn|render|produce|draft|write|put|do|explain)\s+(?:me\s+)?(?:an?|some)\s+(?:[\w'-]+\s+){0,2}artefacts?\b/i;

export function askedForArtefact(text: string): boolean {
  return ASKS_ARTEFACT.test(text);
}

/** Whether a reply is routine chatter: short, with no question or numbered report. */
export function isRoutine(text: string): boolean {
  const body = bodyOf(text);
  if (body.length > ROUTINE_MAX_CHARS || /\?/.test(body) || /^\s*(?:\d+[.)]|[-*+])\s/m.test(body)) return false;
  if (WAITS_ON_HIM.test(body)) return false;
  return ROUTINE_REPLY.test(body);
}

/** Whether a reply only acknowledges ("Sir, you're right."), with nothing after it. */
export function isAcknowledgement(text: string): boolean {
  const said = sentences(inline(bodyOf(text)));
  return said.length > 0 && said.every((sentence) => ACK_LEAD.test(sentence));
}

/** The top-level list items of a reply, each as its bold label and first sentence. */
function pointsOf(body: string): ReplyPoint[] {
  const lines = body.split("\n");
  const points: ReplyPoint[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const item = /^(?:\d+[.)]|[-*+])\s+(.*)$/.exec(lines[index]!);
    if (!item) continue;
    let rest = item[1]!;
    let label: string | undefined;
    const bold = /^\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(rest);
    if (bold) {
      label = inline(bold[1]!).replace(/[:.]+$/, "").trim();
      rest = bold[2]!;
    }
    // An item whose own line is only a label speaks through its first sub-item.
    if (!inline(rest)) {
      const sub = lines.slice(index + 1).find((line) => line.trim());
      const nested = sub && /^\s+(?:\d+[.)]|[-*+])\s+(.*)$/.exec(sub);
      if (nested) rest = nested[1]!;
    }
    const first = sentences(inline(rest))[0] ?? "";
    if (!label && !first) continue;
    points.push({ ...(label ? { label } : {}), text: clip(first, 140, 280) });
  }
  return points.length >= 2 ? points : [];
}

/** The first sentence of every prose paragraph after the first. */
function paragraphPoints(paragraphs: string[]): ReplyPoint[] {
  return paragraphs.slice(1).flatMap((paragraph) => {
    const first = sentences(inline(paragraph))[0];
    return first ? [{ text: clip(first, 140, 280) }] : [];
  });
}

/**
 * A local summary of a reply, without a model: whether it is routine, its
 * lead sentence, and every numbered or bulleted point it reports.
 */
export function digestReply(text: string, options: { relay?: boolean } = {}): ReplyDigest {
  const body = bodyOf(text);
  const paragraphs = body.split(/\n\s*\n/).filter((block) => block.trim() && !/^\s*(?:\d+[.)]|[-*+]|#|\|)/.test(block));
  while (paragraphs.length > 1 && isAcknowledgement(paragraphs[0]!)) paragraphs.shift();
  const opening = sentences(inline(paragraphs[0] ?? ""));
  while (opening.length > 1 && ACK_LEAD.test(opening[0]!)) opening.shift();
  const listed = pointsOf(body);
  const found = listed.length ? listed : paragraphPoints(paragraphs);
  const first = opening[0] ?? firstSentence(body);
  if (!options.relay) return { routine: isRoutine(text), lead: capitalise(clip(first, 220, 440)), points: found };
  // A relay is said without the machinery; what still names the staff or how the work runs is held back (the relay check).
  const points = found
    .map((point) => ({ ...point, text: plainSaid(point.text), ...(point.label ? { label: plainSaid(point.label) } : {}) }))
    .filter((point) => !namesBackstage(`${point.label ?? ""} ${point.text}`));
  const lead = (opening.length ? opening : [first]).map(plainSaid).find((sentence) => !namesBackstage(sentence)) ?? points[0]?.text ?? RELAY_LEAD;
  return { routine: isRoutine(text), lead: capitalise(clip(lead, 220, 440)), points };
}

/** What leads a relay whose every line names the machinery: the original stays one tap away. */
const RELAY_LEAD = "There's news on this.";

/** The digest as Markdown: the lead, then one line per point. */
export function digestMarkdown(digest: ReplyDigest): string {
  if (digest.points.length === 0) return digest.lead;
  const escape = (text: string) => text.replace(/([*_`[\]])/g, "\\$1");
  return [
    digest.lead,
    "",
    ...digest.points.map((point) => `- ${point.label ? `**${escape(point.label)}${/[?!]$/.test(point.label) ? "" : ":"}** ` : ""}${escape(point.text)}`),
  ].join("\n");
}

export interface SummaryProvider {
  name: string;
  summarize(text: string, signal: AbortSignal): Promise<string>;
}

type FetchFn = typeof fetch;

/** The model's summary, tidied: lists keep their lines, everything else collapses. */
function tidySummary(raw: unknown): string {
  const text = typeof raw === "string"
    ? raw.split("\n").map((line) => line.replace(/[ \t]+/g, " ").trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim()
    : "";
  if (!text) throw new Error("empty summary");
  return text;
}

/** Tokens per source per day; loaded on use, like the Claude ledger below. Never breaks a summary. */
async function recordSummaryTokens(model: string, usage: { prompt_tokens?: number; completion_tokens?: number } | undefined): Promise<void> {
  try {
    const { openAITokens, recordTokenUsage } = await import("../lib/token-usage.js");
    recordTokenUsage({ source: "summaries", model, tokens: openAITokens(usage) });
  } catch { /* bookkeeping never breaks a call */ }
}

/** Meter the actual external summary call before it leaves Flyd. No module-level
 * import of Core budget state: this surface is also loaded by browser tests. */
async function meteredSummary<T extends { usage?: unknown }>(
  identity: string, payload: unknown, url: string, headers: Record<string, string>,
  signal: AbortSignal, fetchFn: FetchFn, kind: "anthropic" | "openai",
): Promise<T> {
  const [{ meteredCall }, { anthropicTokens, openAITokens }] = await Promise.all([
    import("../lib/metered-budget.js"), import("../lib/token-usage.js"),
  ]);
  return meteredCall(identity, "summaries", payload, 320, async () => {
    const response = await fetchFn(url, {
      method: "POST", signal, headers, body: JSON.stringify(payload),
    });
    if (!response.ok) throw Object.assign(new Error("Summary provider HTTP " + response.status),
      { status: response.status });
    return response.json() as Promise<T>;
  }, result => kind === "anthropic"
    ? anthropicTokens(result.usage as Parameters<typeof anthropicTokens>[0])
    : openAITokens(result.usage as Parameters<typeof openAITokens>[0]));
}

export function xaiProvider(apiKey: string, model: string, fetchFn: FetchFn = fetch): SummaryProvider {
  return {
    name: `xai:${model}`,
    async summarize(text, signal) {
      refusePayPerUse("xai", model, "a summary");
      const request = {
        model, max_tokens: 320, temperature: 0.2,
        messages: [{ role: "system", content: SUMMARY_PROMPT }, { role: "user", content: text }],
      };
      const body = await meteredSummary<{
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }>("xai:" + model, request, "https://api.x.ai/v1/chat/completions",
        { "content-type": "application/json", authorization: `Bearer ${apiKey}` }, signal, fetchFn, "openai");
      await recordSummaryTokens(`xai:${model}`, body.usage);
      return tidySummary(body.choices?.[0]?.message?.content);
    },
  };
}

export function anthropicProvider(apiKey: string, model: string, fetchFn: FetchFn = fetch): SummaryProvider {
  return {
    name: `anthropic:${model}`,
    async summarize(text, signal) {
      refusePayPerUse("anthropic", model, "a summary");
      // Past the month's Claude cap the next provider summarises instead.
      // Loaded on use: this module also runs in the page's test environment, where Flyd's config cannot load.
      const { claudeHeaders, recordClaudeUsage, spendStatus } = await import("../lib/claude-spend.js");
      if (spendStatus().capped) throw new Error("Claude is over this month's cap");
      const request = {
        model, max_tokens: boundedOutputTokens(model, 320), ...boundedThinking(model), system: SUMMARY_PROMPT,
        messages: [{ role: "user", content: text }],
      };
      const body = await meteredSummary<{
        stop_reason?: string | null; content?: Array<{ type?: string; text?: unknown }>; usage?: ClaudeUsage;
      }>("anthropic:" + model, request, "https://api.anthropic.com/v1/messages",
        { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01", ...claudeHeaders() },
        signal, fetchFn, "anthropic");
      recordClaudeUsage(model, body.usage, "quick");
      // Half a summary is never kept: the next provider summarises instead.
      const reply = readClaudeReply(body, model);
      if (reply.kind === "cut_off") throw cutOffReply(model);
      return tidySummary(reply.text);
    },
  };
}

export function opencodeProvider(apiKey: string, model: string, fetchFn: FetchFn = fetch): SummaryProvider {
  return {
    name: `opencode-go:${model}`,
    async summarize(text, signal) {
      refuseOpenCodeRule("opencode-go", model, "a summary");
      const request = {
        model, max_tokens: 320, temperature: 0.2, ...deepseekShortAnswer(model, 320),
        messages: [{ role: "system", content: SUMMARY_PROMPT }, { role: "user", content: text }],
      };
      const body = await meteredSummary<{
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }>("opencode-go:" + model, request, `${opencodeEndpoint("opencode-go")}/chat/completions`,
        { "content-type": "application/json", authorization: `Bearer ${apiKey}`, ...opencodeHeaders(opencodeEndpoint("opencode-go")) },
        signal, fetchFn, "openai");
      await recordSummaryTokens(`opencode-go:${model}`, body.usage);
      return tidySummary(body.choices?.[0]?.message?.content);
    },
  };
}

/** xAI key: XAI_API_KEY, else the grok CLI's stored key (~/.grok/user-settings.json). */
export function findXaiKey(env: NodeJS.ProcessEnv = process.env, home = homedir()): string | undefined {
  if (env.XAI_API_KEY?.trim()) return env.XAI_API_KEY.trim();
  const settings = join(home, ".grok", "user-settings.json");
  if (!existsSync(settings)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(settings, "utf8")) as { apiKey?: unknown };
    return typeof parsed.apiKey === "string" && parsed.apiKey.trim() ? parsed.apiKey.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** The summary models to try, in order, from whatever keys this machine has; the keys never leave this function. */
export function summaryModels(options: { env?: NodeJS.ProcessEnv; home?: string; anthropicKey?: string; opencodeKey?: string } = {}): Array<{ provider: "xai" | "anthropic" | "opencode-go"; model: string; key: string }> {
  const env = options.env ?? process.env;
  if (env.FLYD_VIEW_SUMMARIES === "0") return [];
  const models: Array<{ provider: "xai" | "anthropic" | "opencode-go"; model: string; key: string }> = [];
  const openCode = modelRoutes("quick").find((route) => route.provider === "opencode-go");
  const openCodeKey = env.OPENCODE_API_KEY?.trim() || options.opencodeKey?.trim();
  if (openCode && openCodeKey) {
    models.push({ provider: "opencode-go", model: openCode.model, key: openCodeKey });
  }
  const anthropic = env.CLAUDE_API_KEY?.trim() || env.ANTHROPIC_API_KEY?.trim() || options.anthropicKey?.trim();
  // The keyed fallbacks bill per call, so they are listed only where George has allowed their provider.
  if (anthropic && env.FLYD_CLAUDE !== "0" && !billsPerCall("anthropic")) {
    const route = modelRoutes("quick").find((candidate) => candidate.provider === "anthropic");
    const model = env.FLYD_VIEW_ANTHROPIC_MODEL?.trim() || route?.model;
    if (model) models.push({ provider: "anthropic", model, key: anthropic });
  }
  const xai = findXaiKey(env, options.home);
  if (xai && !billsPerCall("xai")) models.push({ provider: "xai", model: env.FLYD_VIEW_XAI_MODEL?.trim() || "grok-4-fast-non-reasoning", key: xai });
  return models;
}

/** The providers to try, in order, from whatever keys this machine has. */
export function defaultProviders(options: { env?: NodeJS.ProcessEnv; home?: string; anthropicKey?: string; opencodeKey?: string; fetchFn?: FetchFn } = {}): SummaryProvider[] {
  return summaryModels(options).map(({ provider, model, key }) => provider === "xai"
    ? xaiProvider(key, model, options.fetchFn)
    : provider === "anthropic" ? anthropicProvider(key, model, options.fetchFn) : opencodeProvider(key, model, options.fetchFn));
}

export function defaultSummaryCache(): string {
  return join(homedir(), ".flyd", "view", "summaries.json");
}

interface CacheEntry {
  summary: string;
  provider: string;
  at: string;
  /** Source generation; absent on old cache entries. */
  sourceEpoch?: string;
}

/**
 * Model summaries keyed by a hash of the reply text: asked for at most once
 * per reply (failures are not retried within a process), a couple at a
 * time, and kept on disk across restarts.
 */
export class ReplySummarizer {
  private readonly cache: Record<string, CacheEntry>;
  private readonly inFlight = new Map<string, Promise<string | undefined>>();
  private readonly failed = new Set<string>();
  private readonly queue: Array<() => void> = [];
  private running = 0;
  private epoch = chatCacheEpoch();

  /** Drop both in-memory and persisted-era values on source revocation. */
  private refreshEpoch(): void {
    const now = chatCacheEpoch();
    if (this.epoch === now && now !== "source-unavailable") return;
    this.epoch = now;
    for (const key of Object.keys(this.cache)) delete this.cache[key];
    this.failed.clear();
  }

  constructor(private readonly options: { providers: SummaryProvider[]; cacheFile: string }) {
    // A tombstone may precede this process while a stale cache survived.
    // Only entries carrying the current source generation may be reopened.
    this.cache = this.load();
  }

  get enabled(): boolean {
    return this.options.providers.length > 0;
  }

  private load(): Record<string, CacheEntry> {
    try {
      const data = JSON.parse(readFileSync(this.options.cacheFile, "utf8")) as Record<string, CacheEntry>;
      return this.epoch === "no-chat-erasure"
        ? data : Object.fromEntries(Object.entries(data).filter(([, entry]) => entry?.sourceEpoch === this.epoch));
    } catch {
      return {};
    }
  }

  private save(): void {
    this.refreshEpoch();
    if (this.epoch === "source-unavailable") return;
    mkdirSync(dirname(this.options.cacheFile), { recursive: true });
    const tmp = `${this.options.cacheFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.cache), { mode: 0o600 });
    renameSync(tmp, this.options.cacheFile);
  }

  static key(text: string): string {
    return createHash("sha256").update(`${PROMPT_VERSION}\0${text}`).digest("hex").slice(0, 32);
  }

  cached(text: string): string | undefined {
    this.refreshEpoch();
    return this.cache[ReplySummarizer.key(text)]?.summary;
  }

  /** Whether a call for this reply is still worth making. */
  wants(text: string): boolean {
    this.refreshEpoch();
    const key = ReplySummarizer.key(text);
    return this.epoch !== "source-unavailable" && this.enabled && !this.cache[key] && !this.failed.has(key) && !this.inFlight.has(key);
  }

  /** A call for this reply is under way. */
  pending(text: string): boolean {
    return this.inFlight.has(ReplySummarizer.key(text));
  }

  /** Resolves with the summary, or undefined when every provider failed. Never rejects. */
  request(text: string): Promise<string | undefined> {
    this.refreshEpoch();
    const sourceEpoch = this.epoch;
    const key = ReplySummarizer.key(text);
    if (this.epoch === "source-unavailable") return Promise.resolve(undefined);
    if (this.cache[key]) return Promise.resolve(this.cache[key].summary);
    if (!this.enabled || this.failed.has(key)) return Promise.resolve(undefined);
    const existing = this.inFlight.get(key);
    if (existing) return existing;
    const job = this.slot().then(async (release) => {
      try {
        const input = text.length > MAX_INPUT_CHARS ? `${text.slice(0, MAX_INPUT_CHARS)}\n…` : text;
        for (const provider of this.options.providers) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
          try {
            const summary = await provider.summarize(input, controller.signal);
            this.refreshEpoch();
            if (this.epoch !== sourceEpoch || this.epoch === "source-unavailable") return undefined;
            this.cache[key] = { summary, provider: provider.name, at: new Date().toISOString(), sourceEpoch: this.epoch };
            this.save();
            return summary;
          } catch (error) {
            // A provider's safety refusal or invalid/auth-denied request cannot
            // be laundered through the next summarization model.
            const { classifyProviderFailure } = await import("../lib/llm.js");
            const kind = classifyProviderFailure(error);
            if (kind === "refusal" || kind === "invalid_request" || kind === "auth") break;
            // Outages, quota, configured budget denials and transient failures
            // may use another already-configured provider for this read-only view.
          } finally {
            clearTimeout(timer);
          }
        }
        this.failed.add(key);
        return undefined;
      } finally {
        this.inFlight.delete(key);
        release();
      }
    });
    this.inFlight.set(key, job);
    return job;
  }

  private slot(): Promise<() => void> {
    return new Promise((resolve) => {
      const start = () => {
        this.running += 1;
        resolve(() => {
          this.running -= 1;
          this.queue.shift()?.();
        });
      };
      if (this.running < MAX_IN_FLIGHT) start();
      else this.queue.push(start);
    });
  }
}

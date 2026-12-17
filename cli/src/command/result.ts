import type { DomainResult, InformationLossRisk, SpecialistOutput } from "./types.js";

/** Any value a reply writes where words were asked for, in words: an object reads as "key: value; key: value". */
function words(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(words).filter(Boolean).join(", ");
  if (typeof value !== "object") return String(value).trim();
  return Object.entries(value).map(([key, item]) => [key, words(item)]).filter(([, item]) => item).map(([key, item]) => `${key}: ${item}`).join("; ");
}

/** A list field, or one item written where a list was asked for. */
const strings = (value: unknown, read: (item: unknown) => string = words): string[] =>
  (Array.isArray(value) ? value : [value]).map(read).filter(Boolean);

/** An artifact is opened by its path or link, so one written as an object is that pointer alone. */
function pointer(value: unknown): string {
  if (!value || typeof value !== "object") return words(value);
  const { path, file, url, href } = value as Record<string, unknown>;
  return [path, file, url, href].map((item) => typeof item === "string" ? item.trim() : "").find(Boolean) ?? words(value);
}

function recommendation(value: unknown): DomainResult["recommendation"] {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const action = words(record.action);
  if (!action) return undefined;
  const confidence = Number(record.confidence);
  return {
    action,
    ...(words(record.reasoning) ? { reasoning: words(record.reasoning) } : {}),
    ...(Number.isFinite(confidence) && confidence >= 0 && confidence <= 1 ? { confidence } : {}),
  };
}

function specialistOutputs(value: unknown): SpecialistOutput[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const outcome = words(record.outcome);
    if (!outcome) return [];
    return [{
      ...(words(record.specialist) ? { specialist: words(record.specialist) } : {}),
      outcome,
      ...(strings(record.evidence).length ? { evidence: strings(record.evidence) } : {}),
      ...(strings(record.artifacts, pointer).length ? { artifacts: strings(record.artifacts, pointer) } : {}),
      ...(words(record.raw) ? { raw: words(record.raw) } : {}),
    }];
  });
}

/** The structured fields a reply carries, whether it writes them as JSON or as "key: value" lines. */
const STRUCTURED_KEYS = new Set([
  "status", "brief", "summary", "report", "detailedreport", "detail",
  "evidence", "recommendation", "risks", "artifacts", "decisionsmade",
  "unresolvedquestions", "informationlossrisk", "specialistoutputs",
]);

const FIELD_LINE = /^\s*(?:[-*>#]+\s+)*((?:\*{1,2}|_{1,2})?[A-Za-z_][\w _-]*?(?:\*{1,2}|_{1,2})?)\s*:\s*(.+?)\s*$/;

const fieldKey = (name: string): string => name.replace(/\*/g, "").toLowerCase().replace(/[\s_-]/g, "");

/**
 * A reply written as "key: value" lines ("status: completed", "brief: done and
 * live…"), the staff's shorthand for the JSON contract. Read it as the same
 * structured reply, so a clear answer closes the run instead of falling to raw
 * prose with the shape unmet. Only a status Flyd knows makes it structured: any
 * other ("Status: Blocked") stays prose for the judge to read.
 */
function keyValueFields(raw: string): Record<string, unknown> | undefined {
  const fields: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    // "- **Brief:** …" is the same field as "brief: …": list markers and the key's emphasis are dressing; the value stays as written.
    const match = FIELD_LINE.exec(line);
    if (!match) continue;
    const key = fieldKey(match[1]!);
    if (!STRUCTURED_KEYS.has(key) || fields[key] !== undefined) continue;
    const value = /^[*_]/.test(match[1]!) && !/[*_]$/.test(match[1]!) ? match[2]!.replace(/^(?:\*{1,2}|_{1,2})\s*/, "") : match[2]!;
    if (value) fields[key] = value;
  }
  const first = (...keys: string[]): string => keys.map((key) => fields[key]).find((value) => value?.trim())?.trim() ?? "";
  const status = knownStatus(first("status"));
  if (!status) return undefined;
  const brief = first("brief", "summary");
  const report = first("detailedreport", "report", "detail");
  const evidence = first("evidence");
  return {
    status,
    ...(brief ? { brief } : {}),
    ...(report ? { detailed_report: report } : {}),
    ...(evidence ? { evidence: [evidence] } : {}),
  };
}

/** A reply's own status in any spelling ("Completed", "needs decision", "done"), or undefined when it names none Flyd knows. */
function knownStatus(value: unknown): "completed" | "needs_decision" | "failed" | "working" | undefined {
  const status = String(value ?? "").trim().replace(/^[*_]+|[*_]+$/g, "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (status === "done" || status === "finished") return "completed";
  if (status === "still_working") return "working";
  return status === "needs_decision" || status === "failed" || status === "completed" || status === "working" ? status : undefined;
}

/** "Detailed Report", "detailed-report" and "detailedReport" are one field: keys compared without case or separators. */
function canonicalKeys(record: Record<string, unknown>): Record<string, unknown> {
  const keys: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    const name = key.toLowerCase().replace(/[\s_-]/g, "");
    if (keys[name] === undefined) keys[name] = value;
  }
  return keys;
}

/** Where a reply wraps its handoff in one more object ({"result": {...}}), the handoff inside it. */
const WRAPPERS = ["result", "handoff", "reply", "response", "data", "output"];

function unwrap(record: Record<string, unknown>): Record<string, unknown> {
  const fields = canonicalKeys(record);
  if (fields.brief !== undefined || fields.summary !== undefined || fields.detailedreport !== undefined || fields.report !== undefined) return fields;
  const inner = WRAPPERS.map((key) => fields[key]).find((value) => value && typeof value === "object" && !Array.isArray(value));
  return inner ? { ...canonicalKeys(inner as Record<string, unknown>), ...(fields.status !== undefined ? { status: fields.status } : {}) } : fields;
}

const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";

/**
 * A structured reply from its fields, or undefined when it names no brief and no report. Widened (the reply is
 * the object itself, or a quoted object using the contract's own brief/detailed_report), aliases and one wrapper
 * level count; any other object merely embedded in prose (an API or CI body quoted in a question, even one with
 * its own status) is not the handoff, so the prose judge still reads what the reply says happened.
 */
function structuredResult(raw: string, record: Record<string, unknown>, widened = true): { status?: "completed" | "needs_decision" | "failed" | "working"; result: DomainResult } | undefined {
  const parsed = widened ? unwrap(record) : canonicalKeys(record);
  const brief = text(parsed.brief) || (widened ? text(parsed.summary) : "");
  const detailedReport = text(parsed.detailedreport) || (widened ? text(parsed.report) || text(parsed.detail) : "");
  if (!brief && !detailedReport) return undefined;
  const riskRaw = String(parsed.informationlossrisk ?? "low").trim().toLowerCase();
  const risk: InformationLossRisk = riskRaw === "high" || riskRaw === "medium" ? riskRaw : "low";
  const status = knownStatus(parsed.status);
  return {
    ...(status ? { status } : {}),
    result: {
      format: "structured",
      brief: brief || detailedReport.split(/\n+/)[0]!.slice(0, 300),
      ...(recommendation(parsed.recommendation) ? { recommendation: recommendation(parsed.recommendation) } : {}),
      detailedReport: detailedReport || raw,
      decisionsMade: strings(parsed.decisionsmade),
      unresolvedQuestions: strings(parsed.unresolvedquestions),
      risks: strings(parsed.risks),
      evidence: strings(parsed.evidence),
      artifacts: strings(parsed.artifacts, pointer),
      specialistOutputs: specialistOutputs(parsed.specialistoutputs),
      raw: [raw],
      informationLossRisk: risk,
    },
  };
}

/** The JSON a reply carries, and whether it is the whole reply (alone, in one fence, or as an encoded string) or an object found inside prose. */
function jsonObject(raw: string): { object: Record<string, unknown>; whole: boolean } | undefined {
  const fenced = /^```[\w-]*\s*\n([\s\S]*?)\n?```$/.exec(raw)?.[1]?.trim();
  for (const candidate of [raw, fenced]) {
    if (!candidate) continue;
    try {
      const whole = JSON.parse(candidate) as unknown;
      if (typeof whole === "string") return jsonObject(whole.trim());
      if (whole && typeof whole === "object" && !Array.isArray(whole)) return { object: whole as Record<string, unknown>, whole: true };
    } catch {
      // Prose around the object: take the object alone.
    }
  }
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return undefined;
  try {
    const parsed = JSON.parse(match[0]) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { object: parsed as Record<string, unknown>, whole: false } : undefined;
  } catch {
    return undefined;
  }
}

/** The structured reply a JSON object in the body carries, if it is the handoff. */
function jsonResult(raw: string, json: ReturnType<typeof jsonObject>): ReturnType<typeof structuredResult> {
  return json && structuredResult(raw, json.object, json.whole || ["brief", "detailedreport"].some((key) => canonicalKeys(json.object)[key] !== undefined));
}

/** What a structured reply says besides its handoff envelope: the status, brief and reference fields, or the JSON object holding them. Pure. */
export function beyondEnvelope(body: string): string {
  const raw = body.trim();
  const json = jsonObject(raw);
  if (jsonResult(raw, json)) return json!.whole ? "" : raw.replace(/(?:```[\w-]*\s*)?\{[\s\S]*\}(?:\s*```)?/, "").trim();
  const unfenced = /^```[\w-]*\s*\n([\s\S]*?)\n?```$/.exec(raw)?.[1] ?? raw;
  const dropped = new Set<string>();
  let code = false;
  let references = false;
  return unfenced.split("\n").filter((line) => {
    if (/^\s*(?:```|~~~)/.test(line)) code = !code;
    if (code) return true;
    if (references && /^\s*(?:[-*]|\d+\.)\s/.test(line)) return false;
    const key = fieldKey(FIELD_LINE.exec(`${line} .`)?.[1] ?? "");
    references = false;
    if (!["status", "brief", "summary", "evidence", "artifacts"].includes(key) || dropped.has(key)) return true;
    dropped.add(key);
    references = (key === "evidence" || key === "artifacts") && /:[\s*_]*$/.test(line);
    return false;
  }).join("\n").trim();
}

/** A reply written as JSON, whole or cut off part-way: text for code to read, never to show him. Pure. */
export function writtenAsJson(body: string): boolean {
  return /^(?:```[\w-]*\s*)?\{\s*(?:"|\}|$)/.test(body.trim());
}

/** The whole strings a cut-off JSON reply still holds, by field; the one it broke off in is kept up to its last full sentence. */
function cutOffFields(raw: string): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [, key, value, end] of raw.matchAll(/"([A-Za-z_ -]+)"\s*:\s*"((?:[^"\\]|\\[\s\S])*)("|\\?$)/g)) {
    if (!STRUCTURED_KEYS.has(fieldKey(key!)) || fields[key!] !== undefined) continue;
    let said: string;
    try { said = JSON.parse(`"${value!.replace(/\n/g, "\\n").replace(/\\u[\da-f]{0,3}$/i, "")}"`) as string; } catch { continue; }
    const whole = end === '"' ? said : /^[\s\S]*[.!?](?=\s|$)/.exec(said)?.[0] ?? "";
    if (whole.trim()) fields[key!] = whole;
  }
  return fields;
}

const UNREADABLE = "The team's write-up came back damaged, so there is no readable result.";

/** Whether the reply is JSON that does not read as the handoff (cut off or damaged): worth asking for once more. Pure. */
export function damagedReply(body: string): boolean {
  const raw = body.trim();
  return writtenAsJson(raw) && !jsonResult(raw, jsonObject(raw));
}

/**
 * A domain boss's reply, read leniently: the structured JSON or "key: value" fields it carries are used, and
 * otherwise the whole reply, verbatim, is the report. No shape is required of it and nothing is asked again.
 */
export function parseDomainResult(body: string): { status?: "completed" | "needs_decision" | "failed" | "working"; result: DomainResult } {
  const raw = body.trim();
  const json = jsonObject(raw);
  // The durable raw reply still survives below when the object holds no handoff.
  const built = jsonResult(raw, json);
  if (built) return built;
  if (damagedReply(raw)) {
    // Its own summary and whatever else survived stand for it; the broken text is kept in `raw` alone.
    const saved = structuredResult(raw, cutOffFields(raw));
    const brief = saved?.result.brief ?? UNREADABLE;
    const report = saved?.result.detailedReport;
    return {
      ...(saved?.status ? { status: saved.status } : {}),
      result: {
        format: saved ? "structured" : "raw", brief, detailedReport: report && report !== raw ? report : brief,
        decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [],
        raw: [raw], informationLossRisk: "high",
      },
    };
  }
  const fields = keyValueFields(raw);
  const read = fields && structuredResult(raw, fields);
  if (read) return read;

  const brief = raw.split(/\n+/).map((line) => line.trim()).find(Boolean)?.slice(0, 300) || "Domain work returned no readable summary.";
  return {
    result: {
      format: "raw",
      brief,
      detailedReport: raw,
      decisionsMade: [],
      unresolvedQuestions: [],
      risks: [],
      evidence: [],
      artifacts: [],
      specialistOutputs: [],
      raw: [raw],
      informationLossRisk: "high",
    },
  };
}

const asksIn = (text: string): string[] => text.split(/(?<=[.!?])\s+|\n+/).map((line) => line.trim()).filter((line) => line.endsWith("?"));

/** What the team asks, word for word: the questions it listed, else the questions its reply puts, else its brief. Pure. */
export function teamAsks(result: DomainResult | undefined): string {
  if (!result) return "";
  const listed = [...new Set(result.unresolvedQuestions.map((item) => item.trim()).filter(Boolean))];
  if (listed.length) return listed.join("\n");
  // A structured reply with no report of its own keeps the raw envelope there: that is not prose to quote.
  const report = result.format === "structured" && result.raw?.some((reply) => reply.trim() === result.detailedReport.trim()) ? "" : result.detailedReport;
  const found = [...new Set([...asksIn(result.brief), ...asksIn(report)])];
  return found.join("\n") || result.brief.trim();
}

/** What the team recommends, in its own words. Pure. */
export function teamRecommends(result: DomainResult | undefined): string | undefined {
  return [result?.recommendation?.action, result?.recommendation?.reasoning].filter(Boolean).join(": ") || undefined;
}

export function repliedStillWorking(result: DomainResult | undefined): boolean {
  return !!result && parseDomainResult(result.raw?.at(-1) ?? result.detailedReport ?? "").status === "working";
}

/** How a reply written in plain prose left the work: the staff often answers that way instead of the JSON contract. */
export type ProseOutcome = "completed" | "needs_decision" | "failed" | "working" | "unclear";

/** Reads a prose reply's outcome, e.g. with Flyd's model; null when it cannot tell. */
export type ProseJudge = (reply: string, intendedOutcome: string) => Promise<ProseOutcome | null>;

const PROSE_OUTCOMES = new Set<ProseOutcome>(["completed", "needs_decision", "failed", "working"]);

/** The fallback when no model can read the reply: it never guesses. Only Flyd's model or a structured reply calls work done, failed or a decision. */
export function proseOutcomeByWords(_reply: string): ProseOutcome {
  return "unclear";
}

/** Flyd's model, wired for reading prose replies; under vitest no model runs, so words alone never settle a run. */
export async function defaultProseJudge(): Promise<ProseJudge | undefined> {
  if (process.env.VITEST) return undefined;
  const { query } = await import("../lib/llm.js");
  return modelProseJudge((prompt) => query(prompt, undefined, undefined, undefined, undefined, { json: true, source: "command/result" }));
}

/** Flyd's model reads what a prose reply says happened; any failure leaves it to proseOutcomeByWords. */
export function modelProseJudge(complete: (prompt: string) => Promise<string>): ProseJudge {
  return async (reply, intendedOutcome) => {
    const prompt = [
      "A member of George's coding staff replied in plain prose to work Flyd handed over. Read what the reply says happened.",
      "",
      `The work asked for: ${intendedOutcome.slice(0, 600)}`,
      "",
      "The reply:",
      reply.slice(0, 4_000),
      "",
      "Answer with JSON only: {\"status\": \"completed\" | \"needs_decision\" | \"failed\" | \"working\"}",
      "completed: the work is finished (or the question answered). needs_decision: it asks George to decide, approve or answer something before it can go on.",
      "failed: it could not be done. working: only progress so far, the outcome is still to come.",
    ].join("\n");
    try {
      const raw = await complete(prompt);
      const status = String((JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as { status?: unknown }).status ?? "");
      return PROSE_OUTCOMES.has(status as ProseOutcome) ? status as ProseOutcome : null;
    } catch {
      return null;
    }
  };
}

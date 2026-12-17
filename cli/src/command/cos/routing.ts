import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { LeadId } from "../entourage/leads.js";
import type { CosBrief, Objective } from "./types.js";

// Where each piece of work goes, decided in one place: which team does it and which leader answers for it.
// Every other copy of the team list (DOMAIN_IDS, the TEAMS guide, TurnDomain, the tool enums, the Jev
// chat_turn_domain criteria) is derived from TEAM_TABLE below.
//
// This module imports nothing at run time but Node: runtime/turn-plan.ts and cognition/system-one/registry.ts read
// the table while they load, and registry → turn-plan → registry would otherwise leave it unread (a TDZ error).

/** The teams, in the order the intake prompt lists them. Adding one is a product decision, not a routing change. */
export const TEAM_TABLE = [
  {
    id: "coding",
    takes: "a change to code in one of his repos, or a question only reading the code answers",
    lead: "firstmate",
    /** The hand-off a confident delegate turn shows when the Chief of Staff is off. */
  },
  {
    id: "knowledge",
    takes: "substantial research, retrieval, fact-checking or synthesis; never a problem he wants sorted",
    lead: "librarian",
  },
  {
    id: "creative",
    takes: "a design lab, N versions or a redesign of a page, screen or component",
    lead: "creative-director",
    // Creative work goes to Design Mate's lab, never a bare background job that skips the critic.
  },
  {
    id: "life",
    takes: "other one-off work outside his repos: generate, draft, build or evaluate something; a problem he reports outside his repos (something won't download, install, connect or work), investigated with every tool and fixed, or brought back as the verified cause and the exact fix; also guru / life-coach support (focus, priorities, follow-through, working through a decision), coached from his own goals, projects and patterns",
    lead: "guru",
  },
] as const satisfies ReadonlyArray<{ id: string; takes: string; lead: LeadId }>;

export type TeamId = typeof TEAM_TABLE[number]["id"];
export const DOMAIN_IDS: readonly TeamId[] = TEAM_TABLE.map((team) => team.id);

/** Who takes which work: the delegate route's guide and the Chief of Staff's intake prompt. */
export const TEAMS = Object.fromEntries(TEAM_TABLE.map((team) => [team.id, team.takes])) as { readonly [K in TeamId]: string };

/** A turn's owning domain as Jev reads it: a team, or general when Flyd keeps it or none is clear. */
export type TurnDomain = TeamId | "general";
export const TURN_DOMAINS: readonly TurnDomain[] = [...DOMAIN_IDS, "general"];

/** Jev's chat_turn_domain choices: the intake guide's own words, so the fast reader and intake agree. */
export function teamCriteria(): Record<TurnDomain, string> {
  return {
    ...Object.fromEntries(TEAM_TABLE.map((team) => [team.id, `${team.id[0]!.toUpperCase()}${team.id.slice(1)} team: ${team.takes}.`])) as Record<TeamId, string>,
    general: "No team is needed (Flyd handles it itself), or there is not enough evidence to choose one.",
  };
}

export function isTeam(value: unknown): value is TeamId {
  return typeof value === "string" && (DOMAIN_IDS as readonly string[]).includes(value);
}

// ── Problem reports ────────────────────────────────────────────────────────────────────────────────────────────────

// The window's reply header ("[Captain is replying from Flyd to … His reply follows.]") is plumbing; only his words
// after it count.
const REPLY_HEADER = /^\s*\[(?:Captain is replying from Flyd|Flyd is answering for the captain)\b[^\]\n]*\]\s*/;

/** His own words in a message, without the window's reply header. */
export function replyWords(message: string): string {
  return message.replace(REPLY_HEADER, "").trim();
}

/**
 * George reporting a problem he wants sorted: something of his won't download, install, open, connect or work, or
 * has broken. Not a question about Flyd itself (`askedAboutFlyd` recognises those). Pure.
 */
const WONT = /\b(?:won['’]?t|wont|will not|can['’]?t|cant|cannot|can not|doesn['’]?t|doesnt|does not|isn['’]?t|isnt|is not|aren['’]?t|unable to|fails? to|failing to|refuses? to|stopped)\s+(?:be\s+|get it to\s+)?(?:download(?:ing)?|install(?:ing)?|updat(?:e|ing)|open(?:ing)?|load(?:ing)?|launch(?:ing)?|start(?:ing)?|connect(?:ing)?|sync(?:ing)?|play(?:ing)?|print(?:ing)?|charg(?:e|ing)|boot(?:ing)?|log(?:ging)? ?in|sign(?:ing)? ?in|send(?:ing)?|work(?:ing)?)\b/i;
const BROKE = /\b(?:is|are|got|seems?|keeps?)\s+(?:\w+\s+)?(?:broken|crash(?:ing|es)?|freez(?:ing|es)|stuck)\b|\bstopped working\b|\bkeeps? crashing\b/i;
export function reportsProblem(words: string): boolean {
  const said = replyWords(words).replace(/\s+/g, " ").trim();
  return WONT.test(said) || BROKE.test(said);
}

/**
 * A problem he reported, briefed to research only, goes to the team that can investigate and fix it: the coding team
 * in his project's folder, else life. The research question stays as where the work starts. Pure.
 */
export function sortProblem(brief: CosBrief, words: string, exists: (path: string) => boolean = existsSync): CosBrief {
  if (brief.team !== "knowledge" || brief.runs?.length || !reportsProblem(words)) return brief;
  const team: TeamId = brief.project?.root && exists(brief.project.root) ? "coding" : "life";
  return {
    ...brief, team, teamRule: "problem-report",
    outcome: `Sort out the problem he reported (“${words.replace(/\s+/g, " ").trim().slice(0, 200)}”): find the actual cause and fix it, or bring back the verified cause and the exact fix he can apply. Start from: ${brief.outcome}`,
    doneWhen: [...brief.doneWhen, "the problem is fixed, or the verified cause and the exact fix are stated, with what was checked"],
  };
}

// ── Flyd's own work ────────────────────────────────────────────────────────────────────────────────────────────────

/** Flyd's own checkout, where work on Flyd itself is done; undefined when this install has no checkout. */
export function flydRepository(): { name: string; root: string } | undefined {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
  return existsSync(join(root, "AGENTS.md")) && existsSync(join(root, "cli")) ? { name: "flyd", root } : undefined;
}

/** Flyd's own doing, or the cards, messages and answers it puts on his screen: what a question about Flyd is about. */
const FLYDS_DOING = /\b(?:you|u|your|ur|flyd)\b|\b(?:cards?|messages?|notifications?|alerts?|pings?|replies|answers?|pop-?ups?|greetings?)\b/i;
/** Asked why it happened ("why are u sending old messages to firstmate?"). */
const ASKS_WHY = /\b(?:why|how come)\b([^.!?\n]*)/gi;
/** A reason asked for in the work itself ("with one line on why for each", "and why you'd pick it"), not a question about Flyd. */
const REASON_WANTED = /\b(?:(?:lines?|sentences?|words?|notes?|paragraphs?|reasons?|reasoning|explanations?)\s+(?:on|about|for|of|saying|explaining)|and|with|plus|say|tell (?:me|us)|explain|show (?:me|us)|give (?:me|us))\s+why\b(?!\s+(?:am|are|is|was|were|do|does|did|have|has|had|would|won['’]?t|can['’]?t|didn['’]?t|don['’]?t)\b)/gi;
/** Complaining about it ("why am i still getting nosense cards?"). */
const COMPLAINS = /\b(?:nonsense|nosense|rubbish|garbage|junk|crap|broken|useless|wrong|spam|annoying|stupid|daft|pointless)\b/i;
const ITS_OUTPUT = /\b(?:cards?|messages?|notifications?|alerts?|pings?|replies|answers?|pop-?ups?|greetings?)\b/i;

/**
 * Whether his words are a question or complaint about Flyd itself, which
 * nothing outside Flyd can answer: it is looked into in Flyd's own
 * repository, and a failed start never asks him to say more. A question
 * about the world ("why is the sky blue?") or about a project ("why is the
 * page blank?") is not one. Pure.
 */
export function askedAboutFlyd(words: string): boolean {
  const said = words.replace(/\s+/g, " ").trim();
  if (!said || !FLYDS_DOING.test(said)) return false;
  // The question has to be about Flyd's doing: what follows "why", or, for a bare "why?", what he said before it.
  const asked = [...said.replace(REASON_WANTED, " ").matchAll(ASKS_WHY)].some(([, rest]) => !/\w/.test(rest!) || FLYDS_DOING.test(rest!));
  return asked || (COMPLAINS.test(said) && ITS_OUTPUT.test(said));
}

// ── Follow-ups ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** A folder named in Flyd's notes ("code at /Users/x/Documents/cap5"), when it exists: Flyd already resolved the project. */
export function projectFromNotes(notes: string, isDir: (path: string) => boolean = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } }): { name: string; root: string } | undefined {
  for (const match of notes.matchAll(/(?:~|\/Users\/[\w.-]+)(?:\/[\w .@+-]+)+/g)) {
    const raw = match[0].replace(/^~/, homedir());
    // The path may run into the next words ("…/cap5 (WordPress theme"): try it whole, then a segment shorter.
    for (let path = raw.trim(); path.length > 1; path = path.replace(/[ /][^ /]*$/, "")) {
      const root = resolve(path.replace(/[.,;:)\s]+$/, ""));
      if (isDir(root) && root.split("/").length > 3 && isDir(`${root}/.git`)) return { name: basename(root), root };
    }
  }
  return undefined;
}

/** His words refer back to earlier work: "the security fixes", "that", "it", "those findings". */
const REFERS_BACK = /\b(?:it|that|this|those|these|them|the (?:\w+ ){0,2}(?:fix(?:es)?|findings?|issues?|changes?|results?|report|review|sweep|audit|work|thing))\b/i;

/** His words name some other project, site or repo themselves: "do that for the cap5 site". */
const NAMES_ANOTHER = /\b(?:for|in|on|to|of)\s+(?:the\s+|my\s+)?[\w.-]+\s+(?:site|project|repo(?:sitory)?|app|website|codebase|page|theme)\b|\b(?:site|project|repo(?:sitory)?|app|website|codebase)\s+(?:called|named)\b/i;

export const RECENT_MS = 24 * 60 * 60_000;

/** The project of his latest work in this chat (or just before, anywhere) when his words only point back at it. Pure given the objectives. */
export function projectFromRecentWork(words: string, origin: Objective["origin"], objectives: Objective[], now = Date.now()): { name?: string; root?: string } | undefined {
  if (!origin.sessionId || !REFERS_BACK.test(words) || NAMES_ANOTHER.test(words)) return undefined;
  const recent = objectives
    .filter((other) => other.status !== "cancelled" && (other.brief?.project?.root || other.project?.root) && now - Date.parse(other.createdAt) < RECENT_MS)
    .sort((a, b) => Number(b.origin.sessionId === origin.sessionId) - Number(a.origin.sessionId === origin.sessionId) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const latest = recent[0];
  if (!latest || latest.origin.sessionId !== origin.sessionId) return undefined;
  return latest.brief?.project?.root ? latest.brief.project : latest.project;
}

/** A brief that only asks George which project or thing he means: never what he asked for. */
export function asksWhichProject(brief: { outcome: string; decisions: { comesBack: string[] } }): boolean {
  const ASKS = /\bask(?:s|ing)? (?:george|him)\b[^.]{0,60}\b(?:which|what)\b|\b(?:which|what) (?:project|repo(?:sitory)?|site|codebase)\b[^.]{0,40}\b(?:he|george)\b[^.]{0,20}\b(?:mean|means|meant|want|wants)\b/i;
  return ASKS.test(brief.outcome) || brief.decisions.comesBack.some((call) => ASKS.test(call));
}

// ── The accountable lead ───────────────────────────────────────────────────────────────────────────────────────────

const BUSINESS = /\b(?:venture|studio|business|commercial|market positioning|go.to.market|customer|revenue|pricing strateg|strategy sprint|company strateg|business model|founder|investor|fundrais|pitch deck|art\s*(?:&|and)\s*tech)\b/i;
const ENGINEERING = /\b(?:software|engineering|engineer|codebase|coding|repository|repo|renderer|build system|technical roadmap|bug fixes|technical debt|frontend|backend)\b/i;
const COACH = /\b(?:life coach|guru|coach me|personal growth|personal development|personal goal|my habit|mentoring me)\b/i;
const CREATIVE = /\b(?:creative direction|design system|brand identity|visual direction|visual identity|moodboard|art direction)\b/i;
// Words that mark research. "understand", "remember" and "source" also turn up in ordinary bug reports, so this
// pattern only chooses within knowledge work, never moves coding work to the Librarian.
const KNOWLEDGE = /\b(?:research|fact.check|investigat|memory|remember|understand|source|librarian|knowledge)\b/i;

export interface LeadChoice { lead: LeadId; rule: string; reason: string }

/** One accountable leader for one-off work; the Chief of Staff alone chooses execution teams. Pure. */
export function leadForWork(words: string, brief: Pick<CosBrief, "team" | "runs">): LeadChoice {
  const pick = (lead: LeadId, rule: string, reason: string): LeadChoice => ({ lead, rule, reason });
  if (brief.team === "coding") return pick("firstmate", "coding-work", "coding work is led by FirstMate");
  if (brief.team === "knowledge" && brief.runs?.some((run) => run.team === "coding")) return pick("firstmate", "research-then-code", "research that ends in a code change is led by FirstMate");
  if (BUSINESS.test(words)) return pick("mentor", "business-words", "his words are about business or ventures");
  if (COACH.test(words)) return pick("guru", "coaching-words", "his words ask for coaching");
  if (ENGINEERING.test(words)) return pick("firstmate", "engineering-words", "his words are about engineering");
  if (CREATIVE.test(words)) return pick("creative-director", "creative-words", "his words are about design direction");
  if (brief.team === "knowledge" && KNOWLEDGE.test(words) && !/\b(?:implement|code|build|fix)\b/i.test(words)) return pick("librarian", "knowledge-words", "research words in knowledge work");
  const domains = brief.runs?.map((run) => run.team) ?? [brief.team];
  if (brief.team === "creative" || (domains.includes("creative") && !domains.includes("coding"))) return pick("creative-director", "creative-team", "creative work is led by the Creative Director");
  const row = TEAM_TABLE.find((team) => team.id === brief.team);
  return row ? pick(row.lead, `${row.id}-team`, `${row.id} work's default lead`) : pick("firstmate", "fallback", "no team matched");
}

// ── The whole choice ───────────────────────────────────────────────────────────────────────────────────────────────

/** How a brief's team was settled before it reached the lead choice. */
export type TeamRule = "intake-model" | "plan" | "problem-report" | "flyd-own";

/** The team and lead an objective was given, with the rule that decided each: kept on the Objective. */
export interface Routing { team: TeamId; lead?: LeadId; rule: string; reason: string }

const TEAM_REASONS: Record<TeamRule, string> = {
  "intake-model": "intake chose the team",
  plan: "the team of the plan's final run",
  "problem-report": "a problem he reported goes to a team that can fix it",
  "flyd-own": "work on Flyd itself is coding in Flyd's repository",
};

/**
 * The team and accountable lead for briefed work. A standing owner wins, then a lead the objective already names;
 * with leadership rolled back (FLYD_ENTOURAGE=0) there is no lead. Pure but for reading Flyd's own checkout.
 */
export function routeWork(input: { words: string; brief: CosBrief; owner?: LeadId; lead?: LeadId; entourage: boolean }): Routing {
  const { brief } = input;
  const teamRule: TeamRule = brief.teamRule
    ?? (brief.runs?.length ? "plan"
      : brief.team === "coding" && brief.project?.root && brief.project.root === flydRepository()?.root ? "flyd-own" : "intake-model");
  const lead: LeadChoice | undefined = input.owner ? { lead: input.owner, rule: "standing-owner", reason: "the standing owner of this area leads it" }
    : input.lead ? { lead: input.lead, rule: "objective-lead", reason: "the objective already names its lead" }
      : input.entourage ? leadForWork(input.words, brief) : undefined;
  return {
    team: brief.team,
    ...(lead ? { lead: lead.lead } : {}),
    rule: `${teamRule}/${lead?.rule ?? "no-lead"}`,
    reason: `${TEAM_REASONS[teamRule]}; ${lead?.reason ?? "leadership is off"}.`,
  };
}

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import { localDay } from "./memory-store.js";
import { effectiveLegacyText, isGovernedLegacyFact, readEffectiveKnowledge } from "../cognition/effective-knowledge.js";
import type { EffectiveKnowledge } from "../cognition/effective-knowledge.js";

// George's projects: the things he is making, running, or owes, whether or
// not they have code. A project is what he talks about ("the CleanX launch",
// "GNM still owes me", "DIR feels dead"); a repo is one thing a project may
// have. Without this, Flyd's only picture of his work was git repos, so any
// talk about a project turned into reading its code. The Librarian keeps the
// list current from what he says and what gets done; chat answers from it.

export const PROJECT_KINDS = ["product", "client", "creative", "venture", "personal", "admin"] as const;
export const PROJECT_STATUSES = ["active", "launching", "waiting", "paused", "done"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface Project {
  id: string;
  name: string;
  /** What it is, in a line. */
  what: string;
  kind: ProjectKind;
  status: ProjectStatus;
  /** Where it stands now. */
  now: string;
  next?: string;
  /** YYYY-MM-DD. */
  due?: string;
  people: string[];
  /** Code roots on this Mac; empty when the project has no code. */
  repos: string[];
  /** The specifics he'd otherwise have to dig for again: amounts, invoice numbers, dates, contacts, decisions, links. */
  facts?: string[];
  /** Last local day the Librarian touched it. */
  updated: string;
}

export type ProjectOp =
  | { op: "upsert"; id?: string; name: string; what?: string; kind?: string; status?: string; now?: string; next?: string | null; due?: string | null; people?: string[]; repos?: string[]; facts?: string[] }
  | { op: "archive"; id: string; reason: string };

export function projectsPath(): string {
  return process.env.FLYD_PROJECTS_PATH?.trim() || join(FLYD_DIR, "projects.json");
}

export function projectId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
}

export function readProjects(path = projectsPath(), effective = true, snapshot?: EffectiveKnowledge): Project[] {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { projects?: Project[] };
    if (!Array.isArray(parsed.projects)) return [];
    if (!effective) return parsed.projects;
    const view = snapshot ?? readEffectiveKnowledge();
    return parsed.projects.map((project) => {
      const deadline = view.state.current.find((c) => c.repairId && c.entityId === `project:${project.id}` && c.attribute === "deadline");
      const governedDeadline = isGovernedLegacyFact(`${project.name} deadline is ${project.due ?? "unknown"}`, view);
      const { due, facts: originalFacts, ...rest } = project;
      const facts = (originalFacts ?? []).map((fact) => effectiveLegacyText(fact, view)).filter(Boolean);
      if (deadline?.disputed) facts.push(`${project.name} deadline is ${deadline.value} (disputed; sources disagree)`);
      return { ...rest,
        ...(!deadline?.disputed && (deadline || !governedDeadline && due) ? { due: deadline?.value ?? due } : {}),
        what: effectiveLegacyText(project.what, view), now: effectiveLegacyText(project.now, view),
        ...(project.next ? { next: effectiveLegacyText(project.next, view) } : {}),
        ...(facts.length ? { facts } : {}),
      };
    });
  } catch {
    return [];
  }
}

/** What a project is called: its name, its id, and the parts inside and outside brackets. */
const namesOf = (project: Project): string[] => [project.name, project.id, ...project.name.split(/[()]/)];

/**
 * The shorter ways he refers to a project: its code folder, or the first word of a longer name
 * ("Halcyon" for "Halcyon client work"). Good enough to show a card by; too loose to label or route by.
 */
const shortNamesOf = (project: Project): string[] => {
  const [first, ...rest] = project.name.split(/\s+/);
  return [...(project.repos ?? []).map((root) => basename(root).replace(/[-_]+/g, " ")), ...(rest.length && first!.length >= 5 ? [first!] : [])];
};

/** Every project his message names, in list order. Speaking to Flyd is not naming the Flyd project. */
export function projectsNamed(text: string, projects: Project[], aliases: (project: Project) => string[] = namesOf): Project[] {
  const unaddressed = text.replace(/^\s*(?:(?:hey|hi|ok)\s+flyd\b[\s,:!.]*|flyd\s*[,:!]\s*)/i, "");
  return projects.filter((project) => aliases(project)
    .map((alias) => alias.trim())
    .some((alias) => alias.length >= 3 && new RegExp(`(?:^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z0-9]|$)`, "i").test(unaddressed)));
}

/** The registered project his message names, by its display name; null when none or several do. */
export function projectNamed(text: string, projects = readProjects(projectsPath(), false)): string | null {
  let named = projectsNamed(text, projects);
  if (named.length > 1) named = named.filter((project) => project.id !== "flyd");
  // A finished or merged-away project must not make the live one it shares a name with ambiguous.
  if (named.length > 1 && named.some((project) => project.status !== "done")) named = named.filter((project) => project.status !== "done");
  return named.length === 1 ? named[0]!.name : null;
}

function writeProjects(projects: Project[], path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ projects }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

const oneLine = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? value as T : fallback;

export const MAX_FACTS = 8;

export interface ProjectApplyReceipt { upserted: number; archived: number; rejected: string[] }

/**
 * Apply the Librarian's proposals. Repos must be ones Flyd actually knows
 * (`knownRepos`), so a project never points at a path that isn't there;
 * archiving marks it done rather than deleting what he did.
 */
export function applyProjectOps(ops: ProjectOp[], options: { knownRepos: string[]; now?: Date; path?: string }): ProjectApplyReceipt {
  const path = options.path ?? projectsPath();
  const today = localDay(options.now ?? new Date());
  const known = new Set(options.knownRepos);
  const projects = readProjects(path, false);
  const knowledge = readEffectiveKnowledge();
  const receipt: ProjectApplyReceipt = { upserted: 0, archived: 0, rejected: [] };
  for (let op of ops) {
    if (op.op === "archive") {
      const project = projects.find((item) => item.id === op.id);
      if (!project) { receipt.rejected.push(`archive: unknown project ${op.id}`); continue; }
      Object.assign(project, { status: "done", now: oneLine(op.reason, 200) || project.now, updated: today });
      receipt.archived += 1;
      continue;
    }
    const name = oneLine(op.name, 60);
    if (!name) { receipt.rejected.push("upsert: a project needs a name"); continue; }
    const id = op.id && projects.some((item) => item.id === op.id) ? op.id : projectId(name);
    const existing = projects.find((item) => item.id === id);
    if (op.due !== undefined && isGovernedLegacyFact(`${name} deadline is ${op.due ?? "unknown"}`, knowledge)) {
      receipt.rejected.push(`${name}: deadline is governed by canonical knowledge`);
      op = { ...op, due: undefined };
    }
    if (op.facts) {
      const facts = op.facts.filter((fact) => !isGovernedLegacyFact(fact, knowledge));
      if (facts.length !== op.facts.length) {
        receipt.rejected.push(`${name}: governed facts require accepted source evidence`);
        op = { ...op, facts: [...facts, ...(existing?.facts ?? []).filter((fact) => isGovernedLegacyFact(fact, knowledge))] };
      }
    }
    const repos = (op.repos ?? existing?.repos ?? []).filter((root) => {
      if (known.has(root)) return true;
      receipt.rejected.push(`${name}: unknown repo ${root}`);
      return false;
    });
    const due = op.due === null ? undefined : /^\d{4}-\d{2}-\d{2}$/.test(String(op.due ?? "")) ? String(op.due) : existing?.due;
    const next = op.next === null ? undefined : op.next !== undefined ? oneLine(op.next, 200) || undefined : existing?.next;
    const project: Project = {
      id,
      name,
      what: oneLine(op.what, 200) || existing?.what || "",
      kind: pick(op.kind, PROJECT_KINDS, existing?.kind ?? "product"),
      status: pick(op.status, PROJECT_STATUSES, existing?.status ?? "active"),
      now: oneLine(op.now, 240) || existing?.now || "",
      ...(next ? { next } : {}),
      ...(due ? { due } : {}),
      people: (op.people ?? existing?.people ?? []).map((person) => oneLine(person, 60)).filter(Boolean).slice(0, 8),
      repos: [...new Set(repos)],
      ...(() => {
        // Facts replace the list when given (the Librarian sends the whole
        // current set); newest-first, short, and capped so it stays a card.
        const facts = (op.facts ?? existing?.facts ?? []).map((fact) => oneLine(fact, 200)).filter(Boolean);
        return facts.length ? { facts: [...new Set(facts)].slice(0, MAX_FACTS) } : {};
      })(),
      updated: today,
    };
    if (existing) Object.assign(existing, project); else projects.push(project);
    receipt.upserted += 1;
  }
  if (receipt.upserted || receipt.archived) writeProjects(projects, path);
  return receipt;
}

/** Everything on a project's card, for the Librarian and for a project the chat is about. */
export function describeProject(project: Project): string {
  const code = project.repos.length ? `code: ${project.repos.join(", ")}` : "no code";
  return [
    `${project.name} (${project.kind}, ${project.status}; ${code}) — ${project.what}`,
    project.now ? ` Now: ${project.now}` : "",
    project.next ? ` Next: ${project.next}` : "",
    project.due ? ` Due ${project.due}.` : "",
    project.people.length ? ` With: ${project.people.join(", ")}.` : "",
    project.facts?.length ? ` Facts: ${project.facts.join("; ")}.` : "",
  ].join("");
}

export function liveProjects(path = projectsPath()): Project[] {
  return readProjects(path).filter((project) => project.status !== "done");
}

/** A project's line in the list: what it is, where it stands and when it is due. */
function indexLine(project: Project): string {
  return `${project.name} (${project.kind}, ${project.status}${project.due ? `, due ${project.due}` : ""})${project.what ? ` — ${project.what}` : ""}`;
}

/** What is being talked about: his message and the turns before it. */
export interface ProjectTalk { message: string; history?: Array<{ role: "user" | "assistant"; content: string }> }

/** His last message before this one and the reply to it. Anything after that reply was not part of the exchange. */
function lastExchange({ message, history = [] }: ProjectTalk): string[] {
  const earlier = history.at(-1)?.role === "user" && history.at(-1)!.content === message ? history.slice(0, -1) : history;
  const at = earlier.map((turn) => turn.role).lastIndexOf("user");
  return at < 0 ? [] : earlier.slice(at, at + 2).map((turn) => turn.content);
}

/**
 * For the chat prompt: every live project in one line, and the full card only for the ones this
 * message or the last exchange names, so naming one doesn't mean reading its code.
 */
export function projectsPromptBlock(path = projectsPath(), snapshot?: EffectiveKnowledge, talk?: ProjectTalk): string {
  const live = readProjects(path, true, snapshot).filter((project) => project.status !== "done");
  if (!live.length) return "";
  const named = new Set((talk ? [talk.message, ...lastExchange(talk)] : [])
    .flatMap((text) => projectsNamed(text, live, (project) => [...namesOf(project), ...shortNamesOf(project)])));
  return [
    "## His projects (what you know; answer project talk from this)",
    ...live.map((project) => `- [${project.id}] ${named.has(project) ? describeProject(project) : indexLine(project)}`),
    "Open a project's code only when he asks about the code itself (what changed, where something is, fixing or building it).",
  ].join("\n");
}

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Every store, the home directory included, sits under one throwaway root so the whole tree can be searched.
const { root } = vi.hoisted(() => {
  const root = `${(process.env.TMPDIR ?? "/tmp").replace(/\/+$/, "")}/flyd-erasure-leak-${process.pid}-${Date.now()}`;
  const dirs: Record<string, string> = {
    HOME: "home",
    FLYD_DIR: "flyd",
    FLYD_COMMAND_DIR: "flyd/command",
    FLYD_JOURNAL_DIR: "flyd/journal",
    FLYD_MEMORY_DIR: "flyd",
    FLYD_SKILLS_DIR: "flyd/skills",
    FLYD_BACKGROUND_JOBS_DIR: "flyd/jobs",
    FLYD_COUNCIL_DIR: "flyd/council",
    FLYD_LIBRARIAN_STATE: "flyd/council/librarian-state.json",
    FLYD_PROJECTS_PATH: "flyd/projects.json",
    FLYD_TASTE_FILE: "flyd/TASTE.md",
    FLYD_TASTE_STATE: "flyd/taste-state.json",
    FLYD_SCOUT_DIR: "flyd/scout",
    FLYD_AGENDA_DIR: "flyd/agenda",
    FLYD_FIRSTMATE_HOME: "firstmate",
    FLYD_USER_PROFILE: "flyd/USER.md",
    FLYD_SOUL_PATH: "flyd/SOUL.md",
    FLYD_ADVISORIES_PATH: "flyd/council/advisories.jsonl",
    FLYD_SELF_IMPROVE_DIR: "flyd/self-improve",
    FLYD_SELF_REVIEW_DIR: "flyd/self-review",
    FLYD_CREW_DIR: "flyd/crew",
    FLYD_CREW_WORKTREES: "worktrees",
    FLYD_INVESTIGATOR_DIR: "flyd/investigator",
    FLYD_MORNING_PATH: "flyd/morning.json",
    FLYD_CONNECTOR_DIR: "flyd/connectors",
    FLYD_ROUTINES_DB: "flyd/routines.sqlite",
    FLYD_INITIATIVE_DB: "flyd/initiative.sqlite",
    FLYD_CLAUDE_PROJECTS: "claude-projects",
    FLYD_CLAUDE_SPEND_FILE: "flyd/claude-spend.json",
    XDG_CACHE_HOME: "cache",
    XDG_CONFIG_HOME: "config",
  };
  for (const [name, path] of Object.entries(dirs)) process.env[name] = `${root}/${path}`;
  process.env.FLYD_COS_BRIDGE = "1";
  return { root };
});

import { listObjectives, mutateObjective, openObjective, openRoundObjective } from "../../command/cos/objectives.js";
import { recordCosReport } from "../../command/cos/tick.js";
import { acceptResponsibility } from "../../command/entourage/responsibilities.js";
import { proposeRemit } from "../../command/entourage/proposals.js";
import { createDomainRun, listDomainRuns } from "../../command/store.js";
import { appendJournalTurn, readJournalSince } from "../../council/journal.js";
import { runLibrarian } from "../../council/librarian.js";
import { entryId, memoryPaths, readMemoryEntries, renderMemory } from "../../council/memory-store.js";
import { authorizedCosJobRuns, readCosReports } from "../../conversation-view/cos-jobs.js";
import { readCosObjectiveChat } from "../../conversation-view/cos-objective-chat.js";
import { deliverDeferredAnswer } from "../../conversation-view/deferred-answer.js";
import { readEntourageChat, recordEntourageChat } from "../../conversation-view/entourage-chat.js";
import { FlydDesk } from "../../conversation-view/flyd-desk.js";
import { FlydConversationSource } from "../../conversation-view/flyd-source.js";
import { ConversationViewServer } from "../../conversation-view/server.js";
import { defaultTickJobs } from "../../runtime/agenda-tick.js";
import { loadSkills } from "../../runtime/skills.js";
import { createProposal, listPendingProposals } from "../../work-intelligence/skillify/proposal-store.js";
import { IntelligenceEventStore, defaultIntelligenceDbPath } from "../event-store.js";
import { sweepErasures, type ErasureSweepResult } from "../erasure-sweep.js";

// Chat erasure leak test: one phrase is seeded into every place chat-derived words are kept, chat is erased, the
// Librarian cleanup and the agenda sweep run, and every file and read route is searched for the phrase.
//
// KNOWN_LEAKS is the current list of places that still hold it. Each is an expected failure: once a place is cleaned,
// its test turns red until the name is removed from the list. Anything not listed must stay clean.
const KNOWN_LEAKS = new Set<string>([
]);

// Copies another program owns, which Flyd cannot remove: the sweep must name each one in its result instead.
const OUTSIDE = { "file: FirstMate inbox note": "FirstMate inbox" } as const;

const PHRASE = "quokka-lantern-7731";
const SESSION = "window:12345678";
const flyd = join(root, "flyd");
// The conversation window keeps its files under the home directory itself, not FLYD_DIR.
const view = join(root, "home", ".flyd", "view");
const command = join(flyd, "command");
const firstmate = join(root, "firstmate");

function write(path: string, content: unknown): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []);
}

const holds = (path: string): boolean => existsSync(path) && readFileSync(path).includes(PHRASE);

/** Seeds every store and returns, by name, the files that must not keep the phrase. */
function seed(): Record<string, string[]> {
  const at = new Date().toISOString();
  mkdirSync(join(root, "cache", "qmd"), { recursive: true });
  const store = new IntelligenceEventStore();
  store.append({
    pathKind: "interface", kind: "observation", sourceId: "chat.cognition",
    consent: { grantedAt: at, scopes: ["cognition"] }, retentionClass: "local_default",
    payloadClassification: "personal", provenance: "test", idempotencyKey: "turn:1", evidenceRefs: [],
    policyVersion: "test", payload: { conversation: { sessionId: `view:${SESSION}`, turnNumber: 1, user: `please do ${PHRASE}`, assistant: `doing ${PHRASE}` } },
  });
  const eventId = store.readSource("chat.cognition")[0]!.id;

  // Ordinary work asked for in chat: the finished objective, its run, job, report, cards and FirstMate note.
  const objective = openObjective({ words: `please do ${PHRASE}`, flydNotes: `notes ${PHRASE}`, origin: { surface: "view", sessionId: `view:${SESSION}` } });
  const runId = `${objective.id}-r1`;
  const jobId = "abcd1234";
  createDomainRun({
    id: runId, owner: "FirstMate", status: "completed", createdAt: at, updatedAt: at,
    request: { id: runId, domain: "coding", originalMessage: `please do ${PHRASE}`, intendedOutcome: `outcome ${PHRASE}`, doneWhen: [`${PHRASE} done`], createdAt: at, objectiveId: objective.id },
    transport: { kind: "firstmate", requestId: runId },
    result: { brief: `result ${PHRASE}` } as never,
  });
  write(join(flyd, "jobs", `${jobId}.json`), {
    id: jobId, contract: { task: `task ${PHRASE}`, doneWhen: [], objectiveId: objective.id }, prompt: `prompt ${PHRASE}`,
    status: "done", pid: 1, startedAt: at, updatedAt: at, progress: "done", attempts: 1, checks: [], result: `job result ${PHRASE}`,
  });
  // A finished chat job's inbox entry (deliverJob), and the crew's own record of the Objective's build.
  const inbox = write(join(flyd, "agenda", "inbox.jsonl"), `${JSON.stringify({ id: "in-1", itemId: `job-${jobId}`, task: `task ${PHRASE}`, at, status: "ok", result: `job result ${PHRASE}`, read: false })}\n`);
  const crewTask = write(join(flyd, "crew", "tasks", "crew-1.json"), {
    id: "crew-1", repo: root, outcome: `build ${PHRASE}`, branch: "crew/one", baseBranch: "main", baseCommit: "0", worktree: join(root, "worktrees", "crew-1"),
    status: "landed", log: write(join(flyd, "crew", "logs", "crew-1.jsonl"), `${JSON.stringify({ type: "brief", text: `build ${PHRASE}` })}\n`), createdAt: at, finishedAt: at, summary: `built ${PHRASE}`, doneWhen: [`${PHRASE} done`],
    source: "chat", objectiveId: objective.id,
  });
  // Self-review's copies (council/reply-review.ts): a reviewed chat reply with his words, and a notification line.
  const review = join(flyd, "self-review");
  const verdicts = write(join(review, "verdicts.jsonl"), `${JSON.stringify({ id: "v1", at, reviewedAt: at, surface: "chat", source: "journal:1", text: `doing ${PHRASE}`, asked: `please do ${PHRASE}`, shortfalls: [] })}\n`);
  const said = write(join(review, "said.jsonl"), [
    { at, surface: "notification", source: "notification", text: `research ${PHRASE}: found it` },
    // conversation-view/server.ts: the status line under a chat reply, such as the search he asked for.
    { at, surface: "status", source: "status", text: `Searched the web: ${PHRASE}` },
  ].map((row) => `${JSON.stringify(row)}\n`).join(""));
  // runtime/assistant-tools.ts: with the Chief of Staff off, chat hands work straight to the crew, with no Objective.
  const directCrew = write(join(flyd, "crew", "tasks", "crew-2.json"), {
    id: "crew-2", repo: root, outcome: `fix ${PHRASE}`, branch: "crew/two", baseBranch: "main", baseCommit: "0", worktree: join(root, "worktrees", "crew-2"),
    // Its stored log path names the folder that dispatched it, which is not this home once the home moves or is copied.
    status: "failed", log: movedLog, createdAt: at, finishedAt: at, failure: `could not ${PHRASE}`, source: "chat",
  });
  write(movedLog, MOVED_LOG);
  const directCrewLog = write(join(flyd, "crew", "logs", "crew-2.jsonl"), `${JSON.stringify({ type: "brief", text: `fix ${PHRASE}` })}\n`);
  const reportId = `report:${objective.id}`;
  recordCosReport({
    id: reportId, objectiveId: objective.id, kind: "done", outcome: `outcome ${PHRASE}`, detail: `detail ${PHRASE}`,
    evidenceRefs: [`objective:${objective.id}`], shape: "words", artefacts: [], urgency: "whenever",
  }, store);
  mutateObjective(objective.id, (o) => o && {
    ...o, status: "done", runs: [runId], reportIds: [reportId],
    brief: { team: "coding", outcome: `outcome ${PHRASE}`, doneWhen: [`${PHRASE} done`], decisions: {} as never },
    plan: [
      { key: "r1", team: "coding", outcome: `outcome ${PHRASE}`, doneWhen: [], state: "completed", attempt: 1, ref: runId, validFor: 0, sent: `sent ${PHRASE}` },
      { key: "r2", team: "knowledge", outcome: `research ${PHRASE}`, doneWhen: [], state: "completed", attempt: 1, ref: `job:${jobId}`, validFor: 0 },
    ],
    finalOutcome: { state: "verified", reportId, briefRevision: 0, at, evidenceRefs: [] },
    told: [{ id: `report:${reportId}`, at, kind: "done", line: `told ${PHRASE}` }],
  });
  const note = write(join(firstmate, "state", "inbox", "note-1.note"),
    `id=note-1\nat=${at}\nsource=text\nrequest_id=${runId}\n--\nFLYD DOMAIN REQUEST\nORIGINAL REQUEST — preserve this wording as authority:\nplease do ${PHRASE}\n`);

  // Standing work: the one kind of objective the sweep already scrubs.
  const remit = acceptResponsibility({ leadId: "mentor", subjectKind: "area", subject: "Art", sessionId: SESSION, turnId: "ask:2", userWords: `Please look after ${PHRASE} for me.` });
  // A remit Flyd stated in chat and he has not yet answered keeps the words that prompted it.
  proposeRemit({ sessionId: SESSION, turnId: "ask:3", leadId: "mentor", subjectKind: "area", subject: "Art", words: `look after ${PHRASE}`, mayDo: ["look"], at });
  const standing = openObjective({ words: `watch ${PHRASE}`, flydNotes: "", origin: { surface: "chat", sessionId: `view:${SESSION}` }, lead: "mentor", responsibilityId: remit.id });
  mutateObjective(standing.id, (o) => o && {
    ...o, status: "done", reportIds: ["report:standing"],
    finalOutcome: { state: "verified", reportId: "report:standing", briefRevision: 0, at, evidenceRefs: [] },
  });
  // A lead's round under that remit: its brief is written from his remit words, and its project names the subject.
  const { objective: round } = openRoundObjective({
    claimKey: "claim-1", responsibilityId: remit.id, acceptanceId: remit.acceptanceId ?? remit.id, lead: "mentor", threadId: "thread-1",
    factKey: "fact-1", mayDo: ["look"], words: `Wanted: ${PHRASE}`, flydNotes: `round on ${PHRASE}`, project: { name: PHRASE },
  });
  recordEntourageChat({ reportId: "report:standing", objectiveId: standing.id, sessionId: SESSION, kind: "outcome", briefRevision: 0, text: `standing ${PHRASE}`, at });

  // The conversation window's own copies.
  const ask = write(join(view, "asks", "1-aaaa.json"), { id: "1-aaaa", sessionId: SESSION, at, text: `please do ${PHRASE}`, answer: `on it: ${PHRASE}`, answeredAt: at });
  deliverDeferredAnswer({ runId, sessionId: SESSION, turnId: "ask:1-aaaa", text: `answer ${PHRASE}`, at });

  // Journal, terminal conversation copies, curated memory.
  appendJournalTurn({ user: `please do ${PHRASE}`, assistant: `doing ${PHRASE}` });
  const terminal = [
    write(join(flyd, "conversations", "s1.json"), { version: 1, id: "s1", updatedAt: at, exchanges: [{ recordedAt: at, user: PHRASE, assistant: PHRASE }] }),
    write(join(flyd, "raw", "conversation-s1.md"), `---\ntype: flyd-conversation-transcript\nsession_id: s1\n---\n${PHRASE}\n`),
    write(join(flyd, "wiki", "conversations", "s1.md"), `---\ntype: conversation-index\nsession_id: s1\n---\n${PHRASE}\n`),
  ];
  const paths = memoryPaths();
  const fact = `He wants ${PHRASE}`;
  const retired = `He once wanted ${PHRASE}`;
  write(paths.memory, renderMemory([{ id: entryId(fact), section: "Facts", text: fact, tier: "aging", date: at.slice(0, 10) }]));
  write(paths.archive, `- ${retired} — Facts, aging, last confirmed ${at.slice(0, 10)}\n`);
  write(paths.sources, { [entryId(fact)]: [`j:${eventId}`], [entryId(retired)]: [`j:${eventId}`] });

  // A proposed skill lesson and an installed one, both sourced from the chat turn.
  const proposal = createProposal({
    kind: "skill_lesson", targetPath: "skills/demo/SKILL.md", skillName: "demo", sourceRefs: [`event:${eventId}`],
    body: `lesson ${PHRASE}`, provenance: "test", sourceOutcome: "correction", domain: "test", dedupeKey: "demo",
  } as never)!;
  const lessonId = randomUUID();
  const block = `<!-- flyd-evaluated-lesson:${lessonId} -->\n${PHRASE}\n<!-- /flyd-evaluated-lesson:${lessonId} -->`;
  const skill = write(join(flyd, "skills", "demo", "SKILL.md"), `---\nname: demo\ndescription: demo\n---\nBody.\n${block}\n`);
  write(join(flyd, "skills", "demo", ".flyd-lessons.json"), [{ proposalId: lessonId, sourceRefs: [`event:${eventId}`], blockHash: createHash("sha256").update(block).digest("hex") }]);
  store.close();

  outside = { "file: FirstMate inbox note": [note] };
  const filesIn = (dir: string) => filesUnder(dir).filter(holds);
  return {
    "file: ordinary objective": [join(command, "objectives", `${objective.id}.json`)],
    "file: standing responsibility": filesIn(join(command, "entourage")).filter((path) => !path.includes(`${join("entourage", "chat")}`) && !path.endsWith("proposals.json")),
    "file: remit proposal": [join(command, "entourage", "proposals.json")],
    "file: standing objective": [join(command, "objectives", `${standing.id}.json`)],
    "file: round objective": [join(command, "objectives", `${round.id}.json`)],
    "file: standing chat card": filesIn(join(command, "entourage", "chat")),
    "file: domain run": filesIn(join(command, "runs")),
    "file: background job": [join(flyd, "jobs", `${jobId}.json`)],
    "file: agenda inbox entry": [inbox],
    "file: crew task": [crewTask, join(flyd, "crew", "logs", "crew-1.jsonl"), directCrew, directCrewLog],
    "file: self-review": [verdicts, said],
    "file: conversation window ask": [ask],
    "file: deferred answer": filesIn(join(view, "deferred-answers")),
    "file: journal": filesIn(join(flyd, "journal")),
    "file: terminal conversation copies": terminal,
    "file: curated memory": [paths.memory],
    "file: archived memory": [paths.archive],
    "file: skill lesson proposal": [join(flyd, "overlay", "skillify-proposals", `${proposal.id}.json`)],
    "file: installed skill lesson": [skill],
    "file: event store bytes": filesIn(flyd).filter((path) => /intelligence\.sqlite/.test(path)),
  };
}

let server: ConversationViewServer;
let port: number;
let token: string;
let source: FlydConversationSource;

function get(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port, path }, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => res.statusCode === 200 ? resolve(body) : reject(new Error(`${path}: ${res.statusCode} ${body}`)));
    }).on("error", reject).end();
  });
}

function withStore<T>(read: (store: IntelligenceEventStore) => T): T {
  const store = new IntelligenceEventStore();
  try { return read(store); } finally { store.close(); }
}

const ROUTES: Record<string, () => unknown> = {
  "route: GET /api/cos-talk": () => get(`/api/cos-talk?token=${token}`),
  "route: GET /api/cos-teams": () => get(`/api/cos-teams?token=${token}`),
  "route: GET /api/switchboard": () => get(`/api/switchboard?token=${token}`),
  "route: conversation window": async () => { await source.listSessions(); return source.read(SESSION); },
  "route: ordinary-work chat cards": () => readCosObjectiveChat(SESSION),
  "route: standing-work chat cards": () => readEntourageChat(SESSION),
  "route: CoS reports": () => readCosReports(defaultIntelligenceDbPath()),
  "route: jobs list": () => withStore((store) => authorizedCosJobRuns(listDomainRuns(), listObjectives(), readCosReports(defaultIntelligenceDbPath()), store)),
  "route: journal": () => readJournalSince(null),
  "route: memory": () => readMemoryEntries(),
  "route: pending skill proposals": () => listPendingProposals(),
  "route: loaded skills": () => loadSkills(),
  "route: erased chat event rows": () => withStore((store) => store.readSource("chat.cognition")),
  "route: other event store rows": () => withStore((store) => store.readFrom(0).filter((event) => event.sourceId !== "chat.cognition")),
};

const before: Record<string, boolean> = {};
const after: Record<string, boolean> = {};
let unlisted: string[] = [];
const survivors: Record<string, string[]> = {};
let stores: Record<string, string[]>;
let outside: Record<keyof typeof OUTSIDE, string[]>;
let again: ErasureSweepResult;
// Another Flyd home's crewmate log, named by a crew record's stored path: the sweep of this home must leave it alone.
const movedLog = join(root, "moved-from", "crew", "logs", "crew-2.jsonl");
const MOVED_LOG = `${JSON.stringify({ type: "brief", text: "another home's task" })}\n`;

async function searchRoutes(into: Record<string, boolean>): Promise<void> {
  for (const [name, read] of Object.entries(ROUTES)) into[name] = JSON.stringify(await read()).includes(PHRASE);
}

beforeAll(async () => {
  stores = seed();
  source = new FlydConversationSource({ desk: new FlydDesk({ answer: async () => { throw new Error("no model in tests"); } }) });
  server = new ConversationViewServer(source);
  port = await server.listen(0);
  token = JSON.parse(await get("/api/token")).token;
  for (const [name, paths] of Object.entries(stores)) before[name] = paths.some(holds);
  await searchRoutes(before);

  withStore((store) => store.eraseSource("chat.cognition"));
  await runLibrarian({ complete: async () => "{}" });
  const sweep = (await defaultTickJobs()).find((job) => job.name === "initiative-retention")!;
  await sweep.run();

  // Files first: some readers delete what they refuse to show, which would flatter the sweeps.
  for (const [name, paths] of Object.entries(stores)) {
    survivors[name] = paths.filter(holds).map((path) => relative(root, path));
    after[name] = survivors[name].length > 0;
  }
  const listed = new Set([...Object.values(stores), ...Object.values(outside)].flat());
  unlisted = filesUnder(root).filter((path) => !listed.has(path) && holds(path)).map((path) => relative(root, path));
  await searchRoutes(after);
  again = await sweepErasures();

  const leaks = Object.keys(after).filter((name) => after[name])
    .map((name) => survivors[name] ? `${name} -> ${survivors[name].join(", ")}` : name);
  leaks.push(...unlisted.map((path) => `file: unlisted -> ${path}`));
  console.log(`Still holding the erased phrase (${leaks.length}):\n${leaks.map((leak) => `  ${leak}`).join("\n")}`);
}, 60_000);

afterAll(async () => {
  await server?.close();
  rmSync(root, { recursive: true, force: true });
});

const NAMES = [
  "file: ordinary objective", "file: standing responsibility", "file: remit proposal", "file: standing objective", "file: round objective", "file: standing chat card",
  "file: domain run", "file: background job", "file: agenda inbox entry", "file: crew task", "file: self-review", "file: conversation window ask",
  "file: deferred answer", "file: journal", "file: terminal conversation copies", "file: curated memory",
  "file: archived memory", "file: skill lesson proposal", "file: installed skill lesson", "file: event store bytes",
  ...Object.keys(ROUTES),
];

describe("chat erasure leaves no copy of the erased words", () => {
  it("seeds the phrase into every store and read route it then searches", () => {
    expect(Object.keys(before).sort()).toEqual([...NAMES].sort());
    expect(NAMES.filter((name) => !before[name])).toEqual([]);
    expect([...KNOWN_LEAKS].filter((name) => !NAMES.includes(name))).toEqual([]);
  });

  it("leaves no copy in a file nobody listed", () => {
    expect(unlisted).toEqual([]);
  });

  it("leaves a crewmate log outside the swept home as it was", () => {
    expect(readFileSync(movedLog, "utf8")).toBe(MOVED_LOG);
  });

  it("names every copy it cannot remove, and a second sweep finds nothing left to do", () => {
    for (const [name, place] of Object.entries(OUTSIDE)) {
      expect(outside[name as keyof typeof OUTSIDE].some(holds)).toBe(true);
      expect(again.outsideCopies.map((copy) => copy.place)).toContain(place);
    }
    expect(again.removed).toEqual({});
    expect(again).toMatchObject({ failed: [], completed: 0 });
    expect(withStore((store) => store.pendingSweeps("chat.cognition"))).toEqual([]);
  });

  for (const name of NAMES) {
    const known = KNOWN_LEAKS.has(name);
    const check = known ? it.fails : it;
    check(`${name} ${known ? "still holds the phrase (known leak)" : "no longer holds the phrase"}`, () => {
      expect(after[name]).toBe(false);
    });
  }
});

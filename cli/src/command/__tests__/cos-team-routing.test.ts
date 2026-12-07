import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aboutFlydItself, flydRepository, holdToSettled, intakeObjective, settledTeam, threadOf } from "../cos/intake.js";
import { mutateObjective, openObjective } from "../cos/objectives.js";
import type { CosBrief, Objective } from "../cos/types.js";
import type { DomainId } from "../types.js";

// The 22 requests on the Switchboard ("Where 22 requests went"), as recorded in ~/.flyd/command/objectives: his
// words, when he asked, the team intake's model gave each, and the team it belongs to. Six were misrouted: four
// requests about Flyd's own interface went to life and two to the Librarian, because a request asked in the general
// chat carried no project folder, and coding work needs one, so the model briefed a spec or a lookup instead.

const SESSION = "view:window:45467b5cd1ca5e76500967d3cabc8e62";
const FLYD = { name: "flyd", root: "/Users/radarboy3000/Documents/flyd" };
const CAP5 = "/Users/radarboy3000/Documents/cap5";
const exists = (path: string) => path === CAP5 || path === FLYD.root;

type Row = { at: string; words: string; given?: DomainId; status: Objective["status"]; runs?: true; notes?: string; root?: string; right: DomainId | "none" };
const REQUESTS: Row[] = [
  { at: "2026-12-01T13:49:36Z", words: "why are u sending old messages to firstmate?", given: "knowledge", status: "cancelled", right: "coding" },
  { at: "2026-12-01T13:50:41Z", words: "why am i still getting nosense cards?", status: "cancelled", right: "none" },
  { at: "2026-12-03T07:49:51Z", words: "Ask the coding team for a read-only review of the Flyd Bare implementation on main. Check whether the Bare org", given: "coding", status: "cancelled", right: "coding" },
  { at: "2026-12-03T10:29:14Z", words: "my message should be left. flyd should be right", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-03T10:29:17Z", words: "clear the chat window", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-03T10:33:09Z", words: "we used to be able to do slash commands also", given: "life", status: "done", notes: "Project: Flyd’s chat window, alongside the in-progress message-alignment change.", right: "coding" },
  { at: "2026-12-03T10:34:02Z", words: "the graph tells me nothing. Re-do it to be more impormative so i can see the inner workings", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-03T10:58:52Z", words: "orchestrator is chief of staff", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-03T11:03:47Z", words: "under every of your messages, should be small text that updates whats going on", given: "life", status: "done", notes: `Project: Flyd at ${FLYD.root}, specifically the chat/conversation UI.`, right: "coding" },
  { at: "2026-12-03T11:09:20Z", words: "we need to create a new flyd team/orchestration - guru/life coach", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-03T11:12:25Z", words: "ok but your messages still don’t have the small updates below them", given: "life", status: "done", notes: `Project: Flyd chat UI in ${FLYD.root}.`, right: "coding" },
  { at: "2026-12-03T11:14:00Z", words: "ok thats cleanX. let’s get it out.", given: "coding", status: "cancelled", right: "coding" },
  { at: "2026-12-03T11:14:28Z", words: "also bring back news, system, week to flyd", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-03T22:14:26Z", words: "/clear", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-03T22:17:49Z", words: "do a security sweep of cap5. is it secure and safe", given: "coding", status: "done", root: CAP5, right: "coding" },
  { at: "2026-12-03T22:39:20Z", words: "complete the security fixes", given: "life", status: "done", notes: "Context: George previously requested a defensive, read-only Cap5 security review.", right: "coding" },
  { at: "2026-12-04T01:22:10Z", words: "Also, for flyd interface i should be able to select something and right click and reply to that content", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-04T01:25:57Z", words: "https://github.com/GeorgeGally/flyd/pull/398 - but its not guessing that i am typing clear when i type “/cl” f", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-04T02:18:34Z", words: "the graph on the ight is not fitting on 1 screen", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-06T10:39:27Z", words: "where’s the inbuilt liesel board for the bottom chat text input design i asked for", given: "coding", status: "done", right: "coding" },
  { at: "2026-12-06T10:50:59Z", words: "nothing to do with pierre. this is for flyd design", given: "knowledge", status: "done", notes: "Project: Flyd. Find the inbuilt Liesel design board for Flyd design.", right: "coding" },
  // Planned across teams (coding first, then the Librarian): a plan stays as the model wrote it.
  { at: "2026-12-06T11:04:23Z", words: "so what now? and why aren’t you being proactive and sorting this out", given: "knowledge", runs: true, status: "working", right: "knowledge" },
];

function brief(team: DomainId, root?: string, runs?: true): CosBrief {
  return {
    team, outcome: "As intake's model wrote it.", doneWhen: ["as written"], decisions: { comesBack: [], settledByPolicy: [] },
    ...(root ? { project: { name: "project", root } } : {}),
    ...(runs ? { runs: [
      { key: "r1", team: "coding", outcome: "look", doneWhen: ["x"], after: [] },
      { key: "r2", team, outcome: "say", doneWhen: ["y"], after: ["r1"] },
    ] } : {}),
  };
}

const RECORDS: Objective[] = REQUESTS.map((row, index) => ({
  id: `obj-${index}`, revision: 1, createdAt: row.at, updatedAt: row.at, words: row.words, flydNotes: row.notes ?? "",
  origin: { surface: "chat", sessionId: SESSION }, contextRefs: [], general: true, status: row.status, runs: [], reportIds: [], after: {}, adaptations: [],
  ...(row.given ? { brief: brief(row.given, row.root, row.runs) } : {}),
} as unknown as Objective));

function routed(objective: Objective): DomainId | "none" {
  if (!objective.brief) return "none";
  const settled = settledTeam({ flyd: FLYD, aboutFlyd: aboutFlydItself(objective.words, objective.flydNotes), thread: threadOf(objective, RECORDS) }, exists);
  return holdToSettled(objective.brief, settled, objective.words).team;
}

describe("the 22 Switchboard requests reach the right team", () => {
  for (const [index, row] of REQUESTS.entries()) {
    it(`“${row.words.slice(0, 60)}” → ${row.right}`, () => expect(routed(RECORDS[index]!)).toBe(row.right));
  }

  it("a short follow-up inherits its thread's team and folder; Flyd work lands in Flyd's repository", () => {
    const fixes = RECORDS.find((objective) => objective.words === "complete the security fixes")!;
    expect(threadOf(fixes, RECORDS)).toMatchObject({ team: "coding", project: { root: CAP5 } });
    const settled = settledTeam({ flyd: FLYD, aboutFlyd: aboutFlydItself(fixes.words, fixes.flydNotes), thread: threadOf(fixes, RECORDS) }, exists);
    expect(holdToSettled(fixes.brief!, settled, fixes.words)).toMatchObject({ team: "coding", project: { root: CAP5 }, outcome: expect.stringContaining(`Do it in ${CAP5}`) });
    const status = RECORDS.find((objective) => objective.words.startsWith("under every of your messages"))!;
    expect(holdToSettled(status.brief!, settledTeam({ flyd: FLYD, aboutFlyd: true }, exists), status.words)).toMatchObject({ team: "coding", project: FLYD });
  });

  it("leaves requests that are not about Flyd or a thread to the model, and never pulls design or a plan away", () => {
    for (const words of ["why is the sky blue?", "can you tell me why the sky is blue?", "hey flyd, why is the sky blue?", "hey flyd book a dentist", "flyd, compare two banks", "hey flyd does the bank open saturday?", "do you know why the sky is blue?", "why do you think the sky is blue?", "why are my WhatsApp messages not sending?", "compare two banks for a savings account", "book a dentist for thursday", "do that for the logan site"]) {
      expect(aboutFlydItself(words)).toBe(false);
    }
    const asked = { id: "obj-new", words: "book a dentist for thursday", origin: { surface: "chat" as const, sessionId: SESSION }, createdAt: "2026-12-03T22:40:00Z" };
    for (const words of ["book a dentist for thursday", "book a dentist for this thursday", "also remind me to call mum", "go ahead and book the dentist", "i still don't have a dentist appointment", "what's the weather report for friday", "remind me about the school thing", "so what is the capital of peru"]) {
      expect(threadOf({ ...asked, words }, RECORDS)).toBeUndefined();
    }
    expect(settledTeam({ aboutFlyd: false, thread: { words: "plan the trip", team: "life", project: { root: CAP5 } } }, exists)).toBeUndefined();
    expect(threadOf({ ...asked, words: "do that for the logan site" }, RECORDS)).toBeUndefined();
    const flyd = settledTeam({ flyd: FLYD, aboutFlyd: true });
    expect(holdToSettled(brief("creative"), flyd, "design a poster").team).toBe("creative");
    expect(settledTeam({ aboutFlyd: true })).toBeUndefined();
  });
});

describe("intake holds the settled team even when the model picks life", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "flyd-cos-team-"));
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    process.env.FLYD_PROJECT_ATTEMPTS = "0";
  });
  afterEach(() => {
    delete process.env.FLYD_COMMAND_DIR;
    delete process.env.FLYD_PROJECT_ATTEMPTS;
    rmSync(home, { recursive: true, force: true });
  });

  // The brief intake's model actually wrote for obj-mx7g5nb0.
  const LIFE = JSON.stringify({
    team: "life", outcome: "Create a concise, implementation-ready specification for George’s request: a subtle status line beneath each Flyd reply. Do not edit a repository; this was requested in general chat, not assigned to a project.",
    done_when: ["The spec defines the line’s placement, visual restraint, and live-update behavior."], project: { name: "Unassigned — general chat request" },
    decisions: { comes_back: [], settled_by_policy: [] },
  });

  it("“under every of your messages…” is coding in Flyd's own repository, and the prompt says so", async () => {
    const flyd = flydRepository();
    expect(flyd).toBeDefined();
    const prompts: string[] = [];
    const objective = openObjective({ words: "under every of your messages, should be small text that updates whats going on", flydNotes: "", origin: { surface: "chat", sessionId: SESSION }, general: true });
    const result = await intakeObjective(objective, async (prompt) => { prompts.push(prompt); return LIFE; }, {});
    expect(result).toMatchObject({ team: "coding", project: { root: flyd!.root } });
    expect((result as CosBrief).outcome).not.toContain("Do not edit a repository");
    expect((result as CosBrief).doneWhen).not.toContain("The spec defines the line’s placement, visual restraint, and live-update behavior.");
    expect(prompts[0]).toContain(`The team is settled: coding in ${flyd!.root}`);
  });

  it("“complete the security fixes” follows the CapFive sweep to the coding team in its folder", async () => {
    const cap5 = join(home, "cap5");
    mkdirSync(cap5);
    const sweep = openObjective({ words: "do a security sweep of cap5. is it secure and safe", flydNotes: "", origin: { surface: "chat", sessionId: SESSION }, general: true });
    mutateObjective(sweep.id, (current) => current && ({ ...current, status: "done", brief: brief("coding", cap5) }));
    const fixes = openObjective({ words: "complete the security fixes", flydNotes: "", origin: { surface: "chat", sessionId: SESSION }, general: true });
    const result = await intakeObjective(fixes, async () => LIFE, {});
    expect(result).toMatchObject({ team: "coding", project: { root: cap5 } });
  });

  it("a folder Flyd's notes name for this request beats the thread's folder", async () => {
    const realHome = process.env.HOME;
    process.env.HOME = home;
    try {
      const cap5 = join(home, "cap5");
      const logan = join(home, "logan");
      mkdirSync(cap5);
      mkdirSync(join(logan, ".git"), { recursive: true });
      const sweep = openObjective({ words: "do a security sweep of cap5. is it secure and safe", flydNotes: "", origin: { surface: "chat", sessionId: SESSION }, general: true });
      mutateObjective(sweep.id, (current) => current && ({ ...current, status: "done", brief: brief("coding", cap5) }));
      const fixes = openObjective({ words: "complete the fixes", flydNotes: "code at ~/logan", origin: { surface: "chat", sessionId: SESSION }, general: true });
      const result = await intakeObjective(fixes, async () => JSON.stringify({ team: "coding", outcome: "Fix it.", done_when: ["fixed"] }), {});
      expect(result).toMatchObject({ team: "coding", project: { root: logan } });
    } finally {
      process.env.HOME = realHome;
    }
  });

  it("Flyd-surface words keep the other folder Flyd's notes name", async () => {
    const realHome = process.env.HOME;
    process.env.HOME = home;
    try {
      const logan = join(home, "logan");
      mkdirSync(join(logan, ".git"), { recursive: true });
      for (const words of ["the chat box overflows on mobile", "add slash commands to the bot"]) {
        const asked = openObjective({ words, flydNotes: "code at ~/logan", origin: { surface: "chat", sessionId: SESSION }, general: true });
        const result = await intakeObjective(asked, async () => JSON.stringify({ team: "coding", outcome: "Fix it.", done_when: ["fixed"] }), {});
        expect(result).toMatchObject({ team: "coding", project: { root: logan } });
      }
    } finally {
      process.env.HOME = realHome;
    }
  });
});

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { advisoriesPath, confirmVisibleAdvisory, openAdvisories, parseAdvisories, pruneAdvisories, readAdvisories, runAdvisors, sameIdea, updateAdvisoryStatus, type Advisory, adviceHeadline, advisorPrompt } from "../advisors.js";
import { appendJournalTurn, readJournalSince } from "../journal.js";
import { collectNewCaptures, parseLibrarianProposal, readLibrarianState, runLibrarian } from "../librarian.js";
import { applyMemoryOps, entryId, readMemoryEntries } from "../memory-store.js";
import { consultMuse, museCandidates, parseMuseReply } from "../muse.js";
import { readTaste, ruleId, writeTaste } from "../taste.js";
import { runCouncilPass } from "../council.js";

let home: string;
let previousFlydDir: string | undefined;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-council-"));
  previousFlydDir = process.env.FLYD_DIR;
  process.env.FLYD_DIR = home;
  process.env.FLYD_JOURNAL_DIR = join(home, "journal");
  process.env.FLYD_MEMORY_DIR = join(home, "mem");
  process.env.FLYD_COUNCIL_DIR = join(home, "council");
  process.env.FLYD_ADVISORIES_PATH = join(home, "council", "advisories.jsonl");
  process.env.FLYD_LIBRARIAN_STATE = join(home, "council", "librarian-state.json");
  process.env.FLYD_USER_PROFILE = join(home, "USER.md");
  process.env.FLYD_TASTE_FILE = join(home, "TASTE.md");
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  if (previousFlydDir === undefined) delete process.env.FLYD_DIR;
  else process.env.FLYD_DIR = previousFlydDir;
});

const at = (iso: string) => new Date(iso);

describe("journal", () => {
  it("keeps one continuous record across launches and reads from a cursor", () => {
    const first = appendJournalTurn({ user: "hi", assistant: "hello", at: at("2026-09-26T10:00:00Z") });
    appendJournalTurn({ user: "Maya lands Thursday", assistant: "Noted", at: at("2026-09-27T09:00:00Z") });
    expect(readJournalSince(null).map((turn) => turn.user)).toEqual(["hi", "Maya lands Thursday"]);
    expect(readJournalSince(first.at).map((turn) => turn.user)).toEqual(["Maya lands Thursday"]);
  });

  it("includes a native Flyd view turn from the canonical cognition event spine", () => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const curator = new CognitiveCurator(store);
    try {
      curator.recordConversationTurn({
        sessionId: "view:conversation",
        turnNumber: 1,
        user: "The launch is slipping and I need a recommendation.",
        assistant: "Move the review to Tuesday and tell the team today.",
        projectIds: ["project:launch"],
      });
    } finally {
      curator.close();
    }

    expect(readJournalSince(null)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        surface: "conversation-view",
        user: "The launch is slipping and I need a recommendation.",
        assistant: "Move the review to Tuesday and tell the team today.",
      }),
    ]));
  });
});

describe("journal across surfaces", () => {
  it("reads George's terminal and mobile chats too, never Flyd's own scheduled or background turns", () => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const curator = new CognitiveCurator(store);
    try {
      curator.recordConversationTurn({ sessionId: "7dbfa3f0-7e29-4cd7-a060-c7476d5705b0", turnNumber: 1, user: "you sound too much like a bot. why?", assistant: "Fair. I'll talk like a person." });
      curator.recordConversationTurn({ sessionId: "agenda-ade9cf81", turnNumber: 1, user: "Scheduled task George set up earlier (weekdays): Morning brief", assistant: "Here's your morning." });
      curator.recordConversationTurn({ sessionId: "bg-1", turnNumber: 1, user: "Background job you took on for George: Write a haiku", assistant: "Done." });
    } finally {
      curator.close();
    }
    expect(readJournalSince(null).map((turn) => [turn.user, turn.surface])).toEqual([["you sound too much like a bot. why?", "cli"]]);
  });

  it("takes the oldest turns after a cursor, so a backlog longer than one batch is never skipped", () => {
    for (let day = 1; day <= 5; day += 1) appendJournalTurn({ user: `turn ${day}`, assistant: "ok", at: at(`2026-09-0${day}T10:00:00Z`) });
    expect(readJournalSince("2026-09-01T12:00:00Z", undefined, 2).map((turn) => turn.user)).toEqual(["turn 2", "turn 3"]);
    expect(readJournalSince(null, undefined, 2).map((turn) => turn.user)).toEqual(["turn 4", "turn 5"]);
  });
});

describe("librarian", () => {
  it("curates a completed native conversation-view turn from the event spine", async () => {
    const store = new IntelligenceEventStore({ path: join(home, "intelligence.sqlite") });
    const curator = new CognitiveCurator(store);
    try {
      curator.recordConversationTurn({ sessionId: "view:conversation", turnNumber: 1, user: "I moved the launch to Tuesday.", assistant: "I have updated the project plan." });
    } finally {
      curator.close();
    }
    const raw = join(home, "empty-raw");
    mkdirSync(raw);
    const prompts: string[] = [];

    const result = await runLibrarian({
      rawDir: raw,
      complete: async (prompt) => {
        prompts.push(prompt);
        return JSON.stringify({ memory_ops: [], project_ops: [], taste_ops: [], observations: [] });
      },
    });

    expect(result.turns).toBe(1);
    expect(prompts[0]).toContain("I moved the launch to Tuesday.");
  });

  it("curates new journal turns and captures, then advances its cursors", async () => {
    appendJournalTurn({ user: "I moved the CleanX launch to 3 October", assistant: "Got it", at: at("2026-09-27T09:00:00Z") });
    const raw = join(home, "raw");
    mkdirSync(raw);
    writeFileSync(join(raw, "2026-09-27-note.md"), "---\nsource: cli\n---\n\nMaya's birthday is 12 March, she loves orchids.\n");
    writeFileSync(join(raw, "runtime-event-x.md"), "---\n---\n\nworker finished\n");
    const prompts: string[] = [];
    const complete = vi.fn(async (prompt: string) => {
      prompts.push(prompt);
      return JSON.stringify({
        memory_ops: [
          { op: "add", section: "Commitments", text: "CleanX launch moved to 3 October 2026", tier: "perishable", sources: ["j:x"] },
          { op: "add", section: "People", text: "Maya's birthday is 12 March; she loves orchids", sources: ["cap:2026-09-27-note"] },
        ],
        profile_ops: [{ section: "People", fact: "Partner: Maya" }],
        observations: ["Launch date slipped once already"],
      });
    });
    const result = await runLibrarian({ complete, rawDir: raw, now: () => at("2026-09-27T10:00:00Z") });
    expect(result).toMatchObject({ turns: 1, captures: 1, profileAdded: 0, observations: ["Launch date slipped once already"] });
    expect(prompts[0]).toContain("George: I moved the CleanX launch to 3 October");
    expect(prompts[0]).toContain("[cap:2026-09-27-note] Maya's birthday");
    expect(prompts[0]).not.toContain("worker finished");
    // What he wrote about her himself is saved; the unverifiable legacy journal label is not.
    expect(readMemoryEntries().map((entry) => entry.text)).toEqual(["Maya's birthday is 12 March; she loves orchids"]);
    expect(result.memory?.rejected).toEqual(expect.arrayContaining([
      expect.stringContaining("automatic write held"),
    ]));
    expect(existsSync(process.env.FLYD_USER_PROFILE!)).toBe(false);
    // Nothing new → no second model call.
    expect(await runLibrarian({ complete, rawDir: raw, now: () => at("2026-09-27T11:00:00Z") })).toMatchObject({ skipped: "nothing_new" });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(readLibrarianState().runs).toBe(1);
  });

  it("closes a commitment that finished work proves done, even when nothing else is new", async () => {
    const now = at("2026-09-28T10:00:00Z");
    applyMemoryOps([
      { op: "add", section: "Commitments", text: "Flyd still needs to switch the purple text in its terminal to green.", tier: "perishable" },
      { op: "add", section: "Commitments", text: "Send the GNM invoice chase to whoever holds the budget.", tier: "perishable" },
    ], { now });
    const [purple, gnm] = readMemoryEntries();
    const finishedWork = vi.fn(async () => [
      { id: "done:flyd@5e2748b", at: "2026-09-28T02:10:00Z", source: "commit" as const, text: "flyd: feat(flyd): a PA's opening, one green voice, honest delegation" },
    ]);
    const prompts: string[] = [];
    const complete = vi.fn(async (prompt: string) => {
      prompts.push(prompt);
      return JSON.stringify({ memory_ops: [{ op: "archive", id: purple.id, reason: "done: [done:flyd@5e2748b]" }], profile_ops: [], observations: [] });
    });
    const result = await runLibrarian({ complete, finishedWork, rawDir: join(home, "none"), now: () => now });
    // A model-only assertion that a commit proves completion is not authority to erase a standing commitment.
    expect(result.memory).toMatchObject({ archived: 0 });
    expect(prompts[0]).toContain("[done:flyd@5e2748b] 2026-09-28 flyd: feat(flyd): a PA's opening, one green voice");
    expect(prompts[0]).toContain("For every Commitments entry, stale or not");
    expect(readMemoryEntries().map((entry) => entry.id)).toEqual([purple.id, gnm.id]);
    expect(existsSync(join(home, "mem", "memory-archive.md"))).toBe(false);
    // The next pass only looks at work finished after this one.
    await runLibrarian({ complete, finishedWork, rawDir: join(home, "none"), now: () => at("2026-09-28T12:00:00Z") });
    expect(finishedWork.mock.calls[1]).toEqual([now]);
  });

  it("keeps its cursors when the model returns no proposal, so the slice is retried", async () => {
    appendJournalTurn({ user: "remember I switched to the standing desk", assistant: "ok", at: at("2026-09-27T09:00:00Z") });
    await expect(runLibrarian({ complete: async () => "", rawDir: join(home, "none") })).rejects.toThrow("cursors kept for retry");
    expect(readLibrarianState().journalCursor).toBeNull();
  });

  it("ignores malformed proposals and skips tiny captures", () => {
    expect(parseLibrarianProposal("no json")).toEqual({ memoryOps: [], profileOps: [], observations: [], projectOps: [], tasteOps: [] });
    expect(parseLibrarianProposal('{"memory_ops":[{"op":"add","text":"x"},"junk"],"profile_ops":[{"fact":""}]}').memoryOps).toHaveLength(1);
    const raw = join(home, "raw2");
    mkdirSync(raw);
    writeFileSync(join(raw, "a.md"), "---\n---\n\nok\n");
    utimesSync(join(raw, "a.md"), new Date(), new Date());
    expect(collectNewCaptures(0, raw)).toEqual([]);
  });

  it("curates his taste on the same pass: folds a near-duplicate and retires a generic rule", async () => {
    writeTaste({
      rules: [
        { id: ruleId("Reuse the pattern from other pages."), text: "Reuse the pattern from other pages.", scope: "personal", count: 2, projects: [], evidence: [] },
        { id: ruleId("Use the existing page style."), text: "Use the existing page style.", scope: "personal", count: 1, projects: [], evidence: [] },
        { id: ruleId("Never hard-code an API key."), text: "Never hard-code an API key.", scope: "personal", count: 1, projects: [], evidence: [] },
      ],
      vetoed: [], names: {},
    });
    appendJournalTurn({ user: "hi", assistant: "hello", at: at("2026-09-27T09:00:00Z") });
    const complete = vi.fn(async () => {
      return JSON.stringify({ taste_ops: [
        { op: "fold", id: ruleId("Reuse the pattern from other pages."), merge: ruleId("Use the existing page style."), reason: "same point" },
        { op: "retire", id: ruleId("Never hard-code an API key."), reason: "generic truism" },
      ] });
    });
    const result = await runLibrarian({ complete, rawDir: join(home, "none"), now: () => at("2026-09-27T10:00:00Z") });
    expect(result.taste).toMatchObject({ folded: 1, retired: 1 });
    const after = readTaste();
    expect(after.rules.map((rule) => rule.text)).toEqual(["Reuse the pattern from other pages."]);
    expect(after.retired?.map((rule) => rule.text)).toEqual(["Never hard-code an API key."]);
  });
});

describe("advisors", () => {
  it("keeps only evidenced advisories, bounds expiry, and never repeats one", async () => {
    const now = at("2026-09-27T10:00:00Z");
    const reply = JSON.stringify({ advisories: [
      { text: "The CleanX launch has slipped twice; the store review takes up to 7 days.", why_now: "3 Oct is 6 days away", evidence: ["j:a1"], confidence: "high", urgency: "high", topics: ["cleanx", "launch"], expires: "2026-10-03" },
      { text: "Unevidenced worry", evidence: [] },
    ] });
    const parsed = parseAdvisories("critic", reply, now);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ advisor: "critic", urgency: "high", topics: ["cleanx", "launch"], expires: "2026-10-03", status: "open" });
    expect(parseAdvisories("critic", JSON.stringify({ advisories: [{ text: "x", evidence: ["j:1"], expires: "2027-12-01" }] }), now)[0].expires).toBe("2026-10-27");

    // One call carries both advisors, each answering in its own list.
    const joint = JSON.stringify({ critic: JSON.parse(reply).advisories, strategist: [] });
    const complete = vi.fn(async (prompt: string) => prompt.includes("Critic") && prompt.includes("Strategist") ? joint : "{}");
    const first = await runAdvisors({ profile: null, memory: null, recentTurns: [], observations: [] }, { complete, now: () => now });
    expect(first).toHaveLength(1);
    expect(first[0]!.advisor).toBe("critic");
    expect(complete).toHaveBeenCalledTimes(1);
    expect(await runAdvisors({ profile: null, memory: null, recentTurns: [], observations: [] }, { complete, now: () => now })).toEqual([]);
    expect(complete.mock.calls[1][0]).toContain("Already open (do not repeat)");
    updateAdvisoryStatus(first[0].id, "dismissed", now);
    expect(openAdvisories(now)).toEqual([]);
    expect(readAdvisories(advisoriesPath())[0].status).toBe("dismissed");
  });
});

describe("advisory pruning", () => {
  const make = (id: string, advisor: "critic" | "strategist", topics: string[], urgency: Advisory["urgency"] = "normal"): Advisory => ({
    id, advisor, text: id, whyNow: "", evidence: ["j:1"], confidence: "medium", urgency, topics,
    createdAt: "2026-09-27T00:00:00Z", expires: "2026-10-27", status: "open",
  });

  it("keeps one advisory per idea and caps each advisor's open list", () => {
    expect(sameIdea(make("a", "strategist", ["posttraction", "little organic baby", "tiktok"]), make("b", "strategist", ["little organic baby", "tiktok", "koko"]))).toBe(true);
    expect(sameIdea(make("a", "critic", ["cleanx", "launch"]), make("b", "critic", ["koko", "investor"]))).toBe(false);
    const pool = [
      make("dup-low", "strategist", ["little organic baby", "tiktok"], "low"),
      make("dup-high", "strategist", ["little organic baby", "tiktok"], "high"),
      ...["one", "two", "three", "four", "five"].map((word) => make(`c-${word}`, "critic", [word])),
    ];
    const { kept, retired } = pruneAdvisories(pool);
    const open = kept.filter((advisory) => advisory.status === "open").map((advisory) => advisory.id);
    expect(open).toContain("dup-high");
    expect(open).not.toContain("dup-low");
    expect(open.filter((id) => id.startsWith("c-"))).toHaveLength(4);
    expect(retired).toBe(2);
  });
});

describe("muse", () => {
  it("finds candidates locally and stays silent without them", async () => {
    const now = at("2026-09-27T10:00:00Z");
    applyMemoryOps([{ op: "add", section: "People", text: "Maya lands Thursday on the Qatar flight from Lisbon" }], { now });
    expect(museCandidates("what should I cook tonight?", "", { advisories: [], memory: readMemoryEntries(), notes: [] })).toEqual([]);
    const candidates = museCandidates("I need to plan Thursday, maybe the Lisbon trip too", "", { advisories: [], memory: readMemoryEntries(), notes: [] });
    expect(candidates[0]).toMatchObject({ kind: "memory", id: entryId("Maya lands Thursday on the Qatar flight from Lisbon") });

    const complete = vi.fn(async () => "NONE");
    expect(await consultMuse("what should I cook tonight?", "Pasta.", { complete, now: () => now })).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it("speaks once, marks the advisory shown, respects the daily cap, and never repeats", async () => {
    const now = at("2026-09-27T10:00:00Z");
    const [advisory] = parseAdvisories("critic", JSON.stringify({ advisories: [
      { text: "CleanX launch is at risk: store review can take 7 days", why_now: "launch is 3 Oct", evidence: ["j:1"], urgency: "normal", topics: ["cleanx", "launch"], expires: "2026-10-03" },
    ] }), now);
    mkdirSync(join(home, "council"), { recursive: true });
    writeFileSync(advisoriesPath(), `${JSON.stringify(advisory)}\n`);
    const said = new Set<string>();
    const complete = vi.fn(async () => `Heads up: the store review can take a week, so submitting CleanX today keeps 3 Oct safe. [advisory:${advisory.id}]`);
    const note = await consultMuse("what's next for the cleanx launch?", "Finish the copy.", { complete, now: () => now, alreadySaid: said });
    expect(note).toMatchObject({ note: "Heads up: the store review can take a week, so submitting CleanX today keeps 3 Oct safe.", advisory: { id: advisory.id } });
    expect(readAdvisories()[0].status).toBe("shown");
    expect(await consultMuse("cleanx launch again", "ok", { complete, now: () => now, alreadySaid: said })).toBeNull();
  });

  it("does not raise a point George already saw this week, even reworded", async () => {
    const now = at("2026-09-27T10:00:00Z");
    const base = { whyNow: "", evidence: ["j:1"], confidence: "high", urgency: "normal", createdAt: now.toISOString(), expires: "2026-10-20" };
    mkdirSync(join(home, "council"), { recursive: true });
    writeFileSync(advisoriesPath(), [
      { ...base, id: "seen", advisor: "strategist", text: "Share the first-wave gate with Little Organic Baby", topics: ["tiktok", "little organic baby"], status: "shown", shownAt: "2026-09-26T10:00:00Z" },
      { ...base, id: "reworded", advisor: "strategist", text: "Little Organic Baby TikTok clips could use the PostTraction gate", topics: ["little organic baby", "tiktok", "posttraction"], status: "open" },
    ].map((row) => JSON.stringify(row)).join("\n") + "\n");
    const complete = vi.fn(async () => "should not be called");
    expect(await consultMuse("plan the little organic baby tiktok videos", "Here's a plan.", { complete, now: () => now })).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it("parses replies defensively", () => {
    expect(parseMuseReply("NONE")).toBeNull();
    expect(parseMuseReply("none — nothing to add")).toBeNull();
    expect(parseMuseReply("Remember Maya lands Thursday. [memory:ab12cd]")).toEqual({ note: "Remember Maya lands Thursday.", ref: "memory:ab12cd" });
  });
});

describe("council pass", () => {
  // A recent pass and no new captures: nothing but taste could make a pass due.
  const quiet = () => {
    mkdirSync(join(home, "council"), { recursive: true });
    writeFileSync(process.env.FLYD_LIBRARIAN_STATE!, JSON.stringify({ journalCursor: null, captureCursorMs: Number.MAX_SAFE_INTEGER, lastRunAt: "2026-09-27T09:59:00Z", runs: 1 }));
  };

  it("curates existing taste during a quiet pass without running advisors", async () => {
    quiet();
    const id = ruleId("Never hard-code an API key.");
    writeTaste({ rules: [{ id, text: "Never hard-code an API key.", scope: "personal", count: 1, projects: [], evidence: [] }], vetoed: [], names: {} });
    const complete = vi.fn(async () => JSON.stringify({ taste_ops: [{ op: "retire", id, reason: "generic" }] }));
    const result = await runCouncilPass({ complete, now: () => at("2026-09-27T10:00:00Z") });
    expect(result.advisories).toEqual([]);
    expect(result.librarian?.taste).toMatchObject({ retired: 1 });
    expect(readTaste().retired?.map((rule) => rule.id)).toEqual([id]);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("runs the advisors when a taste pass picked up new turns, so those turns aren't lost to them", async () => {
    quiet();
    const id = ruleId("Never hard-code an API key.");
    writeTaste({ rules: [{ id, text: "Never hard-code an API key.", scope: "personal", count: 1, projects: [], evidence: [] }], vetoed: [], names: {} });
    appendJournalTurn({ user: "cleanx store review still not submitted", assistant: "ok", at: at("2026-09-27T09:59:30Z") });
    const complete = vi.fn(async (prompt: string) => prompt.startsWith("You are Flyd's Librarian") ? JSON.stringify({ memory_ops: [] }) : '{"advisories": []}');
    const result = await runCouncilPass({ complete, now: () => at("2026-09-27T10:00:00Z") });
    expect(result.librarian?.turns).toBe(1);
    expect(complete.mock.calls.some(([prompt]) => prompt.includes("George's Critic"))).toBe(true);
  });

  it("curates next pass the rules learned while the model was reading", async () => {
    quiet();
    writeTaste({ rules: [{ id: ruleId("Equal gaps between the cards."), text: "Equal gaps between the cards.", scope: "personal", count: 2, projects: [], evidence: [] }], vetoed: [], names: {} });
    const prompts: string[] = [];
    const complete = vi.fn(async (prompt: string) => {
      prompts.push(prompt);
      if (prompts.length === 1) {
        const learnedMeanwhile = readTaste();
        learnedMeanwhile.rules.push({ id: ruleId("Big white type."), text: "Big white type.", scope: "personal", count: 2, projects: [], evidence: [] });
        writeTaste(learnedMeanwhile);
      }
      return JSON.stringify({ taste_ops: [] });
    });
    await runCouncilPass({ complete, now: () => at("2026-09-27T10:00:00Z") });
    expect(prompts[0]).not.toContain("Big white type.");
    await runCouncilPass({ complete, now: () => at("2026-09-27T10:05:00Z") });
    expect(complete).toHaveBeenCalledTimes(2);
    expect(prompts[1]).toContain("Big white type.");
    expect(await runCouncilPass({ complete, now: () => at("2026-09-27T10:10:00Z") })).toMatchObject({ skipped: "not_due" });
  });

  it("does not call the model on a quiet pass when his taste is unchanged since it was last curated", async () => {
    quiet();
    const keep = ruleId("Equal gaps between the cards.");
    writeTaste({ rules: [{ id: keep, text: "Equal gaps between the cards.", scope: "personal", count: 2, projects: [], evidence: [] }], vetoed: [], names: {} });
    const complete = vi.fn(async () => JSON.stringify({ taste_ops: [] }));
    await runCouncilPass({ complete, now: () => at("2026-09-27T10:00:00Z") });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(await runCouncilPass({ complete, now: () => at("2026-09-27T10:05:00Z") })).toMatchObject({ skipped: "not_due" });
    expect(complete).toHaveBeenCalledTimes(1);
    // A change to TASTE.md (a learning pass, an edit) makes it due again.
    const profile = readTaste();
    profile.rules[0]!.count = 3;
    writeTaste(profile);
    await runCouncilPass({ complete, now: () => at("2026-09-27T10:10:00Z") });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("runs the Librarian then both advisors, and notifies urgent advisories within the daily cap", async () => {
    appendJournalTurn({ user: "cleanx launch is 3 October, store review not submitted yet", assistant: "ok", at: at("2026-09-27T09:00:00Z") });
    const notify = vi.fn(async () => "shown" as const);
    const complete = vi.fn(async (prompt: string) => {
      if (prompt.startsWith("You are Flyd's Librarian")) {
        return JSON.stringify({ memory_ops: [{ op: "add", section: "Commitments", text: "CleanX launch on 3 October 2026", tier: "perishable" }], observations: ["Store review not submitted"] });
      }
      if (prompt.includes("George's Critic")) {
        return JSON.stringify({ critic: [{ text: "Submit CleanX for store review today or 3 Oct slips", why_now: "review takes up to 7 days", evidence: ["j:x"], urgency: "high", topics: ["cleanx"], expires: "2026-10-03" }], strategist: [] });
      }
      return "{}";
    });
    const result = await runCouncilPass({ complete, notify, force: true, now: () => at("2026-09-27T10:00:00Z") });
    expect(result.librarian?.turns).toBe(1);
    expect(result.advisories.map((advisory) => advisory.advisor)).toEqual(["critic"]);
    expect(notify).toHaveBeenCalledWith("Flyd", "Submit CleanX for store review today or 3 Oct slips");
    expect(result.notified).toHaveLength(1);
    expect(readAdvisories().find((item) => item.id === result.notified[0]?.id)?.status).toBe("shown");
    expect(await runCouncilPass({ complete, notify, now: () => at("2026-09-27T10:05:00Z") })).toMatchObject({ skipped: "not_due" });
  });
});

describe("advisory presentation receipts", () => {
  it("preserves a selected-but-omitted note, consuming only a verified visible excerpt", () => {
    const now = new Date("2026-11-22T09:00:00Z");
    const advisory: Advisory = {
      id: "note-1", advisor: "critic", text: "Submit the CleanX app for store review before Friday",
      whyNow: "deadline", evidence: ["j:1"], confidence: "high", urgency: "normal",
      topics: ["cleanx"], createdAt: now.toISOString(), expires: "2026-11-25", status: "open",
    };
    mkdirSync(join(home, "council"), { recursive: true });
    writeFileSync(advisoriesPath(), JSON.stringify(advisory) + "\n");
    expect(confirmVisibleAdvisory("note-1", "Your launch is coming soon.")).toBeNull();
    expect(readAdvisories()[0]?.status).toBe("open");
    expect(confirmVisibleAdvisory("note-1", "Submit the CleanX app for store review before Friday.", now)?.status).toBe("shown");
    expect(readAdvisories()[0]?.shownAt).toBe(now.toISOString());
    expect(confirmVisibleAdvisory("note-1", advisory.text)).toBeNull(); // no duplicate receipt
  });
});

describe("council notification receipts", () => {
  const complete = async (prompt: string) => {
    if (prompt.startsWith("You are Flyd's Librarian")) {
      return JSON.stringify({ memory_ops: [], observations: ["CleanX review remains outstanding"] });
    }
    if (prompt.includes("George's Critic")) {
      return JSON.stringify({ critic: [{
        text: "Submit CleanX for review before Friday", why_now: "launch",
        evidence: ["j:1"], urgency: "high", topics: ["cleanx"], expires: "2026-10-03",
      }], strategist: [] });
    }
    return "{}";
  };

  it.each(["undelivered", "kept", "repeat"] as const)(
    "keeps %s attempts separate from shown and does not replay them on restart", async (outcome) => {
      appendJournalTurn({ user: "CleanX launch is Friday and review is urgent", assistant: "noted", at: at("2026-09-27T09:00:00Z") });
      const notify = vi.fn(async () => outcome);
      const first = await runCouncilPass({ complete, notify, force: true, now: () => at("2026-09-27T10:00:00Z") });
      expect(first.notified).toEqual([]);
      const state = JSON.parse(readFileSync(join(home, "council", "notify-state.json"), "utf8"));
      expect(state.count).toBe(1);
      expect(Object.values(state.attempts)).toContain(outcome);
      expect(first.advisories[0]?.status).toBe("open");
      await runCouncilPass({ complete, notify, force: true, now: () => at("2026-09-27T10:05:00Z") });
      expect(notify).toHaveBeenCalledTimes(1);
    },
  );

  it("persists a thrown Mac notification as undelivered rather than seen", async () => {
    appendJournalTurn({ user: "CleanX needs urgent store review", assistant: "noted", at: at("2026-09-27T09:00:00Z") });
    const notify = vi.fn(async (): Promise<"shown"> => { throw new Error("Mac not listening"); });
    const result = await runCouncilPass({ complete, notify, force: true, now: () => at("2026-09-27T10:00:00Z") });
    expect(result.notified).toEqual([]);
    const state = JSON.parse(readFileSync(join(home, "council", "notify-state.json"), "utf8"));
    expect(Object.values(state.attempts)).toContain("undelivered");
  });
});

describe("advice headline", () => {
  it("keeps the advisor's sentence, else takes the first, never past 30 words", () => {
    expect(adviceHeadline("Send the GNM vendor email today.", "Long reasoning.")).toBe("Send the GNM vendor email today.");
    expect(adviceHeadline("", "Send it today. Everything else waits on it.")).toBe("Send it today.");
    const long = Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ");
    const clipped = adviceHeadline(long, "");
    expect(clipped.split(" ")).toHaveLength(30);
    expect(clipped.endsWith("…")).toBe(true);
  });
});

describe("advice judged six ways", () => {
  it("weighs facts, upside, risk, another way, his gut and order, and sees his taste", () => {
    const prompt = advisorPrompt({ profile: null, memory: null, recentTurns: [], observations: [], open: [], today: "2026-10-26", taste: "- Fades only, never movement." });
    for (const angle of ["the facts", "the upside", "the risk", "another way", "his gut", "the order"]) expect(prompt).toContain(angle);
    expect(prompt).toContain("never a list of those six");
    expect(prompt).toContain("Fades only, never movement.");
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const archive = vi.hoisted(() => vi.fn(async (): Promise<{ matches: unknown[] }> => ({ matches: [] })));
vi.mock("../../lib/brain-retrieval.js", () => ({ retrieveLiveBrainEvidence: archive }));

import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { ingestKnowledgeCorrection } from "../../cognition/curator/knowledge-repair.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { entryId } from "../../council/memory-store.js";
import { runPersonalTool } from "../personal-tools.js";

// Every person, place and project here is invented. Real questions are only ever run locally.

const archived = (path: string, excerpt: string) => ({ matches: [{
  id: path, confidence: 0.8, epistemicStatus: "source_evidence", confidenceProfile: { freshness: 0.5 },
  content: { path, excerpt, lastUpdated: "2026-10-01" },
}] });

type Turn = [user: string, assistant: string];

function useHome(root: string): void {
  vi.stubEnv("FLYD_DIR", root);
  vi.stubEnv("FLYD_MEMORY_DIR", root);
  vi.stubEnv("FLYD_USER_PROFILE", join(root, "USER.md"));
  vi.stubEnv("FLYD_PROJECTS_PATH", join(root, "projects.json"));
}

function chat(sessionId: string, turns: Turn[]): number[] {
  const store = new IntelligenceEventStore();
  try {
    const curator = new CognitiveCurator(store);
    return turns.map(([user, assistant], index) => curator.recordConversationTurn({ sessionId, user, assistant, turnNumber: index + 1 }));
  } finally { store.close(); }
}

const recall = (query: string) => runPersonalTool("recall", { query });
const hits = (output: string) => output.split("\n").filter((line) => line.startsWith("- "));

const PROFILE = `# George

## About me
- Lives in Tromsholm, in the old harbour quarter
- Born in Pellworth, moved away at nineteen
- Allergic to walnuts

## How to be with me
- What I want is the short answer first; don't come back to confirm or choose, just do it
- Tell me the truth even when I do not like what you have to say
- Where there is a choice, pick the one you would stand behind

## Work
- Runs a two-person studio called Copperline
- Accountant is Ingrid Solvang at Fjordbook

## People
- Bartek: oldest friend, builds wooden boats
- Odalys: sister, teaches chemistry in Pellworth

## Preferences
- Prefers window seats on flights
- Takes coffee black, never after three
`;

const MEMORY = `# Flyd memory

## Who he is
- George has a wife <!--a:2026-12-01-->
- George likes to be told what is done and what is not, with the name of the thing that changed <!--a:2026-12-01-->
- George hates it when you ask him what he wants twice <!--a:2026-12-01-->
- George works best before nine in the morning <!--a:2026-12-01-->

## People
- Rasmus Thorne is the landlord of the studio; he answers texts, not mail <!--a:2026-12-01-->
- Priya runs production at Glasswing and signs off invoices <!--a:2026-12-01-->

## Commitments
- George promised Odalys the cabin photos by new year <!--a:2026-12-10-->

## Decisions
- Copperline will not take on gambling clients <!--a:2026-12-02-->
- The Lanternfish site stays on static hosting until it earns money <!--a:2026-12-02-->

## Facts
- The studio wifi password is kept in the blue notebook <!--a:2026-12-01-->
- The van is a green 2009 Corvane that needs a new clutch <!--a:2026-12-01-->
- What is shipped: the live reply status fix and the name check <!--a:2026-12-01-->
- The dentist is Dr Halloran on Mill Lane <!--a:2026-12-01-->
`;

const project = (name: string, rest: Record<string, unknown>) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, what: "", kind: "product", status: "active", now: "", people: [], repos: [], updated: "2026-12-10", ...rest,
});

const PROJECTS = { projects: [
  project("Lanternfish", { what: "A night-dive log app for amateur divers", now: "Beta with twelve divers", next: "Fix the depth chart", due: "2027-02-14" }),
  project("Moss Clock", { what: "A wall clock that grows moss for the hours", kind: "creative", status: "paused", now: "Waiting for the glass dome from the supplier" }),
  project("Glasswing", { what: "Autumn campaign site for a kite maker", kind: "client", status: "waiting", now: "Delivered; final payment outstanding", people: ["Priya"], facts: ["Glasswing owes 4,200 on invoice GW-118", "Glasswing contact is Priya, priya@example.test"] }),
  project("Hopscotch", { what: "Browser game about jumping rooftops", now: "The jump feels floaty; level three is half built" }),
  project("what-you-said-about-the-name", {}),
  project("where-the-live-one-is", {}),
] };

const NOTES: Record<string, string> = {
  "2026-11-20": "- Talked about what to do with the name of the archive (cap:2026-11-20-01)\n- Rasmus raised the studio rent to 900 a month from January (cap:2026-11-20-02)\n",
  "2026-11-28": "- George exhibited the Tidal Organ at the Brackwater Biennale in 2019 (doc:cv)\n- The Corvane failed its inspection because of the brakes (cap:2026-11-28-01)\n",
};

function writeWorld(root: string): void {
  mkdirSync(join(root, "memory"), { recursive: true });
  writeFileSync(join(root, "USER.md"), PROFILE);
  writeFileSync(join(root, "MEMORY.md"), MEMORY);
  writeFileSync(join(root, "projects.json"), JSON.stringify(PROJECTS));
  for (const [day, text] of Object.entries(NOTES)) writeFileSync(join(root, "memory", `${day}.md`), text);

  chat("view:family", [
    ["where does my wife come from, do you know?", "I know you have a wife, not where she's from. Is she from Tromsholm too?"],
    ["nope. Velmoran", "Got it, your wife is Velmoran."],
    ["whats her name?", "I don't have her name. What is it?"],
    ["Tamsin", "Tamsin. Got it."],
    ["anyway, back to work", "Right."],
  ]);
  chat("view:days", [
    ["ok what do you think we should do with the live page", "I'd leave it as it is."],
    ["my knee surgery is on the 9th of March, so no travel that week", "Noted, nothing booked that week."],
    ["the cat is called Biscuit by the way, not Crumpet", "Biscuit it is."],
    ["i want to learn the cello next year", "Good one to start in January."],
    ["we decided the Hopscotch hero should be a fox, not a rabbit", "A fox then."],
    ["what is the name of the thing you said yesterday", "The depth chart."],
    ["Bartek is getting married in June in Ostrava", "Lovely. I'll keep June in mind."],
    ["booked the cabin at Lake Vennor for the new year", "Sounds quiet."],
  ]);
  chat("view:dinner", [
    ["i need three ideas for the Copperline newsletter", "Process, people, failures. Which one first?"],
    ["failures", "Failures first: the drowned prototype is the best story."],
    ["and who should write it?", "You should; it needs your voice."],
  ]);
  // Work Flyd briefed for itself, recorded in his name: never evidence of what he said.
  chat("agenda-morning", [[
    "Morning brief: what is the name of the wife, where does he live, what is due, who is his landlord, which cat, what he should focus on today. Tell George what you know about his family, money, projects and people.",
    "Nothing new this morning.",
  ]]);
  chat("job-9f1", [["Background job you took on for George: find out what Lanternfish is and when it is due", "Done."]]);

  // Scraps of chat filed as topics: noise, not facts.
  const store = new IntelligenceEventStore();
  const curator = new CognitiveCurator(store);
  for (const [index, value] of ["what is the name", "Do it now.", "where do I live?", "well", "who is it for?"].entries()) {
    curator.addClaim({ entityId: `topic:scrap-${index}`, attribute: "fact", value, authority: "observed", evidenceRefs: [] });
  }
  store.close();
}

describe("recall answers plain questions from everything George told Flyd", () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "flyd-recall-ranked-"));
    useHome(root);
    writeWorld(root);
  });
  beforeEach(() => useHome(root));
  afterEach(() => vi.unstubAllEnvs());
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const QUESTIONS: Array<[question: string, fact: string]> = [
    ["what's my wife's name?", "Tamsin"],
    ["where is my wife from?", "Velmoran"],
    ["where do I live?", "Tromsholm"],
    ["where was I born?", "Pellworth"],
    ["what am I allergic to?", "walnuts"],
    ["who is my accountant?", "Ingrid Solvang"],
    ["who is Bartek?", "wooden boats"],
    ["what does my sister do?", "chemistry"],
    ["when is Bartek getting married?", "June"],
    ["which seat do I like on a flight?", "window seats"],
    ["how do I take my coffee?", "black"],
    ["who is my landlord?", "Rasmus Thorne"],
    ["how much is the studio rent?", "900"],
    ["what is Lanternfish?", "night-dive log"],
    ["when is Lanternfish due?", "2027-02-14"],
    ["how is the Hopscotch game going?", "floaty"],
    ["what did we decide for the Hopscotch hero?", "fox"],
    ["what is the moss clock waiting for?", "glass dome"],
    ["what does Glasswing owe me?", "4,200"],
    ["who do I talk to at Glasswing?", "Priya"],
    ["what did I promise Odalys?", "cabin photos"],
    ["do we take gambling clients?", "will not take on gambling"],
    ["where is the wifi password?", "blue notebook"],
    ["what's wrong with the van?", "clutch"],
    ["who is my dentist?", "Halloran"],
    ["when is my knee surgery?", "9th of March"],
    ["what is the cat called?", "Biscuit"],
    ["what instrument do I want to learn?", "cello"],
    ["where did I show the Tidal Organ?", "Brackwater"],
    ["which newsletter idea did I pick?", "\"failures\""],
  ];

  it("has thirty questions", () => expect(QUESTIONS).toHaveLength(30));

  it.each(QUESTIONS)("%s", async (question, fact) => {
    expect(hits(await recall(question)).slice(0, 3).join("\n")).toContain(fact);
  });

  it("never offers topic scraps, its own job prompts or nameless projects as what he said", async () => {
    for (const question of ["what's my wife's name?", "where do I live?", "when is Lanternfish due?"]) {
      const output = await recall(question);
      expect(output).not.toContain("topic:");
      expect(output).not.toContain("Morning brief");
      expect(output).not.toContain("Background job");
      expect(output).not.toContain("where-the-live-one-is");
    }
  });

  it("matches whole words only, and says so when nothing matches", async () => {
    // "lock" is inside "clock", which is not a match.
    expect(await recall("lock")).toBe('Nothing in Flyd memory matches "lock".');
    expect(await recall("what is the who of it?")).toBe('Nothing in Flyd memory matches "what is the who of it?".');
  });

  it("shows the turns around a short answer and the reference that opens the rest", async () => {
    const hit = hits(await recall("what's my wife's name?")).find((line) => line.includes("Tamsin")) ?? "";
    expect(hit).toContain("whats her name?");
    expect(hit).toMatch(/event:\d+/);
  });

  it("keeps the answer short", async () => {
    const output = await recall("what is going on with the studio, the projects, the people and the money?");
    expect(hits(output).length).toBeLessThanOrEqual(12);
    expect(output.length).toBeLessThan(8_000);
  });
});

describe("recall reads the effective view", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "flyd-recall-effective-"));
    mkdirSync(join(root, "memory"), { recursive: true });
    useHome(root);
    vi.stubEnv("FLYD_KNOWLEDGE_REPAIR", "active");
    archive.mockReset();
    archive.mockResolvedValue({ matches: [] });
  });
  afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

  it("gives only the corrected value, whichever store still holds the old one", async () => {
    const old = "Marlow deadline is 2030-06-10";
    writeFileSync(join(root, "USER.md"), `# George\n\n## Work\n- ${old}\n`);
    writeFileSync(join(root, "MEMORY.md"), `## Projects\n- ${old} <!--a:2026-12-01-->\n`);
    writeFileSync(join(root, "memory", "2026-12-01.md"), `- ${old} (cap:1)\n`);
    writeFileSync(join(root, "projects.json"), JSON.stringify({ projects: [project("Marlow", { what: "A lamp", due: "2030-06-10", facts: [old] })] }));
    archive.mockResolvedValue(archived("raw/old.md", old));
    chat("view:marlow", [[old, "Noted."], [`Quick one. ${old}. Also buy bulbs.`, "Will do."]]);
    const store = new IntelligenceEventStore();
    ingestKnowledgeCorrection(old, "first", store);
    ingestKnowledgeCorrection("Correction: Marlow deadline is 2030-07-20", "second", store);
    store.close();

    const output = await recall("when is the Marlow deadline?");
    expect(output).toContain("2030-07-20");
    expect(output).not.toContain("2030-06-10");
  });

  it("drops erased chat and everything that rested only on it", async () => {
    const [turn] = chat("view:secret", [["my locker code is heron seven", "Got it."]]);
    const text = "George's locker code is heron seven";
    writeFileSync(join(root, "MEMORY.md"), `## Facts\n- ${text} <!--a:2026-12-01-->\n`);
    writeFileSync(join(root, "memory-sources.json"), JSON.stringify({ [entryId(text)]: [`event:${turn}`] }));
    writeFileSync(join(root, "memory", "2026-12-01.md"), `- ${text} (event:${turn})\n- The locker is on the second floor (cap:2026-12-01-01)\n`);
    expect(await recall("locker code")).toContain("heron seven");

    const store = new IntelligenceEventStore();
    store.eraseSource("chat.cognition");
    store.close();
    const after = await recall("locker code");
    expect(after).not.toContain("heron");
    expect(after).toContain("second floor");
  });

  it("drops a project fact whose only source was erased chat", async () => {
    chat("view:marlow", [["the Marlow lampshade is walnut", "Noted."]]);
    const store = new IntelligenceEventStore();
    const [event] = store.recentConversations(1);
    writeFileSync(join(root, "projects.json"), JSON.stringify({ projects: [project("Marlow", { what: "A lamp", facts: [
      `The lampshade is walnut [j:${event!.id}]`, "The lampshade ships flat [done:marlow@1a2b3c4]",
    ] })] }));
    expect(await recall("Marlow lampshade")).toContain("walnut");
    store.eraseSource("chat.cognition");
    store.close();
    const after = await recall("Marlow lampshade");
    expect(after).not.toContain("walnut");
    expect(after).toContain("ships flat");
  });

  it("puts what he said last above what he said first", async () => {
    chat("view:one", [["the spare key is under the fern", "Ok."]]);
    chat("view:two", [["the spare key is under the anvil", "Ok."]]);
    expect(hits(await recall("where is the spare key?"))[0]).toContain("anvil");
  });

  it("does not answer a question with the same question", async () => {
    chat("view:fact", [["the plumber is Osric Vane", "Saved."]]);
    chat("view:a", [["who is the plumber?", "Not sure."]]);
    chat("view:b", [["who's the plumber again?", "Not sure."]]);
    chat("view:c", [["plumber?", "Not sure."]]);
    chat("view:d", [["who is our plumber", "Not sure."]]);
    expect(hits(await recall("who is the plumber?"))[0]).toContain("Osric Vane");
  });

  it("never joins turns from different conversations", async () => {
    chat("view:left", [["the boiler code is 4471", "Ok."]]);
    chat("view:right", [["please keep the surprise party quiet", "Of course."]]);
    expect(await recall("boiler code")).not.toContain("surprise party");
  });

  it("ranks saved notes from the archive with the rest, and still answers when the archive fails", async () => {
    writeFileSync(join(root, "MEMORY.md"), "## Facts\n- The greenhouse has a broken pane <!--a:2026-12-01-->\n");
    archive.mockResolvedValue(archived("raw/2026-10-01.md", "Greenhouse heater serial is KX-90"));
    expect(hits(await recall("greenhouse heater serial"))[0] ?? "").toContain("KX-90");
    archive.mockRejectedValue(new Error("index locked"));
    expect(await recall("greenhouse pane")).toContain("broken pane");
  });
});

describe("recall reaches chat older than the newest thousand turns", () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "flyd-recall-older-"));
    useHome(root);
    const store = new IntelligenceEventStore();
    try {
      const curator = new CognitiveCurator(store);
      curator.recordConversationTurn({ sessionId: "old", user: "My family comes from Velmoran, a village of fishermen.", assistant: "Noted.", turnNumber: 1 });
      for (let i = 0; i < 1_010; i++) curator.recordConversationTurn({ sessionId: `later-${i}`, user: `Remind me to water plant number ${i}`, assistant: "Ok.", turnNumber: 1 });
    } finally { store.close(); }
  });
  beforeEach(() => useHome(root));
  afterEach(() => vi.unstubAllEnvs());
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("finds an old turn by a word ending in y, as written", async () => {
    expect(hits(await recall("where does my family come from?")).join("\n")).toContain("Velmoran");
  });
});

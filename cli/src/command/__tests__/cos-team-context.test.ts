import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { ruleId, writeTaste } from "../../council/taste.js";
import { openObjective, readObjective } from "../cos/objectives.js";
import { cosTick } from "../cos/tick.js";
import { knownStillValid, teamContext } from "../cos/team-context.js";
import type { Project } from "../../council/projects.js";

// George asked why the teams are not "passing on context, memory etc." (FLYD-37): the Chief of Staff's brief to a team
// must carry the chat turns behind the request and the MEMORY.md and TASTE.md lines it touches, each with its source,
// under the same consent and erasure rules as the request itself.

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SESSION = "view:window:4501";
const EMPTY_VIEW = "An empty view says why it is empty and what fills it";
const SERIF = "Use serif headings on printed invitations";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "flyd-cos-context-"));
  roots.push(root);
  vi.stubEnv("FLYD_DIR", root);
  vi.stubEnv("FLYD_COMMAND_DIR", join(root, "command"));
  vi.stubEnv("FLYD_PROJECTS_PATH", join(root, "projects.json"));
  vi.stubEnv("FLYD_MEMORY_DIR", join(root, "memory-home"));
  vi.stubEnv("FLYD_TASTE_FILE", join(root, "TASTE.md"));
  const codeRoot = join(root, "flyd");
  mkdirSync(codeRoot);
  mkdirSync(join(root, "memory-home"));
  const projects: Project[] = [
    { id: "flyd", name: "Flyd", what: "Assistant", kind: "product", status: "active", now: "mobile", people: [], repos: [codeRoot], updated: "2026-12-07" },
  ];
  writeFileSync(join(root, "projects.json"), JSON.stringify({ projects }), "utf8");
  writeFileSync(join(root, "memory-home", "MEMORY.md"), [
    "# Memory", "",
    "## Decisions",
    "- The mobile People view reads WhatsApp chats from the Mac's linked device, never the phone <!--a:2026-12-06-->",
    "- Pays the plumber on the first of each month <!--a:2026-12-01-->",
    "",
  ].join("\n"), "utf8");
  writeTaste({
    rules: [
      { id: ruleId(EMPTY_VIEW), text: EMPTY_VIEW, scope: "flyd", count: 3, projects: ["flyd"], evidence: [] },
      { id: ruleId(SERIF), text: SERIF, scope: "personal", count: 2, projects: [], evidence: [] },
    ],
    vetoed: [], names: { flyd: "Flyd" },
  });
  const store = new IntelligenceEventStore();
  const turn = (n: number, user: string, assistant: string, sessionId = SESSION) => store.append({
    pathKind: "interface", kind: "observation", sourceId: "chat.cognition",
    consent: { grantedAt: new Date().toISOString(), scopes: ["cognition"] }, retentionClass: "local_default",
    payloadClassification: "personal", provenance: "test", idempotencyKey: `turn:${sessionId}:${n}`, evidenceRefs: [],
    policyVersion: "test", payload: { conversation: { sessionId, turnNumber: n, user, assistant } },
  });
  turn(1, "the People tab on my phone is blank", "Do you mean the Flyd mobile app's People view?");
  turn(2, "yes - flyd app", "Got it, the Flyd mobile People view.");
  turn(9, "book the dentist for Tuesday", "Booked.", "view:window:other");
  return { root, codeRoot, store };
}

const model = (root: string, prompts: string[]) => async (prompt: string) => {
  prompts.push(prompt);
  return JSON.stringify({
    team: "coding", outcome: "Fix the mobile People view so it shows his WhatsApp people", done_when: ["People view lists people on mobile"],
    project: { name: "Flyd", root }, decisions: { comes_back: [], settled_by_policy: [] },
  });
};

describe("what the team should know", () => {
  it("sends the chat turns behind the request and the memory and taste lines it touches, each with its source, in the first brief", async () => {
    const { codeRoot, store } = fixture();
    try {
      const objective = openObjective({ words: "fix it", flydNotes: "", origin: { surface: "chat", sessionId: SESSION },
        project: { name: "Flyd", root: codeRoot } });
      const prompts: string[] = [];
      const sent: string[] = [];
      await cosTick({ store, complete: model(codeRoot, prompts), dispatch: async (_objective, brief) => {
        sent.push(brief.outcome);
        return { ref: "mock-coding-run" };
      }, now: () => new Date() });

      expect(sent).toHaveLength(1);
      const brief = sent[0]!;
      expect(brief).toContain("What the team should know");
      expect(brief).toMatch(/George: “the People tab on my phone is blank” Flyd: “Do you mean the Flyd mobile app's People view\?” \[event:[0-9a-f-]{36}\]/);
      expect(brief).toMatch(/George: “yes - flyd app”.*\[event:[0-9a-f-]{36}\]/);
      expect(brief.indexOf("the People tab on my phone is blank")).toBeLessThan(brief.indexOf("yes - flyd app"));
      expect(brief).not.toContain("dentist");
      expect(brief).toMatch(/- The mobile People view reads WhatsApp chats from the Mac's linked device, never the phone \[MEMORY\.md:[0-9a-f]{6}\]/);
      expect(brief).not.toContain("plumber");
      expect(brief).toContain(`- ${EMPTY_VIEW} [TASTE.md:${ruleId(EMPTY_VIEW)}]`);
      expect(brief).not.toContain("serif");
      // Intake reads the same lines, so the brief it writes needs no question they already answer.
      expect(prompts[0]).toContain("yes - flyd app");
      expect(prompts[0]).toContain("[MEMORY.md:");
      const run = readObjective(objective.id)!.plan![0]!;
      expect(run.sent).toBe(brief);
      expect(run.known?.map(line => line.kind)).toEqual(["chat", "chat", "memory", "taste"]);
    } finally { store.close(); }
  });

  it("gives a public meeting search and a Flyd-generated follow-up none of his chat, memory or taste", () => {
    const { codeRoot, store } = fixture();
    try {
      const base = { createdAt: new Date().toISOString(), words: "research the Flyd mobile People view", flydNotes: "" };
      expect(teamContext({ ...base, origin: { surface: "agenda" }, contextRefs: ["meeting-prep:" + "a".repeat(40)] }, { root: codeRoot }, store)).toEqual([]);
      expect(teamContext({ ...base, origin: { surface: "initiative" }, contextRefs: [] }, { root: codeRoot }, store)).toEqual([]);
      vi.stubEnv("FLYD_COS_TEAM_CONTEXT", "0");
      expect(teamContext({ ...base, origin: { surface: "chat", sessionId: SESSION }, contextRefs: [] }, { root: codeRoot }, store)).toEqual([]);
    } finally { store.close(); }
  });

  it("never replays a sealed line whose source was erased, retracted or vetoed", () => {
    const { root, codeRoot, store } = fixture();
    try {
      const objective = { createdAt: new Date().toISOString(), words: "fix it", flydNotes: "",
        origin: { surface: "chat" as const, sessionId: SESSION }, contextRefs: [] };
      const project = { name: "Flyd", root: codeRoot };
      const known = teamContext(objective, project, store, "Fix the mobile People view");
      expect(known.map(line => line.kind)).toEqual(["chat", "chat", "memory", "taste"]);
      const sealed = (kind: string) => ({ project, known: known.filter(line => line.kind === kind) });
      for (const kind of ["chat", "memory", "taste"]) expect(knownStillValid(sealed(kind), store)).toBe(true);

      writeFileSync(join(root, "memory-home", "MEMORY.md"), "# Memory\n\n## Decisions\n- Pays the plumber on the first of each month <!--a:2026-12-01-->\n", "utf8");
      expect(knownStillValid(sealed("memory"), store)).toBe(false);

      writeTaste({ rules: [], vetoed: [{ id: ruleId(EMPTY_VIEW), text: EMPTY_VIEW, scope: "personal", count: 3, projects: ["flyd"], evidence: [] }], names: { flyd: "Flyd" } });
      expect(knownStillValid(sealed("taste"), store)).toBe(false);

      store.eraseSource("chat.cognition");
      expect(knownStillValid(sealed("chat"), store)).toBe(false);
      expect(teamContext(objective, project, store).filter(line => line.kind === "chat")).toEqual([]);
    } finally { store.close(); }
  });
});

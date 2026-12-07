import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runAssistantTool } from "../../runtime/assistant-tools.js";
import type { Dispatch } from "../cos/dispatch.js";
import { listObjectives, readObjective } from "../cos/objectives.js";
import { flydRepository } from "../cos/routing.js";
import { cosTick } from "../cos/tick.js";
import { acceptResponsibility } from "../entourage/responsibilities.js";
import { createDomainRun } from "../store.js";

// Team and lead, from his words to the dispatched brief: hand_off records the objective, intake reads a fake model's
// team, and the Chief of Staff's tick settles the team and lead (cos/routing.ts) and dispatches. Cases: problem
// reports go to a team that can fix them (#426); work on Flyd itself is coding in Flyd's repository (#437); research
// that ends in a code change is led by FirstMate (#438); and coding work is led by FirstMate even when his words say
// "understand", "remember" or "source", which once made the Librarian its lead (the architecture review's bug 4).

let home: string;
let cap5: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-cos-routing-"));
  cap5 = join(home, "cap5");
  mkdirSync(join(cap5, ".git"), { recursive: true });
  vi.stubEnv("FLYD_DIR", join(home, "flyd"));
  vi.stubEnv("FLYD_COMMAND_DIR", join(home, "command"));
  vi.stubEnv("FLYD_COS", "1");
  vi.stubEnv("FLYD_PROJECT_ATTEMPTS", "0");
  new IntelligenceEventStore().close();
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

type Model = { team: string; root?: "cap5" | "flyd"; runs?: Array<{ team: string }> };
const CASES: Array<{ name: string; words: string; model: Model; team: string; lead: string; rule: string; owner?: true }> = [
  { name: "#426 a problem outside his repos", words: "my printer won't connect and I don't understand why", model: { team: "knowledge" }, team: "life", lead: "guru", rule: "problem-report/life-team" },
  { name: "#426 a problem in his repo, with 'understand'", words: "the cap5 build won't start and I don't understand why", model: { team: "knowledge", root: "cap5" }, team: "coding", lead: "firstmate", rule: "problem-report/coding-work" },
  { name: "#437 work on Flyd itself", words: "your messages should show small status updates below them", model: { team: "coding", root: "flyd" }, team: "coding", lead: "firstmate", rule: "flyd-own/coding-work" },
  { name: "#438 research that ends in a code change", words: "find out why cap5 checkout drops the discount and change it", model: { team: "knowledge", root: "cap5", runs: [{ team: "coding" }, { team: "knowledge" }] }, team: "knowledge", lead: "firstmate", rule: "plan/research-then-code" },
  { name: "coding work with 'remember'", words: "make cap5 remember my last search filter", model: { team: "coding", root: "cap5" }, team: "coding", lead: "firstmate", rule: "intake-model/coding-work" },
  { name: "coding work with 'source'", words: "read the source of the cap5 footer and change its colour", model: { team: "coding", root: "cap5" }, team: "coding", lead: "firstmate", rule: "intake-model/coding-work" },
  { name: "research with 'source'", words: "research which sources say print shops should price by size", model: { team: "knowledge" }, team: "knowledge", lead: "librarian", rule: "intake-model/knowledge-words" },
  { name: "creative work", words: "three versions of the cap5 landing page", model: { team: "creative", root: "cap5" }, team: "creative", lead: "creative-director", rule: "intake-model/creative-team" },
  { name: "a standing owner beats coding's lead", words: "fix the footer on the Art & Tech website", model: { team: "coding", root: "cap5" }, team: "coding", lead: "mentor", rule: "intake-model/standing-owner", owner: true },
];

describe("choosing the team and lead", () => {
  it.each(CASES)("$name: $team led by $lead", async (row) => {
    if (row.owner) acceptResponsibility({ leadId: "mentor", subjectKind: "area", subject: "Art & Tech", userWords: "Look after Art & Tech's positioning and website.", sessionId: "s1", turnId: "t1" });
    const root = (which?: "cap5" | "flyd") => (which === "cap5" ? cap5 : which === "flyd" ? flydRepository()!.root : undefined);
    const project = (which?: "cap5" | "flyd") => (which ? { project: { name: which, root: root(which) } } : {});
    const answer = JSON.stringify({
      team: row.model.team, outcome: "As the model wrote it.", done_when: ["as written"], ...project(row.model.root),
      ...(row.model.runs ? { runs: row.model.runs.map((run, index) => ({ id: `s${index + 1}`, team: run.team, outcome: "step", done_when: ["done"], after: index ? [`s${index}`] : [] })) } : {}),
    });
    const sent: Array<{ objective: string; team: string }> = [];
    const dispatch: Dispatch = async (objective, brief, requestId) => {
      sent.push({ objective: objective.id, team: brief.team });
      const at = new Date().toISOString();
      return { ref: createDomainRun({
        id: requestId, owner: brief.team, status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId },
        request: { id: requestId, domain: brief.team, originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id },
      }).run.id };
    };
    const store = new IntelligenceEventStore({ path: join(home, "tick.sqlite") });
    try {
      expect(await runAssistantTool("hand_off", { words: row.words }, { userMessage: row.words, sessionId: "window:12345678", turnId: "t1" })).toContain("Work recorded");
      const [opened] = listObjectives();
      const deps = { store, dispatch, complete: async (prompt: string) => (prompt.startsWith("You are Flyd's Chief of Staff") ? answer : "{}") };
      for (let pass = 0; pass < 3 && !sent.length; pass++) await cosTick(deps);
      const objective = readObjective(opened!.id)!;
      expect({ team: objective.brief?.team, lead: objective.lead, rule: objective.routing?.rule }).toEqual({ team: row.team, lead: row.lead, rule: row.rule });
      expect(objective.routing).toMatchObject({ team: row.team, lead: row.lead, reason: expect.any(String) });
      // The first run sent is the plan's first step; for one-team work that is the team chosen.
      expect(sent[0]).toEqual({ objective: objective.id, team: row.model.runs?.[0]?.team ?? row.team });
    } finally { store.close(); }
  });
});

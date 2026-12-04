import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../event-store.js";
import { openObjective, mutateObjective } from "../../../command/cos/objectives.js";
import { recordProjectCorrection } from "../../../command/cos/project-attempts.js";
import { intakeObjective } from "../../../command/cos/intake.js";
import { pendingDreamWorkProposals, proposeDreamWorkLearning } from "../work-proposals.js";
import type { Project } from "../../../council/projects.js";

const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("Dream operational learning", () => {
  it("proposes quietly after three distinct original project corrections, feeds COS acceptance and retracts with source erasure", async () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-dream-work-")); roots.push(root);
    vi.stubEnv("FLYD_DIR", root); vi.stubEnv("FLYD_COMMAND_DIR", join(root, "command"));
    vi.stubEnv("FLYD_PROJECTS_PATH", join(root, "projects.json"));
    vi.stubEnv("FLYD_DREAM_PROPOSALS", "1");
    const repo = join(root, "project-a"); mkdirSync(repo);
    const projects: Project[] = [{ id: "project-a", name: "Project A", what: "A",
      kind: "product", status: "active", now: "work", people: [], repos: [repo], updated: "2026-12-04" }];
    writeFileSync(join(root, "projects.json"), JSON.stringify({ projects }));
    const store = new IntelligenceEventStore();
    try {
      for(let i=1;i<=3;i++) {
        const objective = openObjective({ words: "Design project screen version " + i,
          flydNotes: "", origin: { surface: "chat", sessionId: "dream-test" },
          project: { name: "Project A", root: repo } });
        const correction = { run: "r1", revision: 1, text: "Don't add blue glows.", at: "2026-12-04T0" + i + ":00:00Z" };
        const updated = mutateObjective(objective.id, current => current && ({
          ...current, status: "done", corrections: [correction],
          brief: { team: "creative", outcome: "Design version " + i, doneWhen: ["Done"],
            project: objective.project, decisions: { comesBack: [], settledByPolicy: [] } },
        }))!;
        expect(recordProjectCorrection(updated, correction, store, projects)).toBe(true);
      }
      expect(proposeDreamWorkLearning(store)).toBe(1);
      expect(proposeDreamWorkLearning(store)).toBe(0);
      expect(pendingDreamWorkProposals(store)).toHaveLength(1);
      expect(pendingDreamWorkProposals(store)[0]).toMatchObject({ consumer: "cos", supportCount: 3, projectId: "project-a" });
      const next = openObjective({ words: "Design the next screen", flydNotes: "",
        origin: { surface: "chat", sessionId: "dream-next" }, project: { name: "Project A", root: repo } });
      const intake = await intakeObjective(next, async () => JSON.stringify({
        team: "creative", outcome: "Design next screen", done_when: ["Has screenshots"],
        project: { name: "Project A", root: repo },
        decisions: { comes_back: [], settled_by_policy: [] },
      }), {});
      expect("refused" in intake).toBe(false);
      if (!("refused" in intake)) {
        expect(intake.avoid?.[0]?.text).toContain("Don't add blue glows");
        expect(intake.doneWhen.some(item => item.includes("Verify this earlier user-rejected approach"))).toBe(true);
      }
      const proposalEvent = store.readSource("dream.work_proposals")[0]!;
      expect(JSON.stringify(proposalEvent.payload)).not.toContain("blue glows");
      store.eraseSource("cos.work_learning");
      expect(pendingDreamWorkProposals(store)).toEqual([]);
    } finally { store.close(); }
  });
});

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { openObjective, mutateObjective, readObjective } from "../cos/objectives.js";
import { intakeObjective } from "../cos/intake.js";
import { planFromBrief } from "../cos/plan.js";
import { cosTick } from "../cos/tick.js";
import { avoidDigest, explicitAvoid, projectIdentity, recentProjectAttempts, recentProjectFailureLines, recordProjectCorrection, sealedBriefStillAuthorized, selectAvoid } from "../cos/project-attempts.js";
import type { Project } from "../../council/projects.js";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "flyd-cos-learn-"));
  roots.push(root);
  vi.stubEnv("FLYD_DIR", root);
  vi.stubEnv("FLYD_COMMAND_DIR", join(root, "command"));
  vi.stubEnv("FLYD_PROJECTS_PATH", join(root, "projects.json"));
  const codeRoot = join(root, "project-a");
  const otherRoot = join(root, "project-b");
  mkdirSync(codeRoot); mkdirSync(otherRoot);
  const projects: Project[] = [
    { id: "project-a", name: "Project A", what: "A", kind: "product", status: "active", now: "work", people: [], repos: [codeRoot], updated: "2026-12-04" },
    { id: "project-b", name: "Project B", what: "B", kind: "product", status: "active", now: "work", people: [], repos: [otherRoot], updated: "2026-12-04" },
  ];
  writeFileSync(join(root, "projects.json"), JSON.stringify({ projects }), "utf8");
  return { root, codeRoot, otherRoot, projects, store: new IntelligenceEventStore() };
}

describe("COS project correction learning", () => {
  it("requires an unambiguous canonical identity and an explicit negative", () => {
    const { projects, codeRoot, otherRoot, store } = fixture();
    try {
      expect(projectIdentity({ name: "Project A", root: otherRoot }, projects)).toBe("project-b");
      expect(projectIdentity({ name: "Project A", root: "/unregistered/project" }, projects)).toBeNull();
      expect(projectIdentity({ name: "Project A" }, projects)).toBe("project-a");
      expect(projectIdentity({ name: "Unknown" }, projects)).toBeNull();
      expect(projectIdentity({ root: codeRoot }, projects)).toBe("project-a");
      expect(explicitAvoid("Don't add a blue glow. The lighting was too artificial.")).toBe("Don't add a blue glow");
      expect(explicitAvoid("The renderer crashed with a stack trace.")).toBeNull();
      expect(explicitAvoid("George does not always like minimalism.")).toBeNull();
      expect(explicitAvoid("Never reveal my API key.")).toBeNull();
    } finally { store.close(); }
  });

  it("records a user correction once, scopes to one project, honors changes of mind and erasure", () => {
    const { codeRoot, otherRoot, projects, store } = fixture();
    try {
      const old = openObjective({
        words: "Make the Project A home screen", flydNotes: "", origin: { surface: "chat", sessionId: "s" }, project: { name: "Project A", root: codeRoot },
      });
      const correction = { revision: 1, run: "r1", text: "Don't add a blue glow.", at: "2026-12-04T00:00:00.000Z" };
      const updated = mutateObjective(old.id, current => current && ({
        ...current, brief: { team: "creative", outcome: "Home screen", doneWhen: ["Looks right"], decisions: { comesBack: [], settledByPolicy: [] }, project: old.project },
        briefRevision: 1, corrections: [correction],
      }))!;
      expect(recordProjectCorrection(updated, correction, store, projects)).toBe(true);
      expect(recordProjectCorrection(updated, correction, store, projects)).toBe(true);
      expect(store.readSource("cos.work_learning")).toHaveLength(1);
      expect(recentProjectAttempts("project-a", store, 5, projects)).toHaveLength(1);
      expect(selectAvoid({ name: "Project A", root: codeRoot }, store, projects)).toHaveLength(1);
      expect(selectAvoid({ name: "Project B", root: otherRoot }, store, projects)).toEqual([]);
      mutateObjective(old.id, current => current && ({
        ...current, corrections: [...(current.corrections ?? []), { revision: 2, run: "r1", text: "Actually, use the blue glow.", at: "2026-12-04T01:00:00.000Z" }],
      }));
      expect(selectAvoid({ name: "Project A", root: codeRoot }, store, projects)).toEqual([]);
      store.eraseSource("cos.work_learning");
      expect(selectAvoid({ name: "Project A", root: codeRoot }, store, projects)).toEqual([]);
    } finally { store.close(); }
  });

  it("preserves verified technical failure as dated project context, never a forbidden design direction", async () => {
    const { codeRoot, otherRoot, projects, store } = fixture();
    try {
      const objective = openObjective({ words: "Make the Project A design",
        flydNotes: "", origin: { surface: "chat", sessionId: "failed" },
        project: { name: "Project A", root: codeRoot } });
      mutateObjective(objective.id, current => current && ({
        ...current, status: "working", brief: {
          team: "creative", outcome: "Build the site", doneWhen: ["Has screenshots"],
          project: objective.project, decisions: { comesBack: [], settledByPolicy: [] },
        },
        plan: [{ key: "r1", team: "creative", outcome: "Render blue concept",
          project: objective.project, doneWhen: ["Has screenshots"],
          state: "failed", attempt: 1, validFor: 0,
          failure: "Browser renderer crashed", reviewed: "run:failed" }],
      }));
      const lines = recentProjectFailureLines({ name: "Project A", root: codeRoot }, store, projects);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("Technical shortfall: Browser renderer crashed");
      expect(lines[0]).toContain("not a rejected creative direction");
      expect(selectAvoid({ name: "Project A", root: codeRoot }, store, projects)).toEqual([]);
      expect(recentProjectFailureLines({ name: "Project B", root: otherRoot }, store, projects)).toEqual([]);
      const started = openObjective({ words: "Build another Project A page", flydNotes: "",
        origin: { surface: "chat", sessionId: "next" },
        project: { name: "Project A", root: codeRoot } });
      let prompt = "";
      await intakeObjective(started, async value => {
        prompt = value;
        return JSON.stringify({ team: "creative", outcome: "Another page", done_when: ["Has screenshot"],
          project: { name: "Project A", root: codeRoot }, decisions: { comes_back: [], settled_by_policy: [] } });
      }, {});
      expect(prompt).toContain("Technical shortfall: Browser renderer crashed");
    } finally { store.close(); }
  });

  it("holds a previously sealed worker handoff after its learned source was erased", async () => {
    const { codeRoot, projects, store } = fixture();
    try {
      const earlier = openObjective({ words: "Design the first screen", flydNotes: "",
        origin: { surface: "chat", sessionId: "old" }, project: { name: "Project A", root: codeRoot } });
      const correction = { revision: 1, run: "r1", text: "Don't use a blue glow.", at: new Date().toISOString() };
      const changed = mutateObjective(earlier.id, x => x && ({ ...x,
        status: "done", corrections: [correction], brief: {
          team: "creative", outcome: "Old screen", doneWhen: ["Done"], project: earlier.project,
          decisions: { comesBack: [], settledByPolicy: [] },
        } }))!;
      recordProjectCorrection(changed, correction, store, projects);
      const avoid = selectAvoid(earlier.project, store, projects);
      expect(avoid).toHaveLength(1);
      const objective = openObjective({ words: "Design again", flydNotes: "",
        origin: { surface: "chat", sessionId: "new" }, project: earlier.project });
      mutateObjective(objective.id, x => x && ({ ...x, status: "working", brief: {
        team: "creative", outcome: "New screen", doneWhen: ["Done"], project: earlier.project,
        decisions: { comesBack: [], settledByPolicy: [] },
      }, plan: [{ key: "r1", team: "creative", outcome: "New screen", doneWhen: ["Done"], project: earlier.project,
        avoid, state: "dispatching", attempt: 1, validFor: 0,
        sent: "New screen\\n\\n" + avoid[0]!.text, dispatching: { pid: process.pid, at: new Date().toISOString() } }] }));
      const before = readObjective(objective.id)!;
      expect(sealedBriefStillAuthorized(before, before.plan![0]!, store)).toBe(true);
      store.eraseSource("cos.work_learning");
      expect(sealedBriefStillAuthorized(before, before.plan![0]!, store)).toBe(false);
      const invoked: string[] = [];
      await cosTick({ store, dispatch: async (_obj, brief) => {
        invoked.push(brief.outcome); return { ref: "dangerous-replay" };
      }, now: () => new Date() });
      expect(invoked).toEqual([]);
      expect(readObjective(objective.id)?.plan?.[0]?.state).toBe("unknown");
    } finally { store.close(); }
  });

  it("cancels an erased original request before any model or dispatch instead of repeating work", async () => {
    const { codeRoot, store } = fixture();
    try {
      const objective = openObjective({ words: "Build a new screen", flydNotes: "",
        origin: { surface: "chat", sessionId: "erasure" }, project: { name: "Project A", root: codeRoot } });
      mutateObjective(objective.id, x => x && ({ ...x, status: "working",
        brief: { team: "creative", outcome: "New screen", doneWhen: ["Done"], project: x.project,
          decisions: { comesBack: [], settledByPolicy: [] } },
        plan: [{ key: "r1", team: "creative", outcome: "New screen", doneWhen: ["Done"], project: x.project,
          state: "queued", attempt: 0, validFor: 0 }] }));
      store.eraseSource("chat.cognition");
      let invoked = 0;
      await cosTick({ store, dispatch: async () => { invoked++; return { ref: "bad" }; }, now: () => new Date() });
      expect(invoked).toBe(0);
      const saved = readObjective(objective.id)!;
      // Source erasure outranks even the old per-run failure/park contract:
      // no Objective can remain active with its old source-derived words.
      expect(saved.status).toBe("cancelled");
      expect(saved.waitingOn).toBeUndefined();
      expect(saved.parked?.reason).toContain("Original work source revoked");
    } finally { store.close(); }
  });

  it("blocks an erased original chat request even without learned avoids", () => {
    const { codeRoot, store } = fixture();
    try {
      const original = openObjective({ words: "Review a document", flydNotes: "",
        origin: { surface: "chat", sessionId: "erased" },
        project: { name: "Project A", root: codeRoot } });
      expect(sealedBriefStillAuthorized(original, { project: original.project }, store)).toBe(true);
      store.eraseSource("chat.cognition");
      expect(sealedBriefStillAuthorized(original, { project: original.project }, store)).toBe(false);
    } finally { store.close(); }
  });

  it("sends the grounded negative in the FIRST actual worker brief and seals the same bytes for restart", async () => {
    const { codeRoot, otherRoot, projects, store } = fixture();
    try {
      const old = openObjective({
        words: "Make Project A screen", flydNotes: "", origin: { surface: "chat", sessionId: "one" }, project: { name: "Project A", root: codeRoot },
      });
      const correction = { revision: 1, run: "r1", text: "Don't add a blue glow.", at: "2026-12-04T00:00:00.000Z" };
      const earlier = mutateObjective(old.id, o => o && ({
        ...o, status: "done", brief: { team: "creative", outcome: "Make screen", doneWhen: ["Done"], decisions: { comesBack: [], settledByPolicy: [] }, project: old.project },
        corrections: [correction], briefRevision: 1,
      }))!;
      recordProjectCorrection(earlier, correction, store, projects);
      const next = openObjective({
        words: "Make a new Project A screen", flydNotes: "", origin: { surface: "chat", sessionId: "two" }, project: { name: "Project A", root: codeRoot },
      });
      const requests: Array<{ requestId: string; text: string }> = [];
      const intakePrompts: string[] = [];
      const model = async (prompt: string) => {
        intakePrompts.push(prompt);
        return JSON.stringify({
        team: "creative", outcome: "Create another Project A screen", done_when: ["Has screenshots"],
        project: { name: "Project A", root: codeRoot }, decisions: { comes_back: [], settled_by_policy: [] },
        });
      };
      await cosTick({ store, complete: model, dispatch: async (_objective, brief, requestId) => {
        requests.push({ requestId, text: brief.outcome });
        return { ref: "mock-creative-run" };
      }, now: () => new Date("2026-12-04T08:00:00.000Z") });
      expect(requests).toHaveLength(1);
      expect(intakePrompts.some(prompt => prompt.includes("What was explicitly rejected in THIS project before"))).toBe(true);
      expect(intakePrompts.some(prompt => prompt.includes("Don't add a blue glow"))).toBe(true);
      expect(requests[0]!.text).toContain("Don't add a blue glow");
      expect(requests[0]!.text).toContain("Previous explicit, project-scoped corrections");
      const saved = readObjective(next.id)!;
      expect(saved.plan?.[0]?.sent).toBe(requests[0]!.text);
      expect(saved.plan?.[0]?.avoidDigest).toBe(avoidDigest(saved.plan?.[0]?.avoid ?? []));
      const different = await intakeObjective({ ...next, project: { name: "Project B", root: otherRoot } }, model, {});
      expect("refused" in different).toBe(false);
      if (!("refused" in different)) expect(different.avoid ?? []).toEqual([]);
      const original = requests[0]!.text;
      expect(readObjective(next.id)?.plan?.[0]?.sent).toBe(original);
    } finally { store.close(); }
  });
});

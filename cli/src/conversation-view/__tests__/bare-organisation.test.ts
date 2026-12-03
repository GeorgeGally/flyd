import { describe, expect, it } from "vitest";
import { bareOrganisation } from "../bare-organisation.js";
import type { Objective } from "../../command/cos/types.js";

const objective = (overrides: Partial<Objective> = {}): Objective => ({
  id: "objective-1", revision: 1, createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z",
  origin: { surface: "chat" }, words: "private user request", flydNotes: "", contextRefs: [],
  status: "working", runs: [], reportIds: [], plan: [
    { key: "r1", team: "coding", outcome: "Build the feature", doneWhen: [], state: "dispatched", attempt: 1, validFor: 1 },
  ], ...overrides,
});
describe("Bare organisation Mermaid projection", () => {
  it("renders stable hierarchy and canonical run state without leaking user words", () => {
    const result = bareOrganisation([objective()]);
    expect(result.mermaid).toContain("flowchart LR");
    expect(result.mermaid).toContain("Chief of Staff");
    expect(result.mermaid).toContain("FirstMate");
    expect(result.nodes.find(n => n.label === "Build the feature")?.state).toBe("working");
    expect(result.mermaid).not.toContain("private user request");
    expect(bareOrganisation([objective()])).toEqual(result);
  });
  it("does not turn an unknown dispatch into working or completed", () => {
    const o = objective();
    o.plan![0]!.state = "unknown";
    expect(bareOrganisation([o]).nodes.at(-1)?.state).toBe("unknown");
  });
  it("does not hide a user decision behind working", () => {
    expect(bareOrganisation([objective({ status: "needs_george" })]).nodes.at(-1)?.state).toBe("blocked");
  });
  it("escapes untrusted Mermaid label syntax and caps work nodes", () => {
    const o = objective();
    o.plan = Array.from({length: 100}, (_,i) => ({
      key: "r" + i, team: "coding" as const, outcome: 'hello"] --> evil["X <script>', doneWhen: [],
      state: "queued" as const, attempt: 1, validFor: 1,
    }));
    const result = bareOrganisation([o]);
    expect(result.nodes.length).toBe(30);
    expect(result.mermaid).not.toContain("<script>");
    expect(result.mermaid).not.toContain('"] --> evil');
  });
});

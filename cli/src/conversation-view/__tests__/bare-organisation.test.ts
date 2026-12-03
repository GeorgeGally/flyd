import { describe, expect, it } from "vitest";
import { register, render } from "pele/core";
import flowchart from "pele/diagrams/flowchart";
import { bareOrganisation } from "../bare-organisation.js";
import type { Objective } from "../../command/cos/types.js";
import type { DomainRun } from "../../command/types.js";

register(flowchart);

const objective = (overrides: Partial<Objective> = {}): Objective => ({
  id: "objective-1", revision: 1, createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z",
  origin: { surface: "chat" }, words: "private user request", flydNotes: "", contextRefs: [],
  status: "working", runs: [], reportIds: [], plan: [
    { key: "r1", team: "coding", outcome: "Build the feature", doneWhen: [], state: "dispatched", attempt: 1, ref: "domain-1", validFor: 1 },
  ], ...overrides,
});
const domainRun = (overrides: Partial<DomainRun> = {}): DomainRun => ({
  id: "domain-1",
  request: { id: "domain-1", domain: "coding", originalMessage: "private raw brief", intendedOutcome: "Build the feature", doneWhen: [], createdAt: "2026-12-03T00:00:00Z", source: "chat" },
  owner: "FirstMate",
  status: "working",
  createdAt: "2026-12-03T00:00:00Z",
  updatedAt: "2026-12-03T00:00:00Z",
  transport: { kind: "firstmate", requestId: "domain-1" },
  ...overrides,
});
describe("Bare organisation Mermaid projection", () => {
  it("renders stable hierarchy and canonical run state without leaking user words", () => {
    const result = bareOrganisation([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.mermaid).toContain("flowchart LR");
    expect(result.mermaid).toContain("Chief of Staff");
    expect(result.mermaid).toContain("FirstMate");
    expect(result.nodes.find(n => n.label === "Build the feature")?.state).toBe("working");
    expect(result.mermaid).not.toContain("private user request");
    expect(bareOrganisation([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"))).toEqual(result);
  });
  it("does not turn an unknown dispatch into working or completed", () => {
    const o = objective();
    o.plan![0]!.state = "unknown";
    expect(bareOrganisation([o]).nodes.at(-1)?.state).toBe("unknown");
  });
  it("does not show a missing canonical run as working", () => {
    expect(bareOrganisation([objective()], [], Date.parse("2026-12-03T12:00:00Z")).nodes.at(-1)?.state).toBe("unknown");
  });
  it("marks a quiet canonical worker stale rather than active", () => {
    const run = domainRun({ updatedAt: "2026-12-01T00:00:00Z" });
    expect(bareOrganisation([objective()], [run], Date.parse("2026-12-03T12:00:00Z")).nodes.at(-1)?.state).toBe("stale");
  });
  it("keeps a completed run in review until COS verifies the objective", () => {
    const o = objective({ briefRevision: 1 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(bareOrganisation([o]).nodes.at(-1)?.state).toBe("review");
  });
  it("shows completion only after the current objective is verified", () => {
    const o = objective({ status: "done", briefRevision: 1 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(bareOrganisation([o]).nodes.at(-1)?.state).toBe("done");
  });
  it("keeps work from an old brief in review", () => {
    const o = objective({ status: "done", briefRevision: 2 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.validFor = 1;
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(bareOrganisation([o]).nodes.at(-1)?.state).toBe("review");
  });
  it("keeps cancellation distinct from failure", () => {
    const o = objective();
    o.plan![0]!.state = "cancelled";
    expect(bareOrganisation([o]).nodes.at(-1)?.state).toBe("cancelled");
  });
  it("does not hide a user decision behind working", () => {
    expect(bareOrganisation([objective({ status: "needs_george" })]).nodes.find((node) => node.label === "Needs you")?.state).toBe("blocked");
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
  it("renders the bounded projection with Pele as a link-free flowchart", () => {
    const diagram = render(bareOrganisation([objective()]).mermaid, { links: false, images: false, maxEdges: 64 });
    expect(diagram.type).toBe("flowchart");
    expect(diagram.svg).toContain('class="pele pele-flowchart"');
    expect(diagram.links).toEqual([]);
  });
});

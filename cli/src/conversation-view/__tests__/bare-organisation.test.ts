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
  it("stays quiet rather than showing an idle team roster", () => {
    const result = bareOrganisation([], [], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.nodes).toEqual([]);
    expect(result.mermaid).toBe("");
  });
  it("renders stable hierarchy and canonical run state without leaking user words", () => {
    const result = bareOrganisation([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.mermaid).toContain("flowchart LR");
    expect(result.mermaid).toContain("Chief of Staff");
    expect(result.mermaid).toContain("FirstMate");
    expect(result.nodes.find(n => n.label === "Build the feature")?.state).toBe("working");
    expect(result.mermaid).not.toContain("private user request");
    expect(bareOrganisation([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"))).toEqual(result);
  });
  it("shows only the active objective and its actual team branch", () => {
    const result = bareOrganisation([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    const goal = result.nodes.find((node) => node.id.startsWith("objective_"));
    const team = result.nodes.find((node) => node.label === "FirstMate");
    const run = result.nodes.find((node) => node.label === "Build the feature");
    expect(goal?.parent).toBe("cos");
    expect(team?.parent).toBe(goal?.id);
    expect(run?.parent).toBe(team?.id);
    expect(result.nodes.some((node) => node.label === "Design Mate")).toBe(false);
    expect(result.workItems.map((node) => node.label)).toEqual(["Build the feature"]);
  });
  it("removes a verified result from the ambient organisation after a day", () => {
    const o = objective({ status: "done", updatedAt: "2026-12-01T00:00:00Z", briefRevision: 1 });
    o.plan![0]!.state = "completed";
    const result = bareOrganisation([o], [domainRun({ status: "completed" })], Date.parse("2026-12-03T00:00:00Z"));
    expect(result.nodes).toEqual([]);
    expect(result.mermaid).toBe("");
  });
  it("does not turn objectives omitted by the node bound into unknown activity", () => {
    const first = objective();
    first.plan = Array.from({ length: 25 }, (_, index) => ({
      key: `r${index}`, team: "coding" as const, outcome: "Work", doneWhen: [], state: "dispatched" as const,
      attempt: 1, ref: "domain-1", validFor: 1,
    }));
    const next = objective({ id: "objective-next", updatedAt: "2026-12-02T23:59:59Z" });
    const objectives = [first, next];
    const result = bareOrganisation(objectives, [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(16);
    expect(result.nodes.filter((node) => node.id.startsWith("objective_") && node.state === "unknown")).toHaveLength(0);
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
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(16);
    expect(result.mermaid).not.toContain("<script>");
    expect(result.mermaid).not.toContain('"] --> evil');
  });
  it("keeps the largest graph within Pele's configured edge and source limits", () => {
    const objectives = Array.from({ length: 16 }, (_, index) => {
      const current = objective({
        id: `objective-${index}`,
        updatedAt: new Date(Date.parse("2026-12-03T00:00:00Z") + index).toISOString(),
        project: { name: "P".repeat(68) },
      });
      current.plan = [{
        key: "r1", team: ["coding", "creative", "knowledge", "life"][index % 4] as "coding" | "creative" | "knowledge" | "life",
        outcome: "W".repeat(68), doneWhen: [], state: "dispatched", attempt: 1, ref: "domain-1", validFor: 1,
      }];
      return current;
    });
    const result = bareOrganisation(objectives, [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.mermaid.length).toBeLessThanOrEqual(12000);
    expect(result.mermaid.split("\n").filter((line) => line.includes(" --> ")).length).toBeLessThanOrEqual(64);
    expect(render(result.mermaid, { links: false, images: false, maxEdges: 64, limit: 12000 }).type).toBe("flowchart");
  });
  it("renders the bounded projection with Pele as a link-free flowchart", () => {
    const diagram = render(bareOrganisation([objective()]).mermaid, { links: false, images: false, maxEdges: 64 });
    expect(diagram.type).toBe("flowchart");
    expect(diagram.svg).toContain('class="pele pele-flowchart"');
    expect(diagram.links).toEqual([]);
  });
});

describe("Bare organisation dependencies and proof", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const chained = (): Objective => objective({
    briefRevision: 1, after: { r2: ["r1"], r3: ["r2"] },
    plan: [
      { key: "r1", team: "knowledge", outcome: "Research it", doneWhen: [], state: "completed", attempt: 1, ref: "domain-1", validFor: 1, reviewed: "domain-1:completed:x" },
      { key: "r2", team: "creative", outcome: "Design it", doneWhen: [], state: "queued", attempt: 0, validFor: 1 },
      { key: "r3", team: "coding", outcome: "Build it", doneWhen: [], state: "queued", attempt: 0, validFor: 1 },
      { key: "r4", team: "coding", outcome: "Side task", doneWhen: [], state: "queued", attempt: 0, validFor: 1 },
    ],
  });
  it("draws dependency edges and marks only the unfinished critical chain", () => {
    const result = bareOrganisation([chained()], [domainRun({ status: "completed" })], now);
    const by = (label: string) => result.nodes.find((node) => node.label === label)!;
    expect(by("Design it").after).toEqual([by("Research it").id]);
    expect(by("Design it").critical).toBe(true);
    expect(by("Build it").critical).toBe(true);
    expect(by("Side task").critical).toBeUndefined();
    expect(result.mermaid).toContain(`${by("Research it").id} -.-> ${by("Design it").id}`);
    expect(result.mermaid).toContain(`${by("Design it").id} ==> ${by("Build it").id}`);
  });
  it("climbs the proof ladder without treating a claim as verification", () => {
    const o = chained();
    const result = bareOrganisation([o], [domainRun({ status: "completed" })], now);
    expect(result.nodes.find((n) => n.label === "Research it")?.proof).toBe("reviewed");
    expect(result.nodes.find((n) => n.label === "Design it")?.proof).toBeUndefined();
    const claimed = objective();
    const c = bareOrganisation([claimed], [domainRun({ status: "completed" })], now);
    expect(c.nodes.find((n) => n.label === "Build the feature")?.proof).toBe("claimed");
    const withEvidence = bareOrganisation([claimed], [domainRun({ status: "completed", result: { evidence: ["https://example.com/proof"], artifacts: [] } as never })], now);
    expect(withEvidence.nodes.find((n) => n.label === "Build the feature")?.proof).toBe("evidenced");
  });
  it("does not read verified for an accepted dependency on a still-working objective", () => {
    const o = chained();
    o.plan![0]!.dependencyAcceptance = { reviewed: "domain-1:completed:x", status: "accepted" };
    const node = bareOrganisation([o], [domainRun({ status: "completed" })], now).nodes.find((n) => n.label === "Research it")!;
    expect(node.state).toBe("review");
    expect(node.proof).toBe("reviewed");
  });
  it("renders dependency edges in Pele", () => {
    const result = bareOrganisation([chained()], [domainRun({ status: "completed" })], now);
    expect(() => render(result.mermaid)).not.toThrow();
  });
});

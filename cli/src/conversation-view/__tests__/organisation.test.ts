import { describe, expect, it } from "vitest";
import { organisationGraph } from "../organisation.js";
import type { Objective } from "../../command/cos/types.js";
import type { DomainRun } from "../../command/types.js";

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
describe("organisation graph projection", () => {
  it("stays quiet rather than showing an idle team roster", () => {
    const result = organisationGraph([], [], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.nodes).toEqual([]);
  });
  it("renders stable hierarchy and canonical run state without leaking user words", () => {
    const result = organisationGraph([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.nodes.map((node) => node.label)).toEqual(expect.arrayContaining(["Flyd", "FirstMate"]));
    expect(result.nodes.find(n => n.label === "Build the feature")?.state).toBe("working");
    expect(JSON.stringify(result)).not.toContain("private user request");
    expect(organisationGraph([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"))).toEqual(result);
  });
  it("shows only the active objective and its actual team branch", () => {
    const result = organisationGraph([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    const goal = result.nodes.find((node) => node.id.startsWith("objective_"));
    const team = result.nodes.find((node) => node.label === "FirstMate");
    const run = result.nodes.find((node) => node.id.startsWith("run_"));
    expect(goal?.parent).toBe("flyd");
    expect(team?.parent).toBe(goal?.id);
    expect(run?.parent).toBe(team?.id);
    expect(result.nodes.some((node) => node.label === "Design Mate")).toBe(false);
  });
  it("names a goal with no project by the first thing it set out to do", () => {
    const result = organisationGraph([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.nodes.find((node) => node.id.startsWith("objective_"))?.label).toBe("Build the feature");
  });
  it("removes a verified result from the ambient organisation after a day", () => {
    const o = objective({ status: "done", updatedAt: "2026-12-01T00:00:00Z", briefRevision: 1 });
    o.plan![0]!.state = "completed";
    const result = organisationGraph([o], [domainRun({ status: "completed" })], Date.parse("2026-12-03T00:00:00Z"));
    expect(result.nodes).toEqual([]);
  });
  it("does not turn objectives omitted by the node bound into unknown activity", () => {
    const first = objective();
    first.plan = Array.from({ length: 25 }, (_, index) => ({
      key: `r${index}`, team: "coding" as const, outcome: "Work", doneWhen: [], state: "dispatched" as const,
      attempt: 1, ref: "domain-1", validFor: 1,
    }));
    const next = objective({ id: "objective-next", updatedAt: "2026-12-02T23:59:59Z" });
    const objectives = [first, next];
    const result = organisationGraph(objectives, [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(16);
    expect(result.nodes.filter((node) => node.id.startsWith("objective_") && node.state === "unknown")).toHaveLength(0);
  });
  it("does not turn an unknown dispatch into working or completed", () => {
    const o = objective();
    o.plan![0]!.state = "unknown";
    expect(organisationGraph([o]).nodes.at(-1)?.state).toBe("unknown");
  });
  it("does not show a missing canonical run as working", () => {
    expect(organisationGraph([objective()], [], Date.parse("2026-12-03T12:00:00Z")).nodes.at(-1)?.state).toBe("unknown");
  });
  it("marks a quiet canonical worker stale rather than active", () => {
    const run = domainRun({ updatedAt: "2026-12-01T00:00:00Z" });
    expect(organisationGraph([objective()], [run], Date.parse("2026-12-03T12:00:00Z")).nodes.at(-1)?.state).toBe("stale");
  });
  it("keeps a completed run in review until COS verifies the objective", () => {
    const o = objective({ briefRevision: 1 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(organisationGraph([o]).nodes.at(-1)?.state).toBe("review");
  });
  it("shows completion only after the current objective is verified", () => {
    const o = objective({ status: "done", briefRevision: 1 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(organisationGraph([o]).nodes.at(-1)?.state).toBe("done");
  });
  it("keeps work from an old brief in review", () => {
    const o = objective({ status: "done", briefRevision: 2 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.validFor = 1;
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(organisationGraph([o]).nodes.at(-1)?.state).toBe("review");
  });
  it("keeps cancellation distinct from failure", () => {
    const o = objective();
    o.plan![0]!.state = "cancelled";
    expect(organisationGraph([o]).nodes.at(-1)?.state).toBe("cancelled");
  });
  it("does not hide a user decision behind working", () => {
    expect(organisationGraph([objective({ status: "needs_george" })]).nodes.find((node) => node.label === "Needs you")?.state).toBe("blocked");
  });
  it("strips markup from labels and caps work nodes", () => {
    const o = objective();
    o.plan = Array.from({length: 100}, (_,i) => ({
      key: "r" + i, team: "coding" as const, outcome: 'hello"] --> evil["X <script>', doneWhen: [],
      state: "queued" as const, attempt: 1, validFor: 1,
    }));
    const result = organisationGraph([o]);
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(16);
    expect(JSON.stringify(result)).not.toContain("<script>");
    expect(result.nodes.every((node) => !/[<>"\[\]]/.test(node.label))).toBe(true);
  });
  it("says where each run stands in the orchestration's own words", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    const stateWith = (run: Partial<NonNullable<Objective["plan"]>[number]>, domain?: Partial<DomainRun>) => {
      const o = objective();
      Object.assign(o.plan![0]!, run);
      return organisationGraph([o], domain ? [domainRun(domain)] : [], now).nodes.find((node) => node.id.startsWith("run_"))?.state;
    };
    expect(stateWith({ state: "queued", ref: undefined })).toBe("queued");
    expect(stateWith({}, { status: "queued" })).toBe("delegated");
    expect(stateWith({}, { status: "accepted" })).toBe("accepted");
    expect(stateWith({}, { status: "working" })).toBe("working");
    expect(stateWith({}, { status: "completed" })).toBe("review");
    expect(stateWith({}, { status: "needs_decision" })).toBe("blocked");
    expect(stateWith({}, { status: "failed" })).toBe("failed");
  });
  it("carries the question a blocked goal waits on, for answering where it is shown", () => {
    const o = objective({ status: "needs_george", waitingOn: { reportId: "rep-1", kind: "decision", question: "Ship it now?", options: ["Yes", "Not yet"], at: "2026-12-03T00:00:00Z" } as never });
    const goal = organisationGraph([o]).nodes.find((node) => node.id.startsWith("objective_"));
    expect(goal?.state).toBe("blocked");
    expect(goal?.decision).toEqual({ question: "Ship it now?", options: ["Yes", "Not yet"], reportId: "rep-1" });
    expect(goal?.objectiveId).toBe("objective-1");
  });
  it("shows work handed straight to a team, with no goal above it, under its team in its real state", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    const direct = (id: string, status: DomainRun["status"], updatedAt: string, domain: "coding" | "creative" = "coding") =>
      domainRun({ id, status, updatedAt, request: { ...domainRun().request, id, domain, intendedOutcome: `Outcome ${id}` } });
    const result = organisationGraph([], [
      direct("d-live", "working", "2026-12-03T11:00:00Z"),
      direct("d-wait", "needs_decision", "2026-12-03T10:00:00Z", "creative"),
      direct("d-old", "working", "2026-11-20T00:00:00Z"),
      direct("d-cancelled", "cancelled", "2026-12-03T11:00:00Z"),
      direct("d-finished-long-ago", "completed", "2026-12-01T00:00:00Z"),
    ], now);
    const runs = result.nodes.filter((node) => node.id.startsWith("run_"));
    expect(runs.map((node) => [node.label, node.state, node.team])).toEqual(expect.arrayContaining([
      ["Outcome d-live", "working", "coding"],
      ["Outcome d-wait", "blocked", "creative"],
    ]));
    expect(runs).toHaveLength(2);
    expect(result.nodes.find((node) => node.label === "Direct work")?.parent).toBe("flyd");
    expect(result.nodes.find((node) => node.id === "flyd")?.state).toBe("blocked");
  });
  it("does not show a run twice when a goal already plans it", () => {
    const result = organisationGraph([objective()], [domainRun()], Date.parse("2026-12-03T12:00:00Z"));
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(1);
    expect(result.nodes.some((node) => node.label === "Direct work")).toBe(false);
  });
});

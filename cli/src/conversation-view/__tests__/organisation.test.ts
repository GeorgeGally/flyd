import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isOwnedFile, organisationGraph, plainDoing, plainTitle } from "../organisation.js";
import { parseDomainResult } from "../../command/result.js";
import type { Objective } from "../../command/cos/types.js";
import type { DomainRun } from "../../command/types.js";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const objective = (overrides: Partial<Objective> = {}): Objective => ({
  id: "objective-1", revision: 1, createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T11:00:00Z",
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
  updatedAt: "2026-12-03T11:00:00Z",
  transport: { kind: "firstmate", requestId: "domain-1" },
  ...overrides,
});
describe("organisation graph projection", () => {
  it("stays quiet rather than showing an idle team roster", () => {
    const result = organisationGraph([], [], NOW);
    expect(result.nodes).toEqual([]);
  });
  it("renders stable hierarchy and canonical run state without raw words when the goal has its own outcome", () => {
    const result = organisationGraph([objective()], [domainRun()], NOW);
    expect(result.nodes.map((node) => node.label)).toEqual(expect.arrayContaining(["Flyd", "FirstMate"]));
    expect(result.nodes.find(n => n.label === "Build the feature")?.state).toBe("working");
    expect(JSON.stringify(result)).not.toContain("private user request");
    expect(organisationGraph([objective()], [domainRun()], NOW)).toEqual(result);
  });
  it("labels a needs-George goal with no outcome from the user's own words", () => {
    const o = objective({ status: "needs_george", plan: [] });
    const result = organisationGraph([o], [], NOW);
    expect(result.nodes.find((node) => node.id.startsWith("objective_"))?.label).toBe("Private user request");
  });
  it("shows only the active objective and its actual team branch", () => {
    const result = organisationGraph([objective()], [domainRun()], NOW);
    const goal = result.nodes.find((node) => node.id.startsWith("objective_"));
    const team = result.nodes.find((node) => node.label === "FirstMate");
    const run = result.nodes.find((node) => node.id.startsWith("run_"));
    expect(goal?.parent).toBe("flyd");
    expect(team?.parent).toBe(goal?.id);
    expect(run?.parent).toBe(team?.id);
    expect(result.nodes.some((node) => node.label === "Design Mate")).toBe(false);
  });
  it("names a goal with no project by the first thing it set out to do", () => {
    const result = organisationGraph([objective()], [domainRun()], NOW);
    expect(result.nodes.find((node) => node.id.startsWith("objective_"))?.label).toBe("Build the feature");
  });
  it("removes a verified result from the picture once it is older than a few hours", () => {
    const o = objective({ status: "done", updatedAt: "2026-12-03T04:00:00Z", briefRevision: 1 });
    o.plan![0]!.state = "completed";
    const result = organisationGraph([o], [domainRun({ status: "completed", updatedAt: "2026-12-03T04:00:00Z" })], NOW);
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
    const result = organisationGraph(objectives, [domainRun()], NOW);
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(16);
    expect(result.nodes.filter((node) => node.id.startsWith("objective_") && node.state === "unknown")).toHaveLength(0);
  });
  it("does not turn an unknown dispatch into working or completed", () => {
    const o = objective();
    o.plan![0]!.state = "unknown";
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("unknown");
  });
  it("does not show a missing canonical run as working", () => {
    expect(organisationGraph([objective()], [], NOW).nodes.at(-1)?.state).toBe("unknown");
  });
  it("leaves a worker that has been quiet for a day off the picture rather than showing it as active", () => {
    const run = domainRun({ updatedAt: "2026-12-01T00:00:00Z" });
    expect(organisationGraph([objective({ updatedAt: "2026-12-01T00:00:00Z" })], [run], NOW).nodes.filter((node) => node.id.startsWith("run_"))).toEqual([]);
  });
  it("keeps a completed run in review until COS verifies the objective", () => {
    const o = objective({ briefRevision: 1 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("review");
  });
  it.each([["delivered", "done"], ["unverified", "closed"]] as const)("shows a %s current objective as %s", (state, expected) => {
    const o = objective({ status: "done", briefRevision: 1 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    o.reportIds = ["r:done"];
    o.finalOutcome = { state, reportId: "r:done", briefRevision: 1, at: o.updatedAt, evidenceRefs: [] };
    const nodes = organisationGraph([o], [domainRun({ status: "completed" })], NOW).nodes;
    expect(nodes.find((n) => n.label === "Build the feature")?.state).toBe(expected);
  });
  it("shows completion only after the current objective is verified", () => {
    const o = objective({ status: "done", briefRevision: 1 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    o.reportIds = ["r:done"];
    o.finalOutcome = { state: "verified", reportId: "r:done", briefRevision: 1, at: o.updatedAt, evidenceRefs: ["domain-run:domain-1"] };
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("done");
  });
  it("does not paint a terminal blocked or historical unverified result as successful", () => {
    const o = objective({ status: "done", briefRevision: 1, lead: "mentor" });
    o.plan![0]!.state = "completed";
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("closed");
    o.reportIds = ["r:short"];
    o.finalOutcome = { state: "short", reportId: "r:short", briefRevision: 1, at: o.updatedAt, evidenceRefs: [] };
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("closed");
    expect(organisationGraph([o], [], NOW).nodes.find((node) => node.id.startsWith("objective_"))?.label).toContain("Mentor");
    o.reportIds = ["r:unverified"];
    o.finalOutcome = { state: "unverified", reportId: "r:unverified", briefRevision: 1, at: o.updatedAt, evidenceRefs: [] };
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("closed");
  });
  it("keeps stuck for open work: a closed goal's failed run reads as closed", () => {
    const o = objective();
    o.plan![0]!.state = "failed";
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("failed");
    o.status = "done";
    const closed = organisationGraph([o], [], NOW).nodes;
    expect(closed.at(-1)).toMatchObject({ state: "closed" });
    expect(closed.some((node) => node.state === "failed" || node.state === "unknown")).toBe(false);
  });
  it("promises no further check on a closed goal taken as is", () => {
    const o = objective({ status: "done", briefRevision: 1, takenAsIs: true as never });
    o.plan![0]!.state = "completed";
    expect(organisationGraph([o], [], NOW).nodes.filter((node) => node.state === "review")).toEqual([]);
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("closed");
  });
  it("closes work from an old brief on a closed goal as not confirmed", () => {
    const o = objective({ status: "done", briefRevision: 2 });
    o.plan![0]!.state = "completed";
    o.plan![0]!.validFor = 1;
    o.plan![0]!.reviewed = "domain-1:completed:2026-12-03T00:00:00Z";
    expect(organisationGraph([o], [], NOW).nodes.at(-1)?.state).toBe("closed");
  });
  it("does not show cancelled work, and never as a failure", () => {
    const o = objective();
    o.plan![0]!.state = "cancelled";
    expect(organisationGraph([o], [], NOW).nodes.some((node) => node.state === "failed" || node.id.startsWith("run_"))).toBe(false);
  });
  it("does not hide a user decision behind working", () => {
    expect(organisationGraph([objective({ status: "needs_george" })], [], NOW).nodes.find((node) => node.id.startsWith("objective_"))?.state).toBe("blocked");
  });
  it("strips markup from labels and caps work nodes", () => {
    const o = objective();
    o.plan = Array.from({length: 100}, (_,i) => ({
      key: "r" + i, team: "coding" as const, outcome: 'hello"] --> evil["X <script>', doneWhen: [],
      state: "queued" as const, attempt: 1, validFor: 1,
    }));
    const result = organisationGraph([o], [], NOW);
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(16);
    expect(JSON.stringify(result)).not.toContain("<script>");
    expect(result.nodes.every((node) => !/[<>"\[\]]/.test(node.label))).toBe(true);
  });
  it("says where each run stands in the orchestration's own words", () => {
    const now = NOW;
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
  it("shows a persisted still-working reply as working even if an older reader marked the run complete", () => {
    const reply = JSON.stringify({ status: "still_working", brief: "The worker has started and is still investigating." });
    const result = parseDomainResult(reply).result;
    expect(organisationGraph([objective()], [domainRun({ status: "completed", result })], NOW).nodes.find((node) => node.id.startsWith("run_"))?.state).toBe("working");
    const finished = objective({
      status: "done", briefRevision: 1, reportIds: ["verified"],
      finalOutcome: { state: "verified", reportId: "verified", briefRevision: 1, at: "2026-12-03T11:00:00Z", evidenceRefs: [] },
    });
    finished.plan![0]!.state = "completed";
    expect(organisationGraph([finished], [domainRun({ status: "completed", result })], NOW).nodes.find((node) => node.id.startsWith("run_"))?.state).toBe("done");
  });
  it("drops an intake failure nobody answered for a day from Needs you, and keeps a fresh one", () => {
    const intake = (at: string) => objective({ status: "needs_george", plan: [], updatedAt: at, waitingOn: { reportId: "r", kind: "intake", question: "I couldn't get it started.", at } });
    expect(organisationGraph([intake("2026-12-01T10:00:00Z")], [], NOW).nodes).toEqual([]);
    expect(organisationGraph([intake("2026-12-03T10:00:00Z")], [], NOW).nodes.find((node) => node.id.startsWith("objective_"))?.state).toBe("blocked");
    // A real decision on running work stays however old it is.
    const decision = objective({ status: "needs_george", waitingOn: { reportId: "r", kind: "run", question: "Ship it?", at: "2026-12-01T10:00:00Z" } });
    expect(organisationGraph([decision], [domainRun()], NOW).nodes.some((node) => node.id.startsWith("objective_"))).toBe(true);
  });
  it("carries the question a blocked goal waits on, for answering where it is shown", () => {
    const o = objective({ status: "needs_george", waitingOn: { reportId: "rep-1", kind: "decision", question: "Ship it now?", options: ["Yes", "Not yet"], at: "2026-12-03T00:00:00Z" } as never });
    const goal = organisationGraph([o], [], NOW).nodes.find((node) => node.id.startsWith("objective_"));
    expect(goal?.state).toBe("blocked");
    expect(goal?.decision).toEqual({ question: "Ship it now?", options: ["Yes", "Not yet"], reportId: "rep-1" });
    expect(goal?.objectiveId).toBe("objective-1");
  });
  it("shows work handed straight to a team, with no goal above it, under its team in its real state", () => {
    const now = NOW;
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
  it("shows a retried piece of work as one row, its team's check said on that row", () => {
    const outcome = "Combine the trace and eligibility findings into a report";
    const request = { ...domainRun().request, domain: "knowledge" as const, intendedOutcome: outcome, objectiveId: "objective-1" };
    const o = objective({
      runs: ["domain-1", "domain-1-2"],
      plan: [{ key: "r1", team: "knowledge", outcome, doneWhen: [], state: "dispatched", attempt: 2, ref: "domain-1-2", validFor: 1 }],
    });
    const result = organisationGraph([o], [
      domainRun({ id: "domain-1", owner: "Librarian", status: "completed", phase: "done", updatedAt: "2026-12-03T11:55:00Z", request: { ...request, id: "domain-1" } }),
      domainRun({ id: "domain-1-2", owner: "Librarian", status: "working", phase: "checking", updatedAt: "2026-12-03T11:58:00Z", request: { ...request, id: "domain-1-2" } }),
    ], NOW);
    const runs = result.nodes.filter((node) => node.id.startsWith("run_"));
    expect(runs.map((node) => [node.label, node.state, node.word])).toEqual([[plainTitle(outcome), "working", "checking"]]);
    expect(result.nodes.some((node) => node.label === "Direct work")).toBe(false);
  });
  it("does not show a run twice when a goal already plans it", () => {
    const result = organisationGraph([objective()], [domainRun()], NOW);
    expect(result.nodes.filter((node) => node.id.startsWith("run_"))).toHaveLength(1);
    expect(result.nodes.some((node) => node.label === "Direct work")).toBe(false);
  });
  it("names work in a few plain words, with no preamble and nothing about reporting back", () => {
    expect(plainTitle("Review the Flyd Bare implementation on main and report exactly one factual, evidence-backed observation about whether a result stays in review. Include the source file.")).toBe("Flyd Bare implementation on main");
    expect(plainTitle("Inspect the actual dispatch record behind George’s complaint. Report why the older messages were sent.")).toBe("Dispatch record behind your complaint");
    expect(plainTitle("In the Flyd app, add and verify the smallest safe way to clear the messages from the current general-chat window. Keep history intact.")).toBe("Clear the messages from the current general-chat window");
    expect(plainTitle("In /Users/george/Documents/flyd, update the chat conversation styling so George’s messages appear on the left.")).toBe("Update the chat conversation styling");
    expect(plainTitle("Self-improvement for Flyd: Keep casual conversations conversational before offering plans")).toBe("Keep casual conversations conversational before offering plans");
    expect(plainTitle("Rebuild the whole onboarding flow so that new people see the welcome screen first and then the long questionnaire and finally the payment page")).toMatch(/^Rebuild the whole onboarding flow$/);
    expect(plainTitle("   ")).toBe("Work");
    const long = plainTitle("Collect every invoice from the shared drive for the last three financial quarters across all companies");
    expect(long.endsWith("…")).toBe(true);
    expect(long.split(" ").length).toBeLessThanOrEqual(9);
  });
  it("says what a team is doing as one phrase", () => {
    expect(plainDoing("Fix the GNM admin days and then report back")).toBe("Fixing the GNM admin days");
    expect(plainDoing("Inspect the actual dispatch record behind George’s complaint")).toBe("Looking into the dispatch record behind your complaint");
    expect(plainDoing("Nightly invoice summary")).toBe("Working on nightly invoice summary");
  });
  it("shows what is live for a day and what ended for a few hours, then lets it go", () => {
    const run = (key: string, outcome: string, state: "dispatched" | "completed" | "failed", status: DomainRun["status"], updatedAt: string) => ({ plan: { key, team: "coding" as const, outcome, doneWhen: [], state, attempt: 1, ref: `d-${key}`, validFor: 1 }, domain: domainRun({ id: `d-${key}`, status, updatedAt }) });
    const items = [
      run("a", "Live work", "dispatched", "working", "2026-12-03T11:30:00Z"),
      run("b", "Failed recently", "failed", "failed", "2026-12-03T09:00:00Z"),
      run("c", "Failed long ago", "failed", "failed", "2026-12-03T04:00:00Z"),
      run("d", "Waiting a day", "dispatched", "queued", "2026-12-02T08:00:00Z"),
    ];
    const o = objective({ plan: items.map((item) => item.plan) });
    const labels = organisationGraph([o], items.map((item) => item.domain), NOW).nodes.filter((node) => node.id.startsWith("run_")).map((node) => node.label);
    expect(labels).toEqual(["Live work", "Failed recently"]);
  });
  it("never shows records made by tests", () => {
    const o = objective({ plan: [{ key: "r1", team: "coding", outcome: "Test the thing", doneWhen: [], state: "dispatched", attempt: 1, ref: "domain-1", validFor: 1 }] });
    expect(organisationGraph([o], [domainRun()], NOW).nodes.some((node) => node.id.startsWith("run_"))).toBe(false);
  });
  it("keeps a question for George on the picture however old it is", () => {
    const o = objective({ status: "needs_george", updatedAt: "2026-11-20T00:00:00Z", plan: [], words: "why am i still getting these cards?", waitingOn: { reportId: "rep-9", kind: "decision", question: "Tell me more?", at: "2026-11-20T00:00:00Z" } as never });
    const goal = organisationGraph([o], [], NOW).nodes.find((node) => node.id.startsWith("objective_"));
    expect(goal).toMatchObject({ label: "Why am i still getting these cards?", state: "blocked" });
  });

  describe("delivered work that never got its final check", () => {
    const lifeRun = (state: "completed" | "failed", ref: string): Objective => objective({
      parked: { at: "2026-12-03T11:00:00Z", reason: "Acceptance shortfall" },
      plan: [{ key: "r1", team: "life", outcome: "Build a self-contained, browser-viewable prototype of the small live-update line beneath a Flyd reply. Keep it quiet.", doneWhen: [], state, attempt: 1, ref, validFor: 0, ...(state === "completed" ? { reviewed: ref + ":ok" } : {}) }],
    });
    const there = (path: string) => path === "/Users/george/Documents/proto/index.html";
    const find = (result: ReturnType<typeof organisationGraph>) => result.nodes.find((node) => node.id.startsWith("run_"))!;

    it("shows a completed run on a parked goal as finished and waiting for a final check", () => {
      const run = find(organisationGraph([lifeRun("completed", "job:a")], [], NOW, [{ id: "a", status: "ok", result: "Done. [Open it](file:///Users/george/Documents/proto/index.html)" }], there));
      expect(run).toMatchObject({ state: "review", delivered: true, resultPath: "/Users/george/Documents/proto/index.html" });
      expect(run.blocker).toMatch(/Finished/);
    });

    it("shows a short job whose result file exists as finished, not stuck", () => {
      const job = { id: "b", status: "short", result: "Some points unmet.", checks: [{ note: "/Users/george/Documents/proto/index.html is standalone." }] };
      const run = find(organisationGraph([lifeRun("failed", "job:b")], [], NOW, [job], there));
      expect(run).toMatchObject({ state: "review", delivered: true, resultPath: "/Users/george/Documents/proto/index.html" });
    });

    it("leaves a job with no result on disk stuck", () => {
      const job = { id: "c", status: "short", result: "Nothing came of it.", checks: [{ note: "/Users/george/Documents/gone/index.html missing" }] };
      const run = find(organisationGraph([lifeRun("failed", "job:c")], [], NOW, [job], there));
      expect(run.state).toBe("failed");
      expect(run.delivered).toBeUndefined();
      expect(run.resultPath).toBeUndefined();
    });

    it("never offers a hidden folder or an unsupported file as a result", () => {
      const job = { id: "d", status: "ok", result: "See /Users/george/.ssh/id_rsa.html and /Users/george/Documents/notes.sh" };
      const run = find(organisationGraph([lifeRun("completed", "job:d")], [], NOW, [job], () => true));
      expect(run.resultPath).toBeUndefined();
    });

    it("gives each run a one-line plain description of what it is", () => {
      const run = find(organisationGraph([lifeRun("completed", "job:a")], [], NOW));
      expect(run.gist).toBe("Build a self-contained, browser-viewable prototype of the small live-update line beneath a Flyd reply");
    });
  });

  describe("which files may be offered as a result", () => {
    const home = mkdtempSync(join(tmpdir(), "flyd-org-home-"));
    mkdirSync(join(home, "Documents", "proto"), { recursive: true });
    mkdirSync(join(home, "Private"), { recursive: true });
    writeFileSync(join(home, "Documents", "proto", "index.html"), "<p>ok</p>");
    writeFileSync(join(home, "Private", "taxes.pdf"), "secret");
    symlinkSync(join(home, "Private", "taxes.pdf"), join(home, "Documents", "notes.txt"));

    it("accepts a regular file under Documents", () => {
      expect(isOwnedFile(join(home, "Documents", "proto", "index.html"), home)).toBe(true);
    });
    it("rejects a file outside the allowed roots", () => {
      expect(isOwnedFile(join(home, "Private", "taxes.pdf"), home)).toBe(false);
    });
    it("rejects a symlink inside Documents that points outside it", () => {
      expect(isOwnedFile(join(home, "Documents", "notes.txt"), home)).toBe(false);
    });
  });
});

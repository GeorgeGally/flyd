import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DomainRun } from "../types.js";

const started: Array<{ task: string; background?: boolean }> = [];
const saved: DomainRun[] = [];
vi.mock("../../runtime/background-jobs.js", () => ({
  MAX_RUNNING_JOBS: 3,
  runningJobs: () => [],
  runJobTurn: vi.fn(),
  verifyJobTurn: vi.fn(),
  listJobs: () => [
    { id: "job-1", status: "ok", result: "retrieved" },
    { id: "job-2", status: "ok", result: "researched" },
  ],
  startBackgroundJob: (contract: { task: string; background?: boolean }) => {
    started.push(contract);
    return `job-${started.length}`;
  },
}));
vi.mock("../store.js", () => ({
  createDomainRun: (run: DomainRun) => { saved.push(run); return { run, created: true }; },
  commitDomainRun: (_before: DomainRun, after: DomainRun) => { saved.push(after); return after; },
  readDomainRun: (id: string) => saved.find((run) => run.id === id) ?? null,
  isDomainRunId: () => true,
  listDomainRuns: () => saved.slice(-1),
}));

const replies: string[] = [];
const asked: string[] = [];
vi.mock("../../lib/llm.js", () => ({ query: async (prompt: string) => { asked.push(prompt); return replies.shift() ?? ""; } }));

const { dispatchKnowledgeDomain, syncLibrarianDomainRuns } = await import("../librarian.js");

describe("Librarian specialists", () => {
  beforeEach(() => { started.length = 0; saved.length = 0; replies.length = 0; asked.length = 0; });

  it("gives both specialists the supplied evidence references", () => {
    dispatchKnowledgeDomain({ originalMessage: "review this", intendedOutcome: "Review it", doneWhen: ["answered"], contextRefs: ["/tmp/brief.pdf"] });
    expect(started.map((job) => job.task)).toEqual([expect.stringContaining("/tmp/brief.pdf"), expect.stringContaining("/tmp/brief.pdf")]);
  });

  it("keeps every specialist of unattended knowledge work unattended, through the fact check", async () => {
    dispatchKnowledgeDomain({ originalMessage: "what changed", intendedOutcome: "what changed", doneWhen: ["answered"], background: true });
    await syncLibrarianDomainRuns();
    expect(started.map((job) => job.background)).toEqual([true, true, true]);
  });

  it("lets knowledge work George asked for open his apps", async () => {
    dispatchKnowledgeDomain({ originalMessage: "what changed", intendedOutcome: "what changed", doneWhen: ["answered"] });
    await syncLibrarianDomainRuns();
    expect(started.map((job) => job.background)).toEqual([undefined, undefined, undefined]);
  });

  it("asks once more for a write-up that came back cut off, and keeps what the first one holds if that fails too", async () => {
    const cut = '{ "status": "completed", "brief": "Pick Quillpress.", "detailed_report": "Quillpress reads Markdown. Inkw';
    const synthesized = async () => {
      dispatchKnowledgeDomain({ originalMessage: "which tool", intendedOutcome: "which tool", doneWhen: ["answered"] });
      saved.push({ ...saved.at(-1)!, phase: "checking" });
      await syncLibrarianDomainRuns();
      started.length = 0;
      return saved.at(-1)!.result!;
    };
    replies.push(cut, JSON.stringify({ status: "completed", brief: "Pick Quillpress.", detailed_report: "The whole reasoning." }));
    expect((await synthesized()).detailedReport).toBe("The whole reasoning.");
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain("cut off");
    replies.push(cut, cut);
    expect(await synthesized()).toMatchObject({ brief: "Pick Quillpress.", detailedReport: "Quillpress reads Markdown." });
    expect(asked).toHaveLength(4);
  });

  it("replays a request id it already has: the run on record, no second pair of specialists", () => {
    const input = { originalMessage: "what changed", intendedOutcome: "what changed", doneWhen: ["answered"], requestId: "domain-replay-1" };
    const first = dispatchKnowledgeDomain(input);
    expect(dispatchKnowledgeDomain(input)).toEqual(first);
    expect([first.id, started.length]).toEqual(["domain-replay-1", 2]);
  });
});

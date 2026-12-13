import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FirstmateDomainTransport, type FirstmateExec } from "../firstmate.js";
import { activeDomainRuns, sendDomainMessage, sendRunMessage, messageId } from "../messages.js";
import { listDomainRuns, saveDomainRun } from "../store.js";
import type { DomainRun } from "../types.js";

describe("domain manager messages", () => {
  let dir: string;
  let previous: string | undefined;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "flyd-domain-message-"));
    previous = process.env.FLYD_COMMAND_DIR;
    process.env.FLYD_COMMAND_DIR = dir;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.FLYD_COMMAND_DIR;
    else process.env.FLYD_COMMAND_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  function run(id = "domain-one", domain: "coding" | "knowledge" = "coding"): DomainRun {
    return {
      id,
      request: {
        id, domain, originalMessage: "Build it", intendedOutcome: "Build it",
        doneWhen: ["works"], createdAt: "2026-10-09T00:00:00.000Z", source: "chat",
      },
      owner: domain === "coding" ? "FirstMate" : "Librarian",
      status: "working",
      createdAt: "2026-10-09T00:00:00.000Z",
      updatedAt: "2026-10-09T00:00:00.000Z",
      transport: { kind: domain === "coding" ? "firstmate" : "native", requestId: id, externalId: domain === "coding" ? "note-1" : undefined },
    };
  }

  it("forwards George's correction verbatim to the only active FirstMate run", async () => {
    saveDomainRun(run());
    const calls: Array<{ args: string[]; input?: string }> = [];
    const exec: FirstmateExec = async (_script, args, options) => {
      calls.push({ args, input: options.input });
      return { stdout: JSON.stringify({ id: "note-correction", saved: true }), stderr: "" };
    };
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec });
    const outcome = await sendDomainMessage({
      domain: "coding", kind: "correction",
      body: "No, keep the abstraction. Fix where it is called.",
      transport,
    });

    expect(outcome.delivered).toBe(true);
    expect(calls[0]!.args[0]).toBe("note");
    expect(calls[0]!.input).toContain("No, keep the abstraction. Fix where it is called.");
    expect(listDomainRuns()[0]!.messages?.[0]?.externalId).toBe("note-correction");
  });

  it("does not guess when two runs in the same domain are active", async () => {
    saveDomainRun(run("domain-one"));
    saveDomainRun(run("domain-two"));
    const outcome = await sendDomainMessage({ domain: "coding", kind: "correction", body: "Stop changing the schema." });
    expect(outcome).toMatchObject({ delivered: false, reason: "ambiguous_active_runs" });
    expect(activeDomainRuns("coding")).toHaveLength(2);
  });

  it("makes identical corrections idempotent", async () => {
    saveDomainRun(run());
    let sends = 0;
    const exec: FirstmateExec = async () => {
      sends += 1;
      return { stdout: JSON.stringify({ id: "note-correction", saved: true }), stderr: "" };
    };
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec });
    const input = { domain: "coding" as const, kind: "correction" as const, body: "Keep the existing model.", transport };
    expect((await sendDomainMessage(input)).delivered).toBe(true);
    expect((await sendDomainMessage(input)).delivered).toBe(true);
    expect(sends).toBe(1);
  });

  it("reuses the exact durable inbox request ID after an accepted-but-ACK-lost reply", async () => {
    // This simulates the FirstMate inbox's idempotent note contract, NOT a
    // general external payment/provider exactly-once guarantee.
    const original = run();
    saveDomainRun(original);
    const accepted = new Map<string, string>();
    const attempted: string[] = [];
    let loseAck = true;
    const exec: FirstmateExec = async (_script, args) => {
      const id = args[args.indexOf("--request-id") + 1]!;
      attempted.push(id);
      if (!accepted.has(id)) accepted.set(id, "note-accepted-once");
      if (loseAck) { loseAck = false; throw new Error("provider saved before HTTP acknowledgement was lost"); }
      return { stdout: JSON.stringify({ id: accepted.get(id), saved: true }), stderr: "" };
    };
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec });
    const input = { run: original, kind: "decision" as const,
      body: "Take it as it is", idempotencyKey: "report-once", transport };
    const first = await sendRunMessage(input);
    expect(first).toMatchObject({ delivered: false, reason: "delivery_failed" });
    const afterDrop = listDomainRuns()[0]!;
    expect(afterDrop.messages).toHaveLength(1);
    expect(afterDrop.messages![0]!.deliveredAt).toBeUndefined();
    expect(afterDrop.messages![0]!.id).toBe(messageId(original, "decision", input.body, "report-once"));
    const replay = await sendRunMessage({ ...input, run: afterDrop });
    expect(replay.delivered).toBe(true);
    expect(attempted).toEqual([
      messageId(original, "decision", input.body, "report-once"),
      messageId(original, "decision", input.body, "report-once"),
    ]);
    expect(accepted.size).toBe(1);
    const finished = listDomainRuns()[0]!;
    expect(finished.messages?.filter(m => m.deliveredAt)).toHaveLength(1);
    expect((await sendRunMessage({ ...input, run: finished })).delivered).toBe(true);
    expect(attempted).toHaveLength(2);
  });

  it("cancels the FirstMate run once George's cancel is delivered", async () => {
    saveDomainRun({ ...run(), status: "needs_decision" });
    const exec: FirstmateExec = async () => ({ stdout: JSON.stringify({ id: "note-cancel", saved: true }), stderr: "" });
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec });
    const outcome = await sendDomainMessage({ domain: "coding", kind: "cancel", body: "Drop it, we're not doing this.", transport });

    expect(outcome.delivered).toBe(true);
    expect(listDomainRuns()[0]!.status).toBe("cancelled");
    expect(activeDomainRuns("coding")).toEqual([]);
  });

  it("keeps the run active when the cancel could not be delivered", async () => {
    saveDomainRun({ ...run(), status: "needs_decision" });
    const exec: FirstmateExec = async () => { throw new Error("inbox down"); };
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec });
    const outcome = await sendDomainMessage({ domain: "coding", kind: "cancel", body: "Drop it.", transport });

    expect(outcome).toMatchObject({ delivered: false, reason: "delivery_failed" });
    expect(listDomainRuns()[0]!.status).toBe("needs_decision");
  });

  it("stores knowledge corrections for the Librarian's next manager wake", async () => {
    saveDomainRun(run("knowledge-one", "knowledge"));
    const outcome = await sendDomainMessage({ domain: "knowledge", kind: "priority_change", body: "Focus on current evidence first." });
    expect(outcome.delivered).toBe(true);
    expect(listDomainRuns()[0]!.messages?.[0]).toMatchObject({
      kind: "priority_change",
      body: "Focus on current evidence first.",
    });
  });
});

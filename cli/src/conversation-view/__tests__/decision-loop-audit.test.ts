import { describe, expect, it } from "vitest";
import type { Objective } from "../../command/cos/types.js";
import { measureDecisionLoop } from "../decision-loop-audit.js";

const item = (id: string, extra: Partial<Objective>): Objective => ({
  id, status: "working", revision: 1,
  reportIds: [], ...extra,
} as Objective);

describe("decision loop operational counters", () => {
  it("counts canonical state without conflating projected, rendered and read", () => {
    const objectives = [
      item("obj-working", {}),
      item("obj-action", {
        status: "needs_george", briefRevision: 0,
        reportIds: ["report-a"], waitingOn: {
          reportId: "report-a", kind: "accept", question: "Accept the short result?",
          at: "2026-12-12T00:00:00Z", briefRevision: 0,
        },
        decisionReceipts: [
          { reportId: "r1", submissionId: "sub-1", digest: "d1",
            state: "pending", runId: "run-1", sourceVersion: "v1",
            message: "try", token: "token", leaseUntil: 1 },
        ],
      }),
      item("obj-free", {
        status: "needs_george", reportIds: ["report-b"],
        waitingOn: { reportId: "report-b", kind: "question",
          question: "Which one?", at: "2026-12-12T00:00:00Z" },
      }),
      item("obj-done", {
        status: "done", finalOutcome: { state: "verified", reportId: "r3",
          briefRevision: 0, at: "2026-12-12T00:00:00Z", evidenceRefs: [] },
        decisionReceipts: [{ reportId: "r2", submissionId: "sub-2",
          digest: "d2", state: "delivered" }],
      }),
      item("obj-short", {
        status: "done", finalOutcome: { state: "short", reportId: "r4",
          briefRevision: 0, at: "2026-12-12T00:00:00Z", evidenceRefs: [] },
      }),
      item("obj-cancelled", { status: "cancelled" }),
    ];
    expect(measureDecisionLoop(objectives)).toEqual({
      schema: "flyd.decision-loop-audit.v1",
      objectives: 6, working: 1, openWaits: 2,
      supportedOneTapWaits: 1, unsupportedOrFreeformWaits: 1,
      pendingDecisions: 1, deliveredDecisions: 1, refusedDecisions: 0,
      finalVerified: 1, finalDelivered: 0, finalShort: 1, finalUnverified: 0,
      finalAcceptedAsIs: 0, closedWithoutFinalProof: 1,
      deviceRendered: "unmeasured", userRead: "unknown",
      providerEffectDelivered: "not_inferred",
    });
  });

  it("does not count snoozed decisions as active user interruptions", () => {
    const wait = item("obj-snoozed", {
      status: "needs_george", reportIds: ["r"],
      waitingOn: { reportId: "r", kind: "retry", question: "Retry?",
        at: "2026-12-12T00:00:00Z" },
      snooze: { until: "2026-12-13T00:00:00Z", at: "2026-12-12T00:00:00Z" },
    });
    expect(measureDecisionLoop([wait]).openWaits).toBe(0);
    expect(measureDecisionLoop([wait]).supportedOneTapWaits).toBe(0);
  });
});

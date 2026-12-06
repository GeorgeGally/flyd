import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openObjective, mutateObjective, readObjective } from "../cos/objectives.js";
import { projectFlydCosInbox, readFlydCosInbox } from "../cos/bridge.js";
import { onWorkChange } from "../work-change.js";

describe("canonical Flyd–CoS shared inbox and event wake hints", () => {
  it("derives input, working, decision and settled states without a separate task store", () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-cos-bridge-"));
    try {
      const objective = openObjective({ words: "Research Acme Labs", flydNotes: "", origin: { surface: "chat" } }, dir);
      expect(readFlydCosInbox(dir)).toMatchObject([{ id: "to-cos:" + objective.id, handling: "input" }]);
      mutateObjective(objective.id, current => current && ({ ...current, status: "working" }), dir);
      expect(readFlydCosInbox(dir)[0]).toMatchObject({ handling: "working", kind: "request" });
      mutateObjective(objective.id, current => current && ({
        ...current, status: "needs_george", waitingOn: {
          reportId: "report-1", kind: "intake", question: "Which provider?",
          at: "2026-12-06T10:00:00Z",
        },
      }), dir);
      const waiting = readFlydCosInbox(dir);
      expect(waiting).toHaveLength(1);
      expect(waiting[0]).toMatchObject({ id: "from-cos:decision:report-1", direction: "cos_to_flyd", handling: "input" });
      mutateObjective(objective.id, current => current && ({
        ...current, status: "done", waitingOn: undefined,
        finalOutcome: { state: "verified", reportId: "report-2", briefRevision: 0, evidenceRefs: [], at: "2026-12-06T11:00:00Z" },
      }), dir);
      expect(readFlydCosInbox(dir)[0]).toMatchObject({ id: "from-cos:outcome:report-2", handling: "settled", kind: "outcome" });
      expect(readObjective(objective.id, dir)?.finalOutcome?.state).toBe("verified");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("replayed ordinary chat handoffs have one source-owned objective, distinct real requests remain distinct", () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-cos-intake-once-"));
    try {
      const input = { words: "Research this supplier", flydNotes: "Use public sources",
        origin: { surface: "chat" as const, sessionId: "conversation", turnId: "turn-1" } };
      const first = openObjective(input, dir, new Date("2026-12-06T10:00:00Z"), "conversation:turn-1:supplier");
      const replay = openObjective(input, dir, new Date("2026-12-06T10:01:00Z"), "conversation:turn-1:supplier");
      const other = openObjective(input, dir, new Date("2026-12-06T10:01:00Z"), "conversation:turn-1:other");
      expect(replay.id).toBe(first.id);
      expect(replay.createdAt).toBe(first.createdAt);
      expect(other.id).not.toBe(first.id);
      expect(readFlydCosInbox(dir)).toHaveLength(2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("emits wake hints after persisted state transitions, not no-op read/claim writes", () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-cos-work-change-"));
    const events: string[] = [];
    const stop = onWorkChange(({ kind, id }) => { if (kind === "objective") events.push(id); });
    try {
      const objective = openObjective({ words: "Prepare a meeting", flydNotes: "", origin: { surface: "chat" } }, dir);
      expect(events).toEqual([objective.id]);
      mutateObjective(objective.id, () => null, dir);
      mutateObjective(objective.id, current => current && ({ ...current, progressAt: new Date().toISOString() }), dir);
      expect(events).toHaveLength(1);
      mutateObjective(objective.id, current => current && ({ ...current, status: "working" }), dir);
      expect(events).toHaveLength(2);
    } finally { stop(); rmSync(dir, { recursive: true, force: true }); }
  });

  it("does not create duplicate decision items when the source is updated without changing its offer", () => {
    const objective = {
      id: "obj-fixture", revision: 10, createdAt: "2026-12-06T10:00:00Z",
      updatedAt: "2026-12-06T10:01:00Z", origin: { surface: "chat" as const },
      status: "needs_george" as const, words: "Choose approach", flydNotes: "", contextRefs: [],
      runs: [], reportIds: ["report-a"],
      waitingOn: { kind: "intake" as const, reportId: "report-a", at: "2026-12-06T10:01:00Z", question: "Which approach?" },
    };
    const initial = projectFlydCosInbox([objective])[0];
    const revised = projectFlydCosInbox([{ ...objective, revision: 11, updatedAt: "2026-12-06T10:02:00Z" }])[0];
    expect(revised?.id).toBe(initial?.id);
  });
});

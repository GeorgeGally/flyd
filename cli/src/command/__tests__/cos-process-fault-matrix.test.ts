import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { mutateObjective, readObjective } from "../cos/objectives.js";
import { tellWork } from "../cos/steer.js";
import { projectDecisionOffer, resolveDecisionOfferChoice } from "../../conversation-view/decision-offer.js";
import { readCosObjectiveChat } from "../../conversation-view/cos-objective-chat.js";

const script = resolve(process.cwd(), "scripts/decision-fault-child.ts");
const previous = {
  flyd: process.env.FLYD_DIR, command: process.env.FLYD_COMMAND_DIR,
  bridge: process.env.FLYD_COS_BRIDGE, loop: process.env.FLYD_DECISION_LOOP,
};
const dirs: string[] = [];
afterEach(() => {
  if (previous.flyd === undefined) delete process.env.FLYD_DIR;
  else process.env.FLYD_DIR = previous.flyd;
  if (previous.command === undefined) delete process.env.FLYD_COMMAND_DIR;
  else process.env.FLYD_COMMAND_DIR = previous.command;
  if (previous.bridge === undefined) delete process.env.FLYD_COS_BRIDGE;
  else process.env.FLYD_COS_BRIDGE = previous.bridge;
  if (previous.loop === undefined) delete process.env.FLYD_DECISION_LOOP;
  else process.env.FLYD_DECISION_LOOP = previous.loop;
  for (const path of dirs.splice(0)) rmSync(path, { recursive: true, force: true });
});

const killPoints = [
  "before Objective intent", "after Objective creation", "after internal plan",
  "after uncommitted report intent", "after committed wait", "after report publication",
  "after exact answer receipt", "after terminal outcome",
] as const;
const disturbances = [
  "restart", "duplicate submission", "concurrent submitters", "source erasure",
  "project switch", "brief correction", "foreign client", "ambiguous provider",
] as const;

/**
 * 64 real OS-process death scenarios, not a renamed 64-cell pure-state test.
 * Source files and SQLite live on disk. All branches must reject a revoked,
 * stale or foreign action, and none is allowed to send an external effect.
 * This checks the local decision path; it is NOT a test of actual provider
 * idempotency, real Mac/iPhone rendering or actual external transactions.
 */
describe("CoS process-boundary decision recovery", () => {
  it("executes eight kill seams against eight adversarial state changes", async () => {
    let executed = 0;
    for (let point = 0; point < killPoints.length; point++) {
      for (let disturbance = 0; disturbance < disturbances.length; disturbance++) {
        const key = `fault-${point}-${disturbance}`;
        const dir = mkdtempSync(join(tmpdir(), "flyd-decision-fault-"));
        dirs.push(dir);
        process.env.FLYD_DIR = dir;
        process.env.FLYD_COMMAND_DIR = join(dir, "command");
        process.env.FLYD_COS_BRIDGE = "1";
        process.env.FLYD_DECISION_LOOP = "1";
        const child = spawnSync(process.execPath, ["--import", "tsx", script, String(point), key], {
          cwd: process.cwd(), encoding: "utf8", timeout: 15_000,
          env: { ...process.env, FLYD_DIR: dir, FLYD_COMMAND_DIR: join(dir, "command"),
            FLYD_COS_BRIDGE: "1", FLYD_DECISION_LOOP: "1" },
        });
        expect(child.error, `${key}: ${child.stderr?.slice(-500)}`).toBeUndefined();
        expect(child.signal, `${key}: worker should have died at the seam`).toBe("SIGKILL");
        const id = "obj-handoff-" + createHash("sha256").update(key).digest("hex").slice(0, 24);
        const original = readObjective(id);
        expect(Boolean(original), `${key}: durable Objective unexpectedly missing`).toBe(point > 0);
        const reportId = id + ":reviewed";
        const first = readCosObjectiveChat("window:12345678", undefined, "Fault A");
        const visibleBefore = first.filter(x => x.id === `cos:offer:${id}:${reportId}`);
        expect(visibleBefore.length, `${key}: duplicate source-owned cards`).toBeLessThanOrEqual(1);
        const decision = original ? projectDecisionOffer(original) : null;
        if (point < 4 || point >= 6) expect(decision?.canRespond ?? false).toBe(false);
        const oldAction = decision?.options[0]?.id;
        const oldRevision = original?.revision;
        const perturb = disturbances[disturbance]!;
        if (perturb === "source erasure") {
          const store = new IntelligenceEventStore();
          try { store.eraseSource("chat.cognition"); } finally { store.close(); }
          expect(readCosObjectiveChat("window:12345678", undefined, "Fault A")).toEqual([]);
          if (point >= 4 && point <= 5) {
            const denied = await tellWork({ objectiveId: id, expectedReportId: reportId,
              message: "Take it as it is", kind: "decision", submissionId: key + "-later" });
            expect(denied.delivered).toBe(false);
          }
        } else if (perturb === "project switch") {
          expect(readCosObjectiveChat("window:12345678", undefined, "Fault B")).toEqual([]);
        } else if (perturb === "foreign client") {
          expect(readCosObjectiveChat("window:FOREIGN", undefined, "Fault A")).toEqual([]);
        } else if (perturb === "brief correction" && original) {
          mutateObjective(id, current => current && ({
            ...current, briefRevision: (current.briefRevision ?? 0) + 1,
          }));
          expect(readCosObjectiveChat("window:12345678", undefined, "Fault A")).toEqual([]);
          if (oldAction && oldRevision !== undefined)
            expect(resolveDecisionOfferChoice(readObjective(id)!, decision!.presentationId,
              oldAction, oldRevision)).toBeNull();
        } else if (perturb === "ambiguous provider" && original?.waitingOn) {
          mutateObjective(id, current => current && ({
            ...current, waitingOn: { ...current.waitingOn!, kind: "unconfirmed",
              question: "A provider may have performed the effect; send again or drop?" },
          }));
          expect(projectDecisionOffer(readObjective(id)!)?.canRespond ?? false).toBe(false);
        } else if (original && oldAction && oldRevision !== undefined) {
          if (perturb === "duplicate submission" || perturb === "concurrent submitters") {
            const submit = (submissionId: string) => tellWork({ objectiveId: id,
              expectedReportId: reportId, message: "Take it as it is",
              kind: "decision", submissionId,
            });
            const replies = perturb === "concurrent submitters"
              ? await Promise.all([submit(key + "-first"), submit(key + "-second")])
              : [await submit(key + "-same"), await submit(key + "-same")];
            expect(replies.some(reply => reply.delivered)).toBe(true);
            const after = readObjective(id)!;
            expect(after.decisionReceipts?.filter(x => x.reportId === reportId).length).toBe(1);
          } else {
            const result = await tellWork({ objectiveId: id, expectedReportId: reportId,
              message: "Take it as it is", kind: "decision", submissionId: key + "-resume" });
            expect(result.delivered).toBe(true);
          }
          expect(projectDecisionOffer(readObjective(id)!)?.canRespond ?? false).toBe(false);
        }
        // Each source has one canonical identity, never a second objective or
        // new external-effect grant, even when restarted after SIGKILL.
        if (original) {
          const after = readObjective(id)!;
          expect(after.id).toBe(id);
          expect(after.decisionReceipts?.length ?? 0).toBeLessThanOrEqual(1);
        }
        executed++;
      }
    }
    expect(executed).toBe(64);
  }, 180_000);
});

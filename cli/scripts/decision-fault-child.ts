/**
 * Executed in a genuinely separate OS process by the process-fault matrix.
 * The caller supplies an isolated FLYD_DIR and FLYD_COMMAND_DIR. The worker
 * deliberately dies by SIGKILL at one of eight DURABLE source seams.
 * There are no model calls, emails, payment effects or real personal sources.
 */
import { createHash } from "node:crypto";
import { IntelligenceEventStore } from "../src/intelligence/event-store.js";
import { openObjective, mutateObjective } from "../src/command/cos/objectives.js";
import { tellWork } from "../src/command/cos/steer.js";

const seam = Number(process.argv[2]);
const caseKey = process.argv[3];
if (!Number.isInteger(seam) || seam < 0 || seam > 7 ||
    !caseKey || !/^[a-z0-9_-]{1,70}$/.test(caseKey) ||
    !process.env.FLYD_DIR || !process.env.FLYD_COMMAND_DIR) process.exit(64);
const id = "obj-handoff-" + createHash("sha256").update(caseKey).digest("hex").slice(0, 24);
const die = (point: number) => {
  if (seam === point) process.kill(process.pid, "SIGKILL");
};
die(0);
new IntelligenceEventStore().close();
const obj = openObjective({
  words: "Decide how to handle a bounded shortfall", flydNotes: "",
  origin: { surface: "chat", sessionId: "window:12345678" },
  project: { name: "Fault A" },
}, undefined, new Date("2026-12-12T00:00:00.000Z"), caseKey);
if (obj.id !== id) process.exit(65);
die(1);
mutateObjective(id, current => current && ({
  ...current, status: "working", briefRevision: 0,
  brief: { team: "coding", outcome: "bounded result", doneWhen: ["reviewed"],
    decisions: { comesBack: [], settledByPolicy: [] } },
  plan: [{ key: "r1", team: "coding", outcome: "bounded result", doneWhen: ["reviewed"],
    attempt: 1, validFor: 0, state: "failed", failure: "shortfall" }],
}));
die(2);
const reportId = id + ":reviewed";
mutateObjective(id, current => current && ({
  ...current, status: "needs_george",
  waitingOn: { reportId, kind: "accept", question: "Take the short result as-is?",
    briefRevision: 0, at: new Date().toISOString() },
  pendingReport: { id: reportId, token: "fixture", at: new Date().toISOString() },
}));
die(3);
mutateObjective(id, current => current && ({
  ...current, pendingReport: { ...current.pendingReport!, committedWait: true },
}));
die(4);
mutateObjective(id, current => current && ({
  ...current, pendingReport: undefined, reportIds: [reportId],
}));
die(5);
const accepted = await tellWork({ objectiveId: id, expectedReportId: reportId,
  message: "Take it as it is", kind: "decision",
  submissionId: caseKey + "-accept" });
if (!accepted.delivered) process.exit(66);
die(6);
mutateObjective(id, current => current && ({
  ...current, status: "done",
  finalOutcome: { reportId, briefRevision: 0, state: "accepted_as_is",
    at: new Date().toISOString() },
}));
die(7);

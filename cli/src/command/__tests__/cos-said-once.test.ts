import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { readDeferredAnswers } from "../../conversation-view/deferred-answer.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import type { Dispatch } from "../cos/dispatch.js";
import { openObjective } from "../cos/objectives.js";
import { cosTick, type CosTickDeps } from "../cos/tick.js";
import { createDomainRun, updateDomainRun } from "../store.js";

const asked = "why aren't you also chatting to the librarian about this?";
const found = `They stopped on 7 December after a short answer was parked. ${"Apple's data says the app supports this phone but not why it will not install. ".repeat(6)}`;

it("answers short work once: the answer, what is missing, and the report link", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flyd-once-"));
  vi.stubEnv("FLYD_COMMAND_DIR", join(dir, "command"));
  const store = new IntelligenceEventStore({ path: join(dir, "events.sqlite") });
  try {
    openObjective({ words: asked, flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" } });
    let runId = "";
    const dispatch: Dispatch = async (objective, brief, requestId) => {
      const at = new Date().toISOString();
      runId = requestId;
      createDomainRun({ id: requestId, owner: "Librarian", status: "working", createdAt: at, updatedAt: at, transport: { kind: "native", requestId }, request: { id: requestId, domain: "knowledge", originalMessage: objective.words, intendedOutcome: brief.outcome, doneWhen: brief.doneWhen, createdAt: at, objectiveId: objective.id } });
      return { ref: requestId };
    };
    const deps: CosTickDeps = { store, dispatch, answerDir: join(dir, "deferred-answers"), say: async () => {}, send: (async ({ run }) => ({ delivered: true, run })) as CosTickDeps["send"], complete: async (prompt) =>
      prompt.includes("check the finished result") ? JSON.stringify({ met: false, missing: "" })
        : prompt.startsWith("Answer George") ? JSON.stringify({ answer: "They have not resumed since 7 December." })
          : JSON.stringify({ team: "knowledge", outcome: "Say why the follow-up stopped", done_when: ["cause named"] }) };
    for (let pass = 0; pass < 8 && !readDeferredAnswers(join(dir, "deferred-answers")).length; pass++) {
      await cosTick(deps);
      if (runId) updateDomainRun(runId, (run) => ({ ...run, status: "completed", result: { format: "structured", brief: found, detailedReport: "", decisionsMade: [], unresolvedQuestions: [], risks: [], evidence: [], artifacts: [], specialistOutputs: [], raw: [], informationLossRisk: "low" } }));
    }
    const [answer] = readDeferredAnswers(join(dir, "deferred-answers"));
    expect(answer!.text.split("\n\n")).toEqual(["They have not resumed since 7 December.", expect.stringMatching(/^\[.*\]\(.*\)$/), "This only partly answers it."]);
  } finally {
    store.close();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});

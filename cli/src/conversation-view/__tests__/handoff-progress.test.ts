import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { mutateObjective, openObjective } from "../../command/cos/objectives.js";
import { createDomainRun } from "../../command/store.js";
import { FlydDesk } from "../flyd-desk.js";

const asked = "make the footer on the site line up properly";

it("keeps the line under his question on the worker's latest step while handed-off work runs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flyd-handoff-"));
  const home = join(dir, "firstmate");
  vi.stubEnv("FLYD_COMMAND_DIR", join(dir, "command"));
  vi.stubEnv("FLYD_FIRSTMATE_HOME", home);
  let clock = Date.now();
  const time = vi.spyOn(Date, "now").mockImplementation(() => clock);
  try {
    mkdirSync(join(home, "state"), { recursive: true });
    mkdirSync(join(home, "data", "footer"), { recursive: true });
    let id = "";
    const desk = new FlydDesk({ dir: join(dir, "asks"), answer: async (_question, _history, _step, turn) => {
      id = openObjective({ words: asked, flydNotes: "", answerTurn: true, origin: { surface: "chat", sessionId: turn!.source.sessionId, turnId: turn!.source.turnId } }).id;
      return { deferred: true };
    } });
    desk.ask(asked, [], "window:abcdefgh");
    await new Promise((resolve) => setImmediate(resolve));
    const at = new Date().toISOString();
    createDomainRun({ id: "run-footer-1", owner: "FirstMate", status: "working", createdAt: at, updatedAt: at, transport: { kind: "firstmate", requestId: "run-footer-1" }, request: { id: "run-footer-1", domain: "coding", originalMessage: asked, intendedOutcome: "Line up the footer", doneWhen: ["aligned"], createdAt: at, objectiveId: id } });
    mutateObjective(id, (current) => current && { ...current, status: "working", plan: [{ key: "r1", team: "coding", outcome: "Line up the footer", doneWhen: ["aligned"], state: "dispatched", attempt: 1, ref: "run-footer-1", validFor: 0 }] });
    writeFileSync(join(home, "data", "footer", "brief.md"), `## Captain's intent\n${asked}\n`);
    writeFileSync(join(home, "state", "footer.meta"), "harness=codex\n");
    const line = (note: string) => {
      writeFileSync(join(home, "state", "footer.status"), `working: ${note}\n`);
      clock += 5_000;
      return desk.exchanges("window:abcdefgh")[0]!.status;
    };
    expect(line("Reading the footer styles")).toEqual({ text: "Coding: reading the footer styles", state: "working" });
    expect(line("Checking it on a narrow screen")).toEqual({ text: "Coding: checking it on a narrow screen", state: "working" });
  } finally {
    time.mockRestore();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});

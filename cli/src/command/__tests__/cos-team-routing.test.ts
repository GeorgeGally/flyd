import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { intakeObjective } from "../cos/intake.js";
import { flydRepository } from "../cos/routing.js";
import { listObjectives, mutateObjective, openObjective } from "../cos/objectives.js";
import type { CosBrief, Objective } from "../cos/types.js";
import type { DomainId } from "../types.js";
import { runAssistantTool } from "../../runtime/assistant-tools.js";

// Requests from the Switchboard that reached the wrong team: intake's model lacked Flyd's folder.
// The prompt it receives is the contract here; the team it returns is its own.

const SESSION = "view:window:45467b5cd1ca5e76500967d3cabc8e62";
const SWEEP = "do a security sweep of cap5. is it secure and safe";
const reply = (team: DomainId, root?: string) => JSON.stringify({
  team, outcome: "As the model wrote it.", done_when: ["as written"], ...(root ? { project: { name: "p", root } } : {}),
});

describe("intake gives the model Flyd's folder and keeps its choice", () => {
  let home: string;
  let cap5: string;
  const flyd = flydRepository()!.root;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "flyd-cos-team-"));
    cap5 = join(home, "cap5");
    mkdirSync(join(cap5, ".git"), { recursive: true });
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    process.env.FLYD_PROJECT_ATTEMPTS = "0";
    vi.stubEnv("FLYD_COS", "1");
  });
  afterEach(() => {
    delete process.env.FLYD_COMMAND_DIR;
    delete process.env.FLYD_PROJECT_ATTEMPTS;
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  const ask = (words: string, sessionId = SESSION) => openObjective({ words, flydNotes: "", origin: { surface: "chat", sessionId }, general: true });
  const earlier = (words: string, root: string, change: Partial<Objective> = {}, sessionId = SESSION) => {
    const { id } = ask(words, sessionId);
    const brief: CosBrief = { team: "coding", outcome: "o", doneWhen: ["d"], project: { name: "p", root }, decisions: { comesBack: [], settledByPolicy: [] } };
    mutateObjective(id, (current) => current && ({ ...current, status: "done", brief, ...change }));
  };
  const intake = async (words: string, answer = reply("life")) => {
    let prompt = "";
    const result = await intakeObjective(ask(words), async (sent) => { prompt = sent; return answer; }, {});
    return { prompt, result };
  };

  it("states that work on Flyd itself is coding work in Flyd's repository", async () => {
    const { prompt } = await intake("under every of your messages, should be small text that updates whats going on");
    expect(prompt).toContain(`Flyd's own repository is ${flyd}. Work that changes Flyd's own screen, messages, behaviour or code is coding work in that folder`);
  });

  it("tells the model to follow recent work only when his message refers back to it", async () => {
    earlier(SWEEP, cap5);
    let prompt = "";
    await intakeObjective(ask("complete the security fixes"), async (sent) => { prompt = sent; return reply("life"); }, { recent: [`- “${SWEEP}” (done, coding)`] });
    expect(prompt).toContain("follow it only when his message refers back to it");
    expect(prompt).toContain(SWEEP);
  });

  it("never rewrites the team the model returns", async () => {
    earlier(SWEEP, cap5);
    for (const team of ["life", "knowledge"] as const) {
      const { result } = await intake("complete the security fixes", reply(team));
      expect(result).toMatchObject({ team, outcome: "As the model wrote it.", assumptions: ["as written"] });
    }
  });

  it("lets the model's choice of Flyd beat a working-directory project, not one he chose", async () => {
    const status = "your messages should show small status updates below them";
    const handOff = async (context: Parameters<typeof runAssistantTool>[2]) => {
      const before = new Set(listObjectives().map((objective) => objective.id));
      expect(await runAssistantTool("hand_off", { words: status }, { userMessage: status, ...context })).toContain("Work recorded");
      const opened = listObjectives().find((objective) => !before.has(objective.id))!;
      return intakeObjective(opened, async () => reply("coding", flyd), {});
    };
    const situation = { project: "cap5", projectRoot: cap5 } as NonNullable<NonNullable<Parameters<typeof runAssistantTool>[2]>["situation"]>;
    expect(await handOff({ situation })).toMatchObject({ team: "coding", project: { root: flyd } });
    expect(await handOff({ situation, chatScope: { project: "cap5" } })).toMatchObject({ team: "coding", project: { root: cap5 } });
  });
});

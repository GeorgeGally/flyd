import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flydRepository, intakeObjective } from "../cos/intake.js";
import { mutateObjective, openObjective } from "../cos/objectives.js";
import type { CosBrief, Objective } from "../cos/types.js";
import type { DomainId } from "../types.js";

// Requests from the Switchboard that reached the wrong team: intake's model lacked Flyd's folder and the thread
// they followed. The prompt it receives is the contract here; the team it returns is its own.

const SESSION = "view:window:45467b5cd1ca5e76500967d3cabc8e62";
const SWEEP = "do a security sweep of cap5. is it secure and safe";
const reply = (team: DomainId, root?: string) => JSON.stringify({
  team, outcome: "As the model wrote it.", done_when: ["as written"], ...(root ? { project: { name: "p", root } } : {}),
});

describe("intake gives the model Flyd's folder and the chat's thread", () => {
  let home: string;
  let cap5: string;
  const flyd = flydRepository()!.root;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "flyd-cos-team-"));
    cap5 = join(home, "cap5");
    mkdirSync(join(cap5, ".git"), { recursive: true });
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    process.env.FLYD_PROJECT_ATTEMPTS = "0";
  });
  afterEach(() => {
    delete process.env.FLYD_COMMAND_DIR;
    delete process.env.FLYD_PROJECT_ATTEMPTS;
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

  it("shows the CapFive sweep's team and folder to “complete the security fixes”", async () => {
    earlier(SWEEP, cap5);
    const { prompt } = await intake("complete the security fixes");
    expect(prompt).toContain(`The last thing he asked in this chat: “${SWEEP}” (coding team, folder ${cap5})`);
  });

  it("shows the Liesel board request to “nothing to do with pierre. this is for flyd design”", async () => {
    const board = "where’s the inbuilt liesel board for the bottom chat text input design i asked for";
    earlier(board, flyd);
    const { prompt } = await intake("nothing to do with pierre. this is for flyd design");
    expect(prompt).toContain(`“${board}” (coding team, folder ${flyd})`);
  });

  it("omits requests from another chat, cancelled ones and ones over a day old", async () => {
    earlier(SWEEP, cap5, {}, "view:window:other");
    earlier(SWEEP, cap5, { status: "cancelled" });
    earlier(SWEEP, cap5, { createdAt: new Date(Date.now() - 25 * 60 * 60_000).toISOString() });
    const { prompt } = await intake("complete the security fixes");
    expect(prompt).not.toContain("The last thing he asked in this chat");
  });

  it("never rewrites the team the model returns", async () => {
    earlier(SWEEP, cap5);
    for (const team of ["life", "knowledge"] as const) {
      const { result } = await intake("complete the security fixes", reply(team));
      expect(result).toMatchObject({ team, outcome: "As the model wrote it.", doneWhen: ["as written"] });
    }
  });

  it("keeps Flyd's folder when the model chooses it, though his words also point back at another project", async () => {
    earlier(SWEEP, cap5);
    const { result } = await intake("nothing to do with pierre. this is for flyd design", reply("coding", flyd));
    expect(result).toMatchObject({ team: "coding", project: { root: flyd } });
  });
});

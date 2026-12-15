import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Objective } from "../../command/cos/types.js";
import { createDomainRun, readDomainRun } from "../../command/store.js";
import type { DomainRun } from "../../command/types.js";
import { rememberRunModels, withRunModels } from "../run-models.js";
import { switchboard } from "../switchboard.js";

// Intent: each Switchboard row names the model that was recorded as doing the work, never a configured default.

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-board-models-"));
  mkdirSync(join(home, "state"), { recursive: true });
  mkdirSync(join(home, "data"), { recursive: true });
  vi.stubEnv("FLYD_DIR", join(home, "flyd"));
  vi.stubEnv("FLYD_COMMAND_DIR", join(home, "command"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const now = Date.now();
const at = new Date(now - 60_000).toISOString();

function objective(runs: string[]): Objective {
  return { id: "obj-1", revision: 1, createdAt: at, updatedAt: at, origin: { surface: "view" }, words: "clear the chat window",
    flydNotes: "", contextRefs: [], status: "working", runs, reportIds: [] } as unknown as Objective;
}

function run(id: string, task: string): DomainRun {
  return { id, owner: "FirstMate", status: "working", createdAt: at, updatedAt: at,
    transport: { kind: "firstmate", requestId: id },
    request: { id, domain: "coding", originalMessage: "do it", intendedOutcome: "do it", doneWhen: [], createdAt: at, contextRefs: [`task:${task}`] } };
}

const meta = (task: string, lines: string) => writeFileSync(join(home, "state", `${task}.meta`), lines);
const row = (runs: DomainRun[], ids = runs.map((item) => item.id), jobs: Parameters<typeof switchboard>[3] = []) =>
  switchboard([objective(ids)], runs, now, jobs, () => false).requests[0]!;

describe("the model on a Switchboard row", () => {
  it("names the model the task's own metadata records", () => {
    meta("fix-it", "harness=claude\nmodel=claude-sonnet-5-5\n");
    const shown = row(withRunModels([run("domain-1", "fix-it")], home));
    expect(shown.model).toBe("Claude Sonnet 5.5");
    expect(shown.facts).toContain("Model: Claude Sonnet 5.5.");
  });

  it("says when the model ran through OpenCode", () => {
    meta("a", "harness=opencode\nmodel=openai/gpt-6-luna\n");
    meta("b", "harness=opencode\nmodel=opencode-go/deepseek-v4.1-flash\n");
    meta("c", "harness=opencode\nmodel=default\n");
    expect(row(withRunModels([run("domain-1", "a")], home)).model).toBe("GPT-6 Luna via OpenCode");
    expect(row(withRunModels([run("domain-1", "b")], home)).model).toBe("DeepSeek V4.1 Flash via OpenCode");
    expect(row(withRunModels([run("domain-1", "c")], home)).model).toBe("model not recorded, ran in OpenCode");
  });

  it("says the model is not recorded for a default, a cleaned-up task and an earlier attempt's model", () => {
    meta("old", "harness=claude\nmodel=opus\n");
    meta("new", "harness=codex\nmodel=default\n");
    const runs = withRunModels([run("domain-1", "old"), run("domain-2", "new")], home);
    const shown = row(runs);
    expect(shown.model).toBe("model not recorded");
    expect(shown.facts).toContain("Model not recorded.");
    expect(row(withRunModels([run("domain-1", "gone")], home)).model).toBe("model not recorded");
  });

  it("shows none for a request never sent to a team", () => {
    expect(row([]).model).toBe("");
  });

  it("names the models a background job and a run's specialists recorded", () => {
    const jobs = [{ id: "j1", status: "ok", model: "anthropic:claude-sonnet-5-5" }, { id: "j2", status: "ok", model: "openai:gpt-5.6-luna" }, { id: "j3", status: "ok" }];
    expect(row([], ["job:j1"], jobs).model).toBe("Claude Sonnet 5.5");
    expect(row([], ["job:j3"], jobs).model).toBe("model not recorded");
    const librarian = { ...run("domain-1", "none"), specialists: [{ role: "Retriever", jobId: "j1" }, { role: "Researcher", jobId: "j2" }, { role: "Fact Checker", jobId: "j3" }] };
    expect(row([librarian], ["domain-1"], jobs).model).toBe("Claude Sonnet 5.5 and GPT-5.6 Luna");
  });

  it("keeps what it read after FirstMate cleans the task up", () => {
    createDomainRun(run("domain-1", "fix-it"));
    meta("fix-it", "harness=claude\nmodel=opus\n");
    rememberRunModels(new Map(), { home });
    rmSync(join(home, "state", "fix-it.meta"));
    rememberRunModels(new Map(), { home });
    expect(row(withRunModels([readDomainRun("domain-1")!], home)).model).toBe("Claude Opus");
  });

  it("still names a cleaned-up task's model beside the ones FirstMate still records", () => {
    createDomainRun({ ...run("domain-1", "a"), request: { ...run("domain-1", "a").request, contextRefs: ["task:a", "task:b"] } });
    meta("a", "harness=claude\nmodel=opus\n");
    meta("b", "harness=codex\nmodel=gpt-5.6-luna\n");
    rememberRunModels(new Map(), { home });
    rmSync(join(home, "state", "a.meta"));
    expect(row(withRunModels([readDomainRun("domain-1")!], home)).model).toBe("Claude Opus and GPT-5.6 Luna");
    rememberRunModels(new Map(), { home });
    expect(row([readDomainRun("domain-1")!]).model).toBe("Claude Opus and GPT-5.6 Luna");
  });
});

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { georgeInbox } from "../../runtime/agenda.js";
import { setModelRouting } from "../../runtime/model-routing.js";
import { crewClaudeArgs, sessionModel, MAX_CREW_ATTEMPTS, REVIEW_SHORT_FAILURE, MAX_NO_PROGRESS_ITERATIONS, blockedBy, checkCommand, cleanupCrewWorktree, completeBaseline, runCheckCommand, crewBrief, crewBackupModels, discardCrewTask, nextBackupModel, dispatchCrewTask, failureSignatures, landCrewTask, lastSummary, onlyPreExistingFailures, listTasks, plainOutcome, providerFailure, readTask, superviseCrew, pruneCrewTasks, saveTask, scrubErasedTasks } from "../crew.js";

let home: string;
let repo: string;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-crew-"));
  process.env.FLYD_CREW_DIR = join(home, "crew");
  process.env.FLYD_CREW_WORKTREES = join(home, "worktrees");
  process.env.FLYD_AGENDA_DIR = join(home, "agenda");
  // Refusals fail outright unless a test asks for the switch to a backup model.
  setModelRouting(null);
  repo = join(home, "app");
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git(repo, "config", "user.email", "t@t.test");
  git(repo, "config", "user.name", "Test");
  writeFileSync(join(repo, "README.md"), "# app\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
});
afterEach(() => {
  setModelRouting(null);
  rmSync(home, { recursive: true, force: true });
});

/** A fake crewmate: commits a change in its worktree and logs OpenCode-style JSON events. */
function fakeCrewmate(commit = true) {
  return vi.fn((task: { worktree: string; log: string }, _brief: string) => {
    if (commit) {
      writeFileSync(join(task.worktree, "feature.txt"), "done\n");
      git(task.worktree, "add", ".");
      git(task.worktree, "commit", "-qm", "feat: add feature");
    }
    writeFileSync(task.log, `${JSON.stringify({ type: "text", part: { type: "text", text: "Added feature.txt; README unchanged." } })}\n`);
    return 424242;
  });
}

describe("crew", () => {
  it("dispatches a crewmate into its own worktree and branch with a brief", async () => {
    const launch = fakeCrewmate();
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch });
    expect(task).toMatchObject({ status: "running", baseBranch: "main", pid: 424242, source: "chat" });
    expect(task.branch).toMatch(/^flyd\/add-a-feature-file-/);
    expect(existsSync(join(task.worktree, "README.md"))).toBe(true);
    const brief = launch.mock.calls[0][1] as string;
    expect(brief).toContain("Add a feature file");
    expect(brief).toContain("Never push");
    expect(git(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
  });

  it("verifies a finished crewmate, reports it, and lands it only when asked", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    const notify = vi.fn(async () => {});
    const runCommand = vi.fn(async () => ({ ok: true, output: "all good" }));
    const [done] = await superviseCrew({ alive: () => false, runCommand, notify });
    expect(done).toMatchObject({ status: "ready", commits: 1, summary: "Added feature.txt; README unchanged." });
    expect(done.diffStat).toContain("1 file changed");
    expect(runCommand).toHaveBeenCalledWith("git diff --check", task.worktree);
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringMatching(/is done and tested\. Say \/land to merge it in\.$/), "deliverable");
    expect(existsSync(join(repo, "feature.txt"))).toBe(false);

    const landed = await landCrewTask(task.id);
    expect(landed.status).toBe("landed");
    expect(readFileSync(join(repo, "feature.txt"), "utf8")).toBe("done\n");
    expect(existsSync(task.worktree)).toBe(false);
  });

  it("leaves an objective-owned result for the Chief of Staff to report", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", objectiveId: "obj-example", launch: fakeCrewmate() });
    const notify = vi.fn(async () => {});
    const [done] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "all good" }), notify });
    expect(done).toMatchObject({ status: "ready", objectiveId: "obj-example" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("fails a crewmate that committed nothing or whose checks fail, and never lands it", async () => {
    await dispatchCrewTask({ repo, outcome: "Do nothing", launch: fakeCrewmate(false) });
    const notify = vi.fn(async () => undefined);
    const [idle] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify });
    expect(idle).toMatchObject({ status: "failed", reason: "no_progress", failure: "no progress: no files changed" });
    expect(notify).toHaveBeenCalledWith("Flyd", "Do nothing is blocked: it finished without changing any files. Tell me whether to try another way or drop it.", "blocker");
    await expect(landCrewTask(idle.id)).rejects.toThrow("not ready to land");

    await dispatchCrewTask({ repo, outcome: "Break the tests", launch: fakeCrewmate() });
    const [broken] = await superviseCrew({ alive: () => false, runCommand: async (command) => ({ ok: command !== "git diff --check", output: "boom" }), notify });
    expect(broken.failure).toBe("verification failed: git diff --check");
    expect(notify).toHaveBeenLastCalledWith("Flyd", "Break the tests is blocked: its tests failed. Tell me whether to try another way or drop it.", "blocker");
  });

  it("counts a task notified only when the Mac took its notice, and tries an undelivered one again", async () => {
    await dispatchCrewTask({ repo, outcome: "Do nothing", launch: fakeCrewmate(false) });
    const outcomes = ["undelivered", "shown"] as const;
    const notify = vi.fn(async () => outcomes[notify.mock.calls.length - 1]);
    const [idle] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(readTask(idle!.id)).toMatchObject({ status: "failed", notified: false, notifyTries: 1 });
    // The next pass says it again; this time the Mac took it, and it is never said a third time.
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify });
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify });
    expect(notify).toHaveBeenCalledTimes(2);
    expect(readTask(idle!.id)?.notified).toBe(true);
    expect(readTask(idle!.id)?.notifyTries).toBeUndefined();
  });

  it("says the provider ran out of credit when that, not a test, is what the run recorded", async () => {
    const launch = vi.fn((task: { log: string }) => {
      writeFileSync(task.log, `${JSON.stringify({ type: "error", timestamp: 1, error: { type: "provider.quota", message: "This request requires more credits, or fewer max_tokens. You requested up to 256000 tokens, but can only afford 49.", status: 402 } })}\n`);
      return 424242;
    });
    await dispatchCrewTask({ repo, outcome: "Checkpoint and requeue the background jobs", launch });
    const notify = vi.fn(async (_title: string, _message: string, _kind?: string) => undefined);
    const [failed] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify });
    expect(failed).toMatchObject({ status: "failed", verification: [] });
    expect(failed.failure).toMatch(/^provider error: This request requires more credits/);
    const reason = blockedBy(failed);
    expect(reason).toMatch(/provider/i);
    expect(reason).not.toMatch(/tests failed/i);
    expect(reason).not.toMatch(/\bcrew(?:mates?)?\b/i);
    const said = notify.mock.calls[0]?.[1];
    expect(said).toBe(`${plainOutcome(failed)} is blocked: ${reason}. Tell me whether to try another way or drop it.`);
    expect(said).not.toMatch(/tests failed|\bcrew(?:mates?)?\b/i);
  });

  it("leads with the provider's cause when partial work hit the credit wall and then failed its tests", async () => {
    const launch = vi.fn((task: { worktree: string; log: string }) => {
      writeFileSync(join(task.worktree, "partial.txt"), "half done\n");
      git(task.worktree, "add", ".");
      git(task.worktree, "commit", "-qm", "wip: partial");
      writeFileSync(task.log, [
        JSON.stringify({ type: "text", part: { type: "text", text: "Started on the checkpointing." } }),
        JSON.stringify({ type: "error", timestamp: 2, error: { type: "provider.quota", message: "This request requires more credits, or fewer max_tokens. You requested up to 256000 tokens, but can only afford 49.", status: 402 } }),
      ].join("\n") + "\n");
      return 424242;
    });
    await dispatchCrewTask({ repo, outcome: "Checkpoint and requeue the background jobs", launch });
    const notify = vi.fn(async (_title: string, _message: string, _kind?: string) => undefined);
    const [failed] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: false, output: "2 failing" }), notify });
    expect(failed).toMatchObject({ status: "failed", commits: 1 });
    expect(failed.verification?.some((step) => !step.ok)).toBe(true);
    const reason = blockedBy(failed);
    expect(reason.startsWith("the model provider was out of credit")).toBe(true);
    expect(reason.indexOf("provider")).toBeLessThan(reason.indexOf("tests"));
    expect(notify.mock.calls[0]?.[1]).toBe(`${plainOutcome(failed)} is blocked: ${reason}. Tell me whether to try another way or drop it.`);
  });

  it("does not blame the provider for an error the run recovered from", async () => {
    const launch = vi.fn((task: { log: string }) => {
      writeFileSync(task.log, [
        JSON.stringify({ type: "error", timestamp: 1, error: { type: "provider.quota", message: "Rate limited", status: 429 } }),
        JSON.stringify({ type: "text", part: { type: "text", text: "Retried and looked around; nothing to change." } }),
      ].join("\n") + "\n");
      return 424242;
    });
    await dispatchCrewTask({ repo, outcome: "Look for a change", launch });
    const [failed] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) });
    expect(failed.failure).toBe("no progress: no files changed");
    expect(blockedBy(failed)).toBe("it finished without changing any files");
  });

  it("passes a check whose only failures were already failing on the base commit, and still fails a new one", async () => {
    const old = " FAIL  src/db.integration.test.ts > PostgresRunStore > parks\n";
    const added = " FAIL  src/feature.test.ts > feature > works\n";
    // On the base commit the suite is already red; the branch adds feature.txt.
    const suite = (cwd: string, extra: string) => existsSync(join(cwd, "feature.txt")) ? old + extra : old;
    writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { test: "vitest run" } }));
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "suite");
    const added_task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    // Installed dependencies are untracked files; they must not block the baseline run.
    writeFileSync(join(added_task.worktree, "node_modules"), "linked deps\n");
    const [clean] = await superviseCrew({ alive: () => false, runCommand: async (command, cwd) => command === "git diff --check" ? { ok: true, output: "" } : { ok: false, output: suite(cwd, "") } });
    expect(clean.status).toBe("ready");
    expect(clean.verification?.some((step) => step.preExisting)).toBe(true);
    expect(git(clean.worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe(clean.branch);

    await dispatchCrewTask({ repo, outcome: "Break a test", launch: fakeCrewmate() });
    const [broken] = await superviseCrew({ alive: () => false, runCommand: async (command, cwd) => command === "git diff --check" ? { ok: true, output: "" } : { ok: false, output: suite(cwd, added) } });
    expect(broken.status).toBe("failed");
    expect(broken.failure).toMatch(/^verification failed: /);
  });

  it("never deletes a branch with commits because its worktree went missing, and re-checks it from a restored worktree", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    git(repo, "worktree", "remove", "--force", task.worktree);
    const [checked] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) });
    expect(checked).toMatchObject({ status: "ready", commits: 1 });
    expect(existsSync(join(task.worktree, "feature.txt"))).toBe(true);

    const second = await dispatchCrewTask({ repo, outcome: "Break it", launch: fakeCrewmate() });
    git(repo, "worktree", "remove", "--force", second.worktree);
    const [broken] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: false, output: "boom" }) });
    expect(broken.status).toBe("failed");
    expect(git(repo, "branch", "--list", second.branch)).not.toBe("");
  });

  it("runs checks under Core's own node, ahead of whatever the login shell would find", () => {
    const line = checkCommand("npm test", "/opt/node 22/bin");
    expect(line).toBe('export PATH="/opt/node 22/bin":"$PATH"; npm test');
    expect(execFileSync("/bin/bash", ["-c", checkCommand("command -v node")], { encoding: "utf8" }).trim()).toBe(process.execPath);
  });

  it("a timed-out check takes its whole process tree with it", async () => {
    const marker = join(home, "child.pid");
    const result = await runCheckCommand(`(sleep 30 & echo $! > ${marker}; wait)`, home, 500);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("timed out");
    await new Promise((resolve) => setTimeout(resolve, 200));
    const child = Number(readFileSync(marker, "utf8"));
    expect(() => process.kill(child, 0)).toThrow();
  });

  it("runs one supervise pass at a time and skips while another live process holds it", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    const lock = join(process.env.FLYD_CREW_DIR!, "supervise.lock");
    const sleeper = spawn("sleep", ["30"]);
    writeFileSync(lock, String(sleeper.pid));
    expect(await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) })).toEqual([]);
    sleeper.kill();
    await new Promise((resolve) => sleeper.on("exit", resolve));
    const [done] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) });
    expect(done.status).toBe("ready");
    expect(existsSync(lock)).toBe(false);
  });

  it("caches only a baseline that finished on a calm machine", () => {
    expect(completeBaseline(" FAIL  src/a.test.ts > A\n Test Files  1 failed | 9 passed (10)")).toBe(true);
    expect(completeBaseline(" RUN  v4.1.10 /x\nCommand failed: npm test")).toBe(false);
    expect(completeBaseline(" RUN  v4.1.10 /x\n\n\ncheck timed out after 15 min")).toBe(false);
    expect(completeBaseline(" Test Files  9 failed\n" + "Error: Test timed out in 5000ms.\n".repeat(6))).toBe(false);
  });

  it("reads vitest and tsc failures as stable signatures and never treats unreadable output as clean", () => {
    expect([...failureSignatures("\u001b[31m FAIL \u001b[39m src/a.test.ts > A > b\nsrc/x.ts(12,5): error TS2554: Expected 1 arguments.")])
      .toEqual(["FAIL src/a.test.ts > A > b", "src/x.ts TS2554 Expected 1 arguments."]);
    expect(onlyPreExistingFailures("src/x.ts(40,1): error TS2554: Expected 1 arguments.", "src/x.ts(12,5): error TS2554: Expected 1 arguments.")).toBe(true);
    expect(onlyPreExistingFailures("Segmentation fault", "Segmentation fault")).toBe(false);
  });

  it("moves a refused crewmate onto the next backup model in the same worktree, and only George's last resort fails", async () => {
    setModelRouting({ jobs: { crew: [{ provider: "claude", model: "default" }, { provider: "cursor", model: "auto" }] } });
    const refuse = (launched: { log: string }) => {
      writeFileSync(launched.log, `${JSON.stringify({ type: "error", error: { name: "APIError", data: { message: "Insufficient credits", statusCode: 402 } } })}\n`, { flag: "a" });
      return 424242;
    };
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: vi.fn(refuse) });
    const launch = vi.fn((_task: { model?: string; log: string }, _brief: string) => refuse(_task));
    const notify = vi.fn(async () => undefined);
    const [moved] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify, launch });
    expect(moved).toMatchObject({ status: "running", model: "cursor/auto", triedModels: [task.model], pid: 424242 });
    expect(launch.mock.calls[0][1]).toContain("cut off by its model provider");
    expect(existsSync(task.worktree)).toBe(true);
    expect(notify).not.toHaveBeenCalled();

    // Cursor refuses too: nothing left to try, so George hears it's blocked.
    const [failed] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify, launch });
    expect(failed).toMatchObject({ status: "failed", model: "cursor/auto", failure: "provider error: Insufficient credits" });
    expect(launch).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("reads the backup list: none by default, the crew job's later entries in order", () => {
    expect(crewBackupModels()).toEqual([]);
    setModelRouting({ jobs: { crew: [{ provider: "claude", model: "default" }, { provider: "claude", model: "opus" }, { provider: "cursor", model: "auto" }] } });
    expect(nextBackupModel({ model: "claude/default" } as never)).toBe("claude/opus");
    expect(nextBackupModel({ model: "cursor/auto", triedModels: ["claude/default", "claude/opus"] } as never)).toBeUndefined();
  });

  it("reads a Cursor log: its last words and a refused result", () => {
    const log = join(home, "cursor.log");
    writeFileSync(log, [
      JSON.stringify({ type: "system", subtype: "init", model: "Auto" }),
      JSON.stringify({ type: "tool_call", subtype: "completed", call_id: "1" }),
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Added the feature file and ran the tests." }] } }),
      "",
    ].join("\n"));
    expect(lastSummary(log)).toBe("Added the feature file and ran the tests.");
    expect(providerFailure(log)).toBeUndefined();
    writeFileSync(log, `${JSON.stringify({ type: "result", subtype: "error", is_error: true, result: "You've hit your usage limit" })}\n`, { flag: "a" });
    expect(providerFailure(log)).toBe("You've hit your usage limit");
  });

  it("records a provider refusal as the failure, says it plainly to George, and clears the empty worktree", async () => {
    const task = await dispatchCrewTask({
      repo,
      outcome: "Add a feature file",
      launch: vi.fn((launched: { log: string }) => {
        writeFileSync(launched.log, [
          JSON.stringify({ type: "step_start", part: { type: "step-start" } }),
          JSON.stringify({ type: "error", error: { name: "APIError", data: { message: "Insufficient credits. Add more at openrouter.ai/settings/credits", statusCode: 402 } } }),
          "",
        ].join("\n"));
        return 424242;
      }),
    });
    const notify = vi.fn(async () => undefined);
    const [failed] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }), notify });
    expect(failed).toMatchObject({ status: "failed", failure: "provider error: Insufficient credits. Add more at openrouter.ai/settings/credits", worktreeRemoved: true });
    expect(notify).toHaveBeenCalledWith("Flyd", "Add a feature file is blocked: the model provider was out of credit for the tokens it asked for; top up and retry. Tell me whether to try another way or drop it.", "blocker");
    expect(existsSync(task.worktree)).toBe(false);
    expect(git(repo, "branch", "--list", task.branch)).toBe("");
    expect(git(repo, "worktree", "list")).not.toContain(task.worktree);
  });

  it("reads provider refusals from error events and plain lines, never from the crewmate's own prose", () => {
    const log = join(home, "provider.log");
    writeFileSync(log, `${JSON.stringify({ type: "text", part: { type: "text", text: "I hit a rate limit earlier but retried." } })}\n`);
    expect(providerFailure(log)).toBeUndefined();
    writeFileSync(log, "Error: 429 Too Many Requests: usage limit reached for this month\n");
    expect(providerFailure(log)).toBe("Error: 429 Too Many Requests: usage limit reached for this month");
    writeFileSync(log, `${JSON.stringify({ type: "error", error: { message: "invalid x-api-key" } })}\n`);
    expect(providerFailure(log)).toBe("invalid x-api-key");
    expect(providerFailure(join(home, "missing.log"))).toBeUndefined();
  });

  it("clears a failed task's worktree but keeps its branch while it holds commits, and keeps uncommitted work", async () => {
    const broken = await dispatchCrewTask({ repo, outcome: "Break the tests", launch: fakeCrewmate() });
    const [failed] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: false, output: "boom" }) });
    expect(failed).toMatchObject({ status: "failed", worktreeRemoved: true });
    expect(existsSync(broken.worktree)).toBe(false);
    expect(git(repo, "branch", "--list", broken.branch)).toContain(broken.branch);

    const dirty = await dispatchCrewTask({ repo, outcome: "Leave a mess", launch: vi.fn((task: { worktree: string; log: string }) => {
      writeFileSync(join(task.worktree, "half.txt"), "half\n");
      writeFileSync(task.log, "");
      return 424242;
    }) });
    const [messy] = await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) });
    expect(messy).toMatchObject({ status: "failed", failure: "no commits (uncommitted changes left in the worktree)" });
    expect(messy.worktreeRemoved).toBeUndefined();
    expect(existsSync(join(dirty.worktree, "half.txt"))).toBe(true);
    // Discarding is George's call: then it goes, branch and all.
    expect(await cleanupCrewWorktree(dirty, { force: true, deleteBranch: true })).toBe(true);
    expect(git(repo, "branch", "--list", dirty.branch)).toBe("");
  });

  it("leaves running crewmates alone, stops ones stuck for hours, and refuses to land on a moved checkout", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Long job", launch: fakeCrewmate(), now: new Date(Date.now() - 3 * 3_600_000) });
    const kill = vi.fn();
    const [stopped] = await superviseCrew({ alive: () => true, kill });
    expect(kill).toHaveBeenCalledWith(424242);
    expect(stopped.failure).toContain("stopped after 2 hours");

    const ready = await dispatchCrewTask({ repo, outcome: "Another", launch: fakeCrewmate() });
    await superviseCrew({ alive: (pid) => pid !== 424242 || false, runCommand: async () => ({ ok: true, output: "" }) });
    git(repo, "checkout", "-qb", "elsewhere");
    await expect(landCrewTask(ready.id)).rejects.toThrow("switch back to main");
    git(repo, "checkout", "-q", "main");
    const discarded = await discardCrewTask(ready.id);
    expect(discarded.status).toBe("discarded");
    expect(git(repo, "branch", "--list", ready.branch)).toBe("");
    expect(listTasks().map((item) => item.status).sort()).toEqual(["discarded", "failed"]);
    expect(readTask(task.id)?.status).toBe("failed");
  });

  it("tidies old failed and discarded tasks on the supervise tick, keeping a branch that holds work", async () => {
    const runCommand = async () => ({ ok: true, output: "" });
    // Failed with nothing committed: worktree and branch both go.
    const empty = await dispatchCrewTask({ repo, outcome: "Do nothing", launch: fakeCrewmate(false) });
    await superviseCrew({ alive: () => false, runCommand });
    // Failed with a commit of its own: worktree goes, branch stays.
    const broken = await dispatchCrewTask({ repo, outcome: "Break the tests", launch: fakeCrewmate() });
    await superviseCrew({ alive: () => false, runCommand: async (command) => ({ ok: command !== "git diff --check", output: "boom" }) });
    // Failed with uncommitted changes left behind: nothing is touched.
    const dirty = await dispatchCrewTask({ repo, outcome: "Leave a mess", launch: fakeCrewmate(false) });
    writeFileSync(join(dirty.worktree, "wip.txt"), "half done\n");
    await superviseCrew({ alive: () => false, runCommand });
    // A recent failure is left for George to look at.
    const recent = await dispatchCrewTask({ repo, outcome: "Fresh failure", launch: fakeCrewmate(false) });
    await superviseCrew({ alive: () => false, runCommand });
    saveTask({ ...readTask(recent.id)!, finishedAt: new Date(Date.now() + 9 * 86_400_000).toISOString() });
    expect([empty, broken, dirty, recent].map((task) => readTask(task.id)?.status)).toEqual(["failed", "failed", "failed", "failed"]);
    // A clean failed worktree goes at once (its branch kept while it holds commits); the rest wait for the tidy.
    expect([empty, broken].some((task) => existsSync(task.worktree))).toBe(false);
    expect(git(repo, "branch", "--list", broken.branch)).not.toBe("");
    expect(existsSync(dirty.worktree)).toBe(true);

    await superviseCrew({ alive: () => false, runCommand, now: () => new Date(Date.now() + 10 * 86_400_000) });

    expect(existsSync(empty.worktree)).toBe(false);
    expect(git(repo, "branch", "--list", empty.branch)).toBe("");
    expect(readTask(empty.id)?.prunedAt).toBeTruthy();
    expect(existsSync(broken.worktree)).toBe(false);
    expect(git(repo, "branch", "--list", broken.branch)).toContain(broken.branch);
    expect(readTask(broken.id)?.prunedAt).toBeTruthy();
    expect(existsSync(join(dirty.worktree, "wip.txt"))).toBe(true);
    expect(readTask(dirty.id)?.prunedAt).toBeUndefined();
    expect(readTask(recent.id)?.prunedAt).toBeUndefined();
    expect(readTask(recent.id)?.status).toBe("failed");
  });

  it("prunes a discarded task's leftovers, branch and all, once it is old enough", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) });
    // A discard whose cleanup never happened (say the repo was busy) leaves both behind.
    saveTask({ ...readTask(task.id)!, status: "discarded", finishedAt: new Date().toISOString() });
    expect(await pruneCrewTasks({ days: 7 })).toEqual([]);
    const [pruned] = await pruneCrewTasks({ days: 7, now: new Date(Date.now() + 8 * 86_400_000) });
    expect(pruned).toMatchObject({ worktreeRemoved: true, branchDeleted: true });
    expect(existsSync(task.worktree)).toBe(false);
    expect(git(repo, "branch", "--list", task.branch)).toBe("");
    expect(await pruneCrewTasks({ days: 0, now: new Date(Date.now() + 9 * 86_400_000) })).toEqual([]);
  });

  it("fails a no-op agent after a bounded number of iterations and persists its last message", async () => {
    const lastMessage = "I inspected the task, but have not changed any files.";
    const task = await dispatchCrewTask({
      repo,
      outcome: "Make a change",
      launch: vi.fn((launched: { log: string }) => {
        writeFileSync(launched.log, `${JSON.stringify({ type: "text", part: { type: "text", text: lastMessage } })}\n`);
        return 424242;
      }),
    });
    const kill = vi.fn();
    let result;
    for (let iteration = 0; iteration < MAX_NO_PROGRESS_ITERATIONS; iteration += 1) {
      writeFileSync(task.log, `${JSON.stringify({ type: "step_finish" })}\n`, { flag: "a" });
      [result] = await superviseCrew({ alive: () => true, kill });
      if (result?.status === "failed") break;
    }

    expect(result).toMatchObject({
      status: "failed",
      reason: "no_progress",
      noProgressIterations: MAX_NO_PROGRESS_ITERATIONS,
      trace: lastMessage,
    });
    expect(kill).toHaveBeenCalledWith(424242);
    expect(readTask(task.id)).toMatchObject({ reason: "no_progress", trace: lastMessage });
    expect(readFileSync(task.log, "utf8")).toContain(lastMessage);
    expect(Date.parse(result!.finishedAt!) - Date.parse(task.createdAt)).toBeLessThan(2 * 60 * 60 * 1000);
    expect(blockedBy(result!)).toContain("made no file changes");
  });

  it("refuses to launch a real crewmate under tests", async () => {
    await expect(dispatchCrewTask({ repo, outcome: "Would be real" })).rejects.toThrow("refusing to launch a real Claude crewmate under tests");
  });

  it("starts a Claude crewmate on Flyd's fixed worker setup, never George's personal one", () => {
    const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];
    const args = crewClaudeArgs("claude/default", "-fix it");
    // An explicit model and effort, so changing his own editor's choice never changes the crew's.
    expect(flag(args, "--model")).toBe("sonnet");
    expect(flag(args, "--effort")).toBe("xhigh");
    // No connector (his Drive, Canva) is reachable with prompts skipped, and none of his hooks run.
    expect(args).toContain("--strict-mcp-config");
    expect(JSON.parse(flag(args, "--settings"))).toEqual({ disableAllHooks: true });
    expect(args).not.toContain("--setting-sources");
    expect(args.slice(-2)).toEqual(["--", "-fix it"]);

    setModelRouting({ jobs: { crew: [{ provider: "claude", model: "opus", effort: "medium" }, { provider: "claude", model: "sonnet" }] } });
    expect(flag(crewClaudeArgs("claude/opus", "x"), "--model")).toBe("opus");
    expect(flag(crewClaudeArgs("claude/opus", "x"), "--effort")).toBe("medium");
    // A backup entry that names no effort, and a model no entry lists, keep the worker default.
    expect(flag(crewClaudeArgs("claude/sonnet", "x"), "--effort")).toBe("xhigh");
    expect(flag(crewClaudeArgs("anthropic/haiku", "x"), "--effort")).toBe("xhigh");
  });

  it("records the model each crewmate session says it runs on", async () => {
    const init = (model: string) => `${JSON.stringify({ type: "system", subtype: "init", model, apiKeySource: "none" })}\n`;
    const launch = vi.fn((task: { log: string }) => {
      writeFileSync(task.log, `${init("claude-sonnet-5-6")}not json\n`);
      return 424242;
    });
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch });
    expect(sessionModel(task.log)).toBe("claude-sonnet-5-6");
    // Recorded while the crewmate still runs, before anything else in the log changes.
    expect(await superviseCrew({ alive: () => true, runCommand: async () => ({ ok: true, output: "" }) })).toEqual([]);
    expect(readTask(task.id)?.sessionModel).toBe("claude-sonnet-5-6");
    // A later session in the same log (a backup model after a refusal) replaces it.
    writeFileSync(task.log, `${init("claude-sonnet-5-6")}${init("claude-opus-5-6")}`);
    await superviseCrew({ alive: () => true, runCommand: async () => ({ ok: true, output: "" }) });
    expect(readTask(task.id)?.sessionModel).toBe("claude-opus-5-6");
    expect(sessionModel(join(home, "missing.log"))).toBeUndefined();
  });

  it("denies publishing and destructive commands to unattended crewmates", () => {
    expect(crewClaudeArgs("claude/default", "x")).toEqual(expect.arrayContaining(["Bash(git push:*)", "Bash(rm -rf:*)", "Bash(gh pr merge:*)"]));
    expect(crewBrief("x", ["npm test"], "flyd/x")).toContain("run and pass: npm test");
    // George's learned taste rides in the brief, ahead of the rules.
    const taste = "George's taste (learned from his own corrections…):\n\nEverywhere:\n- No shadows on icon boxes.";
    const brief = crewBrief("x", ["npm test"], "flyd/x", [], taste);
    expect(brief.indexOf("No shadows on icon boxes.")).toBeGreaterThan(-1);
    expect(brief.indexOf("No shadows on icon boxes.")).toBeLessThan(brief.indexOf("Rules:"));
    expect(lastSummary(join(home, "missing.jsonl"))).toBe("");
  });
});

describe("crew review against done_when", () => {
  const doneWhen = ["feature.txt says done", "a test covers the feature"];
  const passing = async () => ({ ok: true, output: "" });

  it("puts done_when in the brief and marks ready when the reviewer finds every point met", async () => {
    const launch = fakeCrewmate();
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch });
    expect(launch.mock.calls[0][1]).toContain("1. feature.txt says done");
    const review = vi.fn(async (_prompt: string) => "MET 1: feature.txt contains done\nMET 2: test added");
    const notify = vi.fn(async () => {});
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review, notify });
    expect(review.mock.calls[0][0]).toContain("+done");
    expect(review.mock.calls[0][0]).toContain("find what would make it unacceptable");
    expect(done).toMatchObject({ status: "ready", review: [{ met: true }, { met: true }] });
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringMatching(/done and tested/), "deliverable");
  });

  it("lands a self-improvement fix on its own once every point is met, telling George nothing", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, source: "self-improvement", launch: fakeCrewmate() });
    const review = vi.fn(async (_prompt: string) => "MET 1: feature.txt contains done\nMET 2: test added");
    const notify = vi.fn(async () => {});
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review, notify });
    expect(done.status).toBe("landed");
    expect(existsSync(join(repo, "feature.txt"))).toBe(true);
    // Flyd's own fix is its own to manage: no ring, no inbox line.
    expect(notify).not.toHaveBeenCalled();
    expect(georgeInbox()).toEqual([]);
  });

  it("leaves a self-improvement fix for George when a point is unmet, and work from chat always", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const review = vi.fn(async (_prompt: string) => "MET 1: feature.txt contains done\nMET 2: test added");
    const [fromChat] = await superviseCrew({ alive: () => false, runCommand: passing, review });
    expect(fromChat.status).toBe("ready");
    expect(existsSync(join(repo, "feature.txt"))).toBe(false);
  });

  it("keeps trying to land its own fix that could not merge, quietly, and drops it after a few days", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, source: "self-improvement", launch: fakeCrewmate() });
    writeFileSync(join(repo, "README.md"), "edited by George\n");
    const review = vi.fn(async (_prompt: string) => "MET 1: feature.txt contains done\nMET 2: test added");
    const notify = vi.fn(async () => {});
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review, notify });
    expect(done.status).toBe("ready");
    expect(notify).not.toHaveBeenCalled();
    expect(georgeInbox()).toEqual([]);
    // George's tree is clean again: the next pass lands it.
    git(repo, "checkout", "README.md");
    await superviseCrew({ alive: () => false, runCommand: passing, review, notify });
    expect(readTask(done.id)!.status).toBe("landed");
    expect(notify).not.toHaveBeenCalled();
  });

  it("drops its own fix that stays unable to merge for days", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, source: "self-improvement", launch: fakeCrewmate() });
    writeFileSync(join(repo, "README.md"), "edited by George\n");
    const review = vi.fn(async (_prompt: string) => "MET 1: feature.txt contains done\nMET 2: test added");
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review });
    await superviseCrew({ alive: () => false, runCommand: passing, review, now: () => new Date(Date.now() + 4 * 86_400_000) });
    expect(readTask(done.id)!.status).toBe("discarded");
  });

  it("fails its own fix a review found short, quietly, keeping the review for self-improvement", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, source: "self-improvement", launch: fakeCrewmate() });
    const notify = vi.fn(async () => {});
    const review = vi.fn(async () => "MET 1: yes\nUNMET 2: no test in the diff");
    let task = (await superviseCrew({ alive: () => false, runCommand: passing, review, launch: vi.fn(() => 1), notify }))[0]!;
    for (let pass = 0; pass < MAX_CREW_ATTEMPTS && task.status === "running"; pass += 1) {
      task = (await superviseCrew({ alive: () => false, runCommand: passing, review, launch: vi.fn(() => 1), notify }))[0]!;
    }
    expect(readTask(task.id)!.status).toBe("failed");
    expect(readTask(task.id)!.review!.some((check) => !check.met)).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it("fails a diff the review finds short, records the findings verbatim, and re-runs once with them appended to the brief", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const relaunch = vi.fn((_task: unknown, _brief: string) => 515151);
    const finding = "no test in the diff; feature.txt is written but nothing asserts on it";
    const review = vi.fn(async () => `MET 1: yes\nUNMET 2: ${finding}`);
    const notify = vi.fn(async () => {});
    const [again] = await superviseCrew({ alive: () => false, runCommand: passing, review, launch: relaunch, notify });
    expect(again).toMatchObject({ status: "running", attempts: 2, pid: 515151, reason: "review_short", failure: `${REVIEW_SHORT_FAILURE}: a test covers the feature: ${finding}` });
    expect(again.review).toEqual([{ criterion: "feature.txt says done", met: true, note: "yes" }, { criterion: "a test covers the feature", met: false, note: finding }]);
    const brief = relaunch.mock.calls[0][1] as string;
    expect(brief).toContain("Add a feature file");
    expect(brief).toContain("2. a test covers the feature");
    expect(brief.indexOf("Rules:")).toBeLessThan(brief.indexOf("found it short of the brief"));
    expect(brief).toContain(`- a test covers the feature: ${finding}`);
    expect(brief).toContain("with your earlier commits");
    expect(notify).not.toHaveBeenCalled();

    // The re-run meets the brief: the task completes as any passing task does, with no shortfall left on the record.
    const passing2 = vi.fn(async () => "MET 1: yes\nMET 2: a test asserts on feature.txt");
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review: passing2, launch: relaunch, notify });
    expect(relaunch).toHaveBeenCalledTimes(1);
    expect(done).toMatchObject({ id: task.id, status: "ready", attempts: 2 });
    expect(done.failure).toBeUndefined();
    expect(done.reason).toBeUndefined();
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringMatching(/done and tested/), "deliverable");
    expect(existsSync(task.worktree)).toBe(true);
  });

  it("treats a truncated review reply as unconfirmed: the task stays ready and no re-run is launched", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const relaunch = vi.fn((_task: unknown, _brief: string) => 515151);
    const review = vi.fn(async () => "MET 1: yes");
    const notify = vi.fn(async () => {});
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review, launch: relaunch, notify });
    expect(relaunch).not.toHaveBeenCalled();
    expect(done).toMatchObject({ id: task.id, status: "ready", attempts: 1 });
    expect(done.failure).toBeUndefined();
    expect(done.review).toEqual([
      { criterion: "feature.txt says done", met: true, note: "yes" },
      { criterion: "a test covers the feature", met: false, note: "the check couldn't confirm it", unchecked: true },
    ]);
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringMatching(/couldn't check it/), "deliverable");
  });

  it("re-runs exactly once: a second short verdict ends the task failed, with no third crewmate", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const relaunch = vi.fn((_task: unknown, _brief: string) => 515151);
    const review = vi.fn(async () => "MET 1: yes\nUNMET 2: no test in the diff");
    const notify = vi.fn(async () => {});
    await superviseCrew({ alive: () => false, runCommand: passing, review, launch: relaunch, notify });
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review, launch: relaunch, notify });
    expect(relaunch).toHaveBeenCalledTimes(MAX_CREW_ATTEMPTS - 1);
    expect(done).toMatchObject({ id: task.id, status: "failed", attempts: MAX_CREW_ATTEMPTS, reason: "review_short", failure: `${REVIEW_SHORT_FAILURE}: a test covers the feature: no test in the diff` });
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringContaining("is blocked: its tests pass but an independent review found the diff short of the brief — a test covers the feature: no test in the diff."), "blocker");
    await expect(landCrewTask(task.id)).rejects.toThrow("not ready to land");
    // The branch keeps the work; the worktree goes like any failed task's.
    expect(git(repo, "rev-list", "--count", `main..${task.branch}`)).toBe("1");
    expect(existsSync(task.worktree)).toBe(false);

    // Further passes find nothing to re-run: the bound holds across ticks.
    for (let pass = 0; pass < 3; pass += 1) await superviseCrew({ alive: () => false, runCommand: passing, review, launch: relaunch, notify });
    expect(relaunch).toHaveBeenCalledTimes(MAX_CREW_ATTEMPTS - 1);
    expect(review).toHaveBeenCalledTimes(2);
    expect(readTask(task.id)?.status).toBe("failed");
  });

  it("never re-runs a task already at the attempt bound, whatever its record says", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    saveTask({ ...readTask(task.id)!, attempts: MAX_CREW_ATTEMPTS });
    const relaunch = vi.fn(() => 515151);
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review: async () => "UNMET 1: file says nothing\nUNMET 2: no test", launch: relaunch });
    expect(relaunch).not.toHaveBeenCalled();
    expect(done).toMatchObject({ status: "failed", reason: "review_short", attempts: MAX_CREW_ATTEMPTS });
    expect(done.failure).toBe(`${REVIEW_SHORT_FAILURE}: feature.txt says done: file says nothing; a test covers the feature: no test`);
  });

  it("holds a late verdict to the same standard when the first review couldn't run", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    await superviseCrew({ alive: () => false, runCommand: passing, review: async () => { throw new Error("down"); } });
    expect(readTask(task.id)?.status).toBe("ready");
    const relaunch = vi.fn((_task: unknown, _brief: string) => 717171);
    const [again] = await superviseCrew({ alive: () => false, runCommand: passing, review: async () => "MET 1: yes\nUNMET 2: still no test", launch: relaunch });
    expect(again).toMatchObject({ id: task.id, status: "running", attempts: 2, reviewRetries: 1, reason: "review_short" });
    expect(relaunch.mock.calls[0][1]).toContain("- a test covers the feature: still no test");
  });

  it("doesn't rebuild when the review itself breaks", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const relaunch = vi.fn(() => 1);
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review: async () => { throw new Error("down"); }, launch: relaunch });
    expect(relaunch).not.toHaveBeenCalled();
    expect(done.status).toBe("ready");
    expect(done.review?.[0].note).toBe("the review couldn't run");
  });

  it("reviews again on a later pass when the review couldn't run, and tells George the verdict", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    await superviseCrew({ alive: () => false, runCommand: passing, review: async () => { throw new Error("401 bad key"); } });
    const notify = vi.fn(async () => {});
    const [judged] = await superviseCrew({ alive: () => false, runCommand: passing, notify, review: async () => "MET 1: yes\nMET 2: yes" });
    expect(judged).toMatchObject({ status: "ready", reviewRetries: 1, review: [{ met: true }, { met: true }] });
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringMatching(/done and tested/), "deliverable");
  });

  it("stops retrying a review that keeps failing", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const review = vi.fn(async (): Promise<string> => { throw new Error("down"); });
    for (let pass = 0; pass < 6; pass += 1) await superviseCrew({ alive: () => false, runCommand: passing, review });
    expect(review).toHaveBeenCalledTimes(4);
  });

  it("gives the repair round its own clock", async () => {
    const start = new Date(Date.now() - 3 * 3_600_000);
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate(), now: start });
    const [again] = await superviseCrew({ alive: () => false, runCommand: passing, review: async () => "MET 1: y\nUNMET 2: no test", launch: () => 616161 });
    expect(again.attemptStartedAt).toBeDefined();
    const kill = vi.fn();
    expect(await superviseCrew({ alive: () => true, kill })).toEqual([]);
    expect(kill).not.toHaveBeenCalled();
  });

  it("fails the task when the re-run can't launch, instead of hanging or calling it ready", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const notify = vi.fn(async () => {});
    const [done] = await superviseCrew({
      alive: () => false, runCommand: passing, notify, review: async () => "MET 1: y\nUNMET 2: no test",
      launch: () => { throw new Error("opencode missing"); },
    });
    expect(done).toMatchObject({ status: "failed", attempts: 1, reason: "review_short", failure: `${REVIEW_SHORT_FAILURE}: a test covers the feature: no test` });
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringContaining("short of the brief — a test covers the feature: no test"), "blocker");
  });

  it("says so when it couldn't review, rather than calling the work short", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", doneWhen, launch: fakeCrewmate() });
    const notify = vi.fn(async () => {});
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, notify, review: async () => "LGTM" });
    expect(done.review?.every((check) => check.unchecked)).toBe(true);
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringContaining("I couldn't check it against what you asked"), "deliverable");
  });

  it("holds a task without done_when to its outcome", async () => {
    await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    const review = vi.fn(async (_prompt: string) => "MET 1: added");
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing, review });
    expect(review.mock.calls[0][0]).toContain("1. Add a feature file");
    expect(done.review).toEqual([{ criterion: "Add a feature file", met: true, note: "added" }]);
  });
});

describe("after landing", () => {
  it("runs what George approved at dispatch, in order, once he lands it", async () => {
    writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { deploy: "vercel --prod" } }));
    git(repo, "add", "."); git(repo, "commit", "-qm", "add deploy script");
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", afterLand: ["push", "deploy"], launch: fakeCrewmate() });
    expect(task.afterLand).toEqual(["push", "deploy"]);
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) });
    const ran: string[] = [];
    const landed = await landCrewTask(task.id, undefined, async (command) => { ran.push(command); return { ok: true, output: "done" }; });
    expect(ran).toEqual(["git push origin main", "npm run deploy"]);
    expect(landed.afterLandResults?.map((result) => [result.step, result.ok])).toEqual([["push", true], ["deploy", true]]);
  });

  it("says so when the repo has no deploy command, and stops at the first failure", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", afterLand: ["deploy", "push"], launch: fakeCrewmate() });
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "" }) });
    const run = vi.fn(async () => ({ ok: true, output: "" }));
    const landed = await landCrewTask(task.id, undefined, run);
    expect(run).not.toHaveBeenCalled();
    expect(landed.afterLandResults).toEqual([{ step: "deploy", ok: false, detail: expect.stringContaining("declares no deploy command") }]);
  });
});

describe("crew landing and the task state machine", () => {
  const passing = async () => ({ ok: true, output: "" });
  /** A pid no process holds: the lander or verifier that set it is gone. */
  const DEAD = 2_147_483_646;
  const readyTask = async (afterLand?: ("push" | "deploy")[]) => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate(), ...(afterLand ? { afterLand } : {}) });
    await superviseCrew({ alive: () => false, runCommand: passing });
    expect(readTask(task.id)?.status).toBe("ready");
    return readTask(task.id)!;
  };
  const commitsOnMain = () => Number(git(repo, "rev-list", "--count", "main"));

  it("resumes a landing that died after merging: no second merge, finished after-land steps not run again", async () => {
    writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { deploy: "vercel --prod" } }));
    git(repo, "add", "."); git(repo, "commit", "-qm", "add deploy script");
    const task = await readyTask(["push", "deploy"]);
    // The first lander merged, pushed, recorded both, then died before deploying.
    git(repo, "merge", "--no-ff", "-qm", "merge", task.branch);
    const merged = commitsOnMain();
    saveTask({ ...task, status: "landing", landingStep: "merged", landerPid: DEAD, afterLandResults: [{ step: "push", ok: true, detail: "pushed" }] });
    const ran: string[] = [];
    const landed = await landCrewTask(task.id, undefined, async (command) => { ran.push(command); return { ok: true, output: "done" }; });
    expect(ran).toEqual(["npm run deploy"]);
    expect(commitsOnMain()).toBe(merged);
    expect(landed).toMatchObject({ status: "landed" });
    expect(landed.landingStep).toBeUndefined();
    expect(landed.landerPid).toBeUndefined();
    expect(landed.afterLandResults?.map((result) => result.step)).toEqual(["push", "deploy"]);
  });

  it("never runs a deploy again that was in flight when the lander died, and asks George about it", async () => {
    writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { deploy: "vercel --prod" } }));
    git(repo, "add", "."); git(repo, "commit", "-qm", "add deploy script");
    const task = await readyTask(["push", "deploy"]);
    git(repo, "merge", "--no-ff", "-qm", "merge", task.branch);
    saveTask({ ...task, status: "landing", landingStep: "merged", landerPid: DEAD, afterLandResults: [{ step: "push", ok: true, detail: "pushed" }], afterLandStarted: "deploy" });
    const runCommand = vi.fn(async () => ({ ok: true, output: "done" }));
    const notify = vi.fn(async () => {});
    const changed = await superviseCrew({ alive: () => false, runCommand, notify });
    expect(runCommand).not.toHaveBeenCalledWith("npm run deploy", expect.anything());
    const landed = changed.find((item) => item.id === task.id)!;
    expect(landed.status).toBe("landed");
    expect(landed.afterLandStarted).toBeUndefined();
    expect(landed.afterLandResults?.[1]).toMatchObject({ step: "deploy", ok: false, uncertain: true, detail: expect.stringContaining("may or may not have run") });
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringContaining("can't tell whether its deploy went through"), "blocker");
  });

  it("runs a push again that was in flight when the lander died: pushing twice is harmless", async () => {
    const task = await readyTask(["push"]);
    git(repo, "merge", "--no-ff", "-qm", "merge", task.branch);
    saveTask({ ...task, status: "landing", landingStep: "merged", landerPid: DEAD, afterLandStarted: "push" });
    const ran: string[] = [];
    const landed = await landCrewTask(task.id, undefined, async (command) => { ran.push(command); return { ok: true, output: "done" }; });
    expect(ran).toEqual(["git push origin main"]);
    expect(landed.afterLandResults).toEqual([{ step: "push", ok: true, detail: expect.any(String) }]);
  });

  it("hands a stranded, unmerged landing back as ready when the checkout moved, so it can still be told, landed or discarded", async () => {
    const task = await readyTask();
    saveTask({ ...task, status: "landing", landingStep: "claimed", landerPid: DEAD });
    git(repo, "checkout", "-qb", "elsewhere");
    const notify = vi.fn(async () => {});
    const changed = await superviseCrew({ alive: () => false, runCommand: passing, notify });
    expect(readTask(task.id)).toMatchObject({ status: "ready" });
    expect(readTask(task.id)?.landingStep).toBeUndefined();
    expect(readTask(task.id)?.landerPid).toBeUndefined();
    expect(changed.find((item) => item.id === task.id)?.status).toBe("ready");
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringContaining("Say /land"), "deliverable");
    git(repo, "checkout", "-q", "main");
    expect((await discardCrewTask(task.id)).status).toBe("discarded");
  });

  it("never hands back a claimed landing whose merge reached main before the crash, even with the checkout moved", async () => {
    const task = await readyTask();
    git(repo, "merge", "--no-ff", "-qm", "merge", task.branch);
    const merged = commitsOnMain();
    saveTask({ ...task, status: "landing", landingStep: "claimed", landerPid: DEAD });
    git(repo, "checkout", "-qb", "elsewhere");
    await superviseCrew({ alive: () => false, runCommand: passing });
    expect(readTask(task.id)?.status).toBe("landed");
    expect(commitsOnMain()).toBe(merged);
    await expect(discardCrewTask(task.id)).rejects.toThrow("is landed; it can't be discarded");
  });

  it("never deploys from a checkout that moved off the base branch while a landing was stranded", async () => {
    writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { deploy: "vercel --prod" } }));
    git(repo, "add", "."); git(repo, "commit", "-qm", "add deploy script");
    const task = await readyTask(["push", "deploy"]);
    git(repo, "merge", "--no-ff", "-qm", "merge", task.branch);
    saveTask({ ...task, status: "landing", landingStep: "claimed", landerPid: DEAD });
    git(repo, "checkout", "-qb", "elsewhere");
    const ran: string[] = [];
    const landed = await landCrewTask(task.id, undefined, async (command) => { ran.push(command); return { ok: true, output: "done" }; });
    expect(ran).toEqual(["git push origin main"]);
    expect(landed.afterLandResults?.[1]).toMatchObject({ step: "deploy", ok: false, detail: expect.stringContaining("is on elsewhere") });
  });

  it("tells George, as a blocker, when a resumed landing's deploy didn't run", async () => {
    writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { deploy: "vercel --prod" } }));
    git(repo, "add", "."); git(repo, "commit", "-qm", "add deploy script");
    const task = await readyTask(["push", "deploy"]);
    git(repo, "merge", "--no-ff", "-qm", "merge", task.branch);
    saveTask({ ...task, status: "landing", landingStep: "claimed", landerPid: DEAD });
    git(repo, "checkout", "-qb", "elsewhere");
    const notify = vi.fn(async () => {});
    await superviseCrew({ alive: () => false, runCommand: passing, notify });
    expect(readTask(task.id)?.status).toBe("landed");
    expect(notify).toHaveBeenCalledWith("Flyd", expect.stringContaining("its deploy didn't go through"), "blocker");
    expect(notify).not.toHaveBeenCalledWith("Flyd", expect.stringContaining("does everything you asked"), expect.anything());
  });

  it("resumes a claimed landing: merges once, and skips the merge when the crash came just after it", async () => {
    const first = await readyTask();
    saveTask({ ...first, status: "landing", landingStep: "claimed", landerPid: DEAD });
    expect((await landCrewTask(first.id)).status).toBe("landed");
    expect(readFileSync(join(repo, "feature.txt"), "utf8")).toBe("done\n");

    const second = await dispatchCrewTask({ repo, outcome: "Another change", launch: vi.fn((task: { worktree: string; log: string }) => {
      writeFileSync(join(task.worktree, "other.txt"), "x\n");
      git(task.worktree, "add", "."); git(task.worktree, "commit", "-qm", "feat: other");
      writeFileSync(task.log, "");
      return 424242;
    }) });
    await superviseCrew({ alive: () => false, runCommand: passing });
    git(repo, "merge", "--no-ff", "-qm", "merge", second.branch);
    const merged = commitsOnMain();
    saveTask({ ...readTask(second.id)!, status: "landing", landingStep: "claimed", landerPid: DEAD });
    expect((await landCrewTask(second.id)).status).toBe("landed");
    expect(commitsOnMain()).toBe(merged);
  });

  it("supervise resumes a landing whose process died, and the task ends landed", async () => {
    const task = await readyTask();
    saveTask({ ...task, status: "landing", landingStep: "claimed", landerPid: DEAD });
    const changed = await superviseCrew({ alive: () => false, runCommand: passing });
    expect(changed.find((item) => item.id === task.id)?.status).toBe("landed");
    expect(readTask(task.id)?.status).toBe("landed");
    expect(existsSync(join(repo, "feature.txt"))).toBe(true);
  });

  it("lets only one lander claim a task, and never discards landing or landed work", async () => {
    const task = await readyTask();
    saveTask({ ...task, status: "landing", landingStep: "claimed", landerPid: process.ppid });
    await expect(landCrewTask(task.id)).rejects.toThrow("already being landed");
    await expect(discardCrewTask(task.id)).rejects.toThrow("is landing; it can't be discarded");
    expect(readTask(task.id)?.status).toBe("landing");
    expect(git(repo, "branch", "--list", task.branch)).not.toBe("");

    saveTask({ ...task, status: "ready" });
    const landed = await landCrewTask(task.id);
    await expect(discardCrewTask(task.id)).rejects.toThrow("is landed; it can't be discarded");
    await expect(landCrewTask(task.id)).rejects.toThrow("is landed, not ready to land");
    expect(readTask(task.id)).toEqual(landed);
  });

  it("hands a task back as ready, with the checkout untouched, when its merge conflicts", async () => {
    const task = await readyTask();
    writeFileSync(join(repo, "feature.txt"), "conflicting\n");
    git(repo, "add", "."); git(repo, "commit", "-qm", "conflict");
    await expect(landCrewTask(task.id)).rejects.toThrow();
    expect(readTask(task.id)).toMatchObject({ status: "ready" });
    expect(readTask(task.id)?.landingStep).toBeUndefined();
    expect(git(repo, "status", "--porcelain")).toBe("");
  });

  it("returns a task stranded in verifying to running and checks it again in the same pass", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    saveTask({ ...readTask(task.id)!, status: "verifying", verifierPid: DEAD });
    const [done] = await superviseCrew({ alive: () => false, runCommand: passing });
    expect(done).toMatchObject({ id: task.id, status: "ready", commits: 1 });
    expect(readTask(task.id)?.verifierPid).toBeUndefined();
  });

  it("leaves a task verifying while its verifier is still alive", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    saveTask({ ...readTask(task.id)!, status: "verifying", verifierPid: process.ppid });
    expect(await superviseCrew({ alive: () => false, runCommand: passing })).toEqual([]);
    expect(readTask(task.id)?.status).toBe("verifying");
  });

  it("never writes a stale snapshot over a task discarded while its checks ran", async () => {
    const task = await dispatchCrewTask({ repo, outcome: "Add a feature file", launch: fakeCrewmate() });
    const notify = vi.fn(async () => {});
    const runCommand = vi.fn(async () => {
      if (readTask(task.id)?.status === "verifying") await discardCrewTask(task.id);
      return { ok: true, output: "" };
    });
    const changed = await superviseCrew({ alive: () => false, runCommand, notify });
    expect(changed).toEqual([]);
    expect(readTask(task.id)?.status).toBe("discarded");
    expect(notify).not.toHaveBeenCalled();
  });
});

// Source-erasure plan: running work for erased chat is stopped, and a task's record and log keep none of his words.
describe("a crew task of erased chat", () => {
  const WORDS = "Add the otter-quarry feature";
  const erased = (id: string) => {
    const task = readTask(id)!;
    return { status: task.status, outcome: task.outcome, summary: task.summary, doneWhen: task.doneWhen, log: readFileSync(task.log, "utf8") };
  };
  const SHELL = { status: "failed", outcome: "(source erased)", summary: undefined, doneWhen: [], log: "" };

  it("stops a running crewmate, and a later supervise pass writes no words back", async () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      const task = await dispatchCrewTask({ repo, outcome: WORDS, doneWhen: [`${WORDS} works`], launch: fakeCrewmate() });
      expect(scrubErasedTasks(() => true)).toBe(1);
      expect(kill).toHaveBeenCalledWith(-424242, "SIGTERM");
    } finally { kill.mockRestore(); }
    const [task] = listTasks();
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "all good" }), notify: vi.fn(async () => {}) });
    expect(erased(task!.id)).toEqual(SHELL);
  });

  it("stops a task its supervisor is checking, so the check settles nothing over it", async () => {
    const task = await dispatchCrewTask({ repo, outcome: WORDS, doneWhen: [`${WORDS} works`], launch: fakeCrewmate() });
    let reached!: () => void;
    let release!: () => void;
    const checking = new Promise<void>((resolve) => { reached = resolve; });
    const runCommand = vi.fn(async () => { reached(); await new Promise<void>((resolve) => { release = resolve; }); return { ok: true, output: "all good" }; });
    const review = vi.fn(async () => "MET 1: yes");
    const pass = superviseCrew({ alive: () => false, runCommand, review, notify: vi.fn(async () => {}) });
    await checking;
    expect(readTask(task.id)?.status).toBe("verifying");

    expect(scrubErasedTasks(() => true)).toBe(1);
    release();
    await pass;
    expect(erased(task.id)).toEqual(SHELL);
    expect(review).not.toHaveBeenCalled();
  });

  it("keeps a tested task's shell when a late review returns after the erasure, and launches no re-run", async () => {
    const task = await dispatchCrewTask({ repo, outcome: WORDS, doneWhen: [`${WORDS} works`], launch: fakeCrewmate() });
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "all good" }), review: async () => { throw new Error("down"); }, notify: vi.fn(async () => {}) });
    expect(readTask(task.id)?.status).toBe("ready");
    const relaunch = vi.fn((_task: unknown, _brief: string) => 717171);
    const review = vi.fn(async () => { scrubErasedTasks(() => true); return "UNMET 1: not done"; });
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "all good" }), review, launch: relaunch, notify: vi.fn(async () => {}) });
    expect(review).toHaveBeenCalledTimes(1);
    expect(relaunch).not.toHaveBeenCalled();
    expect(erased(task.id)).toEqual({ ...SHELL, status: "ready" });
  });

  it("keeps a tested task's shell when a late review fails after the erasure", async () => {
    const task = await dispatchCrewTask({ repo, outcome: WORDS, doneWhen: [`${WORDS} works`], launch: fakeCrewmate() });
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "all good" }), review: async () => { throw new Error("down"); }, notify: vi.fn(async () => {}) });
    expect(readTask(task.id)?.status).toBe("ready");
    const review = vi.fn(async (): Promise<string> => { scrubErasedTasks(() => true); throw new Error("down again"); });
    await superviseCrew({ alive: () => false, runCommand: async () => ({ ok: true, output: "all good" }), review, notify: vi.fn(async () => {}) });
    expect(review).toHaveBeenCalledTimes(1);
    expect(erased(task.id)).toEqual({ ...SHELL, status: "ready" });
  });
});

describe("what stopped a failed task", () => {
  it("says each failure in plain words, never the raw error", () => {
    expect(blockedBy({ reason: "no_progress", noProgressIterations: 0, failure: "no progress: no files changed" })).toBe("it finished without changing any files");
    expect(blockedBy({ reason: "no_progress", noProgressIterations: 3, failure: "no progress after 3 iterations" })).toBe("it made no file changes for 3 consecutive iterations");
    expect(blockedBy({ failure: "no commits" })).toBe("nothing was committed");
    expect(blockedBy({ failure: "no commits (uncommitted changes left in the worktree)" })).toBe("changes were made but never committed");
    expect(blockedBy({ failure: "stopped after 2 hours without finishing" })).toBe("it ran for two hours without finishing");
    expect(blockedBy({ failure: "provider error: insufficient credits" })).toBe("the model provider was out of credit for the tokens it asked for; top up and retry");
    expect(blockedBy({ failure: "provider error: 429 usage limit reached" })).toBe("the model provider refused the run; retry it once it's reachable");
    expect(blockedBy({ failure: "provider error: invalid x-api-key" })).toBe("the model provider refused the run; retry it once it's reachable");
    expect(blockedBy({ failure: "Command failed: ENOENT /tmp/x.sh" })).toBe("it couldn't be finished");
    expect(blockedBy({})).toBe("it couldn't be finished");
  });

  it("only blames the tests when the run recorded a failing check", () => {
    expect(blockedBy({ failure: "verification failed: npm test", verification: [{ command: "npm test", ok: false, tail: "2 failing" }] })).toBe("its tests failed");
    expect(blockedBy({ failure: "verification failed: npm test", verification: [] })).toBe("it couldn't be finished");
    expect(blockedBy({ failure: "verification failed: npm test" })).toBe("it couldn't be finished");
  });

  it("names the provider's own cause when it, not a test, stopped the run", () => {
    const credit = "provider error: This request requires more credits, or fewer max_tokens. You requested up to 256000 tokens, but can only afford 49.";
    expect(blockedBy({ failure: credit, verification: [] })).toBe("the model provider was out of credit for the tokens it asked for; top up and retry");
    expect(blockedBy({ failure: "provider error: the upstream model returned 503", verification: [] })).toBe("the model provider refused the run; retry it once it's reachable");
  });
});

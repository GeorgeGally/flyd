import { describe, expect, it, vi } from "vitest";
import { createLaunchFailureCache, createRepeatGuard, LAUNCH_FAILURE_WINDOW_MS, MAX_IDENTICAL_LAUNCH_FAILURES, RepeatedLoopError } from "../repeat-guard.js";

describe("repeat guard", () => {
  it("allows one retry, then stops the same call failing the same way", () => {
    const guard = createRepeatGuard();
    const call = { command: "npm run build", repo: "dir" };
    expect(guard.blocked("bash", call)).toBeNull();
    guard.record("bash", call, "Error: exit 1 after 1203ms");
    expect(guard.blocked("bash", call)).toBeNull();
    guard.record("bash", { repo: "dir", command: "npm run build" }, "Error: exit 1 after 998ms");
    expect(guard.blocked("bash", call)).toMatch(/already failed 2 times the same way/);
    expect(guard.blocked("bash", { command: "npm run build -- --verbose", repo: "dir" })).toBeNull();
  });

  it("blocks an unchanged bash retry after a denied or skipped attempt, but not a changed command", () => {
    const guard = createRepeatGuard();
    const call = { command: "cat ~/secret.txt" };
    expect(guard.blocked("bash", call)).toBeNull();
    guard.record("bash", call, "Not approved.");
    const reason = guard.blocked("bash", call);
    expect(reason).toMatch(/not executed last time/);
    expect(reason).toMatch(/another available method/);
    expect(reason).toMatch(/what access is missing/);
    expect(guard.blocked("bash", { command: "ls ~" })).toBeNull();
    guard.changed();
    expect(guard.blocked("bash", call)).toBeNull();
  });

  it("keeps the normal two-failure allowance for a command that ran and printed 'skipped' or 'denied'", () => {
    const guard = createRepeatGuard();
    const call = { command: "npm test" };
    guard.record("bash", call, "Error: exit 1: 1 failed, 3 skipped");
    expect(guard.blocked("bash", call)).toBeNull();
    guard.record("bash", call, "Error: exit 1: npm ERR! permission denied");
    expect(guard.blocked("bash", call)).toBeNull();
  });

  it("blocks an unchanged retry after a harness-skipped bash call recorded explicitly", () => {
    const guard = createRepeatGuard();
    const call = { command: "ls /private" };
    guard.record("bash", call, "Error: off route", true);
    expect(guard.blocked("bash", call)).toMatch(/not executed last time/);
  });

  it("treats a different failure as new information", () => {
    const guard = createRepeatGuard();
    guard.record("read_url", { url: "https://x" }, "Error: timeout");
    guard.record("read_url", { url: "https://x" }, "Error: 404 not found");
    expect(guard.blocked("read_url", { url: "https://x" })).toBeNull();
  });

  it("forgets failures once something changed or the call succeeded", () => {
    const guard = createRepeatGuard();
    guard.record("bash", { command: "npm test" }, "Error: 2 failing");
    guard.record("bash", { command: "npm test" }, "Error: 2 failing");
    guard.changed();
    expect(guard.blocked("bash", { command: "npm test" })).toBeNull();
    guard.record("grep", { pattern: "x" }, "Error: bad");
    guard.record("grep", { pattern: "x" }, null);
    guard.record("grep", { pattern: "x" }, "Error: bad");
    expect(guard.blocked("grep", { pattern: "x" })).toBeNull();
  });

  it("counts identical failures and stops a launch loop with a non-retryable terminal error", () => {
    const guard = createRepeatGuard(MAX_IDENTICAL_LAUNCH_FAILURES);
    const launch = { home: "/fake/firstmate", runtimes: "claude" };
    for (let attempt = 0; attempt < MAX_IDENTICAL_LAUNCH_FAILURES; attempt += 1) {
      expect(guard.blocked("firstmate-session-launch", launch)).toBeNull();
      guard.record("firstmate-session-launch", launch, "Error: usage limit reached");
    }
    expect(guard.attempts("firstmate-session-launch", launch)).toBe(3);
    expect(guard.blocked("firstmate-session-launch", launch)).toMatch(/already failed 3 times/);
    expect(guard.blocked("firstmate-session-launch", { ...launch, runtimes: "codex" })).toBeNull();

    const session = { home: "/fake/firstmate", runtimes: "claude", request: "run-a" };
    guard.record("firstmate-session-launch", session, '{"type":"result","is_error":true,"session_id":"3f2a9c1e-7b4d-4e8a-9c0f-a1b2c3d4e5f6"}');
    guard.record("firstmate-session-launch", session, '{"type":"result","is_error":true,"session_id":"c0ffee12-ab34-4cde-8f90-fedcba987654"}');
    expect(guard.attempts("firstmate-session-launch", session)).toBe(2);

    const terminal = new RepeatedLoopError("stopped after 3 identical attempts", 3);
    expect(terminal.retryable).toBe(false);
    expect(terminal.attempts).toBe(3);
  });

  it("lets a runtime launch again once it succeeds or the window lapses", () => {
    const cache = createLaunchFailureCache();
    for (let i = 0; i < MAX_IDENTICAL_LAUNCH_FAILURES; i += 1) cache.record("claude", `spawn claude ENOENT (attempt ${i})`, 1_000);
    expect(cache.blocked("claude", 2_000)).toMatch(/failed 3 times/);
    expect(cache.blocked("opencode", 2_000)).toBeNull();
    expect(cache.blocked("claude", 1_000 + LAUNCH_FAILURE_WINDOW_MS)).toBeNull();
    // The probe after the window failing the same way goes straight back to the cache.
    cache.record("claude", "spawn claude ENOENT (attempt 9)", 1_000 + LAUNCH_FAILURE_WINDOW_MS);
    expect(cache.blocked("claude", 2_000 + LAUNCH_FAILURE_WINDOW_MS)).toMatch(/failed 4 times/);
    cache.record("claude", null);
    expect(cache.blocked("claude", 3_000 + LAUNCH_FAILURE_WINDOW_MS)).toBeNull();
  });

  it("starts the count over when the same failure comes back long after the window", () => {
    const cache = createLaunchFailureCache();
    for (let i = 0; i < MAX_IDENTICAL_LAUNCH_FAILURES; i += 1) cache.record("claude", "spawn claude ENOENT", 1_000);
    const days = 4 * 24 * LAUNCH_FAILURE_WINDOW_MS;
    cache.record("claude", "spawn claude ENOENT", days);
    expect(cache.blocked("claude", days + 1_000)).toBeNull();
  });
});

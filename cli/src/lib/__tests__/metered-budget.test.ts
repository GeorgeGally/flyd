import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MeteredBudgetError, markMeteredUnknown, meteredCall, meteredStatus,
  readMeteredLedger, reserveMeteredCall, settleMeteredCall,
} from "../metered-budget.js";

let dir = "";
let path = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-cross-budget-"));
  path = join(dir, "budget.json");
  vi.stubEnv("FLYD_METERED_BUDGET_FILE", path);
  vi.stubEnv("FLYD_TOTAL_METERED_MONTHLY_CAP_USD", "1");
  vi.stubEnv("FLYD_METERED_PRICES_JSON", JSON.stringify({
    "openai:test-a": { kind: "metered", input: 10, output: 50 },
    "opencode-go:test-b": { kind: "included" },
  }));
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
const t = new Date("2026-12-06T12:00:00Z");

describe("opt-in cross-provider metered budget", () => {
  it("fails closed for unknown prices before calling the model, not assuming free", async () => {
    const called = vi.fn();
    await expect(meteredCall("openrouter:unknown", "chat", { prompt: "hi" }, 100, called, () => null))
      .rejects.toThrow("No user-confirmed metered price");
    expect(called).not.toHaveBeenCalled();
    expect(readMeteredLedger(t, path).settled).toBe(0);
  });
  it("atomically reserves all in-flight calls; prevents concurrent overspend", () => {
    expect(() => reserveMeteredCall("openai:test-a", "chat", 250_000, 5000, t, path))
      .toThrow("Shared monthly metered budget exhausted");
    expect(Object.keys(readMeteredLedger(t, path).holds)).toHaveLength(0);
  });
  it("two simultaneous reservations cannot both use the last budget", () => {
    const one = reserveMeteredCall("openai:test-a", "chat", 10_000, 10_000, t, path)!;
    expect(one.reservedUsd).toBeGreaterThan(0.5);
    expect(() => reserveMeteredCall("openai:test-a", "quick", 10_000, 10_000, t, path))
      .toThrow(MeteredBudgetError);
    expect(Object.keys(readMeteredLedger(t, path).holds)).toHaveLength(1);
    expect(meteredStatus(t, path).heldUsd).toBeCloseTo(one.reservedUsd);
    settleMeteredCall(one, { input: 100, output: 200 }, t, path);
    expect(meteredStatus(t, path).heldUsd).toBe(0);
    expect(meteredStatus(t, path).spentUsd).toBeGreaterThan(0);
    expect(readMeteredLedger(t, path).settled).toBe(1);
  });
  it("does not grant a refund for ambiguous network failures or missing usage", () => {
    const one = reserveMeteredCall("openai:test-a", "chat", 1000, 1000, t, path)!;
    markMeteredUnknown(one, t, path);
    markMeteredUnknown(one, t, path);
    expect(readMeteredLedger(t, path).unknownUsage).toBe(1);
    expect(readMeteredLedger(t, path).holds[one.id]?.state).toBe("unknown");
    expect(settleMeteredCall(one, null, t, path)).toBeNull();
    expect(readMeteredLedger(t, path).holds[one.id]?.state).toBe("unknown");
  });
  it("rejects an invalid provider cap and enforces a scoped provider limit", () => {
    vi.stubEnv("FLYD_PROVIDER_MONTHLY_CAPS_JSON", JSON.stringify({ openai: 0.05 }));
    expect(() => reserveMeteredCall("openai:test-a", "chat", 1000, 1000, t, path))
      .toThrow("Monthly provider allowance exhausted");
    expect(readMeteredLedger(t, path).holds).toEqual({});
  });
  it("an explicitly included provider is available without spending metered dollars", async () => {
    const response = await meteredCall("opencode-go:test-b", "chat", { message: "hi" }, 32,
      async () => ({ answer: "ok" }), () => null);
    expect(response.answer).toBe("ok");
    expect(meteredStatus(t, path).spentUsd).toBe(0);
  });
  it("is wholly opt-in and does not change existing provider selection without a cap", async () => {
    vi.stubEnv("FLYD_TOTAL_METERED_MONTHLY_CAP_USD", "");
    const send = vi.fn(async () => "ok");
    expect(await meteredCall("unknown:unknown", "chat", {}, 10, send, () => null)).toBe("ok");
    expect(send).toHaveBeenCalledTimes(1);
    expect(readMeteredLedger(t, path).holds).toEqual({});
  });
  it("refuses corrupt or tampered prior ledgers instead of resetting an exhausted cap", async () => {
    writeFileSync(path, JSON.stringify({ month: "2026-12", spentUsd: 0,
      byProvider: {}, bySource: {}, holds: { hacked: { reservedUsd: -999999 } },
      settled: 0, unknownUsage: 0 }));
    const send = vi.fn(async () => "paid call must never happen");
    await expect(meteredCall("openai:test-a", "chat", { prompt: "hello" }, 10, send,
      () => ({ input: 10, output: 10 }))).rejects.toThrow("corrupt");
    expect(send).not.toHaveBeenCalled();
    writeFileSync(path, "{broken json");
    expect(() => reserveMeteredCall("openai:test-a", "chat", 100, 100, t, path))
      .toThrow("unreadable");
  });

  it("rolls over to an empty month without spending last month's balances", () => {
    const one = reserveMeteredCall("openai:test-a", "chat", 100, 100, t, path)!;
    expect(one.id).toBeTruthy();
    const jan = meteredStatus(new Date("2027-01-01T00:00:00Z"), path);
    expect(jan.heldUsd).toBe(0);
    expect(jan.spentUsd).toBe(0);
  });
});

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveFlydDir } from "./flyd-dir.js";
import { withFileLock, writeJsonFile } from "../command/store.js";
import type { TokenCounts } from "./token-usage.js";

/**
 * Explicitly priced, fail-closed shared cap across model providers.
 * Pricing is NOT inferred from model names or a provider's marketing page.
 * When not configured, existing per-provider behavior is preserved.
 * Reservations bound pre-dispatch exposure; actual billing must still be reconciled
 * against provider invoices (pricing, hidden tokens and taxes may vary).
 */
export interface MeteredRate {
  kind: "metered" | "included";
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}
interface Hold { model: string; provider: string; source: string; reservedUsd: number; at: string; state: "reserved" | "unknown" }
export interface MeteredLedger {
  month: string;
  spentUsd: number;
  byProvider: Record<string, number>;
  bySource: Record<string, number>;
  holds: Record<string, Hold>;
  settled: number;
  unknownUsage: number;
}
export interface MeteredReceipt { id: string; model: string; rate: MeteredRate; reservedUsd: number }
export class MeteredBudgetError extends Error {
  readonly code = "FLYD_METERED_BUDGET";
  constructor(message: string) { super(message); this.name = "MeteredBudgetError"; }
}
const monthOf = (date: Date): string => date.toISOString().slice(0, 7);
const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const dollars = (amount: number): number => Math.ceil(amount * 1e8) / 1e8;
const providerOf = (model: string): string => model.includes(":") ? model.split(":")[0]! : "unqualified";
export function meteredBudgetPath(): string {
  return process.env.FLYD_METERED_BUDGET_FILE?.trim() || join(resolveFlydDir(), "metered-budget.json");
}
export function meteredEnabled(): boolean {
  return process.env.FLYD_TOTAL_METERED_MONTHLY_CAP_USD !== undefined &&
    process.env.FLYD_TOTAL_METERED_MONTHLY_CAP_USD.trim() !== "";
}
function cap(): number | null {
  if (!meteredEnabled()) return null;
  const value = Number(process.env.FLYD_TOTAL_METERED_MONTHLY_CAP_USD);
  if (!positive(value)) throw new MeteredBudgetError("Invalid FLYD_TOTAL_METERED_MONTHLY_CAP_USD; metered calls blocked");
  return value;
}
export function meteredPrices(): Record<string, MeteredRate> {
  const json = process.env.FLYD_METERED_PRICES_JSON?.trim();
  const path = process.env.FLYD_METERED_PRICES_FILE?.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json || (path ? readFileSync(path, "utf8") : "{}")) as unknown;
  } catch { throw new MeteredBudgetError("Model pricing file is invalid; all unknown-price routes blocked"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new MeteredBudgetError("Pricing must map exact provider:model IDs to tariffs");
  return parsed as Record<string, MeteredRate>;
}
function rateFor(model: string): MeteredRate {
  const rate = meteredPrices()[model];
  if (rate?.kind === "included") return { kind: "included" };
  if (!rate || rate.kind !== "metered" || !positive(rate.input) || !positive(rate.output)) {
    throw new MeteredBudgetError("No user-confirmed metered price or included allowance for " + model + "; no call sent");
  }
  if ((rate.cacheRead !== undefined && !positive(rate.cacheRead)) ||
      (rate.cacheWrite !== undefined && !positive(rate.cacheWrite))) {
    throw new MeteredBudgetError("Invalid cache prices for " + model);
  }
  return rate;
}
function providerCap(provider: string): number | undefined {
  const json = process.env.FLYD_PROVIDER_MONTHLY_CAPS_JSON?.trim();
  if (!json) return undefined;
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { throw new MeteredBudgetError("Invalid provider caps JSON"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new MeteredBudgetError("Provider caps must be a JSON object");
  const value = (parsed as Record<string, unknown>)[provider];
  if (value === undefined) return undefined;
  if (!positive(value)) throw new MeteredBudgetError("Invalid monthly cap for " + provider);
  return value;
}
const blank = (at: Date): MeteredLedger => ({
  month: monthOf(at), spentUsd: 0, byProvider: {}, bySource: {}, holds: {}, settled: 0, unknownUsage: 0,
});
export function readMeteredLedger(at = new Date(), path = meteredBudgetPath()): MeteredLedger {
  if (!existsSync(path)) return blank(at);
  let record: MeteredLedger;
  try { record = JSON.parse(readFileSync(path, "utf8")) as MeteredLedger; }
  catch { throw new MeteredBudgetError("Metered budget ledger is unreadable; no paid request authorized"); }
  const amounts = (map: unknown): map is Record<string, number> =>
    !!map && typeof map === "object" && !Array.isArray(map) &&
    Object.values(map).every(positive);
  const validHold = (hold: Hold): boolean => !!hold && typeof hold === "object" &&
    typeof hold.model === "string" && typeof hold.provider === "string" &&
    typeof hold.source === "string" && positive(hold.reservedUsd) &&
    (hold.state === "reserved" || hold.state === "unknown") &&
    Number.isFinite(Date.parse(hold.at));
  if (!record || typeof record !== "object" || !/^\\d{4}-\\d{2}$/.test(record.month) ||
    !positive(record.spentUsd) || !Number.isSafeInteger(record.settled) || record.settled < 0 ||
    !Number.isSafeInteger(record.unknownUsage) || record.unknownUsage < 0 ||
    !amounts(record.byProvider) || !amounts(record.bySource) ||
    !record.holds || typeof record.holds !== "object" || Array.isArray(record.holds) ||
    !Object.values(record.holds).every(validHold)) {
    throw new MeteredBudgetError("Metered budget ledger is corrupt; refusing an unsafe budget reset");
  }
  return record.month === monthOf(at) ? record : blank(at);
}
const outstanding = (ledger: MeteredLedger, provider?: string): number =>
  Object.values(ledger.holds).filter(hold => !provider || hold.provider === provider)
    .reduce((acc, hold) => acc + hold.reservedUsd, 0);

export function reserveMeteredCall(model: string, source: string, requestBytes: number, maxOutputTokens: number,
  at = new Date(), path = meteredBudgetPath()): MeteredReceipt | null {
  const limit = cap();
  if (limit === null) return null;
  const rate = rateFor(model);
  // Included/subscription or already prepaid routes are explicitly declared by
  // the user, not assumed from their API shape. They do not consume USD budget.
  if (rate.kind === "included") return { id: "", model, rate, reservedUsd: 0 };
  if (!Number.isSafeInteger(requestBytes) || requestBytes < 0 ||
    !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) {
    throw new MeteredBudgetError("Request size and maximum model output must be bounded");
  }
  const provider = providerOf(model);
  const providerLimit = providerCap(provider);
  // UTF-8 bytes conservatively upper-bound input token count for ordinary text.
  // The higher cache write rate is used rather than assuming a cheaper read.
  const inputPrice = Math.max(rate.input!, rate.cacheWrite ?? 0);
  const exposure = dollars((requestBytes * inputPrice + maxOutputTokens * rate.output!) / 1_000_000 * 1.25);
  if (!Number.isFinite(exposure)) throw new MeteredBudgetError("Unbounded model pricing");
  const id = randomUUID();
  withFileLock(path, () => {
    const ledger = readMeteredLedger(at, path);
    if (ledger.spentUsd + outstanding(ledger) + exposure > limit + 1e-9) {
      throw new MeteredBudgetError("Shared monthly metered budget exhausted; tried " + model);
    }
    if (providerLimit !== undefined &&
      (ledger.byProvider[provider] ?? 0) + outstanding(ledger, provider) + exposure > providerLimit + 1e-9) {
      throw new MeteredBudgetError("Monthly provider allowance exhausted for " + provider);
    }
    ledger.holds[id] = { model, provider, source, reservedUsd: exposure, at: at.toISOString(), state: "reserved" };
    writeJsonFile(path, ledger);
  });
  return { id, model, rate, reservedUsd: exposure };
}

export function settleMeteredCall(receipt: MeteredReceipt | null, tokens: TokenCounts | null,
  at = new Date(), path = meteredBudgetPath()): number | null {
  if (!receipt || !receipt.id) return receipt ? 0 : null;
  let value: number | null = null;
  withFileLock(path, () => {
    const ledger = readMeteredLedger(at, path);
    const hold = ledger.holds[receipt.id];
    if (!hold) return;
    if (!tokens || !positive(tokens.input) || !positive(tokens.output)) {
      hold.state = "unknown";
      ledger.unknownUsage += 1;
      writeJsonFile(path, ledger);
      return;
    }
    const rate = receipt.rate;
    const cacheRead = Math.min(tokens.cacheRead ?? 0, tokens.input);
    const actual = dollars((
      (tokens.input - cacheRead) * rate.input! + cacheRead * (rate.cacheRead ?? rate.input!) +
      (tokens.cacheWrite ?? 0) * (rate.cacheWrite ?? rate.input!) +
      tokens.output * rate.output!
    ) / 1_000_000);
    ledger.spentUsd += actual;
    ledger.byProvider[hold.provider] = (ledger.byProvider[hold.provider] ?? 0) + actual;
    ledger.bySource[hold.source] = (ledger.bySource[hold.source] ?? 0) + actual;
    ledger.settled += 1;
    delete ledger.holds[receipt.id];
    writeJsonFile(path, ledger);
    value = actual;
  });
  return value;
}
/** A transport error may have reached the provider. Retain the reservation, never blindly credit it back. */
export function markMeteredUnknown(receipt: MeteredReceipt | null, at = new Date(), path = meteredBudgetPath()): void {
  if (!receipt?.id) return;
  withFileLock(path, () => {
    const ledger = readMeteredLedger(at, path);
    const hold = ledger.holds[receipt.id];
    if (hold && hold.state !== "unknown") {
      hold.state = "unknown";
      ledger.unknownUsage += 1;
      writeJsonFile(path, ledger);
    }
  });
}
export function meteredStatus(at = new Date(), path = meteredBudgetPath()): {
  enabled: boolean; cap: number | null; spentUsd: number; heldUsd: number; unknownUsage: number;
  byProvider: Record<string, number>; bySource: Record<string, number>;
} {
  const ledger = readMeteredLedger(at, path);
  return { enabled: meteredEnabled(), cap: cap(), spentUsd: ledger.spentUsd,
    heldUsd: outstanding(ledger), unknownUsage: ledger.unknownUsage,
    byProvider: ledger.byProvider, bySource: ledger.bySource };
}
export async function meteredCall<T>(
  model: string, source: string, payload: unknown, maxOutputTokens: number,
  run: () => Promise<T>, usage: (result: T) => TokenCounts | null,
): Promise<T> {
  if (!meteredEnabled()) return run();
  const payloadBytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
  const receipt = reserveMeteredCall(model, source, payloadBytes, maxOutputTokens);
  try {
    const response = await run();
    settleMeteredCall(receipt, usage(response));
    return response;
  } catch (error) {
    markMeteredUnknown(receipt);
    throw error;
  }
}

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAgendaItem, agendaPaths, readInbox, runDueAgenda, type AgendaPaths } from "../agenda.js";
import {
  cashAt, formatPolybotReport, PC_UNREACHABLE_LINE, runPolybotHourly, type PolybotSnapshot,
} from "../polybot-hourly.js";

describe("polybot hourly report", () => {
  const now = 1_797_315_600;
  const last = now - 60;
  const fixture = (overrides: Partial<PolybotSnapshot> = {}): PolybotSnapshot => ({
    now,
    cashPoints: [
      [last - 86400, 34.53],
      [last - 3600, 35.5],
      [last, 35.5],
    ],
    fills: [
      { settledTs: now - 600, pnl: 2.5 },
      { settledTs: now - 1200, pnl: -1 },
      { settledTs: now - 7200, pnl: 3 },
    ],
    openTied: 4.2,
    traderRunning: true,
    heartbeatTs: now - 120,
    ...overrides,
  });

  it("reads the cash value at a reference time", () => {
    expect(cashAt([[0, 10], [300, 11], [3600, 12]], 300)).toBe(11);
    expect(cashAt([[0, 10], [300, 11]], 5000)).toBeNull();
  });

  it("formats one factual line with hour change, 24h change, hourly fills, tied up cash and liveness", () => {
    const report = formatPolybotReport(fixture(), now);
    expect(report.down).toBe(false);
    expect(report.line).toBe(
      "Polybot: cash $35.50 · 1h +$0.00 · 24h +$0.97 · settled in hour 2 (1W/1L) · tied up $4.20 · trader up · PC heartbeat up",
    );
  });

  it("flags the trader and PC heartbeat down after 30 minutes without a heartbeat", () => {
    const report = formatPolybotReport(fixture({ heartbeatTs: now - 45 * 60 }), now);
    expect(report.down).toBe(true);
    expect(report.line).toContain("trader DOWN (heartbeat 45m old)");
    expect(report.line).toContain("PC heartbeat DOWN (last 45m old)");
  });

  it("only returns a line when changed or down, and says plainly when the PC is unreachable", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-polybot-"));
    try {
      const statePath = join(dir, "state.json");
      const options = { statePath, now: () => new Date(now * 1000) };
      const first = await runPolybotHourly({ ...options, fetchSnapshot: () => fixture() });
      expect(first).toContain("Polybot: cash $35.50");
      expect(await runPolybotHourly({ ...options, fetchSnapshot: () => fixture() })).toBeNull();

      const changed = await runPolybotHourly({
        ...options,
        fetchSnapshot: () => fixture({ cashPoints: [[last - 3600, 35.5], [last, 36.1]] }),
      });
      expect(changed).toContain("cash $36.10");

      const down = await runPolybotHourly({
        ...options,
        fetchSnapshot: () => fixture({ cashPoints: [[last - 3600, 35.5], [last, 36.1]], heartbeatTs: now - 40 * 60 }),
      });
      expect(down).toContain("trader DOWN");
      expect(await runPolybotHourly({
        ...options,
        fetchSnapshot: () => fixture({ cashPoints: [[last - 3600, 35.5], [last, 36.1]], heartbeatTs: now - 40 * 60 }),
      })).toContain("trader DOWN");

      const unreachable = await runPolybotHourly({ ...options, fetchSnapshot: () => { throw new Error("ssh timeout"); } });
      expect(unreachable).toBe(PC_UNREACHABLE_LINE);
      expect(await runPolybotHourly({ ...options, fetchSnapshot: () => { throw new Error("ssh timeout"); } })).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs as a deterministic agenda item and stays silent when nothing changed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-polybot-agenda-"));
    try {
      const paths: AgendaPaths = agendaPaths(dir);
      const before = parseLocalDateTimeStub("2026-12-15 10:00");
      addAgendaItem({ task: "Polybot hourly update", when: "2026-12-15 11:00", repeat: "hourly", command: "polybot" }, paths, before);
      const notify = vi.fn(async () => {});
      const runTask = vi.fn(async () => "should not run");
      const runCommand = vi.fn(async (): Promise<string | null> => "Polybot: cash $35.50");
      const at = parseLocalDateTimeStub("2026-12-15 11:05");
      await runDueAgenda({ paths, now: () => at, runTask, runCommand, notify });
      expect(runTask).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledWith("Flyd — Polybot hourly update", "Polybot: cash $35.50", "deliverable");
      expect(readInbox(paths)).toHaveLength(1);

      const later = parseLocalDateTimeStub("2026-12-15 12:05");
      const silent = vi.fn(async () => {});
      runCommand.mockResolvedValue(null);
      await runDueAgenda({ paths, now: () => later, runTask, runCommand: () => Promise.resolve(null), notify: silent });
      expect(silent).not.toHaveBeenCalled();
      expect(readInbox(paths)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function parseLocalDateTimeStub(text: string): Date {
  const [datePart, timePart] = text.split(" ");
  const [year, month, day] = datePart!.split("-").map(Number);
  const [hour, minute] = timePart!.split(":").map(Number);
  return new Date(year!, month! - 1, day!, hour!, minute!, 0, 0);
}

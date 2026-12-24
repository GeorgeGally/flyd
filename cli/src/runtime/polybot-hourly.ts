import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";

const GAP_S = 30 * 60;
const DOWN_S = 30 * 60;

export interface PolybotFill {
  settledTs: number;
  pnl: number;
}

export interface PolybotSnapshot {
  now: number;
  cashPoints: Array<[number, number]>;
  fills: PolybotFill[];
  openTied: number;
  traderRunning: boolean;
  heartbeatTs: number | null;
}

export interface PolybotLine {
  line: string;
  down: boolean;
}

const REMOTE_SCRIPT = `
import json, os, re, sqlite3, time, datetime as dt
now = time.time()
HERE = "/home/radarboy/polybot"
LOG = os.path.join(HERE, "data", "live_trader.log")
DB = os.path.join(HERE, "live.db")
LOG_TZ = dt.timezone(dt.timedelta(hours=8))
HB = re.compile(r"^(\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d),\\d+ .*heartbeat.*?\\bcash \\$([-\\d.]+)")
pts = []
heartbeat_ts = None
with open(LOG, errors="replace") as fh:
    for line in fh:
        if "heartbeat" not in line:
            continue
        m = HB.match(line)
        if not m:
            continue
        t = dt.datetime.strptime(m.group(1), "%Y-%m-%d %H:%M:%S").replace(tzinfo=LOG_TZ).timestamp()
        try:
            c = float(m.group(2))
        except ValueError:
            continue
        pts.append([t, c])
        if heartbeat_ts is None or t > heartbeat_ts:
            heartbeat_ts = t
pts.sort()
if pts:
    cutoff = pts[-1][0] - 90000
    pts = [p for p in pts if p[0] >= cutoff]
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=30)
db.execute("PRAGMA query_only=1")
fills = db.execute(
    "SELECT settled_ts, pnl FROM live_orders WHERE mode='LIVE' AND status='filled' "
    "AND settled_ts IS NOT NULL AND pnl IS NOT NULL AND settled_ts >= ? ORDER BY settled_ts",
    (now - 90000,),
).fetchall()
open_tied = db.execute(
    "SELECT ifnull(sum(notional+fee_est),0) FROM live_orders WHERE mode='LIVE' "
    "AND (status IN ('open','posted') OR (status='filled' AND pnl IS NULL))"
).fetchone()[0]
db.close()
running = False
for pid in os.listdir("/proc"):
    if not pid.isdigit():
        continue
    try:
        raw = open(f"/proc/{pid}/cmdline", "rb").read().decode(errors="replace")
    except OSError:
        continue
    if "live_trader.py" in raw:
        running = True
        break
print(json.dumps({
    "now": now,
    "cash_points": pts,
    "fills": [[f[0], f[1]] for f in fills],
    "open_tied": float(open_tied or 0),
    "trader_running": running,
    "heartbeat_ts": heartbeat_ts,
}))
`;

export function fetchPolybotSnapshot(host = "pc-firstmate"): PolybotSnapshot {
  const result = spawnSync(
    "ssh",
    ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", host, "/home/radarboy/polybot/.venv/bin/python", "-"],
    { input: REMOTE_SCRIPT, encoding: "utf8", timeout: 30_000, maxBuffer: 10 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr?.trim() || `ssh exit ${result.status}`);
  return parseSnapshot(result.stdout);
}

function parseSnapshot(stdout: string): PolybotSnapshot {
  const parsed = JSON.parse(stdout) as {
    now: number;
    cash_points: Array<[number, number]>;
    fills: Array<[number, number]>;
    open_tied: number;
    trader_running: boolean;
    heartbeat_ts: number | null;
  };
  return {
    now: parsed.now,
    cashPoints: parsed.cash_points,
    fills: parsed.fills.map(([settledTs, pnl]) => ({ settledTs, pnl })),
    openTied: parsed.open_tied,
    traderRunning: parsed.trader_running,
    heartbeatTs: parsed.heartbeat_ts,
  };
}

/** As fetchPolybotSnapshot, without holding the process while ssh waits (the watch runs inside Core). */
export function fetchPolybotSnapshotAsync(host = "pc-firstmate"): Promise<PolybotSnapshot> {
  return new Promise((resolve, reject) => {
    const child = spawn("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", host, "/home/radarboy/polybot/.venv/bin/python", "-"], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
    child.stdout.on("data", (chunk: Buffer) => { if (stdout.length < 10 * 1024 * 1024) stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) { reject(new Error(stderr.trim() || `ssh exit ${code}`)); return; }
      try { resolve(parseSnapshot(stdout)); } catch (error) { reject(error); }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(REMOTE_SCRIPT);
  });
}

function segments(points: Array<[number, number]>): Array<Array<[number, number]>> {
  const result: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  for (const point of points) {
    if (current.length && point[0] - current[current.length - 1]![0] > GAP_S) {
      result.push(current);
      current = [];
    }
    current.push(point);
  }
  if (current.length) result.push(current);
  return result;
}

export function cashAt(points: Array<[number, number]>, target: number): number | null {
  for (const segment of segments(points)) {
    if (segment[0]![0] - 60 <= target && target <= segment[segment.length - 1]![0] + GAP_S) {
      let value: number | null = null;
      for (const [time, cash] of segment) {
        if (time <= target) value = cash;
        else break;
      }
      return value ?? segment[0]![1];
    }
  }
  return null;
}

function usd(value: number): string {
  return `$${Math.abs(value).toFixed(2)}`;
}

function change(cash: number, reference: number | null): string {
  if (reference === null) return "n/a";
  const delta = cash - reference;
  if (Math.abs(delta) < 0.005) return "+$0.00";
  return `${delta >= 0 ? "+" : "-"}${usd(delta)}`;
}

export function formatPolybotReport(snapshot: PolybotSnapshot, now = snapshot.now): PolybotLine {
  if (!snapshot.cashPoints.length) {
    return { line: "Polybot: no wallet heartbeat found on PC", down: true };
  }
  const last = snapshot.cashPoints[snapshot.cashPoints.length - 1]!;
  const cash = last[1];
  const h1Ref = cashAt(snapshot.cashPoints, last[0] - 3600);
  const d24Ref = cashAt(snapshot.cashPoints, last[0] - 86400);
  const hourFills = snapshot.fills.filter((fill) => fill.settledTs >= now - 3600 && fill.settledTs <= now + 300);
  const wins = hourFills.filter((fill) => fill.pnl > 0).length;
  const losses = hourFills.length - wins;
  const heartbeatAgeS = snapshot.heartbeatTs === null ? null : Math.max(0, now - snapshot.heartbeatTs);
  const heartbeatDown = heartbeatAgeS === null || heartbeatAgeS > DOWN_S;
  const traderDown = !snapshot.traderRunning || heartbeatDown;
  const ageLabel = heartbeatAgeS === null ? "never" : `${Math.round(heartbeatAgeS / 60)}m old`;
  const parts = [
    `Polybot: cash ${usd(cash)}`,
    `1h ${change(cash, h1Ref)}`,
    `24h ${change(cash, d24Ref)}`,
    `settled in hour ${hourFills.length} (${wins}W/${losses}L)`,
    `tied up ${usd(snapshot.openTied)}`,
    traderDown
      ? `trader DOWN (${!snapshot.traderRunning ? `process not running, heartbeat ${ageLabel}` : `heartbeat ${ageLabel}`})`
      : "trader up",
    heartbeatDown ? `PC heartbeat DOWN (last ${ageLabel})` : "PC heartbeat up",
  ];
  return { line: parts.join(" · "), down: traderDown || heartbeatDown };
}

export const PC_UNREACHABLE_LINE = "Polybot: PC unreachable — no update";

/** What the hourly check remembers, so it speaks once about each change. */
export interface PolybotState {
  /** He has been told the trader stopped. */
  stopped?: boolean;
  /** Checks in a row that could not reach the PC. */
  missed?: number;
  /** The most the account has held (cash and open positions) since the last loss he was told about. */
  high?: number;
  lastAt?: string;
}

/** A loss worth telling him: this much of the account gone since its last high. */
export const BIG_LOSS = 0.2;
/** Checks in a row the PC may be unreachable before he hears the trader can't be seen. */
export const UNREACHABLE_CHECKS = 3;

/** What changed since the last check, in a sentence or two, or null when nothing he needs to hear did. Pure. */
export function polybotNews(previous: PolybotState, snapshot: PolybotSnapshot | null, now: number): { line: string | null; state: PolybotState } {
  const lastAt = new Date(now * 1000).toISOString();
  if (!snapshot) {
    const missed = (previous.missed ?? 0) + 1;
    return {
      line: missed === UNREACHABLE_CHECKS ? "I haven't been able to reach the trading PC for a few hours, so I can't tell whether the trader is still running." : null,
      state: { ...previous, missed, lastAt },
    };
  }
  const { down } = formatPolybotReport(snapshot, now);
  const cash = snapshot.cashPoints.at(-1)?.[1];
  const held = cash === undefined ? undefined : cash + snapshot.openTied;
  const high = held === undefined ? previous.high : Math.max(previous.high ?? held, held);
  const lost = held !== undefined && high !== undefined && high > 0 && held <= high * (1 - BIG_LOSS);
  const says = [
    ...(down && !previous.stopped ? ["The trader has stopped."] : !down && previous.stopped ? ["The trader is running again."] : []),
    ...(lost ? [`The trading account is down ${Math.round((1 - held / high) * 100)}% from its high, from ${usd(high)} to ${usd(held)}.`] : []),
  ];
  const next = lost ? held : high;
  return {
    line: says.length ? says.join(" ") : null,
    state: { ...(down ? { stopped: true } : {}), ...(next === undefined ? {} : { high: next }), lastAt },
  };
}

export function statePath(): string {
  return join(process.env.FLYD_DIR?.trim() || FLYD_DIR, "polybot-hourly.json");
}

export function readPolybotState(path = statePath()): PolybotState {
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as PolybotState;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeState(path: string, state: PolybotState): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

/** The hourly check he asked for: it looks every hour and speaks only when something changed. */
export async function runPolybotHourly(options: {
  statePath?: string;
  now?: () => Date;
  fetchSnapshot?: () => PolybotSnapshot | Promise<PolybotSnapshot>;
} = {}): Promise<string | null> {
  const path = options.statePath ?? statePath();
  const nowDate = (options.now ?? (() => new Date()))();
  const snapshot = await (async () => (options.fetchSnapshot ?? fetchPolybotSnapshot)())().catch(() => null);
  const { line, state } = polybotNews(readPolybotState(path), snapshot, nowDate.getTime() / 1000);
  writeState(path, state);
  return line;
}

export async function runPolybotAgendaCommand(command: string): Promise<string | null> {
  if (command === "polybot") return runPolybotHourly();
  throw new Error(`Unknown agenda command: ${command}`);
}

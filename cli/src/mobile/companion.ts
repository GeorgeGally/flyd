import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The phone's door into the Flyd already running on this Mac. The desktop view
 * carries the paired phone server beside itself, so both read one state, and
 * Tailscale Serve publishes that loopback port to George's own devices only.
 */
export const PHONE_PORT = 4819;
const TARGET = `http://127.0.0.1:${PHONE_PORT}`;
const RETRY_MS = 30_000;
type Run = (args: string[]) => string;
interface Proxy { Handlers?: Record<string, { Proxy?: string }> }

function settingsPath(stateDir: string): string { return join(stateDir, "mobile", "phone.json"); }
export function phoneOrigin(stateDir: string): string | null {
  try {
    const { origin } = JSON.parse(readFileSync(settingsPath(stateDir), "utf8")) as { origin?: unknown };
    return typeof origin === "string" ? origin : null;
  } catch { return null; }
}
const tailscale: Run = (args) => {
  const command = ["/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"].find(path => existsSync(path)) ?? "tailscale";
  return execFileSync(command, args, { encoding: "utf8", timeout: 20_000 });
};
/** What this Mac already publishes at `host`, refusing anything public or not Flyd's. */
function published(run: Run, host: string): boolean {
  const config = JSON.parse(run(["serve", "status", "--json"]) || "{}") as { AllowFunnel?: Record<string, boolean>; Web?: Record<string, Proxy> };
  if (config.AllowFunnel?.[`${host}:443`]) throw new Error("Tailscale Funnel makes this Mac's address public. Turn it off before opening Flyd to the phone.");
  const handlers = Object.entries(config.Web?.[`${host}:443`]?.Handlers ?? {});
  if (!handlers.length) return false;
  if (handlers.length > 1 || handlers[0][0] !== "/" || handlers[0][1].Proxy !== TARGET) throw new Error("Tailscale Serve already publishes something else on this Mac's address.");
  return true;
}
function self(run: Run): { host: string; https: boolean } {
  const status = JSON.parse(run(["status", "--json"])) as { BackendState?: string; Self?: { DNSName?: string }; CertDomains?: string[] | null };
  const host = status.Self?.DNSName?.replace(/\.$/, "");
  if (status.BackendState !== "Running" || !host) throw new Error("Tailscale is not connected on this Mac. Open Tailscale and try again.");
  return { host, https: !!status.CertDomains?.includes(host) };
}
export function connectPhone(stateDir: string, run: Run = tailscale): { origin: string } {
  const { host, https } = self(run);
  if (!https) throw new Error("Turn on HTTPS certificates in the Tailscale admin page (DNS), then try again.");
  if (!published(run, host)) run(["serve", "--bg", "--https=443", TARGET]);
  const origin = `https://${host}`;
  mkdirSync(join(stateDir, "mobile"), { recursive: true, mode: 0o700 });
  writeFileSync(settingsPath(stateDir), JSON.stringify({ origin }), { mode: 0o600 });
  return { origin };
}
export function disconnectPhone(stateDir: string, run: Run = tailscale): void {
  rmSync(settingsPath(stateDir), { force: true });
  try {
    if (published(run, self(run).host)) run(["serve", "--https=443", "off"]);
  } catch (error) {
    throw new Error(`Phone access is off in Flyd; restart Flyd to close the phone server. Tailscale Serve was left alone: ${error instanceof Error ? error.message : "it could not be read"}`);
  }
}

interface PhoneServer { server: { listen(port: number): Promise<number> }; close(): Promise<void> }
/** Never holds up or takes down the desktop. Another Flyd window may hold the port, so it keeps trying. */
export function startPhoneCompanion(stateDir: string, deps: { create?: (origin: string) => Promise<PhoneServer>; port?: number; retryMs?: number } = {}): { close(): Promise<void> } {
  const origin = phoneOrigin(stateDir);
  if (!origin) return { close: async () => {} };
  const create = deps.create ?? (async (address: string) => (await import("./entry.js")).createMobileServer({ origin: address, hostLabel: "your Mac" }));
  let made: PhoneServer | undefined, timer: ReturnType<typeof setTimeout> | undefined, stopped = false, said = "";
  const open = async (): Promise<void> => {
    try {
      made ??= await create(origin);
      await made.server.listen(deps.port ?? PHONE_PORT);
      console.log(`Phone: ${origin} (Tailscale only)`);
    } catch (error) {
      const why = error instanceof Error ? error.message : "could not start";
      if (why !== said) console.error(`Phone access is waiting: ${said = why}`);
      if (!stopped) { timer = setTimeout(() => { opening = open(); }, deps.retryMs ?? RETRY_MS); timer.unref?.(); }
    }
  };
  let opening = open();
  return { close: async () => { stopped = true; clearTimeout(timer); await opening; await made?.close(); } };
}

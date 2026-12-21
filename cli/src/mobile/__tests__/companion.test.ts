import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectPhone, disconnectPhone, phoneOrigin, startPhoneCompanion } from "../companion.js";

const HOST = "mac.example.ts.net", ORIGIN = `https://${HOST}`;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-phone-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
function tailscale(serve: unknown = {}, status: Record<string, unknown> = {}) {
  return vi.fn((args: string[]) => args[0] === "status" ? JSON.stringify({ BackendState: "Running", Self: { DNSName: `${HOST}.` }, CertDomains: [HOST], ...status })
    : args[1] === "status" ? JSON.stringify(serve) : "");
}
const serving = (Proxy: string) => ({ Web: { [`${HOST}:443`]: { Handlers: { "/": { Proxy } } } } });

it("publishes only the phone port on the tailnet, and takes only that away", () => {
  const run = tailscale();
  expect(connectPhone(dir, run)).toEqual({ origin: ORIGIN });
  expect(run).toHaveBeenLastCalledWith(["serve", "--bg", "--https=443", "http://127.0.0.1:4819"]);
  expect(phoneOrigin(dir)).toBe(ORIGIN);
  const on = tailscale(serving("http://127.0.0.1:4819"));
  disconnectPhone(dir, on);
  expect(on).toHaveBeenLastCalledWith(["serve", "--https=443", "off"]);
  expect(phoneOrigin(dir)).toBeNull();
});
it("says phone access is off when another site now holds the address, and leaves that site alone", () => {
  connectPhone(dir, tailscale());
  const run = tailscale(serving("http://127.0.0.1:3000"));
  expect(() => disconnectPhone(dir, run)).toThrow(/off in Flyd.*left alone/);
  expect(run.mock.calls.some(([args]) => args.includes("off"))).toBe(false);
  expect(phoneOrigin(dir)).toBeNull();
});
it.each([
  ["a public address", tailscale({ AllowFunnel: { [`${HOST}:443`]: true } }), /public/],
  ["someone else's site", tailscale(serving("http://127.0.0.1:3000")), /something else/],
  ["no certificates", tailscale({}, { CertDomains: null }), /HTTPS certificates/],
  ["Tailscale off", tailscale({}, { BackendState: "Stopped" }), /not connected/],
])("refuses %s and changes nothing", (_, run, message) => {
  expect(() => connectPhone(dir, run)).toThrow(message);
  expect(run.mock.calls.some(([args]) => args.includes("--bg"))).toBe(false);
  expect(phoneOrigin(dir)).toBeNull();
});
it("stays shut until connected, then keeps trying for a port another window holds", async () => {
  const listen = vi.fn().mockRejectedValueOnce(new Error("EADDRINUSE")).mockResolvedValue(4819), close = vi.fn(async () => {});
  const create = vi.fn(async () => ({ server: { listen }, close }));
  const error = vi.spyOn(console, "error").mockImplementation(() => {}), log = vi.spyOn(console, "log").mockImplementation(() => {});
  await startPhoneCompanion(dir, { create }).close();
  expect(create).not.toHaveBeenCalled();
  connectPhone(dir, tailscale());
  const phone = startPhoneCompanion(dir, { create, retryMs: 1 });
  await vi.waitFor(() => expect(listen).toHaveBeenCalledTimes(2));
  await phone.close();
  expect(create).toHaveBeenCalledExactlyOnceWith(ORIGIN);
  expect(close).toHaveBeenCalledOnce();
  error.mockRestore(); log.mockRestore();
});

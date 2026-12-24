import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../../../deploy/mobile/shared-host/ts-cert.mjs", import.meta.url));
const domain = "box.tail1234.ts.net";
const asRoot = process.getuid?.() === 0;

// A stand-in for acme-client: the boundary the script talks to. STUB_ORDER says how the old order behaves.
const stub = `
const fs = require("fs");
const log = (m) => fs.appendFileSync(process.env.STUB_LOG, m + "\\n");
class Client {
  async createAccount() {}
  async getOrder({ url }) {
    log("getOrder " + url);
    if (process.env.STUB_ORDER === "fail") throw new Error("boom 500");
    return { url, status: process.env.STUB_ORDER === "invalid" ? "invalid" : "valid" };
  }
  async createOrder() { log("createOrder"); return { url: "https://acme/new" }; }
  async getAuthorizations() { return []; }
  async finalizeOrder(order) { return order; }
  async getCertificate(order) { log("getCertificate " + order.url); return "CERT for " + order.url; }
}
module.exports = {
  Client,
  directory: { letsencrypt: { production: "p", staging: "s" } },
  crypto: { createPrivateEcdsaKey: async () => Buffer.from("KEY"), createCsr: async () => [Buffer.from("KEY"), Buffer.from("CSR")] },
};
`;

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

function run(order: string, ageDays: number) {
  dir = mkdtempSync(join(tmpdir(), "flyd-tscert-"));
  const certs = join(dir, "certs");
  mkdirSync(certs);
  writeFileSync(join(dir, "acme.cjs"), stub);
  writeFileSync(join(certs, "account.key"), "ACCOUNT");
  writeFileSync(join(certs, `pending-${domain}.json`), JSON.stringify({ url: "https://acme/old", key: "OLDKEY", at: new Date(Date.now() - ageDays * 86_400_000).toISOString() }));
  const log = join(dir, "log");
  writeFileSync(log, "");
  const result = spawnSync("node", [script, domain], {
    env: { ...process.env, TS_CERT_ACME_CLIENT: join(dir, "acme.cjs"), TS_CERT_DIR: certs, STUB_LOG: log, STUB_ORDER: order },
  });
  return { status: result.status, calls: readFileSync(log, "utf8").trim().split("\n").filter(Boolean), crt: existsSync(join(certs, `${domain}.crt`)) ? readFileSync(join(certs, `${domain}.crt`), "utf8") : "", pending: existsSync(join(certs, `pending-${domain}.json`)) };
}

describe.skipIf(asRoot)("ts-cert pending order", () => {
  it("downloads a healthy pending order without ordering again", () => {
    const r = run("valid", 0);
    expect(r.status).toBe(0);
    expect(r.calls).toEqual(["getOrder https://acme/old", "getCertificate https://acme/old"]);
    expect(r.crt).toBe("CERT for https://acme/old");
    expect(r.pending).toBe(false);
  });

  it.each([
    ["an order that cannot be fetched", "fail", 0],
    ["an invalid order", "invalid", 0],
    ["an order older than three days", "valid", 4],
  ])("orders afresh for %s", (_name, order, age) => {
    const r = run(order, age);
    expect(r.status).toBe(0);
    expect(r.calls).toContain("createOrder");
    expect(r.calls.filter((c) => c === "createOrder")).toHaveLength(1);
    expect(r.crt).toBe("CERT for https://acme/new");
    expect(r.pending).toBe(false);
  });
});

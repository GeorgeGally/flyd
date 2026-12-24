#!/usr/bin/env node
// Gets and renews this machine's *.ts.net certificate for Caddy, as `tailscale cert` would:
// a Let's Encrypt dns-01 order whose TXT record tailscaled publishes (LocalAPI set-dns).
//
// Why not `tailscale cert`: Let's Encrypt can answer the download of a certificate it has
// just issued with 404 "Certificate not found" (a read replica behind the write), and the
// ACME client in tailscaled does not retry it. Each failed try still issued a certificate
// and burned one of the five a name may get per week. This client retries the download for
// a bounded time, and if that still fails it keeps the order to download it on the next
// run, so one issuance is never paid for twice.
//
//   node ts-cert.mjs <name>.ts.net [--staging] [--days 30]
// Run as root (tailscaled's set-dns needs it). Files go to /etc/flyd/ts-cert/:
// <name>.crt and <name>.key (group caddy, 0640), account.key, and pending-<name>.json while
// a download is owed. Exit 0 when the certificate is current, 1 otherwise.
import { createRequire } from "node:module";
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { request } from "node:http";
import { Resolver } from "node:dns/promises";
import { X509Certificate } from "node:crypto";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const acme = require(process.env.TS_CERT_ACME_CLIENT || "/opt/flyd/ts-cert/node_modules/acme-client");

const args = process.argv.slice(2);
const domain = args.find((a) => !a.startsWith("--"));
const staging = args.includes("--staging");
const renewDays = Number(args[args.indexOf("--days") + 1]) || 30;
if (!domain || !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(domain)) {
  console.error("usage: ts-cert.mjs <name>.<tailnet>.ts.net [--staging] [--days 30]");
  process.exit(2);
}
const dir = process.env.TS_CERT_DIR || "/etc/flyd/ts-cert";
const tag = staging ? "staging-" : "";
const files = {
  account: join(dir, `${tag}account.key`),
  key: join(dir, `${tag}${domain}.key`),
  crt: join(dir, `${tag}${domain}.crt`),
  pending: join(dir, `${tag}pending-${domain}.json`),
};
const isRoot = process.getuid?.() === 0;
const PENDING_MAX_DAYS = 3;
const log = (...m) => console.log(`[ts-cert] ${new Date().toISOString()}`, ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writePrivate(path, data, group) {
  writeFileSync(`${path}.new`, data, { mode: group ? 0o640 : 0o600 });
  if (group && isRoot) {
    const gid = Number(execFileSync("getent", ["group", group]).toString().split(":")[2]);
    chownSync(`${path}.new`, 0, gid);
  }
  renameSync(`${path}.new`, path);
}

function daysLeft(path) {
  if (!existsSync(path)) return -1;
  try {
    const cert = new X509Certificate(readFileSync(path));
    if (!cert.subjectAltName?.includes(`DNS:${domain}`)) return -1;
    return (new Date(cert.validTo).getTime() - Date.now()) / 86_400_000;
  } catch { return -1; }
}

function setDNS(name, value) {
  return new Promise((resolve, reject) => {
    const body = new URLSearchParams({ name, value }).toString();
    const req = request({
      socketPath: "/run/tailscale/tailscaled.sock", path: "/localapi/v0/set-dns", method: "POST",
      headers: { Host: "local-tailscaled.sock", "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body) },
    }, (res) => {
      let out = ""; res.on("data", (d) => out += d);
      res.on("end", () => res.statusCode === 200 ? resolve() : reject(new Error(`set-dns ${res.statusCode}: ${out.trim()}`)));
    });
    req.on("error", reject); req.end(body);
  });
}

async function waitForTXT(name, value, timeoutMs = 240_000) {
  const resolver = new Resolver(); resolver.setServers(["1.1.1.1", "8.8.8.8"]);
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try { if ((await resolver.resolveTxt(name)).some((r) => r.join("") === value)) return; } catch { /* not there yet */ }
    await sleep(5_000);
  }
  throw new Error(`TXT ${name} did not appear within ${timeoutMs / 1000}s`);
}

function is404(error) {
  return error?.response?.status === 404 || /404|not found/i.test(String(error?.message ?? error));
}

/** The download Let's Encrypt can answer with 404 just after issuing: retry it for a bounded time. */
async function download(client, order) {
  for (let attempt = 1; ; attempt += 1) {
    try { return await client.getCertificate(order); } catch (error) {
      if (!is404(error) || attempt >= 12) throw error;
      log(`download attempt ${attempt} got 404; retrying in ${attempt * 5}s`);
      await sleep(attempt * 5_000);
    }
  }
}

async function main() {
  // Caddy reads the certificate and key; the account key stays root-only.
  mkdirSync(dir, { recursive: true, mode: 0o750 });
  if (isRoot) chownSync(dir, 0, Number(execFileSync("getent", ["group", "caddy"]).toString().split(":")[2]));
  chmodSync(dir, 0o750);
  const left = daysLeft(files.crt);
  if (left > renewDays && !existsSync(files.pending)) { log(`${domain}: ${left.toFixed(1)} days left, nothing to do`); return true; }

  if (!existsSync(files.account)) writePrivate(files.account, await acme.crypto.createPrivateEcdsaKey("P-384"));
  const client = new acme.Client({
    directoryUrl: staging ? acme.directory.letsencrypt.staging : acme.directory.letsencrypt.production,
    accountKey: readFileSync(files.account),
  });
  await client.createAccount({ termsOfServiceAgreed: true });

  // A certificate already issued but not yet downloaded: fetch it instead of ordering again,
  // unless that order is invalid, expired, too old or cannot be downloaded: then order afresh.
  if (existsSync(files.pending)) {
    try {
      const pending = JSON.parse(readFileSync(files.pending, "utf8"));
      if (Date.now() - new Date(pending.at).getTime() > PENDING_MAX_DAYS * 86_400_000) throw new Error(`order from ${pending.at} is too old`);
      log(`${domain}: downloading the certificate issued at ${pending.at}`);
      const order = await client.getOrder({ url: pending.url });
      if (order.status === "invalid" || order.status === "expired") throw new Error(`order is ${order.status}`);
      const cert = await download(client, order);
      writePrivate(files.key, pending.key, "caddy");
      writePrivate(files.crt, cert, "caddy");
      rmSync(files.pending);
      log(`${domain}: certificate saved, ${daysLeft(files.crt).toFixed(1)} days left`);
      return true;
    } catch (error) {
      log(`${domain}: dropping the pending order (${error?.message ?? error}); ordering afresh`);
      rmSync(files.pending, { force: true });
    }
  }

  const key = await acme.crypto.createPrivateEcdsaKey("P-256");
  const [, csr] = await acme.crypto.createCsr({ commonName: domain, altNames: [domain] }, key);
  const order = await client.createOrder({ identifiers: [{ type: "dns", value: domain }] });
  for (const authz of await client.getAuthorizations(order)) {
    if (authz.status === "valid") continue;
    const challenge = authz.challenges.find((c) => c.type === "dns-01");
    if (!challenge) throw new Error("no dns-01 challenge offered");
    const value = await client.getChallengeKeyAuthorization(challenge);
    const name = `_acme-challenge.${domain}`;
    log(`publishing ${name} through tailscaled`);
    await setDNS(name, value);
    await waitForTXT(name, value);
    await client.completeChallenge(challenge);
    await client.waitForValidStatus(challenge);
  }
  const finalized = await client.finalizeOrder(order, csr);
  // Keep the order and its key before the risky download, so a failure is re-downloaded, not re-issued.
  writePrivate(files.pending, JSON.stringify({ url: finalized.url, at: new Date().toISOString(), key: key.toString() }));
  const cert = await download(client, finalized);
  writePrivate(files.key, key, "caddy");
  writePrivate(files.crt, cert, "caddy");
  rmSync(files.pending);
  log(`${domain}: certificate saved, ${daysLeft(files.crt).toFixed(1)} days left`);
  return true;
}

main().then((ok) => process.exit(ok ? 0 : 1), (error) => {
  log(`${domain}: failed: ${error?.message ?? error}${existsSync(files.pending) ? " (issued order kept; the next run downloads it)" : ""}`);
  process.exit(1);
});

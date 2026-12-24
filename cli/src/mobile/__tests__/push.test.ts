import { createPublicKey, verify } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encryptPayload, pushKeys, readPush, sendPush, setPushContent, subscribe, validSubscription, vapidAuthorization } from "../push.js";

let dir: string;
let path: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "flyd-push-")); path = join(dir, "mobile", "push.json"); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

// RFC 8291, Appendix A.
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  senderPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  receiverPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const endpoint = "https://web.push.apple.com/QH8tD3ex";
const subscription = { endpoint, p256dh: RFC.receiverPublic, auth: RFC.auth };

describe("phone alerts", () => {
  it("encrypts exactly as RFC 8291's worked example", () => {
    const body = encryptPayload(Buffer.from(RFC.plaintext), RFC.receiverPublic, RFC.auth, { salt: Buffer.from(RFC.salt, "base64url"), senderPrivate: Buffer.from(RFC.senderPrivate, "base64url") });
    expect(body.toString("base64url")).toBe(RFC.body);
  });

  it("signs a VAPID token the push service can check with the public key", () => {
    const keys = pushKeys(path);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    const header = vapidAuthorization(endpoint, keys, new Date("2026-12-24T10:00:00Z"));
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(key).toBe(keys.publicKey);
    const [head, claims, signature] = token!.split(".");
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toMatchObject({ aud: "https://web.push.apple.com", exp: Date.parse("2026-12-24T22:00:00Z") / 1000 });
    const point = Buffer.from(keys.publicKey, "base64url");
    const publicKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") }, format: "jwk" });
    expect(verify("sha256", Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url"))).toBe(true);
  });

  it("subscribes only to known push services", () => {
    expect(validSubscription(subscription)).toEqual(subscription);
    expect(validSubscription({ ...subscription, endpoint: "https://127.0.0.1/push" })).toBeNull();
    expect(validSubscription({ ...subscription, endpoint: "http://web.push.apple.com/x" })).toBeNull();
    expect(validSubscription({ ...subscription, endpoint: "https://web.push.apple.com.evil.test/x" })).toBeNull();
    expect(validSubscription({ ...subscription, auth: "short" })).toBeNull();
  });

  it("sends to each phone, hides the words when he asked, and forgets a phone that is gone", async () => {
    subscribe(subscription, path);
    subscribe({ ...subscription, endpoint: "https://fcm.googleapis.com/fcm/send/old" }, path);
    const sent: Array<{ url: string; headers: Record<string, string>; size: number }> = [];
    const send = async (url: string, init: { headers: Record<string, string>; body: Buffer }) => { sent.push({ url, headers: init.headers, size: init.body.length }); return { status: url.includes("old") ? 410 : 201 }; };
    expect(await sendPush("I can't reach the trading PC.", { path, send })).toBe(1);
    expect(sent.map((item) => item.headers["Content-Encoding"])).toEqual(["aes128gcm", "aes128gcm"]);
    expect(readPush(path)!.subscriptions.map((item) => item.endpoint)).toEqual([endpoint]);
    setPushContent("private", path);
    expect(await sendPush("I can't reach the trading PC.", { path, send })).toBe(1);
    // The ciphertext is the length of "Flyd has something for you." now, not of the line.
    expect(sent.at(-1)!.size).toBeLessThan(sent[0]!.size);
    expect(await sendPush("x", { path: join(dir, "none.json"), send })).toBe(0);
  });
});

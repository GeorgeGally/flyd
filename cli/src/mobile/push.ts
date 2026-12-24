// Phone alerts: standard Web Push (RFC 8030) with an encrypted payload (RFC 8291) and VAPID (RFC 8292). The phone
// page subscribes once, after he adds it to his home screen and allows alerts; Flyd then sends one HTTPS request to
// the phone's push service (Apple's for an iPhone). The push service sees only ciphertext. Keys and subscriptions
// stay in ~/.flyd/mobile/push.json, private to him. Sending goes only to known push services, never a URL a page chose.

import { createECDH, createCipheriv, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, type JsonWebKey } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FLYD_DIR } from "../lib/config.js";
import { assertNotRealFlydHome } from "../lib/test-home-guard.js";

export interface PushSubscription { endpoint: string; p256dh: string; auth: string; at: string }
export interface PushState {
  /** VAPID key pair: the public half, base64url uncompressed point, and the private half as a JWK. */
  publicKey: string;
  privateJwk: JsonWebKey;
  subscriptions: PushSubscription[];
  /** full: the line itself shows on the lock screen; private: only "Flyd has something for you". */
  content: "full" | "private";
}

/** Push services a subscription may point at: Apple, Google, Mozilla, Microsoft. */
const PUSH_HOSTS = /^(?:web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const b64 = (buffer: Buffer): string => buffer.toString("base64url");
const unb64 = (text: string): Buffer => Buffer.from(text, "base64url");

export const pushPath = (): string => join(process.env.FLYD_DIR?.trim() || FLYD_DIR, "mobile", "push.json");

export function readPush(path = pushPath()): PushState | null {
  try { return JSON.parse(readFileSync(path, "utf8")) as PushState; } catch { return null; }
}

function writePush(state: PushState, path: string): void {
  assertNotRealFlydHome(path);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const staging = `${path}.${process.pid}.tmp`;
  writeFileSync(staging, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(staging, path);
}

/** The keys, made on first use. */
export function pushKeys(path = pushPath()): PushState {
  const existing = readPush(path);
  if (existing?.publicKey && existing.privateJwk) return existing;
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const state: PushState = {
    publicKey: b64(Buffer.concat([Buffer.from([4]), unb64(jwk.x!), unb64(jwk.y!)])),
    privateJwk: privateKey.export({ format: "jwk" }), subscriptions: [], content: "full",
  };
  writePush(state, path);
  return state;
}

export function validSubscription(input: { endpoint?: unknown; p256dh?: unknown; auth?: unknown }): Omit<PushSubscription, "at"> | null {
  const { endpoint, p256dh, auth } = input;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string" || endpoint.length > 1_000) return null;
  let url: URL;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== "https:" || !PUSH_HOSTS.test(url.hostname) || url.username || url.password || url.port) return null;
  if (unb64(p256dh).length !== 65 || unb64(auth).length !== 16) return null;
  return { endpoint: url.href, p256dh, auth };
}

/** Keeps one subscription per endpoint, at most five phones. */
export function subscribe(input: Omit<PushSubscription, "at">, path = pushPath(), now = new Date()): PushState {
  const state = pushKeys(path);
  const next = { ...state, subscriptions: [...state.subscriptions.filter((item) => item.endpoint !== input.endpoint), { ...input, at: now.toISOString() }].slice(-5) };
  writePush(next, path);
  return next;
}

export function setPushContent(content: PushState["content"], path = pushPath()): PushState {
  const next = { ...pushKeys(path), content };
  writePush(next, path);
  return next;
}

/** RFC 8291 aes128gcm: the payload encrypted for one subscription. Salt and sender key are random unless a test fixes them. */
export function encryptPayload(payload: Buffer, p256dh: string, auth: string, fixed: { salt?: Buffer; senderPrivate?: Buffer } = {}): Buffer {
  const sender = createECDH("prime256v1");
  if (fixed.senderPrivate) sender.setPrivateKey(fixed.senderPrivate); else sender.generateKeys();
  const senderPublic = sender.getPublicKey();
  const receiver = unb64(p256dh);
  const secret = sender.computeSecret(receiver);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), receiver, senderPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", secret, unb64(auth), keyInfo, 32));
  const salt = fixed.salt ?? randomBytes(16);
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(senderPublic.length, 20);
  return Buffer.concat([header, senderPublic, body]);
}

/** RFC 8292: the Authorization header for one push service. */
export function vapidAuthorization(endpoint: string, state: Pick<PushState, "publicKey" | "privateJwk">, now = new Date()): string {
  const audience = new URL(endpoint).origin;
  const header = b64(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  // A contact the push service may use; nothing about him.
  const subject = process.env.FLYD_PUSH_SUBJECT?.trim() || "mailto:push@flyd.invalid";
  const claims = b64(Buffer.from(JSON.stringify({ aud: audience, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: subject })));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key: createPrivateKey({ key: state.privateJwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64(signature)}, k=${state.publicKey}`;
}

export type PushSender = (url: string, init: { method: string; headers: Record<string, string>; body: Buffer; signal: AbortSignal }) => Promise<{ status: number }>;

/** Sends one alert to every subscribed phone. Returns how many push services took it; a gone subscription is removed. */
export async function sendPush(line: string, options: { path?: string; send?: PushSender; tag?: string; now?: Date } = {}): Promise<number> {
  const path = options.path ?? pushPath();
  const state = readPush(path);
  if (!state?.subscriptions.length) return 0;
  const send = options.send ?? (process.env.VITEST || process.env.FLYD_NO_NOTIFY === "1" ? undefined : (url, init) => fetch(url, { ...init, body: new Uint8Array(init.body) }));
  if (!send) return 0;
  const body = state.content === "private" ? "Flyd has something for you." : line.replace(/\s+/g, " ").slice(0, 300);
  const payload = Buffer.from(JSON.stringify({ title: "Flyd", body, tag: options.tag ?? "flyd" }));
  let delivered = 0;
  const gone = new Set<string>();
  for (const subscription of state.subscriptions) {
    try {
      const response = await send(subscription.endpoint, {
        method: "POST",
        headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high",
          Authorization: vapidAuthorization(subscription.endpoint, state, options.now) },
        body: encryptPayload(payload, subscription.p256dh, subscription.auth), signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 404 || response.status === 410) gone.add(subscription.endpoint);
      else if (response.status >= 200 && response.status < 300) delivered++;
    } catch { /* that push service is unreachable now; the post stays unheard and is tried again */ }
  }
  if (gone.size) {
    const current = readPush(path);
    if (current) writePush({ ...current, subscriptions: current.subscriptions.filter((item) => !gone.has(item.endpoint)) }, path);
  }
  return delivered;
}

/** The phone page's service worker: shows an alert and opens Flyd when it is tapped. No personal content. */
export const SERVICE_WORKER = `self.addEventListener('push',event=>{let data={};try{data=event.data?event.data.json():{}}catch{data={body:event.data?event.data.text():''}}event.waitUntil(self.registration.showNotification(data.title||'Flyd',{body:data.body||'Flyd has something for you.',tag:data.tag||'flyd',icon:'/icon-192.png',badge:'/icon-192.png',data:{url:'/'}}))});self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const client of list){if('focus' in client)return client.focus()}return clients.openWindow('/')}))});`;

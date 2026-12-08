// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWhatsAppPage } from "../whatsapp-page.js";
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("People artefact", () => {
  it("renders hostile messages as text, reviews immutable recipient/body, and sends once on a click", async () => {
    let sent = 0;
    vi.stubGlobal("setInterval", vi.fn());
    vi.stubGlobal("fetch", vi.fn(async (_url, options) => {
      const { name, input } = JSON.parse(options.body); let result: unknown;
      if (name === "whatsapp_status") result = { paired: true, state: "connected" };
      if (name === "whatsapp_search") result = { chats: [{ id: "123@s.whatsapp.net", name: "Erica", latest: Date.now() }] };
      if (name === "whatsapp_read") result = { messages: [{ sender: "123@s.whatsapp.net", text: '<img src=x onerror="window.pwned=true">', timestamp: Date.now() }] };
      if (name === "whatsapp_draft") result = { id: "draft-1", recipient: { id: input.chat, name: "Erica" }, body: input.body };
      if (name === "whatsapp_send") { sent++; result = { status: "sent" }; }
      return new Response(JSON.stringify({ result }), { status: 200 });
    }));
    const html = renderWhatsAppPage("test-token");
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle(); (document.querySelector(".chat") as HTMLButtonElement).click(); await settle();
    expect(document.querySelector(".messages img")).toBe(null);
    expect(document.querySelector(".messages")?.textContent).toContain("<img");
    const body = document.querySelector("textarea")!; body.value = "See you soon"; body.dispatchEvent(new Event("input"));
    (document.getElementById("draft") as HTMLButtonElement).click(); await settle();
    expect(sent).toBe(0); expect(document.getElementById("review")!.hidden).toBe(false);
    expect(document.getElementById("review-to")!.textContent).toContain("123@s.whatsapp.net");
    expect(document.getElementById("review-body")!.textContent).toBe("See you soon");
    const send = document.getElementById("send") as HTMLButtonElement; send.click(); send.click(); await settle();
    expect(sent).toBe(1); expect(document.getElementById("notice")!.textContent).toContain("Sent to Erica");
  });
  it("uses Flyd styles, responsive layout and reduced-motion support without remote assets", () => {
    const html = renderWhatsAppPage("token");
    expect(html).toContain("prefers-reduced-motion"); expect(html).toContain("max-width:520px");
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=/);
  });
  it("offers the live pairing code in the page while WhatsApp is unlinked", async () => {
    vi.stubGlobal("setInterval", vi.fn());
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      if (url === "/api/whatsapp-pair") return new Response(JSON.stringify({ result: { paired: false } }), { status: 200 });
      const { name } = JSON.parse(options.body); let result: unknown;
      if (name === "whatsapp_status") result = { paired: false, state: "disconnected" };
      return new Response(JSON.stringify({ result }), { status: 200 });
    }));
    const html = renderWhatsAppPage("test-token");
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle();
    const qr = document.querySelector(".qr") as HTMLImageElement;
    expect(qr.src).toContain("/api/whatsapp-qr?token=test-token");
    expect(document.getElementById("messages")!.textContent).toContain("Link a device");
    expect(document.body.textContent).not.toContain("flyd whatsapp connect");
  });
  it("keeps an open conversation when a later poll finds WhatsApp linked", async () => {
    const at = 1_700_000_000_000;
    let poll: (() => unknown) | undefined;
    vi.stubGlobal("setInterval", vi.fn((fn: () => unknown) => { poll = fn; }));
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options: { body: string }) => {
      const { name } = JSON.parse(options.body); let result: unknown;
      if (name === "whatsapp_status") result = { paired: true, state: "connected" };
      if (name === "whatsapp_search") result = { chats: [{ id: "123@s.whatsapp.net", name: "Erica", latest: at }] };
      if (name === "whatsapp_read") result = { messages: [{ sender: "123@s.whatsapp.net", text: "See you soon", timestamp: at }] };
      return new Response(JSON.stringify({ result }), { status: 200 });
    }));
    const html = renderWhatsAppPage("test-token");
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle();
    (document.querySelector(".chat") as HTMLButtonElement).click(); await settle();
    expect(document.getElementById("messages")!.textContent).toContain("See you soon");
    await poll!(); await settle();
    expect(document.getElementById("messages")!.textContent).toContain("See you soon");
    expect(document.getElementById("messages")!.textContent).not.toContain("More conversation");
  });
  it("lets George set the link offer aside, says why a try failed, and brings it back on request", async () => {
    vi.stubGlobal("setInterval", vi.fn());
    try { localStorage.clear(); } catch { /* storage unavailable */ }
    const actions: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, options: { body: string }) => {
      if (url === "/api/whatsapp-pair") { const { action } = JSON.parse(options.body); actions.push(action); return new Response(JSON.stringify({ result: { paired: false, ...(action === "start" ? { error: "WhatsApp did not accept the link." } : {}) } }), { status: 200 }); }
      return new Response(JSON.stringify({ result: { paired: false, state: "disconnected" } }), { status: 200 });
    }));
    const html = renderWhatsAppPage("test-token");
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle();
    expect(document.querySelector(".link-error")!.textContent).toContain("did not accept the link");
    (document.getElementById("link-later") as HTMLButtonElement).click(); await settle();
    expect(actions).toEqual(["start", "stop"]);
    expect(document.querySelector(".qr")).toBe(null);
    expect(document.getElementById("messages")!.textContent).toContain("WhatsApp is not linked.");
    (document.getElementById("link-again") as HTMLButtonElement).click(); await settle();
    expect(actions.at(-1)).toBe("start");
    expect(document.querySelector(".qr")).not.toBe(null);
  });
  it("says in the conversation list why it is empty, since a phone shows only the list", async () => {
    vi.stubGlobal("setInterval", vi.fn());
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Accounts are not enabled on this Flyd host yet" }), { status: 503 })));
    const html = renderWhatsAppPage("test-token");
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle();
    expect(document.getElementById("chats")!.textContent).toBe("Accounts are not enabled on this Flyd host yet");
  });
  it("tells a hosted phone where to link, in the column it can see, without asking to pair", async () => {
    vi.stubGlobal("setInterval", vi.fn());
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { urls.push(url); return new Response(JSON.stringify({ result: { paired: false, state: "disconnected" } }), { status: 200 }); }));
    const html = renderWhatsAppPage("test-token", { host: "your PC" });
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle();
    expect(document.getElementById("chats")!.textContent).toContain("Link WhatsApp on your PC");
    expect(document.getElementById("chats")!.textContent).toContain("sudo flyd-mobile-admin whatsapp connect");
    expect(document.querySelector(".qr")).toBe(null);
    expect(urls).toEqual(["/api/whatsapp"]);
  });
  it.each([
    ["Offline.", async () => { throw new TypeError("Load failed"); }],
    ["Flyd is not answering.", async () => new Response("<html></html>", { status: 502 })],
  ])("shows \"%s\" in plain words when People cannot reach Flyd", async (text, fetch) => {
    vi.stubGlobal("setInterval", vi.fn());
    vi.stubGlobal("fetch", vi.fn(fetch));
    const html = renderWhatsAppPage("test-token", { host: "your PC" });
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle();
    expect(document.getElementById("chats")!.textContent).toBe(text);
  });
  it.each([
    ["desktop", undefined, false],
    ["phone", { host: "your PC" }, true],
  ] as const)("dates an older message on the %s view only when it is the phone", async (_view, mobile, dated) => {
    vi.stubGlobal("setInterval", vi.fn());
    const at = new Date(2023, 10, 14, 12, 0).getTime();
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options: { body: string }) => {
      const { name } = JSON.parse(options.body);
      const result = name === "whatsapp_status" ? { paired: true, state: "connected" } : name === "whatsapp_search" ? { chats: [{ id: "123@s.whatsapp.net", name: "Erica", latest: at }] } : { messages: [{ sender: "123@s.whatsapp.net", text: "See you soon", timestamp: at }] };
      return new Response(JSON.stringify({ result }), { status: 200 });
    }));
    const html = renderWhatsAppPage("test-token", mobile);
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].replace(/<script>[\s\S]*<\/script>/, "");
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])();
    await settle();
    (document.querySelector(".chat") as HTMLButtonElement).click(); await settle();
    const day = new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    expect(document.querySelector(".message .meta")!.textContent!.includes(day)).toBe(dated);
  });
});

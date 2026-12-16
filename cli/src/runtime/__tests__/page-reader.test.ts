import { describe, expect, it } from "vitest";
import type { FetchLike } from "../../evidence/adapters/common.js";
import { ProviderCooldowns } from "../../evidence/provider-cooldown.js";
import { readPage } from "../page-reader.js";

const lookup = async () => ["93.184.216.34"];
const readerReply = (content: string, httpStatus = 200) =>
  new Response(JSON.stringify({ data: { title: "Read by reader", content, httpStatus } }), { status: 200 });

function network(direct: () => Response | Promise<Response>, reader: () => Response = () => readerReply("The whole article.")) {
  const asked: string[] = [];
  const fetchFn: FetchLike = async (input, init) => {
    const viaReader = new URL(String(input)).host === "r.jina.ai";
    asked.push(viaReader ? `reader ${JSON.parse(String(init?.body)).url}` : `direct ${String(input)}`);
    return viaReader ? reader() : direct();
  };
  return { asked, fetchFn, read: (url: string, cooldowns = new ProviderCooldowns()) => readPage(fetchFn, url, { lookup, cooldowns, env: {} }) };
}

describe("reading a page", () => {
  it("uses the page itself when it loads", async () => {
    const net = network(() => new Response("<p>Plenty of words here.</p>"));
    expect(await net.read("https://example.org/a")).toEqual({ via: "direct", body: "<p>Plenty of words here.</p>" });
    expect(net.asked).toEqual(["direct https://example.org/a"]);
  });

  it.each([
    ["is refused", () => new Response("no", { status: 403 })],
    ["cannot connect", () => { throw new TypeError("fetch failed"); }],
    ["is an empty script shell", () => new Response("<body><noscript>Please enable JavaScript to continue</noscript></body>")],
    ["is a PDF", () => new Response("%PDF-1.7", { headers: { "content-type": "application/pdf" } })],
  ])("falls back to the reader when the page %s", async (_name, direct) => {
    const net = network(direct as () => Response);
    expect(await net.read("https://example.org/a")).toMatchObject({ via: "reader", body: "The whole article.", title: "Read by reader" });
  });

  it("says which steps failed when neither loads", async () => {
    const net = network(() => new Response("", { status: 503 }), () => new Response("", { status: 429 }));
    await expect(net.read("https://example.org/a")).rejects.toThrow(/HTTP 503.*reader service.*too many requests/);
  });

  it("does not accept the reader's copy of an error page", async () => {
    const net = network(() => new Response("", { status: 403 }), () => readerReply("Access denied", 403));
    await expect(net.read("https://example.org/a")).rejects.toThrow(/HTTP 403/);
  });

  it("rests the reader after a 429", async () => {
    const net = network(() => new Response("", { status: 403 }), () => new Response("", { status: 429 }));
    const cooldowns = new ProviderCooldowns();
    await net.read("https://example.org/a", cooldowns).catch(() => undefined);
    await net.read("https://example.org/b", cooldowns).catch(() => undefined);
    expect(net.asked.filter((line) => line.startsWith("reader"))).toHaveLength(1);
  });

  it.each([401, 404, 410])("does not send a page that answered %i to the reader", async (status) => {
    const net = network(() => new Response("", { status }));
    await expect(net.read("https://example.org/a")).rejects.toThrow(`HTTP ${status}`);
    expect(net.asked).toHaveLength(1);
  });

  it("never hands the reader a private address, a redirect to one, or a link carrying a secret", async () => {
    const local = network(() => new Response("x"));
    await expect(local.read("http://127.0.0.1:4815/health")).rejects.toThrow(/Blocked/);
    expect(local.asked).toEqual([]);
    const redirect = network(() => new Response("", { status: 302, headers: { location: "http://10.0.0.1/" } }));
    await expect(redirect.read("https://example.org/a")).rejects.toThrow(/Blocked/);
    const signed = network(() => new Response("", { status: 403 }));
    await expect(signed.read("https://example.org/file?X-Amz-Signature=abc")).rejects.toThrow(/private link/);
    for (const net of [redirect, signed]) expect(net.asked.some((line) => line.startsWith("reader"))).toBe(false);
  });

  it.each([
    "https://example.org/s/Xk3jQ9vL2mNpR7tW",
    "https://example.org/d/1A2b3C4d5E6f7G8h9I0j/view",
    "https://example.org/share/anything",
    "https://example.org/files/9f1c2d3e-4b5a-6789-abcd-ef0123456789",
    "https://example.org/x/aB3dE6gH9jK2mN5pQ8sT1vW4yZ",
    "https://docs.google.com/document/d/abc/edit",
    "https://www.notion.so/page",
    "https://www.dropbox.com/s/abc/file.pdf",
  ])("does not forward a private-looking link to the reader: %s", async (link) => {
    const net = network(() => new Response("", { status: 403 }));
    await expect(net.read(link)).rejects.toThrow(/private link/);
    expect(net.asked.some((line) => line.startsWith("reader"))).toBe(false);
  });

  it("still reads a private-looking link directly", async () => {
    const net = network(() => new Response("<p>Plenty of words here.</p>"));
    expect(await net.read("https://example.org/s/Xk3jQ9vL2mNpR7tW")).toMatchObject({ via: "direct" });
  });

  it("does not forward a page whose meta refresh points at a private link", async () => {
    const net = network(() => new Response(`<meta http-equiv="refresh" content="0;url=/share/abc">`));
    const result = await net.read("https://example.org/");
    expect(result.via).toBe("direct");
    expect(net.asked.some((line) => line.startsWith("reader"))).toBe(false);
  });

  it("still forwards ordinary article slugs and numeric ids to the reader", async () => {
    const net = network(() => new Response("", { status: 403 }));
    await net.read("https://example.org/2026/12/some-long-article-title-about-ducks-and-ponds-1234567890").catch(() => undefined);
    expect(net.asked.some((line) => line.startsWith("reader"))).toBe(true);
  });

  it("follows a meta refresh", async () => {
    const pages = [new Response(`<meta http-equiv="refresh" content="0;url=index.php">`), new Response("<p>Home</p>")];
    const net = network(() => pages.shift()!);
    expect(await net.read("https://example.org/")).toMatchObject({ via: "direct", body: "<p>Home</p>" });
    expect(net.asked[1]).toBe("direct https://example.org/index.php");
  });
});

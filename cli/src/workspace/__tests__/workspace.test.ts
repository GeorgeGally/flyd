import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClaudeCodeTranscriptSource } from "../../conversation-view/claude-code-source.js";
import { FirstmateInbox } from "../../conversation-view/firstmate-inbox.js";
import { renderPage } from "../../conversation-view/page.js";
import { ConversationViewServer } from "../../conversation-view/server.js";
import { dispatchDesignMate, readContext } from "../../command/design-mate.js";
import { csvExceeds, parseCsv, toCsv } from "../csv.js";
import { evaluateFormula } from "../formula.js";
import { EDITOR_STALE_MS, framePage, WorkspaceRoutes } from "../routes.js";
import { docLabel, widgetLabel, widgetOf, WorkspaceError, WorkspaceStore } from "../store.js";
import { unzip, zip } from "../zip.js";

function png(red: number, green: number, blue: number): Buffer {
  const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type, "latin1"), data]); const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, sum]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from([0, red, green, blue]))), chunk("IEND", Buffer.alloc(0))]);
}
const RED = png(200, 30, 30);
const FILE = "a1b2c3d4e5f6a7b8c9d0";
const image = (id = "img1", fileId = FILE) => ({ id, type: "image", fileId, x: 0, y: 0, width: 10, height: 10, version: 1 });
const box = (id = "box1") => ({ id, type: "rectangle", x: 0, y: 0, width: 10, height: 10, version: 1 });

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "flyd-workspace-")); });
afterEach(() => { rmSync(home, { recursive: true, force: true }); for (const sibling of readdirSync(tmpdir())) if (sibling.startsWith(`${home.split("/").pop()}.`)) rmSync(join(tmpdir(), sibling), { recursive: true, force: true }); });

describe("the calculator's arithmetic", () => {
  const value = (formula: string, variables: Record<string, number> = {}) => evaluateFormula(formula, variables);
  it("works out sums, order, brackets, powers, a minus in front, and its few functions", () => {
    expect(value("1 + 2 * 3")).toEqual({ value: 7 });
    expect(value("(1 + 2) * 3")).toEqual({ value: 9 });
    expect(value("2 ^ 3 ^ 2")).toEqual({ value: 512 });
    expect(value("-2 ^ 2")).toEqual({ value: -4 });
    expect(value("10 / 4 - .5")).toEqual({ value: 2 });
    expect(value("1.5e2")).toEqual({ value: 150 });
    expect(value("round(price * copies * 1.1, 2)", { price: 12.5, copies: 40 })).toEqual({ value: 550 });
    expect(value("max(1, Price, 3) + min(4, 2) + abs(-1) + sqrt(9) + floor(2.9) + ceil(2.1)", { price: 9 })).toEqual({ value: 9 + 2 + 1 + 3 + 2 + 3 });
  });
  it("says why a formula cannot be worked out, and never throws", () => {
    expect(value("")).toEqual({ error: "Write a formula, such as price * quantity" });
    expect(value("1 / 0")).toEqual({ error: "That divides by zero" });
    expect(value("price * 2")).toEqual({ error: "There is no value called price" });
    expect(value("(1 + 2")).toEqual({ error: "A bracket is not closed" });
    expect(value("1 +")).toEqual({ error: "The formula stops short" });
    expect(value("1 2")).toEqual({ error: '"2" is in the wrong place' });
    expect(value("sqrt(-1)")).toEqual({ error: "sqrt of a negative number" });
    expect(value("10 ^ 400")).toEqual({ error: "The result is not a number that can be shown" });
    expect(value("x".repeat(201))).toEqual({ error: "A formula is at most 200 characters" });
    expect(value("(".repeat(60) + "1" + ")".repeat(60))).toEqual({ error: "The formula is nested too deeply" });
  });
  it("runs nothing that is not arithmetic", () => {
    (globalThis as Record<string, unknown>).__formulaRan = false;
    for (const attack of ["globalThis.__formulaRan = true", "constructor('return 1')()", "process.exit(1)", "a = 1", "`x`", "1; 2", "[1][0]", "toString()", "__proto__", "require('fs')"]) {
      expect(evaluateFormula(attack, { a: 1 })).toHaveProperty("error");
    }
    expect((globalThis as Record<string, unknown>).__formulaRan).toBe(false);
  });
});

describe("tables as comma-separated text", () => {
  it("reads quotes, commas, line breaks inside a cell and either line ending, within the table's limits", () => {
    expect(parseCsv('﻿Item,Cost\r\n"A2, ""matte""",12\n"two\nlines",3\n\n')).toEqual([["Item", "Cost"], ['A2, "matte"', "12"], ["two\nlines", "3"]]);
    expect(parseCsv(Array.from({ length: 400 }, (_, row) => `r${row}`).join("\n"))).toHaveLength(201);
    expect(parseCsv(Array.from({ length: 30 }, (_, column) => `c${column}`).join(","))[0]).toHaveLength(12);
  });
  it("writes what a spreadsheet reads back, with a cell that looks like a formula made plain text", () => {
    const rows = [["Item", "Cost"], ['A2, "matte"', "=1+1"], ["@x", "-3+cmd"], ["plain", "3"]];
    expect(toCsv(rows)).toBe('Item,Cost\r\n"A2, ""matte""",\'=1+1\r\n\'@x,\'-3+cmd\r\nplain,3\r\n');
    // A number with a sign is a number, and comes back exactly as it went out.
    const signed = [["n"], ["-5"], ["+2.5"], ["-1e3"], ["-.5"]];
    expect(toCsv(signed)).toBe("n\r\n-5\r\n+2.5\r\n-1e3\r\n-.5\r\n");
    expect(parseCsv(toCsv(signed))).toEqual(signed);
    expect(csvExceeds(Array.from({ length: 300 }, (_, row) => `r${row}`).join("\n"))).toBe(true);
    expect(csvExceeds("a,b\n1,2\n")).toBe(false);
  });
});

describe("a board as one .zip", () => {
  it("is an archive the system's own unzip reads, and reads back what it wrote", () => {
    const entries = [{ name: "manifest.json", data: Buffer.from("{}") }, { name: "docs/doc-abc123.md", data: Buffer.from("héllo\n".repeat(500)) }, { name: "files/x.png", data: RED }];
    const archive = zip(entries);
    expect(unzip(archive)).toEqual(entries);
    writeFileSync(join(home, "a.zip"), archive);
    const listed = execFileSync("unzip", ["-t", join(home, "a.zip")], { encoding: "utf8" });
    expect(listed).toContain("No errors detected");
    expect(execFileSync("unzip", ["-p", join(home, "a.zip"), "docs/doc-abc123.md"], { encoding: "utf8" })).toBe("héllo\n".repeat(500));
  });
  it("refuses names that would land outside the folder, damage, and an archive that swells past the limit", () => {
    expect(() => zip([{ name: "../escape", data: Buffer.from("x") }])).toThrow(/Not a name/);
    expect(() => zip([{ name: "/abs", data: Buffer.from("x") }])).toThrow(/Not a name/);
    const good = zip([{ name: "a.txt", data: Buffer.from("x".repeat(100_000)) }]);
    expect(() => unzip(good, { entries: 10, bytes: 1000 })).toThrow(/too large/);
    // Entries other tools add, and any name that points elsewhere, are passed over on reading, never written.
    const other = zip([{ name: "keep.txt", data: Buffer.from("k") }, { name: "__MACOSX/x", data: Buffer.from("m") }]);
    const renamed = Buffer.from(other.toString("latin1").replace(/__MACOSX\/x/g, "../escapes").replace(/keep\.txt/g, ".DS_Stor"), "latin1");
    expect(unzip(other).map((entry) => entry.name)).toEqual(["keep.txt", "__MACOSX/x"]);
    expect(unzip(renamed)).toEqual([]);
    expect(unzip(zip([{ name: "files/_leading-underscore.png", data: Buffer.from("x") }]))[0]!.name).toBe("files/_leading-underscore.png");
    expect(() => unzip(Buffer.from("not a zip at all"))).toThrow(/not a zip/);
    const broken = Buffer.from(good); broken[40] ^= 0xff;
    expect(() => unzip(broken)).toThrow(/damaged/);
  });
});

describe("the Workspace store", () => {
  it("saves a board only from the revision it was made from, keeps the one before, and never loses a picture it shows", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    expect(store.readBoard()).toEqual({ revision: 0, elements: [], view: { scrollX: 0, scrollY: 0, zoom: { value: 1 }, viewBackgroundColor: "#ffffff" }, files: [] });
    expect(store.saveBoard({ baseRevision: 0, elements: [box()], view: { scrollX: 12, scrollY: -4, zoom: { value: 1.5 }, theme: "dark", selectedElementIds: { box1: true } } })).toEqual({ revision: 1 });
    // The view is where he was looking; the theme and what was selected are not kept.
    expect(store.readBoard().view).toEqual({ scrollX: 12, scrollY: -4, zoom: { value: 1.5 }, viewBackgroundColor: "#ffffff" });

    // A window that read revision 0 cannot save over revision 1.
    const stale = (() => { try { store.saveBoard({ baseRevision: 0, elements: [], view: {} }); return null; } catch (error) { return error as WorkspaceError; } })();
    expect(stale).toMatchObject({ status: 409, detail: { revision: 1 } });
    expect(store.readBoard().elements).toEqual([box()]);

    // A picture is saved before the board that shows it, or the board is refused.
    expect(() => store.saveBoard({ baseRevision: 1, elements: [box(), image()], view: {} })).toThrow(/has not been saved yet/);
    expect(store.putFile(FILE, RED)).toEqual({ id: FILE, mimeType: "image/png" });
    expect(store.saveBoard({ baseRevision: 1, elements: [box(), image()], view: {} })).toEqual({ revision: 2 });
    expect(store.readBoard().files).toEqual([{ id: FILE, mimeType: "image/png" }]);
    expect(store.fileBytes(FILE)!.bytes.equals(RED)).toBe(true);
    expect(JSON.parse(readFileSync(join(home, "ws", "scene.previous"), "utf8")).flyd.revision).toBe(1);
    // Images are not inside the scene file, so it stays small however many there are.
    expect(readFileSync(join(home, "ws", "scene.excalidraw"), "utf8")).not.toContain("base64");
  });

  it("falls back to the save before when the newest scene file is unreadable", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    store.saveBoard({ baseRevision: 0, elements: [box("a")], view: {} });
    store.saveBoard({ baseRevision: 1, elements: [box("a"), box("b")], view: {} });
    writeFileSync(join(home, "ws", "scene.excalidraw"), '{"type":"excalidraw","elem');
    expect(store.readBoard()).toMatchObject({ revision: 1, elements: [box("a")] });
    // Saving from there does not copy the damaged file over the only good one.
    store.saveBoard({ baseRevision: 1, elements: [box("a"), box("c")], view: {} });
    expect(JSON.parse(readFileSync(join(home, "ws", "scene.previous"), "utf8")).elements).toEqual([box("a")]);
    expect(store.readBoard()).toMatchObject({ revision: 2, elements: [box("a"), box("c")] });
    // With neither copy readable it says so, and changes nothing, instead of showing an empty board to save over them.
    writeFileSync(join(home, "ws", "scene.excalidraw"), "{");
    writeFileSync(join(home, "ws", "scene.previous"), "{");
    expect(() => store.readBoard()).toThrow(/cannot be read/);
    expect(() => store.saveBoard({ baseRevision: 0, elements: [], view: {} })).toThrow(/cannot be read/);
    expect(readFileSync(join(home, "ws", "scene.previous"), "utf8")).toBe("{");
  });

  it("keeps only real images, under ids that cannot name another place", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    expect(() => store.putFile("../../etc/passwd", RED)).toThrow(/Not an image id/);
    expect(() => store.putFile("short", RED)).toThrow(/Not an image id/);
    expect(() => store.putFile(FILE, Buffer.from("<svg onload=alert(1)>"))).toThrow(/Only PNG, JPEG, GIF and WebP/);
    expect(() => store.putFile(FILE, Buffer.alloc(0))).toThrow(/at most/);
    expect(() => store.putFile(FILE, Buffer.concat([RED, Buffer.alloc(12 * 1024 * 1024)]))).toThrow(/at most 12MB/);
    expect(store.fileBytes("../scene")).toBeNull();
    expect(existsSync(join(home, "ws", "files")) ? readdirSync(join(home, "ws", "files")) : []).toEqual([]);
    // A link planted where an image would be is not served.
    mkdirSync(join(home, "ws", "files"), { recursive: true });
    writeFileSync(join(home, "secret.png"), RED);
    symlinkSync(join(home, "secret.png"), join(home, "ws", "files", `${FILE}.png`));
    expect(store.fileBytes(FILE)).toBeNull();
  });

  it("refuses what a board must not hold, and drops links that could run", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    expect(() => store.saveBoard({ baseRevision: 0, elements: "nope", view: {} })).toThrow(/list of elements/);
    expect(() => store.saveBoard({ baseRevision: 0, elements: [{ type: "rectangle" }], view: {} })).toThrow(/no id or type/);
    expect(() => store.saveBoard({ baseRevision: 0, elements: [{ id: "e", type: "embeddable", link: "https://example.com" }], view: {} })).toThrow(/embedded page/);
    expect(() => store.saveBoard({ baseRevision: 0, elements: [{ id: "i", type: "image", fileId: "../x" }], view: {} })).toThrow(/names no file/);
    expect(() => store.saveBoard({ baseRevision: 0, elements: Array.from({ length: 5001 }, (_, index) => box(`b${index}`)), view: {} })).toThrow(/at most 5000/);
    store.saveBoard({ baseRevision: 0, elements: [{ ...box("a"), link: "javascript:alert(1)" }, { ...box("b"), link: "https://example.com/x" }, { ...box("c"), link: "file:///etc/passwd" }], view: {} });
    expect(store.readBoard().elements.map((element) => element.link)).toEqual([null, "https://example.com/x", null]);
  });

  it("keeps a document as plain Markdown, saved only from the text it was edited from", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    const empty = store.readDoc("doc-abc12345");
    expect(empty.content).toBe("");
    const words = `# Poster brief\n\n${Array.from({ length: 500 }, (_, index) => `w${index}`).join(" ")}`;
    const saved = store.saveDoc("doc-abc12345", { base: empty.revision, content: words });
    expect(readFileSync(join(home, "ws", "docs", "doc-abc12345.md"), "utf8")).toBe(words);
    expect(saved.label.split("\n").slice(0, 2)).toEqual(["Document", "Poster brief"]);
    expect(saved.label).toContain("503 words");
    expect(() => store.saveDoc("doc-abc12345", { base: empty.revision, content: "overwrite" })).toThrow(/changed somewhere else/);
    expect(store.readDoc("doc-abc12345").content).toBe(words);
    expect(() => store.saveDoc("doc-abc12345", { base: saved.revision, content: "x".repeat(200_001) })).toThrow(/at most 200000/);
    expect(() => store.readDoc("doc-../../x")).toThrow(/Not a card id/);
    expect(() => store.readDoc("table-abc12345")).toThrow(/Not a document id/);
    expect(docLabel("")).toBe("Document\nUntitled\n0 words");
  });

  it("keeps a table and a calculator within their limits, and never changes one into the other", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    const table = store.readWidget("table-abc12345");
    expect(table.value).toEqual({ kind: "table", title: "", columns: ["Column 1"], rows: [] });
    const saved = store.saveWidget("table-abc12345", { base: table.revision, value: { kind: "table", title: "Costs", columns: ["Item", "Cost"], rows: [["Poster", "12", "dropped"], ["Flyer"]] } });
    expect(saved.value).toEqual({ kind: "table", title: "Costs", columns: ["Item", "Cost"], rows: [["Poster", "12"], ["Flyer", ""]] });
    expect(saved.label).toBe("Table\nCosts\n2 rows × 2 columns\nItem · Cost");
    expect(() => store.saveWidget("table-abc12345", { base: saved.revision, value: { kind: "calc" } })).toThrow(/keeps the kind/);
    expect(() => store.saveWidget("table-abc12345", { base: table.revision, value: saved.value })).toThrow(/changed somewhere else/);
    const big = widgetOf({ kind: "table", columns: Array.from({ length: 40 }, (_, index) => `c${index}`), rows: Array.from({ length: 900 }, () => ["x".repeat(9000)]) });
    expect(big.kind === "table" && [big.columns.length, big.rows.length, big.rows[0]![0]!.length]).toEqual([12, 200, 500]);

    const calc = store.readWidget("calc-abc12345");
    const made = store.saveWidget("calc-abc12345", { base: calc.revision, value: { kind: "calc", title: "Print run", formula: "price * copies", variables: [{ name: "price", label: "Each", value: 12.5 }, { name: "copies", value: "40" }, { name: "PRICE", value: 1 }, { name: "2bad", value: 1 }, { name: "x", value: "NaN" }] } });
    expect(made.value.kind === "calc" && made.value.variables).toEqual([{ name: "price", label: "Each", value: 12.5 }, { name: "copies", label: "", value: 40 }, { name: "x", label: "", value: 0 }]);
    expect(widgetLabel(made.value)).toBe("Calculator\nPrint run\nprice * copies\n= 500");
    expect(() => widgetOf({ kind: "script" })).toThrow(/table or a calculator/);
  });

  it("exports the whole board and brings it back, keeping the board that was there", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    store.putFile(FILE, RED);
    const card = (id: string, cardId: string, kind: string) => ({ ...box(id), customData: { flyd: { kind, id: cardId } } });
    const cards = [card("c1", "doc-abc12345", "doc"), card("c2", "calc-abc12345", "calc")];
    store.saveBoard({ baseRevision: 0, elements: [box(), image(), ...cards], view: { scrollX: 5, scrollY: 6, zoom: { value: 2 } } });
    store.saveDoc("doc-abc12345", { base: store.readDoc("doc-abc12345").revision, content: "# Brief\n\nwords" });
    store.saveWidget("calc-abc12345", { base: store.readWidget("calc-abc12345").revision, value: { kind: "calc", title: "T", formula: "1+1", variables: [] } });
    // A card he deleted from the board stays on disk but is not exported.
    store.saveDoc("doc-deleted99", { base: store.readDoc("doc-deleted99").revision, content: "gone from the board" });
    const archive = store.exportArchive();
    const names = unzip(archive).map((entry) => entry.name).sort();
    expect(names).toEqual(["docs/doc-abc12345.md", `files/${FILE}.png`, "manifest.json", "scene.excalidraw", "widgets/calc-abc12345.json"]);
    // The scene in the archive carries its pictures, so it opens in Excalidraw on its own.
    const scene = JSON.parse(unzip(archive).find((entry) => entry.name === "scene.excalidraw")!.data.toString("utf8"));
    expect(scene.files[FILE].dataURL).toBe(`data:image/png;base64,${RED.toString("base64")}`);

    const elsewhere = new WorkspaceStore(join(home, "other"));
    elsewhere.saveBoard({ baseRevision: 0, elements: [box("old")], view: {} });
    expect(elsewhere.importArchive(archive)).toEqual({ revision: 2, images: 1, documents: 1, widgets: 1 });
    expect(elsewhere.readBoard()).toMatchObject({ revision: 2, elements: [box(), image(), ...cards], view: { scrollX: 5, scrollY: 6, zoom: { value: 2 } }, files: [{ id: FILE, mimeType: "image/png" }] });
    expect(elsewhere.fileBytes(FILE)!.bytes.equals(RED)).toBe(true);
    expect(elsewhere.readDoc("doc-abc12345").content).toBe("# Brief\n\nwords");
    expect(elsewhere.readWidget("calc-abc12345").value).toMatchObject({ kind: "calc", formula: "1+1" });
    // The board that was there is beside the new one, whole.
    const kept = readdirSync(home).find((name) => name.startsWith("other.before-import-"))!;
    expect(JSON.parse(readFileSync(join(home, kept, "scene.excalidraw"), "utf8")).elements).toEqual([box("old")]);
    // A window that read the old board (revision 1) cannot save over the imported one.
    expect(() => elsewhere.saveBoard({ baseRevision: 1, elements: [], view: {} })).toThrow(/changed somewhere else/);
  });

  it("checks an archive whole before changing anything", () => {
    const store = new WorkspaceStore(join(home, "ws"));
    store.saveBoard({ baseRevision: 0, elements: [box("mine")], view: {} });
    const manifest = { name: "manifest.json", data: Buffer.from(JSON.stringify({ format: "flyd-workspace" })) };
    const scene = (elements: unknown[]) => ({ name: "scene.excalidraw", data: Buffer.from(JSON.stringify({ elements })) });
    const refused = (entries: Array<{ name: string; data: Buffer }>, why: RegExp) => { expect(() => store.importArchive(zip(entries))).toThrow(why); expect(store.readBoard().elements).toEqual([box("mine")]); };
    refused([scene([])], /not a Flyd Workspace archive/);
    refused([manifest, scene([image()])], /pictures the archive does not hold/);
    refused([manifest, scene([]), { name: `files/${FILE}.png`, data: Buffer.from("<html>") }], /is not an image/);
    refused([manifest, scene([{ id: "e", type: "iframe" }])], /embedded page/);
    refused([manifest, scene([]), { name: "widgets/table-abc12345.json", data: Buffer.from('{"kind":"calc"}') }], /not what its name says/);
    expect(() => store.importArchive(Buffer.from("junk"))).toThrow(/not a zip/);
    expect(existsSync(join(home, "ws", "scene.excalidraw"))).toBe(true);
    expect(readdirSync(home).filter((name) => name.includes("before-import") || name.includes("importing"))).toEqual([]);
    // An archive zipped again by Finder carries extra entries; they are passed over and the board comes in.
    expect(store.importArchive(Buffer.from(zip([manifest, scene([box("in")]), { name: "__MACOSX/junk", data: Buffer.from("x") }, { name: "XDS_Store", data: Buffer.from("x") }]).toString("latin1").replace(/XDS_Store/g, ".DS_Store"), "latin1"))).toMatchObject({ revision: 2 });
    expect(store.readBoard().elements).toEqual([box("in")]);
  });
});

describe("the page's one script", () => {
  it("still parses with the Workspace spliced in, and is untouched by it when the Workspace is off", () => {
    // The script is kept as text inside a template string, where one wrong backslash breaks the whole page.
    for (const workspace of [true, false]) {
      const html = renderPage({ assistantLabel: "flyd", workspace });
      const script = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
      const file = join(home, `page-${workspace}.js`);
      writeFileSync(file, script);
      expect(() => execFileSync(process.execPath, ["--check", file], { stdio: "pipe" })).not.toThrow();
      expect(script.includes("/api/workspace/board")).toBe(workspace);
    }
  });
});

describe("who may edit the board", () => {
  it("is one window at a time, until that window goes quiet or another takes over", () => {
    let now = 1_000_000;
    const routes = new WorkspaceRoutes(new WorkspaceStore(join(home, "ws")), () => true, () => now) as unknown as { claim(id: string, take?: boolean): boolean };
    expect(routes.claim("windowaaaa01")).toBe(true);
    expect(routes.claim("windowbbbb02")).toBe(false);
    expect(routes.claim("windowaaaa01")).toBe(true);
    now += EDITOR_STALE_MS + 1;
    expect(routes.claim("windowbbbb02")).toBe(true);
    expect(routes.claim("windowaaaa01")).toBe(false);
    expect(routes.claim("windowaaaa01", true)).toBe(true);
  });
});

describe("the Workspace on the view server", () => {
  let server: ConversationViewServer | undefined;
  let port = 0;
  let token = "";
  const call = (path: string, init: { method?: string; headers?: Record<string, string>; body?: Buffer | string; host?: string } = {}) =>
    new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, method: init.method ?? "GET", headers: { host: init.host ?? `127.0.0.1:${port}`, ...(init.headers ?? {}) } }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on("error", reject);
      req.end(init.body);
    });
  const authed = (path: string, init: Parameters<typeof call>[1] = {}) => call(path, { ...init, headers: { "x-flyd-view-token": token, ...(init.headers ?? {}) } });
  const json = (response: { body: Buffer }) => JSON.parse(response.body.toString("utf8")) as Record<string, any>;
  const put = (path: string, body: unknown) => authed(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  async function start(enabled: boolean, canSend = true): Promise<void> {
    if (enabled) process.env.FLYD_WORKSPACE_ENABLED = "1"; else delete process.env.FLYD_WORKSPACE_ENABLED;
    process.env.FLYD_WORKSPACE_DIR = join(home, "ws");
    mkdirSync(join(home, "project"), { recursive: true });
    writeFileSync(join(home, "project", "s1.jsonl"), "");
    server = new ConversationViewServer(new ClaudeCodeTranscriptSource({ projectDir: join(home, "project"), assistantLabel: "flyd", ...(canSend ? { inbox: new FirstmateInbox({ home }) } : {}) }));
    port = await server.listen(0);
    token = json(await call("/api/token")).token;
  }
  afterEach(async () => { await server?.close(); server = undefined; delete process.env.FLYD_WORKSPACE_ENABLED; delete process.env.FLYD_WORKSPACE_DIR; });

  it("is not there at all unless it is turned on", async () => {
    await start(false);
    const page = await call("/");
    expect(page.body.toString()).not.toContain('id="workspace"');
    expect(page.body.toString()).not.toContain("side-work");
    expect(page.body.toString()).not.toContain("/api/workspace/");
    expect(String(page.headers["content-security-policy"])).not.toContain("frame-src");
    for (const path of ["/workspace/frame", "/workspace/assets/board.js", "/api/workspace/board?window=windowaaaa01", "/api/workspace/export"]) expect((await authed(path)).status).toBe(404);
    expect(existsSync(join(home, "ws"))).toBe(false);
    expect(renderPage({ assistantLabel: "flyd" })).not.toContain(".ws-stage");
  });

  it("is not offered where he cannot send (a read-only view)", async () => {
    await start(true, false);
    expect((await call("/")).body.toString()).not.toContain('id="workspace"');
    expect((await authed("/api/workspace/board?window=windowaaaa01")).status).toBe(404);
  });

  it("offers the switch, lets the page frame only this server, and sandboxes the board's frame", async () => {
    await start(true);
    const page = await call("/");
    expect(page.body.toString()).toContain('<button type="button" id="side-work" aria-pressed="false">Workspace</button>');
    // Team is what shows; the Workspace is there but hidden until he picks it.
    expect(page.body.toString()).toContain('<section class="workspace" id="workspace" hidden');
    expect(String(page.headers["content-security-policy"])).toContain("frame-src 'self'");
    expect(String(page.headers["content-security-policy"])).not.toMatch(/frame-src[^;]*(\*|http)/);

    const frame = await call("/workspace/frame?n=abc");
    const policy = String(frame.headers["content-security-policy"]);
    expect(policy.startsWith("sandbox allow-scripts;")).toBe(true);
    expect(policy).not.toContain("allow-same-origin");
    expect(policy).toContain(`connect-src http://127.0.0.1:${port}/workspace/assets/ data: blob:`);
    expect(policy).toContain("default-src 'none'");
    // The frame's page holds no token.
    expect(frame.body.toString()).not.toContain(token);
    expect(framePage("http://localhost:4818").policy).toContain("script-src http://localhost:4818/workspace/assets/;");
  });

  it("serves the bundle to the origin-less frame and nothing outside it", async () => {
    await start(true);
    const notices = await call("/workspace/assets/THIRD-PARTY-NOTICES.txt");
    if (notices.status === 200) {
      expect(notices.headers["access-control-allow-origin"]).toBe("*");
      expect(notices.body.toString()).toContain("@excalidraw/excalidraw@0.18.1 — MIT");
    } else expect(notices.status).toBe(404);
    // Nothing of the compiled server sits in the folder this address serves.
    for (const path of ["/workspace/assets/../../package.json", "/workspace/assets/%2e%2e/%2e%2e/package.json", "/workspace/assets/board.js.map", "/workspace/assets/", "/workspace/other", "/workspace/assets/routes.js", "/workspace/assets/store.js", "/workspace/assets/../workspace/store.js"]) expect((await call(path)).status).toBe(404);
  });

  it("gives George's board only to this server's own page", async () => {
    await start(true);
    for (const path of ["/api/workspace/board?window=windowaaaa01", "/api/workspace/files/" + FILE, "/api/workspace/docs/doc-abc12345", "/api/workspace/widgets/calc-abc12345", "/api/workspace/export"]) {
      expect((await call(path)).status).toBe(403);
      // The frame's own requests carry Origin: null.
      expect((await authed(path, { headers: { origin: "null" } })).status).toBe(403);
      expect((await authed(path, { headers: { origin: "https://evil.example" } })).status).toBe(403);
      expect((await authed(path, { host: "evil.example" })).status).toBe(403);
    }
    expect((await call("/api/workspace/board", { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(403);
  });

  it("saves and reads a whole board through the page's own calls, one editing window at a time", async () => {
    await start(true);
    const first = json(await authed("/api/workspace/board?window=windowaaaa01"));
    expect(first).toMatchObject({ revision: 0, readOnly: false });
    expect(json(await authed("/api/workspace/board?window=windowbbbb02"))).toMatchObject({ readOnly: true });

    expect((await authed(`/api/workspace/files/${FILE}?window=windowbbbb02`, { method: "PUT", body: RED })).status).toBe(423);
    expect(json(await authed(`/api/workspace/files/${FILE}?window=windowaaaa01`, { method: "PUT", body: RED }))).toEqual({ id: FILE, mimeType: "image/png" });
    expect((await put("/api/workspace/board", { window: "windowbbbb02", baseRevision: 0, elements: [], view: {} })).status).toBe(423);
    expect(json(await put("/api/workspace/board", { window: "windowaaaa01", baseRevision: 0, elements: [box(), image()], view: {} }))).toEqual({ revision: 1 });
    const stale = await put("/api/workspace/board", { window: "windowaaaa01", baseRevision: 0, elements: [], view: {} });
    expect([stale.status, json(stale).revision]).toEqual([409, 1]);

    const picture = await authed(`/api/workspace/files/${FILE}`);
    expect(picture.body.equals(RED)).toBe(true);
    expect(picture.headers["content-type"]).toBe("image/png");
    expect(picture.headers["x-content-type-options"]).toBe("nosniff");

    // The second window takes over, by his choice.
    expect(json(await authed("/api/workspace/board?window=windowbbbb02&take=1"))).toMatchObject({ revision: 1, readOnly: false, files: [{ id: FILE }] });
    expect((await put("/api/workspace/board", { window: "windowaaaa01", baseRevision: 1, elements: [], view: {} })).status).toBe(423);
  });

  it("previews a document through the chat's own renderer, and works out a calculator", async () => {
    await start(true);
    await authed("/api/workspace/board?window=windowaaaa01");
    const empty = json(await authed("/api/workspace/docs/doc-abc12345"));
    const saved = json(await put("/api/workspace/docs/doc-abc12345", { window: "windowaaaa01", base: empty.revision, content: "# Brief\n\n**bold**\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))" }));
    expect(saved.html).toContain("<h1>Brief</h1>");
    expect(saved.html).toContain("<strong>bold</strong>");
    expect(saved.html).not.toContain("<script");
    expect(saved.html).not.toContain("javascript:");
    const md = await authed("/api/workspace/docs/doc-abc12345?format=md");
    expect(md.headers["content-disposition"]).toBe('attachment; filename="doc-abc12345.md"');
    expect(md.body.toString()).toContain("# Brief");

    const calc = json(await authed("/api/workspace/widgets/calc-abc12345"));
    const worked = json(await put("/api/workspace/widgets/calc-abc12345", { window: "windowaaaa01", base: calc.revision, value: { kind: "calc", title: "Run", formula: "price * copies", variables: [{ name: "price", value: 12.5 }, { name: "copies", value: 40 }] } }));
    expect(worked.result).toEqual({ value: 500 });
    expect(json(await authed("/api/workspace/calc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ formula: "price / 0", variables: [{ name: "price", value: 1 }] }) }))).toEqual({ error: "That divides by zero" });

    const table = json(await authed("/api/workspace/widgets/table-abc12345"));
    await put("/api/workspace/widgets/table-abc12345", { window: "windowaaaa01", base: table.revision, value: { kind: "table", title: "Costs", columns: ["Item", "Cost"], rows: [["Poster", "12"]] } });
    expect((await authed("/api/workspace/widgets/table-abc12345?format=csv")).body.toString()).toBe("Item,Cost\r\nPoster,12\r\n");
    expect(json(await authed("/api/workspace/csv", { method: "POST", body: "A,B\n1,2\n" }))).toEqual({ columns: ["A", "B"], rows: [["1", "2"]] });
    expect((await authed("/api/workspace/docs/doc-..%2F..%2Fx")).status).toBe(404);
    expect((await authed("/api/workspace/files/%E0%A4%A")).status).toBe(404);
    const cut = json(await authed("/api/workspace/csv", { method: "POST", body: Array.from({ length: 300 }, (_, row) => `r${row}`).join("\n") }));
    expect([cut.rows.length, cut.cut]).toEqual([200, true]);
    // Too much is refused with an answer, not a dropped connection.
    const huge = await authed(`/api/workspace/files/${FILE}?window=windowaaaa01`, { method: "PUT", body: Buffer.concat([RED, Buffer.alloc(12 * 1024 * 1024 + 10)]) });
    expect([huge.status, json(huge).error]).toEqual([413, "That is too large"]);
  });
});

describe("pictures sent from the board to the design team", () => {
  it("carry the role the board's note gives them", () => {
    process.env.FLYD_COMMAND_DIR = join(home, "command");
    process.env.FLYD_ASKS_DIR = join(home, "asks");
    try {
      const images = join(home, "asks", "images");
      mkdirSync(images, { recursive: true });
      const picture = join(images, "1700000000000-abcd1234-0.png");
      writeFileSync(picture, RED);
      const roleOf = (message: string) => readContext(dispatchDesignMate({ originalMessage: message, intendedOutcome: "Poster", doneWhen: ["ready"], contextRefs: [picture] }, join(home, "labs")).id, join(home, "labs")).references;
      expect(roleOf("[From my board: 2 images and a sketch, as inspiration]\nmake a poster like these")).toEqual([{ path: picture, role: "inspiration" }]);
      expect(roleOf("[From my board: 1 image, as the current design]\ntidy this up")).toEqual([{ path: picture, role: "current" }]);
      expect(roleOf("make a poster like this, as inspiration")).toEqual([{ path: picture, role: "unspecified" }]);
      // Only as the message's own first line: the same words quoted later are his text, not the board's note.
      expect(roleOf("he wrote \"[From my board: 1 image, as the current design]\" last week")).toEqual([{ path: picture, role: "unspecified" }]);
    } finally { delete process.env.FLYD_COMMAND_DIR; delete process.env.FLYD_ASKS_DIR; }
  });
});

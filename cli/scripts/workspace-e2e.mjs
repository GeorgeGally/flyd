// A real-browser run of the Workspace against the real view server: not part of `npm test`, because it needs
// Chrome and Playwright, which Flyd does not depend on. Run it after `npm run build`:
//
//   PLAYWRIGHT=/path/to/node_modules/playwright CHROME=/usr/bin/google-chrome node scripts/workspace-e2e.mjs
//
// It proves the page, the sandboxed frame and the server work together in Chrome. It proves nothing about the
// Mac app's WKWebView, which only a run on the Mac can.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const cli = join(dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.env.SHOTS || tmpdir();

function png(red, green, blue, size = 48) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type, "latin1"), data]); const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, sum]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 0).map((_, index) => [red, green, blue][index % 3])]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))), chunk("IEND", Buffer.alloc(0))]);
}

const freePort = () => new Promise((resolve) => { const probe = createServer(); probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });
const results = [];
function check(name, ok, detail = "") { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); }

const home = mkdtempSync(join(tmpdir(), "flyd-workspace-e2e-"));
const port = await freePort();
const env = { ...process.env, HOME: home, FLYD_DIR: join(home, ".flyd"), FLYD_ASKS_DIR: join(home, ".flyd", "view", "asks"), FLYD_WORKSPACE_DIR: join(home, ".flyd", "workspace"), FLYD_WORKSPACE_ENABLED: "1", FLYD_COS: "0" };
let server;
const startServer = async () => {
  server = spawn(process.execPath, ["--import", "tsx", "src/entry.ts", "view", "--no-open", "--port", String(port)], { cwd: cli, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; server.stdout.on("data", (d) => { log += d; }); server.stderr.on("data", (d) => { log += d; });
  for (let tries = 0; tries < 120; tries++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/token`)).ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }
  throw new Error(`view server did not start:\n${log}`);
};
const stopServer = () => new Promise((resolve) => { if (!server || server.exitCode !== null) return resolve(); server.once("exit", resolve); server.kill("SIGTERM"); });

const origin = `http://127.0.0.1:${port}`;
let browser;
try {
  await startServer();
  browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true });
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(`${message.text()}${/Failed to load resource/.test(message.text()) ? ` @ ${message.location().url.replace(origin, "")}` : ""}`); });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  const answeredElsewhere = [];
  const localFonts = [];
  context.on("response", (response) => {
    if (response.status() >= 400) consoleErrors.push(`${response.status()} ${response.url().replace(origin, "")}`);
    if (/^https?:/.test(response.url()) && !response.url().startsWith(origin)) answeredElsewhere.push(response.url());
    if (response.ok() && /\/workspace\/assets\/fonts\//.test(response.url())) localFonts.push(response.url());
  });
  await page.goto(origin + "/");
  const token = async () => (await (await fetch(origin + "/api/token")).json()).token;
  const api = async (path, init = {}) => fetch(origin + path, { ...init, headers: { ...(init.headers || {}), "x-flyd-view-token": await token() } });
  // Read as the page's own tab, so looking at what is on disk never takes the board away from the page.
  const tab = () => page.evaluate(() => sessionStorage.getItem("flyd.workspace.window") || "e2ereader0001");
  const board = async () => (await (await api(`/api/workspace/board?window=${await tab()}`)).json());
  const state = () => page.locator("#ws-state").textContent();
  const saved = async (what) => { await page.waitForFunction(() => document.getElementById("ws-state").textContent === "Saved", null, { timeout: 15000 }).catch(() => undefined); check(`${what}: the page says Saved`, (await state()) === "Saved", await state()); };

  // 1. Nothing of the Workspace until he asks.
  check("Team shows first; no board frame exists until he opens the Workspace", (await page.locator("#ws-stage iframe").count()) === 0 && await page.locator("#workspace").isHidden());
  await page.click("#side-work");
  await page.waitForSelector("#ws-stage iframe");
  const boardFrame = async (of) => { for (let tries = 0; tries < 100; tries++) { const found = of.frames().find((candidate) => candidate.url().includes("/workspace/frame")); if (found) return found; await of.waitForTimeout(100); } throw new Error("the board frame never loaded"); };
  const frame = await boardFrame(page);
  await frame.waitForSelector(".excalidraw canvas.interactive", { timeout: 30000 });
  await saved("opening an empty board");
  check("the frame is sandboxed with scripts only", (await page.locator("#ws-stage iframe").getAttribute("sandbox")) === "allow-scripts");

  // 2. The frame has no origin and cannot reach George's data.
  const inside = await frame.evaluate(async () => {
    const out = { origin: self.origin, parent: "", token: "", board: "", storage: "" };
    try { out.parent = String(window.parent.document.body.dataset.sendToken || "readable-but-empty"); } catch (error) { out.parent = "blocked"; }
    try { const r = await fetch("/api/token"); out.token = r.ok ? JSON.stringify(await r.json()) : `status ${r.status}`; } catch (error) { out.token = "blocked"; }
    try { const r = await fetch("/api/workspace/board?window=frameframe01"); out.board = `status ${r.status}`; } catch (error) { out.board = "blocked"; }
    try { localStorage.getItem("x"); out.storage = "readable"; } catch (error) { out.storage = "blocked"; }
    return out;
  });
  check("inside the frame: origin is null", inside.origin === "null", inside.origin);
  check("inside the frame: the page that holds the token cannot be read", inside.parent === "blocked", inside.parent);
  check("inside the frame: the token address cannot be read", inside.token === "blocked", inside.token);
  check("inside the frame: the board API cannot be read", inside.board === "blocked", inside.board);

  // 3. Paste a picture, drop a second, draw, write.
  const pasteImage = (bytes, name, how) => frame.evaluate(async ({ base64, name, how }) => {
    const raw = atob(base64); const data = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
    const file = new File([data], name, { type: "image/png" });
    const transfer = new DataTransfer(); transfer.items.add(file);
    if (how === "paste") document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    else {
      const target = document.querySelector(".excalidraw canvas.interactive"); const box = target.getBoundingClientRect();
      const at = { clientX: box.left + box.width * 0.7, clientY: box.top + box.height * 0.3, dataTransfer: transfer, bubbles: true, cancelable: true };
      target.dispatchEvent(new DragEvent("dragenter", at)); target.dispatchEvent(new DragEvent("dragover", at)); target.dispatchEvent(new DragEvent("drop", at));
    }
  }, { base64: bytes.toString("base64"), name, how });
  const RED = png(210, 40, 40), BLUE = png(30, 60, 220);
  const images = () => frame.evaluate(() => document.querySelectorAll(".excalidraw").length && window.__count ? 0 : 0).then(async () => (await board()).elements.filter((element) => element.type === "image").length);
  // A real paste: the picture is put on the system clipboard and Ctrl+V is pressed over the board.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const firstBox = await frame.locator(".excalidraw canvas.interactive").boundingBox();
  await page.evaluate(async (base64) => {
    const raw = atob(base64); const data = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([data], { type: "image/png" }) })]);
  }, RED.toString("base64"));
  await page.mouse.click(firstBox.x + firstBox.width * 0.3, firstBox.y + firstBox.height * 0.3);
  await page.keyboard.press("ControlOrMeta+v");
  await page.waitForTimeout(2500);
  check("a pasted picture lands on the board", (await images()) === 1, `images ${await images()}`);
  await pasteImage(BLUE, "blue.png", "drop");
  await page.waitForTimeout(2500);
  check("a dropped picture lands on the board", (await images()) === 2, `images ${await images()}`);
  const canvas = await frame.locator(".excalidraw canvas.interactive").boundingBox();
  const at = (fx, fy) => [canvas.x + canvas.width * fx, canvas.y + canvas.height * fy];
  await page.mouse.click(...at(0.5, 0.92));
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  await page.mouse.move(...at(0.2, 0.7)); await page.mouse.down(); await page.mouse.move(...at(0.3, 0.75), { steps: 6 }); await page.mouse.move(...at(0.4, 0.68), { steps: 6 }); await page.mouse.up();
  await page.keyboard.press("a");
  await page.mouse.move(...at(0.55, 0.7)); await page.mouse.down(); await page.mouse.move(...at(0.7, 0.8), { steps: 6 }); await page.mouse.up();
  await page.keyboard.press("t");
  await page.mouse.click(...at(0.25, 0.86));
  await page.keyboard.type("typography from the red one, layout from the blue");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1200);
  await saved("after pasting, dropping, drawing and writing");
  let onDisk = await board();
  const kinds = onDisk.elements.map((element) => element.type);
  check("two pictures are on the board and their bytes are kept by Flyd", kinds.filter((kind) => kind === "image").length === 2 && onDisk.files.length === 2, `${kinds.join(",")} · files ${onDisk.files.length}`);
  check("a pen stroke, an arrow and a note are on the board", kinds.includes("freedraw") && kinds.includes("arrow") && kinds.includes("text"), kinds.join(","));
  const kept = await Promise.all(onDisk.files.map(async (file) => Buffer.from(await (await api(`/api/workspace/files/${file.id}`)).arrayBuffer())));
  const isPng = (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const sized = (bytes) => isPng(bytes) && bytes.readUInt32BE(16) === 48 && bytes.readUInt32BE(20) === 48;
  check("both kept pictures are real 48×48 PNGs (Excalidraw and the clipboard re-encode, so the bytes are not the originals)", kept.length === 2 && kept.every(sized), kept.map((bytes) => `${bytes.length}b ${bytes.equals(BLUE) ? "same as dropped" : "re-encoded"}`).join(", "));
  await page.screenshot({ path: join(shots, "workspace-1-board.png") });

  // 4. Point at things and talk to Flyd about them.
  await page.mouse.click(...at(0.5, 0.92));
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+a");
  await frame.getByRole("button", { name: "Ask Flyd: inspiration" }).click();
  await page.waitForFunction(() => document.querySelectorAll("#attachments img, #attachments .attachment, #attachments > *").length >= 3, null, { timeout: 10000 }).catch(() => undefined);
  const composer = await page.evaluate(() => ({ text: document.getElementById("input").value, attached: document.getElementById("attachments").children.length, focused: document.activeElement && document.activeElement.id }));
  check("the selection is in the message box as pictures: both images and one drawing of the whole selection", composer.attached === 3, `attached ${composer.attached}`);
  check("the message starts with a note saying what they are for, and nothing was sent", composer.text.startsWith("[From my board: 2 images and a sketch, as inspiration]"), JSON.stringify(composer.text));
  await page.screenshot({ path: join(shots, "workspace-2-ask-flyd.png") });

  // 5. A document card: 500 words, preview, restart-proof.
  const viewBefore = (await board()).view;
  await page.mouse.click(...at(0.5, 0.92));
  await frame.getByRole("button", { name: "+ Document" }).click();
  await page.waitForTimeout(400);
  await frame.getByRole("button", { name: "Open document" }).click();
  await page.waitForSelector("#ws-focus textarea.ws-doc");
  const words = Array.from({ length: 500 }, (_, index) => `word${index + 1}`).join(" ");
  const essay = `# Studio poster brief\n\n${words}\n\n<script>window.__ran = 1</script>\n\n[bad](javascript:alert(1)) and [good](https://example.com)`;
  await page.locator("#ws-focus textarea.ws-doc").fill(essay);
  await page.waitForFunction(() => document.querySelector("#ws-focus .ws-saved").textContent === "Saved", null, { timeout: 10000 });
  await page.getByRole("button", { name: "Preview" }).click();
  const preview = await page.evaluate(() => ({ html: document.querySelector("#ws-focus .ws-preview").innerHTML, ran: window.__ran === 1 }));
  check("the document preview shows the heading, and raw HTML and a javascript: link are not live", preview.html.includes("<h1>Studio poster brief</h1>") && !preview.ran && !preview.html.includes("<script") && !preview.html.includes("javascript:") && preview.html.includes('href="https://example.com"'));
  await page.screenshot({ path: join(shots, "workspace-3-document.png") });
  await page.getByRole("button", { name: "Back to the board" }).click();
  await page.waitForTimeout(1500);
  await saved("after writing a document");
  onDisk = await board();
  const docCard = onDisk.elements.find((element) => element.customData && element.customData.flyd && element.customData.flyd.kind === "doc");
  const docText = onDisk.elements.find((element) => element.containerId === docCard?.id);
  check("the document's card on the board shows its title and word count", Boolean(docText) && /Studio poster brief/.test(docText.text) && /\d+ words/.test(docText.text), docText?.text?.replace(/\n/g, " | "));
  const docOnDisk = readFileSync(join(env.FLYD_WORKSPACE_DIR, "docs", `${docCard.customData.flyd.id}.md`), "utf8");
  check("the document is a plain Markdown file on disk holding all 500 words", docOnDisk === essay && docOnDisk.split(/\s+/).filter((word) => /^word\d+$/.test(word)).length === 500);

  // 6. A table and a calculator.
  await page.mouse.click(...at(0.9, 0.92));
  await frame.getByRole("button", { name: "+ Table" }).click();
  await page.waitForTimeout(400);
  await frame.getByRole("button", { name: "Open table" }).click();
  await page.waitForSelector("#ws-focus .ws-table");
  await page.getByLabel("Name", { exact: true }).fill("Print costs");
  await page.getByLabel("Column 1 name").fill("Item");
  await page.getByRole("button", { name: "+ Column" }).click();
  await page.getByLabel("Column 2 name").fill("Cost");
  await page.getByLabel("Item, row 1").fill("A2 poster, \"matte\"");
  await page.getByLabel("Cost, row 1").fill("=12+1");
  await page.getByRole("button", { name: "+ Row" }).click();
  await page.getByLabel("Item, row 2").fill("Flyer");
  await page.getByLabel("Cost, row 2").fill("3");
  await page.waitForFunction(() => document.querySelector("#ws-focus .ws-saved").textContent === "Saved", null, { timeout: 10000 });
  const tableCard = (await board()).elements.find((element) => element.customData?.flyd?.kind === "table") ?? null;
  await page.getByRole("button", { name: "Back to the board" }).click();
  await page.waitForTimeout(1200);
  onDisk = await board();
  const tableId = onDisk.elements.find((element) => element.customData?.flyd?.kind === "table").customData.flyd.id;
  const csv = await (await api(`/api/workspace/widgets/${tableId}?format=csv`)).text();
  check("the table saved, and exports as CSV with quotes kept and a formula-looking cell made plain text", csv === 'Item,Cost\r\n"A2 poster, ""matte""",\'=12+1\r\nFlyer,3\r\n', JSON.stringify(csv));
  void tableCard;

  await page.mouse.click(...at(0.9, 0.92));
  await frame.getByRole("button", { name: "+ Calculator" }).click();
  await page.waitForTimeout(400);
  await frame.getByRole("button", { name: "Open calculator" }).click();
  await page.waitForSelector("#ws-focus .ws-vars");
  await page.getByLabel("Name", { exact: true }).fill("Print run");
  await page.getByRole("button", { name: "+ Value" }).click();
  await page.getByLabel("Name of value 1").fill("price");
  await page.getByLabel("Value of price").fill("12.5");
  await page.getByRole("button", { name: "+ Value" }).click();
  await page.getByLabel("Name of value 2").fill("copies");
  await page.getByLabel("Value of copies").fill("40");
  await page.getByLabel("Formula").fill("round(price * copies * 1.1, 2)");
  await page.waitForFunction(() => document.querySelector("#ws-focus .ws-result").textContent === "= 550", null, { timeout: 10000 }).catch(() => undefined);
  check("the calculator works out round(price * copies * 1.1, 2) live", (await page.locator("#ws-focus .ws-result").textContent()) === "= 550", await page.locator("#ws-focus .ws-result").textContent());
  await page.getByLabel("Formula").fill("price * (function(){ return 1 })()");
  await page.waitForFunction(() => document.querySelector("#ws-focus .ws-result").dataset.error === "true", null, { timeout: 10000 }).catch(() => undefined);
  check("code typed as a formula is refused, not run", (await page.locator("#ws-focus .ws-result").getAttribute("data-error")) === "true", await page.locator("#ws-focus .ws-result").textContent());
  await page.getByLabel("Formula").fill("price * copies");
  await page.waitForFunction(() => document.querySelector("#ws-focus .ws-result").textContent === "= 500", null, { timeout: 10000 }).catch(() => undefined);
  await page.waitForFunction(() => document.querySelector("#ws-focus .ws-saved").textContent === "Saved", null, { timeout: 10000 });
  await page.screenshot({ path: join(shots, "workspace-4-calculator.png") });
  await page.getByRole("button", { name: "Back to the board" }).click();
  await page.waitForTimeout(1500);
  await saved("after the table and calculator");
  const viewAfterCards = (await board()).view;
  check("opening and closing cards did not move the camera", JSON.stringify(viewBefore) === JSON.stringify(viewAfterCards), `${JSON.stringify(viewBefore)} → ${JSON.stringify(viewAfterCards)}`);

  // 7. Nothing but him moves the view.
  await page.evaluate(() => { const first = document.querySelector('.msg'); void first; window.flydOpen("obj-does-not-matter"); });
  const held = await page.evaluate(() => ({ work: document.getElementById("org").classList.contains("side-work"), hint: !document.getElementById("ws-team-hint").hidden }));
  check("a deep link from Flyd.app does not take the Workspace away; it waits behind Show in Team", held.work && held.hint);
  check("…and the camera is where it was", JSON.stringify((await board()).view) === JSON.stringify(viewAfterCards));

  // 8. Zoom and pan, then restart the server and reload the page.
  await page.mouse.move(...at(0.5, 0.5));
  await page.keyboard.down("Control"); await page.mouse.wheel(0, -300); await page.keyboard.up("Control");
  await page.mouse.wheel(120, 260);
  await page.waitForTimeout(1500);
  await saved("after zooming and panning");
  const before = await board();
  check("zoom and pan were saved as the view", before.view.zoom.value !== 1 && (before.view.scrollX !== viewAfterCards.scrollX || before.view.scrollY !== viewAfterCards.scrollY), JSON.stringify(before.view));
  await stopServer();
  await startServer();
  await page.reload();
  await page.waitForSelector("#ws-stage iframe");
  const frame2 = await boardFrame(page);
  await frame2.waitForSelector(".excalidraw canvas.interactive", { timeout: 30000 });
  await saved("after restarting the server and reloading");
  const after = await board();
  check("after a server restart and reload, the Workspace is showing again because he left it showing", await page.evaluate(() => document.getElementById("org").classList.contains("side-work")));
  check("the same board came back: every element, both pictures, the same revision", after.revision === before.revision && JSON.stringify(after.elements) === JSON.stringify(before.elements) && after.files.length === 2);
  check("the same camera came back", JSON.stringify(after.view) === JSON.stringify(before.view), JSON.stringify(after.view));
  await page.waitForTimeout(1500);
  check("just opening it again saved nothing new", (await board()).revision === before.revision, `revision ${(await board()).revision}`);
  await page.screenshot({ path: join(shots, "workspace-5-after-restart.png") });

  // 9. A second window may look, not change, until he takes over.
  const second = await context.newPage();
  await second.goto(origin + "/");
  await second.waitForSelector("#ws-stage iframe");
  await second.waitForFunction(() => /another window/.test(document.getElementById("ws-state").textContent), null, { timeout: 30000 }).catch(() => undefined);
  check("a second window opens the board read-only and says why", /another window/.test(await second.locator("#ws-state").textContent()) && await second.locator("#ws-take").isVisible(), await second.locator("#ws-state").textContent());
  await second.close();

  // 10. Out and back in.
  const archive = Buffer.from(await (await api("/api/workspace/export")).arrayBuffer());
  writeFileSync(join(shots, "flyd-workspace.zip"), archive);
  const windowId = await tab();
  const claimed = await (await api(`/api/workspace/board?window=${windowId}`)).json();
  const wiped = await api("/api/workspace/board", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ window: windowId, baseRevision: claimed.revision, elements: [], view: {} }) });
  check("the board can be emptied (to prove import restores it)", wiped.ok && (await board()).elements.length === 0);
  const back = await (await api(`/api/workspace/import?window=${windowId}`, { method: "POST", headers: { "content-type": "application/zip" }, body: archive })).json();
  const restored = await board();
  check("importing the exported .zip restores every element, picture, document and widget", back.images === 2 && back.documents === 1 && back.widgets === 2 && JSON.stringify(restored.elements) === JSON.stringify(before.elements) && restored.files.length === 2, JSON.stringify(back));

  // 11. The frame cannot aim this page's token at other addresses, or fill the message box unasked.
  await page.reload();
  await page.waitForSelector("#ws-stage iframe");
  let live = await boardFrame(page);
  await live.waitForSelector(".excalidraw canvas.interactive", { timeout: 30000 });
  await page.waitForFunction(() => /Saved|another window/.test(document.getElementById("ws-state").textContent), null, { timeout: 15000 });
  check("reloading the page keeps it the editing window (it is the same tab)", (await state()) === "Saved", await state());
  const asked = [];
  const watch = (request) => { if (request.url().includes("/api/")) asked.push(`${request.method()} ${request.url().replace(origin, "")}`); };
  page.on("request", watch);
  await page.evaluate(() => { document.getElementById("input").value = ""; document.getElementById("input").focus(); });
  const composerBefore = await page.evaluate(() => document.getElementById("attachments").children.length);
  await live.evaluate(() => {
    const nonce = new URLSearchParams(location.search).get("n");
    const say = (message) => window.parent.postMessage({ flyd: "workspace", nonce, ...message }, "*");
    for (const id of ["../board?window=attacker0001&take=1#", "../../token", "doc-abcdef12/../../clear", "x?y=1"]) say({ t: "open-card", kind: "doc", id });
    say({ t: "open-card", kind: "table", id: "doc-abcdef123" });
    say({ t: "selection", role: "current", pictures: 1, images: [{ name: "x", mimeType: "image/png", buffer: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer }] });
  });
  await page.waitForTimeout(800);
  const forged = await page.evaluate(() => ({ text: document.getElementById("input").value, attached: document.getElementById("attachments").children.length, focusOpen: !document.getElementById("ws-focus").hidden }));
  check("a card name the frame makes up never becomes a request from this page", !asked.some((line) => /take=1|\/api\/token|\/api\/clear|docs\/|widgets\//.test(line)) && !forged.focusOpen, asked.join(", "));
  check("the frame cannot put pictures or a note in the message box unless he has just clicked in the board", forged.text === "" && forged.attached === composerBefore, JSON.stringify(forged));
  page.off("request", watch);

  // 12. A picture of a kind Flyd cannot keep: said plainly, no storm of retries, and saving resumes once it is gone.
  const box12 = await live.locator(".excalidraw canvas.interactive").boundingBox();
  const puts = [];
  const countPuts = (request) => { if (request.method() === "PUT" && request.url().includes("/api/workspace/board")) puts.push(Date.now()); };
  page.on("request", countPuts);
  await live.evaluate(() => {
    const file = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="green"/></svg>'], "shape.svg", { type: "image/svg+xml" });
    const transfer = new DataTransfer(); transfer.items.add(file);
    const target = document.querySelector(".excalidraw canvas.interactive"); const box = target.getBoundingClientRect();
    const at = { clientX: box.left + box.width * 0.5, clientY: box.top + box.height * 0.5, dataTransfer: transfer, bubbles: true, cancelable: true };
    target.dispatchEvent(new DragEvent("dragenter", at)); target.dispatchEvent(new DragEvent("dragover", at)); target.dispatchEvent(new DragEvent("drop", at));
  });
  await page.waitForFunction(() => /cannot keep/.test(document.getElementById("ws-state").textContent), null, { timeout: 10000 }).catch(() => undefined);
  const sinceRefusal = puts.length;
  await page.waitForTimeout(4000);
  check("an SVG dropped on the board is refused in plain words", /cannot keep \(only PNG, JPEG, GIF and WebP\)/.test(await state()), await state());
  check("…and the refused save is not repeated while nothing changes", puts.length === sinceRefusal && puts.length <= 3, `${puts.length} saves tried`);
  await page.mouse.click(box12.x + box12.width * 0.5, box12.y + box12.height * 0.5);
  await page.keyboard.press("Delete");
  await page.waitForTimeout(1500);
  await saved("after removing the picture that could not be kept");

  // 13. Another window takes the board while this one has a change it has not saved.
  const revisionBefore = (await board()).revision;
  await page.evaluate(() => { window.__realFetch = window.fetch; window.fetch = (url, init) => (String(url).includes("/api/workspace/board") && init && init.method === "PUT" && window.__holdSaves ? new Promise(() => undefined) : window.__realFetch(url, init)); window.__holdSaves = true; });
  await api("/api/workspace/board?window=otherwindow01&take=1");
  await page.evaluate(() => { window.__holdSaves = false; });
  await page.keyboard.press("r");
  await page.mouse.move(box12.x + box12.width * 0.62, box12.y + box12.height * 0.78); await page.mouse.down(); await page.mouse.move(box12.x + box12.width * 0.70, box12.y + box12.height * 0.86, { steps: 5 }); await page.mouse.up();
  await page.waitForFunction(() => /another window/.test(document.getElementById("ws-state").textContent), null, { timeout: 10000 }).catch(() => undefined);
  await page.screenshot({ path: join(shots, "workspace-6-lost-board.png") });
  check("a window that lost the board says its change is not saved, and offers to take the board back", /Not saved: the board is open for editing in another window/.test(await state()) && await page.locator("#ws-take").isVisible(), await state());
  const drawn = await live.evaluate(() => document.querySelectorAll(".excalidraw canvas").length > 0);
  await page.click("#ws-take");
  await saved("after taking the board back with an unsaved change");
  const afterTake = await board();
  check("taking the board back keeps what he drew and saves it, without reloading the board", drawn && afterTake.revision > revisionBefore && afterTake.elements.filter((element) => element.type === "rectangle" && !element.customData).length >= 1 && page.frames().includes(live), `revision ${revisionBefore} → ${afterTake.revision}`);

  // 14. A second window that may only look can still open and read a card.
  const reader = await context.newPage();
  await reader.goto(origin + "/");
  await reader.waitForSelector("#ws-stage iframe");
  const readerFrame = await boardFrame(reader);
  await readerFrame.waitForSelector(".excalidraw canvas.interactive", { timeout: 30000 });
  await reader.waitForFunction(() => /another window/.test(document.getElementById("ws-state").textContent), null, { timeout: 15000 }).catch(() => undefined);
  await readerFrame.getByRole("button", { name: "Open document 1" }).click().catch(() => undefined);
  await reader.waitForSelector("#ws-focus textarea.ws-doc", { timeout: 8000 }).catch(() => undefined);
  const read = await reader.evaluate(() => { const area = document.querySelector("#ws-focus textarea.ws-doc"); return area ? { text: area.value.slice(0, 22), readOnly: area.readOnly } : null; });
  check("a read-only window can open a document and read it, not change it", Boolean(read) && read.text === "# Studio poster brief\n" && read.readOnly === true, JSON.stringify(read));
  await reader.close();

  // 15. A narrow window has no Workspace: Team comes back, and widening returns to what he chose.
  await page.setViewportSize({ width: 700, height: 900 });
  await page.waitForTimeout(400);
  const narrow = await page.evaluate(() => ({ work: document.getElementById("org").classList.contains("side-work"), hidden: document.getElementById("workspace").hidden, held: window.flydWorkspaceHolds(() => undefined) }));
  check("narrowed below the breakpoint, the Workspace steps aside and a deep link is not swallowed", !narrow.work && narrow.hidden && narrow.held === false, JSON.stringify(narrow));
  await page.setViewportSize({ width: 1500, height: 950 });
  await page.waitForTimeout(400);
  check("widened again, the Workspace he had chosen is back", await page.evaluate(() => document.getElementById("org").classList.contains("side-work") && !document.getElementById("workspace").hidden));

  // 16. The server goes away: a change waits, and is tried again at a growing pause, not in a storm.
  puts.length = 0;
  await page.mouse.click(box12.x + box12.width * 0.9, box12.y + box12.height * 0.6);
  await page.waitForTimeout(1200);
  puts.length = 0;
  await stopServer();
  await page.keyboard.press("r");
  await page.mouse.move(box12.x + box12.width * 0.76, box12.y + box12.height * 0.78); await page.mouse.down(); await page.mouse.move(box12.x + box12.width * 0.84, box12.y + box12.height * 0.86, { steps: 5 }); await page.mouse.up();
  await page.waitForTimeout(7000);
  check("with the server gone, the page says the change is not saved yet", /Not saved yet/.test(await state()), await state());
  check("…and tries again a few times, not thousands", puts.length >= 1 && puts.length <= 4, `${puts.length} saves tried in 7 seconds`);
  await startServer();
  await page.waitForFunction(() => document.getElementById("ws-state").textContent === "Saved", null, { timeout: 45000 }).catch(() => undefined);
  check("when the server is back the waiting change is saved", (await state()) === "Saved" && (await board()).elements.filter((element) => element.type === "rectangle" && !element.customData).length >= 2, await state());
  page.off("request", countPuts);

  // Expected and not the Workspace's: the page has no favicon; this script's own probes from inside the frame are
  // refused by the frame's policy; this script stops the server mid-run; Excalidraw registers an unload listener,
  // which a sandboxed frame is not allowed and does not need; and Excalidraw lists a public CDN as a second source
  // for each font, which the frame's policy refuses before any request is made (checked just below).
  const expected = /favicon\.ico|^403 \/api\/workspace\/|40[39] \/api\/workspace\/alive|\(Forbidden\) @ \/api\/|42[23] \/api\/workspace\/board|\((?:Unprocessable Entity|Locked)\) @ \/api\/workspace\/board|\/api\/token|\/api\/workspace\/board\?window=frameframe01|ERR_CONNECTION_REFUSED|ERR_INCOMPLETE_CHUNKED_ENCODING|ERR_EMPTY_RESPONSE|unload is not allowed|Loading the font 'https:\/\/esm\.sh\/[^']+' violates the following Content Security Policy|^40[34] \/api\/stream|^\d{3} \/favicon/;
  const unexpected = [...new Set(consoleErrors)].filter((line) => !expected.test(line));
  check("nothing unexpected in the browser console", unexpected.length === 0, unexpected.slice(0, 6).join(" | "));
  check("no request was answered by anything but this machine", answeredElsewhere.length === 0, answeredElsewhere.slice(0, 3).join(", "));
  check("the board's hand-drawn font came from Flyd's own bundle", localFonts.some((url) => /\/workspace\/assets\/fonts\/Excalifont\//.test(url)), `${localFonts.length} font files from this machine`);
} catch (error) {
  check("the run finished", false, String(error && error.stack || error));
} finally {
  await browser?.close().catch(() => undefined);
  await stopServer();
  rmSync(home, { recursive: true, force: true });
}
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

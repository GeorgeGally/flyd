#!/usr/bin/env node
/**
 * Isolated, opt-in real-browser smoke journeys for Design Mate's self-contained
 * lab HTML. Uses external Playwright+Chrome, deliberately NOT installed as an
 * always-on Flyd dependency. Does not grant browsing of private user sources.
 *
 *   PLAYWRIGHT=/path/to/playwright CHROME=/path/to/chrome \
 *     node scripts/design-journeys.mjs /abs/path/to/lab/v1.html --out /tmp/flyd-journey
 *
 * Exit: 0 all performed checks pass; 2 actual findings; 1 not run/unavailable.
 * Never confuse "not run" with "passed". Personas are bug discovery, not proof
 * of usability by real people or native Mac WKWebView acceptance.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve, join, sep } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const file = process.argv[2];
const outFlag = process.argv.indexOf("--out");
const outputDir = outFlag >= 0 ? process.argv[outFlag + 1] : null;
const journeysFlag = process.argv.indexOf("--journeys");
const journeysFile = journeysFlag >= 0 ? process.argv[journeysFlag + 1] : null;
const report = {
  schema: "flyd.design-journey.v1",
  at: new Date().toISOString(),
  source: null,
  journeyManifest: null,
  conditions: {
    mode: "local-file", externalRequests: "blocked",
    simulatedUsers: true, realUserProof: false, macNativeProof: false,
  },
  checks: [],
  screenshots: [],
  overall: "not_run",
};

function writeReport() {
  if (outputDir) {
    mkdirSync(outputDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(outputDir, "journey.json"), JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
  }
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
}
function unavailable(message) {
  report.checks.push({ id: "harness", persona: "runner", status: "unavailable", detail: message });
  writeReport();
  process.exitCode = 1;
}
function check(id, persona, status, evidence) {
  report.checks.push({ id, persona, status, evidence });
}
let html;
if (!file || file.startsWith("-")) {
  unavailable("Supply an existing local HTML lab file.");
} else if (outFlag >= 0 && (!outputDir || outputDir.startsWith("-"))) {
  unavailable("--out requires a directory.");
} else if (journeysFlag >= 0 && (!journeysFile || journeysFile.startsWith("-"))) {
  unavailable("--journeys requires a local JSON manifest.");
} else {
  try {
    const actual = realpathSync(resolve(file));
    if (!actual.endsWith(".html") && !actual.endsWith(".htm")) throw new Error("Only local HTML is supported.");
    if (!existsSync(actual)) throw new Error("Input is missing.");
    html = readFileSync(actual);
    if (html.length > 10_000_000) throw new Error("Lab HTML is too large.");
    report.source = { name: basename(actual), sha256: createHash("sha256").update(html).digest("hex") };
    let customJourneys = [];
    if (journeysFile) {
      const bytes = readFileSync(realpathSync(resolve(journeysFile)));
      if (bytes.length > 100_000) throw new Error("Journey manifest is too large.");
      const parsed = JSON.parse(bytes.toString("utf8"));
      if (!Array.isArray(parsed.journeys) || parsed.journeys.length > 5 ||
          !parsed.journeys.every(j =>
            typeof j.id === "string" && /^[A-Za-z0-9_-]{1,50}$/.test(j.id) &&
            ["desktop-reader", "small-phone", "keyboard-reduced-motion"].includes(j.persona) &&
            Array.isArray(j.steps) && j.steps.length > 0 && j.steps.length <= 12 &&
            j.steps.every(step => ["assert_visible", "assert_text", "click", "type"].includes(step.action) &&
              typeof step.selector === "string" && step.selector.length > 0 && step.selector.length <= 180 &&
              (!["assert_text", "type"].includes(step.action) || (typeof step.text === "string" && step.text.length <= 200))))) {
        throw new Error("Journey manifest requires at most 5 bounded personas and valid steps.");
      }
      customJourneys = parsed.journeys;
      report.journeyManifest = { name: basename(journeysFile), sha256: createHash("sha256").update(bytes).digest("hex") };
    }
    const require = createRequire(import.meta.url);
    const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
    const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true });
    try {
      for (const [persona, viewport] of [
        ["desktop-reader", { width: 1440, height: 900 }],
        ["small-phone", { width: 390, height: 844 }],
        ["keyboard-reduced-motion", { width: 900, height: 750 }],
      ]) {
        const context = await browser.newContext({
          viewport, reducedMotion: persona === "keyboard-reduced-motion" ? "reduce" : "no-preference",
          colorScheme: "light", javaScriptEnabled: true,
          permissions: [], serviceWorkers: "block",
        });
        const page = await context.newPage();
        // Playwright's request routing does not uniformly intercept WebSocket.
        // For safety, fail closed if this browser lacks the socket route API.
        if (typeof context.routeWebSocket !== "function") {
          throw new Error("Browser lacks routeWebSocket: cannot guarantee zero external egress.");
        }
        await context.routeWebSocket("**/*", socket => socket.close());
        await page.addInitScript(() => {
          // Old long-lived streams are not covered by fetch routing alone.
          Object.defineProperty(window, "EventSource", { configurable: true,
            value: class { constructor() { throw new Error("Network streams disabled in Flyd design journeys."); } } });
          if (navigator.sendBeacon) navigator.sendBeacon = () => false;
        });
        const attempted = [];
        await context.route("**/*", async (route) => {
          const url = route.request().url();
          if (/^https?:|^wss?:/i.test(url)) {
            attempted.push(url.replace(/^(https?:\/\/[^/]+).*$/, "$1"));
            return route.abort();
          }
          if (url.startsWith("file:")) {
            try {
              const target = realpathSync(fileURLToPath(url));
              if (target !== actual && !target.startsWith(dirname(actual) + sep)) {
                attempted.push("file:outside-input-dir");
                return route.abort();
              }
            } catch {
              attempted.push("file:invalid-or-missing");
              return route.abort();
            }
          }
          return route.continue();
        });
        const errors = [];
        page.on("pageerror", error => errors.push(String(error).slice(0, 240)));
        await page.goto(pathToFileURL(actual).href, { waitUntil: "domcontentloaded", timeout: 15000 });
        await page.waitForTimeout(180);
        const sizes = await page.evaluate(() => ({
          viewport: innerWidth,
          document: document.documentElement.scrollWidth,
          body: document.body?.scrollWidth ?? 0,
        }));
        check(persona + ".overflow", persona,
          Math.max(sizes.document, sizes.body) <= sizes.viewport + 2 ? "pass" : "fail", sizes);
        if (persona === "keyboard-reduced-motion") {
          const focusable = await page.locator("a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])").count();
          if (!focusable) {
            check("keyboard.focus", persona, "not_run", { reason: "No apparent focusable controls in this static page." });
          } else {
            await page.keyboard.press("Tab");
            const focused = await page.evaluate(() => document.activeElement?.tagName ?? "BODY");
            check("keyboard.focus", persona, focused === "BODY" || focused === "HTML" ? "fail" : "pass", { focused });
          }
          const motion = await page.evaluate(() => {
            const elements = [...document.querySelectorAll("*")].slice(0, 300);
            const secs = (value) => Math.max(0, ...String(value).split(",").map(v => {
              const t = v.trim();
              return t.endsWith("ms") ? parseFloat(t) / 1000 : parseFloat(t) || 0;
            }));
            return elements.filter(node => {
              const style = getComputedStyle(node);
              return secs(style.animationDuration) > 0.3 || secs(style.transitionDuration) > 0.5;
            }).length;
          });
          check("reduced-motion.respected", persona, motion === 0 ? "pass" : "fail",
            { sampledElements: 300, prolongedAnimations: motion });
        }
        for (const journey of customJourneys.filter(item => item.persona === persona)) {
          let completed = 0;
          let reason = "";
          for (const step of journey.steps) {
            try {
              const element = page.locator(step.selector).first();
              if (step.action === "assert_visible" && !(await element.isVisible())) throw new Error("Element was not visible.");
              if (step.action === "assert_text" && !(await element.textContent({ timeout: 2000 }))?.includes(step.text))
                throw new Error("Required text was absent.");
              if (step.action === "click") await element.click({ timeout: 2000 });
              if (step.action === "type") await element.fill(step.text, { timeout: 2000 });
              completed++;
            } catch (error) {
              reason = (error instanceof Error ? error.message : String(error)).split("\n")[0].slice(0,180);
              break;
            }
          }
          check("journey." + journey.id, persona, completed === journey.steps.length ? "pass" : "fail",
            { completed, total: journey.steps.length, ...(reason ? { reason } : {}) });
        }
        check(persona + ".network", persona, attempted.length ? "fail" : "pass",
          { blockedRequestOrigins: [...new Set(attempted)].slice(0, 8) });
        check(persona + ".script", persona, errors.length ? "fail" : "pass",
          { errors: errors.slice(0, 5) });
        if (outputDir) {
          mkdirSync(outputDir, { recursive: true, mode: 0o700 });
          const filename = persona + ".png";
          await page.screenshot({ path: join(outputDir, filename), fullPage: true });
          report.screenshots.push(filename);
        }
        await context.close();
      }
    } finally {
      await browser.close();
    }
    const statuses = report.checks.map(entry => entry.status);
    report.overall = statuses.includes("fail") ? "fail" : statuses.every(status => status === "pass") ? "pass" : "partial";
    writeReport();
    process.exitCode = report.overall === "fail" ? 2 : report.overall === "pass" ? 0 : 1;
  } catch (error) {
    unavailable(error instanceof Error ? error.message.slice(0, 400) : "Browser harness could not start.");
  }
}

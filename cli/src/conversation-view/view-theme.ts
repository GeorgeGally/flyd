import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Light or dark for every view page. With nothing chosen the pages follow the Mac's appearance.
// His choice is kept on disk, not only in the browser's storage: that storage belongs to one
// port, and the view moves to another port whenever 4818 is held at startup, which used to
// drop a chosen dark theme back to light.

export type ViewTheme = "light" | "dark";

export function isViewTheme(value: unknown): value is ViewTheme {
  return value === "light" || value === "dark";
}

/** The stored choice, or undefined to follow the Mac's appearance. */
export function readViewTheme(file: string | undefined): ViewTheme | undefined {
  if (!file) return undefined;
  try {
    const theme = (JSON.parse(readFileSync(file, "utf8")) as { theme?: unknown }).theme;
    return isViewTheme(theme) ? theme : undefined;
  } catch {
    return undefined;
  }
}

export function writeViewTheme(file: string, theme: ViewTheme): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ theme })}\n`);
  renameSync(temporary, file);
}

/**
 * Runs in <head> before the first paint, so a page never flashes the wrong theme. The stored
 * choice wins, then a choice this browser kept from before, then the Mac's appearance.
 * `window.flydTheme` lets each page's own script read, set and follow the result.
 */
export function themeBootScript(stored: ViewTheme | undefined): string {
  return `<script>(function () {
  var stored = ${JSON.stringify(stored ?? "")};
  var local = "";
  try { local = localStorage.getItem("flyd-view-theme") || ""; } catch (e) {}
  if (stored) { try { localStorage.setItem("flyd-view-theme", stored); } catch (e) {} }
  var choice = stored || (local === "light" || local === "dark" ? local : "");
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function resolved() { return choice || (media && media.matches ? "dark" : "light"); }
  function tell() {
    document.documentElement.setAttribute("data-theme", resolved());
    // Inside Flyd.app the title bar follows the page, or the Mac while nothing is chosen.
    try { window.webkit.messageHandlers.flyd.postMessage({ theme: resolved(), system: !choice }); } catch (e) { /* in a browser */ }
    try { window.dispatchEvent(new CustomEvent("flyd-theme")); } catch (e) {}
  }
  window.flydTheme = {
    current: resolved,
    unsaved: !stored && !!choice,
    set: function (theme) {
      choice = theme === "light" || theme === "dark" ? theme : "";
      try { choice ? localStorage.setItem("flyd-view-theme", choice) : localStorage.removeItem("flyd-view-theme"); } catch (e) {}
      tell();
    }
  };
  if (media) {
    var follow = function () { if (!choice) tell(); };
    if (media.addEventListener) media.addEventListener("change", follow); else if (media.addListener) media.addListener(follow);
  }
  document.documentElement.setAttribute("data-theme", resolved());
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tell); else tell();
})();</script>`;
}

/**
 * Saves a choice to the view server so it outlives a port change. A page whose browser kept a
 * choice from before the server stored one hands it over once.
 */
export const THEME_SAVE_SNIPPET = `function saveTheme(theme, token) {
  if (!token) return;
  try { fetch("/api/theme", { method: "POST", headers: { "content-type": "application/json", "x-flyd-view-token": token }, body: JSON.stringify({ theme: theme }) }).catch(function () {}); } catch (e) {}
}`;

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `flyd` is linked straight at dist/index.js, so index.ts must hand every word
// that only entry.ts understands over to entry.ts. Before this, `flyd whatsapp
// connect` fell through to the bare-text capture and was saved as a memory note.
// Everything below is mocked: no connect flow, account or credential is touched.

const here = dirname(fileURLToPath(import.meta.url));

const entryCommands = [...readFileSync(join(here, "..", "entry.ts"), "utf8").matchAll(/process\.argv\[2\] === "([a-z-]+)"/g)].map((m) => m[1]!);

const capture = vi.fn(async () => "saved");
const enteredEntry = vi.fn();
const runWhatsApp = vi.fn(async () => undefined);
const runAccounts = vi.fn(async () => undefined);
const runMobile = vi.fn(async () => undefined);

vi.mock("../commands/capture.js", () => ({ runCapture: capture }));
vi.mock("../commands/whatsapp.js", () => ({ runWhatsApp }));
vi.mock("../commands/accounts.js", () => ({ runAccounts }));
vi.mock("../mobile/entry.js", () => ({ runMobile }));

async function runFlyd(...args: string[]): Promise<{ stderr: string; exitCode: number | undefined }> {
  vi.resetModules();
  delete (globalThis as { __flydEntry?: boolean }).__flydEntry;
  process.argv = ["node", "flyd", ...args];
  process.exitCode = undefined;
  const errors: string[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => { errors.push(parts.join(" ")); });
  try {
    await import("../index.js");
    // index.ts starts its command without exporting the promise; let it settle.
    await vi.waitFor(() => { expect(process.exitCode !== undefined || capture.mock.calls.length + enteredEntry.mock.calls.length + runWhatsApp.mock.calls.length + runAccounts.mock.calls.length + runMobile.mock.calls.length > 0).toBe(true); });
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    spy.mockRestore();
  }
  const exitCode = process.exitCode as number | undefined;
  process.exitCode = undefined;
  return { stderr: errors.join("\n"), exitCode };
}

// The first import loads the whole CLI, which is slow on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

describe("flyd entry routing", () => {
  const originalArgv = process.argv;
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { process.argv = originalArgv; process.exitCode = undefined; });

  it("finds the commands entry.ts handles", () => {
    expect(entryCommands).toEqual(expect.arrayContaining(["whatsapp", "accounts", "mobile"]));
  });

  it.each([
    ["whatsapp", ["connect"], runWhatsApp],
    ["accounts", ["check"], runAccounts],
    ["mobile", ["status"], runMobile],
  ] as const)("flyd %s reaches its handler and is not saved as a note", async (name, rest, handler) => {
    await runFlyd(name, ...rest);
    expect(handler).toHaveBeenCalledWith([...rest]);
    expect(capture).not.toHaveBeenCalled();
  });

  it("hands every word entry.ts dispatches to entry.ts, never to note capture", async () => {
    for (const name of entryCommands) {
      vi.resetModules();
      capture.mockClear();
      // The handlers other than the three above are real; stop at the hand-off.
      vi.doMock("../entry.js", () => { enteredEntry(name); return {}; });
      await runFlyd(name);
      expect(enteredEntry).toHaveBeenCalledWith(name);
      expect(capture, name).not.toHaveBeenCalled();
      vi.doUnmock("../entry.js");
    }
  });

  it("reports an unknown command instead of saving it as a note", async () => {
    const result = await runFlyd("whatsap");
    expect(capture).not.toHaveBeenCalled();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('unknown command "whatsap"');
    expect(result.stderr).toContain("flyd --help");
  });

  it("still saves a quoted note", async () => {
    await runFlyd("call the plumber about the invented boiler");
    expect(capture).toHaveBeenCalledWith("call the plumber about the invented boiler");
  });
});

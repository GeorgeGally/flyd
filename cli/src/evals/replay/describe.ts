import { beforeAll, describe, expect, it } from "vitest";
import { captureTurn } from "./capture.js";
import { scoreTurn } from "./score.js";
import { REPLAY_PATHS, type ReplayCapture, type ReplayCase } from "./types.js";

/**
 * A target that fails today. The test asserts the measured failures are
 * non-empty, so it turns this suite red the moment the target passes: whoever
 * fixed it then makes it an ordinary test. A crash while measuring throws out
 * of the test as an error, never mistaken for the failure we expect.
 */
export function replayTest(name: string, red: boolean, failures: () => string[]): void {
  if (!red) { it(name, () => { expect(failures()).toEqual([]); }); return; }
  it(`[red on main] ${name}`, () => {
    const found = failures();
    if (process.env.FLYD_REPLAY_REPORT) console.log(`red: ${name}: ${found.join("; ") || "now passes"}`);
    expect(found.length, "this target now passes: make it an ordinary test").toBeGreaterThan(0);
  });
}

/** One test per case and path. */
export function describeReplay(cases: ReplayCase[]): void {
  for (const testCase of cases) {
    for (const path of testCase.paths ?? REPLAY_PATHS) {
      describe(`${testCase.id} (${path})`, () => {
        let capture: ReplayCapture;
        beforeAll(async () => { capture = await captureTurn(testCase, path, { mayAct: true }); });
        it("builds the real prompt with no model call", () => {
          expect(capture.modelCalls).toBe(1);
          expect(capture.prompt).toContain(`George: ${testCase.message}`);
          expect(capture.roomPrompt === "").toBe(path === "sure");
        });
        replayTest(`${testCase.id} (${path}): ${testCase.about}`, testCase.red?.includes(path) ?? false, () => scoreTurn(testCase, capture));
      });
    }
  }
}

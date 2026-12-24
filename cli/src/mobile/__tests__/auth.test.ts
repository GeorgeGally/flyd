import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MobileAuth } from "../auth.js";

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe("pairing code lifetime", () => {
  it("lasts ten minutes by default and as long as asked, up to an hour", () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-auth-"));
    let now = 0;
    const auth = new MobileAuth(dir, () => now);

    const short = auth.pair();
    now = 10 * 60_000 + 1;
    expect(auth.login(short)).toBeNull();

    now = 0;
    const long = auth.pair(30);
    now = 29 * 60_000;
    expect(auth.login(long)).not.toBeNull();
    expect(auth.login(long)).toBeNull(); // one use

    now = 0;
    const expired = auth.pair(30);
    now = 30 * 60_000 + 1;
    expect(auth.login(expired)).toBeNull();

    for (const minutes of [0, 61, 1.5]) expect(() => auth.pair(minutes)).toThrow(/1 to 60 minutes/);
  });
});

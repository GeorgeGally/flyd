import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const deploy = fileURLToPath(new URL("../../../../deploy/mobile/", import.meta.url));
const exporter = join(deploy, "export-memory-seed.sh");
const lib = join(deploy, "seed-lib.sh");
const hasSqlite = spawnSync("sqlite3", ["-version"]).status === 0;

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe("memory seed", () => {
  it.skipIf(!hasSqlite)("copies memory and a consistent database, never keys, chat or links", () => {
    dir = mkdtempSync(join(tmpdir(), "flyd-seed-"));
    const home = join(dir, "home");
    for (const sub of ["raw", "wiki/people", "conversations", "mobile"]) mkdirSync(join(home, sub), { recursive: true });
    writeFileSync(join(home, "USER.md"), "user");
    writeFileSync(join(home, "MEMORY.md"), "memory");
    writeFileSync(join(home, "raw", "2026-01-01.md"), "capture");
    writeFileSync(join(home, "wiki", "people", "someone.md"), "person");
    writeFileSync(join(home, ".env"), "OPENCODE_API_KEY=secret");
    writeFileSync(join(home, "conversations", "chat.jsonl"), "chat");
    writeFileSync(join(home, "mobile", "auth.sqlite"), "sessions");
    symlinkSync("/etc/hosts", join(home, "TASTE.md"));
    execFileSync("sqlite3", [join(home, "intelligence.sqlite"), "pragma journal_mode=wal; create table t(x); insert into t values (42);"]);

    const out = join(dir, "seed");
    execFileSync("bash", [exporter, "--from", home, "--out", out]);

    expect(readFileSync(join(out, "USER.md"), "utf8")).toBe("user");
    expect(readFileSync(join(out, "raw", "2026-01-01.md"), "utf8")).toBe("capture");
    expect(readFileSync(join(out, "wiki", "people", "someone.md"), "utf8")).toBe("person");
    expect(execFileSync("sqlite3", [join(out, "intelligence.sqlite"), "select x from t"]).toString().trim()).toBe("42");
    for (const absent of [".env", "conversations", "mobile", "TASTE.md", "intelligence.sqlite-wal"]) expect(existsSync(join(out, absent))).toBe(false);
    expect(statSync(out).mode & 0o077).toBe(0);
    expect(statSync(join(out, "USER.md")).mode & 0o077).toBe(0);

    // The installer's seed step lands exactly what was exported, and never overwrites.
    const dest = join(dir, "dest");
    mkdirSync(dest);
    writeFileSync(join(dest, "MEMORY.md"), "phone learned this");
    execFileSync("bash", ["-c", `. "${lib}"; install_seed "${out}" "${dest}"`]);
    expect(readFileSync(join(dest, "USER.md"), "utf8")).toBe("user");
    expect(readFileSync(join(dest, "MEMORY.md"), "utf8")).toBe("phone learned this");
    expect(readFileSync(join(dest, "wiki", "people", "someone.md"), "utf8")).toBe("person");
    expect(execFileSync("sqlite3", [join(dest, "intelligence.sqlite"), "select x from t"]).toString().trim()).toBe("42");
    for (const absent of [".env", "conversations", "mobile", "TASTE.md"]) expect(existsSync(join(dest, absent))).toBe(false);
    expect(statSync(join(dest, "USER.md")).mode & 0o077).toBe(0);

    // Never into a folder that already exists.
    expect(spawnSync("bash", [exporter, "--from", home, "--out", out]).status).not.toBe(0);
  });
});

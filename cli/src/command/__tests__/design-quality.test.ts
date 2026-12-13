import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assessDesignQualityGate, inspectDesignPage, type DesignQualityEvidence } from "../design-quality.js";

let dir: string;
const envKeys = ["FLYD_DESIGN_QUALITY", "FLYD_ALLOW_LOCAL_BROWSER", "IMPECCABLE_ALLOW_LOCAL_TOOL",
  "IMPECCABLE_BIN", "FLYD_PRIVATE_SECRET"];
const prior: Record<string, string | undefined> = {};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-design-qa-"));
  for (const key of envKeys) { prior[key] = process.env[key]; delete process.env[key]; }
  writeFileSync(join(dir, "v1.html"), "<!doctype html><html><body>Hi</body></html>");
});
afterEach(() => {
  for (const key of envKeys) {
    if (prior[key] === undefined) delete process.env[key];
    else process.env[key] = prior[key];
  }
  rmSync(dir, { recursive: true, force: true });
});

describe("Design Mate's deterministic quality evidence", () => {
  it("fails required checks closed while permitting explicitly optional skipped tools", () => {
    const digest = "f".repeat(64);
    const base: DesignQualityEvidence = {
      schema: "flyd.design-quality.v1", sourceDigest: digest, independentHumanProof: false,
      checks: [{ method: "browser-journeys", status: "pass", sourceDigest: digest, reason: "checked" },
        { method: "impeccable-detector", status: "not_run", sourceDigest: digest, reason: "opted out" }],
      status: "not_run",
    };
    expect(assessDesignQualityGate(base, ["browser-journeys"])).toBe("pass");
    expect(assessDesignQualityGate({ ...base, status: "unavailable" }, ["browser-journeys"]))
      .toBe("unverified");
    expect(assessDesignQualityGate(base, ["browser-journeys", "impeccable-detector"])).toBe("unverified");
    expect(assessDesignQualityGate(base, [])).toBe("unverified");
    expect(assessDesignQualityGate({ ...base, checks: [{ ...base.checks[0]!, status: "unavailable" }] },
      ["browser-journeys"])).toBe("unverified");
    expect(assessDesignQualityGate({ ...base, checks: [{ ...base.checks[0]!, status: "findings" }] },
      ["browser-journeys"])).toBe("findings");
    expect(assessDesignQualityGate({ ...base, checks: [{ ...base.checks[0]!, sourceDigest: "a".repeat(64) }] },
      ["browser-journeys"])).toBe("unverified");
  });
  it("stays off without opt-in and never runs external tools", () => {
    const run = () => { throw Error("An external tool was called without opt-in."); };
    const result = inspectDesignPage({ page: join(dir, "v1.html"), labFolder: dir, version: 1, run });
    expect(result.status).toBe("not_run");
    expect(result.checks).toHaveLength(2);
    expect(result.checks.every(x => x.status === "not_run")).toBe(true);
    expect(result.independentHumanProof).toBe(false);
  });

  it("does not treat a missing explicit local-browser approval as success", () => {
    process.env.FLYD_DESIGN_QUALITY = "on";
    const result = inspectDesignPage({ page: join(dir, "v1.html"), labFolder: dir, version: 1 });
    expect(result.status).toBe("not_run");
    expect(result.checks.map(x => x.status)).toEqual(["not_run", "not_run"]);
  });

  it("records real-source browser findings as a failing check without running a detector", () => {
    process.env.FLYD_DESIGN_QUALITY = "on";
    process.env.FLYD_ALLOW_LOCAL_BROWSER = "1";
    process.env.FLYD_PRIVATE_SECRET = "not-for-external-tools";
    const digest = createHash("sha256").update("<!doctype html><html><body>Hi</body></html>").digest("hex");
    let called = 0;
    const result = inspectDesignPage({ page: join(dir, "v1.html"), labFolder: dir, version: 1,
      run: (script, args, env) => {
        called++;
        expect(script.endsWith("design-journeys.mjs")).toBe(true);
        expect(args[0]).toBe(join(dir, "v1.html"));
        expect(env.FLYD_PRIVATE_SECRET).toBeUndefined();
        return { status: 2, stdout: JSON.stringify({
          overall: "fail", source: { sha256: digest },
        }) };
      },
    });
    expect(called).toBe(1);
    expect(result.status).toBe("findings");
    expect(result.checks[0]).toMatchObject({ status: "findings", sourceDigest: digest });
    expect(result.checks[1].status).toBe("not_run");
  });

  it("refuses a green exit for another file or invalid evidence", () => {
    process.env.FLYD_DESIGN_QUALITY = "on";
    process.env.FLYD_ALLOW_LOCAL_BROWSER = "1";
    const changed = inspectDesignPage({ page: join(dir, "v1.html"), labFolder: dir, version: 1,
      run: () => ({ status: 0, stdout: JSON.stringify({ overall: "pass",
        source: { sha256: "0".repeat(64) } }) }),
    });
    expect(changed.status).toBe("unavailable");
    const invalid = inspectDesignPage({ page: join(dir, "v1.html"), labFolder: dir, version: 1,
      run: () => ({ status: 0, stdout: "not-json" }),
    });
    expect(invalid.status).toBe("unavailable");
  });

  it("rejects symlinks and files outside the lab", () => {
    writeFileSync(join(dir, "..", "outside-design-quality.html"), "<html>Outside</html>");
    expect(() => inspectDesignPage({
      page: join(dir, "..", "outside-design-quality.html"), labFolder: dir, version: 1,
    })).toThrow(/own lab/);
    rmSync(join(dir, "..", "outside-design-quality.html"));
  });

  it("honors a detector finding even if the browser reports clean", () => {
    process.env.FLYD_DESIGN_QUALITY = "on";
    process.env.FLYD_ALLOW_LOCAL_BROWSER = "1";
    process.env.IMPECCABLE_ALLOW_LOCAL_TOOL = "1";
    process.env.IMPECCABLE_BIN = "/usr/bin/true";
    const digest = createHash("sha256").update("<!doctype html><html><body>Hi</body></html>").digest("hex");
    let seen = 0;
    const result = inspectDesignPage({ page: join(dir, "v1.html"), labFolder: dir, version: 1,
      run: (script) => {
        seen++;
        if (script.endsWith("design-journeys.mjs")) return {
          status: 0, stdout: JSON.stringify({ overall: "pass", source: { sha256: digest } }),
        };
        return { status: 2, stdout: JSON.stringify({ outcome: "findings" }) };
      },
    });
    expect(seen).toBe(2);
    expect(result.checks.map(x => x.status)).toEqual(["pass", "findings"]);
    expect(result.status).toBe("findings");
  });
});

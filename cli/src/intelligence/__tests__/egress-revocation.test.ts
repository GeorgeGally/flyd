import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn(async () => "{}"));
vi.mock("../../lib/llm.js", () => ({ query }));

import { evaluatePredicates } from "../../cognition/system-one/jev.js";
import { evaluateGeminiPredicates } from "../../cognition/system-one/decision-provider.js";
import { defaultRoutingJudge } from "../../runtime/routing-audit-runner.js";
import { IntelligenceEventStore } from "../event-store.js";

// Source-erasure plan: Jev, the Gemini decision provider and the routing judge check the event store's revocation
// record before anything leaves the machine, and send nothing when that record cannot be read.

let home: string;
const answer = { ok: true, status: 200, json: async () => ({ answers: { q: { noul: 0.9 } } }) };

type Path = { name: string; source: string; call: (fetchFn: typeof fetch) => Promise<boolean> };
const PATHS: Path[] = [
  {
    name: "Jev", source: "system-one.routing",
    call: async (fetchFn) => !(await evaluatePredicates({ summary: "x" }, [{ id: "q", instructions: "?" }], { apiKey: "test", reportHealth: false, fetchFn }, { purpose: "routing", allowedFields: ["summary"] })).error?.startsWith("egress_denied"),
  },
  {
    name: "Gemini decision provider", source: "system-one.executive",
    call: async (fetchFn) => !(await evaluateGeminiPredicates({ summary: "x" }, [{ id: "q", instructions: "?" }], { apiKey: "test", fetchFn }, { purpose: "executive", allowedFields: ["summary"] })).error?.startsWith("egress_denied"),
  },
  {
    name: "routing judge", source: "routing.audit",
    call: async () => defaultRoutingJudge("prompt").then(() => true, (error: Error) => !/egress denied/.test(error.message)),
  },
];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flyd-egress-revocation-"));
  vi.stubEnv("FLYD_DIR", home);
  vi.stubEnv("FLYD_ROUTING_JUDGE_MODEL", "test-judge");
  query.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

describe("egress checks read the real revocation record", () => {
  for (const path of PATHS) {
    it(`${path.name} sends while its source stands, and nothing once it is erased`, async () => {
      const fetchFn = vi.fn(async () => answer) as unknown as typeof fetch;
      const store = new IntelligenceEventStore();
      store.close();
      expect(await path.call(fetchFn)).toBe(true);

      const erasing = new IntelligenceEventStore();
      try { erasing.eraseSource(path.source); } finally { erasing.close(); }
      vi.mocked(fetchFn).mockClear();
      query.mockClear();
      expect(await path.call(fetchFn)).toBe(false);
      expect(fetchFn).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    });

    it(`${path.name} sends nothing when the event store cannot be read`, async () => {
      writeFileSync(join(home, "intelligence.sqlite"), "this is not a database, it only has the name of one");
      const fetchFn = vi.fn(async () => answer) as unknown as typeof fetch;
      expect(await path.call(fetchFn)).toBe(false);
      expect(fetchFn).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    });
  }
});

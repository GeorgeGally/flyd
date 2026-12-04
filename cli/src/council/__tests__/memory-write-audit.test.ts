import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { applyMemoryOps, memoryPaths } from "../memory-store.js";
import { auditMemoryWrites } from "../memory-write-audit.js";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("local retrospective memory usage audit", () => {
  it("estimates accepted and held existing memories without leaking private text", () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-memory-audit-"));
    roots.push(root);
    vi.stubEnv("FLYD_DIR", root);
    const store = new IntelligenceEventStore();
    const seq = new CognitiveCurator(store).recordConversationTurn({
      sessionId: "audit", user: "Exhibition uses paper walls.", assistant: "I agree.",
    });
    const paths = memoryPaths(root);
    applyMemoryOps([
      { op: "add", section: "Facts", text: "Exhibition uses paper walls.", sources: [`event:${seq}`] },
      { op: "add", section: "People", text: "Sam is a close friend.", sources: [`event:${seq}`] },
      { op: "add", section: "Facts", text: "George has medical debt." },
      { op: "add", section: "Facts", text: "A chosen significant memory.", tier: "pinned", userConfirmed: true },
    ], { paths });
    const audit = auditMemoryWrites(paths);
    expect(audit.evaluated).toBe(3);
    expect(audit.wouldAutoAdd).toBe(1);
    expect(audit.wouldHold).toBe(2);
    expect(audit.heldByReason.protected_personal_or_people_page).toBe(1);
    expect(audit.heldByReason.sensitive_or_external_effect).toBe(1);
    expect(JSON.stringify(audit)).not.toContain("Sam");
    expect(JSON.stringify(audit)).not.toContain("medical debt");
    store.close();
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { runPersonalTool } from "../personal-tools.js";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("original-event recall tool", () => {
  it("reads one source-linked conversation window without crossing sessions or claiming work was verified", async () => {
    const root = mkdtempSync(join(tmpdir(), "flyd-recall-window-"));
    roots.push(root);
    vi.stubEnv("FLYD_DIR", root);
    const store = new IntelligenceEventStore();
    const curator = new CognitiveCurator(store);
    const first = curator.recordConversationTurn({ sessionId: "same", user: "We tried a tiny prototype.", assistant: "We'll build it." });
    curator.recordConversationTurn({ sessionId: "other", user: "This must remain a separate conversation.", assistant: "" });
    const last = curator.recordConversationTurn({ sessionId: "same", user: "The tiny prototype was rejected.", assistant: "Done, perhaps." });
    store.close();

    const response = await runPersonalTool("recall", { action: "window", source: `event:${first}`, radius: 2 });
    expect(response).toContain(`event:${first}`);
    expect(response).toContain(`event:${last}`);
    expect(response).toContain("completion unverified");
    expect(response).not.toContain("This must remain a separate conversation");

    const sessions = await runPersonalTool("recall", { action: "sessions" });
    expect(sessions).toContain("[session:same] 2 turns");
    expect(sessions).toContain("[session:other] 1 turns");

    const before = await runPersonalTool("recall", { action: "window", source: "event:invalid" });
    expect(before).toContain("needs a source");

    const erase = new IntelligenceEventStore();
    erase.eraseSource("chat.cognition");
    erase.close();
    expect(await runPersonalTool("recall", { action: "window", source: `event:${first}` }))
      .toContain("unavailable, erased");
  });
});

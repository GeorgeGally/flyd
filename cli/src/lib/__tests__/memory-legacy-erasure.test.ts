import { describe, expect, it } from "vitest";
import { legacyConversationEvidence } from "../brain-retrieval.js";

describe("legacy chat evidence guard", () => {
  it("identifies historic QMD/wiki conversation copies without suppressing user-authored captures", () => {
    const classify = (path: string, type?: string) => legacyConversationEvidence({ path, metadata: { ...(type ? { type } : {}) } });
    expect(classify("conversation-session123.md")).toBe(true);
    expect(classify("conversations/terminal-session.md")).toBe(true);
    expect(classify("unrelated.md", "flyd-conversation-transcript")).toBe(true);
    expect(classify("raw/recovered.md", "conversation-index")).toBe(true);
    expect(classify("2026-12-04-user-note.md")).toBe(false);
    expect(classify("project-flyd.md")).toBe(false);
  });
});

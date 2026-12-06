import { describe, expect, it } from "vitest";
import { packetFromLast30days, formatDiscoursePacket, publicDiscourseResearch, validPublicResearchTarget } from "../public-discourse.js";
import type { Last30daysResearch } from "../../council/scout-last30days.js";

const now = new Date("2026-12-06T12:00:00Z");
const report: Last30daysResearch = {
  schemaVersion: "1.0", query: "Acme Labs", generatedAt: now.toISOString(),
  observations: [
    { candidateId: "r1", url: "https://reddit.com/r/example/comments/post", title: "Product reception",
      summary: "Community discussion rather than established fact.", source: "reddit",
      publishedAt: "2026-12-04T12:00:00Z", engagement: { upvotes: 5, comments: 2 } },
    { candidateId: "old", url: "https://news.ycombinator.com/item?id=123", title: "Old release",
      summary: "Not recent.", source: "hackernews",
      publishedAt: "2026-10-01T12:00:00Z", engagement: {} },
    { candidateId: "private", url: "http://127.0.0.1:9999/private", title: "Internal data",
      summary: "Must not be retrieved.", source: "reddit",
      publishedAt: "2026-12-05T12:00:00Z", engagement: {} },
  ],
  clusters: [], sourceStatus: { reddit: "ok", youtube: "unreachable", hackernews: "no-results" },
  freshnessVerdicts: [], usage: null,
};

describe("source-backed public discourse for CoS meeting research", () => {
  it("reports only date-verified public evidence, with accurate per-platform gaps", () => {
    const packet = packetFromLast30days("Acme Labs", report, now);
    expect(packet.sources).toHaveLength(1);
    expect(packet.sources[0]?.title).toBe("Product reception");
    expect(packet.coverage.x).toBe("not-checked");
    expect(packet.gaps).toContain("youtube: unreachable");
    expect(formatDiscoursePacket(packet)).toContain("https://reddit.com");
    expect(formatDiscoursePacket(packet)).not.toContain("Old release");
  });
  it("never sends a private invitation, URL or email as a public search query", () => {
    expect(validPublicResearchTarget("Acme Labs")).toBe(true);
    expect(validPublicResearchTarget("https://calendar.google.com/event?eid=abc")).toBe(false);
    expect(validPublicResearchTarget("alice@example.com")).toBe(false);
    expect(validPublicResearchTarget("Acme Labs\ninvite: private")).toBe(false);
  });
  it("falls back to native evidence with truthful last30days failure, not a false success", async () => {
    const outcome = await publicDiscourseResearch("Acme Labs", {
      now, last30days: async () => { throw new Error("Python script missing"); },
      fallback: async target => ({
        target, backend: "evidence-engine", fetchedAt: now.toISOString(),
        sources: [], coverage: { reddit: "unavailable", x: "auth_required" },
        gaps: ["X needs configuration"],
      }),
    });
    expect(outcome.backend).toBe("evidence-engine");
    expect(outcome.gaps).toContain("last30days: Python script missing");
    expect(outcome.coverage.x).toBe("auth_required");
    expect(formatDiscoursePacket(outcome)).toContain("No date-verified public discussion");
  });
});

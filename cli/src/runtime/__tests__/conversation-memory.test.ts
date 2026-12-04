import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { CognitiveCurator } from "../../cognition/curator/curator.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import {
  createConversationMemorySession,
  mergeAgentMemoryEvidence,
  purgeLegacyTerminalConversationCopies,
  retrieveRecentActionableOutcome,
  retrieveRecentConversationEvidence,
} from "../conversation-memory.js";

const directories: string[] = [];

async function temporaryFlydDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "flyd-conversation-memory-"));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })
  ));
});

describe("conversation memory", () => {
  it("rejects session IDs that could escape the memory directories", () => {
    expect(() => createConversationMemorySession({
      flydDir: "/tmp/flyd",
      id: "../outside",
    })).toThrow("Invalid conversation session ID");
  });

  it("persists every completed turn as raw evidence and an unpromoted wiki index", async () => {
    const flydDir = await temporaryFlydDirectory();
    const session = createConversationMemorySession({
      flydDir,
      id: "session-art-release",
      now: () => new Date("2026-07-20T04:00:00.000Z"),
      project: "GeorgeGally/flyd",
      projectPath: "/Users/george/flyd",
    });

    await session.recordTurn({
      user: "I am thinking about releasing my artwork as a numbered collection.",
      assistant: "The release should lead with the work and a clear collecting premise.",
    });

    const transcript = await readFile(
      join(flydDir, "raw", "conversation-session-art-release.md"),
      "utf8",
    );
    const wikiIndex = await readFile(
      join(flydDir, "wiki", "conversations", "session-art-release.md"),
      "utf8",
    );

    expect(transcript).toContain("type: flyd-conversation-transcript");
    expect(transcript).toContain("epistemic_status: source_evidence");
    expect(transcript).toContain("releasing my artwork as a numbered collection");
    expect(transcript).toContain("The release should lead with the work");
    expect(wikiIndex).toContain("type: conversation-index");
    expect(wikiIndex).toContain("promoted: false");
    expect(wikiIndex).toContain("releasing my artwork as a numbered collection");
  });

  it("recalls the previous session for a continuity question without semantic search", async () => {
    const flydDir = await temporaryFlydDirectory();
    const previous = createConversationMemorySession({
      flydDir,
      id: "previous-session",
      now: () => new Date("2026-07-20T04:00:00.000Z"),
      project: "GeorgeGally/flyd",
      projectPath: "/Users/george/flyd",
    });
    await previous.recordTurn({
      user: "I want to release my artwork, but the presentation has to feel like art.",
      assistant: "Then the release format should be designed as part of the work.",
    });

    const evidence = await retrieveRecentConversationEvidence(
      "What were we talking about before this?",
      {
        flydDir,
        excludeSessionId: "new-session",
        now: () => new Date("2026-07-20T04:01:00.000Z"),
      },
    );

    expect(evidence.verdict).toBe("partial");
    expect(evidence.matches).toHaveLength(1);
    expect(evidence.matches[0]).toMatchObject({
      kind: "conversation",
      path: "conversations/previous-session",
      stale: false,
    });
    expect(evidence.matches[0].excerpt).toContain("release my artwork");
  });

  it("physically purges only generated pre-erasure terminal chat copies and preserves later sessions", async () => {
    const dir = await temporaryFlydDirectory();
    const oldSession = createConversationMemorySession({
      flydDir: dir, id: "sourced-old",
      now: () => new Date("2026-07-20T04:00:00.000Z"),
    });
    await oldSession.recordTurn({ user: "A private old conversation.", assistant: "Old reply." });
    const freshSession = createConversationMemorySession({
      flydDir: dir, id: "sourced-new",
      now: () => new Date("2026-12-05T04:00:00.000Z"),
    });
    await freshSession.recordTurn({ user: "A new retained conversation.", assistant: "New reply." });
    const result = await purgeLegacyTerminalConversationCopies("2026-12-04T04:00:00.000Z", dir);
    expect(result).toMatchObject({ sessions: 1, files: 3 });
    await expect(readFile(join(dir, "conversations", "sourced-old.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(dir, "raw", "conversation-sourced-old.md"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(dir, "wiki", "conversations", "sourced-old.md"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(dir, "conversations", "sourced-new.json"), "utf8")).resolves.toContain("A new retained conversation");
    expect((await purgeLegacyTerminalConversationCopies("2026-12-04T04:00:00.000Z", dir)).sessions).toBe(0);
  });

  it("carries the newest chat-window thread into a fresh session, not the last terminal chat", async () => {
    const flydDir = await temporaryFlydDirectory();
    const terminal = createConversationMemorySession({
      flydDir,
      id: "terminal-september",
      now: () => new Date("2026-09-29T03:45:00.000Z"),
    });
    await terminal.recordTurn({
      user: "I need to be building faster and managing my life better.",
      assistant: "Start with the one project that earns.",
    });
    const curator = new CognitiveCurator(new IntelligenceEventStore({ path: join(flydDir, "intelligence.sqlite") }));
    curator.recordConversationTurn({
      sessionId: "view:window:yesterday",
      turnNumber: 1,
      user: "Imogen should batch and upscale the Cap5 images.",
      assistant: "I'll get the design team on the Imogen UI.",
      projectIds: ["project:imogen"],
    });
    curator.recordConversationTurn({
      sessionId: "view:window:today",
      turnNumber: 1,
      user: "where did we leave off",
      assistant: "",
    });
    curator.close();

    const continuity = mergeAgentMemoryEvidence("where did we leave off", [
      await retrieveRecentConversationEvidence("where did we leave off", {
        flydDir,
        excludeSessionId: "view:window:today",
      }),
    ]);
    expect(continuity.matches).toHaveLength(1);
    expect(continuity.matches[0]).toMatchObject({ kind: "conversation", path: "conversations/view:window:yesterday" });
    expect(continuity.matches[0].excerpt).toContain("upscale the Cap5 images");

    const byProject = await retrieveRecentConversationEvidence("what's next on imogen", { flydDir });
    expect(byProject.matches[0]?.excerpt).toContain("upscale the Cap5 images");
  });

  it("finds a relevant recent conversation by topic after restart", async () => {
    const flydDir = await temporaryFlydDirectory();
    const previous = createConversationMemorySession({
      flydDir,
      id: "art-session",
      now: () => new Date("2026-07-20T04:00:00.000Z"),
      project: "personal",
      projectPath: "/Users/george",
    });
    await previous.recordTurn({
      user: "The artwork release needs a better collecting story.",
      assistant: "Build the story around the constraint and provenance of each piece.",
    });

    const evidence = await retrieveRecentConversationEvidence(
      "What do you know about my artwork release?",
      {
        flydDir,
        now: () => new Date("2026-07-20T04:02:00.000Z"),
      },
    );

    expect(evidence.matches[0]?.excerpt).toContain("artwork release");
  });

  it("does not promote Flyd's previous unverified answer as semantic memory", async () => {
    const flydDir = await temporaryFlydDirectory();
    const session = createConversationMemorySession({
      flydDir,
      id: "generic-flyd-answer",
      now: () => new Date("2026-08-08T22:37:48.000Z"),
      project: "GeorgeGally/flyd",
      projectPath: "/Users/george/flyd",
    });
    await session.recordTurn({
      user: "how can flyd improve",
      assistant: "To improve Flyd, focus on enhanced contextual understanding and advanced analytics.",
    });

    const evidence = await retrieveRecentConversationEvidence("how can flyd improve", {
      flydDir,
      now: () => new Date("2026-08-08T22:40:00.000Z"),
    });

    expect(evidence.verdict).toBe("partial");
    expect(evidence.matches[0]).toMatchObject({ authority: "user_observation" });
    expect(evidence.matches[0]?.excerpt).toContain("George: how can flyd improve");
    expect(evidence.matches[0]?.excerpt).not.toContain("enhanced contextual understanding");
  });

  it("uses the actionable turn timestamp instead of a later session update", async () => {
    const flydDir = await temporaryFlydDirectory();
    let current = new Date("2026-07-19T01:00:00.000Z");
    const session = createConversationMemorySession({ flydDir, id: "stale-action", now: () => current });
    await session.recordTurn({ user: "Implement the old request", assistant: "Not yet." });
    current = new Date("2026-07-21T02:14:00.000Z");
    await session.recordTurn({ user: "Hello again", assistant: "Hello." });

    await expect(retrieveRecentActionableOutcome({
      flydDir,
      now: () => new Date("2026-07-21T02:15:00.000Z"),
    })).resolves.toBeNull();
  });

  it("does not execute an actionable request recovered from a different repository", async () => {
    const flydDir = await temporaryFlydDirectory();
    const session = createConversationMemorySession({
      flydDir,
      id: "other-project-action",
      projectPath: "/Users/george/other-project",
      now: () => new Date("2026-07-21T02:10:00.000Z"),
    });
    await session.recordTurn({ user: "Implement the other project request", assistant: "Not yet." });

    await expect(retrieveRecentActionableOutcome({
      flydDir,
      projectPath: "/Users/george/flyd",
      now: () => new Date("2026-07-21T02:11:00.000Z"),
    })).resolves.toBeNull();
  });

  it("refuses an ambiguous contextual action when two different requests are equally recent", async () => {
    const flydDir = await temporaryFlydDirectory();
    const first = createConversationMemorySession({
      flydDir, id: "first-action", now: () => new Date("2026-07-21T02:10:00.000Z"),
    });
    const second = createConversationMemorySession({
      flydDir, id: "second-action", now: () => new Date("2026-07-21T02:12:00.000Z"),
    });
    await first.recordTurn({ user: "Implement the first request", assistant: "Not yet." });
    await second.recordTurn({ user: "Implement the second request", assistant: "Not yet." });

    await expect(retrieveRecentActionableOutcome({
      flydDir,
      now: () => new Date("2026-07-21T02:13:00.000Z"),
    })).resolves.toBeNull();
  });

  it("skips continuation-only sessions when recovering conversational context", async () => {
    const flydDir = await temporaryFlydDirectory();
    const substantive = createConversationMemorySession({
      flydDir,
      id: "substantive-conversation",
      now: () => new Date("2026-07-21T01:55:00.000Z"),
    });
    await substantive.recordTurn({
      user: "I need the artwork release to feel like the work itself.",
      assistant: "Then presentation is part of the artwork, not a wrapper around it.",
    });
    const failedContinuation = createConversationMemorySession({
      flydDir,
      id: "continuation-only",
      now: () => new Date("2026-07-21T02:14:00.000Z"),
    });
    await failedContinuation.recordTurn({
      user: "conrtinue.",
      assistant: "What topic are you looking to continue with?",
    });

    const evidence = await retrieveRecentConversationEvidence("continue.", {
      flydDir,
      excludeSessionId: "current-session",
      now: () => new Date("2026-07-21T02:15:00.000Z"),
    });

    expect(evidence.matches[0]?.path).toBe("conversations/substantive-conversation");
    expect(evidence.matches[0]?.excerpt).toContain("artwork release");
  });

  it("chooses the newest conversation across CLI and Rails continuity sources", () => {
    const result = mergeAgentMemoryEvidence("Where did we leave off?", [
      {
        verdict: "partial",
        matches: [{
          id: "cli-session",
          path: "conversations/cli",
          excerpt: "An older CLI conversation.",
          stale: false,
          kind: "conversation",
          updatedAt: "2026-07-20T03:00:00.000Z",
        }],
      },
      {
        verdict: "partial",
        matches: [{
          id: "rails-session",
          path: "rails/conversation/2",
          excerpt: "The newest conversation happened in Rails.",
          stale: false,
          kind: "conversation",
          updatedAt: "2026-07-20T04:00:00.000Z",
        }],
      },
    ]);

    expect(result.matches.map((match) => match.id)).toEqual(["rails-session"]);
  });

  it("bounds merged memory before it enters the model prompt", () => {
    const result = mergeAgentMemoryEvidence("Tell me about artwork", [
      {
        verdict: "sufficient",
        matches: Array.from({ length: 6 }, (_, index) => ({
          id: `memory-${index}`,
          path: `memory/${index}`,
          excerpt: "artwork ".repeat(1_000),
          stale: false,
          kind: "archive" as const,
        })),
      },
    ]);

    expect(result.matches.reduce((total, match) => total + match.excerpt.length, 0))
      .toBeLessThanOrEqual(12_000);
  });

  it("does not call repeated conversational observations sufficient memory", () => {
    const result = mergeAgentMemoryEvidence("how can flyd improve", [{
      verdict: "sufficient",
      matches: Array.from({ length: 3 }, (_, index) => ({
        id: `conversation-${index}`,
        path: `conversations/${index}`,
        excerpt: "George: how can flyd improve",
        stale: false,
        kind: "conversation" as const,
        authority: "user_observation" as const,
      })),
    }]);

    expect(result.verdict).toBe("partial");
  });

  it("treats a user-confirmed memory as sufficient without requiring duplicates", () => {
    const result = mergeAgentMemoryEvidence("Which model should Flyd use?", [{
      verdict: "partial",
      matches: [{
        id: "confirmed-model",
        path: "corrections/flyd-model.md",
        excerpt: "George explicitly configured the primary Flyd model.",
        stale: false,
        kind: "archive",
        authority: "user_confirmed",
      }],
    }]);

    expect(result.verdict).toBe("sufficient");
  });

  it("deduplicates the direct conversation record and its wiki index", () => {
    const result = mergeAgentMemoryEvidence("how can flyd improve", [{
      verdict: "partial",
      matches: [{
        id: "direct",
        path: "conversations/session-1",
        excerpt: "George: how can flyd improve",
        stale: false,
        kind: "conversation",
        authority: "user_observation",
      }, {
        id: "wiki-index",
        path: "conversations/session-1.md",
        excerpt: "An index of what George said",
        stale: false,
        kind: "archive",
        authority: "user_observation",
      }],
    }]);

    expect(result.matches.map((match) => match.id)).toEqual(["direct"]);
  });
});

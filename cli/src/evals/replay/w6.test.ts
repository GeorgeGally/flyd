import { describe } from "vitest";
import { jobsFrom } from "../../conversation-view/jobs.js";
import { W6 } from "./cases/w6.js";
import { describeReplay, replayTest } from "./describe.js";

describeReplay(W6);

describe("a conversation named after a job", () => {
  replayTest("registers no project", true, () => {
    // The board registers whatever it infers; the registering itself is skipped under tests.
    const board: { inferred?: Array<{ name: string }> } = jobsFrom({
      sessions: [{ id: "s1", title: "Sort the paint tins", project: "sort-the-paint-tins", updatedAt: "2026-12-01T09:00:00.000Z" }],
      now: Date.parse("2026-12-01T10:00:00.000Z"),
    });
    return (board.inferred ?? []).map(({ name }) => `"${name}" becomes a project`);
  });
});

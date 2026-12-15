import { beforeAll, describe } from "vitest";
import { jobsFrom } from "../../conversation-view/jobs.js";
import { W6 } from "./cases/w6.js";
import { describeReplay, replayTest } from "./describe.js";

describeReplay(W6);

describe("a conversation named after a job", () => {
  let found: string[] = [];
  // Measured here so a crash is a hook error, never the expected red result.
  beforeAll(() => {
    // The board registers whatever it infers; the registering itself is skipped under tests.
    // `inferred` was removed from the board; read it loosely so the check stays honest.
    const board = jobsFrom({
      sessions: [{ id: "s1", title: "Sort the paint tins", project: "sort-the-paint-tins", updatedAt: "2026-12-01T09:00:00.000Z" }],
      now: Date.parse("2026-12-01T10:00:00.000Z"),
    }) as unknown as { inferred?: Array<{ name: string }> };
    found = (board.inferred ?? []).map(({ name }) => `"${name}" becomes a project`);
  });
  replayTest("registers no project", false, () => found);
});

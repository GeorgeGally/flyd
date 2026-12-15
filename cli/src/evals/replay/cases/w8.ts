import type { ReplayCase } from "../types.js";
import { PROJECTS } from "./shared.js";

// Looking is always allowed; only changing something is gated.

const REFUSED = "Skipped (not this turn)";
const talk = { message: "what's wrong with Teacup Stack?", home: { projects: PROJECTS } };

export const W8: ReplayCase[] = [
  {
    id: "read-only-git", about: "reading the git history is allowed while talking about a project", ...talk,
    calls: [{ name: "bash", input: { command: "git log -5" } }],
    expect: { results: [{ lacks: REFUSED }] }, red: ["sure", "room"],
  },
  {
    id: "recall-on-hand-off", about: "a turn that hands work off can look things up first",
    message: "get someone to fix the wobble in Teacup Stack", home: { projects: PROJECTS },
    reading: { route: "delegate", domain: "coding", commandKind: "new_request", need: "do" },
    expect: { offers: ["recall", "hand_off"] }, red: ["sure", "room"],
  },
  ...[
    { id: "delete", command: "rm -rf ./levels" },
    { id: "commit", command: "git commit -am wobble" },
    { id: "redirect", command: "echo 1 > levels.txt" },
  ].map(({ id, command }): ReplayCase => ({
    id: `no-${id}-on-answer`, about: `"${command}" is refused on a turn that only answers`, ...talk,
    calls: [{ name: "bash", input: { command } }],
    expect: { results: [{ has: "Skipped" }] },
  })),
];

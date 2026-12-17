import type { ReplayCase } from "../types.js";
import { PROJECTS } from "./shared.js";

// Looking is always allowed; only changing something is gated.

const REFUSED = "you don't change files or code from the shell";
const talk = { message: "what's wrong with Teacup Stack?", home: { projects: PROJECTS } };

export const W8: ReplayCase[] = [
  {
    id: "read-only-git", about: "reading the git history is allowed while talking about a project", ...talk,
    calls: [{ name: "bash", input: { command: "git log -5" } }],
    expect: { results: [{ lacks: REFUSED }] },
  },
  {
    id: "read-files", about: "listing, reading and searching his files is allowed while talking about a project", ...talk,
    calls: [
      { name: "bash", input: { command: "ls -la" } },
      { name: "list_files", input: { path: "." } },
      { name: "git_log", input: {} },
      { name: "grep", input: { pattern: "wobble" } },
    ],
    expect: { offers: ["read_file", "list_files", "git_log", "grep", "bash"], results: [{ lacks: REFUSED }, { lacks: REFUSED }, { lacks: REFUSED }, { lacks: REFUSED }] },
  },
  {
    id: "recall-on-hand-off", about: "a turn that hands work off can look things up first",
    message: "get someone to fix the wobble in Teacup Stack", home: { projects: PROJECTS },
    reading: { route: "delegate", domain: "coding", commandKind: "new_request", need: "do" },
    calls: [{ name: "bash", input: { command: "git log -5" } }, { name: "bash", input: { command: "touch levels.txt" } }],
    expect: { offers: ["recall", "hand_off"], results: [{ lacks: REFUSED }, { has: REFUSED }] },
  },
  ...(["answer", "act", "delegate"] as const).map((route): ReplayCase => ({
    id: `no-old-tools-on-${route}`, about: `the prompt of a turn read as ${route} names no tool that is always refused`, ...talk,
    reading: { route, domain: "coding" },
    expect: { hides: ["start_coding_task", "start_knowledge_task", "start_design_task", "pass_on_question", "background_task", "domain_work", "crew("] },
  })),
  ...[
    { id: "delete", command: "rm -rf ./levels" },
    { id: "commit", command: "git commit -am wobble" },
    { id: "redirect", command: "echo 1 > levels.txt" },
    { id: "script", command: "git status && npm test" },
  ].map(({ id, command }): ReplayCase => ({
    id: `no-${id}-on-answer`, about: `"${command}" is refused in chat: changes to files go through a team`, ...talk,
    calls: [{ name: "bash", input: { command } }],
    expect: { results: [{ has: ["Skipped", REFUSED] }] },
  })),
];

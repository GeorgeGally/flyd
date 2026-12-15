import type { ReplayCase } from "../types.js";
import { REPLAY_PROJECT } from "../home.js";
import { PROJECTS } from "./shared.js";

// Noise out of the prompt: projects he did not ask about, and the agenda's and
// background jobs' own prompts remembered as if he had said them.

const ROBOT = "Morning brief: gather kayak rental prices for the harbour and write three lines";

const GIT_BRANCH = { entityId: `project:${REPLAY_PROJECT}`, attribute: "branch", value: "kelp-sorting", authority: "inferred" as const };

export const W6: ReplayCase[] = [
  {
    id: "unrelated-project-facts", about: "a question that names no project gets no project's facts",
    message: "how do I get candle wax out of a tablecloth?", home: { projects: PROJECTS },
    expect: { hides: PROJECTS.flatMap((project) => project.facts ?? []) },
  },
  {
    id: "two-projects", about: "naming two projects brings what is known of both",
    message: "which needs me more this week, Lanternfish or Moss Radio?", home: { projects: PROJECTS },
    expect: { shows: ["the dimmer boards cost 310 each from Halvard", "episode nine runs 47 minutes uncut"] },
  },
  {
    id: "project-state", about: "a question about a project gets where it stands",
    message: "where are we with Lanternfish?", home: { projects: PROJECTS },
    expect: { shows: ["waiting for the dimmer boards", "2027-03-14"] },
  },
  ...["agenda-morning", "job-0a1b2c3d"].map((sessionId): ReplayCase => ({
    id: `robot-prompt-${sessionId.split("-")[0]}`, about: "an unattended run's own prompt is never shown as something he said",
    message: "how much is kayak rental at the harbour?",
    home: { turns: [{ sessionId, user: ROBOT, assistant: "Kayak rental at the harbour is listed at twelve an hour." }] },
    expect: { hides: [`User: ${ROBOT}`], readerNeverSees: [ROBOT] },
  })),
  {
    id: "topic-scraps", about: "scraps the topic extractor kept never reach an unrelated question",
    message: "how long should I boil an egg?",
    home: { claims: [
      { entityId: "topic:0f1e2d3c", attribute: "fact:aa11", value: "the awning is now striped", parentEntityId: `project:${REPLAY_PROJECT}`, authority: "inferred" },
      { entityId: "topic:4b5a6978", attribute: "constraint", value: "the oars must be varnished twice", parentEntityId: `project:${REPLAY_PROJECT}`, authority: "inferred" },
    ] },
    expect: { hides: ["the awning is now striped", "the oars must be varnished twice"] }, red: ["sure"],
  },
  {
    id: "old-disagreement", about: "two old messages that disagree are not raised on an unrelated question",
    message: "how long should I boil an egg?",
    home: { claims: ["the kite is red", "the kite is yellow"].map((value) => (
      { entityId: "topic:8c9dadbe", attribute: "fact:colour", value, parentEntityId: `project:${REPLAY_PROJECT}`, authority: "inferred" as const })) },
    expect: { hides: ["Disputed"] }, red: ["sure"],
  },
  {
    id: "topic-scraps-same-words", about: "a scrap that shares a word with the question is still not offered as a fact",
    message: "where can I buy oars for a rowing boat?",
    home: { claims: [{ entityId: "topic:4b5a6978", attribute: "constraint", value: "the oars must be varnished twice", parentEntityId: `project:${REPLAY_PROJECT}`, authority: "inferred" }] },
    expect: { hides: ["the oars must be varnished twice"], readerNeverSees: ["the oars must be varnished twice"] }, red: ["sure", "room"],
  },
  {
    id: "git-state-personal", about: "which branch a repository is on never reaches a question that is not about code",
    message: "which branch of the library is open late?", home: { claims: [GIT_BRANCH] },
    expect: { hides: ["kelp-sorting"], readerNeverSees: ["kelp-sorting"] }, red: ["room"],
  },
  {
    id: "git-state-code", about: "a question about the code still gets the branch",
    message: "why does the sorter drop the last item?", home: { claims: [GIT_BRANCH] }, reading: { route: "answer", needsCode: true },
    expect: { shows: ["branch: kelp-sorting"] },
  },
  {
    id: "corrected-deadline", about: "a deadline he corrected shows the new date and never the old one",
    message: "when is Lanternfish due?", home: { projects: PROJECTS, corrections: ["Correction: Lanternfish deadline is 2027-03-20"] },
    expect: { shows: ["2027-03-20"], hides: ["2027-03-14"] },
  },
  {
    id: "own-words-kept", about: "what he said himself in another chat still comes back",
    message: "how much is kayak rental at the harbour?",
    home: { turns: [{ sessionId: "view:window:replay-0002", user: "kayak rental at the harbour is fifteen an hour, not twelve", assistant: "Understood." }] },
    expect: { shows: ["fifteen an hour, not twelve"] },
  },
];

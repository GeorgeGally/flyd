import type { ReplayCase, ReplayWork } from "../types.js";

// His correction reaches the work he is talking about, without asking which.

const OPEN: ReplayWork[] = [
  { id: "obj-dragon", words: "make the dragon in the kite game fly in loops", outcome: "The dragon flies in loops", daysAgo: 0.2, state: "open" },
  { id: "obj-ledger", words: "add up the boathouse receipts", outcome: "The receipts are added up", daysAgo: 0.1, state: "open" },
];
const CORRECTION = "i wanted the dragon to be 3D";
const steer = { name: "tell_work", input: { message: CORRECTION, kind: "correction" } };
const reading = { route: "answer" as const, commandKind: "correction" as const, domain: "coding" as const };

export const W9: ReplayCase[] = [
  {
    id: "correction-finds-its-work", about: "a correction goes to the work just discussed, with other work open",
    message: CORRECTION, reading, home: { work: OPEN }, calls: [steer], acts: true,
    exchanges: [{ said: "show me the dragon", replied: "Here is the dragon from the kite game, flying in loops.", minutesAgo: 2 }],
    expect: { results: [{ lacks: "Which is this for" }] }, red: ["sure", "room"],
  },
  {
    id: "unclear-correction-asks", about: "a correction that could be for either piece of work is still a question",
    message: "no, start again", reading, home: { work: OPEN },
    calls: [{ name: "tell_work", input: { message: "no, start again", kind: "correction" } }], acts: true,
    expect: { results: [{ has: "Which is this for" }] },
  },
];

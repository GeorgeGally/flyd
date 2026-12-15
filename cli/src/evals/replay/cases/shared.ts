import type { ReplayHome } from "../types.js";

// Everything here is invented: the people, the projects, the preferences. This
// repository is public. Real turns go in ~/.flyd/evals/replay/ (see local.ts).

const PREFERENCES = [
  "Keep replies short and plain, the way a friend would say them across a table",
  "Never open with praise or a summary of what was just asked",
  "Say the outcome first and leave the working out unless it is asked for",
  "Use metric units, the 24-hour clock and day-month dates everywhere",
  "Avoid exclamation marks, emoji and any sentence that sounds like a press release",
  "Give one recommendation with the reason, never a menu of equal options",
  "Ask at most one question, and only when a wrong guess would waste real effort",
  "Call things by the names already used in the conversation, not new ones",
  "Keep technical detail out of anything that will be read aloud",
  "Use real numbers when they are known and say plainly when they are not",
];

const CONSTRAINTS = [
  "Never book, pay for or cancel anything without a clear yes in the same conversation",
  "Never contact a supplier, a client or a relative directly",
  "Do not schedule anything before ten in the morning or after eight in the evening",
  "Do not raise unfinished chores while a personal subject is being discussed",
  "Keep health, money and family matters out of any message that leaves this machine",
  "Do not change the wording of a quote, a name or a price when passing it on",
  "Never delete a file, a note or a photo; move it to the archive folder and say so",
  "Keep copies of signed documents in the paper drawer as well as on disk",
];

const MANNER = [
  "Be direct about bad news and do not soften it with a compliment first",
  "When a plan is weak, say which part is weak and what would fix it",
  "Treat a tired message as a tired message, not as an instruction to cancel work",
  "Do not explain how a reply was reached unless the question is how",
  "Let a joke be a joke and answer it in kind",
  "When something was got wrong, own it in one sentence and then put it right",
  "Remember what was decided last time before offering the same choice again",
  "Leave silence alone; not every message needs a follow-up question",
];

const bullets = (lines: string[]): string => lines.map((line) => `- ${line}.`).join("\n");

/** A person whose standing instructions alone fill the prompt's room for who he is. */
export const LONG_PROFILE = [
  "# George", "",
  "## About me", "- Makes small games and paper toys.", "- Works from a converted boathouse.", "",
  "## Preferences", bullets(PREFERENCES), "",
  "## Constraints", bullets(CONSTRAINTS), "",
  "## How to be with me", bullets(MANNER), "",
  // Standing instructions grow with use; these make the long profile as long as a lived-in one.
  "## Instructions", bullets([...PREFERENCES, ...CONSTRAINTS].map((line, index) => `For the workshop log, rule ${index + 1}: ${line.charAt(0).toLowerCase()}${line.slice(1)}`)), "",
].join("\n");

export const PROTECTED_LINES = [PREFERENCES[0]!, CONSTRAINTS[0]!, MANNER[0]!];

export const WIFE = "George's wife Orsolya restores church organs";

export const PROJECTS: NonNullable<ReplayHome["projects"]> = [
  { name: "Teacup Stack", what: "a phone game about balancing teacups", now: "the wobble feels wrong on level three", facts: ["the teacup wobble spring is set to 0.42"] },
  { name: "Lanternfish", what: "a deep-sea light installation", now: "waiting for the dimmer boards", facts: ["the dimmer boards cost 310 each from Halvard"], due: "2027-03-14" },
  { name: "Moss Radio", what: "a late-night radio show about gardens", now: "episode nine is recorded", facts: ["episode nine runs 47 minutes uncut"] },
  { name: "Quillfern", what: "a stationery shop's website", now: "the checkout copy is being written", facts: ["the Quillfern till password hint is in the blue ledger"] },
];

/** As many live projects as a busy year leaves behind, each with the facts kept about it. */
export const MANY_PROJECTS: NonNullable<ReplayHome["projects"]> = Array.from({ length: 65 }, (_, index) => ({
  name: `Workshop Job ${index + 1}`, what: `paper toy number ${index + 1} for the winter market`, now: "the folds are drawn and the card is ordered",
  facts: ["the card is 300 gsm and comes from the mill by the canal", "the first fold is scored by hand and the rest by machine", "the winter market takes a tenth of each sale", "the box is plain brown with a one-colour stamp", "the instructions fit on one side of A5"],
}));

/** A well-used home: long instructions, family, projects and work that came back. */
export const LIVED_IN: ReplayHome = {
  profile: LONG_PROFILE,
  memory: {
    People: [WIFE, "Tobias Wren is the carpenter who built the boathouse shelves"],
    Facts: ["The boathouse printer only takes A5 card", "George prefers the 07:40 ferry when he has to cross"],
    "Who he is": ["George learned to sail before he could ride a bicycle"],
  },
  projects: PROJECTS,
};

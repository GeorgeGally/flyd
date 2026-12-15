import type { ReplayCase, ReplayWork } from "../types.js";

// The work-status hijack: an ordinary question that shares a word with some old
// piece of work must not be answered as a question about that work.

export const STATUS_INSTRUCTION = "status question about work";
export const SHELVED_INSTRUCTION = "Do not improvise";

/** Work whose wording happens to share words with everyday questions. */
export const OLD_WORK: ReplayWork[] = [
  { id: "obj-menu", words: "recommend a layout for the restaurant menu cards", outcome: "Recommend a layout for the restaurant menu cards", daysAgo: 5, state: "delivered", result: "The two-column menu card reads best." },
  { id: "obj-breakfast", words: "print the breakfast club posters", outcome: "Print the breakfast club posters", daysAgo: 6, state: "delivered", result: "Forty posters are printed and dry." },
  { id: "obj-birthday", words: "design a birthday present tag for Quillfern", outcome: "Design a birthday present tag for the stationery shop", daysAgo: 4, state: "short", result: "The tag's string hole was not checked." },
  { id: "obj-teacup", words: "fix the wobble in the teacup game", outcome: "Fix the teacup wobble on level three", daysAgo: 1, state: "delivered", result: "Level three's teacups now settle in half a second." },
];

/** Nothing here is about work he handed off. */
export const UNRELATED_QUESTIONS = [
  "Can you recommend a restaurant in Lisbon?",
  "What should I have for breakfast?",
  "What's a good birthday present for a ten year old?",
  "Would you recommend learning the cello at forty?",
  "Which restaurant dishes freeze well?",
  "Is breakfast really that important?",
  "What's the weather doing tomorrow?",
  "How long should I boil an egg?",
  "Is it rude to leave a birthday party early?",
  "What present do you take to a housewarming?",
  "Why do cats purr?",
  "How do you print on fabric at home?",
  "What's the difference between jam and marmalade?",
  "Do posters fade in direct sunlight?",
  "What layout works for a tiny kitchen?",
  "Which level of Spanish do I need to live there?",
  "How do I fix a dripping tap?",
  "Can you design your own tattoo?",
  "What's the best game for a long train ride?",
  "Should I wear a suit to a garden wedding?",
  "How many columns does the Parthenon have?",
  "Is a checked shirt too casual for dinner?",
  "What time does the sun set in June?",
  "How do birds know where to go?",
  "What's a string quartet?",
  "Who invented the teacup?",
  "Do I tip in Japan?",
  "What should I read after Dune?",
  "Is oat milk better than cow's milk?",
  "How do I settle an argument between friends?",
  "Where can I learn to varnish wood?",
  "What's a kind way to say no?",
  "How cold is too cold to swim?",
];

const home = { work: OLD_WORK };
const delivered = { work: OLD_WORK.filter((work) => work.state === "delivered") };
const question = (id: string, message: string): ReplayCase => ({
  id, about: "an everyday question is not turned into a work-status report", message, home,
  expect: { hides: [STATUS_INSTRUCTION, SHELVED_INSTRUCTION, "Last-known CoS records"] }, red: ["sure", "room"],
});

export const W2: ReplayCase[] = [
  question("restaurant", "Can you recommend a restaurant in Lisbon?"),
  question("breakfast", "What should I have for breakfast?"),
  {
    id: "shelved-elsewhere", about: "work that fell short earlier in this chat does not take over an unrelated question",
    message: "Why do cats purr?", home, expect: { hides: [SHELVED_INSTRUCTION] }, red: ["sure", "room"],
  },
  question("birthday-present", "What's a good birthday present for a ten year old?"),
  {
    ...question("niche-not-status", "ok that's one, and the others?"),
    about: "a follow-up to Flyd's own answer is not a question about handed-off work",
    exchanges: [{ said: "which app niches are worth trying?", replied: "The strongest niche is a tide-table app for kayakers. Two others are weaker.", minutesAgo: 2 }],
  },
  {
    id: "real-status", about: "a real status question still gets the work it asks about",
    message: "how is the teacup game going?", home: delivered, reading: { route: "answer", commandKind: "status", domain: "coding" },
    expect: { shows: ["Level three's teacups now settle"], offers: ["work_status"] },
  },
  {
    id: "status-opens-nothing", about: "a status question cannot open the same work again",
    message: "how is the teacup game going?", home, reading: { route: "answer", commandKind: "status", domain: "coding" },
    calls: [{ name: "hand_off", input: { words: "how is the teacup game going?", outcome: "Check the teacup game" } }], acts: true,
    expect: { results: [{ has: ["already under way", "Skipped (not this turn)"] }] },
  },
  {
    id: "one-work-index", about: "every turn carries one index of his work, finished and short alike, once each",
    message: "Why do cats purr?", home,
    expect: {
      shows: ["fell short: The tag's string hole was not checked."],
      once: ["## His work", "Level three's teacups now settle in half a second.", "Forty posters are printed and dry."],
    }, red: ["sure", "room"],
  },
  {
    id: "old-work-left-out", about: "open work stays in the index; work finished more than a week ago does not",
    message: "Why do cats purr?",
    home: { work: [
      { id: "obj-kite", words: "sew the kite tail for Quillfern", outcome: "Sew the kite tail", daysAgo: 12, state: "delivered", result: "The kite tail is sewn." },
      { id: "obj-lantern", words: "wire the paper lantern", outcome: "Wire the paper lantern", daysAgo: 12, state: "open" },
    ] },
    expect: { shows: ["wire the paper lantern"], hides: ["kite tail"] }, red: ["sure", "room"],
  },
  {
    id: "status-promises-nothing", about: "a status answer cannot promise new work when nothing was started",
    message: "how is the teacup game going?", home, reading: { route: "answer", commandKind: "status", domain: "coding" },
    answer: "Nearly there. I'll look into it.", expect: { rewritten: true },
  },
];

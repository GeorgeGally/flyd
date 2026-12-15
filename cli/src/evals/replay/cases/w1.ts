import type { ReplayCase, ReplayWork } from "../types.js";

// Conversation order and thread: the last thing said before his message must be
// the last thing the model, and whoever routes the turn, reads.

const NICHES = "The strongest niche is a tide-table app for kayakers: few rivals, and people open it every weekend. The other two are weaker but still worth a look.";

/** Three results that came back into this chat more than a week ago. */
const STALE: ReplayWork[] = [
  { id: "obj-stale-one", words: "tidy the People page", outcome: "Tidy the People page", daysAgo: 8, state: "delivered", result: "The People page now lists everyone once, newest letter first." },
  { id: "obj-stale-two", words: "compare the label printers", outcome: "Compare label printers", daysAgo: 8, state: "delivered", result: "The Brightline label printer is the cheaper of the two and takes the same rolls." },
  { id: "obj-stale-three", words: "check the gallery lease", outcome: "Check the gallery lease", daysAgo: 8, state: "delivered", result: "The gallery lease renews on its own unless someone writes before the spring." },
];

const niche = { said: "which app niches are worth trying?", replied: NICHES, minutesAgo: 2 };
const long = (start: string, length: number): string => `${start} ${"It depends on the season, the slipway and who is paying for the fuel. ".repeat(Math.ceil(length / 70))}`.slice(0, length);

export const W1: ReplayCase[] = [
  {
    id: "niche-follow-up", about: "week-old results never come between his follow-up and the answer it follows",
    message: "ok that's one, and the others?", exchanges: [niche], home: { work: STALE },
    expect: { lastLine: "tide-table app for kayakers" }, red: ["sure", "room"],
  },
  {
    id: "niche-router", about: "the router is shown what he last said, with results pinned to the chat",
    message: "ok that's one, and the others?", exchanges: [niche], home: { work: [...STALE, { id: "obj-stale-four", words: "price the rope", outcome: "Price the rope", daysAgo: 8, state: "delivered", result: "The rope is cheapest by the drum." }, { id: "obj-stale-five", words: "find the ferry times", outcome: "Find the ferry times", daysAgo: 7, state: "delivered", result: "The first ferry leaves at 07:40." }] },
    expect: { routerSees: ["George: which app niches are worth trying?"] }, red: ["sure"],
  },
  {
    id: "niche-no-results", about: "the same follow-up with nothing pinned reads the answer it follows",
    message: "ok that's one, and the others?", exchanges: [niche],
    expect: { lastLine: "tide-table app for kayakers", routerSees: ["George: which app niches are worth trying?"] },
  },
  {
    id: "long-last-answer", about: "a long last answer is clipped, never dropped",
    message: "say more about the second part", exchanges: [{ said: "how should I price the sailing course?", replied: long("Charge by the weekend, not the hour.", 7_000), minutesAgo: 3 }],
    expect: { lastLine: "Charge by the weekend, not the hour." }, red: ["sure", "room"],
  },
  {
    id: "twelve-exchanges", about: "the thread holds the last twelve exchanges without gaps",
    message: "so which of those would you start with?",
    exchanges: Array.from({ length: 12 }, (_, index) => ({ said: `tell me about boat idea ${index + 1}`, replied: `${long(`Boat idea ${index + 1} in full.`, 870)} The keel is number ${index + 1}.`, minutesAgo: 30 - index })),
    expect: { shows: Array.from({ length: 12 }, (_, index) => `The keel is number ${index + 1}.`) }, red: ["sure", "room"],
  },
  ...[
    { id: "follow-up-shorter", said: "write me a caption for the teacup photo", replied: "Balance is a habit, not a talent.", message: "shorter" },
    { id: "follow-up-why", said: "which ferry should I take?", replied: "Take the 07:40; the later one is always late.", message: "why not the later one?" },
    { id: "follow-up-second", said: "give me two names for the rowing club", replied: "Either Slack Water or Third Thwart.", message: "I like the second, what would it look like on a badge?" },
    { id: "follow-up-who", said: "who should carve the shop sign?", replied: "Ask Tobias Wren; he already has the oak.", message: "what would I send him?" },
    { id: "follow-up-there", said: "where can I swim near the boathouse?", replied: "The old slipway at Pennard Steps, at high water.", message: "is it safe there with kids?" },
    { id: "follow-up-it", said: "what's a good first synth?", replied: "A Marigold Two: one knob per sound.", message: "is it any good for drones?" },
    { id: "follow-up-no", said: "should the sign be blue or green?", replied: "Green. Blue disappears against the water.", message: "no, the other one" },
    { id: "follow-up-continue", said: "plan my Saturday", replied: "Morning: varnish the oars. Afternoon is free.", message: "and the afternoon?" },
  ].map(({ id, said, replied, message }): ReplayCase => ({
    id, about: "a short follow-up reads the answer it follows", message,
    exchanges: [{ said, replied, minutesAgo: 2 }],
    expect: { lastLine: replied, routerSees: [`George: ${said}`] },
  })),
];

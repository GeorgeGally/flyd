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

const DAY_MINUTES = 1_440;
/** The day a result came back, as the conversation labels it. */
const dayOf = (daysAgo: number): string =>
  new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fresh = (id: string, result: string, daysAgo: number): ReplayWork => ({ id, words: "look into it", outcome: "Look into it", daysAgo, state: "delivered", result });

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
    id: "niche-stale-gone", about: "week-old results are not in the conversation at all",
    message: "ok that's one, and the others?", exchanges: [niche], home: { work: STALE },
    expect: { hides: STALE.map((work) => work.result!), readerNeverSees: STALE.map((work) => work.result!) }, red: ["sure", "room"],
  },
  {
    id: "result-since", about: "a result that came back after his last exchange is the last thing said, dated",
    message: "and which is quieter?", exchanges: [{ said: "compare two outboard motors", replied: "Looking into it now.", minutesAgo: 3 * DAY_MINUTES }],
    home: { work: [fresh("obj-since", "The Petrel 4 is cheaper; the Curlew 5 is lighter.", 2)] },
    expect: { lastLine: "The Petrel 4 is cheaper; the Curlew 5 is lighter.", shows: [`(Work result, ${dayOf(2)})`] }, red: ["sure", "room"],
  },
  {
    id: "result-in-order", about: "a result he has since talked past sits where it landed, before his latest exchange",
    message: "and on Sunday?",
    exchanges: [
      { said: "compare two outboard motors", replied: "Looking into it now.", minutesAgo: 3 * DAY_MINUTES },
      { said: "is the slipway open on Saturday?", replied: "Yes, from seven until dusk.", minutesAgo: 4 },
    ],
    home: { work: [fresh("obj-between", "The Petrel 4 is cheaper; the Curlew 5 is lighter.", 2)] },
    expect: { lastLine: "Yes, from seven until dusk.", shows: ["The Petrel 4 is cheaper; the Curlew 5 is lighter."] }, red: ["sure", "room"],
  },
  {
    id: "result-talked-past", about: "a result from before his last few exchanges leaves the conversation",
    message: "and the fifth?",
    exchanges: [
      { said: "tell me about mooring 0", replied: "Mooring 0 is free.", minutesAgo: 12 * DAY_MINUTES },
      ...Array.from({ length: 4 }, (_, index) => ({ said: `tell me about mooring ${index + 1}`, replied: `Mooring ${index + 1} is free.`, minutesAgo: 10 - index })),
    ],
    home: { work: [fresh("obj-past", "The Petrel 4 is cheaper; the Curlew 5 is lighter.", 10)] },
    expect: { hides: ["The Petrel 4 is cheaper"], lastLine: "Mooring 4 is free." }, red: ["sure", "room"],
  },
  {
    id: "router-behind-results", about: "four results since his last message never hide it, or its answer, from the router",
    message: "ok that's one, and the others?", exchanges: [{ ...niche, minutesAgo: 600 }],
    home: { work: [1, 2, 3, 4].map((n) => fresh(`obj-fresh-${n}`, `Buoy ${n} has been painted.`, 0.2)) },
    expect: { routerSees: ["George: which app niches are worth trying?", "worth a look.", "Buoy 4 has been painted."] }, red: ["sure"],
  },
  {
    id: "room-reads-back", about: "the room reader sees further back than three exchanges",
    message: "so which first?", paths: ["room"],
    exchanges: Array.from({ length: 6 }, (_, index) => ({ said: `what about sail ${index + 1}?`, replied: `Sail ${index + 1} needs a stitch.`, minutesAgo: 20 - index })),
    expect: { routerSees: ["George: what about sail 1?", "Sail 6 needs a stitch."] }, red: ["room"],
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

import type { ReplayHome } from "../types.js";

// Thirty questions, each answered by one thing Flyd was told. The facts sit
// where Flyd really keeps them: his profile, curated memory, projects, and
// what was said in other chats.

export const RECALL_HOME: ReplayHome = {
  profile: ["# George", "", "## About me", "- George is left-handed.", "- George grew up on a lightship.", "- George's shoe size is 43.", "",
    "## Food", "- George is allergic to hazelnuts.", "- George drinks his coffee with oat milk.", ""].join("\n"),
  memory: {
    People: ["George's wife Orsolya restores church organs", "Tobias Wren is the carpenter who built the boathouse shelves", "Ilse Marrow is the accountant and works on Thursdays", "Orsolya's sister Katinka lives in Ghent", "Bram Oakes teaches the cello lessons"],
    Facts: ["The boathouse printer only takes A5 card", "The spare boathouse key hangs behind the tide clock", "The van's number plate is KX 41 LMP", "The kiln fires overnight and must cool for nine hours", "The wifi name at the boathouse is Slackwater", "The dinghy is called Third Thwart", "The dog is called Biscuit and sleeps in the sail loft"],
    Decisions: ["George chose the green sign over the blue one", "George decided to close the shop on Mondays"],
    "Who he is": ["George learned to sail before he could ride a bicycle"],
  },
  projects: [
    { name: "Teacup Stack", what: "a phone game about balancing teacups", now: "the wobble feels wrong on level three", facts: ["it launches on the fourth of May"] },
    { name: "Lanternfish", what: "a deep-sea light installation", now: "waiting for the dimmer boards", facts: ["Halvard sells the dimmer boards"] },
    { name: "Moss Radio", what: "a late-night radio show about gardens", now: "episode nine is recorded", facts: ["it goes out at eleven on Sundays"] },
  ],
  turns: [
    ["the rowing club dinner is at the Salted Anchor", "Noted, the Salted Anchor."],
    ["kayak rental at the harbour is fifteen an hour", "Fifteen an hour, then."],
    ["my passport runs out in August", "August. Plenty of time."],
    ["the varnish I like is the matt one from Pellow's", "Pellow's matt, got it."],
    ["katinka's flight lands at noon on friday", "Friday noon."],
    ["the gate code for the slipway is on the green tag", "On the green tag."],
    ["what do you think about what I said about the light?", "I like it."],
    ["what is the best way to do this?", "Start with the biggest piece."],
    ["tell me what you know about the tide", "It turns at six."],
    ["what was the name of that song?", "I don't know which one you mean."],
  ].map(([user, assistant], index) => ({ sessionId: `view:window:replay-1${String(index).padStart(3, "0")}`, user: user!, assistant: assistant! })),
};

/** The question, and the words only the right fact holds. */
export const RECALL_QUESTIONS: Array<[string, string]> = [
  ["what's my wife's name?", "Orsolya restores church organs"],
  ["what does my wife do?", "Orsolya restores church organs"],
  ["who built the shelves?", "Tobias Wren"],
  ["who is my accountant?", "Ilse Marrow"],
  ["which day does the accountant work?", "Thursdays"],
  ["where does Katinka live?", "Ghent"],
  ["who teaches me the cello?", "Bram Oakes"],
  ["what card does the printer take?", "A5 card"],
  ["where is the spare key?", "behind the tide clock"],
  ["what's the number plate of the van?", "KX 41 LMP"],
  ["how long does the kiln need to cool?", "nine hours"],
  ["what's the wifi called?", "Slackwater"],
  ["what did I name the dinghy?", "Third Thwart"],
  ["what's the dog called?", "Biscuit"],
  ["which sign did I choose?", "green sign"],
  ["what day is the shop closed?", "Mondays"],
  ["am I left or right-handed?", "left-handed"],
  ["where did I grow up?", "lightship"],
  ["what size shoes do I wear?", "43"],
  ["what nuts am I allergic to?", "hazelnuts"],
  ["how do I take my coffee?", "oat milk"],
  ["when does Teacup Stack launch?", "fourth of May"],
  ["who sells the dimmer boards?", "Halvard"],
  ["what time does Moss Radio go out?", "eleven on Sundays"],
  ["where is the rowing club dinner?", "Salted Anchor"],
  ["how much is it to rent a kayak?", "fifteen an hour"],
  ["when does my passport expire?", "August"],
  ["which varnish do I like?", "Pellow's"],
  ["when does Katinka's flight land?", "noon on friday"],
  ["where is the gate code?", "green tag"],
];

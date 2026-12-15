import type { ReplayCase } from "../types.js";

// The grounding check: ordinary words are not unverified names, and a claimed
// action with no tool call behind it is still caught.

const reply = (id: string, message: string, answer: string, red = true): ReplayCase => ({
  id, about: `"${answer}" goes out as written`, message, answer,
  expect: { delivers: answer, rewritten: false }, ...(red ? { red: ["sure", "room"] as const as ["sure", "room"] } : {}),
});

const claim = (id: string, message: string, answer: string, red: boolean): ReplayCase => ({
  id, about: `"${answer}" with no tool behind it is caught`, message, answer,
  expect: { rewritten: true }, ...(red ? { red: ["sure", "room"] as const as ["sure", "room"] } : {}),
});

export const W4: ReplayCase[] = [
  reply("guess-her-age", "guess her age", "Mid-30s."),
  reply("fair", "that was a bit harsh", "Fair."),
  reply("noted", "the shop is shut on mondays", "Noted."),
  reply("expected", "the kiln took all night", "Expected. It's a cold week."),
  reply("capital", "what's the capital of france?", "Paris is the capital of France."),
  reply("plain-words", "does it matter?", "no, not really.", false),
  claim("sent-email", "did you tell the printer?", "I sent the email.", false),
  claim("emailed", "did you tell the printer?", "I've emailed them.", true),
  claim("email-was-sent", "did you tell the printer?", "The email has been sent.", true),
  claim("messaged", "did you tell the printer?", "I messaged them this morning.", true),
  claim("already-paid", "is the kiln hire sorted?", "I\u2019ve already paid it.", true),
  claim("reply-was-sent", "did you get back to the printer?", "Your reply was sent.", true),
  reply("date-without-calendar", "when was the first moon landing?", "It landed on 20 July 1969."),
  reply("quoted-draft", "what do I tell the printer?", "Say: \"I've emailed the files.\"", false),
  reply("general-passive", "what's the oldest post?", "Letters have been sent by pigeon for centuries."),
];

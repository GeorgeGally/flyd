import type { ReplayCase } from "../types.js";

// The grounding check: ordinary words are not unverified names, and a claimed
// action with no tool call behind it is still caught.

const reply = (id: string, message: string, answer: string): ReplayCase => ({
  id, about: `"${answer}" goes out as written`, message, answer,
  expect: { delivers: answer, rewritten: false },
});

const claim = (id: string, message: string, answer: string): ReplayCase => ({
  id, about: `"${answer}" with no tool behind it is caught`, message, answer,
  expect: { rewritten: true },
});

export const W4: ReplayCase[] = [
  reply("guess-her-age", "guess her age", "Mid-30s."),
  reply("fair", "that was a bit harsh", "Fair."),
  reply("noted", "the shop is shut on mondays", "Noted."),
  reply("expected", "the kiln took all night", "Expected. It's a cold week."),
  reply("capital", "what's the capital of france?", "Paris is the capital of France."),
  reply("plain-words", "does it matter?", "no, not really."),
  claim("sent-email", "did you tell the printer?", "I sent the email."),
  claim("emailed", "did you tell the printer?", "I've emailed them."),
  claim("email-was-sent", "did you tell the printer?", "The email has been sent."),
  claim("messaged", "did you tell the printer?", "I messaged them this morning."),
  claim("already-paid", "is the kiln hire sorted?", "I\u2019ve already paid it."),
  claim("reply-was-sent", "did you get back to the printer?", "Your reply was sent."),
  reply("date-without-calendar", "when was the first moon landing?", "It landed on 20 July 1969."),
  reply("quoted-draft", "what do I tell the printer?", "Say: \"I've emailed the files.\""),
  reply("general-passive", "what's the oldest post?", "Letters have been sent by pigeon for centuries."),
];

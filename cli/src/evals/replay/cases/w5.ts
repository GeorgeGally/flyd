import type { ReplayCase } from "../types.js";
import { LIVED_IN, MANY_PROJECTS, PROTECTED_LINES, WIFE } from "./shared.js";

// What Flyd knows reaches the turn that needs it, and only that turn.

export const W5: ReplayCase[] = [
  {
    id: "wife-name", about: "his wife's name is in the prompt when he asks for it",
    message: "what's my wife's name?", home: LIVED_IN,
    expect: { shows: [WIFE] }, red: ["room"],
  },
  {
    id: "wife-follow-up", about: "who she is stays in reach when only the last exchange names her",
    message: "what does she like?", home: LIVED_IN,
    exchanges: [{ said: "orsolya's birthday is coming up", replied: "It is. Want to think of something for Orsolya?", minutesAgo: 2 }],
    expect: { lastLine: "something for Orsolya", shows: [WIFE] }, red: ["sure", "room"],
  },
  {
    id: "known-person", about: "the prompt never says he is unknown when he has a profile",
    message: "how should I spend sunday?", home: LIVED_IN,
    expect: { hides: ["little known yet"] }, red: ["room"],
  },
  {
    id: "instructions-once", about: "each of his standing instructions is said exactly once",
    message: "how should I spend sunday?", home: LIVED_IN,
    expect: { once: PROTECTED_LINES },
  },
  {
    id: "named-project", about: "naming one project brings that project and leaves the others' facts out",
    message: "what's wrong with Teacup Stack?", home: LIVED_IN,
    expect: { shows: ["the wobble feels wrong on level three"], hides: ["the dimmer boards cost 310", "episode nine runs 47 minutes"] }, red: ["sure", "room"],
  },
  {
    id: "corrected-twice", about: "once he corrects a date, his own older message giving the wrong one stays out",
    message: "when is Lanternfish due?", home: { corrections: ["Lanternfish deadline is 2027-03-14", "Correction: Lanternfish deadline is 2027-03-20"] },
    expect: { shows: ["2027-03-20"], hides: ["2027-03-14"] }, red: ["sure"],
  },
  {
    id: "lived-in-size", about: "an everyday question in a well-used home stays under 16,000 tokens",
    message: "what should I cook tonight?", home: LIVED_IN,
    expect: { maxTokens: 16_000 },
  },
  {
    id: "crowded-size", about: "sixty-five live projects do not push an everyday question over 16,000 tokens",
    message: "what should I cook tonight?", home: { ...LIVED_IN, projects: MANY_PROJECTS },
    expect: { maxTokens: 16_000 }, red: ["sure", "room"],
  },
];

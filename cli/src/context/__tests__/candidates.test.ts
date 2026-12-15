import { describe, expect, it } from "vitest";
import { queryTerms, rankCandidates, type ContextCandidate } from "../candidates.js";

const candidate = (id: string, text: string, rest: Partial<ContextCandidate> = {}): ContextCandidate =>
  ({ id, kind: "memory", label: "curated facts", text, ...rest });
const ids = (query: string, candidates: ContextCandidate[], limit?: number) =>
  rankCandidates(query, candidates, limit === undefined ? {} : { limit }).map((item) => item.id);

describe("queryTerms", () => {
  it("keeps the words that carry the question, once each, in one form", () => {
    expect(queryTerms("What's my wife's name, and what is the name of the wife?")).toHaveLength(2);
    expect(queryTerms("what did you say about it?")).toEqual([]);
    expect(queryTerms("living")).toEqual(queryTerms("lives"));
    expect(queryTerms("Café")).toEqual(queryTerms("cafe"));
  });
});

describe("rankCandidates", () => {
  it("matches whole words, never parts of them", () => {
    expect(ids("art", [candidate("a", "He started the party"), candidate("b", "Sells art in Ostrava")])).toEqual(["b"]);
  });

  it("prefers the rarer word and the candidate that covers more of the question", () => {
    expect(ids("boat engine", [
      candidate("boat", "The boat is blue"), candidate("both", "The boat engine is a Vetch"),
      candidate("other", "The boat is at the pier"),
    ])[0]).toBe("both");
  });

  it("counts surrounding turns for less than the candidate's own words", () => {
    expect(ids("boat name", [
      candidate("near", "Marigold", { context: "what is the boat name?" }),
      candidate("own", "The boat name is Marigold"),
    ])).toEqual(["own", "near"]);
  });

  it("knows the everyday other words for home, family and money", () => {
    const about = [
      candidate("home", "George is based in Tromsholm and works late"), candidate("live", "The live activity fix shipped and is live on the board"),
      candidate("partners", "Glasswing lists two partners on the deck"), candidate("owed", "Glasswing has an unpaid invoice"),
      ...Array.from({ length: 6 }, (_, index) => candidate(`live${index}`, `Page ${index} went live after the check`)),
    ];
    expect(ids("where do I live?", about)[0]).toBe("home");
    // A business partner is not a wife: only words that mean the same thing stand in for each other.
    expect(ids("my wife", about)).toEqual([]);
    expect(ids("what does Glasswing owe me?", about)[0]).toBe("owed");
  });

  it("puts finished projects below live ones that match as well", () => {
    expect(ids("lamp", [candidate("done", "Lamp one", { settled: true }), candidate("open", "Lamp two")])).toEqual(["open", "done"]);
  });

  it("is stable, bounded and empty when nothing matches", () => {
    const many = Array.from({ length: 30 }, (_, index) => candidate(`c${index}`, `lamp number ${index}`));
    expect(ids("lamp", many, 5)).toEqual(["c0", "c1", "c2", "c3", "c4"]);
    expect(ids("violin", many)).toEqual([]);
  });

  it("keeps one copy of the same fact", () => {
    expect(ids("dentist", [candidate("a", "Dentist is Dr Halloran."), candidate("b", "dentist is Dr. Halloran")])).toEqual(["a"]);
  });
});

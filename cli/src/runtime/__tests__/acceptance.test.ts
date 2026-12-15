import { describe, expect, it } from "vitest";
import {
  citesEvidence, doneWhenStatus, evaluateDoneWhen, normalizeCriteria, parseVerdicts, shortfall, splitClauses, unresolvedItems,
} from "../acceptance.js";

describe("acceptance", () => {
  it("cleans done_when from a list or a single string", () => {
    expect(normalizeCriteria([" a  b ", "", null])).toEqual(["a b"]);
    expect(normalizeCriteria("one")).toEqual(["one"]);
    expect(normalizeCriteria(undefined)).toEqual([]);
  });

  it("reads verdicts in any order, first answer wins, silence is unmet", () => {
    const checks = parseVerdicts(["a", "b", "c"], "UNMET 2: missing\n- MET 1) seen\nMET 2: changed my mind");
    expect(checks).toEqual([
      { criterion: "a", met: true, note: "seen" },
      { criterion: "b", met: false, note: "missing" },
      { criterion: "c", met: false, note: "the check couldn't confirm it", unchecked: true },
    ]);
    expect(shortfall(checks)).toBe("b (missing); c (the check couldn't confirm it)");
  });

  it("treats a reply with no verdicts as a broken check", () => {
    expect(() => parseVerdicts(["a"], "Looks great to me!")).toThrow(/no verdicts/);
  });

  it("splits a blocker alternative from the success clause", () => {
    expect(splitClauses("the deck is in Canva, or if blocked, report one specific blocker with evidence")).toEqual({
      success: "the deck is in Canva", blocker: "report one specific blocker with evidence",
    });
    expect(splitClauses("the site is live (or, if it's blocked: the error)")).toEqual({ success: "the site is live", blocker: "the error" });
    expect(splitClauses("two sets exist")).toEqual({ success: "two sets exist" });
  });

  it("knows a concrete reference from an assertion", () => {
    for (const cited of ["design DAGk3x9QbZ1", "see https://canva.com/d/1", "in ~/DIR/mixes", "wrote compare.md", "`ls` shows it", "exit code 0", "in mixes/ now", "job 9423ba28", "id 123e4567-e89b-12d3-a456-426614174000"]) {
      expect(citesEvidence(cited)).toBe(true);
    }
    for (const claim of ["it's all done", "imported and looks great", "and/or later", "the check passed", "Imported the 12-slide deck into Canva.", "24-pages", "top-10-picks", "the v2-final cut", "a 15-minute talk"]) expect(citesEvidence(claim)).toBe(false);
  });

  it("keeps a met verdict only when evidence backs it, and judges the blocker clause apart", () => {
    const criteria = ["the deck is in Canva, or if blocked, name the blocker", "the notes are saved"];
    const verdicts = parseVerdicts(["the deck is in Canva", "the notes are saved"], "MET 1: looks right\nMET 2: notes.md has them");
    const asserted = evaluateDoneWhen({ criteria, report: "All imported, everything worked.", verdicts });
    expect(doneWhenStatus(asserted)).toBe("short");
    expect(unresolvedItems(asserted)).toEqual(["the deck is in Canva: nothing concrete shows it (no file, command output, link or id)"]);
    const blocked = evaluateDoneWhen({ criteria, report: "The import failed: `canva import` returned HTTP 401.", verdicts: parseVerdicts(["a", "b"], "UNMET 1: none\nMET 2: notes.md") });
    expect(doneWhenStatus(blocked)).toBe("blocked");
    const unrelated = evaluateDoneWhen({ criteria, report: "Fixed the error in src/deck.ts. A blocker in notes.md failed.", verdicts: parseVerdicts(["a", "b"], "UNMET 1: none\nMET 2: notes.md") });
    expect(doneWhenStatus(unrelated)).toBe("short");
    const cited = evaluateDoneWhen({ criteria, report: "The deck is in Canva as design DAGk3x9QbZ1.", verdicts });
    expect(doneWhenStatus(cited)).toBe("done");
    const leftover = evaluateDoneWhen({ criteria, report: "The deck is in Canva as design DAGk3x9QbZ1.", verdicts, leftovers: [{ pid: 9, command: "python3 -m http.server" }] });
    expect(doneWhenStatus(leftover)).toBe("short");
    expect(unresolvedItems(leftover)).toEqual(["nothing it started is left running: still running: pid 9 `python3 -m http.server`"]);
  });

  it("requires a verified location or search evidence for a missing CapFive artefact", () => {
    const criteria = ['Find the saved "CapFive: board reveal saved in a lab file" artefact'];
    const check = (evidence: string) => evaluateDoneWhen({
      criteria,
      report: "",
      verdicts: parseVerdicts(criteria, `MET 1: ${evidence}`),
    });
    expect(doneWhenStatus(check("nothing found"))).toBe("short");
    expect(doneWhenStatus(check("checked `ls`"))).toBe("short");
    expect(doneWhenStatus(check("Not found in /tmp"))).toBe("short");
    expect(doneWhenStatus(check("Could not find it at /tmp/x"))).toBe("short");
    expect(doneWhenStatus(check("No results in ~/Documents/capfive"))).toBe("short");
    expect(doneWhenStatus(check("found nothing in ~/Documents/capfive"))).toBe("short");
    expect(doneWhenStatus(check("no such file at /tmp/lab.html"))).toBe("short");
    expect(doneWhenStatus(check("lab file is missing from ~/Documents"))).toBe("short");
    expect(doneWhenStatus(check("Not found in /tmp; found no copies"))).toBe("short");
    expect(doneWhenStatus(check("wasn't found in ~/Documents/capfive"))).toBe("short");
    expect(doneWhenStatus(check("could not be found in /tmp"))).toBe("short");
    expect(doneWhenStatus(check("never found in ~/Documents"))).toBe("short");
    expect(doneWhenStatus(check("no such file found at /tmp/lab.html"))).toBe("short");
    expect(doneWhenStatus(check("Found 0 results in ~/Documents/capfive"))).toBe("short");
    expect(doneWhenStatus(check("Found: none at /tmp"))).toBe("short");
    expect(doneWhenStatus(check("checked http://127.0.0.1:4387/session/32c80f7d792cf265"))).toBe("short");
    expect(doneWhenStatus(check("ran `ls ~/labs/capfive-v1.0`"))).toBe("short");
    expect(doneWhenStatus(check("looked in ~/Documents; not sure which copy is current"))).toBe("short");
    expect(doneWhenStatus(check("Found it at /Users/george/Documents/firstmate/data/capfive/lab.html"))).toBe("done");
    expect(doneWhenStatus(check("Not found after searching `~/Documents/firstmate/data` and `~/Documents/capfive`"))).toBe("done");
    expect(doneWhenStatus(check("Found it at ~/Documents/capfive/lab.html; not found elsewhere"))).toBe("done");
    expect(doneWhenStatus(check("Found it at http://127.0.0.1:4387/session/32c80f7d792cf265"))).toBe("done");
    expect(doneWhenStatus(check("Found it at ~/labs/capfive-v1.0/lab.html"))).toBe("done");
    expect(doneWhenStatus(check("Found it at ~/Documents/capfive/lab.html (no other copies)"))).toBe("done");
    expect(doneWhenStatus(check("Found the board reveal at /x/lab.html with no changes needed"))).toBe("done");
    expect(doneWhenStatus(check("Found it, saved at ~/Documents/capfive/lab.html"))).toBe("done");
    expect(doneWhenStatus(check("No results after searching ~/Documents/capfive and ~/labs"))).toBe("done");
    expect(doneWhenStatus(check("Located the board reveal: design DAGk3x9QbZ1"))).toBe("done");
  });

  it("accepts source locators in a multi-point provenance report, and still needs real gaps", () => {
    const provenance = ["claims that could change have source locators", "relevant prior decisions/facts are identified", "important provenance or source pointers are included"];
    expect(doneWhenStatus(evaluateDoneWhen({ criteria: provenance, report: "Checked at https://example.com/pricing and in path/file.ts:12." }))).toBe("done");
    expect(doneWhenStatus(evaluateDoneWhen({ criteria: provenance, report: "Everything was checked and looks good." }))).toBe("short");
    const gaps = ["claims that could change have source locators", "gaps and uncertainty are explicit"];
    expect(doneWhenStatus(evaluateDoneWhen({ criteria: gaps, report: "See https://example.com/report." }))).toBe("short");
    expect(doneWhenStatus(evaluateDoneWhen({ criteria: gaps, report: "See https://example.com/report; gaps: enterprise pricing is unknown." }))).toBe("done");
  });

  it("leaves points that aren't about locating an artefact to the ordinary evidence rule", () => {
    const check = (criterion: string, evidence: string) => doneWhenStatus(evaluateDoneWhen({
      criteria: [criterion],
      report: "",
      verdicts: parseVerdicts([criterion], `MET 1: ${evidence}`),
    }));
    expect(check("the design is saved in Canva", "design DAGk3x9QbZ1")).toBe("done");
    expect(check("the PDF is saved", "wrote deck.pdf")).toBe("done");
    expect(check("Find and fix the flaky test", "`npm test` exit 0")).toBe("done");
  });
});

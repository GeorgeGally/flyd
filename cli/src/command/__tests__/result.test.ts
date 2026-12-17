import { describe, expect, it } from "vitest";
import { defaultProseJudge, modelProseJudge, parseDomainResult, proseOutcomeByWords } from "../result.js";

describe("key/value replies", () => {
  it("reads 'status:' with 'brief:' as a structured handoff, so a clear answer closes the run", () => {
    const { status, result } = parseDomainResult("status: completed\nbrief: Done and live: the sidebar opens on Artefacts, with a tab to switch it to Changes.");
    expect(status).toBe("completed");
    expect(result.format).toBe("structured");
    expect(result.brief).toBe("Done and live: the sidebar opens on Artefacts, with a tab to switch it to Changes.");
    expect(result.detailedReport).toContain("sidebar opens on Artefacts");
  });

  it("reads the status in any spelling Flyd knows, and leaves any other status prose for the judge", () => {
    expect(parseDomainResult("Status: Completed\nSummary: The sidebar opens on Artefacts.").status).toBe("completed");
    expect(parseDomainResult("status: needs decision\nbrief: Keep the old sidebar or drop it?").status).toBe("needs_decision");
    expect(parseDomainResult("Status: done\nBrief: Shipped.").status).toBe("completed");
    expect(parseDomainResult(JSON.stringify({ status: "still_working", brief: "Still making progress." })).status).toBe("working");
    for (const reply of ["Status: Blocked\nSummary: need your call on whether to keep the old sidebar", "Summary: the sidebar is half done"]) {
      const parsed = parseDomainResult(reply);
      expect(parsed.status).toBeUndefined();
      expect(parsed.result.format).toBe("raw");
    }
  });

  it("keeps the value exactly as written, stripping emphasis only from the key", () => {
    expect(parseDomainResult("status: completed\nreport: Fixed the import in __init__.py").result.detailedReport).toBe("Fixed the import in __init__.py");
    const dressed = parseDomainResult("- **Status:** completed\n- **Brief:** Patched __main__.py");
    expect(dressed.status).toBe("completed");
    expect(dressed.result.brief).toBe("Patched __main__.py");
  });

  it("keeps the value as written when the key closes its own emphasis before the colon", () => {
    expect(parseDomainResult("status: completed\nbrief: Fixed the import.\n**Evidence**: __init__.py").result.evidence).toEqual(["__init__.py"]);
    expect(parseDomainResult("status: completed\n*Brief*: _private helper removed").result.brief).toBe("_private helper removed");
    expect(parseDomainResult("status: completed\n**Brief:** Shipped the fix.").result.brief).toBe("Shipped the fix.");
  });

  it("reads an emphasised status, and single-emphasis keys, as the same structured reply", () => {
    for (const reply of ["**Status:** **Completed**\n**Brief:** Shipped the fix.", "Status: **completed**\nBrief: Shipped the fix.", "*Status:* completed\n*Brief:* Shipped the fix."]) {
      const parsed = parseDomainResult(reply);
      expect(parsed.status).toBe("completed");
      expect(parsed.result).toMatchObject({ format: "structured", brief: "Shipped the fix." });
    }
  });

  it("takes a reply with no evidence pointer as it is", () => {
    const { status, result } = parseDomainResult("status: completed\nbrief: Done and live.");
    expect(status).toBe("completed");
    expect(result.format).toBe("structured");
    expect(result.brief).toBe("Done and live.");
  });

  it("reads plain prose leniently: the whole reply, verbatim, is the report", () => {
    const prose = "Done — swapped the headline everywhere.\n\nPreview is on 8097.";
    const { status, result } = parseDomainResult(prose);
    expect(status).toBeUndefined();
    expect(result).toMatchObject({ format: "raw", brief: "Done — swapped the headline everywhere.", detailedReport: prose, raw: [prose] });
  });
});


describe("JSON inside prose", () => {
  it("leaves a prose reply quoting an API error body raw, so the judge decides how it ended", () => {
    for (const body of [
      'Couldn\'t deploy, the API returned {"detail":"Not Found"}. Which region should I use?',
      'The service answered {"data":{"summary":"rate limited"}} and I stopped there.',
      'Got {"output":{"report":"quota exceeded"}} back from the build.',
    ]) {
      const parsed = parseDomainResult(body);
      expect(parsed.result.format).toBe("raw");
      expect(parsed.status).toBeUndefined();
    }
  });

  it("leaves a quoted object with its own status raw, so a pasted CI body is not read as the handoff", () => {
    for (const body of [
      'CI is red: {"status":"completed","conclusion":"failure","output":{"summary":"3 tests failed"}}. Should I fix them?',
      'Handoff: {"Status": "failed", "result": {"summary": "The deploy failed."}}',
      'CI is red:\n```json\n{"status":"completed","conclusion":"failure","output":{"summary":"3 tests failed"}}\n```\nShould I fix them?',
      'Deploy stopped:\n```json\n{"detail":"Not Found"}\n```\nWhich region should I use?',
    ]) {
      const parsed = parseDomainResult(body);
      expect(parsed.result.format).toBe("raw");
      expect(parsed.status).toBeUndefined();
    }
  });

  it("reads a whole-body object through its wrapper, and a quoted object through the contract's own keys", () => {
    expect(parseDomainResult(JSON.stringify({ data: { summary: "Fixed the call site." } })).result).toMatchObject({ format: "structured", brief: "Fixed the call site." });
    expect(parseDomainResult('Handoff: {"status": "failed", "brief": "The deploy failed."}')).toMatchObject({ status: "failed", result: { format: "structured", brief: "The deploy failed." } });
  });
});

describe("prose replies", () => {
  it("never classifies a reply by its words: the plain-words fallback only says it could not tell", () => {
    for (const reply of [
      "Done and live: the heading now reads 'What we look for in brands'.",
      "Captain, fixed the typo and confirmed the build passes.",
      "status=failed: the deploy target refused the key.",
      "The fix is ready. Do you want it merged now?",
      "All tests passed; zero failed.",
      "Investigated the race; the fix still needs a rebase before it can land.",
    ]) expect(proseOutcomeByWords(reply)).toBe("unclear");
  });

  it("asks the model what the reply says happened, and gives up on anything but a known status", async () => {
    const prompts: string[] = [];
    const judge = modelProseJudge(async (prompt) => { prompts.push(prompt); return "{\"status\": \"needs_decision\"}"; });
    expect(await judge("Ready; shall I merge?", "Fix the footer")).toBe("needs_decision");
    expect(prompts[0]).toContain("Fix the footer");
    expect(prompts[0]).toContain("Ready; shall I merge?");
    expect(await modelProseJudge(async () => "{\"status\": \"maybe\"}")("x", "y")).toBeNull();
    expect(await modelProseJudge(async () => { throw new Error("down"); })("x", "y")).toBeNull();
  });

  it("defaults to no reader under vitest and to Flyd's model off it", async () => {
    expect(await defaultProseJudge()).toBeUndefined();
    const savedVitest = process.env.VITEST;
    const savedFixture = process.env.FLYD_MODEL_FIXTURE;
    delete process.env.VITEST;
    process.env.FLYD_MODEL_FIXTURE = JSON.stringify({ fallback: "{\"status\": \"completed\"}" });
    try {
      const judge = await defaultProseJudge();
      expect(await judge!("Rebased and merged; green.", "land the fix")).toBe("completed");
    } finally {
      if (savedVitest === undefined) delete process.env.VITEST; else process.env.VITEST = savedVitest;
      if (savedFixture === undefined) delete process.env.FLYD_MODEL_FIXTURE; else process.env.FLYD_MODEL_FIXTURE = savedFixture;
    }
  });
});

describe("fields written as objects", () => {
  const reply = (fields: Record<string, unknown>) => parseDomainResult(JSON.stringify({ status: "completed", brief: "Fixed.", ...fields })).result;

  it("reads them in words, never as [object Object]", () => {
    const result = reply({
      evidence: [{ type: "test run", result: "41 passed", files: ["a.test.ts", "b.test.ts"] }, "checked by hand", null],
      risks: { area: "cache", note: "cold starts are slower" },
      unresolved_questions: [{ question: "Keep the old tab?" }],
      recommendation: { action: { do: "merge it" }, reasoning: { why: "all green" } },
      specialist_outputs: [{ specialist: { name: "Reviewer" }, outcome: { verdict: "approved" }, evidence: [{ line: 12 }] }],
    });
    expect(JSON.stringify({ ...result, raw: [], detailedReport: "" })).not.toContain("[object Object]");
    expect(result.evidence).toEqual(["type: test run; result: 41 passed; files: a.test.ts, b.test.ts", "checked by hand"]);
    expect(result.risks).toEqual(["area: cache; note: cold starts are slower"]);
    expect(result.unresolvedQuestions).toEqual(["question: Keep the old tab?"]);
    expect(result.recommendation).toEqual({ action: "do: merge it", reasoning: "why: all green" });
    expect(result.specialistOutputs).toEqual([{ specialist: "name: Reviewer", outcome: "verdict: approved", evidence: ["line: 12"] }]);
  });

  it("keeps an artifact's bare path or link, which the window opens", () => {
    expect(reply({ artifacts: [{ path: "/labs/one/index.html", description: "the page" }, { title: "PR", url: "https://example.com/pull/7" }, "/labs/two.png"] }).artifacts)
      .toEqual(["/labs/one/index.html", "https://example.com/pull/7", "/labs/two.png"]);
  });
});

describe("JSON that arrives cut off or damaged", () => {
  const whole = JSON.stringify({ status: "completed", brief: "Pick Quillpress, Inkwell and Foliate.", detailed_report: "Quillpress reads Markdown itself. Inkwell needs a template. Foliate is the slow" });

  it("uses its summary and the sentences that survived, never its raw text", () => {
    for (const reply of [whole.slice(0, -2), `\`\`\`json\n${whole.slice(0, -2)}`]) {
      const { status, result } = parseDomainResult(reply);
      expect(status).toBe("completed");
      expect(result.brief).toBe("Pick Quillpress, Inkwell and Foliate.");
      expect(result.detailedReport).toBe("Quillpress reads Markdown itself. Inkwell needs a template.");
      expect(result).toMatchObject({ raw: [reply], informationLossRisk: "high" });
    }
  });

  it("says there is no readable result when nothing survived", () => {
    for (const reply of ['{ "status": "completed",', "{", '{"error":"overloaded"}']) {
      const { result } = parseDomainResult(reply);
      expect(`${result.brief}${result.detailedReport}`).not.toContain("{");
      expect(result.brief).toContain("came back damaged");
    }
  });
});

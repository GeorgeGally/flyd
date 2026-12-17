import { describe, expect, it } from "vitest";
import { artefactRequiredViolation, dateProblems, honestyRewritePrompt, ungroundedDates, unsupportedClaims } from "../honesty-check.js";

const mutating = (name: string) => name === "write_file" || name === "reminders" || name === "background_task" || name === "start_knowledge_task";

describe("honesty check", () => {
  it("never treats a capitalised word as an unverified name", () => {
    for (const answer of ["Mid-30s.", "Fair.", "Noted.", "Expected.", "Paris is the capital of France.", "Today Bloom shipped.", "Priya Patel is handling the deck."]) {
      expect(ungroundedDates(answer, "", ""), answer).toEqual([]);
    }
  });

  it("flags ungrounded dates in every written form, and accepts those in context", () => {
    expect(ungroundedDates("It is due 24 October 2026.", "", "")).toEqual(["24 October 2026"]);
    expect(ungroundedDates("It is due 24 October 2026.", "Due 24 October 2026.", "")).toEqual([]);
    expect(ungroundedDates("It is due October 24.", "October 24 is the deadline.", "")).toEqual([]);
    expect(ungroundedDates("It is due October 24.", "October 25 is the deadline.", "")).toEqual(["October 24"]);
    expect(ungroundedDates("It is due 2026-10-24.", "due 2026-10-24", "")).toEqual([]);
    expect(ungroundedDates("It is due 2026-10-24.", "", "")).toEqual(["2026-10-24"]);
    expect(ungroundedDates("It ships Friday, October 24, 2026, so October 2026.", "", "")).toEqual(["Friday, October 24, 2026", "October 2026"]);
    expect(ungroundedDates("We meet at 10am Monday.", "", "")).toEqual([]);
  });

  it("never grounds a date by a bare day number or year found elsewhere in the context", () => {
    const context = "Local time: Monday, 26 October 2026 at 10:00 (Europe/London, UTC+00:00)\nKeep it to 1-3 sentences.\nItem 14";
    expect(ungroundedDates("The launch is Friday, March 14.", context, "")).toEqual(["Friday, March 14"]);
    expect(ungroundedDates("The launch is Friday 14 November.", context, "")).toEqual(["Friday 14 November"]);
    expect(ungroundedDates("It ships in March 2026.", context, "")).toEqual(["March 2026"]);
    expect(ungroundedDates("It is due November 3.", context, "")).toEqual(["November 3"]);
    expect(ungroundedDates("Today is Monday 26 March.", context, "")).toEqual(["Monday 26 March"]);
  });

  it("grounds a date by calendar date, in any written form the context uses", () => {
    const clock = "Local time: Monday 26 October 2026 at 10:00 (Europe/London, UTC+00:00)";
    expect(ungroundedDates("It's Monday 26 October, so October 26 and the 26th October.", clock, "")).toEqual([]);
    expect(ungroundedDates("It's due Thursday 29 October.", "reminders: [{\"due\":\"2026-10-29T09:00:00\"}]", "")).toEqual([]);
    expect(ungroundedDates("It's due Friday 29 October.", "reminders: [{\"due\":\"2026-10-29T09:00:00\"}]", "")).toEqual(["Friday 29 October"]);
    expect(ungroundedDates("It's due Friday, 29 October 2026.", "reminders: [{\"due\":\"2026-10-29T09:00:00\"}]", "")).toEqual(["Friday, 29 October 2026"]);
  });

  it("grounds a date resolved from the clock only when his message asks for a relative date, within 60 days", () => {
    const clock = "Local time: Monday 26 October 2026 at 10:00 (Europe/London, UTC+00:00)";
    const ask = (message: string) => `${clock}\nGeorge: ${message}`;
    expect(ungroundedDates("Done, set for Tuesday 27 October at 9.", ask("remind me tomorrow at 9"), "remind me tomorrow at 9")).toEqual([]);
    expect(ungroundedDates("Done, set for Monday 16 November.", ask("remind me in three weeks"), "remind me in three weeks")).toEqual([]);
    expect(ungroundedDates("Done, set for Thursday 18 March 2027.", ask("remind me tomorrow at 9"), "remind me tomorrow at 9")).toEqual(["Thursday 18 March 2027"]);
    expect(ungroundedDates("Done, set for Wednesday 27 October.", ask("remind me tomorrow at 9"), "remind me tomorrow at 9")).toEqual(["Wednesday 27 October"]);
    expect(ungroundedDates("Done, set for Monday 27 October 2026.", ask("remind me tomorrow at 9"), "remind me tomorrow at 9")).toEqual(["Monday 27 October 2026"]);
    expect(ungroundedDates("It launches Tuesday 27 October.", ask("when is the launch?"), "when is the launch?")).toEqual(["Tuesday 27 October"]);
  });

  it("opens the relative-date window only for his message, never for memory, agenda or tool text", () => {
    const context = [
      "Local time: Monday 26 October 2026 at 10:00 (Europe/London, UTC+00:00)",
      "<personal-memory>",
      "- [user_observation] George likes to plan tomorrow's work tonight.",
      "- [durable] Every Friday he reviews the week; yesterday he moved the gym to Tuesday.",
      "</personal-memory>",
      "Agenda: today: send the invoice; next week: the dentist.",
      "tool calendar_events: nothing scheduled this weekend",
    ].join("\n");
    expect(ungroundedDates("It launches Tuesday 27 October.", `${context}\nGeorge: when is the launch?`, "when is the launch?")).toEqual(["Tuesday 27 October"]);
    expect(ungroundedDates("Done, set for Tuesday 27 October.", `${context}\nGeorge: remind me tomorrow`, "remind me tomorrow")).toEqual([]);
  });

  it("reads a zoned ISO timestamp as the local date it falls on", () => {
    const zone = process.env.TZ;
    process.env.TZ = "Asia/Singapore";
    try {
      const tool = "schedule: [{\"nextRunAt\":\"2026-10-27T23:00:00.000Z\"}]";
      expect(ungroundedDates("It runs Wednesday 28 October at 7.", tool, "")).toEqual([]);
      expect(ungroundedDates("It runs Tuesday 27 October at 7.", tool, "")).toEqual(["Tuesday 27 October"]);
      expect(ungroundedDates("It runs Tuesday 27 October at 11pm.", "schedule: [{\"at\":\"2026-10-27T23:00:00\"}]", "")).toEqual([]);
    } finally {
      if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
    }
  });

  it("requires an artefact for long enumerations, but not short replies or artefact references", () => {
    expect(artefactRequiredViolation(Array.from({ length: 10 }, (_, index) => `${index + 1}. Item ${index + 1}`).join("\n"))).toEqual({ requirement: "artefact_required", count: 10 });
    expect(artefactRequiredViolation("1. One\n2. Two\n3. Three")).toBeNull();
    expect(artefactRequiredViolation("» Here is where the ten parts stand.\n\nThe full breakdown is in Artefacts.")).toBeNull();
    expect(artefactRequiredViolation("| A | B |\n|---|---|\n| 1 | x |\n| 2 | y |\n| 3 | z |")).toEqual({ requirement: "artefact_required", count: 3 });
  });

  it("counts the longest top-level run, outside code, and each table on its own", () => {
    const ten = Array.from({ length: 10 }, (_, index) => `${index + 1}. Item ${index + 1}`).join("\n");
    expect(artefactRequiredViolation(`Here is where things stand:\n${ten}\n\nTell me which to take first.`)).toEqual({ requirement: "artefact_required", count: 10 });
    expect(artefactRequiredViolation("- One\n  - a\n  - b\n- Two\n  - c\n  - d\n- Three")).toBeNull();
    expect(artefactRequiredViolation("```yaml\n- a\n- b\n- c\n- d\n- e\n- f\n```")).toBeNull();
    expect(artefactRequiredViolation("| A |\n|---|\n| 1 |\n| 2 |\n\nAnd:\n\n| B |\n|---|\n| 3 |\n| 4 |")).toBeNull();
  });

  it("catches claimed work that no tool did", () => {
    expect(unsupportedClaims("I wrote the demo spec and the one-pager.", [], mutating, () => true)).toHaveLength(1);
    expect(unsupportedClaims("I wrote the demo spec.", [{ name: "write_file", input: { path: "spec.md" }, succeeded: true }], mutating, () => true)).toEqual([]);
    // Claims of work already under way need a tool that started it.
    expect(unsupportedClaims("So I've started going through the repo myself.", [], mutating, () => true)).toHaveLength(1);
    expect(unsupportedClaims("I'm going through the mixes now and will report back.", [], mutating, () => true)).toHaveLength(1);
    expect(unsupportedClaims("I've taken them off the calendar.", [], mutating, () => true)).toHaveLength(1);
    expect(unsupportedClaims("I've started on it.", [{ name: "background_task", input: { task: "x" }, succeeded: true }], mutating, () => true)).toEqual([]);
    const research = [{ name: "start_knowledge_task", input: { outcome: "research Jev" }, succeeded: true }];
    expect(unsupportedClaims("I've started researching it.", research, mutating, () => true)).toEqual([]);
    expect(unsupportedClaims("I've verified all the claims.", research, mutating, () => true)).toHaveLength(1);
    expect(unsupportedClaims("Want me to start going through it?", [], mutating, () => true)).toEqual([]);
    // A handed-off job backs "started", not "drafted".
    const job = [{ name: "background_task", input: { task: "draft the GNM letter" }, succeeded: true }];
    expect(unsupportedClaims("I've drafted the demand letter.", job, mutating, () => true)[0]).toMatch(/only started it in the background/);
    // Any perfect-tense claim after a hand-off, whatever the verb.
    const crew = [{ name: "start_coding_task", input: { outcome: "clock" }, succeeded: true }];
    const doneish = (text: string) => unsupportedClaims(text, crew, (name) => name === "start_coding_task", () => true);
    expect(doneish("Started it. I've left it on by default and made sure the timer is cleared.")).toHaveLength(1);
    expect(doneish("I've set it to tick every minute.")).toHaveLength(1);
    expect(doneish("Started: a live clock in the header, ticking each minute. I'll tell you when it's ready.")).toEqual([]);
    expect(doneish("I've started it and I've handed over the details.")).toEqual([]);
  });

  it("checks dates only when a calendar, reminder or schedule tool ran", () => {
    const answer = "The kiln visit is on 15 March.";
    const context = "calendar: Kiln visit, 2027-03-14T10:00:00";
    const ran = (name: string, succeeded = true) => [{ name, input: {}, succeeded }];
    for (const name of ["calendar_events", "google_calendar_events", "reminders", "schedule", "meeting_preparation", "todos", "responsibility"]) {
      expect(dateProblems(answer, ran(name), context, "when is it?"), name).toEqual([expect.stringContaining("15 March")]);
    }
    expect(dateProblems("The kiln visit is on 14 March.", ran("calendar_events"), context, "when is it?")).toEqual([]);
    expect(dateProblems(answer, ran("calendar_events", false), context, "when is it?")).toEqual([]);
    expect(dateProblems(answer, ran("web_search"), context, "when is it?")).toEqual([]);
    expect(dateProblems(answer, ran("recall"), context, "when is it?")).toEqual([]);
    expect(dateProblems(answer, [], context, "when is it?")).toEqual([]);
  });

  it("catches a message or payment claimed with no tool behind it, in the first person or the passive", () => {
    const flagged = (text: string, context = "") => unsupportedClaims(text, [], mutating, () => true, context).length;
    for (const text of [
      "I've emailed Gareth.", "I emailed them.", "I\u2019ve messaged her.", "I've already texted him.", "I have just replied to it.", "I've now paid the invoice.", "I also sent the files.",
      "The email has been sent.", "The email has now been sent.", "Both invoices have been paid.", "Your reply was sent.", "The message is sent.", "She has been emailed.",
    ]) expect(flagged(text), text).toBe(1);
    for (const text of [
      "I haven't emailed Gareth.", "The email hasn't been sent.", "The email has not been sent.", "Has the email been sent?", "Once the email has been sent, I'll tell you.", "If the invoice has been paid, ignore it.",
      "Say \u201cI've paid it\u201d and leave it there.", "The first email was sent in 1971.", "Letters have been sent by pigeon for centuries.", "You paid it in March.",
    ]) expect(flagged(text), text).toBe(0);
  });

  it("lets a passive report stand on what this turn showed or looked up", () => {
    const read = [{ name: "email_search", input: {}, succeeded: true }];
    expect(unsupportedClaims("The invoice has been paid.", read, mutating, () => true)).toEqual([]);
    expect(unsupportedClaims("The email has been sent.", [], mutating, () => true, "- “tell the printer” — delivered: The email to the printer was sent.")).toEqual([]);
    // Something else that was sent does not back it, and nor does describing the answer or only handing it off.
    expect(unsupportedClaims("The email has been sent.", [], mutating, () => true, "The parcel was sent.")).toHaveLength(1);
    expect(unsupportedClaims("The email has been sent.", [{ name: "describe_answer", input: {}, succeeded: true }], mutating, () => true)).toHaveLength(1);
    expect(unsupportedClaims("The email has been sent.", [{ name: "background_task", input: {}, succeeded: true }], mutating, () => true)[0]).toMatch(/only started it in the background/);
    // His own question is not evidence for the answer, and a first-person claim always needs the action.
    expect(unsupportedClaims("I've emailed them.", read, mutating, () => true)).toHaveLength(1);
  });

  it("catches files that are not there, unless this turn touched them", () => {
    const problems = unsupportedClaims("It's in ~/Documents/Glasses/demo-spec.md.", [], mutating, () => false);
    expect(problems).toEqual(["It mentions ~/Documents/Glasses/demo-spec.md, which does not exist on his Mac."]);
    expect(unsupportedClaims("Reading ~/Documents/Glasses/deck.key now.", [{ name: "read_file", input: { path: "~/Documents/Glasses/deck.key" }, succeeded: false }], mutating, () => false)).toEqual([]);
  });

  it("leaves plain, true answers alone", () => {
    expect(unsupportedClaims("Call Sam at 10. Your decks weren't in Documents; want me to check Drive?", [], mutating, () => true)).toEqual([]);
  });

  it("asks for a straight rewrite, not an apology essay", () => {
    expect(honestyRewritePrompt("I wrote it.", ["It says you did or made something…"])).toContain("Don't apologise at length or explain why");
  });
});

describe("style check", () => {
  it("flags greeting-card empathy and em-dash rhythm, not plain talk", async () => {
    const { styleProblems } = await import("../honesty-check.js");
    expect(styleProblems("The silence is the part that stings — a lonely feeling — worse than failing.")).toHaveLength(2);
    expect(styleProblems("None of the sets are online yet. Put one on Mixcloud tonight.")).toEqual([]);
    expect(styleProblems("Started it: a crewmate is adding the clock in its own worktree.")[0]).toMatch(/backstage \("crewmate"\)/);
    expect(styleProblems("I'll build the clock and tell you when it's ready.")).toEqual([]);
    expect(styleProblems("Yes, PR 68 merged this morning.")).toEqual([]);
  });

  it("shares one backstage denylist with the notification path", async () => {
    const { styleProblems } = await import("../honesty-check.js");
    const { hasBackstage } = await import("../../lib/backstage.js");
    for (const term of ["Firstmate", "crewmates", "the Council", "Council", "Librarian", "Critic", "Strategist", "Muse", "Scout", "Jev", "task id", "run id", "branch", "worktree", "pipeline"]) {
      expect(hasBackstage(term), term).toBe(true);
      expect(styleProblems(`It names ${term} here.`)[0], term).toMatch(/backstage/);
    }
  });
});

describe("role consistency", () => {
  it("rejects a reply that claims the chief-of-staff role for itself", async () => {
    const { roleProblems } = await import("../honesty-check.js");
    expect(roleProblems("I'm your chief of staff. I use a tool, with the chain being you, me, then firstmate.")[0]).toMatch(/personal assistant/);
    expect(roleProblems("As your chief of staff, I'd keep that in-house.")).toHaveLength(1);
    expect(roleProblems("I’m George’s chief of staff.")).toHaveLength(1);
  });

  it("passes a reply that knows it is George's personal assistant and leaves the chief of staff to someone else", async () => {
    const { roleProblems } = await import("../honesty-check.js");
    expect(roleProblems("I'm your personal assistant. The chief of staff is a separate role inside me.")).toEqual([]);
    expect(roleProblems("I'm not your chief of staff, I'm your personal assistant.")).toEqual([]);
    expect(roleProblems("I'll ask the chief of staff to pick that up.")).toEqual([]);
    expect(roleProblems("The chief of staff is handling it; I'll tell you when it's back.")).toEqual([]);
  });
});

describe("contrast framing", () => {
  it("flags the constructions George dislikes", async () => {
    const { styleProblems } = await import("../honesty-check.js");
    expect(styleProblems("Self-improvement isn't a feeling or a promise — it's the part of the loop you run.")[0]).toContain("contrast framing");
    expect(styleProblems("That's a genuine why-now, not a deck line.")[0]).toContain("contrast framing");
    expect(styleProblems("The .pptx is your latest deck. Want me to open it?")).toEqual([]);
  });
});

describe("internal narration", () => {
  it("strips handoff, stall and tool narration and says what it took out", async () => {
    const { stripInternalNarration } = await import("../honesty-check.js");
    expect(stripInternalNarration("Passing this to Firstmate. The clock lands in the header tonight.")).toEqual({
      cleaned: "The clock lands in the header tonight.",
      removed: ["Passing this to Firstmate."],
    });
    expect(stripInternalNarration("I'll pass this to the crew now.\nThe fix ships today.").cleaned).toBe("The fix ships today.");
    expect(stripInternalNarration("Handing this to the coding boss. Routing this to the right team. It's done by six.").cleaned).toBe("It's done by six.");
    expect(stripInternalNarration("One moment please sir. Your set starts at 10.")).toEqual({
      cleaned: "Your set starts at 10.",
      removed: ["One moment please sir."],
    });
    expect(stripInternalNarration("Let me check — the venue opens at 9.").cleaned).toBe("The venue opens at 9.");
    expect(stripInternalNarration("Give me a sec. Just checking. Loading… Sam is free at 3.").cleaned).toBe("Sam is free at 3.");
    expect(stripInternalNarration("Calling the calendar tool. You have two meetings tomorrow.").cleaned).toBe("You have two meetings tomorrow.");
    expect(stripInternalNarration("I ran it through my tools internally and found it. The invoice is overdue.").cleaned).toBe("The invoice is overdue.");
    expect(stripInternalNarration("Running the tool now.\n\nThe mix is 62 minutes.").cleaned).toBe("The mix is 62 minutes.");
    expect(stripInternalNarration("I used the calendar tool: you're free Friday at 3. Want me to book it?")).toEqual({
      cleaned: "You're free Friday at 3. Want me to book it?",
      removed: ["I used the calendar tool:"],
    });
    expect(stripInternalNarration("Let me check… the venue opens at 9.").cleaned).toBe("The venue opens at 9.");
    expect(stripInternalNarration("Loading... done, the file is 3MB.").cleaned).toBe("Done, the file is 3MB.");
    expect(stripInternalNarration("Just checking: passing this to Firstmate — it lands tonight.").cleaned).toBe("It lands tonight.");
  });

  it("leaves neutral answers and code alone", async () => {
    const { stripInternalNarration } = await import("../honesty-check.js");
    for (const answer of [
      "Here is the mix plan for tonight.",
      "Call Sam at 10. Your decks weren't in Documents; want me to check Drive?",
      "The page is slow because the hero image is 8MB.",
      "Check the loading spinner on the checkout page.",
      "1. Warm up at 9.\n2. Peak at 11.\n\nWant the full breakdown?",
      "\"Passing this to Firstmate\" and \"One moment please sir\" are both gone: from now on you get the outcome.",
      "Run this:\n```\n# let me check the logs, one moment\ntail -f app.log\n```",
      "There was one moment in the set where the floor emptied. Fix the 11pm transition.",
      "Start by using the built-in tools in Ableton. Then bounce stems.",
      "I'd suggest handing it to your accountant. The deadline is Friday.",
      "I sent the clock fix to Firstmate this morning. It landed at 3pm.",
      "Sure. Let me check with Sam tomorrow and get back to you.",
      "Order pizza for the crew. Soundcheck is at 6.",
      "Order pizza. That's for the crew, not the guests.",
      "Routing it to the aux bus gives you the reverb tail. Then automate the send.",
      "Handing it to the promoter early gives them time.",
      "Using the clone stamp tool, paint over the logo.",
      "I'd handle payroll internally. An agency costs more.",
      "I'll send that to Sam once he replies.",
      "Sending it to the label first is safer.",
      "None of my tools can reach your bank, so log in yourself. The bill is due Monday.",
      "I checked internally and the invoice was paid on the 3rd. Anything else?",
      "I'll pass it on, but the deadline is Friday regardless.",
      "One moment, the whole room was singing.",
      "Using the clone stamp tool: paint over the logo.",
    ]) expect(stripInternalNarration(answer)).toEqual({ cleaned: answer, removed: [] });
  });

  it("keeps the original when nothing substantive would be left", async () => {
    const { stripInternalNarration } = await import("../honesty-check.js");
    expect(stripInternalNarration("One moment please sir.")).toEqual({ cleaned: "One moment please sir.", removed: [] });
  });
});

describe("internal narration, George's own words", () => {
  it("keeps hand-offs to George himself", async () => {
    const { stripInternalNarration } = await import("../honesty-check.js");
    expect(stripInternalNarration("I'll hand it to you straight: the gig is off.").removed).toEqual([]);
    expect(stripInternalNarration("I'll pass this along. The draft is in your inbox.").cleaned).toBe("The draft is in your inbox.");
  });
});

describe("retired phrases", () => {
  it("rejects a phrase George has ruled out and accepts the same text with it gone", async () => {
    const { retiredPhraseProblems, retiredPhrasesIn, stripRetiredPhrases, RETIRED_PHRASES } = await import("../honesty-check.js");
    expect(RETIRED_PHRASES).toEqual(["Captain", "one moment please sir", "passing this to Firstmate"]);
    expect(retiredPhraseProblems("One moment please sir, pulling that up now.")).toHaveLength(1);
    expect(retiredPhraseProblems("Passing this to Firstmate — it lands tonight.")).toHaveLength(1);
    expect(retiredPhraseProblems("Pulling that up now.")).toEqual([]);
    expect(retiredPhraseProblems("It lands tonight.")).toEqual([]);
    // He goes by "sir"; "Captain" is out wherever it appears.
    expect(retiredPhrasesIn("Captain, the build is green.")).toEqual(["Captain"]);
    expect(retiredPhraseProblems("Sir, the build is green.")).toEqual([]);
    // Case does not matter, and a phrase mid-sentence still counts.
    expect(retiredPhrasesIn("Sure, One Moment Please Sir, checking.")).toEqual(["one moment please sir"]);
    // The last-resort scrub never leaves the phrase behind.
    expect(stripRetiredPhrases("One moment please sir. The plan is ready.")).toBe("The plan is ready.");
    expect(retiredPhraseProblems(stripRetiredPhrases("Captain, the build is green."))).toEqual([]);
  });
});

describe("relay checks: what reaches George outside a chat answer", () => {
  it("flags a relay naming machinery or a placeholder, and nothing in a clean line", async () => {
    const { relayShortfalls } = await import("../honesty-check.js");
    expect(relayShortfalls("Firstmate needs your call on a composer idle-row guard. Upstream reviewers call this new default behaviour, not a fix.")[0]!.requirement).toBe("backstage_hidden");
    expect(relayShortfalls("Working on it")[0]!.requirement).toBe("real_status");
    expect(relayShortfalls("Reading cli/src/runtime/acceptance.ts to check the done_when gate")).toEqual([]);
  });

  it("does not hold a line for a commit id, but does for the word branch or a branch name", async () => {
    const { relayShortfalls, stripCommitIds } = await import("../honesty-check.js");
    expect(relayShortfalls("The sidebar fix is merged at a1b2c3d.")).toEqual([]);
    expect(relayShortfalls("The sidebar fix is merged into the main branch.")[0]!.requirement).toBe("backstage_hidden");
    expect(relayShortfalls("Merged fm/sidebar-default.")[0]!.requirement).toBe("backstage_hidden");
    expect(stripCommitIds("The sidebar fix is merged at a1b2c3d.")).toBe("The sidebar fix is merged.");
    expect(stripCommitIds("Fixed it in commit 0a1b2c3d, all green.")).toBe("Fixed it, all green.");
    // A run id is backstage, not a commit: it is neither stripped nor let through.
    expect(stripCommitIds("Run domain-cf340333 is done.")).toBe("Run domain-cf340333 is done.");
    // Text with no commit id is left byte-for-byte, line breaks and all.
    expect(stripCommitIds("fetch(url)\n .then(next)")).toBe("fetch(url)\n .then(next)");
    expect(relayShortfalls("domain-cf340333 is done.")[0]!.requirement).toBe("backstage_hidden");
    // A commit link is news George can check, not machinery.
    expect(relayShortfalls("Done and live: https://github.com/GeorgeGally/flyd/commit/c170683")).toEqual([]);
    expect(relayShortfalls("See https://github.com/GeorgeGally/flyd/tree/fm/sidebar")[0]!.requirement).toBe("backstage_hidden");
  });

  it("flags a phrase he has ruled out, and calls a whistle a whistle with no problem", async () => {
    const { relayShortfalls } = await import("../honesty-check.js");
    expect(relayShortfalls("One moment please sir, pulling that up now.")[0]!.requirement).toBe("his_voice");
    // A clean status with a link is not machinery or a placeholder: "cli/src/..." is a path, not a URL.
    expect(relayShortfalls("The sidebar opens on Artefacts; here is the change: https://github.com/GeorgeGally/flyd/pull/167")).toEqual([]);
  });
});

describe("an account of a past message", () => {
  const asked = "What was the last thing you messaged me about on your own, and why?";
  const looked = [{ name: "flyd", input: { action: "noticed" }, succeeded: true }];
  const problems = (answer: string, message = asked, calls = looked) => unsupportedClaims(answer, calls, mutating, undefined, "", message);

  it("is not a claim of sending one now", () => {
    expect(problems("It was your morning brief at 21:54. I sent it because you'd asked for one.")).toEqual([]);
    expect(problems("I messaged you at 21:54 about the kiln.")).toEqual([]);
    expect(problems("I sent it because you'd asked for a brief.", "why did you send that?", [])).toEqual([]);
  });

  it("still catches a claim of doing it now", () => {
    expect(problems("I've sent it because you asked.")).toHaveLength(1);
    expect(problems("I just sent it because you asked.")).toHaveLength(1);
    expect(problems("I sent the email because you asked.", "send the email to Odalys", [])).toHaveLength(1);
    expect(problems("I sent it this morning.", "did you send the email?", [])).toHaveLength(1);
    expect(problems("I sent it because you asked. I also booked the table.")).toHaveLength(1);
  });
});

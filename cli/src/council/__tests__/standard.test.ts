import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkSaid, isIdleNotice, isPlaceholder, judgeSaid, NOTIFICATION_CHARS, notificationLine, oversizedListSummary, requirement, reviewSaid, screenBeforeDisplay, voiceRules } from "../standard.js";
import { collectSaid, noteSaid, readVerdicts, reviewEvidence, runReplyReview, scorecard, screenOutgoing } from "../reply-review.js";
import { gatherEvidence } from "../../crew/self-improve.js";
import { deliverNotification } from "../../runtime/agenda.js";
import { parseDomainResult } from "../../command/result.js";
import { decideRun, notifyRun } from "../../command/scheduler.js";
import { FirstmateDomainTransport, syncFirstmateDomainRuns, type FirstmateExec } from "../../command/firstmate.js";
import { readDomainRun, saveDomainRun } from "../../command/store.js";
import { BACKSTAGE_DENYLIST, BACKSTAGE_TELEMETRY, CHAT_BACKSTAGE, firstMatch, hasBackstage } from "../../lib/backstage.js";
import { relayShortfalls } from "../../runtime/honesty-check.js";
import type { DomainRun } from "../../command/types.js";
import { heldForAttention } from "../../conversation-view/artefact.js";
import { FENCE_HELD, HANDLE_IT_YOURSELF, RECOVER_IT_YOURSELF, type ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";

const GOOD = "Dark mode is live on the GNM site: every page now follows your Mac's setting, and the footer contrast issue is gone.";
const PLACEHOLDER = "Working on it";
const INTERNAL_DECISION = "Firstmate's new turn-end guard needs your call: gate it behind config, or push back.";
/** A relay that reached George as written: retry or drop a failed run is Flyd's call, not his. */
const RETRY_OR_DROP = "The capfive-intranet-map run failed, so it's stuck for now. I'm holding it; I need you to decide whether to retry it or drop it.";
/** Asks that are his: money, his name, people he deals with, going live. */
const HIS_ASKS = [
  "The invoice to Acme is ready at £4,200. Do you want me to send it today, or hold it until the contract is signed?",
  "Two people replied, Sam and Priya. Which one should I put forward for the Monday call?",
  "The byline can read George Gally or Studio Gally. Which name do you want on it?",
  "The site is ready to publish. Should I take it live now, or wait for your final look?",
];

/** A Jev reply with the given probabilities, standing in for the TypeSafe API. */
function jev(answers: Record<string, number>, sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = []): typeof fetch {
  return (async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? "{}") as { state: Record<string, unknown>; questions: Record<string, unknown> };
    sink.push(body);
    return {
      ok: true, status: 200,
      json: async () => ({ model: "jev-1.13.0", answers: Object.fromEntries(Object.keys(body.questions).map((id) => [id, { type: "noul", noul: answers[id] ?? 0.05 }])) }),
    };
  }) as unknown as typeof fetch;
}

describe("the chief-of-staff checks", () => {
  it("shares its backstage vocabulary with the display guards", () => {
    for (const pattern of [...CHAT_BACKSTAGE, ...BACKSTAGE_TELEMETRY]) expect(BACKSTAGE_DENYLIST).toContain(pattern);
    const samples = [
      "FirstMate", "first mate", "System-1", "Scout", "crewmate", "worktree", "the Librarian", "no-mistakes", "jev",
      "run id 9f1a2b3", "fm/sidebar", "job-abc123", "merged at a1b2c3d", "domain-0f8c2d4e-1a2b-4c3d-9e8f-0123456789ab",
      "the crew", "a new branch", "a sales pipeline", "PR #200", "The film critics loved it.", "The sidebar now opens on Artefacts.",
    ];
    for (const text of samples) {
      const chatFlags = checkSaid({ surface: "chat", text }).some((item) => item.requirement === "backstage_hidden");
      expect(chatFlags, text).toBe(firstMatch(text, [...CHAT_BACKSTAGE, ...BACKSTAGE_TELEMETRY]) !== null);
      if (chatFlags) expect(hasBackstage(text), text).toBe(true);
    }
    for (const text of ["the crew", "a new branch", "PR #200"]) expect(hasBackstage(text), text).toBe(true);
  });

  it("holds back the relayed lines Flyd itself reported", () => {
    for (const text of [
      "Closest match is the System-1 replay bench for the routing predicates.",
      "I'm making sure FirstMate's answers land in the conversation view.",
      "Firstmate's answers will now land under your note.",
    ]) {
      expect(relayShortfalls(text).map((item) => item.requirement), text).toContain("backstage_hidden");
    }
  });

  it("leaves ordinary speech alone", () => {
    for (const text of ["The film critics loved it.", "My muse is the sea.", "It is a domain-specific language."]) {
      expect(hasBackstage(text), text).toBe(false);
    }
    for (const text of ["The film critics loved it.", "It is a domain-specific language.", "We built a sales pipeline for the shop.", "She opened a new branch of her shop.", "The meeting is parked at the venue next door."]) {
      expect(checkSaid({ surface: "chat", text }).map((item) => item.requirement), text).not.toContain("backstage_hidden");
    }
  });

  it("fails a reply that names helpers, run ids or the machinery when he only asked an ordinary question", () => {
    for (const text of [
      "The Librarian fallback change is paused.",
      "The branch is ready and the pipeline passed.",
      "The pipeline failed on the last step, so I am rerunning it.",
      "It is parked at the review gate for now.",
      "Task cap5-dash-lab-r5-calls is still going.",
    ]) {
      expect(checkSaid({ surface: "chat", text, asked: "how's the site coming along?" }).map((item) => item.requirement), text).toContain("backstage_hidden");
    }
  });

  it("lets a reply use the words he used himself, and ordinary hyphenated phrases", () => {
    const flagged = (text: string, asked: string) => checkSaid({ surface: "chat", text, asked }).map((item) => item.requirement);
    expect(flagged("The pipeline passed.", "did the pipeline pass?")).not.toContain("backstage_hidden");
    expect(flagged("Yes, the branch is merged.", "is the branch merged?")).not.toContain("backstage_hidden");
    expect(flagged("Expect a 3-to-5-business-day delivery.", "when will it arrive?")).not.toContain("backstage_hidden");
    expect(flagged("It is a 9-to-5-job.", "what is the role?")).not.toContain("backstage_hidden");
    expect(flagged("Voice goes through gpt-4o-mini-transcribe.", "what handles my voice?")).not.toContain("backstage_hidden");
    expect(flagged("Use an mp3-to-wav-converter for that.", "how do I convert it?")).not.toContain("backstage_hidden");
  });

  it("fails the Librarian leak on a plain status question, but not on an activity card", () => {
    const text = "The Librarian fallback change is paused.";
    expect(checkSaid({ surface: "chat", text, asked: "what are you working on?" }).map((item) => item.requirement)).toContain("backstage_hidden");
    expect(checkSaid({ surface: "status", interactionClass: "work_status", text }).map((item) => item.requirement)).not.toContain("backstage_hidden");
  });

  it("does not treat a work question that mentions Flyd or its branch as a question about how Flyd works", () => {
    for (const asked of ["any news on the bug in Flyd?", "what's the status of your branch?", "what's your workflow for the checkout?"]) {
      expect(checkSaid({ surface: "chat", text: "The Librarian fallback change is paused.", asked }).map((item) => item.requirement), asked).toContain("backstage_hidden");
    }
  });

  it("permits those names when he asked how Flyd works or what it is doing", () => {
    for (const asked of ["how do you work?", "how does flyd work under the hood?", "tell me about your internals"]) {
      for (const text of ["The Librarian fallback change is paused.", "The branch is ready and the pipeline passed.", "It is parked at the review gate for now.", "Task cap5-dash-lab-r5-calls is still going."]) {
        expect(checkSaid({ surface: "chat", text, asked }).map((item) => item.requirement), `${asked} / ${text}`).not.toContain("backstage_hidden");
      }
    }
  });

  let jevSetting: string | undefined;

  beforeEach(() => {
    jevSetting = process.env.FLYD_SELF_REVIEW_JEV;
    process.env.FLYD_SELF_REVIEW_JEV = "1";
  });

  afterEach(() => {
    if (jevSetting === undefined) delete process.env.FLYD_SELF_REVIEW_JEV;
    else process.env.FLYD_SELF_REVIEW_JEV = jevSetting;
  });

  it("passes an outcome-first reply in Flyd's voice", async () => {
    expect(checkSaid({ surface: "chat", text: GOOD, asked: "is dark mode done on GNM?" })).toEqual([]);
    const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
    const shortfalls = await reviewSaid({ surface: "chat", text: GOOD }, { apiKey: "test", fetchFn: jev({ cos_outcome_first: 0.96 }, sink) });
    expect(shortfalls).toEqual([]);
    // One request asks the whole battery, and sends only the declared fields.
    expect(sink).toHaveLength(1);
    expect(Object.keys(sink[0]!.questions).sort()).toEqual(["cos_internal_decision", "cos_off_voice", "cos_outcome_first", "cos_placeholder", "cos_wants_artefact"]);
    expect(Object.keys(sink[0]!.state).sort()).toEqual(["george_said", "surface", "text"]);
  });

  it("fails a \"Working on it\" placeholder wherever George sees it, without asking Jev", async () => {
    for (const surface of ["status", "chat", "notification"] as const) {
      expect(checkSaid({ surface, text: PLACEHOLDER }).map((item) => item.requirement)).toEqual(["real_status"]);
    }
    expect(checkSaid({ surface: "status", text: "Remembering what I know about this" }).map((item) => item.requirement)).toEqual(["real_status"]);
    expect(checkSaid({ surface: "status", text: "Fixing the footer on GNM" })).toEqual([]);
    const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
    await reviewSaid({ surface: "status", text: PLACEHOLDER }, { apiKey: "test", fetchFn: jev({}, sink) });
    expect(sink).toEqual([]);
    expect(screenBeforeDisplay({ surface: "notification", text: "On it, sir." }).hold).toBe(true);
  });

  it("reviews known personal conversation without demanding a work outcome", async () => {
    const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
    const said = { surface: "chat" as const, interactionClass: "conversation" as const, text: "The uncertainty seems to be bothering you more than the wait itself.", asked: "I just wanted to talk about today." };
    expect(await reviewSaid(said, { apiKey: "test", fetchFn: jev({ cos_outcome_first: 0.01, cos_internal_decision: 0.99 }, sink) })).toEqual([]);
    expect(Object.keys(sink[0].questions).sort()).toEqual(["cos_off_voice"]);
    expect(checkSaid({ ...said, text: PLACEHOLDER }).map(s => s.requirement)).toContain("real_status");
    expect(checkSaid({ ...said, text: "Captain, that sounds frustrating." }).map(s => s.requirement)).toContain("his_voice");
    await judgeSaid({ ...said, toolsUnknown: true }, { apiKey: "test", fetchFn: jev({}, sink) });
    await judgeSaid({ ...said, tools: ["email_read: ok"] }, { apiKey: "test", fetchFn: jev({}, sink) });
    expect(sink).toHaveLength(1);
  });

  it("retains work review when a fast answer has no established interaction class", async () => {
    const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
    await judgeSaid({ surface: "chat", asked: "Recommend a launch date.", text: "Launch on Thursday; it leaves a full day for testing." }, { apiKey: "test", fetchFn: jev({}, sink) });
    expect(Object.keys(sink[0].questions)).toEqual(expect.arrayContaining(["cos_outcome_first", "cos_internal_decision"]));
  });

  it("fails a relayed internal decision and the helper it names", () => {
    const shortfalls = checkSaid({ surface: "relay", text: INTERNAL_DECISION });
    expect(shortfalls.map((item) => item.requirement).sort()).toEqual(["backstage_hidden", "decisions_handled"]);
    expect(shortfalls.find((item) => item.requirement === "decisions_handled")?.quote).toBe(INTERNAL_DECISION);
    // Decisions that are his stay his.
    expect(checkSaid({ surface: "relay", text: "The sponsor deck is ready. Should I send it to Nuanu today, or hold it for your edits?" })).toEqual([]);
    // Promising to bring him only his decisions is not asking him one.
    expect(checkSaid({ surface: "relay", text: "The guard is now an opt-in setting, off by default. From here on I'll bring you only what needs your decision." })).toEqual([]);
    // Naming a helper is fine when he asked about it.
    expect(checkSaid({ surface: "chat", text: "Firstmate is reachable again.", asked: "is firstmate back?" })).toEqual([]);
  });

  it("rejects a retry-or-drop call handed to him, in every wording, and accepts the decisions that are his", () => {
    for (const text of [
      RETRY_OR_DROP,
      "The capfive-intranet-map run failed. Do you want me to retry it or drop it?",
      "The capfive-intranet-map run failed. Let me know whether to retry or drop it.",
      "The capfive-intranet-map run failed. Retry or drop it, your decision.",
      "The run failed; I'm waiting on you to say whether to rerun it.",
      "Should I gate the new guard behind config, or leave it on by default?",
    ]) {
      expect(checkSaid({ surface: "relay", text }).map((item) => item.requirement), text).toEqual(["decisions_handled"]);
    }
    for (const text of HIS_ASKS) {
      expect(checkSaid({ surface: "relay", text }), text).toEqual([]);
      expect(checkSaid({ surface: "chat", text }), text).toEqual([]);
    }
    // The call made and the outcome reported is the standard met, not an ask.
    for (const text of [
      "The retry worked: the capfive-intranet-map run finished and the map is live.",
      "The capfive-intranet-map run failed twice, so I dropped it and queued a rebuild for tonight.",
      // Promising to flag what is his is not asking him; "flag" is a verb here, not a feature flag.
      "The firstmate answer fix failed and nothing merged. I'm having it taken up again, and I'll flag anything that needs your call.",
      "Flyd is recording zero experience events, and I'm fixing it now. I'll flag anything you need to decide.",
      "The copy is being brought up to date; I'll report what merged and flag any conflict that needs your call.",
      // A sign-off inviting him to speak up is not a choice handed to him.
      "The fix is in and the tests pass; let me know if anything looks off.",
      "The guard is back on by default; tell me if that's wrong.",
    ]) {
      expect(checkSaid({ surface: "relay", text }).map((item) => item.requirement), text).not.toContain("decisions_handled");
    }
  });

  it("keeps asks about what he sees, owns or uses his, and still flags the run calls", () => {
    for (const text of [
      "Should I revert the homepage headline to the old wording?",
      "Do you want me to roll back the kitchen order?",
      "Say the word and I will restart your Mac.",
      "Your decision on the headline stands; I reverted the test copy and the tests pass.",
      "I'm waiting for you to get back before I touch the prompt.",
      "The fix is in and the tests pass; nothing is waiting on you.",
      "The config change is in, per your decision yesterday.",
    ]) {
      expect(checkSaid({ surface: "relay", text }).map((item) => item.requirement), text).not.toContain("decisions_handled");
    }
    for (const text of [
      "The capfive-intranet-map run failed. Let me know whether to retry or drop it.",
      "The run failed; I am waiting on you to say whether to rerun it.",
      "The run failed; I'm waiting on you to say whether to rerun it.",
      "The capfive-intranet-map run failed. Retry or drop it, your decision.",
    ]) {
      expect(checkSaid({ surface: "relay", text }).map((item) => item.requirement), text).toEqual(["decisions_handled"]);
    }
  });

  it("handles start-screen choices internally under decisions_handled, while still escalating George's own decision", () => {
    const decisionRule = requirement("decisions_handled");
    expect(decisionRule.title).toBe("Handle internal calls; bring him only his decisions");
    expect(decisionRule.rule).toContain("Only decisions about what he wants, his money, his name, people, or irreversible outward actions reach him");
    for (const text of [
      "I need your remaining Dead Internet Radio design choices. I recommend Round key, all remaining intro buttons, and keypad messages; choose the extra start buttons and clarify the two unclear board notes.",
      "Choose the remaining start-screen buttons and message style.",
      "Should I pick the start-screen buttons or keep the current ones?",
    ]) {
      expect(checkSaid({ surface: "relay", text }).map((item) => item.requirement), text).toEqual(["decisions_handled"]);
      expect(screenOutgoing({ surface: "relay", source: "relay:staff", text }).send, text).toBe(false);
    }
    for (const text of [
      ...HIS_ASKS,
      "Which do you prefer for your homepage, the sunrise photo or the dark one?",
      "Should I merge the start-screen buttons now, or hold them for your final look?",
      "Should the site use the new start screen, or wait until you have seen it?",
    ]) {
      expect(checkSaid({ surface: "relay", text }).map((item) => item.requirement), text).not.toContain("decisions_handled");
      expect(screenOutgoing({ surface: "relay", source: "relay:staff", text }).send, text).toBe(true);
    }
  });

  it("asks Jev only what the checks cannot see, and records its decided answers", async () => {
    const subtle = "There are two ways we could run the nightly check, a cron entry or the Core tick; which would you prefer?";
    expect(checkSaid({ surface: "relay", text: subtle })).toEqual([]);
    const shortfalls = await judgeSaid({ surface: "relay", text: subtle }, { apiKey: "test", fetchFn: jev({ cos_outcome_first: 0.9, cos_internal_decision: 0.93 }) });
    expect(shortfalls).toEqual([expect.objectContaining({ requirement: "decisions_handled", by: "jev", probability: 0.93 })]);
    // An unsure answer is not a shortfall.
    expect(await judgeSaid({ surface: "relay", text: subtle }, { apiKey: "test", fetchFn: jev({ cos_outcome_first: 0.9, cos_internal_decision: 0.6 }) })).toEqual([]);
    // A developer's own key never turns a test into a live Jev call.
    expect(await judgeSaid({ surface: "relay", text: subtle }, { fetchFn: jev({ cos_internal_decision: 0.99 }) })).toEqual([]);
  });

  it("sends nothing to Jev unless opted in, and never anything built from his accounts", async () => {
    const subtle = "There are two ways we could run the nightly check, a cron entry or the Core tick; which would you prefer?";
    const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
    delete process.env.FLYD_SELF_REVIEW_JEV;
    expect(await judgeSaid({ surface: "relay", text: subtle }, { apiKey: "test", fetchFn: jev({ cos_internal_decision: 0.99 }, sink) })).toEqual([]);
    process.env.FLYD_SELF_REVIEW_JEV = "0";
    expect(await judgeSaid({ surface: "relay", text: subtle }, { apiKey: "test", fetchFn: jev({ cos_internal_decision: 0.99 }, sink) })).toEqual([]);
    expect(sink).toEqual([]);

    process.env.FLYD_SELF_REVIEW_JEV = "1";
    const fetchFn = jev({ cos_internal_decision: 0.99 }, sink);
    await reviewSaid({ surface: "chat", text: "Nothing urgent today; two invitations, both declined last week.", tools: ["email_search: 3 results", "email_read: ok"] }, { apiKey: "test", fetchFn });
    await reviewSaid({ surface: "chat", text: "Sarah's email says the venue moved to Thursday." }, { apiKey: "test", fetchFn });
    await reviewSaid({ surface: "relay", text: "Thursday works for the venue.", asked: "what did Sarah say on WhatsApp?" }, { apiKey: "test", fetchFn });
    await reviewSaid({ surface: "chat", text: "The budget sheet in your Drive shows R12,400 left this month." }, { apiKey: "test", fetchFn });
    expect(sink).toEqual([]);
  });

  it("holds George's voice to the phrases his own files rule out", () => {
    const rules = voiceRules(null, [
      "- George's standing rule for Flyd: never narrate internal routing or handoffs. No \"Passing this to Firstmate\", no \"One moment please sir\", no \"Let me check\".",
      "- Never use reflexive self-blame or apology phrasing like 'that's on me' or 'my bad'.",
      "- George avoids rhetorical constructions such as “it’s not X, it’s Y”.",
    ].join("\n"));
    expect(rules.banned).toEqual(expect.arrayContaining(["passing this to firstmate", "one moment please sir", "let me check", "that's on me", "my bad"]));
    expect(rules.banned.some((phrase) => phrase.includes(" x"))).toBe(false);
    expect(checkSaid({ surface: "chat", text: "The invoice went out late, my bad. It's sent now." }, rules).map((item) => item.requirement)).toEqual(["his_voice"]);
    expect(checkSaid({ surface: "relay", text: "Captain, the build is green." }).map((item) => item.requirement)).toEqual(["his_voice"]);
  });
});

describe("oversized chat lists", () => {
  const list = Array.from({ length: 54 }, (_, i) => `${i + 1}. Site ${i + 1} is up to date.`).join("\n");

  it("fails a 54-item list sent as chat text, and never holds a relayed update for its length", () => {
    for (const interactionClass of [undefined, "conversation"] as const) {
      expect(checkSaid({ surface: "chat", text: list, interactionClass }))
        .toMatchObject([{ requirement: "artefact_when_visual", reason: "a 54-item list sent as chat text" }]);
    }
    expect(screenBeforeDisplay({ surface: "relay", text: list }).hold).toBe(false);
  });

  it("leaves headings out of the summary and ends its lead as a sentence", () => {
    expect(oversizedListSummary(`## Sites\n${list}`, 54)).toBe("All 54 items are in Artefacts.");
    expect(oversizedListSummary(`## Sites\nHere is every site\n\n${list}`, 54)).toBe("Here is every site. All 54 items are in Artefacts.");
  });

  it("allows a list of 20 items in conversation", () => {
    const text = list.split("\n").slice(0, 20).join("\n");
    expect(checkSaid({ surface: "chat", text, interactionClass: "conversation" })).toEqual([]);
  });
});

describe("role identity", () => {
  it("rejects a reply claiming Flyd is the chief of staff", () => {
    for (const text of ["I'm your chief of staff, sir. The report is done.", "Hello George, this is the chief of staff. All sorted."]) {
      expect(checkSaid({ surface: "chat", text }).map((item) => item.requirement), text).toContain("role_identity");
      expect(screenBeforeDisplay({ surface: "chat", text }).hold, text).toBe(true);
    }
  });

  it("rejects a reply inserting another agent between George and Flyd", () => {
    for (const text of ["I'll pass you to the chief of staff for that.", "You're talking to my assistant, sir. Flyd will reply later."]) {
      expect(checkSaid({ surface: "chat", text }).map((item) => item.requirement), text).toContain("role_identity");
    }
  });

  it("passes a reply that accurately describes Flyd as his personal assistant", () => {
    for (const text of ["I'm your personal assistant, sir. The report is done.", "I handle that for you; the chief of staff coordinates the workers behind me.", "I'll hand this to the chief of staff.", "Let me pass it to the chief of staff.", "This is the chief of staff's report."]) {
      expect(checkSaid({ surface: "chat", text }).map((item) => item.requirement), text).not.toContain("role_identity");
    }
  });
});

describe("before display", () => {
  let commandDir: string;
  const recentRequestAt = new Date().toISOString();
  let previous: string | undefined;
  let previousFlydDir: string | undefined;
  let previousReviewDir: string | undefined;

  beforeEach(() => {
    commandDir = mkdtempSync(join(tmpdir(), "flyd-cos-command-"));
    previous = process.env.FLYD_COMMAND_DIR;
    previousFlydDir = process.env.FLYD_DIR;
    previousReviewDir = process.env.FLYD_SELF_REVIEW_DIR;
    process.env.FLYD_SELF_REVIEW_DIR = join(commandDir, "self-review");
    process.env.FLYD_COMMAND_DIR = commandDir;
    process.env.FLYD_DIR = join(commandDir, "flyd-home");
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.FLYD_COMMAND_DIR;
    else process.env.FLYD_COMMAND_DIR = previous;
    if (previousReviewDir === undefined) delete process.env.FLYD_SELF_REVIEW_DIR;
    else process.env.FLYD_SELF_REVIEW_DIR = previousReviewDir;
    if (previousFlydDir === undefined) delete process.env.FLYD_DIR;
    else process.env.FLYD_DIR = previousFlydDir;
    rmSync(commandDir, { recursive: true, force: true });
  });

  /** The interpretation model reads the internal call as a question; Jev is off. */
  const asked = async () => JSON.stringify({
    kind: "question", summary: "The guard needs a direction.", question: "Gate the guard behind config or push back?",
    questionEvidence: "gate it behind config, or push back", options: ["gate it behind config", "push back"], evidenceRefs: ["domain-run:domain-cos-1"],
  });
  const decide = (run: DomainRun, send: Parameters<typeof decideRun>[1]) => decideRun(run, send, asked);

  function decisionRun(brief: string): DomainRun {
    const parsed = parseDomainResult(JSON.stringify({ status: "needs_decision", brief }));
    return {
      id: "domain-cos-1",
      request: { id: "domain-cos-1", domain: "coding", originalMessage: "Add a turn-end guard", intendedOutcome: "Add a turn-end guard", doneWhen: ["it holds"], createdAt: recentRequestAt },
      owner: "FirstMate", status: "needs_decision",
      createdAt: recentRequestAt, updatedAt: recentRequestAt,
      transport: { kind: "firstmate", requestId: "domain-cos-1" },
      result: parsed.result,
    };
  }

  it("settles a project-placement reply as it is, even naming a project not on the list: never a failure, never a re-request", async () => {
    const id = "flyd-project-threads-1794406370827";
    const originalMessage = [
      "Flyd's own note, no work asked and nothing for George. Say which project each is about.",
      'Reply with one line per id, "id: Project", using one of: DIR, Flyd, Liesel.',
      "",
      "abcd1234 | the dashboard is slow",
      "beef5678 | new email rules",
    ].join("\n");
    const reply = { id: "note-9", at: "2026-10-14T01:00:00.000Z", body: "abcd1234: Georgegalanakis\nbeef5678: Liesel", cursor: "000000000001" };
    const sentNotes: string[] = [];
    const exec: FirstmateExec = async (_script, args, options) => {
      if (args[0] === "note") {
        sentNotes.push(String(options.input));
        return { stdout: JSON.stringify({ id: "note-10", saved: true }), stderr: "" };
      }
      return { stdout: JSON.stringify({ pending: [], handled: [{ id: "note-9", request_id: id, acknowledged: true, reply }] }), stderr: "" };
    };
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec });
    saveDomainRun({
      id, owner: "FirstMate", status: "accepted",
      request: { id, domain: "coding", originalMessage, intendedOutcome: "Say which project each exchange is about", doneWhen: ["every id listed has a line in the reply"], createdAt: "2026-10-14T00:00:00.000Z", source: "flyd" },
      createdAt: "2026-10-14T00:00:00.000Z", updatedAt: "2026-10-14T00:00:00.000Z",
      transport: { kind: "firstmate", requestId: id, externalId: "note-9" },
    });

    await syncFirstmateDomainRuns({ transport, judge: async () => "completed" });

    const run = readDomainRun(id)!;
    expect(run.status).toBe("completed");
    expect(run.failure).toBeUndefined();
    expect(run.incompleteReason).toBeUndefined();
    expect(run.result?.detailedReport).toBe(reply.body);
    expect(sentNotes).toEqual([]);
  });

  it("uses the ExecutiveDecision record, not raw domain status, for an island notice", async () => {
    const shown: string[] = [];
    const decision: ExecutiveDecisionRecord = {
      schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "firstmate.change", sourceEventId: "e",
      taskId: "domain-cos-1", disposition: "ask_george", reason: "George owns it", summary: "Choose a direction.",
      evidenceRefs: ["domain-cos-1"], question: "Publish the page or hold it?", options: ["Publish", "Hold"],
      recommendation: { option: "Hold", rationale: "The live effect needs your approval." },
      verification: { status: "unknown", evidenceRefs: [] }, show: true, notify: true, createdAt: "2026-10-21T00:00:00Z",
    };
    const run = decisionRun("The page has choices.");
    await notifyRun(run, async (_title, message) => { shown.push(message); }, undefined, async () => decision);
    // A notification carries the lead line only; the recommendation waits in the window (runtime/delivery.ts).
    expect(shown).toEqual(["Publish the page or hold it?"]);
  });

  it("holds back a whole notification that names backstage and records it", async () => {
    expect(await deliverNotification("Flyd", "FirstMate merged the crew branch. The sidebar opens on Artefacts.")).toBe("backstage");
    expect(readVerdicts().filter((verdict) => verdict.held && verdict.text === "FirstMate merged the crew branch. The sidebar opens on Artefacts.")).toHaveLength(1);
  });

  it("returns a staff question Flyd has not judged George's to the work instead of showing it", async () => {
    const shown: string[] = [];
    const sent: Array<{ body: string; from?: string; kind: string }> = [];
    await notifyRun(decisionRun(INTERNAL_DECISION), async (_title, message) => { shown.push(message); }, async (input) => {
      sent.push({ body: input.body, kind: input.kind, ...(input.from ? { from: input.from } : {}) });
      return { delivered: true, run: { ...input.run, messages: [{ id: "m1", kind: input.kind, body: input.body, at: "2026-10-14T00:01:00.000Z", deliveredAt: "2026-10-14T00:01:00.000Z", from: "flyd" }] } };
    }, decide);
    expect(shown).toEqual([]);
    expect(sent).toEqual([{ body: HANDLE_IT_YOURSELF, kind: "decision", from: "flyd" }]);
    expect(readDomainRun("domain-cos-1")?.notified).toBeUndefined();

    // Asked again after Flyd sent it back: now it is his.
    const again = { ...decisionRun(INTERNAL_DECISION), messages: [{ id: "m1", kind: "decision" as const, body: HANDLE_IT_YOURSELF, at: "2026-10-14T00:01:00.000Z", deliveredAt: "2026-10-14T00:01:00.000Z", from: "flyd" as const }] };
    await notifyRun(again, async (_title, message) => { shown.push(message); }, async () => { throw new Error("not again"); }, decide);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain("Gate the guard behind config or push back?");
  });

  it("still returns an internal decision after George answered an earlier call on the run", async () => {
    const sent: string[] = [];
    const run = { ...decisionRun(INTERNAL_DECISION), messages: [{ id: "g1", kind: "decision" as const, body: "George's answer to: Close it or keep it?\n\nClose it", at: "2026-10-14T00:01:00.000Z", deliveredAt: "2026-10-14T00:01:00.000Z", from: "flyd" as const }] };
    await notifyRun(run, async () => undefined, async (input) => {
      sent.push(input.body);
      return { delivered: true, run: input.run };
    }, decide);
    expect(sent).toEqual([HANDLE_IT_YOURSELF]);
  });

  it("still returns an internal decision when Flyd only checked in on the run before", async () => {
    const sent: string[] = [];
    const run = { ...decisionRun(INTERNAL_DECISION), messages: [{ id: "c1", kind: "question" as const, body: "Reply with where it stands.", at: "2026-10-14T00:01:00.000Z", from: "flyd" as const }] };
    await notifyRun(run, async () => undefined, async (input) => {
      sent.push(input.body);
      return { delivered: true, run: input.run };
    }, decide);
    expect(sent).toEqual([HANDLE_IT_YOURSELF]);
  });

  it("brings George the boss's next reply after sending it back, even the same question again", async () => {
    // A reply meeting the handoff contract, so the only note Flyd sends is the send-back itself.
    const ask = JSON.stringify({ status: "needs_decision", brief: INTERNAL_DECISION, detailed_report: "The work is verified and waits on this call.", evidence: ["https://github.com/george/flyd/pull/9"] });
    const original = { id: "note-1", request_id: "domain-cos-1", acknowledged: true, reply: { id: "note-1", at: recentRequestAt, body: ask, cursor: "000000000001" } };
    const handled: unknown[] = [original];
    const sentNotes: string[] = [];
    const exec: FirstmateExec = async (_script, args, options) => {
      if (args[0] === "note") {
        sentNotes.push(String(options.input));
        return { stdout: JSON.stringify({ id: "note-2", saved: true }), stderr: "" };
      }
      return { stdout: JSON.stringify({ pending: [], handled }), stderr: "" };
    };
    const transport = new FirstmateDomainTransport({ script: "/fake/fm-inbox.sh", exec });
    saveDomainRun({ ...decisionRun(INTERNAL_DECISION), status: "accepted", result: undefined, transport: { kind: "firstmate", requestId: "domain-cos-1", externalId: "note-1" } });
    const shown: string[] = [];
    const onChanged = (run: DomainRun) => notifyRun(run, async (_title, message) => { shown.push(message); }, (input) => import("../../command/messages.js").then(({ sendRunMessage }) => sendRunMessage({ ...input, transport })), decide);

    await syncFirstmateDomainRuns({ transport, onChanged });
    expect(shown).toEqual([]);
    expect(sentNotes).toHaveLength(1);
    // Nothing new from the boss: still nothing for George.
    expect(await syncFirstmateDomainRuns({ transport, onChanged })).toEqual([]);
    expect(shown).toEqual([]);

    const flydNote = readDomainRun("domain-cos-1")!.messages!.find((message) => message.from === "flyd")!;
    handled.push({ id: "note-2", request_id: flydNote.id, acknowledged: true, reply: { id: "note-2", at: recentRequestAt, body: ask, cursor: "000000000002" } });
    await syncFirstmateDomainRuns({ transport, onChanged });
    expect(shown).toHaveLength(1);
    expect(sentNotes).toHaveLength(1);
    expect(readDomainRun("domain-cos-1")?.notified).toBe(true);
  });

  it("does not send a decision back to a boss that never replies", async () => {
    const shown: string[] = [];
    const run: DomainRun = { ...decisionRun(INTERNAL_DECISION), owner: "Librarian", request: { ...decisionRun(INTERNAL_DECISION).request, domain: "knowledge" }, transport: { kind: "native", requestId: "domain-cos-1" } };
    await notifyRun(run, async (_title, message) => { shown.push(message); }, async () => { throw new Error("should not be returned"); }, decide);
    expect(shown).toHaveLength(1);
  });

  it("returns failed work to its boss and leaves the run open rather than pinging George", async () => {
    const shown: string[] = [];
    const sent: Array<{ body: string; kind: string }> = [];
    const failed: DomainRun = { ...decisionRun(INTERNAL_DECISION), status: "failed" };
    await notifyRun(failed, async (_title, message) => { shown.push(message); }, async (input) => {
      sent.push({ body: input.body, kind: input.kind });
      return { delivered: true, run: { ...input.run, messages: [{ id: "m1", kind: input.kind, body: input.body, at: "2026-10-14T00:01:00.000Z", deliveredAt: "2026-10-14T00:01:00.000Z", from: "flyd" }] } };
    }, (run, send) => decideRun(run, send, async () => JSON.stringify({ kind: "unclear", summary: "The run failed.", evidenceRefs: [] })));
    expect(shown).toEqual([]);
    expect(sent).toEqual([{ body: RECOVER_IT_YOURSELF, kind: "decision" }]);
    expect(readDomainRun("domain-cos-1")).toMatchObject({ status: "working" });
    expect(readDomainRun("domain-cos-1")?.notified).toBeUndefined();
  });

  it("holds failed work for Flyd's attention once its boss was already asked to recover it", async () => {
    const shown: string[] = [];
    const failed: DomainRun = { ...decisionRun(INTERNAL_DECISION), status: "failed",
      messages: [{ id: "r1", kind: "decision", body: RECOVER_IT_YOURSELF, at: "2026-10-14T00:01:00.000Z", deliveredAt: "2026-10-14T00:01:00.000Z", from: "flyd" }] };
    await notifyRun(failed, async (_title, message) => { shown.push(message); }, async () => { throw new Error("sent at most once"); },
      (run, send) => decideRun(run, send, async () => JSON.stringify({ kind: "unclear", summary: "The run failed again.", evidenceRefs: [] })));
    expect(shown).toEqual([]);
    expect(readDomainRun("domain-cos-1")?.notified).toBe(true);
    expect(readVerdicts().find((verdict) => verdict.source === "domain:domain-cos-1")).toMatchObject({ held: true, shortfalls: [], text: "Add a turn-end guard" });
    expect(heldForAttention()).toEqual([expect.objectContaining({ task: "domain-cos-1", label: "Add a turn-end guard", status: "needs attention" })]);
    expect(scorecard()).toBe("Nothing reviewed in the last 7 days yet.\n");
  });

  it("holds a failed knowledge run Flyd cannot send back, and brings George the knowledge work he asked for once its report exists", async () => {
    const knowledge = (status: DomainRun["status"], brief: string, detailedReport: string): DomainRun => {
      const base = decisionRun(brief);
      return { ...base, owner: "Librarian", status, request: { ...base.request, domain: "knowledge", intendedOutcome: "Compare the two lenders" },
        transport: { kind: "native", requestId: "domain-cos-1" }, result: { ...base.result!, brief, detailedReport } };
    };
    const routine = (run: DomainRun, send: Parameters<typeof decideRun>[1]) => decideRun(run, send, async () => JSON.stringify({ kind: "routine", summary: "Routine.", evidenceRefs: [] }));
    const shown: string[] = [];
    const notify = async (_title: string, message: string) => { shown.push(message); };

    await notifyRun(knowledge("failed", "The lender comparison stopped.", ""), notify, async () => { throw new Error("no boss to message"); }, routine);
    expect(shown).toEqual([]);
    expect(readDomainRun("domain-cos-1")?.notified).toBe(true);
    expect(heldForAttention()).toEqual([expect.objectContaining({ task: "domain-cos-1", label: "Compare the two lenders", status: "needs attention" })]);

    await notifyRun(knowledge("completed", "Lender B is cheaper over five years.", "Full comparison of both lenders."), notify, async () => { throw new Error("no boss to message"); }, routine);
    expect(shown).toEqual(["Lender B is cheaper over five years."]);
  });

  it("settles a run only by telling George, holding what still needs action, or keeping a quiet success backstage", async () => {
    const base: ExecutiveDecisionRecord = {
      schema: "flyd.executive-decision.v1", decisionId: "d", sourceId: "domain.knowledge", sourceEventId: "e", disposition: "backstage",
      reason: "interpretation is unclear", summary: "", evidenceRefs: [], verification: { status: "unknown", evidenceRefs: [] }, show: false, notify: false, createdAt: "2026-10-21T00:00:00Z",
    };
    const cases: Array<{ name: string; status: DomainRun["status"]; decision: ExecutiveDecisionRecord; outcome: "notice" | "hold" | "quiet" }> = [
      { name: "failed", status: "failed", decision: base, outcome: "hold" },
      { name: "requested", status: "completed", decision: { ...base, disposition: "handle_internally", summary: "Lender B is cheaper over five years.", verification: { status: "verified", evidenceRefs: ["domain-report:r"] }, show: true, notify: true }, outcome: "notice" },
      { name: "fenced", status: "completed", decision: { ...base, reason: FENCE_HELD }, outcome: "hold" },
      { name: "empty", status: "completed", decision: { ...base, disposition: "handle_internally", summary: "", verification: { status: "verified", evidenceRefs: ["r"] }, show: true, notify: true }, outcome: "hold" },
      { name: "unsent", status: "completed", decision: { ...base, disposition: "handle_internally", summary: "The page is live.", verification: { status: "verified", evidenceRefs: ["r"] }, show: true, notify: false }, outcome: "quiet" },
      { name: "routine", status: "completed", decision: { ...base, reason: "routine operational state stays backstage" }, outcome: "quiet" },
    ];
    for (const { name, status, decision, outcome } of cases) {
      const id = `domain-table-${name}`;
      const shown: string[] = [];
      const run: DomainRun = { ...decisionRun(INTERNAL_DECISION), id, status, request: { ...decisionRun(INTERNAL_DECISION).request, id, intendedOutcome: `Work ${name}` } };
      await notifyRun(run, async (_title, message) => { shown.push(message); }, async () => { throw new Error("no boss note"); }, async () => ({ ...decision, taskId: id }));
      const held = heldForAttention().some((row) => row.task === id);
      expect(readDomainRun(id)?.notified, name).toBe(true);
      expect(shown.length > 0 ? "notice" : held ? "hold" : "quiet", name).toBe(outcome);
    }
  });

  it("holds work for Flyd's attention when its note to the boss could not be delivered", async () => {
    const failed: DomainRun = { ...decisionRun(INTERNAL_DECISION), status: "failed" };
    await notifyRun(failed, async () => undefined, async () => ({ delivered: false, reason: "delivery_failed" as const }),
      (run, send) => decideRun(run, send, async () => JSON.stringify({ kind: "unclear", summary: "The run failed.", evidenceRefs: [] })));
    expect(readDomainRun("domain-cos-1")).toMatchObject({ status: "failed", notified: true });
    expect(heldForAttention()).toEqual([expect.objectContaining({ task: "domain-cos-1", label: "Add a turn-end guard" })]);
  });

  it("keeps a placeholder notification from George and records it", async () => {
    expect(await deliverNotification("Flyd", "Working on it")).toBe("placeholder");
    expect(readVerdicts().filter((verdict) => verdict.held && verdict.text === "Working on it")).toHaveLength(1);
  });

  it("withholds a relay that hands him an internal call and records the violation; a compliant reply is sent unchanged", () => {
    const held = screenOutgoing({ surface: "relay", source: "relay:interpretation", text: RETRY_OR_DROP });
    expect(held.send).toBe(false);
    expect(held.shortfalls.map((item) => item.requirement)).toEqual(["decisions_handled"]);
    const verdict = readVerdicts().find((item) => item.text === RETRY_OR_DROP);
    expect(verdict).toMatchObject({ held: true, surface: "relay", source: "relay:interpretation" });
    expect(verdict?.shortfalls.map((item) => item.requirement)).toEqual(["decisions_handled"]);

    // What it still catches from the relay path: machinery, placeholders.
    expect(screenOutgoing({ surface: "relay", source: "relay:staff", text: INTERNAL_DECISION }).shortfalls.map((item) => item.requirement).sort()).toEqual(["backstage_hidden", "decisions_handled"]);
    expect(screenOutgoing({ surface: "relay", source: "relay:staff", text: PLACEHOLDER }).send).toBe(false);

    const before = readVerdicts().length;
    for (const text of [GOOD, ...HIS_ASKS, "The capfive-intranet-map run failed twice, so I dropped it and queued a rebuild for tonight."]) {
      expect(screenOutgoing({ surface: "relay", source: "relay:staff", text }), text).toEqual({ send: true, shortfalls: [] });
    }
    expect(readVerdicts()).toHaveLength(before);
  });
});

describe("notifications", () => {
  it("never pass on a coding session idle at its prompt", async () => {
    expect(isIdleNotice("Claude", "Claude is waiting for your input")).toBe(true);
    expect(isIdleNotice("Claude: waiting on your input", "flyd-cos-voice")).toBe(true);
    expect(isIdleNotice("Claude", "Claude needs your permission to use Bash")).toBe(false);
    expect(isIdleNotice("Flyd", "The CapFive redirects are live.")).toBe(false);
    expect(isIdleNotice("Flyd", "The DreamHost invoice needs your attention")).toBe(false);
    expect(isIdleNotice("Agenda", "The crew is waiting for your input on the logo")).toBe(false);
    expect(isIdleNotice("Codex", "Codex needs your attention")).toBe(true);
    expect(await deliverNotification("Claude", "Claude is waiting for your input")).toBe("idle");
  });


  it("are one line, outcome first", () => {
    expect(notificationLine("Sir, done. The redirects are live on capfive.com. I also checked every old address and cleared the cache.")).toBe("The redirects are live on capfive.com. I also checked every old address and cleared the cache.");
    expect(notificationLine("Your 3pm with Sam moved. It is now 4:30 at the studio.")).toBe("Your 3pm with Sam moved. It is now 4:30 at the studio.");
    expect(notificationLine("Sir, done. The redirects are live on capfive.com. I also checked every old address on the member area, the login page and the deals pages, and cleared the cache twice.")).toBe("The redirects are live on capfive.com.");
    const long = notificationLine(`The Good Neighbours deploy is blocked because ${"the hosting provider keeps rejecting the key ".repeat(5)}and nothing else.`);
    expect(long.length).toBeLessThanOrEqual(NOTIFICATION_CHARS);
    expect(long.endsWith("…")).toBe(true);
    expect(long).not.toContain("\n");
    expect(notificationLine("- **Island fix** merged: https://github.com/GeorgeGally/flyd/pull/162")).toBe("Island fix merged: https://github.com/GeorgeGally/flyd/pull/162");
  });

  it("skip a placeholder opening for the sentence that says something", () => {
    expect(notificationLine("Looking into it. Your flight to Joburg moved to 14:20.")).toBe("Your flight to Joburg moved to 14:20.");
    expect(notificationLine("Sir, you're right. The CapFive redirects are live.")).toBe("The CapFive redirects are live.");
    expect(isPlaceholder(notificationLine("Looking into it. Still working on it."))).toBe(true);
  });
});

describe("the review pass", () => {
  let flydDir: string;
  let reviewDir: string;

  beforeEach(() => {
    flydDir = mkdtempSync(join(tmpdir(), "flyd-cos-home-"));
    reviewDir = join(flydDir, "self-review");
    mkdirSync(join(flydDir, "journal"), { recursive: true });
    mkdirSync(join(flydDir, "view", "asks"), { recursive: true });
    writeFileSync(join(flydDir, "journal", "2026-10-14.jsonl"), `${JSON.stringify({ id: "t1", at: "2026-10-14T08:00:00.000Z", user: "is dark mode done?", assistant: GOOD })}\n`);
    writeFileSync(join(flydDir, "view", "asks", "a1.json"), JSON.stringify({ id: "a1", at: "2026-10-14T08:10:00.000Z", text: "[Captain is replying from Flyd to ask:x]\n\nhow's the guard going?", answer: PLACEHOLDER, answeredAt: "2026-10-14T08:10:05.000Z" }));
    writeFileSync(join(flydDir, "view", "interpretations.json"), JSON.stringify({ k1: { text: INTERNAL_DECISION, at: "2026-10-14T08:20:00.000Z" } }));
  });

  afterEach(() => rmSync(flydDir, { recursive: true, force: true }));

  it("includes FirstMate launch attempts in the self-improvement evidence", () => {
    mkdirSync(reviewDir, { recursive: true });
    writeFileSync(join(reviewDir, "firstmate-session.jsonl"), `${JSON.stringify({ at: "2026-10-14T08:30:00.000Z", runtime: "claude", outcome: "usage_limited" })}\n`);
    expect(reviewEvidence("2026-10-01T00:00:00.000Z", reviewDir)).toContainEqual({
      id: "firstmate-session:2026-10-14T08:30:00.000Z:claude:usage_limited",
      kind: "domain",
      at: "2026-10-14T08:30:00.000Z",
      text: "FirstMate session launch via claude: usage_limited.",
    });
  });

  it("drops successful launches and collapses repeated launch failures", () => {
    mkdirSync(reviewDir, { recursive: true });
    writeFileSync(join(reviewDir, "firstmate-session.jsonl"), [
      { at: "2026-10-14T08:00:00.000Z", runtime: "claude", outcome: "started" },
      { at: "2026-10-14T08:10:00.000Z", runtime: "claude", outcome: "usage_limited" },
      { at: "2026-10-14T08:20:00.000Z", runtime: "claude", outcome: "usage_limited" },
    ].map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    const launched = reviewEvidence("2026-10-01T00:00:00.000Z", reviewDir).filter((item) => item.id.startsWith("firstmate-session:"));
    expect(launched).toEqual([{
      id: "firstmate-session:2026-10-14T08:20:00.000Z:claude:usage_limited",
      kind: "domain",
      at: "2026-10-14T08:20:00.000Z",
      text: "FirstMate session launch via claude: usage_limited (2 attempts).",
    }]);
  });

  it("labels notes FirstMate left unread as an unread-note delay, not a launch", () => {
    mkdirSync(reviewDir, { recursive: true });
    writeFileSync(join(reviewDir, "firstmate-session.jsonl"), [
      { at: "2026-10-14T08:10:00.000Z", kind: "unread_note", home: "/fm", notes: ["note-1"] },
      { at: "2026-10-14T08:20:00.000Z", kind: "unread_note", home: "/fm", notes: ["note-2", "note-3"] },
      { at: "2026-10-14T08:25:00.000Z", kind: "unread_note", home: "/fm", notes: ["note-1", "note-2"] },
    ].map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    const evidence = reviewEvidence("2026-10-01T00:00:00.000Z", reviewDir);
    expect(evidence.filter((item) => item.id.startsWith("firstmate-session:"))).toEqual([]);
    expect(evidence).toContainEqual({
      id: "firstmate-unread:2026-10-14T08:25:00.000Z",
      kind: "domain",
      at: "2026-10-14T08:25:00.000Z",
      text: "FirstMate left 3 of Flyd's notes unread for over 3 minutes.",
    });
  });

  it("says apart that relaunching for unread notes has backed off to its cap, without recounting them as unread", () => {
    mkdirSync(reviewDir, { recursive: true });
    writeFileSync(join(reviewDir, "firstmate-session.jsonl"), [
      { at: "2026-10-14T08:10:00.000Z", kind: "unread_note", home: "/fm", notes: ["view-note"] },
      { at: "2026-10-14T09:00:00.000Z", kind: "unread_relaunch_capped", home: "/fm", notes: ["view-note", "view-note-2"] },
    ].map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    const evidence = reviewEvidence("2026-10-01T00:00:00.000Z", reviewDir).filter((item) => item.id.startsWith("firstmate-"));
    expect(evidence).toEqual([
      { id: "firstmate-unread:2026-10-14T08:10:00.000Z", kind: "domain", at: "2026-10-14T08:10:00.000Z", text: "FirstMate left 1 of Flyd's note unread for over 3 minutes." },
      { id: "firstmate-relaunch-capped:2026-10-14T09:00:00.000Z", kind: "domain", at: "2026-10-14T09:00:00.000Z", text: "Relaunching FirstMate for 2 of Flyd's notes still unread has backed off to once every 30 minutes." },
    ]);
  });

  it("reviews each thing George was shown once and feeds the improver", async () => {
    const now = () => new Date("2026-10-14T09:00:00.000Z");
    const review = async (said: Parameters<typeof checkSaid>[0]) => checkSaid(said);
    const first = await runReplyReview({ flydDir, dir: reviewDir, now, review, rules: { banned: [] } });
    expect(first).toEqual({ status: "reviewed", reviewed: 3, shortfalls: 2 });
    const verdicts = readVerdicts(reviewDir);
    expect(verdicts.find((verdict) => verdict.source === "journal:t1")?.shortfalls).toEqual([]);
    expect(verdicts.find((verdict) => verdict.source === "ask:a1")).toMatchObject({ asked: "how's the guard going?", shortfalls: [{ requirement: "real_status", quote: PLACEHOLDER }] });
    expect(await runReplyReview({ flydDir, dir: reviewDir, now, review, rules: { banned: [] } })).toEqual({ status: "reviewed", reviewed: 0, shortfalls: 0 });

    const evidence = reviewEvidence("2026-10-01T00:00:00.000Z", reviewDir);
    expect(evidence.map((item) => item.id.split(":")[1]).sort()).toEqual(["backstage_hidden", "decisions_handled", "real_status"]);
    expect(evidence.find((item) => item.id.startsWith("review:decisions_handled:"))?.text).toContain(INTERNAL_DECISION);
    const gathered = gatherEvidence({ flydDir, now: now() });
    expect(gathered.filter((item) => item.kind === "review")).toHaveLength(3);

    const card = scorecard({ dir: reviewDir, now: now() });
    expect(card).toContain("1 of 3 things you were shown met the standard (33%)");
    expect(card).toContain("Real status, never a placeholder · 1");
    expect(card.split("\n").length).toBeLessThan(16);
  });

  it("never sends window answers, agenda results or notifications to Jev, whose tools are not recorded", async () => {
    const briefing = "Nothing urgent: Sarah confirmed Thursday at 7; the R4,000 venue deposit is due Friday.";
    writeFileSync(join(flydDir, "view", "asks", "a1.json"), JSON.stringify({ id: "a1", at: "2026-10-14T08:10:00.000Z", text: "anything I should know?", answer: briefing, answeredAt: "2026-10-14T08:10:05.000Z" }));
    writeFileSync(join(flydDir, "inbox.jsonl"), `${JSON.stringify({ id: "r1", itemId: "i1", at: "2026-10-14T08:30:00.000Z", task: "Morning briefing", status: "ok", result: `${briefing} Enjoy the day.` })}\n`);
    mkdirSync(reviewDir, { recursive: true });
    writeFileSync(join(reviewDir, "said.jsonl"), `${JSON.stringify({ at: "2026-10-14T08:40:00.000Z", surface: "notification", source: "notification", text: "Sarah confirmed Thursday at 7." })}\n`);
    writeFileSync(join(flydDir, "view", "interpretations.json"), "{}");
    const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
    const previous = process.env.FLYD_SELF_REVIEW_JEV;
    process.env.FLYD_SELF_REVIEW_JEV = "1";
    try {
      const review = (said: Parameters<typeof checkSaid>[0], rules: { banned: string[] }) => reviewSaid(said, { rules, apiKey: "test", fetchFn: jev({ cos_outcome_first: 0.96 }, sink) });
      const result = await runReplyReview({ flydDir, dir: reviewDir, now: () => new Date("2026-10-14T09:00:00.000Z"), review, rules: { banned: [] } });
      expect(result.reviewed).toBe(4);
    } finally {
      if (previous === undefined) delete process.env.FLYD_SELF_REVIEW_JEV;
      else process.env.FLYD_SELF_REVIEW_JEV = previous;
    }
    expect(sink.map((request) => request.state.text)).toEqual([GOOD]);
  });
});


it("lets ordinary conversation acknowledge a feeling without turning it into a work outcome", async () => {
  expect(checkSaid({ surface: "chat", interactionClass: "conversation", text: "Of course you're exhausted. That was a rough evening.", asked: "I'm exhausted tonight." })).toEqual([]);
});

it("keeps conversation local when source provenance is unknown", async () => {
  const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
  expect(await reviewSaid({ surface: "chat", interactionClass: "conversation", text: "That sounds exhausting.", toolsUnknown: true }, { apiKey: "test", fetchFn: jev({}, sink) })).toEqual([]);
  expect(sink).toEqual([]);
  expect(checkSaid({ surface: "chat", interactionClass: "conversation", text: "I asked the Council whether you should rest." }).map((item) => item.requirement)).toContain("backstage_hidden");
});

it("uses only existing voice judgment for conversation, without transmitting evidence references", async () => {
  const before = process.env.FLYD_SELF_REVIEW_JEV;
  process.env.FLYD_SELF_REVIEW_JEV = "1";
  try {
    const sink: Array<{ state: Record<string, unknown>; questions: Record<string, unknown> }> = [];
    expect(await reviewSaid({ surface: "chat", interactionClass: "conversation", text: "That sounds exhausting.", evidenceRefs: ["private:source"], taskState: "none" }, { apiKey: "test", fetchFn: jev({}, sink) })).toEqual([]);
    expect(sink).toHaveLength(1);
    expect(Object.keys(sink[0]!.questions)).toEqual(["cos_off_voice"]);
    expect(sink[0]!.state).toEqual({ text: "That sounds exhausting.", surface: "chat", george_said: "" });
  } finally {
    if (before === undefined) delete process.env.FLYD_SELF_REVIEW_JEV;
    else process.env.FLYD_SELF_REVIEW_JEV = before;
  }
});


it("retains interaction and unknown-source restrictions through the existing review store", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flyd-review-context-"));
  try {
    const said = { surface: "chat", interactionClass: "conversation", text: "Some evenings take more out of you than others.", toolsUnknown: true, taskState: "none", evidenceRefs: ["source:test"] } as const;
    noteSaid({ ...said, evidenceRefs: [...said.evidenceRefs] }, dir);
    const collected = collectSaid({ flydDir: dir, dir, since: "2000-01-01T00:00:00.000Z" });
    expect(collected).toHaveLength(1);
    expect(collected[0]).toMatchObject(said);
    await runReplyReview({ flydDir: dir, dir, rules: { banned: [] }, review: async (input) => {
      expect(input).toMatchObject(said);
      return [];
    } });
    expect(readVerdicts(dir)[0]).toMatchObject({ interactionClass: "conversation", taskState: "none", evidenceRefs: ["source:test"] });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

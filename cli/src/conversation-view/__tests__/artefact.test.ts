import { parseExecutiveDecision } from "../../intelligence/executive/decision-step.js";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ArtefactVoice, voiceKey } from "../artefact-voice.js";
import { semanticObjectFromShow } from "../semantic.js";
import { readyItems,
  ArtefactFeed, composeArtefact, enrichFleet, fleetCounts, heldItems, holdReason, isCurrentDecision, landedByDay, memoryHighlights, newsHighlights, parseBacklog, parseBearings,
  pickShots, plainStep, readyStatus, statusNote, tasteHighlights, decisionChoices, plainQuestion, recommendedChoice, withVoice, deviceOf, recentlyFinished, landedRows, referencedDirs,
  callItems, doneItems, underwayItems, namedShotIn, workerStarted, weekLandedRows, fleetReadTimeout, labPreviews, holdDecisions, decisionProgress, reviewLinks, proseLinks, type FleetArtefact,
} from "../artefact.js";
import { firstmateChangesFromFleet, projectFleetDecisions } from "../artefact.js";
import { ProjectUrls } from "../project-urls.js";
import { BoardShots, LIESEL_TAILNET_ORIGIN, captureArgs, lieselBoardKey, lieselPublicOrigin, publicBoardUrl } from "../board-shots.js";
import type { ExecutiveDecisionRecord } from "../../intelligence/executive/decision-step.js";

const BEARINGS = {
  schema: "fm-bearings.v1",
  generated: "2026-10-09T10:56:01Z",
  decisions_open: [{ id: "jev", summary: "Review the Jev decision log: keep or remove it?" }],
  in_flight: [
    { id: "a", state: "working", repo: "flyd", name: "Artefact mode must always show something real", doing: "harness busy (claude-hook)" },
    { id: "b", state: "done", repo: "flyd", name: "Flyd: island filter", doing: "run passed: PR open (publication/CI verification skipped) · run: 01M4G6ETGYAW3BBCHE08D3CKM…" },
    { id: "c", state: "done", repo: "flyd", name: "Refresh the PR branches", doing: "76 MERGED green https://github.com/GeorgeGally/flyd/pull/76" },
    { id: "d", state: "failed", repo: "gnm", name: "Admin redesign", doing: "run failed · run: 01M4FXNW61Q43HXE710WXSB279" },
  ],
  landed: [{ id: "flyd-show-mode", what: "Flyd: visual show mode", artifact: "https://github.com/GeorgeGally/flyd/pull/79" }],
  gates: [{ id: "flyd-icon-led", title: "Add a subtle flat green light to the Flyd icon", blocked_by: "-" }],
  recorded_prs: [{ id: "b", url: "https://github.com/GeorgeGally/flyd/pull/70" }],
};

describe("parseBearings", () => {
  it("maps firstmate's snapshot to calls, live, ready, landed, held and next, said plainly", () => {
    const fleet = parseBearings(BEARINGS);
    expect(fleet.generated).toBe("2026-10-09T10:56:01Z");
    expect(fleet.unavailable).toBeUndefined();
    expect(fleet.calls).toEqual([{ label: "Review the Jev decision log: keep or remove it?", task: "jev" }]);
    expect(fleet.live).toEqual([{ label: "Artefact mode must always show something real", task: "a", detail: "Under way", repo: "flyd" }]);
    expect(fleet.ready).toEqual([{
      label: "Flyd: island filter", task: "b", detail: "Ready to land; its checks passed", repo: "flyd", url: "https://github.com/GeorgeGally/flyd/pull/70", status: "PR open",
    }]);
    expect(fleet.landed).toEqual([
      { label: "Refresh the PR branches", task: "c", detail: "#76 merged green", repo: "flyd", url: "https://github.com/GeorgeGally/flyd/pull/76", status: "merged" },
      { label: "Flyd: visual show mode", task: "flyd-show-mode", repo: "flyd", url: "https://github.com/GeorgeGally/flyd/pull/79", status: "landed" },
    ]);
    expect(fleet.held).toEqual([{ label: "Admin redesign", task: "d", detail: "Hit a snag", repo: "gnm", status: "failed" }]);
    expect(fleet.next).toEqual([{ label: "Add a subtle flat green light to the Flyd icon", task: "flyd-icon-led", status: "queued" }]);
    // The failed job is the staff's to repair (Flyd chases it), never a count on his screen.
    expect(fleetCounts(fleet)).toEqual({ call: 1, live: 1, ready: 1, landed: 2, waiting: 0, next: 1 });
  });

  it("opens the held-up figure on exactly the rows it counts: failed and silent work stays Flyd's", () => {
    const fleet = {
      calls: [], live: [], ready: [], landed: [], next: [],
      held: [
        { label: "Admin redesign", task: "a", status: "failed" },
        { label: "Footer links", task: "b", status: "no word" },
        { label: "Island filter", task: "c", status: "blocked" },
      ],
    };
    const held = heldItems(fleet);
    expect(held.map((item) => item.task)).toEqual(["c"]);
    expect(fleetCounts(fleet).waiting).toBe(held.length);
  });

  it("says firstmate's run notes in plain words", () => {
    expect(plainStep("harness state unavailable (unknown missing)")).toBe("Under way");
    expect(plainStep("ready in branch fm/capfive-lab")).toBe("Ready to land");
    expect(plainStep("PR https://github.com/GeorgeGally/capfive/pull/3 rebased onto main and pushed; mergeable; …")).toBe("PR #3 rebased onto main and pushed; mergeable…");
    expect(plainStep("76 MERGED green https://github.com/GeorgeGally/flyd/pull/76 | 71 MERGED green https://gith…")).toBe("#76 merged green; #71 merged green…");
    expect(readyStatus("PR https://github.com/x/y/pull/53 checks green")).toBe("checks green");
    expect(readyStatus("branch fm/x (commit d61805e0c) replaces deal auto-load")).toBe("on its branch");
  });

  it("turns a worker's status line into one sentence without file paths", () => {
    const line = "paused [at=1791595000]: captain review done (first-person paragraphs); screenshot /private/tmp/x/card.jpg; waiting on captain";
    expect(statusNote(line)).toBe("Captain review done (first-person paragraphs); waiting on captain");
    expect(statusNote(`working: ${"word ".repeat(60)}`).length).toBeLessThanOrEqual(180);
  });

  it("says plainly when the snapshot is not the expected shape", () => {
    expect(parseBearings({ schema: "something-else" }).unavailable).toContain("something-else");
    expect(parseBearings("not json").unavailable).toBeTruthy();
  });
});

describe("the decision-backed fleet projection", () => {
  const decision = (overrides: Partial<ExecutiveDecisionRecord>): ExecutiveDecisionRecord => {
    const parsed = parseExecutiveDecision({
    schema: "flyd.executive-decision.v1",
    decisionId: "decision-1",
    sourceId: "firstmate.change",
    sourceEventId: "event-1",
    disposition: "backstage",
    reason: "routine work stays backstage",
    summary: "Routine work",
    evidenceRefs: [],
    verification: { status: "unknown", evidenceRefs: [] },
    show: false,
    notify: false,
    createdAt: "2026-10-21T00:00:00.000Z",
    ...overrides,
   });
    if (!parsed) throw new Error("Invalid executive fixture");
    return parsed;
  };

  it("carries a recorded pull request into the finished change so it can be verified", () => {
    const fleet = parseBearings({ in_flight: [{ id: "t1", state: "done", name: "Island fix", doing: "finished and merged" }], recorded_prs: [{ id: "t1", url: "https://github.com/o/r/pull/9" }] });
    expect(firstmateChangesFromFleet(fleet).find((change) => change.taskId === "t1")).toMatchObject({ kind: "fleet_state", detail: "finished and merged\nhttps://github.com/o/r/pull/9" });
  });

  it("keeps a finished row's own label and detail, never the notification line or its link", () => {
    const fleet = parseBearings({ in_flight: [{ id: "t1", state: "done", name: "Island fix", doing: "finished and merged" }], recorded_prs: [{ id: "t1", url: "https://github.com/o/r/pull/9" }] });
    const line = "Done: Keep the island quiet. https://github.com/o/r/pull/9";
    const row = fleet.landed.find((item) => item.task === "t1")!;
    const projected = projectFleetDecisions(fleet, [decision({ taskId: "t1", disposition: "handle_internally", summary: line, delivery: { line, checked: true, url: "https://github.com/o/r/pull/9" }, verification: { status: "verified", evidenceRefs: ["https://github.com/o/r/pull/9"] }, show: true, notify: true })]);
    const shown = [...projected.ready, ...projected.landed].find((item) => item.task === "t1")!;
    expect([shown.label, shown.detail, shown.status]).toEqual([row.label, row.detail, "verified"]);
  });

  it("puts a George choice raised only by a work row's state in front of him", () => {
    const fleet = parseBearings({ in_flight: [{ id: "gnm-9", state: "unknown", name: "Release gate", doing: "ship it today, or hold it for review?" }] });
    const asked = projectFleetDecisions(fleet, [decision({ taskId: "gnm-9", disposition: "ask_george", question: "Ship it today, or hold it for review?", options: ["ship it today", "hold it for review"], recommendation: { option: "hold it for review", rationale: "It has not been reviewed." }, show: true, notify: true })]);
    expect(asked.calls).toEqual([expect.objectContaining({ task: "gnm-9", status: "Needs your choice", question: "Ship it today, or hold it for review?", choices: ["ship it today", "hold it for review"] })]);
    expect(fleetCounts(asked).call).toBe(1);
    expect(asked.held).toEqual([]);
  });

  it("keeps Firstmate's own open decision a call when the model's rewrite is not grounded", () => {
    const fleet = parseBearings({ decisions_open: [{ id: "cap5-lab", summary: "Captain picks the direction for the lab" }] });
    expect(projectFleetDecisions(fleet, []).calls).toEqual([expect.objectContaining({ task: "cap5-lab", label: "Captain picks the direction for the lab" })]);
    const ungrounded = decision({ taskId: "cap5-lab", reason: "question or alternatives were not grounded in source evidence", summary: "A direction is needed", show: false });
    const asked = projectFleetDecisions(fleet, [ungrounded]);
    // Its own summary asks him, in Firstmate's words, with no executive decision to answer.
    expect(asked.calls).toEqual([expect.objectContaining({ task: "cap5-lab", label: "Captain picks the direction for the lab" })]);
    expect(asked.calls[0]!.executiveDecisionId).toBeUndefined();
    expect(fleetCounts(asked).call).toBe(1);
  });

  it("keeps a row's own parsed choices when the executive decision grounds none, and never shows a placeholder as a recommendation", () => {
    const fleet = parseBearings({ in_flight: [{ id: "gnm-9", state: "unknown", name: "Release gate", doing: "ship it today, or hold it for review?" }] });
    const withChoices = { ...fleet, calls: [{ label: "Release gate", task: "gnm-9", status: "needs attention", choices: ["ship it today", "hold it for review"] }] };
    const asked = projectFleetDecisions(withChoices, [decision({ taskId: "gnm-9", disposition: "ask_george", question: "Ship it today, or hold it for review?", options: [], recommendation: { rationale: "I recommend clarifying the alternatives before acting." }, show: true, notify: true })]);
    expect(asked.calls).toEqual([expect.objectContaining({ task: "gnm-9", choices: ["ship it today", "hold it for review"] })]);
    expect(asked.calls[0]!.recommendation).toBeUndefined();
    expect(asked.calls[0]!.detail).toBeUndefined();
  });

  it("projects only George decisions and independently verified results", () => {
    const fleet = parseBearings({
      decisions_open: [{ id: "choice", summary: "Review options" }],
      in_flight: [
        { id: "working", state: "working", name: "Worker is rebuilding it", doing: "compiling project" },
        { id: "paused", state: "paused", name: "Paused check", doing: "Paused [at=1792311581]: driving no-mistakes run 01M56X1VHPRFDXWTHCZVTG38VZ" },
        { id: "result", state: "done", name: "Review complete", doing: "Requested tests passed" },
      ],
    });
    const withFailure = parseBearings({ in_flight: [{ id: "broken", state: "failed", name: "Admin redesign", doing: "Exit 1 in run 01M56X1VHPRFDXWTHCZVTG38VZ" }] });
    expect(projectFleetDecisions(withFailure, [decision({ taskId: "broken", disposition: "backstage", summary: "Handed back" })]).held)
      .toEqual([expect.objectContaining({ task: "broken", label: "Admin redesign", status: "failed", detail: undefined })]);
    expect(projectFleetDecisions(withFailure, [], [{ label: "Add a turn-end guard", task: "domain-1", status: "needs attention" }]).held.map((row) => row.status))
      .toEqual(["failed", "needs attention"]);
    // A held run that already finished is done work under its own result, never a call on him.
    const finished = projectFleetDecisions(withFailure, [], [{ label: "Merged: blocked reasons now come from the run's evidence.", task: "domain-2", status: "landed" }]);
    expect(finished.held.map((row) => row.task)).toEqual(["broken"]);
    expect(finished.landed.map((row) => row.label)).toEqual(["Merged: blocked reasons now come from the run's evidence."]);
    const publicFleet = projectFleetDecisions(fleet, [
      decision({ taskId: "choice", disposition: "ask_george", question: "Close it or add the tools?", options: ["close it", "add the tools"], recommendation: { option: "add the tools", rationale: "They remain required." }, show: true, notify: true }),
      decision({ taskId: "paused", disposition: "backstage", summary: "Worker paused", show: false }),
      decision({ taskId: "working", disposition: "backstage", summary: "Worker compiling", show: false }),
      decision({ taskId: "result", disposition: "handle_internally", summary: "Requested tests passed", verification: { status: "verified", evidenceRefs: ["receipt:test-run"] }, show: true }),
    ]);

    expect(publicFleet.calls).toEqual([expect.objectContaining({ task: "choice", question: "Close it or add the tools?", choices: ["close it", "add the tools"] })]);
    expect(publicFleet.landed).toEqual([expect.objectContaining({ task: "result", label: "Requested tests passed", status: "verified" })]);
    // Work moving is shown as it was read: the executive's say is over notifying, never over what is happening.
    expect(publicFleet.live).toEqual([expect.objectContaining({ task: "working", label: "Worker is rebuilding it" })]);
    // The verified result is done work in its own place, not shown a second time as waiting to land.
    expect(publicFleet.ready).toEqual([]);
    // Paused is lifecycle: the executive keeps it quiet, not hidden, and no row carries the run's machinery.
    expect(publicFleet.held).toEqual([expect.objectContaining({ task: "paused", status: "paused", detail: undefined })]);
    expect(publicFleet.next).toEqual([]);
    expect(JSON.stringify(publicFleet)).not.toMatch(/Paused \[at=|no-mistakes run|Exit 1/i);
  });

  it("shows work moving, paused and finished without any executive decision letting it", () => {
    const fleet = parseBearings({ in_flight: [
      { id: "w", state: "working", name: "Rebuild", doing: "harness busy (claude-hook)" },
      { id: "p", state: "paused", name: "Waiting on a render", doing: "Rendering overnight" },
      { id: "u", state: "unknown", name: "Deploying", doing: "paused [at=1793964683]: deploy running in background" },
      { id: "lab", state: "done", name: "Five versions", doing: "lab ready" },
      { id: "gone", state: "unknown", name: "Autoplay try", doing: "done [at=1793966118]: ready in branch fm/try" },
      { id: "quiet", state: "unknown", name: "Lost worker", doing: "backend target gone" },
      { id: "scout", state: "done", kind: "scout", name: "The findings", doing: "report written" },
    ] });
    const routine = ["w", "p", "u", "lab", "gone", "quiet", "scout"].map((taskId) => decision({ taskId, disposition: "backstage", summary: "Routine", show: false }));
    const shown = projectFleetDecisions(fleet, routine);
    expect(shown.live.map((row) => row.task)).toEqual(["w"]);
    expect(shown.held.map((row) => [row.task, row.status])).toEqual([["p", "paused"], ["u", "paused"]]);
    expect(shown.held[1]!.detail).toBeUndefined();
    expect(shown.ready.map((row) => row.task)).toEqual(["lab", "gone", "scout"]);
    const counts = fleetCounts(shown);
    expect([counts.live, counts.ready, counts.waiting]).toEqual([1, 3, 2]);
    expect(readyItems(shown).map((row) => row.task)).toEqual(expect.arrayContaining(["lab", "gone", "scout"]));
  });

  it("keeps lifecycle rows when the same task has an open call", () => {
    const fleet = parseBearings({ decisions_open: [{ id: "w", summary: "Choose" }], in_flight: [{ id: "w", state: "working", name: "Building" }] });
    const projected = projectFleetDecisions(fleet, []);
    expect(projected.calls.map((row) => row.task)).toContain("w");
    expect(projected.live.map((row) => row.task)).toContain("w");
  });

  it("says where a working row stands from the worker's own last line", () => {
    const fleet = parseBearings({ in_flight: [{ id: "w", state: "working", name: "Rebuild", doing: "harness busy (claude-hook)" }] });
    const enriched = enrichFleet(fleet, new Map(), new Map([["w", { note: "Fixing the header" }]]));
    expect(enriched.live[0]!.detail).toBe("Fixing the header");
  });

  it("shows merged and landed work as it was read when no executive decision verified it, without notifying", () => {
    const fleet = parseBearings({
      in_flight: [{ id: "merged", state: "done", name: "Fix the login redirect", doing: "PR #3 merged" }],
      landed: [{ id: "shipped", what: "The gallery is live", artifact: "https://github.com/example/flyd/pull/9" }],
    });
    const read = fleet.landed.map((row) => row.task);
    expect(read).toEqual(expect.arrayContaining(["merged", "shipped"]));
    const unverified = projectFleetDecisions(fleet, []);
    expect(unverified.landed.map((row) => row.task)).toEqual(read);
    expect(unverified.landed.some((row) => row.notable)).toBe(false);
    expect(fleetCounts(unverified).landed).toBe(read.length);
  });

  it("dates verified finished work by its own report time, else by when Flyd verified it, never inventing one", () => {
    const fleet = parseBearings({ in_flight: [{ id: "result", state: "done", name: "Review complete", doing: "Requested tests passed" }] });
    const verified = decision({ taskId: "result", disposition: "handle_internally", summary: "Requested tests passed", verification: { status: "verified", evidenceRefs: ["receipt:test-run"] }, show: true, createdAt: "2026-10-22T08:30:00.000Z" });
    const undated = projectFleetDecisions(fleet, [verified]);
    expect(undated.landed[0]!.at).toBe("2026-10-22T08:30:00.000Z");
    const reported = { ...fleet, landed: fleet.landed.map((row) => ({ ...row, at: "2026-10-21T10:00:00.000Z" })), ready: fleet.ready.map((row) => ({ ...row, at: "2026-10-21T10:00:00.000Z" })) };
    expect(projectFleetDecisions(reported, [verified]).landed[0]!.at).toBe("2026-10-21T10:00:00.000Z");
  });
});

describe("what needs him", () => {
  const NOW = Date.parse("2026-10-17T03:00:00Z");
  const fleet = parseBearings({ decisions_open: [
    { id: "fm-handover", summary: "Smoother handover between firstmate sessions" },
    { id: "read-me", summary: "Flyd: what the 3 new commits do (artefact ready to read): Read: what they do" },
    { id: "report", summary: "Flyd: five deep ways to get smarter (report + artefact): Read: five ways" },
    { id: "remind", summary: "Remind captain this afternoon: finish the lab" },
    { id: "pick", summary: "Pick a look" },
  ] });
  const hold = "Captain picks: 1 Evergreen, 2 Fairy-light";
  const backlog = parseBacklog(`- [ ] pick - Pick a look (hold: fm-hold-v1:${Buffer.from(hold).toString("base64")})`);

  it("drops reads, reports, reminders and holds nobody ever reported, which are not decisions", () => {
    const calls = enrichFleet(fleet, backlog, new Map(), NOW).calls.map((row) => row.task);
    expect(calls).not.toContain("read-me");
    expect(calls).not.toContain("report");
    expect(calls).not.toContain("remind");
    // No report time, no backlog date and nothing to answer: not a call, not kept.
    expect(calls).not.toContain("fm-handover");
    expect(calls).toEqual(["pick"]);
  });
  it("drops a call with no time at all unless it has options to answer", () => {
    expect(isCurrentDecision({ label: "No word on it" }, NOW)).toBe(false);
    expect(isCurrentDecision({ label: "No word on it", choices: ["Keep", "Remove"] }, NOW)).toBe(true);
  });
  it("drops an old hold after three days, whether or not it has options", () => {
    const old = { at: "2026-10-11T02:44:00Z" };
    const extras = new Map([["fm-handover", old], ["pick", old]]);
    const calls = enrichFleet(fleet, backlog, extras, NOW).calls.map((row) => row.task);
    expect(calls).toEqual([]);
  });
  it("keeps a recent hold with nothing to answer", () => {
    const extras = new Map([["fm-handover", { at: "2026-10-16T02:44:00Z" }]]);
    expect(enrichFleet(fleet, backlog, extras, NOW).calls.map((row) => row.task)).toContain("fm-handover");
  });
  it("gives a call that points at a design lab every candidate as a preview the view can load", () => {
    const lab = parseBearings({ decisions_open: [{ id: "new-direction", summary: "Which /new version to build?" }] });
    const pointing = parseBacklog([
      "- [ ] new-direction - Build the /new page (since: 2026-10-16) (hold: fm-hold-v1:V2 or V10?)",
      "  Contact sheet: data/obj0-new-lab-r2/contact-sheet.png",
    ].join("\n"));
    const extras = new Map([["obj0-new-lab-r2", {
      at: "2026-10-16T02:44:00Z",
      shots: ["shots/v2-desktop.png", "shots/v2-phone.png", "shots/v10-desktop.png", "shots/v10-phone.png"],
      previews: [
        { label: "V2 · Live page", image: "shots/v2-desktop.png", phone: "shots/v2-phone.png" },
        { label: "V10 · Edit the page", image: "shots/v10-desktop.png", phone: "shots/v10-phone.png" },
      ],
    }]]);
    const [call] = callItems(enrichFleet(lab, pointing, extras, NOW));
    expect(call!.previews).toEqual([
      { label: "V2 · Live page", image: "/api/artefact-shot?task=obj0-new-lab-r2&file=shots%2Fv2-desktop.png", phone: "/api/artefact-shot?task=obj0-new-lab-r2&file=shots%2Fv2-phone.png" },
      { label: "V10 · Edit the page", image: "/api/artefact-shot?task=obj0-new-lab-r2&file=shots%2Fv10-desktop.png", phone: "/api/artefact-shot?task=obj0-new-lab-r2&file=shots%2Fv10-phone.png" },
    ]);
  });
});

describe("the backlog", () => {
  it("keeps the earlier design question answerable beside active Christmas work, without turning a scout report into a new design awaiting landing", () => {
    const question = "Picks the direction (board http://127.0.0.1:4387/session/review): 1 Evergreen luxe (recommended after round 1: green plus luxury), 2 Fairy-light night, 3 Red letter day, 4 Christmas in the tropics, 5 Christmas card, or a mix.";
    const entries = parseBacklog([
      `- [ ] visuals - Choose a Christmas look (repo: good_neighbours) (hold: fm-hold-v1:${Buffer.from(question).toString("base64")})`,
      "- [ ] preview - Find the new Good Neighbours design (repo: good_neighbours) (kind: scout)",
      "- [ ] edits - Good Neighbours Christmas: live edits (repo: good_neighbours)",
      "  Christmas market at Block42, Nuanu, christmas-2026. Preview http://127.0.0.1:8097/ has local edits newer than merged work.",
      "- [x] interface - Christmas site interface (repo: good_neighbours) (merged 2026-10-10)",
    ].join("\n"));
    const fleet = enrichFleet(parseBearings({ decisions_open: [{ id: "visuals", summary: "Pick a look" }], in_flight: [{ id: "preview", name: "Find the new Good Neighbours design", repo: "good_neighbours", kind: "scout", state: "done", doing: "new design is draft PR" }] }), entries);
    expect(fleet.calls).toHaveLength(1);
    expect(fleet.calls[0]!.context).toContain("Block42, Nuanu");
    const busy = enrichFleet(parseBearings({ decisions_open: [{ id: "visuals", summary: "Pick a look" }] }), entries, new Map([["edits", { note: "Recolouring the header" }]]));
    expect(busy.calls[0]!.context).toBe(fleet.calls[0]!.context);
    expect(fleet.ready[0]!.status).toBe("report available");
    // A finished report counts as finished work; it reads as a report, never as a design to land.
    expect(fleetCounts(fleet).ready).toBe(1);
    const { unsaid } = withVoice(fleet, () => undefined);
    expect(unsaid.find((row) => row.kind === "report available")!.context).toContain("newer than merged work");
    const items = composeArtefact({ fleet, memories: [], news: [], taste: [] });
    expect(items[0]!.decision).toEqual({ task: "visuals", title: "Choose a Christmas look", question, choices: ["Evergreen luxe", "Fairy-light night", "Red letter day", "Christmas in the tropics", "Christmas card"], recommended: "Evergreen luxe" });
    // The question leads in plain words, the options left to the buttons; the work it is about sits under it.
    expect(items[0]!.headline).toBe("Picks the direction");
    expect(items[0]!.detail).toBe("Choose a Christmas look");
    expect(items[0]!.links).toEqual([{ label: "Open design review", url: "http://127.0.0.1:4387/session/review" }]);
    expect(items[1]!.kind).toBe("news");
    expect(decisionChoices("Choose one of five directions")).toEqual([]);
  });
  it("puts a hold's question to him in plain words, with the option it recommends", () => {
    const hold = "Captain picks the Christmas direction for the site from the lab (board http://127.0.0.1:4387/session/a4f0, report data/gnm-christmas-lab/report.md): 1 Evergreen luxe (recommended after round 1: green plus boutique-fair luxury), 2 Fairy-light night, 3 Red letter day, or a mix.";
    expect(plainQuestion(hold)).toBe("Pick the Christmas direction for the site from the lab");
    expect(recommendedChoice(hold)).toBe("Evergreen luxe");
    expect(plainQuestion("Captain chooses: 1 A, 2 B")).toBe("Choose");
    expect(recommendedChoice("1 A, 2 B")).toBeUndefined();
  });
  const BACKLOG = [
    "## In flight",
    "- [ ] jev - Review the Jev decision log: did Jev change or improve firstmate decisions? keep or remove the rule (kind: task) (since 2026-09-25) (hold: Review after ~20 real decisions; captain decides keep or remove) (hold-kind: captain)",
    "- [ ] a - Artefact mode must always show something real, with screenshots and graphs from every task (repo: flyd) (kind: ship)",
    "## Done",
    "- [x] flyd-show-mode - Flyd: visual show mode https://github.com/GeorgeGally/flyd/pull/79 (repo: flyd) (kind: ship) (merged 2026-10-09)",
    "- [x] old - Something long ago (done 2026-09-01)",
  ].join("\n");

  it("reads full titles, a hold's ask and finish days by task id", () => {
    const entries = parseBacklog(BACKLOG);
    expect(entries.get("jev")).toEqual({
      title: "Review the Jev decision log: did Jev change or improve firstmate decisions? keep or remove the rule",
      hold: "Review after ~20 real decisions; captain decides keep or remove",
      since: "2026-09-25",
    });
    expect(entries.get("flyd-show-mode")).toEqual({ title: "Flyd: visual show mode", url: "https://github.com/GeorgeGally/flyd/pull/79", repo: "flyd", finished: "2026-10-09", closed: true });
  });

  it("says bearings' shortened lines whole and puts the ask under a call", () => {
    const fleet = parseBearings({
      ...BEARINGS,
      decisions_open: [{ id: "jev", summary: "Review the Jev decision log: did Jev change or improve firstmate decisions? keep or remove th…" }],
      in_flight: [{ id: "a", state: "working", repo: "flyd", name: "Artefact mode must always show something real, with screen…", doing: "harness busy" }],
    });
    const extras = new Map([["a", { at: "2026-10-10T01:00:00.000Z", shots: ["shots/after.png"] }], ["jev", { at: "2026-10-16T01:00:00.000Z" }]]);
    const whole = enrichFleet(fleet, parseBacklog(BACKLOG), extras, Date.parse("2026-10-17T00:00:00Z"));
    expect(whole.calls[0]).toMatchObject({
      label: "Review the Jev decision log: did Jev change or improve firstmate decisions? keep or remove the rule",
      detail: "Review after ~20 real decisions; captain decides keep or remove",
    });
    expect(whole.live[0]).toMatchObject({
      label: "Artefact mode must always show something real, with screenshots and graphs from every task",
      at: "2026-10-10T01:00:00.000Z",
      shots: ["shots/after.png"],
    });
  });

  it("counts what landed on each of the last seven days", () => {
    const days = landedByDay(parseBacklog(BACKLOG), Date.parse("2026-10-10T12:00:00Z"));
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toEqual({ day: "2026-10-10", count: 0 });
    expect(days.find((day) => day.day === "2026-10-09")).toEqual({ day: "2026-10-09", count: 1 });
  });

  it("gives the week's figure every piece of work behind it, uncapped, and none outside the week", () => {
    const rows = weekLandedRows(parseBacklog(BACKLOG), Date.parse("2026-10-10T12:00:00Z"));
    expect(rows).toEqual([{ label: "Flyd: visual show mode", task: "flyd-show-mode", status: "landed", at: "2026-10-09", url: "https://github.com/GeorgeGally/flyd/pull/79", repo: "flyd" }]);
    expect(weekLandedRows(parseBacklog(BACKLOG), Date.parse("2026-10-20T12:00:00Z"))).toEqual([]);
  });

  it("says a captain hold's encoded reason in plain words, never the marker", () => {
    expect(holdReason("fm-hold-v1:Q2FwdGFpbiBwaWNrcyB0aGUgQ2hyaXN0bWFz")).toBe("Captain picks the Christmas");
    expect(holdReason("fm-hold-v1:not base64!")).toBe("");
    expect(holdReason("fm-hold-v1://79")).toBe("");
    expect(holdReason("waiting on the captain")).toBe("waiting on the captain");
    const entries = parseBacklog("- [ ] gnm-lab - Christmas lab direction (hold: fm-hold-v1:Q2FwdGFpbiBwaWNrcyB0aGUgQ2hyaXN0bWFz)\n- [ ] bad - Broken hold (hold: fm-hold-v1:%%%)");
    expect(entries.get("gnm-lab")).toEqual({ title: "Christmas lab direction", hold: "Captain picks the Christmas" });
    expect(entries.get("bad")).toEqual({ title: "Broken hold" });
  });

  it("judges a lab on its review set alone, every version in order, and never shows the same picture twice", () => {
    expect(pickShots([
      { path: "shots/desk-v5.png", mtime: 20, size: 400_000 },
      { path: "review/v10-extra-desktop.png", mtime: 1, size: 400_000 },
      { path: "review/v2-front-page-desktop.png", mtime: 1, size: 400_000 },
      { path: "review/v1-title-card-phone.png", mtime: 1, size: 300_000 },
      { path: "review/v1-title-card-desktop.png", mtime: 1, size: 400_000 },
    ])).toEqual(["review/v1-title-card-desktop.png", "review/v1-title-card-phone.png", "review/v2-front-page-desktop.png", "review/v10-extra-desktop.png"]);
    expect(pickShots([
      { path: "shots/desk-v5.png", mtime: 3, size: 400_000, hash: "same" },
      { path: "shots/final2-v5.png", mtime: 2, size: 400_000, hash: "same" },
      { path: "shots/phone2.png", mtime: 1, size: 300_000, hash: "other" },
    ])).toEqual(["shots/desk-v5.png", "shots/phone2.png"]);
  });

  it("shows a lab's candidate versions as they are, one per version with its phone shot, named from its report", () => {
    const shots = pickShots([
      { path: "shots/v1-desktop-empty.png", mtime: 9, size: 400_000 },
      { path: "shots/v1-desktop.png", mtime: 5, size: 400_000 },
      { path: "shots/v10-desktop.png", mtime: 2, size: 400_000 },
      { path: "shots/v2-phone.png", mtime: 4, size: 300_000 },
      { path: "shots/v10-phone.png", mtime: 1, size: 300_000 },
      { path: "shots/v2-desktop.png", mtime: 3, size: 400_000 },
      { path: "src/ribbons.jpg", mtime: 8, size: 400_000 },
    ]);
    expect(shots).toEqual(["shots/v1-desktop.png", "shots/v2-desktop.png", "shots/v2-phone.png", "shots/v10-desktop.png", "shots/v10-phone.png"]);
    expect(labPreviews(shots, "| V | Name | What changes |\n|---|---|---|\n| 1 | Photo first | One large drop zone. |\n| 2 | Live page | The page builds itself. |\n| 10 | Edit the page | The page, editable. |")).toEqual([
      { label: "V1 · Photo first", image: "shots/v1-desktop.png" },
      { label: "V2 · Live page", image: "shots/v2-desktop.png", phone: "shots/v2-phone.png" },
      { label: "V10 · Edit the page", image: "shots/v10-desktop.png", phone: "shots/v10-phone.png" },
    ]);
    // No report, no names: the version alone still says which candidate it is.
    expect(labPreviews(shots, "").map((preview) => preview.label)).toEqual(["V1", "V2", "V10"]);
    // A critic's score table after the versions table does not rename the versions.
    expect(labPreviews(shots, "| V | Name |\n|---|---|\n| 1 | Photo first |\n| 10 | Edit the page |\n\n| V | Score |\n|---|---|\n| 1 | 7.0 |\n| 10 | 6.5 |").map((preview) => preview.label)).toEqual(["V1 · Photo first", "V2", "V10 · Edit the page"]);
  });

  it("shows after shots first, then the newest", () => {
    expect(pickShots([
      { path: "shots/before-home.png", mtime: 3 },
      { path: "notes.md", mtime: 9 },
      { path: "shots/after-home.png", mtime: 1 },
      { path: "old.png", mtime: 2 },
      { path: "new.jpg", mtime: 5 },
    ])).toEqual(["shots/after-home.png", "new.jpg", "old.png", "shots/before-home.png"]);
  });

  it("leads with the desktop and phone captures, so the screen can show the pair, and skips icons and what the captain sent in", () => {
    expect(pickShots([
      { path: "ipad.png", mtime: 9, size: 400_000 },
      { path: "phone.png", mtime: 8, size: 300_000 },
      { path: "w-row.png", mtime: 7, size: 300_000 },
      { path: "desktop-1440.png", mtime: 6, size: 900_000 },
      { path: "lab/assets/glint.png", mtime: 10, size: 2_000 },
      { path: "captain-screenshot.png", mtime: 11, size: 500_000 },
    ])).toEqual(["desktop-1440.png", "phone.png", "ipad.png", "w-row.png"]);
    expect(deviceOf("shots/final-phone-invite.png")).toBe("phone");
    expect(deviceOf("days-390.png")).toBe("phone");
    expect(deviceOf("track-desktop-screens.png")).toBe("desktop");
    expect(deviceOf("space-820.png")).toBe("tablet");
    expect(deviceOf("shot-2026-10-10.png")).toBeUndefined();
    expect(deviceOf("after.png")).toBeUndefined();
    // A composite names more than one screen: it is its own picture, never one of them.
    expect(deviceOf("gnm-desktop-and-phone.png")).toBeUndefined();
  });

  it("finds the work that finished in the last few days, newest first, archive rows included", () => {
    const archive = parseBacklog([
      "- [x] gnm-old - Good Neighbours: an old change https://github.com/GeorgeGally/good-neighbours/pull/1 (repo: good_neighbours) (merged 2026-10-01)",
      "- [x] gnm-xmas-map - Good Neighbours: remake the Nuanu map https://github.com/GeorgeGally/good-neighbours/pull/4 (repo: good_neighbours) (merged 2026-10-10)",
      "- [x] gnm-tickets - Good Neighbours: ticket modal https://github.com/GeorgeGally/good-neighbours/pull/14 (repo: good_neighbours) (merged 2026-10-11)",
      "- [x] gnm-slide - Good Neighbours: page slide-in https://github.com/GeorgeGally/good-neighbours/pull/10 (repo: good_neighbours) (merged 2026-10-10)",
    ].join("\n"));
    const now = Date.parse("2026-10-11T12:00:00Z");
    expect(recentlyFinished(archive, now).map(({ task }) => task)).toEqual(["gnm-tickets", "gnm-slide", "gnm-xmas-map"]);
    const rows = landedRows(recentlyFinished(archive, now), new Map([["gnm-tickets", { shots: ["shots/final-phone-invite.png"] }]]));
    expect(rows.map((row) => row.task)).toEqual(["gnm-tickets", "gnm-slide", "gnm-xmas-map"]);
    expect(rows[0]).toEqual({ label: "Good Neighbours: ticket modal", task: "gnm-tickets", status: "landed", repo: "good_neighbours", url: "https://github.com/GeorgeGally/good-neighbours/pull/14" });
  });

  it("gives finished work with no picture a card that opens its running project or its board", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-no-picture-"));
    for (const dir of ["bin", "state", "data"]) mkdirSync(join(home, dir));
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
    const today = new Date().toISOString().slice(0, 10);
    writeFileSync(join(home, "data", "backlog.md"), [
      `- [x] logan-hide-layers - Logan: hide layers (repo: logan) (kind: ship) (done ${today})`,
      `- [x] logan-pr - Logan: shipped https://github.com/GeorgeGally/logan/pull/9 (repo: logan) (done ${today})`,
      `- [x] imogen-sky - Imogen: sky pass (repo: imogen) (done ${today})`,
      `- [x] quiet-fix - Quiet: a fix (repo: quiet) (done ${today})`,
    ].join("\n"));
    const board = "http://127.0.0.1:4747/board/imogen-sky-1";
    mkdirSync(join(home, "data", "imogen-sky", "notes"), { recursive: true });
    writeFileSync(join(home, "data", "imogen-sky", "notes", "log.md"), `Posted to ${board} for review.\n`);
    mkdirSync(join(home, "data", "quiet-fix"));
    writeFileSync(join(home, "data", "quiet-fix", "report.md"), "Fixed it. Nothing to open.\n");
    const urlsFile = join(home, "project-urls.json");
    writeFileSync(urlsFile, JSON.stringify({ Logan: "http://127.0.0.1:3002", bad: "ftp://x" }));
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none"), projectUrls: new ProjectUrls(urlsFile) });
    await feed.refresh();
    const landed = feed.current().fleet!.landed;
    // A card needs a picture, a link or a board: a report alone is nothing to open.
    expect(landed.map((row) => row.task).sort()).toEqual(["imogen-sky", "logan-hide-layers", "logan-pr"]);
    expect(landed.find((row) => row.task === "logan-hide-layers")?.url).toBe("http://127.0.0.1:3002");
    expect(landed.find((row) => row.task === "logan-pr")?.url).toBe("https://github.com/GeorgeGally/logan/pull/9");
    expect(landed.find((row) => row.task === "imogen-sky")).toMatchObject({ board: "imogen-sky-1", references: [{ label: "Open board", url: board }] });
    expect(landed.find((row) => row.task === "imogen-sky")?.url).toBeUndefined();
    const items = composeArtefact({ fleet: feed.current().fleet!, memories: [], news: [], taste: [] });
    expect(items.find((item) => item.task === "logan-hide-layers")?.links).toEqual([{ label: "Open", url: "http://127.0.0.1:3002" }]);
  });

  it("shows a call the pictures its own words point at", () => {
    const hold = Buffer.from("Captain picks the Christmas direction from the lab (report data/gnm-christmas-lab/report.md): 1 Evergreen, 2 Fairy-light").toString("base64");
    const backlog = parseBacklog(`- [ ] gnm-christmas-visuals - Christmas site direction (repo: good_neighbours) (hold: fm-hold-v1:${hold})`);
    expect(referencedDirs(backlog.get("gnm-christmas-visuals")!)).toEqual(["gnm-christmas-lab"]);
    const fleet = parseBearings({ ...BEARINGS, decisions_open: [{ id: "gnm-christmas-visuals", summary: "Christmas site direction" }] });
    const enriched = enrichFleet(fleet, backlog, new Map([["gnm-christmas-lab", { shots: ["lab/evergreen.png"] }]]));
    expect(enriched.calls[0]).toMatchObject({ shots: ["lab/evergreen.png"], shotDir: "gnm-christmas-lab" });
    const items = composeArtefact({ fleet: enriched, memories: [], news: [], taste: [] });
    expect(items[0]!.shots).toEqual([{ src: "/api/artefact-shot?task=gnm-christmas-lab&file=lab%2Fevergreen.png", label: "evergreen.png" }]);
  });
});

describe("member reads", () => {
  it("takes the newest open commitment from memory that is still fresh", () => {
    const md = "# Flyd memory\n\n## Commitments\n- George wants Bloom finished, not just launched. <!--p:2026-10-08-->\n- Second one.\n- Stale one. <!--p:2026-09-01-->\n";
    const now = Date.parse("2026-10-10T00:00:00Z");
    expect(memoryHighlights(md, now)).toEqual(["Second one."]);
    expect(memoryHighlights("## Commitments\n- Fresh. <!--p:2026-10-08-->\n- Old. <!--p:2026-09-01-->\n", now)).toEqual(["Fresh."]);
    expect(memoryHighlights("# Flyd memory\n\n## Lately\n- something\n")).toEqual([]);
  });

  it("takes the first relevant news item", () => {
    const edition = { items: [{ kind: "watching", title: "skip" }, { kind: "relevant", title: "Hybrid RAG", url: "https://x.test/1", why: "speaks to your search" }] };
    expect(newsHighlights(edition)).toEqual([{ title: "Hybrid RAG", url: "https://x.test/1", why: "speaks to your search" }]);
  });

  it("reads taste rules, not their quotes", () => {
    const md = "## Everywhere\n\n- No eyebrow/kicker label above a headline. <!--taste:x-->\n  - \"we don't need the eyebrow\" — Claude Code\n- Colour alone marks the active item. <!--taste:y-->\n";
    expect(tasteHighlights(md)).toEqual(["No eyebrow/kicker label above a headline.", "Colour alone marks the active item."]);
  });
});

describe("composeArtefact", () => {
  it("builds one line per input, fleet first, in Flyd's own kinds", () => {
    const items = composeArtefact({
      fleet: parseBearings(BEARINGS),
      memories: ["George wants Bloom finished."],
      news: [{ title: "Hybrid RAG", url: "https://x.test/1", why: "speaks to your search" }],
      taste: ["No eyebrow above a headline."],
    });
    expect(items.map((item) => [item.kind, item.headline])).toEqual([
      ["call", "Review the Jev decision log: keep or remove it?"],
      ["live", "Artefact mode must always show something real"],
      ["ready", "Island filter"],
      ["landed", "Refresh the pull requests"],
      ["landed", "Visual show mode"],
      ["next", "Add a subtle flat green light to the Flyd icon"],
      ["news", "George wants Bloom finished."],
      ["news", "Hybrid RAG"],
    ]);
    expect(items[0]!.why).toBe("");
    expect(items[2]).toMatchObject({ project: "flyd", status: "PR open", detail: "Ready to land; its checks passed" });
    expect(items[4]!.links).toEqual([{ label: "flyd #79", url: "https://github.com/GeorgeGally/flyd/pull/79" }]);
    expect(items[6]).toMatchObject({ why: "from your memory" });
  });

  it("shows the newest of an accumulated group, so older rows never push newer ones off", () => {
    const at = (seconds: number) => new Date(Date.UTC(2026, 9, 1, 0, 0, seconds)).toISOString();
    const fleet = {
      calls: [], live: [], ready: [], held: [], next: [],
      landed: Array.from({ length: 9 }, (_, index) => ({ label: `L${index + 1}`, task: `t${index + 1}`, status: "landed", at: at(index) })),
    };
    const items = composeArtefact({ fleet, memories: [], news: [], taste: [] });
    expect(items.map((item) => item.headline)).toEqual(["L9", "L8", "L7", "L6", "L5", "L4", "L3", "L2"]);
  });

  it("names work by his own project and links its screenshots", () => {
    const fleet = parseBearings(BEARINGS);
    fleet.live[0] = { ...fleet.live[0]!, shots: ["shots/after home.png"] };
    const items = composeArtefact({ fleet, memories: [], news: [], taste: [] }, { project: (repo) => (repo === "flyd" ? "Flyd" : undefined) });
    expect(items[1]).toMatchObject({
      project: "Flyd",
      shots: [{ src: "/api/artefact-shot?task=a&file=shots%2Fafter%20home.png", label: "after home.png" }],
    });
  });

  it("omits a fleet it could not read, never saying the reason or the command", () => {
    const empty = { calls: [], live: [], ready: [], landed: [], held: [], next: [] };
    const unreachable = composeArtefact({ fleet: { ...empty, unavailable: "Command failed: /x/fm-bearings-snapshot.sh --json" }, memories: [], news: [], taste: [] });
    expect(unreachable).toEqual([]);
  });

  it("never shows a lone memory line as the screen", () => {
    expect(composeArtefact({ memories: ["Ship the artefact panel."], news: [], taste: [] })).toEqual([]);
    const withFleet = composeArtefact({ fleet: { calls: [{ label: "A call" }], live: [], ready: [], landed: [], held: [], next: [] }, memories: ["A note"], news: [], taste: [] });
    expect(withFleet.map((item) => item.why)).toContain("from your memory");
  });

  it("keeps an unreadable fleet snapshot off his screen without inventing a fallback card", () => {
    const items = composeArtefact({ fleet: { unavailable: "Command failed: /Users/george/Documents/firstmate/bin/fm-bearings-snapshot.sh --json", calls: [], live: [], ready: [], landed: [], held: [], next: [] }, memories: ["George wants Bloom finished."], news: [], taste: [] });
    expect(items).toEqual([]);
  });

  it("passes every item through the gate by its kind: his calls and paused work stay, failed and silent work go", () => {
    const fleet: FleetArtefact = {
      calls: [{ label: "Publish the GNM page?", task: "gnm", detail: "Read it first (Command failed: /tmp/x.sh)" }],
      live: [{ label: "Island filter", task: "island", detail: "No word from the worker" }],
      ready: [], landed: [], next: [],
      held: [
        { label: "Admin redesign", task: "a", status: "failed" },
        { label: "Footer fix", task: "b", status: "no word" },
        { label: "Dark mode", task: "c", status: "paused" },
      ],
    };
    const items = composeArtefact({ fleet, memories: [], news: [], taste: [] });
    expect(items.map((item) => [item.kind, item.headline])).toEqual([["call", "Publish the GNM page?"], ["live", "Island filter"], ["waiting", "Dark mode"]]);
    // His call keeps its detail, said without the machinery.
    expect(items[0]!.detail).toBe("Read it first");
  });
});

describe("the conversation's lists", () => {
  it("knows when a worker started from firstmate's spawn stamp", () => {
    expect(workerStarted("window=x\nspawn_gen=s1791950032.91729.30301\n")).toBe(new Date(1791950032 * 1000).toISOString());
    expect(workerStarted("window=x\n")).toBeUndefined();
  });

  it("lists every job under way, longest running first, and what landed, newest first", () => {
    const fleet = parseBearings({ ...BEARINGS, in_flight: [
      { id: "a", state: "working", repo: "flyd", name: "Flyd: shrink the island", doing: "harness busy" },
      { id: "b", state: "working", repo: "gnm", name: "Good Neighbours: design report", doing: "harness busy" },
      { id: "c", state: "paused", repo: "gnm", name: "Paused work", doing: "paused" },
    ] });
    fleet.live[0]!.started = "2026-10-14T03:50:00Z";
    fleet.live[1]!.started = "2026-10-14T03:10:00Z";
    expect(underwayItems(fleet).map((item) => [item.task, item.started])).toEqual([["b", "2026-10-14T03:10:00Z"], ["a", "2026-10-14T03:50:00Z"]]);
    const landed = { ...fleet, landed: [{ label: "Old", task: "o", at: "2026-10-12T00:00:00Z" }, { label: "New", task: "n", at: "2026-10-14T00:00:00Z" }] };
    expect(doneItems(landed).map((item) => item.headline)).toEqual(["New", "Old"]);
    expect(doneItems(landed, {}, 1)).toHaveLength(1);
    expect(underwayItems({ ...fleet, unavailable: "no snapshot" })).toEqual([]);
  });
});

describe("ArtefactFeed", () => {
  it("reads the fleet again within seconds when a job reports, not at the next tick", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-follow-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    const snapshot = join(home, "bearings.json");
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ in_flight: [] }));
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(feed.current().fleet!.live).toEqual([]);
    const refreshed = new Promise<void>((resolve) => feed.onRefresh(resolve));
    feed.followReports();
    try {
      writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "new", state: "working", repo: "flyd", name: "A new job", doing: "harness busy" }] }));
      writeFileSync(join(home, "state", "new.meta"), "spawn_gen=s1791950032.1.1\n");
      writeFileSync(join(home, "state", "new.status"), "working: started\n");
      await refreshed;
      expect(feed.current().fleet!.live).toMatchObject([{ task: "new", started: new Date(1791950032 * 1000).toISOString() }]);
    } finally {
      feed.stop();
    }
  }, 30_000);

  it("asks for every worker: one sorting past the snapshot's cap still shows, and a new worker has its start time", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-all-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    mkdirSync(join(home, "data"));
    const capped = join(home, "capped.json");
    const all = join(home, "all.json");
    writeFileSync(capped, JSON.stringify({ in_flight: [] }));
    writeFileSync(all, JSON.stringify({ in_flight: [{ id: "zed", state: "working", name: "Past the cap", doing: "harness busy" }] }));
    writeFileSync(join(home, "state", "zed.meta"), "spawn_gen=s1791950032.1.1\n");
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncase "$*" in *--all-in-flight*) cat '${all}';; *) cat '${capped}';; esac\n`, { mode: 0o755 });
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(feed.current().fleet!.live).toMatchObject([{ task: "zed", started: new Date(1791950032 * 1000).toISOString() }]);
  });

  it("reads memory, news and taste, and reports a missing snapshot honestly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "artefact-feed-"));
    writeFileSync(join(dir, "MEMORY.md"), "## Commitments\n- Ship the artefact panel.\n");
    writeFileSync(join(dir, "edition.json"), JSON.stringify({ items: [{ kind: "relevant", title: "A story" }] }));
    writeFileSync(join(dir, "TASTE.md"), "## Everywhere\n- Plain and spare.\n");
    const feed = new ArtefactFeed({ home: join(dir, "no-firstmate-here"), memoryFile: join(dir, "MEMORY.md"), newsFile: join(dir, "edition.json"), tasteFile: join(dir, "TASTE.md") });
    await feed.refresh();
    const inputs = feed.current();
    expect(inputs.fleet?.unavailable).toBeTruthy();
    expect(inputs.memories).toEqual(["Ship the artefact panel."]);
    expect(inputs.news).toEqual([{ title: "A story", url: undefined, why: undefined }]);
    expect(inputs.taste).toEqual(["Plain and spare."]);
  });

  it("serves only the screenshots it listed for a task", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-home-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    mkdirSync(join(home, "data", "a", "shots"), { recursive: true });
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\necho '${JSON.stringify(BEARINGS)}'\n`, { mode: 0o755 });
    writeFileSync(join(home, "state", "a.status"), "working: building the scene\n");
    writeFileSync(join(home, "data", "a", "shots", "after.png"), Buffer.alloc(20_000));
    writeFileSync(join(home, "data", "a", "icon.png"), "png");
    writeFileSync(join(home, "data", "a", "notes.md"), "notes");
    writeFileSync(join(home, "data", "backlog.md"), "- [x] flyd-show-mode - Flyd: visual show mode (merged 2026-10-09)\n");
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    const live = feed.current().fleet!.live[0]!;
    expect(live.shots).toEqual(["shots/after.png"]);
    expect(live.at).toBeTruthy();
    expect(feed.current().landedByDay).toHaveLength(7);
    expect(feed.shotPath("a", "shots/after.png")).toBe(join(home, "data", "a", "shots", "after.png"));
    expect(feed.shotPath("a", "notes.md")).toBeNull();
    expect(feed.shotPath("a", "icon.png")).toBeNull();
    expect(feed.shotPath("a", "../../state/a.status")).toBeNull();
    expect(feed.shotPath("b", "shots/after.png")).toBeNull();
  });

  it("shows work firstmate archived after it landed, with its pictures, and counts it in the week", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-archive-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data", "gnm-tickets", "shots"), { recursive: true });
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\necho '${JSON.stringify(BEARINGS)}'\n`, { mode: 0o755 });
    const today = new Date().toISOString().slice(0, 10);
    writeFileSync(join(home, "data", "backlog.md"), "# Backlog\n");
    writeFileSync(join(home, "data", "done-archive.md"), [
      `- [x] gnm-tickets - Good Neighbours: ticket modal https://github.com/GeorgeGally/good-neighbours/pull/14 (repo: good_neighbours) (merged ${today})`,
      `- [x] gnm-words - Good Neighbours: copy only (repo: good_neighbours) (merged ${today})`,
    ].join("\n"));
    writeFileSync(join(home, "data", "gnm-tickets", "shots", "final-phone-invite.png"), Buffer.alloc(20_000));
    writeFileSync(join(home, "data", "gnm-tickets", "shots", "final-desktop-invite.png"), Buffer.alloc(20_000, 1));
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    const landed = feed.current().fleet!.landed.find((row) => row.task === "gnm-tickets")!;
    expect(landed).toMatchObject({ label: "Good Neighbours: ticket modal", url: "https://github.com/GeorgeGally/good-neighbours/pull/14", shots: ["shots/final-desktop-invite.png", "shots/final-phone-invite.png"] });
    expect(landed.at).toBeTruthy();
    // Finished work with nothing to show stays in the count, not on the screen.
    expect(feed.current().fleet!.landed.some((row) => row.task === "gnm-words")).toBe(false);
    expect(feed.current().landedByDay!.at(-1)).toEqual({ day: today, count: 2 });
    expect(feed.shotPath("gnm-tickets", "shots/final-phone-invite.png")).toBe(join(home, "data", "gnm-tickets", "shots", "final-phone-invite.png"));
  });

  it("keeps the last words on screen while new ones are asked for, and never lets a slow answer bring back an older read", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-voiced-"));
    mkdirSync(join(home, "bin"));
    const snapshot = join(home, "bearings.json");
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const read = (name: string, doing: string) => writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "a", state: "working", repo: "flyd", name, doing }] }));
    const answers: Array<(raw: string) => void> = [];
    const asked: string[] = [];
    const voice = new ArtefactVoice({
      cacheFile: join(home, "voice.json"),
      profile: () => null,
      complete: (prompt) => {
        asked.push(prompt);
        return new Promise((resolve) => answers.push(resolve));
      },
    });
    const feed = new ArtefactFeed({ home, voice, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

    read("Drag and drop documents", "harness busy");
    await feed.refresh();
    const first = { kind: "under way", title: "Drag and drop documents", detail: "Under way", project: "flyd" };
    answers.shift()!(JSON.stringify([{ id: voiceKey(first), headline: "Documents will drop straight into the window.", line: "Nothing for you yet." }]));
    await settle();
    expect(feed.current().fleet!.live[0]!.said?.headline).toBe("Documents will drop straight into the window.");

    read("Drag and drop documents, take two", "harness busy");
    await feed.refresh();
    expect(feed.current().fleet!.live[0]).toMatchObject({ label: "Drag and drop documents, take two", said: { headline: "Documents will drop straight into the window." } });

    read("Drag and drop documents, take three", "harness busy");
    await feed.refresh();
    const second = { ...first, title: "Drag and drop documents, take two" };
    answers.shift()!(JSON.stringify([{ id: voiceKey(second), headline: "Second try at dropping documents.", line: "Still nothing for you." }]));
    await settle();
    expect(feed.current().fleet!.live[0]!.label).toBe("Drag and drop documents, take three");
    expect(asked).toHaveLength(2);
  });

  it("reuses the last good snapshot silently while reads fail, and never says a command or a path", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-good-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "a", state: "working", repo: "flyd", name: "Still going", doing: "harness busy" }] }));
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(feed.current().fleet!.live.map((row) => row.task)).toEqual(["a"]);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // The script now fails: the good snapshot is shown as-is, with no reason leaking to the screen.
      writeFileSync(script, `#!/bin/sh\necho 'Command failed: ${script} --json' >&2\nexit 1\n`, { mode: 0o755 });
      await feed.refresh();
      expect(feed.current().fleet!.live.map((row) => row.task)).toEqual(["a"]);
      expect(feed.current().fleet!.unavailable).toBeUndefined();
      // The reason goes to Flyd's own log only, carrying no command and no path.
      const log = warn.mock.calls.flat().join(" ");
      expect(log).toContain("fleet snapshot unreadable");
      expect(log).not.toContain("fm-bearings");
      expect(log).not.toContain(home);
    } finally {
      warn.mockRestore();
    }
  });

  it("omits the fleet entirely before any good read, keeping the reason off the screen", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-none-"));
    const feed = new ArtefactFeed({ home: join(home, "no-firstmate-here"), memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await feed.refresh();
      // No error card, no line: the fleet is simply absent.
      expect(composeArtefact(feed.current())).toEqual([]);
      expect(warn.mock.calls.flat().join(" ")).toContain("fleet snapshot unreadable");
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps an unread fleet marked unread however long reads fail", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const home = mkdtempSync(join(tmpdir(), "artefact-stale-"));
      mkdirSync(join(home, "bin"));
      mkdirSync(join(home, "state"));
      writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await feed.refresh();
        expect(feed.current().fleet!.unavailable).toBe("unreadable");
        vi.setSystemTime(Date.now() + 31 * 60 * 1000);
        await feed.refresh();
        expect(feed.current().fleet!.unavailable).toBe("unreadable");
        expect(composeArtefact(feed.current())).toEqual([]);
      } finally {
        warn.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up on a read that overruns its timeout and keeps it off the screen", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-timeout-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), "#!/bin/sh\nsleep 1\necho '{\"in_flight\":[]}'\n", { mode: 0o755 });
    const feed = new ArtefactFeed({ home, timeoutMs: 50, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await feed.refresh();
      expect(feed.current().fleet!.unavailable).toBe("unreadable");
      expect(composeArtefact(feed.current())).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  }, 30_000);

  it("keeps the list on disk, so a restart shows the same screen even when the read fails", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-ledger-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "a", state: "working", repo: "flyd", name: "Keep me", doing: "harness busy" }] }));
    const options = { home, artefactsFile: join(home, "artefacts.json"), memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") };
    const feed = new ArtefactFeed(options);
    await feed.refresh();
    expect(feed.current().fleet!.live.map((row) => row.task)).toEqual(["a"]);

    // A fresh start reads the list from disk, not a live snapshot: the first screen is the one he last saw.
    writeFileSync(script, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const rebooted = new ArtefactFeed(options);
      await rebooted.refresh();
      expect(rebooted.current().fleet!.live.map((row) => row.task)).toEqual(["a"]);
      expect(rebooted.current().fleet!.unavailable).toBeUndefined();
    } finally {
      warn.mockRestore();
    }
  });

  it("dates a landed row firstmate gave no time by when Flyd first saw it, and keeps that date across reads", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-landed-at-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ landed: [{ id: "shipped", what: "The gallery is live", artifact: "https://github.com/example/flyd/pull/9", owner: "firstmate" }] }));
    const options = { home, artefactsFile: join(home, "artefacts.json"), memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") };
    const feed = new ArtefactFeed(options);
    const before = Date.now();
    await feed.refresh();
    const first = feed.current().fleet!.landed[0]!.at!;
    expect(Date.parse(first)).toBeGreaterThanOrEqual(before - 1000);
    await new Promise((resolve) => setTimeout(resolve, 15));
    await feed.refresh();
    expect(feed.current().fleet!.landed[0]!.at).toBe(first);
    // A restart reads the same first sighting from disk.
    const rebooted = new ArtefactFeed(options);
    await rebooted.refresh();
    expect(rebooted.current().fleet!.landed[0]!.at).toBe(first);
  });

  it("adds new artefacts, updates one in place and drops none on a failed read", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-list-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "a", state: "working", repo: "flyd", name: "First", doing: "harness busy" }] }));
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(feed.current().fleet!.live.map((row) => row.task)).toEqual(["a"]);

    // A second job is added after the first; the first is updated in place and keeps its place.
    writeFileSync(snapshot, JSON.stringify({ in_flight: [
      { id: "a", state: "working", repo: "flyd", name: "First, renamed", doing: "harness busy" },
      { id: "b", state: "working", repo: "flyd", name: "Second", doing: "harness busy" },
    ] }));
    await feed.refresh();
    expect(feed.current().fleet!.live.map((row) => row.task)).toEqual(["a", "b"]);
    expect(feed.current().fleet!.live[0]!.label).toBe("First, renamed");

    // A failed read leaves the list exactly as it was, with nothing dropped.
    writeFileSync(script, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await feed.refresh();
      expect(feed.current().fleet!.live.map((row) => row.task)).toEqual(["a", "b"]);
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps a call a background refresh no longer reports in place as settled, with nothing to act on", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-closed-call-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [{ id: "x", summary: "Pick one" }] }));
    writeFileSync(join(home, "data", "backlog.md"), "- [ ] x - Pick one (hold: Choose a color: 1 Red, 2 Blue)\n");
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(feed.current().fleet!.calls).toMatchObject([{ label: "Pick one", task: "x" }]);
    const before = composeArtefact(feed.current());
    const asked = before.findIndex((item) => item.id === "call:call-x");
    expect(before[asked]).toMatchObject({ kind: "call", decision: { task: "x" } });
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [] }));
    await feed.refresh();
    const fleet = feed.current().fleet!;
    expect(fleet.calls[0]).toMatchObject({ task: "x", ledgerOnly: true });
    expect(fleetCounts(fleet).call).toBe(0);
    expect(callItems(fleet)).toEqual([]);
    const after = composeArtefact(feed.current());
    expect(after.map((item) => item.id)).toEqual(before.map((item) => item.id));
    expect(after[asked]).toMatchObject({ kind: "clear", headline: before[asked]!.headline, detail: "Settled, nothing needed." });
    expect(after[asked]!.decision).toBeUndefined();
    expect(after.some((item) => item.kind === "call")).toBe(false);
  });

  it("keeps a settled call on screen after its answered hold leaves the backlog", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-answered-call-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [{ id: "x", summary: "Pick one" }] }));
    writeFileSync(join(home, "data", "backlog.md"), "- [ ] x - Pick one (hold: Choose a color: 1 Red, 2 Blue)\n");
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(composeArtefact(feed.current()).find((item) => item.id === "call:call-x")).toMatchObject({ kind: "call" });
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [] }));
    writeFileSync(join(home, "data", "backlog.md"), "- [ ] x - Pick one\n");
    await feed.refresh();
    const fleet = feed.current().fleet!;
    expect(fleetCounts(fleet).call).toBe(0);
    expect(composeArtefact(feed.current()).find((item) => item.id === "call:call-x")).toMatchObject({ kind: "clear", headline: "Choose a color", detail: "Settled, nothing needed." });
  });

  it("keeps a settled call in place, in the words he saw, while its task carries on under another section", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-moved-call-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data"));
    mkdirSync(join(home, "state"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [{ id: "y", summary: "Older call" }, { id: "x", summary: "Pick one" }] }));
    writeFileSync(join(home, "data", "backlog.md"), [
      "- [ ] y - Older call (hold: Choose a size: 1 Small, 2 Large)",
      "- [ ] x - Pick one (hold: Choose a color: 1 Red, 2 Blue)",
      "",
    ].join("\n"));
    const status = join(home, "state", "x.status");
    writeFileSync(join(home, "state", "y.status"), "waiting\n");
    writeFileSync(status, "waiting\n");
    // Calls age out after three days: both were raised within the last hours, y the later.
    utimesSync(join(home, "state", "y.status"), new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));
    utimesSync(status, new Date(Date.now() - 7_200_000), new Date(Date.now() - 7_200_000));
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    const before = composeArtefact(feed.current());
    expect(before.map((item) => [item.id, item.headline])).toEqual([["call:call-y", "Choose a size"], ["call:call-x", "Choose a color"]]);

    // He answers x: firstmate drops the call and its hold, and the worker carries on and reports.
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [{ id: "y", summary: "Older call" }], in_flight: [{ id: "x", state: "working", name: "Painting it red", doing: "harness busy" }] }));
    writeFileSync(join(home, "data", "backlog.md"), [
      "- [ ] y - Older call (hold: Choose a size: 1 Small, 2 Large)",
      "- [ ] x - Paint it red",
      "",
    ].join("\n"));
    writeFileSync(status, "waiting\npainting\n");
    await feed.refresh();
    const after = composeArtefact(feed.current());
    const calls = after.filter((item) => item.id.startsWith("call:"));
    expect(calls.map((item) => [item.id, item.kind, item.headline])).toEqual([
      ["call:call-y", "call", "Choose a size"],
      ["call:call-x", "clear", "Choose a color"],
    ]);
    expect(after.find((item) => item.id === "live:live-x")).toMatchObject({ kind: "live", task: "x" });
  });

  it("never shows a settled card for a call that was not put to George", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-unasked-call-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [{ id: "r", summary: "Read the auth report" }, { id: "s", summary: "Old question" }, { id: "x", summary: "Pick one" }] }));
    writeFileSync(join(home, "data", "backlog.md"), [
      "- [ ] r - Read the auth report (hold: Read: the auth report (report + artefact))",
      "- [ ] s - Old question",
      "- [ ] x - Pick one (hold: Choose a color: 1 Red, 2 Blue)",
      "",
    ].join("\n"));
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(composeArtefact(feed.current()).map((item) => item.id)).toEqual(["call:call-x"]);
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [] }));
    await feed.refresh();
    expect(composeArtefact(feed.current()).map((item) => [item.id, item.kind])).toEqual([["call:call-x", "clear"]]);
    const restarted = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await restarted.refresh();
    expect(composeArtefact(restarted.current()).map((item) => [item.id, item.kind])).toEqual([["call:call-x", "clear"]]);
  });

  it("keeps a settled call in its place among open calls, past the open-call limit, as resolved work", () => {
    const call = (task: string, at: string, ledgerOnly = false) => ({ label: `Call ${task}`, task, at, choices: ["Red", "Blue"], ...(ledgerOnly ? { ledgerOnly } : {}) });
    const open = ["b", "c", "d"].map((task, index) => call(task, `2026-10-2${index}T00:00:00Z`));
    const inputs = (calls: ReturnType<typeof call>[]) => ({ memories: [], news: [], taste: [], fleet: { calls, live: [], ready: [], landed: [], held: [], next: [] } });
    const before = composeArtefact(inputs([...open, call("a", "2026-10-23T00:00:00Z")]));
    const after = composeArtefact(inputs([...open, call("e", "2026-10-18T00:00:00Z"), call("a", "2026-10-23T00:00:00Z", true)]));
    expect(before.map((item) => item.id)).toEqual(["call:call-a", "call:call-d", "call:call-c", "call:call-b"]);
    expect(after.map((item) => item.id)).toEqual(["call:call-a", "call:call-d", "call:call-c", "call:call-b", "call:call-e"]);
    const settled = after.find((item) => item.id === "call:call-a")!;
    expect(settled).toMatchObject({ kind: "clear", detail: "Settled, nothing needed." });
    expect(settled.decision).toBeUndefined();
    expect(semanticObjectFromShow(settled)).toMatchObject({ lifecycle: "resolved", activity: { phase: "finished" }, actions: [] });
  });

  it("keeps an actionable call on screen after a failed read", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-failed-call-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data"));
    const script = join(home, "bin", "fm-bearings-snapshot.sh");
    const snapshot = join(home, "bearings.json");
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({ decisions_open: [{ id: "x", summary: "Pick one" }] }));
    writeFileSync(join(home, "data", "backlog.md"), "- [ ] x - Pick one (hold: Choose a color: 1 Red, 2 Blue)\n");
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(feed.current().fleet!.calls).toMatchObject([{ label: "Pick one", task: "x" }]);
    writeFileSync(script, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await feed.refresh();
      const fleet = feed.current().fleet!;
      expect(fleet.calls[0]).toMatchObject({ task: "x" });
      expect(fleet.calls[0]!.ledgerOnly).toBeUndefined();
      expect(fleetCounts(fleet).call).toBe(1);
      expect(callItems(fleet)).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("shows recently finished work even when the fleet read fails", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-recent-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    mkdirSync(join(home, "data", "t1", "shots"), { recursive: true });
    const today = new Date().toISOString().slice(0, 10);
    writeFileSync(join(home, "data", "backlog.md"), "# Backlog\n");
    writeFileSync(join(home, "data", "done-archive.md"), `- [x] t1 - Something shipped (merged ${today})\n`);
    writeFileSync(join(home, "data", "t1", "shots", "final.png"), Buffer.alloc(20_000));
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await feed.refresh();
      expect(feed.current().fleet!.landed.map((row) => row.task)).toEqual(["t1"]);
    } finally {
      warn.mockRestore();
    }
  });

  it("never pushes a newly queued item off screen behind older ones", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-gates-"));
    mkdirSync(join(home, "bin"));
    const snapshot = join(home, "bearings.json");
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const gates = (ids: string[]) => JSON.stringify({ gates: ids.map((id) => ({ id, title: `Gate ${id}`, blocked_by: "-" })) });
    writeFileSync(snapshot, gates(["g4", "g3", "g2", "g1"]));
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    writeFileSync(snapshot, gates(["g5", "g4", "g3", "g2", "g1"]));
    await feed.refresh();
    const next = composeArtefact(feed.current()).filter((item) => item.kind === "next").map((item) => item.headline);
    expect(next).toEqual(["Gate g5", "Gate g4", "Gate g3"]);
  });

  it("keeps an open decision in Needs you when the work it is about has also finished", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-collision-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data"));
    const snapshot = join(home, "bearings.json");
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    writeFileSync(snapshot, JSON.stringify({
      decisions_open: [{ id: "x", summary: "Do the thing" }],
      in_flight: [{ id: "x", state: "done", name: "Do the thing", doing: "run passed" }],
    }));
    writeFileSync(join(home, "data", "backlog.md"), "- [ ] x - Do the thing (hold: Pick one: 1 Evergreen, 2 Fairy-light)\n");
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    expect(feed.current().fleet!.calls.map((row) => row.task)).toEqual(["x"]);
    expect(feed.current().fleet!.ready.some((row) => row.task === "x")).toBe(true);
  });
});

it("says each row in Flyd's own words when the executive decides what shows, as it did before it", async () => {
  const home = mkdtempSync(join(tmpdir(), "artefact-decided-voice-"));
  mkdirSync(join(home, "bin"));
  writeFileSync(join(home, "snapshot.json"), JSON.stringify({ in_flight: [{ id: "a", state: "failed", repo: "dir", name: "feat: station idents between sets", doing: "tests red" }] }));
  writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncat '${join(home, "snapshot.json")}'\n`, { mode: 0o700 });
  const asked: string[] = [];
  const voice = new ArtefactVoice({ cacheFile: join(home, "voice.json"), profile: () => null, complete: async (prompt) => { asked.push(prompt); return "[]"; } });
  const feed = new ArtefactFeed({ home, voice, decideChanges: async () => [], memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
  await feed.refresh();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(feed.current().fleet!.held.map((row) => row.task)).toEqual(["a"]);
  expect(asked.join("\n")).toContain("station idents");
});

// 22 Oct to 14 Nov 2026 every call skipped the 3-day rule once Core decided calls, so old holds nobody had
// touched kept reaching George. Core still gets the work's own evidence; it never weighs a call the rule drops.
it("sends Core each current question with its original evidence, and never a call the 3-day rule drops", async () => {
  const home = mkdtempSync(join(tmpdir(), "artefact-decision-order-"));
  mkdirSync(join(home, "bin"));
  mkdirSync(join(home, "data"));
  const original = "run cancelled during recovery; should I close the work, or finish the missing tools?";
  writeFileSync(join(home, "snapshot.json"), JSON.stringify({
    decisions_open: [{ id: "scope", summary: "Close the review, or finish the missing tools?" }, { id: "stale", summary: "Old ask" }],
    in_flight: [{ id: "cancelled", state: "unknown", name: "Review", doing: original }],
  }));
  writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\ncat '${join(home, "snapshot.json")}'\n`, { mode: 0o700 });
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(join(home, "data", "backlog.md"), [
    `- [ ] scope - Close the review, or finish the missing tools? (since ${today}) (hold: fm-hold-v1:${Buffer.from("Close the review, or finish the missing tools?").toString("base64")}) (hold-kind: captain)`,
    `- [ ] stale - Old ask (since 2026-09-01) (hold: fm-hold-v1:${Buffer.from("Which way should the old ask go?").toString("base64")}) (hold-kind: captain)`,
    "",
  ].join("\n"));
  const decideChanges = vi.fn(async (_changes: unknown[]) => []);
  const feed = new ArtefactFeed({ home, decideChanges, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
  await feed.refresh();
  expect(decideChanges).toHaveBeenCalledWith(expect.arrayContaining([
    expect.objectContaining({ kind: "decision", taskId: "scope", detail: expect.stringContaining("Close the review, or finish the missing tools?") }),
    expect.objectContaining({ kind: "fleet_state", taskId: "cancelled", detail: original }),
  ]));
  expect((decideChanges.mock.calls[0]![0] as Array<{ kind: string; taskId?: string }>).filter((change) => change.kind === "decision").map((change) => change.taskId)).toEqual(["scope"]);
  expect(feed.current().fleet?.calls).toEqual([expect.objectContaining({ task: "scope", label: "Close the review, or finish the missing tools?" })]);
});

it("renders a Core-owned choice as a decision with its answer target, rather than an Activity", async () => {
  const { decideExecutiveStep } = await import("../../intelligence/executive/decision-step.js");
  const { semanticObjectFromShow } = await import("../semantic.js");
  const question = "Close it or add the tools?";
  const record = decideExecutiveStep({ sourceId: "firstmate.change", sourceEventId: "choice", taskId: "scope", sourceText: question,
    proposal: { kind: "question", summary: "Choose the scope.", question, questionEvidence: question, options: ["Close it", "add the tools"], evidenceRefs: ["task:scope"] } });
  const fleet = projectFleetDecisions(parseBearings({ decisions_open: [{ id: "scope", summary: question }] }), [record]);
  const item = composeArtefact({ fleet, memories: [], news: [], taste: [] }).find((item) => item.kind === "call")!;
  expect(semanticObjectFromShow(item)).toMatchObject({ kind: "decision", status: "Needs your choice", decision: { decisionId: record.decisionId, target: "scope", alternatives: ["Close it", "add the tools"] } });
  expect(semanticObjectFromShow(item).activity).toBeUndefined();
});

it("never shows a Flyd-originated internal answer as a call, while a genuine George-owned call stays", async () => {
  const { decideExecutiveStep } = await import("../../intelligence/executive/decision-step.js");
  const { authorityForStaffRun } = await import("../../intelligence/executive/firstmate-decision.js");
  const authority = authorityForStaffRun({ runId: "own-task", firstmate: true, active: true, autonomy: "trusted" });
  const internal = decideExecutiveStep({
    sourceId: "firstmate.change", sourceEventId: "own-task:internal", taskId: "own-task",
    sourceText: "Choose the remaining start-screen buttons and message style.", flydOriginated: true,
    proposal: { kind: "question", summary: "Choose the start-screen buttons.", question: "Choose the remaining start-screen buttons and message style.", questionEvidence: "Choose the remaining start-screen buttons and message style.", options: [], evidenceRefs: [] },
    authority,
  });
  const answered = projectFleetDecisions(parseBearings({ decisions_open: [{ id: "own-task", summary: "Needs George's OK" }] }), [internal]);
  expect(answered.calls).toEqual([]);
  const outward = decideExecutiveStep({
    sourceId: "firstmate.change", sourceEventId: "own-task:outward", taskId: "own-task",
    sourceText: "Should I publish the site to production?", flydOriginated: true,
    proposal: { kind: "question", summary: "Publish?", question: "Should I publish the site to production?", questionEvidence: "Should I publish the site to production?", options: [], evidenceRefs: [] },
    authority,
  });
  const kept = projectFleetDecisions(parseBearings({ decisions_open: [{ id: "own-task", summary: "Publish the site?" }] }), [outward]);
  expect(kept.calls).toHaveLength(1);
  expect(kept.calls[0]).toMatchObject({ task: "own-task", label: "Should I publish the site to production?", status: "Needs your choice" });
});

describe("ArtefactFeed fleet reads", () => {
  const files = (home: string) => ({ memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none"), artefactsFile: join(home, "view", "artefacts.json") });
  const fleetHome = (prefix: string) => {
    const home = mkdtempSync(join(tmpdir(), prefix));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    return { home, script: join(home, "bin", "fm-bearings-snapshot.sh") };
  };
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it("preserves calls and current lifecycle rows through the ledger", async () => {
    const { home, script } = fleetHome("artefact-call-lifecycle-");
    const snapshot = join(home, "bearings.json");
    mkdirSync(join(home, "data"));
    writeFileSync(join(home, "data", "backlog.md"), ["working", "paused", "ready", "staff"]
      .map((id) => `- [ ] ${id} - Choose ${id} (hold: Pick one: 1 Red, 2 Blue)`).join("\n"));
    writeFileSync(snapshot, JSON.stringify({ decisions_open: ["working", "paused", "ready", "staff"].map((id) => ({ id, summary: "Choose " + id })), in_flight: [
      { id: "working", state: "working", name: "Building" },
      { id: "paused", state: "paused", name: "Paused" },
      { id: "ready", state: "done", name: "Finished" },
    ] }));
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const feed = new ArtefactFeed({ home, ...files(home), workers: () => [{ id: "staff", name: "Staff worker", state: "working" }] });
    await feed.refresh();
    const fleet = feed.current().fleet!;
    expect(fleet.calls.map((row) => row.task)).toEqual(expect.arrayContaining(["working", "paused", "ready", "staff"]));
    expect(fleet.live.map((row) => row.task)).toEqual(expect.arrayContaining(["working", "staff"]));
    expect(fleet.held.map((row) => row.task)).toContain("paused");
    expect(fleet.ready.map((row) => row.task)).toContain("ready");
  });

  it("shows every worker the staff is running, not only the first twenty the snapshot lists", async () => {
    const { home, script } = fleetHome("artefact-workers-");
    const snapshot = join(home, "bearings.json");
    writeFileSync(snapshot, JSON.stringify({
      in_flight: [
        { id: "listed", state: "working", name: "Listed worker", doing: "harness busy" },
        { id: "finished", state: "done", name: "Finished worker", doing: "ready to land" },
      ],
    }));
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const workers = () => [
      { id: "listed", name: "Listed worker", state: "working" },
      { id: "finished", name: "Finished worker", state: "working" },
      { id: "paused-one", name: "Paused worker", state: "paused" },
      { id: "done-unlisted", name: "Done worker", state: "done" },
      { id: "cut-off", name: "Cut off worker", state: "working", doing: "building the board", since: "2026-10-29T04:12:00.000Z" },
      { id: "held-up", name: "Held up worker", state: "needs-decision" },
    ];
    const feed = new ArtefactFeed({ home, workers, ...files(home) });
    await feed.refresh();
    expect(feed.current().fleet?.live.map((row) => row.task)).toEqual(["listed", "cut-off"]);
    expect(feed.current().fleet?.ready.map((row) => row.task)).toEqual(["finished"]);
    expect(underwayItems(feed.current().fleet).map((item) => item.task)).toEqual(["cut-off", "listed"]);
  });

  it.each(["parked", "blocked"])("keeps a %s worker paused despite stale staff state", async (state) => {
    const { home, script } = fleetHome("artefact-held-worker-");
    const snapshot = join(home, "bearings.json");
    writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "worker", state, name: "Worker", doing: `${state} at test: 2 finding(s) · run: 01ABC` }] }));
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const feed = new ArtefactFeed({ home, ...files(home), decideChanges: async () => [], workers: () => [{ id: "worker", name: "Worker", state: "working" }] });
    await feed.refresh();
    const fleet = feed.current().fleet!;
    expect(fleetCounts(fleet).live).toBe(0);
    expect(fleetCounts(fleet).call).toBe(0);
    expect(fleet.held).toEqual([{ label: "Worker", task: "worker", status: "paused", detail: undefined }]);
  });

  it("keeps stale staff workers out when the snapshot reports finished or paused", async () => {
    const { home, script } = fleetHome("artefact-workers-hidden-");
    const snapshot = join(home, "bearings.json");
    writeFileSync(snapshot, JSON.stringify({
      in_flight: [
        { id: "merged-one", state: "done", name: "Merged worker", doing: "merged" },
        { id: "paused-one", state: "paused", name: "Paused worker" },
      ],
    }));
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const workers = () => [
      { id: "merged-one", name: "Merged worker", state: "working" },
      { id: "paused-one", name: "Paused worker", state: "working" },
      { id: "unlisted", name: "Unlisted worker", state: "in_flight" },
    ];
    const feed = new ArtefactFeed({ home, workers, decideChanges: async () => [], ...files(home) });
    await feed.refresh();
    expect(feed.current().fleet?.live.map((row) => row.task)).toEqual(["unlisted"]);
  });

  it("shows a running worker the snapshot stopped listing, though an earlier read listed it", async () => {
    const { home, script } = fleetHome("artefact-workers-dropped-");
    const snapshot = join(home, "bearings.json");
    writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "w5", state: "working", name: "Worker five" }] }));
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const workers = () => [{ id: "w5", name: "Worker five", state: "working" }];
    const feed = new ArtefactFeed({ home, workers, decideChanges: async () => [], ...files(home) });
    await feed.refresh();
    writeFileSync(snapshot, JSON.stringify({ in_flight: [{ id: "w6", state: "working", name: "Worker six" }] }));
    await feed.refresh();
    expect(feed.current().fleet?.live.map((row) => row.task).sort()).toEqual(["w5", "w6"]);
  });

  it("names a timed-out read as one in Flyd's log, not 'no reason given'", async () => {
    const { home, script } = fleetHome("artefact-why-");
    writeFileSync(script, "#!/bin/sh\nsleep 5\n", { mode: 0o755 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await new ArtefactFeed({ home, timeoutMs: 200, ...files(home) }).refresh();
      const log = warn.mock.calls.flat().join(" ");
      expect(log).toContain("fleet snapshot unreadable: timed out");
      expect(log).not.toContain("no reason given");
    } finally {
      warn.mockRestore();
    }
  }, 30_000);

  it("stops the script's whole process tree when a read times out, leaving nothing running", async () => {
    const { home, script } = fleetHome("artefact-tree-");
    const pidFile = join(home, "child.pid");
    // Like the bearings script: the work runs in children the shell waits on.
    writeFileSync(script, `#!/bin/sh\nsleep 30 &\necho $! > '${pidFile}'\nwait\n`, { mode: 0o755 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let child = 0;
    try {
      await new ArtefactFeed({ home, timeoutMs: 2_000, ...files(home) }).refresh();
      child = Number(readFileSync(pidFile, "utf8").trim());
      expect(child).toBeGreaterThan(0);
      await vi.waitFor(() => expect(alive(child)).toBe(false), { timeout: 5_000 });
    } finally {
      warn.mockRestore();
      if (child && alive(child)) process.kill(child, "SIGKILL");
    }
  }, 30_000);

  it("hands a failed read's refresh the last good read, so nothing on screen or the island changes", async () => {
    const { home, script } = fleetHome("artefact-lastgood-");
    const snapshot = join(home, "bearings.json");
    writeFileSync(snapshot, JSON.stringify(BEARINGS));
    writeFileSync(script, `#!/bin/sh\ncat '${snapshot}'\n`, { mode: 0o755 });
    const decideChanges = vi.fn(async (_changes: unknown[]) => [] as ExecutiveDecisionRecord[]);
    const feed = new ArtefactFeed({ home, decideChanges, ...files(home) });
    await feed.refresh();
    const good = feed.current();
    expect(good.landedByDay).toHaveLength(7);

    writeFileSync(script, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await feed.refresh();
      // The executive sees the same changes, so no call is decided afresh and rung again.
      expect(decideChanges.mock.calls[1]![0]).toEqual(decideChanges.mock.calls[0]![0]);
      expect(feed.current().fleet).toEqual(good.fleet);
      expect(feed.current().landedByDay).toEqual(good.landedByDay);
      expect(warn.mock.calls.flat().join(" ")).toContain("showing the read from");

      // A restarted view whose first read fails starts from the last good read kept on disk.
      const restarted = new ArtefactFeed({ home, decideChanges, ...files(home) });
      await restarted.refresh();
      expect(decideChanges.mock.calls[2]![0]).toEqual(decideChanges.mock.calls[0]![0]);
      expect(restarted.current().fleet).toEqual(good.fleet);
    } finally {
      warn.mockRestore();
    }
  });

  it("stops standing in for the fleet once the last good read is half an hour old", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { home, script } = fleetHome("artefact-oldgood-");
      writeFileSync(script, `#!/bin/sh\necho '${JSON.stringify(BEARINGS)}'\n`, { mode: 0o755 });
      const feed = new ArtefactFeed({ home, ...files(home) });
      await feed.refresh();
      writeFileSync(script, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      vi.setSystemTime(Date.now() + 31 * 60 * 1000);
      await feed.refresh();
      // The old read is not passed off as current: the screen keeps its list, the week chart waits.
      expect(feed.current().landedByDay).toBeUndefined();
      expect(warn.mock.calls.flat().join(" ")).not.toContain("showing the read from");
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("reads the snapshot past stray lines around its JSON", async () => {
    const { home, script } = fleetHome("artefact-noise-");
    writeFileSync(script, `#!/bin/sh\necho 'note: ledger cache refreshed'\necho '${JSON.stringify(BEARINGS)}'\n`, { mode: 0o755 });
    const feed = new ArtefactFeed({ home, ...files(home) });
    await feed.refresh();
    expect(feed.current().fleet!.unavailable).toBeUndefined();
    expect(feed.current().fleet!.live.map((row) => row.task)).toEqual(["a"]);
  });

  it("gives a read that has been slow more time, within a bound", () => {
    expect(fleetReadTimeout(undefined)).toBe(60_000);
    expect(fleetReadTimeout(10_000)).toBe(60_000);
    expect(fleetReadTimeout(40_000)).toBe(120_000);
    expect(fleetReadTimeout(500_000)).toBe(180_000);
  });
});

// George, 2026-10-29, on a "Needs you" artefact headed "Two decisions are needed on Flyd live
// activity: whether to ship fixes 1-3 from the report, and…": "if i click on this artefact on
// the sidebar, and it brings me here, it should give me details."
describe("a hold that puts several decisions to him", () => {
  const HOLD = "Flyd shows Working 0 while Firstmate runs 4 jobs: the executive projection drops live/ready rows (report data/flyd-live-activity/report.md). Two calls: (1) ship fixes 1-3 from the report first (pass live/ready through, read all in-flight or staff.json, trust Firstmate's own captain-hold signal) - yes/no; (2) which direction to build on top: V1 Departures (dark board), V2 Picture desk (running-first picture sheet), V3 Notch (island + one sheet; recommended, with V2 as the full window). Lab data/flyd-live-activity/lab.html, board http://127.0.0.1:4387/session/2290b69aee71629e";
  const answered = {
    title: "Flyd: stop hiding running work, finished labs and Firstmate decisions",
    notes: "Fixes 1-3 from data/flyd-live-activity/report.md. no-mistakes, yolo on (registry).",
    url: "https://github.com/GeorgeGally/flyd/pull/238",
    finished: "2026-10-29",
  };

  it("says each decision in one plain line, with its own options and the one the work recommends", () => {
    expect(holdDecisions(HOLD)).toEqual([
      { question: "Ship fixes 1-3 from the report first", options: ["Yes", "No"] },
      { question: "Which direction to build on top", options: ["V1 Departures", "V2 Picture desk", "V3 Notch"], recommended: "V3 Notch", note: "island + one sheet" },
    ]);
  });

  it("marks a decision a landed change already answered as done, and leaves the other open", () => {
    const decisions = decisionProgress(holdDecisions(HOLD), [answered]);
    expect(decisions[0]!.done).toBe("Done: Flyd: stop hiding running work, finished labs and Firstmate decisions (flyd #238)");
    expect(decisions[1]!.done).toBeUndefined();
  });

  it("does not call a decision done on a few plain words two tasks happen to share", () => {
    const decision = { question: "Which direction to build on top", options: ["V1", "V2"] };
    expect(decisionProgress([decision], [{ title: "Which direction to build the new pricing page", notes: "on top of the old one" }])[0]!.done).toBeUndefined();
  });

  it("never counts the report or lab that raised the decision, work that has not landed, or work from before the hold", () => {
    const report = { title: "Flyd live activity: why Working shows 0 (report + artefact)", notes: "Fixes 1-3 from data/flyd-live-activity/report.md, ready to read.", url: "https://github.com/GeorgeGally/flyd/pull/230", finished: "2026-10-29" };
    const lab = { title: "Lab: V1 Departures, V2 Picture desk, V3 Notch", url: "data/flyd-live-activity/lab.html", finished: "2026-10-29" };
    const unlanded = { ...answered, url: undefined };
    const earlier = { ...answered, finished: "2026-10-20" };
    for (const task of [report, lab, unlanded, earlier]) {
      expect(decisionProgress(holdDecisions(HOLD), [task], "2026-10-29").map((decision) => decision.done)).toEqual([undefined, undefined]);
    }
    expect(decisionProgress(holdDecisions(HOLD), [answered], "2026-10-29")[0]!.done).toMatch(/^Done: /);
  });

  it("splits a decision only at a colon outside its asides, and keeps a word like board or lab inside it", () => {
    expect(holdDecisions("(1) ship fixes 1-3 (report: data/x.md) - yes/no; (2) which lab direction to ship: V1, V2")).toEqual([
      { question: "Ship fixes 1-3", options: ["Yes", "No"] },
      { question: "Which lab direction to ship", options: ["V1", "V2"] },
    ]);
  });

  it("splits a decision numbered 1) 2) 3) into one question each, with its own answers", () => {
    expect(holdDecisions("Three calls before the Flyd today build finishes, see data/flyd-ui-lab/report.md 'Shipping Flyd today': 1) WhatsApp card on Today: remove it from the timeline, or keep it; 2) horoscope source: AstroVed (moon sign) or another; 3) News tab: anything beyond news, weather and horoscope?")).toEqual([
      { question: "WhatsApp card on Today", options: ["Remove it from the timeline", "Keep it"] },
      { question: "Horoscope source", options: ["AstroVed", "Another"] },
      { question: "News tab: anything beyond news, weather and horoscope?", options: ["No, that's all"] },
    ]);
  });

  it("keeps a hold that numbers its answers, not its questions, as one decision", () => {
    expect(holdDecisions("Pick one: 1) Departures 2) Picture desk")).toHaveLength(1);
  });

  it("keeps a numbered answer list under one question as one decision with those answers, whatever its punctuation", () => {
    expect(holdDecisions("Pick one: 1) Departures 2) Picture desk?")).toEqual([{ question: "Pick one", options: ["Departures", "Picture desk"] }]);
    expect(holdDecisions("Pick one: (1) Departures, (2) Picture desk, or (3) Notch?")).toEqual([{ question: "Pick one", options: ["Departures", "Picture desk", "Notch"] }]);
    expect(holdDecisions("Which direction? 1. Departures: big type, quiet 2. Picture desk (recommended)")).toEqual([
      { question: "Which direction?", options: ["Departures", "Picture desk"], recommended: "Picture desk" },
    ]);
  });

  it("puts each numbered question on its own card even when the lead-in says what or which", () => {
    const three = [
      { question: "WhatsApp card", options: ["Remove it", "Keep it"] },
      { question: "Horoscope source", options: ["AstroVed", "Another"] },
      { question: "News tab: anything beyond news, weather and horoscope?", options: ["No, that's all"] },
    ];
    expect(holdDecisions("Here's what I need from you: 1) WhatsApp card: remove it, or keep it; 2) horoscope source: AstroVed or another; 3) news tab: anything beyond news, weather and horoscope?")).toEqual(three);
    expect(holdDecisions("Which of these should I sort first? 1) WhatsApp card: remove it, or keep it; 2) horoscope source: AstroVed or another; 3) news tab: anything beyond news, weather and horoscope?")).toEqual(three);
  });

  it("splits a hold numbered (1) (2) into an instruction and a question", () => {
    expect(holdDecisions("(1) Tell me the new tab's name (2) Should I keep the lab version?").map((decision) => decision.question)).toEqual([
      "Tell me the new tab's name",
      "Should I keep the lab version?",
    ]);
  });

  it("puts a bracketed hold's instruction on its own card beside the question it is numbered with", () => {
    expect(holdDecisions("Two calls: 1) keep the lab version - yes/no; 2) tell me the new tab's name").map((decision) => decision.question)).toEqual([
      "Keep the lab version",
      "Tell me the new tab's name",
    ]);
  });

  it("marks the recommended answer with the same words its button shows", () => {
    expect(holdDecisions("1) WhatsApp card: keep it (recommended), or remove it; 2) News tab: anything else?")[0]).toEqual(
      { question: "WhatsApp card", options: ["Keep it", "Remove it"], recommended: "Keep it" },
    );
  });

  it("drops only a trailing board or lab location, never a plain word after board or lab", () => {
    expect(holdDecisions("(1) keep the lab version - yes/no; (2) which to keep: the old one, the new lab design. Lab data/x/lab.html, board http://127.0.0.1:4387/session/1")).toEqual([
      { question: "Keep the lab version", options: ["Yes", "No"] },
      { question: "Which to keep", options: ["The old one", "The new lab design"] },
    ]);
  });

  const fleetWith = (): FleetArtefact => ({
    ...parseBearings({ schema: "fm-bearings.v1", decisions_open: [{ id: "flyd-live-activity-direction", summary: "Two decisions are needed on Flyd live activity" }] }),
    generated: "2026-10-29T12:00:00Z",
  });
  const hold = `- [ ] flyd-live-activity-direction - Flyd live activity: pick a direction and ship the visibility fixes (repo: /repo/flyd) (kind: captain) (since 2026-10-29) (hold: fm-hold-v1:${Buffer.from(HOLD).toString("base64")})`;
  // The backlog says what the task did on the line under it, as firstmate writes it.
  const shippedFixes = "- [x] flyd-show-working - Flyd: stop hiding running work, finished labs and Firstmate decisions https://github.com/GeorgeGally/flyd/pull/238 (repo: /repo/flyd) (kind: ship) (merged 2026-10-29)\n  Fixes 1-3 from data/flyd-live-activity/report.md. no-mistakes, yolo on (registry).";

  it("asks only the decision still open, and settles the call once nothing is left to answer", () => {
    const now = Date.parse("2026-10-29T12:00:00Z");
    const row = enrichFleet(fleetWith(), parseBacklog([hold, shippedFixes].join("\n")), new Map(), now).calls[0]!;
    // The first decision is answered by the merged PR; the card asks the second, in one line.
    expect(row.question).toBe("Which direction to build on top");
    expect(row.choices).toEqual(["V1 Departures", "V2 Picture desk", "V3 Notch"]);
    expect(row.recommendation?.option).toBe("V3 Notch");
    expect(row.decisions?.map((decision) => Boolean(decision.done))).toEqual([true, false]);
    expect(row.ledgerOnly).toBeUndefined();
    // Both answered: it leaves Needs you as settled, never as a question he still owes.
    const settled = enrichFleet(fleetWith(), parseBacklog([
      hold,
      shippedFixes,
      "- [x] flyd-direction - Flyd: build V3 Notch on the live activity screen https://github.com/GeorgeGally/flyd/pull/240 (repo: /repo/flyd) (kind: ship) (merged 2026-10-29)",
    ].join("\n")), new Map(), now).calls[0];
    expect(settled?.ledgerOnly).toBe(true);
  });
});

describe("the CapFive lab questions artefact", () => {
  const hold = "Review http://127.0.0.1:4387/session/abc and 1. Opinion section: back with member Knowledge Hub posts in an Opinion category, hide when empty, or drop? 2. Reports band heading: Latest reports as built, or Latest deals? 3. V5 tombstones: keep without date captions as built, or restore captions? http://127.0.0.1:4387/session/abc";

  it("says each question once, with its choices", () => {
    const decisions = holdDecisions(hold);
    expect(decisions.map((decision) => decision.question)).toEqual([
      expect.stringMatching(/^Opinion section/),
      expect.stringMatching(/^Reports band heading/),
      expect.stringMatching(/^V5 tombstones/),
    ]);
    expect(decisions[1]!.options.length).toBeGreaterThanOrEqual(2);
  });

  it("never gives two links to the same review, and prefers the Liesel board", () => {
    expect(reviewLinks(["http://127.0.0.1:4387/session/abc", "http://127.0.0.1:4387/session/abc."])).toEqual([{ label: "Open design review", url: "http://127.0.0.1:4387/session/abc" }]);
    expect(reviewLinks(["http://127.0.0.1:4387/session/abc", "http://127.0.0.1:4747/board/cap5"])).toEqual([{ label: "Open board", url: "http://127.0.0.1:4747/board/cap5" }]);
    expect(reviewLinks(["http://127.0.0.1:4387/session/abc"], "http://127.0.0.1:4387/session/abc")).toEqual([]);
  });

  it("links the Pierre board itself, not the board with the colon after it", () => {
    const hold = "Choose the Pierre hardware design direction on http://127.0.0.1:4747/board/e4dc64c8844fac7a: Monza, Receiver, Sleeve, Studio, or Radio.";
    expect(reviewLinks(proseLinks(hold))).toEqual([{ label: "Open board", url: "http://127.0.0.1:4747/board/e4dc64c8844fac7a" }]);
  });

  it("shows the Pierre pick with a picture of its board as it stands, ahead of the lab's older shots", () => {
    const hold = "Choose the Pierre hardware design direction on http://127.0.0.1:4747/board/e4dc64c8844fac7a: Monza, Receiver, Sleeve, Studio, or Radio.";
    const fleet = parseBearings({ decisions_open: [{ id: "pierre-hardware-lab", summary: "Pierre: hardware-style redesign lab" }] });
    const backlog = parseBacklog(`- [ ] pierre-hardware-lab - Pierre: hardware-style redesign lab (since 2026-11-06) (hold: fm-hold-v1:${Buffer.from(hold).toString("base64")})`);
    const extras = new Map([["pierre-hardware-lab", { at: "2026-11-08T03:00:00Z", shots: ["board.png", "reference.png"] }]]);
    const [row] = enrichFleet(fleet, backlog, extras, Date.parse("2026-11-09T00:00:00Z")).calls;
    expect(row!.board).toBe("e4dc64c8844fac7a");
    // Not pictured yet: the card keeps the lab's own shots and its link.
    expect(callItems({ ...fleet, calls: [row!] })[0]!.shots!.map((shot) => shot.label)).toEqual(["board.png", "reference.png"]);
    const [item] = callItems({ ...fleet, calls: [{ ...row!, boardShot: 1794000000000 }] });
    expect(item!.shots).toEqual([{ src: "/api/board-shot?board=e4dc64c8844fac7a&v=1794000000000", label: "Board for Pierre: hardware-style redesign lab" }]);
    expect(item!.links).toContainEqual({ label: "Open board", url: "/open-board/e4dc64c8844fac7a" });
  });

  it("gives an update that names its board only in its words a picture of the board, Flyd's opener and words the phone opens", () => {
    const fleet = parseBearings({ in_flight: [{ id: "deck-bar", state: "working", name: "Move the deck bar", doing: "harness busy" }] });
    const note = "Deck bar is above the tracklist at 1440 and 390, reply posted on http://127.0.0.1:4747/board/ceecabda1bfc42e7";
    const [row] = enrichFleet(fleet, new Map(), new Map([["deck-bar", { at: "2026-11-12T03:00:00Z", note }]])).live;
    expect(row!.board).toBe("ceecabda1bfc42e7");
    const [item] = underwayItems({ ...fleet, live: [{ ...row!, boardShot: 1794000000000 }] });
    expect(item!.shots).toEqual([{ src: "/api/board-shot?board=ceecabda1bfc42e7&v=1794000000000", label: "Board for Move the deck bar" }]);
    expect(item!.links).toEqual([{ label: "Open board", url: "/open-board/ceecabda1bfc42e7" }]);
    expect(item!.detail).toBe("Deck bar is above the tracklist at 1440 and 390, reply posted on http://macbook-pro-3.tail46029c.ts.net:4747/board/ceecabda1bfc42e7");
  });

  it("leads with the screenshot an update names, ahead of the board's own picture", () => {
    const fleet = parseBearings({ in_flight: [{ id: "deck-bar", state: "working", name: "Move the deck bar", doing: "harness busy" }] });
    const note = "Deck bar is above the tracklist, reply posted on http://127.0.0.1:4747/board/ceecabda1bfc42e7";
    const extras = new Map([["deck-bar", { note, shots: ["after-390.png", "after-1440.png"], namedShot: "after-390.png" }]]);
    const [row] = enrichFleet(fleet, new Map(), extras).live;
    const [item] = underwayItems({ ...fleet, live: [{ ...row!, boardShot: 1794000000000 }] });
    expect(item!.shots!.map((shot) => shot.label)).toEqual(["after-390.png", "after-1440.png"]);
    // Without a named picture, the board as it stands still comes first.
    const [plain] = underwayItems({ ...fleet, live: [{ ...row!, namedShot: undefined, boardShot: 1794000000000 }] });
    expect(plain!.shots).toEqual([{ src: "/api/board-shot?board=ceecabda1bfc42e7&v=1794000000000", label: "Board for Move the deck bar" }]);
  });

  it("finds the screenshot a status line names among the task's own files, and nothing else", () => {
    const files = ["shots/after-390.png", "before.png"];
    expect(namedShotIn("done: bar moved, shot at /home/x/firstmate/data/deck-bar/shots/after-390.png; reply posted", "deck-bar", files)).toBe("shots/after-390.png");
    expect(namedShotIn("done: see before.png", "deck-bar", files)).toBe("before.png");
    expect(namedShotIn("done: see /tmp/elsewhere/other.png", "deck-bar", files)).toBeUndefined();
    expect(namedShotIn("done: see /home/x/firstmate/data/lab-x/before.png", "deck-bar", files)).toBeUndefined();
    expect(namedShotIn("done: see /home/x/firstmate/data/lab-x/shots/after-390.png", "deck-bar", files)).toBeUndefined();
    expect(namedShotIn("done: no picture named", "deck-bar", files)).toBeUndefined();
  });

  it("puts the screenshot a worker's last line names first on its card", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-named-shot-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    mkdirSync(join(home, "data", "deck-bar"), { recursive: true });
    const big = Buffer.alloc(20_000, 1);
    writeFileSync(join(home, "data", "deck-bar", "after-1440.png"), big);
    writeFileSync(join(home, "data", "deck-bar", "after-390.png"), Buffer.alloc(20_000, 2));
    utimesSync(join(home, "data", "deck-bar", "after-390.png"), new Date("2026-11-01"), new Date("2026-11-01"));
    writeFileSync(join(home, "state", "deck-bar.status"), `done: deck bar moved, shot at ${join(home, "data", "deck-bar", "after-390.png")}; reply posted on http://127.0.0.1:4747/board/ceecabda1bfc42e7\n`);
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\necho '${JSON.stringify({ in_flight: [{ id: "deck-bar", state: "working", name: "Move the deck bar", doing: "harness busy" }] })}'\n`, { mode: 0o755 });
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none") });
    await feed.refresh();
    const [row] = feed.current().fleet!.live;
    expect(row).toMatchObject({ namedShot: "after-390.png", board: "ceecabda1bfc42e7" });
    expect(row!.shots![0]).toBe("after-390.png");
    expect(feed.shotPath("deck-bar", "after-390.png")).toBe(join(home, "data", "deck-bar", "after-390.png"));
  });

  it("pictures a card's board in the background and serves only boards a card names", async () => {
    const home = mkdtempSync(join(tmpdir(), "artefact-board-"));
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "state"));
    mkdirSync(join(home, "data"));
    const hold = "Choose the Pierre hardware design direction on http://127.0.0.1:4747/board/e4dc64c8844fac7a: Monza or Radio.";
    writeFileSync(join(home, "data", "backlog.md"), `- [ ] pierre-hardware-lab - Pierre: hardware-style redesign lab (since 2026-11-06) (hold: fm-hold-v1:${Buffer.from(hold).toString("base64")}) (hold-kind: decision)\n`);
    writeFileSync(join(home, "state", "pierre-hardware-lab.status"), "needs-decision: pick a direction\n");
    writeFileSync(join(home, "bin", "fm-bearings-snapshot.sh"), `#!/bin/sh\necho '${JSON.stringify({ decisions_open: [{ id: "pierre-hardware-lab", summary: "Pierre: hardware-style redesign lab" }] })}'\n`, { mode: 0o755 });
    const taken: string[] = [];
    const boards = new BoardShots({
      root: join(home, "shots"),
      capture: async (key, png) => {
        taken.push(key);
        writeFileSync(png, "png");
        return true;
      },
    });
    const feed = new ArtefactFeed({ home, memoryFile: join(home, "none"), newsFile: join(home, "none"), tasteFile: join(home, "none"), boards });
    const pictured = new Promise<void>((resolve) => feed.onRefresh(() => { if (feed.current().fleet?.calls[0]?.boardShot) resolve(); }));
    await feed.refresh();
    await pictured;
    expect(taken).toEqual(["e4dc64c8844fac7a"]);
    expect(feed.boardShotPath("e4dc64c8844fac7a")).toBe(join(home, "shots", "e4dc64c8844fac7a.png"));
    expect(feed.boardShotPath("someotherboard")).toBeNull();
  });
});

describe("board pictures", () => {
  it("opens a loopback board on the tailnet name, or the address FLYD_LIESEL_URL gives", () => {
    expect(lieselPublicOrigin({})).toBe(LIESEL_TAILNET_ORIGIN);
    expect(lieselPublicOrigin({ FLYD_LIESEL_URL: "https://liesel.example.ts.net/" })).toBe("https://liesel.example.ts.net");
    expect(publicBoardUrl("on http://127.0.0.1:4747/board/abc123 and https://localhost:4747/board/def456.", "https://m.ts.net:4747"))
      .toBe("on https://m.ts.net:4747/board/abc123 and https://m.ts.net:4747/board/def456.");
    // Only board links move: other local pages, and other ports, stay as they are.
    expect(publicBoardUrl("http://127.0.0.1:4387/session/abc http://127.0.0.1:4747/api/x", "https://m.ts.net:4747")).toBe("http://127.0.0.1:4387/session/abc http://127.0.0.1:4747/api/x");
  });

  it("knows a Liesel board from its link, and nothing else", () => {
    expect(lieselBoardKey("http://127.0.0.1:4747/board/e4dc64c8844fac7a")).toBe("e4dc64c8844fac7a");
    expect(lieselBoardKey("http://localhost:4747/board/e4dc64c8844fac7a:")).toBe("e4dc64c8844fac7a");
    expect(lieselBoardKey("http://127.0.0.1:4387/session/abc123")).toBeUndefined();
    expect(lieselBoardKey("https://example.com/board/e4dc64c8844fac7a")).toBeUndefined();
  });

  it("opens the board headless on a throwaway profile, never his browser or keychain", () => {
    const args = captureArgs("http://127.0.0.1:4747/board/abc123", "/tmp/out.png", "/tmp/profile");
    expect(args).toEqual(expect.arrayContaining(["--headless=new", "--user-data-dir=/tmp/profile", "--use-mock-keychain", "--password-store=basic", "--screenshot=/tmp/out.png"]));
    expect(args.at(-1)).toBe("http://127.0.0.1:4747/board/abc123");
  });

  it("takes a board again once its picture is old, and rests one Chrome could not picture", async () => {
    const root = mkdtempSync(join(tmpdir(), "board-shots-"));
    let now = 1_000_000;
    let works = false;
    const asked: string[] = [];
    const boards = new BoardShots({ root, now: () => now, capture: async (key, png) => { asked.push(key); if (works) writeFileSync(png, "png"); return works; } });
    expect(boards.want("abc123")).toBeNull();
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    // Failed: not asked again while it rests.
    expect(boards.want("abc123")).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toHaveLength(1);
    now += 11 * 60_000;
    works = true;
    const changed = new Promise<void>((resolve) => boards.onChange(resolve));
    boards.want("abc123");
    await changed;
    const picture = boards.picture("abc123")!;
    expect(readFileSync(picture.path, "utf8")).toBe("png");
    // Fresh: shown as it is, not taken again.
    now = picture.at + 60_000;
    expect(boards.want("abc123")).toEqual(picture);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toHaveLength(2);
    expect(boards.want("../etc")).toBeNull();
  });
});

describe("a call's board, said by its name", () => {
  it("labels the start-button call's board picture and link with the board's own name, never 'The board'", () => {
    const fleet = parseBearings({ decisions_open: [{ id: "dir-start-board-calls", summary: "Start buttons beyond approved Numbers and Terminal" }] });
    const row = fleet.calls[0]!;
    fleet.calls[0] = {
      ...row, choices: ["Teletext", "Test card"], url: "http://127.0.0.1:4747/board/2f91aa58f2222856", board: "2f91aa58f2222856", boardShot: 7,
      references: [{ label: "Open board", url: "http://127.0.0.1:4747/board/e9a23aab1684b277" }],
      boardNames: { "2f91aa58f2222856": "DIR start control", e9a23aab1684b277: "dead-internet-radio" },
    };
    const [call] = callItems(fleet);
    expect(call!.shots).toEqual([{ src: "/api/board-shot?board=2f91aa58f2222856&v=7", label: "DIR start control board" }]);
    expect(call!.links!.map((link) => link.label)).toEqual(["Open DIR start control board", "Open dead-internet-radio board"]);
  });
});

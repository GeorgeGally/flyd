# PRD O8 — Verified outcomes: done-when becomes checks

**Status:** Plan only. Not built or tested. Rewritten after review of the first draft.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

Mostly already built. `Objective.finalOutcome` records `verified | short | unverified | accepted_as_is`; `outcomeOf()` reads it; an independent checker from a different model family reviews every final result; `runtime/delivered.ts` tracks whether George was shown it. The draft's `VerificationReceipt` and `DeliveryReceipt` would have duplicated all of that.

The real weakness is narrower. **"Verified" today means a second model read the worker's report and agreed.** Only code work has a real check (`intelligence/executive/finished-check.ts` reads the pull request or commit from GitHub). For everything else the checker judges prose. Octopus's rule is that a mark comes from a verifier that looked at the thing, and that the contract written before the work *is* the plan.

## What George gets

When Flyd says something is done, it has looked at the thing itself wherever a look is possible: the build is green, the file is on disk, the draft exists, the page loads. When no look is possible, Flyd says "not independently checked" in plain words. He never has to ask "but did it actually work?".

> Flyd: "Grafix fix is on `fix/ci-cache`, CI green on that branch, 3 files changed. Land it?"
> not: "FirstMate reports the fix is complete."

## What exists (verified in source)

- `cli/src/command/cos/types.ts` — `finalOutcome`, `pendingReport.verifiedState`, `verificationRetry`, `leaderReview`.
- `cli/src/command/cos/tick.ts` — final acceptance prompt (~line 1028), independent checker chain (`checkerModelChain`, `modelFamily`, ~line 1458), refusal when no independent family is configured (~line 463).
- `cli/src/intelligence/executive/finished-check.ts`, `verify-outcome.ts` — reads PR merged / commit on default branch.
- `cli/src/runtime/delivery-evidence.ts` — whether the running build contains a commit.
- `cli/src/runtime/delivered.ts` — `held | sending | owed | shown | screened | gave_up | withdrawn`.

## What is missing

1. `doneWhen` is free text. Nothing turns "CI green on the fix branch" into a check that reads CI.
2. Outside code, there are no deterministic checks at all (labs, documents, calendar, drafts, research).
3. Nothing ties the checked artefact to the delivered artefact; a file edited after the check is still reported as verified.
4. The checker may accept a claim whose cited evidence does not exist.

## Requirements

- **R1 Probes.** At intake, each `doneWhen` item is compiled into a check: a deterministic read-only **probe** when one fits, otherwise a **judge** item for the existing checker. The probe list is closed and small (see spec).
- **R2 Verified means probed.** `verified` requires every probe to pass and every judge item to pass. A probe that cannot be read is `unknown`, and any `unknown` makes the outcome `unverified` with the reason in plain words. `unknown` never counts as pass.
- **R3 Evidence must exist.** A judge item passes only if each evidence reference it cites resolves (file exists, URL in the run's record, event in the store).
- **R4 What was checked is what is delivered.** File artefacts carry a content hash taken at check time. Delivery re-reads the hash; a mismatch re-runs the probes once before anything is said.
- **R5 Rounds use it.** A round objective (R6-5) takes its `doneWhen` from the thread, so a fix is verified by `ci_green` on the fix branch, not by a report.
- **R6 No new record.** Probe results are stored on `finalOutcome`. No marks store, no receipts table.

## Not doing

No new task ledger. No "read" acknowledgements invented for surfaces that cannot report them. No probe that writes, sends or logs in. No probe types authored by a model.

## Success measures (on the Mac, real work)

- Share of `done` objectives with at least one probe: ≥ 70% for coding, ≥ 40% overall within 30 days.
- Objectives marked `verified` that George later corrects as not done: **0 of the next 20** (read from the attention ledger, O10).
- Every `unverified` outcome is said as unverified in chat: 100%.
- Shadow period: probe/judge disagreement rate recorded; each disagreement read by hand before switching on.

**Kill criterion:** if after 30 days fewer than 25% of objectives get any probe, the probe list is wrong; stop and rethink before adding types.

## Depends on

Nothing new. Builds on the Dec 6 durable-completion and Dec 7 objective-ticket plans already on `main`. Needed by O1, O4, O5, O10 and R6-5.

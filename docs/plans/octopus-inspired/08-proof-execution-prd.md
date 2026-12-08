# PRD O8 — Verified means an effect was checked

**Status:** Plan only. Not built or tested. Third revision: George's decisions of 2026-12-08, then an independent review.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

**This facet is the foundation.** Everything that learns or acts on its own depends on it.

## Verdict on the first draft

Mostly already built (`Objective.finalOutcome`, `outcomeOf()`, a checker step, delivery states). Its new receipts would have duplicated that. The real weakness: "verified" today mostly means a second model read the worker's report and agreed. Only code has a real look (`intelligence/executive/finished-check.ts` reads the pull request or commit).

## What the independent review changed

- The second revision said "at least one probe passes ⇒ verified". That lets a trivial probe (a report file exists) promote a model-judged result. **Verification is now per done-when item**, and what is shown as checked is the probe's own claim, not the free text.
- It claimed the final checker is always from a different model family. It is not: final acceptance falls back to the quick models when no other family is configured (`command/cos/tick.ts` `defaultCheck`, `lib/config.ts` `checkerModelChain`). Only preflight refuses. Closing that is new work here.
- It set a target for the share of work reaching "verified". A target invites trivial probes. Removed.

## The rule

> Each done-when item is either a **probe claim** (a deterministic, read-only look at the effect, such as "CI is green on branch X") or a **judged item** (a checker's reading).
> An objective is **`verified` only when every done-when item is an outcome probe claim and every one passed.** A probe that only shows something exists never makes work verified.
> If the items passed but some were only judged, it is **`reviewed`**, and Flyd says which parts it actually looked at.
> Only probe results are ever used as learning evidence or as licence to act alone.

## What George gets

> "Grafix fix is on `fix/ci-cache`. Checked: CI green on that branch, default branch untouched, 3 files changed. Land it?"

> "The market research brief is done. I checked the file is there and the six sources load; the conclusions are reviewed, not something I can check by looking."

He never has to ask "but did it actually work?", and Flyd never says "verified" about something only a model agreed with.

## Requirements

- **R1 Probes from a closed list.** Intake writes each done-when item either as a structured probe item or as free text. A probe never stands in for a free-text item: no step decides that a probe "covers" a sentence. Each probe has a fixed claim sentence, and that sentence is what appears as checked.
- **R2 Five states.** `verified` (all items are probe claims, all passed), `reviewed` (no item failed; at least one was only judged), `short` (an item failed), `unverified` (a probe could not be read, or no independent checker was available for a judged item), `accepted_as_is` (unchanged).
- **R3 Independent or nothing.** A judged item counts only if the checker is from a different model family than every builder. No such model available ⇒ `unverified`. No falling back to the same family.
- **R4 Evidence must exist.** A judged item passes only if every reference it cites resolves.
- **R5 What was checked is what is delivered.** File artefacts carry a content hash from check time; delivery re-reads it; a mismatch re-runs the probes once.
- **R6 Autonomous action needs a probe that tests the outcome.** A round objective (R6-5) must have at least one outcome probe or it may not act alone. Automatic landing (T2) needs `verified`. An offer to George ("land it?") may be made on `verified` or `reviewed`, with the wording saying which parts were looked at.
- **R7 A limit probe.** "None of this run's commits reached the default branch except through Flyd" is a probe, run on every piece of work Flyd started. George pushing his own work does not trip it. It is how limits are checked on workers Flyd cannot sandbox (O5).
- **R7a Probes are read-only and run nothing.** No probe executes project code on the Mac. Tests are checked by reading CI for the pushed branch. A local test-run probe would need per-project commands and a sandbox that do not exist, and is not part of this plan.
- **R8 Learning evidence is item-level.** O1, O4 and O10 may use a probe's result. They may not use `reviewed`, and may not use `verified` on historical records that have no probe results.
- **R9 No new record.** Results live on `finalOutcome`.

## Not doing

No marks store. No "read" acknowledgements invented for surfaces that cannot report them. No probe that writes, sends or logs in. No probe types written by a model. No target for how much work is "verified".

## Success measures (on the Mac, real work)

- Of the next 20 objectives closed as `verified`: **none** later corrected by George as not done.
- Every `reviewed` or `unverified` delivery says in plain words what was and was not looked at.
- Autonomous round actions without an outcome probe: 0.
- Reported for information only, with no target: how many done-when items were probe claims.

**Kill rule:** if a `verified` result is found not done twice in the first 20, a probe is lying; stop and fix the probe before anything else is built on it.

## Depends on

Nothing new. **Everything else depends on this.** A minimal subset (`ci_green`, `branch_exists`, `diff_only_touches`, `run_commits_not_on_default`) ships with the Stage 1 slice; the rest in Stage 2. Before Stage 2 switches on, check the Mac has models from at least two families configured; with one, every judged item is `unverified`, and Flyd tells George once that a checker model is missing.

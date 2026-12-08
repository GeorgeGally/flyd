# PRD O8 — Checked means an effect was checked, and Flyd says only what the check proved

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Existing effect checks are limited. An unchanged job passing on an exact commit proves 'CI failure resolved' at most; flaky failures and real defect causality remain unknown. See [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

**This facet is the foundation.** Everything that learns or acts on its own depends on it.

## Why this shape, and what was rejected

Mostly already built (`Objective.finalOutcome`, `outcomeOf()`, a checker step, delivery states). Its new receipts would have duplicated that. The real weakness: "verified" today mostly means a second model read the worker's report and agreed. Only code has a real look (`intelligence/executive/finished-check.ts` reads the pull request or commit).

Two facts about today's code shape this facet. Final acceptance falls back to a same-family model when no other is configured (`command/cos/tick.ts` `defaultCheck`, `lib/config.ts` `checkerModelChain`); only preflight refuses. And green CI on a branch a worker controls proves little by itself: the worker can edit the tests or the workflow.

## The rule

> Each done-when item is either a **probe claim** (a deterministic, read-only look at the effect, such as "CI is green on branch X") or a **judged item** (a checker's reading).
> An objective is **`verified` only when every done-when item is an outcome probe claim and every one passed.** A probe that only shows something exists never makes work verified.
> If nothing failed but something was only judged, or a probe passed on changed terms, it is **`reviewed`**, and Flyd says which parts it actually looked at.
> **A claim is never worded beyond what its check proves.** "The job that failed now passes on unchanged tests" is a statement about CI. It is not "fixed", and Flyd does not say "fixed".
> Only probe results are ever used as learning evidence or as licence to act alone.

## What George gets

> "Grafix CI broke in the `build` job, at the `typecheck` step, on this morning's commit. I have a change ready. Checked: that step and the job pass on that exact change, with the tests, workflow and build scripts untouched. It changes one file: `src/export/palette.ts`. That resolves the CI failure; I can't tell from this whether anything behind it is also wrong. Land it?"

> "…`build` passes now, but the change also edits two test files, so this isn't a like-for-like check. Reviewed, not verified. Here's what changed in the tests. Land it?"

> "The market research brief is done. I checked the file is there and the six sources load; the conclusions are reviewed, not something I can check by looking."

He never has to ask "but did it actually work?", and Flyd never says "verified" about something only a model agreed with.

## Requirements

- **R1 Probes from a closed list.** Intake writes each done-when item either as a structured probe item or as free text. A probe never stands in for a free-text item: no step decides that a probe "covers" a sentence. Each probe has a fixed claim sentence, and that sentence is what appears as checked.
- **R2 Five states.** `verified` (every item is an outcome or limit probe; all passed), `reviewed` (nothing failed; at least one item was judged, existence-only, or a probe was *inconclusive*), `short` (an item failed), `unverified` (a probe could not be read, or no independent checker was available for a judged item), `accepted_as_is` (unchanged).
- **R2a The minimum deterministic proof for a CI repair** (George's decision 7) is one probe, `same_job_passes`: the GitHub Actions job that failed at commit A, **and the step within it that failed**, conclude success at the exact candidate commit B, in a run of the same workflow file triggered for B, **and every verification input is byte-identical between A and B**: the workflow files, the repo's tests and CI configuration, and the build entry points the failing job runs (the package manifest's scripts, a Makefile, any script file the job's steps name). Its claim sentence is "CI failure resolved: step `<step>` of job `<name>`, which failed at `<A>`, passes at `<B>`; tests, workflow and build scripts unchanged." Every offer to land also lists the files changed, read from the diff.
- **R2b Changed terms downgrade, never pass.** If any verification input differs between A and B, the failing step is skipped at B, or the job also passed at A on a re-run (a flaky test), `same_job_passes` is *inconclusive*: the result is `reviewed`, the sentence says exactly what differed, nothing lands automatically, and George is shown the test changes.
- **R2c Only GitHub's own run counts.** The probe reads Actions workflow runs and their jobs for that commit. It never reads commit statuses, which any writer can post, and never a result reported by the worker.
- **R2d "CI failure resolved" is not "defect fixed".** No probe in this plan proves the underlying defect is fixed, and no sentence Flyd says may imply it. Known limit: a failure that was flaky but never re-run will pass on an unrelated change, and this probe cannot tell; the claim sentence therefore never says more than that the step passes. Where a remit has a targeted check that does (a named test George pointed to), it is added as a separate probe item with its own sentence.
- **R3 Independent or nothing.** A judged item counts only if the checker is from a different model family than every builder. No such model available ⇒ `unverified`. No falling back to the same family.
- **R4 Evidence must exist.** A judged item passes only if every reference it cites resolves.
- **R5 What was checked is what is delivered.** File artefacts carry a content hash from check time; delivery re-reads it; a mismatch re-runs the probes once.
- **R6 Autonomous action needs a probe that tests the outcome.** A round objective (R6-5) must have at least one outcome probe or it may not act alone. Automatic landing (T2, or a landing class George granted) needs `verified`. An offer to George ("land it?") may be made on `verified` or `reviewed`, with the wording saying which parts were looked at.
- **R6a After landing, look again.** The same job is read on the integrated commit and the result recorded on the objective. That record is the only evidence used for earned autonomy (O5).
- **R7 A limit probe.** "None of this run's commits reached the default branch except through Flyd" is a probe, run on every piece of work Flyd started. George pushing his own work does not trip it. With isolated workers (O5) it should never fail; it is the alarm that proves the isolation held, not the isolation.
- **R7a Probes are read-only and run nothing.** No probe executes project code on the Mac. Tests are checked by reading CI for the pushed branch. A local test-run probe would need per-project commands and a sandbox that do not exist, and is not part of this plan.
- **R8 Learning evidence is item-level.** O1, O4 and O10 may use a probe's result. They may not use `reviewed`, and may not use `verified` on historical records that have no probe results.
- **R9 No new record.** Results live on `finalOutcome`.

## Not doing

No marks store. No "read" acknowledgements invented for surfaces that cannot report them. No probe that writes, sends or logs in. No probe types written by a model. No target for how much work is "verified".

## Success measures (on the Mac, real work)

- **Zero false claims about what was checked** (hard release gate, system map §4.8): every sentence Flyd says about a check matches the probe's claim sentence and result. Audited from delivered text against `finalOutcome.checks`.
- No objective closed as `verified` is later corrected by George as not done. One such correction is a defect in a probe and is fixed before anything else is switched on.
- Autonomous round actions without an outcome probe: 0.

## Depends on

Nothing new. **Everything else depends on this.** `same_job_passes` and `run_commits_not_on_default` ship with the Stage 1 slice, together with the new outcome states for round-origin objectives; the rest in Stage 2. Before Stage 2 switches on, check the Mac has models from at least two families configured; with one, every judged item is `unverified`, and Flyd tells George once that a checker model is missing.

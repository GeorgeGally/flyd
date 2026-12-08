# PRD O10 — The attention ledger: learning when to speak and when to stay quiet

**Status:** Plan only. Not built or tested. Rewritten after review of the first draft.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

Rejected in its drafted form. It proposed `OperationalPolicyTrial` records with cohorts, preregistered paired evaluations and "safe A/B".

- **There is one user.** Flyd speaks unprompted a handful of times a week. No trial on that volume will ever reach a conclusion; the machinery would run forever and decide nothing.
- **The machinery it leaned on is dead.** `intelligence/policies/policy-registry.ts` (propose → evaluate → canary → active → rollback) has no importer. `intelligence/evaluation/episode-replay.ts` is used only by it and by `decision-workflows/playbook-candidates.ts`.
- **It was scheduled last**, as the tenth feature. But every other facet's success measure is "did George act on it, correct it or ignore it?". That has to be recorded first.

What does work today is small and real: `runtime/initiative/outcomes.ts` `originScoreBar()` raises the bar for an initiative origin after George marks its cards not helpful. That is the right pattern: a bounded knob moved by what George did.

## What George gets

Flyd gets better at judging the moment. Things he always acts on arrive sooner. Things he ignores get bundled, slowed or dropped without him ever configuring anything. If he says "tell me sooner about X" or "stop telling me about Y", that sticks immediately and outranks anything Flyd learned. If he asks "what have you changed about how you interrupt me?", there is a short true answer.

This follows the locked decision of 2026-10-30: no interruption cap; Flyd tells him what he needs when he needs it and reads the vibe.

## Requirements

**Part A — record (build early, see system map §5)**

- **R1 Every unprompted message is one ledger entry**: what it was about, which remit or origin it came from, when.
- **R2 What happened next is read from what George did, not from a rating.** Within a window: *acted* (his reply resumed the wait, he said land/yes/do it, he opened the artefact), *corrected* (a correction on that objective), *dismissed* (snooze, "not now", "drop it"), *ignored* (nothing in 48 hours), *wanted sooner* ("why didn't you tell me"), *too much* ("stop", "enough about X"). Existing explicit ratings (`outcome-review.ts`) are kept as one more input, never asked for.
- **R3 No new prompts to George.** Recording must add zero messages.

**Part B — tune (build after O1 tier 1)**

- **R4 A closed list of knobs**, each with hard bounds, in one readable file: per-signal cadence, per-origin score bar (exists), bundle-or-now threshold per remit, end-of-day digest on/off, back-after-gap hours, daily cap on round objectives.
- **R5 Rules, not trials.** Fixed rules move one knob one step: three ignored in a row from one origin → slow or raise its bar one step; acted → restore one step; "wanted sooner" → drop the bar for that origin to its floor at once; "too much" → raise to its ceiling at once. George's stated preference pins a knob; learning never overrides a pin.
- **R6 Every change is a self-change under O1**: a file edit with an undo receipt, a note on the self-remit thread, and automatic revert if the next window is worse.
- **R7 Guard against the lazy optimum.** Saying nothing also gets ignored less. Verified outcomes delivered per week must not fall below the trailing baseline as a result of tuning; if it does, the last change reverts.
- **R8 Authority, consent and outward rules are not knobs.** Nothing here can touch `mayDo`, consent, `FLYD_AUTONOMY` or model routing.

## Not doing

No trials, cohorts or A/B. No learning over relationship or personal content; the ledger holds keys and reactions, not message text. No usefulness surveys. No model-routing changes (model choice stays with `npm run evals:chat`, per AGENTS).

## Success measures (on the Mac)

- Two-week baseline first: share of unprompted messages George acted on. Then: acted-on share rises by at least 15 points within 60 days of Part B, with verified outcomes per week not lower.
- "Why didn't you tell me" events: each one moves a knob the same day; the same origin does not produce a second within 30 days.
- Ledger coverage: every `shown` delivery has an entry; every entry gets a reaction or `ignored` within 48 hours.

**Kill criterion:** if 60 days of Part B shows no rise in acted-on share, keep Part A (other facets need it) and remove the tuning rules.

## Decisions needed from George

Delete `policy-registry.ts` and, if playbook candidates do not need it, `episode-replay.ts`?

## Depends on

Part A: `runtime/delivered.ts` only. Part B: O1 (self-change with revert), O2 (cadence knobs live on descriptors), O3 (self-remit).

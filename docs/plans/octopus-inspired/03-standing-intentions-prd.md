# PRD O3 — Remits Flyd proposes, reviews and retires

**Status:** Plan only. Not built or tested. Rewritten after review of the first draft.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

Rejected as a separate system. It proposed a `StandingIntentPolicy` on Objectives. Flyd already has the record for a responsibility that outlives one objective: `StandingResponsibility` in `cli/src/command/entourage/responsibilities.ts`, with acceptance, pause, revoke and erasure, linked from `Objective.responsibilityId`. Entourage R6 adds its notebook, rounds and permissions. A second "standing intention" beside it would give George two kinds of ongoing thing to keep straight.

The word used from here on is **remit**: a `StandingResponsibility` and its notebook.

## What R6 still lacks

R6 gives a remit hands (rounds) and eyes (signals). Three things from Octopus are still missing:

1. **Flyd never suggests a remit.** Every remit starts with George saying "look after X". In Octopus the system creates its own goals under policy.
2. **Remits never get reviewed.** Nothing notices that a remit has produced nothing for two months, or that its watches are noise.
3. **Nobody looks after Flyd.** Six separate learners pick at Flyd's failures (see O1). None of them owns the outcome.

## What George gets

> Flyd: "Third time this month you've asked me to check whether the market vendor payments came in. Want me to just keep on top of that? I'd look each Monday and only tell you about ones that are late."
> George: "yes"

> *Two months later, on its own:* Flyd has quietly halved how often it checks a project George paused, and retired a watch that never fired. If he asks "what are you looking after?", the answer is short and current.

And one remit he never has to assign: Flyd looks after Flyd.

## Requirements

- **R1 Flyd-proposed remits.** When the same kind of ask recurs (three or more in 30 days on one subject), an objective keeps getting reopened, or initiative candidates cluster on one subject, Flyd proposes **one** remit through the R6-1 proposal sentence. At most one proposal a week. A "no" is remembered for that subject for 90 days. Proposals expire in 24 hours, as in R6-1.
- **R2 A remit must be watchable.** At proposal time Flyd states what it would watch. If it cannot name a real signal (O2), it says so ("I can't see payments yet") and records a capability gap (O4) instead of accepting a remit it cannot serve. This applies to outcome-shaped remits like "grow the studio": accepted only once decomposed into things that can be seen.
- **R3 Remit review.** Every 30 days, with no model call, each remit gets a scorecard from its notebook and the attention ledger (O10): rounds run, threads opened, verified outcomes, what George did with what he was told. From it, in code: a remit with no thread in 60 days has its cadences halved; a self-added watch with no useful change in 30 days is retired; a remit George has ignored three times running is proposed for retirement in one line. Flyd may narrow or slow its own remits without asking. It never widens one.
- **R4 The self-remit.** One remit whose subject is Flyd, led by FirstMate, created at install and visible like any other. Its signals are George's corrections, `short`/`unverified` outcomes, authority refusals, capability gaps, the attention ledger and Core health. O1, O4 and O10 do their work as threads in this notebook. George can pause it like any remit.
- **R5 Limits are set at acceptance and only George changes them** (R6-6, O5). A proposed remit states its `mayDo` in the sentence. The self-remit's default is look + prepare; landing follows O1's tiers.
- **R6 "What are you looking after?"** answers from records: each remit, what it watches, last thing it did, what is waiting on George (extends R6-7's `responsibilityStatus()`).

## Not doing

No goal registry. No self-appointed remits: every remit except the self-remit exists only after George's "yes". No remit for outward action. No per-member memory store (R6 out-of-scope, kept).

## Success measures (on the Mac)

- Proposals accepted: at least half over the first eight. Below a quarter, the trigger rule is wrong.
- Per active remit per month: at least one verified outcome or one thing George acted on; otherwise R3 slows or retires it.
- Work after pause or revoke: 0.
- George's messages of the form "can you check X again" for subjects under a remit: trending to 0.
- Self-remit: measured in O1.

**Kill criterion:** if George declines four of the first five proposals, turn R1 off and keep R2–R6.

## Decisions needed from George

Is the self-remit on by default once built, and may it land descriptor-level changes without asking (see O1)?

## Depends on

R6-1, R6-2, R6-4, R6-5; O2 (signals), O5 (authority). Feeds O1, O4, O6, O10.

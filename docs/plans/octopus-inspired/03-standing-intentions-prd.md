# PRD O3 — Noticing, remits and unasked work

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Scout-derived unsolicited tells are not a proven intelligence experience; existing candidates are template questions and need grounded quality checks before use. See the live readiness table in [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Why this shape, and what was rejected

Rejected as a separate system. It proposed a `StandingIntentPolicy` on Objectives. Flyd already has the record for a responsibility that outlives one objective: `StandingResponsibility` in `cli/src/command/entourage/responsibilities.ts`, with acceptance, pause, revoke and erasure, linked from `Objective.responsibilityId`. Entourage R6 adds its notebook, rounds and permissions. A second "standing intention" beside it would give George two kinds of ongoing thing to keep straight.

The word used from here on is **remit**: a `StandingResponsibility` and its notebook.

## What R6 still lacks

R6 gives a remit hands (rounds) and eyes (signals). Five things are still missing:

0. **What Flyd already notices never reaches George.** `runtime/initiative/cycle.ts` ranks source-backed hypotheses every tick from his projects, Scout editions, advisories and recurring CoS obstacles, capped at one a day, with a bar that rises when he marks one not helpful. It publishes them as Activity cards, a surface he retired on 2026-12-05. The intelligence exists and is mute.

1. **Flyd never suggests a remit.** Every remit starts with George saying "look after X". In Octopus the system creates its own goals under policy.
2. **Remits never get reviewed.** Nothing notices that a remit has produced nothing for two months, or that its watches are noise.
3. **Nobody looks after Flyd.** Six separate learners pick at Flyd's failures (see O1). None of them owns the outcome.
4. **Flyd only ever reacts.** A remit with rounds fixes what breaks. Nothing lets Flyd make something George did not ask for because it has a view that it would help. That is the difference between a caretaker and the proactive, opinionated assistant the product describes.

## What George gets

> Flyd: "Third time this month you've had me chase the vendor payments list for the market. Want me to just keep on top of that? I'd look each Monday and only tell you about ones that are late."
> George: "yes"

> *Two months later, on its own:* Flyd has quietly halved how often it checks a project George paused, and retired a watch that never fired. If he asks "what are you looking after?", the answer is short and current.

> *And sometimes, unasked:* "The same Grafix test has failed and then passed on re-run four times this month. I rewrote it on a branch; CI has been green there five runs running. I think it's worth taking. Keep, change or bin?"
> *Or:* "Three labs in a row you've sent the header back for the same reason, so I tried two versions that avoid it. Screenshots are in a lab. Keep one, change, or bin?"

And one remit he never has to assign: Flyd looks after Flyd.

## Requirements

- **R0 Noticing (Stage 1).** The initiative cycle's finding of the day is **told** to George in chat, in Flyd's voice, with why it matters to him now and the source: "The Grafix launch is due in nine days and it's still waiting on the store listing. Want me to pick that up?" No watch, task or remit is needed from him. The finding is offered to Flyd's next turn or the morning brief (`tell()`, R6-7), and Flyd says it in its own words or leaves it. It uses the existing ranking, the existing one-a-day cap, the existing consent (`initiative.curated`, and `initiative.public-research` for public findings) and the existing rising bar. Two things in the existing cycle have to change for this to work at all: candidates whose sources are all local must be allowed to surface with one source (today only two-source candidates can, which leaves a Scout cross-reference and one obstacle question), and "not useful" must be recorded against the delivered finding (today the review requires an Activity card). The candidates themselves are template questions built from word overlap; improving `runtime/initiative/candidates.ts` is part of this requirement, not a later stage. It is a tell, never an act: findings with a public source are tainted (O5), and nothing is prepared, dispatched or changed because of one. If he says to look into it, that is his request and is handled as his requests are. If he says it was not useful, the existing review raises the bar for that kind of finding. The Activity-card publication is removed.

- **R1 Flyd-proposed remits.** When George has handed Flyd the same kind of work on the same project three or more times in 30 days (work that became objectives; things he only asked about in passing are not counted, because counting them would mean classifying his conversation), or one objective has been corrected three or more times, Flyd proposes **one** remit through the R6-1 proposal sentence. At most one proposal a week. A "no" is remembered for that subject for 90 days. Proposals expire in 24 hours, as in R6-1.
- **R2 A remit must be watchable.** At proposal time Flyd states what it would watch. If it cannot name a real signal (O2), it says so ("I can't see payments yet") and records a capability gap (O4) instead of accepting a remit it cannot serve. This applies to outcome-shaped remits like "grow the studio": accepted only once decomposed into things that can be seen.
- **R3 Remit review.** Every 30 days, with no model call, each remit gets a scorecard from its notebook and from explicit feedback (O10): rounds run, threads opened, effect-verified outcomes, and anything George explicitly said about it. From it, in code: a remit whose signals have not changed in 60 days has its recovery and poll intervals doubled; a self-added watch with no change in 30 days is retired; a remit that has produced no verified outcome and no thread in 90 days is offered for retirement in one line. **George's silence is never an input**; only what the signals showed and what he said. Flyd may narrow or slow its own remits without asking. It never widens one.
- **R4 The self-remit, on by default** (George's decision 2). One remit whose subject is Flyd, led by FirstMate, visible like any other. On first run Flyd says so once in chat ("I look after myself by default: I fix my own methods and tell you what I changed if you ask. Say stop to pause it."); that turn is its acceptance record, so pause, revoke and erasure work exactly as for any remit. It is off whenever `FLYD_ENTOURAGE=0`. Its signals are George's explicit corrections and feedback, `short` outcomes, authority refusals, capability gaps and Core health. O1, O4 and O10 do their work as threads in this notebook. It may investigate, experiment locally and improve Flyd's own methods (tier T1). It cannot give itself authority: its limits are fixed in code, not in its own file. George can pause it like any remit.
- **R5 Limits are set at acceptance and only George changes them** (R6-6, O5). A proposed remit states its limits in the sentence, in tier words: look, prepare, and whether safe declarative changes may land (T2). The self-remit: look, prepare, and T1 method changes.
- **R7 Unasked work.** Inside a remit George accepted, when a round's own notebook gives Flyd a grounded view that something would help, Flyd may **prepare it without asking**: a draft, a branch with a prototype, a lab, a researched brief. Prepare only (reversible, local; never landed, never outward). The idea must come from the remit's own untainted signals and threads; anything that originated on the web is tainted (O5) and can only be mentioned, not built. It is presented finished, with Flyd's opinion and the evidence, and three choices: keep, change, bin. It draws on a small monthly share of the metered budget; an explicit "bin it" twice running for one remit pauses unasked work there until George says otherwise.
  **What this will be at first.** It can only come from what Flyd can see through a remit's own signals: today, engineering (CI, outcomes of work) and design (lab outcomes and send-backs). It will not yet be an insight about his market or his week; that needs readers that do not exist and is the natural next thing to build once this works.
  **Public research stays read-only** (George's decision 9; `AGENTS.md` v10). A finding from the web can be told to him (R0). It can start prepare work only on his explicit yes to that finding. No model-written task description stands in for that yes.
- **R8 Mentor gives judgment and challenge** (George's decision 5). Mentor holds no watches and runs no rounds of its own. It uses a model from a different family than whatever produced the material (none available ⇒ no challenge, and that is said). It is called in at three moments: when a remit is proposed or reviewed, when a plan touches a venture's direction, and when unasked work is about to be presented. Its output is a short challenge ("the weak point is X; I'd want to see Y first") that Flyd carries into what it says. It never opens objectives and is not a layer work must pass through.
- **R6 "What are you looking after?"** answers from records: each remit, what it watches, last thing it did, what is waiting on George (extends R6-7's `responsibilityStatus()`).

## Not doing

No goal registry. No self-appointed remits: every remit except the self-remit exists only after George's "yes". No unasked work outside an accepted remit. No remit for outward action. No per-member memory store (R6 out-of-scope, kept).

## Success measures (on the Mac)

- Three proposals declined in a row turns proposals off (kill rule). There is no target for how many are made or accepted.
- A remit whose signals have not changed and that has produced nothing is slowed or offered for retirement by R3; that is housekeeping, not a quota.
- Unasked work: of the first three pieces, George keeps at least one (as is or with changes). Two binned in a row pauses it for that remit.
- Noticing: at least one told finding that he explicitly marks useful or asks Flyd to look into (half of the Stage 1 gate). "Not useful" raises the existing bar; if nothing clears it Flyd stays quiet rather than lowering it.
- Work after pause or revoke: 0.
- George's messages of the form "can you check X again" for subjects under a remit: trending to 0.
- Self-remit: measured in O1.

**Kill rule:** three proposals declined in a row turns R1 off; R2–R8 stay.

## Decisions applied

Self-remit on by default; it may change Flyd's own methods (T1) and cannot raise its own authority. Mentor: judgment and challenge only.

## Depends on

R0 depends only on `tell()` (R6-7) and ships in Stage 1. The rest: R6-1, R6-2, R6-4, R6-5; O2 (signals), O5 (authority and, for unasked code, isolation). Feeds O1, O4, O6, O10.

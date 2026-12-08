# PRD O1 — Flyd looks after Flyd

**Status:** Plan only. Not built or tested. Rewritten after review of the first draft.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

It proposed a new `ImprovementProposal` record and a pipeline around it. Flyd does not lack self-improvement machinery. It has six learners already, each with its own store and gate:

| Learner | Where | State today |
|---|---|---|
| Daily self-improvement: gather evidence, pick one change, crew builds it on a branch | `crew/self-improve.ts` | Live. Waits for George's `/land` except fully-checked fixes |
| Skill lessons from repeated corrections | `work-intelligence/skillify/` | Promotion blocked: `FLYD_SKILL_PROMOTION` off pending on-device evaluation |
| Taste skills | `council/taste*.ts` | Live, human-gated |
| Routing learning | `runtime/routing-learning.ts` | Cases and labels collected; proposals reviewed by hand |
| Dream work proposals | `intelligence/dream/work-proposals.ts` | Proposals only |
| Memory curation | `council/`, `cognition/curator/` | Live, reversibility-first (Memory 2.0) |

A seventh would make it worse. The actual failures are three:

1. **Nothing checks whether a change worked.** A fix lands and the loop moves on. No one asks, a month later, whether that failure stopped.
2. **Almost everything waits on George.** His `/land` is the rate limit on Flyd getting better, which is the opposite of the goal.
3. **The learners do not share a notebook.** Two can chase the same failure; none owns it.

## The Octopus idea worth taking

Self-evolution is two different things. **Descriptor-level**: the system edits the files that shape its next piece of work (what it listens for, what it knows how to do, who does what). Cheap, readable, reversible. **Source-level**: the system edits its own code. Rare, reviewed. Octopus treats the first as ordinary work.

## What George gets

He corrects the same thing a third time. He does not hear about a proposal. Next week the mistake just does not happen, and if he asks why, Flyd says: "After the third time you fixed my meeting notes, I changed how I write them on the 14th. It's held since." If a change makes things worse, it is gone before he notices, and Flyd can say that too.

He stops being asked to `/land` small things. He is still the only one who lands code.

## Requirements

- **R1 One owner.** All self-improvement runs as threads in the self-remit's notebook (O3 R4), one thread per **failure signature**. The existing learners become sources of evidence for threads; they stop keeping separate to-do lists. No new store.
- **R2 Two tiers.**
  - *Tier 1, files Flyd may change itself:* skills (`~/.flyd/skills/`), signal descriptors (O2), role cards (O7), knobs (O10), CoS routing rules and scoped avoid-constraints. Each change has an exact-content undo receipt, a stated expectation, and a watch window.
  - *Tier 2, code:* unchanged from today. Crew branch on the Flyd repo, repo checks, George lands.
  - *Never by either tier:* `SOUL.md`, `USER.md`, `TASTE.md`, memory (Memory 2.0 owns it), remit limits, consent, `FLYD_AUTONOMY`, model routing.
- **R3 Cheapest fix first.** A thread tries tier 1 before tier 2 unless the failure class is one only code can fix (the existing `fix-layers.ts` decides).
- **R4 Every change states what it expects**: which failure signature should stop, over what window (default 30 days or 10 comparable jobs, whichever first).
- **R5 Close the loop.** At the end of the window a round checks, with no model: *held* (signature did not recur), *reverted* (it recurred, or the attention guard in O10 R7 tripped; the undo receipt is applied), or *inconclusive* (too few comparable jobs; window extends once, then the change is kept but marked unproven).
- **R6 Evidence comes from George and from verified outcomes**, never from Flyd grading itself: his corrections, pushback, `accepted as is`, `wanted sooner`, plus `short`/`unverified` outcomes (O8). One incident counts once however many times it is mentioned.
- **R7 Two attempts per thread, then ask.** After a second reverted change on one signature, Flyd asks George one question instead of trying a third (same rule as R6-4).
- **R8 Quiet by default.** Tier 1 changes are not announced. They are listed when he asks "what have you changed?", and one end-of-week line appears only if something was reverted or a thread needs him.
- **R9 Unblock skills through this path.** A skill lesson is a tier 1 change with an expectation and a revert, which is the on-device evidence `FLYD_SKILL_PROMOTION` has been waiting for. The preregistered gate in AGENTS still decides broader promotion.

## Not doing

No prompt self-rewriting outside skills. No new proposal store, scheduler or learner. No self-landing of code beyond what `crew/self-improve.ts` already allows. No change justified only by synthetic tests.

## Success measures (on the Mac)

- A resolved failure signature recurring within 30 days: under 10% of resolved threads.
- Median time from third correction to a landed tier 1 change: under 48 hours (today: unbounded, waits on review).
- `/land` requests to George per week for Flyd's own fixes: down by at least half, with tier 2 quality unchanged.
- Reverts applied correctly and byte-exact: 100%.
- Verified outcomes per week do not fall (O10 R7 guard).

**Kill criterion:** if more than a third of tier 1 changes are reverted in the first 60 days, turn self-landing off and return tier 1 to proposals.

## Decisions needed from George

May tier 1 changes land without asking? This is the single decision that makes Flyd improve at its own pace instead of his.

## Depends on

Built in two steps (system map §5). **O1a**, the file writer with undo receipts, needs only O5 and ships early; O2, O4, O7 and O10b write through it. **O1b**, threads and loop closing, needs O3 (self-remit), O8 (verified outcomes) and O10a (ledger).

# PRD O10 — The interruption and explicit-feedback ledger

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Only explicit-feedback capture at existing code points is independently buildable; no learning from silence, timing or unanswered requests. See [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Why this shape, and what was rejected

Three designs were rejected, each for a reason that still constrains this one.

- **Policy trials and A/B.** With one user who hears from Flyd a handful of times a week, no trial concludes. (`intelligence/policies/policy-registry.ts`, which such a design would lean on, has no production importer and is deleted in leaf L1.)
- **Timing his reactions.** Treating no reply in two days as "ignored", or a click as "acted", is surveillance, and it is also wrong: a message he read, agreed with and had nothing to add to looks identical to one he never saw.
- **Guarding against quietness by weekly output.** Comparing output against a baseline reads his being away as a signal.

So this facet records only what is explicit, and counts every interruption as a cost.

## Every interruption is recorded

Each line or question Flyd raises on its own is one event: a tell, a "land it?", a proposal, a keep/change/bin, an approval request, a question after two failed attempts. **An accepted ask still cost attention**, so it is recorded like any other. Two kinds are waste, and both are decided in code from what is explicit:

- **Rejected:** he answered no, drop or bin.
- **Repeated:** the ask is of the same kind, about the same remit and subject, as one he has already answered. A repeated ask is a defect: the answer should have been kept as a limit on the remit.

Nothing judges whether an interruption "was needed"; that would be either a survey or Flyd grading itself. There is no target for how many interruptions, tells or outcomes there should be, and no rule rewards more of them.

## What counts as feedback

| Recorded | Source that already exists |
|---|---|
| A correction to work Flyd delivered | `Objective.corrections`, skill and dictation corrections |
| His decision on something Flyd asked | Answers to waits: land it, try another way, drop it, park it, snooze |
| His words about being told | "Tell me sooner about X", "why didn't you tell me", "stop telling me about Y", "that's too much" |
| His yes or no to a proposal | R6-1 confirmation, O3 declined list |
| A rating he chose to give | `intelligence/outcomes/outcome-review.ts` (never requested). Used for learning **only if** the existing `learning.outcome-reviews` consent is on; it is off by default and this facet does not change that |
| What happened to the work itself | Probe results on `finalOutcome` (O8) |

**Never recorded or inferred:** how long he took to reply, whether he replied at all, whether he opened or read something, what he was doing, his tone, or any pattern in his timing.

## What George gets

When he tells Flyd something about how it interrupts him, it sticks from that moment and outranks everything else. When he corrects something, the correction feeds the improvement loop (O1). Flyd does not go quiet because he was busy for a week, and does not get louder because he happened to click something. If he asks "what do you keep about how I react to you?", Flyd shows him the list, and he can delete it.

This follows the locked decision of 2026-10-30: no interruption cap; Flyd tells him what he needs when he needs it.

## Requirements

**Part A — record**

- **R0 One event per interruption** (kind, remit or origin, the objective or finding it was about, the day), and when he answers, the explicit answer class. Recorded where the interruption is raised: `tell()`, the decision handover, the proposal path.
- **R1 One event per explicit signal** from the table above, linked to the objective, remit or delivered report it was about. No message text is stored anywhere in this facet, including in pinned knobs and their history: only the kind, the link, the day and a reference to the turn.
- **R2 Nothing is derived from absence.** There is no timer, no window and no "ignored" state anywhere in this facet.
- **R3 No new prompts to George.** Recording adds zero messages and asks for no ratings.
- **R4 He can see it and erase it, in chat** ("what do you keep about how I react?", "forget that"). No new command to learn. Retention 180 days. Erased with chat erasure, including the history of any knob change it caused.

**Part B — act on it**

- **R5 His words set knobs directly, and Flyd says what it understood.** "Tell me sooner" makes that remit's reports immediate. "Too much" moves them to the end-of-day line. A stated preference pins the knob. Each time, Flyd confirms in one clause in its reply ("Okay, scout stuff goes in the evening line unless you ask"), so a misreading is visible and he can say "no, not that". Nothing is ever pinned silently. Pins are never overridden by anything Flyd learns.
- **R6 A closed list of knobs** with hard bounds: per-remit now / next turn / end-of-day, end-of-day line on or off, back-after-gap hours, daily cap on round objectives. Signal cadence lives on the signal descriptor (O2). (`originScoreBar()` in `runtime/initiative/outcomes.ts` is derived from reviews for initiative origins only and is left as it is.)
- **R7 Quiet things slow down because of what the signal shows, not because of what George did.** A watch that has not changed in 60 days is slowed by the remit review (O3) from the signal's own facts.
- **R8 Every knob change goes through the O1 writer**: history and undo. A later explicit statement in the other direction simply replaces it.
- **R9 Flyd never makes itself quieter on its own.** With every silence-based rule removed, the only thing that can quieten a remit is George saying so. (An earlier guard that compared weekly output against a baseline is removed: it would have read his being away as a signal.)
- **R10 Authority, consent, outward rules and model routing are not knobs.**

## Not doing

No behavioural tracking. No trials, cohorts or A/B. No usefulness surveys. No message content in the ledger. No model-routing changes.

## Success measures (on the Mac)

- Every interruption Flyd raised appears in the ledger, accepted ones included (audited against delivered records).
- Repeated asks: each one found is fixed by turning his earlier answer into a remit limit, and that kind does not recur.
- After a "tell me sooner" or "too much" about a remit, he does not have to say it again for that remit.
- Every stated preference is confirmed in the same reply and still in force 30 days later.
- Zero ledger entries without an explicit source; zero stored message text (schema-checked).
- What Flyd lists when asked matches what is stored; "forget that" leaves nothing.

**Kill criterion:** if 60 days of Part B produces no pinned preference and no knob change George would recognise, keep Part A (O1 needs corrections as evidence) and remove the knob rules.

## Depends on

Part A (recording): hooks at code points that exist today are leaf L2; hooks into `tell()`, proposals and finding feedback land with Stage 1, whose gate is read from them. Part B: O1a (writer), O3 (remit review for R7); Stage 6. `policy-registry.ts` is deleted in leaf L1.

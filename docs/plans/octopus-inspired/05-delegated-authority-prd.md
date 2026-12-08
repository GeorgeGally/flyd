# PRD O5 — One authority across five tiers, formed at the moment of effect

**Status:** Plan only. Not built or tested. Third revision: George's decisions of 2026-12-08, then an independent review.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

Built on a false premise. It extended `intelligence/capabilities/authority-ledger.ts`, an in-memory `Map` with no production caller, and described delegating sends under grants, against the locked decision of 2026-11-08.

## What the independent review changed

Three structural holes in the second revision:

1. **The landing gate was in the wrong place.** Coding work goes to FirstMate, an external harness, whenever it is installed (`command/cos/dispatch.ts`). Core never sees a diff before the push, and the note Flyd sends tells FirstMate to treat "commit, sync, push or merge of green work" as George's word (`command/firstmate.ts`). So "classify the diff, then decide" could not run where it was specified. **Fix: for work Flyd starts on its own, the worker delivers a branch and Core is the only thing that lands.**
2. **The self-remit could reach its own limits through code.** Flyd's own crew fixes land themselves when a model review passes (`crew/crew.ts` `landsOnItsOwn`). A self-improvement thread could therefore edit the authority code, or the tests that check it. **Fix: Flyd's own executable code never lands itself** (an allowlist of declarative files, since a list of protected files cannot be complete). This narrows today's behaviour and needs George's confirmation.
3. **The formation rules would have changed chat.** They asked for things George's own turns do without asking today, and dropped inputs the current policy uses. **Fix: for George's own chat turns the existing decision is kept whole; this function only narrows further for work Flyd does on its own.**

## The problem that remains

Flyd decides "may I?" in four unrelated places (`runtime/tool-policy.ts`, `runtime/initiative/mandate.ts`, `entourage/responsibilities.ts` `standingAcceptanceCurrent`, WhatsApp reviewed drafts) and R6-6 would add a fifth. They do not compose, and none answers "this worker, on this objective, under this remit, with this consent, right now".

## What George gets

He sets limits once, in the sentence where he accepts a remit. After that, low-consequence work just happens, higher-consequence work arrives prepared and checked and waits for one "land it", and outward or irreversible actions are always his. His own chat turns behave exactly as today. When Flyd does not do something, it can say why in one line.

## Progressive autonomy

The five tiers in the system map §5: **T0 look**, **T1 Flyd's own methods** (automatic), **T2 safe declarative changes in his projects** (automatic inside a remit that allows it), **T3 executable change** (prepared; he lands), **T4 outward and irreversible** (his). Flyd may step down a tier by itself. Only George moves a remit up.

## Requirements

- **R1 One function** decides for all work Flyd **starts on its own** (rounds, unasked work, self-improvement): `formAuthority(context)`. Work George asked for (chat turns, and objectives he handed off) passes through exactly as today: chat calls the existing `decideToolCall` unchanged, and his objectives need no remit.
- **R2 Pure intersection.** The result is the most restrictive of its inputs: worker ceiling, remit limits, objective origin, live consent, taint, surface ceiling. No input can widen another. Who started the work is not an input.
- **R3 Never stored, always recomputed**: at dispatch, after any wait, at the effect.
- **R4 Core is the only lander for work Flyd starts.** Core names the branch in the brief. The worker pushes that branch and nothing else. Core reads the diff from its own clone, never from George's working copy, classifies it, and either lands it by a fast-forward push (T2) or asks "land it?" (T3). A probe then checks that the run's commits did not reach the default branch by any other route. George pushing his own work to main in the meantime is normal and is not treated as a breach; the branch is simply re-checked against the new base.
- **R5 T2 is decided by what the diff touches, in code.** Every file matches the remit's path class (default prose and content files); nothing executable, no mode changes, no CI, manifests, lockfiles, build or deploy config, scripts, migrations or env; under the size cap; all probes pass; one revertible commit. One file outside the class makes the whole change T3.
- **R6 Flyd's own executable code never lands itself.** Today a self-improvement crew fix lands on model review alone (`crew/crew.ts` `landsOnItsOwn`), which would let the self-remit edit the code that limits it, or the tests that check it. A denylist of "protected" files cannot be made complete. The same job, when FirstMate is installed, sends the fix to FirstMate with a request that delegates merging (`crew/self-improve.ts`, `command/firstmate.ts`), so both routes are closed. The rule is an **allowlist**: a self-improvement change to the Flyd repo lands itself only if every file is declarative by the same `classifyDiff` rule (bundled skills and other non-executed assets, docs). Anything executable waits for George's `/land`. **This removes a convenience he has today** and follows his decision that executable code stays governed; it is listed in the system map §10 for his confirmation.
- **R7 T4 stays George's**, exactly as `FLYD_AUTONOMY` and his session allowances define today. Background work can never perform a T4 action.
- **R8 Taint is tracked on the work, not just the turn.** A reading, thread or objective whose content came from the web or a tool result carries a taint mark. Tainted work may be noted and reported. It may not act alone, change a method, or become unasked work.
- **R9 The model sees what it has.** Tools and limits offered to a model are projected from the formed result.
- **R10 Refusals are records** with a plain reason (`no_permission | no_consent | paused | tier | tainted`). Missing ability is a gap (O4), not a refusal.
- **R11 Honest about workers.** FirstMate and crew are separate processes that run with George's own credentials; Flyd does not sandbox them. The controls are: the brief, a named branch, Core as the lander, and a probe that detects the run's commits arriving on the default branch some other way (then: remit paused, George told). That is detection, not prevention. Prevention needs a separate worker credential without push rights to default branches; that is a one-time setup for George and is offered as optional hardening, not assumed.
- **R11a Worker reports are never authority.** What a worker writes back is prose from a process that may have read the web. It can inform what Flyd tells George. It cannot by itself trigger a method change, unasked work or a landing; only probes and George's words can.
- **R12 Remove the dead ledger and registry** (Stage 0).

## Not doing

No grant records, lineage or nonces. No new permission UI. No new approval gate on George's own turns. No delegation of outward actions.

## Success measures (on the Mac)

- George's own chat turns in shadow: zero differences from today.
- Breaches (a run's commits reaching a default branch other than through Core): 0. Any breach pauses the remit and is reported the same day.
- Times Flyd asks about something already inside an accepted remit's limits: 0.
- Executable changes to Flyd's own repo that landed without George: 0.

**Kill rule:** any unexplained difference from today's chat decisions in shadow stops the rollout.

## Depends on

R6-1/R6-2. **This is how R6-6 gets built.** O8 for negative and test probes. A minimal form (Core lander for round work) ships in the Stage 1 slice.

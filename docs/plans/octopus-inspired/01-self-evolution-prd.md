# PRD O1 — Flyd improves its own methods

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Stage 2 writer and Stage 5 trial lessons depend on authority, evidence and explicit trial-lesson authorization; no self-modification activation. See the live readiness table in [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## What exists, and what is missing

Flyd already has six learners, each with its own store and gate: `crew/self-improve.ts` (daily, one change), `work-intelligence/skillify/` (promotion off behind `FLYD_SKILL_PROMOTION`), taste skills, `runtime/routing-learning.ts`, `intelligence/dream/work-proposals.ts`, memory curation. A seventh would make it worse. What is missing: nothing checks whether a change worked; almost everything waits on George; no learner owns a failure. Four facts about the code bound what can honestly be built:

- **A method can only be *proven* where its effect can be probed.** Skills are loaded in chat turns and the design lab (`runtime/turn-stages.ts`, `command/design.ts`), which have no `finalOutcome` and no probes. "The correction did not come back" is silence, and George has ruled out reading silence as approval. So changes are split into *probe-backed* (can be proven) and *correction-backed* (can only be tried, disclosed, and rolled back).
- **There is no replay harness today** (`evals/real-job-skill-gate.ts` says no production default exists). The pre-check is therefore narrow and stated honestly.
- **Flyd's own code fixes already land themselves** on model review (`crew/crew.ts` `landsOnItsOwn`), or FirstMate merges them (`crew/self-improve.ts`), and the workers that write them run as George. Left unchanged, a self-improvement thread could edit the very code that limits it. O5 closes this: code fixes to Flyd are written by the isolated worker and wait for George's `/land`; only admitted method files land themselves.
- **The existing fix-layer ladder puts harness fixes first and prompt rules last** (`crew/fix-layers.ts`). The second revision inverted it. It stands as it is.
- **Evidence was too wide.** Several evidence kinds in `self-improve.ts` are Flyd grading itself. Only George's corrections and probe-backed shortfalls count.

## What George gets

He corrects the same thing a third time. Nobody raises a proposal. The next time Flyd does that kind of work it does it the corrected way and says so in passing ("done the new way"). If he corrects it again, the change is gone. If he asks what Flyd has changed about itself, there is a short true list, and "undo that" works.

For things Flyd can check by looking (a watch that keeps misfiring, a brief that keeps producing failed builds), Flyd fixes its own method and can show the before and after from real work.

## The standard: demonstrated, or not claimed

- **No evidence, no thread.** A thread opens only from George's explicit corrections or from probe-backed shortfalls (O8 `short`). With none, this facet does nothing and costs nothing.
- **Proven means probed.** A change is called *held* only when real work afterwards, checked by effect probes, shows the failure gone.
- **Otherwise it is only *in use*.** A change that cannot be probed (most skills) is applied, disclosed the first time it is used, kept while George does not correct it, rolled back the moment he does, and **never counted or reported as an improvement**.
- **The scoreboard is his experience**: repeated corrections stop. The number of changes made is not a measure.

## Requirements

- **R1 One owner.** Self-improvement runs as threads in the self-remit's notebook (O3), keyed by the method concerned (a named skill, signal, role card or brief constraint, per project where relevant). The existing learners become evidence sources. No new store.
- **R2 What may change without asking (tier T1):** skills, signal descriptors (O2), role cards (O7), knobs (O10), project-scoped avoid-constraints. **Never:** `SOUL.md`, `USER.md`, `TASTE.md`, memory, remit limits, consent, credentials, security policy, `FLYD_AUTONOMY`, model routing. Code is T3 and follows the fix-layer ladder and the landing rules in O5.
- **R3 One writer** (`runtime/self-change.ts`): validates, writes atomically, keeps the version chain, undoes exactly. Every facet that writes a Flyd-authored file uses it.
- **R4 Evidence whitelist.** `fix` and `pushback` evidence, objective corrections, explicit feedback (O10), and `short` outcomes whose failing item was a probe. Excluded: self-review, eval, dream, dismissed-advisory and taste evidence, anything from a tainted origin (O5), and ratings unless the existing `learning.outcome-reviews` consent is on. An incident counts once.
- **R5 Pre-check, stated for what it is.** For a skill: the candidate is used to regenerate the turns George corrected, and a checker from a different model family compares each result with **what George corrected it to**. His correction is the ground truth. For probe-backed methods: validation only; the proof comes from real work. A pre-check lets a change be tried. It is never the proof.
- **R6 Closing the loop.**
  - *Probe-backed:* **held** once 5 probed jobs have used the method with no probed failure of that kind; **rolled back** as soon as one fails; if 30 days pass with fewer than 5, the window extends once by 30 days, and if still fewer than 5 it is **rolled back as not shown**.
  - *Correction-backed:* **in use** until George explicitly corrects that kind of work again (rolled back, thread reopened) or says to keep it (kept, closed). It is never marked held by the passage of time.
- **R7 Disclosure, not a question.** The first real use of a changed method is mentioned in a clause in that delivery. No approval is asked.
- **R8 Two attempts per thread, then one question.**
- **R9 History.** Every version, reason and outcome is kept; any version can be restored exactly; George does this in chat ("what have you changed?", "undo that"). No new command for him to learn.
- **R10 Correction lessons are a new, lesser thing than promotion, and need George's confirmation.** `evaluateAndPromoteSkillLesson` cannot be used here: it requires exactly twenty real jobs and an effect-isolated replay harness that does not exist (`evals/real-job-skill-gate.ts`). That gate, and `FLYD_SKILL_PROMOTION`, stay exactly as they are and keep governing *promotion* of a lesson to a proven standard. This facet adds a separate **correction lesson**: one lesson block written in the same format and lineage (`candidateSkillLesson` / `removeEvaluatedSkillLesson`, so source erasure keeps working), always labelled a trial, state *in use*, never *promoted*. `AGENTS.md` currently says skill learning stays off until on-device evaluation passes; George's decision 1 says Flyd may improve its skills without asking. The two are reconciled only if he confirms that correction lessons on trial are what he meant (system map §10). Until he does, skill changes stay in shadow.
- **R11 No quota, and no silent stall.** At most three changes awaiting their first use or inside a probe window; a disclosed *in use* lesson does not count against that. At most one open lesson per skill. No minimum; an idle week makes zero model calls here.

## Not doing

No new learner or proposal store. No prompt rewriting outside skills. No claim that a change worked without a probe. No widening of code self-landing (O5 narrows it). No learning from silence, timing or Flyd's own scores.

## Success measures (on the Mac; counts, since there is one user)

- For each method changed after a third correction: it was disclosed at first real use, and then George either said to keep it, or corrected it again and it rolled back exactly. (Whether it "stopped the problem" is his call in the final review, not something inferred from his not complaining.)
- Of probe-backed changes that reach the end of their window, more end *held* than *rolled back*. If the first three all roll back, stop (kill rule).
- Threads opened without whitelisted evidence: 0. Rollbacks byte-exact: all.
- Method changes never produce a `/land` request. Code fixes to Flyd still do (and, under O5, all of them do); this facet's job is to make more fixes method changes and fewer of them code.

**Kill rule:** three rolled-back changes in a row with none held means this is busywork. Automatic landing of method changes goes back to proposals.

## Depends on

**O1a** (the writer) needs only O5 and ships in Stage 2. **O1b** (threads, loop closing) needs O3 (self-remit), O8 (probes) and O10 Part A, and ships in Stage 5.

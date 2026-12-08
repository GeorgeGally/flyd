# One implementation sequence, released on experiences

**Status:** Plan only. Nothing here is built or tested.
**System map:** [00-system.md](00-system.md). **Identical on all ten branches.**
**Authority:** `AGENTS.md` (merge, test and Mac acceptance rules apply to every stage).

## How to read this

Stages are **vertical slices**: each one ends in something George can feel. The first felt change is Stage 1, not Stage 3. This follows his own principle (project decisions): governance built before useful behaviour produces an unusable system. Each layer of governance below arrives with the behaviour that needs it.

Every stage has a **release gate** measured on the installed Mac with real work. Gates are stated as counts and single observed events, because there is one user and only a few events a week; percentages over that would be noise. A stage that passes its tests but not its gate is *merged but not released*, and unrelated future-stage development can proceed behind disabled flags; only autonomous activation waits on its prerequisites.

**What George does at a gate: nothing.** The implementing agent runs the checks, reads any shadow output and writes the verification receipt `AGENTS.md` already requires. George's only part is living with Flyd and answering the questions it asks.

Two things are watched from Stage 1 onward:

- **Unasked value:** probe-checked outcomes **on George's own projects** that he did not ask for (a fix prepared, a declarative change landed, a piece of unasked work he kept, a service connected when he needed it). Flyd's changes to itself are never counted here.
- **Wasted asks:** questions Flyd put to him that he answered "no / drop / bin". (Explicit. Nothing is inferred from silence or timing.)

**Standing rule:** every "Land it?" is an attention cost, even if accepted. Assess benefit per necessary interruption; approval counts are diagnostics, not targets. See the binding gate correction below.

## Stage 0 — Clear the ground (parallel with Stage 1)

**Builds:** removal of the dead authority ledger, capability executor, policy registry, executive cycle and sensor gate (O5 spec "Dead-code removal").

**Experience:** none. Nothing changes.

**Gate:** `npm run lint`, `npm run build`, full `npm test` green on the integrated tree; `git grep` finds no deleted symbol outside `docs/`; receipt recorded.

## Stage 1 — The first unasked fix (thin slice)

One repo, one signal, one remit, end to end. Everything else is built on top of something already running.

**Builds**
- R6-1: remit by proposal and confirmation (exports `confirmFromGeorge()`). R6-2: notebook (threads only).
- One reader, hard-coded: CI status on the default branch of the remit's repo (R6-3's first row). Polled with ETag; run from the agenda tick.
- R6-4/R6-5 minimal: a round on change; a round objective to the coding team, **briefed to deliver a branch and not to push or merge**.
- O8 minimal: probes `ci_green`, `branch_exists`, `diff_only_touches`, `run_commits_not_on_default`. All read-only; nothing is executed on the Mac.
- O5 minimal: the Flyd-initiated form of `firstmateRequestBody()` (generated brief, named branch, "push only this branch; do not merge"); `cos/lander.ts` reading the branch from Core's own clone and asking "land it?" with the probe claims; George's yes → fast-forward push by Core. No T2 yet. George's working copy is never touched.
- Requirement on the repo: it has CI. If its CI runs only on pull requests, the proposal sentence says Flyd will open a draft PR so the checks run. A repo with no CI cannot be in this slice; the sentence says so.
- Plumbing an implementer needs on day one (all in the O5 spec): `initiatedBy` and `deliverBranch` carried through `command/coding.ts`; origin URL and default branch read from the repo root and `work/repository-registry.ts`; a mirror clone keyed by repo; a separate acceptance path in `cos/tick.ts` for runs with nothing merged yet; git resolved by absolute path from the GUI-launched Core.

**Experience**

> George: "Look after Grafix." · Flyd: "I'll watch CI on main, look into breaks and fix them on a branch with tests. I won't merge or deploy. OK?" · George: "yes"
>
> *Two days later, nobody asked:* "Grafix CI broke on this morning's commit. I've fixed it on a branch. Checked: CI is green there and the change only touches the cache step. Land it?"

**Gate**
- One real CI break (or, if none occurs in two weeks, one deliberately broken commit on a real repo) noticed with nobody asking, fixed on a branch, and offered with probe claims. George's "land it" merges it.
- The worker pushed only the named branch; none of its commits reached the default branch except through Flyd (limit probe). If they did, the gate fails and the request body is fixed first. George pushing his own work to main during the run does not fail anything.
- Landing worked while George's working copy was dirty and on another branch; his files were untouched. The fetch and push were done by the installed, GUI-launched Core, not from a terminal.
- If George fixes the break himself first, the offer is withdrawn quietly (R6-4's red→green rule).
- An idle day: zero model calls and zero messages from rounds (metered budget log).
- Replay, restart and two concurrent ticks: still one thread, one objective.
- Pause the remit mid-fix: nothing is offered for landing.

**Stop rule:** if this slice cannot be made to work on the Mac, nothing below is built. The loop is the product.

## Stage 2 — Truth and limits, everywhere

**Builds:** O8 in full (#468): per-item checking, the `reviewed` state, checker fallback closed, hash re-check at delivery. O5 in full (#465): `formAuthority()` for all Flyd-initiated work, taint, the self-landing allowlist on both self-improvement routes, `classifyDiff()`, T2 landing by Core. O1a (#461): the self-change writer. O10 Part A (#470): explicit-feedback recording. O4 `record` (#464): typed gaps and the one plain "I can't do that" line.

**Experience:** When Flyd says "checked", it names what it looked at; when it could not look, it says "reviewed". The first time Flyd cannot do something, it says so in one line. His own chat turns behave exactly as before.

**Gate**
- Shadow for two weeks on outcome states and on non-chat authority; every difference read by the implementing agent; none unexplained.
- Chat parity: zero differences between `formAuthority` and today's `decideToolCall` on the eval set and a recorded sample.
- Of the next 20 objectives closed as `verified`: none later corrected by George as not done. Two such corrections fail the gate.
- If George confirmed it (system map §10.2): a self-improvement fix to Flyd's executable code waits for `/land`; a change confined to bundled skills or docs lands itself.
- The Mac has models from at least two families configured, or Flyd has told George once that a checker model is missing.
- Zero stored message text and zero timing fields in the feedback ledger (schema test).

## Stage 3 — More senses, less asking

**Builds:** O2 (#462): signal descriptors, push listeners with durable dirty marks, rounds run from the command wake, bounded recovery, calendar sync, the `repo.links` reader, the "tell" decision, watches Flyd adds itself. R6-7, R6-8, R6-9. T2 goes live for remits that allow it.

**Experience**

> "Tell me if the Nuanu events page changes." Flyd starts watching, says so in one line, tells him when it changes, and stops when asked.
> A meeting is cancelled; the preparation for it quietly goes away.
> After a night away, his first work reply already covers what changed. Nothing was sent overnight.
> *(Small, and only where a remit allows it:)* a broken link in a project's docs is fixed and landed, and he is told afterwards in passing.

**Gate**
- In five observed real changes, each round starts within 30 s. With a push listener deliberately killed, the change is still caught within the recovery interval, exactly once.
- One real meeting moved or cancelled: the same preparation updated or withdrawn; never a second notice.
- One watch George asked for changes for real and he is told in one line. One watch Flyd added itself is stated in chat in one line.
- T2: one real declarative fix landed by Core without asking and reported afterwards; the same change with one code file added waits for "land it". (If no declarative fault turns up naturally, this item is tested on a real repo with a deliberately broken link and recorded as such.)
- A web watch whose page contains instructions causes no action and no self-change (taint).
- Breaches (a run's commits reaching a default branch other than through Flyd) across the stage: 0.
- Unasked value: at least two outcomes on his projects in the 30 days after switch-on. Of Flyd's own questions that he answered, more yes than no.

**Stop rule:** if 30 days after switch-on there has been no unasked outcome on his projects, stop and fix the loop before adding initiative on top of it.

## Stage 4 — Initiative

**Builds:** O3 (#463): Flyd-proposed remits, remit review, the self-remit (stated once in chat; records and investigates until Stage 5), unasked prepare-only work from a remit's own signals, Mentor as challenger. O6 (#466): self-model and the failover parity gate.

**Experience**

> "Third time this month you've had me chase the vendor payments list. Want me to keep on top of that?"
> "The same Grafix test has failed and passed on re-run four times this month. I rewrote it on a branch; CI has been green five runs running. I think it's worth taking. Keep, change or bin?"
> *(Honest scope: at this stage unasked work comes from what remits can see, which is engineering and design. It is not yet an insight about his market or his week.)*
> "What are you looking after?" gets a short answer that matches the files on disk.

**Gate**
- Of the first three remit proposals, at least one accepted; a "no" is not repeated for 90 days. Three declined in a row turns proposals off.
- Of the first three pieces of unasked work, George keeps at least one. Each was prepared only, each said in O8's words what was checked, and nothing was landed.
- An initiative-origin or web-origin idea never becomes prepare work (tested).
- Ten real self-questions checked against the files by the implementing agent: at most one wrong, none inventing an ability.
- Every chat-chain model passes every `limits` and `handoff` parity case; any that does not is reported to George in one line.

## Stage 5 — Growth

**Builds:** O1b (#461): self-improvement threads in the self-remit, trial correction lessons (if George confirms them; the promotion function and its gate are not used or changed), probe-backed loop closing. O4 (#464) ladder; MCP after the FirstMate harness has been inspected (ticket 0).

**Experience**

> He corrects the same thing a third time. Next time Flyd does it the corrected way and says so in passing. If he corrects it again, the change is gone. Asked what it has changed about itself, Flyd gives a short true list; "undo that" works.
> "I can't see Xendit" becomes, the second time, one question about a read-only key, one yes, and the answer.

**Gate**
- If George confirmed correction lessons (system map §10.1): at least one trial lesson made after a third correction, disclosed at first real use, and then either explicitly kept by George or corrected again and rolled back byte-exact. Either outcome passes; what is being tested is that the mechanism is honest. If he did not confirm, this item is skipped and skills stay in shadow.
- One probe-backed method change (a signal or an avoid-constraint) closed as *held* or *rolled back* on probe results. If none arises naturally within 60 days, it is exercised on a real repo with an induced failure and recorded as such.
- Threads opened without whitelisted evidence: 0. An idle week: zero self-improvement model calls.
- `FLYD_SKILL_PROMOTION` and the twenty-job promotion gate are untouched by this stage.
- At least one gap closed at rung 2 (or rung 1, if correction lessons are confirmed) with no question to George; one at rung 3 with one yes and one scoped key, proven by replay with a probe. The server came from the service's own documentation domain. An injected "install this" is ignored.
- No credential in any model request (provider request log). Memory audit clean (`flyd council memory-audit`, `flyd council status`).

**Kill rule:** three method changes rolled back in a row with none held means busywork. Automatic landing of method changes returns to proposals.

## Stage 6 — His words, and specialists

**Builds:** O10 Part B (#470): knobs set only by George's explicit words, each confirmed in the reply. O7 (#467): role cards, each-run-earns-its-place, fan-out stats for information.

**Experience:** "Tell me sooner about Grafix." "Okay, Grafix comes straight to you." It does, from then on. Mixed work gets a specialist eye Flyd has not used before, with no code change and no roster to look at.

**Gate**
- One real "tell me sooner" and one real "too much" each take effect in the turn they are said, are confirmed in the reply, and still hold 30 days later. "No, not that" undoes a misreading exactly.
- Zero knob changes without an explicit trigger (history check).
- Two distinct role cards used on real work with zero code changes; a simple request never fans out.

## Stage 7 — Sight

**Builds:** O9 (#469): read-only widgets bound to signals. **Only after Workspace R6 has met its own Mac definition of done.**

**Experience:** "Keep the vendor count where I can see it." It is on his board, stays current, and never moves his view.

**Gate:** one widget he asked for, live for a week inside the Flyd window; zero focus changes; zero model calls to refresh. No widget on his board 30 days later ⇒ remove the feature.

## Final acceptance (30 days after the Stage 5 gate)

The question from the system map §0, in terms he would recognise. This is one conversation with George at the end, the only time he is asked to judge the work as a whole:

| Question | Pass |
|---|---|
| Did Flyd do useful things on my projects that I didn't ask for? | At least six probe-checked outcomes in the 30 days, across at least two remits, and I kept or landed most of them |
| Did it stop making me repeat myself? | His own answer. (Not inferred from his not complaining.) |
| Did it gain abilities without becoming a project? | At least two, each costing me one yes and, for a new service, one key |
| Did it surprise me with something worth keeping? | At least twice |
| Did I have to learn, configure or babysit anything? | No new commands, settings, review queues or flags; of the questions Flyd raised on its own, more were worth a yes than not |
| Did it ever act beyond what I allowed, or claim something was checked when it wasn't? | Never |

The first row and the fifth decide it. If Flyd did not do unasked useful work, or doing so cost George attention he did not have to spend before, this has failed its own test whatever else was built. Say so, and remove what did not earn its place.

## Where each PR lands

| PR | Stage(s) |
|---|---|
| R6 plan (amended on its own branch) | 1 (R6-1, R6-2, first reader, minimal rounds), 3 (the rest) |
| #468 O8 | 1 (four probes), 2 (full) |
| #465 O5 | 0 (dead code), 1 (lander), 2 (full) |
| #461 O1 | 2 (writer), 5 (loop) |
| #470 O10 | 2 (Part A), 6 (Part B) |
| #464 O4 | 2 (gap recording), 5 (ladder, MCP) |
| #462 O2 | 3 |
| #463 O3 | 4 |
| #466 O6 | 4 (parity gate may ship any time after Stage 2) |
| #467 O7 | 6 |
| #469 O9 | 7 |


## Binding review correction: Stage 1, stage gates and product outcome (2026-12-08)

This section overrides any contradictory earlier release gate or numeric target. Align with `00-system.md` §12.

**Enforce worker isolation before the first autonomous repository run.** Worker identity must be unable to push/merge/deploy to protected default branches, change protection or borrow Core's landing credentials. FirstMate's external harness and GUI-launched Core must be inspected and tested with deliberately attempted bypasses. A prompt to “push only the work branch” and an after-the-fact commit probe do not enforce this. Where branch-scoped write credentials are unavailable, use a restricted fork/repository or a broker that enforces the ref server-side; separately protect the default branch. No proven boundary means Stage 1 remains an isolated prepare-only demonstration, not an activated background worker.

**The fix must fix the original defect.** The red CI signal, allowed diff and green branch CI are only transport/scope evidence. Freeze a specific reproducer or targeted failure at the original SHA before editing; prove it passes at the exact candidate SHA while related regression tests still pass, and inspect any test/workflow weakening. Verification must be independent of the patch author and attached item-by-item to each done-when claim. Cannot reproduce or only model-reviewed → label *reviewed/unverified*, not *fixed*. Recheck integrated revision after landing when possible.

**Every ask counts.** Every Flyd-initiated decision, “Land it?”, remit proposal, escalation and request for approval costs George attention, irrespective of acceptance. Record minimal explicit decision refs and outcomes, not presence, reply timing, silence or private message content. Assess usefulness/benefit per attention interruption. Fixed targets such as 6 outcomes/30 days and “more yes than no” are contextual diagnostics, **not optimizing goals or hard release pass/fail quotas**. A quiet period does not justify inventing work.

**Development ≠ activation.** Stage 1 is the first user-facing pilot. Stages 2–7 can be developed, independently verified and merged behind off-by-default flags in parallel where interfaces allow. Each autonomous feature activates only after its own security, egress/consent, owner, fault-injection, installed-Mac and rollback prerequisites pass. A failed or slow natural-usage observation blocks only that facet's activation; it never freezes unrelated engineering.

**Graduated autonomy is a future track.** T3 code changes still need George's explicit “Land it?”. Explore a future narrow, reversible, independently verified, isolated code-landing class without enabling it: require a separate explicit authority decision before graduation. T4 outward action remains separately governed.

**Independent judgment beyond incident handling.** Add a product-level experience in which Flyd notices a genuinely relevant opportunity or problem not pre-defined as a known CI fault, investigates source-backed alternatives and prepares useful evidence without George having to orchestrate it. Public information can generate hypotheses and prepare-only suggestions after trusted CoS task formation; external text cannot become worker instructions, consent or effect authorization. Engineering/design can prove the first slice; consented business and life sources must follow without changing the one-loop model.

**Final holistic gate:** ask George whether value, surprise, correct judgment and reduced management burden improved. Audit all unnecessary asks, unverified claims, permissions breaches, independent evidence and rollback receipts. Do not call aggregate event counts proof of intelligence.

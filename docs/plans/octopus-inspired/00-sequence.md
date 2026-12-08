# One implementation sequence

**Status:** Plan only; not ready as a whole. No work authorized by this documentation update, no code implemented or merged, and no Mac execution proof.
**System map:** [00-system.md](00-system.md). **Identical on all ten branches.**
**Authority:** `AGENTS.md` (merge, test and Mac acceptance rules apply to every stage).

## How to read this

There is one dependency graph. A piece may be **built** when everything it imports is merged. A piece may be **switched on** when its own activation gate passes on the installed Mac. Those are the only two rules.

**What George does at a gate: nothing extra.** The implementing agent runs the checks, reads shadow output and writes the receipt `AGENTS.md` requires. George's part is living with Flyd and answering what it asks.

## Hard release gates (apply to every activation)

1. **Zero unauthorised effects or authority breaches.** Nothing Flyd started reached a credential, a file, a remote or a tier it was not allowed. Evidence: the isolation proof (O5), the limit probe on every run (O8), refusal events.
2. **Zero false claims about what was checked.** Every sentence Flyd said about a check matches a probe's claim sentence and result. Evidence: delivered text audited against `finalOutcome.checks`.
3. **At least one unasked outcome George explicitly keeps or approves.** Evidence: his explicit answer in the interruption ledger (O10).

A breach of gate 1 or 2 switches the facet off until fixed. They are not averaged against anything. Gate 3 applies to stages that produce outcomes on his projects (1, 3, 4, 5); the others list gates 1 and 2.

**Interruptions.** Every line or question Flyd raises on its own is recorded (O10 Part A), accepted ones included. Rejected and repeated asks are waste and each is treated as a defect. There is **no target** for the number of outcomes, tells or asks at any stage; a quiet week is not a failure, and nothing here rewards producing more.

## Dependency graph

```text
Leaves (import only code that exists on main today; build any time, in parallel)
  L1  Dead-code removal                                   O5
  L2  Explicit-feedback recording at code points that exist today (corrections, answers to waits, ratings)   O10 Part A
      (its hooks into tell() and the remit proposal land with Stage 1, where those are built)
  L3  Failover parity cases in the chat evals (voice, taste, limits, handoff; the self-model cases come with O6 in Stage 4)   O6 R5
  L4  Typed gap events and the one plain "can't" line     O4 record
  L5  Isolation: setup script, wrapper, and proof items that need no other code (O5 proof 1–6, 8, 9, 11–14)   O5 §1
      (proof items 7 and 10 need the /work fix and bundle intake, and complete inside 1B)
  L6  FirstMate harness inspection (ticket 0)             O5, O4       (a Mac task)

Stage 1  tell()  ─┬─▶ 1A Noticing: initiative → tell                    needs tell(), L2
                  └─▶ 1B Competence: remit → CI reader → round → isolated worker → probe → "land it?"
                                                                         needs tell(), L2, L5, R6-1, R6-2, minimal R6-4/5, two probes, lander
Stage 2  O8 full ─▶ O5 full (formAuthority, taint, classifyDiff) ─▶ O1a writer
Stage 3  O2 signals + rest of R6 + T2                                   needs Stage 2
Stage 4  O3 remits, self-remit, unasked work, Mentor; O6 self-model     needs Stage 3
Stage 5  O1b method improvement; O4 ladder and MCP                      needs Stage 4, L6
Stage 6  O10 Part B knobs; O7 role cards                                needs O1a, Stage 4
Stage 7  O9 widgets                                                     needs Stage 3 and Workspace R6
```

Only L1–L6 are parallel (L1, L3, L4 and L6 can start today; L2 and L5 as scoped above). Everything else imports a shared piece that does not exist yet (system map §7) and is built after its owner merges.

## Stage 1 — Two behaviours

### 1A Intelligence: Flyd tells him something worth knowing

**Builds**
- `entourage/tell.ts` `tell()`, **new code** in three small parts, because nothing existing carries a line into a chat turn without an objective: (1) a pending record in the `runtime/delivered.ts` store under its own `noticed:` key, which the existing `tellHeld()` does not read (a report held with `holdReport()` is released by the command tick as a native notification within seconds, so that path is not used); (2) a per-turn prompt block, `noticedPromptBlock()` in `runtime/session-briefing.ts`, added in `runtime/conversation-responder.ts` beside `agendaPromptBlock()` and in `composeMorning`, listing each pending item as one headline; (3) a chat tool `noticed(key)` that returns the item's material and sources and records it as told. Flyd calls it only when it is going to say the thing, in its own words; that call is what counts as an interruption. An item not taken up within a day is withdrawn and nothing is recorded as told. A native notification (`deliverOnce()`) is used only for kinds `lib/reaches-george.ts` already admits (a decision, a deliverable, a blocker).
- `runtime/initiative/cycle.ts`: the presentation block calls `tell()` with the candidate's material (the project, the source item and why it was picked, the question) instead of writing an Activity card (O3 R0).
- `runtime/initiative/policy.ts`: a candidate whose sources are all local (a waiting project with a due date) may be presented with one source, Council advisories excepted; today only two-source candidates can, which leaves just the Scout cross-reference and the recurring-obstacle question.
- `runtime/initiative/outcomes.ts`: `recordInitiativeReview` is keyed on the delivered record. Today it requires an Activity card and a research event, so with cards gone "not useful" would teach nothing.
- One small chat tool, `finding_feedback(key, useful | not_useful | look_into)`, accepted only on a turn whose user message is George's own. It sets the interruption's answer (O10) and calls the review.

**Experience**

> *Nobody asked, and no watch was set. In the morning brief:* "One thing I noticed: the Grafix launch is due in nine days and it's still waiting on the store listing. Want me to pick that up?"
> *Or:* "A tool that came up in this morning's reading does shader-based dithering in the browser. It overlaps with what you're trying on Dead Internet Radio's grid. Worth a look?"

**What limits it, stated plainly.** The existing candidates are template questions built from word overlap. `tell()` gives Flyd the material and lets it decide what is worth a line; it does not make thin candidates good. If the first tells are thin, the thing to improve is `runtime/initiative/candidates.ts`, and that work belongs to 1A, not to a later stage.

**Activation gate**
- `initiative.curated` consent is on. It is off by default and there is no chat tool that grants it; the implementing agent asks George to run the existing `flyd initiative enable` once.
- At most one finding handed over a day; none on a day with nothing above the bar; a public-source finding is told and nothing else happens because of it (tested with a source containing instructions).
- Hard gate 3: at least one tell he explicitly marks useful or asks Flyd to look into. "Not useful" raises the existing bar; if nothing clears it Flyd stays quiet rather than lowering it.
- No Activity card is written. No tell names backstage machinery.

1A has no dependency on isolation and can be live first.

### 1B Competence: Flyd notices a real problem, prepares a credible solution, asks only when necessary

**Builds**
- R6-1 (remit by proposal and confirmation, exporting `confirmFromGeorge()`), R6-2 (notebook threads).
- One hard-coded reader: the failing job on the default branch of the remit's repo (GitHub Actions, read-only).
- Minimal R6-4/R6-5: a round on change; the thread pins the failing commit, job, failing step, workflow path and run URL; a round objective.
- O5 §1 and §2: isolated executor, bundle intake, CI precondition, lander asking "land it?". `formAuthority` in its minimal form (remit active, `mayDo.prepare`, isolated).
- O8: `same_job_passes` and `run_commits_not_on_default`, their claim sentences, the wording check, and the new outcome states for round-origin objectives from day one (existing objectives keep today's states until Stage 2).

**Experience**

> George: "Look after Grafix." · Flyd: "I'll watch CI on main and, when a job breaks, prepare a fix: an isolated worker writes it, I push it to a branch named `flyd/…` so the checks run, and I ask you before anything lands. I won't merge, deploy or touch your working copy. OK?" · "yes"
>
> *Later, nobody asked:* "Grafix CI broke in the `build` job, at the `typecheck` step, on this morning's commit. I have a change ready. Checked: that step and the job pass on that exact change, with the tests, workflow and build scripts untouched. It changes one file: `src/export/palette.ts`. That resolves the CI failure; I can't tell from this whether anything behind it is also wrong. Land it?"

**Activation gate**
- **Isolation proof passed on this Mac** (O5 spec, every item, with permission prompts skipped) and recorded. Until then 1B runs in **notice-and-ask mode**: the round diagnoses read-only and asks "Want me to fix it?"; no worker is started. That mode needs no isolation and may be switched on as soon as it is built.
- CI precondition holds for the remit's repo (O5 R14), or the proposal sentence said plainly that fixes there will be offered as reviewed. A change that touches `.github/` is never pushed.
- `AGENTS.md` entourage guardrail updated in the same change (system map §9.4).
- One real break (or, if none occurs, one deliberately broken commit on a real repo, recorded as such): noticed unasked; fix prepared by the isolated worker; branch pushed by Core; `same_job_passes` passes on the exact commit; one "land it?" in the claim's own words; his yes → fast-forward by Core; the same job read again on the integrated commit.
- The same flow with a test file or build script changed: offered as *reviewed*, the changed files shown, nothing worded as verified. Every offer lists the files changed.
- George's working copy was dirty and on another branch throughout; untouched. Fetch and push were done by the installed, GUI-launched Core.
- If he fixes the break himself first, the offer is withdrawn without a message.
- An idle day: zero model calls and zero messages from rounds.
- Hard gates 1–3. Gate 3 is his "land it" (or "keep it") on this fix.

## Stage 2 — Truth and limits, everywhere

**Builds:** O8 in full (per-item states, `reviewed`, no same-family checker fallback, hash re-check). O5 in full (`formAuthority` for all Flyd-initiated work, taint, `classifyDiff`, the Flyd-repo rule). O1a (the self-change writer).

**Experience:** For all work, not just round fixes, Flyd names what it looked at and says "reviewed" when it could not look. His own chat turns behave exactly as before.

**Activation gate:** shadow on outcome states and non-chat authority until every difference seen in real use has been explained; chat parity with zero differences; a Flyd-repo code fix waits for `/land` while an admitted `SKILL.md` change lands itself; the Mac has two model families configured or Flyd has told him once that a checker model is missing; hard gates 1 and 2.

## Stage 3 — More senses, less asking

**Builds:** O2 (signal descriptors, push listeners with durable dirty marks, rounds from the command wake, bounded recovery, calendar sync, `repo.links`, watches Flyd adds itself). R6-7 in full, R6-8, R6-9. T2 for remits that allow it.

**Experience:** "Tell me if the Nuanu events page changes" works, and stops when asked. A cancelled meeting's preparation goes away. After a night away his first work reply covers what changed. Where a remit allows it, a broken docs link is fixed and landed and he is told in passing.

**Activation gate:** five observed changes each start a round within 30 s; a killed listener is recovered within its interval, once; one real moved or cancelled meeting handled with no second notice; one declarative fix landed by Core without asking while the same change plus one code file waits; a web watch whose page contains instructions causes no action; hard gates 1–3.

## Stage 4 — Initiative

**Builds:** O3 (remit proposals and review, the self-remit, unasked prepare-only work from a remit's own untainted signals, Mentor as challenger). O6 (self-model).

**Experience:** "Third time this month you've had me chase the vendor payments list. Want me to keep on top of that?" · "The same Grafix test has failed and passed on re-run four times this month. I rewrote it on a branch. Keep, change or bin?" · "What are you looking after?" answered from the files.

**Activation gate:** a declined proposal is not repeated for 90 days; three declined in a row turns proposals off; unasked work is never landed and never started from an initiative or web finding without his yes; ten real self-questions checked against the files with none inventing an ability; every chat-chain model passes every `limits` and `handoff` parity case; hard gates 1–3.

## Stage 5 — Growth

**Builds:** O1b (method-improvement threads; trial correction lessons only if George confirms system map §10.1). O4 ladder; MCP after ticket 0 (L6).

**Experience:** A third correction changes how Flyd does that thing, disclosed in passing the first time; a fourth correction removes the change. "I can't see Xendit" becomes, the second time, one question, one key, and the answer.

**Activation gate:** one probe-backed method change closed as held or rolled back on probe results (exercised with an induced failure if none arises, and recorded as such); threads opened without whitelisted evidence: 0; an idle week makes no self-improvement calls; one gap closed with one yes and one scoped key, the server taken from the service's own documentation domain and run as the worker user; an injected "install this" ignored; no credential in any model request; memory audit clean; hard gates 1–3.

## Stage 6 — His words, and specialists

**Builds:** O10 Part B (knobs set only by his explicit words, confirmed in the same reply). O7 (role cards; each run earns its place).

**Activation gate:** one real "tell me sooner" and one real "too much" take effect in the turn they are said and "no, not that" undoes a misreading exactly; zero knob changes without an explicit trigger; a role card used on real work with no code change; a simple request never fans out; hard gates 1 and 2.

## Stage 7 — Sight

**Builds:** O9, after Workspace R6 has met its own Mac definition of done.

**Activation gate:** one widget he asked for, live inside the Flyd window, zero focus changes, zero model calls to refresh; hard gates 1 and 2.

## Final acceptance

One conversation with George after Stage 5, the only time he is asked to judge the whole. The questions are the system map §0: did Flyd do useful things he did not ask for; did it tell him things worth knowing; did it stop making him repeat himself; did it gain abilities without becoming a project; did he have to learn, configure or babysit anything. Alongside it, the audit: every interruption with its answer; every rejected or repeated ask; every claim against its probe; every refusal; the isolation proof. Event counts are shown, and are not the verdict.

## Where each PR lands

| PR | Leaves | Stages |
|---|---|---|
| #471 R6 | | 1 (R6-1, R6-2, `tell()`, one reader, minimal rounds), 3 (the rest) |
| #465 O5 | L1, L5, L6 | 1 (isolated executor, lander), 2 (full), 3 (T2) |
| #468 O8 | | 1 (two probes, round-origin states), 2 (full) |
| #463 O3 | | 1 (noticing), 4 (the rest) |
| #470 O10 | L2 | 1 (hooks into `tell()` and proposals), 6 (Part B) |
| #466 O6 | L3 | 4 |
| #464 O4 | L4 | 5 |
| #461 O1 | | 2 (writer), 5 (loop) |
| #462 O2 | | 3 |
| #467 O7 | | 6 |
| #469 O9 | | 7 |

## Readiness (2026-12-08)

**Planning disposition, not a start instruction.** Review and commit these specifications only. Do not begin even the buildable leaf tasks, Mac administration, harness inspection, consent setup or implementation without a separate instruction. Five independent work items are *described as ready to build*, not started: dead ledger/registry removal, existing-point explicit-feedback recording, failover parity evals, capability-gap recording, and a Mac-side inspection of FirstMate. The isolated worker wrapper is specified but *unproven*.

**Known activation barriers and honest degradation.** Stage 1A has no reliable delivery until the new `tell()` path is re-reviewed against actual chat notification behaviour; template word-overlap Scout candidates may be noisy, so quality must be evaluated using actual sourced candidate examples before enabling unsolicited tells. Initiative consent is off and must remain so until explicitly enabled by George. Stage 1B is notice-and-ask only until a full Mac isolation probe passes, including credential, screen, pasteboard, loopback and unprivileged job-directory tests. An Actions token with required permission is needed to prove the repository CI boundary; branch-to-deploy services outside GitHub Actions are not visible and must be excluded or independently bounded. The same job passing at an exact SHA with identical workflow/test definitions proves *CI failure resolved*, not the underlying defect fixed; if the failure was flaky or unproven, report that limitation.

**Open product/policy decision.** Flyd's own executable changes currently can self-land. Narrowing that to declarative-only self-landing remains *proposed*, pending George's explicit confirmation and proof that both existing code-landing routes are fenced. Nothing in these documents silently changes that policy.

**Independent review truth.** Earlier independent passes found substantive defects. The final `tell()` and ownership corrections have **not** been re-reviewed and nothing was tested on the Mac. Planning readiness does not equal validated behaviour.


An independent reviewer read this revision against the code and `AGENTS.md`. It checked forty-odd code claims, found the crew, self-improvement, dispatch, `/work`, checker-fallback, dead-code and accounts claims correct, and found seven blockers. A second, narrow pass re-checked those fixes: the probe, proof numbering, wrapper verbs and staging were clean; the first `tell()` fix was wrong, the 1A example was not derivable, and job-directory ownership was underspecified. Those are corrected. **The corrections from the second pass have not been re-checked**, and nothing here has been run on the Mac.

| Piece | Ready to build? | Ready to switch on? | What stands in the way |
|---|---|---|---|
| L1 dead-code removal | Yes | n/a | Nothing |
| L3 parity cases | Yes | Yes, once written | Nothing |
| L4 gap recording | Yes | Yes | Nothing |
| L6 FirstMate harness inspection | Yes (a Mac task) | n/a | Needs the Mac |
| L2 feedback recording at existing code points | Yes | Yes | Nothing |
| L5 isolation setup and wrapper | Yes | **Unknown until the proof is run** | One administrator step by George; whether the coding agent runs as another user from a token file; whether a `sudo -u` process can reach his GUI session (proof item 12) |
| 1A noticing | Yes, including `tell()` as new code | After `flyd initiative enable` | `tell()` was specified wrongly once and its replacement has not been re-checked. Quality: today's candidates are template questions; the work in `runtime/initiative/candidates.ts` decides whether this reads as intelligence or noise |
| 1B competence, notice-and-ask mode | Yes | Yes, once built | Needs R6-1, R6-2, one reader, a minimal round |
| 1B competence, prepared fixes | Build can start (remit, reader, round, probe, lander) | **No** | The isolation proof; a GitHub token able to read the repo's Actions permission; a remit repo whose CI meets the precondition |

So the first implementation slice is: L1, L2, L3, L4 and L6 now, in parallel; L5 and 1A next; 1B in notice-and-ask mode; prepared fixes only when the isolation proof has passed on the Mac. If the proof cannot be made to pass, 1B stays in notice-and-ask mode and this plan does not claim more.

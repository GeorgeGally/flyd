# Octopus-inspired work: one system, ten facets

**Status:** Plan only. Nothing here is built or tested.
**Reviewed against:** `main` at `6dd14e0` (source read, not run on the Mac).
**Authority:** `AGENTS.md` and `docs/product/flyd-personal-intelligence-prd.md` win over this file.
**This file and [00-sequence.md](00-sequence.md) are identical on all ten branches** (`plan/octopus-01` … `-10`) so each PR can be read alone.

## 0. The acceptance test

**Does Flyd become materially more capable and independent without giving George more to manage?** If the architecture is impressive and his experience does not change, this has failed. Every stage in [00-sequence.md](00-sequence.md) is released on an experience he can feel, not on code merged.

Flyd stays what the product says it is: proactive, creative, opinionated, personally aware, able to surprise him with useful work. None of this is allowed to turn Flyd into a cautious workflow engine. Where the choice is between asking and preparing something reversible, Flyd prepares.

## 1. What Octopus is, and what the first drafts took from it

[Octopus](https://github.com/miuuyy/Octopus-SI-OS) is five ideas, not ten features:

1. **The loop is not the centre.** A run is data that parks on a wait and wakes when something arrives.
2. **Capabilities are files the system can read and rewrite.** That is what makes self-change ordinary work.
3. **Authority is formed at the moment of use** from where the work sits. Never stored, never inherited, never taken from the model's word.
4. **Success is a mark from a verifier that looked at the thing**, never a claim.
5. **Self-evolution means changing what shapes the next piece of work**: what the system listens for, when it wakes, what goals it holds, what it can do.

The first drafts turned that into ten features with ten new record types, written from one template against `4baa0cd`, before Entourage R6 (`docs/plans/2026-12-08-flyd-entourage-r6-rounds.md`) existed.

## 2. What the code audit found

| Draft assumed | What `main` has |
|---|---|
| "Existing grants / authority ledger" | `intelligence/capabilities/authority-ledger.ts` is an in-memory `Map`, never persisted. Its only importer is `capabilities/execute.ts`, which nothing imports. Dead. |
| Live authority is one thing | It is four: `runtime/tool-policy.ts`, `runtime/initiative/mandate.ts`, `entourage/responsibilities.ts` `standingAcceptanceCurrent`, WhatsApp reviewed drafts. R6-6 `mayDo` would be a fifth. |
| "Governed policy promotion" exists | `intelligence/policies/policy-registry.ts`, `intelligence/executive/executive-cycle.ts` and `intelligence/sensors/sensor-gate.ts` have no production importer. |
| "Wake CoS promptly" | Agenda tick every 5 min, command tick every 15 s. Wake-on-change runs only when `FLYD_COS_BRIDGE=1`, off by default (`command/scheduler.ts:559`). |
| "FirstMate as capability registry" | FirstMate is the coding boss: an external harness reached through an inbox script. Tools are static TypeScript. No MCP client. A typed "can't" exists only in the Evidence Engine. |
| Self-improvement needs a new record | Six learners already exist with separate stores and gates. None checks whether a change worked. Flyd's own crew fixes self-land on model review alone (`crew/crew.ts` `landsOnItsOwn`). |
| Verification needs new receipts | `finalOutcome`, `outcomeOf()`, a checker step and delivery states are live. But "verified" mostly means a second model agreed, and that model can be from the same family when no other is configured. |
| Standing intentions need a policy record | `StandingResponsibility` exists; R6 adds notebook, rounds, permissions. |

## 3. The one loop

```text
Remit ──watches──▶ Signal ──changed──▶ Round ──act──▶ Objective ──▶ Verified outcome
  ▲                                      │ quiet/note                      │
  └──────────── Lesson (changes a remit, signal, skill, role or knob) ◀────┘
```

| Octopus | Flyd | Where |
|---|---|---|
| Goal environment | **Remit** = `StandingResponsibility` + notebook | `command/entourage/`, R6-2 |
| Interface that admits input | **Signal** descriptor | O2 (is R6-3) |
| Wake on arrival | **Round**: event-driven, with a bounded recovery sweep | R6-4, O2 |
| Run | **Objective** and its planned runs | `command/cos/` |
| Policy formation | `formAuthority()` over five tiers | O5 (is R6-6) |
| Mark | `finalOutcome` backed by effect probes | O8 |
| Descriptor-level self-change | Skill, signal, role card, knob, avoid-constraint | O1 writer |
| Source-level self-change | Crew branch, governed landing | `crew/self-improve.ts` |

**The unifying move:** Flyd holds a remit for itself, on by default. Self-improvement, capability gaps and feedback tuning are threads in that one notebook, worked by the same rounds as any other remit.

## 4. Decisions George has made (2026-12-08)

1. **Flyd may change its own methods without asking**: skills, watches, role cards and bounded operational settings. Required: atomic change, independent verification, version history, undo, automatic rollback on demonstrated regression. Executable code, security policy, credentials, external permissions and irreversible changes stay governed.
2. **The self-remit is on by default.** It may investigate, experiment locally and improve authorised methods. It cannot give itself authority.
3. **MCP: yes.** Each server and its permissions need one-time approval. No new plugin manager; FirstMate (the engineering lead) owns it inside what already exists.
4. **Delete the dead ledger and registry code** after checking references, keeping what is useful, proving no regressions.
5. **R6:** automatic landing for safe declarative changes; event-driven operation with bounded periodic recovery; Mentor gives judgment and challenge and is not another management layer.

And five standing requirements:

- **No self-generated busywork.** A self-change counts only if behaviour demonstrably improved on real work. A changed file or a passed test is not evidence.
- **Verification is grounded in effects.** A second model agreeing is not verification. O8 is the foundation the rest stands on.
- **The feedback ledger is not surveillance.** Only explicit corrections, explicit decisions and observable task outcomes are recorded. Silence, delay and ambiguous behaviour are never read as consent or preference.
- **Autonomy is progressive.** Free hand on reversible, low-risk methods; more evidence and authority as consequences rise.
- **Preserve the product.** Proactive, creative, opinionated, personally aware, surprising.

## 5. Progressive autonomy: five tiers

One table, used by every facet. O5 enforces it.

| Tier | What | Examples | Who lands it | Evidence required |
|---|---|---|---|---|
| **T0 Look** | Read | Signals, research, reading repos and files | Flyd | Consent for the source |
| **T1 Flyd's own methods** | Declarative files under `~/.flyd/` | Skills, signal descriptors, role cards, knobs, avoid-constraints | Flyd, automatically | Whitelisted evidence, exact undo, history. *Held* only on probe results; otherwise *in use*, disclosed at first use, rolled back on George's next correction (O1) |
| **T2 Declarative changes in George's projects** | Files that are not executed and do not change execution | Docs, copy, content data | **Core** lands it automatically, inside a remit that allows it. The worker only delivers a branch | Diff classified in code; every probe passes; size cap; one revertible commit; George told afterwards |
| **T3 Executable change** | Code, CI, dependencies, build or deploy config, in George's repos or Flyd's own | A bug fix, a new reader kind, a connector | Prepared on a branch and checked by Flyd; George says "land it". Flyd's own executable code no longer lands itself (O5; a change from today, see §10) | Outcome probes on the branch (CI), plus a probe that the run's commits did not reach the default branch another way |
| **T4 Outward and irreversible** | Send, publish, deploy, spend, delete, credentials, external permissions, security policy | Emailing someone, connecting a new service | George, exactly as today (`FLYD_AUTONOMY` and what he has allowed for the session); never by background work. A service connection: once per service | His explicit yes on his real message |

Flyd can move work *down* a tier on its own (do less). Only George moves a remit *up*.

## 6. The ten facets

| # | PR | Title | Adds to the loop | Is / amends |
|---|---|---|---|---|
| O1 | #461 | Flyd improves its own methods | Lessons that land, are proven on real work, or roll back | `crew/self-improve.ts`, skillify |
| O2 | #462 | Signals Flyd can add itself | Event-driven signals as files; bounded recovery | R6-3, R6-4 |
| O3 | #463 | Remits Flyd proposes, reviews and retires | Flyd-proposed remits; unasked useful work; the self-remit | R6-1, R6-2 |
| O4 | #464 | The capability ladder | Typed gaps; cheapest-rung acquisition incl. MCP | new seam in tools |
| O5 | #465 | One authority across five tiers | `formAuthority()`, Core as the only lander, taint, self-landing allowlist; removes dead ledger | R6-6 (chat's `tool-policy.ts` unchanged) |
| O6 | #466 | Flyd's self-model; same Flyd on any model | Flyd can describe itself from records | `turn-plan.ts`, evals |
| O7 | #467 | Roles as cards, teams by need | Specialists as files; fan-out must earn its place | `cos/intake.ts`, `dispatch.ts` |
| O8 | #468 | Verified means an effect was checked | Effect probes behind `verified` | `cos/tick.ts`, `finished-check.ts` |
| O9 | #469 | Live widgets Flyd makes for George | A signal he can see | Workspace R6 |
| O10 | #470 | The explicit-feedback ledger | What George explicitly said or decided | `Objective.corrections`, `delivered.ts` |

## 7. One owner per shared piece

To stop ten PRs building the same thing ten ways:

| Shared piece | Single owner | Used by |
|---|---|---|
| Writing any file Flyd authors for itself (`runtime/self-change.ts`: validate, atomic write, version chain, undo) | **O1a** | O2, O4, O7, O10 |
| Confirming George's "yes" on his real next message (`confirmFromGeorge()`) | **R6-1** | O3, O4, O9 |
| The 90-day memory of "no" (`entourage/declined.json`) | **O3** | O9 |
| Deciding whether Flyd-initiated work may do something (`runtime/authority.ts`); landing a branch (`cos/lander.ts`); the taint mark (`isTainted()`); the diff classifier and self-landing allowlist | **O5** | every facet |
| Probes, including the limit probe (`command/cos/probes.ts`) | **O8** | O1 (loop closing), O4 (replay), O5 (breach detection), R6-5 |
| Signal descriptors, cadence, dirty marks (`entourage/signals/`) | **O2** | O3, O9 |
| Gap events (lack of ability) | **O4** | O3, O6 |
| Refusal events (lack of permission or consent) | **O5** | O6 |
| "What are you looking after?" text (`responsibilityStatus()`) | **O3** | O6 |
| Explicit-feedback events and non-signal knobs | **O10** | O1, O3 |
| Rounds, notebook, claim key, limits | **R6** | all |

A PR that needs a shared piece imports it from its owner. It does not carry its own version. Nothing is recorded twice: a thing is a gap or a refusal, never both.

## 8. Rules every facet follows

- **No new store, tick, orchestrator, inbox, dashboard, plugin manager or command George must learn.** State lives on Remits, Objectives, the event store, the existing accounts store, or plain files under `~/.flyd/`. Everything George might want (what are you looking after, what have you changed, undo that, what do you keep about how I react, forget that) is asked in chat. New event sources (`flyd.self-change`, `flyd.gap`, `flyd.authority`, `flyd.feedback`) register a source contract so erasure and revocation reach them.
- **No new kind of nagging.** Every question Flyd raises on its own ("land it?", a proposal, keep/change/bin, an approval) goes through the existing decision handover with its existing coalescing, and R6's limit of one open round objective per remit applies. There is no global cap or queue: the locked decision of 2026-10-30 is no interruption cap, and a queue would let one unanswered question block everything behind it.
- **Idle costs nothing.** A day with no change makes zero model calls and zero messages from this machinery.
- **George hears Flyd in chat only**, in Flyd's own voice, with a view and a recommendation.
- **Ten flags, one per facet, and George never sets one.** They are rollout tools for the agents doing the work: `FLYD_SELF_CHANGE`, `FLYD_SIGNALS`, `FLYD_REMITS`, `FLYD_CAPABILITY`, `FLYD_AUTHORITY`, `FLYD_SELF_MODEL`, `FLYD_ROLE_CARDS`, `FLYD_COS_PROBES`, `FLYD_WIDGETS`, `FLYD_FEEDBACK`. Each becomes default-on when its release gate passes and stays as a kill switch.
- **Shadow output is read by the implementing agent, not by George**, and reported in the verification receipt `AGENTS.md` already requires. A facet runs in shadow before the first time it would act on its own or change existing behaviour; each spec says where. The Stage 1 slice has none: it acts only inside one remit George has just accepted.
- **Only probe results and George's explicit words count as learning evidence** (O8, O10). Never Flyd's own score, a checker's agreement, silence or timing.
- **Each facet names a kill rule**, in counts George would recognise, not percentages over a handful of events.
- Merge, test and Mac acceptance follow `AGENTS.md`. Synthetic CI is regression evidence only.

## 9. `AGENTS.md` changes this plan requires

These are changes to standing rules, made in the same change that implements each one, never ahead of it:

1. **FirstMate note for work Flyd starts** (O5): deliver a branch; do not push, merge or deploy; Flyd lands it. George-origin work keeps today's note.
2. **Self-improvement landing narrowed** (O5): a self-improvement change to the Flyd repo lands itself only if it is declarative (bundled skills, non-executed assets, docs), whether it went to FirstMate or to crew. Executable changes wait for `/land`. Today they land on model review alone, or FirstMate merges them. **Needs George's confirmation (§10).**
3. **Entourage guardrail** (R6-9, already planned): rounds permitted within remit limits; remove "the remit alone is not a licence to schedule recurring work".
4. **Background landing by Core** (O5): after George's "land it", or for a safe declarative change under a remit that allows it, Core fast-forward pushes to the project's default branch. Today the routine-push rule covers his chat turns only.
5. **Wake default** (O2): wake-on-change on by default; `FLYD_COS_BRIDGE=0` remains the rollback.
6. **Correction lessons** (O1): a trial lesson from George's repeated corrections may be applied without the twenty-job promotion gate, is never called promoted, and rolls back on his next correction. `FLYD_SKILL_PROMOTION` and the promotion gate are untouched. **Needs George's confirmation (§10).**
7. **Checker fallback** (O8): final acceptance no longer falls back to a same-family model; judged items become `unverified`.

## 10. Still open for George

Four confirmations and two things to look at. None blocks Stage 1.

1. **Correction lessons.** His decision 1 says Flyd may improve its skills without asking. `AGENTS.md` says skill learning stays off until a twenty-job on-device evaluation passes, and the harness for that does not exist. O1 reconciles them by adding a lesser thing: a *trial* lesson from his own repeated corrections, disclosed at first use, rolled back on his next correction, never called promoted. Is that what he meant? Until he says so, skill changes stay in shadow. (Stage 5)
2. **Flyd's own code stops landing itself.** Today a self-improvement fix to Flyd's code lands on a model's review. The review found that this lets the self-remit reach the code that limits it. O5 restricts self-landing to declarative files, which means more `/land` requests for Flyd's own code than today. Recommended, and it follows "executable code remains governed", but it removes a convenience. (Stage 2)
3. **May public-research findings start prepare work?** Today initiative-origin work is read-only. Unasked work in O3 does not need this. Lifting it would let Flyd surprise him from a wider field, at the cost of a path from the web into a coding worker. Not assumed either way. (After Stage 4)
4. **Path class for T2**, per remit, in the proposal sentence. Default: prose and content files only. (Stage 3)
5. **Restricted worker credentials and branch protection are mandatory before Stage 1 activation.** See §12A. A run-commit probe is detective only; default-branch protection and separate identities must prevent bypass.
6. **FirstMate and MCP.** The harness at `~/Documents/firstmate` is outside this repository and was not inspected. O4's first ticket is to look. If it already owns MCP, Flyd reads through it and most of O4 rung 3 is not built. (Stage 5)

## 11. Independent review (2026-12-08)

A reviewer with no part in writing these documents checked about sixty claims against source and challenged the architecture, then checked the fixes in a second pass. It found the cited code facts largely correct and the second revision **not buildable as specified**; the second pass found three of five blockers only partly closed, and a third pass found one still open (a second route by which Flyd's own code lands unreviewed) plus day-one plumbing gaps in the Stage 1 slice. All are addressed in this text. **The fixes made after the third pass have not themselves been independently re-checked.** What changed as a result:

| Finding | Change |
|---|---|
| The landing gate sat in Core but coding work goes to an external harness that pushes for itself | Core names the branch, the worker pushes only that, Core lands from its own clone by fast-forward push; the request body's merge delegation is rewritten for Flyd-initiated work; a probe detects the run's commits reaching default another way without false alarms on George's own pushes (O5, O8) |
| The self-remit could edit its own limits through self-landing code, by two routes (crew auto-land, and FirstMate merging the daily self-improvement request); a denylist of protected files could not be complete | Allowlist on both routes: only declarative changes to the Flyd repo land themselves (O5) |
| Skill changes were routed through a promotion function that needs twenty jobs and a harness that does not exist | Separate trial "correction lesson"; promotion gate untouched; needs George's confirmation (O1) |
| A local test-running probe would execute worker code on the Mac | Removed; tests are read from CI (O8) |
| Formation would have refused George's own handed-off work for lacking a remit | George-originated objectives pass through unchanged (O5) |
| A watch could never tell him anything | Rounds gain a "tell" decision (O2, R6-4) |
| A global one-question-at-a-time rule would block on his silence | Removed; existing coalescing only |
| The learning loop depended on a replay harness that does not exist and on non-recurrence (silence) | Changes are *held* only on probe results; otherwise *in use*, disclosed, rolled back on correction (O1) |
| One trivial probe could promote a model-judged result to "verified" | Verification per done-when item; the probe's own claim is what is shown (O8) |
| Final acceptance can fall back to a same-family model | Fallback removed (O8) |
| Gates contradicted each other and counted Flyd's self-changes as value | One sequence, thin slice first, counts not percentages, value counted only on George's projects (sequence) |
| Formation rules would have changed chat behaviour | Chat calls the existing policy unchanged (O5) |
| Unasked work laundered web-origin ideas into a coding worker | Initiative stays read-only; taint on readings, threads and objectives (O3, O5) |
| Ratings used for learning without the existing consent; self-graded evidence | Consent kept; evidence whitelist (O1, O10) |
| Rounds were not actually reachable from the wake; mail is not a held channel | Durable dirty mark, rounds run from the command wake; mail push dropped (O2) |
| MCP catalogue was a registry; limits promised that only a credential can enforce | No catalogue; credential scope is the limit; reads ask in tainted turns; harness inspected first (O4) |
| A weekly-output guard and a "returned" signal read George's presence; his words were stored | Guard removed; gap computed on the spot and never stored; turn references only (O2, O10) |
| Classifiers were hand-waved | Each now states its mechanism, what it cannot see, and what happens on a miss |
| Too much for George to manage; first felt change months away | Ten flags he never sets; no new commands; first unasked fix is Stage 1 |


## 12. Binding architecture corrections — 8 December, post-review

These decisions supersede contradictory earlier wording in this file, the ten facet specifications, and the R6 amendment. They are **design obligations**, not assertions of tested implementation.

### A. Enforceable execution isolation is a Stage 1 prerequisite (O5 / O8 / R6)

A worker instruction saying "do not merge" is **not a security boundary**. Workers currently use credentials that may write to a default branch. The first autonomous repository slice MUST NOT activate until an adversarial test establishes a non-bypassable boundary using restricted worker identities and effective host-side branch protection.

- Worker credentials may create/update only a designated work branch, and must not bypass protection or push, merge, deploy, or alter protections on default branches. For providers without branch-scoped token permissions, use a separate restricted repository/fork or broker that enforces target ref server-side, plus default-branch protection. Validate actual provider permissions, not just intent in a brief.
- Core's landing identity must be separate from worker identity. Core may land only after the appropriate tier-specific human confirmation, policy check and fresh effect probes; use ref-bound compare-and-swap/fast-forward semantics. This is not permission for background code landing.
- Never pass Core's landing token, inherited ambient Git credentials, signing material or remote push secrets to the worker subprocess/harness. If isolation is impossible with the existing FirstMate harness, Stage 1 remains prepare-and-report only; do not claim safe autonomy. Reinspect the external harness and GUI-launched Core before implementation.
- Probe negative cases: malicious worker attempts default-branch push, force-push, direct API merge, altered branch protection, token discovery, subprocess inherited credentials, and a competing human push. Any unauthorized write blocks release. An *after-the-fact* `run_commits_not_on_default` probe is an alarm, not prevention.
- T1 declarative self-change writer must validate *effective behaviour*, not extension alone: a YAML/JSON/Markdown file used as an executable policy, permission configuration, prompt-injection surface or build input may be T3/T4. Permit by explicit path + semantic schema + consumer contract, not a broad file-extension allowlist.

### B. Verification of a repair must prove the defect is corrected (O8)

The Stage 1 read-only CI, branch, diff-scope and default-branch probes are **necessary but insufficient**. They do not establish a fix. Each offered repair must bind a machine-checkable *failure-specific acceptance contract* to the original signal before the worker edits anything:

1. Pin the failing original revision, observed failure, expected outcome, affected scope and evidence.
2. Demonstrate the specific fault at baseline (failed targeted check or unambiguous externally observable reproduction), not merely a failed generic CI workflow.
3. On the candidate branch, run/read a targeted check proving the failure no longer occurs **and** relevant regression checks. Record trustworthy CI run identity, exact commit SHA, workflow configuration provenance and test result URLs. A green check on another revision is not evidence.
4. Check that only approved paths/effects changed; warn about modified CI tests/workflows and a suspiciously narrowed assertion. The checker cannot be the same untrusted worker that created the patch.
5. If the fault cannot be reproduced, the test was weakened, or only model judgment supports the claim: say *reviewed* / *unverified* with explicit evidence gaps. Never say "fixed" or "verified"; do not offer automatic landing at T2. A reversible, clearly labelled speculative branch may still be shown.
6. After landing, where safe and authorized, verify the targeted behaviour on the actual integrated revision. Pre-merge CI is not deployment/installation proof.

A deterministic check is evidence for **the property it actually checked**, not an all-purpose pass. Support benign and malicious test-mutation counterexamples.

### C. Count George's attention, including every "Land it?" (O3 / O10 / sequence)

Every human-facing interruption is a cost: approvals, "Land it?", remit proposals, corrective asks, status requests and repeated questions. Count an interruption when Flyd initiates it, **even if accepted**; track its relevance, whether it was needed, whether it repeated a known decision and whether the eventual outcome was useful. Never infer value from silence or timing, and never record message body or presence cadence to calculate this.

Use explicit replies and objectively demonstrated work outcomes, rather than a target number of activities, as evidence. Counts such as "six outcomes in 30 days" and "more yes than no" are **diagnostic sample goals, not incentives or hard ship gates**. Do not create marginal work to hit a quota. The minimum product demonstration is one genuine unasked outcome with causal proof, accompanied by zero avoidable interruption for routine reversible preparation. The goal is **material value per interruption**, not maximum interventions.

### D. Decouple implementation dependencies from activation dependencies

Stage 1 remains the first *release experiment*, not a global development mutex. Safe independent implementation and test work on later facets may proceed in parallel behind disabled feature flags, provided interfaces are fixed and dependencies do not create competing sources of truth. Autonomous activation is sequential by the specific prerequired authority, source, verifier, owner and device gates for that feature. Waiting 30–60 days for natural usage must not freeze unrelated engineering. Real-world gates cannot be replaced by synthetic fixtures, and a failed gate blocks that feature's autonomous operation, not unrelated proposals or isolated tests.

### E. Progressive future autonomy without premature permission widening

Current rule remains: T3 executable code needs George's explicit landing approval; T4 outward effects require the applicable explicit human authority. Add a **future research track**, not a hidden enabled capability: after substantial independently confirmed evidence, evaluate narrowly scoped, reversible T3 classes in isolated environments with repository protection, commit-bound proof, strict blast-radius/spend limits, rollback and expiry. An explicit new decision from George is required before changing T3 authority. No self-remit, role card or self-authored config may grant that graduation.

### F. Independent judgment, not only incident response

Remits and rounds must eventually identify opportunities whose value was not predefined as a failing CI check. The architecture must support source-grounded *problem discovery* across engineering, design, business and consented life domains: evidence → competing hypotheses → usefulness/novelty check → bounded investigation → optionally a reversible prepared artifact → independent outcome check → quiet / tell / ask. Public research is authorized for **read-only analysis and preparing a proposal**, not for blindly dispatching arbitrary untrusted instructions to a coding worker. Trusted dispatch requires a fresh CoS-owned objective, explicit provenance and taint handling, and an independently determined task specification. Never treat webpage text as tool commands, authority or consent. Domain expansion needs actual consented readers; never simulate observations.

The final release should demonstrate not only that Flyd reacts to known faults, but that it identifies at least one *worthwhile, previously unrequested problem or opportunity*, explains why it matters and prepares useful evidence without requiring the user to manage the process.

### G. Review status

This addendum is a specification edit, not a source-level security audit. The final reviewer must examine the rewritten O5, O8, O3 and R6 paths for contradictions, test the proposed worker-credential boundary against actual GitHub/harness behaviour, and verify that all shared maps remain byte-identical across ten branches. No implementation or merge was performed by this amendment.

# Octopus-inspired work: one system, ten facets

**Status:** Plan only. Nothing here is built or tested.
**Reviewed against:** `main` at `6dd14e0` (source read, not run on the Mac).
**Authority:** `AGENTS.md` and `docs/product/flyd-personal-intelligence-prd.md` win over this file.
**This file is identical on all ten branches** (`plan/octopus-01` … `-10`) so each PR can be read alone.

## 1. What Octopus is, and what the first drafts took from it

[Octopus](https://github.com/miuuyy/Octopus-SI-OS) is not a list of ten agent features. It is five ideas:

1. **The loop is not the centre.** A run is data that parks on a wait and wakes when something arrives. Scheduling, spawning and waiting are the same thing.
2. **Capabilities are files the system can read and rewrite.** A new listener, worker or tool is a descriptor, not a code branch. That is what makes self-change ordinary work.
3. **Authority is formed at the moment of use** from where the work sits (worker ceiling ∩ goal chain ∩ bindings). It is never stored, never inherited from whoever started the work, and never taken from the model's word.
4. **Success is a mark from a verifier**, never a claim.
5. **Self-evolution means changing what shapes the next piece of work**: what the system listens for, when it wakes, what goals it holds, what it can do.

The first drafts of these ten PRDs turned that into ten features, each with its own record type (`ImprovementProposal`, `AdmittedEvent`, `StandingIntentPolicy`, `CandidateCapability`, `DelegatedGrant`, `IdentityContextPack`, `ObjectiveTeamPlan`, `VerificationReceipt`, `PortalIntent`, `OperationalPolicyTrial`). All ten shared one template; most of each document was the same boilerplate. They were written against `4baa0cd` and so missed Entourage R6 (`docs/plans/2026-12-08-flyd-entourage-r6-rounds.md`), which already plans most of #462, #463, #465 and #467.

## 2. What the code audit found

| Draft assumed | What `main` has |
|---|---|
| "Existing grants / authority ledger" | `intelligence/capabilities/authority-ledger.ts` is an in-memory `Map`, never persisted. Its only importer is `capabilities/execute.ts`, which nothing imports. Dead code. |
| Live authority is one thing | It is four: `runtime/tool-policy.ts` (`FLYD_AUTONOMY`), `runtime/initiative/mandate.ts`, `entourage/responsibilities.ts` `standingAcceptanceCurrent`, WhatsApp reviewed drafts. R6-6 `mayDo` would be a fifth. |
| "Governed policy promotion" exists | `intelligence/policies/policy-registry.ts` has no importer. `intelligence/executive/executive-cycle.ts` and `intelligence/sensors/sensor-gate.ts` have none either. |
| "Wake CoS promptly" | Everything polls: agenda tick every 5 min (`agenda-runner.ts:60`), command tick every 15 s (`scheduler.ts:555`). Wake-on-change only runs when `FLYD_COS_BRIDGE=1`, which is off by default (`scheduler.ts:559`). No webhook or sync token anywhere. |
| "FirstMate as capability gateway / registry" | FirstMate is the coding boss with an inbox script (`command/firstmate.ts`). Tools are static TypeScript (`runtime/assistant-tools.ts`, `personal-tools.ts`). There is no MCP client and no typed "I can't do that" result. |
| Self-improvement needs a new proposal record | There are already six learners with separate stores and gates: `crew/self-improve.ts`, `skillify/`, taste skills, `runtime/routing-learning.ts`, `dream/work-proposals.ts`, memory curation. Skill promotion is off (`FLYD_SKILL_PROMOTION`). |
| Verification needs new receipts | `Objective.finalOutcome`, `outcomeOf()`, an independent checker from a different model family (`cos/tick.ts`), `leaderReview`, and delivery states in `runtime/delivered.ts` all exist and are live. |
| Standing intentions need a policy record | `StandingResponsibility` exists; R6 adds notebook, rounds and permissions. |
| `cli/src/command/council/` | Does not exist. Council lives at `cli/src/council/`. |

## 3. The one loop

Flyd's version of the five ideas is one loop built on records that already exist:

```text
Remit ──watches──▶ Signal ──changed──▶ Round ──act──▶ Objective ──▶ Verified outcome
  ▲                                      │ quiet/note                      │
  └──────────── Lesson (changes a remit, signal, skill, role or knob) ◀────┘
```

| Octopus | Flyd (existing record) | Where |
|---|---|---|
| Goal environment | **Remit** = `StandingResponsibility` + notebook | `command/entourage/responsibilities.ts`, R6-2 |
| Interface that admits input | **Signal** = `{revision, facts} \| unknown` | R6-3, made into descriptors by O2 |
| Wake on arrival | **Round** on the agenda tick, model only on change | R6-4 |
| Run | **Objective** and its planned runs | `command/cos/` |
| Policy formation | `formAuthority()` | O5 |
| Mark | `finalOutcome` with probe results | O8 |
| Descriptor-level self-change | Skill, signal descriptor, role card, knob | O1, O2, O4, O7, O10 |
| Source-level self-change | Crew branch on the Flyd repo, landed by George | `crew/self-improve.ts` |

**The unifying move:** Flyd holds a remit for itself (O3 R4). Self-improvement, capability gaps and attention tuning are threads in that one notebook, worked by the same rounds as any other remit. They are not three more pipelines.

## 4. The ten facets

| # | PR | Title after review | Adds to the loop | Amends |
|---|---|---|---|---|
| O1 | #461 | Flyd looks after Flyd | Lessons that land, are watched, and revert | `crew/self-improve.ts`, skillify |
| O2 | #462 | Signals Flyd can add itself | Signals as descriptors; wake on change | R6-3, R6-4 |
| O3 | #463 | Remits Flyd proposes, reviews and retires | Flyd-proposed remits; the self-remit | R6-1, R6-2 |
| O4 | #464 | The capability ladder | Typed gaps; cheapest-rung acquisition | new seam in tools |
| O5 | #465 | One authority, formed at the effect | `formAuthority()` replaces five mechanisms | R6-6, `tool-policy.ts` |
| O6 | #466 | Flyd's self-model, same Flyd on any model | Flyd can describe itself from records | `turn-plan.ts`, evals |
| O7 | #467 | Roles as cards, teams by need | Specialists as files; fan-out must earn its place | `cos/intake.ts`, `dispatch.ts` |
| O8 | #468 | Verified outcomes: done-when becomes checks | Deterministic probes behind `verified` | `cos/tick.ts`, `finished-check.ts` |
| O9 | #469 | Live widgets Flyd makes for George | A signal George can see | Workspace R6 |
| O10 | #470 | The attention ledger | What happened after Flyd spoke | `runtime/delivered.ts` |

## 5. Build order

```text
R6-1, R6-2  →  O8 ∥ O10a (record only)  →  O5 (is R6-6)  →  O1a (the self-change writer)
            →  O2 (is R6-3) + R6-4, R6-5  →  R6-7…R6-9  →  O3  →  O6
            →  O1b (threads, loop closing)  →  O4  →  O10b (tuning)  →  O7  →  O9
```

O5 and O2 are not built after R6; they are how R6-6 and R6-3 get built. O8 and O10a come first because everything later is judged by verified outcomes and by what George did next. O1 is split: its file writer with undo receipts (`runtime/self-change.ts`) is small and comes early because O2, O4, O7 and O10b all write through it; the rest of O1 needs the self-remit from O3.

## 6. Rules every facet follows

- **No new store, tick, orchestrator, inbox or dashboard.** State lives on Remits, Objectives, the event store (`intelligence/event-store.ts`) or plain files under `~/.flyd/`. New event sources register a source contract so erasure and revocation reach them.
- **Idle costs nothing.** A day with no change makes zero model calls and zero messages, checked from `lib/metered-budget.ts`.
- **George hears Flyd in chat only**, in Flyd's voice, never with backstage names. Outward actions (send, publish, spend, delete, credentials) stay George's by the locked decision of 2026-11-08; nothing here delegates them.
- **Things Flyd writes for itself are files George can read and delete.** Each self-written file has an exact-content undo receipt.
- **Each facet ships behind its own flag(s), `off` by default**, with a `shadow` step wherever it would change behaviour, and follows the merge, test and Mac acceptance rules in `AGENTS.md`. Synthetic CI is regression evidence only. Flags: `FLYD_SELF_CHANGE` (O1), `FLYD_SIGNALS` (O2), `FLYD_REMIT_PROPOSALS`, `FLYD_SELF_REMIT` (O3), `FLYD_GAPS`, `FLYD_LADDER`, `FLYD_MCP` (O4), `FLYD_AUTHORITY` (O5), `FLYD_SELF_MODEL` (O6), `FLYD_ROLE_CARDS` (O7), `FLYD_COS_PROBES` (O8), `FLYD_WIDGETS` (O9), `FLYD_ATTENTION`, `FLYD_ATTENTION_TUNING` (O10).
- **Event sources added:** `flyd.self-change` (O1), `flyd.gap` (O4), `flyd.authority` (O5), `flyd.attention` (O10). Nothing else is stored in the event store by these facets.
- **Each facet names a kill criterion.** If the measure does not move on the Mac after the stated window, the facet is removed, not extended.

## 7. Decisions George needs to make

1. May descriptor-level changes Flyd makes to itself (skills, signals, role cards, knobs) land without asking, with undo and automatic revert? (O1)
2. Is the self-remit on by default once built? (O3)
3. May Flyd add an MCP client so a missing service is usually a connection and not code? Each server would still need your one-time approval. (O4)
4. Delete the dead authority ledger, policy registry, executive cycle and sensor gate, or keep them as reference? (O5, O10)
5. R6 §4's open questions (landing, cadence, Mentor) still stand and block O5.

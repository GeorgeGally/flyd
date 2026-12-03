# Living Intelligence R2–R4 capability matrix

Date: 2026-12-03. Source-backed audit required by the [roadmap](2026-12-03-flyd-living-intelligence-vision-and-roadmap.md) ("Claude / COS execution mandate" item 2). Status is from reading source and test titles on `main` after R1 (#381); "proved by" means the test asserts the behaviour, not that it was re-run for this document. Paths are under `cli/src/`.

Legend: **shipped** · **partial** · **missing** · **unverified**.

## R2 — Organisational intelligence

| # | Capability | Status | Source | Proved by |
|---|---|---|---|---|
| 1 | Objective graph, dependencies, accepted deliverables, synthesis | partial | `command/cos/types.ts` (`Objective.plan`, `after`), `command/cos/plan.ts` (`planProblem`, `releasable`, `sinks`), `command/cos/tick.ts` (`verifiedDependencies`, `joinPrompt`). Dependencies are untyped key lists. | `command/__tests__/cos-chain.test.ts` (join, upstream acceptance, cycle refusal) |
| 1b | Critical path shown, not every subprocess | **shipped in this slice** | `command/cos/plan.ts` `criticalPath()`; `conversation-view/bare-organisation.ts` (dependency edges, `critical`) | `conversation-view/__tests__/bare-organisation.test.ts` "Bare organisation dependencies and proof" |
| 2 | Dynamic coordination (team choice, parallelism, re-brief, retry, review, synthesis) | partial | `command/cos/intake.ts`, `plan.ts` `maxActive`, `recovery.ts`, `tick.ts` `accept` (cross-family checker). No planned "review" run type. | `cos-chain.test.ts`, `cos-recovery.test.ts` |
| 3 | Proof of progress: claimed / evidenced / reviewed / verified | **shipped in this slice** for the displayed ladder | `command/cos/plan.ts` `proofOf()`, `BareNode.proof`, Bare inspector wording. Evidence access control: only https result links are exposed (`resultUrl`). | `bare-organisation.test.ts` (reviewed, claimed, evidenced; verified still requires COS acceptance) |
| 4 | Adaptive recovery (lost worker, unknown dispatch, stale, rejected, conflict) | shipped, gaps | `command/cos/tick.ts` (`reconcile`, `confirm`), `recovery.ts`, `command/fleet-monitor.ts`. Gap: contradictory results between parallel runs are not detected. | `cos-waiting.test.ts`, `cos-chain.test.ts` (mid-dispatch restart, failed upstream acceptance), `fleet-monitor.test.ts` |
| 5 | Resource discipline | partial | Parallelism `FLYD_COS_MAX_ACTIVE`, bounded attempts, bounded verifier rechecks. No token/cost or per-objective time budget. | `cos-chain.test.ts`, `cos-recovery.test.ts` |
| 6 | Cross-domain chaining with provenance | partial | `cos-chain.test.ts` research → design → build; `contextRefs` `domain-run:<id>`. No review/delivery run; no end-to-end five-stage test. | `cos-chain.test.ts` first case |

**Remaining R2 gaps (not built here):** planned review/delivery runs, conflict detection between parallel results, objective-level budgets, typed dependency kinds.

## R3 — Adaptive intelligence surface

| Capability | Status | Source | Proved by |
|---|---|---|---|
| Intent chosen from meaning, not kind | shipped (inline only) | `conversation-view/communication.ts` `communicationIntent`, `manifestationPlan` | `__tests__/communication.test.ts` |
| Organisation / handoff Pele graph | shipped, fixed rather than selected | `bare-organisation.ts`, `page/bare-view.ts`, SSE `organisation` in `server.ts` | `bare-organisation.test.ts`, `view-server.test.ts` |
| Investigation evidence | partial | `communication.ts` evidence validation; routed to the Bare secondary area via SSE `answer` (`semantic.ts` `investigation` still not wired) | `communication.test.ts`, `communication-runtime.test.ts` |
| Decision options | partial | `communication.ts` comparison, routed to the Bare secondary area via SSE `answer`; `semantic.ts` `needsGeorge` | `communication.test.ts`, `semantic.test.ts` |
| Creation variants | partial | `visual-manifestation` gallery | `visual-manifestation.test.ts` |
| Trajectory | missing | — | — |
| Outcome with minimum proof | partial → improved by R2 proof ladder | `bare-organisation.ts` `proof` | `bare-organisation.test.ts` |
| Silence / attention budget / dismiss | **shipped in R3 slice** for the organisation surface: `conversation-view/manifestation.ts` `selectManifestation()` (idle → `none`; routine → ambient; blocked → `requires_decision`), Hide / Show teams in Bare, re-opens on a new version or a decision. Tested by `manifestation.test.ts`. Surface budget beyond this (cooldowns) still open. | analogues: `runtime/attention.ts`, `runtime/initiative/cycle.ts` one-card cap | `attention.test.ts`, `initiative-cycle.test.ts` |
| `LivingManifestation` contract | **shipped (reconciled)**: `manifestation.ts` `LivingManifestation`, derived from `BareOrganisation` and `CommunicationPlan` (`communicationManifestation()` maps cause → evidence, options → comparison, else none). Validated evidence and comparison answers are also sent over the Bare SSE `answer` event (`server.ts` `emitAnswerSurface`, HTML only from `communicationHtml(plan)`) and shown in the secondary area with the same Hide / version-keyed dismissal; the inline chat rendering remains. | nearest: `SemanticObject`, `CommunicationPlan.revision`, `BareNode` | — |
| Stable identity / no jitter | partial | `semantic.ts` identity; Bare draws only on signature change | `semantic.test.ts`, `view-server.test.ts`; no DOM test for focus persistence (unverified) |
| Zero model calls per event | shipped for Bare | `bareOrganisation` is pure | `bare-organisation.test.ts` determinism |

## R4 — Anticipatory Flyd

| Capability | Status | Source | Proved by |
|---|---|---|---|
| Situational awareness | partial | `council/work-now.ts`, `runtime/agenda-tick.ts`, `runtime/attention.ts`; no durable change-detection store | `work-now.test.ts`, `agenda-tick.test.ts` |
| Bounded self-directed investigation | shipped (narrow, opt-in) | `runtime/initiative/{candidates,policy,cycle,research}.ts` | `initiative-cycle.test.ts`, `initiative-research.test.ts` |
| False-positive does not interrupt (roadmap acceptance) | **shipped in R4 slice** (curated initiative path) | `runtime/initiative/cycle.ts` (weak council signal → silent decision, no card) | `initiative-cycle.test.ts` "a weak false-positive signal makes no card, no notification and no verified outcome". Not covered: public-research and mandate paths. |
| Selective interruption | partial | `runtime/attention.ts`, `semantic.ts` `needsGeorge` | `attention.test.ts`, `semantic.test.ts` |
| Outcome learning | **partial → shipped for one loop in R4 slice**: `originScoreBar()` raises the value-of-information bar for a finding kind (scout / council / cos_failure / project) by 0.1 per explicit not-helpful review since the last helpful one (cap +0.3, 30-day window); `runInitiativeCycle` applies it and records `min_score` / `bar_raised_by_reviews` on each decision. Only explicit reviews count (not ignores, not engagement). Time-to-verification and COS routing signals are still not learned. | `runtime/initiative/outcomes.ts` (explicit helpful/not-helpful only) | `initiative-outcomes.test.ts` |
| Reversible auditable policy | **shipped for this loop** as a derived value (no new store): reversed by a helpful review, forgotten after 30 days, erased with the source; each decision records the bar. `PolicyRegistry` remains unwired. | `intelligence/policies/policy-registry.ts` (in-memory, no production caller) | `policy-promotion.test.ts` |
| Mentorship | partial / separate | `runtime/coach-*.ts` | coach tests |
| Long-horizon objectives, budgets, stop conditions | partial | `command/cos/objectives.ts`, `initiative/mandate.ts`; no objective-level budget | `cos-recovery.test.ts`, `initiative-follow-through.test.ts` |

## Slices and order

- **R2 (this PR):** critical path + dependency edges + proof ladder in Bare. Pure, zero model calls.
- **R3 (this PR, slice A):** one pure `selectManifestation` decision (open only when it helps, quiet for ambient events, dismissible) over `bareOrganisation` + existing `semantic.ts`/`communication.ts`; evidence/comparison into the secondary area only through validated `communicationHtml`.
- **R4 (this PR):** close the existing initiative outcome loop (per-origin threshold from explicit reviews, durable and reversible), plus the missing false-positive no-interruption test.

Unverified throughout: installed-Mac behaviour, Bare DOM focus persistence, and any claim marked above as read-only.

**R4 fix found on the way:** persisted findings omitted each source's `evidenceRef`, so the next Core tick judged them stale and retracted them (`initiativeSourcesCurrent`). `safeInitiativePayload` now keeps `evidenceRef` (already present on the decision payload); regression test `keeps a still-current finding on the next tick`. Findings written before this change are still retracted once and re-form.

**Not built in R4:** mentorship wiring, objective-level budgets and stop conditions, durable `PolicyRegistry`, mandate/public-research false-positive tests.

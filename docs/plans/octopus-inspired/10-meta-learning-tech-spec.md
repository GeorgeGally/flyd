# Technical specification 10: Outcome-based operational meta-learning

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Architecture decision
Extend the existing TypeScript Core and source-scoped canonical events. CoS Objectives remain the **only** durable work authority; Librarian governs memory; FirstMate governs tools; Flyd talks only through chat. Reuse the existing tick, queues, receipts and visual projections rather than introducing new authority. Work in a gated feature slice, not a rewrite.

## Relevant modules (reconfirm current main and overlapping PRs)
- `cli/src/runtime/initiative/`
- `cli/src/intelligence/evaluation/`
- `cli/src/intelligence/outcomes/`
- `cli/src/command/cos/strategic-judgment.ts`
- `cli/src/intelligence/event-store.ts`

## Proposed contract (logical sketch, not permission to persist second source of truth)
```text
OperationalPolicyTrial {trialId, version, targetPolicy, eligibleCohort, baselineRef, candidateRef, falsifier, primaryOutcome, guardrailMetrics, sampleCount, sourceEpochs, promotionReceipt?, rollbackRef?}; no second user model.
```
Keep stable deterministic IDs, revision and source consent epoch; store evidence references, fingerprints and compact receipts rather than private raw payloads. Every external effect independently requires current scope-bound permission and latest-target check. Derived state must be reconstructable from its authorized source.

## Execution flow
Select bounded optimization hypothesis → freeze cohort/evaluation rule → shadow compare or safe A/B → independently assess meaningful value, interruption, cost, and privacy → governed promote/revert → reevaluate drift.

## Failure handling and trust boundaries
- Authenticate and classify input before event admission; model/provider output is untrusted data and cannot create authority or execute client code.
- Recheck source epoch and effective grant before any asynchronous write, invocation, publication or effect. A revoked-and-regranted epoch invalidates old attempts.
- Use existing Objective idempotency, reconciliation and verifiers; recover crash windows around reservation, dispatch, report and chat projection.
- Separate attempted, blocked, partial, verified, client-rendered and read states; no invented delivery acknowledgments.
- Honor cost ceilings, unknown-price fail-closed, purpose-specific network egress, and human approval for send/spend/publish/delete/sensitive changes.

## Adversarial test plan
1. Adversarial high-click but low-value action loses to lower-noise policy.
2. No silent promotion from tiny or confounded synthetic fixture sample.
3. Restart and source revocation preserve evaluation lineage without private payload leakage.
4. Model provider change cannot loosen immutable authority policy.

## Implementation stages
1. Read latest main / open PRs, map existing authority and exact current behaviour; remove duplicate design proposals.
2. Write tests for the user story and negative/erasure/replay paths before adding state; keep feature off by default.
3. Introduce the smallest typed contract in existing modules; wire CoS Objective transitions and proof receipts.
4. Run `cd cli && npm run lint && npm run build`, relevant Vitest and CoS integration tests, and all broader affected suites after integration.
5. Demonstrate real source/permission behaviour, a true positive, a failure, and a rollback on installed Mac and relevant mobile host where available; record exact SHA, spend and evidence.

## Dependencies
v10 R2–R6 independent investigation, operational-learning gate, memory ablations and verification receipts.

## Rejection criteria
Reward hacking, biased sample selection, intrusive experiments and shifting user priorities. If existing modules can deliver the same result with a narrower change, do that instead. Do not introduce a second runtime, agent organization, schedule, owner, memory model or user-facing dashboard.

## Non-goals
No online RL over uncontrolled private life data, autonomous policy widening, self-scored benchmark gaming, or permanent experimentation on sensitive relationships.

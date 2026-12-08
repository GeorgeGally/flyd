# Technical specification 7: Fluid specialist organisation

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Architecture decision
Extend the existing TypeScript Core and source-scoped canonical events. CoS Objectives remain the **only** durable work authority; Librarian governs memory; FirstMate governs tools; Flyd talks only through chat. Reuse the existing tick, queues, receipts and visual projections rather than introducing new authority. Work in a gated feature slice, not a rewrite.

## Relevant modules (reconfirm current main and overlapping PRs)
- `cli/src/command/cos/dispatch.ts`
- `cli/src/command/cos/routing.ts`
- `cli/src/command/cos/types.ts`
- `cli/src/command/cos/tick.ts`
- `cli/src/conversation-view/`

## Proposed contract (logical sketch, not permission to persist second source of truth)
```text
ObjectiveTeamPlan {objectiveId, revision, leadDomain, requiredCapabilities, taskEdges:[{workerRole, inputRefs, completionContract, maxCost, dependencyIds}], teardownPolicy}; projections derive membership from actual child runs.
```
Keep stable deterministic IDs, revision and source consent epoch; store evidence references, fingerprints and compact receipts rather than private raw payloads. Every external effect independently requires current scope-bound permission and latest-target check. Derived state must be reconstructable from its authorized source.

## Execution flow
CoS validates task complexity → minimal single worker or composed specialist DAG → grant-intersected dispatch → typed artifact handoffs → independent integration critique → report verified result → release temporary capacity.

## Failure handling and trust boundaries
- Authenticate and classify input before event admission; model/provider output is untrusted data and cannot create authority or execute client code.
- Recheck source epoch and effective grant before any asynchronous write, invocation, publication or effect. A revoked-and-regranted epoch invalidates old attempts.
- Use existing Objective idempotency, reconciliation and verifiers; recover crash windows around reservation, dispatch, report and chat projection.
- Separate attempted, blocked, partial, verified, client-rendered and read states; no invented delivery acknowledgments.
- Honor cost ceilings, unknown-price fail-closed, purpose-specific network egress, and human approval for send/spend/publish/delete/sensitive changes.

## Adversarial test plan
1. Single-step request never fans out unnecessarily.
2. Duplicate dispatch after crash/restart reuses existing request IDs.
3. Worker with revoked input loses access; handoff does not escalate grants.
4. Graph matches actual run receipts; partial team failures stay visible.

## Implementation stages
1. Read latest main / open PRs, map existing authority and exact current behaviour; remove duplicate design proposals.
2. Write tests for the user story and negative/erasure/replay paths before adding state; keep feature off by default.
3. Introduce the smallest typed contract in existing modules; wire CoS Objective transitions and proof receipts.
4. Run `cd cli && npm run lint && npm run build`, relevant Vitest and CoS integration tests, and all broader affected suites after integration.
5. Demonstrate real source/permission behaviour, a true positive, a failure, and a rollback on installed Mac and relevant mobile host where available; record exact SHA, spend and evidence.

## Dependencies
Entourage R5 leadership-first, durable completion and Pele read-only trace.

## Rejection criteria
Excess model spend, coordination latency, superficial verifier consensus. If existing modules can deliver the same result with a narrower change, do that instead. Do not introduce a second runtime, agent organization, schedule, owner, memory model or user-facing dashboard.

## Non-goals
No permanent fake staff, user-visible agent chat threads, second roster, or recursive unconstrained swarm.

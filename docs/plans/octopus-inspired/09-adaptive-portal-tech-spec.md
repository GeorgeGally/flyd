# Technical specification 9: Adaptive portal and composable workspace

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Architecture decision
Extend the existing TypeScript Core and source-scoped canonical events. CoS Objectives remain the **only** durable work authority; Librarian governs memory; FirstMate governs tools; Flyd talks only through chat. Reuse the existing tick, queues, receipts and visual projections rather than introducing new authority. Work in a gated feature slice, not a rewrite.

## Relevant modules (reconfirm current main and overlapping PRs)
- `cli/src/conversation-view/flyd-desk.ts`
- `cli/src/conversation-view/page/script-composer.ts`
- `cli/src/command/design-mate.ts`
- `cli/src/conversation-view/firstmate-inbox.ts`
- `docs/plans/2026-12-08-flyd-user-invoked-creative-workspace.md`

## Proposed contract (logical sketch, not permission to persist second source of truth)
```text
PortalIntent {conversationId, objectiveId?, surface:'chat'|'graph'|'workspace'|'widget', userInvoked, artifactRefs, selectionIds, version, consentEpoch}; source is existing chat/artifact stores; portal is a nonauthoritative view.
```
Keep stable deterministic IDs, revision and source consent epoch; store evidence references, fingerprints and compact receipts rather than private raw payloads. Every external effect independently requires current scope-bound permission and latest-target check. Derived state must be reconstructable from its authorized source.

## Execution flow
User requests visual task → match safe built-in surface → resolve actual attachment bytes and selected objects → authorize render/hand-off → display without focus theft → preserve draft state → return results to Flyd chat.

## Failure handling and trust boundaries
- Authenticate and classify input before event admission; model/provider output is untrusted data and cannot create authority or execute client code.
- Recheck source epoch and effective grant before any asynchronous write, invocation, publication or effect. A revoked-and-regranted epoch invalidates old attempts.
- Use existing Objective idempotency, reconciliation and verifiers; recover crash windows around reservation, dispatch, report and chat projection.
- Separate attempted, blocked, partial, verified, client-rendered and read states; no invented delivery acknowledgments.
- Honor cost ceilings, unknown-price fail-closed, purpose-specific network egress, and human approval for send/spend/publish/delete/sensitive changes.

## Adversarial test plan
1. Real Desk image saves and reaches Design Mate as bytes across first and follow-up dispatch.
2. Selected board items are not silently replaced by other images; 4-image sending limit is honestly handled.
3. Untrusted artifact cannot execute arbitrary client code or exfiltrate data.
4. Closing/restarting view retains state without spawning a second canonical owner.

## Implementation stages
1. Read latest main / open PRs, map existing authority and exact current behaviour; remove duplicate design proposals.
2. Write tests for the user story and negative/erasure/replay paths before adding state; keep feature off by default.
3. Introduce the smallest typed contract in existing modules; wire CoS Objective transitions and proof receipts.
4. Run `cd cli && npm run lint && npm run build`, relevant Vitest and CoS integration tests, and all broader affected suites after integration.
5. Demonstrate real source/permission behaviour, a true positive, a failure, and a rollback on installed Mac and relevant mobile host where available; record exact SHA, spend and evidence.

## Dependencies
Dec 8 creative Workspace R6 and bare chat-first plan; address reference transport bugs first.

## Rejection criteria
Source context loss, malicious widgets, unbounded UI scope. If existing modules can deliver the same result with a narrower change, do that instead. Do not introduce a second runtime, agent organization, schedule, owner, memory model or user-facing dashboard.

## Non-goals
No general plugin marketplace, arbitrary untrusted runtime JS, forced 'everything is canvas' UI, or animated dashboard.

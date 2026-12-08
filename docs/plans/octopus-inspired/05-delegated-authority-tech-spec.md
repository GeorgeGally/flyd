# Technical specification 5 — Delegated authority without privilege escalation

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Chosen implementation shape
Extend the existing TypeScript Flyd Core; retain CoS Objectives as the only work authority, Librarian as memory owner, FirstMate as capability gateway, and chat as Flyd's speaking surface. New projections are read-only. Do not introduce a new orchestrator, scheduler, inbox, model, database of truth, or permanent agent roster.

## Current integration targets (reverify before coding)
- `cli/src/intelligence/capabilities/authority-ledger.ts`
- `cli/src/intelligence/capabilities/execute.ts`
- `cli/src/intelligence/egress-policy-gateway.ts`
- `cli/src/intelligence/context-envelope.ts`
- `cli/src/command/cos/dispatch.ts`

## Minimal state and contract
```text
DelegatedGrant {grantId, parentGrantId, objectiveId, actor, sourceEpochs, purpose, destinationAllowlist, effectAllowlist, targetFingerprint, expiry, nonce, remainingUse}; computed EffectiveGrant is never model-supplied.
```
Use deterministic IDs derived from stable origin + source revision + objective/intent. Persist only necessary source-scoped receipts in existing event/objective mechanisms, never raw personal data in logs. Do not treat schema sketch as authorization to add a parallel authoritative ledger. All consumed events must be replayable/idempotent; optimistic revisions and locks protect race windows.

## Main execution path
User scope → durable grant → CoS derives narrower child scope → adapter rechecks latest source and grant at effect boundary → verifier records exact receipt → once-consumed grant invalidates.

## Failure and security rules
- Fail closed on unknown scope, source revocation, stale epoch, unexpected destination, invalid target or unknown provider spend; do not silently fall back to a less-governed provider.
- Distinguish observed, inferred, proposed, attempted, verified, blocked, failed and client-rendered in existing reporting. Only verified results may be called successful.
- Any asynchronous result revalidates source consent and the exact attempt generation before persistent write or effect.
- Recover halfway commits by reconciling the canonical Objective and idempotent receipts on the existing tick; delivery is not inferred from storage alone.
- Preserve user-authored corrections and erasure lineage, and prevent prompt-injected data from creating grants.

## Test matrix — implement before enabling
1. Property tests: child scope can never exceed ancestor scope in any dimension.
2. Revoked/regranted source epoch invalidates stale outstanding work.
3. Target mutation, nonce replay, actor substitution and model prompt injection fail closed.
4. Provider egress and data erasure remain independent of action authorization.

## Rollout and acceptance
1. Re-read current `main` and open PRs before editing any named module; reconcile ownership with overlapping work rather than duplicating it.
2. Add a gated implementation path with deterministic fixtures, failure injection and privacy/permission tests; ship disabled initially.
3. Run `cd cli && npm run lint && npm run build`, focused Vitest suites, applicable CoS integration tests, then broader impacted tests on the integrated tree.
4. With authorized data, confirm the actual Mac Core and mobile surfaces, real connector/provider behaviour, one verified outcome and one failed outcome in the same chat projection. Do not upload private payloads.
5. Record SHA, tests, device validation, spend, source consent, evidence, rollback rehearsal and remaining blockers. Promote only after review of these receipts.

## Order of work / dependencies
Existing grants, consent contracts, Objective ticket idempotency.

## Adversarial review before merge
Strongest counterargument: Overblocking legitimate actions, permission UX friction, complex distributed races. Prove the same user outcome cannot be achieved by a narrower patch to existing Objectives, FirstMate, Librarian, or the runtime initiative loop. Stop if it can.

## Explicit exclusions
No blanket autonomy toggle, opaque permission inheritance or runtime policy modifications by agent.

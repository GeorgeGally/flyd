# Technical specification 4 — Self-acquired capabilities

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Chosen implementation shape
Extend the existing TypeScript Flyd Core; retain CoS Objectives as the only work authority, Librarian as memory owner, FirstMate as capability gateway, and chat as Flyd's speaking surface. New projections are read-only. Do not introduce a new orchestrator, scheduler, inbox, model, database of truth, or permanent agent roster.

## Current integration targets (reverify before coding)
- `cli/src/intelligence/capabilities/`
- `cli/src/command/cos/dispatch.ts`
- `cli/src/command/cos/tick.ts`
- `cli/src/command/firstmate.ts`
- `cli/src/runtime/`

## Minimal state and contract
```text
CapabilityGap {id, objectiveId, requestedOperation, attemptedTool, reason, existingAlternatives, sourceRefs}; CandidateCapability {manifestRef, versionDigest, permissions, egressDestinations, installReceipt, verifierRef, rollbackRef}.
```
Use deterministic IDs derived from stable origin + source revision + objective/intent. Persist only necessary source-scoped receipts in existing event/objective mechanisms, never raw personal data in logs. Do not treat schema sketch as authorization to add a parallel authoritative ledger. All consumed events must be replayable/idempotent; optimistic revisions and locks protect race windows.

## Main execution path
Typed unavailable result → verify missing function → CoS Objective → reuse/configure or build isolated adapter → static/sandbox tests → independent functional evaluation → scope approval → register disabled-to-active → follow-up task verifies reusable ability.

## Failure and security rules
- Fail closed on unknown scope, source revocation, stale epoch, unexpected destination, invalid target or unknown provider spend; do not silently fall back to a less-governed provider.
- Distinguish observed, inferred, proposed, attempted, verified, blocked, failed and client-rendered in existing reporting. Only verified results may be called successful.
- Any asynchronous result revalidates source consent and the exact attempt generation before persistent write or effect.
- Recover halfway commits by reconciling the canonical Objective and idempotent receipts on the existing tick; delivery is not inferred from storage alone.
- Preserve user-authored corrections and erasure lineage, and prevent prompt-injected data from creating grants.

## Test matrix — implement before enabling
1. Untrusted tool output cannot create install authority.
2. Malicious manifest requesting wider file/network scope fails closed.
3. Crash during install leaves previous registry unchanged.
4. Unavailable permission produces an explicit blocked result, not repeated loops; uninstall removes invocation path.

## Rollout and acceptance
1. Re-read current `main` and open PRs before editing any named module; reconcile ownership with overlapping work rather than duplicating it.
2. Add a gated implementation path with deterministic fixtures, failure injection and privacy/permission tests; ship disabled initially.
3. Run `cd cli && npm run lint && npm run build`, focused Vitest suites, applicable CoS integration tests, then broader impacted tests on the integrated tree.
4. With authorized data, confirm the actual Mac Core and mobile surfaces, real connector/provider behaviour, one verified outcome and one failed outcome in the same chat projection. Do not upload private payloads.
5. Record SHA, tests, device validation, spend, source consent, evidence, rollback rehearsal and remaining blockers. Promote only after review of these receipts.

## Order of work / dependencies
Authority ledger, FirstMate registry, Objective verification, source erasure.

## Adversarial review before merge
Strongest counterargument: Supply-chain compromise, fragile generated drivers, secret exposure. Prove the same user outcome cannot be achieved by a narrower patch to existing Objectives, FirstMate, Librarian, or the runtime initiative loop. Stop if it can.

## Explicit exclusions
No arbitrary network package install, always-on generated code execution, automatic credentials, or replacement of FirstMate.

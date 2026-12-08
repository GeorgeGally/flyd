# Technical specification 1 — Governed self-evolution

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Chosen implementation shape
Extend the existing TypeScript Flyd Core; retain CoS Objectives as the only work authority, Librarian as memory owner, FirstMate as capability gateway, and chat as Flyd's speaking surface. New projections are read-only. Do not introduce a new orchestrator, scheduler, inbox, model, database of truth, or permanent agent roster.

## Current integration targets (reverify before coding)
- `cli/src/runtime/initiative/cycle.ts`
- `cli/src/command/cos/project-attempts.ts`
- `cli/src/command/cos/tick.ts`
- `cli/src/intelligence/evaluation/`
- `cli/src/intelligence/capabilities/`

## Minimal state and contract
```text
ImprovementProposal {id, objectiveId, sourceEventRefs, failureSignature, hypothesis, counterHypothesis, baselineFingerprint, candidatePatchRef, verifierContract, rollbackRef, consentEpoch, status}; outcome is derived from Objective and evaluator, not independent authority.
```
Use deterministic IDs derived from stable origin + source revision + objective/intent. Persist only necessary source-scoped receipts in existing event/objective mechanisms, never raw personal data in logs. Do not treat schema sketch as authorization to add a parallel authoritative ledger. All consumed events must be replayable/idempotent; optimistic revisions and locks protect race windows.

## Main execution path
Source-backed issue → independent dedupe/severity gate → idempotent Objective → CoS bounded patch or skill revision → freeze baseline and counterfactual → independent verification → human gate for sensitive changes → promote or revert → longitudinal outcome check.

## Failure and security rules
- Fail closed on unknown scope, source revocation, stale epoch, unexpected destination, invalid target or unknown provider spend; do not silently fall back to a less-governed provider.
- Distinguish observed, inferred, proposed, attempted, verified, blocked, failed and client-rendered in existing reporting. Only verified results may be called successful.
- Any asynchronous result revalidates source consent and the exact attempt generation before persistent write or effect.
- Recover halfway commits by reconciling the canonical Objective and idempotent receipts on the existing tick; delivery is not inferred from storage alone.
- Preserve user-authored corrections and erasure lineage, and prevent prompt-injected data from creating grants.

## Test matrix — implement before enabling
1. Three separate corrections trigger at most one Objective; same incident repeated three times does not.
2. Revocation or erasure removes derived proposal content and blocks pending change.
3. Concurrent proposal/restart does not duplicate dispatch; rollback restores exact baseline.
4. Checker disagreement or unmeasured success remains unverified, not learned.

## Rollout and acceptance
1. Re-read current `main` and open PRs before editing any named module; reconcile ownership with overlapping work rather than duplicating it.
2. Add a gated implementation path with deterministic fixtures, failure injection and privacy/permission tests; ship disabled initially.
3. Run `cd cli && npm run lint && npm run build`, focused Vitest suites, applicable CoS integration tests, then broader impacted tests on the integrated tree.
4. With authorized data, confirm the actual Mac Core and mobile surfaces, real connector/provider behaviour, one verified outcome and one failed outcome in the same chat projection. Do not upload private payloads.
5. Record SHA, tests, device validation, spend, source consent, evidence, rollback rehearsal and remaining blockers. Promote only after review of these receipts.

## Order of work / dependencies
Operational-learning loop and durable Objective completion; establish measured baseline first.

## Adversarial review before merge
Strongest counterargument: Reward hacking, overfitting to small sample, accidental privacy egress. Prove the same user outcome cannot be achieved by a narrower patch to existing Objectives, FirstMate, Librarian, or the runtime initiative loop. Stop if it can.

## Explicit exclusions
No recursive prompt rewriting without review, autonomous policy editing, new scheduler, or self-awarded credentials.

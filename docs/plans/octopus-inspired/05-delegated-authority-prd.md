# PRD 5 — Delegated authority without privilege escalation

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Product thesis
Flyd can independently do useful authorized work while retaining strong boundaries on high-impact actions.

## Problem / stake
Multi-step delegation and resumed runs risk losing the exact user consent and effect scopes that allowed work.

## Desired user outcome
Delegation scales safely with provable permissions at each boundary. The user's interface remains Flyd chat; CoS and specialists operate behind it. No unsolicited operational chatter. All source and spend authority must already exist or be explicitly granted.

## User journeys
1. CoS may research and prepare a proposal but may not send the prepared email without a valid effect grant.
2. A child team denied private Drive access cannot regain it by asking a parent to delegate again.
3. A once-approved draft edit cannot be replayed after the target changes.

## Requirements
- **R1:** Centralize action boundary enforcement for source, purpose, destination, effect, subject and exact target fingerprint.
- **R2:** Effective child authority = intersection of parent grant, worker role, execution context and live source consent; no model output may mint or widen it.
- **R3:** Persist grant lineage and expiry with effect receipts; enforce at execution time, after any async wait, and during result publication.
- **R4:** Distinct egress allowlist and effect-grant checks remain mandatory; explicit user gate for sending, spending, publishing, deleting and sensitive relationship changes.

## Non-goals
No blanket autonomy toggle, opaque permission inheritance or runtime policy modifications by agent.

## Success / measurement
Unauthorized effect count (zero), blocked correct actions, authorization latency, replay failures. Capture comparable before/after metrics, including negative cases and notification burden. Never claim improved autonomy merely because a background job ran.

## Release definition of done
- E2E test demonstrates the first real user journey, with evidence linked to the canonical Objective.
- Independent negative-path and crash-replay tests pass; source revocation and private-data erasure remain valid.
- One installed Mac flow and authenticated mobile projection are examined when applicable; failed or blocked outcomes surface truthfully in chat.
- Rollback flag and migration/restore procedure are verified; no duplicated state authority is introduced.
- Consent and provider-spend gates remain off by default for new external sources or paid operations.

## Dependencies
Existing grants, consent contracts, Objective ticket idempotency.

## Decision risks
Overblocking legitimate actions, permission UX friction, complex distributed races.

# PRD 8: Proof-carrying execution

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Job to be done
Flyd reports outcomes only when there is independently verifiable evidence and the result was actually delivered.

## Problem
A successful tool call or green PR status can be incorrectly treated as an end-user solution.

## User value
Reliable claims about what changed, why it counts, and whether the user saw it.

## End-to-end stories
1. A coding Objective only ends as verified after appropriate tests, actual integration and relevant behaviour checks.
2. A Google meeting-prep failure produces a visible failed or partial chat card instead of silent disappearance.
3. An agent cannot mark its own report as independently checked by simply asserting success.

## Product requirements
- **R1:** Extend existing Objective/report receipt semantics with proof references, not a separate marks database.
- **R2:** Define verifier contracts by effect type (code, document, calendar, connector, design) and require a distinct checking principal for material claims.
- **R3:** Record attempted, verified, unverified, failed, projected, client rendered and read as independent evidence states.
- **R4:** On missing evidence, keep a recoverable Objective/report and use quiet surfaced uncertainty rather than a false success.

## Measurement
False completion rate, unverifiable claims, report-to-render reliability, time to recover stalled Objective.. Pre-register baselines, negative cases and meaningful user value. A run or click alone is not proof of benefit.

## Out of scope
No new task ledger or dashboard; no fabricated client-render/read acknowledgment; no universal 'green' status.

## Product acceptance
- The initial end-to-end story works in actual Flyd, not merely synthetic mocks; show an independent verified receipt.
- The user sees only meaningful outcome or necessary decision in chat; backstage agent activity does not interrupt.
- Revocation, retention and erasure gates work across derived data; permissions cannot grow through delegation.
- Exact failed/partial outcome is preserved and projected; do not call storage a client render.
- The change is reversible without losing user-authored state; actual running Core and relevant client surfaces are validated.

## Dependencies and sequencing
Dec 6 durable completion and Dec 7 objective ticket reliability plans.

## Main risks
Verifier circularity, false confidence from synthetic CI, acceptance latency.

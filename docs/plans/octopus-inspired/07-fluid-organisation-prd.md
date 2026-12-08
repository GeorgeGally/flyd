# PRD 7: Fluid specialist organisation

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Job to be done
CoS creates the smallest effective temporary team and makes their evidence usable without exposing staffing noise.

## Problem
A fixed entourage roster can generate busywork and duplicate delegation for changing problems.

## User value
More effective work on complex goals with fewer active agents and no additional management burden.

## End-to-end stories
1. A product concept receives design, technical, commercial and independent critique only when those skills are necessary.
2. CoS reuses an existing team lead rather than instantiating duplicate workers for the same responsibility.
3. When the Objective ends, temporary roles release resources, but their verified artifacts remain traceable.

## Product requirements
- **R1:** Use existing CoS dispatch and team/domain definitions; ephemeral team compositions are Objective-scoped descriptors, not new permanent agents.
- **R2:** CoS evaluates expected incremental value before fan-out; default to one capable worker for simple tasks.
- **R3:** Team handoffs use typed, source-fenced artifact references, explicit acceptance criteria and bounded spend/time.
- **R4:** Pele graph reflects actual runs; UI never renders invented agents or falsely reports completed steps.

## Measurement
Verified outcome per run, fan-out rate, cost per successful Objective, graph truthfulness.. Pre-register baselines, negative cases and meaningful user value. A run or click alone is not proof of benefit.

## Out of scope
No permanent fake staff, user-visible agent chat threads, second roster, or recursive unconstrained swarm.

## Product acceptance
- The initial end-to-end story works in actual Flyd, not merely synthetic mocks; show an independent verified receipt.
- The user sees only meaningful outcome or necessary decision in chat; backstage agent activity does not interrupt.
- Revocation, retention and erasure gates work across derived data; permissions cannot grow through delegation.
- Exact failed/partial outcome is preserved and projected; do not call storage a client render.
- The change is reversible without losing user-authored state; actual running Core and relevant client surfaces are validated.

## Dependencies and sequencing
Entourage R5 leadership-first, durable completion and Pele read-only trace.

## Main risks
Excess model spend, coordination latency, superficial verifier consensus.

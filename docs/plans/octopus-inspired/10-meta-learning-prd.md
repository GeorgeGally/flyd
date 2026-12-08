# PRD 10: Outcome-based operational meta-learning

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Job to be done
Flyd improves when to act, how much to delegate, how to evaluate and when to remain silent.

## Problem
A growing number of proactive loops can optimize activity counts instead of genuine user value.

## User value
Flyd becomes a better personal agent over time rather than merely running more tasks.

## End-to-end stories
1. Flyd notices that one class of proactive research rarely affects decisions and reduces it automatically within a permitted threshold.
2. An intervention style is evaluated on comparable outcomes, not simply user clicks or model preference.
3. A newly promoted policy causing more interruptions is rolled back with explicit evidence.

## Product requirements
- **R1:** Capture opt-in outcome feedback tied to existing interventions, Objectives and cost receipts with relevant counterfactual opportunity class.
- **R2:** Start from frozen observational baselines and preregistered paired evaluations; do not use self-reported usefulness as ground truth.
- **R3:** Define constrained candidate policy adjustments for attention thresholds, model routing and worker selection; respect immutable consent and authorization boundaries.
- **R4:** Enable gradual reversible promotion only after independent improvement; log discarded opportunities as samples without creating persistent work noise.

## Measurement
Verified valuable outcomes per interruption and per dollar, false-positive initiative, missed-opportunity rate, behavioural regression and rollbacks.. Pre-register baselines, negative cases and meaningful user value. A run or click alone is not proof of benefit.

## Out of scope
No online RL over uncontrolled private life data, autonomous policy widening, self-scored benchmark gaming, or permanent experimentation on sensitive relationships.

## Product acceptance
- The initial end-to-end story works in actual Flyd, not merely synthetic mocks; show an independent verified receipt.
- The user sees only meaningful outcome or necessary decision in chat; backstage agent activity does not interrupt.
- Revocation, retention and erasure gates work across derived data; permissions cannot grow through delegation.
- Exact failed/partial outcome is preserved and projected; do not call storage a client render.
- The change is reversible without losing user-authored state; actual running Core and relevant client surfaces are validated.

## Dependencies and sequencing
v10 R2–R6 independent investigation, operational-learning gate, memory ablations and verification receipts.

## Main risks
Reward hacking, biased sample selection, intrusive experiments and shifting user priorities.

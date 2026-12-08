# PRD 1 — Governed self-evolution

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Product thesis
Flyd notices repeated shortcomings and repairs its own operating practices without creating work for George.

## Problem / stake
Recurring user corrections, repeated run failures and unused skills do not automatically become verified operational improvements.

## Desired user outcome
Fewer repeated mistakes and less user supervision. The user's interface remains Flyd chat; CoS and specialists operate behind it. No unsolicited operational chatter. All source and spend authority must already exist or be explicitly granted.

## User journeys
1. After a third grounded correction to the same design rule, Flyd discovers the recurring failure and opens a scoped CoS Objective.
2. CoS proposes a reversible change; a different verifier compares frozen real-task examples before promotion.
3. Flyd records whether the promoted behaviour helped and can undo it after regression.

## Requirements
- **R1:** Mine only consented, provenance-bearing correction and run-result signals; deduplicate correlated failures rather than counting repeats from one incident.
- **R2:** Record an improvement hypothesis with before-state fingerprint, counterexample, effect scope, estimate, measurable test and rollback before dispatch.
- **R3:** Reuse Objective intake, CoS dispatch, existing operational-learning evaluator and governed skill promotion; Flyd communicates only proven meaningful outcomes.
- **R4:** Do not silently edit USER.md, TASTE.md, policy, tools, people, prompts with authority implications, or grant new permissions.

## Non-goals
No recursive prompt rewriting without review, autonomous policy editing, new scheduler, or self-awarded credentials.

## Success / measurement
Rate of repeated verified failure signatures per comparable task; correction burden; false promotions; undo success. Capture comparable before/after metrics, including negative cases and notification burden. Never claim improved autonomy merely because a background job ran.

## Release definition of done
- E2E test demonstrates the first real user journey, with evidence linked to the canonical Objective.
- Independent negative-path and crash-replay tests pass; source revocation and private-data erasure remain valid.
- One installed Mac flow and authenticated mobile projection are examined when applicable; failed or blocked outcomes surface truthfully in chat.
- Rollback flag and migration/restore procedure are verified; no duplicated state authority is introduced.
- Consent and provider-spend gates remain off by default for new external sources or paid operations.

## Dependencies
Operational-learning loop and durable Objective completion; establish measured baseline first.

## Decision risks
Reward hacking, overfitting to small sample, accidental privacy egress.

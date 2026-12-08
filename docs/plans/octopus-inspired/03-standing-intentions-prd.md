# PRD 3 — Standing intentions and responsibilities

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Product thesis
Flyd keeps long-term commitments alive while letting CoS autonomously advance authorized reversible work.

## Problem / stake
Objectives typically describe bounded work, while real responsibilities such as business growth persist over weeks.

## Desired user outcome
Sustained initiative without generating an endless list of tasks for the user. The user's interface remains Flyd chat; CoS and specialists operate behind it. No unsolicited operational chatter. All source and spend authority must already exist or be explicitly granted.

## User journeys
1. A standing studio-growth responsibility leads Flyd to research a genuinely new lead only when evidence suggests relevance.
2. A child Objective completes but the responsibility remains, with no automatic user notification.
3. Flyd pauses the responsibility after user says stop and no work resumes from stale schedules.

## Requirements
- **R1:** Extend the existing Objective parent/plan design with a standing intention policy, not a competing goal registry.
- **R2:** Store purpose, boundary, horizon, allowed action classes, resources, review cadence and stop conditions; defaults are read-only investigation.
- **R3:** Require evidence of value and an explicit no-action choice on each reevaluation.
- **R4:** Surface at most one concise outcome or necessary decision in Flyd chat; CoS must remain backstage.

## Non-goals
No free-form self-appointed lifelong goals or implicit permission to send emails, purchase or make commitments.

## Success / measurement
Verified value delivered per active responsibility, interruption count, unnecessary child-Objective rate. Capture comparable before/after metrics, including negative cases and notification burden. Never claim improved autonomy merely because a background job ran.

## Release definition of done
- E2E test demonstrates the first real user journey, with evidence linked to the canonical Objective.
- Independent negative-path and crash-replay tests pass; source revocation and private-data erasure remain valid.
- One installed Mac flow and authenticated mobile projection are examined when applicable; failed or blocked outcomes surface truthfully in chat.
- Rollback flag and migration/restore procedure are verified; no duplicated state authority is introduced.
- Consent and provider-spend gates remain off by default for new external sources or paid operations.

## Dependencies
Objective hierarchy, v10 initiative gates, grants and durable outcomes.

## Decision risks
Goal drift, unattended spend, accidental standing authority.

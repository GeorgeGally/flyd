# PRD 2 — Event-driven nervous system

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Product thesis
Flyd reacts promptly to important changes across already consented sources without continuously nagging.

## Problem / stake
Polling alone delays response and trigger sources can produce duplicate or stale events.

## Desired user outcome
Important changes are handled promptly, once, with a truthful result in chat. The user's interface remains Flyd chat; CoS and specialists operate behind it. No unsolicited operational chatter. All source and spend authority must already exist or be explicitly granted.

## User journeys
1. A rescheduled Google meeting updates the same preparation Objective and does not spawn multiple cards.
2. A GitHub run completes and wakes CoS promptly to verify work, without waiting for a periodic sweep.
3. After the source is revoked, no in-flight event can cause new personal work.

## Requirements
- **R1:** Implement a narrow event-admission adapter per authorized source, preserving source ID, revision, occurred/observed times and grant epoch.
- **R2:** Persist deduplication/causation receipt before wake; wake is a hint to existing CoS reconciler, not a second queue.
- **R3:** On missed events, use bounded reconciliation of source change tokens and existing Objective receipts.
- **R4:** Leave low-value events silent; threshold must be based on actual Objective impact and current user attention policy.

## Non-goals
No always-on private microphone or ambient sensor by default; no separate scheduler, notification queue, or automation roster.

## Success / measurement
Measured p50/p95 change-to-eligible-wake latency, duplicate Objectives, missed eligible events, unnecessary interruptions. Capture comparable before/after metrics, including negative cases and notification burden. Never claim improved autonomy merely because a background job ran.

## Release definition of done
- E2E test demonstrates the first real user journey, with evidence linked to the canonical Objective.
- Independent negative-path and crash-replay tests pass; source revocation and private-data erasure remain valid.
- One installed Mac flow and authenticated mobile projection are examined when applicable; failed or blocked outcomes surface truthfully in chat.
- Rollback flag and migration/restore procedure are verified; no duplicated state authority is introduced.
- Consent and provider-spend gates remain off by default for new external sources or paid operations.

## Dependencies
Objective-ticket reliability, source contracts and delivery receipts.

## Decision risks
External event storms, stale OAuth, missing mobile owner, privacy leakage through payloads.

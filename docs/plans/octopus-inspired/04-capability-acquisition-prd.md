# PRD 4 — Self-acquired capabilities

**Status:** Proposal only — documentation PR, not implemented or tested
**Date:** 2026-12-08
**Baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; `AGENTS.md` takes precedence.
**Inspiration:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; not evidence of production correctness).

## Product thesis
Flyd can identify a tool it is missing, ask CoS to get it built safely, and then reuse it.

## Problem / stake
An integration gap repeatedly produces apologies instead of an owned, verified remediation.

## Desired user outcome
Flyd expands what it can genuinely do, without changing its core runtime or inventing a parallel plug-in manager. The user's interface remains Flyd chat; CoS and specialists operate behind it. No unsolicited operational chatter. All source and spend authority must already exist or be explicitly granted.

## User journeys
1. A missing service read connector becomes one scoped capability acquisition Objective rather than repeated failed attempts.
2. Coding Mate implements an adapter in an isolated worktree; FirstMate receives it only after declared tests pass.
3. On next run, the same task uses the installed capability; uninstall cleanly disables it.

## Requirements
- **R1:** Define a capability gap receipt with attempted action, blocked interface, evidence, minimum permission and no existing viable route.
- **R2:** Use existing FirstMate tools/capability manifests and CoS coding delegation; prefer configuration of existing adapters before new code.
- **R3:** Require sandboxing, supply-chain scrutiny, pinned versions, grants, negative tests, auditability and human approval for new external scope.
- **R4:** Installation must be atomic and disabled by default until post-install verification succeeds.

## Non-goals
No arbitrary network package install, always-on generated code execution, automatic credentials, or replacement of FirstMate.

## Success / measurement
Repeated blocked tasks resolved, capability reuse verified, privilege expansion incidents (target zero). Capture comparable before/after metrics, including negative cases and notification burden. Never claim improved autonomy merely because a background job ran.

## Release definition of done
- E2E test demonstrates the first real user journey, with evidence linked to the canonical Objective.
- Independent negative-path and crash-replay tests pass; source revocation and private-data erasure remain valid.
- One installed Mac flow and authenticated mobile projection are examined when applicable; failed or blocked outcomes surface truthfully in chat.
- Rollback flag and migration/restore procedure are verified; no duplicated state authority is introduced.
- Consent and provider-spend gates remain off by default for new external sources or paid operations.

## Dependencies
Authority ledger, FirstMate registry, Objective verification, source erasure.

## Decision risks
Supply-chain compromise, fragile generated drivers, secret exposure.

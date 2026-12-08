# PRD 6: Model-independent persistent identity

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Job to be done
Flyd maintains a consistent, revisable understanding of its role, the user's instructions, and past evidence across model changes.

## Problem
A different provider or session may receive inconsistent context; conversely, merging unsupported inference into durable identity creates false certainty.

## User value
Continuity in decisions and personality without inventing a personality-ontology or second memory.

## End-to-end stories
1. Switching model providers preserves explicit design preferences and active project constraints without leaking unrelated personal sources.
2. A user correction changes behaviour on the next turn and older superseded claims no longer override it.
3. An erased source cannot survive in retrieval packs, generated summaries or provider caches controlled by Flyd.

## Product requirements
- **R1:** Treat user-authored USER.md/TASTE.md and source-backed memory as distinct evidence tiers; keep confidence, timestamps and original evidence references.
- **R2:** Rebuild an L0 context pack under explicit token/purpose budget for each model invocation instead of sharing unbounded context history.
- **R3:** Use Librarian Memory 2.0 search/ablation and promotion gates; require held review for contradictory, person-affecting or sensitive inference.
- **R4:** Maintain provider-independent capability and authority policies in Core, never in model-specific prompts.

## Measurement
Blind behavioural consistency across model switches, incorrect personal claims, context token cost, successful erasure.. Pre-register baselines, negative cases and meaningful user value. A run or click alone is not proof of benefit.

## Out of scope
No inferred immutable persona, duplicate user profile, global transcript stuffing or identity claims unsupported by source evidence.

## Product acceptance
- The initial end-to-end story works in actual Flyd, not merely synthetic mocks; show an independent verified receipt.
- The user sees only meaningful outcome or necessary decision in chat; backstage agent activity does not interrupt.
- Revocation, retention and erasure gates work across derived data; permissions cannot grow through delegation.
- Exact failed/partial outcome is preserved and projected; do not call storage a client render.
- The change is reversible without losing user-authored state; actual running Core and relevant client surfaces are validated.

## Dependencies and sequencing
Memory 2.0 C-vs-B gate and egress contracts.

## Main risks
Personality overfitting, stale evidence and cross-purpose information leaks.

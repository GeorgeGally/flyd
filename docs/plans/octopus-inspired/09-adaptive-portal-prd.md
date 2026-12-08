# PRD 9: Adaptive portal and composable workspace

**Status:** Proposal — documentation only, not implemented or tested
**Date:** 2026-12-08
**Reviewed baseline:** `4baa0cd29bc067a6f1b5d39a4dea8601ed2bd7c2`
**Authority:** `docs/product/flyd-personal-intelligence-prd.md` and `AGENTS.md`
**Reference:** https://github.com/miuuyy/Octopus-SI-OS (experimental research preview; no production claims)

## Job to be done
The Flyd conversation opens the right visual tool for the current work, without making the user administer an app UI.

## Problem
A permanent multi-panel interface creates overhead for everyday chat and does not adapt well to creative and analytical work.

## User value
A calm chat-first product that can temporarily become an effective studio, graph or model when explicitly needed.

## End-to-end stories
1. A design request opens an explicitly requested board with selected references faithfully delivered as pixels to Design Mate.
2. A budget discussion offers a local interactive model without auto-switching the user's screen.
3. On return to chat, prior workspace state survives; background completions never steal focus or rearrange the board.

## Product requirements
- **R1:** Keep chat as Flyd's only speaking surface, Pele as read-only run visualization and Workspace as manually user-invoked.
- **R2:** Route artifacts through existing Flyd Desk/creative-workspace transport; preserve image bytes, reference roles, content hashes, owner, and consent epoch.
- **R3:** Use a small approved capability registry for widgets; version pinned, sandboxed, offline/self-hostable, no arbitrary model-supplied HTML or JavaScript.
- **R4:** Rendering is local-only unless explicit authorized export; no background camera, selection or focus changes.

## Measurement
Task completion without interface switching, selection fidelity, focus-theft incidents (zero), verified creative handoff success.. Pre-register baselines, negative cases and meaningful user value. A run or click alone is not proof of benefit.

## Out of scope
No general plugin marketplace, arbitrary untrusted runtime JS, forced 'everything is canvas' UI, or animated dashboard.

## Product acceptance
- The initial end-to-end story works in actual Flyd, not merely synthetic mocks; show an independent verified receipt.
- The user sees only meaningful outcome or necessary decision in chat; backstage agent activity does not interrupt.
- Revocation, retention and erasure gates work across derived data; permissions cannot grow through delegation.
- Exact failed/partial outcome is preserved and projected; do not call storage a client render.
- The change is reversible without losing user-authored state; actual running Core and relevant client surfaces are validated.

## Dependencies and sequencing
Dec 8 creative Workspace R6 and bare chat-first plan; address reference transport bugs first.

## Main risks
Source context loss, malicious widgets, unbounded UI scope.

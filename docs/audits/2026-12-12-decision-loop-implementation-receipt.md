# Decision & Quality Loop — source implementation receipt

**Date:** 12 December 2026  
**Plan:** PR #488 (planning-only)  
**Implementing actor:** assistant through connected GitHub API  
**Merge/install state:** **not merged; not deployed; no installed Mac/iPhone execution.**

## Committed work

| Source PR | Shipped into branch | What is explicitly not proven |
|---|---|---|
| [#489](https://github.com/GeorgeGally/flyd/pull/489) | source-owned typed CoS offer projection; bounded non-effectful chat options; authenticated server replay through existing steering receipts; exact action fingerprint; disabled-by-default flag; local content-free operational counters; fault tests | real current Mac choice/render/wake; cross-host iPhone; concurrent erasure; 64-process-kill matrix; source PR #478 integration |
| [#490](https://github.com/GeorgeGally/flyd/pull/490) | check evidence no longer treats neutral/skipped CI runs as green; CoS acceptance prompt requires direct installed/effect proof rather than interpreting merge as product outcome; regression tests | installed Mac/prod effects, independently verified user experience |
| [#491](https://github.com/GeorgeGally/flyd/pull/491) | opt-in local Playwright browser-persona/structured-journey test harness; explicit local Impeccable Detector wrapper; source/manifest evidence hashes, exit codes, environment key-stripping, safe failure cases, tests | actual Playwright/Chrome on the Mac, OS sandbox, automated Design Mate integration, genuine user tests |

## Verification ledger — do not overclaim

- PR #489 older SHA `23bf6bee` CI: **all eight GitHub jobs succeeded**. Later commits tightened action effect classes (only `accept`/`stuck` one-tap; `retry`/`unconfirmed` remains text). Early CI runs before accompanying test corrections failed on **expected test assertions**; current branch/head CI must pass before merge.
- PR #490 HEAD `246e973785db30513886017221382c0e9d12de07`: two CI runs reported **success**; native installed acceptance is unavailable in this connected environment.
- PR #491 earlier HEAD `18bec2bd` CI initially passed; later commits added active browser journeys and Detector adapter. Current head CI must pass. The full actual browser suite cannot run in GitHub CI without an explicitly provided Chrome/Playwright installation and appropriate isolation.
- No actual personal Google Calendar, Gmail, Liesel board, Flyd Mac/Core install, `flyd council memory-audit`, `flyd council status`, remote mobile canonical owner, or real effects were exercised.
- No external independent reviewer has approved these branches. An adversarial author review caught/repaired undefined receipt identity, async source re-read race, false superseded ACK, ambiguous effect retries and untrusted subprocess environment. That is **not independent review**.

## Remaining contract ownership

1. **P0** Reconcile PR #478 chat-erasure sweep (currently open) and prove current source/permission generation cannot be replayed through previous windows, receipts or secondary stores.
2. **P0** Run actual source→user ask→exact action→CoS continuation→verified/short/outcome sequence on the installed Mac; use source-backed render receipt and crash/restart tests, never classify rendered as read.
3. **P0** Build the real process/integration **8×8 fault matrix**, not just the 64 pure stale-state resolver combinations currently in PR #489. Assert provider effects and replay/erasure under actual concurrent stores.
4. **P1** Provide evidence-rich visual choices (recommendation and artifacts) by projecting current `CosReport` without second permission authority, then validate accessibility and focus.
5. **P1** Attach Detector/persona evidence to **existing** Design Mate/CoS acceptance only when execution/egress is verified. Do not add a QualityAgent, nor automatically execute generated HTML on a user's Mac without a real isolation proof.
6. **P1** Establish one canonical owner/authorized transport for mobile; fail closed on foreign iPhone host, and do not call local token checks phone continuity.
7. **P2** Perform actual user tests and measured baseline/held-out learning/attention evaluations before enabling broader automatic judgment. Memory 2.0 and Entourage are already product authorities, not blank-slate substitutes.

## Mandatory next local pull gate

Follow current [AGENTS.md](../../AGENTS.md): exact HEAD checkout; `cd cli && npm run lint && npm run build && npm test`; targeted CoS suites; installed Mac build/restart; `flyd council memory-audit` and `flyd council status`; Living Memory R0 read-only coverage/Manolis checks if merged; `flyd accounts check` and `flyd care status`. Record truthful receipts and avoid private-output upload.

**Decision:** preserve these three draft PRs until CI is green on exact heads, independent source review, PR #478 reconciliation, and a verifiable release path. A green GitHub job is neither a Mac deployment nor successful personal assistant behavior.

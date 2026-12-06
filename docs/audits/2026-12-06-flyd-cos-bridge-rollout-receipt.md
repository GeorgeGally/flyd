# Flyd–CoS bridge / Google Calendar: implementation and release receipt

**Date:** 6 December 2026. **Source of truth:** `docs/plans/2026-12-06-flyd-cos-shared-inbox-attention-continuation.md`.

## Proven integrated foundation

- PR #420 (Google meeting preparation, durable Flyd–CoS view, source-scoped research worker, event-driven continuation, chat/mobile attempt cards, preflight, and tests) merged as `e27f0c71248ae8f2acac1977fe4b534f5fb6c4c3`.
- Full GitHub CI passed on the exact PR HEAD `de1cca7250c9037a006a80af99a12d9a802d42ce` (CI run 47627700776), and **post-merge CI passed** on the integrated tree at `e27f0c71248ae8f2acac1977fe4b534f5fb6c4c3` (push run 47629460111).
- CI establishes build/test integrity, **not** installed Flyd, real user calendar access, actual provider search coverage, or a real pre-meeting briefing.

## Follow-up hardening: PR #421 (feature-branch state until independently merged)

- U5: correction fingerprints and source refs only; optional repeated-feedback diagnostic `FLYD_SKILL_LESSON_REPEAT_GATE=1` requires two distinct valid corrections before proposing a skill lesson. The existing source-linked real-job replay, promotion gate, source erasure and rollback remain mandatory. This is NOT automatic taste-policy promotion.
- U6: opt-in `FLYD_TOTAL_METERED_MONTHLY_CAP_USD`, exact user-supplied provider pricing/included-allowance classification, provider caps, atomic reservations across one-shot, bounded, agent, streaming, query expansion, typing predictions, dictation cleanup, summaries, direct coding worker and probe requests. SDK/transport automatic retries are disabled while the cap is on. Failed/unknown replies retain uncertain reservations; malformed ledgers fail closed instead of resetting charges. `work_status` reports local uncertainty; policy refusals/invalid/auth errors do not trigger provider fallback.
- Source erasure: source-owned meeting purge now redacts CoS objective and domain run, job-local text and correlated `cos.report` evidence. In-flight source-only lookup revalidates grants and exact event revision before returning or persisting results. Source removal is replay-safe; unrelated CoS objectives are not erased.
- U7: `FLYD_COS_BRIDGE=1` and optional wake gate control new internal projection/event wake; existing polling, hand_off and result receipts remain the rollback path. All Google preparation still needs independent local Calendar and external-public-research grants.
- Do not infer that configuring this code enables a paid model or grants Calendar OAuth. Do not invent a dollar tariff, connection, source availability, or spend estimate.

## Test and evidence requirements

**Already demonstrated on merged `main`:** automated adapter/consent tests; idempotent CoS handoff; chat-visible failed research; case-aware privacy; revoked/retained meeting projection; source-only worker cannot fall back to the personal agent; mobile projection on the same canonical state; existing CoS/entourage/memory GitHub CI. Evidence: CI run 47629460111.

**Follow-up PR #421 must pass on its exact HEAD and after merge:** TypeScript Core typecheck, full Core tests and build, source/learning/evidence/planning/routing/mac-adapter CI jobs, focused model-budget, policy-failover, correction-cluster, erasure, and existing CoS steering suites. Record final SHAs and actual workflow links before marking these green.

**Still needs the actual installed Mac and a user-granted Google Calendar OAuth scope:** `flyd accounts check`, `flyd care status`, real meeting recurrence detection, a sourced ready card, an honest failed card, 48-hour/overdue behavior, phone UI pointing to the *same* canonical Core, graph of real agent runs, actual independent model family, and provider/source availability checks. The mobile web adapter on a different host is NOT automatically synchronized.

**Mandatory after pull on the Mac:** `cd cli && npm run lint && npm run build && npm test`; focused CoS tests in `AGENTS.md`; `flyd council memory-audit`; `flyd council status`; verify local installed Core actually rebuilt/restarted, check real Flyd chat and Pelle graph. Capture report counts and private evidence locally only. No user data or OAuth tokens to CI.

## Rollback

- Set `FLYD_COS_BRIDGE=0` to turn off the new shared CoS read projection and wake hints while retaining the 15-second objective reconciliation. This does not delete accepted objectives or reporting receipts.
- Keep `FLYD_SKILL_LESSON_REPEAT_GATE` disabled to return to existing source-linked proposal behavior; keep `FLYD_SKILL_PROMOTION` unset/off until empirical validation passes.
- Unset `FLYD_TOTAL_METERED_MONTHLY_CAP_USD` to restore pre-existing routing. Reservation history is retained; do not wipe it to evade a cap. Keep Anthropic's existing cap separate.
- Use `FLYD_MEETING_INTELLIGENCE=0` as an emergency background Calendar preparation stop; source revocation requires the existing explicit `flyd care` controls. Never revoke OAuth automatically as a rollback side effect.
- After any rollback, run the same end-to-end user-visible tests; switching a flag by itself is not a verified rollback.

## Acceptance caveat

The user's definition of done includes **real installed-Mac, Google Calendar and live-provider evidence**. GitHub CI and source commits cannot establish that. A code-complete claim must not become a deployed/real-world-success claim until those independent checks are genuinely observed.

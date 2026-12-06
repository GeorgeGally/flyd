# Flyd reliability: durable completion and visible delivery

**Date:** 2026-12-06

**Status:** Proposed; documentation only

**Follows:** [Flyd ↔ CoS shared inbox, attention and continuation](2026-12-06-flyd-cos-shared-inbox-attention-continuation.md) and the meeting-prep delivery work in [#420](https://github.com/GeorgeGally/flyd/pull/420) and [#421](https://github.com/GeorgeGally/flyd/pull/421).

## Goal

Everything Flyd accepts should reach a verified, visible outcome without the user managing execution. Preserve the existing division of responsibility: Flyd speaks, the Chief of Staff (CoS) owns execution, specialists do the work, and chat is the primary surface. The right-side run graph reflects the same real executions. No new inbox, dashboard, roster, or parallel source of truth.

Use the existing CoS Objective as the durable contract for identity, intent, deadline, acceptance criteria, execution, and evidence. Keep verification and delivery distinct: downstream clients may receive an outcome later than CoS reaches it. Prefer this incremental change over a collection of disconnected patches or an orchestration rewrite.

## 1. P0: Make the meeting-prep lifecycle recoverable

- Give each Google Calendar occurrence one stable meeting-prep identity and one chat card. A deliberate retry may create a new attempt revision, but concurrent requests for the same revision must reuse the same execution identity and spend at most once.
- Make reservation of an attempt and its handoff to CoS atomic from the caller's perspective. If the existing stores cannot share a transaction, persist the intent first and make the handoff idempotent and replayable. Reconcile unfinished handoffs on restart rather than leaving an indefinite preparing state. Do not dispatch competing work from old and new paths.
- Make cancellation, expiry, consent revocation, and data erasure authoritative throughout the job lifecycle. After erasure, no worker, view, or replay may restore the erased content. Keep only the minimum retention metadata permitted by the existing policy.
- Keep Google Calendar read-only and preserve separate consent for public research. Update the one card through preparing to a truthful result: verified, partial, failed, or blocked, with a specific reason and retry when appropriate. If the calendar is not connected, show one connection warning instead of fabricating a meeting attempt. Handle moved, recurring, and cancelled occurrences without duplicating or reviving stale cards.

**Gate:** Concurrent retries produce one execution; restart at handoff boundaries recovers to a real outcome; cancellation and erasure remain effective through worker completion, restart and reconnect.

## 2. P1: Prove chat delivery, not just completion

- Record separately when an Objective reaches a terminal outcome, when its chat projection is durable, and when the intended client acknowledges displaying that revision. A display acknowledgment is not proof the person read it. Track receipts idempotently without storing the card's contents in telemetry.
- Render one stable card, updated in place. An active project conversation must not hide the outcome from the user. Decide explicitly which authorized chat surface receives it and test that route. Keep the graph a projection of the same Objective and run records, not a second delivery queue.
- Support reconnect and replay on the intended clients. Treat a separate mobile host as a separate integration to verify, not as if it shared the desktop store. Until a client acknowledges display, the outcome is projected or pending delivery, not observed. Preserve read and delivery authorization across devices.

**Gate:** Both successful and failed cards are visible in the installed desktop and intended mobile paths, including with an active project, after restart, and after an offline device reconnects. No duplicate messages or success claims based only on on-disk state.

## 3. Prove it over a synthetic working week

Build a repeatable end-to-end harness with a controllable clock, synthetic calendar data, fake providers, and desktop/mobile client journeys. Test what appears in chat, how many durable objectives and cards exist, and whether retries repeat execution or spending. Keep traces free of calendar contents and credentials.

| Scenario | Required result |
| --- | --- |
| Simultaneous retries and restart during handoff | One execution for the attempt; card resolves after recovery |
| Calendar recurrence, reschedule, cancellation | Correct occurrence and deadline; no duplicate or stale briefing |
| Desktop sleeps; phone offline or hosted separately | Outcome recoverable on reconnect; no premature display receipt |
| OAuth expires; research permission revoked | Truthful blocked card; no unauthorized research |
| Provider outage; eligible sources missing | Failure or cited partial coverage, never a fabricated success |
| Budget exhausted; charge confirmation delayed | No excess spend; blocked or partial outcome is visible |
| Erasure during active work | Erased contents stay absent across completion, restart and replay |
| Happy path, including an active project chat | One current card appears on the intended client; graph matches execution |

Separate synthetic CI evidence from installed-device acceptance. Before rollout, verify the Google Calendar → CoS → Flyd chat path on authorized installed clients using a consented test event and a controlled failure. If the real device path cannot be tested, record it as unverified.

## 4. Improve intelligence after the reliability gates pass

- **Spending:** Reconcile uncertain reservations against provider usage where supported. Give unresolved reservations a bounded review policy and an explicit outcome; do not silently discard or double-charge ambiguous spend.
- **Meeting research:** Report coverage per requested source (checked, unavailable, or skipped) with dates and citations. Judge success by material coverage and evidence for the meeting, not merely by finding one recent source. Label partial separately.
- **Operational learning:** Group semantically similar corrections rather than counting only wording matches. Preserve the existing three-correction threshold, evidence, consent, contradiction review, and rollback rules. Test paraphrases as well as unrelated corrections that must not merge.

## Migration and measure

Retain the Objective store. Put the lifecycle behind a flag; compare old and new projections in shadow mode with no duplicate dispatch, research, or delivery. Then enable on a narrow cohort with rollback that preserves existing identities, erasure decisions, and outstanding deliveries. Retire the old path only after parity and installed-client acceptance.

Primary metric: the share of accepted Objectives that reach a verified, client-observed outcome by the agreed deadline without manual follow-up. Report partial, failed, blocked, completed-but-unprojected, and projected-but-unobserved separately so problems cannot disappear from the measure.

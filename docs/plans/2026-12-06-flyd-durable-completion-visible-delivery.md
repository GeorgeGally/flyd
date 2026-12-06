# Flyd reliability: durable completion and visible delivery

**Date:** 2026-12-06  
**Status:** Revised after source-level review; implementation NOT started by this document commit  
**Baseline reviewed:** main at 225ae7c064c969bdc0cf7c7d16e8d72ab00a1ce7. Re-read current main before implementing.  
**Follows:** [Flyd ↔ CoS shared inbox, attention and continuation](2026-12-06-flyd-cos-shared-inbox-attention-continuation.md); [PR #420](https://github.com/GeorgeGally/flyd/pull/420) (Google meeting preparation); [PR #421](https://github.com/GeorgeGally/flyd/pull/421) (budgets and safety). [PR #422](https://github.com/GeorgeGally/flyd/pull/422) touches CoS tick and was OPEN when reviewed: rebase/reconcile before changing continuation logic.

## Decision

**Keep the CoS Objective as the one authoritative contract. Do not introduce another scheduler, task ledger, inbox, agent roster, dashboard, or orchestration rewrite.**

Flyd owns the relationship and speaks in chat; CoS owns execution and recovery; specialists perform work; the right-side graph visualizes the same Objective and actual run receipts. Every accepted Objective must become accountable through an explicit outcome, even when completion is blocked or impossible. A verified outcome and evidence-backed, client-observed delivery are two different things. Do not call either a success without its evidence.

This is a universal Flyd reliability upgrade, **not just meeting preparation**. Preserve the privacy, attention, consent, memory-erasure, spend and source-of-truth constraints already in AGENTS.md and the previous shared-inbox plan.

### Alternatives considered

| Path | Impact | Effort/risk | Decision |
| --- | --- | --- | --- |
| Fix Google meeting preparation only | Medium; leaves other teams able to disappear | Low immediate effort, repeated follow-up patches | Reject as whole-system solution |
| Harden existing Objectives, adapters and client projections | High; fixes common failure boundary | Medium; reversible with carefully scoped gates | **Choose** |
| Replace CoS with a new durable queue/orchestrator | Potentially high | High migration risk, split state, accidental duplicate effects | Reject |

The main adversarial risk of the chosen path is making more lifecycle state accidentally become a second authority. All new metadata must be strictly receipts keyed to the Objective and existing source identities. Derived projections cannot dispatch or override an Objective.

## Evidence from the latest source review (not a live-device reproduction)

1. **Stale worker / permission generation risk — P0.** In cli/src/runtime/background-jobs.ts, source-only research checks source key, public target and event revision before/after retrieval, but not an immutable attempt generation. A revoked-and-regranted source or same-revision retry could make an older response appear current. Bind work to the precise attempt ID and grant epoch; revalidate both before *every* persistent result/report write. Existing erasure protections must remain, not be replaced.
2. **Non-atomic meeting retry/handoff — P0.** cli/src/runtime/meeting-prep.ts reads eligibility before its lock-protected reservation, then separately writes the attempt, opens an Objective, and links the Objective. Concurrent explicit retries can create competing attempt revisions; a crash between those writes can strand a preparing card. Sequential replay tests do not prove concurrency or crash recovery.
3. **Project-active visibility gap — P1.** readMeetingPrepChat deliberately returns no results when activeProject is set. cli/src/conversation-view/flyd-source.ts passes that value. One durable card existing on disk is therefore not proof it appears in the user's active chat.
4. **Unobserved desktop/mobile delivery — P1.** Desktop follow() polls projections; mobile /api/state returns locally sourced cards. Neither is a client render acknowledgment. cli/src/mobile/entry.ts explicitly uses its own local canonical source and makes no cross-host guarantee; an independent hosted iPhone path cannot be presumed synchronized with the Mac.
5. **Event identity and research grading — P1.** cli/src/connectors/google-calendar.ts falls back to the mutable start time as occurrence identity when originalStartTime is absent, potentially changing a non-recurring meeting card on reschedule. cli/src/runtime/public-discourse.ts may return with one recent source although the requested platforms were not all checked; evidence existence is not coverage completeness.
6. **Generic silent-stall path — P1.** cli/src/command/cos/tick.ts has recurring reconciliation, dispatch receipts and verification, but outer per-Objective errors can be swallowed and retried indefinitely without a distinct deadline/error threshold or visible user-facing conclusion. The contract must cover coding, knowledge, design, life, initiative and entourage objectives, not only calendar work.
7. **Existing foundations to preserve.** Objectives, deterministic dispatch IDs, run reconciliation, pending report leases, finalOutcome, existing delivery ledger, guarded meeting worker, source erasure, CoS chat projection and dedicated Google Calendar adapter are already present. PR #426 improved reported-problem routing; #427 updated chat UI. Do not rebuild these.

The code review does **not** establish installed Core/Mac behavior, real Google OAuth, live public-source availability, actual mobile-host sync or a client-visible briefing. Keep those separate gates.

## Universal contract and lifecycle semantics

Use existing Objective.id, Objective.revision/briefRevision, status, finalOutcome, run refs and reportIds as authority. Add narrowly scoped fields/receipts only where missing. Proposed logical stages (not a duplicate mutable state machine):

1. **Accepted:** durable Objective and user intent captured; authorized source/effect boundaries fixed.
2. **Executing:** CoS has claimed/briefed/handed off; specialist work reconciles by stable request ID.
3. **Terminal outcome:** verified, short, unverified, accepted-as-is, blocked, failed or cancelled as justified by existing objective/report evidence. A terminal *work* state does not imply a delivered message. Preserve distinctions between unavailable, unresolved, failed and completed.
4. **Projection committed:** outcome revision is represented durably in the authorized chat surface, with stable presentation ID, without copying a second task queue.
5. **Client rendered:** a specific authenticated intended client acknowledges displaying that projection revision. This is *not* a human read receipt. A background fetch, HTTP 200, DOM-ready before render, notification send or persisted file alone is not observed delivery.

Required association: objectiveId + source/brief revision + report/outcome identity + chosen authorized session/surface + projection revision. Idempotency keys must survive restart and prevent an older revision from overwriting a newer one. Keep only compact receipt metadata, not rendered card contents, private calendar text, raw provider output or credentials in metrics. Revocation and erasure invalidate corresponding projections and receipts.

No promise of perfect task success: the guarantee is **eventual truthful, recoverable accountability** by the agreed deadline or an explicitly recorded blocker. The primary performance denominator must include every accepted Objective, including failures; do not selectively omit hard jobs.

## Phase 0 — P0: Make meeting attempts and source erasure execution-safe

**Files:** cli/src/runtime/meeting-prep.ts; cli/src/runtime/background-jobs.ts; cli/src/command/cos/dispatch.ts; cli/src/command/cos/objectives.ts; Google adapter; relevant source-erasure logic/tests.

1. **Immutable attempt and consent epoch.** Persist a new attempt identifier/generation for each *deliberate* retry or event supersession; include it in every CoS Objective, specialist request and source-only worker contract. Include a source authorization generation/epoch rather than testing only the current boolean grant. Before search, after retrieval, before verification, and before all job/Objective/report writes, require exact attempt + source generation + current event revision + still-authorized permissions. Old work is quarantined/failed without exposing its result or modifying the new attempt.
2. **One atomic winner.** Under the existing source-record lock, compare-and-swap the expected terminal status, event revision and prior attempt generation, then reserve one new generation. A second concurrent call for the same expected generation must join the first, not create another paid run. Do not hold the lock while performing remote work. The Objective ID must deterministically derive from that reserved generation, never a separately computed stale snapshot.
3. **Crash-safe handoff.** Persist a durable reserved/handoff-pending intent before dispatch. Link to/create the deterministic Objective idempotently. Reconcile pending handoffs on every restart/tick using identity and the existing Objective/run stores; reconcile both "reserved without Objective" and "Objective exists but source link not recorded". Do not launch an old/new competing path. An expired meeting resolves to a truthful failure even if the original worker never answered.
4. **Source erasure supremacy.** Erasure/revocation fences all historical sibling attempts, local domain jobs, CoS reports, derived chat cards, pending retries, background results and delayed client replay. Keep only permitted tombstones/opaque IDs and generation fences; never rehydrate source content from a late response. Cancellation, reschedule and expiry must also block late writes.
5. **Stable Google event identity.** Preserve account + calendar + stable event identity; distinguish recurring instances by original occurrence when available. Do not key non-recurring events to their changing startsAt. Verify Google instance semantics and collision/move behavior in fixtures and on a consented real test event before committing to a particular key. A moved instance supersedes the right card, never revives the old result.

**Gate P0:** 2+ concurrent retry callers produce one attempt/Objective/external research spend; crash injection after each durable write recovers correctly; same-revision retry cannot accept old worker output; revoke→regrant and erase→restart→replay never resurrect stale content; recurring/nonrecurring move and cancellation are covered.

## Phase 1 — P1: Universal CoS accountability, not another task system

**Files:** cli/src/command/cos/tick.ts, types.ts, objectives.ts, scheduler.ts, dispatch.ts, run-state.ts, command/report.ts, runtime/delivered.ts and existing entourage/initiative bridge.

1. Define a **shared recovery policy** for user-accepted Objectives: classify due, progressing, stale, blocked, verification pending and terminal based on the *existing* authority; apply sensible deadline/snooze semantics without inventing an agreed deadline. A scheduled meeting is naturally deadline-bound; a general task needs an explicit or negotiated target. Distinguish "still working" from "attempt has failed".
2. Make swallowed exceptions observable internally: safe stage/error class, first/last failure time, bounded backoff and a terminal escalation policy where appropriate; never store secrets in errors. Do not prematurely mark running work complete or turn a temporary transient into a false success. When an accepted job can no longer progress, CoS produces an explicit failed/blocked/unknown report instead of silent retry forever.
3. Keep existing deterministic FirstMate, knowledge, design, life and agenda dispatch IDs and checkpoint/release/wake flows. Recovery reconciles authoritative worker receipts before retrying effects; ambiguous side effects are held for verification and cannot be blindly repeated.
4. Respect quiet delivery policy: backstage noise stays backstage. Accepted outcomes and meaningful user decisions must reach the appropriate Flyd chat projection; progress ticks need not ring. The run graph must read the same Objective/run receipts and cannot invent workers or completion.
5. Reconcile **open PR #422** before integration. Its optional, source-backed CoS-to-Flyd context consultation touches tick.ts; preserve abstention, narrow source permission and its no-new-ledger design. Merge/rebase conflicts and semantic interactions must be reviewed rather than silently overwritten.

**Gate P1:** Inject intake/model/dispatch/worker/verification/reporting failures for each team; every accepted Objective reaches a truthful recoverable state or explicit visible terminal blocker, with no duplicate external side effects. Tests must include the user-reported "investigate and fix this problem" path.

## Phase 2 — P1: Prove Flyd-chat delivery and reconnect

**Files:** cli/src/runtime/delivered.ts; cli/src/command/cos/tick.ts; cli/src/conversation-view/flyd-source.ts, entourage-chat.ts and meeting-prep projection; cli/src/mobile/server.ts and mobile/entry.ts plus client render code.

1. Reuse existing finalOutcome/report/delivery receipts. Record **terminalAt**, **projectionCommittedAt** and per authorized **clientRenderedAt** as independent facts keyed to the precise report + projection revision. Do not claim an observed result based on storage, transport or a successful GET. Acknowledge only after the visible card/message was actually rendered, from an authenticated client/session; use replay-safe idempotent ACKs and ignore stale/forged revisions.
2. Resolve *authorized routing* deterministically. Outcomes follow the originating conversation where safe; unattended/general meeting cards have a designated Flyd chat destination. Remove the unconditional activeProject suppression for meeting cards without leaking project-private outcomes into unrelated project chats. A globally relevant meeting card may appear in Flyd chat while the user is working in a project, according to explicit scope and visibility tests; unrelated project content stays scoped.
3. One card/message per source identity, updated in place by revision. Failures, partial results, permission blocks and missed deadlines are as visible/recoverable as successes. Retries update the existing card and do not manufacture separate fake conversations. The graph remains a read-only reflection of the same run history.
4. Desktop: render-ack and latest-revision replay after sleep, restart, dropped updates and project switching. Do not mark delivered if the view is backgrounded and the item was not rendered. Mobile: provide an **explicit authenticated, authorized cross-host delivery integration** if the actual phone service is separately hosted. Until proven, label mobile delivery "unverified/unavailable", not complete; never pretend that two local ~/.flyd homes are synchronized.
5. Permission revocation and erasure invalidate replay and prevent old clients from acknowledging or restoring a withdrawn revision. Acknowledge metadata must not leak content or cross-session existence.

**Gate P2:** One stable success and one stable failure card appear and update on actual intended desktop and mobile paths with an active project, after offline/restart/reconnect. Capture honest per-client render ACK only after rendering. Prove that unobserved outcomes are still pending, not marked complete.

## Phase 3 — P2: Improve meeting intelligence *after* reliability gates

1. Google Calendar stays **read-only** with its separate user-approved Calendar scope and separate public-research egress permission. Connection missing = one account-level warning; no fabricated meeting attempts or private event detail in public queries.
2. Grade requested platform coverage independently for Reddit, HN, YouTube and X: checked with grounded dates/URLs, unavailable, skipped/not checked, or inconclusive. One recent link does not make the research fully verified. Differentiate publication date and actual event date; treat an unavailable source as a visible coverage gap, not consensus evidence.
3. Check target ambiguity conservatively; do not silently send names, attendees, invitations or user profile details to outside research. Resolve via Flyd only where the user has authorized the public identity. A sourced useful briefing can be partial; missing evidence cannot become a fabricated success.
4. Reconcile uncertain LLM/provider reservations against usage only where supported; retain ambiguous spend conservatively with bounded review and an explicit blocked/partial outcome. Never re-run a chargeable request solely because delivery was unobserved.
5. Operational learning remains separately gated. Test semantic grouping of paraphrased corrections without conflating unrelated complaints; keep source provenance, the established user-facing three-correction rule, contradiction and rollback/erasure gates. The two-correction diagnostic option in #421 is not permission to auto-promote preference policy.

**Gate P3:** A research packet demonstrates per-source coverage, real citations and independent verification, including an intentional missing-platform case. Budget uncertainty and consent expiry produce truthful, non-repeating outcomes.

## Phase 4 — Deterministic synthetic week + installed acceptance

Build a repeatable test harness with a controllable clock, fake calendar occurrences, fake providers, fault-injected file/Objective boundaries, isolated stores, desktop render harness and mobile journeys. Run concurrent independent processes, not only sequential invocations in a single process. Assert counts of Objectives, attempts, external calls, charges, report IDs, cards, revisions and client acknowledgments. Traces must exclude event titles, emails, private content and credentials.

| Scenario | Required evidence |
| --- | --- |
| Simultaneous initial attempts/retries, crash after reservation/Objective create/link | One chargeable execution per intended generation; recovery resolves card |
| Revocation/regrant, erasure during active retrieval/verification/report | Old generation cannot write results or revive deleted content |
| Recurrence, reschedule, cancelled or removed meeting | Correct occurrence identity, card supersession and no stale briefing |
| Provider failure, checker failure, missing sources, exhausted budget | Visible failed/partial/blocked outcome with accurate reason; no invented coverage or spend |
| CoS intake/dispatch/worker/report failure in each specialist domain | Durable progress or truthful terminal failure without unbounded silent stalls |
| Active project thread, a different project's work, a general meeting outcome | Correct authorized routing; no cross-project data leaks |
| Desktop sleeps; mobile offline; stale revision rendered; transport replays | Current card only; observed ACK only after real render; old ACK rejected |
| Phone service deployed on a different host | Demonstrated authorized data path, otherwise explicit "not connected/unverified" |
| Happy path with run graph | One Objective, accepted evidence, one current chat card and graph matching real runs |
| Crash after report before projection; crash after projection before ACK | Reconciliation restores pending deliveries without duplicate work or cards |

Required hierarchy of evidence: **unit/fault injection → full Core CI → isolated desktop/mobile browser journey → installed Mac/Core/pull/restart → actual consented Google Calendar and provider results → intended iPhone/host delivery**. CI does not prove the final two. Include a real success and a controlled failure visible in the installed Flyd chat, not merely screenshots of a stub or a file on disk. If installation/device tests cannot be run, mark them unverified.

Before a release, run full lint, build, tests, focused CoS/meeting/erasure/conversation/mobile suites, exact-head GitHub CI, post-merge CI, and the mandated council memory audit/status on the installed Mac per AGENTS.md. Test after merge and after pull, including actual restarted Core. Source-code or CI success alone is not a deployment receipt.

## Rollout, reversibility and metrics

Implement in phases with narrow flags (name flags when authoring code; do not assume they already exist). Read the existing Objective store and delivery ledger; write derived receipts only. First run **shadow comparisons only**, with zero shadow dispatch, spend, notifications or outward effects. Reconcile historic in-flight identities and source tombstones before changing authority. Enable by limited authorized cohort and feature, compare observed outputs, then expand. Rollback must preserve accepted Objectives, attempt fences, erasure decisions and owed chat delivery. Switching a flag is not a proven rollback: rerun the user-visible acceptance path.

Primary metric: **accepted Objectives with independently verified outcome AND an intended client-rendered, correctly authorized outcome by the agreed deadline, without manual follow-up / all accepted Objectives with an agreed deadline**. Report separately no-deadline objectives and all blocked, failed, partial, unverified, done-but-unprojected and projected-but-unobserved states. Never treat "shown" as "read." Also track duplicate executions, late/stale deliveries, unbounded retries, wrongful erasure resurrection, user interruptions and live provider spend only from real receipts; baseline values are UNKNOWN until measured.

### Exit criteria / definition of done

- One authoritative CoS Objective lifecycle for **all** user-accepted work.
- Durable, crash-safe, idempotent attempts and fenced source generations; no stale worker resurrection.
- CoS owns recovery and reaches an explicit truthful outcome without requiring the user to manage execution.
- One authorized Flyd-chat result/card updates in place, including failure; relevant outcomes do not disappear during project chat.
- Desktop and intended mobile client have real render/reconnect evidence, or their unverified status is stated plainly.
- Pelle/right-side execution visualization agrees with the Objective/run receipts; no fake progress.
- Synthetic failure matrix, real installed Mac, consented Google Calendar success/failure and post-merge/pull release verification are evidenced.
- No new inbox, dashboard, task ledger, always-on model, unconditional notification or parallel orchestration source of truth.

**THE ONE THING TO IMPLEMENT FIRST:** P0 attempt-generation fencing and atomic crash-safe handoff. Do not widen visible delivery or intelligence until concurrency, regrant and erasure race tests pass.

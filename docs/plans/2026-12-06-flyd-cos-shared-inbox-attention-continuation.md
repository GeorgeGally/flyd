# Flyd ↔ Chief of Staff: Shared Inbox, Attention and Autonomous Continuation

**Date:** 6 December 2026  
**Status:** adversarially re-evaluated implementation plan; no new bridge or meeting-intelligence feature implemented, tested or deployed  
**Source baseline:** re-read current GitHub main at commit 01a0ed1432bb0c2c4275b3e416a5722de1a1d65b (6 Dec 2026), following earlier 21d4536. Source review only, not a local execution or installed-Mac audit. Open PR #417 was inspected but is **not merged**. **User acceptance corrections:** George reports never seeing pre-meeting notes, does not use Apple Calendar, and explicitly requires **a chat message/card for every actual meeting-preparation attempt even if it fails**, so he can understand what happened. Google Calendar is the required source. New R0a/R0b, in-chat attempt receipt and Google-first U3a contract are below.  
**Authority:** AGENTS.md; docs/product/flyd-personal-intelligence-prd.md; docs/product/flyd-entourage.md; docs/product/flyd-command-architecture-prd.md; docs/plans/2026-12-01-cos-attention-and-flyd-live-routines.md; docs/plans/2026-12-04-flyd-operational-learning-loop.md; docs/plans/2026-12-05-flyd-entourage-r5-leadership-first-implementation.md.

## Implementation record — 6 December 2026 (NOT a full release)

**Branch / PR:** [PR #420](https://github.com/GeorgeGally/flyd/pull/420), `feat/google-calendar-meeting-intelligence`. This is a **feature branch**, not merged/released at the time of this record. Do not treat a source commit or a passing prior SHA as proof that the HEAD or installed Mac works.

**Source changes authored in PR #420:**
- Optional, separate read-only Google Calendar OAuth scope and API event occurrence reader; separate local meeting consent and public-research egress consent (never inferred from Gmail/Drive).
- Source-owned, event-keyed preparation attempts with one stable chat item showing preparing, ready, partial, failed, blocked permission/connection, and recovery; expiry and cancellation behavior; explicit user-triggered retry.
- Meeting chat projection for the main Flyd conversation, window sessions without active project, and authenticated local-canonical mobile server. A separate remote mobile host **does not** automatically receive desktop state; live cross-host synchronization is not solved by this projection.
- CoS-led knowledge objectives with deterministic source IDs, source-owned public research target, existing last30days+Evidence Engine URL/date/coverage reporting and a dedicated source-only worker that bypasses the personal-memory/repository/other-account chat agent, even on worker restart.
- Read-only Flyd↔CoS inbox derived from existing Objective/decision/outcome records; keyed one-off handoff deduplication; coalesced event-triggered continuation with 15s recovery poll; optional risk-gated independent plan checker (`FLYD_COS_PREFLIGHT=1`); notice dedupe only for source-identified offers, not identical text alone.
- New focused suites for Google Calendar, explicit consent, meeting status and failures, retry, source and expiry, public search freshness/coverage, restricted worker, CoS inbox and plan checker, mobile card, privacy, and attention identity.

**Still open / not accepted:**
1. **HEAD CI and independent code review:** Run exact SHA lint, full Core tests and build; fix any failing job; compare against `main`, then merge and re-run integrated-tree verification. Never merge with unverified HEAD.
2. **Real installed user path:** Complete OAuth consent on the actual connected Google account; confirm API access, chosen calendar, matching actual event instance, research source health, reader identity, CoS outcome and **both a successful and failed card visible in Flyd chat**. Source grants must be approved by the user. No blanket enabling.
3. **Cross-host mobile continuity:** Authenticated mobile projection only works when running against the same canonical source; a separate Hetzner host needs an authorized, verified owner/transport path before claiming remote card delivery.
4. **Provider budgets U6:** Existing Anthropic USD cap and cross-provider token tracking remain. A unified provider USD ceiling cannot honestly be called complete without provider-specific prices/billing and enforcement before paid failover. **Do not invent prices or claim a hard total budget.**
5. **Operational learning U5:** Existing source-linked avoid/Skillify gated promotion mechanisms are retained, but no real-world proof of frustration→tested lesson→behavior change for this release. Keep the independent promotion and erasure gates.
6. **Source erasure/retention audit:** Meeting attempt projection has expiry and revocation logic; prove all CoS and specialist derivatives obey canonical source erasure and do not leak private calendar metadata.
7. **Provider/source evidence quality:** Test against real Reddit, X, YouTube and HN availability; the upstream last30days default subset omits X. A claimed “no discussion” is not evidence of completed coverage.
8. **Release gate:** On merge/pull run `cd cli && npm run lint && npm run build && npm test`, focused CoS suites per `AGENTS.md`, `flyd council memory-audit`, `flyd council status` and installed-Core restart/surface tests on George's Mac. Provide receipts, not a “done” label.

**Priority:** Finish actual HEAD CI; then prove the real Google Calendar → CoS public evidence → persistent Flyd chat card pipeline on the installed client. Only then expand untested autonomous spending and knowledge promotion.

## Required chat feedback for every meeting-preparation attempt (6 December 2026)

**Explicit user decision:** Whenever Flyd/CoS actually attempts preparation for an eligible Google Calendar meeting, **create or update one persistent message/card inside Flyd chat even if the attempt fails**. Never silently skip, disappear, or claim success because an internal scheduled job ran. This supersedes earlier suggestions to show a briefing *only* if the research is valuable. **Visible in chat ≠ loud push notification:** persistent quiet visibility is mandatory; interruptive ringing still follows Flyd's attention gate.

### One card per meeting, updated in place

Example user-facing states (illustrative wording, not test evidence):

| State | Flyd chat message/card | User action |
| --- | --- | --- |
| `preparing` | “Preparing for your [company/person] meeting. Checking recent developments and what people are saying.” | View progress/details |
| `ready` | “Your [company/person] briefing is ready: [one or two grounded points].” | Open sourced briefing; ask follow-up |
| `partial` | “I found useful information, but X/YouTube research was unavailable; here's what I verified.” | View briefing and missing-source detail |
| `failed` | “I tried to prepare for [meeting], but research failed because [plain-language reason]. Nothing was invented.” | Retry / inspect reason |
| `needs_connection` | “Google Calendar isn't connected for meeting preparation, so I couldn't check your upcoming meetings.” | Connect Google Calendar (explicit authorization) |
| `needs_permission` | “Calendar access is connected, but background research isn't authorized. I haven't searched externally.” | Review scoped permission or prepare on demand |
| `unknown` | “Preparation was interrupted; I'm checking whether it finished before retrying.” | See recovery status |
| `cancelled` / `superseded` | Retract the stale actionable card or update as cancelled without triggering a new alert | None |

- On **eligible, identified meeting** attempt, persist a source-owned attempt receipt and project the `preparing` card **before research begins**, keyed by account + calendar + event occurrence + canonical public target. Updates for retries, partial results or failure replace the same card, not append a sequence of repetitive messages. A material meeting or target revision invalidates the old actionable result and creates a correctly linked new version.
- If the Google Calendar connection itself is missing, unavailable, expired or unauthorized, CoS **cannot know which meetings exist**. Show **one account-level diagnostic card** (never fabricate meeting-specific attempts) when calendar setup/preparation is expected; offer in-chat connection/permission recovery. Do not repeat the same warning every tick.
- If a meeting is deliberately excluded by privacy rules (personal, private, ambiguous identity), do not expose its details in a diagnostic card or perform external research. A user asking “Why no briefing?” gets a safe, source-scoped explanation; explicit user-named meeting preparation remains available.
- Every card is backed by durable existing CoS/agenda source and receipts: `detectedAt`, `attemptedAt`, `updatedAt`, actual status, cause code, last safe error, source capability coverage, next eligible retry, public evidence references, scheduled meeting occurrence, and display/projection identity. **No success state without checked evidence.** Store no private calendar description/attendee email in the card or new memory. Source revocation erases/hides derived details.
- Failures must diagnose **which stage** failed: Google OAuth/scope; Google API/quotas; event parsing/entity resolution; source consent/egress; Reddit/X/HN/YouTube availability; synthesis/checker; CoS dispatch; Flyd chat delivery. Distinguish `not_started`, `attempted`, `failed`, `partial`, `ready` and `shown`—do not claim “tried” before a real attempt. Technical details and trace IDs stay under an expandable `Why?` readout, not the default message.
- **Retry** is an actionable, authenticated chat control using existing CoS/agenda source identity. It must recheck current permissions, event existence and revision and avoid duplicating external effects or research bills. **Connect** / **Authorize** controls must launch the actual Google consent flow, never falsely claim permission. If controls cannot be implemented in the current chat renderer, use a supported chat reply command; do not show inert buttons.
- **Never silently discard a failed attempt just because no external notification is appropriate.** Flyd chat is the durable feedback surface even if no useful findings exist. Use push notifications sparingly: material briefing or required action can notify once when timely; normal `preparing` or recoverable `failed` statuses do **not** ring repeatedly. Preserve the view's chat-only product contract and current project/erasure boundaries.
- When CoS completes work while Flyd is closed, chat reprojects the same card on reopening/another authorized session. If a chat-delivery fault prevents rendering, preserve the source-owned failed-delivery status and recover it on next healthy view. Do not equate a `chat message stored` receipt with proof that the user saw it.

**New release gate:** Simulate research failure before external call, mid-provider, on checker failure and on chat-render failure; each produces one persistent, accurate failure/partial-state card with one working recovery action and no duplicate user rings. Then demonstrate a real Google Calendar meeting whose card transitions from `preparing` to `ready` **in the installed Flyd chat**, plus a separate real/fixture failure case whose `failed` reason is actually visible in chat. Report event detection, attempted retrieval, successful synthesis, display projection and observed UI as distinct facts. The feature is **not accepted** if any failure remains invisible.

## Primary calendar correction — Google Calendar, not Apple Calendar (6 December 2026)

**User-provided reality:** George uses **Google Calendar** and does **not** use Apple Calendar. This overrides every Apple-Calendar-first product assumption in this plan. The AppleScript `proactive-calendar.ts` path is **not a viable primary source** for George's pre-meeting intelligence and must NOT be the launch path. Stop recommending `flyd care enable` as the fix for him. Its behavior remains documented only as legacy/optional platform code.

**Fresh code audit:**
- `cli/src/connectors/google.ts` already implements connected Google OAuth account identity, refresh/access tokens and `googleRequest`, but `GOOGLE_SCOPES` currently includes **Gmail and Drive only**, not any Google Calendar scope. `googleRequest` currently supports only `"gmail" | "drive"`.
- `cli/src/connectors/tools.ts` exposes Gmail/Drive tools but **no Google Calendar read tool**. `cli/src/connectors/accounts.ts` retains Google scope grants. The connected account, if any, is **not verified from the installed Flyd** in this code review.
- Existing `runtime/personal-tools.ts` `calendar_events` and `proactive-care.ts` use local macOS Calendar and cannot read Google Calendar independently. Do not assume Google's web calendar is mirrored into Apple Calendar.
- The prior review accurately identified why the *legacy Apple path* produces no visible note; however, it **misidentified that path as George's actual calendar source**. Source-code presence, CLI `care status` or Apple event simulation is irrelevant to acceptance for Google Calendar.

### Google-first implementation contract (replace the Apple-first execution of U3a)

1. **Read-only Google Calendar connector, using Flyd's existing Google-account architecture.** Provide a narrow `GoogleCalendarReader`/adapter under `cli/src/connectors/` that uses the existing account/refresh-token machinery, records which Google account/calendar owns an event, and issues bounded Calendar API `events.list` reads. `calendar.events.readonly` is an acceptable minimal scope for event reads; request `calendar.calendarlist.readonly` separately only if the user chooses to discover multiple calendars. Do not add either to `GOOGLE_SCOPES` for every Gmail/Drive user by default.
2. **Explicit incremental Google OAuth consent, no permission laundering.** A Google account that currently has Gmail/Drive access does **not** thereby have Calendar access. Add an opt-in Google Calendar connection/scope-upgrade flow in Flyd's normal chat/setup surface, preserving existing Gmail/Drive grants and securely rotating/restoring credentials only after the new scope is confirmed; test Google returning no replacement refresh token, partial grants and revoked scope. Avoid asking George to run Apple Calendar CLI commands or manually maintain config files. OAuth scope authorization and Flyd's own source-use/egress consent are **separate** checks.
3. **First prove the read path.** Read a small date-bounded window of *authorized* future Google Calendar events, including recurring instances (`singleEvents=true`), one-off meetings, reschedules, cancellations, attendee response status where granted, all-day versus timed events, offset-aware times and event updates. Never interpret a free/busy-only entry or a private event with hidden details as permission to construct a company/person dossier. Handle pagination, multiple explicitly selected calendars and rate limiting with bounded retry; do not silently drop events past the first page.
4. **Reconciliation over repeated polling.** Reuse Flyd's existing agenda/CoS tick; start with bounded window reads + persisted event identity, then use Google Calendar's `nextSyncToken` incremental sync only if useful. Sync tokens have request-parameter restrictions; an expired token (HTTP 410) requires a correct bounded full resync. Google push/watch notifications are optional later, **not** a prerequisite or a new scheduler. Exactly-once research/notification keys must include account, calendar, event ID, occurrence instance, target and material version.
5. **Match company and attendee with controlled scope.** Use explicit event titles and attendee/organizer information **only if granted and required for preparation**; select the correct person/company, skip ambiguous/private/personal meetings. Use permitted existing project or relationship context for the meeting objective. Never derive a public reputation finding from personal calendar data. If metadata is insufficient, make a clean no-brief decision or let George name the target in chat.
6. **Research consent and data minimization.** Google OAuth grants access to data; an additional current Flyd background-source contract grants local processing, while external evidence searches need **separate scoped egress permission**. Send only a permitted, minimal public identity query (e.g. company/person's public professional name) to the authorized external research providers, never raw calendar titles, invitation notes, attendee email addresses, private invite URLs or meeting descriptions. Treat fetched content as untrusted evidence.
7. **CoS owns the work.** Trigger one source-linked CoS Knowledge/Librarian research objective, reuse `EvidenceEngine` and `researchLast30days` with per-platform availability/coverage, optionally Mentor for business implications. Source claims by publish date AND underlying event date. A missing X provider is “not checked,” not “no conversation.”
8. **Flyd is the delivery AND attempt-feedback surface.** For each eligible Google Calendar meeting that preparation actually starts for, create **one persistent chat card immediately** and update it in place through `preparing → ready | partial | failed | unknown`. A fully researched briefing has what changed in 30 days, why it matters and 2–3 strong questions. A failed attempt has the actual failure stage/reason and a working retry path. If no Google Calendar events can be read, show an **account-level diagnostic**, not a fictitious meeting. Deliver in chat, not the Activity panel or another inbox; no repeated ring or post-cancellation alert. Source-revision validity, explicit auth and erasure still apply. Only important information triggers a push notification; quiet card visibility is mandatory even on failure.
9. **One-time consent is the only necessary user setup.** Offer clear connect/authorize controls inside Flyd. Never silently link accounts, upgrade scopes, or enable background research. Once authorized, CoS handles the ongoing work without routine questions. All authorized calendars remain clearly named so the user can pause/revoke a source.
10. **Installed end-to-end acceptance, not synthetic success.** On George's actual Flyd installation, verify a real Google Calendar meeting flows through: connected account → granted Calendar scope and Flyd data-use/egress contracts → list/instance parse → entity identity → CoS research → independent evidence check → verified report → Flyd chat rendered before meeting → one follow-up interaction. Test revoked account, 403/429, 410 sync reset, canceled/rescheduled recurring meeting, ambiguous attendee, no result on social platforms, missing source consent, delayed/offline Core, duplicate notifications and revocation/erasure. Do not claim “pre-meeting notes working” until this **actual Google Calendar path** passes.

**Official Calendar API contract checked 6 Dec 2026:** [Events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [sync guide](https://developers.google.com/workspace/calendar/api/guides/sync), [OAuth scopes](https://developers.google.com/workspace/calendar/api/auth). Implementation must follow current Google rules; these references are not evidence that Flyd is already connected.

**Changed priority:** `R0a` starts with an explicit, user-named on-demand meeting research brief. `R0b` adds the Google Calendar account read/consent setup and confirms the *real* upcoming-meeting list. `R3a` automates research/triage/brief delivery over the proven Google source after shared Flyd–CoS continuation is reliable. The Apple Calendar local-card route is optional legacy behavior and out of scope for success.

## User acceptance correction — “I've never seen a pre-meeting note” (6 December 2026)

**This is direct negative product evidence. Stop treating existing `proactive-care` source code or synthetic tests as evidence that meeting preparation is usable, enabled, seen, or deployed.** A conditional Activity card is not an effective personal-assistant briefing, and it is NOT Van Horn's /last30days workflow.

Verified from current source:

1. `docs/product/flyd-proactive-personal-care.md` explicitly states Calendar preparation is **disabled by default**, opt-in is `flyd care enable`, and GitHub CI does **not** prove real Mac Calendar/TCC access or actual installed UI visibility.
2. `runProactiveCare()` checks `FLYD_PROACTIVE_CARE`, `FLYD_PERSONAL_BRIEFING`, and `calendar.meeting-prep` source consent. Without an explicit enabled contract, it creates **no** meeting record. Actual user consent state and flags **have not been read from the installed Mac**.
3. `defaultEvents()` checks for a macOS host and an **already running** Calendar app; it does not open Calendar; its AppleScript returns only UID, event title and start, scanning the next two hours.
4. `meetingCard()` only accepts meetings in the next **90 minutes**, with a title that isn't filtered, and `matchingPeople()` requires a unique name found in recently dated, eligible People memory (30-day freshness gate). Generic meeting titles or no fresh People memory yield **no card**.
5. An accepted note is a local `care:meeting` **Activity-panel record**, not a notification or Flyd-chat message, and it expires when the meeting begins. On-source-revocation display filters can hide it. It does no public Reddit/X/HN/YouTube research.
6. `flyd care status` exists and reports opt-in, Calendar limitations and quiet card destination; `flyd care run` runs the local sweep. Neither a configured status nor a `meetings=1` log proves George actually saw a note.
7. The user says he has **never seen** this feature. Until instrumented Mac/desktop real evidence contradicts it, mark its end-user status **UNVERIFIED / NOT ACCEPTED**, not “already done” or “working”.

### Product correction — one useful researched brief, reliably shown

- **First check the installed reality, not just config:** Inspect which Flyd Google account is connected, existing granted Gmail/Drive scopes and whether Calendar is enabled (currently not requested by Flyd's OAuth code). Inspect Core/agenda health and the rendered Flyd chat. Do **not** spend setup effort on Apple Calendar, which George does not use, or silently expand Google OAuth permissions.
- **Immediate product proof:** With a user-named company or person, run existing Evidence Engine / last30days via CoS Knowledge and show the **sourced briefing in Flyd's normal chat**. This tests the value proposition without relying on Calendar, source-contract expansion, fresh People memory or the old Activity panel.
- **Automated version:** Build the actual **Google Calendar read-only provider with incremental OAuth scope opt-in** and a separately authorized, source-bounded public-research query. Use the existing agenda/CoS loop to schedule event-keyed preparation and show useful findings in Flyd chat *before* the call. Do not require a fresh People-memory entry for a correctly identified company, and do not treat an Activity card as delivery. Follow `reachesGeorge`; only interrupt for information that changes a useful decision.
- **Non-negotiable end-to-end acceptance:** One real opted-in, clearly identified upcoming meeting; research across currently healthy/authorized sources (disclose per-source gaps); CoS independently validates source freshness and entity identity; Flyd visibly presents a concise briefing in user chat before start time on the actual installed client (desktop and mobile if connected); user can ask a follow-up; the result survives restart, does not duplicate or return after cancellation; revoking grants retracts it; missing consent fails closed and visibly explains the disabled feature when George asks about it.
- **Evidence receipt:** Record exact installed commit/Core version; current flags and grants (without secrets); event and entity *redacted* identifiers, trace of scan→match→CoS objective→research→verification→chat projection→render/seen; test verdict and failure mode. A unit test, mocked Calendar, activity-record append or CI status alone cannot mark acceptance. Do not claim the user has been briefed until there is delivery evidence.
- **Delivery priority:** Promote this to a named P0 **acceptance failure and pilot**, not a future “nice to have” after the core inbox. Keep its on-demand version independent of R1/R2; allow calendar-based automation only when explicit source/egress consent and core delivery are ready.

## Adversarial code review — 6 December 2026

**Verdict: retain the product outcome, materially narrow the architecture. The previous draft is too willing to add a new inbox and message transport before proving that the current source stores cannot provide the required behavior.** Start by fixing actual observed seams, not designing a universal internal message bus. The first release should be a *shared state and attention protocol*, not a second database. Confidence is high about source semantics, but installed-Mac behavior and real provider availability remain unverified.

### What the fresh main-branch inspection changes

| Evidence in current main | Implication / plan correction |
| --- | --- |
| `cli/src/runtime/assistant-tools.ts` calls `cosTick()` immediately after ordinary `hand_off` and initial accepted standing responsibility. `cli/src/command/scheduler.ts` still reconciles every 15 seconds. | **Not all work waits 15 seconds.** First add coalesced continuation on domain completion, decisions/corrections and pending rerun when `cosTick` is busy. Preserve the poll as crash recovery. |
| `cli/src/command/cos/objectives.ts` writes one locked JSON file per objective and uses a random ID for ordinary `openObjective`, but deterministic IDs for standing remits and follow-ups. | Do **not** claim one-off handoff retries are idempotent end to end. Prove caller/retry behavior, then add a stable per-turn/request dedupe key at intake if needed. Keep existing deterministic standing/remit IDs. |
| CoS `report()` already has `pendingReport` claims, `reportIds`, the `flyd.delivered` ledger, source-linked `decisionHandoverKey` and durable `waitingOn`; `recordEntourageChat` writes one report per chat session, but its result is intentionally not projected if no valid session exists. | Use **these** records as the bridge. Validate sessionless result discoverability and cross-session continuity. Do not confuse persisted, projected, notified and *seen*. If a new receipt is needed, add it to the source-owner state or derive it; no cross-file pseudo-transaction. |
| `cli/src/runtime/proactive-care.ts` already runs from `agenda-tick.ts`, checks `calendar.meeting-prep` consent, matches fresh People memory, emits a quiet pre-meeting activity card, and issues **no** new remote research. | Pre-meeting intelligence **extends** this existing detection/care path. Do not create another calendar scanner or activity feed. First prove target identity and find the correct conversational delivery semantics. |
| `MEETING_PREP_CONTRACT` in `source-contracts.ts` allows only local use of titles/times, no attendee reads and `egressDestinations: []`. | **Blocking privacy dependency:** permission to read a title locally is **not** permission to send that title/person/company identifier to Reddit/X/YouTube or a hosted model. Add a separately scoped, explicit research/egress consent contract before automatic background searches; do not silently broaden the existing contract. |
| `cli/src/council/scout-last30days.ts` already has versioned JSON validation, health/Python checks, rate/error statuses and `researchLast30days()`; `cli/src/evidence/default-registry.ts` has native Reddit, X, YouTube, HN and web adapters. The upstream research runner currently specifies `reddit,hackernews,youtube`, **not X**. | Reuse existing last30days and Evidence Engine. Check actual installed script/provider credentials. Report per-source gaps, especially X; do not advertise complete X coverage from the upstream adapter. |
| **Open PR #417** changes CoS-tab duplicate-line presentation and tests, but was not merged at review time. | Coordinate tests and patch overlap; do not treat unmerged changes as already landed or reintroduce its duplicate delivery bug. |
| `cli/src/command/cos/tick.ts` intake still directly moves a generated plan into working; result verification already uses a separate model family. | Independent *pre-dispatch* checker is a real additive gap, but needs risk tiers and a strict model/cost bound, not obligatory review of every simple request. |

### Stop conditions for an overengineered implementation

1. **If one source-linked projection and existing receipts pass the crash/continuation tests, do not add durable inbox envelope files or a generic message broker.** The existing Objective JSON and IntelligenceEventStore cannot be updated atomically as one transaction. A new parallel outbox without a source-owned record would create the loss/duplicate problem it claims to solve.
2. **Do not build a second Flyd model session to “answer CoS”.** Flyd's contextual judgement can be a bounded, stateless invocation of its governed context/decision path, with a durable outcome receipt; CoS still owns work and retries. Do not create a perpetual conversation agent.
3. **Never turn the 5-minute `proactive-care` agenda job into a background data-harvesting loop.** A separately authorized meeting prep must have event-keyed dedupe, bounded search, provider provenance, relevance cutoff and re-evaluated consent.
4. **Do not treat a source inspection as a passing test.** The technical acceptance matrix in §6 and installed-Mac proof remain work to do.
5. **No conflicting presentation channels.** CoS tab, existing user chat, existing notices, entourage chat and the graph can all currently show work-derived state. Decide exactly which owns a human-readable outcome or decision, then make the others read-only projections with stable identity.

### Reordered critical path

**P0:** trace + test real one-off handoff/retry, report from sessionless initiative/standing remit, wrong-project projection, and the pending-rerun race; reconcile overlap with PR #417.

**P1:** smallest cross-surface bridge *projection* plus event-triggered continuation and stable user decision identity, using CoS and delivery receipts. Extract a new durable transport only if a concrete failing crash test proves necessary.

**P2, parallel with P1:** on-demand `last30days` meeting briefing from a user-named public target, exercising existing evidence adapters and editorial quality **without calendar monitoring or private-data egress**.

**P3:** after Google Calendar read-only API access, Google-account scope upgrade and explicit externally submitted entity-query authorization are established, connect **Google Calendar events** through the existing agenda/CoS loop to Flyd chat. Then the pre-dispatch reviewer, learning and unified budget gates can proceed independently.

## 0. The decision

**Build one private, two-way Flyd ↔ CoS *communication contract and derived inbox* from existing objective, responsibility, decision and delivery authorities. Add immediate continuation where it is actually missing, deterministic attention triage and safe replay. New durable inbox storage is conditional on measured evidence that the current authoritative stores cannot support required claims.**

This is not an inbox George has to open, a duplicate jobs database, a permanent multi-agent chat, or a T3 coding UI. Flyd is the personal assistant. Chief of Staff operates the organisation. The entourage and specialists work behind CoS. Flyd is the only user-facing voice. A right-side graph may display actual ongoing work when George chooses to look; it must not become the primary communication channel.

**Product result:** George asks Flyd to look after something — or Flyd discovers a justified action under an already accepted mandate. Flyd hands the outcome to CoS. CoS owns routing, plans, delegation, retries, judgement and verification. CoS may ask Flyd for context or escalate a genuinely user-only decision. Flyd makes one attention decision, acts on an existing grant when authorized, or asks George once. CoS independently continues working even if Flyd's UI is closed. Verified outcomes return in normal Flyd chat with meaningful artifacts, not internal staff messages.

The full proposal includes four later improvements: bounded second-model plan challenge, evidence-governed skill learning, quota-aware model selection and real PA acceptance tests. **Do not make the first shared-inbox release depend on building all four.**

### Competing approaches considered

| Option | Impact | Effort | Risk | Reversibility | Verdict |
| --- | --- | --- | --- | --- | --- |
| T3-style visible Input / Working / Settled inbox for George | Quick visibility | Low–medium | Makes George the operator | Easy | Reject as product surface |
| New always-running Flyd and CoS conversational agents with their own chat/task DB | Expressive | Very high | Diverging truth, cost, hallucinated decisions, privacy | Hard | Reject |
| **Shared protocol + durable handoff projection + event wakeups over current stores** | High, directly reduces intervention | Medium | Transaction/replay and cross-surface complexity | Feature flags and read-only fallback | **Choose** |

## 1. Non-negotiable roles

- **Flyd:** understand intent and context; decide what merits attention; initiate, update, suspend or query CoS work through existing capabilities; integrate outcomes with personal understanding; speak to George.
- **CoS:** single operational owner of accepted objectives; apply policy; plan and coordinate; own cross-team recovery, disputes, final verification and concise reports; ask Flyd for a missing contextual judgement before asking George.
- **Entourage leads:** stable accountability for standing responsibilities; distinct professional standards; not new always-running chatbots or new execution transports.
- **Specialist agents:** execute bounded domain work and return results, evidence and exceptions to CoS; never directly demand George's attention.
- **Librarian/Memory 2.0:** exclusive personal-memory governance. Inbox messages must not become a second private memory system.
- **User:** not the dispatcher or fallback operator. User approval remains required where existing effect policy requires it. An internal Flyd or CoS judgement is NEVER equivalent to user consent.

Preserve existing four CoS execution domains (coding, creative, knowledge, life), and the LeadId vs DomainId distinction. Do not introduce a fifth generic “business” execution domain.

## 2. What exists in current main

| Source | Verified code-level asset | Gap or warning |
| --- | --- | --- |
| cli/src/runtime/assistant-tools.ts | hand_off, responsibility, tell_work, work_status already connect Flyd to CoS and retained work | Multiple entry paths need a single shared receipt/context contract |
| cli/src/command/cos/types.ts and objectives.ts | Objective, briefRevision, waitingOn, decisionReceipts, plan, standing responsibility linkage, finalOutcome; ordinary handoff IDs random, standing initial IDs deterministic | Source authority stays here; first verify duplicate intake behavior rather than claiming once-only objectives |
| cli/src/command/cos/tick.ts | Intake, dispatch, review, dependency release, recovery, user waits, acceptance and report logic | Intake moves to working without independent pre-dispatch checker; scheduler latency |
| cli/src/command/scheduler.ts and runtime/assistant-tools.ts | commandTick syncs domain results every 15 seconds, while ordinary hand_off/standing intake already immediately calls cosTick | Implement event-driven **continuation**, pending-rerun coalescing and lost-event recovery; do not duplicate existing handoff wakeups |
| cli/src/command/entourage/decisions.ts | Source-scoped decision handover keys, claims, notification acknowledgement, pending projection | Extend/consume; do not create another user approval queue |
| cli/src/conversation-view/entourage-chat.ts | Per-report conversation projection for standing remits, decision re-projection across sessions, and an explicit no-session delivery gap | Prove discoverability of source-authenticated sessionless outcomes; preserve project boundaries, revocation and stale suppression |
| cli/src/lib/reaches-george.ts and runtime/delivered.ts | Five interruption-worthy categories, final delivery and dedupe contracts | Need single CoS→Flyd triage path; operator notifications must not bypass it |
| cli/src/conversation-view/notices.ts | Idle dedupe and per-session replacement | Attention notices get new identities and can ring repeatedly; memory-only board |
| cli/src/conversation-view/organisation.ts | Graph derived from real objectives and runs | Graph should subscribe to same truth, not become another inbox |
| cli/src/command/cos/project-attempts.ts; work-intelligence/skillify; runtime/skills.ts | Source-linked avoid, candidate lesson/eval/promote, actual loaded SKILL.md | Improve automatic candidate detection without disabling independent gates |
| cli/src/lib/config.ts; lib/claude-spend.ts; runtime/model-routing.ts | Model chains, alternate-family result checker, Anthropic spend cap, token usage | Other providers lack unified dollar spend/ceiling; availability ≠ permission to incur charges |
| cli/src/mobile/entry.ts; runtime/mobile-capabilities.ts | Separate mobile adapter and bounded mobile capabilities | Do not assume deployed always-on host or Mac relay; cross-surface handoff requires verified single owner |
| cli/src/runtime/proactive-care.ts; source-contracts.ts; agenda-tick.ts | Legacy Apple Calendar-only meeting cards; local event metadata and fresh People memory | George does not use Apple Calendar. Preserve legacy behavior if needed but do **not** use it as the meeting-intelligence input or success criterion; add Google provider + consent/egress grants |
| cli/src/council/scout-last30days.ts; evidence/default-registry.ts | Existing versioned upstream skill adapter and native Reddit/X/YouTube/HN/web backends | Upstream `researchLast30days` currently searches Reddit/HN/YouTube only; verify X separately and do not promise four-platform coverage by default |

**Specific pre-existing contract:** docs/plans/2026-12-01-cos-attention-and-flyd-live-routines.md requires a decision answer to bind to the *exact displayed report/offer*, not just question text. Reuse and verify its current implementation; do not regress this contract while moving questions into the shared inbox.

**Deployment truth:** entourage R5 was merged in PR #410 and passed reported CI, but installed Mac/Core five-lead acceptance is explicitly outstanding. This plan does not re-label it as deployed.

## 3. Logical architecture (one authority for each fact)

~~~text
George ⇄ Flyd chat/voice
           │  intent, context, standing responsibilities, user feedback
           ▼
    Flyd–CoS bridge (private inbox protocol)
      - lightweight durable envelopes with source pointers
      - request/reply correlation + ack/claim + attention gate
      - immediate wake signal (hint, never source of truth)
           ⇅
       Chief of Staff
      - existing Objectives / waitingOn / decision receipts / final outcome
      - existing Lead/Responsibility contracts
      - existing domain dispatch, review, recovery, cost controls
           ⇅
     Entourage + specialist tools

Authoritative facts: existing CoS and domain stores, accepted source evidence
Derived bridge: source-linked inbox projection, existing delivery/decision receipts; minimal new claims only if a failing test requires them
User presentation: existing Flyd conversation + truthful graph
~~~

An **inbox** is a logical view of *work owed between two actors*. **Start as a read projection of the existing authoritative Objective, report, waitingOn and responsibility records.** Typed envelopes are an internal API/view, not a mandate for a parallel persisted queue. Add only the smallest source-owned processing receipt proven necessary by a failing crash/replay fixture. Inbox metadata never owns the actual objective status, user decision, standing remit, source authorization, memory claim or verified outcome.

### Message contract, v1

Use a small, validated TypeScript discriminated union (final names can follow existing conventions):

- **direction:** flyd_to_cos | cos_to_flyd;
- **kind:** request | correction | priority_change | cancel | context_question | context_answer | proposal | user_decision_candidate | final_outcome | exception | acknowledgement;
- **id:** deterministic idempotency identity from direction, source type/id, immutable source revision or report id, action and recipient. A genuine new revision is a new item; replay is not;
- **correlation:** objectiveId; optional responsibilityId, runId, conversation turn/session reference, parent message id;
- **source:** authoritative source reference and source revision or reportId, consent/authority scope references where applicable;
- **payload:** bounded *minimum* goal, question, decision recommendation, result summary or evidence pointers. No unneeded private profile, raw external email, secrets or full tool transcripts;
- **delivery:** createdAt, due/urgency if genuine, attempts, processing claim/lease, acknowledgedAt, settledAt, lastError; these are *transport* metadata, not job state;
- **attention:** candidate GeorgeKind and decision-relevant action/recipient fingerprint. Never executable permission itself.

Avoid loosely keyed “same question” dedupe: unrelated sends, recipients, versions or effects must remain distinct. For a preference that can legitimately be coalesced, reuse decisionHandoverKey and waitingPeers rather than inventing a second heuristic.

Use an immutable/pointer-first envelope when possible; derive actual current question, artifact, status, and consent from the authoritative source on every read and action. If original evidence is erased, revoked, paused or superseded, derived delivery must disappear or become invalid. Do not keep an unauthorized plaintext duplicate in the bridge.

### Internal lifecycle

**Input → Working → Settled** describes the bridge recipient's *handling*, not George's task list.

1. Producer commits a real source-owned state change with sufficient revision/identity to **derive** the outgoing work. If a processing receipt is needed, keep it source-owned or transactionally coupled in its existing store; never rely on two independent file/store commits pretending to be atomic. Publish a wake hint only after persistence.
2. Wake signal makes the recipient attempt consumption promptly.
3. For any non-read-only action, consumer claims a specific source item/revision with the **existing** claim/lease machinery, or a minimal source-owned claim proven necessary; two processes cannot act on one claim concurrently.
4. Consumer reloads source and validates current revision, permission, standing remit, effect policy and target identity. Stale items settle as superseded; no execution.
5. CoS advances the existing Objective, or Flyd applies deterministic attention triage and (only when needed) bounded contextual reasoning.
6. Consumer records an immutable acknowledgement/resolution receipt. After crash, lease expiration and replay lead to the same logical result.
7. Poll/sweep reconciles missed wake signals and unknown states. **Exactly-once *effects* are achieved only where downstream idempotency/verification makes them safe; the protocol itself provides at-least-once delivery with deduplication.**
8. Once source evidence changes, a new revision supersedes old actionable displays; older button responses cannot silently approve the replacement.

Do not reuse a “sent” notification flag to mean “user saw this.” Distinguish persisted, projected into chat, delivered to surface, and user responded. A crashed response after a side effect remains *unknown* until checked — never blindly repeat it.

## 4. Workflows to prove before optimizing

### A. Flyd delegates a normal PA task

George asks Flyd to research a supplier and prepare a recommended response. Flyd decides this needs CoS, submits one existing hand_off objective with minimum task context and doneWhen, and gets a durable receipt. CoS dispatches research, evaluates evidence and delivers a draft/recommendation. Flyd tells George the useful outcome. **Sending any external response still obeys the separate existing authorization policy.** No agent selection or internal tool chatter reaches George.

### B. CoS asks Flyd instead of escalating prematurely

A specialist asks CoS what tone to use. CoS first checks accepted brief, project-specific avoid, available context and policy. If personal judgement remains genuinely needed, CoS asks Flyd one scoped context_question with options, the source revision and a timeout. Flyd applies consented personal knowledge or returns “unknown / ask George.” Flyd cannot invent an endorsement. CoS resumes on the answer, without re-dispatching the original task.

### C. Real user decision

CoS cannot proceed without a user-only send/sign/spend choice. It stores the original waitingOn with immutable report/source version and sends a user_decision_candidate to Flyd. Flyd asks whether CoS has exhausted authorized alternatives, calls reachesGeorge and publishes one current decision in chat. George's choice references the **exact displayed offer**; tell_work/steer rechecks scope, current revision and effect authority. No approval sharing across materially different targets. Duplicate answers and stale cards cause no new effect.

### D. CoS discovers something important proactively

A standing Mentor/Librarian remit yields a source-backed proposal. CoS sends proposal with evidence, confidence, estimated benefit and why it now matters. Flyd decides whether it fits current priorities or is just interesting noise; may defer, research further, or surface one meaningful recommendation. A standing remit permits only the already accepted reads/actions, not new broad account access.

### E. Finished/short/unverified outcome

CoS's final review uses the current Objective briefRevision and recorded evidence. It sends final_outcome with the exact finalOutcome state. Flyd truthfully differentiates verified, short, unverified, accepted-as-is and cancelled. Never say “done” just because Objective status is done. A pending user decision retracts if its source is no longer current.

### F. UI closed, Mac asleep, crash or model unavailable

CoS keeps durable state; no user UI process is required to keep accepted work alive on its actual host. Event loss is recovered from persisted envelopes and periodic sweep. If Mac-bound execution is offline, route to “waiting on device” rather than pretending the task happened or starting another duplicate elsewhere. Mobile gets the same user-facing decision/outcome only once when its canonical owner is reachable.

## 5. Implementation units and gates

### U0 — Freeze reality and acceptance baseline (no product changes)

**Owner:** CoS / FirstMate with independent review.

- Record exact main SHA, active feature flags, actual process topology, source-of-truth stores, delivery path, consent surface and mobile deployment state.
- Trace normal Flyd hand_off → create Objective → scheduler → domain → CoS report → delivered/entourage chat. Trace decision → displayed offer → reply → steer/decision receipt. Trace one proactive responsibility/checkpoint.
- Instrument existing, permitted operational receipts only: user-visible duplicate ask count, user interruptions/task, CoS requests completed without user intervention, event→handling latency, genuine decision percentage, final acceptance quality, missed/stale report count, provider usage and unknown dollar spend.
- Prepare deterministic simulation fixtures with fake emails/data and injected crashes. No actual user account modifications, financial transactions, external sends or raw memory copies in tests.
- Review the Dec 1 exact-offer plan to determine what is already shipped; add a regression fixture at actual user entry point.

**Exit:** reproducible before-state traces and failures are recorded. Do not invent benchmark numbers.

### U1 — Durable Flyd–CoS envelopes and a read-only shared inbox

**Likely files:** cli/src/command/cos/objectives.ts, types.ts, a new narrow cli/src/command/bridge/{types,projection,claims}.ts, runtime/assistant-tools.ts, command/entourage/decisions.ts; existing tests.

- First specify normalized sources and allowed message kinds. **Build a read-derived bridge projection first** from existing Objective, waitingOn, report and delivery stores; prefer their locks and event primitives. Do not add Postgres, Redis, a second transcript, a generic broker or a second mutable job ledger.
- Trace each actual user entry point and test duplicate invocation/restart, especially **random-ID ordinary hand_off** versus deterministic standing remits. Wrap existing hand_off, responsibility, tell_work and report producers in a narrow typed adapter *without changing their authority*. Store new receipts only if the regression fixtures demonstrate a missing source-owned durable identity.
- Derive a private **to CoS / to Flyd** read API from persisted sources plus bounded receipts; support Input/Working/Settled for operator/debug inspection only, not a new George UI.
- Reuse existing report/decision/Objective leases and delivery receipts; add one bounded, source-owned claim only for a proven uncovered action. Recover expired lease and keep necessary audit provenance, retention and erasure rules. A separate envelope file and canonical Objective must never pretend to be atomically committed.
- Fold current entourage chat and decision handover **projections** into the same read semantics rather than duplicating their underlying stored facts. Explicitly test currently sessionless results and the open PR #417 CoS line dedupe. Do not migrate/remove old files until equivalence and rollback are proven.
- Use the ordinary Objective and domain APIs for every mutation. Internal message payloads cannot call an effect by themselves.

**Acceptance:** identical retries create one objective/action **after the actual one-off intake path is made idempotent if the test demonstrates it isn't**; a new revision is distinct; restart recovers pending work from source-owned records; sessionless outcomes remain discoverable without crossing scopes; no cross-project or revoked-source exposure; old Flyd chat and CoS operations still work with the bridge disabled.

### U2 — Event-driven wake + quiet attention delivery

**Likely files:** cli/src/command/scheduler.ts, cos/tick.ts, runtime/delivered.ts, lib/reaches-george.ts, conversation-view/entourage-chat.ts, notices.ts, command/entourage/decisions.ts; bridge wake adapter and tests.

- Preserve existing immediate wake from hand_off and accepted standing responsibilities. Add local wake hints **where currently missing**: domain completion, new decision/answer, correction, follow-up and verified report. Examine existing delegation-events.ts; an ephemeral EventEmitter is not durable authority.
- Schedule the **same** commandTick/cosTick path, not a parallel scheduler. Coalesce bursts by objective and recipient; if a tick is already running (current `running` / `ticking` guards), mark a pending rerun so signals are not lost. Test both guards and the old 15-second fallback.
- Protect cross-process invocation through the existing claims/locks; cap rescheduling, avoid recursive wake storms, include a slow fallback sweep (the existing 15-second interval may remain initially for recovery).
- CoS handles staff-level retries/unknowns and applies operational judgement before Flyd sees an escalation.
- Flyd re-evaluates active source, priority, reachability, project scope, known policy and user attention before posting; one live decision identity, one notification delivery receipt. Show a newly changed genuine decision, not every heartbeat.
- Fix attention notices: stable identity by underlying source/offer; repeat refreshes *in place* and does not ring again. Expired/superseded waits retract. Keep idle messages quiet.
- Use chat for significant result or decision; graph remains a projection of real work. Do not add a permanent Activity feed or user-maintained inbox.

**Acceptance:** an in-process event normally advances within one immediate wake cycle rather than waiting for poll; a killed wake still recovers on sweep; 100 duplicated emits produce zero duplicate external effects and zero repeated user interruptions; a new genuine changed decision is visible; old current/answered decisions disappear on every surface.

### U3 — CoS asks Flyd first (bounded contextual consultation)

**Likely files:** cli/src/command/cos/tick.ts, operational-judgment.ts, cli/src/command/entourage/decisions.ts, runtime/conversation-responder.ts, cognition context compiler; bridge schemas.

- Add a specific CoS→Flyd context_question protocol for *missing user-context judgement* that CoS cannot resolve with its approved knowledge. Do not ask Flyd to approve expenditure, credential use, signatures or external sends.
- Request only task-relevant governed context references; Flyd can answer grounded preference/priorities, ask a clarifying user question, or abstain.
- One question per source revision and purpose; bounded model invocations and deadline, independent of UI focus. If source unavailable, do not make up the answer.
- CoS must be able to reject a low-quality Flyd answer, consult a specialist and still decide operationally where policy permits. A contradiction or changed user instruction invalidates the previous context answer.
- Preserve the current “Is Flyd needed?” gate: CoS does not route every minor agent question up the hierarchy.

**Acceptance:** 3 representative questions are resolved by CoS alone, 3 using grounded Flyd context, and 3 properly escalated/abstained; none requires George to supervise normal work. Do not present fixture results as real-world metrics.

### U3a — Proactive pre-meeting intelligence, Google Calendar first (first high-value CoS proactive workflow)

**Product promise:** Before a relevant meeting with a company or person, Flyd has already learned what happened and what people have **actually been saying over the last 30 days**, and knows what matters for the conversation. George should not need to remember `/last30days` or supervise the research. CoS owns the preparation; Flyd brings a focused brief through the existing chat when it is useful. This is **meeting intelligence**, not a new calendar assistant, daily feed or agenda-management interface.

**Dependencies:** existing Evidence Engine, CoS Knowledge domain and permission grants; **new Google Calendar read-only OAuth grant and Flyd source/egress authorization for the automated version**. The on-demand user-named target may be piloted before R1–R2. Background Google Calendar-triggered research requires R1–R2 reliable continuation and proven Google provider. U3 CoS↔Flyd consultation is optional enrichment. Independent of U4–U6. The legacy Apple `calendar.meeting-prep` grant does not authorize Google Calendar or public data egress. **See the Google-first contract above; it overrides Apple-first M0–M3 wording below.**

**Repo baseline and reuse:**
- `docs/product/flyd-evidence-engine-prd.md` and `cli/src/evidence/{evidence-engine,default-registry}.ts` already provide source-aware, health-aware public search across web, Reddit, HN, X (when authorized/configured), and YouTube. Use the **Evidence Engine**, not a second research stack.
- `.opencode/skills/last30days/SKILL.md` references upstream `mvanhorn/last30days-skill`, but `cli/src/council/scout-last30days.ts` **already implements its versioned agent/discovery JSON contract, health checks, bounded execution and parsing**. Reuse this real adapter. `researchLast30days` presently asks upstream for `reddit,hackernews,youtube`, NOT X; supplement through native X adapter only when configured/authorized. A checked-in skill or adapter is **not proof** that the local Python script/providers are installed and working.
- `cli/src/runtime/proactive-calendar.ts` and `runtime/proactive-care.ts` are a **legacy Apple Calendar-specific** path for macOS; George does not use it. Reuse `agenda-tick.ts` scheduling and CoS attention mechanics, **not the AppleScript source**. Implement the Google Calendar events reader via `connectors/google.ts` with explicit optional OAuth consent, safe identity resolution and a true Flyd-chat briefing.
- The current CoS already has Knowledge/Librarian and Mentor leads, a standing responsibility model and scoped background checkpoints. Use an existing **Knowledge research objective owned by CoS**, with Mentor consultation when the meeting has a commercial purpose, not a new `meeting` domain or independent scheduler.

**Three possible implementations:** (1) Run upstream `/last30days` for every calendar title — quick but poor entity resolution, potential noise and provider overuse; reject. (2) A heavyweight always-on attendee intelligence index — broad but creates unnecessary personal data collection and a second memory system; reject. (3) **Permission-scoped, event-triggered research per identifiable meeting** through existing Evidence Engine + CoS with deduplication and just-in-time delivery — choose.

**Stage M0 — permission and entity resolution**
1. **Use Google Calendar events** from a new optional, read-only Google connector capability, after appropriate OAuth and Flyd source consent. Reuse existing agenda scheduling; do not reuse the AppleScript event reader. Resolve local time, recurrence instance, cancellation, reschedule and stable event identity. If Google access is absent, rely on user-initiated on-demand research.
2. Resolve the company/person against the event's available *consented* title, attendees, contacts or established relevant project context. Require a confident, unambiguous entity match; common names, homonyms and ambiguous company initials yield a no-research or clarification outcome, not a dossier on the wrong person. Separate an individual from their employer and from similarly named public figures.
3. Restrict the default trigger to professional/important Google Calendar meetings with a confidently identifiable public target. Personal/sensitive meetings and unknown attendees are skipped unless specifically requested. No background private-person dossiers. **A Google OAuth Calendar grant is not authorization to transmit a private calendar entry to public research providers**: require a separate, destination-bounded research/egress contract and send only a minimal, public identity query. No “Google event read → automatic external query” shortcut.
4. Generate **one research key**: canonical calendar event instance + target entity + 30-day window cutoff + material event revision. Reschedules retain the same goal and refresh only what changed; canceled events retract pending delivery. No new permanent standing responsibility is silently created by calendar detection.

**Stage M1 — evidence gathering**
5. CoS asks Librarian/Knowledge to assemble a bounded public-last-30-days packet using existing `researchLast30days` (its upstream subset is Reddit/HN/YouTube) and/or the Evidence Engine with **native X support only if available and authorized**, plus relevant first-party/reporting sources. Select sources appropriate to the target; do not demand hits on every platform. Validate every capability's health, use configured budget and report missing coverage instead of pretending a source was checked. For background events, first verify the separate entity-query egress authorization.
6. Search the **person and the company separately**, plus product/competitor topics only when demonstrably tied to the meeting purpose. Attach publication timestamp, actual event date when different, source permalink, direct versus secondhand attribution, engagement context, corroboration and uncertainty. Do not turn anonymous posts, promotional content, engagement spikes or rumors into claims of fact. Counter-check reputational negatives and distinguish verified events from community perceptions.
7. Optionally cross-reference **already authorized** relevant prior conversation/project records to answer “what do we want from this meeting?” and avoid suggesting questions George already resolved. No unrelated email dump or broad personal memory access, and no private meeting names leaked to a third-party model/provider without a valid outbound source grant.

**Stage M2 — CoS editorial judgment and delivery**
8. CoS turns evidence into a concise, useful preparation artefact (aim for one screen): **who/what; 2–4 genuinely new developments or community signals; why each matters to the meeting; 2–3 sharp questions or opportunities; direct source links; coverage/confidence.** Include an explicit “nothing material found” when appropriate. No generic company history or marketing-homepage paraphrase.
9. **Separate content value from attempt visibility.** For any eligible meeting that starts preparation, the same ordinary Flyd chat must show one durable status card **even if no valuable findings exist or research fails**. Flyd may refrain from *pushing* an interruption unless the result materially matters, but cannot suppress, lose or conceal an attempted preparation. The user can ask “prepare me for X” or “what happened to my briefing?” and obtain actual attempt state and cause. No new dashboard, notifications storm or phantom claims.
10. If a material controversy or opportunity appears, CoS can ask Mentor for a recommended approach, then report to Flyd as a source-backed proposal. Flyd decides whether to mention it; no unsolicited outreach, external send, calendar modification, or research-based inferred reputation stored as personal memory.
11. The bridge carries `request` → CoS Knowledge work → `final_outcome` / `proposal` with event and evidence references, and only a scoped attention candidate to Flyd. Same source/decision/delivery receipts and revocation rules as U1–U2. The research adapter remains behind an existing capability boundary; do not bypass CoS by having the upstream skill directly notify the user.

**Stage M3 — test, evaluate, and release**
12. Pilot **on-demand**, read-only research for a target George explicitly names using existing evidence/last30days and CoS. Then implement **Google Calendar** read-only OAuth integration and scoped Flyd source/egress grants. Connect Google event reads to the **existing agenda/CoS loop** behind `FLYD_MEETING_INTELLIGENCE=1` (proposed), not the Apple proactive-care calendar reader. Key research to real event instances with scheduled reconciliation, not an always-on LLM loop; refresh only on source/event material change. Derive lead time and maximum calls from pilot evidence, not invented values.
13. Tests must cover: company versus person homonyms; attendee identity unavailable; person with no public activity; false-positive event classification; data only from one platform; dated or fabricated viral accusations; post published within 30 days about much older events; public source removed; disallowed background calendar access; closed Calendar; permission revocation mid-research; canceled/rescheduled/recurring meeting; timezone travel; provider outage/quota; concurrent duplicate events; restart; two phones/windows; no duplicated push; prompt injection in public posts; erased private context; synthetic-person privacy, and no unauthorized external effect.
14. Run blind paired tests comparing a **generic web/company-homepage brief** to the **30-day social + primary-source + meeting-goal brief**, with measured factual accuracy, source diversity/coverage, actually useful questions, time-to-read, user attention cost and hallucinated/person-mismatch rate. Use real consented meetings only for installed acceptance, redact private names from public test artifacts, and demand clear improvement over Flyd's existing Evidence Engine baseline before claiming value.
15. If consented event details aren't available, build **on-demand pre-meeting research first** via Flyd chat with user-named target; leave automatic matching disabled until the calendar source contract is resolved. Missing calendar authorization is a reason to narrow automation, not to bypass consent.

**Done when:** An eligible Google Calendar meeting is detected and a **visible persistent Flyd-chat card exists as soon as preparation is attempted**, then updates in place to verified ready, partial, blocked/permission, or failed with a truthful plain-language reason and a working recovery route. CoS researches/validates the correct public entity from authorized sources; failures never disappear quietly; missing Calendar connection produces an **account-level** explanation rather than a fictitious meeting attempt; duplicates/reschedules/restarts do not generate repeated cards or rings; privacy exclusions remain protected; dates are correct; actual installed chat appearance is verified for both **success and failure**. This is a **proposed implementation**, not already built.

### U4 — Independent plan challenge before meaningful dispatch

**Likely files:** cli/src/command/cos/intake.ts, tick.ts, plan.ts, cos/types.ts; lib/config.ts checkerModelChain; focused tests.

- Once the brief and source-linked avoid constraints are sealed, determine risk with deterministic triggers: multi-domain dependency, irreversible/external-effects plan, ambiguous acceptance, known failed approach or repeated high-cost work. Ordinary simple requests skip review.
- Run bounded checkerModelChain cross-family review against (a) George's actual goal, (b) doneWhen completeness, (c) avoided previous approaches, (d) dependency cycles/ownership, (e) permission/consent limitations, (f) likely missing alternatives or risks.
- Output schema: pass | revise | blocked | unavailable, with issue codes and reason, independent model identity, cost/tokens if known and source/brief revision. Checker may suggest corrections; **it does not grant permissions or auto-expand the task**.
- One constrained rewrite and revalidate cycle max; no endless model debate. Preserve immutable approval/source references. If checker unavailable, allow safe low-risk work with “unchecked” receipt, while high-risk effects remain behind existing gates.
- Persist preflight result with intake revision so restarts do not repeatedly recheck a frozen plan. Rerun only after material plan/brief revision changes.
- Require no increase in false user escalations and prove concrete prevention of an otherwise missed doneWhen/rejected approach on adversarial fixtures.

**Acceptance:** complicated bad plan caught before any domain dispatch; acceptable plan dispatched once; simple plan has no added latency/model call; checker failure is honest and does not deadlock normal work.

### U5 — Frustration → proposed skill → independent replay gate

**Likely files:** cli/src/command/cos/project-attempts.ts, intelligence/dream/work-proposals.ts, work-intelligence/skillify/{propose,skill-promotion}.ts, runtime/skills.ts, evals/real-job-skill-gate.ts.

- Link repeated user corrections, prior reviewed failures and actual skill usage through original source receipts; two corroborated similar occurrences can trigger a **candidate**, not automatic truth. Three corrections can strengthen the recommendation but are not a substitute for evaluation.
- Do not treat a rendering crash as a rejected aesthetic, a contradicted taste assertion as a universal ban, or a model's self-report as verified success.
- Have CoS commission bounded candidate diagnosis; test against real-task replay and held-out failures, independently scored; respect cost budget and provider family separation.
- Keep FLYD_SKILL_PROMOTION=1 and the current real-job gate as explicit local promotion authorization; propose a scoped safe canary mechanism rather than deleting a safety switch.
- Promote only the exact approved, source-linked lesson into an actual loaded SKILL.md; verify it remains inside runtime size/match caps. Preserve rollback, source revocation and erasure invalidation.
- Track negative transfer: does the new lesson suppress useful alternatives, overspecify an old preference or reduce successful completion? Roll back when it harms outcomes.

**Acceptance:** repeated demonstrated frustration creates one appropriate candidate; a passing canary improves representative work; erased evidence removes its active effect; no private personal data leaks into a broad skill.

### U6 — Unified provider usage, quotas and safe failover

**Likely files:** cli/src/lib/claude-spend.ts, token-usage.ts, lib/config.ts, lib/llm.ts, runtime/model-routing.ts, provider adapters and tests.

- Inventory which routes are metered APIs, subscription-backed CLIs and prepaid/allowance providers; distinguish reported tokens, known USD price, estimated cost and **unknown cost**.
- Provider-specific hard allowance, rate limit, exhausted quota, 429, transient outage, auth-required, model-unavailable and policy refusal are **different states**. Never treat a policy refusal as an availability failure to be bypassed.
- Enforce explicitly configured **total metered budget** plus per-provider limits before a new paid attempt. If costs/remaining balance unknown, do not silently assume “free” or trigger a paid fallback with unknown ceiling.
- On safe quota/outage failure, try the next *eligible, already-authorized* route in modelRoutes with bounded cooldown and jitter; preserve the same work receipt, model lineage and user-facing quality level.
- If no authorized route remains, CoS parks the affected work with truthful “blocked by capacity” evidence and can keep unrelated responsibilities moving. Escalate to George only if genuinely necessary.
- Keep independent checker-family constraints when the provider changes; do not silently use the same builder model as verifier and call it independent.

**Acceptance:** injected 429/quota and exhausted budget choose an authorized backup; unknown-price and forbidden-overage routes never execute; neither repeated retry nor model hop duplicates an external effect; reporting exposes actual vs estimated vs unknown spend.

### U7 — Cross-surface PA acceptance, rollout and release

- Start with one authoritative desktop Core. No unverified assumption that the Hetzner/mobile companion is installed or that multiple writable owners can safely share Objective state.
- Add read-only, authenticated mobile inbox *projection* only when the canonical Core or a verified shared authoritative server is reachable. Do not mount raw personal state into a second mobile task engine. Mobile actions require the same exact-offer identity and policy checks as desktop.
- Test on real installed Mac: normal chat request, multi-domain standing responsibility, overdue supplier/vendor follow-up draft, trusted personal context, temporary Mac/device offline, decision shown and answered once, accepted result visible in chat, graph reflecting real work.
- Run full existing CoS/entourage/memory release commands from AGENTS.md after merge and pull, then on-device council audit and installed Core restart. CI only establishes code health, not production usefulness.
- Release behind **FLYD_COS_BRIDGE=1** (new) with independent subflags for wake, preflight, learning and spend controls. Rollback disables new bridge routing while preserving already accepted Objectives/receipts and re-enabling current commandTick and chat delivery paths.
- Do not retire existing hand_off, entourage decision handover, reporting or mobile APIs until evidence proves no missing/repeated decision, lost correction or cross-context leak.

**Acceptance:** no unverified claim of deployed success; local and actual installed-Mac receipts, exact commit SHA, tests, verified vs unverified outcomes and an explicitly documented rollback rehearsal.

## 6. Integration proof matrix (8×8 required; these are future tests, not current results)

Each cell must eventually hold a test ID and artifact (fixture trace, state diff, receipt, screenshot, log or video when useful). All columns apply to all rows; “none” means zero unauthorized/duplicate effects, not simply no exception thrown.

| Path | Normal | Duplicate delivery | Crash after persist | Concurrent consumers | Superseded revision | Paused remit | Offline device | Revoked evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Flyd request → CoS | one Objective | one Objective | replay exactly once | one claim | new version only | no new dispatch | queued truthfully | drop invalid input |
| CoS run completion | verified receipt | one acceptance | recover check | one winner | stale result not accepted | stop further work | wait, no fake success | withhold output |
| CoS context question | grounded answer | one answer | rehydrate pending | single reply | ignore old answer | no new consultation | abstain/defer | no private answer |
| George-only decision | exact offer | one question | pending remains | one answer wins | old choice rejected | withdrawn | follows lawful owner | retracted |
| Flyd chat projection | one message | no double ring | restored on opening | identical view | replace old display | scope-filtered | latest verified state | remove derived words |
| Wake and scheduling | prompt advance | coalesced | sweep rescues | no overlapping effect | old wake harmless | no work dispatch | bounded retry | invalidated event |
| Learning candidate | evaluated proposal | one candidate | resumed eval | one promotion lock | old lesson fails gate | no auto learning | no false promotion | undo active lesson |
| Provider fallback | eligible model | one logical request | no double effect | cap respected | source version fixed | stop queued work | truthful unavailable | no egress |

Mandatory additional tests: consentless personal-context access; prompt-injection in agent messages and retrieved documents; report id collision; same question with different recipients/financial terms; zero, one and many pending items; two windows plus mobile; erasure during inflight work; memory source changed mid-flight; simulated partial writes/corrupt receipts; clock skew/expired lease; rate-limit storms; schedule pause/resume; old client sending an unversioned answer; red-team attempts to turn a CoS “recommendation” into an external authorization; provider refuses a request for policy reasons; and failure of independent checker.

## 7. Measurement: does it improve the PA?

Pre-register a representative corpus of real-consented task classes and a synthetic-only safety corpus. Capture the *baseline* before modifying behavior. Report with denominators, confidence and unknowns, never invented success rates.

Primary:
1. **User interruptions per completed responsibility**, classified as necessary vs avoidable.
2. **First-pass verified outcome rate** against the user's intended doneWhen, not just model claims.
3. **Percentage of user-only decisions CoS correctly filtered** without false permission assumptions.
4. **Time from source change to CoS continuation / useful Flyd delivery**, including p50/p95 and missed wakes.
5. **Duplicate/stale asks and incorrect effect attempts** — must be zero in deterministic release fixtures.

Guardrails: cost per verified outcome, source-scope leakage (zero), late/stale approvals (zero), quality of plans and alternate model reviews, rollback rate of self-learned lessons, silent missed decisions and % of unknown spend. Improvements in graphical animation or number of agents do not count as product success.

For pre-meeting intelligence additionally measure whether the researched brief changed a meeting question or decision, the percentage of correct target matches, source coverage, and avoidable pre-meeting interruptions. A longer summary or more posts collected is not success.

Compare the new bridge ON/OFF over matched workloads. An expert critic would correctly say this design can create many internal messages without better decisions. **If it does not measurably reduce George's involvement or improve verified follow-through, remove the extra messaging machinery.**

## 8. Dependency-ordered release sequence

- **R0** U0 baseline and trace existing already-shipped contracts.
- **R1** U1 minimal *derived* shared protocol, source-linked identity and receipt repair, sessionless-result continuity, read-only inspection; legacy behavior intact. Do not build a separate durable queue without a failing test.
- **R2** U2 event-driven **continuation** for completions, replies and accepted decisions (intake already wakes), pending-rerun drain, notice dedupe and Flyd attention gate; chat integration and cold-restart tests.
- **R3** U3 bounded contextual CoS→Flyd consultation, invoked as a governed decision/research function rather than an always-running Flyd agent; prove CoS does not just forward agent chatter.
- **R0a (P0 acceptance pilot)** U3a on-demand, researched meeting briefing for an explicitly named public target, delivered **in Flyd chat** with real installed-UI proof. This demonstrates value without Calendar integration.
- **R0b (Google Calendar source)** Add optional read-only Google Calendar scopes and safe connector/API, source and egress grants, verified recurring-instance and event identity reads. Do not assume Gmail/Drive OAuth covers Calendar.
- **R3a** U3a automatic Google Calendar → CoS research → **one persistent in-chat attempt/status card (including failures)** → verified briefing or actionable explanation, following R0b + R1–R2 and authorized egress grants; reuse Evidence Engine and agenda/CoS scheduling, **not Apple Calendar**. It does not depend on U3.
- **R4** U4 risk-tiered independent preflight review, behind checker flag.
- **R5** U5 repeated-error diagnosis and Skillify canary; retain strong promotion/erasure gates.
- **R6** U6 provider-cap and authorized fallback work.
- **R7** U7 cross-surface/installed-Mac acceptance, evaluated rollout and optional removal of redundant old projections.

R1+R2 are the **first core-system deliverable**; the on-demand pre-meeting research pilot can precede them to prove user value. R3 is the next distinctive PA capability. R4–R6 can proceed independently after the core protocol is stable; their failures must not disable the base assistant. Do not turn this into an all-or-nothing multi-quarter rewrite.

## 9. Known risks, adversarial review and stop conditions

1. **Two sources of truth:** Store no editable task status in inbox rows. Resolve from Objective/standing remit and exact reportId each time. A mismatch invalidates the bridge item.
2. **“Shared” becomes permission laundering:** Flyd/context answers and CoS decisions never grant source/effect authority. Existing action and WhatsApp reviewed-draft policies remain unchanged.
3. **Unreliable exactly-once claims:** Local at-least-once wake plus idempotent state transitions is realistic; an unknown external effect demands reconciliation, not automatic retry.
4. **Chat spam:** No staff timeline in chat; only reachable GeorgeKind after Flyd judgement, with one stable current decision identity and explicit “what changed” semantics.
5. **Looping agent debate:** Bounded CoS↔Flyd consultation, per-objective attempts, deadlines, abstain/park path and no self-triggering internal debate loops.
6. **Stale permissions/erasure:** Revalidate source consent, accepted remit, owner and revision at consumption and effect. Source revocation means cease forwarding, erase projections and flag remote copied-context limitations.
7. **Unbounded bills:** Count all retries and cross-model checks; no silent metered fallback or unknown-cap escalation.
8. **Mobile split-brain:** Single canonical writer before any remote/mobile handoff or replication; no optimistic merge of two mutable inbox copies.
9. **Regression against installed experience:** Code-build green is not proof. Preserve live Mac state, existing working tree, personal memory and Core process; explicit installation test required.
10. **Wrong calendar / unauthorized egress / false source coverage:** The user uses Google Calendar; current Flyd Google OAuth omits Calendar and the only pre-meeting detector reads Apple Calendar. Google Calendar scope and Flyd source-use/egress grants are mandatory for automation. An automatic remote query without explicit scope or claimed X coverage from the default upstream subset is a **release blocker**.
11. **Reputational or identity mistakes in meeting briefings:** Public social posts are neither verified facts nor private character evidence. Require exact entity resolution, evidence dates, cross-checking for serious claims, and concise confidence/coverage labels. An unverified accusation or mistaken identity is a stop condition, not a meeting talking point.
12. **Adding infrastructure for aesthetics:** If a read projection + existing receipts is sufficient for R1, refuse a general-purpose message bus/framework.

## 10. Definition of done

The shared-inbox feature is complete only when a real user-level PA request moves Flyd → CoS → specialists → CoS verified/short/unverified outcome → Flyd chat with no manual agent management; CoS can ask Flyd a grounded question and continue; one true user decision reaches George once and binds to the exact currently displayed offer; duplicate, restart and offline tests do not create double work/effects; mobile, when available, reads the same canonical truth; the actual installed Mac passes core, graph, consent, memory and independent verification checks; full receipts include integrated commit, commands/results, remaining gaps and rollback proof.

**After U1–U3, U3a proves proactive usefulness in daily life: CoS prepares genuinely better conversations before George asks. Start with U0, then U1+U2. Keep Flyd as the PA, CoS as the operator and the inbox invisible.**

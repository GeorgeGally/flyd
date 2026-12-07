# Flyd Objective reliability v2 — durable asks, event continuation and provable chat delivery

**Date:** 7 December 2026  
**Status:** Source implementation PR #433 (`08a61fb`) and adversarial corrective PR [#434](https://github.com/GeorgeGally/flyd/pull/434) (`232051c`) are **merged**. Corrective PR head `88ba0c5` passed all 8 CI jobs; [audit](../audits/2026-12-07-objective-reliability-implementation-review.md) records remaining gates. **Not fully installed or accepted:** real Mac/iPhone chat delivery, consented Google provider work, executable 8×8 fault matrix, concurrent provider/erasure race, measured wake latency, and rollback evidence remain unverified.  
**Reviewed source:** `main` at `5205cf653e16a5e6c5231bd62aac89745a8a4c25` (6 December 2026). Refresh main and open PR heads when implementation begins.  
**Supersedes:** the uncommitted 7 Dec draft, with an adversarial source-level review and concrete recovery protocol.  
**Extends, never replaces:** [durable completion and visible delivery](2026-12-06-flyd-durable-completion-visible-delivery.md) and [Flyd–CoS shared inbox/attention/continuation](2026-12-06-flyd-cos-shared-inbox-attention-continuation.md). Both plans' erasure, Google source, provider-spend, mobile, and installed-acceptance requirements remain in force.  
**Integration status:** PR [#420](https://github.com/GeorgeGally/flyd/pull/420) and [#431](https://github.com/GeorgeGally/flyd/pull/431) merged; [#422](https://github.com/GeorgeGally/flyd/pull/422), source-grounded CoS context consultation, was **open** at this review (head `141c9a2…`, based on an older tree). Rebase/reconcile it explicitly before modifying `cos/tick.ts`.  
**External idea:** Harrison Chase, “The unreasonable effectiveness of ticketing systems for agents,” 5 Dec 2026, https://x.com/hwchase17/status/2129260263098679585. The lesson is a reliable work/exception contract, **not** a new UI for George to administer.

## 0. Executive decision and why this plan is materially better

**Objectives already are Flyd's ticketing system. Keep one CoS Objective as the authoritative work contract.** Flyd alone talks to George in chat; CoS coordinates execution, verification and recovery; domain leads and agents work behind CoS; the right-side Pelle graph is a read-only projection of real runs. A human decision is a rare, exact, source-linked wait on an Objective. Every accepted Objective produces a truthful, recoverable outcome—even if failed, short, blocked or unverified—and the right authorized chat surface must show it.

**Core design change:** implement a **recoverable report/decision commit protocol** at the Objective boundary. Do not merely lengthen notification dedupe or improve scheduler latency. A persisted Objective wait must survive before any optional outbound interruption; a report committed but not finalized must be repairable; a user answer must apply to the **exact displayed** decision and resume the same Objective once. Recorded, projected, rendered and read are different facts.

### Three architecture options, evaluated

| Option | Impact | Effort | Risk | Reversibility | Verdict |
| --- | --- | --- | --- | --- | --- |
| Just lengthen `NoticeBoard` dedupe and turn on wake flags | Removes some repeat noise and latency | Low | Critical crash, stale approval and missing delivery holes remain | High | Insufficient |
| Put every agent and user in a new durable ticket/inbox server | Could unify several workflows | Very high | Two authorities, new migration, auth and failure modes, more user admin | Low | Reject |
| **Harden Objective/report authority, project stable chat cards, add wake hints + recovery** | Highest real user impact: work cannot disappear silently | Medium–high | Distributed commit/replay boundary is subtle | High via source-fenced receipts, staged release | **Choose** |
| Unusual alternative: let every specialist keep an autonomous sub-ticket graph | Flexible for large swarms | High | Duplicated task state and impossible global accountability | Low | Reject; `Objective.plan` already handles dependency structure |

**What changes versus the draft:** (1) precise multi-store crash ordering and truth table, not “make it atomic”; (2) native CoS decisions distinguished from anonymous Claude tool notices; (3) event wakeup availability limits and cross-process protocol, not magical “instant”; (4) project/session/routing semantics that preserve #431; (5) risk-ranked crash and property tests, not a decorative 8×8; (6) delivery receipt semantics that are honest and privacy-safe; (7) a decoupled Google-prep safety lane so general reliability need not wait for Calendar authorization.

## 1. What the code actually does at the reviewed SHA

| Evidence | Confirmed behavior | Specific engineering implication |
| --- | --- | --- |
| `cli/src/command/cos/types.ts` and `cos/objectives.ts` | Locked per-Objective JSON files; `revision` increments on write, `briefRevision` tracks user corrections, `waitingOn`, `reportIds`, `pendingReport`, `finalOutcome` are already present. `openObjective` is deterministic only when its caller provides an idempotency key; hand-off already supplies one for chat turn/session. | Do not add ticket tables or a second state machine. Test chat-turn, standing, agenda and externally triggered intake keys separately. |
| `cli/src/command/cos/bridge.ts` | `projectFlydCosInbox()` is a read-only Objective projection. | Leave it read-only: no decisions, effects or mutable work status in the bridge. |
| `cli/src/command/cos/tick.ts` around `report()` | Reserves `pendingReport`, appends `cos.report`, may call `tell()/deliverDeferredAnswer()/recordEntourageChat()`, **then** writes `waitingOn/status/reportIds/finalOutcome`. | **P0 crash seam:** a notification, deferred answer or report may exist while Objective still lacks the wait/terminal state; recovery may misclassify a delivered or outstanding decision. |
| `cli/src/command/entourage/decisions.ts` | `decisionHandoverKey`, lease claims, `notifiedAt` and `pendingDecisionHandovers()` exist; coalescing is limited to narrow non-effectful preference cases. | Reuse exact-action identity and approval-safety checks. Never dedupe a send/spend/access approval by matching its words. |
| `cli/src/command/cos/steer.ts` | `decisionReceipts` and `flushPendingDecision` protect exact user replies to domain runs. `decisionSourceVersion` fences changes to returned worker content. | Reuse these as the user-answer outbox; verify simultaneous answers, timeout, changed recipient/permission and late run result. Do not make approval receipt dependent on UI text. |
| `cli/src/conversation-view/notices.ts` | `NoticeBoard` is process memory, retention 12h; identified attention repeats refresh only for 30m. After that an identical `sourceKey` may be issued as new. Anonymous permission prompts are intentionally **not** deduped on text. | CoS decisions must not use this as durable authority. For a trusted source-owned offer, enforce ring-once through the existing durable handover/delivery identity; leave anonymous tool permissions conservative. |
| `cli/src/command/scheduler.ts`, `work-change.ts`, `store.ts` and `cos/objectives.ts` | In-process EventEmitter wake hints are coalesced, and a 15s interval remains. Listener requires `FLYD_COS_BRIDGE=1` and `FLYD_COS_WAKE!=0`. Writes signal on domain status changes / some Objective attention transitions only, not all same-status material updates. | Extend coverage and test flags, but do **not** build another scheduler. Independent processes do not receive the EventEmitter; lost hints must be recovered from canonical store. |
| `cli/src/command/cos/tick.ts` `cosTick()` | A separate `ticking` boolean returns early for overlapping direct calls; `commandTick()` has its own `pendingRerun`. | Test races among direct `hand_off`/`cosTick` calls and scheduler wake. Pending events must not be dropped or make self-triggered hot loops. |
| `cli/src/conversation-view/flyd-source.ts` and `entourage-chat.ts` | Chat-origin answers follow a session/turn path (#431), while standing-responsibility chat outcomes use report-specific files and incomplete waits can be reprojected. Non-standing Objectives are not uniformly in that projection. | Do not produce two results for an origin turn. General/standing/agenda work needs an authorized stable chat projection even after the original session closes. |
| `cli/src/runtime/meeting-prep.ts` | One card per meeting key; `readMeetingPrepChat()` rejects **any** `activeProject`. The December 6 reliability plan separately found attempt-generation and retry reservation races. | Preserve per-meeting identity, remove overly broad project suppression safely, and fence stale attempts before expanding auto-research. |
| `cli/src/runtime/delivered.ts` | Notification-delivery attempts are durable but `shown/briefed` describe transport/briefing semantics, not independently proven browser/mobile rendering. | Separate projection/render receipts. Never label a background fetch or successful notification “George saw it.” |
| `cli/src/mobile/entry.ts` | Mobile has its own local canonical home; a different hosted mobile instance cannot read the Mac's Objective files by assumption. | A remote phone needs an explicitly authorized canonical-owner path. Until proven: “unverified/unconnected,” not delivered. |
| PR [#431](https://github.com/GeorgeGally/flyd/pull/431) | Merged fix for chat-owned work returning to its own turn and avoiding some silent stalls. | Regression-protect this behavior before touching CoS delivery. Source merge does **not** demonstrate installed-client success. |

**This is a source audit, not a test run, Mac install or proof of actual OAuth/client configuration.** Baseline notification frequency, event latency, complete outcome counts and true mobile authority topology are **unknown** until measured. The #431 PR description reports a historical silent-delivery problem, but its counts are not a current post-release measurement.

## 2. Non-negotiable correctness invariants

**I1 — Work authority.** Only the existing Objective/plan/run/source stores own user intent, status, permission, durable execution and verified outcome. The shared inbox, graph, notices and client views cannot advance work or grant permission.

**I2 — Accept once, execute safely.** A replay of one accepted chat turn or standing/source request resolves to the same Objective. Domain dispatch uses the existing deterministic request ID and rechecks external receipts before retrying an ambiguous side effect. “Exactly once” cannot be promised for arbitrary external providers; use downstream idempotency or hold as `unknown` until independently reconciled.

**I3 — Human wait before alert.** A user-only decision exists as an authorized, source-linked durable intent **before** any outbound notification or ephemeral card. A crash at any boundary leaves an inspectable wait or explicitly recoverable pending state. A missing user session cannot erase the ask.

**I4 — Exact-action identity.** An approval is bound to Objective + immutable offer/report ID + current `briefRevision` + actual run/source version + effect/recipient/scope + source-authorization generation. Never infer an action from unchanged wording. A stale, withdrawn, erased or foreign-client offer is non-executable.

**I5 — Stay put, ring sparingly.** One current chat ask per distinct open offer; updates keep a stable presentation key. One attention attempt per unchanged trusted source-owned offer (subject to external provider acknowledgement limits), no 30-minute/12-hour re-ring for the same unanswered decision. Materially revised urgency may be re-triaged; never manufacture recurring reminders. Anonymous independent permission prompts remain distinct.

**I6 — Source changes wake, source state decides.** Wake hints are published only **after** durable writes and never contain executable payload. CoS re-reads canonical state; signal loss or process downtime is covered by the 15s reconciliation interval while Core is running and by startup reconciliation on restart.

**I7 — No hidden terminal result.** Every accepted Objective reaches a truthful work state or explicit recoverable/terminal blocker and projects a result to an authorized Flyd chat surface, including failed/short/unverified. Ordinary chat work concludes in the originating turn; unattended work gets one stable quiet card. “Done in Objective” is not “delivered.”

**I8 — Honest delivery.** Record separately: work terminal, presentation revision committed, authorized client rendered. Render ACK is not human read/approval; server-sent, browser fetched, notification requested and local file created are **not** render ACKs. No cross-host claim without a proven authorized owner transport.

**I9 — Revocation wins.** Cancel, permission revoke/epoch change, standing remit pause/revoke, source erase or material reschedule invalidates every linked actionable offer, derived message, pending worker write and late ACK. No old card or provider response may resurrect source content.

**I10 — User is not the operator.** CoS first resolves internal implementation/retry/coordination calls itself or asks Flyd for source-grounded context. The only user interruptions are material final deliverables, genuine user-only decisions, unrecoverable blockers, credentials or irreversible actions under the existing `reachesGeorge` rules. Routine status and PR bookkeeping stay backstage.

## 3. Precise identity and presentation contract

Use existing types/fields unless a failing test demonstrates one additional receipt field is necessary. **Do not add a parallel `ticketStatus`.**

| Identity | Derivation | Owns | Reuse / invalidation |
| --- | --- | --- | --- |
| Objective | `Objective.id` from accepted turn / standing acceptance / source event idempotency key | Work, plan, status | Same request replay = same id; materially new user request = new id |
| Run attempt | `objectiveId + plan key + attempt` (existing dispatch/request key) | Execution | External receipt reconciliation before any retry |
| Report | `cos.report.id` + Objective ID + desired status/brief/source version | Evidence/outcome | At most one committed report ID per actual revision |
| Human offer | Existing `decisionHandoverKey` plus exact `waitingOn.reportId` / run source version / effect target | Actionable question | Same offer refreshes; changed target/version = new offer, old one invalid |
| Chat presentation | Originating `sessionId/turnId` for `answerTurn`; `objective:<id>` for unattended; `meeting-prep:<sourceKey>` for Google attempts | UI representation **only** | Content updates by source/material revision; no duplicate final reply |
| Render receipt | `presentationKey + presentationRevision + authorized client/session + canonical owner` | Evidence of observed rendering | Old revision, withdrawn source, other owner or forged session rejected |
| Push/attention attempt | Exact offer ID + material attention revision | Interruption budget | Not reset by UI TTL, reconnect, repeated scheduler tick or rewritten copy |

**Material presentation revision** is derived from the current user-authorized source/brief revision, terminal outcome/report or waiting offer, source-epoch/erasure fence and destination scope. Claim heartbeats and internal scheduler noise **must not** alter it. A normal Objective may have several *separate* approvals over its lifetime; do not force unrelated approvals into one button or share consent across targets.

**Delivery routing:** (a) chat-origin `answerTurn` -> original user turn, even after long execution/restart; (b) other chat-origin work -> originating conversation where still valid, else a permitted Flyd general-chat continuation with source links; (c) standing responsibilities -> existing entitlement/session projection, with safe general-chat fallback; (d) agenda/Google -> one source-owned general-chat card with project-aware authorization; (e) project-private material -> never appear in unrelated project chat. A global calendar card may be visible while a project is active **only when permission/scope allows**.

## 4. P0 transaction design — commit intent before saying anything

### Current defect to reproduce

`cos/tick.ts report()` currently writes a lease and `cos.report`, performs user-facing side effects, and only later writes the Objective's `waitingOn`/`status`/`reportIds`. A crash after an answer/notification can strand the decision or create a later duplicate delivery. `recordEntourageChat()` is keyed by report ID but not a substitute for canonical state; `deliverDeferredAnswer()` is another independently committed surface.

### Proposed recoverable write protocol

Do **not** pretend the Objective JSON file, event store, deferred-answer file and notification transport form one ACID transaction. Instead use canonical **intent → idempotent side effects → settlement**, and make reconciliation testable.

1. **Validate and reserve under Objective lock.** Re-read source, `briefRevision`, current status, source grant epoch, entitlement and actual run state; CAS the same immutable report/offer identity. Extend existing `pendingReport` **only as needed** with a minimal, bounded proposed transition: `reportId`, current `briefRevision`, expected source version/epoch, desired terminal/wait state, exact scope/destination, claim lease. Do not persist a second task body or duplicate sensitive report text.
2. **Write canonical actionable intent before notifying.** For a user-only decision, ensure an authenticated, source-valid projection can derive a **pending actionable wait** from this persisted intent only when its corresponding report evidence exists. Either promote `waitingOn` in the same locked Objective write after the evidence is durable, or define a pending-intent projection that reconciles before allowing a click. Never show an actionable button for a report whose source/consent/plan validity cannot be proved.
3. **Commit the immutable `cos.report`** using its existing idempotency key. This store write may independently crash. Reconcile the cases “intent but no report,” “report but Objective not finalized,” “report and Objective finalized but no presentation,” and “presentation but no transport/render ACK.” Exactly one logical outcome/offer survives all cases.
4. **Project from current source, not from notification success.** Origin-turn deferred answer / standing chat / unattended chat / meeting card must use a stable key; projection write is idempotent and rebuildable. If a presentation must be stored, its metadata links the current Objective and report, and it is invalid unless authorization still holds.
5. **Optional attention once.** Check `reachesGeorge`, decision handover receipts and a source-linked attention-attempt claim. A crash after a third-party push but before acknowledgement is intrinsically ambiguous: do not claim exactly-once physical ringing. Prefer **no automatic repeat push** when ambiguous; the persistent chat ask remains available. If a delivery provider offers a real idempotency token, use it.
6. **Finalize by compare-and-swap.** Once durable report/projection commit is established, update `waitingOn/status/reportIds/finalOutcome` only if the expected revision, source and pending-intent token still match. An older worker/reporter cannot overwrite a newer correction/cancel. Discard or quarantine stale intent, never resurrect permission.
7. **Startup + each CoS tick reconcile** incomplete intents, existing reports and actual worker receipts before new dispatch. No LLM is needed for deterministic reconciliation. If evidence is missing or source erased, settle to honest unresolved/cancelled/unknown—never silently “done” and never blindly perform an external effect again.
8. **Preserve #431 semantics.** When `answerTurn` is true, the exact user-turn answer is the one closing answer. A recovering terminal report must not add a second unsolicited card or overwrite a newer reply.

**Required crash cut points** (each real forced process termination and restart, not just a function throw): before intent write; after intent; before/after report append; before/after projection; before/after notification attempt; before/after terminal Objective CAS; after an external side effect before its receipt; after client fetch before actual render; after revoke before delayed worker response. Count attempts, approved effects, report IDs, current cards, alerts and receipts. At every point, the same current Objective remains accountable.

**Acceptance gate A:** a user-only offer is always durable or safely recoverable before delivery; one valid reply resumes precisely the same Objective; a terminal report never disappears; a crash cannot turn stale permission into a live action. Negative evidence is a failing gate, not a warning.

## 5. P0 exact decisions that stay put

**Likely files:** `cos/tick.ts`, `cos/types.ts`, `cos/steer.ts`, `entourage/decisions.ts`, `conversation-view/entourage-chat.ts`, `flyd-source.ts`, existing decision action routes and tests.

- Source of truth is Objective `waitingOn`/reconstructible pending intent; source-authorized report and decision receipts determine whether a card is current. **One stable card per current exact offer**, not one card per repeated notice. Keep report/offer identity stable while supporting evidence updates.
- First gate: is this truly George's decision? CoS should resolve ordinary technical and internal calls, use user-authored constraints and optional #422 context consultation, and exhaust permitted recovery. Neither an LLM opinion nor a model-generated “yes” grants send/pay/delete/permission.
- Reuse `decisionHandoverKey` for the restricted preference-sharing cases; external recipient, spend, credential, personal-choice, deletion and irreversible approvals stay Objective/target specific. A revised recipient creates a **new** offer even with identical text.
- Ask once. Preserve the same pending card across 30m, 12h, Core restart, session closure and reconnect; **do not use `NoticeBoard` memory or TTL to decide whether to push again**. If source had no trusted identity (e.g. an anonymous third-party Claude hook), treat it as separate ephemeral notice until sender can supply a stable `notice_id/report_id`. Never merge external approvals by text.
- Actions carry exact Objective + offer/report + `briefRevision` + source version + scope/recipient + current authorization. Reject a stale clicked button, copied link, replayed POST or late typed answer. Refresh the safe current offer without transferring the old approval.
- Implement typed choices and natural-language reply through existing `tell_work/steer`/decision receipts, including two concurrent client submissions. Under the Objective lock claim the exact decision once; write the response outbox, then deliver idempotently to the original run. If send fails, retain the outbox and ask no new question.
- Once the answer is accepted, settle the exact offer and wake CoS. If one answer legitimately applies to two *non-effectful* shared preferences, each peer must revalidate its own state before adopting it; action-bearing work is never bulk approved.
- Cancel, supersession, revoked remit, erased source and terminal outcome withdraw actionable controls and any queued attention attempt. Preserve only allowed opaque tombstones/receipt metadata.
- Keep distinct semantics: **available in chat**, **attention requested**, **client rendered**, **user answered**. “Notified” cannot stand in for “answered” or “seen.”

**Acceptance gate B:** same exact ask is actionable after offline/restart without re-ringing; different identical-looking permissions remain separate; stale/foreign/erased actions have zero effects; valid answer continues the original Objective and dependencies exactly once.

## 6. P0 event-driven continuation without another scheduler

**Likely files:** `command/scheduler.ts`, `command/work-change.ts`, `command/store.ts`, `command/cos/objectives.ts`, relevant domain/job completion adapters, `cos/tick.ts`. Reuse `FLYD_COS_BRIDGE` / `FLYD_COS_WAKE`; verify installed configuration before changing defaults.

1. **Instrument current behavior first.** A same-process Objective intake already calls `cosTick()` directly; the scheduler also listens for local changes under flags. Measure durable write→CoS pass and identify actual slow paths; do not call every dispatch a 15s wait.
2. **Classify meaningful changes** after durable writes: accepted Objective, current wait created/answered/withdrawn, domain accepted/completed/failed/needs-decision, same-status **material** result/report revision, verified final result, correction/priority change, cancel, source grant/erasure fence, uncertain handoff resolved. Do not wake on heartbeat, lock claim, last-seen field, cosmetic UI/projection write or another wake.
3. **Coalesced scheduling and fairness.** Request one queued follow-up if an event arrives during a tick; preserve the existing 15s reconciliation. Test direct `cosTick()` calls racing scheduler `commandTick()` (two independent running guards). Avoid self-generated infinite wake loops and avoid starving the next Objective in a busy burst. Never run a model for an idle tick solely to consume a hint.
4. **Cross-process hints, not a bus.** Local `EventEmitter` does not cross a process boundary. Prefer an already-authenticated Core wake endpoint/IPC if present **after confirming** its auth and availability; otherwise use a bounded directory/`fs.watch`-style parent-directory hint on canonical state changes. The watcher must re-read canonical JSON, not trust filenames or event payloads; recover dropped/merged/rename events through 15s sweep. No external port, remote notification queue, executable file payload, new background daemon, or “exactly once” event claim.
5. **Downtime truth.** “Immediately” means when a healthy authorized canonical Core is running and receives a hint. No guarantee while Mac/Core sleeps, host is disconnected, or mobile is a different owner. On startup, reconcile everything first; don't fabricate a completed wake SLA for downtime.
6. **Observability.** Record only safe counters/timing: hint received, scheduler pass started, Objective materially advanced, idle pass, deduped hint, fallback sweep, unhandled error. No personal report text, calendar titles or credentials.

**Design target, not measured:** under idle local Core, ≥95% of relevant in-process persisted events begin CoS reconciliation within 1 second; with an installed healthy cross-process transport, aim for ≤2 seconds p95. The 15s reconciliation is the failure recovery target **only while Core is running and unblocked**. Model completion is not part of wake latency. If wake causes idle LLM spend, starvation or a feedback loop, **stop rollout**.

**Acceptance gate C:** worker completion wakes without waiting for poll in healthy local and independent-process fixtures; signal loss and restart are eventually recovered; no double dispatch, no livelock, no material increase in idle model spend.

## 7. P0 universal visible delivery (not another inbox)

**Likely files:** `cos/tick.ts`, `conversation-view/flyd-source.ts`, `entourage-chat.ts`, `runtime/meeting-prep.ts`, `conversation-view/deferred-answer.ts`, `runtime/delivered.ts`, browser/Mac view render code, `mobile/server.ts` and `mobile/entry.ts`.

**Conversation is the only place Flyd addresses George.** Keep one original-turn answer for chat-origin Objective (#431), one quiet source-backed card for unattended/standing/meeting outcomes, and one current card for each distinct real human-only offer. No new Tickets page, admin inbox, notification tray or second agent chat. The graph is read-only and must show real Objective/run states.

**Presentation sequence:** accepted -> progress/status (optional, no ring) -> current user-only offer *if required* -> verified/short/unverified/failed/blocked/cancelled answer as appropriate. An internal work terminal state and actual result delivery are separate. A failed research attempt should be visible and actionable, not a fictional success; keep the original attempt/card ID on retry.

**Project/session isolation:** use explicit source authority and originating scope. The current unconditional `activeProject` rejection for meeting cards is too broad, but removing it globally without scoping is a privacy leak. Test general meeting while project A is open, project A-only request while project B is open, multiple windows, and missing originating session. The current source must authorize the exact destination on **every** replay and response.

**Render receipt, scoped and modest:**

- Persist the latest committed projection identity/revision without duplicating raw content in a new store; the source remains authority.
- Client acknowledges only after a genuine render of that specific current card/message **in an authenticated intended client/session**. Treat a background fetch, server HTTP 200, hidden/offscreen preload, notification push or optimistic DOM-ready state as *not* rendered.
- ACK API verifies authenticated client, authorized session/project, canonical owner, source revision and source grant/erasure fence. Duplicate ACKs for the same revision are idempotent; old revisions and revoked sources are rejected.
- An instrumented client render is **evidence from the legitimate client**, not cryptographic proof that a human looked, read or understood. Do not call it a read receipt.
- Device disconnected? Outcome remains **projected but unobserved**; replay current safe revision when client returns, with no duplicate Objective work and no repeat push. Record `terminalAt`, `projectionCommittedAt` and per-client `renderedAt` as distinct derived timing facts.
- Remote mobile: prove an explicitly authenticated, authorized shared canonical-owner transport. `mobile/entry.ts` currently uses its own local home; two separate `~/.flyd` directories are not sync. If no shared-owner path is installed, show “mobile delivery unverified/unavailable” in diagnostics—not a false cross-host success.

**Acceptance gate D:** real and controlled failed Objective results appear in the correct installed desktop chat (with active project), survive offline/restart, update in place, produce accurate render ACKs, do not leak across projects, and cannot be restored after erasure. Mobile is either **verified against the same canonical source** or explicitly unverified; a synthetic mobile screenshot is not live mobile acceptance.

## 8. P1 universal accountability and agent-to-agent recovery

**Likely files:** existing `cos/tick.ts` `watch()/advance()/close()`, `cos/dispatch.ts`, `cos/plan.ts`, `command/run-state.ts`, `runtime/background-jobs.ts`, `conversation-view/organisation.ts`, and selected lead/domain adapters.

- #431 improved the historical “asked CoS, no answer” behavior and added a shared watchdog. **Regression-test it, don't add another watchdog.** Before changing its time windows, inspect accepted Objective types, long legitimate coding jobs and existing `ongoing/parked` exemptions.
- Reconcile original intent, last real worker receipt, checker result, failed provider/tool response, any outgoing side-effect identity, and current source grant on each recovery pass. Respect existing deterministic request IDs and handoff leases. A timeout is not proof an outward action failed; ambiguous effects stay **unknown** pending reconciliation.
- Exhaust CoS-owned options (reattempt safe pure work, alternative evidence/source under existing authorization, escalate internally) before human attention. Inability to prove a third-party effect is a truthful blocker, not permission to repeat it.
- Never let a swallowed per-Objective error cause infinite silent work. Persist *safe* error category, failing stage and first/last failure time if evidence shows current logs/watchdog can't recover. Bounded backoff and an explicit outcome are better than repeated busy retries. Don't record exception bodies containing private data.
- Show final outcome grades distinctly: verified; short/partial; unverified/unknown; accepted-as-is; failed/blocked; cancelled/superseded. `finalOutcome` and report evidence stay authoritative; screen cannot relabel failure as done.
- The Pelle graph reflects current Objective/PlannedRun/domain receipts, including a real stop, unconfirmed dispatch or verifier wait. No invented agent roster or fake completed nodes.
- For standing entourage responsibilities, apply the same human-decision/delivery rules to accepted work; standing ownership is not a blanket external-spend/send authorization.
- Keep deadline semantics honest: meeting expiry is a deadline; an ordinary Objective needs an agreed deadline if one is to be measured. Work that is legitimately ongoing must not be incorrectly marked failed merely because it spans a day.

**Acceptance gate E:** for each coding, creative, knowledge, life, agenda and entourage route, inject intake/dispatch/worker/checker/report faults; every accepted Objective advances, remains legitimately awaiting user-only input, or becomes an explicit truthful recoverable/terminal outcome; no silent “working” forever and no unsupported duplicate outward effect.

## 9. Parallel P0 safety lane — Google attempts, source epochs and erasure

This lane is **independent of generic Objective ask/wake/delivery development**, but is a release blocker for *widening automatic Google meeting research*. It is inherited from the [6 Dec durable-completion plan](2026-12-06-flyd-durable-completion-visible-delivery.md), not a request for a second Calendar system.

1. In `runtime/meeting-prep.ts`, reserve retries atomically against expected source revision and prior attempt generation. Two concurrent retries of the same prior generation join one attempt, Objective and chargeable provider call.
2. Fence `background-jobs.ts` and every result/report write using the immutable attempt generation **and** source-grant epoch, not just a boolean still-granted consent. Revoke→regrant with same event revision cannot revive an older worker.
3. Persist a deterministic handoff-pending link from source attempt to Objective before dispatch; reconcile after crash at each write boundary. Never use stale attempt state to create a second Objective or bill twice.
4. Source erasure/cancel/supersession retracts sibling attempts, correlated Objective/domain jobs, `cos.report`, derived chat card, render receipts and delayed result. Do not silently retain unauthorized content in a metrics/event projection.
5. Verify recurring-instance and reschedule identity against Google semantics. Nonrecurring event identity must not change merely because its start time moved; private/ambiguous event details must never be sent to public research.
6. Reconfirm user-approved read-only Google Calendar scope and **separate public-research egress consent** before any real live probe. No credential, OAuth permission or new provider budget is automatically authorized by this plan.
7. Each attempted eligible meeting produces a stable `preparing→ready/partial/failed/unknown` card, even when research fails. Missing account produces one account-level setup notice, not invented meeting records.

**Safety gate G:** independent-process concurrent retries; crash-injection per write; revoke/regrant; reschedule/cancel; erasure/restart/replay; unknown spend; one real eligible consented Google event with sourced ready/partial plus controlled failure. Until these pass, keep new automated meeting expansion disabled without blocking generic CoS reliability changes.

## 10. Adversarial tests — executable 8×8, plus kill-point probes

Use a deterministic fake clock, isolated canonical stores, independent subprocess writers, fake FirstMate/domain executors, fake idempotent/non-idempotent providers, instrumented authenticated browser/Mac/mobile clients, and controlled fault injection at specific persistent boundaries. Every test cell must record the *expected and observed* Objective ID/revisions/status, report/offer/card identity, external-effect count, attention count and client ACK outcome. Emit redacted evidence traces only. Make 64 tests meaningful, not just passing table descriptions.

| Lifecycle \\ Fault | Parallel writers | Process killed | Lost hint | Stale result | Source revoked | Client offline | Other project | Other/mobile owner |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Accept | One id | Intake replay | Poll sees accepted | Old brief ignored | Unauthorized intake blocked | Intent persists | Origin scope retained | No phantom remote intake |
| 2. Dispatch | One external request | Receipt reconciliation | Poll dispatches | Stale dispatch rejected | No forbidden effect | Display independent | No cross-project effect | Owner-guarded dispatch |
| 3. Worker settles | One run result | Durable receipt recovered | Prompt CoS continuation | Older response fenced | Late write refused | Progress persists | Correct run owner | No remote fake completion |
| 4. Verify/report | One report ID | Intent/report repaired | Poll verifies | Latest evidence checked | Withdraw evidence | Current terminal state kept | Authorized evidence only | Owner provenance required |
| 5. Human offer | One active exact offer | Reproject after restart | Poll finds wait | Supersede old offer | Withdraw ask | Wait remains available | Correct chat only | No foreign actionable copy |
| 6. Human answer | One accepted answer | Outbox replay | Poll resumes | Stale click rejected | No effect permitted | Offline reply revalidated | Scope/target checked | Foreign session rejected |
| 7. Chat projection | One stable current card | Rebuild from source | Sweep projects | Latest revision wins | Erased content absent | Reconnect replay | No project leakage | Explicit authority topology |
| 8. Render ACK | Idempotent ACK | Repeat-safe receipt | Poll not evidence of render | Old ACK rejected | Revoked ACK rejected | No hidden ACK | Session authorization checked | Canonical owner proven |

### Must-have scenario traces beyond the grid

1. **Report-first crash:** record `cos.report`; kill before Objective `waitingOn`; recover one action-ready current ask, not two notifications.
2. **Pending-intent-first crash:** kill before `cos.report`; recover or truthfully fail without displaying a ghost approval.
3. **Acknowledgement race:** actual source-owned ask notified, process dies before notification outcome; persistent card survives, optional ring does not automatically repeat.
4. **Double tap:** desktop and phone submit different answers to same exact offer; one CAS winner, other safe stale result.
5. **Same text, different target:** two approvals for two recipients remain distinct.
6. **Answer outbox crash:** Objective accepted user answer; worker message delivery uncertain; reconcile before retry.
7. **Worker completes during running CoS pass:** follow-up pass is not lost; no hot tick loop.
8. **Cross-process rename:** independent writer updates run with same status/new result; Core wakes when healthy, else sweep repairs.
9. **Permissions race:** revoke and regrant same source, same meeting revision, worker from prior epoch returns; no write or card resurrection.
10. **Conversation routing:** ordinary #431 question gets one closure answer in its own turn, not an unsolicited generic card.
11. **Active project:** general meeting card appears when allowed; project B content never appears in A.
12. **Remote host:** Mac has report, iPhone host does not share authority; no fabricated delivered or ACK claim.
13. **Render honesty:** background fetch/hidden view yields no `renderedAt`; foreground actual render of exact revision does; stale/forged ACK rejected.
14. **Reconciliation at scale:** dozens of Objectives change together; bounded passes, fair progress, no duplicate paid operations, idle model spend unchanged.
15. **Rollback:** disable new projections during pending decision; canonical wait remains; re-enable produces one current card with no re-ring.
16. **Failure outcome:** provider/checker/worker error becomes an explicit short/blocked/failed chat answer within the existing watchdog policy; no silent indefinite Objective.

**Proof ladder:** focused units and fault harness → full `cd cli && npm run lint && npm run build && npm test` → independent-process chaos tests → desktop browser/render checks → exact-head GitHub CI → post-merge CI → installed Mac/Core pull, build and restart → source-authorized live Google/provider checks → intended iPhone against verified canonical owner. A passing CI or mocked screenshot **never** substitutes for installed-client evidence.

## 11. Implementation PRs, dependencies and ownership

**Single-flight code owner for `cos/tick.ts`:** do not merge competing lifecycle patches in parallel; reconcile open #422 first. Keep all subsequent small changes on current main and run tests on the **merged tree**, not just the feature branch.

| PR | Implementation and specific files | Must pass before merge |
| --- | --- | --- |
| **R0 — Baseline and failing proofs** | Source refresh, map all Objective origin/routing paths; fault injection, historical #431 fixture, inspect #422 and current installed flag state; no production behavior | Reproduce report/decision crash seam and sessionless/notice/wake cases with redacted traces |
| **R1 — Recoverable report commit** | `cos/tick.ts`, `cos/types.ts`, `objectives.ts`, `cos/report`/event store; minimal intent/claim + startup/tick reconciler; guarded Objective CAS | All report cut-points, erasure fencing, same Objective/report ID, no ghost button, no duplicate effect |
| **R2 — Durable exact human asks** | `entourage/decisions.ts`, `cos/steer.ts`, existing chat offer projection/action route; trusted source-linked attention receipt; optional `notices.ts` adapter fix | Identical-text different-target, 12h/restart, snooze/cancel, concurrent reply, exact offer retry/no repeat ring |
| **R3 — Event wake completeness** | `command/scheduler.ts`, `work-change.ts`, `store.ts`, `cos/objectives.ts`, domain result adapters and CoS overlap handling; local IPC/watch hint only if needed | Measured same-process/multiprocess latency, lost hint, no feedback loops, 15s recovery |
| **R4 — Universal conversation delivery** | `flyd-source.ts`, `entourage-chat.ts`, deferred-answer, meeting projection routing, browser/Swift render instrument, scoped ACK; mobile only with owner evidence | #431 ordinary chat success/failure, one stable unattended/standing/meeting card, project privacy, restart, honest render |
| **R5 — All-domain accountability / proof** | Existing `watch/advance/close`, graph, final reports, 64-cell matrix, release receipt | Every domain outcome truthful, rollback rehearsal, full tests, installed Mac acceptance |
| **G lane — Google source safety** | `meeting-prep.ts`, `background-jobs.ts`, grant epoch, source-linked dispatch/erasure | Prerequisite for expanding automatic meeting preparation; may proceed in parallel with R1–R4 |

**Each PR must contain:** (a) failing test captured before implementation, (b) smallest source-level fix, (c) focused tests and explicit negatives, (d) reviewed compatibility with #422/#431 and both 6 Dec plans, (e) no-new-authority and privacy/erasure analysis, (f) exact SHA and verification receipt. Do not mark one PR “done” because a model says it wrote code.

## 12. Rollout, safety and measurable success

- **Shadow comparison first:** derive the proposed current cards/asks from real authorized Objectives without sending notifications, dispatching new work, calling paid models or granting additional permissions. Compare with old projections on isolated/staged data.
- **Feature gates:** preserve existing `FLYD_COS_BRIDGE`, `FLYD_COS_WAKE` and `FLYD_COS=0` recovery path. Add at most one narrowly scoped presentation rollout gate if necessary. Turning on a wake gate is **not** new consent for Google, external research, messages, payment or deletion.
- **Rollback:** feature off must leave accepted Objectives, pending user waits, source epochs, tombstones, pending delivery and exact response receipts intact; the 15s polling/known chat path keeps truth accessible. Test rollback while a report is pending and while a device is offline.
- **Audit metrics (no source content):** accepted Objectives (denominator), verified/short/unverified/failed/cancelled counts, legitimate waiting-on-human, terminal-but-unprojected, projected-but-unrendered, duplicate offers/rings/effects, wake latency median/p95, fallback reconciliation share, manual chases, source-erasure regressions, authorized actual provider spend where available.
- **Primary user metric:** accepted Objectives receiving a truthful evidence-backed outcome **and** authorized client-rendered chat delivery without a manual chase, divided by **all accepted Objectives in a measured cohort**. Show separately unfinished work and user-only waits, and separate deadline-bound work from Objectives without an agreed deadline. Do not exclude failures or count a notification as a rendered result.
- **Hard stop:** stale approval applied, recipient/scope approvals merged, duplicate outward effect from replay, erased source revived, pending decision vanished, cross-project leak, hidden-client ACK, false remote mobile delivery, or wake loop causing autonomous paid work.
- **Installed release receipt:** integrated main SHA, exact-head and post-merge CI, commands actually run, focused CoS/decision/notices/scheduler/meeting/erasure/browser/mobile tests, `flyd council memory-audit`, `flyd council status`, installed Mac pull/rebuild/Core restart proof, one real success and controlled failure in Flyd chat, live consent status, provider coverage and spend uncertainty, real mobile canonical-owner route or explicit “unverified,” and a witnessed rollback/re-enable probe. Never claim actual iPhone delivery or Google OAuth from repository source.

### What an expert could still object to

- **“You cannot make multiple file stores atomic.”** Correct. R1 is explicitly an idempotent intent/report/settlement protocol with CAS and recovery; no magical cross-file transaction is claimed.
- **“At-most-once push and guaranteed push delivery conflict after a crash.”** Correct. Prefer a durable, replayable actionable chat card. Treat an ambiguous push as an attempt, not reason to ring repeatedly; explicit user attention remains a policy decision.
- **“`fs.watch` isn't a queue.”** Correct. It is an optional accelerant; canonical state, startup reconciliation and existing 15s poll are authoritative. An absent Core is not “instantly waking.”
- **“Client ACK cannot prove a human read.”** Correct. It is best-effort authenticated client-render telemetry, never a read receipt or authorization.
- **“The 8×8 is performative.”** It would be unless every cell is executable, asserted and traced; the 16 kill-point/product scenarios above are mandatory and prioritized over filling a green spreadsheet.
- **“Making all failures visible will spam the user.”** Separate quiet **persistent chat outcome** from **interruptive push**. Report useful terminal truth; backstage technical noise remains backstage.
- **“Google source P0 may hold up everything.”** Not if the G lane safely gates only automated meeting research expansion; general Objective reliability can ship independently.

## Definition of done

1. One Objective authority, no new ticket system, task ledger, always-on agent roster or operator dashboard.
2. Source-valid human waits are recoverable **before** any push; one current actionable card and exact reply, no repeated unchanged ring or stale effect.
3. Healthy Core responds promptly to persisted relevant changes; missed hints and restarts reconcile; no idle paid churn.
4. Every accepted Objective has a truthful visible outcome or legitimate pending user-only wait, with #431 chat-turn closure intact.
5. Correct scoped result/card updates in place, with actual authorized render evidence separate from terminal report and push; remote mobile unsupported topology is openly unverified.
6. Consent/erasure and outward-effect idempotency survive all injected failures; Pelle graph cannot invent progress.
7. Full source/fault, CI, integrated-tree, installed Mac and applicable live-provider acceptance is documented. Anything not actually tested stays **unverified**.

## THE ONE THING TO DO NEXT

**Start R0/R1 with the failing real crash test:** create one Objective that needs George's decision; commit `cos.report`; kill Core before `waitingOn`/chat projection finishes; restart; see exactly one correct actionable offer in Flyd chat; answer that exact offer; observe the **same** Objective resume and finish with exactly one correct visible result and no duplicate external action. That test is the highest-value proof that Flyd can carry work without George managing it.

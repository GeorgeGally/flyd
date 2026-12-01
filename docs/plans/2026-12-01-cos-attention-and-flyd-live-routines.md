# CoS attention and Flyd live routines

Implementation plan · 1 December 2026 · Source baseline `b3d54b8b`

## Goal

George can hand off a design change, leave it alone, and come back to one useful preview. If he asks for another pass, the right team receives his words about the version he saw. Separately, he can keep a recurring personal question and reopen a current answer without starting another task.

Start with the design replay. It can expose a misplaced interruption, a missing result or a misrouted answer before production behavior changes. The first product experiment is a saved view of George’s confirmed to-dos due today. The two can ship independently.

## Product contract and ownership

| Decision | Owner | Observable behavior |
| --- | --- | --- |
| Who can move delegated work now? | Chief of Staff, using facts supplied by the domain boss | A running check, owed worker reply or internal review stays backstage. A genuine choice names what is needed from George. |
| When and where should George hear it? | Flyd, through its existing delivery and attention paths | The result returns to the originating conversation where supported. Quiet hours, snoozes and prior delivery still apply. Asking for status can produce an answer while automatic progress stays quiet. |
| What did George choose? | Flyd captures the displayed offer. CoS validates it and routes the decision to its owner. | A changed option, target or preview cannot inherit an earlier click. A free-text question can seek clarification without approving an effect. |
| What should a kept personal question show? | Flyd’s routine and source owners | Opening a kept view reads the current authorized source. CoS participates only if George separately asks for delegated work. |

Domain bosses continue to own execution and its evidence. The design team produces the preview. The CoS checks the outcome against the brief. Flyd presents it in its own voice. The Mac adapter renders and captures input. Routine reads belong to the TypeScript runtime.

## Track A · Make delegated work need less supervision

### U1. Replay one design exchange from George’s side

Extend the existing coding journey in `cli/src/command/__tests__/cos-end-to-end.test.ts` with a sibling design scenario. Reuse the isolated store, controlled clock and injected transports. Drive the production projection, card response route and deferred delivery reader for the one cross-surface test. Stub the design producer, external services and model judgments. Use a real, local fixture preview with distinguishable revisions and a second, unrelated objective open.

| Step | What the fixture does | What must be true |
| --- | --- | --- |
| Hand off | Submit “Make the homepage header easier to read on a phone” from conversation A. | One objective, one design dispatch, original wording and return address retained. Conversation B receives nothing. |
| Wait | Advance the clock through active work, an internal review and a repeated status update. | The relevant owner still has work to do. Zero unsolicited requests for George. An explicit status query accurately describes the wait. |
| Review | The design team returns preview A with an actual choice before completion. Replay the same result and restart Core against the same test state. | One actionable offer. The preview opens the intended version. Reading it does not accept it. |
| Revise | George replies “Keep the larger type, give the logo more room” on that preview. | Exactly one correction reaches the intended objective and run with the words and preview reference intact. The unrelated objective receives nothing. |
| Finish | The team returns preview B. Close and reopen the conversation, then redeliver the final report. | The latest preview is available once at its originating turn. A replacement or follow-up is distinguishable from a duplicate. The final report records what was verified. |

Run the baseline first and record where the real path stops. The existing CoS test already exercises quiet progress and duplicate replies. The extra coverage is the rendered design offer, its revision, the real reply path and what the originating conversation can reopen. If a final design result uses a card instead of an answer-turn receipt, exercise its actual route. The current deferred-answer payload carries plain text. Verify the preview resolves through the supported result path before proposing a payload change. Keep post-completion requests separate from corrections to active work; a new round after closure can link back to the finished result.

### U2. Resolve “whose turn?” from existing objective facts

Use U1 failures to choose the smallest change in `cli/src/command/cos/tick.ts` and its existing operational judgment, report and scheduler paths. In particular, trace `settle`, `attend`, `report`, `waitingOn` and the delivery state. Preserve domain-level supervision and the durable report identity. Keep a green path as coverage.

| Evidence at the moment of review | CoS response | Flyd behavior |
| --- | --- | --- |
| Boss reports a live check, a queued internal review or an outstanding worker response | Leave ownership with that boss. Reconcile on the existing tick. | Stay quiet. |
| Status is old or the boss cannot be reached | Obtain a fresh reading where supported, or explicitly retain uncertainty. Use the existing bounded recovery path. | Surface uncertainty on request. Interrupt only when a specific human action can unblock progress or an existing policy requires notice. |
| A current decision, consent or device action belongs to George | Record the question, choices and target on the objective. Preserve an existing valid wait across duplicate or older events. | Apply the usual attention policy. Keep the choice accessible when a notification is held. |
| A usable result arrives | Check the evidence and record the outcome and its origin. | Present it once. A transport receipt alone cannot establish that a preview opened or the work succeeded. |

Time passing can justify checking on work. It cannot establish who owes the next move. Preserve unknown-effect handling, explicit retry authority, time-critical notices and cancellation. Reconcile gaps in freshness or artefact verification with TRUST-01 and TRUST-04 in the existing [CoS reliability plan](2026-11-24-multica-inspired-cos-reliability-and-continuity.md). Use the existing scheduler and recovery workflow.

### U3. Bind the reply to the displayed offer

The current CoS steering API already accepts `expectedReportId`. In the conversation server’s objective-card path, the handler compares question text and then supplies the ID from the *current* wait. Identical wording can survive an option reorder or a new preview. This is a source-level reason to test the path, not a reproduced incident.

1. Trace the displayed offer through `conversation-view/cos-jobs.ts`, the card renderer, the request body, queued card-note processing, `routeNote` and `command/cos/steer.ts`. Exercise button clicks and typed replies separately. Record the currently rendered report ID at render time and carry it through delivery.
2. Verify what the report ID identifies. If any choice, target run, or referenced artefact can change in place, bind those facts to an immutable revision or digest as well. Resolve a button against a stable option identity from that offer. Ordinal language such as “the second one” requires an unambiguous displayed order.
3. At the point that claims the action, compare the displayed identity with the active wait and target. Reuse existing claim/delivery keys for repeat submissions. If concurrency can change the wait between validation and dispatch, atomically claim that revision before sending and condition settlement on the claim. A late acknowledgement must never clear a newer wait. An uncertain dispatch goes through existing reconciliation.
4. For a stale or legacy offer with insufficient identity, keep the words as unsent guidance. Show the replacement if superseded or explain that the decision closed if withdrawn. Require a fresh choice for any effect. Distinguish guidance and questions from explicit choices. Inspect the generic “send about this job” fallback so a stale selection cannot re-enter as an instruction through another route.
5. Test same wording with reordered choices, replaced preview at the same URL, withdrawn decision, same card in two windows, delayed queued note, restart after claim and late acknowledgement. Assert exact downstream recipient and effect count. Cover a valid typed correction and an unchanged offer as positive controls. Preserve existing routes for independently addressed Firstmate work.

Carry this outcome through both immediate responses and delayed card-note receipts. Today `card-notes.ts` can return a pending ID after 2.5 seconds and later flatten an unsuccessful delivery into a generic retry. Preserve a distinct stale outcome with its replacement reference, if any, through the polling route and renderer. Test a delayed response that becomes stale after the client received its pending receipt.

Use `cos-steer.test.ts`, `cos-waiting.test.ts`, `cos-jobs.test.ts` and the conversation server tests that exercise the actual endpoint. Align future general desktop/mobile approvals with the local draft `docs/plans/2026-11-30-personal-assistant-reliability-plan.md`. This slice covers delegated decisions on the desktop conversation surface.

## Track B · Let Flyd keep a current answer

### U4. Pilot one read-only routine

**Proposed first question:** “Which of my confirmed to-dos are due today?” Confirmed to-dos have a local owner, stable IDs and an optional due date. This lets us test the value of reopening a current answer without adding a connector. The vendor-power example becomes a candidate once an authorized source can distinguish confirmed, outstanding and unknown records.

- **Keep.** Start with the existing manual routine editor and current repeated-request suggestion. Offer the named “Confirmed to-dos due today” view for an explicitly selected supported routine. The user sees the source and filter before saving. A repeated phrase alone never converts a routine. Existing request templates still run exactly as saved.
- **Open.** From the saved routine in Preferences → Routines, show the source, matching descriptions and when the read succeeded. Use the established local due-date semantics. Include open items due today and omit completed, undated, past and future items. Show an explicit empty state only after a successful read. Keep the normal to-do list as the place to edit or complete an item.
- **Refresh.** Read on open, explicit refresh and return to the visible view. While open, invalidate on an existing source-change signal if available and at the next local date boundary. If no change signal reaches this view, use a bounded visible-only refresh and stop when hidden or closed. Give each visible read a monotonically increasing request generation bound to the routine ID and revision. Render only the latest generation. Invalidate it on close, edit, erasure or loss of authority.
- **Fail and recover.** The existing `listOpenConfirmedTodos` converts read errors into an empty array. Extract a shared strict read at the source owner, preserving existing callers’ fallback. The pilot can then distinguish unavailable from empty, offer Retry and clear personal rows on revocation or erasure. If a result is capped, label the cap. Never present partial results as complete.
- **Store only the definition.** Extend the existing routine revision with an optional, allowlisted view specification. Legacy events lacking it remain request routines. Validate the view kind at the server, authenticate each read and check current source authority. Only an active, matching revision may read. Keep result rows transient. Opening or refreshing creates no dispatch, run-history receipt, background subscription, model call or CoS objective.
- **Close and forget.** Closing stops refresh. Detaching the view preserves the request routine. Dismissing or erasing it invalidates the view and outstanding responses. Pausing suggestions retains its existing meaning for explicitly kept routines. Roll the pilot back by disabling this view kind and preserving stored definitions for a later compatible release.

Implementation owners are `cli/src/conversation-view/routines.ts`, `routines-page.ts`, the authenticated routines route in `server.ts`, and the confirmed-to-do and due-date readers under `cli/src/work/work-hypothesis/`. Keep the pilot as one typed view. A second source should earn a shared abstraction. Mobile, LIVE, background alerts and arbitrary generated panels are later product decisions.

**Acceptance.** In an isolated profile, save the view, change an item through the normal to-do surface, and see the saved answer update. Cross local midnight with the view visible. Repeat with a failed read, two refreshes completing in reverse order, a slow read after erasure, a stale editor and a routine created before the feature. Allow the authenticated loopback read. Assert zero external network or model calls, zero dispatches and no copied to-do text in routine storage. On the installed Mac, check whether reopening this view actually saves effort compared with opening the existing To-do tab. If it offers no practical advantage, keep the learning and defer additional sources.

## Delivery and verification

| Milestone | Work to land | Exit evidence |
| --- | --- | --- |
| 1 · Establish the baseline | U1 replay, including an unrelated conversation and objective | A repeatable transcript of user-visible events, worker calls, delivery keys and fixture preview versions. Name any failing stage. |
| 2 · Close verified CoS gaps | U2 ownership changes only where needed, then U3 offer identity and race coverage | No routine interruption, one current offer, zero stale effects, one correction on the right run and one final result in the right conversation. |
| 3 · Ship the independent Flyd pilot | U4 local read and routine definition, then its conversation surface | Source failure and empty are visibly distinct. An old routine still runs. Opening the view twice creates no work. |
| 4 · Verify the installed experience | Rebuild and restart the integrated tree through the supported Mac path when rollout is authorized | Record installed Core build identity, open the two preview versions, reply from the original conversation and reopen the saved routine after a source change. |

Begin U4 after choosing the pilot source. It has no dependency on U2 or U3. Use separate changes for the CoS behavior and the Flyd routine so either can be reverted independently. For CoS rollback, keep accepting ordinary guidance and require a fresh offer when the running version cannot validate an actionable response. Avoid changing the global CoS switch to roll back a card rendering change.

From `cli/`, verify the integrated tree with:

```sh
npm run lint
npm test -- src/command/__tests__/cos-chain.test.ts src/command/__tests__/cos-steer.test.ts src/command/__tests__/cos-end-to-end.test.ts src/command/__tests__/cos-waiting.test.ts
npm test -- src/conversation-view/__tests__/cos-jobs.test.ts src/conversation-view/__tests__/stale-cards.test.ts src/conversation-view/__tests__/deferred-answer.test.ts src/conversation-view/__tests__/flyd-desk.test.ts
npm test -- src/conversation-view/__tests__/routines.test.ts src/conversation-view/__tests__/routines-api.test.ts src/work/work-hypothesis/__tests__/confirmed-todos.test.ts
npm test
npm run build
```

Include any added route or replay test in the focused run. Use disposable data and fixture transports. The release receipt records the integrated commit, test results, build actually serving and outstanding manual checks. A source review or successful test run alone cannot establish installed behavior.

## Evidence behind the choices

Flyd’s [product authority](../product/flyd-personal-intelligence-prd.md), [command architecture](../product/flyd-command-architecture-prd.md) and [routine contract](../product/flyd-routine-artefacts.md) establish ownership and privacy. The [CoS cutover plan](2026-11-26-fix-chief-of-staff-cutover-plan.md) covers existing steering and origin-preservation work. Infinitary supplies four concrete precedents: [sorting reports by whose turn it is](https://github.com/infinitary-labs/infinitary-apps/blob/be5b11e8aece543bfcccb86c59f07869a3a27543/src/core/orchestrator/reportSort.ts), [replaying interactions](https://github.com/infinitary-labs/infinitary-apps/blob/be5b11e8aece543bfcccb86c59f07869a3a27543/docs/replay-harness.md), [testing the displayed offer](https://github.com/infinitary-labs/infinitary-apps/blob/be5b11e8aece543bfcccb86c59f07869a3a27543/src/core/orchestrator/cardEvidence.test.ts) and [declaring what a panel can read](https://github.com/infinitary-labs/infinitary-apps/blob/be5b11e8aece543bfcccb86c59f07869a3a27543/primitives/live-reads.md).

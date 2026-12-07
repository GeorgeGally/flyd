# Objective Reliability v2 — post-merge adversarial code review

**Reviewed:** `main` at `08a61fb0f3159be2df4b589345c363838c13bd52` (PR #433), against `docs/plans/2026-12-07-flyd-objective-ticket-reliability-plan.md` and its 6 December prerequisite plans.  
**Repository evidence:** 8/8 integrated main CI jobs green (GitHub Actions run `47719694642`).  
**Verdict:** The architectural implementation is substantial and CI-clean, **but the full plan's definition of done is NOT met**. In particular, source-erasure decisions, missing-report recovery, live installed delivery, mobile ownership and the executable fault matrix were not proven. A green mocked test is not installed-client evidence.

## Verified source-level implementation

| Workstream | Actual code | Audit |
| --- | --- | --- |
| One Objective authority | `command/cos/objectives.ts`, `cos/bridge.ts`; no new ticket table | Implemented |
| Report intent/replay | `command/cos/tick.ts` stores minimal `pendingReport`, archived `cos.report`, then user wait; `recoverPendingCosReport` | Partially implemented: defects below |
| Stable source-owned approval | `entourage/decisions.ts`, `cos/steer.ts` decision receipts, `conversation-view/cos-objective-chat.ts` | Partially implemented: missing erasure check below |
| Prompt continuation | `scheduler.ts`, `work-change.ts` fs watcher, 15s reconciliation | Code present; no measured latency/independent-process soak evidence |
| Flyd chat only | `flyd-source.ts`, CoS projection, `deferred-answer.ts`, `entourage-chat.ts`, meeting card | Code present; no installed device delivery evidence |
| Render receipt | `render-receipts.ts`, `server.ts /api/cos-render`, `page/script-messages.ts` | Authenticated source-rechecked receipt; *not a read receipt* |
| Google attempt fencing | `meeting-prep.ts` source lock, UUID `attemptId`, consent epoch, `background-jobs.ts` worker fences, `google-calendar.ts` event identity | Code/test coverage present; actual OAuth/egress/erase/regrant probes unverified |
| Truthful failure and accountability | `cos/tick.ts` watchdog and outcome grades | Existing routes covered unevenly; cross-domain chaos matrix not executed |

## Defects discovered in this review

### P0: a user could apply an approval after its original chat/event source was erased

The merged `answerDecision`/pending-outbox path checks `standingAcceptanceCurrent()`, Objective ID, report ID and run source version but omitted `originalBriefSourcesAuthorized()`. A non-standing chat Objective therefore survives a `chat.cognition` tombstone as an actionable stale receipt when a previously displayed card is clicked. `cos/tick.ts report()` also guarded original source erasure only for `responsibilityId` Objectives, not ordinary chat/agenda work.

**Fix in PR #434:** check current source authority on decision acceptance, claim/send/replay, report append/settlement; cover an erased exact approval with no resulting run effect. An external side effect in flight during a concurrent erase remains subject to provider idempotency/owner reconciliation and is not retroactively undoable.

### P0: crash recovery can strand an Objective or double-start intake

The merged reconciler returned forever when `pendingReport` expired without archived `cos.report`. Its scheduler called `intake()` before trying to reconcile `pendingReport`. The missing archived case after an already-committed `waitingOn` also requires a truthful terminal failure, not an invisible old ask.

**Fix in PR #434:** reconcile before intake/dispatch; release an expired pre-archive intent with no side effects; withdraw a source-erased old ask; close an orphaned committed decision with an explicit failure and #431 original-turn closure; block a second active report claim while an earlier lease is current.

### P0: erased source could still reach CoS intake model before dispatch

The merged `cosTick()` directly invoked `intake()` for a retained `intake` Objective. `intake()` did not check the source tombstone before calling `intakeObjective()`/a model, and rechecked only at a later dispatch boundary. Thus a deleted chat source could still become fresh LLM prompt content, even if dispatch was subsequently blocked.

**Fix in PR #434:** check source authority at the CoS tick entry, before intake's first model call, after awaited model/preflight and during brief commit. Tests simulate both erase-before-intake and erase-during-intake to prove no model launch or persisted derived brief after revocation.

### P0: original source erasure did not fence ordinary steering and status

The `tellWork` correction/comment route could still mutate an open but source-erased Objective, and `workStatus(objectiveId)` could still quote the private original request from retained Objective JSON. `pendingDecisionHandovers()` could also report the old question.

**Fix in PR #434:** source-authorize explicit and unnamed steering candidate pools, comments and work-status lists; scope decision-handovers to the same authorized set. Regression tests verify no leaked words and no effectful correction/comment after erasure. The JSON backing record still exists until the independent erasure sweep; these gates do not substitute for actual source-data purging.

### P1: a root-only private project could escape chat scoping

`readCosObjectiveChat` compared `project.name` but ignored `project.root` when no display name existed, and permitted a private source to be reprojected in unrelated/general project scope.

**Fix in PR #434:** fail closed for root/name-scoped work unless the active scope exactly matches. Do not treat a repo basename as a globally unique project ID.

### P1: cancelled chat intake could leave the user’s original turn unanswered

A refused or repeatedly failed Objective intake can become `cancelled` with `intakeFailed` but without a `cos.report`. The generic CoS projection intentionally skips `answerTurn` Objectives, and the #431 deferred answer path only ran for final reports. These original user questions therefore had no guaranteed failure closure.

**Fix in PR #434:** a source-authorized cancelled/no-run intake emits exactly one safe, generic deferred failure response under the originating turn using the existing idempotent answer record. Regression checks ensure provider exception contents are not repeated.

## Requirements not demonstrated or still incomplete

1. **The mandated executable 8×8 acceptance matrix:** focused tests exist, but not a complete 64-cell asserted/traced matrix with parallel writers, kill points, source withdrawal, offline/foreign-client assertions, replay and actual effect counts.
2. **A live Mac Flyd/Core restart:** no installed pull/build/restart, successful and failed original-turn chat delivery, live client-render receipt or rollback-on-pending-decision evidence in GitHub CI.
3. **Canonical-owner iPhone routing:** the mobile host may have separate `~/.flyd`; no proven authorized shared owner transport or verified mobile client render. Do not claim cross-host delivery.
4. **One actual separately consented Google Calendar + public-research round trip:** mocked proof does not establish OAuth grant state, source/provider coverage, late revocation behavior or costs.
5. **Event-wake measurements:** no local p95 latency, independent-process storm, delayed direct CoS tick or idle-model-spend evidence; the 15s sweep remains fallback, not observed SLA.
6. **Project/session fallback semantics:** source-owned cards are restricted to an original session or general default; no demonstrated recovery for a closed/missing originating window. Root/name strings are not a globally stable project authority.
7. **Render truth:** desktop viewport check is source-validated but does not constitute a verified real screen render across nested scroll clipping, occlusion or mobile; no installed browser acceptance.
8. **Other concurrent work:** PR #422 (source-grounded CoS context consultation) is still open and must be rebased/reviewed against updated `cos/tick.ts`, not silently assumed included.
9. **Audit observability:** no measured cohort of accepted Objectives through terminal/projected/rendered, no p50/p95 wake sample and no synthetic week of autonomous operation has been presented.

### Residual P1: legacy notification route remains for some report outcomes

In `cos/tick.ts`, non-`answerTurn`, non-standing reports still execute `tell()` in some branches. `defaultSay()` delegates to `runtime/delivered.ts deliverOnce()`, whose persisted delivery surface is `"notification"`. A source-owned CoS chat projection also exists, but neither an outgoing notification nor a report event proves the correct chat client rendered it. The plan's chat-only user-facing policy and universal delivery behavior therefore remain **partially implemented**, not accepted. Do not silence legacy delivery until the replacement chat projection and missing-origin fallback are verified on the installed client.

### Residual P0: erasure/write race needs transactional proof

The corrective patch checks the initiating source before `recordCosReport()` and before late delivery and finalization. This prevents simple replay after erasure. It does **not** make an event-store append and an independent chat/source erasure transaction atomic. A revocation that commits between the authorization read and a queued provider/report write still needs a deterministic concurrent-kill/revoke test, and ideally a source-epoch compare-and-swap inside the append/write authority. The Google worker similarly checks its epoch around writes, but the read→write gap needs an independent-process race probe. Do not claim the strongest I9/G safety invariant proven until that evidence exists.

## Second adversarial review — additional blockers corrected in #434

**S1 — Stale human approval after a corrected brief (P0).** A report could have a committed `waitingOn` while `briefRevision` changed. Old recovery cleared only `pendingReport`, so the old offer remained actionable. Corrected recovery withdraws the exact obsolete wait and preserves a newer wait. Every newly committed offer now records `briefRevision`. CoS accepts and the Flyd chat/entourage projections display only the current revision.

**S2 — Exact client identity omitted the brief revision (P0).** A UI button originally sent report ID/question but not the precise brief version. The view server, browser reply component, Jobs projection, legacy job-answer flow, job action buttons and conversation threads now carry the explicit version where available. A stale DOM button, reused report ID, stale note, or old answer thread cannot silently bind to a changed proposal. Older saved objectives without version metadata retain legacy compatibility; they cannot claim the stronger version-based guarantee without migration.

**S3 — Jobs and orphan-domain privacy bypass (P0).** The legacy Jobs board projected retained Objective/worker text without the originating source authority check. The board now applies `originalBriefSourcesAuthorized` to Objectives before projecting them, excludes reports and child runs of unauthorized/missing Objectives, and withholds Objective-owned data if the source store is unavailable. Tests reproduce erased source content and orphan run reappearance.

**S4 — Chat fail-open when source database missing (P0).** CoS and entourage projections previously used a nullable event store and skipped source validation when absent. They now fail closed until a valid canonical source store is available. Isolated tests initialize their own safe event store; a dedicated test asserts missing-store suppression.

**Scope/remaining caveat:** These tests provide source-level negative assertions, not an atomic cross-store erasure transaction, actual Mac/iPhone render proof, consented Google provider verification, measured wake p95 or the complete 64-cell fault campaign. Future releases must not infer those from CI.

## Release gates

- **Repository implementation merged:** yes, PR #433 → `08a61fb`.
- **Post-merge CI:** yes, run `47719694642` passed all eight jobs.
- **Corrective review PR:** [#434](https://github.com/GeorgeGally/flyd/pull/434) squash-merged into main as `232051c0fce71f2cfb51adff2ac78668947a3a34`; exact PR head `88ba0c503c45dc052cdf612ac0a4b239006efb68` passed all eight CI jobs in run `47725623352`. Post-merge main CI: run `47726180483` (check final conclusion separately).
- **Source fault/chaos proof:** not complete.
- **Installed Mac:** unverified.
- **Mobile canonical owner:** unverified.
- **Live Google consented research:** unverified.
- **Rollback rehearsal and measured cohort:** unverified.

**Release statement:** source implementation merged; do not label the overall plan “fully implemented / shipped to device” until the remaining acceptance gates produce actual evidence. Keep Google research expansion behind existing independent consent; do not silently add an OAuth scope, authorization, external effect or model budget.

## Next action

PR #434 is merged and exact-head CI is green. Run the plan's strongest end-to-end kill-point test on the actual installed canonical Mac: delegate → persist a human wait → kill/restart Core → render one current card → submit exact decision once → resume same Objective → finish with one truthful result and a client render ACK. This test distinguishes an agent that manages work from one that merely writes plausible status.

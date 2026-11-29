## R3 implementation record — 29 November 2026 (source committed; acceptance pending)

**Scope delivered to `main`:**
- `cli/src/command/cos/tick.ts`: a dependent run cannot dispatch merely because an upstream boss reported `completed`. Before dispatch, CoS uses the existing independent acceptance path against that upstream run's own `doneWhen`; a per-run, reviewed-result-scoped receipt is retained on `PlannedRun` (not a new work authority). Missing/failed checks prevent release. A rejected check routes into existing bounded CoS recovery.
- `cos/types.ts`, `cos/plan.ts`: optional, backward-compatible dependency acceptance metadata and clearing on requeue, with dispatch-time revalidation to guard revision races.
- Unavailable prerequisite review is retried once after a ten-minute cooldown, and a recovered review clears its specific verification hold. No unconditional repeated model calls per scheduler tick.
- An unreadable *final* acceptance check no longer writes `kind:done` or changes the objective to `done`. CoS schedules one retry after five minutes; if still unreadable it retains an explicitly blocked/unverified report and parks the objective without falsely claiming success.
- `cos/steer.ts`: read-only work-status answers identify retained versus live information, show unverified/rejected prerequisite states, and avoid labeling an unchecked upstream result `done`.
- `command/messages.ts`, `cos/steer.ts`: repeated corrections with identical wording to one run but a different objective revision have distinct idempotency IDs. Existing legacy message IDs remain unchanged.
- `runtime/assistant-tools.ts`: Flyd no longer treats a CoS/domain steering receipt as proof the requested change was applied.
- Focused additions/updates in `cli/src/command/__tests__/{cos-chain,cos-steer}.test.ts`: unknown/rejected prerequisite, delayed successful dependency verification, final verifier outage/recovery, correction revision isolation, and truthful status displays.

**Not yet claimed:** these tests have been **authored but not executed** in this session. GitHub connector exposes no execution/CI dispatch and no workflow run was available for the pushed commit; the private repository was not mountable in the local container. Installed Mac/FirstMate acceptance, integrated screenshot and UI checks, performance/latency measurements and the full 64-case evidence matrix remain open. **Do not call R3 fully shipped or deployed.**

**Required validation on a real checkout:**
```bash
cd cli
npm run lint
npm test -- src/command/__tests__/cos-chain.test.ts src/command/__tests__/cos-steer.test.ts src/command/__tests__/cos-end-to-end.test.ts src/command/__tests__/cos-waiting.test.ts
npm run build
```
Then run the relevant broader suite and on-Mac acceptance with the actual running Core, FirstMate inbox, Librarian and Design Mate. Preserve evidence, test logs and negative cases. Investigate any new failure before enabling conclusions about reliability.

**Remaining important work:** `TRUST-01` on-demand freshness from domain bosses (retained status is now truthfully labeled, but there is no unconditional live boss query); `TRUST-02` grounded non-model verification where the task needs it (CoS's acceptance judgment is not proof of every external effect); `TRUST-03` real recovery, exact applied/acknowledged correction evidence, stalled-boss latency and on-Mac exercise; `TRUST-04` artifact-version deep-link and semantic manifestation verification. Do not build another scheduler or worker registry for any of these.

**Current next action:** run the commands above and resolve failures, then test a real knowledge→design→coding objective against false-upstream-completion and restart cases. If source code and installed behavior diverge, the installed reality wins.

---

# R3 validation addendum — FirstMate-style trustworthy supervision (29 November 2026)

**Decision:** **VALID WITH MATERIAL CORRECTIONS.** Retain the CoS/FirstMate split, existing scheduler, durable objectives, domain bosses, recovery and user-facing Flyd. Reorder remaining work around observable truth, independent supervision and honest completion. This section is the **current implementation authority** for the Multica plan; R2 and R1 below remain historical rationale. Do not implement superseded R2-A identity-first or broad runtime-adapter/schema proposals.

**Review basis:** Flyd default-branch source inspected on 2026-11-29: `cli/src/command/cos/{tick,plan,steer,recovery,dispatch}.ts`, `cli/src/command/{scheduler,messages}.ts`, and `cli/src/command/__tests__/{cos-end-to-end,cos,cos-steer}.test.ts`; FirstMate `AGENTS.md` supervision sections, `docs/architecture.md` event-driven supervision, `docs/fleet-ledger.md`, `docs/verification/runtime-backends.md`. This is a **source/contract review**, not an executed test suite or installed Mac check. Validate on current head before modifying code.

## Product invariant

**Flyd asks CoS. CoS owns the outcome. Domain bosses own their workers.** Flyd must not inspect FirstMate worker IDs or reconstruct the fleet to answer an objective-status question. CoS must not replicate FirstMate's own watcher, worktree manager, steering inbox, harness logic, or worker control. It obtains a truthful, sufficiently fresh domain-level answer through already supported team interfaces, acts on it, checks the actual deliverable, and reports evidence, limitations, and consequential decisions to Flyd.

Borrow from FirstMate **the supervision discipline**, not its Bash stack:

- **Event is not current truth:** FirstMate drains wake events, then reconciles current state before taking action. CoS must similarly distinguish a cached DomainRun snapshot from current status when freshness matters.
- **One supervisor per level:** FirstMate supervises crewmates and Secondmates; CoS supervises *domain bosses* and objective dependencies, not every coding worker.
- **Acknowledge after handling:** FirstMate's watcher queue `--ack-through` occurs only after processing. CoS may mark a report/decision handled only when the corresponding durable transition succeeded; transport acceptance, worker acknowledgment and verified effect remain separate.
- **Recover without fabricating new work:** FirstMate preserves unlanded work and reconciles dead endpoints before relaunching. CoS preserves objective, original request, external-effect ambiguity and previously accepted evidence, then asks the owning boss to recover.
- **Only meaningful interruptions:** FirstMate suppresses unchanged progress and escalates actual decisions. CoS does the same across domains, and Flyd remains the only user voice.
- **No new infrastructure without a failing test.** FirstMate explicitly favors direct paths over redundant control planes.

## Verified reuse vs actual risk

| Area | Source-level observation | Decision |
|---|---|---|
| CoS hierarchy & graph | `cos/plan.ts` supplies `releasable`, `isValid`, `downstreamOf`; `cos/steer.ts` applies selective correction invalidation; `cos/dispatch.ts` uses request-ID replay | **Keep**. No new graph, boss or worker registry |
| Periodic reconciliation | `command/scheduler.ts` synchronizes FirstMate, Librarian and Design Mate, then calls `cosTick` on an existing 15-second interval | **Keep as baseline**, instrument effective boss freshness and wake-to-action latency. Do not transplant FirstMate watcher or add a second poll loop. Event-triggered fast path is **conditional** on measured delay or missed wake |
| Status semantics | `cos/steer.ts:workStatus` reads saved objective and DomainRun records, no fresh boss consultation | **Concrete question to test:** can Flyd ask “Is it done?” just after the boss state changed and get a stale or overconfident answer? A snapshot is acceptable if source timestamp/freshness and uncertainty are represented; on-demand reconciliation only if the request needs it |
| Dependency release | `cos/tick.ts:settle` calls `completed` for a returned domain `completed` result; `plan.ts:isValid` only checks `state === completed` and `validFor`; `release` consults `releasable` | **Real design risk:** a reported completion can unlock consequential downstream work before its own outcome is independently verified. Add adversarial failing fixture; narrow release guard by risk and trustworthy boss acceptance, not a universal new envelope |
| Objective final check | `cos/tick.ts:accept` compares finals to `doneWhen` using an independent model-family check where configured; but if both attempts are unreadable, `finish` emits a `CosReport(kind='done')` saying “finished, but couldn't double-check” and sets objective `done` | **Concrete truth-contract mismatch:** unverified must be an explicit checked-unknown/needs-review outcome, never indistinguishable from verified done in machine semantics. Preserve useful artifact disclosure without false completion |
| One-off jobs and crew | `tick.ts:settle` calls `completed` for `job.status === ok` and legacy crew `ready/landed`; crew objective-owned `ready` correctly produces a decision about landing | **Test** whether job `ok` and crew `ready` have task-appropriate acceptance evidence before downstream execution; keep merge authority distinct |
| Corrections | `cos/steer.ts` persists revision/pending corrections; `command/messages.ts:messageId` hashes `run+kind+body`, and `deliveredAt` proves a transport receipt, not applied effect | **Test identity and wording**, including same correction text for different revisions. FirstMate's inbox acknowledgment proves handling, not necessarily successful effect |
| Stuck work | `cos/tick.ts:attend` uses `STUCK_MS=24h` and domain type; `command/scheduler.ts` syncs bosses first | **Test** whether 24h misses practical stalls, whether paused/blocked waits are understood, and whether it duplicates FirstMate chasing. Parameterize policy only on measured failures; never treat unchanged progress as success |
| Existing tests | CoS end-to-end covers fake transports, idempotent dispatch, review, decisions, rollback; steering suite covers corrections and retained status | **Preserve as baselines**, extend with adversarial truth scenarios; do not assert real-Mac trust from synthetic tests |

## Revised implementation order (four mandatory work packages, no second architecture)

### TRUST-01 — Fresh answers from CoS (first)

**Question:** When Flyd asks CoS about active work, can CoS distinguish a saved event, currently confirmed boss state, stale state, and unavailable boss?

1. Trace `work_status` from Flyd to `workStatus` and the command tick's `syncFirstmateDomainRuns / syncLibrarianDomainRuns / syncDesignMateRuns`.
2. Add a test where domain boss changes state just after the last scheduler tick. Check what CoS answers before and after reconciliation; include stale snapshot, unreadable/partial boss snapshot, canceled task, genuine completion, still-working and unknown delivery.
3. For active status questions, use the **existing manager status interface** or bounded immediate sync when supported and necessary; otherwise give “last confirmed” with source/time and uncertainty. Do not make routine status questions trigger fresh model calls or broad fleet scans.
4. Provide structured semantic readout backstage (current claim, source/freshness, known blocker, evidence, next CoS action); keep Flyd output concise. Build no parallel task store.

**Gate:** No fresh question about an active objective can silently turn stale boss status into a confirmed completion. Snapshot-only answers are explicitly qualified.

### TRUST-02 — Verified dependency and completion semantics (second; highest safety impact)

1. Add adversarial 3-team fixture: research boss marks `completed` while its required evidence is missing/contradictory; assert implementation task does **not** dispatch if it depends consequentially on that research. Repeat for stale revision, false-success model text, wrong artifact, bad screenshot, job `ok` with no artifact, and dependent autonomous effect without matching grant.
2. Inspect existing `decideRun`, domain result contracts and `doneWhen`. Reuse domain-boss verified outcome if available. If not, add the **smallest per-run accepted/rejected/unknown evidence reference** to current CoS records; release only when appropriate acceptance is established. Do not demand heavyweight independent verification for harmless parallel background research; distinguish “may continue exploration” from “may commit/publish/send.”
3. Fix the unchecked `accept()` branch so report/semantic outcome cannot represent *verified done* or close a consequential objective when `checked:false`. Preserve artifact access and a human-readable “not yet verified” result; an unavailable verifier must not be disguised as a successful check.
4. Distinguish *worker reported*, *CoS reviewed*, *externally verified* and *actually landed*. Confirm a PR-ready coding result is not described as merged, and claimed external actions are confirmed before completion.
5. Confirm one objective-level report per accepted outcome, consistent revision/attempt identity, and no duplicate external effect under restart.

**Gate:** An intentionally false “done” claim cannot authorize consequential dependent effects or appear as verified completion. Legitimate accepted work still progresses without arbitrary bureaucracy.

### TRUST-03 — Supervisory recovery and durable steering (third)

1. Compare CoS `attend`, `failed`, `confirm` and correction flushing with FirstMate's owner-scoped recovery, single watcher and inbox-ack semantics. Delegate FirstMate-internal stuck recovery to FirstMate. CoS owns domain escalation and objective continuation.
2. Test silent worker (alive but no effect), dead boss, explicitly paused external wait, old `done` event, stalled verification gate owned by supervisor, duplicate wake, lost correction ack, and provider-timeout/unknown effect. CoS must identify who owes the next action and never blindly recreate uncertain work.
3. Correct idempotency only where failing tests show different user correction revisions collapse. Preserve immutable original user words and target identity through CoS; do not require Flyd to know worker generation.
4. Acknowledge a CoS event only after the intended durable action or explicit retained uncertainty. Measure the existing 15s sync + 24h stale policy before adding event-driven accelerators. No extra daemon or competing timer.
5. Capture recovery attempts, reason, outcome, escalation rationale and evidence in existing records, not user-visible chatter.

**Gate:** CoS can recover or accurately explain a blocked objective after restart; no lost correction, duplicated effect or false “someone is working on it.”

### TRUST-04 — Evidence-backed delivery and on-device acceptance (fourth)

1. Route status and completion responses from CoS to Flyd only; no Flyd-owned FirstMate fleet correlation for objective truth. Keep explicit legacy/independent FirstMate views separate.
2. Validate that the report's artifact/deep link points to the right version; untrusted pages remain sandboxed. Ensure coherent status for verified, reported-but-unverified, partial, blocked, unknown and cancelled.
3. Use the current manifestation planner per specific result. No fixed semantic-kind layouts, default Kanban, second evidence UI or repetitive progress notifications.
4. Run the existing real-Mac cutover gates, FirstMate supported inbox status, Design Mate and Librarian journeys. Exercise spoken steering, restart, stale status, critical false completion, cancellation and rollback on the **actually launched** Core.
5. Record test artifacts and user-facing screen evidence. A source-level code flag or fake manager suite is not proof of deployed behavior.

**Gate:** Flyd can confidently relay CoS's status within the evidence actually available, without requiring George to supervise a team, and does not call an unchecked result verified.

## Measurable 8 × 8 trust matrix

Reuse R2's 64-case matrix but make its rows explicitly: `coding success`, `research→design→coding`, `parallel siblings`, `steering`, `deliberate false completion`, `stalled/paused`, `legacy/independent work`, `source erasure/authorization`. Columns: `normal`, `duplicate event`, `restart`, `boss unavailable`, `stale event`, `missing evidence`, `contradictory evidence`, `unknown effect`. Each cell requires executable assertion and observed receipt/log or documented not-applicable reason. Not yet executed as part of this review.

**Release metrics:** false-positive completion rate; unverified consequential downstream releases; status freshness at response; orphaned/pending correction rate; stuck-to-CoS-action latency; duplicate effects; objective reports vs actual accepted outcomes; model/tool overhead and needless user interruptions. Collect baselines before specifying numerical targets.

## Design objections and decisions

- **Objection: CoS already has a final `doneWhen` check.** Correct, but that check happens after some dependent runs have already been dispatched. Prove the gap with a failing fixture and move only the necessary guard earlier.
- **Objection: Fresh queries will slow Flyd.** Avoid unconditional live consultation. Preserve fast cached queries where their provenance and freshness are adequate; reconcile on-demand only if the answer would otherwise be misleading.
- **Objection: Model verification is imperfect.** Correct. State its assurance level and require source-grounded proof for higher-stakes effects; never call an unreadable check a pass.
- **Objection: FirstMate already supervises everything coding-related.** Exactly. CoS should not duplicate FirstMate's internal health probes, only inspect whether FirstMate meets the delegated objective and act when it doesn't.
- **Objection: 64 cases are excessive for a small patch.** Reuse existing tests to fill matrix cells; implement only missing behavioral assertions and collect evidence rather than write 64 redundant new integration tests.

## Immediate ticket

**Start with TRUST-01 and TRUST-02 characterization tests in the current CoS test suites.** These should reproduce the stale status and false-dependent-release cases before any implementation changes. No new persistence layer or watcher until a test demonstrates need.

---

# Flyd × Multica — CoS Reliability and Cross-Domain Continuity Plan (R2)

**Original:** 2026-11-24 · **Reviewed/updated:** 2026-11-29  
**Status:** Updated, actionable gap-closure plan. **No R2 implementation or installed-Mac acceptance claimed.**  
**Repository comparison:** original plan commit `6917d74b5a97bd8b8a2dd43dd74c9a62d795dd2d` → current main observed at `8da739a6f462c6c890411ba01af960126db73fe7` (33 commits ahead at review).  
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`, `AGENTS.md`, `docs/product/flyd-command-architecture-prd.md`.  
**Related active work:** `docs/plans/2026-11-26-fix-chief-of-staff-cutover-plan.md` (cutover/provenance/installed acceptance); `docs/plans/2026-11-21-rounds-firstmate-work-canvas.md` (versioned artifacts/reviews, not a competing runtime).  
**External inspiration:** https://github.com/multica-ai/multica — architecture patterns only, no source vendoring or runtime dependency.

> **Decision:** The goal and invariants of R1 remain valid, but R1's phases and ordering no longer represent the best build plan. This R2 section is **normative**. The original R1 is preserved below as historical rationale, not an instruction to rebuild existing facilities.

## R2 architectural correction — 29 Nov: CoS knows its teams; Flyd asks CoS

**This correction supersedes R2-A as the blanket first priority, the R2 tickets' original ordering, and any R2 text implying Flyd must ingest FirstMate worker provenance to answer George.**

**Ownership boundary:**
- **Flyd** knows the user's intent and asks CoS through existing `work_status` / `tell_work` / `hand_off` contracts; it formats the answer. Flyd must never correlate FirstMate tasks, reconcile worker generations, or inspect the fleet as a substitute for asking CoS.
- **CoS** already owns the objective graph, dispatch, corrections, dependencies, review, reporting, and reconciliation. It knows who owns each piece of work by its canonical objective and domain-run records. It asks the relevant boss for operational details as necessary, and returns an attributed answer plus only the actual decisions needing the user.
- **FirstMate (and other domain bosses)** own their internal worker orchestration and task identifiers, including any worker-generation and inbox details. Those details are *not* a new Flyd-wide data model. A domain may return an opaque receipt/reference and a trustworthy status sufficient for CoS to act.
- **UI/status** projects CoS's reviewed objective view and results; a standalone FirstMate/legacy canvas remains a separate explicitly requested diagnostic/work surface. Avoid making an internal fleet snapshot Flyd's authoritative answer about objective progress.

**Revised critical path:**
1. **COS-ANSWER-01:** End-to-end test `Flyd → work_status → CoS → domain boss → CoS → Flyd`. Prove truthful answers for normal, stale, unavailable, multi-run, partial and ambiguous cases, without Flyd independently rebuilding task ownership. Include no-tool-fabrication and once-only report cases.
2. **COS-STEER-01:** Test `Flyd → tell_work → CoS → correct domain boss` with revisions, restarts, simultaneous completions, an offline manager and a stale worker. Distinguish queued/accepted/applied when the boss actually supplies that evidence. Do **not** require universal live interruption.
3. **COS-REVIEW-01:** Test the existing `cos/tick.ts` review and dependency release against a 3-team objective. Patch only proven false-positive acceptance, lost corrections or missing wakeups.
4. **COS-DELIVER-01:** Have Flyd manifest CoS's attributed review and artifact, not raw worker status. Fix legacy/independent work visibility only where a concrete UI test fails.
5. **COS-CONTRACT-01 (conditional, CoS/domain-level only):** If the tests prove CoS cannot map *its own* FirstMate request to the right task or cannot tell whether a transport accepted a correction, add the smallest supported opaque request correlation or checkpoint receipt inside the CoS↔FirstMate adapter. Coordinate with the existing Nov 26 cutover plan. This is not a new runtime provenance service, an excuse to inspect workers in Flyd, or a prerequisite to testing CoS's current abilities.
6. **COS-LEARN-01 (deferred):** Use existing verified-outcome Skillify after the above gates.

**Release standard:** first demonstrate what the existing CoS can already do with its supported team interfaces; only build missing contracts when a failing integration test proves their necessity. Keep the original R2-A identity discussion below as a conditional failure remediation, not mandatory up-front construction. Installed-Mac acceptance is still required before claiming deployment.

---

## R2 trust contract — CoS is accountable for truth, not merely for routing

**Product invariant:** Flyd can delegate an objective to CoS and reasonably rely on CoS's answer. CoS must know which claims are verified, which are reported by a domain boss, which are inferred, and which remain unknown. This is an **outcome accountability contract**, not a requirement to replicate FirstMate's internal scheduler.

For each objective CoS must:
1. **Maintain authoritative scope:** preserve exact user goal, authorized effects, owner, run graph, correction revisions and durable context; source-specific records remain with domain bosses.
2. **Reconcile before reporting:** ask the relevant domain boss or query its supported status/receipt interface; use cached status only with provenance and freshness. A missing answer is `unknown`, not `done` or `failed`.
3. **Verify independently when consequential:** compare deliverables with `doneWhen` and grounded checks (tests, files, externally observable effect, screenshots as appropriate). A model or worker saying "done" is only a claim; reviewer acceptance and demonstrated outcome are different facts.
4. **Own recovery:** notice stalled work, issue bounded nudges/rebriefs or permitted retries after reconciliation, preserve unknown-effect safety, and continue unaffected siblings without asking the user to manage staff.
5. **Escalate judiciously:** only ask Flyd to involve George for missing authority, irreversible trade-offs, unresolved external effect or genuinely consequential ambiguity. Internal implementation choices stay with CoS/domain owners.
6. **Report truthfully:** respond with `verified_done | reviewed_unverified | partial | working | blocked | unknown`, evidence references, freshness, unresolved risk and next action. These are **presentation semantics** derived from existing authoritative records, not a new persistent state machine.

**Adversarial acceptance scenarios:** worker falsely claims success; tests pass but artifact wrong; worker disappears after acknowledging work; provider claims completion for a stale attempt; two domain bosses disagree; an upstream correction invalidates a downstream result; cached status is stale; CoS is restarted mid-review; a source is erased; and a report is accurate but impossible to act upon. For every case, assert what CoS tells Flyd and what it does next. Require evidence of the resulting actions, not prose self-attestation.

**Non-negotiable:** CoS cannot guarantee omniscience or an independently observable check for every task. It earns trust by making the limit visible, not by fabricating certainty. The **COS-ANSWER-01 → COS-STEER-01 → COS-REVIEW-01** gates must enforce this contract before widening automation.

---

## Goal / tangible outcome

George speaks to Flyd once. Flyd routes substantial work to the CoS. The CoS coordinates existing domain bosses, retains the original intention, steers the *correct current task*, reviews artifacts against explicit acceptance evidence, resumes dependent work without babysitting, and returns one result to Flyd for an appropriate, content-specific manifestation. Operational noise stays backstage. Interrupted or unverifiable operations are described truthfully, not declared done.

**Non-goals:** embedding Multica, replacing FirstMate, a second scheduler/DAG, another memory or skills authority, an agent dashboard as Flyd's home, reintroducing Rails, or automatic downstream actions without applicable user authority.

## 1. Review verdict and changed assumptions (29 Nov)

| R1 phase | Finding on current main | R2 decision |
|---|---|---|
| P0: audit | **Substantially advanced, not completed.** `cli/src/command/__tests__/cos-end-to-end.test.ts`, `conversation-view/__tests__/cos-fleet.test.ts` and the Nov 26 cutover audit now characterize CoS routes and fault behavior. No complete Multica-specific gap-and-evidence matrix established here. | Reduce to focused acceptance baseline and targeted failing tests. Do not repeat the full CoS architecture audit. |
| P1: steering | **Partial.** `cos/steer.ts` has targeted correction, `pendingCorrections`, `briefRevision`, selective `downstreamOf` invalidation. `command/messages.ts` still hashes `run.id + kind + trimmed body` and exposes delivery rather than demonstrated worker-applied state. | Preserve steering logic; fix target identity and receipt semantics only where contract tests prove gaps. |
| P2: cross-domain | **Core exists.** `cos/plan.ts` already handles dependencies, attempts, `releasable` and cycle checks; `cos/tick.ts` reviews settled results, handles unknowns, does report delivery and downstream dispatch. A separate acceptance-envelope type specified in R1 isn't present. | Do not build a DAG. Test whether existing review records prove the exact acceptance needed; add minimal provenance fields only on a failing case. |
| P3: runtime identity | **Highest-risk missing integration.** `conversation-view/cos-jobs.ts` projects report and request lineage; the Nov 26 cutover notes say FirstMate's supported `request_id` → worker provenance was not yet integrated or validated on the installed system as of Nov 27. | Promote canonical FirstMate identity and snapshot capability checks to first priority. Avoid inferred ownership and worker-generation guesses. |
| P4: evidence/delivery | **Partial.** CoS reports, domain review and semantic presentation exist. Jobs projection now tries to hide unreviewed CoS-owned machine output; missing/omitted provenance can also suppress legitimate independent work. | Fix exact attribution and delivery honesty; then improve evidence-linked manifestation. No new board or generic WorkEvidenceSummary store. |
| P5: learned procedures | **Existing governed learning**, including routines and Skillify policy. No evidence that R1's proposed candidate promotion is integrated end-to-end for cross-team work. | Defer until outcome provenance is trustworthy and retain existing learning authority. |
| CoS cutover (cross-cutting) | **Code default-on.** `cos/enabled.ts` enables CoS unless explicit `0/off/false/no`; Nov 27 cutover plan recorded remaining FirstMate integration, conflicting curated memory entries and installed-Mac acceptance. | Treat the newer cutover plan as **owner of this work**. R2 cannot declare shipped based on default-on source code or fake transport tests. |

**Evidence level:** Current default-branch source inspected, diff from R1 commit inspected, and cutover status notes inspected. No live machine, FirstMate integrated installation, all-suite test execution, or production trace was run during this review. Notes about FirstMate's unfinished branch are historical as of Nov 27; verify upstream current head and contract before modifying anything. No unverified claim of unimplemented behavior should become a rewrite.

### Decisions that supersede R1

1. **The CoS cutover is no longer R1 Phase 0.** It has its own plan and owned tasks. This plan consumes its validated interfaces rather than redefining its flags or launch instructions.
2. **FirstMate provenance precedes steering improvements.** A delivery receipt to a guessed task or stale generation can be worse than an undelivered correction.
3. **No blanket requirement for a new acceptance-envelope store.** First inspect `tick.ts` review and `reviewed`/report identities; only add compact evidence metadata where an adversarial test demonstrates a false positive or missing join.
4. **Do not promise full live interruption for all domain bosses.** A queued note for Librarian/Design Manager is a valid contract if the UI communicates checkpoint delivery and later application distinctly.
5. **No automatic recipe promotion until verified effect provenance exists.** This avoids learning a flawed workflow from a merely accepted request.
6. **Default-on source is not the same as running installed Core.** On-device checks, Node version, transport and FirstMate snapshot version are explicit release conditions.

## 2. Narrow critical path (replaces R1 phase order)

### R2-A — Finish external identity/provenance cutover [P0/P3 overlap; BLOCKER]

**Owner:** existing CoS cutover implementation plus FirstMate's supported request/snapshot contract.  
**Inspect:** `cli/src/command/{firstmate,types}.ts`, `cli/src/command/cos/{dispatch,objectives,tick}.ts`, `cli/src/conversation-view/{cos-jobs,artefact}.ts`; FirstMate current inbox/worker snapshot specification, `request_id` and optional spawn generation.

**Work:**
1. Recheck FirstMate **main** for merged provenance support; separately identify local/feature-branch features without mistaking them for a deployed contract. Obtain exact snapshot schema/version and omission markers.
2. Map `objectiveId → runKey/attempt/briefRevision → DomainRun requestId → FirstMate accepted inbox requestId → actual taskId` using explicit producer-owned fields. Worker generation is a separate verified attribute; unknown is not generation 0. No join by task title, file path, repo, timestamp or vague text.
3. Treat partial snapshots, `omitted[]`, stale/cached data and unreachable providers as **unknown coverage**, never “no owned tasks”. An unbound task is not automatically legacy. Preserve independently sourced work and actionable decisions without exposing raw CoS-owned worker chatter as final results.
4. Document snapshot freshness, cross-home/SecondMate limitations and read-only fallback. Remote writing is disallowed absent explicit trusted transport support.
5. Merge with the newer cutover plan's U2 provenance and U5/U6 installation gates. Do not implement this under a parallel protocol.

**Tests:** one objective bound to several tasks; same request after restart; task reborn with new spawn generation; binding missing; corrupted request_id type; `omitted[]`; refresh loses/recovers ownership; independent task, legacy task, SecondMate task; raw decision preserved and actionable; provider timeout/unknown effect. Assertions include positive/negative ownership proof and no duplicate work.

**Gate A:** A current first-party FirstMate contract is integrated and version-checked, all synthetic ownership tests pass, and installed snapshot behavior is checked read-only. If upstream support is absent, hold narrowly and report blocker; do not guess identities or fabricate completion.

### R2-B — Truthful corrections and checkpoint steering [R1 P1 narrowed]

**Owner:** CoS + domain adapters.  
**Inspect:** `cli/src/command/cos/steer.ts`, `command/messages.ts`, `command/cos/types.ts`, FirstMate message receipts and domain manager wake paths.

**Work:**
1. Characterize existing correction lifecycle: author→accepted by CoS→queued→transport accepted→worker/manager checkpoint acknowledged→applied/rejected/superseded. Only persist/report states that a real adapter can substantiate. `deliveredAt` remains a **transport** receipt, never proof of applied change.
2. Extend existing `pendingCorrections` with the *minimal* immutable target tuple `objectiveId/runKey/attempt/briefRevision/correctionRevision`, provider request identity and optional generation. Include revision identity in the idempotency key: identical wording on two task/artifact revisions is two valid corrections, while retries of the same revision are one delivery.
3. Reconcile unknown send outcomes by original stable request ID. A canceled/stale/changed-generation task does not inherit a queued correction; create an explicitly attributed follow-up only when authorized.
4. Maintain selective `downstreamOf` invalidation and unaffected sibling results. Never silently promote an old-brief result into the new brief. If active manager lacks a live interrupt, queue for the next safe manager checkpoint rather than claim applied.
5. Use existing CoS `tell_work` and domain transports; no new inbox daemon, correction scheduler or generic protocol.

**Tests:** same text new revision, duplicate send same revision, concurrent completion and cancel, uncertain provider acceptance, stale generation, correction to upstream run while sibling finished, manager offline/restart, permission-increasing injected correction. Verify each status wording against its factual receipt.

**Gate B:** Every correction in replay is either accurately pending, accepted, acknowledged, applied, rejected, superseded or unknown; never falsely shown as applied and never duplicated across restart.

### R2-C — Prove reviewed dependency release [R1 P2 narrowed]

**Owner:** existing CoS tick and review path.  
**Inspect:** `cli/src/command/cos/{tick,plan,types}.ts`; domain completion, verification and report contracts.

**Work:**
1. Record exact predicates by which `reviewed`, `isValid` and `releasable` permit next-run dispatch. Verify that domain “completed” is not confused with independently accepted artifact/outcome; `doneWhen` must have support or be honestly labeled human/model-reviewed.
2. Create a frozen 3-team chain knowledge→design→coding. A deliberate invalid or missing artifact, failed verification, stale completion and overruled correction must not launch dependent implementation.
3. Keep raw upstream output/evidence references accessible to the next specialist and to later review. Use bounded summary to brief without replacing canonical originals.
4. If false releases are reproducible, introduce the smallest typed verification reference on `PlannedRun` or current reviewed result and gate `releasable` on it. **No second record authority**, broad schema migration or redundant acceptance-envelope system by default.
5. Require independent safety authority for downstream effects. Successful public research or initiative mandate is not permission to modify a repository.

**Tests:** cycles, siblings, partial result, unsupported artifact, review rejected, stale briefRevision, out-of-order completion, duplicate settled receipt, crash at each transition, false-success model summary, revoked source. Run end-to-end with fake transports and then real installed flow where possible.

**Gate C:** Valid accepted dependencies wake children without George; invalid/unknown ones never release consequential work. Exactly one reviewed objective-level outcome is delivered.

### R2-D — Complete result and UI evidence binding [R1 P4 narrowed]

**Owner:** Flyd delivery, semantic surface and existing CoS reports.  
**Inspect:** `cli/src/conversation-view/{cos-jobs,semantic,artefact}.ts`, `cli/src/runtime/delivery.ts`, CoS report projection, Rounds work-canvas implementation state.

**Work:**
1. Treat `cos.report` as the reviewed authoritative delivered outcome, not arbitrary FirstMate activity, while ownership stays independently sourced from run/task lineage.
2. Resolve report evidence links to the correct artifact content revision and provenance; distinguish `verified`, `reviewed-but-unverified`, `partial`, `blocked` and `unknown` without introducing a new persisted WorkEvidenceSummary store.
3. Flyd's manifestation planner chooses the best shape for the **specific result** (artifact stage, comparison, decision, short text). Don't hard-map kind→layout or turn the interface into a task board.
4. Preserve useful readouts; ensure “needs you” counts and navigation use the same semantic objects; remove inert controls rather than conceal truth; never render untrusted HTML with privileged bridge or credentials.
5. Source erasure/revocation retracts derived visible content without claiming to undo external actions.

**Tests:** exact revision link, missing/broken evidence, orphaned report, unknown owned worker, independent work still visible, decision actionable, count→destination consistency, malicious preview, privacy/revocation, two competing report attempts.

**Gate D:** In representative live and replayed tasks the primary surface cannot falsely imply that an unverified or merely accepted worker result has shipped; links open the exact version.

### R2-E — Optional runtime adapter capabilities [R1 P3 remainder]

Build **only after A–D**, and only if new transport diversity demonstrates a failure. Expose optional capabilities (`targetedSteer`, `checkpointAck`, `reconcile`, `cancel`, `artifactManifest`) as a view over existing adapters. Omit unsupported fields. No agent identity registry, node supervisor, worker polling loop or remote deployment. Prove benefit on a second transport before generalizing.

**Gate E:** A second transport needs the abstraction, its contract tests pass, and it adds no duplicate operational state or polling.

### R2-F — Verified cross-domain recipes [R1 P5 remainder]

Keep Skillify, policy registry, routines and event/outcome evidence as authorities. Suggest a scoped reusable recipe only after several **independently verified effects** and holdout/failure replay, with version, provenance, limitations, explicit applicable authority and rollback. One successful task or three similar prompts do not count. Do not grant a recipe standing action permission. If verification references from A–D remain incomplete, **do not start F**.

**Gate F:** One candidate passes adverse replay, cannot broaden execution grants, can be disabled, and retracts on source erasure. Initial rollout is suggestion-only.

## 3. Test and proof standard

### Mandatory scenario matrix (minimum 8 × 8)

Rows: `single coding`, `knowledge→design→coding`, `parallel siblings`, `midflight correction`, `decision answer`, `cancel/revision`, `legacy+independent fleet`, `source-erasure/initiative`.  
Columns: `normal`, `duplicate event`, `restart`, `provider timeout`, `stale generation`, `missing provenance`, `rejected/partial evidence`, `unsupported capability`.

For **each of 64 cells**, record test ID/fixture, exact expected state/side-effect, observed result, logs or receipt refs, and any not-applicable justification. Coverage is **not** 64 green checkboxes without evidence. Supplement with on-Mac recordings/screenshots for UI-impactful behavior. Existing tests can fill cells if their assertions really match.

**System-level tests:**
- Unit/property: graph closure, idempotency, revision monotonicity and evidence-state truth.
- Contract: FirstMate versioned snapshot and inbox semantics, Design Mate, Librarian, independent crew/SecondMate boundaries.
- Restart/replay: kill at persist/dispatch/ack/review/report boundaries; reconcile unknown effects without blind retry.
- Safety: spoofed worker, prompt-injected research, stale grant, cross-home identity, malicious artifact, privacy/erasure.
- User acceptance: actual launched Core flags and Node/runtime, actual provider integration, a live correction, three-domain handoff, report delivery and undo/rollback semantics.
- Performance: snapshot source remains single-flight; baseline and after values for provider traffic, background CPU, correction/checkpoint latency and unnecessary interruptions. Never invent benchmark outcomes.

### Release gates

A→B→C→D are mandatory and sequential at runtime (parallel fixture work permitted). E is optional and justified by measured gap. F follows verified evidence. **No “fully implemented” claim** until the actual installed Mac and FirstMate contract pass the relevant journey; default-on flag and passing fake transport tests alone are not acceptance.

Rollback via existing `FLYD_COS=0` must preserve known objectives and pending receipts; it cannot replay ambiguous work or leak objective-owned raw worker reports. Rebuild/restart only after verifying in-flight safety. AgentRun's Node/package requirement is a separate feature gate; never confuse it with CoS readiness.

## 4. Prioritized work tickets (ordered)

1. **IDENTITY-01 (blocking):** Establish present FirstMate main snapshot/request lineage, including omissions and spawn generation, and reconcile with CoS fleet projection. Coordinate with Nov 26 plan—do not duplicate it.
2. **ACCEPT-00:** Capture current CoS integration tests and populate 64-case evidence matrix; mark already-proven behavior as closed.
3. **STEER-01:** Fix revision-aware correction idempotency and truthful accepted/acknowledged/applied states only where evidence can prove them.
4. **CHAIN-01:** Adversarial accepted→dependent-dispatch test; patch current `tick/plan` review predicate only on demonstrated false release.
5. **DELIVERY-01:** Correct owned/legacy/independent work visibility and version-linked CoS report manifestation.
6. **MAC-01:** Run real FirstMate + installed Core acceptance, voice steering, correction/cancellation, report, restart and rollback; record build SHA and observed logs.
7. **ADAPTER-01 (conditional):** Optional capability declaration if actual second provider requires it.
8. **LEARN-01 (deferred):** Governed successful-procedure extraction with independent outcomes.

For each ticket: owner, actual failure reproduction, exact affected source files, stable identifiers, data compatibility, positive and negative tests, proof log/fixture, expected user-visible behavior, rollback and deployment acceptance. Work in `main` as repository policy requires. Never claim a ticket closed because a source comment or plan says “implemented.”

## 5. Adversarial review

**Critic's strongest objection:** R2 may still add observability schemas where the CoS already behaves correctly. Answer: identity and acknowledgment work are conditional on proving the corresponding observable failure. Treat new fields as migrations only where absolutely necessary, and prefer source-native receipts.  
**Other risks:** FirstMate may not supply worker acknowledgment; show transport acceptance and defer applied claims. Over-strict verification may stall harmless tasks; gate consequential dependents and allow independent authorized siblings. Partial snapshots may hide legitimate activity; distinguish unknown coverage from negative evidence. Model-generated completion can fool reviewers; require external checks when the request demands them. A “learned” recipe can multiply a mistake; do not promote without negative replay and revocation tests.

## 6. One next action

**Resolve IDENTITY-01 against current FirstMate main and installed Flyd/FirstMate, then capture the first failing provenance/steering fixture.** This is the shortest path to new capability without rebuilding existing orchestration.

---

# Historical R1 plan (superseded by R2 above; retained for provenance)

# Flyd × Multica — CoS Reliability and Cross-Domain Continuity Plan

**Date:** 2026-11-24  
**Status:** Proposed implementation plan; no code implementation or on-Mac validation claimed.  
**Authority:** `docs/product/flyd-personal-intelligence-prd.md`, `AGENTS.md`, `docs/product/flyd-command-architecture-prd.md`.  
**Source:** https://github.com/multica-ai/multica (patterns evaluated, not code imported).  
**Baseline:** Flyd default branch inspected via GitHub on 2026-11-24; representative files and contracts listed below. Recheck changed files and current head immediately before implementation.

## 0. Desired result

George speaks to Flyd once. Flyd hands substantial work to its Chief of Staff (CoS), which coordinates existing domain teams; work survives process and worker failures; corrections reach the right *current* execution; dependent teams resume automatically when verified prerequisites land; and Flyd returns a concise, evidence-grounded artifact or decision, not a project-management update.

**This is not a Multica integration.** Borrow execution hygiene, runtime identity, steering receipts, evidence-led reviews and reusable playbooks. Do not replace FirstMate, create a second CoS, introduce a Kanban homepage, resurrect Rails, or let an agent's own claims become proof of success.

**Success scenario:** George says “Research whether this would improve Flyd, prototype the best approach, and implement it.” CoS retains one objective with three dependent outcomes (knowledge → design → coding), records verified evidence at each transition, handles an in-flight correction without throwing away unaffected work, recovers after Core restart, and produces one Flyd-facing result with actual artifact, verification and caveats. The user is interrupted only for an actual policy/authority question.

## 1. Evidence and reuse audit

| Concern | Existing authority / concrete code | Assessment; action |
|---|---|---|
| Objective ownership and durable lifecycle | `cli/src/command/cos/{objectives,types,tick,plan}.ts`; file-locked `mutateObjective`, statuses, claims, reports | **Reuse.** One CoS objective remains authority. No new WorkItem database or second task scheduler. |
| Cross-domain graph and dispatch | `cos/plan.ts`: `planProblem`, `releasable`, `downstreamOf`, `planRequestId`, attempt and revision logic | **Exists.** Validate full research→design→coding flow and provider reconciliation rather than reimplement graph algorithms. |
| Retry/unknown side effects | `PlannedRunState.unknown`; bounded reconciliation; FirstMate durable inbox; AgentRun DSL narrowly scoped recovery | **Reuse and protect.** Never auto-retry an unknown effect, silently refresh authority, or make DSL a workflow engine. |
| Targeted corrections | `cos/types.ts`: `pendingCorrections` and `briefRevision`; `command/messages.ts`: `sendRunMessage`; `conversation-responder.ts` | **Partial.** Domain message `deliveredAt` can mean accepted/persisted, not read/applied. Knowledge manager may consume on a later wake; other domains can be unsupported. Add distinct acknowledgment and application evidence with honest states. |
| FirstMate canvas and artifact review | `docs/plans/2026-11-21-rounds-firstmate-work-canvas.md`; `conversation-view/firstmate-inbox.ts` | **Coordinate, don't duplicate.** Reuse its task-generation/versioned artifact provenance and review routing; avoid separate artifact index. Plan status is not proof of installed implementation. |
| Existing learning | `docs/product/flyd-routine-artefacts.md`, `AGENTS.md` Skillify/outcome rules | **Extend through governed learning only.** No second skills store; repeated requests are not proof that a procedure works. |
| One voice, UI and evidence | `conversation-view/semantic.ts`, `runtime/delivery.ts`, `evidence/`, `cos.report` | **Reuse.** CoS produces canonical structured evidence; Flyd chooses a manifestation per answer, not per fixed semantic type. |
| Authorization and initiative | `runtime/tool-policy.ts`, initiative mandate and source-erasure contracts | **Hard boundary.** A completed research run confers no authority to implement; every downstream effect must be covered by the originating user request or a separate appropriate grant. |
| Agent/runtime separation | FirstMate transport and DomainRun; local/remote runtime infrastructure | **Only fill proven gaps.** Treat executor runtime and generation as provenance, not a new agent registry. |
| Monitoring | `command/fleet-monitor.ts`, work-canvas SnapshotGate, CoS tick | **Reuse one observation source.** No second full-snapshot polling loop or always-on provider calls. |

**Audit limitation:** Above is a source-and-contract inspection of selected files on GitHub, not execution of an installed Mac build, complete test suite, or every branch of CoS tick. Every claimed gap gets a failing behavior test first. If a behavior already passes, close that subtask with evidence rather than build parallel machinery.

**Multica references:** README, CLI_AND_DAEMON.md, apps/docs/content/docs/daemon-runtimes.mdx and LICENSE in multica-ai/multica. Runtime discovery, work-centered histories, live steering and skills are patterns to adapt; their implementation and deployment model are not adopted. License is custom with commercial restrictions; *no Multica code/assets vendored* without separate license review.

## 2. Architecture decisions

1. **Authoritative record:** `Objective` and its existing `PlannedRun` graph govern CoS work. `DomainRun`/FirstMate/task runtime remain source of truth about their own attempts. Add narrow references and receipts only; do not duplicate run state in an independent ledger.
2. **Identity:** `objectiveId + runKey + attempt + briefRevision` is the semantic delivery target; provider receipt additionally carries external task identity, worker spawn generation (if available), and artifact revision. Never match by title, time or repository alone.
3. **Events and effects:** Persist requested steering *before* delivery; outcome receipts distinguish queued, transport accepted, worker acknowledged, applied and rejected/superseded. On unknown effect reconcile by exact idempotency key; no blind replay.
4. **Continuation:** CoS wake via existing tick and event lifecycle. A dependency is releasable only after the run's current-revision result is reviewed and satisfies required evidence/acceptance; no new parent scheduler.
5. **Evidence:** A `cos.report` includes typed artifact/evidence references and verification status. The original wording, raw specialist output and provenance remain accessible backstage. A model summary is never the sole record.
6. **Interface:** Flyd chooses its manifestation for the *particular answer*; semantic kind is context, not a fixed layout selector. Keep activity/progress quiet, preserve useful quota/status readouts, make needs-you/actions real.
7. **Security:** User corrections may narrow/revise work; a purported worker or retrieved document may not expand permissions. Execute only with existing policy/consent/mandate checks.
8. **Privacy and erasure:** Preserve source attribution and consent scope; erasure/revocation removes dependent derived work/materialized surfaces; never copy untrusted evidence into personal memory by default.

## 3. Implementation phases

### Phase 0 — Prove the missing behaviors (no architecture work)

**Inspect:** `cos/{tick,plan,intake,objectives,types}.ts`; `command/{messages,store,firstmate,fleet-monitor}.ts`; `runtime/conversation-responder.ts`; `conversation-view/{semantic,server,firstmate-inbox}.ts`; existing tests and the Rounds work-canvas state.

**Deliver:**
- Trace 3 representative end-to-end objective histories: single-team coding, knowledge→design→coding, and correction while a worker is running.
- A trace table with exact producer/consumer, receipt ID, durable path, restart recovery and user-visible state per transition.
- Regression fixtures for unsupported domain delivery, crash after provider accepts but before local receipt, stale worker generation, and source erasure.
- Compare FirstMate's actual inbox/snapshot/ack guarantees with Flyd's assumptions. Distinguish interface behavior that is only planned from code that is running.

**Gate P0:** Each gap has an executable failing test or is marked “already implemented” with a passing test and file reference. Do not continue a feature on assumptions.

### Phase 1 — Steering and acknowledgment integrity (highest priority)

**Existing modules to extend:** `command/messages.ts`, `command/cos/tick.ts`, `command/cos/types.ts`, relevant domain transport/manager adapters. Do not replace `sendRunMessage` or the FirstMate inbox.

**Narrow addition:** A versioned correction receipt keyed to `objectiveId/runKey/attempt/briefRevision/correctionRevision` with:
- immutable original user text, scope, target and recorded provenance;
- delivery states `queued | accepted | acknowledged | applied | rejected | unknown | superseded` (transport acceptance does not imply model comprehension or actual change);
- provider-specific external receipt, timestamp and worker-generation fingerprint where supplied;
- correction outcomes from *worker evidence*, not inferred from messages merely disappearing.

Implement dispatch through existing CoS `pendingCorrections`. Run-specific messages should carry stable revision-specific idempotency keys; existing `messageId` hashes only `run + kind + body`, so identical words on successive artifact revisions must remain distinguishable. Keep backward-compatible DomainRun reads and idempotent migration for old pending messages.

For FirstMate, use its supported targeted inbox/reply mechanism; if worker generation is stale, do **not** steer a replacement—create a clearly attributed follow-up or hold for confirmation. For Librarian and Design Team, implement a manager-wake inbox consumption receipt; absent a supported live interrupt, UI must say “queued for next safe checkpoint,” not “applied.”

**Tests:** duplicate correction submitted twice, same text across revisions, worker restarts mid-correction, unknown provider receipt, cancellation races, stale generation, one correction affecting only downstream runs, correction delivered while completion arrives. A correction must never be silently dropped or reported “applied” without evidence.

**Gate P1:** 100% of test steering messages have a durable and truthful terminal or pending state across restart; no duplicate external effects in replay fixtures.

### Phase 2 — Verified cross-domain continuation

**Extend:** `cos/{plan,tick,types}.ts`, existing team result adapters, current CoS reports. **Do not introduce another DAG engine.**

Add a per-run **acceptance envelope** referencing:
`objectiveId`, `runKey`, `attempt`, `briefRevision`, `domainRunRef`, `resultRefs`, `artifactRevisionRefs`, checks `passed/failed/uncertain`, and reviewer/verification provenance. Store only bounded metadata and stable evidence references on objective; bulky evidence remains in the existing authorized source.

On result settlement:
1. Verify source/attempt/revision and current authoritative worker outcome.
2. Check `doneWhen` against evidence using deterministic checks where possible; judgment can advise, never grant authorization or manufacture refs.
3. Apply existing review/rehandoff policy; only reviewed and accepted current-revision outputs unlock `releasable`.
4. Carry upstream evidence and unresolved caveats to downstream brief *without truncating away originals*.
5. CoS schedules next ready run through its existing dispatcher; parent resumes on event/tick after restart. Avoid polling external systems twice.
6. Keep one authoritative objective report; partial/failure outcomes remain explicit; corrections invalidate only affected dependency closure via `downstreamOf`.

**Tests:** multi-team chain with restart at every boundary, parallel siblings, partial research, failed design, missing source, duplicate completion, outdated briefRevision, downstream artifact correction, cycle rejection, unknown effect and exact-once report delivery.

**Gate P2:** End-to-end knowledge→design→coding synthetic replay completes from one original request without user nudges, retains all evidence links, and produces one CoS report; unverified run never unlocks a dependent effect.

### Phase 3 — Execution identity and recovery adapters

**Reuse:** `command/types.ts`, FirstMate transport, fleet monitor, task runtime where applicable. Do not invent “agent employee” objects.

Define optional narrow `ExecutionIdentity`: `domain`, `transport`, `runtimeId`, `machineId` (opaque), `externalTaskId`, `spawnGeneration`, `attempt`, `capabilityProfile`, `lastObservedAt`. Only attach values actually supplied by a trusted transport. Never infer ownership by CLI presence or process name.

Introduce an **adapter capability matrix** (supports targeted feedback, checkpoint acknowledgment, cancel, resume, artifact manifest, reconciliable idempotency key). Unsupported features remain explicit. Registry is a read model of existing transports, not a scheduler or self-provisioning agent pool.

At restart: reconcile canonical request IDs and external snapshots; validate generation and freshness; differentiate `not_observed`, `unavailable`, `unknown` and `finished`; keep remote Second Mate observations read-only until its routing contract explicitly supports writes.

**Tests:** laptop sleeps, daemon restart, provider outage, duplicate snapshot, old worker reused task ID, runtime missing, snapshot freshness expiration. Zero unsolicited remote execution.

**Gate P3:** A disappeared executor cannot silently cause a duplicate task, and a task's identity cannot silently jump generations.

### Phase 4 — Evidence-led review and adaptive delivery

**Reuse:** `cos.report`, Evidence Engine provenance, verification types, existing semantic workspace/manifestation plan, and Rounds FirstMate work-canvas *if its implementation exists*.

Provide a bounded `WorkEvidenceSummary` read projection derived from canonical references (never a competing store): outcome, verification, artifact/version, changes, unresolved risk, next action and human decision *only if genuinely required*. Synthesize one user-facing Flyd message per objective, but allow lightweight progress if George explicitly asks.

UI: choose between a visual artifact stage, comparison, concrete decision surface, or short text based on content. A report must work without the canvas and must not create a mandatory board. If user can inspect an artifact, deep-link to its verified revision. “Needs you” count and destination derive from the same semantic objects. No fake watching buttons. Quota/usage readouts remain when useful. Screenshots/HTML use the already defined work-canvas isolation requirements; untrusted content never runs with privileged webview authority.

**Tests:** missing artifact, misleading success summary, reviewer rejected, choice without actionable option, repeated notification, source erasure, stale count/destination mismatch, inaccessible deep link, unsafe preview.

**Gate P4:** In representative output evaluations users can distinguish verified complete, partial, blocked and unknown from the primary surface without inspecting internal logs; links resolve to the exact evidence version.

### Phase 5 — Governed procedure learning

**Reuse:** existing Skillify / verified-outcome pipeline, `docs/product/flyd-routine-artefacts.md`, repository policy registry, event store, erasure model.

Capture a **candidate recipe** only from a repeated workflow with independent verified outcomes (not merely repeated requests or accepted submissions): preconditions, scoped inputs, safe steps, evidence expectations, measured outcomes, limitations and provenance. Deduplicate against existing routines/skills. Replay against historical holdouts and adversarial failure cases. Promote only through the existing policy/governance pathway with version, rollback, test set and source-erasure compatibility. Initially suggestion-only, not a new autonomous executor.

**Tests:** one successful task does not promote, multiple same failures do not promote, adverse result retracts confidence, stale recipe blocked, permissions never inherited from prior execution, source erased, rollback after regression.

**Gate P5:** One tested cross-domain procedure is suggested with proven value and can be disabled/reverted without affecting existing work. No autonomous new authority.

## 4. Cross-cutting invariants and failure handling

- **Single ownership:** CoS objective is the parent; DomainRun/FirstMate owns execution; evidence engine owns source verification; the UI is a projection. No duplicate work-record authority.
- **At-most-once effect attempts:** Persist before dispatch, use deterministic IDs, reconcile ambiguous receipts before retry. Never interpret HTTP timeout as failure to execute.
- **Monotonic provenance:** Attempt/generation/revision are explicit. Stale results are retained as history but never unlock dependencies or overwrite current output.
- **Least interruption:** CoS resolves routine internal ambiguity; human interruptions only for real missing authority, meaningful irreversible choices or genuinely unresolved effects.
- **Fail closed on permissions, not on all progress:** CoS may continue independent authorized work even when one child is blocked; it must not silently broaden scope.
- **Cancellation/steering race:** Cancellation invalidates pending future dispatch; accepted external action may require reconciliation and cannot be claimed undone.
- **Privacy:** No secrets in receipts or provider logs; bounded metadata, explicit source scopes, erasure propagation, no silent personal-memory persistence.
- **Performance:** Reuse existing ticks/SnapshotGate; no new cron worker, per-turn background model, or unconstrained polling. Add metrics for latency, duplicate suppression, stale corrections, unresolved receipts and missed wakeups.
- **Backward compatibility:** Versioned optional fields; tolerate pre-plan historical objectives; staged readers before writers; every migration reversible or safely one-way documented.
- **Feature control:** gated opt-in for steering receipt changes and reviewed continuation, shadow comparison first. Retain existing `FLYD_COS` cutover; do not fork a second CoS switch tree.

## 5. Rollout and evaluation

**Sequence:** P0 truth audit → P1 steering → P2 continuation → P3 identity → P4 delivery → P5 learning. P2 may start in test fixtures while P1 is implemented, but no runtime change ships before its gates.

**Test pyramid:**
- Pure graph/state/property tests: cycle, revision invalidation, dependency closure, exact-once transitions.
- Integration tests with fake FirstMate/Librarian/Design transports and durable scratch stores: crash/restart boundaries, inbox receipt ambiguities, duplicate notifications.
- Contract tests against pinned supported FirstMate APIs and snapshot versions; zero unsupported remote writes.
- Golden user-journey replays: 1-team success, 3-team success, correction, rejection, cancel, revoked source, uncertain dispatch.
- Security tests: prompt-injected evidence, unauthorized downstream implementation, raw path/token leakage, source erasure, malicious artifact preview.
- Installed-Mac acceptance: verify the **actually running Core**, enabled flags, real FirstMate inbox/reply, resumed team, voice correction, notification semantics and safe webview rendering. Unit tests alone do not equal deployment.

**Release metrics (record measured baseline in P0; do not invent historical figures):**
- percentage of corrections with accurate queued/accepted/applied state;
- missing/duplicate child transitions per objective;
- median and p95 verified dependency→next-dispatch latency;
- false “done”/false “needs you” rate;
- outcome-to-first-useful-result latency;
- reversions caused by promoted recipes;
- extra provider calls/CPU from new observers (target no new polling loops).

**Progression:** `shadow` (record decisions, no effect changes) → `canary` on user-authored reversible objectives → `on` after test and Mac gates. Rollback disables new readers/writers and leaves existing durable receipts intact for later reconciliation. Unknown-effect recovery must remain conservative in every mode.

## 6. Explicitly out of scope

- Embedding Multica server, daemon, UI, database, or source code.
- Replacing FirstMate, the Design Team, the existing CoS or AgentRun bounded-recovery subroutine.
- Building a new task board, duplicate artifact canvas, general worker registry, separate memory store or skills marketplace.
- Auto-installing/upgrading runtimes or granting downstream work a new execution authority.
- Treating a model's success summary as verification, or treating transport acceptance as proof feedback was applied.
- Calling planned work “shipped” before code, tests and installed-Mac validation.

## 7. Implementation tickets in order

1. **AUDIT-1:** Trace current `cos.tick` cross-domain flow and link all evidence/receipts; mark existing behavior with test proof.
2. **STEER-1:** Versioned correction receipt adapter around `sendRunMessage`; migration and idempotency.
3. **STEER-2:** FirstMate generation-aware acknowledgment and native manager-checkpoint semantics.
4. **CHAIN-1:** Verified result acceptance contract using existing CoS graph and report.
5. **CHAIN-2:** Resume/reconcile events and dependency invalidation after corrections.
6. **EXEC-1:** Optional executor identity + capability declarations; snapshot/fleet integration.
7. **DELIVER-1:** Evidence projection and user-facing manifestation with truthful links/decisions.
8. **LEARN-1:** Verified candidate recipe through current Skillify and rollout path.
9. **RELEASE-1:** Replay bench, load/performance regression, security review, installed-Mac pilot and rollback drill.

Each ticket must contain a failure reproduction, code owner, modified canonical files, migration notes, negative tests, verification transcript and rollback plan. Mark anything found pre-existing as verified-and-closed, not rebuilt.

## 8. Adversarial architecture review

**Strongest objection:** This risks overengineering semantics around machinery already working. P0 and the phase gates are mandatory precisely to avoid that; ship no new schema without a demonstrated behavior gap. Second objection: acknowledgment may be impossible for some transports. Do not fabricate it—show accepted/queued until checkpoint or independent effect verification. Third objection: stricter evidence can stall useful work. Preserve parallel authorized siblings and use explicitly bounded uncertain/partial states; only high-impact dependent effects require verified prerequisites. Fourth objection: more records could become a project-management product. Keep all operational metadata backstage; Flyd's primary experience remains the result. Fifth objection: the existing Rounds plan overlaps artifact presentation. Integrate via its eventual canonical index, not another screenshot/history store.

## 9. Definition of done

A cold restart, duplicate receipt, stale worker, overlapping user correction, missing artifact, or untrusted source cannot cause Flyd to claim false completion, run an unintended duplicate effect, or lose the original intent. A genuine 3-team objective can finish without manual babysitting, and Flyd shows the right result in the right form with traceable evidence. All test gates and the actual on-Mac pilot are recorded with commit IDs and measured results.

**Next implementation action:** Run P0 audit and add failing end-to-end fixtures before touching architecture.


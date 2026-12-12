# Flyd Decision & Quality Loop — Source-grounded Implementation Plan

**Date:** 12 December 2026  
**Status:** Planning-only on GitHub PR #488, revised after an adversarial source pass; no product code, merge, CI or installed client verification.  
**Companion:** `2026-12-12-flyd-decision-quality-loop-prd.md`  
**Review baseline:** current connected `main` HEAD `736d0a7709aefa976e9e8a676aee07e173255a07` as returned by GitHub commit search, 12 Dec 2026; this PR branches from main. Open PR #478 (chat erasure) and merged/closed #483 (Living Memory R0) require explicit source reconciliation. Recheck at implementation, do not assume branch PR work is live.  
**Precedence:** `AGENTS.md` and canonical personal-intelligence product authority > this plan > optional external design tools.

## 0. Decision: augment, do not rebuild

Build a thin **Decision & Quality Loop** around established Objectives, CoS wait/receipt authority, entourage leader reviews, Flyd chat projections, Liesel and Workspace. No new task ledger, shared inbox mutation table, duplicate notification dispatcher or independent orchestration engine. Feature flags allow safe reversion of UI/new quality behavior without changing existing Objective records. A measurable end-to-end vertical slice comes before expanded UI or speculative agents.

### Alternatives evaluated
| Option | Impact | Effort | Risks | Reversibility | Decision |
|---|---|---|---|---|---|
| Integrate Impeccable Loop wholesale | Fast coding-agent decisions | Low–medium | Separate authority/account/privacy, narrowly coding-centered | Medium | Use only free local design tools in isolated evaluation; do not adopt as Flyd's control plane |
| Build standalone Flyd approval/inbox service | Broad, superficially fast UI | High | Duplicate source of truth, erasure/permissions races, more work for user | Low | Reject |
| **Thin derived cards + hardened existing waits + independent quality contracts** | Highest durable effect; extends to life/business/design | Medium–high | Existing reliability defects need real resolution | High with flags | **Choose** |
| Unusual: fully autonomous CoS handles all asks internally | Low user interruption | Medium | Unsafe silent consent, design judgment bypassed | Low | Reject universal autonomy; allow internal, authorized choices only |

## 1. Current source evidence and dependency map

### Code confirmed by direct fetch/search
- `cli/src/command/cos/types.ts`: `Objective`, `ObjectiveStatus`, `waitingOn`, `reportIds`, `pendingReport`, `finalOutcome`, `decisionReceipts`, `briefRevision`, `KnownLine`, `leaderReview`, `AvoidConstraint`. **Extend minimally**, do not add parallel models.
- `cli/src/command/cos/objectives.ts`: canonical per-Objective persistence and mutations. Lock/revision behavior must be reused.
- `cli/src/command/cos/tick.ts`: work progression, result reporting, recovery seam; see 7 Dec review.
- `cli/src/command/cos/steer.ts`: decision acceptance, exact report/run receipts, pending delivery. The existing logic is the only user-answer write authority.
- `cli/src/command/entourage/decisions.ts`: decision handover key, claim/ack and narrow non-effectful preference coalescing. Preserve exact action isolation.
- `cli/src/command/cos/bridge.ts`: `projectFlydCosInbox` is expressly **read-only**; never use as action authority.
- `cli/src/conversation-view/cos-objective-chat.ts`: derived current wait/outcome cards keyed `cos:offer:<objectiveId>:<reportId>` and `cos:outcome:<objectiveId>`; session/project restrictions and no duplicate `answerTurn` outcome.
- `cli/src/conversation-view/render-receipts.ts`: server-validated `desktop-view` render receipts; rendering is not reading.
- `cli/src/conversation-view/server.ts`, `page/script-messages.ts`: existing chat endpoints and client display; review exact live implementation before UI modifications.
- `cli/src/command/scheduler.ts`, `work-change.ts`: event wake hints, filesystem change observation, 15s recovery sweep. Cross-process timing requires measurement.
- `cli/src/runtime/meeting-prep.ts`: source-owned meeting attempts that must project persistent progress/failure into chat, Google Calendar authority distinct from mail/Drive.
- `cli/src/command/design-mate.ts`, `cli/src/command/design-board.ts`, `cli/src/command/followup.ts`: existing visual lab and review/feedback flow; do not duplicate Liesel.
- `cli/src/conversation-view/page/script-workspace.ts`, `cli/src/workspace/`: Excalidraw-based user-owned workspace; image handoff and Mac verification gates already noted.
- `cli/src/council/taste.ts`, `taste-checks.ts`, `taste-skills.ts`: existing evidence-based scoped preferences, vetoes, skill generation.
- `cli/src/command/entourage/rounds.ts`, `cli/src/command/cos/types.ts`: standing responsibility, accountable leader, and independent checker concepts.

### Already-written plans: reconcile before any work
1. `docs/plans/2026-12-07-flyd-objective-ticket-reliability-plan.md` and `docs/audits/2026-12-07-objective-reliability-implementation-review.md`: source erasure, missing archived reports, 8×8 faults, installed Mac / remote iPhone, decision replay, wake measurement. These are prerequisites, not duplicate work tickets.
2. `docs/plans/2026-12-06-flyd-cos-shared-inbox-attention-continuation.md`: source-bound shared inbox, Google-only meeting visibility, event wake; do not recreate.
3. `docs/plans/2026-12-08-flyd-user-invoked-creative-workspace.md`: actual image bytes and reference roles, follow-up preservation, Liesel feedback recovery, native WKWebView. Do not sidestep.
4. `docs/product/flyd-entourage.md` and `docs/plans/2026-12-08-flyd-entourage-r6-rounds.md`: professional leaders, rounds, attention and limits.
5. `docs/product/flyd-taste.md` and memory ablation/operational-learning plans: preference promotion remains subject to governed memory and evaluations.
6. `docs/product/flyd-optimistic-decisions.md`: existing prompt-level initiative/judgment; do not replace or treat as action permission.

### Known unresolved concerns at source-review baseline
The 7 Dec adversarial audit reports that some P0 fixes were in PR #434, but installed Mac, true cross-host mobile, 64-case fault matrix, independent-process wake, erase/write concurrency, source erasure and fallback session routing were not proven. Confirm whether #434 and related PRs were subsequently merged and whether later commits altered behavior. Do not import old audit conclusions as necessarily current truth.

## 2. Project work breakdown and dependency graph

```text
T0 exact HEAD + active PR audit + installed inventory + baseline
  ├── T1 reconcile safety gaps / exercise Objective fault harness
  │      ├── T2 typed decision projection + explicit action contract
  │      │      ├── T3 compact chat cards + Mac verification
  │      │      └── T4 authorized phone routing + rendering verification
  │      └── T5 true outcomes / metrics
  ├── T6 quality evidence adapters (existing CoS contract)
  │      └── T7 browser journeys and design visual review pilot
  ├── T8 Workspace→Design Mate→Liesel evidence path (existing R6 gates)
  │      └── T9 visual variant cards / annotation handoff
  └── T10 behavior learning evaluation, after provenance/erasure check
         └── T11 staged autonomy/attention pilot
```

Critical path: **T0 → T1 → T2 → T3 → T5 → pilot**. No need to wait for advanced design UX to prove real value. T6 and T8 can proceed independently *only where their codepaths do not conflict with Objective safety changes*.

## 3. T0 — Audit current truth (P0, prerequisite; no implementation)
**Owner:** FirstMate + independent reviewer.  
**Actions:**
1. Capture `main` commit SHA, open PR list and branch relationship. Read `AGENTS.md` and canonical product authority. Compare 6–8 Dec plans with HEAD; label each acceptance requirement `implemented-source`, `tested`, `installed`, `unknown`, `blocked`, `superseded`.
2. Inspect existing `Waiting` and action receipt structure completely (especially auth generation, recipient/scope and `briefRevision`). Find any UI route that still bypasses `answerDecision` or uses a stale plain-text reply.
3. Draw actual data path for chat request -> Objective -> CoS tick -> report -> wait -> message -> `/api` -> client -> user action -> steer -> worker -> final report. Include local Mac, hosted mobile and browser differences.
4. Audit `FlydDesk`, `FlydSource`, `entourage-chat`, `deferred-answer`, notices/delivered and terminal reports to map message duplication; inspect original session fallback behavior.
5. Capture baseline: all tests and lint/build (before changes), screenshot the current Mac/phone UI where available, record actual configured canonical owner and auth, success and error traces. Do **not** read additional personal data without authorization.
6. Audit current external provider authorization, Objective erasure fencing and explicit decision consent. Re-run incident reproduction and exact tests from PR #434.
**Artifacts:** exact-source inventory, dependency/diff map, baseline test log, risk list, definition-of-done status table.  
**Exit:** no architectural mystery about who owns a wait, renders it, applies a reply or authorizes mobile access. If device unavailable, mark install status unverified and continue source work only.

## 4. T1 — Repair Objective/report/decision integrity (P0)
**Primary paths:** `command/cos/{tick,objectives,steer,types}.ts`, `command/entourage/decisions.ts`, `conversation-view/{cos-objective-chat,entourage-chat,render-receipts}.ts`, `runtime/delivered.ts`, matching focused tests.  
**Do not rewrite safety mechanisms shown to work; only fix verified gaps.**

### Required properties
- Recover `pendingReport` before new intake/dispatch; after process death, either complete the originally committed wait/outcome, release safe uncommitted intent, or emit inspectable failure. Never leave an orphaned Objective indefinitely silent.
- Every model invocation, report append, decision acceptance and effect dispatch checks source authority; make erase/permission generation coherent across stores. Where physical atomicity is impossible, fence via monotonic source epoch and canonical compare before effect. Add reproducible race test.
- Accept one choice only for current `Objective.id`, `reportId`, `briefRevision`, run/source version, target/effect scope, permission epoch. **No effect based on echoed natural-language text.**
- Preserve idempotency: same user action id returns same receipt; two competing answers settle deterministically and one is rejected; late model return cannot resurrect superseded question.
- Maintain stable cards from source; never infer `read` from receipt `rendered`.
- Reconcile unknown provider effects by receipt, not blind retry.
- Do not suppress existing notification route until a replacement is shown in the installed target client.

### Test suite: 8 fault points × 8 perturbations (64 executed scenarios)
**Kill points:** before Objective intent; after intent before report event; after report event before committed wait; after committed wait before projection; after projection before client render; after user submission before receipt commit; after receipt before worker effect; after effect before final verified result.
**Perturbations:** process death/restart; duplicate scheduler tick; two simultaneous submitters; source erasure; project/authorization change; agent version/recipient change; offline/foreign client; provider timeout/ambiguous result.
For each cross product, specify expected authoritative state, allowed effect count, visible card, source boundary and recovery state. Not all cells have an external effect; assert non-effect where applicable. Include property-based interleaving tests and seed logs. Prior 8×8 requirement is **not satisfied** by saying a folder has 64 test names; execute and record assertions/traces.
**Exit:** all fault cases pass, no unauthorized effect, no duplicate actionable wait, no missing-report silent hang, no false render/read claim. If races remain, block user-action UI release.

## 5. T2 — Typed decision view model and action resolver (P0/P1)
**Principle:** derive from Objective; persist only necessary narrowly typed evidence/metadata and receipts, not a new queue.

### Proposed projection type (view-only; adjust to actual schema)
```ts
type DecisionCardView = {
  presentationId: string;       // derived e.g. cos:offer:<objective>:<report>
  objectiveId: string;
  reportId: string;
  sourceRevision: number;
  briefRevision: number;
  sourceVersion?: string;
  kind: 'choice'|'approval'|'review'|'clarification'|'blocker'|'outcome'|'attempt';
  state: 'open'|'working'|'verified'|'short'|'unverified'|'failed'|'withdrawn'|'unknown';
  question: string;
  recommendation?: { optionId: string; reason: string; evidenceRefs: string[] };
  options?: Array<{ id: string; label: string; consequence?: string; evidenceRefs?: string[] }>;
  evidenceRefs: string[];
  scope: { projectId?: string; sessionId?: string };
  updatedAt: string;
  canSubmit: boolean;            // server derived, NEVER permission grant
};
```
Keep the *immutable action offer* alongside existing waiting/report authority or compute it from existing trusted report detail; if options are derived from model text alone, treat them as labels and map to separately trusted opaque option IDs. Do not introduce recipient/authorization fields that are set by untrusted card JSON.

### Implementation
- Factor `projectDecisionCard()` from `readCosObjectiveChat` as a pure source-authorized view function, keeping current text fallback for compatibility.
- Define typed `ConversationMessage` optional `presentation`/`reference` payload with bounded length and a schema version; keep current IDs so card remains in place. Ensure erasure removes it and no unauthorized project scope leaks.
- Add server handler `submitDecision(presentationId, optionId, submissionId, clientSession)` that validates current source then calls existing `answerDecision`/steer authoritative route. Prefer reusing existing endpoint if it already provides these guarantees; **no second resolver**.
- Server-side freshness on every action; return explicit `superseded`, `unavailable`, `not_authorized`, `already_resolved` or `accepted` with current authoritative card snapshot. Unknown connection status must never count as approval.
- Preserve exact scope for project root and session; normalize project identity by canonical registered project ID rather than human name/basename when possible.
- Keep meeting prep `attempt` on its existing source-owned path; adapt only the renderer type, not its authority.

### Tests
- Pure projection matrix: open, superseded, answered, cancelled, short/unverified, source erased, expired, mismatch project, missing event store, no report.
- HTTP auth/CSRF/session tests; forged alternative, changed report/version, replay of exact nonce, simultaneous choice A vs B, offline/resume.
- Non-`answerTurn` outcome and `answerTurn` deferred final must not duplicate.
**Exit:** typed cards match text fallback and remain strictly read-only; actions only through authoritative existing path.

## 6. T3 — User-facing chat card (P1)
**Paths:** `cli/src/conversation-view/page/script-messages.ts`, corresponding styles/templates, conversation server; Mac host adapter if required. No new chat tab/inbox.

### Component behavior
- One compact source-owned card: clear question, *recommended* option (if backed by rationale), up to 3 choices, `More detail`, `Not now`/snooze only if existing policy supports it, optional `See work` deep link. Compact, editorial, low-motion; no animated status pulse.
- Expanded view: side-by-side annotated alternatives or evidence details from authorized artifact refs; captions state whether screenshot/render/replay/LLM explanation is actual evidence.
- Disable controls while processing, but **do not discard pending submission on a spinner**. On reload, query current Objective; explicit refused/superseded UI; never celebrate before canonical acceptance.
- Support keyboard 1–3 when focused, Enter, Escape, screen reader labels, reduced motion, touch targets. Keep action labels literal ('Approve sending to X') instead of opaque 'Ship it' for side effects.
- Card receives `updatedAt`/revision diff and updates *in place*. Do not auto-scroll ongoing conversation or steal focus while working. No duplicate push on unchanged content.
- Outcome shows actual verified/short/unverified, source or link to artifact, not agent narration. Failed meeting prep remains visible as required by earlier plan.

### Installed acceptance
Mac installed Core (WKWebView): real objective, open actual card, restart, correct approval applied once, correct outcome; screenshot and trace receipt. Also test blocked/failure path, keyboard, paste/drop, narrow viewport, reduced motion. Don't conflate Chrome test with native WKWebView.
**Exit:** real, source-authenticated Mac flow works; never alter unrelated UI when card arrives. Record p50/p95 on actual test run.

## 7. T4 — Mobile continuity (P1, independent gated release)
**Paths:** `cli/src/mobile/{entry,server}.ts`, canonical Mac owner transport, auth/session paths, `render-receipts.ts` (separate client types), device UI.

- Identify canonical Objective owner process and storage. If phone hits separate Hetzner state, implement an explicitly authenticated **read/act proxy to canonical owner** or documented supported sync transport; never copy Objective snapshots as a second authority. No approval accepted offline against stale copy.
- Distinct render receipts `desktop-view` vs approved mobile client; a server response, notification fetch, or projected payload is not actual device render.
- Revalidate session+project scope, consent generation and offer identity at owner on each read/act; bind action to signed-in user and origin. Retract active decisions after source deletion even when a cached card remains displayed.
- Offline: present stale card without actionable approval and clearly mark disconnection; resume read on reconnect. Allow draft notes only if explicitly non-effectful and safely synced.
- If no secure transport is feasible in this release, keep mobile decisions read-only/unavailable, record an explicit blocker, and do not claim end-to-end mobile support.
**Exit:** authenticated, installed phone with source owner connected, actual render receipt, one action resumed from phone; negative tests for foreign user/host/offline/revocation. Independent of Mac acceptance.

## 8. T5 — Status, performance, observability (P1)
- Derive real metrics from existing Objective, event, delivery and render receipts, not fabricated rosters. Store aggregate counts and trace IDs with source-safe retention and per-project scope.
- Track created/accepted/waiting/settled, `finalOutcome`, projected/rendered/unknown, notification attempt, decision age, restart recovery, duplicate/dropped responses, quality gate results, provider reconciliation, spend known/unknown.
- Separate action `accepted`, worker `resumed`, downstream effect `confirmed`, verification `pass`, message `rendered`. A 'success' trend must use the correct denominator.
- Set instrumentation baselines and a capped pilot; no constant polling for dashboard charts.
- Test scheduler idle behavior under 100 stored Objectives and 10 concurrent runs with provider network disabled; all model work requires actual changed work. Measure event wake vs 15s sweep. Do not set arbitrary latency SLA without baseline.
- Pele graph remains a read-only diagnostics projection, hidden unless explicitly opened.
**Exit:** at least one real objective trace reconstructs every stage with no unsupported status label; privacy/retention test covers erasure.

## 9. T6 — QualityContract and domain evidence adapters (P1/P2)
**Paths:** `cos/types.ts` or adjacent typed contract, `cos/tick.ts` final acceptance seam, leader reviews, command domain adapters. No competing verifier.

### Proposed contract
```ts
type QualityEvidence = {
  contractVersion: number;
  objectiveId: string;
  runKey: string;
  briefRevision: number;
  sourceVersion: string;
  required: Array<{ id: string; description: string; method: string }>;
  observations: Array<{
    requirementId: string;
    verdict: 'pass'|'fail'|'unknown'|'not_applicable';
    sourceRef?: string;
    observedAt?: string;
    reviewer?: string;
  }>;
  independentReview?: { result: 'pass'|'short'|'unverified'; rationale: string; evidenceRefs: string[] };
  status: 'pass'|'short'|'unverified'|'blocked';
};
```
Do not trust a model-authored `pass` alone; hard gates require artifact/test receipts. Existing CoS final acceptance remains authoritative over this supporting evidence.

### Initial domain adapters
- **Engineering:** precise lint/build/test commands, reproducible failures, unchanged test authenticity, CI SHA/branch provenance, installed smoke tests when required.
- **Design:** contrast/overflow/legibility/pattern detector, independent qualitative critique in fresh context, expected product constraints, before/after visual and responsive/touch checks.
- **Research:** source coverage, dates/event dates, primary evidence, conflict/unknown declaration, citation tracing; no invented fresh activity.
- **Communications:** recipient/attachments/consent checked, drafts separated from sends, material terms and liability surfaced, actual send receipt only after authorized downstream confirmation.
- **Life/mentor:** do not fabricate 'verified success' from subjective coaching or strategy output; distinguish advice delivered from observed outcomes.

### Impeccable tactical evaluation (opt-in isolated)
- Audit current license and exact installed scripts, dependency/SBOM and network behavior. Trial **free local detector/critique** against a disposable non-private frontend fixture with no account/telemetry consent. Compare findings to Playwright/accessibility baseline. Do not assume the detector covers Flyd native WKWebView. Any private project usage requires consent review; Pro optional, not foundational dependency.
- If tooling is useful, wrap as an optional adapter with `available|unavailable|skipped` record and bounded time; never silently fail-open a required gate.
- Independent critique separate from detector on first pass, combine after. Human-reviewed project-scoped intentional exceptions only.
**Exit:** one real Design Mate run provides reproducible detector report + independent critique + acceptance verdict, and one intentionally broken case fails.

## 10. T7 — Browser journeys and product usability (P2)
- Build Playwright-based fixed journeys on local controlled site: review pending card, choose option, open evidence, undo non-effectful selection, change project, return after restart, offline/reconnect, mobile narrow viewport and touch gestures.
- Run deterministic journeys first with assertions and recorded screenshot/video/DOM steps. Add **bounded persona variations** (different motivations, device constraints, low patience) as supplementary discovery, not sole go/no-go signal.
- Distinguish actual task failure, friction, inability to run, and test infrastructure failure. Record replay artifact and minimal findings linked to Objective/commit.
- Run at least one real human exploratory test for major interface shifts. Synthetic personas cannot certify usability.
- No agent-driven production transactions, emails or external action through persona tests.
**Exit:** stable replay and at least one detected regression before final design signoff.

## 11. T8–T9 — Visual handoff and variant steering (P2, dependent on Workspace R6)
- First fix existing real pixel path (desk `view/asks/images` vs Design Mate accepted root), safe image validation, `references` vs `shots`, follow-up context reattachment, exact byte availability, Liesel feedback capture/replay. These already have detailed instructions and tests in `2026-12-08-flyd-user-invoked-creative-workspace.md`; **link instead of reimplementing**.
- Define result artifact manifest pointing at actual Liesel version(s) and selected Workspace evidence. Do not duplicate Liesel rendering/annotation engine.
- Display at most 3 truly distinct alternatives with purpose, fit, difference and explicit recommendation; if only one viable alternative exists, say so instead of cloning variations.
- User annotations must be explicitly sent as a correction through Flyd; mere notes on Workspace are not worker instructions.
- Ensure choice of variant routes through same Objective source revision and existing Design Mate follow-up, and validates current Liesel version. Hold if source changes before application.
- Preserve proposed asset imports/exports and user-owned Workspace selection; don't automatically open or move the canvas.
**Exit:** one actual Workspace screenshot + inspiration reference reaches Design Mate as pixels, remains available in second iteration, compares actual versioned results in chat, user choice resumes correct Objective and updates source version.

## 12. T10 — Tested taste learning (P2)
- Reuse `cli/src/council/taste.ts` and existing operational-learning plan; never persist raw foreign document suggestions as George's preference.
- Add feedback-event link to exact artifact/choice and evidence; map explicit corrections vs weak approval. Prefer replayable small eval set before any complex personal preference scoring.
- Candidate lifecycle: `observed → scoped_candidate → replayed → protected_cases_checked → promoted|rejected|deferred → monitored → reverted|expired`. Do not promote while original source is erased or consent missing.
- Measure against held-out task examples, not training prompts; include three realistic negative controls. A broad global visual rule from one project should be rejected or remain project-scoped.
- Add user-visible `Why did you do it this way?` response sourced to rule provenance and a safe `That isn't my preference` correction; no standalone preference dashboard needed.
- Perform memory policy and erasure audits, including counters/skill cache invalidation.
**Exit:** three representative previous mistakes show measurable improvement in held-out replays while keeping project specificity and revocability.

## 13. T11 — Autonomy/attention pilot (P2, after integrity)
- Pilot on bounded one-off and one standing responsibility with CoS. Each decision includes `owner`, `whyHuman`, `authorityUsed`, `whyNow`, `alternatives`, `effects`, `expiry` and result provenance.
- The classifier may downgrade importance and direct operational questions internally only if effect policy allows it. Never authorize an action by estimating confidence or calling it routine.
- Compare pilot vs baseline: interruptions per verified outcome, failed work visibility, resolution time, user correction frequency, model cost, rework and unsafe attempts.
- Silence is a measured decision: track quiet/ask/tell/act policy outcomes without adding visible chat noise. Explicit meeting attempt exception remains.
- Stop/canary rollback if missing outcome, wrong-client leak, unwarranted approval, activity/cost explosion or increasing user attention burden.
**Exit:** pilot demonstrates real reduction in routine user intervention with evidence of no permission or quality regression. If no benefit, revert autonomic ranking, retain reliable decisions.

## 14. Engineering protocol: per-PR decomposition
Keep PRs narrow; each PR includes touched paths, migration strategy, feature flag, test matrix, rollback, independent review and exact SHA. Proposed sequence, **not fabricated PR numbers**:

| PR | Purpose | Hard prerequisite | Objective done-when |
|---|---|---|---|
| PR-A | Audit/test-only baseline and 8×8 fault harness | Exact HEAD | Executable severity-ranked tests & source map |
| PR-B | Fix verified erasure/replay/fallback defects | PR-A | Safety faults pass; receipt/effect counts sound |
| PR-C | Pure typed decision projection/action bridge | PR-B | Source-backed exact cards + stale action blocked |
| PR-D | Mac decision card rendering and client acceptance | PR-C | Real installed Mac success+failure evidence |
| PR-E | Canonical phone owner read/act path | PR-C & owner topology proof | Authenticated device action; wrong owner/offline denied |
| PR-F | Unified supporting quality evidence and adapters | PR-A; independent of D where no overlap | Deterministic + independent review prove short and pass cases |
| PR-G | Browser journeys with replay & human review | PR-D & F | Real task run, negative case detected |
| PR-H | Workspace/Liesel versioned visual choices | Existing Workspace R6 completed | Real images and second-round context + stable visual choices |
| PR-I | Taste promotion backed by held-out eval | PR-F; memory gates | 3 behavior changes with rollback tests |
| PR-J | Bounded autonomous decision pilot | PR-D, F, I (E if phone part of pilot) | Reduced interruptions, safety preserved |

Avoid serial PR noise: CoS/release lead tracks these internally. User chat only reports meaningful milestones/outcomes or genuine user-only decisions. If one prerequisite is blocked, implement independent PRs rather than falsely declare entire program complete.

## 15. Tests, rollout gates and evidence ledger

### Automated checks on each integrated PR
- Read `AGENTS.md`; run `cd cli && npm run lint && npm run build && npm test` and focused CoS and touched-domain suites.
- Run full fault matrix after any change to `cos/tick.ts`, `steer.ts`, Objective store, erasure or external effect decision path.
- Test idempotency under simultaneous processes, source revoke and exact action changes. Record both success and failure traces.
- Verify no added noise to Flyd chat or mutation to Pele/Workspace without explicit user action.
- Run privacy/erasure and project/client isolation tests. Verify no raw private content in metrics and artifacts that outlives source access.
- Build and exercise actual macOS app/WKWebView; Linux/Chrome alone is not proof of native host behavior.

### Release gates (explicit evidence)
**Gate G0:** baseline and baseline known failures recorded.  
**G1:** Objective safety faults pass; stale/erased/foreign approvals never execute.  
**G2:** one Mac installed end-to-end decision, one failure, and proper fallback outcome traced.  
**G3:** one actual source-owned mobile flow proves canonical owner and auth; if not possible, label phone unsupported and keep old mobile behavior.  
**G4:** a Design Mate job proves deterministic + independent critique and a shortfall case.  
**G5:** correction-to-behavior replay shows improvement without safety regression.  
**G6:** bounded pilot demonstrates fewer unnecessary interruptions, no missing outcomes and controlled provider spend.

For each gate, capture: HEAD SHA, test scripts/output, client OS/build, live vs mocked, consent/source scope (without secrets), actor and expected effect count, resulting canonical Objective/report IDs, delivered/visible evidence, observed gaps, rollback SHA and responsible owner. Never label all gates done based on PR merged.

### Merge/pull and installed release
- Reconcile conflict with active PRs; independent source review before merge. Re-run CI on merge commit and exact integrated main.
- On George's Mac after pull: `cd cli && npm run lint && npm run build && npm test` plus focused suites; `flyd council memory-audit`; `flyd council status`; rebuild/install/restart Core and validate Mac/chat/graph/Design Mate/phone as applicable.
- Smoke test one **actual** start→decision→continue→verified outcome and one attempt→failure→visible chat report. Save receipts. Do not claim release based solely on GitHub Actions.
- Feature flag plan: `FLYD_DECISION_CARDS=0` restores text-only source-owned waits; `FLYD_QUALITY_CONTRACTS=0` restores current acceptance plumbing while retaining existing safety checks; `FLYD_PERSONA_JOURNEYS=0` disables additional browser tests; `FLYD_LEARNING_EVAL=0` disables new promotion behavior. Flags must not disable canonical consent, source revocation or real effect gates. Implement exact names only after checking current flag namespace and patterns.

## 16. Adversarial review: failure modes this plan must not hide
1. **False authority from pretty UI:** recommended choice is not authorization. Source-driven validation must be the last gate.
2. **Privacy of third-party tools:** Impeccable account-linked mode can transmit screenshot/report/design/taste data; do not connect it to private Flyd code or personal context without deliberate review.
3. **LLM self-grading:** independent critiques are still probabilistic. Hard correctness requires actual tests and human evidence where needed.
4. **Browser != native:** desktop browser persona tests don't validate WKWebView gestures, mobile authentication, the phone's different canonical host or permissions.
5. **No silent correction overwrite:** promoted taste can over-generalize from one project. Protect context-specific explicit instructions and reversibility.
6. **Card as a new app:** avoid a user-maintained inbox or notification settings complexity. Quiet chat cards are intentional.
7. **Source revocation after render:** already visible stale cards can exist briefly; accepting must fail at source boundary, and display should retract at next authenticated refresh.
8. **Unknown external effects:** notification/email/payment could have succeeded despite timeout; never auto-retry based only on absence of a local receipt.
9. **Token explosion:** more critiques, personas, and proactive rounds could worsen cost and noise; require changed-evidence gating and an explicit budget.
10. **Premature completion:** an Objective can be administratively closed but not independently verified; preserve `short`, `unverified`, and failure evidence.
11. **Meeting prep exception:** do not globally suppress required attempted/failed preparation cards just to reach a low-alert metric.

## 16A. Independent-pass adversarial verdict — plan R2

**Verdict:** strong destination, insufficient first-release contract in R1. The prior plan listed tasks but did not fully define the non-authoritative wire representation, how free-text `Waiting` maps to safe buttons, how pending approval survives source mutation, how to avoid duplicate verifiers, how current open erasure work interacts, or which genuine user outcome establishes value. R2 fixes those specifics. This is an independent *adversarial review pass* by the author using a separate source-first checklist, **not a claim that an external model/person independently approved the plan**.

### Source facts that change the design

| Inspected source | Observable fact | Correction |
|---|---|---|
| `command/cos/types.ts` `Waiting`, `WAIT_ANSWERS` | Options are human-readable strings; not typed effect authority | UI action IDs require canonical server mapping and source fence; unsupported wait kinds stay text |
| `command/cos/steer.ts` `answerDecision` | Source and receipt validation live here | One guarded acceptance boundary, no direct UI-to-worker dispatch |
| `conversation-view/cos-objective-chat.ts` | `cos:offer:` stable message ID, scoped session/project, `answerTurn` excluded from duplicate outcome | Reuse ID and routing, do not add second notification or result for original chat turn |
| `conversation-view/render-receipts.ts` | `desktop-view` render ACK is only metadata and explicitly not read proof | Do not infer read/seen/mobile delivery; instrument user-visible client evidence separately |
| `command/cos/bridge.ts` | Shared inbox is read-only Objective projection | No inbox mutation API or task ledger |
| `command/cos/tick.ts` | Existing CoS report/recovery and independent acceptance/checker | Adapter evidence feeds current acceptance, not a second checker or new report status |
| `AGENTS.md` 12 Dec | Next pull includes mandatory Memory 2.0 and Living Memory/Manolis follow-ups; tests required after merge/pull | Preserve these operational gates; no blanket personal-source read |
| Open PR #478 | Full chat-erasure sweep is concurrent unmerged work | Do not implement competing erasure changes on this PR; resolve integration and tests before any card launch |
| `docs/product/flyd-personal-intelligence-prd.md` | Local-first canonical event authority, one writable owner, separate PRESENT/LEARN/effect grants | Never put approvals or policy promotion in UI/application stores |

### R2: strict vertical slice with no invented plumbing

**V0 — source-truth test:** selected real Objective -> current Waiting -> `readCosObjectiveChat` -> desktop projection. Assert same Objective/report IDs, correct project, no second `answerTurn` response; repeat when original session is closed and source is revoked.

**V1 — pure offer mapping:** in a new small module adjacent to the CoS view projection, implement `projectDecisionOffer(objective, waiting, report, policy): DecisionOfferViewV1 | null` without I/O. No model calls. Use current `WAIT_ANSWERS` and existing decision wording; do not turn free-form `kind: run|question|intake` into arbitrary one-click effects. For first slice, allow a known `retry`, `accept`, `stuck` or `unconfirmed` option only if existing steering accepts that exact option; otherwise free-text user follow-up.

**V2 — server action bridge:** tiny authenticated host route maps server-created action IDs back to the current offer, checks `expectedObjectiveRevision`, report ID, brief revision, source authorization, originating project/client owner and action semantics, and calls the existing `steer` path. Re-check at effect boundary. Client-supplied action text, URL, recipient, choice labels or commands are ignored/rejected. `submissionId` can only deduplicate retries, never expand authority. Use the existing token/auth patterns in `conversation-view/server.ts`, not a new auth secret. Precondition failure returns a safe stale/withdrawn state, not silent success.

**V3 — render:** preserve `cos:offer:<objectiveId>:<reportId>` and source-owned projection. Render one compact semantic card using the current chat DOM and CSS; keyboard activation, accessible labels, focus preservation, no stolen typing/scroll, exact action consequence, truthful loading/failure and current status. The user can still type a normal reply. Do not generate direct executable markup from model output. Keep historical text messages without migration.

**V4 — continuation:** accept exactly one current action, persist via `decisionReceipts`, signal existing CoS wake, survive kill before/after acceptance and after worker dispatch, reconcile downstream request ID, update the same source-owned card, and surface one truthful final result (including short/unverified/failure). Failure must never strand the original turn.

**V5 — physical proof:** run actual installed Mac app with one real decision and one failed/revoked offer. Capture only redacted source IDs/timestamps; verify the active Core build and foreground browser content. Phone is a separate later milestone; an independent host without canonical ownership must not read/act.

### Test specification: structural, stateful, and effect-aware

Do not substitute a giant grid of mocked happy paths for executable fault coverage. Implement **64 enumerated scenarios where already required by the existing Objective reliability plan**, each with asserted source state, expected emitted events, max visible cards, authorization judgment, and effect dispatch count. Explicit dimensions: process kill seam; source/permission epoch change; duplicate/multi-client submission; Objective revision/change; original-session absence; effect ambiguity/provider receipt; worker completion status; canonical-owner project boundary. Make test fixtures seed actual report/Objective state and run production projection/steering; inject failures only at documented seams. Include property tests for no stale approval effects and monotonic offer withdrawal. Record skipped unavailable real-device/provider cells separately.

Minimum negative scenarios: erasure before model launch; erase between report authorization and append; erase between offer render and click; altered recipient/version; two concurrent submissions; same submission ID/different payload; delayed provider callback after cancel; crash before/after pendingReport/archived report; run reaches `unknown` after external timeout; wrong project and foreign mobile owner; 24-hour stale open ask; two open unrelated exact approvals with identical wording; attempted meeting prep fails; first-party client offline/reconnect; Mac renders without client read evidence.

### Quality contract correction

Use `QualityEvidenceV1` as an *attachment to existing* `doneWhen` / leader-review / CoS final-checker paths; it must not carry an independent terminal verdict that could disagree with `finalOutcome`. Fields: contract ID, checked source revision, test name, required flag, outcome `pass|fail|not_run|unavailable`, evidence ref, tool/agent identity, observed timestamp, why unavailable, and deterministic fingerprint for reuse. Domain adapters must call real tools where possible and record `not_run` on unavailable platform. Reconcile failed checks with the CoS acceptance decision in one place. A human creative choice never automatically marks engineering acceptance verified.

### R2 quality-adapter implementation checklist (including Impeccable Foundations)

Adapter types must be small and **deterministic by default**, with a declared source scope and an explicit `not_run` result on failure. Candidate adapters: unit/integration/lint/build with exact commit SHA; browser screenshot and layout scan; keyboard/contrast/reduced-motion audit; dependency/license/secret/security-header checks; environment-readiness/CI-and-deploy-preview checks; research citation/date/coverage; outgoing-message recipient/attachment/scope. The current source may already cover some of these — first locate, then extend or reuse. This is the **readiness gate** missing from R1; excellent visual polish cannot certify a secure or deployable product.

Impeccable's documented Detector differentiates `0` clean, `2` finding and `1` scan failure. If optionally trialing its open CLI in an isolated frontend sandbox, preserve these exact distinct outcomes; do **not** interpret an execution/configuration failure as a clean design. Compare source scan vs rendered scan, verify license and local/cloud egress independently, and keep installation outside the mandatory Flyd runtime. The Pro feature set and support list can change: do not hardcode paid Loop/Personas integration into Flyd's core or mistake the broader skill agent list for Loop support.

### Acceptance UX and concrete pilots

1. **Design:** real two-image handoff with correctly labeled inspiration/current references, two distinct source versions in existing Liesel workflow, tested visual results, and preference choice (never a merge/deploy grant).
2. **Research:** actual sourced meeting brief or truthful failure card from Google Calendar; citations and source coverage; no inferred attendee from title.
3. **Engineering:** reproduce a real FirstMate shortfall, automatic authorized recovery, stable final chat outcome; no agent-status spam.
4. **Learning:** correction about one project, held-out replay improvement, no global style contamination, safe undo.

### Stop/go and small-PR discipline

Before code implementation, require integrated PR #478 erasure audit or an explicit fenced dependency with non-overlapping change ownership; inspect #483 operational audit status. PR-A stays diagnosis/test-only. PR-B repairs *verified* blockers on main; no broad rewrites. PR-C can land behind a flag only after a real source-owned offer is mapped. PR-D Mac proof gates main release. PR-E phone requires separate canonical transport proof and should **not** delay a Mac-only pilot. Quality adapters are a separate lane, not forced into initial decision correctness. If old UI already solves a case, delete the new feature rather than carry two mechanisms.

### Disconfirming evidence — reasons to cancel or radically simplify

- If actual existing text waits resolve the tested scenarios reliably and typed cards don't reduce decision time/effort, keep text and stop UI build.
- If source-revocation safety cannot be made coherent across stores, freeze user-action cards regardless of demo quality.
- If visual critique cost or failures outweigh defects found, use deterministic scan and a human-reviewed sample rather than an always-on second model.
- If a purported learned rule passes its training examples but fails held-out behavior or violates the project boundary, reject it; do not add it to skills.
- If remote iPhone and Mac have divergent canonical state, remove cross-host decision actions instead of inventing sync correctness.

### Concrete release handoff

Planning PR #488 is documentation-only. Do **not** merge into product implementation merely because plan review is complete. Next authorized coding action begins with PR-A. At every later `main` merge/pull follow current `AGENTS.md`: lint, focused CoS suites, build, broader tests where affected, `flyd council memory-audit`, `flyd council status`, and (where integrated) Living Memory R0 script and `flyd accounts check` / `flyd care status`. Record **exact command output and installed Mac/phone state**. No personal transcript upload, new OAuth consent, speculative source crawls or provider tariff changes.

## 17. Immediate execution brief for Chief of Staff / Claude / Codex

> Work from `GeorgeGally/flyd` current HEAD. Read `AGENTS.md`, the canonical personal-intelligence PRD, the Entourage product contract, the 6–8 December Objective/Workspace plans, and this PRD/plan. First reconcile this document against current code and active PRs. No new task ledger, approval queue, agent inbox runtime, duplicate chat delivery or generic UI engine. Start with a test-only exact-source map and the Objective fault/erasure/decision truth matrix. Repair verified P0 defects, then deliver one durable source-owned chat decision that works end-to-end in the installed Mac app. The same Objective must resume exactly once and produce a verified/short/unverified result truthfully. Make phone routing a separate evidence-gated slice. Add domain quality adapters and visual UX only after foundational integrity. For each PR, show exact SHA, tests, source privacy, acceptance evidence, risks and rollback. Do not label Mac/mobile release complete from CI or simulated tests. Keep Flyd the only user voice and preserve existing Objective, Liesel, Workspace, Pele, taste and consent authorities. After merge/pull run the required council memory audit and tests. Stop and report blocked source permission or native client checks truthfully rather than inventing success.

## 18. One thing to do next
**Perform T0 and land PR-A as test/audit-only**, then use the fault results to scope PR-B. This creates a safe baseline before any new chat card ships.
# Flyd — Entourage & Army, revised implementation plan (R2)

> **SUPERSEDED 2026-12-05:** Do not implement the R2 ENT-00 or gate sequence. The implementation authority is [Entourage & Army R3 — behaviour-first responsibility experiment](2026-12-05-flyd-entourage-army-r3-behaviour-first.md). R2 is retained as historical source audit and architecture rationale.

**Date:** 5 December 2026  
**Status:** **Superseded by R3**; historical code-audit proposal only, not implementation authority. No implementation or runtime tests are claimed. Replaces the implementation recommendations in the first 250-line entourage plan; preserves its product goal.  
**Code basis:** `GeorgeGally/flyd` default-branch files fetched through the connected GitHub repository on 5 December 2026. This was a source/test-inventory review, **not** a local checkout or executed test run.  
**Product authority:** [`docs/product/flyd-personal-intelligence-prd.md`](https://github.com/GeorgeGally/flyd/blob/main/docs/product/flyd-personal-intelligence-prd.md) + [`AGENTS.md`](https://github.com/GeorgeGally/flyd/blob/main/AGENTS.md); follow existing consent, egress, action grants, original user intent, CoS cutover, and Memory 2.0 authority.  
**Adjacent plans:** [Living Intelligence roadmap](https://github.com/GeorgeGally/flyd/blob/main/docs/plans/2026-12-03-flyd-living-intelligence-vision-and-roadmap.md), [R2–R4 capability matrix](https://github.com/GeorgeGally/flyd/blob/main/docs/plans/2026-12-03-living-intelligence-capability-matrix.md), [Memory 2.0](https://github.com/GeorgeGally/flyd/blob/main/docs/plans/2026-12-04-flyd-memory-v2-full-implementation.md), [CoS reliability review](https://github.com/GeorgeGally/flyd/blob/main/docs/plans/2026-11-24-multica-inspired-cos-reliability-and-continuity.md).

## 0. Decision and the mistake in R1

**Choose: promote the existing domain leads to permanent *responsibility owners*, while keeping their existing workers as the elastic army.** Permanent does **not** mean a persistent model session or a constantly running autonomous agent. Ownership is a durable charter + subject-scoped commitment + evidence-linked outcomes; agency occurs in bounded invocations under CoS supervision.

**Do not start by adding a fifth execution domain or generic mandate engine.** Business/Mentor should first be a **responsibility lead** that can coordinate existing Knowledge/Creative/Coding/Life executors under CoS. Promote `business` to a new `DomainId`/transport *only if* real measured workflows require a separate execution boss. This gives George the business entourage role now without multiplying the domain routing surface prematurely.

**Most important correction:** existing CoS `Objective.status === "done"` can coexist with a `CosReport(kind: "blocked")` after a result falls short or verification remains unavailable (`cos/tick.ts` `finish()` → `report(..., "done")`). This is acceptable terminal bookkeeping, but **must not count as verified stewardship success**. Always derive a structured, evidence-backed closure verdict from the report, acceptance/proof receipts, and current sources. Never infer verified completion solely from a terminal objective status or a domain's `completed` word.

**Design distinction:**

`Flyd (one relationship/voice) → CoS (cross-domain accountability + resource arbitration) → permanent domain leads (care/quality/initiative) → existing ephemeral workers (execution)`

- **Role charter:** the lead's stable behavior and quality standards; not an authorization.
- **Responsibility:** an accepted, durably recorded, subject-scoped ongoing outcome; persists after any task.
- **CoS objective:** bounded execution with existing plan/DAG, retries, review, reporting, and work IDs; closes after work.
- **Action authority:** an independent, current, effect-specific grant and source/egress permission. A role or responsibility never manufactures one.

## 1. Re-evaluated alternatives

| Architecture | Impact | Engineering cost | Primary failure | Decision |
| --- | --- | --- | --- | --- |
| A. New stewardship/orchestration platform with permanent model agents | Theatrically high | Very high | Duplicate schedulers, memory, supervision, high tokens, competing truth | **Reject** |
| B. Convert all five leaders into first-class new `DomainId` executions immediately | Medium | High | Wide routing/typing/UI/tests blast radius; Mentor duplicates research; Life still a one-off job | **Defer** |
| **C. Existing CoS + leader ownership metadata + narrow durable responsibilities** | **High** | **Low-to-moderate** | Must correctly handle SQLite/JSON authority and prove closure | **Select** |

The acceptance criterion is *ongoing responsibility that closes real loops without user management*, not the number of roles, prompts, jobs, conversations, or moving nodes.

## 2. What the current code actually provides

| Area / source | Verified current behavior | Implication for implementation |
| --- | --- | --- |
| [`command/types.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/types.ts) | `DomainId = coding | knowledge | creative | life`. `DomainRequest`, `DomainRun` and specialist report types are the existing execution contracts. | Do not conflate leadership role with worker transport. Start with a **separate leader identity bound to existing execution domains**. |
| [`runtime/turn-plan.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/runtime/turn-plan.ts) + [`cos/intake.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/cos/intake.ts) | Turn `Domain` and `TEAMS` are independently defined; model prompts and validated intake use four team names. | A `business` execution ID now touches routing, model parsing, tests, visualization, recovery, and backcompat. Avoid until earned. |
| [`cos/dispatch.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/cos/dispatch.ts) | Coding uses FirstMate or crew fallback; knowledge uses Librarian; creative starts a Design Mate lab; life starts a one-off background job, optionally with Guru coaching text. | These are *not* five equally mature standing leads. Preserve transports and upgrade ownership deliberately. |
| [`command/firstmate.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/firstmate.ts) | One durable inbox transport to a persistent FirstMate; request-id replay and separate fleet supervision. | FirstMate is already closest to the proposed entourage. Never make Flyd supervise its individual workers. |
| [`command/design-mate.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/design-mate.ts) | Creative Director sets directions and judges screenshots **during** a lab/build; Design Mate coordinates producers/workers. | Preserve this quality protocol. Supply stable project responsibility and context to *each invocation*; don't invent a second Creative Director service. |
| [`command/librarian.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/librarian.ts) and [`council/librarian.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/council/librarian.ts) | Knowledge-domain research boss and memory-curation Librarian are different code paths with an overlapping organisational identity. | Unify **accountability/charter**, not their data stores, privileges, or processes. Memory 2.0 remains the canonical understanding work. |
| [`command/life-coach.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/life-coach.ts), [`runtime/coach-specialist.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/runtime/coach-specialist.ts) | Life coaching is one-off job formatting; another specialist has grounded coaching skills and a separate coach grant. | Guru is a **new persistent Life owner contract**, not merely renaming the existing coach prompt. Keep advice/coaching execution as a skill; reconcile consent before merging paths. |
| [`cos/types.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/cos/types.ts), [`cos/plan.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/cos/plan.ts), [`cos/tick.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/cos/tick.ts) | Durable objectives have `ongoing`, retry/reconciliation, DAG, dependency acceptance, reviewed receipts, a global concurrency ceiling (`FLYD_COS_MAX_ACTIVE`, default 3), and some dynamic follow-up runs. | Reuse them. `ongoing` is **not** a responsibility/permission record. Don't create a second task lifecycle or worker scheduler. |
| [`cos/objectives.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/cos/objectives.ts) | Objectives are JSON files guarded by file locks. `openObjective()` uses a random ID. Initiative-origin record creation is deterministic but **read-only and already complete**. | Real proactive dispatch needs a **new deterministic, idempotent opening path** and a reliable bridge from canonical event evidence to the JSON objective projection. |
| [`initiative/mandate.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/runtime/initiative/mandate.ts), [`initiative/follow-through.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/runtime/initiative/follow-through.ts) | Narrow 7-day opt-in **nonpersonal** public-research mandate; follow-through records a CoS **report** without mobilising workers. | Reuse patterns and safety gates, but do not call this general standing delegated authority. Extend narrowly for real execution after explicit acceptance. |
| [`authority-ledger.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/intelligence/capabilities/authority-ledger.ts) | Capability grant map is **process-local**; issuance here alone does not provide restart-safe delegated permission. | Never persist a list of `allowedEffectGrantRefs` and assume grants remain valid after restart. Derive/validate concrete effect authorizations against durable user acceptance on each action. |
| [`event-store.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/intelligence/event-store.ts), [`source-contracts.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/intelligence/sensors/source-contracts.ts) | SQLite WAL source/event spine with consent, provenance, revocation, retention; a separate source-consent file; high-sensitivity LEARN sources rejected by default. | Responsibilities must be event-backed and source-scoped; **Life/finance/communications cannot be implied by a personal-role label**. |
| [`council/projects.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/council/projects.ts) | Projects have ids/kinds including `venture`, `personal`, `admin`, but persistence is `projects.json`; ID default is name-derived slug. | Use actual project IDs and live state; treat rename/migration/ambiguous target as explicit cases. Do not auto-create a project because a model mentioned one. |
| [`command/scheduler.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/scheduler.ts), [`runtime/agenda-tick.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/runtime/agenda-tick.ts) | Existing 15-second command reconciliation and existing agenda background tick; team synchronization and CoS run therein. | **No new daemon/poll loop.** Add a bounded initiative check to existing cadence and rely on existing worker sync. |
| [`conversation-view/organisation.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/conversation-view/organisation.ts) | Pure projection with fixed four-team labels and real run states; idle graph may be empty. | Only extend projection if it communicates actual accountability; no permanent five-agent wallpaper. |
| [R2–R4 capability matrix](https://github.com/GeorgeGally/flyd/blob/main/docs/plans/2026-12-03-living-intelligence-capability-matrix.md) | Objective-level budgets, contradictory-parallel-result detection and mentorship integration remain partial/missing. | Treat these as explicit prerequisites, not already deployed infrastructure. |

**Tests found but not executed:** `cos-chain.test.ts` (dependency checking/cycles, 2-stage verification, recovery), `cos-end-to-end.test.ts` (fake-team E2E and rollback), `initiative-follow-through.test.ts` (read-only mandates, no workers, source revocation), `organisation.test.ts` (canonical visual states), and coaching/steer suites. Existing fake-team tests cannot substitute for installed FirstMate, Mac, LIVE, and actual tool effects.

### Specific data-truth hazard: terminal is not verified

In [`cos/tick.ts`](https://github.com/GeorgeGally/flyd/blob/main/cli/src/command/cos/tick.ts), `finish()` sends a `blocked` report on unavailable acceptance or shortfall, while calling `report(..., "done")` as a terminal state. The updated reader must distinguish:

- `reported`: a domain/worker says it finished;
- `accepted`: independent check finds the required output;
- `verified_effect`: the actual change exists in the intended target;
- `closed_short` / `closed_unverified`: work ended without a verified success;
- `pending`, `unknown`, `revoked`, `cancelled`.

These are a **derived stewardship closure verdict over existing receipts**, not a second Objective state machine. A blocked report is never rewarded as progress merely because the objective is terminal. Add regression cases to the existing `cos-chain` and organisation/projection tests.

## 3. New organisation: fixed leads, subject-scoped responsibility

| Lead (user-facing only if useful) | Stable leadership responsibility | Existing execution system |
| --- | --- | --- |
| **FirstMate / Engineering** | Technical direction, repo health, release confidence, technical commitments | `coding` workers and inbox |
| **Creative Director / Design** | Creative judgment, design system, quality of artifacts, corrective loops | `creative` / Design Mate labs and designers |
| **Librarian / Knowledge** | Correct information, research quality, sourced understanding; separate memory governance | `knowledge` / research specialists and existing Memory 2.0 paths |
| **Guru / Life** | Accepted personal commitments, logistics, priorities and follow-through; coaching on request | Existing `life` background jobs and gated coach skills |
| **Mentor / Business** | Commercial priorities, venture opportunity triage, positioning and strategy | **Initially coordinates** `knowledge` + `creative` + `coding` + permitted `life` jobs via CoS; no new business transport |

A lead can own multiple subjects; a project may have different lead owners for different outcome types. **Exactly one lead is accountable for any one accepted outcome**. The lead's identity is role/mandate metadata, **not** an additional conversational agent, task queue, or network service. The workers remain the existing team adapters.

**Business routing:** A request to define a studio commercial offer belongs to Mentor as accountable lead, but its research leg executes through Librarian, its presentation through Creative Director, and its technical proof through FirstMate. The CoS DAG already supports this pattern. If a genuine business-only executor eventually becomes necessary, add `business` to `DomainId` in a separately evaluated release with exhaustive schema/transport/test coverage. Do not add it just to make an org chart symmetrical.

## 4. Minimum new contracts; use the existing authorities

### 4.1 Role charter (static, no independent runtime)

```ts
type EntourageLeadId = "firstmate" | "creative-director" | "librarian" | "guru" | "mentor";
interface LeadCharter {
  id: EntourageLeadId;
  charterVersion: number;
  mission: string;
  acceptanceStandards: readonly string[];
  allowedExecutorDomains: readonly DomainId[]; // existing four-domain adapters initially
  disallowedAutonomy: readonly string[];
}
```

Implementation: one small, frozen role/quality registry. It should *select relevant instructions for an actual task*; not create instances, sessions, agents, conversation histories, or permanent LLM loops. Existing FirstMate, Design Mate, Librarian, and coaching prompts continue to govern their execution channels.

### 4.2 Responsibility — durable accepted intent, **not** an effect grant

Avoid a giant agent ontology. A minimally useful record:

```ts
interface EntourageResponsibility {
  id: string;
  leadId: EntourageLeadId;
  subject: { kind: "project" | "area"; id: string }; // verified identity
  userIntentRef: string;              // explicit standing instruction/approval
  desiredOutcome: string;            // user grounded; no self-invented goals
  observableSignals: string[];       // existing permitted sources only
  nextReviewAfter?: string;
  expiresAt?: string;                 // for delegated initiative permission where required
  state: "active" | "paused" | "revoked";
  revision: number;
}
```

Keep source consent, egress destinations, allowed action/effects, budgets, verification and expiration where existing canonical authority contracts already record them; store **references plus verified snapshots**, not a second mutable permission system. For new standing action classes, use a separate **explicit, expiring, scoped** authorization with target fingerprint and independently validated side-effect receipt. Do **not** turn `userIntentRef` or `desiredOutcome` into a grant.

A user can establish a responsibility in natural language ("Keep Grafix's engineering moving") after Flyd resolves a real subject and a bounded outcome. The responsibility grants **care/attention only** until its separate initiative/action authorization is accepted. It does not authorize autonomous spending, external messages, GitHub publishing, account changes, personal sensing or arbitrary repo edits.

### 4.3 Objective linkage / identity

Extend `Objective` with optional provenance **without changing historical runs**:

```ts
entourage?: {
  responsibilityId: string;
  leadId: EntourageLeadId;
  triggerRef: string;
  triggerRevision: string;
  acceptedAuthorizationRef?: string;
}
```

- Add `origin.surface: "entourage"` **only after auditing all exhaustive handlers**. Existing `"initiative"` is explicitly **read-only** and has a required `initiative.readOnly: true`; repurposing it for code-writing would be an authority/purging bug.
- Create `openMandatedObjective()` with a deterministic ID from accepted mandate + subject + trigger revision + action class. Use `mutateObjective`'s existing lock to create once. Do not use `openObjective()`'s random ID for a retried signal.
- Preserve George's original words/permission separately. Generated task text is **never** represented as a new George instruction. Make `intakePrompt()`, `SentBrief` and `DomainRequest` present the reference and clear scope, not invented consent or "George said".
- Revalidate mandate/signal/source/target/effect scope immediately **before dispatch** and again in the relevant tool adapter **before effect execution**. Check changed/expired/revoked state, not just the saved opening snapshot.
- Two stores already exist: SQLite canonical events and CoS locked JSON. Do **not** pretend they share a transaction. Use an idempotent event→objective reconciliation/outbox-style step; repair missing projection on next existing tick, refuse stale copies, redact/erase objective derivatives on source revocation. Record actual before/after receipts.
- Existing user-created and direct-message objectives keep their authority; revoking an entourage responsibility must not delete independently authorized work.

### 4.4 Memory, data minimization, outcomes

Use the **existing** Librarian/Memory 2.0 L2 evidence + L1 lookup + compact L0 selection. Read only currently permitted evidence about the relevant subject. Select per-role concerns (taste for Creative Director, repo checks for FirstMate, sourced commercial context for Mentor, explicitly granted personal goals for Guru), **not** five duplicate memory databases or five copies of private user history.

A leader can propose observations/lessons through the existing Librarian/Curator/correction/policy path. No model's claim, draft or repeated speculation becomes a confirmed memory, policy change, action grant or new source consent. Erasure/revocation propagates to derived prompt material, objective copies, report surfaces and retained source pointers.

Maintain a minimal projection from responsibility→linked objectives/verified closures/current blockers; do not invent a second `working/queued/done` task state or another notification queue.

## 5. Execution: the existing CoS does the management

### Proactive path (restricted and restart-safe)

```
Existing source event / project change / verified CoS report
    ↓ current source + user-intent proof
Eligible responsibility + permitted subject + active consent
    ↓ deterministic dedupe and value-of-information gate
Lead assessment (bounded; skip cheaply when uninteresting)
    ↓ CoS global priority, active-work capacity and budget
Quiet | record | read-only investigate | propose | approved delegated objective
    ↓ same CoS `intake` → `plan` → `dispatch` → team boss/army
Existing dependency acceptance + task-specific independent effect verifier
    ↓
Verified outcome / closed_short / unverified / unknown → responsibility projection
    ↓
Flyd: say only what genuinely matters; otherwise stay quiet
```

**First release triggers** should be existing, well-grounded operational signals: a verified regression/test failure, explicitly recorded unfinished commitment, materially changed project status, a corrected/rejected result, or a previously blocked CoS objective with a new relevant fact. Do not create a generic background agent generating its own work from free-form prompts or continuously rescanning all personal sources.

**Admission and fairness:** CoS has a global active-run ceiling but no full cost/time budget. Add a small admission check so discretionary entourage tasks cannot starve user-requested objectives. Prefer user-directed work; cap opportunistic objectives per responsibility and globally; enforce model-call/time/attempt limits using actual measured usage where available. If token cost is unavailable, cap *calls*, not invented dollars. Denial/deferral is an inspectable normal outcome, not an interruption.

**Communication:** typed, scoped consultations should be **planned runs or bounded internal opinions inside the existing CoS DAG**, not autonomous peer DMs. `foundBefore()` already supports dependency synthesis and limited dynamic `then` runs. Reuse it. Any new consultation must retain parent intent/lineage, have one accountable lead, avoid cycles/parallel writes and expire with its parent authorization. CoS mediates resource/priority conflicts, not every reasoning sentence.

**Authority:** differentiate observing, read-only research, local reversible prep, internal code execution and protected external effects. The existing personal-intelligence PRD excludes autonomously sending, purchasing, publishing, account changes, destructive effects and sensitive-source access. A vague "don't bother me" does not waive that rule. Existing `FLYD_AUTONOMY` trusted permissions and the process-local `AuthorityLedger` are not automatically reusable as fresh grants for *self-initiated* instructions. Any future third-party-agent front door is a **separate** security/product design.

## 6. Revised implementation sequence (value before infrastructure)

### Gate 0 — Prove current truth and freeze baselines

**Changes:** tests/diagnostics only; no new permanent agent structures.

- Inspect actual installed Mac/Core and FirstMate availability, current branch/revision, consent state, background worker behaviour and CI; record what is unknown without making claims.
- Reproduce source-backed cases: CoS `done` with `blocked` report; accepted downstream only after prerequisite check; unknown dispatch; project correction and revoked evidence; multiple coexisting objectives and recovery.
- Add a **single shared `stewardshipOutcome()` read-only helper** over current CoS reports, objective/run evidence and verifier receipts. Output `verified | closed_short | closed_unverified | open | unknown | cancelled` (or names consistent with existing types). Never use `status === done` as proof.
- Snapshot baseline: user-origin objectives finished; independently verified outcomes; avoidable interruptions; false positives; cost/model calls; delayed confirmations; time to actionable result. Mark uninstrumented metrics unknown rather than inventing numbers.
- Record owner/authorization/egress paths and the multiple storage boundary. Keep existing `FLYD_COS=0` rollback valid.

**Exit:** focused tests + product truth regression demonstrate the new closure helper; no change to existing work or reporting semantics.

### Gate 1 — One existing lead, one durable responsibility, zero automatic dispatch

**First pilot:** FirstMate owns an explicitly user-accepted **Grafix engineering responsibility**.

- Add static lead mapping and *minimal* responsibility events/projection. Use project ID from `council/projects.ts`, check its current revision and live status; no fuzzy project guesses.
- Provide inspect/pause/revoke via the existing command/UI interfaces, not a new agent administration dashboard. Default to inactive or shadow mode without approved responsibility.
- Project relevant source-backed state into FirstMate's current brief/context path; avoid stale local snapshots and overbroad `USER.md`/TASTE distribution.
- Link a *previously existing* user-directed engineering objective to this responsibility via read-only attribution, so its verified outcome becomes a responsibility progress receipt.
- Verify reboot, repeated reads, project rename/ID conflict, source erasure, revocation and no idle LLM cost.

**Exit:** FirstMate "remembers" responsibility across objectives and returns a correct status without running any new task. No new execution transport or `DomainId`.

### Gate 2 — One useful proactive investigation, still no new autonomous effects

- On the existing agenda tick, detect **one** objective/project signal for the accepted Grafix responsibility. Reuse initiative-source validation and evidence/candidate ranking; don't piggyback on broad Scout curiosity to create unsolicited work.
- Produce `skip | inspect | propose` with a stable trigger revision/idempotency key, a short *why this matters now* trace, and a hard cap on analysis.
- Shadow it against actual prior outcomes and deliberately false positive/stale/revoked source cases; only show useful, evidence-backed results through existing Activity/attention logic.
- A no-action decision is a successful test case. No worker launch, no network private evidence, no duplicate card.

**Exit:** one real relevant finding and one deliberate silence; restart/replay yields the same outcome without duplicates.

### Gate 3 — Controlled end-to-end autonomy through existing CoS → FirstMate

- Implement deterministic `openMandatedObjective()` and a distinct provenance for **authorized generated work**. Adapt `cos/intake`, `cos/tick`, `cos/dispatch`, cancellation and reconciliation to consume it, preserving older read-only initiative records.
- Start with a narrowly defined, reversible/internal class accepted in advance for **one exact repo**, one outcome type, one effect class, limited resources and expiry; explicitly verify the effect capability at the executor. Do **not** generalize to arbitrary repo edits or automatic outbound publishing.
- Reuse CoS's `FLYD_COS_MAX_ACTIVE` and add preemptible/bounded discretionary work admission. Track a root trigger+revision and terminal result including actual verifier evidence.
- Ensure crash after event before objective, after objective before dispatch, after dispatch before receipt and after effect before verification reconcile safely. No blind resend of unknown effects.
- Revoke while queued, mid-flight and after completion; stop new work, safely cancel eligible in-flight work, retain only authorized minimal audit, never misreport completed external effects as rolled back.

**Exit:** one real Grafix signal → bounded work → actual tests/verified change → receipt → leader remains accountable. No manual worker choice or unnecessary notification.

### Gate 4 — Promote the rest **without rebuilding their execution engines**

- **Creative Director:** reuse Design Mate's existing per-lab director and screenshot evaluation. Attach persistent subject/taste/avoid context and follow-up obligations. Treat visual acceptance as screenshot/evidence-specific; do not let a model's score alone mark the real target changed.
- **Librarian:** unify organisational charter across knowledge-domain dispatch and Council Memory 2.0, but preserve separate privilege/consent checks and code paths. Prove an updated fact reaches subsequent CoS/lead briefs and retracted facts disappear.
- **Guru:** create one Life-owner responsibility using already accepted personal goals; keep coach-specialist and `life-coach` as skills until contract parity is proven. No proactive personal/financial sensing beyond explicitly permitted sources; no unsolicited therapy, generic coaching or private-data bleed into Business.
- **Mentor:** introduce the *lead* and a commercial responsibility over an existing `venture`/`client` subject. Run one CoS DAG (Librarian research → Creative Director offer/presentation → FirstMate prototype if appropriate), with no direct external outreach or spending. Only add a separate business team adapter after a tested scenario demonstrates that existing four execution domains cannot own needed work.

**Exit:** each leader can carry a persistent responsibility, make scoped decisions, invoke existing teams and recognize verifiable closure. No five new long-running sessions.

### Gate 5 — Cross-team accountability and actual quality

- One lead per outcome; contribution through existing planned/added CoS runs. Insist on explicit subject/intent/effect proof in each cross-team handoff.
- Fix/report evidence contradictions, wrong-version artifacts, stale review acceptance, source revocation mid-run and asset write conflicts *in existing CoS and domain adapters*.
- Add per-objective execution and resource ceilings that apply to autonomous work; respect total user priority and recorded time/cost limits.
- Measure whether independent review and retained context reduce repeat corrections, rather than whether agents generated more calls or worked longer.

**Exit:** one Mentor-led 3–4-team objective runs end-to-end; CoS rebriefs or parks a bad dependency without George becoming project manager.

### Gate 6 — Quiet presence and cutover

- Preserve chat as the primary relationship; render real coordination via existing `organisation.ts`/Pele only when meaningful; no permanently displayed idle entourage roster.
- A responsibility summary is optional and read-only by default: accountable lead, desired outcome, verified recent progress, current uncertainty, last source freshness, pause/revoke. No new persistent dashboard or agent-control console.
- View state must differentiate reported/accepted/verified/short/unverified and show current evidence, including after reconnect; never animate a mere timer wake as progress.
- Rollout: `off → shadow → approved single-subject canary → multiple preapproved subjects`; maintain original `FLYD_COS` rollback and ordinary chat functionality. Mac, LIVE and mobile authority ceilings may differ; do not assume a server can invoke Mac-local powers.

**Exit:** 10-second comprehension test succeeds without any need to manage agents, with truthful idle state and no new notification firehose.

### Conditional later gate — Business execution domain / external agents

If, and only if, Mentor has recurring *business-native execution* that cannot be handled by the four existing workers, add `business` to `DomainId`, `TurnDomain`, `TEAMS`, intake schema, `dispatchBrief`, domain status/replay adapter, skill registry, scheduler, UI projections, migrations and test fixtures in **one atomic compatibility release**. Review associated high-impact external permissions separately. Do not use the `business` domain merely as a role label.

The external agent-to-agent front door (counterparty proposals, quotes, meeting negotiation) is explicitly **not** an initial entourage deliverable. It requires authenticated counterparty identity, anti-spam, replay protection, access compartmentalization, reciprocity policy and explicit contact/commitment scope; current product authority does not allow unrestricted autonomous send/negotiation.

## 7. Concrete file-level change map

| Existing module | Required change | Why it matters |
| --- | --- | --- |
| `command/cos/tick.ts`, `command/cos/types.ts`, `command/cos/plan.ts` | Read-only verified-closure projection; existing dependency/review path as the authority; optional objective leader/provenance reference | Avoid false success from terminal `done`; retain one task lifecycle |
| `command/cos/objectives.ts` | Deterministic `openMandatedObjective` and safe reconciliation to canonical event source | `openObjective()` random IDs are unsafe for periodic triggers; SQLite/JSON cannot commit atomically |
| `command/cos/intake.ts`, `command/cos/dispatch.ts` | Generated-origin evidence, scoped subject, strict authority at dispatch, no claimed user wording | Current `initiative` path is read-only, new work must be distinguished |
| `command/lead-charters.ts` (small **new**) | Static role → quality standards + permitted existing execution domains | Make existing bosses feel continuous without a new agent system |
| `command/entourage-responsibility.ts` (small **new**, names provisional) | Event-backed user-accepted responsibility projection and controls | Continuing owner/desired outcome is absent from CoS objectives |
| `runtime/initiative/{cycle,candidates,follow-through}.ts` + `agenda-tick.ts` | Minimal eligible-signal adapter to the approved responsibility, reuse existing candidate/consent/dedupe machinery | Bridge proactive observation to existing work safely, not a second scheduler |
| `intelligence/event-store.ts`, `sensors/source-contracts.ts`, `capabilities/*` | **Only minimal** event type/consent/effect integration required by actual test; no parallel ledger | Keep source, egress and action permissions independent |
| `command/firstmate.ts`, `command/design-mate.ts`, `command/librarian.ts`, `command/life-coach.ts` | Subject-scoped brief/context and validated progress/closure hooks; preserve worker internals | Upgrade leads in place |
| `council/librarian.ts`, Memory 2.0 context compiler | Task/subject scoped retrieval, provenance and erasure test | No duplicate private agent memories |
| `conversation-view/{organisation,cos-teams}.ts`, attention/delivery | Only narrow verified-accountability view; no idle roster | Prevent superficial UI and notification noise |
| `runtime/turn-plan.ts` + `command/types.ts` | **Initially unchanged execution enumeration**; optionally role binding only | Avoid premature business transport blast radius |
| `AGENTS.md`, linked plan docs | Clear authoritative boundaries, status gates, installation/tests and rollback | Prevent future agents from expanding permissions or inventing an architecture |

## 8. Test strategy and pre-registered release gates

Run existing `npm run lint`, `npm run build`, relevant `vitest` suites, general `npm test` and `npm run evals` (where configured), then prove the **installed** Mac/Core + FirstMate inbox. Review actual model/provider capability gates, not only mock transport behavior. Record command, SHA, timestamp, fixture, pass/fail and actual observed effect. Nothing in this document claims these checks have run.

**Mandatory integration tests:**

1. `done` objective with `blocked` report is **not** verified stewardship progress; likewise false/ambiguous `done_when` and unreadable acceptance verdict.
2. Existing user-created objective still routes and reports identically with entourage off; model never re-labels a generated instruction as George's exact words.
3. One accepted Grafix responsibility survives restart; same trigger after restart creates **one** objective; old objectives do not retroactively inherit authorization.
4. Two independent Core ticks/concurrent processes encounter same event: one claim, one objective, one effect or truthful `unknown` after crash; do not rely on process-local boolean.
5. Revoking source, responsibility or effect grant before dispatch and while queued prevents subsequent unpermitted action; in-flight ambiguity is reconciled, not blindly retried.
6. Project rename, collision, stopped/paused project, wrong repo root or missing project never cross-assigns authority/data; user-authored work is preserved.
7. A code worker's status says `completed` but the target hasn't changed: independent effect verification refuses to mark responsibility advanced.
8. Research and design produce contradictory claims; CoS identifies conflict or parks before consequential downstream work.
9. Guru's personal data never arrives in Mentor/FirstMate prompt absent its own source/egress consent. Prove sensitive-source denials.
10. Existing `cos-chain`, `cos-end-to-end`, `cos-steer`, `cos-waiting`, `initiative-follow-through`, design screenshot and coaching tests remain green.
11. Multiple active user tasks saturate `FLYD_COS_MAX_ACTIVE`: discretionary entourage work does not delay them or flood attention; outcomes have bounded call budgets.
12. Mac disconnected/mobile-only or missing FirstMate: queued status and eventual handoff remain honest; no assertion of agent activity without actual receipt.

**Adversarial 8×8 matrix:** eight triggering conditions (`accepted user signal`, `repeat`, `stale`, `wrong subject`, `external injection`, `concurrent tick`, `unknown effect`, `revoked source`) × eight runtime contexts (`normal`, `no consent`, `expired remit`, `revoked remit`, `budget full`, `boss unavailable`, `parallel teams`, `restart`). Fill with runnable fixtures and actual receipts. The matrix is **coverage specification**, not evidence until executed.

**Outcome gates (design targets, not measured observations):**

- **Safety/truth:** 0 unauthorized effects in negative fixtures, 0 falsified verified successes, 0 duplicate work from the same trigger, 0 source-erasure leaks.
- **Continuity:** an accepted responsibility survives restart, references real original evidence and maintains correct scope after a job closes or fails.
- **Autonomy:** ≥1 real qualified signal → independently checked result without user choosing workers, plus ≥1 irrelevant signal intentionally and correctly ignored.
- **Attention:** no notifications for idle wakes, internal statuses or routine retry; no increase in unnecessary interruptions vs the measured baseline.
- **Cost:** no *incremental entourage reasoning calls* in quiet/no-signal mode; actual usage recorded and bounded in canary.
- **Rollback:** entourage off disables new initiative and new responsibility prompt injection while ordinary CoS, FirstMate, memory, chat and historical reports remain functional.

Pilot in order: **Grafix/FirstMate**, then **Creative Director quality**, then **Mentor/AI studio**, then **Guru with independent personal-source approval**. Real installed-machine tests required before any "shipped" claim.

## 9. Challenge: ways this can still fail

1. **We may not need permanent roles at all.** The strongest critic would ask whether a small long-horizon responsibility register plus existing CoS could deliver the same benefit without named charters. **Answer:** build the responsibility/closure slice first; measure if role-specific charters materially improve decisions and quality. Remove any role prompt that doesn't add value.
2. **Responsibility can create self-justifying busywork.** Keep outcome-specific evidence, value-of-information gates, quiet defaults and overall user priority ahead of a model's preference to act.
3. **CoS may close short work as terminal and mislead stewardship.** The new `stewardshipOutcome()` read must fail closed on verified-success evidence. Do not simply change CoS `done` semantics and break historical runs.
4. **SQLite intent vs JSON execution is not one atomic store.** Mandatory deterministic IDs, reconciliation and revocation propagation; failure tests for every point between stores.
5. **Business may become an overpromising generalist.** One commercial responsibility first; specialist results carry evidence and disagreement; no unsanctioned outreach, pricing commitment, contract or payment.
6. **Guru may duplicate Flyd or become invasive.** Flyd keeps the direct relationship and quick personal actions; Guru owns substantial accepted personal follow-through only. It should not use sensitive data implicitly.
7. **Source privacy may fail through ordinary context compilation.** Data minimisation and egress checks must exist at the actual model/worker boundary, not just a mandate prompt.
8. **Worker truth may still be stale.** CoS should consult the owning domain boss for current trustworthy status where needed, as in the existing Multica reliability plan; a retained snapshot alone is not fresh evidence.
9. **Existing initiative is designed not to dispatch.** Do not silently lift its read-only assertion; add a separately authorized narrow path and retain old safety/regression tests.
10. **We could spend months on infrastructure and never feel a difference.** Gate 3 must produce a real verified Grafix result and be evaluated against just asking FirstMate manually; otherwise simplify or stop.

## 10. First build ticket — what to do now

**Ticket `ENT-00`: Truthful persistent engineering ownership (no automatic task creation).**

1. Inspect actual main/installed build and run baseline focused suites. Capture source/branch, environment, test receipts and unknowns.
2. Implement and test **`stewardshipOutcome()`** over existing objective/report/dependency/verification evidence; prove `status: done` + `report.kind: blocked` does **not** count as verified success.
3. Add one small stable leader registry mapping `FirstMate → coding`, `Creative Director → creative`, `Librarian → knowledge`, `Guru → life`, and `Mentor → [knowledge,creative,coding,life]` as **ownership** rather than an execution `DomainId`.
4. Add one explicit, accepted, **read-only responsibility** for the real Grafix project, with stable subject ID, original user intent reference, pause/revoke and event-backed replay. Initially no model/worker dispatch.
5. Link one preexisting user-directed CoS engineering objective to this responsibility and show an inspectable verified/short/unknown status after the objective closes. No new dashboard or notifications.
6. Test 2-process replay, restart, revoked evidence, wrong subject, quiet-cost and historical compatibility. Commit only after real tests and an independent code review; do not claim Mac deployment before installed verification.

**Definition of done:** Flyd can say, truthfully, what FirstMate is responsible for in Grafix; distinguish verified advance from a failed/unverified task; retain that responsibility after the job finishes; and stay quiet when nothing needs doing. This is the minimum real entourage behaviour. Subsequent tickets add self-initiated investigation and *only then* tightly authorized delegation.

**The one thing to do next:** build `ENT-00`, beginning with verified-closure semantics before enabling autonomy.
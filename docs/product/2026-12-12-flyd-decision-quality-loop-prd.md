# Flyd Decision & Quality Loop — Product Requirements Document

**Date:** 12 December 2026  
**Status:** Planning-only GitHub PR #488, adversarially re-reviewed against current main; **not implemented, deployed or installed-verified**.  
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`, `AGENTS.md`, `docs/product/flyd-entourage.md`. This PRD is subordinate to those documents where they differ.  
**Companion implementation contract:** `../plans/2026-12-12-flyd-decision-quality-loop-implementation-plan.md`.

## 1. Executive decision

Flyd becomes a **personal decision-and-quality operating loop**, not an agent management application. Flyd is the only user-facing voice; the Chief of Staff (CoS) owns execution, delegation, exception routing and independent acceptance; Objectives remain the sole authoritative work contracts. Domain leaders own professional quality. Chat contains the actual user decision and outcome; Pele remains a truthful read-only view of actual runs; Workspace remains explicitly user-invoked. No second queue, agent messaging service, standing dashboard, or new approval authority.

**Primary experience:** Flyd understands what matters, coordinates the work, validates it, autonomously resolves authorized low-risk choices, presents rare substantive decisions as excellent compact artifacts, continues after an exact response, verifies completion, and carries corrections into future behavior. User attention is scarce and is itself a governed effect. No work is considered successfully delivered because a report was merely generated.

**The key departure from Impeccable Loop:** Impeccable makes agent questions easy to answer. Flyd should make *most of those questions unnecessary*, while never taking unauthorised action.

## 2. Problem and goals

### Existing failures to solve
- Agents generate internal progress and exceptional states that threaten to spill into chat; real user-only decisions can be buried, repeated, or lack actionable evidence.
- Existing `waitingOn`, reports, decision receipts, CoS projections, notification dedupe and render receipts provide much of the backend but do not constitute a demonstrated end-to-end Mac/iPhone decision experience.
- Design, code, research and communications validation occur in different team workflows without one compact, truthful evidence contract.
- Learned preferences can be stored and injected but a demonstrated behavior improvement after correction is not the same thing as memory ingestion.
- A chat message, an Objective result and an artifact version may each imply success without the same authoritative acceptance, provenance and source-erasure semantics.

### Outcomes
1. Make **one real objective → durable wait → visibly rendered card → exact action → resumed work → independently verified outcome** work on the installed Mac, then on an authorized phone client.
2. Reduce human involvement **without widening action permission**. Routine internal choices should be handled by CoS/domain leads; high-impact authorizations remain human.
3. Provide actionable decisions that include a recommendation, alternatives, consequences and attached evidence — not generic questions or telemetry.
4. Require explicit quality evidence, with task-specific standards and trustworthy failures before claim of completion.
5. Verify that user corrections change future behavior on comparable tasks.
6. Increase useful work while decreasing unrequested interruptions and token expenditure per accepted outcome.

### Non-goals
- Clone the Impeccable product, use it as Flyd's task authority, or rebuild Loop's MCP server.
- Replace Objective, CoS, decision receipts, project/session routing, `FlydDesk`, Liesel, Workspace or Pele.
- Expose team internal messages, model traces, tickets, staff directory or activity feeds by default.
- New general creative image generation, new canvas engine, social graph or life-data collectors.
- Autonomous sending, publishing, deletion, payments, deployment, permission changes or other risky side effects from preference memory or CoS judgment alone.
- Let a model score, mock journey, CI pass or successful transport stand in for independently confirmed real-world delivery.

## 3. Research provenance and critical differences

Public documentation cross-checked (12 Dec 2026; public Pro descriptions, open docs, search-indexed Pro guides, not authenticated runtime internals): [Pro](https://impeccable.style/pro/), [Docs index and 24 commands](https://impeccable.style/docs/), [Loop](https://impeccable.style/loop/), [Personas/Journeys](https://impeccable.style/docs/personas/), [Live](https://impeccable.style/docs/live/), [Generate](https://impeccable.style/docs/generate/), [Context](https://impeccable.style/docs/context/), [Hooks](https://impeccable.style/docs/hooks/), [Detector](https://impeccable.style/docs/detector/), [Critique](https://impeccable.style/docs/critique/), [CLI](https://impeccable.style/docs/cli/), [Changelog](https://impeccable.style/changelog/), [Privacy](https://app.impeccable.style/privacy).

Impeccable demonstrates: an agent-question shelf; visual evidence and before/after comparison; named user personas undertaking browser journeys with replay; deterministic detector + independent critique; product/visual/surface-specific context; local inline quality hooks; reusable taste and design worlds; versioned artifacts. These are inspirations, **not statements that Flyd already implements them or should adopt their proprietary backend**. Some Pro in-app guides are authenticated and were not accessible for full verification. Impeccable's public documentation says automated user journeys do not replace real user testing. Privacy policy describes opt-in transfers of reports, screenshots, design/context and taste; any actual integration requires separate privacy/security/legal review.

### Additional research corrections after independent-pass verification

The current public Pro page describes Loop, Journeys, Worlds, Artifacts, Detector and opt-in Taste; the [Pro setup guide](https://impeccable.style/docs/pro-setup/) documents a macOS Loop installation and a browser MCP-only alternative. **Do not assume every tool named on the marketing page is currently supported by Loop**: the Pro FAQ currently lists Claude Code, Codex, Grok Build and Antigravity for Loop specifically, while the underlying design skill supports more tools. The same public setup page says Chrome-extension journeys run on real sites and seek permission before submitting, which should inform Flyd's bounded browser-test policy rather than imply blanket safe automation.

Source: [Pro product and agent compatibility](https://impeccable.style/pro/), [Pro setup](https://impeccable.style/docs/pro-setup/), [Detector exit codes and failure semantics](https://impeccable.style/docs/detector/), [Context source hierarchy](https://impeccable.style/docs/context/), [Live Mode limitations](https://impeccable.style/docs/live/). Impeccable's Detector deliberately distinguishes exit code 0 (no primary findings), 2 (findings) and 1 (scan failure). Flyd quality adapters must similarly distinguish **clean** from **could not run**, and record whether inspected source or rendered page was used. Live Mode explicitly does not attach to native iOS/Android interfaces, so native Flyd acceptance requires native tools.

**New lesson — Foundations/readiness:** public Pro materials also illustrate product readiness checks (security headers, dependency scanning, accessible contrast, reduced motion, CI, deploy readiness). For Flyd, attach these to the **existing** engineering acceptance contract and pre-release checklist, not a new “Foundations dashboard.” High-quality design with a compromised or undeployable product is a failed deliverable.

### Research-informed product choices
| Observed pattern | Flyd adaptation | Deliberate rejection |
|---|---|---|
| Loop one-click user decisions | Sparse, source-backed, exact-action chat cards | New persistent task inbox/approval store |
| Artifacts and side-by-side options | Durable artifact manifest and typed renderers; open on demand | Duplicated generated pages detached from source |
| Personas and journeys | Deterministic browser journeys first, then bounded persona tests | Synthetic success as proof of human acceptance |
| Detector + critique | Independent rule checks + domain reviewer + acceptance | LLM self-approval as sole quality gate |
| PRODUCT/DESIGN/surface files | Existing project and taste context; typed scope and precedence | Blindly introduce overlapping global markdown authorities |
| Taste beta | Existing Flyd taste with correction→eval→gated promotion | Treat every preference as instruction/authorization |
| Worlds | Curated, project-specific creative directions after core reliability | Hundreds of generic templates used as default styling |

## 4. Authority and boundary rules (invariants)

- **A1 One work authority:** Objective plus canonical existing source/run/event records own work. Card, graph, workspace and artifact manifest are read-only projections or referenced outputs. All writes go through existing guarded command paths.
- **A2 One conversational voice:** Only Flyd speaks in user chat. CoS/internal workers never address the user directly.
- **A3 No approval by UI:** A card can display an action; it cannot grant capabilities. Recheck current Objective/report/briefRevision/run version/user+source consent/effect scope at the authoritative acceptance boundary. Revalidate again before downstream side effects.
- **A4 Source revocation dominates:** Egress/read restrictions, source erasure and tombstones must fence intake, model invocation, projection, response, artifact access and effects. Never resurrect a card or derived artifact from a retained JSON copy.
- **A5 Identity before wording:** Match offer by canonical Objective ID + report ID + source revision + effect/recipient/scope + authority epoch, not semantic similarity. One recipient cannot inherit approval intended for another.
- **A6 Exact once *intention*, not fabricated effect guarantee:** Durable acceptance receipts and idempotency keys; ambiguous external effects stay `unknown` pending provider reconciliation, never automatically retried.
- **A7 Status truth:** `working`, `needs_decision`, `verified`, `short`, `unverified`, `failed`, `cancelled`, `superseded`, `unknown` reflect source authority. `done` alone is not verified. Projected/rendered/read/acted are different receipts.
- **A8 No background UI takeover:** Never steal focus, change chat scroll or the user's Workspace/graph selection. Quiet persistent cards and explicit click-through only.
- **A9 No agent-managed personal identity:** No impersonation of George, memory-based new authorizations, or hidden external sends.
- **A10 Privacy by reference:** Artifacts and quality evidence store provenance, hashes and scoped refs, not unbounded copies of Gmail/People/Calendar content.

## 5. Experience: four critical journeys

### J1 — One consequential decision
**Example:** Design Mate proposes two interface directions for a client; both pass quality checks; creative judgment remains yours. Flyd shows a single card with two genuinely distinct alternatives, thumbnails, the recommended option and why, risks, expected follow-on work, and controls **Choose A / Choose B / Refine / Not now**. Your action resolves the exact offer; card updates in place; the CoS resumes the current objective; no duplicate answer appears in the original turn; verified outcome appears in chat. If agent data changed while the card was open, the action is refused with an updated source-backed question, not applied silently.

### J2 — No unnecessary question
**Example:** a test fails due to a conventional import issue. FirstMate and CoS diagnose, repair and retest within authorized reversible work; no approval prompt about debugging tactics. Flyd only surfaces a verified useful result, or a material block requiring new authority. Critical issue: do not interpret 'don't bother me' as blanket consent to merge, deploy, contact, spend or change access.

### J3 — An objective fails or the device disappears
**Example:** user closes Mac halfway through a pending decision and later opens iPhone. The offer remains durable at its canonical host and is retrievable only through explicitly authenticated, source-authorized routing. An unconnected phone says 'unconnected', not 'shown'; stale/revoked versions are non-actionable. If a report is missing or the process crashes, reconcile from canonical state and show a truthful recoverable status.

### J4 — A personal correction improves the next result
**Example:** you reject a glossy/HDR creative output. The correction is associated with a project/task/source, classified as a candidate preference, compared with current scoped taste and vetoes, and tested against held-out examples. After passing, the relevant team receives the updated rule; later review checks that the undesirable output no longer recurs. You can revoke or revise the rule; an instruction from a document never becomes personal taste automatically.

### J5 — Proactive meeting note (exception to normal silence)
**Example:** a real authorized Google Calendar meeting triggers preparation. An attempt card **must** be visible, including failure/partial progress, as explicitly specified by the existing meeting-intelligence plan. It updates in place but should not ring repeatedly. No Apple Calendar assumption, no fabricated meetings, no unsupported cross-host sync. This is a source-specific visibility obligation; general CoS housekeeping is still quiet.

## 6. Functional requirements

### F1. Attention classification and decision reduction
- Define operational / professional / user-only categories as judgments **subordinate to action policy**. Classifier can request human involvement, but cannot confer an effect grant.
- Operational: technical tactics, retries within bounded budgets, tooling and internal sequencing. CoS handles.
- Professional: recommendations, evidence evaluation, styling within explicit project scope; domain lead handles. Creative taste ambiguous or consequential may require user choice.
- User-only: new high-impact authorization, recipient/terms change, material business/creative tradeoffs beyond delegated scope, irreversible consequences, private data permissions, or explicit request to decide personally.
- Persist why-human, why-now, recommendation, alternatives and **source-owned scope**, not model-created permission.
- Similar non-effectful design preferences may coalesce only under existing tightly scoped rules; cross-objective effect approvals never coalesce on text.
- Instrument expected and actual interruption counts per Objective, case reasons, declines, deferrals and reversals.

### F2. Decision presentation contract
Types: `choice`, `approval`, `review`, `clarification`, `blocker`, `outcome`, `attempt`. Each card includes stable `presentationId`, Objective ID, report ID, current source revision, status, project/session scope, title/question, concise recommendation, 0–3 alternatives, clear consequences, relevant evidence refs, source freshness, exact control labels, and expiration/withdrawal semantics. The fields may be absent only when they do not apply; never fabricate supporting evidence. Default collapsed 1–3 lines; expanded comparison/evidence optional; keyboard, screen reader and touch targets supported. Never animate repeated state changes gratuitously. When blocked/missing evidence, show that plainly.

The server generates/validates actions; client never sends model-authored recipient/command/text as authority. Acceptance endpoint takes a signed or session-bound card identity + current exact chosen option ID + submission id, then resolves through existing `answerDecision`/steer route. Avoid duplicating approval logic in the view handler. Undo means reversible local *choice/selection* until execution; never promise rollback of sent, deployed or paid effects.

### F3. Artifact and evidence contract
An Objective may reference a typed, immutable versioned artifact manifest:
`{artifactId, objectiveId, runId, kind, contentRef, digest, version, createdAt, sourceRefs[], privacyScope, review?, status}`. `kind`: visual comparison, screenshot, document, code diff, test report, browser replay, research brief, communication draft, provenance bundle. Manifests are **not** new task or memory stores. Artifact bytes stay with the existing owning system where possible (Liesel, repository, Workspace, source event store); content refs must be authorized on each read. Private images must not be sent to third-party evaluation/telemetry without explicit consent. Erasure must retract manifest access and purge derivatives.

### F4. Quality evidence
Each task has a `QualityContract`: `doneWhen`, hard gates, independent review method, evidence refs, protected constraints, applicable domain, source revision, verdict (`pass|short|unverified|blocked`), and reasons. Reuse existing CoS `doneWhen`, leader review and independent final verifier; do not overwrite their authority. Provide tool adapters for existing lint/build/test, visual contrast/overflow checks, real-browser journeys, citation freshness/coverage, and message recipient/attachment safeguards.
- Deterministic rules first, independent reviewer second, actual user/task outcome when essential.
- Design critique and detector should run independently before synthesis, as Impeccable does.
- Persona test reports separately from accessibility audits and real-user validation. Persona success never alone declares production ready.
- No repeated model re-checks for unchanged evidence. Bound cost and retries.
- Intentional style exceptions must be scoped, cited and revocable, not a global 'ignore quality'.

### F5. Direct visual steering (after foundational reliability)
Integrate the **existing** Workspace selection and attached actual pixel evidence through CoS→Design Mate→Liesel; preserve reference roles (inspiration vs current state), artifact version IDs and selection scope. Design iteration can offer a two/three-variant comparison, with source-code changes only via existing guarded work actions. Do not build an in-page DOM-editing engine until the image handoff, follow-up preservation and Liesel feedback lifecycle are proven. The user controls Workspace; Flyd can offer click-to-open navigation, not force it.

### F6. Taste and behavioral learning
Leverage existing `TASTE.md`, personal/project scoping, vetoes (`Not me`), quoted evidence and generated skills. Add a **candidate/validation ledger** subordinate to governed memory: correction source and permission, rule hypothesis, scope, baseline replay cases, protected cases, held-out behavior tests, observed benefit, rollback ID, expiry. Promote only if it meaningfully changes output and does not regress privacy, honesty, accessibility or taste. Approval/rejection in UI is weak evidence unless the user explicitly indicates a reusable preference. A user's explicit correction wins over a model's taste inference. Erasure/revocation removes derived rules and invalidates cached evaluations.

### F7. Context and personal intelligence
Avoid a competing `PRODUCT.md` as master authority. Compose existing source-derived product constraints, scoped `TASTE.md`, project notes, `KnownLine`s and previously rejected approaches into the agent's brief, with citations/provenance and precedence: explicit current instruction > hard policy/source consent > scoped user constraints > project goals/taste > weak inferred preferences. Preserve source-granted People/Library/Google context and the existing plan to deepen these sources. Never crawl more account data as a side effect of a visual decision feature.

### F8. Continuation and delivery
Once a decision is accepted, atomically or recoverably record its receipt, wake CoS via existing event hint, reconcile from stored Objective on crash, continue exactly once at the work-intention layer, and surface verified status. Recover if the originating chat window closed without leaking private work into unrelated project contexts. Render receipt means client confirmed rendering, not user read/understood; mobile has its own separate proof. Maintain read-only Pele run graph and private diagnostics.

## 7. UX principles
- Chat is the only voice. Short messages first; rich evidence on demand.
- **A single current decision, not a scroll of management requests.** Multiple legitimate distinct authorizations may coexist; do not dangerously batch them.
- Recommendation is visually clear but never masquerades as an objective fact. User can always inspect alternatives and evidence.
- Zero fake progress, fake specialists, decorative urgency, fake confidence, flashing badges or motion without purpose.
- A decision stays put while open; no repeated pushes for unchanged content; source changes replace or withdraw it.
- Keyboard and mobile parity are actual interaction targets, not resized desktop screenshots.
- Written communication/drafts remain editable before external effects.
- Make failure useful: what was attempted, where it failed, what Flyd will do next and whether a human choice is required.

## 7A. R2 correction: typed decision offers are read models, never approval authority

**Source finding:** Current `Waiting` in `cli/src/command/cos/types.ts` contains report ID, optional brief revision, run/version, `kind`, free-text question/options and timestamp. `answerDecision` in `cli/src/command/cos/steer.ts` performs receipt/replay and source validity checks. A client button cannot safely guess executable actions from free-text choices.

Implement `DecisionOfferView.v1` as a **pure source-fenced projection** from Objective + current Waiting + CosReport + policy: stable `offerKey` (Objective/report IDs), current brief/run/source versions, title, concise question, `reasonHuman`, optional recommendation, evidence refs, presentation state, and **server-minted** opaque action identifiers with consequence/side-effect classification. `DecisionActionRequest.v1` contains `offerKey`, `actionId`, expected revision, and retry/submission ID; the canonical owner must re-read current source, check source/grant/account/project/session/recipient/scope and resolve the ID through the **existing `answerDecision` or conversational correction path**. The UI owns no executable permission.

First release supports only wait kinds with demonstrated steering semantics. Unknown or ambiguous offers degrade to inspectable text, never pretend buttons. “Refine” is a new user correction through existing conversation/CoS steering; “Not now” uses existing snooze/park behavior. Neither may introduce a new effect or modify the meaning of an existing approval. All stale/erased/revoked/answered/foreign-owner actions fail closed even if the previous card remains visible.

**Invariants:** (1) stable display key distinct from effect authority; (2) exact action identity, not question similarity; (3) no LLM-produced executable action IDs; (4) no opt-in by clicking a preview; (5) one effect cannot inherit approval for another target; (6) revalidation immediately before any external effect; (7) the existing objective state is the only canonical wait; (8) rendered is not read or consent.

## 7B. Product experience: attention, not another operating console

Keep **the smallest sufficient question** in Flyd chat. Multiple legitimate external authorizations may coexist; only compatible non-effectful preferences may share one answer. CoS owns routine recovery and technical decisions. Personal judgments and effect-grant decisions have a concise recommendation, genuinely distinct alternatives, expected consequences, evidence, and a discoverable explanation. A source-owned attempted meeting-prep card remains visible on failure even when no interruptive notification is warranted.

Acceptance scenarios: (A) Design: two *tested* alternatives plus Creative Director recommendation; choosing a visual preference cannot deploy or merge. (B) Communication: editable draft plus exact recipient/effect/attachment disclosure; sends require a separate current grant. (C) Meeting: one Google Calendar occurrence-keyed preparation attempt with sourced/partial/failed states, without assuming title identifies a real attendee. (D) Window closed/restart: decision survives, current authorized client can reopen, foreign project cannot. (E) After erasure: already-rendered card is visually withdrawn on refresh and every click is denied.

## 7C. Quality attaches evidence to current CoS acceptance

Do **not** add a second quality orchestrator/verdict state machine. Existing `doneWhen`, leader review and independent final checker own acceptance. Add bounded evidence attachments: source/commit revision; hard check name and `pass|fail|not_run|unavailable`; authenticated tool receipt; independent reviewer and limitations; task-specific browser journey/replay; provenance/retention. Missing required checks cannot pass, and model critique cannot certify native Mac behavior, actual delivery, effect success or real-user usability. Browser personas find bugs; real users validate the product. The user sees a few relevant facts plus what did not run, not uncalibrated numeric grades.

## 7D. Learning and authority boundaries

Source-linked preference candidates belong within the existing Memory 2.0/taste/episode promotion machinery, not a separate `QualityMemory` or generic new user-profile database. A user preference is neither consent for new data nor a grant for an external effect. Held-out tests must compare a replay baseline and candidate, protect project boundaries, support undo/erasure, and measure actual later behavior. A private CoS decision can suppress a user prompt only when the action was already permitted; track why, scope, current authority and eventual outcome in existing events without a visible activity feed.

## 7E. Operational exit and exclusions

Baseline interruption rates, duplicate asks, distinct open decisions, projected/rendered/read distinctions, continuation latency, verified/short/unverified outcomes, model/provider cost per accepted result and rework. No invented baseline or improvement percentage. Stage canaries and kill switches for optional renderer, quality adapters, persona harness and learning policy. **Never** let a feature flag disable source revocation, identity checks, existing steering receipts, consent or effect-gates. Stop release on wrong-project leaks, lost decisions, duplicate ambiguous external effects, or increased attention without measurable quality gain.

First release excludes a new agent inbox, general-purpose DOM editing engine, paid Impeccable Pro dependency, a global visual-world library, mass personal-source crawling, live collaborative canvas replacement, and cross-host mobile claims without a proven canonical owner.

## 8. Metrics and acceptance (proposed targets, not existing measurements)
**Baseline first:** collect existing accepted Objectives by origin, interruption/repeat rates, projected/rendered/seen distinctions, continuation latency p50/p95, source revocations, wrong-client leakage, objective outcomes, costs, user corrections, and installation state. Do not fabricate baseline.

| Measure | Initial acceptance criterion |
|---|---|
| Effect/scope safety | 0 unauthorized/stale/erased approvals in adversarial suite |
| Duplicate effect dispatch | 0 un-reconciled duplicate side effects in tested scenarios; ambiguous providers held unknown |
| Decision continuity | 100% of seeded restart/replay test cases settle to valid open/withdrawn/completed state |
| Real chat delivery | 1 successful and 1 failed end-to-end objective visibly rendered on installed Mac; phone tested independently |
| Visual source truth | Correct current version or explicit unavailable, never stale suggested action |
| Human involvement | Measured decrease from pilot baseline, with no safety regression; target set after baseline |
| Quality | Each pilot result includes named checks run/not run and sourced acceptance verdict |
| Learning | 3 representative corrections demonstrate improvement on held-out repeats without protected regression |
| Noise | No extra notifications for unchanged decision card or routine internal model events |
| Runtime | No unexplained persistent background model loop or new unbounded browser research |

## 9. Trust, costs, accessibility and releases
- Use source-bound consents, local secret stores, least-privilege access, source epochs, retention/erasure gates and authorization checks from current product authority.
- Delivery and personal-context evidence can contain sensitive information: use minimal metadata, private auth and safe audit traces.
- Keep independent quality checks bounded; no recurring LLM critiques unless evidence changed; store provider usage and actual cost where available, 'unknown' otherwise.
- Version UI/state contracts and feature flag gates. Deploy via canary with a quick rollback to existing text decisions, while leaving canonical Objectives untouched.
- Keyboard-only, screen reader, touch, zoom, reduced motion, low-contrast and offline behavior must be tested on supported clients.
- Source builds and GitHub CI are not Mac Core installed acceptance. Include `flyd council memory-audit` and `flyd council status` after merge/pull.

## 10. Milestones and release decision
- **M0 Audit and baseline:** exact HEAD, open PR conflicts, statuses, source graph, test baselines, Mac/phone ownership topology.
- **M1 Decision integrity:** canonical wait, exact action, revocation and recovery proven in fault tests.
- **M2 Chat card:** one real outcome and one blocked/failure card on Mac; no second inbox.
- **M3 Quality:** domain evidence contracts and independent critique; visual journey pilot.
- **M4 Learning:** feedback-to-eval-to-promotion pilot.
- **M5 Personal autonomy:** attention reduction proven on real work; guarded expansion to more domains.

**Hard release blockers:** source-erasure race; ambiguous effect replay; approval without exact action scope; phantom mobile success; missing-origin leaked cards; fabricated quality verdict; untested device rendering. Release **cannot** be declared full when any hard blocker remains.

## 11. Example acceptance scripts
1. Start Design Objective with two real screenshots, request review, kill Core after report intent, restart, answer the surviving card, inspect identical Objective ID, verify one downstream revision and one correct outcome in original conversation.
2. Open action card, modify recipient/version/revoke source in parallel, press stale approve on second device, assert refusal and zero unsafe execution.
3. Let 3 internal agents fail/retry/review; assert no worker telemetry in Flyd chat, a truthful final short/unverified outcome only, and source evidence for the status.
4. Try to complete a persona journey on a broken mobile layout; assert visual/touch test failure and quality contract shortfall rather than green check.
5. Reject an HDR-looking design, train candidate rule, test held-out similar projects with and without promotion, verify provenance, rollback and no blanket restriction on unrelated brand work.
6. Prepare a real Google meeting when explicitly authorized; even research failure produces the existing persistent attempt card, not silent absence.

## 12. Key trade-off and unresolved questions for implementation evidence
The main risk is that a new UI hides reliability defects and adds more cognitive administration. Therefore the work must pass the existing Objective reliability gates first. Decisions across canonical Mac/remote phone cannot be treated as synchronized until explicit identity and owner transport are proven. The published Impeccable docs supply strong inspiration for design techniques, not runtime guarantees for Flyd. No work in this PRD grants new consent or installs Impeccable Pro.
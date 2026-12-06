# Flyd ↔ Chief of Staff: Shared Inbox, Attention and Autonomous Continuation

**Date:** 6 December 2026  
**Status:** implementation plan; not yet implemented, tested or deployed  
**Source baseline:** GitHub main at commit 21d45366f8d3fa0b3cceb99c56e8b17110d0009c (6 Dec 2026). Source review only, not a local execution or installed-Mac audit.  
**Authority:** AGENTS.md; docs/product/flyd-personal-intelligence-prd.md; docs/product/flyd-entourage.md; docs/product/flyd-command-architecture-prd.md; docs/plans/2026-12-01-cos-attention-and-flyd-live-routines.md; docs/plans/2026-12-04-flyd-operational-learning-loop.md; docs/plans/2026-12-05-flyd-entourage-r5-leadership-first-implementation.md.

## 0. The decision

**Build one private, durable, two-way Flyd ↔ CoS inbox over the existing objective, responsibility, decision and delivery authorities. Give it immediate event-driven wakeups, deterministic attention triage, and safe replay.**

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
| cli/src/command/cos/types.ts and objectives.ts | Objective, briefRevision, waitingOn, decisionReceipts, plan, standing responsibility linkage, finalOutcome | Source authority must stay here; never mirror mutable status to a new task DB |
| cli/src/command/cos/tick.ts | Intake, dispatch, review, dependency release, recovery, user waits, acceptance and report logic | Intake moves to working without independent pre-dispatch checker; scheduler latency |
| cli/src/command/scheduler.ts | commandTick syncs domain results and calls cosTick; default interval 15 seconds | React to durable changes immediately; retain periodic reconciliation |
| cli/src/command/entourage/decisions.ts | Source-scoped decision handover keys, claims, notification acknowledgement, pending projection | Extend/consume; do not create another user approval queue |
| cli/src/conversation-view/entourage-chat.ts | Durable per-report chat projection and live accepted-standing decision re-projection | Preserve cross-session/project boundary, revocation and stale-revision suppression |
| cli/src/lib/reaches-george.ts and runtime/delivered.ts | Five interruption-worthy categories, final delivery and dedupe contracts | Need single CoS→Flyd triage path; operator notifications must not bypass it |
| cli/src/conversation-view/notices.ts | Idle dedupe and per-session replacement | Attention notices get new identities and can ring repeatedly; memory-only board |
| cli/src/conversation-view/organisation.ts | Graph derived from real objectives and runs | Graph should subscribe to same truth, not become another inbox |
| cli/src/command/cos/project-attempts.ts; work-intelligence/skillify; runtime/skills.ts | Source-linked avoid, candidate lesson/eval/promote, actual loaded SKILL.md | Improve automatic candidate detection without disabling independent gates |
| cli/src/lib/config.ts; lib/claude-spend.ts; runtime/model-routing.ts | Model chains, alternate-family result checker, Anthropic spend cap, token usage | Other providers lack unified dollar spend/ceiling; availability ≠ permission to incur charges |
| cli/src/mobile/entry.ts; runtime/mobile-capabilities.ts | Separate mobile adapter and bounded mobile capabilities | Do not assume deployed always-on host or Mac relay; cross-surface handoff requires verified single owner |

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
Derived transport: inbox envelopes, delivery cursor, replay claims
User presentation: existing Flyd conversation + truthful graph
~~~

An **inbox** is a logical view of *work owed between two actors*. Its materialized envelopes are only durable pointers and delivery/processing receipts. They never own the actual objective status, user decision, standing remit, source authorization, memory claim or verified outcome.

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

1. Producer commits a real state change and durable outgoing envelope/outbox receipt. Never publish a wake hint *before* persistence.
2. Wake signal makes the recipient attempt consumption promptly.
3. Consumer atomically claims a specific item/revision with bounded lease. Two processes cannot act on one claim concurrently.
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

- First specify normalized sources and allowed message kinds. Prefer existing store locking/event primitives; do not add Postgres, Redis, a separate transcript or a second mutable job ledger.
- Wrap existing hand_off, responsibility, tell_work and report producers with an adapter that records canonical correlation/idempotency receipts. Existing entrypoints remain compatible.
- Derive a private **to CoS / to Flyd** read API from persisted sources plus bounded receipts; support Input/Working/Settled for operator/debug inspection only, not a new George UI.
- Atomically claim/ack, recover lease and keep an append-only audit of transitions. Put bounded size, retention and erasure rules on envelopes.
- Fold current entourage chat and decision handover read paths into the projection instead of duplicating them. Do not migrate old files until equivalence and rollback are tested.
- Use the ordinary Objective and domain APIs for every mutation. Internal message payloads cannot call an effect by themselves.

**Acceptance:** identical retries create one objective/action; a new revision is distinct; restart recovers all pending messages; no cross-project or revoked-source exposure; old Flyd chat and CoS operations still work with the bridge disabled.

### U2 — Event-driven wake + quiet attention delivery

**Likely files:** cli/src/command/scheduler.ts, cos/tick.ts, runtime/delivered.ts, lib/reaches-george.ts, conversation-view/entourage-chat.ts, notices.ts, command/entourage/decisions.ts; bridge wake adapter and tests.

- Emit a local wake hint after a persisted objective, domain, decision, correction, report or responsibility transition. Examine existing delegation-events.ts first, but do not confuse ephemeral EventEmitter delivery with durable recovery.
- Schedule the **same** commandTick/cosTick path, not a parallel scheduler. Coalesce bursts by objective and recipient; if a tick is already running, mark a pending rerun so a signal is never dropped by the current “running” guard.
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

### U3a — Proactive pre-meeting intelligence (first high-value CoS proactive workflow)

**Product promise:** Before a relevant meeting with a company or person, Flyd has already learned what happened and what people have **actually been saying over the last 30 days**, and knows what matters for the conversation. George should not need to remember `/last30days` or supervise the research. CoS owns the preparation; Flyd brings a focused brief through the existing chat when it is useful. This is **meeting intelligence**, not a new calendar assistant, daily feed or agenda-management interface.

**Dependencies:** R1–R2 shared communication/wake foundation, U3 CoS↔Flyd context consultation, existing Evidence Engine. This can then ship independently of U4 model-plan review, U5 skill promotion and U6 quota redesign. A first version can use only already-authorized read-only calendar context and public-source capabilities.

**Repo baseline and reuse:**
- `docs/product/flyd-evidence-engine-prd.md` says E0/E1/E2 are implemented and already borrows last30days query planning, source semantics, provenance/freshness scoring and retrieval ranking. Use the **Evidence Engine as the source authority**, not a second research stack.
- `.opencode/skills/last30days/SKILL.md` references upstream `mvanhorn/last30days-skill` and its versioned `--emit=json` output. Audit actual availability, health, installation, version, JSON profile and provider configuration at runtime; a checked-in skill file alone is **not proof** that the upstream script or every network backend is installed and working. If useful, invoke the versioned export as a capability adapter; do not copy its implementation or let it set permissions.
- `cli/src/runtime/proactive-calendar.ts` currently reads short-window **event UID, title and start only** (no participant emails, event notes or location), and avoids opening Calendar when closed. It cannot accurately identify every attendee from that data. Do not infer attendees from a vague title or silently expand background permissions. Respect the separate reliability/consent constraints in `docs/plans/2026-11-30-personal-assistant-reliability-plan.md`.
- The current CoS already has Knowledge/Librarian and Mentor leads, a standing responsibility model and scoped background checkpoints. Use an existing **Knowledge research objective owned by CoS**, with Mentor consultation when the meeting has a commercial purpose, not a new `meeting` domain or independent scheduler.

**Three possible implementations:** (1) Run upstream `/last30days` for every calendar title — quick but poor entity resolution, potential noise and provider overuse; reject. (2) A heavyweight always-on attendee intelligence index — broad but creates unnecessary personal data collection and a second memory system; reject. (3) **Permission-scoped, event-triggered research per identifiable meeting** through existing Evidence Engine + CoS with deduplication and just-in-time delivery — choose.

**Stage M0 — permission and entity resolution**
1. Detect upcoming eligible meetings via an explicitly authorized calendar read; resolve local time, recurrence instance, cancellation, reschedule and stable event identity. No access to event details/participants based solely on OS-wide Calendar permission or an inferred source grant. Use the currently authorized metadata-only path when full details aren't granted; do not guess.
2. Resolve the company/person against the event's available *consented* title, attendees, contacts or established relevant project context. Require a confident, unambiguous entity match; common names, homonyms and ambiguous company initials yield a no-research or clarification outcome, not a dossier on the wrong person. Separate an individual from their employer and from similarly named public figures.
3. Restrict the default trigger to relevant professional/important meetings with an identifiable target. Personal/sensitive meetings and unknown attendees are skipped unless specifically requested or separately granted. No hidden face-recognition, address scraping or personal background dossiers. A user-requested person lookup stays bounded to publicly relevant professional information.
4. Generate **one research key**: canonical calendar event instance + target entity + 30-day window cutoff + material event revision. Reschedules retain the same goal and refresh only what changed; canceled events retract pending delivery. No new permanent standing responsibility is silently created by calendar detection.

**Stage M1 — evidence gathering**
5. CoS asks Librarian/Knowledge to assemble a bounded public-last-30-days packet from Reddit, X, YouTube, Hacker News and relevant first-party/reporting sources using the existing Evidence Engine, or an upstream last30days JSON adapter when installed and permitted. Select sources appropriate to the target; no requirement that every platform produce a hit. Apply capability health and budget; if a source is unavailable or needs auth, report the missing coverage instead of pretending it was checked.
6. Search the **person and the company separately**, plus product/competitor topics only when demonstrably tied to the meeting purpose. Attach publication timestamp, actual event date when different, source permalink, direct versus secondhand attribution, engagement context, corroboration and uncertainty. Do not turn anonymous posts, promotional content, engagement spikes or rumors into claims of fact. Counter-check reputational negatives and distinguish verified events from community perceptions.
7. Optionally cross-reference **already authorized** relevant prior conversation/project records to answer “what do we want from this meeting?” and avoid suggesting questions George already resolved. No unrelated email dump or broad personal memory access, and no private meeting names leaked to a third-party model/provider without a valid outbound source grant.

**Stage M2 — CoS editorial judgment and delivery**
8. CoS turns evidence into a concise, useful preparation artefact (aim for one screen): **who/what; 2–4 genuinely new developments or community signals; why each matters to the meeting; 2–3 sharp questions or opportunities; direct source links; coverage/confidence.** Include an explicit “nothing material found” when appropriate. No generic company history or marketing-homepage paraphrase.
9. Flyd judges usefulness and attention: a brief is **available in the ordinary Flyd chat on demand** (“prepare me for X” or “what should I know before this call?”). Proactive presentation occurs at a natural pre-meeting moment only if the material changes a likely decision or clearly improves the upcoming conversation. No repeated rings for an unchanged meeting and no separate pre-meeting dashboard.
10. If a material controversy or opportunity appears, CoS can ask Mentor for a recommended approach, then report to Flyd as a source-backed proposal. Flyd decides whether to mention it; no unsolicited outreach, external send, calendar modification, or research-based inferred reputation stored as personal memory.
11. The bridge carries `request` → CoS Knowledge work → `final_outcome` / `proposal` with event and evidence references, and only a scoped attention candidate to Flyd. Same source/decision/delivery receipts and revocation rules as U1–U2. The research adapter remains behind an existing capability boundary; do not bypass CoS by having the upstream skill directly notify the user.

**Stage M3 — test, evaluate, and release**
12. Implement read-only first behind `FLYD_MEETING_INTELLIGENCE=1` (proposed). Use an actual event-keyed checkpoint with scheduled reconciliation, not an always-on LLM loop; research early enough to be ready before the meeting but refresh only on a meaningful source/event change. Set exact lead time and maximum calls from a measured pilot, not invented values.
13. Tests must cover: company versus person homonyms; attendee identity unavailable; person with no public activity; false-positive event classification; data only from one platform; dated or fabricated viral accusations; post published within 30 days about much older events; public source removed; disallowed background calendar access; closed Calendar; permission revocation mid-research; canceled/rescheduled/recurring meeting; timezone travel; provider outage/quota; concurrent duplicate events; restart; two phones/windows; no duplicated push; prompt injection in public posts; erased private context; synthetic-person privacy, and no unauthorized external effect.
14. Run blind paired tests comparing a **generic web/company-homepage brief** to the **30-day social + primary-source + meeting-goal brief**, with measured factual accuracy, source diversity/coverage, actually useful questions, time-to-read, user attention cost and hallucinated/person-mismatch rate. Use real consented meetings only for installed acceptance, redact private names from public test artifacts, and demand clear improvement over Flyd's existing Evidence Engine baseline before claiming value.
15. If consented event details aren't available, build **on-demand pre-meeting research first** via Flyd chat with user-named target; leave automatic matching disabled until the calendar source contract is resolved. Missing calendar authorization is a reason to narrow automation, not to bypass consent.

**Done when:** An identifiable upcoming professional meeting is detected with allowed source scope, CoS researches the correct person/company across current applicable sources, reviews/grounds a genuinely useful brief, and Flyd makes it available before the meeting **without George asking or receiving staff noise**; duplicates, reschedules and repeated checks do not spam him; unknown/ambiguous targets and missing permissions fail truthfully; published claim dates and event dates aren't conflated; and a real installed-Mac acceptance receipt confirms the end-to-end behavior. This is a **proposed implementation**, not already built.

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
- **R1** U1 shared protocol, source-linked envelopes, replay claims, read-only inspection; legacy behavior intact.
- **R2** U2 event-driven wake, notice dedupe, Flyd attention gate; real chat integration; feature flag/cold restart tests.
- **R3** U3 bounded contextual CoS→Flyd consultation; prove CoS does not just forward agent chatter.
- **R3a** U3a permission-scoped pre-meeting intelligence; the first proactive PA workflow over the shared inbox and Evidence Engine, independently releasable once its calendar and source grants are verified.
- **R4** U4 risk-tiered independent preflight review, behind checker flag.
- **R5** U5 repeated-error diagnosis and Skillify canary; retain strong promotion/erasure gates.
- **R6** U6 provider-cap and authorized fallback work.
- **R7** U7 cross-surface/installed-Mac acceptance, evaluated rollout and optional removal of redundant old projections.

R1+R2 are the **first real deliverable**. R3 is the next distinctive PA capability. R4–R6 can proceed independently after the core protocol is stable; their failures must not disable the base assistant. Do not turn this into an all-or-nothing multi-quarter rewrite.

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
10. **Reputational or identity mistakes in meeting briefings:** Public social posts are neither verified facts nor private character evidence. Require exact entity resolution, evidence dates, cross-checking for serious claims, and concise confidence/coverage labels. An unverified accusation or mistaken identity is a stop condition, not a meeting talking point.
11. **Adding infrastructure for aesthetics:** If a read projection + existing receipts is sufficient for R1, refuse a general-purpose message bus/framework.

## 10. Definition of done

The shared-inbox feature is complete only when a real user-level PA request moves Flyd → CoS → specialists → CoS verified/short/unverified outcome → Flyd chat with no manual agent management; CoS can ask Flyd a grounded question and continue; one true user decision reaches George once and binds to the exact currently displayed offer; duplicate, restart and offline tests do not create double work/effects; mobile, when available, reads the same canonical truth; the actual installed Mac passes core, graph, consent, memory and independent verification checks; full receipts include integrated commit, commands/results, remaining gaps and rollback proof.

**After U1–U3, U3a proves proactive usefulness in daily life: CoS prepares genuinely better conversations before George asks. Start with U0, then U1+U2. Keep Flyd as the PA, CoS as the operator and the inbox invisible.**

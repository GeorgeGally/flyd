# Flyd — Entourage & Army R3: behaviour-first responsibility experiment

**Date:** 2026-12-05  
**Status:** Proposed implementation, not built, tested on Mac, or deployed. This R3 **supersedes ENT-00 and the gate order in [R2](2026-12-05-flyd-entourage-army-implementation.md)**. R2 remains a source-audit record, not an implementation queue.  
**Naming note:** “Entourage R3” is this plan's revision, not “Release R3” (adaptive interface) in the [Living Intelligence roadmap](2026-12-03-flyd-living-intelligence-vision-and-roadmap.md).  
**Authority:** [AGENTS.md](../../AGENTS.md), [Flyd Personal Intelligence PRD](../product/flyd-personal-intelligence-prd.md), [command architecture PRD](../product/flyd-command-architecture-prd.md), source-consent and effect-capability contracts, and [Memory 2.0](2026-12-04-flyd-memory-v2-full-implementation.md).

## 0. Decision

**Build one observable change in Flyd's behaviour before building an entourage architecture.**

A scoped responsibility is a **Scout-like boundary for noticing** plus a **CoS-owned path for following through**. It is NOT a new manager runtime, another team, unrestricted worker task, background LLM session, or substitute for user authority.

The user-facing win: without a request to check on Grafix, Flyd identifies a *new, credible* engineering problem or stalled agreed commitment, checks whether it is truly actionable, and **quietly proposes a useful next move with evidence**. If nothing changed, nothing happens. When separately authorized, the existing FirstMate/CoS architecture carries out the work and verifies its outcome. Flyd remains the only voice.

**Do not ship a named entourage roster, role registry, business domain, leader-to-leader negotiation, new worker transport, per-agent memory, second scheduler, or new UI as prerequisites.** If the narrow loop fails to add value, stop rather than expanding it.

### Three competing designs and why this one

| Design | Impact | Effort | Failure mode | Decision |
|---|---|---|---|---|
| R2-first: generic leader registry, mandate abstraction, all-domain persistence | Potentially large | High | Months of invisible plumbing; duplicate state machines | Reject as first slice |
| Scoped Scout only | Medium | Low | Ideas without accountability; reproduces current cards | Reuse signal discovery, do not stop there |
| **One accepted responsibility + existing CoS and FirstMate** | High if useful | Bounded | May produce noise or weak proposals | **Build and measure** |

**Evidence source:** code inspected on main on 2026-12-05. This is not a claim the installed Mac or CI has been verified. R2 contains the detailed code inventory; here are only the constraints that materially change the build.

## 1. Immediate independent bug ticket — ENT-R3-00: terminal ≠ successful

**Purpose:** fix an existing user-facing truth hazard **whether or not the entourage experiment proceeds**. Keep it independently testable and committable.

### Confirmed code path

- `cli/src/command/cos/types.ts` defines `ObjectiveStatus = intake | working | needs_george | done | cancelled`; `CosReportKind` includes `blocked`, but no independent verified-success outcome.
- `cli/src/command/cos/tick.ts` `finish()` can pass a `CosReport(kind="blocked")` to `report(..., status="done")` after an unreadable verifier or a verified acceptance shortfall. This is intended to close bookkeeping; it does **not** prove success.
- `cli/src/conversation-view/organisation.ts` `stateOf()` treats `objective.status === "done"` and a completed same-revision run as graphical `done`. It does not test the final acceptance verdict. Other readers may make the same assumption; audit them.
- `cos/tick.ts` already has `verifiedDependencies()` with per-upstream `dependencyAcceptance` receipts. Preserve it; do not reimplement dependency validation.
- Existing `cos-chain.test.ts` cases explicitly expect short/unverified work to be terminally closed. Preserve that workflow while fixing what "successful" means.

### Minimal correction (not an overhaul)

1. **Inventory the readers first:** search every consumer of `objective.status === "done"`, status-derived badges/summaries, `CosReport.kind`, `reportIds` and `parked`. Classify terminal bookkeeping, transport status, and asserted successful outcome separately.
2. Introduce the **smallest authoritative outcome discriminator** needed by these readers: e.g. a durable final acceptance verdict on the existing Objective (`verified_success | shortfall | unverified | accepted_as_is`) with an evidence/report identity and brief revision. Choose exact representation only after testing existing event-report persistence. It must be **written in the same locked objective mutation / existing report path**, never inferred from an arbitrary prose summary.
3. Define semantics exactly: `done` means terminal; `verified_success` alone means acceptance met; `shortfall` means checked and unmet; `unverified` means checker inconclusive; `accepted_as_is` means user knowingly accepted an incomplete result **without rewriting history as verified success**. Distinguish a domain's own “completed” claim from independent objective acceptance.
4. Update the existing organisation projection, CoS status replies, reports, deferred answers and any other reader displaying success. A terminal shortfall is not green or “finished successfully.” If an older objective has no trustworthy verdict, display **unknown / closed**, not success.
5. Keep the existing quiet delivery, restart, correction, retry, parked-state and once-only-report semantics. No new report feed or global state machine.
6. Make the audit trail retain outcome, checker/evidence refs, revision and timestamp. Erasure/revocation must still scrub derived personal detail.
7. Add focused regressions: accepted success; checked shortfall; twice-unavailable verifier; user “take as is”; old persisted objective lacking verdict; stale/corrected revision; graph/status/deferred-answer consistency; restart/replay of a terminal report. The R2 audit noted that `done` can be ambiguous—do not mischaracterize every terminal objective as a newly discovered failure.

**Acceptance:** no reader that asserts outcome-success relies only on terminal `status`; every reported success is supported by current-revision evidence; existing once-only delivery and failure recovery still work.

**Files to inspect/change:** `cli/src/command/cos/{types,tick,objectives,steer,plan}.ts`, `cli/src/conversation-view/organisation.ts`, `cli/src/conversation-view/*` outcome readers, `cli/src/runtime/delivery.ts` and relevant existing tests. Keep the diff surgical. If a single derived reader fixes all cases safely, prefer it over adding persistent fields.

**Ship ENT-R3-00 independently.** Do not block its bug fix on proactive experiments, personality prompts or new responsibility storage.

## 2. First useful experiment — ENT-R3-01: Grafix responsibility, shadow only

**One subject:** the existing Grafix project, owned by **FirstMate**, with CoS as overall coordinator. A responsibility is a narrow **accepted monitoring intention**, not an open-ended work order.

### What the user accepts

Use the existing user-confirmed project/goal and explicit intent path to record just enough to identify:

- **Who/what:** FirstMate overseeing engineering progress on **Grafix**; canonical project ID and known repo path, never a guessed project. If Grafix isn't currently registered in Flyd's projects, resolve it from permitted sources and request explicit acceptance of the exact subject once; do not silently activate it from this document.
- **Outcome:** notice actionable engineering regressions, blocked agreed objectives, and verified changes that may invalidate prior work.
- **Watch:** already-permitted FirstMate domain-run status and outcome receipts, CoS objective reports, known project status/commit pointers. CI test status **only if an existing connected source and consent permit it**; absence of CI is `unknown`, not green.
- **Cadence/expiry:** event-deduped on the **existing agenda tick**, with bounded refresh, expiry/review and pause/cancel. Avoid an always-running model or new clock.
- **Silence:** no changes, no new evidence, repeats, weak guesses, temporarily unavailable source, and mere “interesting” references all produce **no user interruption**.
- **Action scope:** **observe, locally reason, record or propose only**. Shadow **never** dispatches, writes repos, sends messages, merges, deploys, purchases or upgrades its own authority.

**Avoid a generic “responsibility registry”**. Prefer a single explicit accepted project-scoped intent recorded via an existing governed user intention + current project identity; only add the minimum projection needed for pause, expiry, last evaluated source revision and deduplication. Project summary fields are descriptions, **not** permissions. Do not overload the current `initiative.mandate`: it is an explicitly accepted, seven-day, project-bound, **public read-only research** authorization, not a general Grafix monitoring or worker grant.

### In one existing scheduler pass

1. Trigger from the existing `runtime/agenda-tick.ts`. Read only permitted, current, local sources; do not request extra system or account access. Keep a pure injected evaluator for testability.
2. Verify current accepted responsibility, project state, source consent and revision; a paused/done project or expired/revoked responsibility yields no new work. Recheck at publish time.
3. Assemble **one narrow delta** since the last accepted evaluation—an actual test failure, accepted objective stalled beyond its own documented conditions, or a changed result that invalidates an earlier conclusion. **No broad “scan everything.”**
4. Validate the source, timestamp, affected project, novelty and practical consequence. Distinguish new actionable defect from known backlog, expected pause, speculative suggestion and stale data. When a source is inaccessible, record uncertainty only.
5. Compute a stable event idempotency key from responsibility ID + source identity/revision + finding kind. A restart, repeated tick or second process must not duplicate a proposal.
6. For a credible delta, perform **bounded** read-only investigation using existing FirstMate/knowledge capabilities **only if already authorized**. Shadow should not quietly enqueue ordinary worker jobs as a workaround.
7. Write a source-linked **candidate** through the existing initiative/event provenance path, with what changed, why it matters, confidence/evidence limitations, practical recommendation and how to disprove it. Reuse existing retention and erasure. No private data in notification previews.
8. Let CoS judge whether it is relevant; **do not issue a task**. Reuse existing quiet Activity/attention delivery only if the proposal passes a stringent usefulness gate. Default to private shadow evidence, not a new panel.
9. Record user feedback or downstream outcome when there is any; no user-feedback requirement for ordinary silence. A dismissed finding raises that *specific* repetition bar, not broad personality inference.

**Do not add a new agent persona prompt to detect candidate deltas.** Start with deterministic, source-grounded conditions. Invoke an existing model only for a meaningful uncertain candidate that needs synthesis.

### Distinguish “something changed” from “this is worth bringing up”

**Candidate:** “A run reported a failed test after a previously green test receipt.”  
**Investigation:** “The failure is still current, relates to a known Grafix objective and is not a duplicate.”  
**Useful proposal:** “This blocks the agreed next feature; FirstMate can investigate these failing tests. No code has been changed.”  
**No proposal:** “Grafix has some recent commits”; “the source is unreachable”; “a ten-day-old failure is already tracked”; “an article mentions a new 3D technique.”

No claimed failure without actual test/CI evidence; a stale worker result may warrant **checking status**, not claiming a regression.

**Files to inspect/change:** `cli/src/runtime/agenda-tick.ts`, `cli/src/runtime/initiative/{candidates,cycle,source-validity,follow-through}.ts` (reuse minimal primitives; do not make existing public-research mandate dispatch), `cli/src/command/cos/{objectives,tick}.ts` (read only in shadow), `cli/src/council/projects.ts`, `cli/src/command/firstmate.ts`, `cli/src/command/fleet-monitor.ts`, source-contract validators. Choose minimal code placement after reading actual integration hooks.

### Immediate proof rather than waiting two weeks

Create a **small deterministic fixture set** that can be run now:

1. A new, documented, test-backed failure → exactly one grounded candidate.
2. One repeated event / process restart → no duplicate.
3. Old, unverified or unrelated failure → no confident claim.
4. Inaccessible CI / revoked consent / paused project → no false “all clear”, no action.
5. No change → zero model calls and zero notifications.
6. Model suggestion to dispatch, send, edit or broaden scope → categorically refused in shadow.
7. Concurrent tick simulation → one durable candidate/proposal.
8. Existing manual task in progress → no competing worker/job.

The first usable vertical slice is **one candidate tied to a real Grafix signal**, shown quietly only when helpful. A record or scheduler tick by itself does not count.

## 3. ENT-R3-02: evaluate whether it actually helps

**Do not make a two-week duration a prerequisite for shipping ENT-R3-00 or the first shadow proof.** After a functioning shadow vertical slice, evaluate real findings for roughly two weeks (or enough natural events to establish a meaningful sample). If no meaningful events occur, say **insufficient data**; do not invent a success rate or prolong machinery indefinitely.

Capture, without collecting new private sources:

- **Incremental value:** number of grounded relevant issues Flyd noticed *before* a user request versus ordinary manual FirstMate checks. Include a counterfactual: would a normal on-demand FirstMate query have surfaced the same thing at the same time?
- **Actionability:** how many proposals name the exact subject, concrete next step and disconfirming test, with valid evidence.
- **Noise:** duplicates, false claims, unnecessary escalations and notifications. **Zero unauthorized effects** and **zero unsupported “verified” success** are hard requirements.
- **Cost:** model/tool calls per useful candidate, avoidable repeated scans, latency from real signal to quiet proposal.
- **Outcome contribution:** if a proposal is later acted on, did it reduce coordination or lead to a verified repair? A candidate alone is not a completed project improvement.
- **Negative evidence:** missed obvious regressions, already-known failures, noise created by ambiguous status, over-personalized or overly broad judgments.

**Decision rule:** extend only if it surfaces a genuinely useful, correctly grounded signal that wouldn't otherwise reach the user as efficiently, without extra cognitive overhead. If value is marginal, narrow or discontinue the experiment. Use the user's actual feedback, not artificial engagement scores or a quota of proposals.

## 4. ENT-R3-03: conditional, scope-bound execution through existing CoS

**This is explicitly NOT authorized by accepting or committing this plan.** It is a subsequent implementation gate **after** shadow evidence and separate explicit scope authorization.

- Keep Scout responsible for noticing and verifying signals, CoS for intake/priority/cross-team coordination, FirstMate for engineering execution and reviewer for outcome truth. The leader's “continuity” is tracked by the accepted project responsibility and verified outcomes—not by a resident LLM.
- The current `runtime/initiative/follow-through.ts` intentionally records a **`status: done` research objective with no dispatched runs**; the `initiative` intake prompt explicitly bans writes. **Do not hack this route into executing jobs or reinterpret read-only permissions.**
- Introduce the **smallest separate, explicitly approved execution capability** for the exact project, permitted internal effect class, target fingerprint, duration and budget, using the existing authority/verifier infrastructure. Explicit accepted responsibility alone must never mint an action grant.
- Only with a valid grant may a candidate open a normal CoS objective with a source-linked origin, deterministic request ID, bounded done-when and original accepted user intention, through the **existing intake → planned runs → FirstMate** path. Fix the source/origin contract rather than forging a chat utterance or calling `dispatchBrief` directly.
- Recheck fresh project revision, sources, remaining budget and capability at dispatch and at the actual effect boundary. Use existing replay, single-owner, recovery and dependency verification. No repeated effect after uncertain acknowledgement. Policy changes or source revocation cancel *future* effects and scrub retained derived data as required.
- No autonomous external sends, bargaining, purchases, publishing, deployments, destructive changes or external access. “Don't bother me” is an attention preference, not a grant.
- The first authorised demonstration is a **reversible, explicitly scoped internal Grafix repair** that FirstMate supervises and verifies; evidence includes real diff/commit as permitted, relevant tests and independent acceptance. CoS closes the objective correctly and updates the existing project understanding, not a second responsibility ledger.

### Gate for conditional autonomy

A single real Grafix problem is detected, a permitted fix advances through the normal CoS/FirstMate path, and its result is independently verified. Restart, replay, failed checker and revoked grant tests produce truthful outcomes. If the user would still have to manage routine handoffs, the experiment fails.

## 5. ENT-R3-04: scale only what proves valuable

**No early charters or fictional staff roster.** Keep existing domain labels and code. If FirstMate continuity demonstrably improves usefulness:

- **Creative Director:** add one design responsibility with actual image/review evidence. Reuse `design-mate.ts`/the existing creative review, not a new design supervisor.
- **Librarian:** owns personal understanding and research quality already; use its existing Memory 2.0 charter. Do not duplicate identity, notes or factual claims.
- **Guru:** only when an accepted personal responsibility and an authorized signal exist; existing Life is a one-off job/coaching mode and coach access remains consent gated. No unsolicited personal monitoring.
- **Mentor:** begin as a bounded commercial/advisory responsibility using current permitted research and CoS teams. Add a full `business` domain/transport **only if** substantial recurrent execution can't be handled by the existing domains. It is not an automatic new voice.

Cross-team collaboration, when needed, uses existing CoS dependency plans and domain-referenced results; no agent-to-agent external protocol. CoS owns arbitration. Every displayed team state is sourced from the canonical organisation projection; do not invent an animated “alive” agent.

## 6. Required design invariants

1. **One Flyd-facing voice.** Background findings may quietly appear in existing Activity where justified; no leader sends user messages directly.
2. **Authority narrows downward.** A goal, project, memory, prompt or recommendation is not consent for new sensing, worker execution or side effects.
3. **One source of truth per thing.** Project identity belongs to existing project records, objective execution to CoS, FirstMate worker state to FirstMate, original evidence to governed event/source stores. Candidate projections are rebuildable.
4. **Verified ≠ reported.** A team “completed,” CoS terminal “done,” and independent acceptance are distinct. Never color blocked/short work as success.
5. **No second clock.** Existing agenda for periodic checks; existing command scheduler for active work; no independent per-leader daemon.
6. **No synthetic proactive activity.** An “alive” organisation can be quiet. No new UI requirement.
7. **A failure to read is unknown.** No fabricated source data, confidence, green CI, last-seen timestamps or external verification.
8. **No swallowed long-term commitments.** A scoped responsibility remains accepted, paused, expired or cancelled independently of individual task termination; if the experiment requires extra persistence, add only the smallest durable projection proven necessary.
9. **Bound cost and attention.** Stable source-revision dedupe, cooldown, conservative opportunity threshold and explicit effort limits. Resource limits must not silently weaken verification.
10. **Easy rollback.** Disable the new Grafix check without touching normal Scout, CoS, FirstMate, Memory 2.0 or the existing chat view.

## 7. Build order and evidence ledger

| Ticket | Change | First observable acceptance | Stops if |
|---|---|---|---|
| **ENT-R3-00** | Terminal vs verified success bug, independent | Existing short/unverified CoS work no longer displays as successful | Regression/replay/reader mismatch |
| **ENT-R3-01A** | One explicit accepted Grafix responsibility + existing-source deltas | A genuine new relevant failure produces one evidence-linked shadow candidate; idle emits nothing | Missing consent, source, or real project identity |
| **ENT-R3-01B** | Narrow useful investigation/quiet proposal | One actionable, falsifiable recommendation, no worker dispatch | Noise, duplicate, false positive, scope violation |
| **ENT-R3-02** | Real-world usefulness comparison | Demonstrable value over simply asking FirstMate, or an honest negative result | No meaningful incremental value |
| **ENT-R3-03** | Separately approved bounded execution | One verified Grafix improvement with no manual coordination, no unauthorized effect | Missing grant, stale target, incorrect result |
| **ENT-R3-04** | Expand responsibilities selectively | Second domain wins on its own measured outcome | Names added without behavioural gain |

### Lean proof, not a ceremonial matrix

**For ENT-R3-00**, run focused tests in `cli/src/command/__tests__/cos-chain.test.ts`, `cos-end-to-end.test.ts`, `cos-waiting.test.ts` and organisation readout tests. Preserve the existing case for unverified closure; change the **success interpretation**, not just test expectations.

**For ENT-R3-01**, use the eight high-value fixture cases above plus one real read-only Grafix source trace. For future execution, add explicit restart/duplicate/permission tests at the exact effect boundary.

**For each code change**, `cd cli && npm run lint && npm run build`, relevant focused Vitest suites, plus `npm test -- src/command/__tests__/cos-chain.test.ts src/command/__tests__/cos-steer.test.ts src/command/__tests__/cos-end-to-end.test.ts src/command/__tests__/cos-waiting.test.ts` whenever CoS/steering/delegation changes. Broader tests when cross-cutting. `AGENTS.md` mandates after-merge/pull verification on the resulting tree; on-Mac Core/FirstMate checks remain separate and must be honestly reported as unverified until run.

For each ticket: record commit SHA, touched canonical state paths, observable before/after, exactly which tests passed, real source/trace screenshots only where helpful, open blockers and rollback. **Do not claim “built” because a plan or green fixture exists.** For documentation-only changes, verify the committed document and links; don't claim runtime tests ran.

## 8. Explicitly deferred until justified

- Generic `TeamLead` registry, five permanent prompt personalities, complex mandate schema or new worker registry.
- The 8×8 test matrix and broad integration harness as a condition for the very first useful proposal. Safety-critical gates still receive targeted adversarial coverage.
- Guaranteed two-week waiting period before a useful shadow demonstration.
- Business domain/mentor “finance agent” with no data or permissions.
- External-agent negotiation, Marketplace haggling, landlord contact or imagined 2027 protocols.
- Another interface, agent control panel, new scheduler, new memory authority or permanent model session.

## 9. Challenges to actively test

- **What if the new proposal is indistinguishable from existing Scout noise?** Then the responsibility is too broad or lacks source-grounded delta logic. Narrow it or stop.
- **What if project state is stale?** Then a “Grafix is blocked” claim may be wrong. Report a stale observation or check silently; do not infer current defect from old receipts.
- **What if there are no genuine failures during evaluation?** No false success or forced activity. Keep zero-effort shadow checks, report insufficient data and test another accepted, source-rich subject if warranted.
- **What if role prompts seem compelling but don't alter decisions?** Do not ship the role. Compare the same grounded inputs with/without charter when there is evidence.
- **What if “closed but blocked” is used as truth by multiple readers?** Fix all assertions of success, not merely one badge; verify status, deferred chat reply and organisation projection agree.
- **What if an accepted responsibility expires while an earlier authorised objective is working?** No new dispatch; reconcile existing effects under their original approvals and fail closed on new ones.
- **What if CI isn't accessible?** Use real FirstMate/test receipts already available; don't propose access just to make an experiment work.
- **What if all this still makes Flyd feel like admin?** Stop adding ceremony. The user should experience fewer requests to coordinate and better, quieter outcomes.

## 10. Handoff to Claude / CoS

**Start with ENT-R3-00 as a standalone correctness fix.** Inspect all status consumers, choose the smallest safe representation for acceptance evidence, implement, run focused/full applicable checks and commit. Do not use this plan as permission for a Grafix write or to activate monitoring.

Then implement **ENT-R3-01A and 01B together as a user-visible slice** on the existing agenda: one user-accepted Grafix responsibility, one real source-backed change, a deduped shadow investigation/proposal and silence otherwise. Demonstrate without worker execution. Do not spend an entire phase building static charters.

**Final acceptance for R3's first release:** “Flyd noticed a genuine Grafix issue I hadn't asked it about, showed me exactly why it matters, and didn't interrupt me or invent work.” Only then evaluate whether to authorize actual repair through FirstMate.

**THE ONE THING TO DO NEXT:** ship ENT-R3-00, followed immediately by the source-grounded Grafix shadow vertical slice.

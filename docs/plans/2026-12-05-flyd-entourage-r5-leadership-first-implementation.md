# Flyd Entourage R5 — permanent leadership, elastic army

**Date:** 5 December 2026  
**Status:** R5 implementation **merged into GitHub `main`** by [PR #410](https://github.com/GeorgeGally/flyd/pull/410) on 5 December 2026, squash commit [`32a4cc1`](https://github.com/GeorgeGally/flyd/commit/32a4cc1988c5330916ef1d9948f22c0f3fe36172). The exact feature head passed required GitHub CI and AgentRun checks. **The installed Mac/Core and real-world five-lead acceptance have NOT been verified**; GitHub delivery is not physical installation. Replaces the product model, tickets and rollout sequence of [R4](2026-12-05-flyd-entourage-r4-full-implementation.md), [R3](2026-12-05-flyd-entourage-army-r3-behaviour-first.md), and [R2](2026-12-05-flyd-entourage-army-implementation.md). Keep those as historical audits, not parallel implementation contracts.  
**Authority:** [AGENTS.md](../../AGENTS.md); [personal-intelligence PRD](../product/flyd-personal-intelligence-prd.md); [command architecture PRD](../product/flyd-command-architecture-prd.md); [Memory 2.0](2026-12-04-flyd-memory-v2-full-implementation.md); current tool/source/effect authorization.  
**Code audit:** GitHub default branch on 2026-12-05; source inspection, **not local execution**. This is the entourage implementation revision number, **not** the living-intelligence roadmap's release numbering.

## 0. Executive decision: build an organisation, not five monitors

**Product goal:** George should be able to say **"Look after this"** to Flyd and hand off a whole area of responsibility, not just a task. Flyd's entourage should remember what success means, coordinate the specialist work, correct weak results, and keep ownership across conversations and individual task closures. Flyd brings George a **verified result or an important decision**, not an administration feed.

The organisation:

~~~
George
  └─ Flyd                  single voice; understands intent, hears outcomes, guards attention
       └─ Chief of Staff   assigns one accountable lead; prioritises, resolves conflicts, owns cross-team plans
            ├─ FirstMate        engineering leader
            ├─ Creative Director design/creative leader
            ├─ Librarian        knowledge/research/memory leader
            ├─ Guru             life/mentoring leader
            └─ Mentor           business/strategy leader
                 └─ Elastic army: specialist researchers, coders, designers, reviewers,
                    FirstMate workers, Design Mate producers, existing knowledge and Life jobs
~~~

The *leadership layer* is what is missing: **stable accountability + judgement + continuity**, not another way to schedule jobs. Leads aren't five chatbots speaking to George, five continuously running processes, or a new set of execution transports. Leaders are durable identities attached to owned outcomes, with role-specific decision standards and read access to relevant governed context. Existing CoS and domain transports execute their plans.

**Success:** George can say *"Take care of the Grafix engineering roadmap,"* or *"Own the Art & Tech studio's positioning and website,"* and later receive a coherent, reviewed outcome without repeatedly routing teams or restating the brief. The same lead is accountable before, during, and after individual work items. A task closing does not terminate that responsibility.

### Three approaches weighed

| Approach | Impact | Effort | Risk / reversibility | Decision |
|---|---|---|---|---|
| Five independent supervisor agents + separate schedulers/memory | Visibly agentic | Very high | Conflicting decisions, cost and privacy; difficult rollback | **Reject** |
| R4: five labels reduced to monitored sources + auto tasks | Useful for alerts | Medium | Not an entourage; responsibility disappears behind signal plumbing | **Reject as centre**; signals become input |
| **CoS-governed standing leaders with persistent outcome portfolios; existing army** | High; addresses real user pain | Moderate; uses current architecture | Testable one lead at a time, reversible role overlays | **Build** |

**Non-negotiable:** leadership is a product concept proven by behavior. If the role/portfolio doesn't improve choices or follow-through compared with plain CoS, remove its extra machinery. Don't build decorative organisational theatre.

## 1. Existing code: assets to promote, gaps to close

Source inspection in this audit:

| Current code | Exists now | R5 change |
|---|---|---|
| `cli/src/command/cos/{types,intake,plan,tick,objectives}.ts` | Durable CoS objectives, DAG, run dependency checks, revisions, corrections, retries, verification, work reports. `Objective.ongoing` means a stuck-work exception, **not** a standing responsibility. | Add accountable lead/portfolio linkage and new work intake from an already accepted remit, **not a second orchestration engine**. |
| `cli/src/command/cos/dispatch.ts` | Four execution domains: `coding`, `creative`, `knowledge`, `life`, with stable request IDs. | Preserve exactly four transports. **Lead ID is NOT DomainId.** |
| `cli/src/command/firstmate.ts` and `coding.ts` | FirstMate durable inbox/replay; internally supervises coding specialists. | Promote FirstMate from task supervisor to continuing engineering owner, without Flyd supervising each coding worker. |
| `cli/src/command/design-mate.ts` | Creative Director sets direction/reviews; Design Mate produces with designers and screenshot evidence. | Persist design ownership/decisions across labs and builds; retain the actual producer pipeline. |
| `cli/src/command/librarian.ts` / `cli/src/council/librarian.ts` | Knowledge Retriever/Researcher/Fact Checker and council memory curation are **different authorities**. | One organisational Librarian identity, but do not merge authorization, storage or workers. Librarian owns quality of retrieval and learning under Memory 2.0. |
| `cli/src/command/life-coach.ts`, `runtime/coach-specialist.ts` | Guru charter exists in Life coaching mode; permission/context is independently scoped. | A standing Guru role with *user-accepted* life commitments; no additional personal sensing or automatic advice without permission. |
| Business/strategy | No dedicated `business` execution DomainId. | **Mentor is a leadership remit**, using existing knowledge, creative, coding and life work under CoS. New business transport is NOT a prerequisite. |
| `cli/src/command/cos/operational-judgment.ts` | CoS already resolves many routine internal decisions; protected categories are explicit, including Life. | Leaders make proposals **within** the existing authority boundary. CoS arbitrates; no weaker permission policy. |
| `cli/src/runtime/agenda-tick.ts`, `initiative/*` | Periodic background passes and scoped candidate signals; current initiative source includes Activity cards and read-only research mandates. | Reuse low-cost agenda for **checking owned commitments**, not a global monitoring product. Never repurpose the read-only `initiative` origin as a write grant. |
| `cli/src/intelligence/event-store.ts`, source contracts, capability ledger | Governed append-only events/source consent; authority ledger has process-local effects. | Standings survive restart, **grants do not materialise from records**; recheck execution permissions at effect boundary. |
| `cli/src/conversation-view/organisation.ts` | Real active runs, four team labels; marks a completed same-revision run under terminal `done` as graphical `done`. | Add responsible leader context to **actual running work**; no idle roster; separate administrative closure from verified success. |
| `AGENTS.md` | Already states Flyd → CoS → domain bosses → specialist workers, chat autonomy for local reversible work and routine push to own origin; guarded external effects. | R5 reinforces this, not a contradictory new permission model. **Do not require “land it” for operations already authorized by standing policy, nor grant it for others.** |

**Meaningful truth defect independent of the new architecture:** In `cos/tick.ts`, a blocked report can close an objective as `status: "done"`. In `organisation.ts`, some “done” graphical states are based on that terminal status. A successfully *closed* item may therefore look *successfully finished*. Repair this as a standalone task before trusting the graph, without changing the existing intentional close/report/retry behavior.

## 2. Organisation: five accountable leads, CoS as conductor

### 2.1 The leads (real decision standards, not portraits)

| Lead | Owns | Can coordinate through existing army | Quality bar / when to escalate |
|---|---|---|---|
| **FirstMate** | Engineering quality, progress and technical implementation for accepted products/projects | Coding workers, tests, debugging, reviews; ask CoS for Research or Creative review | Actual runnable work, tests, grounded regression/rollback info. Escalate genuine product direction, access or authority, not ordinary tech choices. |
| **Creative Director** | Direction, taste, consistency and fidelity of accepted creative/design outcomes | Existing Design Mate labs/producers; CoS for implementation and evidence | Visually reviewed work, clear alternatives and rationale, accurate file/build evidence. Escalate only consequential taste/brand decisions not settled by prior direction. |
| **Librarian** | Accurate knowledge, research and governed understanding of George | Retriever, Researcher, Fact Checker; council memory pipeline | Original sources, contradictions/freshness, provenance and corrections; no private memory authority bypass. |
| **Guru** | User-accepted personal goals, growth and commitments | Existing Life coaching path; scoped research via CoS | Useful continuity and gentle accountability, no invented personal facts, no intrusive checking. Sensitive/private contexts use their existing consent gates. |
| **Mentor** | Strategy, ventures, business choices and progress on explicitly entrusted commercial goals | Research + creative + engineering via CoS (possibly Life for bounded admin) | Clear decisions/trade-offs, grounded market/economic evidence, commercial deliverables. No unsupported financial promises or outreach without approval. |

**Leads are peers reporting to CoS.** No leader can commandeer another leader's queue or bypass CoS's project priority, grants or conflict resolution. One outcome has **one accountable lead** and any number of contributing domains. Cross-disciplinary goals don't become conflicting orders.

### 2.2 The organisation doesn't need five resident LLMs

- **Identity:** stable lead ID, standards/charter and access to relevant project and user instructions.
- **Memory:** a small, governed *portfolio projection* (accepted mandates, decisions, proof, blockers and next actions). Original evidence and personal knowledge stay in their authoritative stores.
- **Work:** event-/request-driven leader decision passes around CoS objectives and meaningful changed commitments. No open model sessions at idle.
- **Workers:** existing specialist infrastructure starts when there's permitted work; leader judges its outputs. The FirstMate inside coding and Creative Director inside Design Mate are **reused**, not replicated as new workers.
- **Interface:** chat remains Flyd's only speaking surface; graph shows actual running coordination under the responsible lead. An idle organisation need not appear in the graph at all.

### 2.3 Role vs responsibility vs objective vs grant

These must not collapse into one field:

- **Lead charter:** *how* FirstMate, Creative Director, Librarian, Guru or Mentor judges work. System-owned, versioned, scoped; **not permission**.
- **Standing responsibility:** *what subject/outcome this lead remains accountable for*, accepted through Flyd. Can span many objectives and sessions; has owner, user-intent reference, scope, success standards, current commitments, pause/exit conditions.
- **CoS objective:** one piece of work with a done-when criterion, team DAG and evidence. Has one responsible lead link; can finish while responsibility continues.
- **Capability/source grant:** *what may be read or changed, on which target, by which actor, until when*. Existing tool policy, source contracts and scoped explicit acceptance are authoritative, not a leader's prose.

Make these separate in code. Resist an additional generic manager queue, new "team" domain or graph engine.

## 3. The entire delegation loop

A worked example of an **entourage**, rather than a monitoring agent:

> George: “Flyd, look after Art & Tech's positioning and website. I don't want to manage five hand-offs.”

1. **Flyd understands the goal.** CoS maps the accepted overall responsibility to **Mentor** (one accountable lead), with Creative Director and FirstMate as contributors. Confirm the subject and any genuinely consequential constraints **once**, not every routine decision.
2. **The lead defines what done means.** Mentor records a short strategy brief, concrete outcomes, unresolved uncertainties and dependencies. It consults grounded prior work/user taste and knows what was rejected.
3. **CoS mobilises the existing army.** Librarian researches evidence; Creative Director owns visual direction through Design Mate; FirstMate builds and tests the site. Each domain has clear acceptance criteria and actual evidence, not just reported enthusiasm. CoS resolves sequence, conflicts and budget.
4. **The lead acts as editor/reviewer.** Mentor rejects commercial incoherence; Creative Director rejects visually weak versions; FirstMate rejects untested code. A failed result is rebriefed/reworked within existing bounded recovery, not marked successful or handed back to George for routine implementation calls.
5. **CoS independently verifies the *whole outcome*.** A green subtask does not equal the accepted overall goal. Record verified / short / unverified / accepted-as-is truth.
6. **The responsibility persists.** After site work ends, Mentor remembers the accepted business remit, decisions, results and next meaningful milestones. It doesn't keep a worker running just to prove aliveness.
7. **Flyd communicates selectively.** Chat only for a significant verified outcome or an important George-only decision. No roster updates, no Activity cards as a second communication surface, no agent-by-agent reports.
8. **The graph shows reality.** When multi-team work is underway, show Mentor as accountable and contributor runs under their actual teams; when idle, show no artificial staff nodes.

A simpler engineering example: FirstMate owns the Grafix engineering roadmap through multiple fixes, design reviews and restarts. **CI can be one evidence source**, but it is not the definition of leadership or the first milestone.

## 4. Durable leadership contract — smallest useful change

### 4.1 Static roles, one cross-domain ownership model

Add a *small* static mapping, not a configurable multi-agent framework:

~~~ts
type LeadId = "firstmate" | "creative-director" | "librarian" | "guru" | "mentor";
type ExecutorDomain = "coding" | "creative" | "knowledge" | "life";

interface LeadCharter {
  id: LeadId;
  remit: string;                  // standards, decision responsibilities
  allowedDomains: ExecutorDomain[]; // routing preference, NOT action authority
  verificationStandards: string[];
  contextPolicy: string;          // scoped reading, not permission
}
~~~

A leadership "think" step uses the selected charter and the actual responsibility portfolio/refs to evaluate the plan and reviewed results. It must not spawn specialist workers. CoS creates and owns the DAG; existing dispatch owns worker starts.

### 4.2 Persist accepted responsibilities, not fake running agents

~~~ts
interface StandingResponsibility {
  id: string;
  leadId: LeadId;
  subject: { kind: "project" | "area"; id: string };
  desiredOutcome: string;
  userIntentRef: string;             // actual accepted turn or user-confirmed instruction
  successStandards: string[];
  boundaries: string[];              // things not to do; known rejected approaches
  state: "active" | "paused" | "completed" | "revoked";
  revision: number;
  createdAt: string;
  reviewedAt?: string;
  nextCheckpoint?: string;           // optional, not mandatory polling
  currentObjectiveIds: string[];
  evidenceRefs: string[];            // pointers, no independent personal memory dump
}
~~~

Persist responsibility **acceptance, amendments, pause/resume and revocation** on the existing governed event spine; derive a minimal current projection, or reuse a canonical persisted record where existing code already exposes the same semantics. Do not make arbitrary generated plans durable authorization. Use stable project IDs from `council/projects.ts` and original intent refs; don't fuzzy-create subjects when ambiguous.

For every responsibility the user can ask, conversationally: **“Who's looking after this? What have they decided? What's actually finished? What comes next?”** CoS answers from evidence, not improvisation. A leader can have multiple responsibilities and one responsibility can have many sequential objectives, but one accountable lead per outcome.

**Lightweight first implementation:** five static lead IDs + one responsibility record and its link to existing CoS objectives. Grow schema only after real use; avoid speculative “agency simulation” metadata.

### 4.3 Enduring leadership decisions, not duplicate memory

Keep a compact event-backed continuity trail per responsibility:

- Accepted end goal and standards, scope and corrections/rejected ideas.
- Major lead decisions with reason, evidence refs and selected path.
- Objective result receipts with **independent** outcome classification.
- Unresolved questions, next checkpoint / trigger, handoff notes.
- Stop/pause/revoke with provenance.

This portfolio is **not** a second database of George's tastes, family or relationship facts, and never a way around Memory 2.0. Leaders retrieve governed knowledge at the moment of a decision. If source consent is revoked, suppress dependent facts and work before read/dispatch.

## 5. Execution: CoS delegates *to the accountable lead*

The crucial behavioural change: CoS intake must decide not only *which execution domains* but also **who owns the answer over time**.

~~~ts
interface LeadAssignment {
  leadId: LeadId;
  responsibilityId?: string;       // only if user accepted standing ownership
  ownTheOutcome: true;
  whyThisLead: string;
  acceptanceRef: string;           // reference to brief + latest revision
  consultedLeads?: LeadId[];
}
~~~

The assignment rides the CoS objective/brief and each child run as **context**, not a second executor domain. Keep original user wording and distinguish lead-authored next steps from George's commands.

CoS operating rules:
1. **Select one lead for accountability** using subject, outcome and user's accepted remit; never by a keyword alone. Ordinary one-off tasks can still flow through the existing routing without a new standing responsibility.
2. **Request a leader's plan/standards** only when domain judgment genuinely affects result quality; don't add a model call on every trivial job. Compare charter-augmented vs existing brief.
3. **Break work down in the existing CoS DAG.** A leading Mentor can ask CoS for knowledge, creative and coding contributions; FirstMate does not directly instruct Design Mate to bypass CoS.
4. **Review after specialist receipts.** The accountable lead checks whether the assembled output actually meets the agreed goal. CoS's independent verifier has final authority and can disagree; a lead cannot certify its own success.
5. **Make routine decisions internally.** CoS existing operational-judgment protections and current tooling permissions take precedence. Ask George only for true strategy/taste/approval/scope decisions; deliver evidence, trade-offs and recommendation rather than dumping a worker question.
6. **Record outcomes and continue the responsibility.** A verified objective updates the portfolio but doesn't remove its owner. A short/unverified objective creates a bounded recovery/checkpoint or an honest closure, not fake progress.
7. **Avoid redundant parallel work.** One existing active objective for a matching commitment, stable request/correction IDs, no second child on replay; use project/goal/brief revision conflict detection.

### Scoping first, without making acceptance a bureaucratic process

- **One-off:** “Fix this button” -> CoS dispatches existing domain; optional responsible leader can review but nothing gets silently adopted as a lifetime remit.
- **Standing:** “Own Grafix engineering quality going forward” -> Flyd captures an accepted responsibility with one clear scope and boundary. Follow-up work may be proposed/started only to the extent permitted by existing user scope and action policy.
- **Cross-domain:** “Own Art & Tech's positioning and site” -> Mentor is accountable, Creative Director/FirstMate/Librarian contribute.
- **Unclear:** ask **one meaningful question** about remit or authority. Don't create a responsibility for every chat noun.
- **Change:** “Stop looking after that” -> revoke/close that responsibility; do not erase independently authorized user work, but prevent new automatic jobs under the revoked remit.

## 6. Initiative: leadership first, signals second

An entourage is proactive **because it owns outcomes**, not because each role is assigned a feed.

A standing responsibility gives a lead a reason to care and a scope to stay inside. Triggers, in order of reliability:
1. **The user asks or updates a responsibility** (already-authorized work, highest confidence).
2. **CoS/domain result changes** (a reviewed result, accepted failure, unresolved dependency, explicit next step).
3. **A scheduled checkpoint on the accepted plan** (not a perpetual scanner; existing agenda tick).
4. **A verified, consented external/local signal** that materially changes an accepted goal (Scout/CI/research/commitment only if relevant).
5. No change -> no model calls, no job, no message.

Lightweight leader judgment at a trigger:
- **Continue existing objective?** Check progress and existing work before creating another.
- **What decision can be made from the charter, original intent and evidence?** Resolve it without George where allowed.
- **What contribution is missing?** Ask CoS for specialist work through existing transports and bounds.
- **Does this require authority or user judgment?** If yes, package one decision; do not invent consent.
- **Would staying quiet be correct?** Silence is a success state.

All leader-initiated CoS objectives require a durable link back to the accepted standing responsibility and **specific permitted action scope**. Use deterministic request identity, existing locked objectives and replay. The read-only `initiative` origin and seven-day research mandate **must not be silently repurposed** for write access.

**No new daemon.** Reuse `agenda-tick.ts` for low-cost checkpoints; CoS keeps execution and existing capacity limits. Don't build global CI monitoring, five new sensors, generic notifications or a dashboard to make the entourage appear active.

## 7. Authority, privacy and trust (preserve existing product decisions)

- A leader charter or accepted outcome **does not equal a tool/effect grant**. The true authority is current source consent and current tool policy + explicit scoped approvals. Revalidate at dispatch and at the actual effect boundary.
- Existing standing authorizations apply unchanged (including routine local reversible work and permitted pushes to George's own repo under `AGENTS.md`). Do **not** invent a universal “say land it” gate, and **do not** expand existing authorization to deployment, publishing, destructive changes, purchases, contacting humans, logged-in social media or outside recipients.
- Mentor may research business options; it may **not** negotiate with landlords, clients, sellers or other agents without the appropriate explicit external action permission.
- Guru may reflect on **user-accepted** personal goals only with the appropriate source grants; don't start monitoring private life or generate unsolicited judgments.
- Librarian remains under governed Memory 2.0 provenance and consent; no new global personality file or arbitrary inference promotion.
- Separate personal and project evidence so one leader can't be fed another project's sensitive context just because it is in the same “organisation.”
- A permission/subject revision, revocation or invalid source blocks future new effects. Safe reconciliation of already-started jobs is governed by their original approval; never duplicate an uncertain effect.
- Cost: existing CoS concurrency, bounded retries and mode budgets. No idle model cost by design; don't start ten autonomous agent instances just to satisfy role labels.
- The installed Flyd Mac Core is authoritative for real-world acceptance. A GitHub commit is not deployment.

## 7A. Decision handover: the main-session / orchestrator separation

**Product requirement from Ryan Vogel's main-session vs orchestrator example (2026-12-05):** CoS and the specialist army may generate many internal events; **Flyd must own one stable, actionable representation of each real user-only decision**, independently of that traffic. The five leaders must not each speak to George, and no worker should have to keep asking the same question. This strengthens the leadership model; it is not a separate inbox app.

### What already exists, and what does not

- `cli/src/lib/reaches-george.ts` has a pure, non-persistent eligibility filter (decisions, meaningful deliverables, blockers, credentials, irreversible actions). **Filtering a message is not retaining an outstanding decision.**
- `cli/src/command/cos/types.ts` stores `Objective.waitingOn` (report ID, run ID, source version, question) and `pendingReport`. `cos/tick.ts` already suppresses per-objective repeat reports while a question is pending; `steer.ts` supports resolution/snooze/replay. **This is a good local mechanism to reuse, not a global cross-objective user-attention register.**
- `cli/src/command/cos/steer.ts` reads individual objective state, and `work_status` is read-only. Two objectives from the same responsibility can still generate distinct asks about **the same underlying decision**, and a later worker result can make an earlier ask obsolete. **R5 needs explicit aggregation, replacement and accountability for those cases.**
- `cos/tick.ts` may cancel an **unstarted intake** after 24 hours with no reply; that is not authority to silently discard an accepted, still-relevant decision that a standing responsibility needs. Define separate retention/expiration for decision handovers and preserve original objective semantics.

### Thin implementation: Flyd's durable *decision handover*

Before a leader or CoS asks for George's judgment:

1. **Try to settle internally** with the existing operational-judgment/standing-authority rules. Do not classify routine implementation, testing or approved local Git work as a George-only call.
2. **Identify the decision, not the message**: stable semantic key by responsibility/subject, decision category, protected action target, revision and options, plus the originating objective/report/run IDs. Two requests with *the same actual approval scope* fold into one; materially different permissions, recipients, costs or outcomes **must never be accidentally merged**.
3. **Store or project one current open handover** from existing durable objective/report/decision receipts, or a minimal governed record if the current fields cannot safely express a cross-objective handover. State: `open | superseded | answered | withdrawn`, current recommended action/options, original evidence, dependent objectives, created/updated timestamps. **Do not create a second task engine or free-floating notification queue.**
4. **CoS owns the underlying pending work** and can continue all unrelated authorized tasks. It can revise its recommendation or add evidence without sending a new ask. When a new worker finishes, **update the handover rather than re-asking**, unless the change genuinely requires a different decision.
5. **Flyd owns presentation and follow-up** through the *existing chat only*: one concise ask with recommendation and consequences, visible when it matters. The user can answer later in the conversation; Flyd retrieves the same pending decision, routes the answer to all still-relevant dependent objectives, and marks the handover resolved exactly once. No card, dashboard, notification lane or periodic repeat.
6. **Revalidate on answer**: each source revision, grant, target and dependent objective must still be current. If new evidence makes the question unnecessary, withdraw it quietly; if it changes the requested authorization, show the *updated* question, never apply an answer to a stale or broader effect.
7. **Never bury a critical safety/user-only action.** Coalescing is not suppression: show the existing genuinely unresolved decision when George returns, do not mark it “delivered = resolved,” and never perform protected work without its required authorization. On crash/restart or failed delivery, the same current handover is recoverable without duplicated messages.
8. **Respect attention priority.** An urgent credential/irreversible gate can surface promptly; nonurgent decisions wait for a natural chat opportunity. Multiple distinct choices are prioritized and bundled into one concise Flyd turn **without pretending one answer approves several actions**.

### Minimal tests and behavioural acceptance

- 30 workers generate progress and three repeat mentions of one approval need → **one** Flyd decision, still pending after the worker chatter.
- Two CoS objectives require precisely the same scoped user judgment → one ask, two dependencies, one correctly scoped answer; different recipients or targets do **not** coalesce.
- A worker fixes the problem while the user is away → the outdated ask is withdrawn, never presented as still required.
- A crash/restart, send retry or second CoS tick → one current handover, no duplicate chat ask or accidental lost decision.
- User answers late → check revision and grant, then resume only the work the answer actually authorizes.
- Routine internal decisions → zero escalation; idle days → zero model polling and no fake graph nodes.
- Sensitive/private source is revoked → no derived decision text leaks in chat; retain only what policy permits.

**Acceptance:** George can be away while CoS coordinates many workers, return to chat, and see **at most one clear current version of each real George-only decision**. Work proceeds wherever it is already authorized; unresolved asks neither vanish nor multiply.

**Implementation placement:** reuse `cos/types.ts` `waitingOn`, `decisionReceipts` and report delivery identities; extend `cos/steer.ts`/CoS leadership ownership reconciliation and the chat-facing work/decision retrieval path. If a new helper is necessary, make it a small **projection over authoritative decisions**, not a new background orchestrator. Add targeted tests beside `cos-waiting.test.ts`, `cos-steer.test.ts` and the chat delivery tests. Implement as **ENT-L3A**, alongside the core leader/army handoff, not as a late UI polish phase.

---

## 8. Delivery and visualisation (locked user decisions)

**Chat is the only speaking channel.** Flyd owns the durable decision handover (section 7A) so an unanswered user-only choice stays available, is not repeated per worker, and can be withdrawn when obsolete. Flyd communicates a significant verified outcome, a substantive insight that changes an accepted decision, or a George-only decision. Quiet worker activity, start messages, generic “still working” pings, routine retries and leader-to-leader messages stay backstage. If a deliverable requires approval, include the actual reviewed artifact and a recommended choice.

**Graph window is evidence of coordination, not a staff directory.**

- The accountable lead appears as the owner of *real* CoS objective runs. Contributors and their specialist/domain runs appear in the existing graph projection under the right team.
- Model only actual queued, active, reviewing, blocked and terminally observed work. Do not show five idle avatars, fake “alive” presence or a separate Activity/attention feed.
- Use the existing graph/Pele implementation rather than inventing SVG tooling. When nothing is in flight, the active graph can be empty. Persistent ownership is discoverable conversationally, **not by an always-on roster**.
- **Completion-truth fix first:** `status: "done"` may just mean administratively closed. A blocked/short/unverified objective must never be coloured as verified success in graph/chat/status. Preserve current once-only delivery semantics.
- Important: A role can stay accountable while **not currently running anything**. An empty graph does not imply an abandoned responsibility.

## 9. Implementation tickets — build an entourage in actual vertical slices

### ENT-L0 — Fix the known completion truth bug (independent and immediate)

Audit every reader that asserts “successful” from `Objective.status === "done"`. Derive authoritative current-revision outcome from persisted reports/acceptance and existing closed-short/unverified/taken-as-is receipts; distinguish `verified | short | unverified | accepted_as_is | cancelled | open | unknown`. Historical ambiguous data stays `unknown`. Preserve objective termination, retry, deferred-answer and once-only reporting. Wire to graph, `work_status` and chat. Test current success, failure, unverified checker, accepted-as-is, legacy history, restart and correction.

**Acceptance:** the graph can no longer display a blocked or unverified objective as successfully finished. Ship this irrespective of the entourage timeline.

### ENT-L1 — Create the five **real leadership identities** as thin, enforceable role standards

Add one small static role map and role-specific evaluative briefs; derive from existing FirstMate, Creative Director, Librarian, Life/Guru charters and actual CoS routing. Add Mentor as **strategy/venture outcome owner** over existing four executor domains. Keep each charter falsifiable: what decisions the lead should make, which quality checks it requires, what expertise to mobilise and when it must escalate. **No new domain/executor sessions or per-leader datastore.**

**Acceptance:** same cross-domain brief is assigned to a specific accountable leader; its review/refusal standard differs meaningfully from a raw worker response; tools/authority remain the same.

### ENT-L2 — Standing responsibility contract + conversational handoff

Persist accepted remit, subject/portfolio, owner and outcome standards in existing governed operational state. Provide minimal create/list/pause/resume/stop/update conversational operations through Flyd and CoS; *do not* require the user to learn a dashboard, CLI or administrative form. Bind one responsibility to many CoS objectives, and one CoS objective to one accountable lead; preserve user intent and team revisions. Add direct query “what are you looking after?” as a concise answer, not a roster widget.

**Acceptance:** George can assign **one whole outcome** once; restart Flyd and its owner, standards, past decisions and next step survive. Repeating an intake does not create a second mandate or worker.

### ENT-L3 — CoS → leader → army → leader → independent verifier

Alter CoS intake to select accountable leader and coordinating contributors alongside the existing executor domain plan. Add a leader review pass **only when results require subject/domain judgement**, using actual retained evidence and accepted standards; don't create model calls for trivial tasks. CoS retains coordination, dependency verification, recovery and final authority. All cross-domain subwork goes through the current DAG and existing dispatch transports.

**Acceptance:** an entrusted outcome requiring at least **two different teams** completes from one request without George choosing teams, chasing handoffs, reviewing each worker or repairing obvious quality misses. The lead can reject weak work and CoS can rebrief under bounded limits. It is *not* a series of manually managed one-off tasks.

### ENT-L3A — CoS noise isolation and durable decision handover

Implement the section 7A contract while wiring CoS to accountable leaders: preserve one current user-only decision across worker updates, repeated requests and restart; CoS continues unaffected authorized work. **No standing cards and no additional user-facing channel.** This cannot be deferred to the graph/UI phase.

**Acceptance:** one still-current user decision after 30 internal events and a restart, no duplicate escalation, and no lost/overbroad authorization.

### ENT-L4 — Continuous accountability after objectives close

Link completed, failed or unverified objective receipts to the still-active responsibility. Maintain a small governed decision/evidence/next-step portfolio; on meaningful source or accepted checkpoint updates, lead can evaluate what is still missing, ask CoS to do authorized follow-up, or remain quiet. **Start from existing CoS result changes**, not CI/marketplace/“scan everything.” Reuse existing agenda for optional checkpoints.

**Acceptance:** after a restart and several finished objectives, asking Flyd “where are we on this?” yields the same accountable owner, accurate result status, grounded decisions and next best action. A new task can be continued safely without George repeating the original brief. Idle costs no model turns.

### ENT-L5 — Three real-life delegation demonstrations, then five-role capability

Do *not* block the first functional slice on five integrations, but **the release is an entourage**, not just FirstMate monitoring.

1. **Engineering + design collaboration** — FirstMate owns a real Grafix engineering outcome; Creative Director checks a relevant UX/design part while FirstMate remains accountable for technical outcome. CoS handles the handoffs and final review. Do not require new CI or switching branches just for this proof.
2. **Venture + creative + research** — Mentor owns a scoped Art & Tech business/positioning deliverable; Librarian researches, Creative Director directs the creative system, FirstMate handles implementation if needed. CoS brings back one coherent result, not three unrelated reports.
3. **Personal commitment continuity** — Guru owns **one user-accepted** personal goal/commitment; shows bounded, context-appropriate follow-through across conversations without invented knowledge, extra source access or unwanted chat.

A single test subject can exercise multiple leads. Each lead must demonstrate at least **one real decision or quality review** that the generic unowned worker path would not have provided. Librarian's memory-quality responsibilities remain under Memory 2.0; don't use unrelated sensitive data to prove it.

**Acceptance:** all five leaders can own or contribute within their real scope, on the installed Mac; two multi-team outcomes and one user-accepted personal continuity outcome have durable evidence and correct permissions. There is no fabricated running roster.

### ENT-L6 — Chat/graph cutover and practical installed release

Use the existing organisation projection and graph, add accountable-lead identity and truth state for actual tasks only. Suppress leader chatter and Activity/attention as a second delivery surface. Include pause/revoke and one-sentence “who owns X?” in chat. Add a kill switch for new entourage intake/initiative without disabling ordinary CoS/FirstMate jobs. Run tests, merge to main and **then test the merged tree and installed Core/Mac app**, per AGENTS.

**Acceptance:** George experiences one interface and less coordination. Three real demonstrations work as above, no source grant leaks, idle graph empty, short/unverified states never show as verified, and a rollback can stop new follow-ups without losing existing accepted outcomes.

### Suggested code placement (verify actual state before edits)

- `cli/src/command/entourage/{charters,responsibilities,portfolio,judgment}.ts`: **small**, only when existing code doesn't already supply equivalent behaviour.
- `cli/src/command/cos/{types,intake,plan,tick,objectives}.ts`: owner assignment, responsibility link, quality reviews, next-commitment logic; **keep existing execution DAG**.
- `cli/src/command/cos/outcome.ts` (or existing outcome helper): terminal-vs-verified projection; check all consumers.
- `cli/src/command/{firstmate,design-mate,librarian,life-coach}.ts`: leader brief context and evidence outputs; no duplicate transports.
- `cli/src/runtime/{tool-policy,agenda-tick}.ts`: conversational responsibility controls and low-cost approved checkpoints.
- `cli/src/intelligence/{event-store,sensors/source-contracts,capabilities/authority-ledger}.ts`: reuse event, consent and authorization, no parallel authority.
- `cli/src/conversation-view/{organisation,cos-teams}.ts`: render **actual work** with accountable leader and truthful outcome.
- Focused existing suites: `cos-chain`, `cos-steer`, `cos-end-to-end`, `cos-waiting`, organisation, domain dispatch, Coach/Librarian/Design Mate, consent, event/replay. Add portfolio/restart/cross-team tests.

## 10. Validation — prove the difference from plain CoS

The unit of success is **less work for George to coordinate**, with maintained quality. Measure against the current unowned CoS behavior using **the same** accepted briefs.

| Test | Existing failure mode to challenge | Evidence required |
|---|---|---|
| One remit, multiple objectives | Each new request starts from scratch | Reused accepted scope and owner across separate tasks/restart |
| Cross-domain one accountable lead | User becomes project manager | CoS handles at least two team handoffs; one coherent result |
| Lead makes a consequential choice | “Leader” is a decorative label | Logged, reasoned decision/refusal that changes the final work |
| Deliberately weak specialist result | A worker says “done”, everyone agrees | Leader/independent verifier rejects short work; bounded rework |
| Conflicting lead proposals | Design and engineering tell user to choose routine implementation | CoS resolves with accepted intent/standards; asks only for strategic taste call |
| Revoked/grantless action | Charter treated as permission | No unauthorized source access, outbound action, spend, production deploy or destructive effect |
| Replayed/overlapping trigger | Duplicate jobs and status | Stable request identity, one effect or explicit unknown, correct recovery |
| Idle or no relevant input | Five model sessions/pings | No model calls and no chat; graph empty |
| Personal/source revocation | Leakage between portfolios | Source-derived material suppressed/purged appropriately; no cross-domain personal leak |
| Terminal short/unverified | Graph lies | Consistent truth in graph, chat, and work status |

**Minimal verification cadence:**
1. For each code ticket, `cd cli && npm run lint && npm run build` plus focused Vitest tests and exactly the existing CoS regression set when changing routing/reporting/steering. Broaden to `npm test` for cross-cutting release changes; AGENTS requires verification **after merging/pulling on the resulting tree**, not just feature branches.
2. Crash/restart, concurrent ticks/replay, permission revocation, repeated assignment and user interruption are mandatory where that ticket touches these paths. No ceremonial 8×8 matrix before useful behaviour.
3. Capture true original objective → leader selection → specialist DAG → lead review → independent checker → portfolio continuation → one Flyd-facing outcome. Show actual traces, not fake diagrams.
4. Install/restart on Mac and verify chat + graph + existing FirstMate/Design Mate behavior. Check Apple/Mac adapter behavior and Memory 2.0 audit requirements in AGENTS. If the Mac isn't accessible, **report merged/implemented but not installed or verified**, with exact missing evidence.

**Exit bar:** George can assign at least one significant ongoing outcome, let go of its individual tasks, return later and receive grounded progress, a verified deliverable and the right decisions made without him. The second, cross-domain test proves it is an organisation, not a relabelled single worker.

## 11. Failure modes and anti-patterns

1. **Role theatre:** five names in a registry but same decisions as CoS. **Counter:** require a meaningful leader review/choice trace; delete redundant prompts if no behaviour change.
2. **CoS loses responsibility:** leaders create workers directly and conflict with priorities. **Counter:** single owner, single CoS DAG, bounded specialist delegation.
3. **Continuity is a pile of prose:** no verified project state, corrections or provenance. **Counter:** small event-backed accepted portfolio and receipt pointers.
4. **Standing remit silently becomes “act on anything”.** **Counter:** accepted scoped goal never overrides tool/source grants; action boundary recheck.
5. **Every finish causes a chat message.** **Counter:** Flyd curates only consequential outcomes/decisions, no secondary Activity output.
6. **An empty graph looks like a broken entourage.** **Counter:** document that the graph is **real active runs**, not a permanent staff portrait; conversational ownership is always queryable.
7. **Mentor invents access to financial or business systems.** **Counter:** strategy and synthesis over actual available consented evidence; no fictional data.
8. **Guru becomes intrusive.** **Counter:** explicit user-accepted objective, conservative cadence, existing coaching consent and off switch.
9. **Creative Director repeats Design Mate's existing review.** **Counter:** add continuity and cross-objective standards, not a second screenshot judge.
10. **Librarian duplicates governed memory.** **Counter:** use existing council/Memory 2.0 authority and original evidence.
11. **CoS says completed while reports are blocked.** **Counter:** ENT-L0 truthful outcome everywhere before launching graph state changes.
12. **A roadmap replaces shipping.** **Counter:** implement ENT-L0 independently, then prove L1–L4 together in an actual end-to-end multi-objective handoff; no separate calendar of six invisible infrastructure phases.

## 12. Immediate handoff to Claude / CoS

**Implement ENT-L0 in parallel with a thin accountable-leader path; do not go back to planning sensors.** Begin with one accepted multi-step remit, use the existing CoS to coordinate actual specialist work, keep its owner after the first objective closes, and verify the result. Then grow to five working leaders by exercising engineering, creative, knowledge, coaching and business judgment—not by creating five independent bots.

**Scope for first functional PR/commit series:** correct terminal-success presentation; static five lead identities; one durable responsibility; CoS owner assignment/link; one leader quality-review pass; one cross-domain DAG; restart continuation; existing chat/graph truth. Real model calls must be attached to actual decisions, not status polls.

**Do not:** add CI just for a demo, build a new Scout, create another command service, flood Activity, invent five always-on agents, or start a business executor without evidence. Preserve the current authorization contract exactly.

**Definition of done:** not “a plan committed,” not “a lead record exists,” not “a graph looks lively.” It is **George delegated an outcome once, the entourage coordinated and reviewed it, and he no longer had to project-manage the work.**


## 13. Implementation resolution — active build contract (2026-12-05)

This records George's instruction **“update the plan then implement; don't stop until all complete.”** Delivery authority remains AGENTS.md; this plan is not a grant for unrelated external effects.

**Implementation posture:** finish the existing CoS split rather than build five new agent engines. Work through a reviewable branch, run the repository's real GitHub CI, land to main, test the resulting main, and clearly report Mac installation gaps rather than claiming them away. Branch development is transient; main is the source of truth.

**Hard deliverables, not shadow experiments:**
1. **Outcome truth** from durable evidence, explicit verified vs blocked/unchecked/accepted-as-is; repair graph and work_status; legacy records fail closed.
2. **Five executable lead charters** and deterministic leader selection/refinement, including Mentor over existing domains, without adding a fifth executor DomainId.
3. **Accepted standing remits** with one owner, exact user-intent provenance, task linkage, decisions, revisions, pause/resume/revoke, restart recovery and one **conversation-facing control path**.
4. **Quality gates**: leader-specific standards must change the brief or assessment of actual work; CoS independently verifies. Never count a label alone as leadership.
5. **Decision handover**: one durable, current George-only decision across related workers/objectives; revision-safe answer, supersession, restarts and no repeated delivery. Use existing CoS reports and waiting state where sufficient; do not build a separate front door.
6. **Follow-through**: leadership retains the next accepted checkpoint after an objective closes, can continue routine work inside existing permission boundaries, and asks George only for genuine, scoped approval.
7. **Chat-first/graph truth**: Flyd one voice; active runs only; show accountable lead and real status; no permanent avatar roster or Activity delivery.
8. **Adversarial proof**: concurrent/repeated assignments, restarts, incomplete outcomes, role interference, stale/grantless actions, and idle cost. Compare the same cross-domain task with and without lead continuity to test whether the entourage adds real judgment.

**Implementation sequence:** ENT-L0 outcome truth, ENT-L1/L2 charter+standing remits, ENT-L3/L3A owner+decision quality, ENT-L4 follow-through, ENT-L5 multi-domain proofs, ENT-L6 graph/chat and installed release. Keep each increment integrated with actual CoS routes, never a standalone demo agent.

**Proof obligation:** GitHub CI TypeScript lint/build/full Core tests and focused CoS/conversation tests must pass on the integrated tree; Mac/FirstMate/Design Mate interactive acceptance must be run on George's Mac before claiming installed success. The absence of a local machine or credentials is reported as a blocker, not quietly reclassified as done.


## 14. Delivery ledger and exact release obligations (code merged)

**Branch:** `feat/entourage-r5-leadership-2026-12-05`. **Pull request:** [#410](https://github.com/GeorgeGally/flyd/pull/410). Merged into `main` at `32a4cc1`. This section is a code-backed delivery ledger, **not an assertion the installed app has passed acceptance**.

| Ticket | Code / actual behaviour implemented on the branch | Release verification still needed |
| --- | --- | --- |
| ENT-L0 | Same-revision explicit final acceptance; `work_status`, org graph, jobs, talk and CoS proof fail closed when closure ≠ verified | Full branch/main CI; historical/legacy fixture check |
| ENT-L1 | Static five lead charters with distinct standards, selection and lean cross-domain roles | Installed quality differentiation vs ordinary CoS |
| ENT-L2 | User-accepted persistent subject-scoped ownership, reversible pause/revoke, exact user turn linkage, later task inheritance | Restart, duplicate delegation, renamed project and source erasure on installed Core |
| ENT-L3 | CoS owns original DAG; accountable lead reviews actual specialist evidence and records judgment; independent checker still authorizes a verified result; multi-domain Mentor test | Test against real FirstMate, Design Mate, Librarian and Guru transports |
| ENT-L3A | Persistent exact-scope pending decisions, deduplicated ask, source-version revalidation and multi-objective answer; current pending decisions visible in later Flyd conversations | Lost connection/restart/late worker change/opt-out end-to-end |
| ENT-L4 | Evidence-backed portfolio retains ownership and earlier judgments across objectives; explicitly accepted single future read-only reviews run through existing agenda as deterministic CoS knowledge objectives; pause/revoke blocks replay | Real accepted ongoing goal and genuine consented signal acceptance; no generic model-created autop permissions |
| ENT-L5 | Unit and integration tests for Mentor, cross-team research→design→coding, exact decision handover, background protection, source erasure and one-shot checkpoints | On-device demonstration of all five leaders and material outcomes on Grafix / studio / chosen personal goal |
| ENT-L6 | Flyd only voice, chat outcomes/current decisions, graph labels only on actual work, `FLYD_ENTOURAGE=0` reversible ownership layer | Integrated CI then merge, fresh main CI, local Core install/restart, memory audit, real Mac acceptance |

**Explicit safety boundary for proactive work:** Standing ownership does not itself grant arbitrary execution. The first automatic follow-through is one **user-accepted, future, read-only checkpoint** limited to the existing Knowledge domain. It is created only when due and only if no linked CoS work is still active. An effectful autonomous continuation or a new source stream requires explicit additional source/capability authority and a separately validated implementation; it is **not** claimed as shipped in R5. This is preferable to making “proactivity” a loophole for unbounded background actions.

**CI and installation gate:** Run `cd cli && npm run lint && npm run build && npm test && npm run evals` where supported; honor the repository's actual CI jobs. Merge only a green integrated head (and rerun the resulting main). Then on George's Mac run `flyd council memory-audit`, `flyd council status`, restart the installed Flyd Core, verify FirstMate/Design Mate/chat/graph together, and record installed results. A GitHub runner cannot substitute for George's machine.

**Cross-check the final answer against reality:** No commit alone, no generated plan, no green CI from a *previous* SHA, and no mocked five-lead demo is sufficient to claim the installed entourage is finished.


## 15. GitHub release receipt — 5 December 2026

- Source of truth: merged PR [#410](https://github.com/GeorgeGally/flyd/pull/410), merge commit [32a4cc1988c5330916ef1d9948f22c0f3fe36172](https://github.com/GeorgeGally/flyd/commit/32a4cc1988c5330916ef1d9948f22c0f3fe36172).
- Exact premerge head: `d74d2e6d79e2fc1739c95eaa8ae1ba6b95b8a04a`. GitHub **CI run 47527444809 = success**; **AgentRun DSL feasibility run 47527444800 = success**. All eight CI jobs succeeded: core, mac-adapter, cos-learning, memory, planning, evidence, routing-learning and dependency-audit.
- Core test result at this exact head: **5,510 passed, 27 skipped (5,537 total); 521 test files passed, 2 skipped**. TypeScript lint and production build succeeded. The macOS GitHub runner passed its Swift Mac-adapter suite.
- New source contract: five durable leader roles with CoS as sole orchestration and existing four executor domains, guarded accepted responsibility, role judgment, independent verification, scope-safe current decisions, quiet single-shot read-only checkpoints and revocable auto dispatch.
- **Remaining unverified acceptance:** CI for merged `main`; `npm run evals` if not included in CI; **installed Mac Core** with actual FirstMate / Design Mate / Librarian / Guru / Mentor, source erasure and Memory 2.0 audit; user's observed less-coordination outcome. A GitHub macOS runner is not the user's installed Mac.
- **Scope boundary:** unattended, effectful self-initiated work **not added** just because a leader owns a standing area. That requires explicit authorization and a separate source/effect safety pass. Read-only user-accepted scheduled reviews are the implemented safe follow-through.

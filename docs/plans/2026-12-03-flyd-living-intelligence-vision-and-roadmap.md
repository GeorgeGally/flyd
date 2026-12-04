# Flyd Living Intelligence — product vision and implementation roadmap

Date: 2026-12-03
Status: Strategic north star and staged delivery plan; **not a claim of implemented functionality**
Relationship: Supersedes the *ambition and end-state* of [Flyd Bare](2026-12-03-flyd-bare-chat-first-living-organisation.md), but **does not replace its R1 technical implementation contract**.
Product authority: [personal-intelligence PRD](../product/flyd-personal-intelligence-prd.md) and `AGENTS.md` take precedence on safety, privacy, architecture and permissions.


## Memory foundation — required full delivery

The unified personal, relational, investigative and behavioural memory implementation is specified in [Flyd Memory 2.0](2026-12-04-flyd-memory-v2-full-implementation.md). It is a **production dependency** of anticipatory, context-aware, trustworthy living intelligence, not an optional benchmark or a separate experimental stack. The implementation must converge existing source and prompt authorities, serve the real conversation/voice/mobile/CoS paths, and reach final product acceptance; the memory plan remains subordinate to the personal-intelligence PRD and AGENTS.md.

## Executive decision

**Flyd has a primary presence, not a primary interface.** Build the experience of a trusted, intelligent organisation working for George, with Flyd as its one human-facing voice. The default surface is a quiet conversation and, when useful, a glimpse into the organisation's actual coordination. The right-hand surface is **not** an agent dashboard or a permanent diagram; it is an adaptive window into what Flyd understands, is doing, and has achieved.

North-star experience: George opens Flyd for ten seconds, understands what matters, trusts that important work is advancing, and leaves without managing workers or navigating software. When nothing matters, Flyd is quiet.

**Do not confuse spectacle with intelligence.** An animated diagram can be delightful but is not evidence of delegation quality, autonomy, progress, or trustworthy completion. The UI must reveal intelligence that exists, not invent the appearance of it.

## What success feels like

1. **Delegation without administration.** “Build this”, “figure this out”, or “handle it” is enough. COS breaks the outcome into bounded work, routes it to the right teams, manages dependencies and review, and brings back the result. George never chooses agents or manages their tasks.
2. **Presence without noise.** The organisation is visible peripherally when its activity is meaningful. It never demands attention just because an agent is busy. Idle is a valid, beautiful state.
3. **Understanding, not status theatre.** The surface shows the *goal*, current critical path, meaningful handoffs, uncertainty and verified outcomes. Running ≠ progressing; output ≠ accepted result.
4. **The right form for the moment.** A collaboration may need an organisation map; an investigation may need an evidence trail; a design effort may need visual alternatives; a decision may need two options and a recommendation; a completed job may need only an artefact. Sometimes no secondary surface is best.
5. **Proactive but respectful.** Flyd notices relevant changes and opportunities, investigates quietly, resolves routine choices, and interrupts only for material, irreducible user decisions.
6. **Compounding capability.** The organisation learns which methods work, what repeatedly fails, how George evaluates results, and when to stop or change approach—without turning subjective guesses into facts.

## Product principles / non-negotiable constraints

- One voice: George talks to Flyd; COS, FirstMate, Design Mate, Librarian and others remain backstage. No team chats, manual routing, permanent approval queue, per-agent controls or default transcript/log firehose.
- Primary chat/presence, not project-first navigation. Mac invoked/voice/LIVE pathways remain intact. Mobile respects its distinct authentication and capability ceiling.
- Autonomy follows existing policy and explicit permission boundaries. Never interpret “don't bother me” as permission to send, publish, delete, spend, share or execute other protected actions.
- **Evidence before representation.** Canonical objective/run/verification state and durable event receipts are authoritative; a projection is disposable. Unknown, stale, blocked, failed, pending review and verified completion must not collapse into “working”.
- **No bespoke graph engine.** Pele is the default for diagrammatic manifestations; use its supported SVG/layout/zoom/theming/update features. Use established existing renderers for other media. No custom edge routing, node physics, SVG diffing or runtime LLM-written Mermaid.
- Semantic identity does **not** dictate layout. Preserve `SemanticObject → CommunicationIntent → ManifestationPlan → Renderer` from the existing generative-UI work; extend it rather than reimplement it.
- No token-burning visual machinery. Deterministic projection, Mermaid serialization, theming, animation timing and ordinary updates require **zero model calls**. Use bounded reasoning only for communication/decision-making when the existing harness permits it.
- No theatrical motion. Motion corresponds to authoritative transitions; frequent keyboard actions are instant; standard transitions are short; reduced motion and accessible DOM text are mandatory.
- Protect prompts, credentials, private briefs, unrelated projects and external evidence. No user-controlled arbitrary Mermaid/HTML/SVG execution.

## Origin story, user requests and decision rationale (2026-12-03)

This section is the **product brief behind the roadmap**. It preserves George's wording and the sequence of decisions so future implementers do not mistake a technical plan for the product he asked for. Quoted passages below are his requests from this discussion; the “Interpretation” and “Implication” passages are design reasoning, not quotations.

### Request 1 — Remove the interface that makes Flyd feel like work

> “I think the ui is getting in the way of Flyd. I want to strip out all the shit and just be able to feel the co-ordination. Right now I’m dealing with and managing too much UI nonsense I don’t get the feel of what’s happening.. so let’s just have a simple chat interface with maybe some info on the side that’s showing what the other agents (Chief of staff, design team, coding team etc.) are doing graphically.”

**Interpretation:** The problem is not insufficient status information. It is that the interface asks George to administer the system and obscures the sense of autonomous coordination. He wants to *feel* that COS and teams are taking care of work. This is an experiential and organisational problem, not merely a layout simplification.

**Implication:** Default to one quiet conversation, no management chrome, and a peripheral glimpse of meaningful coordination. Do not reproduce the existing status dashboard in a right rail. Judge every element by whether it reduces management effort or increases justified confidence. A visually sparse dashboard is still a dashboard.

**Experiential test:** Give George a real multi-team objective, leave it running, and ask what he understands after a ten-second glance. He should identify the outcome, important movement and whether he is needed—without learning the internals or opening a task manager.

### Request 2 — Make coordination graphical, not another wall of text

> “...maybe some info on the side that’s showing what the other agents (Chief of staff, design team, coding team etc.) are doing graphically.”

**Interpretation:** The graphic is meant to communicate *relationships and handoffs*—who is coordinating, what is happening in parallel, where something is blocked—not decorate a transcript. It must remain subordinate to chat.

**Implication:** The R1 diagram should be legible at a glance, with stable topology and real state transitions. The side surface is read-only and reveals details on demand. Show actual work and dependencies, not a fixed roster of constantly animated agents. An empty/idle state is legitimate.

**Experiential test:** A parallel coding + design task should reveal two branches and their actual join/review, while a single-team task should not inflate into a theatrical network.

### Request 3 — Use existing graphical intelligence; stop reinventing SVG

> “Yea was statechart which is using another library underneath. Unless u have a better idea”

> “Pele yea that’s it. Why not pele I’ve seen some amazing things?”

> “I said pele because I don’t want to be burning tokens trying to re-invent svg shit”

**Interpretation:** Pele is a deliberate architectural and economic choice. George is rejecting the familiar pattern where agents spend tokens and engineering time building graph layout, edge routing, rendering and animation plumbing rather than improving Flyd. The reference to poteto/pstack's statechart skill was a route to a proven rendering library, **not** a request to install TLA+/Lean as a live visualisation runtime.

**Implication:** Pele owns diagram layout, SVG, connections, zoom, responsive rendering and themes. Flyd owns only authoritative state, bounded deterministic Mermaid serialization, and host integration. Use pstack/statechart separately to verify lifecycle invariants. A bespoke renderer needs a reproducible, measured failure of Pele and explicit justification. Never call an LLM for ordinary diagram updates.

**Experiential test:** The implementation can demonstrate rich, clear, responsive coordination without custom path calculations, graph physics or runtime model calls for drawing.

### Request 4 — Ground the plan in Flyd as it exists

> “Ok. Look again at Flyd codebase, the plan and pstack and update the plan”

> “Ok implement”

> “How do I do it? The github explains”

> “Add this to github with a note for Claude”

**Interpretation:** George wants executable decisions grounded in actual code and external library documentation, then committed instructions another coding agent can follow. He does not want speculative architecture or repeated explanations of how to build SVG. “Implement” means a working, tested integration, not merely a proposal, package installation or disconnected projection utility.

**Implication:** Inspect existing COS objectives, domain runs, event spine, conversation transport, native Mac/mobile boundaries and semantic UI contracts before adding services. Keep one source of truth. Preserve the R1 Claude handoff and required test/merge receipts. The initial `bare-organisation.ts` and its tests are **partial code**, not evidence that Pele or Bare is operational.

**Delivery test:** A real chat → COS → FirstMate/Design Mate → verification → Flyd result changes the actual Bare surface, survives restart/reconnect, and is verified on the integrated tree. Documentation-only or fixture-only progress cannot satisfy this request.

### Request 5 — Do not mistake the first diagram for the destination

> “Does this plan go far enough to where I want it? Don’t be realistic. Go above and beyond”

> “Ok commit the new plan”

> “Add reasoning and details of my requests into the plan”

**Interpretation:** George explicitly rejected a narrow implementation-only ceiling. He wants the long-range experience to be bolder than a clean chat window plus agent graph. The roadmap must retain the reason behind decisions so Claude and later agents can distinguish **north star**, **chosen technical means**, and **current implementation status**.

**Implication:** R1 is a foundation, not the destination. R2 makes coordination genuinely intelligent and outcome-oriented; R3 turns the secondary area into a manifestation selected for the communication need; R4 makes Flyd anticipatory, selective and self-improving. Do not collapse the ambition back into a permanent Pele org chart simply because that is the easiest thing to ship.

**Experiential test:** Across different tasks, the right surface sometimes shows a Pele coordination graph, sometimes evidence, options, design work or a verified result, and sometimes nothing. The user never has to configure the renderer or manage the workers.

### Related standing intent from earlier Flyd discussions

The following are previously expressed Flyd product directives, included as **contextual requirements**, not quotations from the December 3 exchange:

- Flyd is a **personal assistant and mentor**; COS should absorb routine operational decisions. George has said roughly 80% of decisions should be handled by COS or Flyd.
- “Don't bother me unless it's really important.” The system should first ask whether George is truly needed before escalating. Routine uncertainty should be resolved within policy, not disguised as a decision request.
- Prefer **artefacts and useful outcomes over long operational narration**; do not surface routine PR noise.
- Flyd should be proactive across work and life, not just calendars and meetings.
- Generative UI must follow **what Flyd is trying to communicate**, not a fixed mapping of semantic kinds to layouts.
- Cross-domain work should connect research, design, implementation, review and delivery without requiring George to serve as the integration layer.

These are constraints on R2–R4, not a reason to weaken existing approval, privacy or safety boundaries.

### Why the chosen sequence matters

**Why not just strip the old UI?** It risks preserving the old assumptions about navigation, status and management in a cleaner skin. An isolated Bare surface lets the team test a new interaction contract while retaining rollback.

**Why not rewrite Flyd?** COS, FirstMate, Design Mate, Librarian, the cognitive/event spine, proactive systems and semantic manifestation work already exist in varying degrees. A rewrite spends effort rebuilding capabilities and risks breaking durability and trust. Audit and compose what exists.

**Why Pele for R1 but not every future surface?** A graph is appropriate for delegation and dependency relationships. It is not inherently the right form for comparing options, viewing design variants or understanding evidence. The architectural commitment is to *appropriate manifestation*; the library commitment is to Pele **where a diagram is appropriate**.

**Why real events before beautiful motion?** The user wants to sense genuine coordination. If movement is decorative, it destroys precisely the trust and awareness the experience is meant to create. Verified completion and honest unknown states matter more than animation sophistication.

**Why autonomy before more controls?** A richer inspector can make the user the manager of agents again. The right solution is COS making and verifying routine decisions, with the surface communicating what matters rather than asking George to drive the workflow.

**Why an ambitious roadmap rather than an unconstrained build?** George asked to go beyond practical UI polish, but also wants implementation that actually lands. Separate the aspirational end-state from falsifiable releases, and insist that each release improves the user experience without introducing another management layer.

### Explicit instruction to Claude and subsequent agents

**Do not optimize for “diagram working.” Optimize for “George no longer has to manage Flyd.”** Before adding a panel, control, status indicator, animation, model call or new service, answer:

1. Which specific user request above does this satisfy?
2. Does it make the organisation more autonomous, or merely expose more internals?
3. Is the state grounded in canonical evidence?
4. Could the same outcome be achieved by reusing existing code or Pele?
5. Can the user understand it in ten seconds, and does it stay quiet when unimportant?
6. Is the claimed capability actually implemented and tested, or only planned?

If an addition fails those questions, simplify, defer or remove it. Do not use the ambitious vision as permission to generate extra UI or unnecessary complexity.

## Three approaches considered

| Direction | Impact | Effort | Principal risk | Reversibility |
|---|---|---|---|---|
| Fixed live agent chart | Moderate situational awareness | Low | Turns into an agent dashboard | High |
| Living organisation, objective-first | High clarity and trust | Medium–high | Too much visual detail | High if opt-in |
| **Adaptive living intelligence** (chosen destination) | Highest potential: communication follows meaning | High | Recreates UI complexity and false confidence | High if manifestation contracts and fallbacks are modular |

**Delivery choice:** implement a thin objective-first R1 now; build toward adaptive intelligence through R2–R4. Do not defer the useful R1 until the ambitious end-state is complete.

## Architectural shape

```text
Existing user presence: chat / invoked / voice / LIVE / mobile
                       |
         Flyd cognition + policy + memory
                       |
      COS: objective ownership and verification
           /       |         |          \
      FirstMate  Design Mate  Librarian  Other domains
                       |
       Canonical receipts / state / evidence
                       |
       Read-only situational projection
                       |
 SemanticObject → CommunicationIntent → ManifestationPlan
                       |
    Renderer registry (Pele | existing artefact | timeline |
      evidence/decision | plain text | no surface)
                       |
       Quiet contextual manifestation
```

**Important separation:** the renderer never dispatches, decides completion, interprets external instructions, or changes authority. The model may select a bounded communication goal and supported manifestation where justified; Core validates all bindings and capabilities. No freeform code/CSS/HTML generation in the live UI.

## Release R1 — Bare / living organisation foundation

Source of truth: [existing implementation plan](2026-12-03-flyd-bare-chat-first-living-organisation.md). Preserve its detailed phase gates, audit, security, test matrix, rollback and Claude handoff.

Deliver:
- Isolated, opt-in chat-first interface using existing conversation transport and native modalities.
- Canonical COS objective/run projection, truthful state and verification; no duplicate orchestration data.
- Pele-rendered stable organisation topology with meaningful live transitions, responsive layout, accessible inspector, no custom SVG engine.
- One genuine coding and creative delegation end-to-end; concurrency, crash/reconnect, unknown dispatch and rejected verification tests.
- Legacy view retained; don't make Bare default until observed reliability and user acceptance.

**Acceptance:** George can see a real delegation move through COS and a domain team to a *verified* outcome, without manually coordinating anything. A graph that animates over fake or incomplete state fails.

## Release R2 — Organisational intelligence, not an org chart

First **audit existing implementations** (COS plans, dependency acceptance, FirstMate durability, Design Mate reviews, Librarian, fleet monitoring, proactive initiative work). This is a *gap-closing and integration* release, not authorization to rebuild those systems.

Capabilities:
1. **Objective graph:** one user goal can generate multiple team workstreams, with typed dependencies, accepted deliverables, blockers and final synthesis. Show the critical path, not every subprocess.
2. **Dynamic coordination:** COS chooses the team, parallelises independent work, re-briefs failed attempts, retries safely, asks for specialist review, and synthesises outcomes. No hard-coded “coding always followed by design” choreography.
3. **Proof of progress:** show the difference between claimed progress, new evidence, reviewed output and verified outcome. Evidence can include tests, screenshots, commits, source citations and review notes, subject to access control.
4. **Adaptive recovery:** worker lost, uncertain dispatch, stale task, rejected deliverable or dependency conflict results in bounded automatic reconciliation and escalation only when policy requires it.
5. **Resource discipline:** bound parallelism, budgets, retries and context usage; optimize for outcome quality and speed, not visible agent count.
6. **Cross-domain chaining:** e.g. research → design → implementation → review → delivery, with durable provenance and a single Flyd conclusion.

**Acceptance:** an independently evaluated multi-domain task reaches a reviewed, useful result with no user task-routing; a failed/unknown attempt is recovered or reported honestly; the user is not bothered with internal decisions. Test at least one deliberately broken dependency and one restart.

## Release R3 — Adaptive intelligence surface

Build on existing `communication.ts` and semantic manifestation work. The right-hand area is a **situational viewport**, not a fixed panel that must always contain a graph.

Possible manifestations, selected by *communication intent* rather than semantic kind:
- **Organisation / handoff** — Pele graph for active collaboration and dependencies.
- **Investigation** — evidence, competing explanations, confidence and source links.
- **Decision** — bounded alternatives, trade-offs, recommended action and required authority.
- **Creation** — design variants, visual evidence, artefacts, review and iteration.
- **Trajectory** — meaningful changes over time, risks and next milestones.
- **Outcome** — verified result with the minimum useful proof.
- **Silence** — no secondary surface when it would distract.

Contract for a manifestation:
```ts
type LivingManifestation = {
  semanticId: string;                 // stable identity
  communicationGoals: string[];      // composable, validated goals
  renderer: "pele" | "evidence" | "comparison" | "artefact" | "timeline" | "none";
  bindings: string[];                // canonical authorised evidence/action IDs
  freshness: "live" | "stale" | "unknown";
  attention: "ambient" | "inspectable" | "requires_decision";
  version: number;
};
```
This is an **illustrative contract**; reconcile with existing types rather than introducing a duplicate hierarchy.

Selection should obey an attention budget:
- Default to chat alone; show secondary content only when it makes the current situation easier to understand.
- Stable view identity and focus across updates; avoid constant swapping and layout jitter.
- No model call per event; use deterministic state updates within an already chosen manifestation.
- User can inspect or dismiss without destroying the underlying work.
- “Requires decision” must be backed by actual authority and a concrete, concise choice.

**Acceptance:** the same semantic kind produces different appropriate manifestations for a causal investigation versus an options comparison; an unimportant event does not open or redraw the surface; the user can recover the evidence behind every material claim.

## Release R4 — Anticipatory Flyd / compounding organisation

Reuse existing agenda, Council, Scout, work-now, initiative and intelligence systems. Audit their current maturity first. This release joins them into a governed proactive loop, not a new unbounded background agent.

Capabilities:
1. **Persistent situational awareness:** detect changes in projects, commitments, external signals and active work using already-authorised sources.
2. **Self-directed investigation:** pursue a bounded hypothesis, gather evidence, compare with the user's current priorities and either act within existing policy or park it.
3. **Selective interruption:** distinguish important user decisions from routine operational choices. Prefer completing or quietly filing results. Never interrupt solely because work started or a model has an idea.
4. **Organisational learning:** record outcome-based performance signals (accepted/rejected work, failed assumptions, repeat corrections, time-to-verification), not ungrounded personality scores. Change future routing/briefing through reversible, auditable policy.
5. **Mentorship:** when relevant, help George see a strategic opportunity or a recurring mistake with evidence, without becoming an unsolicited coach.
6. **Long-horizon work:** durable objectives, follow-up checks, mid-flight steering and resumption after restart; explicit budgets and stop conditions.

**Acceptance:** Flyd independently identifies and validates at least one useful cross-domain opportunity, resolves its routine subdecisions, presents only the relevant conclusion, and provides an audit trail. Inject a false-positive signal and prove it does **not** create a noisy interruption or unsafe action.

## Cross-release proof programme

Measure behaviour, not screenshots:
- **Attention:** number of unnecessary user interruptions and manual routing decisions per completed objective; target direction is down, with zero protected actions taken without authority.
- **Truthfulness:** fraction of UI transitions backed by canonical event/verification receipts; target 100% for displayed claims. Track unknowns explicitly.
- **Autonomy:** share of routine operational decisions COS settles within policy, with audited exceptions. Never optimize this by silently broadening permissions.
- **Outcome quality:** independently checked acceptance, retries, verification failures, rework and user corrections.
- **Recovery:** successful restart/replay without duplicate dispatch, lost decisions or false completion.
- **Experience:** ten-second comprehension test, mobile interruption burden, keyboard/screen-reader access, visual stability, reduced-motion compliance.
- **Cost:** rendering and ordinary state updates have zero LLM calls; track additional reasoning calls separately by benefit.
- **Learning:** measurable reduction in repeat failures on held-out tasks; reversible policy changes and rollback.

For each release, run adversarial scenarios: duplicate events, stale status, concurrent work, contradictory evidence, hallucinated progress, rejected review, inaccessible evidence, auth boundary, cancelled run, mobile privacy, worker crash, network loss and long idle. Capture traces/screenshots only where they prove behaviour. Do not fabricate demos as evidence.

## Major failure modes and countermeasures

1. **Recreating the dashboard:** keep one conversation, one optional situational viewport, no management controls; delete visual elements that do not improve comprehension.
2. **Decorative intelligence:** every motion and claim must have a canonical receipt; absence of evidence yields unknown/quiet, never an invented story.
3. **Rebuilding what already works:** require a source-level inventory and gap analysis before any new orchestration, semantic, memory or proactive service.
4. **Expensive, unstable generative UI:** select from validated manifestation capabilities; use Pele and existing renderers; no generated runtime UI code and no model-driven redraws.
5. **Autonomy exceeding authority:** preserve existing tool-policy and approval gates, especially sending/publishing/deleting/spending; “quiet” never means unapproved.
6. **Unbounded background work:** explicit task budgets, rate limits, stop conditions, source provenance, and human-visible audit.
7. **Misleading learning:** reversible rules supported by observed outcomes; no self-reinforcing guesses.

## Claude / COS execution mandate

1. **Do not stop at a beautiful graph.** Complete the existing Bare R1 implementation first, following its handoff and `AGENTS.md`; then assess R2–R4 against real code before implementing anything that might already exist.
2. Make a source-backed capability matrix: shipped / partial / missing / unverified for every R2–R4 capability, with concrete file/function/test references. A plan's assertion is not implementation proof.
3. Propose the smallest integration slices that create *end-to-end user value*, not the most new services. Reuse COS/FirstMate/Design Mate/Council/Scout/communication.ts.
4. Delegate execution and independent review where supported, but preserve COS authority and existing guardrails. Do not turn Claude into a second permanent orchestration layer.
5. Maintain evidence receipts for each vertical slice: source change, canonical trace, UI capture where relevant, automated tests, manual Mac/mobile acceptance, remaining unknowns.
6. Run `npm run lint`, focused tests, `npm run build`, COS regression suites, and broader tests for cross-cutting work. Follow `AGENTS.md` after every merge/pull. Report SHA, results and installed-runtime status accurately.
7. Land completed, verified work on `main`; do not claim R2/R3/R4 complete on the basis of diagrams, fixtures, documents or untested code.

## Rollout and rollback

R1 remains opt-in; R2 is initially an internal COS capability with shadow evaluation; R3 manifestations are individually gated and fall back to chat/plain text; R4 proactive changes start as observe/recommend before any new autonomous action. Every release can be disabled independently. Existing chat, native presence and legacy view remain available until measured parity and trust are established.

## The one thing to do next

**Finish the real R1 vertical slice** (chat → COS → domain team → verified result → Pele-rendered situational view) and record an end-to-end test receipt. Then audit what already exists for R2–R4 and close the highest-impact gaps. The destination is not a more elaborate UI; it is an organisation that needs less management as its capability grows.

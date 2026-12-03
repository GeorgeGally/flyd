# Flyd Bare — chat-first living organisation

Date: 2026-12-03
Status: Revised after codebase + pstack/Pele review; superseded 2026-12-03: the chat-first screen with the live organisation is now the only conversation view, served at `/` (no opt-in route; see "The screen" in `docs/product/flyd-conversation-view.md`); later phases open
Revision: 2026-12-03 — Pele-first, reuse existing work/event spine
Decision: New isolated frontend on existing Flyd TypeScript Core, not a backend fork.

## Product decision and rationale

Flyd must feel like a living organisation rather than software George manages. The primary experience is one conversation with Flyd and a quiet, truthful graphical representation of COS, FirstMate, Design Mate, Librarian, and other working teams. George should delegate naturally, see real handoffs and outcomes, and be interrupted only for genuine decisions.

Three approaches considered:
1. Strip the current conversation view: lowest initial effort, highest risk of inherited navigation and presentation complexity.
2. **New Bare frontend using existing Core and orchestration (chosen):** clean interaction model, reversible, preserves durable team machinery.
3. Rewrite/fork Flyd: maximum freedom but duplicates months of intelligence, memory and orchestration work, with high regression risk.

Keep the current interface available as fallback. No new Rails dependency; TypeScript Core remains authoritative, Swift remains a thin native presence/OS adapter. Follow AGENTS.md and the personal-intelligence PRD. This plan is not authorization to delete or replace the existing view.

## Verified integration anchors and boundaries

Repository paths inspected while planning:
- `AGENTS.md`: TypeScript Core authority, Mac adapter roles, merge/pull verification requirements, no active Rails.
- `docs/product/flyd-conversation-view.md`: `flyd view` on loopback port 4818, hosted by Mac WKWebView; existing conversation, status and notification paths.
- `docs/product/flyd-backstage.md`: one user-facing Flyd voice; COS/team operations backstage; Design Mate and FirstMate roles.
- `cli/src/command/cos/dispatch.ts`: domain dispatch to coding/FirstMate, creative/Design Mate, knowledge/Librarian and life jobs, with request IDs and replay protection.
- `docs/plans/2026-11-23-generative-ui-intent-and-jev-audit.md`: semantic object/communication intent/manifestation planning work. Bare does not discard these capabilities.

These are integration anchors, not proof that all runtime event APIs already exist. Phase 0 must inspect live code, routes, persistence and real execution traces before choosing adapters.

## Product contract

### Default desktop
- One continuous chat, simple composer, streamed Flyd replies, voice entry using existing Mac modality, conversation continuity.
- A secondary living organisation visual: Flyd → COS → teams → active work/handoffs. It never competes with the conversation.
- Team selection reveals one compact work inspector: task, state, last meaningful event, blocker, evidence/result link. Close it to return to ambient view.
- A real result may appear inline as an artefact or open on demand; never make a dashboard the default.
- No per-team chat, manual task-routing UI, transcript firehose, KPIs, permanent approval queue, node editor or routine notification noise.

### Mobile
- Chat owns the screen. The organisation is collapsed into a compact expandable strip/sheet; it must not obstruct the composer.
- Same underlying event stream and conversation; no separate mobile state authority.

### Voice and motion
- Preserve existing voice invocation and LIVE pathways; avoid introducing another voice backend.
- Motion represents a real transition: delegation/handoff, active work, review, completion, block. Idle is still. Avoid fake percentages, constant orbiting, ornamental particles and animation on frequent keyboard actions.
- Fast easing, short transitions, reduced-motion support and accessible text equivalents.

### Trust invariant
The visualisation is a read-only projection of authoritative work, never an orchestration controller. A running process is not evidence of progress. Stale/unknown/blocked/reviewing/failed/completed must remain distinguishable. Never claim completion before COS verification and the existing completion contract.

## Proposed technical architecture

```
Bare frontend (isolated /bare route or entry)
  ├─ Existing authenticated conversation transport
  ├─ Organisation snapshot + ordered event stream
  └─ On-demand evidence/work detail
            ↓
TypeScript Core (existing intelligence, memory, policy)
            ↓
COS objectives / run lifecycle
  ├─ FirstMate coding
  ├─ Design Mate creative
  ├─ Librarian knowledge
  └─ life/background jobs
```

First inspect and reuse the existing canonical event spine, COS objective/domain-run records, conversation-view placement and fleet/status adapters. Introduce an `OrganisationProjection` only as the smallest read-only adapter over those authorities, if no existing projection already supplies the required fields. Never introduce a parallel task database or a second completion notifier.

Proposed public event envelope (adjust after Phase 0):
```ts
type OrganisationEvent = {
  eventId: string;
  sequence: number;
  timestamp: string;
  objectiveId: string;
  runId: string;
  parentRunId?: string;
  team: string;
  actorId?: string;
  kind: "delegated" | "accepted" | "started" | "progress" |
        "handoff" | "review" | "blocked" | "completed" |
        "failed" | "cancelled";
  summary: string;
  evidenceRefs?: string[];
};
```

Candidate routes **only if existing authenticated status/stream endpoints cannot be extended safely** (prefer reusing existing APIs and mobile capability enforcement):
- `GET /api/bare/snapshot`: authoritative team/work projection, watermark and state freshness.
- `GET /api/bare/events`: authenticated ordered SSE with cursor/replay/reconnect.
- `GET /api/bare/work/:id`: authorised details and evidence links.
- Messages continue through the current conversation API; do not create a second chat pipeline.

Rules: monotonic event ordering, stable identity, idempotent replay, durable recovery, snapshot+cursor handoff without event gaps, no cross-project leakage, bounded event history, backpressure and reconnection, redacted secrets and prompts, no mutation of worker state by rendering. Events should be derived from canonical transitions; only add minimal instrumentation where state is otherwise unobservable. For unknown/missing event evidence, show unknown instead of inventing activity.

## Work breakdown and gates

### Phase 0 — Ground-truth audit (estimate 1–2 engineering days)
1. Inspect current `cli/src/conversation-view`, server routes, native host, COS objective lifecycle, FirstMate transport, Design Mate and Librarian transitions.
2. Trace one real chat → COS → FirstMate → COS verification → Flyd final reply; repeat with Design Mate.
3. Record canonical IDs, persistence locations, event sources, auth, current test fixtures, deployment entrypoints and reconnect behavior.
4. Produce an integration map and explicit gap list; select the smallest event adapter design.
**Gate:** a verified end-to-end trace and precise file/function touch list. Do not start a parallel orchestration implementation.

### Phase 1 — Bare conversation (estimate 2–3 days)
1. Isolated entry/route behind opt-in feature flag; preserve legacy view and deep links.
2. Reuse existing chat transport, session history, streaming, safety/permissions and Flyd voice.
3. Minimal composer and message list, sensible errors, reload recovery, attachments only when already supported by existing transport.
4. Responsive layout and native WKWebView smoke check.
**Gate:** normal conversations and a real delegation work without any graph, with no regressions to existing view.

### Phase 2 — Trustworthy organisation projection (estimate 3–5 days)
1. Map COS objectives and domain run transitions into one stable work model; preserve parent/child and project relationships.
2. Add missing transition instrumentation at authoritative boundaries, not in UI heuristics.
3. Implement snapshot, event cursor, reconnect/replay and detail endpoints using existing authentication.
4. Reconcile restarts, replayed dispatches, missed events, out-of-order arrival, stale workers and unknown state.
5. Ensure completed means verified under existing COS/team rules, not merely a worker exit.
**Gate:** API-only tests prove correct identity, no duplicate dispatch, state accuracy and recovery.

### Phase 3 — Pele-powered living organisation (estimate 2–4 days; validate after spike)
1. **Use Pele as the default renderer.** Pin the tested npm version (pstack currently pins `pele@1.9.0`); import only the necessary diagram type where practical. Use Mermaid flowchart/agentflow only after verifying the exact syntax against the pinned release. Flyd maps canonical work data into deterministic, escaped Mermaid source; Pele owns SVG, layout, edges, sizing, zoom and theme.
2. Use `mount(container, source, { onRender, onError, ... })` and `update(source)` for meaningful structural/state changes. Test whether update redraws change node positions or interrupt interaction; do not promise animated interpolation that Pele does not document.
3. Use `--pele-*` CSS variables, scoped state classes, native Pele zoom, responsive `maxWidth`/autoDirection, and stable node identifiers. Keep an accessible text status/inspector outside the SVG. Bind selection/navigation through documented `onRender` and link handling rather than brittle SVG traversal.
4. Show a stable Flyd → COS → domain-team structure. Active runs expand only the relevant branch; group parallel workers under a team; retain distinct review/blocked/failed/stale/unknown states. No simulated agent traffic or completion.
5. Test phone-width reflow, Mac WKWebView, font loading, dark/light theme, zoom and reduced motion. Re-render only when a meaningful projected state changes, not on every token or heartbeat.
6. **No custom SVG layout engine, D3 positioning, bespoke edge router, React Flow or diagram framework** without a measured Pele failure and an explicit documented exception. If motion cannot be done cleanly, prefer restrained state transitions over a custom graphics system.
**Gate:** a real COS/FirstMate trace renders with Pele, every state is grounded, no distracting layout jumps, no security/accessibility regression, and no homegrown graph engine.

### Phase 4 — Real-work acceptance (estimate 2–3 days)
1. Run coding, design and knowledge delegations; concurrent multi-team work; interruption, approval and cancellation.
2. Force worker crash, Core restart, client reconnect, event gap, duplicate replay, rejected dispatch, stale run, verification failure and unavailable team.
3. Compare task completion and situational awareness against FirstMate as currently used.
4. Review screenshots and recordings of real flows; cut UI that does not materially improve understanding.
5. Keep legacy view available until acceptance; do not make Bare default merely because it renders.
**Gate:** real round trips, truthful status, no duplicate work, mobile usability and no excess interruption.

Estimated total: 10–17 engineering days, provisional until Phase 0 audit; estimates are not commitments.

## 2026-12-03 source re-audit and rendering decision

### Evidence examined

- Flyd `AGENTS.md`: Core is TypeScript, Swift is a thin Mac adapter, Rails retired; mobile runs a separate authenticated server with a stricter capability ceiling. COS owns domain delegation and reporting. Product guardrail: Flyd has a primary presence, not a primary interface.
- Flyd `docs/product/flyd-conversation-view.md`: existing loopback view on :4818 in WKWebView; `placement.ts` provides Needs you / Moving / Done; `jobs.ts`, `activity.ts` and fleet inputs already derive status; `command/scheduler.ts`, `runtime/delivered.ts` and related code own once-only completion. This is **documented architecture**, not yet a line-by-line runtime verification of every producer.
- Flyd `cli/src/command/cos/dispatch.ts`: coding dispatch uses FirstMate or compatibility crew; creative uses Design Mate; knowledge uses Librarian; life uses background jobs. `runRequestId()` gives stable objective-run request IDs; replay is explicit; some dispatches return `unknown`. The UI must preserve these distinctions.
- pstack `skills/statechart/SKILL.md`: statechart runs TLC over TLA+ models or Lean 4 proof extraction and emits Mermaid charts. Its purpose is **offline verification/explanation**, not a live agent event bus.
- pstack `skills/statechart/references/render.md`: explicitly uses `pele@1.9.0`, Mermaid `.mmd` to SVG, `--pele-*` theming, and larger limits for bounded static model diagrams.
- Official Pele API `https://pele.run/api`: synchronous `render`/`mount`, `mount().update()`, resize-aware layout, `onRender`, `onError`, `sanitize`, built-in zoom, diagram-type imports, responsive options, SVG and navigation links. MIT licensed. The API **does not guarantee persistent element identity or smooth animation across redraws**.

### Architecture correction: reuse before adding

The earlier Phase 2 assumed three new `/api/bare/*` endpoints and a new `OrganisationProjection`. That may duplicate existing Flyd infrastructure. First inspect `cli/src/conversation-view/server.ts`, `placement.ts`, `jobs.ts`, `activity.ts`, `cli/src/command/cos/`, domain-run storage, existing event spine and mobile server routes. Create only missing, authenticated read-only projection/stream endpoints. Reuse existing canonical IDs, privacy filters and completion semantics; do not duplicate notification or dispatch.

Do not expose desktop loopback endpoints to mobile. Reuse mobile's separate authentication and capability ceiling, or omit the organisation visual on mobile until a safe projection exists.

### Pele-specific implementation contract

```
Existing canonical COS objectives / domain runs / event spine
                  ↓
Minimal read-only view model (team, run, state, evidence)
                  ↓
Deterministic Mermaid source serializer (escaped, bounded)
                  ↓
Pele mount/update (layout + SVG + responsiveness + zoom)
                  ↓
CSS theme + accessible work inspector
```

- Start with `flowchart LR` (or a supported `agentflow` diagram only if its documented affordances demonstrably improve the result). Use stable, opaque node IDs derived from canonical identifiers, not task text.
- Generate Mermaid source **from trusted code**, never accept a model-produced diagram or arbitrary labels as executable Mermaid. Escape labels, constrain node/edge counts, disable external links and images unless explicitly needed, and sanitize SVG before insertion. Never expose internal prompts, credentials or raw task briefs in the visual.
- Keep the stable topology for idle/active teams; represent changes via classes/labels/edges only when state materially changes. Avoid redrawing for every progress log.
- Use Pele's CSS variables and class styling rather than manually drawing shapes/paths. Provide textual state equivalents and a standard DOM inspector, so accessibility does not depend on interacting with generated SVG internals.
- The only approved custom code is the **domain-to-diagram adapter**, state styling, host integration, and user-facing inspector; it is not a graphics engine.
- Test `mount().update()` for flicker, layout stability, resize and zoom retention. If redraws are visually distracting, batch/coarsen state changes and keep a stable topology. Do not implement SVG diffing or bespoke animation as an automatic response.
- Use a pinned Pele dependency and record licensing, bundle impact and any CSP/sanitizer changes. Prefer per-diagram imports; do not load all diagrams without need.

### pstack statechart as a verification tool, not runtime dependency

Build a small bounded TLA+ model for COS delegation/verification/reporting and check invariants: no completed state before verified outcome; replay does not create a second run; a blocked/unknown task is never rendered as working/completed; final reports are claimed once; failed verification cannot silently become success. Run pstack's statechart in a **scratch directory** and review its Mermaid output and counterexamples. Translate counterexamples into tests against real COS code. Do not ship TLC/Lean/pstack in the Flyd frontend.

### Updated Phase 0/1/2 execution order

0.1 Audit existing work-state/event projections and trace real chat → COS → FirstMate → COS → Flyd and creative equivalent; inventory precisely what already exists.
0.2 Make a **small Pele technical spike using a fixture derived from actual canonical records**, not fabricated demo status. Verify theme, width, update, selection, sanitizer and rendering cost.
1. Build the isolated Bare chat using existing conversation source/transport and native voice paths. Avoid rebuilding current semantic/manifestation logic.
2. Fill only proven observability gaps; choose existing stream first, extending it only when required. Treat duplicate/replayed/unknown runs as first-class.
3. Integrate Pele, then verify live flow and mobile separately.

### Concrete additional acceptance checks

| Check | Pass condition |
|---|---|
| Pele dependency | Exact pinned version, license and measured bundle impact |
| No SVG reinvention | No custom node positioning, path routing or graph layout code |
| Real input | At least one actual COS/FirstMate and Design Mate trace, stable IDs |
| Updates | Meaningful events change diagram; repeated heartbeat/token does not |
| Layout | Desktop/mobile/WKWebView resizing works without unusable jumps |
| Interaction | Inspector remains functional after repeated `update()` calls |
| Safety | Escaped labels, sanitized SVG, no arbitrary links/images, no leaked briefs |
| Reconnect | Snapshot/replay preserves truthful state and no duplicate runs |
| Accessibility | Keyboard, screen reader text, reduced motion, contrast |
| pstack | Bounded model checks key invariants; counterexamples become real tests |
| Cost | No LLM calls for Mermaid serialization, layout, styling or ordinary updates |

### Explicit non-goals and rollback

No AI-generated Mermaid at runtime, no new custom SVG library, no graph editor, no duplicate event bus, no custom animation engine, no forced replacement of the legacy view. If Pele cannot meet a hard requirement, document the reproducible failing case and test an existing alternative **before** writing any rendering infrastructure. Keep Bare opt-in until the end-to-end verification gates pass.

## Acceptance matrix

| Scenario | Evidence required |
|---|---|
| Chat → COS → FirstMate → COS → Flyd | Real request IDs, event sequence, verified result |
| Chat → COS → Design Mate | Real run, review and artefact link |
| Parallel coding/design | Correct distinct child IDs and parent objective |
| Duplicate dispatch/replay | One canonical run, no duplicate launch |
| Worker crash/stall | Failed/stale/unknown truthfully shown |
| Core restart | Persisted work recovered and reconciled |
| SSE reconnect | Cursor resume or authoritative snapshot, no missed transition |
| Review/verification failure | Not incorrectly marked complete |
| Human approval | Only actionable decision reaches conversation |
| Mobile and accessibility | Chat-first layout, keyboard/reader and reduced-motion checks |
| Privacy | Redaction and authorization tests for work detail/events |
| Legacy view | Existing chat/status/deep links still work |

## Test and release discipline

Follow `AGENTS.md`: from `cli/`, run `npm run lint`, focused Vitest suites and `npm run build`; for COS changes include `npm test -- src/command/__tests__/cos-chain.test.ts src/command/__tests__/cos-steer.test.ts src/command/__tests__/cos-end-to-end.test.ts src/command/__tests__/cos-waiting.test.ts`. Run broader affected suites/full `npm test` for cross-cutting release changes; native Swift tests when `mac-adapter/` changes. After any merge/pull, test the resulting integrated tree, and separately validate installed Core restart. Preserve dirty work. Report SHA, commands, results and unverified gaps; never claim runtime validation from documentation alone.

## Risks and mitigations

- **Incomplete observability:** highest risk. Fix authoritative transition capture first, not transcript-based guessing or simulated animation.
- **Duplicate sources of truth:** use canonical objective/run state; projection is disposable/rebuildable.
- **Leaky internal complexity:** no per-agent management surfaces; COS owns routine routing and recovery.
- **Graph becoming decorative:** insist on event-backed visual changes and text parity.
- **Breaking native voice or legacy UI:** isolate route, preserve transport and use explicit opt-in/rollback.
- **Scope creep:** no dashboard, graph editor, full transcripts or arbitrary generative layout in v1.

## Decision and immediate next action

Proceed with approach 2: a new, isolated Bare frontend over existing Flyd Core. Start by tracing one real Flyd → COS → FirstMate → COS → Flyd run and documenting the exact event and state gaps. Build the minimum trustworthy experience around that lifecycle.

**North star:** Flyd is not where George manages agents. Flyd is who he talks to while the organisation manages the work.

## Claude implementation handoff — Pele integration (2026-12-03)

**Instruction to Claude:** Implement the remaining Bare vertical slice, not merely install a dependency or produce a prototype screenshot. Follow this plan and `AGENTS.md`, preserve existing user changes, and land verified code on `main`. George specifically selected Pele to **avoid wasting engineering time/tokens reinventing SVG, graph layout, edge routing, or animation infrastructure**. Use the library's documented capabilities; do not substitute a homegrown renderer.

### Current code (already committed, not yet runtime-verified)
- `cli/src/conversation-view/bare-organisation.ts`: initial deterministic COS Objective → Mermaid projection.
- `cli/src/conversation-view/__tests__/bare-organisation.test.ts`: initial projection tests.
- These are a starting point, **not** a complete integration. Review and fix the projection as needed, including the semantics of completed-but-unverified work, paused/blocked runs, stable labels, and source-of-truth selection. Do not claim tests passed until actually executed.

### Integration steps
1. Read official Pele documentation at https://pele.run/api and https://pele.run/theming, and pstack's `skills/statechart/references/render.md` (pins `pele@1.9.0`). Confirm exact API signatures and compatibility with Flyd's browser/CSP before writing code. The illustrative usage below is **not verified as copy-paste correct**:
   ```ts
   import { mount } from "pele";
   const diagram = mount(container, mermaidSource, { /* verified supported options */ });
   diagram.update(nextMermaidSource);
   ```
2. From `cli/`, install a **pinned** compatible Pele release, updating `package.json` and lockfile together: `npm install --save-exact pele@1.9.0` (or document why a different pinned version is required). Verify licensing, browser bundling, CSP, and sanitization. No CDN dependency.
3. Inspect `cli/src/conversation-view/server.ts`, `page.ts`, `placement.ts`, `jobs.ts`, COS objective storage, existing status/events transport, and mobile authentication. Reuse existing conversation transport and canonical records. Add the minimum read-only projection endpoint/stream only if current endpoints cannot serve the panel. Do not create a second orchestration database or notification system.
4. Add an **isolated opt-in Bare view** with the existing chat/composer and a right-hand Pele diagram on desktop. On mobile, collapse the organisation behind a lightweight disclosure. Do not break the legacy view or existing native voice.
5. Feed Pele bounded, escaped Mermaid generated deterministically from actual COS objectives/domain runs. Reuse stable IDs. Update on meaningful canonical state changes; don't redraw per token/heartbeat. Show queued, active, review, needs George, blocked, failed, unknown, and verified completion accurately. Preserve privacy and the mobile capability ceiling.
6. Provide an accessible DOM-based inspector for selected work, with grounded status/evidence and no exposed internal prompts. Test diagram update/re-render, resizing, zoom, reduced motion, dark/light themes and WKWebView. **Do not build custom SVG positioning, path routing, graph physics, or D3 integration.** If Pele fails a requirement, reproduce and document the limitation first.
7. Run `npm run lint`, relevant Vitest suites, `npm run build`, and COS tests from `AGENTS.md`. Exercise a real chat → COS → FirstMate → COS → Flyd path plus Design Mate and failure/reconnect cases. After merge/pull, rerun verification on the integrated tree. Report commit SHA, test receipt, installed runtime status and any unresolved blockers.

### Completion bar
A real delegation updates the Pele-rendered organisation in the Bare interface; the user can inspect truthful work state; chat still works; no bespoke SVG engine; verified tests and rollback path. **Installing Pele alone is not completion.**

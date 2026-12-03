# Flyd Bare — chat-first living organisation

Date: 2026-12-03
Status: Approved direction; implementation not started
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

Create an `OrganisationProjection` in Core that reconciles canonical objectives, runs and domain transports. Reuse existing identifiers, persistence, authorization and event facilities wherever possible; do not create a parallel task database.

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

Candidate routes (adapt existing APIs instead of duplicating them):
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

### Phase 3 — Living organisation (estimate 2–4 days)
1. Start with SVG and lightweight components; evaluate external graphical libraries only against verified API, licensing, maintenance, bundle weight and accessibility. No dependency chosen solely for visual novelty.
2. Stable Flyd/COS/team hierarchy with actual active task connections; show parallel work without a spaghetti graph.
3. Visually differentiate idle, working, handoff, review, blocked, failed, completed and stale/unknown; provide text equivalents.
4. Tap a team/run for grounded summary, last event and evidence; no default inspector.
5. Mobile collapsed organisation, keyboard navigation and reduced-motion behavior.
**Gate:** every visible transition can be traced to an authoritative event and remains legible on phone and desktop.

### Phase 4 — Real-work acceptance (estimate 2–3 days)
1. Run coding, design and knowledge delegations; concurrent multi-team work; interruption, approval and cancellation.
2. Force worker crash, Core restart, client reconnect, event gap, duplicate replay, rejected dispatch, stale run, verification failure and unavailable team.
3. Compare task completion and situational awareness against FirstMate as currently used.
4. Review screenshots and recordings of real flows; cut UI that does not materially improve understanding.
5. Keep legacy view available until acceptance; do not make Bare default merely because it renders.
**Gate:** real round trips, truthful status, no duplicate work, mobile usability and no excess interruption.

Estimated total: 10–17 engineering days, provisional until Phase 0 audit; estimates are not commitments.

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

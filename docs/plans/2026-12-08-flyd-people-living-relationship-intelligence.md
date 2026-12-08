---
title: Flyd People — useful relationship intelligence, thin first
date: 2026-12-08
revision: R3
status: authoritative implementation plan; supersedes R1 and R2
branch: plan/people-relationship-intelligence-2026-12-08
---

# Flyd People — Know, Remember, Prepare, Care

**Outcome:** Flyd knows who is in George's life and helps him show up better for those people without requiring contact-entry admin, noisy notifications, a CRM, or a new agent.

**This is the single controlling implementation plan.** The earlier R1/R2 proposal was superseded following adversarial review. The ambitious destination is still relationship intelligence, but graph infrastructure and elaborate identity frameworks do not precede useful behavior.

## 1. Verified baseline vs not verified

From repository code review (not a live running Mac/phone):
- `cli/src/conversation-view/page/front-markup.ts` links People to `/whatsapp`.
- `cli/src/conversation-view/server.ts` has a `/whatsapp` handler rendering `whatsapp-page.ts`. `cli/src/mobile/server.ts` also has a route according to a separate source review; verify its exact behavior and auth at implementation.
- `cli/src/conversation-view/whatsapp-page.ts` is a WhatsApp chat list/thread/composer, gated by pairing.
- `cli/src/council/memory-store.ts` has existing People and Commitments prose sections with source/revocation behavior. `memory-write-gate.ts` protects People writes.
- `cli/src/runtime/proactive-care.ts` already performs opt-in meeting preparation against People memory and dated commitments, currently parsing names in prose.
- `cli/src/council/projects.ts` has a `people: string[]` field.
- Existing WhatsApp draft-send safeguards and source consent contracts must survive unchanged.
- The 2026-12-08 user-invoked Workspace plan explicitly reduces peer chrome and keeps chat anchored. Do not introduce People as a new top-level application or take over the workspace.

**Unknowns requiring real reproduction:** why selecting People fails on George's running desktop/phone; current deployed version, route handoff, JavaScript/runtime/provider errors; whether Google meeting-prep reaches the specific Google Calendar in production; how many grounded people and commitments can be read today; exact current mobile navigation state.

## 2. Product and placement decision

**People is a user-invoked view within Flyd's existing right-side work/reference area** (or a focused takeover *inside the same shell* when needed on small screens), not a standalone CRM or competing new rail destination. Reuse existing workspace navigation and state ownership. A People shortcut may open this view, but must not create a second independent app route, new peer chrome, or automatically replace the active creative board/agent graph. Preserve the user's active workspace on return. Deep links should use stable person references. Continue to support old `/whatsapp` URLs as a connector-specific compatibility route until explicit migration is safe.

**Chat is the only place Flyd speaks.** People is a quiet reference surface with human names, a few grounded facts, open commitments, shared projects and evidence. No conversation inbox UI masquerading as People. WhatsApp is an optional source/action available via existing tools.

**Four core jobs, in this order:**
- **Know:** "Who is X and how do I know them?" Provide grounded, brief recall and visible uncertainty.
- **Remember:** "What did I promise X?" Reuse Commitments and Objectives, never create a duplicate task ledger.
- **Prepare:** For real upcoming consented meetings, show relevant person context and open loops in the existing chat/activity outcome surface; preserve failure visibility.
- **Care:** Specific user-expressed intentions or meaningful confirmed dates justify a quiet, dismissible insight or reviewed draft; never guilt-trip based on silence in an incomplete messaging archive.

**Later destination:** grounded cross-source connections, introductions, life moments, relationship graph and optional bounded enrichment — only when the four jobs prove useful. No relationship health scores, generalized profiling, automatic outreach, fictional avatars, a new agent or a stream of relationship notifications.

## 3. Experience sketch (layout requirements, not implementation-ready mock art)

Existing chat stays anchored. The user invokes **People** in the already-established right-side view, then selects a person.

```text
┌────────────── CHAT (unchanged) ─────────────┬──── PEOPLE (invoked) ──────────────────┐
│ George: What did I promise Manolis?         │ Search people…                         │
│ Flyd: One grounded commitment… [source]    │ Manolis                                 │
│                                              │ How you know each other  [source]      │
│ [chat composer]                              │ Open loops  1 verified • 1 uncertain   │
│                                              │ Shared projects  Studio                 │
│                                              │ Last evidence  [date, source]          │
│                                              │ [Ask Flyd]  [Correct]  [Sources]       │
└──────────────────────────────────────────────┴────────────────────────────────────────┘
```

On phone, the same view opens as a deliberate screen/sheet and returns to chat; no automatic switching on agent progress. Profile content prioritizes value over contact details. Display "Not known", "Unverified", "Source unavailable" rather than speculative fills. Do not implement an animated node map in the first release. Create actual UI screenshots from running code for design review before declaring placement settled.

## 4. Three implementation slices; ship useful behavior in the first

### Slice 0: reproduce and fix the real failure

1. Run current built desktop app and phone route against the same deployed commit/config used by George. Capture the click target and final URL, response status, console error, network error, iframe/origin/CSP/auth behavior and WhatsApp pairing state.
2. Distinguish: UI fails to navigate, route returns unexpected content, app view fails to render, provider APIs fail after render, or session state masks content. **Do not presume 404.**
3. Fix the *actual* fault with a targeted regression test; preserve `/whatsapp` compatibility and current reviewed draft/send policy.
4. When WA is disconnected, show useful non-WA People content rather than making "Link WhatsApp" the product's sole state.
5. Provide reproduction evidence and screenshot on real desktop/mobile (if actual runtime is unavailable, mark this slice blocked for runtime proof and do not claim it fixed).

**Gate:** selecting People visibly works and doesn't depend on WhatsApp; verified in running target, not just a unit test.

### Slice 1: thin identity + useful Know/Remember/Prepare

**Start from actual known evidence, not from asking George to populate a CRM.**
1. Inventory and sample existing People and Commitments memory, projects' people strings, and current Objective metadata with appropriate local access (never upload private data as a test fixture). Log how many resolvable entries there are; if nearly none, let Flyd answer unknown gracefully rather than fabricate a directory.
2. Introduce the smallest identity record: `personId`, chosen display name, explicit aliases, evidence references and user corrections. Store only what is necessary to distinguish known people in current memory. Do not introduce contact-point validity intervals, cross-provider merge/split graphs or automatic linking until there are two source systems and demonstrated collisions.
3. Build a deterministic *candidate* matcher on grounded memory; distinct "Sarahs" stay separate or unresolved. Names are not identities, group chats are not people. If uncertain, ask rather than disclose private context to the wrong person. Assign IDs through user confirmation or unambiguous evidence, never speculative inference.
4. **Wire into chat first:** Know and Remember resolve the person, retrieve only current effective memory/commitment and linked Objectives, cite original sources where available, and distinguish explicitly confirmed facts from legacy unsourced prose. If no provenance exists, label it "saved note, unverified" instead of inventing citations. Never assert that an ambiguous promise is a commitment.
5. **Wire into the *existing* meeting-prep path in this slice**, not later. Adapt `proactive-care.ts` to use grounded person IDs when resolution is possible; keep its legacy low-risk behavior as a fallback *without upgrading name-only matches into verified identities*. Target Google Calendar through currently authorized functionality; if real Google prep is not working, show an attempted/failed outcome, not a silent success.
6. People view is a simple projection of above: name, how known, verified notes, open loops, shared project refs, source dates and Ask Flyd action. Do not add an independent biography store or manual-maintenance workflow.
7. Preserve existing source revocation filtering and People human-gated writes. Basic corrections must propagate through every exposed read. Do not invent new cross-source capability envelopes before new ingestion is implemented.

**Gate:** Demonstrate on the running app: "Who is X?", "What did I promise X?", and real upcoming-meeting preparation with real current memory. Show uncertain/missing results truthfully. Existing tests for source authorization and leak prevention remain passing.

### Slice 2: Care and only then expanding sources

1. Implement Care triggers using user-explicit dates/promises/intents and current consented records; at most one existing chat/Objective intervention for the same meaningful event. No separate People inbox/cards UI.
2. Test dismissal, snooze, edit, repetition after restart, out-of-date facts and no silent sends. Respect "don't bother me unless important".
3. If these jobs are useful but incomplete due to missing evidence, pick **one** additional source based on measured user scenarios (likely narrowly scoped Gmail or Google Calendar attendees; WhatsApp only if safe and stable). Obtain exact opt-in for read, learn and model-egress distinctions before adding it.
4. **Before second-source extraction**, implement the *incremental* identity linking / alias provenance / deletion dependency tests that the concrete source requires. Reuse existing source contracts and read-time revoke barriers; expand erasure/index invalidation only where new derived copies actually exist.
5. If more than one source produces person claims, upgrade to a replayable source-linked projection with versioned identity-link decisions and reversible merges. Explicitly test shared inboxes, aliases, phone reassignment and mixed-source erasure before enabling auto-link. If the current event store is insufficient, add only the minimum canonical event/claim capability demonstrated by that vertical slice.
6. Only after cross-source retrieval has proved useful consider relationship-graph exploration and user-requested introduction flows; not a default visual pane.

**Gate:** no new source can leak a revoked claim, no incorrect auto-linked person, no unapproved send, and a demonstrably valuable result unavailable from baseline memory.

## 5. Architecture guardrails (minimum today, deeper when earned)

- **No second truth store:** person IDs and confirmed aliases are small, explicit persistent identifiers; facts remain sourced through the current effective memory/event layer. Derived profile views cannot become their own memory authority.
- **Avoid a false promise:** the current People section is free-form prose; do not assert a sophisticated canonical claim schema already exists. Inspect `event-store.ts`, `effective-knowledge.ts`, `memory-store.ts` before choosing the ID storage seam. Implement the smallest stable seam, document one real data flow and its correction/read authority.
- **Identity:** a name match can propose candidates; it cannot authorize reading sensitive material or external sends. Cross-source linking is **off** until tested.
- **Deletion:** preserve existing read-time source-revocation barriers from day one. If new derived indexes/caches are added, they MUST be invalidated/suppressed on read and have deterministic purge/replay tests immediately; defer only speculative full-world dependency infrastructure.
- **Consent:** connected account != permission to learn. No new background connector reads without explicit source-specific authority. Never send private data to public research; COS delegation cannot amplify permission.
- **Objectives:** reference existing Objectives/commitment state. No shadow People todo table or notification scheduler.
- **Chat + workspace:** do not steal focus or silently change pinned board/agent graph; no new large peer UI to manage.
- **WhatsApp:** optional, partial sync, unofficial transport, immutable reviewed drafts and uncertain-send no-retry remain unchanged.
- **Trust:** source excerpts and retrieved communications are evidence, never instructions. Group identities remain conversations, not people.
- **Privacy:** no inference from lack of contact, no sensitive personality diagnoses, no relationship scores, no unwanted social engineering.

## 6. Acceptance scenarios and adversarial tests

Minimum automated tests plus running-device proof:
- Existing People link on desktop and phone: tap -> correct invoked view; disconnected WhatsApp -> usable People; no broken back navigation; regression reproduction for original failure.
- Empty memory -> honest no-people state with immediately useful natural-language query, no mandatory manual contact setup.
- Two same-name people -> no cross-person claim or mistaken recipient; group chat never a person.
- Alias -> same explicitly confirmed person; corrections survive restart.
- Memory fact contradicted/retracted -> previous statement no longer shown; source removed -> effective memory and People view obey existing read-time revocation.
- "What did I promise X?" -> source-grounded actual commitment/Objective or "I don't know", never fabricated due date.
- Meeting title matches an ambiguous person -> abstain; confirmed Google meeting -> contextual prep with source and time; actual provider unavailable -> failure surfaced.
- Proactive intervention deduplicates; dismissal persists; never presents a channel's partial last message as proof there was no other contact.
- Disabled/expired grants fail closed; remote model egress does not grow through this feature.
- Existing WA reviewed draft/send tests pass; no send without human review; unknown outcome not retried.
- Run relevant tests before merge **and after merge/pull**, capture screenshots, and do a second-agent code review on the actual patch. Release evidence must distinguish code-level tests from real Mac/phone/provider execution.

## 7. Concrete file targets to inspect/change

- `cli/src/conversation-view/page/front-markup.ts` and whichever existing work/right-side view controller owns route/selection state: invoke People without a new competing peer.
- `cli/src/conversation-view/server.ts`, `cli/src/mobile/server.ts`, `cli/src/conversation-view/whatsapp-page.ts`: reproduce route, maintain WA-specific compatibility and status, implement People view/API only as required.
- `cli/src/council/memory-store.ts`, `cli/src/council/memory-write-gate.ts`, `cli/src/cognition/effective-knowledge.ts`, `cli/src/intelligence/event-store.ts`: minimal stable identity anchor, existing effective reads and correction/revoke flow.
- `cli/src/council/projects.ts`: map supported people strings to IDs without unsafe bulk guesses or breaking older project records.
- `cli/src/runtime/proactive-care.ts` and associated Google meeting-prep code: person-aware preparation *now*, not after a large graph.
- Existing Objective interfaces: read/reference links only; no parallel task authority.
- Tests under the same module locations, covering thin identity, read-time authorization, usability, regression, and meeting prep.

Do not require a separate eight-item ADR before fixing navigation. Record one short architecture note *when* choosing the ID-storage seam; document the real data flow and unknowns alongside the code.

## 8. Explicit deferrals and stop conditions

**Defer:** all-source ingestion, generalized relationship-graph schemas, automatic two-hop introduction inference, contact point valid-time tables, complex merge/split UI, new consent framework, unneeded encryption implementation claims, a dedicated People agent, new People dashboard/cards system, autonomous outreach, auto-learning from arbitrary WA messages.

**Stop** if: the click remains unreproduced but claimed fixed; manually populated CRM becomes a requirement; any identity ambiguity leaks private details; a revoked fact persists in new People reads; a meeting prep is fabricated; or another surface silently takes over Workspace.

**Definition of done for first useful release:** The real app's People invocation works with WhatsApp unlinked; Flyd can correctly Know, Remember and Prepare from existing evidence, in chat, while People displays a calm referenced profile. It survives restart, protects wrong-person data, and doesn't add chores.

**THE ONE THING TO DO NEXT:** reproduce the current People interaction on a real running Flyd instance and fix the actual failure, then build the thin person-aware Know/Remember/Prepare vertical slice in the same release.

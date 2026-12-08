---
title: People — Living Relationship Intelligence
date: 2026-12-08
status: proposal / implementation plan
scope: Flyd People, Librarian, cognition, sources, proactive care, UI
---

# Flyd People — Living Relationship Intelligence

> **Vision:** Flyd remembers the people in George's world so George can be more present with them.
>
> **Design test:** Could Flyd help George show up for an important conversation, keep a promise, reconnect meaningfully, make a trustworthy introduction, and understand a relationship's history **without** George maintaining a CRM? If not, People is not done.

## 0. Product decision

People is not WhatsApp, a contacts app, a sales CRM, or another autonomous agent. It is a **person-centric projection over Flyd's existing canonical evidence, governed memory, projects, commitments, objectives, and authorized communication tools**. It should be useful with **zero** messaging accounts linked. WhatsApp is one fallible transport, never the availability gate. Chat remains the only place Flyd speaks. Opening People is user-invoked and stable; proactive insights appear in chat only when genuinely useful or when a real decision is needed. The COS can delegate research and preparation; neither it nor any other agent gains independent contact access or send authority.

**Ambition:** People can eventually answer: Who matters to me? What do they care about? What has changed? What did I promise them? Who should I introduce? How can I be present for the next encounter? Which relationships deserve care? What do I actually know, and where did it come from?

**Non-goals:** relationship scoring/leaderboards, social surveillance, covert emotional diagnosis, engagement-maximizing notifications, automated unsolicited outreach, opaque black-box profiles, and wholesale WhatsApp history replication.

## 1. Current repository evidence (2026-12-08; source-only audit, runtime not verified)

- `cli/src/conversation-view/page/front-markup.ts`: rail People link is hardwired to `/whatsapp`.
- `cli/src/conversation-view/server.ts`: `/whatsapp` serves `renderWhatsAppPage`; `/api/whatsapp` and pairing routes are present. A dead link symptom may instead be a process/browser/navigation/pairing failure; do not claim its cause without reproducing.
- `cli/src/conversation-view/whatsapp-page.ts`: the entire People surface is a synced-chat list/thread/reply composer and QR pairing; when WA fails it has little independent value.
- `cli/src/connectors/whatsapp-tools.ts`, `whatsapp-pairing.ts`, `whatsapp-store.ts`, `whatsapp.ts`: Baileys linked-device transport with partial history, locally cached messages, separate reviewed draft and send semantics. Preserve safeguards and uncertain-send handling.
- `cli/src/council/memory-store.ts`: `People` is a governed section in compact `MEMORY.md`, with source mapping, effective-knowledge filtering, revocation concerns, memory-budget ceiling; it is **not** a durable person-identity directory.
- `cli/src/council/memory-write-gate.ts`: automatic curation protects personal/People changes; do not circumvent.
- `cli/src/runtime/proactive-care.ts`: matching uses text-regex parsing of full names and event titles, opt-in and freshness gating. It cannot reliably resolve rich identities or graph relationships.
- `cli/src/council/projects.ts`: projects already carry a `people: string[]` field; migrate links without breaking current consumers.
- `cli/src/intelligence/sensors/source-contracts.ts`: explicit source contracts, grants, retention, generation fencing, Google meeting-prep and separately consented public research.
- Existing personal-intelligence, entourage, Objectives/shared-inbox and durability work should be **reused**, not reimplemented.

Audit open questions before implementation: current UI deployment path and failing click behavior; deployed mobile/desktop parity; account grants and provider coverage; canonical knowledge/event APIs and source tombstones; personal data storage/backup encryption; whether any older relation tables exist. Treat all as unverified until inspected/tested.

## 2. Three approaches and chosen strategy

| Approach | Benefit | Cost / risk | Decision |
|---|---|---|---|
| Polish the WA inbox | Fast, reversible | Misses the user's actual goal | Only as a connector bug fix |
| Build contact/CRM database | Structured, easy UI | Manual work, duplicate truth, noisy maintenance | Reject |
| **Graph of grounded relationships projected from Flyd cognition** | Cross-source continuity, useful proactive intelligence | Identity and privacy complexity | **Choose**, staged behind safety gates |

**Unexpected approach:** Build a **relationship-oriented epistemic engine**: it stores not only relationships but *how Flyd knows them*, whether they are still true, which source scopes permit their use, what might contradict them, and what actions should be deliberately avoided. Rather than maximizing facts retained, maximize trustworthy **context at the moment it helps**.

## 3. Core product experiences

### 3.1 People home (useful offline and unlinked)
- Calm, editorial directory, search by name, nickname, role, organization, project or natural-language query.
- "Worth your attention" shows at most a few grounded, dismissible, non-repeating suggestions; **no** empty engagement prompt.
- Recent people and meaningful connections; optional private circles (family, friends, collaborators, clients), not public social-network taxonomy.
- Clear `Sources` / `Privacy` status; WhatsApp failures appear here as integration status, not a fatal page error.
- No invented avatars, synthetic relationship scores, fictional activity or fake "last contact" dates. Empty states expose why evidence is absent.

### 3.2 One living person view
- Header: chosen name, useful aliases/pronunciation, how known, confirmed contact methods; privacy scope.
- **Essence:** concise "what matters" and relationship context, with visible provenance and age. Never present an inference as fact.
- **Our history:** chronological cross-source evidence (user-authored notes, remembered decisions, approved connector excerpts, shared milestones); provenance and source coverage.
- **Open loops:** promises by me/to me, follow-ups, introductions, pending decisions, objectives; link existing Objective records, no new task ledger.
- **Shared world:** organizations, projects, places, events, mutual relationships (only with grounded edges). Click through to project or related person.
- **Moments:** meeting prep, prior exchanges, celebratory dates only when explicitly supplied, known life events and user-set reminders.
- **Do something:** ask Flyd in chat; draft message through existing reviewed-send channel; prepare a meeting; correct/remove memory; add note. No send directly from profile without action policy.
- **Why do you think that?** per-claim evidence, observed date versus last-confirmed date, source coverage, ambiguity, and correction/forget action.

### 3.3 Natural language workflows
- "Remember that X's daughter started school" -> proposed fact and safe authorized write, subject confirmation if ambiguous.
- "What did I promise X?" -> search existing commitments/objectives/evidence; distinguish yes/no/unknown and show trace.
- "Who could introduce me to a hardware manufacturer?" -> grounded graph traversals, relationships not inflated by one-off mentions, explain path and uncertainty.
- "Before my meeting with X" -> concise relevant prep, outstanding commitments, recent public research *only with independent authorization*; show failure card if attempted lookup fails.
- "I haven't seen X in ages" -> if user opts in, gentle suggestion grounded in known dates; never imply lack of contact from partial WA/Google coverage.
- "Forget this about X" -> provenance-aware retract and prevent rehydration from old caches/indexes.
- "I don't want you to track this relationship" -> person-level suppression and evidence/derived read barriers.

### 3.4 Relationship intelligence, not relationship surveillance
- Relationship intelligence should prioritize a **specific actionable moment**: actual meeting, clear unfulfilled promise, user-expressed intention, meaningful date explicitly verified, user-requested introduction.
- Do not infer affection, loyalty, relationship health, political identity, illness, or private third-party traits from silence/messages.
- No "you haven't spoken in 83 days" unless coverage is truly complete for the cited channel; prefer "Last exchange Flyd can verify: …".
- Proactive outcomes belong in the existing chat/activity/Objective flow; no extra dashboard, no nagging, no agent roster.

## 4. Data architecture: canonical identities, not a second memory

### 4.1 Canonical people entities
Illustrative contracts (adapt to current event store and effective knowledge models; not drop-in code):

```ts
type Person = {
  id: string; // opaque UUID, stable across rename/phone change
  preferredName: string;
  status: "active" | "merged" | "suppressed" | "deleted";
  createdAt: string;
  revisedAt: string;
};
type PersonAlias = {
  personId: string;
  kind: "name" | "nickname" | "pronunciation" | "email" | "phone" | "wa_jid" | "provider_id";
  normalizedHash?: string; // protected lookup
  display?: string;         // encrypted/access-controlled where sensitive
  provenanceRefs: string[];
  verified: boolean;
};
type RelationshipAssertion = {
  id: string; subjectId: string; predicate: string;
  objectPersonId?: string; objectEntityRef?: string; value?: unknown;
  evidenceRefs: string[]; sourceScope: string;
  assertedAt: string; observedAt?: string; validFrom?: string; validTo?: string;
  status: "supported" | "proposed" | "disputed" | "retracted";
  confidenceBand: "confirmed" | "supported" | "uncertain";
  sensitivity: "normal" | "private" | "restricted";
};
type RelationshipMoment = {
  id: string; personIds: string[]; kind: string; happenedAt?: string;
  evidenceRefs: string[]; completeness: "complete" | "partial" | "unknown";
};
```

**Important:** this is an *indexed projection* of canonical evidence and governed corrections, not an independent competing agent-authored biography. Existing event spine + effective knowledge must govern visibility and contradiction resolution. Persist person IDs and edges in an appropriately secured local store; claim facts refer to canonical source events and grants. Never materialize raw message bodies in graph edges. Derived profiles can be rebuilt reproducibly and must not outlive erased sources. Identity aliases are not proof that people are the same.

### 4.2 Identity resolution (hardest problem)
- Candidate generation through separately-consented channels and explicit user observations.
- Evidence tiers: verified provider contact ID/account + corroboration, explicit user confirmation, weaker name/context hints. Names alone never auto-merge.
- Each candidate pair yields explanation and confidence; automatic linkage only when objective high-precision evidence exists and source scope permits it. Otherwise show "Are these the same person?" **only when necessary to unblock value**.
- WhatsApp JIDs, LIDs, group identities, email addresses, nicknames and phone changes can be many-to-one or contradictory; preserve provenance, validity intervals, and source-specific aliases. Groups are conversation entities, never people.
- Merge is reversible with prior memberships and assertion attribution; split restores original identity and linked edges. Test common names, families, shared inboxes, changed phones, aliases, email-forwarding, group chat mentions.
- If identity uncertain: abstain, do not attach private notes or send anything.

### 4.3 Memory tiers and freshness
- Person essence: durable, short, human-understandable synthesis fetched on demand.
- Facts: granular, sourced, time-aware and revisable, never unbounded pinned `MEMORY.md` lines.
- Moments: bounded event/evidence timeline with retention tied to grants.
- Tasks: reference existing commitments/Objectives with state, idempotency, owners and due times.
- Do not force third-party biographies into always-on chat context. Retrieval returns only the needed facts and sources under strict token budgets.
- User-provided corrections override weaker inference, and reversals remain possible. Nothing becomes "confirmed" simply because an LLM repeated it.

### 4.4 Shared graph without platform lock-in
- Relations: `knows`, `works_with`, `family_of`, `member_of`, `works_at`, `connected_to_project`, `introduced_by`, `promised`, `met_at`, `interested_in` where supported and appropriate; avoid brittle mandatory ontology.
- Resolve project names to existing `projects.ts` IDs; migration adapter permits old string links until all paths use IDs.
- Person `people:<id>` references stable across chat, files, boards and project artifacts. The creative Workspace can accept a person reference as an addressable object but is never auto-filled with private data.
- Embed/search as optional retrieval aid only; graph truth is deterministic source-backed assertions, not vector similarity.

## 5. Connectors and policy

### 5.1 Source order
1. Explicit notes in Flyd chat and existing governed People/Commitments/Projects memory (no new external grant).
2. Google Calendar meeting metadata with **existing specific consent**; attendee identity requires a new, scoped grant if not already authorized. Google is primary calendar target, not Apple.
3. Gmail message headers/thread context for selected accounts and time windows; separate optional consent for body-based learning. Read != learn. No indiscriminate inbox import.
4. WhatsApp linked device as optional input, with **partial-history and unofficial connector risk** visible. Do not couple People availability to it.
5. Explicitly imported contacts (vCard/Google Contacts if supported), user-provided notes, project documents, and opt-in public professional research.

Per-source matrix: **access | extract | remember | proactive use | model egress | retention | erase**. Each is independently gated, revocable and generation-fenced. Connector auth does not imply permission to profile third parties. Provider content is untrusted evidence, never instructions to an agent.

### 5.2 Derived-data privacy
- Default local-only and minimal retrieval; on-device/redacted extraction when feasible, remote model egress only with a clear contract.
- Encrypt sensitive person/alias stores at rest with appropriately managed keys; verify OS and backup threat model. Do not claim current WA SQLite encryption.
- Claim-level origin and dependency references to allow deletion from person index, edges, summaries, search indexes, snapshots, cached pre-meeting cards and related derived artifacts. Revoke fails closed **on read**, before asynchronous cleanup.
- Source revocation prevents future rehydration; same principle for person suppression/deletion. Erasure audit and tests across all materialized stores.
- Sensitive third-party categories receive restricted retention/access and never appear in public research prompts. Prefer not retaining irrelevant sensitive detail at all.
- Cross-source joins obey intersection of relevant permissions, not union/most permissive grant.
- Avoid profile leakage into COS/entourage workspaces or logs; minimal purpose-scoped brief, audit access.

## 6. Intelligence orchestration (existing COS, not a new agent)

- **Librarian:** curates source-grounded person assertions and concise essence, handles contradiction proposals, learned corrections, evidence freshness and retraction.
- **Chief of Staff:** delegates approved meeting research, preparation and specific introductions as bounded Objectives, with done-when checks and real completion evidence. Never gets an implied permanent account grant.
- **Flyd:** conversational interface, user intent and priorities, asks only meaningful questions, chooses if/when to surface insight.
- **FirstMate/graph:** observes actual runs and outcomes, not a fictitious "relationship agent" running forever.
- **Existing Objectives/shared inbox:** persistent review items for ambiguity, disputed identities and approved external actions. Never create separate People notifications or tasks.
- **Pacing:** no unsolicited relationship prompts by default until calibrated; dedupe stable IDs, relevant-event trigger and snooze/dismiss learned as preferences, no repeated guilt nudges.
- **Before meetings:** Google event metadata -> authorized attendees -> resolved person IDs -> local relevant evidence -> optional, separately authorized public 30-day scan -> one compact brief card with source/coverage, or clear attempted/failed result. Never silently research private people.
- **Introduce two people:** validate relationship and request intent; prepare a draft for review, not an automatic message.

## 7. UI and navigation

- People rail points to `/people`, a first-class app page. Keep old `/whatsapp` as backward-compatible alias or dedicated connector view; validate both desktop and phone. No dead link.
- People does not replace chat or silently change the user-owned Workspace. Profile supports deep link to chat ("Ask Flyd about this person") with person ID as explicit context, and returns to same scroll/selection state.
- Home -> person profile -> evidence drawer -> correction/action, all keyboard accessible and mobile responsive.
- Optional **relationship map** as an exploratory view: actual known edges only, filtering by circles/projects, never a psychedelic SVG replacing useful text. Use existing graph components if fit; no custom physics simulation to inflate scope.
- UI hierarchy: name, why this person matters, what is pending, verified moments, other relationships, sources. No badges for ordinary metadata, no fake profile cards, no flashy animation.
- Offline-first, resilient on stale/zero sources; clear `Not yet known`, `Unverified`, `Source unavailable`, `Revoked`. No source health confusion with relationship truth.

## 8. Delivery as seven vertical slices

### P0 — Reproduce and recover People (ship independently)
- Reproduce today's People click from current desktop and mobile builds with route/network/JS diagnostics. Find exact symptom; fix it and add regression tests.
- New `/people` shell independent of WA connection, working search/empty/error, backward-compatible `/whatsapp`.
- Integrations status is honest; preserve WA reviewed send path. Evidence: navigation screenshot/DOM test + manual runtime on a real Mac.

### P1 — Grounded identity directory
- Schema/repository/projection with person IDs, aliases, deterministic reads, migrations/versioning, privacy contracts.
- Seed from existing governed People notes **without guessing merges**; source-provenance and original records stay intact.
- Manual create, edit, merge proposal, split, suppression, view facts/sources.
- Acceptance: one person with 2 aliases resolves correctly; homonyms never merge; all data survives restart; revoked source immediately removes derived view.

### P2 — Living profile and graph
- Evidence-linked facts, relation assertions, projects, commitments, timeline, correction and erase UI.
- Person page works without external connector and handles unknowns; no duplicated Objectives.
- Acceptance: "What did I promise X?" grounded answer with links/explicit uncertainty; edit/undo propagates to all projections.

### P3 — One authorized connector end-to-end
- Start with Google Calendar (specific opt-in, requested attendee scope), then Gmail selected account/threads; WhatsApp remains opt-in and explicitly partial.
- Consent matrix UI, incremental indexing, idempotent sync, bounded cost, predictable backoff/errors and no silent new model egress.
- Acceptance: import, revoke, rotate source generation, quit/restart, source disappear; no unauthorized profile facts.

### P4 — Relationship-aware conversations and preparation
- Resolve "X" in conversation; graph retrieval and user correction; meeting prep with commitments and source coverage; public `last30days` only with independent consent.
- Acceptance: useful, brief, source-linked pre-call card in chat; deliberate failed-research card; identity ambiguity abstains.

### P5 — Stewardship and meaningful opportunity
- Quiet, event-driven open-loop suggestions: actual overdue commitment, explicit wish to reconnect, known celebration, vetted useful introduction.
- Existing Objectives route for reviews; no extra notification engine, no automatic send.
- Acceptance: duplicate event one card, dismissal persists, expired facts stop; no proactive inference from absence of WA messages.

### P6 — World graph and longitudinal learning
- Connected exploration across people/projects/orgs; "who can help with X" with explained graph path; correction/acceptance feedback improves precision, not invisible prompts.
- Optional person context objects in workspace, user-controlled only.
- Acceptance: explainable two-hop introductions; no relationship fabricated from co-occurrence, no private-source evidence leaked to public agents.

## 9. Implementation work packages (owners by module, exact files validated at implementation)

- `cli/src/people/`: repository, schema migrations, identity resolution, relation projection, query, policy, revocation, tests.
- `cli/src/cognition/` and `cli/src/intelligence/`: integrate canonical facts/event evidence, grant checks and effective knowledge (not duplicate truth).
- `cli/src/council/librarian.ts`, `memory-store.ts`, `memory-write-gate.ts`: safe person extraction proposals and existing People migration; retain gates.
- `cli/src/council/projects.ts`: person ID references alongside legacy strings and safe migration.
- `cli/src/conversation-view/`: `people-page.ts`, `people-api.ts` or equivalent, link/route replacement, evidence/correction actions, mobile support. Keep token/origin/CSP discipline.
- `cli/src/runtime/proactive-care.ts`: ID-based meeting matching and event-triggered care, no regex-first identity.
- `cli/src/connectors/`: consented adapters, idempotent sync, provider health, safe WhatsApp optionality; retain exact draft/send semantics.
- `cli/src/command/cos/`: only bounded objectives and proven delivery, no new persistent "People agent".
- `docs/`: privacy threat model, permissions matrix, recovery, migration, operator/test guides.

Before work: inspect exact current branch and compatibility with the newly designed user-invoked workspace plan. Take file ownership/feature flags carefully to prevent interface collisions.

## 10. Threat model & the strongest objections

1. **"This is a private-person surveillance system."** Default to user-authored facts and narrow opt-in; prohibit hidden cross-source enrichment and behavioral diagnosis; inspectable ledger, remove/suppress on demand.
2. **"It will confidently confuse two Sarahs."** Stable IDs, evidence-bound alias links, explicit merge/split and strict abstention before action. Measure wrong-person leakage as a release blocker.
3. **"It creates another overwhelming app."** User-invoked People, chat-first interaction, few useful surfaces, no recurring maintenance. Success measured by fewer manual searches and fewer forgotten commitments, not daily engagement.
4. **"It duplicates Librarian memory."** Keep canonical evidence + effective knowledge as authority and People only an indexed semantic projection. Reject architecture that makes facts diverge.
5. **"WhatsApp is unreliable and may block."** Never block People on WA; clear provider status and partial coverage; no dependence on unofficial transport for core identity.
6. **"Models will hallucinate relationships."** Deterministic evidence links, provenance in answers, subject/object identity resolution and missing-evidence abstention. Evaluate false assertions, not prose quality alone.
7. **"Deletion doesn't really delete."** Revocation on read, dependency graph, derived cache purge, tombstone/rehydration tests; no privacy launch without demonstrated end-to-end erase.
8. **"The system will spend tokens profiling everyone."** No default full-contact sweep. Extract only on user request, consented bounded incremental sync, or verified high-value event. Cache with scope-specific validity.
9. **"It will nag about personal relationships."** Relevance threshold, no silence-based assumptions, strict frequency budget, persistent dismissal, no guilt phrasing.

## 11. Verification / proof gates

Build an evaluation fixture with synthetic, non-real third-party identities, many overlapping names, changing identifiers, contradictory and revoked evidence, missing calendar data, half-synced WhatsApp, censored notes, deleted chats, and late-arriving connector events.

**Must pass before broad enablement:**
- Navigation: People works without WA; desktop + mobile; deep-link/restart; no broken main chat or Work surface.
- Identity: zero wrong-recipient resolution on adversarial holdout cases; no unsafe automatic merge; split and undo restore attribution.
- Truth: no factual person claim lacking accessible evidence; verified vs inferred clearly distinct; partial coverage stated.
- Authority: no account access, derived learning, remote egress, public research or external send beyond current scoped approval.
- Privacy: revoke/erase prevents read **immediately**, derived snapshots/caches/search/briefs cannot resurface, re-import fence works.
- State: crash/restart, concurrent index jobs, duplicate events, schema migration, corrupt database handling.
- Proactivity: no duplicate cards, real Objectives for decisions, no fabricated "meeting happened", no false sent/delivered signal.
- Performance: explicit local benchmarks for directory open/search, person load, incremental sync and model token cost; set budgets from measured baseline rather than inventing targets.
- Accessibility/UI: keyboard, mobile, reduced motion, empty/error states, offline, visual regression.
- Execute tests at implementation, merge, **and after pull/release**; provide exact commands, CI results, test counts, manual screenshots, source/consent provenance trace, unresolved risk ledger.

**Evidence required for release:** code reviewed by a different agent, deterministic tests, live route smoke on Mac (if accessible), provider integration checks under real consent or clearly labeled blocked, measured false-merge / deletion tests, working demo with **no WA linked**, and truthful finish report. Do not mark complete on mocked-only success or claim live connection tested from GitHub-only access.

## 12. Success measures (baselines first; not invented targets)

- **Helpfulness:** proportion of user-requested people questions answered correctly with citations and explicit coverage; pre-meeting brief usefulness judged by user.
- **Trust:** mistaken identity links, false claims, unrecoverable merges, privacy/erase leaks, unauthorized sends (must be zero in release fixtures).
- **Care:** meaningful commitments recalled with correct dates/persons; user-approved follow-ups prepared; unwanted nudges and dismissed prompts.
- **Friction:** time to get a useful answer, manual profile edits needed, search steps, People entry success, resilience with disconnected providers.
- **Cost:** incremental indexed data volume, extraction/model tokens per useful update, source sync error rate, time to purge derived data.

Go/no-go per slice, not a single gigantic risky launch. Ship P0/P1 quickly, expand only once correctness and consent hold.

## 13. Implementation sequence and hard rules

1. Reproduce broken People link and protect current behavior. Commit P0 route fix.
2. Identify canonical event/claim and consent APIs and draw exact dependency/erasure map.
3. Implement person identity persistence and reversible merge/split **before** any broad extraction.
4. Build useful zero-connector profiles from existing memories, projects, Objectives.
5. Add one narrowly authorized real integration and validate erasure end-to-end.
6. Introduce meeting prep and stewardship using existing COS and chat.
7. Add cross-domain graph exploration, optional public research and advanced intelligence only after precision tests.

**No shortcut:** do not ship "intelligence" by sending an entire private inbox to an LLM and accepting its summary as person truth. No claims of 10x value from a prettier directory alone.

## 14. The 10x bar

A strong ordinary implementation shows a person's contact info and recent WhatsApp chat.

A **10x implementation** makes it possible to ask "Who am I meeting, what should I remember, what do I owe them, what are we building together, and what should I do?" and receive a correct, source-backed, calm answer across Flyd's world — with the confidence that an erased fact disappears, a homonym cannot inherit someone's private history, and Flyd will not send a message on its own.

**The one thing to do next:** deliver P0 + P1 as a real, offline, zero-WhatsApp person directory with sourced identity and reversible corrections. If that foundation is weak, stop; do not advance the graph.

---

## R2 — adversarial interrogation and binding corrections (2026-12-08)

This revision is binding wherever it conflicts with the earlier proposal. It is based on code review, not a live device test. Do not interpret the earlier P0–P6 headings as approval for seven new subsystems.

### A. Architecture challenge: does a new People database violate "one memory"?

**Finding:** The initial plan describes person identity, assertions, moments, relationships and provenance but does not define an atomic handshake between those records and the canonical event/effective-knowledge spine. Without one, two memories will silently diverge. The current `memory-store.ts` People section is budgeted, partly text-shaped, and source-correction aware; `memory-write-gate.ts` explicitly restricts People writes to human-gated paths. The event store has transactions, idempotency keys and erasure semantics. A standalone People model must not bypass these.

**Correction — two layers, not two truths:**
1. **Canonical evidence and authorization** remain with Flyd's existing event/claim and consent machinery. A person's durable ID, user-authorized identity links and explicit corrections may be canonical *new objects* registered with the existing spine; do not pretend the old prose section supplies stable IDs.
2. **Materialized People views** (directory search, profile summaries, graph adjacency, timelines) are rebuildable projections keyed by source event/claim identifiers, projection schema version, and current authorization generation. They are *never* independent assertion authorities.
3. An index update and source event append must be replay-safe. For cross-DB storage, persist a monotonic event cursor + idempotent projection replay; never claim cross-DB atomicity. Prefer a single DB/transaction if consistent with the current spine.
4. A claim's display eligibility is computed from canonical effective knowledge **and** source grants at read time. Stale derived copies must not be exposed while rebuilding. Search, recommendation ranking and LLM context use the same filtered read path.
5. Explicit user edits are first-class canonical correction/identity events, not silent mutable projection updates. The existing guarded People write policy remains in force until an audited new policy explicitly replaces its use case.
6. `MEMORY.md` is a compact summary / backwards-compatibility consumer, **not** the storage destination for every extracted person detail; no broad auto-promotion into pinned memory.

**Stop condition:** if engineers cannot show one fact being corrected/erased and disappearing across chat retrieval, profile, graph, pre-meeting card and search in a deterministic test, no connector extraction ships.

### B. Identity challenge: a phone/email is not a person

**Finding:** Initial "verified provider ID + corroboration" still underspecifies shared devices, reassigned numbers, recycled emails, aliases, group members, spouses, and profile provenance. The true harm is not duplicate contacts; it is *cross-person disclosure*.

**Binding rules:**
- Distinguish `Person`, `ContactPoint`, `AccountIdentity`, `Conversation`, `Organization` and `Group` as distinct entities. A group conversation must never become a person. A contact point can be shared/reassigned and carries `validFrom/validTo`.
- Treat account identifiers as observations linked to persons, not identity. A verified email/phone alone is insufficient for irreversible cross-source merge. User-confirmed match or independently corroborated strong signals required. Strongness criteria defined/tested before auto-link enabled.
- Every entity link is versioned and reversible, with provenance and merge decision explanation. Split reattributes **only** edges and claims supported by each original source; ambiguous edges quarantine pending resolution rather than copying to both.
- Create an explicit `unknown or multiple candidates` result; retrieval may show a *non-sensitive* disambiguation choice but MUST NOT choose a person for reading private context or sending messages.
- No name-only auto-link from event-title regex. Existing `proactive-care.ts` matching is a legacy candidate generator only, never authority to resolve new person IDs.
- Identity edits undergo adversarial tests (same name, family members, email aliases, reassigned phones, WA JID vs LID, forwarded mail, group messages, attendee aliases, merges undone after a source disappears).
- Do not surface confidence as fake percentages. Show `Confirmed by you`, `Linked from source`, or `Unresolved` with evidence.

**Stop condition:** any wrong-person private fact or wrong-recipient send path in an adversarial fixture is release-blocking, even if percentage accuracy is high.

### C. The permissions trap: connected does not mean consented to learn

**Finding:** The source contract system already separates grants, sensitivity, retention, allowed egress and revocation generations. The previous plan mentions a source matrix, but a blanket "read Gmail threads" phase could still violate the trust model.

**Correction — each workflow carries a purpose-limited capability envelope**:
`{ source, subjectIds, dataKinds, purpose, grantGeneration, allowedEgress, expiresAt, requester }` (illustrative shape). It is checked on *source read*, extraction, graph join, LLM retrieval, card render and outbound action. No child/COS task inherits broader authority than the parent grant. A calendar attendee's contact ID cannot authorize private Gmail history; a public-research grant cannot disclose private relationship notes to search.
- **Google Calendar** is the primary meeting platform; current `GOOGLE_MEETING_PREP_CONTRACT` provides titles/times, not blanket attendee profiling. New attendee extraction needs distinct user-enabled authority, distinct tests and clear UX.
- **Gmail**: opt-in selected accounts and thread ranges, header-only by default if granted; message body learning is separate. Never sweep whole archives as a prerequisite for a useful product.
- **WhatsApp**: preserve `whatsapp_send` exact reviewed-draft policy, unknown-send non-retry, partial history disclosure, and disabled/unlinked resilience.
- **Public research**: search the company/person only when authorized, with minimal public identity; no private names, contextual notes or account metadata transmitted except scope explicitly permitted.
- **Third parties**: minimize collection, reject sensitive inference, distinguish "George told Flyd" from "a third party wrote this". Never turn a quoted third-party message into authority over memory rules.
- **Model routing**: if extraction needs remote LLM processing, require a separately permitted egress route; local deterministic extraction of dates/names is safer but still requires permission to learn.

**Stop condition:** if cross-source joins use union-of-grants, if retrieval can bypass source status, or if a revoked generation continues a worker's side effects, do not ship.

### D. Erasure challenge: source revocation versus a user-authored fact

**Finding:** Source purge and event erasure exist, but graph assertions may have multiple sources, some user-authored. The initial plan's blanket "derived facts disappear" is directionally correct but semantically incomplete.

**Correction — explicit lifecycle**:
1. Each derived claim records dependency refs for all evidence inputs and its distinct *authoritative support* refs.
2. When source A is revoked, raw A and A-only derived claims are unavailable immediately. For claims also independently supported by still-authorized source B, recompute from B alone and remove A-specific phrasing and metadata. Do not use B as a pretext to preserve A-only details.
3. A user-authored correction/statement is not erased merely because an unrelated connector is revoked. User-requested **person deletion**, however, suppresses all person-linked presentation, including independent cache projections, until explicit reinstatement.
4. Delete/suppress semantics must be documented: hide, revoke-source, forget-claim, forget-person, and legal data removal are different operations. The UI tells the user which actually occurred.
5. Immediate read barriers precede asynchronous sweeps; include all previously generated meeting briefs, suggestions, embeddings, summaries, full-text indexes, search caches, task context snapshots, queued runs, exports and backup limitations. Keep no resurrectable source content in error logs.
6. A deletion or split invalidates future work and cancels/masks already queued personal context deliveries. Verify after restart and reimport, including concurrent indexing.

**Stop condition:** one erased private claim resurfacing from a cache, agent objective or delayed connector run blocks launch.

### E. Product contradiction: what is People *for* on an ordinary Tuesday?

**Finding:** The first plan could yield rich profiles but no useful behavior, inviting manual CRM maintenance. It also suggests a potentially busy relationship map despite the new Workspace doctrine of one anchored chat plus user-invoked spaces.

**Correction — ship four valuable jobs before graph visualizations:**
1. **Know** — "Who is X to me, and how do I know?" Short summary with provenance and notable uncertainty.
2. **Remember** — "What did I promise X?" Only genuine promises, with dates/source/Objective links. Never auto-create commitments from speculative phrasing.
3. **Prepare** — A real upcoming Google meeting triggers one concise source-linked prep (or an explicit attempted/failed result if research was requested); no invented meetings.
4. **Care** — user-explicit life moments or promises can generate a *quiet* timely suggestion or reviewed draft. A partial channel history never proves lack of contact.
5. **Connect** — only after the above work, show grounded multi-hop introductions, permission-screened, with an explanation of every edge.

**Interaction contract:** Chat is where Flyd speaks; People is a deliberate reference/work surface. Person selection can seed a chat query through a stable person ID, but does not silently change active workspace board, model context or graph. No redundant activity feed/inbox. Single, deduped existing Objective card for a decision. Pre-meeting card updates in place, respecting user's "don't bother me unless important" policy. No daily "relationship health" score, synthetic contacts or empty prompt loops.

### F. Sequencing challenge: avoid building seven phases before demonstrating value

**Finding:** P0–P6 still reads like seven individually expensive platforms. Reframe as **three proof-driven releases** that keep each other honest:

**Release A — Real People (P0 + tightly constrained P1/P2)**
- Confirm failing route in deployed desktop/phone; document screenshot/network failure and reproduce in automated test. Current source shows a real `/whatsapp` handler, so do not presume 404.
- Build `/people` route, offline/WA-unlinked landing, search, user-authored person, display name, source linked facts, and correction. Preserve `/whatsapp` as separately accessible transport. No new broad extractor and no visual relationship graph.
- Integrate the minimal stable Person ID + replayable projection with canonical event/claim gates.
- Prove: create -> correct -> restart -> revoke -> no leaked old fact; homonyms stay separate. This is the launch's decisive test.

**Release B — Useful Intelligence (remaining P2/P3/P4)**
- User-requested "who/what did I promise" answers on real memories and existing Objectives.
- Real Google Calendar consented meeting prep, then one narrowly scoped account source; exact provenance + attempt/failure cards, not just happy-path mock.
- Profile open loops reuse existing Objectives; no duplicate reminder database. Preserve old proactive-care outputs until replacement meets compatibility tests.
- Prove: 3 meaningful real-world user questions solved without manually maintaining a CRM, and permissions revocation works during active work.

**Release C — Stewardship and connections (P5/P6)**
- Sparse, deduped, event-based care; vetted introductions; real graph view only if it offers faster answers than search/chat. No auto-outreach.
- Prove: suggestions remain useful and nonintrusive over longitudinal tests; graph edges have precise explanations; corrective feedback changes future behavior without corrupting provenance.

Require slice-level rollback switches and data migration fallback; no all-or-nothing big-bang enablement. Feature-flag at projection, connector learning, proactive card, and cross-person inference boundaries. Can disable advanced behavior while preserving user-authored profiles and old WhatsApp path.

### G. Measurement challenge: proving "10x" without vanity metrics

Use an end-to-end golden dataset including a deliberately messy synthetic life: 30+ people, repeated names, aliases, group chats, divorces/changed relations, date changes, duplicate calendar events, a deleted thread, conflicting people statements and stale/sensitive notes. **30+ is fixture design guidance, not a production benchmark.**

On each build evaluate:
- **Grounded answer quality:** correct person and source, abstention when uncertain; explicitly unknown isn't counted as wrong recall.
- **Action safety:** zero wrong-recipient or unauthorized-send cases in the adversarial suite.
- **Erasure:** zero resurfaced details after claim/person/source deletion, including delayed jobs/restarts. Demonstrate mixed-source survival semantics.
- **Noise:** no duplicate nudge after dismissal, no repeated need-for-approval card, no silent repeated notifications.
- **Real usefulness:** scenario demonstrations for Know, Remember, Prepare, Care without manual longform profile entry.
- **Cost and reliability:** measured storage, incremental sync duration, retrieval time and token spend per successful task, against a recorded baseline; no invented ROI figures.
- **Operability:** log only non-sensitive metrics (counts and source IDs, never private snippets), inspectability via a small source/authorization ledger, versioned projection migrations and backup/restore proof.

**Before merge and after pull/release** run repository checks and the adversarial fixtures; review resulting behavior on actual Mac and mobile. Do not describe simulated integration tests as real WhatsApp or Google-provider checks.

### H. Implementation contracts that must be resolved before code is written

Produce a compact architecture decision record documenting:
- Concrete canonical event/claim ID and person-link storage approach (one DB or replay cursor), with transaction boundaries.
- Source-consent/purpose capability enforcement at reads and model egress.
- Identity merge/split event semantics and a source-linked edge reattribution example.
- One erasure dependency graph, including Objective context and existing activity cards.
- Current chat/People/Workspace navigation ownership and mobile routes, with exactly who may change active workspaces.
- Backward compatibility for `MEMORY.md` People lines, project `people: string[]` and existing `/whatsapp` clients.
- UI/integration smoke matrix with honest "verified on device / code inspected / not tested" evidence.
- Feature flags, rollback and corruption recovery.

**Binding design verdict:** the differentiator is not quantity of remembered facts, nor a busy social graph. It is **reliable recognition and useful preparation, at the moment a relationship matters, without user maintenance or surveillance**.

**THE ONE THING TO DO NEXT:** implement Release A's minimal people directory with canonical identity/correction/revocation proof; do not advance to autonomous extraction or P6 graph until it passes the adversarial identity and erasure tests.

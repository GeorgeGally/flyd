---
title: Flyd Living Memory — People, Library, Rediscovery
date: 2026-12-09
status: proposed, committed plan; no implementation
owner: Flyd / Librarian, COS for bounded delegations
related:
  - docs/people.md
  - docs/plans/2026-12-08-flyd-people-living-relationship-intelligence.md
  - docs/plans/2026-11-22-librarian-knowledge-repair-plan.md
  - docs/plans/2026-12-08-flyd-user-invoked-creative-workspace.md
---

# Flyd Living Memory

## Decision

Build **one evidence-governed living memory** surfaced through **People** (humans and relationships), **Library** (originals, projects, concepts, personal history and documents), and **Rediscovery** (meaningful contextual connections and overlooked opportunities). This is one program and shared evidence/indexing service, not three products, three ingest systems, or three autonomous agents.

**User outcome:** Flyd knows more about George from information he already owns and authorizes, can explain its knowledge, and proactively contributes only where the value is real. Zero ongoing profile administration. Respect the user's standing instruction not to bother him unless important.

Three user signals that must be addressed together:
1. **Deep People + Library:** profiles should include confirmed social identities, relevant email, documents, past personal uploads, work/project context, and sources; Library should learn from uploaded work and prior material.
2. **Calendar → People:** a weekly meeting with Manolis should generate a discoverable person candidate and grounded relationship context; currently calendars only prepare against existing names rather than expanding People.
3. **Archive Rediscovery:** forgotten people, emails, collaborations, opportunities and creative work should be retrievable and sometimes resurfaced at a genuinely relevant moment.

**Core distinction: observation ≠ identity ≠ claim ≠ opportunity ≠ action.** A calendar invite is evidence of an event, not proof a person attended; email address is a contact point, not proof of a specific human; an old pitch is historical evidence, not a current offer; discovery is a candidate until verified.

## Current state — inspected repository source, not installed runtime

- `docs/people.md` and `cli/src/people/people.ts`: People is already a useful view derived from `MEMORY.md` People and Commitments, `USER.md`, projects and Objectives, with corrections in `~/.flyd/people.json`. Current initial IDs can be deterministic name hashes. Source docs state the implementation has NOT been tested on George's Mac or real memory, and mobile People still points to WhatsApp.
- `cli/src/runtime/meeting-prep.ts`: Google-first meetings are read as events; `knownPersonPrep` resolves an **already known** person from the title and only prepares a note when relevant prior memory exists. This is not an ingestion loop.
- `cli/src/connectors/google-calendar.ts`: `GoogleCalendarOccurrence` contains event title, times, occurrence and revision, **not attendees**. The current scoped permissions do not authorize unrestricted attendee/contact profiling.
- `cli/src/connectors/mail.ts`: connected Gmail and DreamHost accounts have query/read interfaces. The existence of tools does not establish that a historical scan, continuous index or relationship extraction currently runs.
- `cli/src/conversation-view/document-text.ts`: attachment text extraction exists for txt/md/etc, macOS textutil doc/docx/odt/rtf, pdftotext when installed. Extracting during a chat is not persistent Library import or a guarantee of readable PDFs on every environment.
- `cli/src/commands/ingest.ts` and `cli/src/lib/ingest.ts`: older captures/wiki indexing and verified batch ingestion exist, but scope and real index health are unknown.
- `cli/src/runtime/profile-bootstrap.ts`: profile extraction from captured text/conversation logs exists, with a narrow capped summary; it is not a source inventory, nor proof old uploaded files were processed or kept.
- `cli/src/commands/import.ts`: ChatGPT export import explicitly notes attachments/images rather than importing their bytes.
- Existing source contracts, effective knowledge, event store, Librarian, Google consent, WhatsApp reviewed-send, Objectives and provenance/erasure readers must be reused rather than replaced.
- Prior People R3, source-verified in docs/people.md, has **known defects**: normal chat prompt may contain curated facts beyond the strict person-resolver block; heuristic name extraction can misclassify organization names; source testing does not prove live Google behavior. Do not expand collection before privacy/read boundaries are trustworthy.

**Unknown until runtime audit:** exactly what George imported at the start of Flyd development, which originals survive, what is indexed vs only stored, unreadable or inaccessible files, linked mailbox coverage, active grants and sources, which older chats/files contain meaningful personal history, any unprocessed queues, user-specific People names such as Manolis, and whether recurring real Google meetings are actually visible. No fabricated coverage counts.

## Three paths evaluated

| Approach | User impact | Effort/risk | Verdict |
|---|---|---|---|
| Add social/contact/profile fields manually | Shallow; high user admin | Easy, reversible | Reject as primary strategy |
| One-time massive mail/document import into LLM summaries | Appears impressive; high hallucination/retention/cost risk | Costly, hard to undo | Reject |
| **Coverage audit → one narrow real discovery loop → progressive source-backed indexing → quiet relevance-based rediscovery** | Immediate demonstration and sustainable deepening | Moderate with explicit grants and rollback | **Choose** |

Surprising multiplier: **source coverage itself becomes knowledge**. Flyd should know what it has *not* searched or read and refrain from saying it knows everything about a person or project. An honest gap detector is a prerequisite for good initiative.

## Architecture: one intake spine, multiple views

```
Authorised sources
  chat / historical captures / imported documents / Google Drive
  Google Calendar / selected Gmail or IMAP / optional WhatsApp
  user-confirmed social URLs / separately authorized public sources
       |
       v
 Source inventory + purpose-specific grants + health + coverage
       |
       v
 Incremental extraction / classification / entity candidates
       |
       v
 Canonical evidence with source ID, original URI, observed/valid dates,
 privacy/retention, read-time revocation and identity resolution state
       |
       v
 Governed Librarian claims + corrections + provenance
       |
       +----> People: identities, relationships, moments, open loops
       +----> Library: originals, projects, career, interests, ideas
       +----> Rediscovery: cited evidence → relevance → possible action
       |
       v
 Flyd chat / existing COS Objectives only on meaningful outcomes
```

Do **not** instantiate a second graph truth layer or giant perpetual agent. Existing claims and source grants are authoritative wherever already adequate. Add only incremental, source-linked indexes needed for searchable originals, coverage and person candidate linking. Keep originals and generated interpretations separate. Read-time permissions apply equally to search results, full-text excerpts, profiles, model prompts, queue payloads and generated briefs. No account access implies permission to profile.

### Core contracts (illustrative; map to existing code before implementation)

- `SourceInventoryRecord`: source/account label, scope and grant generation, root or query extent, estimated known-item count if available, processed count, last success, failures, original references, completeness (unknown/partial/known), unsupported formats. No unsupported numeric claims.
- `EvidenceItem`: stable source ID and original URI, source revision/content hash, timestamps (authored/observed/ingested), content type, sensitivity, permission dependency, parse status, extraction version, deletion state. Hash/idempotency for restart-safe incremental indexes.
- `EntityCandidate`: type person/org/project/topic, evidence refs, possible matching canonical ID(s), confidence band, unresolved reason. Candidates are not facts and must never trigger private profile joins automatically.
- `Discovery`: observed evidence refs, proposed interpretation, why relevant **now**, novel vs previously known, impact, source permission, uncertainty, related person/project/Objective, suppression key and user response. No storage of AI interpretation as ground truth without gate.
- Keep source-specific pointers (thread ID, Google occurrence ID, file path) and deep links. Do not copy private email bodies into every profile or into public search requests.

## UX commitments

**People:** person summary, verified aliases and social URLs, relationship context, dated shared projects, specific messages/documents, meeting history only with scoped grants, open commitments, unresolved identity candidates. Social identity discovery returns *possible* matches until corroborated; prefer source URL and ask for confirmation only when needed for a useful action. Public professional/social data should be limited to user-invoked research or separately approved background purposes. Don't scrape inaccessible/private social content.

**Library:** original sources with processed/partial/failed state, optional upload of files or folders, deduplicated content-aware indexing, preserved original artifacts, provenance, visible item types and access controls, named projects/history and cross-linked people. The user must be able to upload a personal archive or document once and have it searchable thereafter. Preserve attachments in an authorized, private local store with explicit retention, not just ephemeral attachment parsing.

**Rediscovery:** context-sensitive queries and few high-signal discoveries, e.g. forgotten former client relevant to a current studio opportunity; old concept connected to a new idea; past correspondence resurfaced before a meeting. User can dismiss, correct, snooze, or say never suggest this. No daily nostalgia feed or relationship scores. Chat is the only speaking surface. People/Library are user-invoked views within existing UI/Workspace patterns, not another set of competing navigation surfaces.

**Coverage status** unobtrusively states `X indexed / Y visible / Z unsupported` only when real count exists, with source freshness and permission limits. Do not imply a connected mailbox's lifetime is fully indexed.

## Delivery program — four end-to-end releases

### R0 — Knowledge coverage / archaeology (first, read-only)
- Run live diagnostics on Mac/core, account grants and existing source stores; inventory earlier uploaded files and raw captures, existing Library/wiki indexes and empty/unreadable entries, source original path resolution and historical imports. Reconcile *stored* vs *readable* vs *indexed* vs *summarized* vs *retrievable in chat*. Never count a mention in a note as an imported original.
- Generate one **Knowledge Coverage Report**: per source account/folder, known span, file counts only if measurable, parse failures, stale indexes, missing source links, gated sources, deletion/revocation compliance and sampled retrieval quality. Do not expose private contents in diagnostic logs or a PR.
- Test five real pre-existing document questions and five known person/history questions with citations and abstention; record recall failures. User may select private examples; don't collect private fixtures into Git.
- Before coding new ingestion, identify whether existing `flyd ingest`, QMD/wiki and profile bootstrap can recover the original archives. Don't run a mass `--write` during audit.
- **Exit:** report distinguishes retained original, indexed text and usable knowledge, has repeatable local-only checks; proposes one highest-value repair. Runtime unavailable -> explicitly blocked, not invented audit completion.

### R1 — Manolis: calendar-to-People proof
- Use a real authorized Google account and inspect recurring calendar events containing Manolis or user-confirmed attendee identity. **Current connector only sees title/time, not attendees**; attendee reading is independently consented and limited to necessary participant fields.
- Build bounded `CalendarEvent → PersonCandidate` reconciliation with persistent provenance; recurring instances collapse into a recognized relationship **pattern**, not a claim of attendance. Candidate may be shown in People as `Seen in calendar; not yet confirmed`, without inventing personal details. User confirmation binds the correct identity, optionally to existing project/People record. No alias-by-first-name automatic merge.
- After identifying the person, search only **authorized** existing People/Commitments/Projects/Objective evidence. Add Gmail cross-source search only with a separate scoped grant; don't automatically ingest all email to populate Manolis.
- Update existing meeting prep to show verified context and open loops; failed/partial calendar access is visible in chat. Link sources and explicit unknowns. Preserve suppressions and existing meeting-prep behavior.
- **Exit:** in the live app, Manolis (or accurate unresolved candidate) is findable, weekly meeting occurrence references are explainable, user can correct identity, prep works with available evidence, and source access revocation hides its derived facts. Tests for duplicate recurring instances, reschedule, private events, similar names and attendees not attending.

### R2 — Library as a real home for documents
- Implement persistent user-invoked document/folder import in existing upload/workspace architecture. Original bytes securely persisted or explicitly referenced with durability/permission semantics; extract text and metadata, preserve source link, fail/unsupported status, incremental reindex, version changes, duplicate detection.
- First reconcile and repair user's **old Flyd development uploads** discovered in R0: recover old originals where available, classify loss honestly, re-index readable artifacts without asking for unnecessary reuploads. If gone, report which source needs reattachment; don't hallucinate their contents.
- Integrate with the existing wiki/QMD and knowledge readers rather than a new omniscient vector DB. Search originals even when facts aren't yet approved for permanent memory; link specific pages/sections where feasible.
- Uploaded documents may mention people, organizations and projects; create candidates, not unquestioned identity facts. A relevant document enriches the corresponding People/Project view without duplicating the document.
- **Exit:** a known uploaded file survives app restart, shows status and source, answers a grounded user question with usable excerpt, appears in appropriate People/Library retrieval, corrects/revokes/deletes safely; file types representative of original corpus covered; stress-test large/PDF/image-only/unsupported formats with honest failures.

### R3 — Archive archaeology and rediscovery
- Bounded **mailbox inventory** first: authorized account IDs/folders, date span, incremental cursors and count estimates where providers reliably expose them; distinguish Gmail global search vs DreamHost INBOX or folder-scoped IMAP semantics.
- Pilot **one authorized mailbox**, narrow historical time window, header/thread metadata before any message-body learning. Find recurring/important people, previous collaborations, projects, attachments, potential commitments and significant events with source links. High precision and minimization before volume.
- Separate access grants for metadata search, body reading, extracting candidate knowledge, retaining interpreted memory, proactive reuse and remote-model egress. Check permission at every operation; a read connector is not consent to continuous profiling.
- Cross-reference newly discovered person candidates with verified identities and existing project history. Promote only grounded facts with preserved context and date; avoid treating old job titles or plans as current facts.
- Build a demand-triggered **Rediscovery Engine**: a current project, real upcoming meeting, explicit user question or live goal triggers search against relevant authorized historical sources. Rank by present usefulness, novelty and verifiable evidence, not mere age/frequency/surprise. Return at most a few meaningful findings to Flyd chat/Objective flow. Full-background scanning is optional, throttled and purpose-gated.
- Add later optional social profile enrichment from user-supplied URLs or narrowly verified public research only; do not automatically identify personal accounts from a name match or bypass social-platform controls.
- **Exit:** present ten candidate rediscoveries from a consented sample; independently verify and let George judge at least a few as actually useful, not just interesting; each links to originals with dates. Revoke one source mid-run and prove search, extracts, summaries, queued opportunities and chat references fail closed. No fabricated contacts/opportunities.

## Priorities / prerequisites

**Critical path:** R0 coverage truth → R1 Manolis proof → R2 original document durability/search → R3 bounded mailbox rediscovery. R1 and R2 can be engineered in parallel *after* R0 establishes existing data paths; don't let R2 architecture block R1 value. R3 must share R2 provenance/index/rights primitives, not build a second pipeline.

Why this sequence: weekly Manolis meeting is an immediate, personal proof that existing structured data should create context. Recovered Library documents and mail archives then supply depth to enrich it. Rediscovery only becomes reliable when original-source linking, identity and permission checks work.

## Three architectural traps to explicitly avoid

1. **"More data = more understanding."** Re-indexing a million messages without selective context, dates, provenance and coherent retrieval can make Flyd less accurate. Test useful answers, not documents processed.
2. **"A name is a person."** Social account, email address and meeting title need separate candidate status; wrong-person enrichment is a release blocker. A recurring title never proves attendance or relationship closeness.
3. **"Everything is one giant context prompt."** Preserve originals, retrieve narrowly at the moment of need, and promote only durable verified facts. Unknowns and coverage gaps are part of the model.

Other risks: old files permanently lost, provider APIs exposing only short windows, OCR or PDF parser failures, model-egress privacy, leakage through existing broad MEMORY.md prompt, burst costs on mail indexing, historical content changing meaning, intrusion on third-party privacy, deleted data resurrected by reindex, background noise. Address each in release acceptance.

## Code seams to verify, not replace wholesale

- `cli/src/people/people.ts`, `docs/people.md`: derived directory and strict matching; add separately labeled, source-backed candidate discovery, not a full CRM.
- `cli/src/connectors/google-calendar.ts`, `cli/src/runtime/meeting-prep.ts`: calendar occurrence and controlled participant discovery, plus current meeting note.
- `cli/src/connectors/mail.ts`, `cli/src/connectors/drive.ts`, existing account/source contracts: bounded scoped search, inventory, metadata and extracts.
- `cli/src/conversation-view/document-text.ts`, `flyd-desk.ts`, work/asset storage: persistent document import and parsing. Inspect original upload storage before selecting a new store.
- `cli/src/lib/ingest.ts`, `commands/ingest.ts`, `lib/wiki.ts`, `lib/qmd.ts`, `commands/profile.ts`, `runtime/profile-bootstrap.ts`: retain existing ingestion/wiki and only repair gaps the inventory proves.
- `cli/src/council/memory-store.ts`, `memory-write-gate.ts`, `cognition/effective-knowledge.ts`, `intelligence/event-store.ts`: existing gate/claim/revocation authority, especially on chat prompt reads.
- Existing COS Objectives and user-invoked chat/Workspace controls: no second queue, notification engine or new top-level surface.

## Implementation proofs / tests

- Mockable deterministic fixtures and isolated synthetic source stores; never run destructive tests against real user archives or Gmail.
- Real provider test under explicit user-enabled grant, read-only first, visible provider errors.
- Calendar attendee privacy scope: only selected fields; private events excluded; canceled/recurring/rescheduled events handled.
- Historical documents: old import manifest/paths enumerated, not invented; round-trip persistence, parser status and citations.
- Mixed source duplicates: same message/document ingested twice has one indexed entity, preserved source references; source A revocation cannot leak through source B synthesis.
- Identity: Manolis and similarly named non-Manolis never collapse; social URL can't be verified by coincidental name.
- Revocation on read: cut access immediately across People, Library, Rediscovery, pending agent objectives, previously built materialized summaries; then asynchronous purge. Preserve independently sourced user-authored knowledge.
- Known prior danger: test full assembled chat context for wrong-person facts, not just People resolver output.
- Proactivity: dedupe/no nagging; no messages sent except through existing explicit reviewed-send interface; no relationship health scoring.
- Verify post-merge and post-pull on actual deployed Mac and phone; attach run logs/screen captures with private content redacted. Do not claim user-specific inventory or provider behavior from source code review.

## Definition of success

**Manolis test:** Flyd sees the weekly meeting, identifies him correctly or explicitly asks when uncertain, can explain the weekly connection and prepare from legitimate evidence. No manual profile entry needed.

**Archive test:** at least one document from original development (if bytes actually survive) becomes a source-backed answer without reupload; otherwise exact missing inventory is shown.

**Rediscovery test:** an old real email leads to a genuinely relevant and verifiable insight *when a present goal triggers it*, not random trivia.

**Trust test:** sources can be paused/revoked, every extracted insight is traceable, and deleted evidence is not resurrected by background agents.

**Product standard:** Flyd knows more, behaves more thoughtfully, and asks George to do less.

**THE ONE THING TO DO NEXT:** run the Knowledge Coverage Audit against the installed Flyd data; in the same first work package trace the Manolis calendar occurrence, so the audit immediately identifies the shortest real-world knowledge loop to repair.

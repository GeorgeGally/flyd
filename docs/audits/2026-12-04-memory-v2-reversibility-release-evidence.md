# Flyd Memory 2.0 — reversibility-first implementation and acceptance ledger

**Date:** 2026-12-04
**Status:** Implemented in source on `main`; focused CI receipts required for current HEAD; installed Core, real usage analysis, live voice/mobile and independent behavioural replay are **not yet certified**.

## Decision

Do not turn every local write into a user interruption. Flyd's existing `trusted` action policy already permits local, reversible work and gates outward/destructive actions. The Memory 2.0 change is a **typed, evidence-grounded memory write policy**, not a global bypass of the Personal Intelligence PRD's authority ledger.

- **Go automatically:** (a) George's own statements about himself and the people in his life, once `memory-own-words.ts` confirms he really said it (user-confirmed memory; the next chat answer may confirm the save in one short line); (b) other new, bounded, original-user-supported, non-sensitive, non-conflicting source-backed notes in `Facts` or `Decisions`, treated as inference/observation, never a grant to act; (c) Librarian merges of repeats and retirement of stale entries. Every addition, merge and retirement creates a source ref and a durable undo receipt, including budget/decay evictions.
- **Hold/review:** contradictions, changed facts, `USER.md` edits, anything inferred or taken from mail, pasted text or the web, other people's sensitive facts (health, money, legal, belief, love life), external-effect assertions, absent or revoked original evidence.
- **Explicit user instruction:** save/pin the user's exact remembered note (bounded L0), correct/reject a curated inference, or undo an automatic addition. Authored `USER.md` and `TASTE.md` remain outside model-driven memory curation.
- **External consequences:** sending, spending, signing, publishing, billing, authentication and deletion still follow independent effect-scoped authority. A successful local memory write never grants permission to do those things.

This is deliberately more conservative than the slogan “reversible means safe.” An undoable stored fact can still produce an intrusive proactive card; `proactive-care.ts` now separately requires a fresh observation before resurfacing old People details.

## Source implementation

- `cli/src/council/memory-own-words.ts`, `memory-saved-notice.ts`: own-words verification against the original chat; one-line save confirmation (marked told only on a distinguishing word of the note).
- `cli/src/council/memory-consolidation.ts`, `memory-backfill.ts`, `cli/scripts/consolidate-profile.mjs`, `backfill-memory.mjs`: one-time "Who he is" consolidation and backfill of unsaved statements since 4 December, applied with a file backup and `--undo` receipts. Merged lines are retracted when any contributing chat is erased (the other originals return with only their own refs); no daily-note copies are made.
- `cli/src/council/memory-write-gate.ts`: additive/low-impact classifier; original `event:`, `j:` and user-authored `cap:` validation; sensitive, conflict and personal-subject veto.
- `cli/src/council/memory-store.ts`: `auto:true` curation boundary, source-linked local undo, user veto, pinned explicit memories, aggregate local usage counters, revoked-source cleanup. Undo refuses user-authored updates to the same text.
- `cli/src/council/librarian.ts`, `investigator.ts`: automatic curation goes through the same boundary; no direct changes to authored profile/People pages. Source erasure cleanup and QMD reindex are retryable.
- `cli/src/runtime/personal-tools.ts`, `conversation-responder.ts`: `remember(action=save|correct|reject|undo)`; `recall(action=search|window|trace|sessions)`; prompts distinguish user-confirmed from inferred content.
- `cli/src/intelligence/event-store.ts`: SQLite FTS5 original user conversation indexing, windows, causal trace, erasure triggers and event-dependent retractions.
- `cli/src/runtime/conversation-memory.ts`, `council/journal.ts`, `lib/brain-retrieval.ts`: guards and narrowly targeted physical cleanup of legacy conversation copies after revocation, plus exclusion of stale QMD matches. `lib/qmd.ts` resynchronizes both local collections when old generated files are removed.
- `cli/src/runtime/room-context.ts`, `runtime/proactive-care.ts`: lean selected L0; pinned memories available for contextual selection, without forced intimacy. Freshness applied to proactive mentions separately from retention.
- `cli/src/council/memory-review-checks.ts`: held People/contradiction pointers are checked in passing on a relevant chat turn (one ask, 2-hour reply window, 14-day cooldown, 60-day expiry) and settled by `remember(confirm|dismiss)`. Chat only; overlay/LIVE do not raise them yet.
- `cli/src/commands/council.ts`: `flyd council status` summarizes counts of safe automatic writes, held reasons and undos, without copying private user text to a new telemetry sink.

## What usage data can and cannot prove

**Known from code:** existing `FLYD_AUTONOMY=trusted` normally allows reversible local tools; previous Librarian operations could automatically edit `MEMORY.md` and even People entries. The new boundary narrows these permissions and adds reversibility. This is *not* proof that users welcome each new inference.

**Still required on the actual Flyd installation:**
1. Pull current main into the Mac and run lint, focused memory/regression tests, full Core suite, mac-adapter tests, build and restart. Record current deployed commit, source-contract consent and clean rollback.
2. Gather real **local aggregate** memory-write usage over representative working days: additions, held operations by reason, successful undos, duplicate re-add attempts, missed obvious facts, repeat user corrections, and interruptions. Use consented prior conversations for retrospective replay; do not export raw private conversations.
3. Compare current safe-add gate against existing curation with fixed source cutoffs. Review false-positive/false-negative personal claims; no user interruption merely to administer the system.
4. Run the preregistered *full conversation-cut* A/B/C behavioural holdout from the production mandate. Independent reviewers must score 36 real representative paired cuts; no subjective relational extraction/policy promotion without meeting the existing gate.
5. Inspect QMD, generated taste skills, exports, other noncanonical caches and source-specific erasure sweeps after an actual source-revocation exercise; do not complete an unverified sweep.
6. Verify chat, invoked, mobile, LIVE, COS and specialist handoff against the same effective memory and source scope. Physical generated-file deletion is not by itself a proof that all backups or external services erased copied content.

**Release interpretation:** A green unit suite proves the implemented boundaries and deterministic fixtures, not the user-experience improvement or installed-runtime safety. Reversibility-first safe additive notes may remain within established local-write authority. Broader learned personal/relational policy promotion stays withheld until real usage and independent behavioural evidence meet the mandate.

## Protected adversarial cases

Regression fixtures include original-event consent/erasure; transcript+QMD nonresurrection; update/People/profile block; past-tense sends; sensitive fields; contradictory values; capture provenance; exact undo versus separately edited memory; explicit correction/pin; enduring memory versus unsolicited old-person detail; restart; and original answer/execution truth distinction; sensitive third-person facts phrased with suffixes (pregnant, political, therapist), named or pronoun-referenced people, and notes that reverse or only partly match the original (negation flips, confirmed→cancelled, words borrowed from two sentences). Before 2026-12-04 the gate auto-added all of these; it now requires every content word of a note in one original sentence with the same negation.

**Owner:** Flyd COS/Librarian/FirstMate as delegated. The user should only receive a result or a genuinely consequential authority request.

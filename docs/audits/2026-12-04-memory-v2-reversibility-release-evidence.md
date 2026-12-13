# Flyd Memory 2.0 — reversibility-first implementation and acceptance ledger

**Date:** 2026-12-04
**Status:** Implemented in source on `main`; focused CI receipts required for current HEAD; installed Core, real usage analysis, live voice/mobile and independent behavioural replay are **not yet certified**.

## Decision

Do not turn every local write into a user interruption. Flyd's existing `trusted` action policy already permits local, reversible work and gates outward/destructive actions. The Memory 2.0 change is a **typed, evidence-grounded memory write policy**, not a global bypass of the Personal Intelligence PRD's authority ledger.

- **Go automatically:** a new, bounded, original-user-supported, non-sensitive, non-conflicting note in `Facts` or `Decisions`. Treat it as an inference/observation, never as user-confirmed truth or a grant to act. Create a source ref and an exact-content undo receipt.
- **Hold/review:** updates, archives, replacements, contradictions, changed facts, user/People page edits, inferred emotional/relationship claims, money, legal/medical and sensitive attributes, external-effect assertions, absent or revoked original evidence.
- **Explicit user instruction:** save/pin the user's exact remembered note (bounded L0), correct/reject a curated inference, or undo an automatic addition. Authored `USER.md` and `TASTE.md` remain outside model-driven memory curation.
- **External consequences:** sending, spending, signing, publishing, billing, authentication and deletion still follow independent effect-scoped authority. A successful local memory write never grants permission to do those things.

This is deliberately more conservative than the slogan “reversible means safe.” An undoable stored fact can still produce an intrusive proactive card; `proactive-care.ts` now separately requires a fresh observation before resurfacing old People details.

## Source implementation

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

## Post-pull audit receipts

Aggregate counts only, from the installed Mac. No memory text, names or transcripts leave the machine.

### 2026-12-09: main at `bbce67b56d06580920e184db8f62451f5b6c75ea`

This pull brought in the result-delivery change (#474) plus #475 and #476.

- **Installed Core.** The Mac checkout fast-forwarded to this commit with a clean working tree. `make install` rebuilt `cli/dist` and the app, and Core restarted; its `/health` reported this `buildCommit`. Chief of Staff recovery runs in legacy mode, because the installed Node is 22.23.4 and AgentRun needs 24.22.3 or later.
- **Tree checks**, in a fresh `npm ci` checkout of the same commit.
  - `npm run lint` and `npm run build` passed.
  - The focused CoS, delivery, conversation-view and memory tests passed: 117 files, 2,120 tests, 9 expected failures.
  - In `npm test`, 5,953 tests passed with 9 expected failures, and 8 failed in `recall-bounded-reads.test.ts` and `artifact-check.test.ts`. Both files depend on where the checkout lives, and that checkout sat under a temporary folder. Unchanged since this commit, both files then passed 26 of 26 in the Mac's own checkout, and CI's full `npm test` passed at this commit.
  - `mac-adapter/` did not change in this range, so the Swift tests were not run.
- **`flyd council memory-audit`.**
  - Historical: 128 entries evaluated. 1 would be added automatically and 127 held: `protected_personal_or_people_page` 102, `insufficient_original_support` 21, `missing_original_source` 4.
  - Evidence coverage: original event 43, original capture 7, other or missing 78.
  - Since rollout: 12 evaluated passes, 0 additions, 0 undos. Holds: `not_additive` 2, `protected_personal_or_people_page` 25. Pending evidence-only reviews: 2.
- **`flyd council status`.** 129 memory entries, 4 of them stale. The Librarian had no waiting turns or captures, and 6 advisories were open.
- **Holds, provenance and erasure.**
  - Holds: the People and personal-page protection accounts for most holds, as designed, and no hold falls outside the gate's documented reasons.
  - Provenance: 78 of 128 entries (61%) cite no original event or capture. Of these, 63 cite `investigator:` references, 9 cite finished commits (`done:`), 2 cite documents (`doc:`) and 4 cite only malformed journal references.
  - Five entries cite 12 journal references that match neither the event-spine id format nor the legacy journal id format. They look like malformed references, not erased turns.
  - Erasure: the event store holds no erasure tombstones. No live entry cites an erased, redacted or missing event, or a missing capture.
- **Result delivery on the installed code.**
  - The live delivery proof from #474 was run again against the installed checkout's own source and dependencies. It ran in an isolated home with every provider key blanked, and all six scenarios matched.
  - In the window answer, the conversation view showed one 8,266-character answer: the lead, then all 120 linked items and the sources line.
  - A failed write stayed untold until its two-minute claim lapsed. The same report was then written once.
  - Real data after the restart: one window result was written, keyed by its report, with one answer for its turn. There were no failed writes or recovery failures.
- **Gaps.**
  - The Mac app was not running when this was checked, so no result was viewed in the running app itself.
  - The installed `cli/node_modules` predates two lockfile changes: `tar` is 7.5.22 against an 8.1.0 override, and `ws` is 8.21.1 while the lockfile pins 8.23.1. `make install` reinstalls only when a top-level `npm ls` fails, so it missed both. A separate fix is filed.
  - Main moved to #472 and #473 during these checks, and the Mac pulled them as well. Their own post-pull checks are not part of this receipt. The memory audit gave identical counts on the later build, and the delivery proof passed again on the later checkout.

## Protected adversarial cases

Regression fixtures include original-event consent/erasure; transcript+QMD nonresurrection; update/People/profile block; past-tense sends; sensitive fields; contradictory values; capture provenance; exact undo versus separately edited memory; explicit correction/pin; enduring memory versus unsolicited old-person detail; restart; and original answer/execution truth distinction; sensitive third-person facts phrased with suffixes (pregnant, political, therapist), named or pronoun-referenced people, and notes that reverse or only partly match the original (negation flips, confirmed→cancelled, words borrowed from two sentences). Before 2026-12-04 the gate auto-added all of these; it now requires every content word of a note in one original sentence with the same negation.

**Owner:** Flyd COS/Librarian/FirstMate as delegated. The user should only receive a result or a genuinely consequential authority request.

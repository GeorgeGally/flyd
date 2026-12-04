# Flyd Memory 2.0 — writer/reader inventory, first source audit

**Date:** 2026-12-04  
**Status:** Initial repository-source inventory, NOT an exhaustive audit, benchmark, test receipt, or installed-runtime verification.  
**Specification:** [Memory 2.0 production mandate](../plans/2026-12-04-flyd-memory-v2-full-implementation.md).

## Confirmed paths by code inspection

| Path | Implementation inspected | What the code does | Required next action |
| --- | --- | --- | --- |
| Conversation event writer | cli/src/cognition/curator/curator.ts; runtime/conversation-responder.ts; commands/view.ts | recordConversationTurn writes consent-validated chat.cognition events | Trace entrypoint-by-entrypoint attribution, session IDs and memory-consent state |
| Canonical storage | cli/src/intelligence/event-store.ts | SQLite WAL, source erasure/sweeps, recentConversations and searchConversations (LIKE/OR/newest-first) | Source-scoped FTS5, stable event windows, trace, rebuild/purge tests |
| Journal and legacy transcript | cli/src/council/journal.ts; runtime/conversation-memory.ts | Journal merges canonical events and legacy JSONL; terminal conversation memory writes raw/wiki indexes and JSON | Find active/dead writers, duplicate ingestion, source erasure into legacy representations |
| Conversational inferred claims | cli/src/cognition/curator/content-learning.ts | Reads conversation events, extracts quote-linked lessons, writes inferred claims with checkpoints | Preserve exact attribution and consent; no broad inferred-personality schema |
| Librarian curation | cli/src/council/librarian.ts; council/memory-store.ts | Reads journal, captures, current memory and taste; writes MEMORY.md; passes up to five observations to advisors | Converge machine-derived authority with canonical corrections; test understanding as outcome |
| Investigator | cli/src/council/investigator.ts | Searches personal source context and writes memory observations, referencing temporary investigator:eN labels | Preserve original evidence IDs; fix prohibition on supported Flyd-interaction learning |
| Taste and generated skills | cli/src/council/taste.ts; council/taste-skills.ts; command/design-mate.ts; crew/crew.ts | Learns and reads TASTE.md; authored veto; exports skills to coding/design agents | Preserve edits, scope and veto; prohibit stale skill resurrection |
| Canonical current facts | cli/src/cognition/effective-knowledge.ts; cognition/curator/knowledge-repair.ts | Effective read/correction semantics for supported fact scopes | Retain correction guarantees; extend reconciled read paths, not blanket rewrite |
| Memory facade | cli/src/cognition/memory.ts; lib/brain-retrieval.ts; lib/qmd.ts | Merges world state, conversation LIKE hits and QMD lexical/hybrid evidence | Integrate evidence-first FTS into single effective selection and avoid parallel truth |
| General context compiler | cli/src/cognition/context-compiler.ts | Reads USER.md, memoryPromptText(MEMORY.md), taste, derived state and queryMemory | Resolve contradictions and scoped privacy before prompt injection |
| Shared turn stages | cli/src/runtime/turn-stages.ts; runtime/room-context.ts | gatherTurnKnowledge separately reads USER.md and readMemoryEntries to build room context | Critical: trace second memory insertion path; ensure consistency and single source of current truth |
| Chat response/tool controls | cli/src/runtime/conversation-responder.ts; runtime/personal-tools.ts; runtime/assistant-tools.ts | Response assembly, separate personal budget, memory corrections, remember/recall, CoS handoff | Verify real integrated response and delegated brief consumes corrected effective state |
| Episodic read projection | cli/src/intelligence/episodes; cli/src/evals/episodes | Rebuildable episode navigation; historical replay modes currently shadow-only | Reuse if additive; verify original-source lineage and erasure |
| Dream/feedback | cli/src/intelligence/dream; crew/self-improve.ts | Operational feedback/correction clusters, improvement evidence | Do not expand to subjective dreaming unless independently demonstrated useful |
| Council observation consumer | cli/src/council/council.ts | Librarian observations are passed to advisors rather than maintained as separate relationship truth | Cheap C ablation: isolated Librarian prompt plus observations against thin-L0 B |
| Policy mechanism | cli/src/intelligence/policies/policy-registry.ts; runtime/initiative/outcomes.ts | General registry is in-memory/unwired per December 3 capability matrix; narrow initiative threshold is active | Use current reversible feedback path; avoid broad unproved policy engine |
| Existing evaluation harnesses | cli/src/evals/system-one-replay.eval.ts; cli/scripts/eval-conversational-initiative.ts | Frozen predicate and synthetic initiative-routing tests, NOT generated full-turn response replay | Add side-effect-isolated cut-at-turn-N response replay and independent blinded scoring |

## The highest-risk concrete finding

There are at least TWO context assembly routes: cognition/context-compiler.ts composes current memory plus USER.md/TASTE.md/MEMORY.md, while runtime/turn-stages.ts builds a room context from USER.md and readMemoryEntries independently. One correct canonical correction is insufficient if the other path injects stale legacy text. Trace both through actual responders and all adapter surfaces before changing ownership.

Additional code-level concerns: MACHINE-derived MEMORY.md is separately writable; taste-generated skills have their own derived copies; the Investigator uses non-durable provenance labels; an episodic benchmark is not a complete behavioural replay. These are risk indications, not claims of measured production incidents.

## Ordered next execution

1. Confirm actual runtime call chains through conversation-responder, compileContext, gatherTurnKnowledge and mobile/LIVE/INVOKED adapters, including correction-before-answer.
2. Trace remember, a direct correction, a manual TASTE.md veto, and source erasure into each active prompt/tool/team brief. Record exact invalidation requirements.
3. Lock evaluation before candidate generation: 40–50 consented original-evidence baseline cases plus at least 36 eligible independently labelled turn-cut behaviour replays (12 each: unsolicited response, scoped preference, initiative/COS decision).
4. Score A=current, B=raw evidence+thin explicit L0, C=cheapest isolated Librarian observation candidate with builders blinded from independent reviewers. Apply the preregistered gate from the main mandate.
5. Fix known authority/provenance failures, ship source-scoped original-evidence retrieval and meaningful user-continuity behaviour, complete all-surface legacy cutover, erasure and post-merge/runtime validation. Do not declare any of those done from this inventory.

## Verification status

**Performed:** GitHub repository search, reading named source files, and source-backed inventory.  
**Not performed:** test execution, full runtime tracing, latency measurements, replay benchmarks, current user consent-state inspection, installed Core restart, Mac/mobile/LIVE smoke tests.

Source existence is not a guarantee a path executes in the live process. This inventory should be expanded with actual call-path and test receipts during implementation, not treated as a completed migration.

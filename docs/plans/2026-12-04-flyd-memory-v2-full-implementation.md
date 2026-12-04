# Flyd Memory 2.0 — Production convergence mandate (revised)

**Date:** 2026-12-04  
**Status:** Decided architecture and full-production delivery obligation. Supersedes the earlier version of this document, which over-specified extraction and improperly weakened the ability of evaluation to reject harmful layers. **Not a claim of implemented code.**  
**Product authority:** [Flyd Personal Intelligence PRD](../product/flyd-personal-intelligence-prd.md), [AGENTS.md](../../AGENTS.md), source-consent contracts and actual user approvals.  
**Living Intelligence:** [Roadmap](2026-12-03-flyd-living-intelligence-vision-and-roadmap.md).  
**Research:** [Hatchery, The bitter lesson for agent memory, 2 Dec 2026](https://hatchery.build/blog/the-bitter-lesson-for-agent-memory).  
**Owner:** Existing Flyd → COS → domain teams/FirstMate workflow. Librarian owns curation. No second memory agent/runtime.

## Decision: build the whole product, with the minimum machinery

**Ship one functioning memory experience that reliably recalls what happened, feels familiar in conversation, learns from explicit feedback, improves how Flyd and COS act, and remains consistent across every active surface.** This is a whole-product delivery requirement, not five separate experimental initiatives. The user will not accept a partial implementation that ends with a benchmark, an FTS search function, a shadow index or a roadmap for future relational work.

**Architecture:**
- **L2 — original evidence.** Existing governed, append-only event store, permitted retained original conversations, user-authored files and verifiable live-source pointers. Original source beats summaries; user-authored instructions beat machine inferences. The event store is canonical for derived knowledge, not a guarantee that an external world-state claim is still true.
- **L1 — navigational index.** FTS5, existing QMD when useful, sessions, original event windows, episodic pointers, trace links. Rebuildable, erasure-safe; never a second truth authority.
- **L0 — small living context.** A selected cache of explicit instructions, durable user-chosen facts, current personal/project constraints, and a *small* number of proven, context-specific working-style rules. It points back to evidence. It is relevant before the user formulates a recall query, particularly for voice/mobile, tone, initiative and delegation.
- **Closed-loop behavioural learning.** Corrections, counterexamples and verified outcomes change scoped behaviour, are reversible, and never become action grants. Use existing taste, Librarian, Curator, COS, initiative and policy mechanisms instead of building a new ontology or Dream system.

**Important exception to raw-log-first:** For human continuity, allow *selective* extraction of personally meaningful, user-signalled experiences and a small number of scoped interaction patterns. These must actually improve interaction before remaining in automatic L0. Do not turn every conversation into guessed future facts, autobiography, emotional interpretations, humour tags, or personality labels.

**No massive typed schema.** Minimum durable representation: \`claimId\`, \`statement\`, \`kind\` (explicit fact/instruction, observed episode, or candidate working rule), \`scope\`, \`sourceRefs\`, \`authority\` (user-authored vs directly observed vs inferred), \`temporalValidity\` when needed, \`status\` (active/challenged/retracted), \`sensitivity\`. Only add fields demonstrably required by a real reader or invariant. Do not ask an LLM to fabricate confidence calibration, counterexamples, detailed motives, latent emotional state or unsupported provenance.

## What Hatchery proves—and doesn't

Hatchery's tested raw-log agentic SQL/FTS5 retrieval generally beat or matched specialized memory systems on recall and preference-transfer tasks; dreaming wikis did not help the strongest models in one 40-episode SQL continual-learning benchmark (reported Opus 5.5 delta −0.011). The report's L0/L1/L2 design is a proposed architecture, *not a benchmarked production result*. It explicitly allows frequently used source-linked caches and episode indices.

Therefore:
- **Search by default when answering what happened, what changed, why, or what someone said.** Defer compression until the question when practical.
- **Cache context needed *before* any query** (direct preferences, boundaries, recurring working style) and high-utility frequently used facts, source-linked and small.
- **Extract personally meaningful moments selectively**, particularly when the user explicitly values them; never assume that writing more memory yields better human continuity.
- **Measure whether extra automatic extraction actually helps.** If it hurts, disable that layer and fulfil continuity through retrieval, explicit memory, scoped working rules and better context selection. Product scope is non-negotiable; any particular extraction technique is not.

Reject as strawman: comparing extraction against "raw logs with no cache." The primary comparison is **raw evidence search + thin L0 + existing explicit/taste memory**, not raw search without context.

## Baseline and decisive evaluation (must be done; not the product deliverable)

Before risky migrations, collect 40–50 *real, consented* representative Flyd questions and observed interactions, with fixed source cutoffs and independently verified answers/outcomes. Include:
1. historical decision and rationale;
2. changed/superseded facts and old-versus-current state;
3. rare personal details and significant moments;
4. a conversation where no explicit memory question was asked but tone, initiative or pushback should change;
5. context-specific design/implementation preferences and how they were corrected;
6. incorrect inference, explicit veto, loss of source consent and erasure;
7. interruption vs silence, escalation vs COS decision;
8. voice/mobile smaller-model paths and bounded latency.

First record baseline results **from the current deployed memory path**, not generated hypotheticals. Record answer correctness, original-evidence citation, wrong personal inferences, appropriate behavioural choices, repeated corrections, interruption mistakes, latency and token costs. Use independent source material; the existing \`cli/src/evals/episodes/seed.ts\` model-generated historical cases are supplementary only and can bias towards its episode-tree retrieval.

Run decision-making ablations on the *same tasks*:
- A: current Flyd;
- B: event search + original windows + thin explicit L0 (the principal competing architecture);
- C: B + selective personal/relational extraction and candidate behavioural adaptation;
- D: B + broader dreaming/consolidation **only if there's evidence of an unmet need**.

**Real stop/go gates apply to optional techniques.** If C or D is worse on correctness, supported personalisation, latency, privacy, or inappropriate familiarity, do not ship it as a production enhancement. Retract it and deliver the user-facing requirement with B, direct scoped rules, and verified outcome learning. Explicit source consent, action grants, and protected safety/privacy invariants are hard gates regardless of mean score.

**Do not misuse tests to stop at Slice 1.** Teams must still ship the entire requested **user-visible capability**—search, immediate correction, meaningful continuity, scoped COS briefs, behavioural adaptation, all-surface parity and full migration. Tests determine which *techniques* survive, not whether a core requirement can be omitted.

## Actual source ownership and concrete code targets

Existing code is not an empty shell; do not rewrite it. Verify current imports/callers at execution time.

| Current source | Required production change |
| --- | --- |
| \`cli/src/intelligence/event-store.ts\` | Keep SQLite WAL spine and source erasure; improve \`searchConversations()\` (currently LIKE/OR/newest first) with consented indexed search, session filters, chronological windows and trace refs. No arbitrary model SQL on private data. |
| \`cli/src/lib/brain-retrieval.ts\`, \`cli/src/lib/qmd.ts\`, \`cli/src/cognition/memory.ts\` | Retain QMD where valuable, combine canonical event evidence and current world state through one effective memory read contract; remove redundant paths after cutover. |
| \`cli/src/intelligence/episodes/\` | Reuse existing deterministic episode summaries as searchable pointers, source-linked and optionally query drilled; no forever-shadow-only duplicate. |
| \`cli/src/council/investigator.ts\` | Replace ephemeral \`investigator:e1\`-style source labels with stable original references. Its prompt currently prohibits noting how the user talks to Flyd: permit tightly scoped, evidence-backed working observations, not broad psychological deductions. |
| \`cli/src/council/librarian.ts\`, \`cli/src/council/memory-store.ts\` | Stop independent machine-derived MEMORY.md claims outranking canonical corrections; preserve user edits. 30/60-day aging must not erase meaningful explicit/signalled personal significance. |
| \`cli/src/council/taste.ts\` and taste-skills | Keep authored edits, veto/"Not me", cross-project scope and exports. Link only accepted scoped rules to evidence so stale skills cannot contradict current user corrections. |
| \`cli/src/cognition/curator/content-learning.ts\` | Default to conservative source-linked conversation learning; do **not** per-turn extract a giant set of user traits. |
| \`cli/src/runtime/room-context.ts\`, \`cli/src/cognition/context-compiler.ts\`, \`cli/src/runtime/conversation-responder.ts\` | Select the same lean L0 and task-relevant L1 evidence; resolve known canonical/legacy contradictions *before* prompt construction. |
| \`cli/src/intelligence/dream/\` | Keep deterministic existing operational learning unless measured benefit justifies human-meaning consolidation. Do not expand it into constant speculative summary writing. |
| \`cli/src/crew/self-improve.ts\`, \`cli/src/intelligence/policies/policy-registry.ts\`, \`cli/src/runtime/initiative/\` | Make narrow behaviour corrections feed real runtime policy/brief choices. The December 3 matrix calls the general PolicyRegistry unwired; do not assume it's active. |
| \`cli/src/runtime/personal-tools.ts\`, \`cli/src/runtime/assistant-tools.ts\`, CoS handoff | Expose intuitive remember/recall/correct/why-explanation paths and minimal task-relevant worker briefs, with actual source and permission scope. |
| \`docs/product/flyd-knowledge-repair.md\` | Existing implemented scoped corrections cover only four scalar project properties. Extend the *effective read and correction semantics* to personal/working instructions without blanket rewriting. |

**Authorship and consent:** An assertion that "all memory writes need human approval" must be grounded in an active governing rule or configuration, not assumed from a conversational guess. The current PRD distinguishes permitted, source-consented observations from authorised side effects, and the existing knowledge repair explicitly writes eligible user corrections without a new approval dialog. **Do not override a real approval rule if it exists.** Inferred hypotheses are not user-confirmed directives and may never grant access, source collection or action authority. Respect source-specific LEARN contracts and explicit user-authored precedence. Human confirmation is required where the actual existing rules demand it; do not create a new blanket approval queue.

## Complete implementation sequence (production, not "five studies")

### 1. Fix authority and baseline **before broad new writes**

- Map all active conversation, Mac, LIVE, mobile, agenda, CoS, QMD, journal, USER.md, MEMORY.md, TASTE.md and generated skill writers/readers.
- Establish baseline and consented data fixtures; inspect real-world failure cases before selecting indices or scopes.
- Fix correctness defects now: stale independent curated text overriding direct corrections, unsupported investigator source labels, unowned derived text re-entering current context. Ensure one immediate current correction reaches the next answer even after restart.
- Preserve direct user edits to USER/TASTE, original history and source-specific consent. Record reversible migration manifests.

**Done:** the ordinary read path and all actively injected prompts honor accepted corrections, explicit user edits and erasure while historical evidence remains reconstructable.

### 2. Ship original-evidence investigation into Flyd's real surfaces

- Add local source-scoped FTS5 for eligible original event content plus sessions list/search, event windows, and decision→action→outcome trace, using existing SQLite and episodic pointers. The index is a removable/rebuildable view with erasure and retention cleanup.
- Add bounded iterative queries through existing recall tools and \`queryMemory()\`; optimize for quick path first, full search for ambiguous historical why/how. No unrestricted private-data SQL exposed to models.
- Wire Flyd chat, invoked text/voice, LIVE, mobile and CoS historical lookup to the same effective contract, respecting each capability ceiling and egress policy.
- Contrast with QMD and current memory; keep channels only if they add measurable value.

**Done:** a real multi-session decision question gets original-source support, distinguishes historical/current/unknown outcomes, survives restart and respects permissions.

### 3. Ship lean personal presence and closed-loop relationship adaptation

- Build one small, source-linked L0 from explicit USER.md/TASTE.md, consented user "remember this", important live constraints and proven scoped working rules. Make its invalidation deterministic on new relevant evidence, correction, veto, revocation and erasure.
- Add selective significance extraction for moments *the user actually signalled matter*, and tightly scoped pattern candidates for repeated corrections. Never generalize broad personality, psychological motive, emotional state or autobiographical story from weak evidence.
- Make direct preferences and corrections effective immediately on the next applicable turn. For broader learned patterns, use source evidence and real behavioural comparisons. If automatic extraction degrades quality, use retrieved evidence and direct scoped rules instead of forcing its promotion.
- Wire the selected L0 to actual conversation, voice/mobile context selection, proactive attention policy, CoS briefing and relevant specialists. Supply minimum required context, not raw private history.
- Maintain a natural "that's not me / that was a phase / why do you remember that?" repair path without a memory dashboard or user administration overhead.

**Done:** Flyd remembers a rarely mentioned personally meaningful experience, uses a contextual preference without overgeneralizing, changes its behaviour after a relevant correction, and lets the user reverse a mistaken inference. COS's next related task is briefed accordingly.

### 4. Converge migration, delete duplicated authority, verify live installation

- Migrate only permitted and warranted knowledge from legacy stores; preserve authored files and vetoes, reconcile machine-derived MEMORY.md/TASTE references into canonical effective reads, then turn off independent machine-authority writers and stale direct prompt injectors. Do not silently overwrite user-authored edits.
- Keep episodic pointers and dream processing *only in forms that help or already serve a verified existing consumer*. No permanent shadow/dual brain.
- Verify erasure propagates through original retained payload where applicable, SQLite FTS, QMD indexes, L0 cache, episodic materialization, memory exports, generated skills, snapshots, resumable jobs and CoS briefs. Rebuild from surviving evidence and check no resurrection.
- Run \`npm run lint\`, focused unit/integration suites, \`npm run build\`, full \`npm test\` for cross-cutting changes, relevant native tests, and *post-merge/pull tests on main* per AGENTS.md. Rebuild/restart the installed Core and test real chat, mobile and LIVE flows where available.
- Report actual commit IDs, tests, integrated tree, installed process version, source-gate limitations and unverified device/provider conditions. A merged repo file isn't a deployed feature.

**Done:** every active runtime surface uses the same effective memory authority; no stale legacy copy can override a correction; observed product behaviour is improved with bounded latency and protected consent; release verification receipts exist.

## Product acceptance (all required; an optional technique may be rejected)

- [ ] Original-evidence retrieval across sessions with truthful temporal reasoning and source links.
- [ ] Lean, useful, consented L0 selected before interaction, with significance not reduced to arbitrary 30-day freshness.
- [ ] Direct correction, explicit memory, contextual preference and veto respected next turn, across restarts.
- [ ] Meaningful shared personal continuity demonstrated in real conversation without invented autobiography or faux intimacy.
- [ ] Proven feedback improves Flyd's tone, initiative/delegation or choice of response; no blanket mind-reading.
- [ ] COS and specialists receive minimal, up-to-date, permitted context and do not leak unrelated personal information.
- [ ] Authored USER/TASTE edits retained and no duplicate machine-derived truth overrides them.
- [ ] Live-source truth is rechecked; a logged assistant promise is not a verified completed action.
- [ ] LEARN/PRESENT separation, privacy, erasure, and non-resurrection proven across caches/indexes/exports.
- [ ] No speculative extraction layer remains active when controlled evaluation shows net harm.
- [ ] Full integration on main, post-merge tests, build and installed-runtime smoke verified or precise blockers reported.

## Instruction to Claude and CoS

**Do not rewrite this plan into "ship FTS5 and maybe some relational memory later."** The requested product is a trusted personal agent that remembers and learns how to work with the user; that outcome must ship end to end.

**Also do not force a complex extractor to ship merely because a plan demanded it.** Keep the L0 thin; make evidence retrieval excellent; use selective, permission-grounded memory of meaningful human experiences; generalize working rules only when experience supports them. A failed ablation must kill or narrow an unnecessary *mechanism*. It must not become an excuse to abandon conversational continuity or behavioural adaptation.

Act autonomously on internal engineering choices within the existing authority grants. Ask the user only for genuinely required personal/high-impact authority or consent, and never silently migrate/erase private original data in violation of existing rules.

**The standard:** It is finished only when the user can talk to Flyd in everyday life, across active surfaces, and genuinely experience accurate recollection, familiar context, correction without repetition, and better delegated decisions—with no extra UI or memory administration. An eval file or shadow projector is not completion.

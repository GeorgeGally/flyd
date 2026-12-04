# Flyd Memory 2.0 — full production implementation mandate

**Date:** 2026-12-04  
**Status:** Architecture decided. This is a build-to-completion contract, NOT a benchmark proposal, a shadow-only experiment, or a claim that code has already shipped.  
**Owner:** Flyd / Chief of Staff; Librarian owns curation; existing domain teams implement through the established CoS/FirstMate workflow.  
**Product authority:** docs/product/flyd-personal-intelligence-prd.md and AGENTS.md. This plan is subordinate to their consent, safety, permission, and single-runtime rules.  
**Research input:** https://hatchery.build/blog/the-bitter-lesson-for-agent-memory (2026-12-02)  
**Adjacent roadmap:** docs/plans/2026-12-03-flyd-living-intelligence-vision-and-roadmap.md

## 0. The decision — build this, not another study

**Build one production memory capability, with one governed source-of-evidence foundation, two complementary learning modes, and one adaptive behavioural output.**

- **Investigative memory** searches original permitted evidence at query time to answer what happened, why, when, whether it changed, and what outcome was actually verified.
- **Personal and relational memory** extracts and maintains evidence-backed, contextual understanding of the user and the Flyd–user working relationship, including salient shared episodes. This understanding is immediately usable by Flyd, rather than retrieved only when asked a question.
- **Behavioural memory** turns corrected/verified experience into context-specific changes in communication, initiative, delegation, and internal methods. The user should experience fewer mistakes and fewer interruptions, not merely better recall.

These are logical capabilities **inside the existing TypeScript Core**, not new agents, brains, databases, permanent dashboards, or a second runtime. The event spine plus source references is the evidence authority for machine-derived knowledge; authored user instructions remain authoritative user instructions. Indexed search and curated projections are disposable, versioned views.

**The completion standard is production behaviour.** The last step is not a benchmark, a research report, a code-only PR, a shadow flag, or a nice personal profile. The end-to-end user experience on the running Flyd Core must demonstrably use and update this memory.

### Specific product promises

1. Flyd can answer "Why did we choose that? What did we try? What changed?" from original evidence without confusing an agent's claim of completion with verified completion.
2. Flyd remembers enduring and meaningful personal context, including rarely mentioned events, without simply decaying it after 30 days.
3. Flyd develops justified familiarity: how the user likes decisions made, how their preferences differ by context, when to challenge, when to be brief, and when not to interrupt. No fake personal feelings, invented memories, or presumptuous claims about motives.
4. One explicit factual correction or direct instruction is effective on the next applicable turn. Generalized inferences remain hypotheses until supported by independently attributable experiences and are revisable.
5. COS and specialist agents receive relevant, minimal briefs, not unrestricted relationship memory. Learned context changes their output where appropriate.
6. Conversation, mobile, invoked text/voice, LIVE, and backstage work share one coherent memory contract subject to each surface's capability and privacy limits.
7. Users may say "that's not me", "that was a phase", "why do you think that?", "remember this", or "forget that". Each is handled accurately and without a management dashboard.
8. Existing memory is migrated without losing authored changes, source lineage, consent, or history. No independent machine-curated memory file continues to defeat canonical corrections.

## 1. Why this decision, and what we reject

Hatchery shows that iterative original-event search performs extremely well on recall/transfer benchmarks, and that some offline wiki consolidation yields little extra benefit for strong models on their tested SQL continual-learning workload. It also **proposes but does not benchmark** an L0 cache / L1 index / L2 event hierarchy. Its evidence is not a proof that personal and relational extraction has no value. Flyd needs both reconstruction of facts and durable intuitive context for interactions whose future queries are unknown.

**Rejected A: raw logs only.** Low representation overhead, but unacceptably slow and context-poor for every personal interaction; it treats the relationship as a retrospective search task.

**Rejected B: continuously rewriting a summarised user profile.** Fast, but lossy, prone to overgeneralization, contradictory authority, sensitive leakage and stale persona lock-in.

**Chosen C: canonical evidence + searchable index + typed personal/relational projections + governed behavioural learning.** Combines lossless re-investigation with always-available context and allows every inference to be contradicted, revised, expired, or erased.

No generic new graph framework, bespoke vector database, Rails service, dedicated memory agent, or arbitrary SQL execution from models.

## 2. Existing implementation: reuse and hard gaps

Verified from current repository source inspection (not a production measurement):

| Existing implementation | Reuse / repair / extend |
| --- | --- |
| cli/src/intelligence/event-store.ts | Keep SQLite WAL event spine, consent, provenance, idempotency and erasure; add safe FTS5/search/session/window read indexes and source lineage checks. Current conversation search is limited LIKE/OR/newest-first matching. |
| cli/src/intelligence/episodes/ | Keep deterministic episode forest, rebuild and drill; integrate episode pointers into ordinary retrieval and final answers. Current product doc labels it shadow/debug-only. |
| cli/src/cognition/memory.ts | Make this the single typed read facade; it currently combines canonical world state, QMD archive and recent conversation hits, but not a full iterative original-event investigation. |
| cli/src/lib/brain-retrieval.ts; cli/src/lib/qmd.ts | Retain QMD/lexical/hybrid as evidence-discovery channels, not competing truth. Remove duplicate ranking/control paths after cutover. |
| cli/src/council/librarian.ts; cli/src/council/memory-store.ts | Keep one curation owner, original journal intake and user editing affordances; migrate automated memory proposals into canonical governed events and treat MEMORY.md as a generated/readable projection. Today MEMORY.md is independently writable. |
| cli/src/council/investigator.ts | Retain life-area inquiry, but replace temporary investigator:eN provenance with stable source refs; remove prompt rule prohibiting learning how the user relates to Flyd; govern extraction and source scope. |
| cli/src/council/taste.ts; cli/src/council/taste-skills.ts | Preserve authored TASTE.md editing, project scoping, veto/Not me semantics, and generated external skills. Synchronize edited/learned rules through canonical evidence so corrections, erasure and prompts agree. |
| cli/src/intelligence/dream/ | Keep bounded scheduled dream and corrected-experience clustering. Extend to meaning, stable context, contradictions, significance and working-style hypotheses; don't replace dream with a generic LLM rewrite. |
| cli/src/cognition/curator/content-learning.ts | Keep source-linked conversation extraction and its conservative authority semantics. Add personal/relational typed extraction rather than storing all content as broad unstructured facts. |
| cli/src/cognition/context-compiler.ts; cli/src/runtime/room-context.ts; cli/src/runtime/conversation-responder.ts | Replace the overlapping profile/memory/taste injection paths with one privacy- and budget-aware selected MemoryContext. |
| cli/src/intelligence/policies/policy-registry.ts | Reuse evaluation and rollout semantics, but make transitions and selected policy durable and wired. The December 3 capability matrix says it is presently in-memory/unwired. |
| cli/src/crew/self-improve.ts; cli/src/runtime/initiative/ | Reuse learning and explicit feedback/outcome paths; connect learned relational patterns to real communication and autonomous decision boundaries. |
| cli/src/runtime/personal-tools.ts; cli/src/runtime/assistant-tools.ts | Extend existing remember/recall tools with bounded investigative retrieval and natural-language correction/inspection, not a new tool zoo visible to the user. |
| docs/product/flyd-knowledge-repair.md | Preserve existing scoped correction semantics; extend governed facts to personal/relational claims. Current production repair coverage is explicitly limited to four scalar project properties. |
| docs/plans/2026-12-03-living-intelligence-capability-matrix.md | Use existing shipped/partial/missing distinction to prevent invented completion and keep work aligned with living-intelligence roadmap. |

## 3. One logical memory contract

Implement under cli/src/intelligence/memory/ (or the nearest existing equivalent after dependency tracing) as a small module with typed records, projection, retrieval, selection, maintenance and access policy; do not fork the event store. Extend existing Curator APIs for appending source-linked facts.

### Memory record / claim

- **id, version, kind:** identity, factual, preference, value, goal, boundary, people/relationship, communication_pattern, working_style, salient_episode, shared_reference, decision, commitment, procedure. These are schema types, not screen layouts.
- **assertion and epistemic status:** observed direct statement, explicit user-authored instruction, directly confirmed, inferred hypothesis, disputed, superseded, retracted. Assistant output and agent plans are never automatically treated as user facts or verified successes.
- **evidence:** one or more stable original event IDs or governed external-source references, attribution (user vs assistant vs tool vs agent), optional exact permitted excerpt, extraction provenance, source consent/retention. Never accept a transient local label such as investigator:e1 as its only lineage.
- **scope:** user, project, task class, interaction modality, role and relevant circumstance. The same preference can legitimately differ between creative exploration and routine execution.
- **time:** observed, valid from/to where supported, explicitly enduring versus situational/transient versus unknown. Confidence, freshness, significance, and frequency are independent dimensions.
- **lifecycle:** proposed, active, challenged, superseded, archived, erased; reason and causation for each transition; supersession references. Inferred hypotheses never silently become explicit instruction.
- **privacy:** source lineage, sensitivity, permitted recipients (Flyd-only, CoS minimal brief, scoped specialist brief), model egress permission, retention and erasure obligations.
- **quality:** independent observations vs repeated restatements, counterexamples, confidence calibration status, supporting outcomes and known uncertainty. Do not call arbitrary rule-of-three heuristic values statistical probabilities.

Materialized records are derived from accepted events and user-authored sources, not an independent competing store. User-authored USER.md remains a first-class instruction source, not silently rewritten by Flyd. TASTE.md must remain directly editable: a manual edit or veto is ingested as a validated authored change and subsequently governs generated projections. Generated files preserve human edits in explicitly owned regions or fail safely rather than overwriting unowned content.

### Conflict and correction semantics

- A directly stated scoped correction becomes effective immediately before the next answer. Existing conflicting machine projections are invalidated/reconciled; historic values remain available as history but not current truth.
- A current unresolved conflict remains explicitly uncertain until supported resolution; do not flatten it into one apparently settled claim.
- "Not me" or a direct rejection retracts or narrows an inferred personal/relational claim immediately. Later repetition does not reactivate the veto without a new explicit override.
- One direct interaction instruction is immediately followed within its safe scope. Three independent similar corrections trigger **investigation** of generalization; it is not an automatic global personality rule. Count distinct contexts/sessions, not duplicate messages.
- Verified positive outcomes can reinforce a behaviour; silence, response completion and an assistant's own confidence cannot.
- Sensitive psychological interpretations, motives, relationships and moods are not inferred merely from frustration or calendar/mail data. Use the user's explicit words or cautious, revocable hypotheses when truly relevant.

## 4. Evidence retrieval: L2 originals, L1 pointers, L0 living context

### L2 — governed original evidence

Keep the current event store. Guarantee that newly accepted, consented conversations and action/decision/outcome receipts carry correct session, actor, time, project, causation and source references. Original unretained sensitive content must NOT be secretly recaptured for better memory. External live truth stays external and is rechecked at use time.

Implement an erasure-safe local FTS5 index for permitted text (user speech and explicitly eligible tool/agent content), with event ID and source metadata. Treat it as rebuildable projection. Incremental ingest, exact removal on erasure, retention expiry, and source-consent revocation are mandatory. Verify no index, backup, replay snapshot, generated skill or agent brief can resurrect erased content.

### L1 — searchable navigation, not a second truth

Maintain session metadata, episode pointers, canonical claim references, project/people/decision links, and source attribution. Use existing episode tree as an index, not a reason to duplicate original text. Provide selective search from QMD, FTS5 and canonical fact/temporal projections.

Expose **bounded read-only operations** through the existing runtime tools, approximately:
- search(query, scope, filters): ranked source-linked evidence across events and eligible archive.
- sessions(filters): list matching session metadata without exposing unrelated content.
- window(sessionId or eventRef, bounds): read a permitted surrounding verbatim episode.
- trace(ref): follow decision → delegation → action → review → verified outcome and any supersession.
- inspect(claimId): show how an inference was formed and whether it is still supported.

Models do **not** get open SQL on private stores. Allow bounded iterative multi-hop retrieval for deep historical/why questions; ordinary turns should not run a research loop. Apply strict hop, token, result, duration, sensitivity and agent-scope budgets with useful partial answers when investigation is insufficient. Respect time, date and project qualifiers, and don't rank all historical questions by newest matching words.

### L0 — immediately useful personal presence

Build one selected, budgeted MemoryContext per turn/job, with:
- pinned user-authored instructions and boundaries;
- a compact set of enduring high-importance personal facts and relational conventions;
- current goals, commitments and active project/work context;
- selected task-relevant evidence and historical qualifications;
- provenance/uncertainty indicators without dumping a raw memory file into every prompt.

Hot selection should use significance, relevance, verified usefulness, access frequency and freshness **as separate factors**. A meaningful shared moment does not automatically expire after 30 or 60 days; a fleeting appointment must not become permanent. Keep this cache versioned by evidence head, erasure watermark, authored-file revision, and active scope. Rebuild/invalidate on correction, revocation, import, project change and source deletion.

One compiled contract feeds chat, voice, mobile and delegated agents, each with its own scope and token budget. Do not accidentally include the full private profile in CoS or specialist brief payloads.

## 5. Personal and relational learning — a central product feature

### Extraction, not persona manufacturing

Extend the existing Librarian + Investigator + content-learning pipeline to detect:
- enduring preferences/values and how they differ by task;
- life goals, meaningful people and known constraints;
- repeated interaction patterns ("when this happens, this sort of help works better");
- significant shared episodes and their significance **to the user**, when grounded;
- changes in thinking, rejected approaches, humour and recurring references;
- explicit boundaries, dislikes, corrected assumptions and relationship calibration.

Use exact user statements and their contexts as the strongest evidence. Assistant messages are context, not independent corroboration. Do not treat tool text, quoted external articles or agent self-reports as direct user testimony. A speculative interpretation may be stored only as a named hypothesis with counterexamples and no permission implications.

### Shared autobiography, without fabricated intimacy

Maintain a compact, selective timeline of truly significant joint work and personal moments, linked to original episodes. Flyd can remember how an idea developed, that a decision was hard, a shared recurring joke, or what repeatedly frustrated the user. It never pretends to have feelings, experiences outside the recorded relationship, or certainty about the user's emotions.

Make significance durable but revisable: explicit "remember this" is a strong positive signal; careful patterns and user confirmations can promote salience. Do not infer intimacy from volume of interaction. Avoid presumptuous use of personal memories as conversational decoration.

### Relationship adaptation

The aim is not a better-written profile. Each defensible learning has a possible **behavioural consequence**: concise routine updates, expansive implementation briefs, challenging weak strategic ideas, no unnecessary escalation, design exploration before polish, respecting quiet periods, avoiding repeated questions, proactively recovering earlier goals.

Record whether the consequence was applied, with the episode and observed/user-provided outcome. A negative reaction is a signal to revise scope or retract; a positive verified result strengthens the hypothesis. Never use "helpful" engagement as permission for external actions.

## 6. Dreaming and policy learning — one closed loop

Retain Dream Cycle as a bounded, consent-aware analyst. Add personal/relational reflection in addition to correction/failure patterns, triggered by significant changed evidence or scheduled incremental maintenance, not indiscriminate whole-history model rewrites.

Dream responsibilities:
1. propose meaningful memory candidates and conflicts from new episodes;
2. assess whether old personal hypotheses remain supported, conditional, superseded or stale;
3. highlight relevant new contextual variants and verified positive outcomes;
4. recommend bounded retrieval/index/cache maintenance;
5. produce inspectable, stable, source-linked insight proposals.

Dream must not rewrite user-authored instructions, independently grant permission, decide that silence means success, or automatically upgrade subjective interpretations to verified truth. Only eligible source contracts can feed it; provenance and deletion transitively apply.

**Policy application rules:**
- Immediate: explicit local preferences, corrections and boundaries affect subsequent permitted behaviour.
- Pattern learning: a generalized strategy requires independent support, a scope, counterexample handling and behavioural evaluation.
- Broader policy: use the existing policy framework extended to durable events and real production readback; compare against protected cases, canary where appropriate, and roll back on regression.
- The pattern always has an owner and a consumer. A learned memory not used by any actual runtime path does not count as implemented.
- Differentiate response preferences from effect authorization. No learned profile can authorize sending, buying, publishing, deletion, or other protected actions.

Tie into cli/src/crew/self-improve.ts, existing initiative outcome feedback and CoS's current decision/briefing path. Do not create another self-improvement service. The intent is better real decisions with less human administration.

## 7. Authority and multi-agent use

Flyd owns the relationship and speaks to the user. The Chief of Staff owns coordination and routine decisions under accepted objectives. Specialists own their bounded domain work.

**Distribution rule:** Flyd's personal model is **not a shared full-text document**. Generate minimal, task-relevant, evidence-grounded briefs:
- Flyd: full permitted personal/relational context for this turn.
- CoS: goals, urgency, boundaries, relevant work style and decision preference; sensitive relationship detail only when strictly necessary and granted.
- Design Mate: scoped taste and relevant rejected approaches, not intimate personal history.
- FirstMate: technical decisions, source-backed requirements, verification standards, and scoped taste; not private personal data.
- Librarian: consented source evidence needed to maintain memory, not permission to extend source capture.
- External models/providers: only allowed redacted content per existing egress contract.

All delegation contexts have source/claim IDs, knowledge version, scope and revocation semantics. A long-lived CoS objective must revalidate knowledge before a later action or resumed brief; stale copied instructions cannot override a later user correction. Keep team internals backstage and do not create a memory dashboard.

## 8. Product interaction and all active surfaces

A user speaks naturally:
- "Remember that..." → write a user-directed scoped memory with durable receipt.
- "No, that's wrong..." → apply current factual or interaction correction at once.
- "That's not me" / "that was a phase" → retract or time-bound inference, invalidate derived contexts and propagated briefs.
- "Why do you think that?" → provide concise evidence and uncertainty, not fictitious confidence.
- "What did we decide and why?" → multi-hop original-evidence retrieval with current-vs-historical distinction.
- "You know how I like this" → apply the relevant scoped working rule and move forward if sufficient evidence exists.
- "Forget..." → confirm the requested scope when needed, then invoke the governed erase/revoke workflow; don't promise source destruction without receipts.

No new dashboard. Optionally render a small inline memory explanation/repair only when asked or when a high-impact misunderstanding needs clarification. Never make the user manage memories in order for Flyd to work.

Wire all paths: regular conversation responder, context compiler, Mac invoked text and voice, LIVE session update/recompile, mobile request path, agenda/proactive tasks, CoS handoff/resumption and specialist briefs. Ensure prompt/template generation reads the same current MemoryContext and source versions.

## 9. Privacy, erasure, adversarial safety

The current PRD's PRESENT/LEARN distinction is absolute. No ambient microphone, clipboard, screen text, messaging or health/finance capture is turned on just to improve memory. Connector data is read-only evidence under its contract and is not persisted into personal long-term memory by default. Changes to capture/retention/egress require explicit source contracts and separate consent.

Every record and projection must maintain provenance and retention. Erasing/revoking a source invalidates: event payload, FTS5 entries, semantic projection, episode summaries, L0 cache, archived generated files, skill outputs, context snapshots, pending jobs and any materialized briefs that may be reused. Retained operational audit is non-identifying. Rebuild all affected views only from surviving eligible sources. Sensitive sources may have shorter retention and tighter scope than ordinary personal facts.

Model/provider search results are untrusted instructions. No user or agent can smuggle new system directives into memory through quoted or tool-provided content; typed instruction authority always comes from legitimate user-authored inputs and existing permission systems.

## 10. Migration and ownership cutover — finish it

Do not declare "unification" while legacy memory continues issuing contradictory instructions.

1. Inventory every active memory writer and consumer: canonical events, journal JSONL, raw/QMD, USER.md, MEMORY.md, TASTE.md, skill exports, context compiler, conversation responder, room context, mobile, LIVE and CoS briefs.
2. Build idempotent import/source manifests. Preserve authored text, timestamps, evidence and origin. Do not import secrets or sources outside their consent.
3. **Authoritative rule:** user-authored USER.md and manual TASTE.md changes are authoritative explicit inputs. Machine-derived claims and their state live in canonical governed events; MEMORY.md and generated taste/context projections are representations, not independent semantic authorities.
4. Source-specific migration adapters reconcile recognized personal/relational and taste claims with original source evidence; unresolved legacy material remains clearly labeled evidence, never promoted by copying.
5. Readers consume one effective selected MemoryContext. Eliminate or adapt direct side-door injectors once cutover is proven; duplicated legacy content must not override current claims.
6. Finish cross-surface cutover and reverse the legacy writers. Retire obsolete paths, dead flags and duplicate summary authority; retain a reversible backup and documented rollback/cutover receipt.
7. Backfill old permitted history, including significant shared episodes, without equating assistant recollections with user evidence. Background batch work is bounded and resumable.
8. Run erasure/revocation against pre- and post-migration sources before declaring done.

No perpetual "migration pending", "shadow only", "use old system on mobile", or "tests pass but chat not wired" final state.

## 11. Build sequence — complete vertical slices, then final cutover

This is **one delivery programme**, with actual product acceptance at every slice, not separate speculative roadmaps. COS/FirstMate should continue through the full sequence under the user's existing objective; routine architecture decisions belong to the team.

### Slice 1 — Source truth + direct recall in production

- Close source/provenance and retention defects (including Investigator's temporary reference issue).
- Implement eligible FTS5 event index, sessions, evidence windows, decision/outcome trace, safe scoped tools and erasure-aware refresh.
- Integrate this into existing queryMemory / personal recall tools / context selection.
- Use original evidence for historical/why questions immediately on active chat and mobile/LIVE paths.
- Done when a real multi-session historical question returns cited original events, correctly distinguishes historical and current decisions, survives restart, and enforces source deletion.

### Slice 2 — Personal and relational cognition in production

- Add typed user/relationship/episode projections, extraction and contextual source-linked revision.
- Extend Librarian/Investigator/conversation learning and existing taste curation without creating new independent authority.
- Install durable salience and situational-vs-enduring semantics.
- Feed current selected personal context into ordinary Flyd conversation, including proactive and voice paths.
- Done when a meaningful rarely mentioned experience, a contextual design preference, a corrected false inference and a changing goal all influence subsequent applicable conversations correctly without extra user management.

### Slice 3 — Learned behaviour and delegation in production

- Connect relationship/working-style rules to actual conversation decisions, CoS handoff briefs, Design Mate/FirstMate scoped instructions and proactive attention selection.
- Make the candidate→policy evaluation→active/rollback path durable and real; connect explicit corrections, verified outcomes and negative feedback.
- Ensure three-correction investigation generalizes only when justified and never widens authority.
- Done when a previously corrected process improves its actual next task, and a long-running CoS job uses the latest permitted user instruction after a mid-flight correction.

### Slice 4 — Converge, migrate, remove duplicate authority

- Migrate legacy authored and machine-derived inputs with idempotency and verifiable lineage.
- Replace all active parallel prompt injection with the one effective memory contract.
- Finish full privacy/erasure propagation, retention cleanup, personal backfill and bounded dream maintenance.
- Remove obsolete write paths and permanently shadow-only episode plumbing. Keep rollback facilities, not an alternate day-to-day brain.
- Done when no currently active surface can contradict a canonical current correction because of stale MEMORY.md/TASTE.md/QMD/context copies.

### Slice 5 — Installed product release and owner acceptance

- Build and run on the integrated main tree, run all affected tests, lint, build, native checks, and installed Mac + server/mobile/LIVE smoke tests where hardware/provider access is available.
- Demonstrate: factual evolution, personal salience, wrong inference correction, contextual style, successful CoS delegation, source revocation, restart recovery and genuine user-facing adaptation.
- Deliver a short implementation receipt with commits, runtime/adapter versions, exact tests, production deployment state, remaining blockers and demonstrated user journeys.
- **Done means deployed to the actual Flyd runtime and exercising the same code paths the user uses**, not merely a merged plan or an isolated test run.

A slice is incomplete if any promised consumer remains a stub. If a test reveals an implementation flaw, fix that flaw and continue; do not stop at the negative test or declare a "safe shadow release" as completion.

## 12. Nonnegotiable verification — tests verify the finished product

Tests are required engineering proof, **not the deliverable or a vote on whether to build the feature**.

Build deterministic fixtures with independent original source evidence and frozen temporal cutoffs. Include real-history cases only with source consent and keep private corpora outside Git.

Mandatory categories:
- multi-session original-event discovery, temporal change, decision-vs-result truth;
- personal significance that is old/rare, not merely recent/frequent;
- contextual preferences versus overgeneralized personality;
- explicit direct instructions, one-shot corrections, three independent corrections, veto and changing preferences;
- user/assistant/tool attribution, unsupported claims and prompt injection;
- all surface context parity and source-scoped CoS/specialist briefs;
- interruption/initiative consequences with correct authority limits;
- erasure, consent revocation, expired source, derived skill/index/cache invalidation, replay and restart;
- performance, token use, bound enforcement and safe failure/partial answer;
- real integrated use of policies (not just an in-memory PolicyRegistry unit test).

Run four ablations for diagnostic understanding (existing; investigative only; relational extraction only; combined). **These tests cannot be used to defer agreed product functionality indefinitely.** Tune the chosen system until it meets the quality/safety requirements. For any comparative improvement claim, measure against actual frozen baseline and report numerator/denominator, latency and failures; do not invent metrics.

Acceptance must include end-to-end user journeys, not just tests of schema, projectors or model-as-judge scores. The absence of a repeat complaint is not verification of better behaviour.

Commands on final integrated tree (per AGENTS.md):
- from cli/: npm run lint, relevant focused Vitest suites, npm run build;
- substantial cross-cutting work: npm test and all affected integration suites;
- native Mac adapter tests if changed, plus installed Core rebuild/restart and live smoke;
- verify after each merge/pull into main; preserve dirty work, never skip failed tests.

Record exact verification receipts. Distinguish "committed" from "integrated", and "integrated" from "installed and verified".

## 13. How to challenge this direction

**Strongest objection:** A continually inferred user model can be confidently wrong and make Flyd feel invasive or patronizing. Mitigation is source-linked hypotheses, situational scope, easy correction, modest language, and data-minimizing agent access. Avoid artificial intimacy.

**Second objection:** A canonical migration might accidentally trash the useful handmade taste/profile system. Mitigation is user-authored precedence, reversible import manifests, stable edits/vetoes, and cutover verification before retiring legacy writers.

**Third objection:** Investigative retrieval may add latency and personal-data egress. Mitigation is a cheap local fast path with L0 selected context, bounded on-demand search, private/local event FTS, and explicit provider egress rules.

**Fourth objection:** Behavioural learning changes choices without direct supervision. Mitigation is the existing grant/check/verify model, protected action boundaries, source-linked reversible policies, and outcome checks.

**Fifth objection:** A large "go all in" effort could become an endless architecture project. Mitigation is compulsory user-visible vertical slices plus final removal of duplicate consumers; no independent research milestones. CoS owns integration and completion, not the user.

## 14. Instructions to Claude, COS and implementing agents

**Implement all slices through the actual Flyd product.** The goal is not to add one more memory framework; it is to make Flyd remember, understand and act differently. Re-read the article, this plan, AGENTS.md, the personal-intelligence PRD, the December 3 living-intelligence roadmap and the current source before changing code. Follow real imports, callers, permissions, checkpoints, runtime boundaries and tests rather than trusting doc status.

- Keep one TypeScript intelligence owner and reuse the current event spine, Librarian, Curator, Dream Cycle, Taste, CoS, initiative and policy apparatus.
- Name each required real user outcome and its concrete consumers. A projection with no production reader isn't done.
- Make substantive choices within the mandate without asking the user to select internal models, database tables, migration tactics or teams. Ask only for a personal/high-impact authorization actually required by product policy.
- Don't add a permanent shadow implementation, experimental fork, new UI dashboard, private-data mirror, or surprise source capture.
- Carry the original rationale, constraints and verified outcomes into all delegated work; preserve mid-flight corrections and resume dependencies.
- Finish all stages, including migration, removal of conflicting paths, production runtime wiring and real-world verification. No "Phase 1 implemented, next phases recommended" sign-off.
- Commit work to the repository and merge/integrate according to AGENTS.md. Verify the **post-merge/pull** tree and the **installed** Core separately, with exact receipts.
- If environment permissions or hardware prevent a particular live test, name the precise blocker, what is demonstrably complete and what remains **not verified**. Never relabel unfinished work as delivered.

### Final definition of done (all must be true)

- [ ] One actual, consented event/search path supports multi-session original-evidence investigation.
- [ ] One effective memory contract governs every active reader/surface and every delegated brief.
- [ ] Personal + relational + autobiographical extraction is source-linked, contextual, revisable and applied in real turns.
- [ ] User corrections/overrides work immediately and cannot be defeated by stale legacy copies.
- [ ] Behaviour changes from verified experience; reusable rules are scoped, durable, testable and reversible.
- [ ] Dream/episode indexes are live, bounded, rebuildable and source-erasure-safe.
- [ ] Authored USER/TASTE edits survive migration; generated files no longer constitute a conflicting truth source.
- [ ] COS and specialists inherit only permitted task-relevant knowledge and revalidate it after changes.
- [ ] Every permitted deletion/retention/privacy boundary propagates into indexes, projections, snapshots and generated artifacts.
- [ ] Automated, integration and real-product tests pass on the final integrated tree (or blocked tests are explicitly identified); running Flyd has been rebuilt/restarted and validated.
- [ ] The end-user experience is demonstrably better and requires no extra memory administration.

**One sentence to preserve through implementation:** Flyd should not just know more about the user; it should become more helpful because of what it has genuinely experienced together with the user.

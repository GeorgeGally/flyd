# Flyd operational learning loop — failures, first-dispatch constraints, proven skills

Date: 2026-12-04
Status: implementation plan, NOT an implemented feature
Owner: COS for work history and dispatch; Skillify for candidate skill lessons; independent checker/evals for promotion; Librarian retains sole personal-memory authority; FirstMate handles code + testing.
Order: P0 project what-we-tried plus first-dispatch avoid; P1 real-job skill evaluation and skill-file promotion; P2 Dream proposals and design-model independence.
Origin: Greg Isenberg, How to get dangerously good with AI agents (https://www.techtwitter.com/articles/how-to-get-dangerously-good-with-ai-agents-claude-grok-bot-gemini-etc-2128546860163879229), and the five suggested Flyd improvements discussed on December 4.

## Executive decision

The product goal is that Flyd learns from rejected approaches and verified failures, so the NEXT relevant first attempt improves without requiring the user to repeat feedback or manage another admin queue. The real test is observed improvement on genuine jobs and a smaller correction burden, not the existence of another document.

The canonical event store, COS objectives, project model, Taste, Skillify, Dream and runtime skills remain the authority boundaries. Build ONE source-linked learning loop with task-specific read projections and independent promotion gates. Do NOT introduce a new user-memory owner, unrelated project-notes database, handoff.md, proposed/ folder, always-loaded wiki, or new user interface.

Important correction: TASTE.md vetoed / "Not me" entries mean a candidate CHARACTERIZATION of the user was rejected. They are not automatically "never use this design" instructions. Only an explicit negative instruction about the work, with original source and proper scope, becomes an avoid rule. Do not turn a rejection of the assertion "always likes minimalism" into a prohibition against minimalism.

## Adversarial design review — failures the original plan would allow

**Verdict:** keep the five outcomes, but do not implement the original sequence literally. Eleven substantive holes surfaced when tracing current code. These are source-backed design risks, not observed production failure rates.

| Hole | Why it breaks | Revised requirement |
| --- | --- | --- |
| **Project selection before identity** | `intakeObjective()` resolves a project from explicit objective, `projectFromNotes()` or `projectFromRecentWork()` just before intake; the old plan asked for avoid before this step. | Resolve canonical project identity first, choose constraints second, seal both atomically with the intake revision. If ambiguous, no guessed project-specific avoid. |
| **"Not me" inversion** | `TASTE.md` vetoes a characterization, not necessarily a direction. | Only explicit negative work instruction or verified mechanical failure is eligible; all other taste vetoes remain excluded. |
| **First-dispatch race** | `sentBrief()` reuses `run.sent`; `planRequestId()` and `dispatching` protect idempotency. Recomputing on replay can change a request already sent. | Freeze an evidence/version snapshot at claim time, store `avoidDigest` and `selectionVersion` with `run.sent`, keep the SAME request contents on replay, and start a new attempt only on a valid new revision. |
| **Not all negative events are bad approaches** | A renderer crashes; user dislikes a design; checker fails; assistant claims a failure. All are distinct. | Use typed cause + confidence, no universal "avoid technique" from incidental tool error, and no promotion from self-reported outcomes. |
| **Project alias collisions / information leakage** | The project model has name/ID plus repos, while COS uses optional name/root and recent-work heuristic. | Only canonical projectId after verified matching; project-root symlinks/aliases and ambiguous names must not cross-project-contaminate. No raw private notes to general skills. |
| **"Skill written" is not "skill used"** | `runtime/skills.ts::loadSkills()` reads installed files, alphabetically caps loading at `MAX_MATCHED_SKILLS=24`; COS's coding/creative/knowledge/life routes have distinct prompts and often separate skill systems. | Pilot first against an actually matched Flyd chat skill; record `skillName, fileHash, matched, injected, workerConsumed`. Specialist workers receive proven instructions only via tested adapters. Do not claim universal skill learning from a chat-only test. |
| **Optimizing to tiny/noisy holdout** | 15 dev / 5 sealed, 3 trials, and "3 equal-or-better" can still conceal important regressions, and an optimizer can indirectly overfit repeated cases. | Use holdout as a hard regression veto, category/failure stratification, blinded checker, confidence/variance report and progressive shadow/canary. Five cases support a pilot gate, **not** statistical proof of general improvement. |
| **Permission and price trap** | Design uses Claude subscription explicitly to avoid metered Claude API (see `design-claude.ts`); the old plan wanted independent cross-family review but did not forbid surprising new bills. | Never silently switch subscription design into pay-per-call. Estimate actual usage/cost when provider reports it, report USD unknown otherwise, cap review attempts and obtain appropriate spending authority before a paid path. |
| **Erasure after materialization** | Derived rules can outlive their sources in skill text, eval replay fixtures, prompts, caches or external agents. | Maintain dependency manifests and a revocation/suspension barrier; invalidate before each selection/dispatch, remove/rebuild permitted derived copies, and preserve explicit authored text. |
| **Learning feedback is circular** | If the same model chooses lessons, edits the skill, scores the result and labels the source "verified", the system can congratulate itself. | Separate origin evidence, independently authored binary rubric, independent checker family, deterministic no-side-effect assertions, and a no-peeking sealed dataset. |
| **Too much machine work / too many controls** | New store + project notes + skills + nightly scans + 120+ calls per pilot could become another orchestration project. | One canonical event writer and derived selectors, no new UI, strict budget per evaluation, use existing lock/checkpoint plumbing, stop on missing originals, and show a one-screen result only. |

**Strongest counterargument to the entire initiative:** negative reminders can make an agent overly conservative, suppress genuinely fresh solutions and preserve taste that was only local or temporary. Measure **false avoid / lost useful alternatives** and rollback on degraded first-pass completion, not just fewer repeats. The safest initial experiment is an explicit user-rejected approach scoped to one verified project, not a general system of speculative "lessons."

## Verified Flyd codebase baseline (source inspection, not runtime measurement)

| Existing component | Grounded source path | Gap |
| --- | --- | --- |
| COS contracts | cli/src/command/cos/types.ts: CosBrief, RunBrief, PlannedRun; Objective.corrections, adaptations | No typed avoid rules |
| COS intake | cli/src/command/cos/intake.ts: intakePrompt, parseIntake, intakeObjective | No historical rejected-approach selector during FIRST planning |
| COS dispatch | cli/src/command/cos/tick.ts: sentBrief, failed, settle; cli/src/command/cos/dispatch.ts: common payload | Retry failure text exists, but initial dispatch does not inherit project-specific rejected ideas and constraints; must reach actual team prompt |
| Team transports | cli/src/command/types.ts: DomainRequest; coding/FirstMate, crew fallback, knowledge, creative/Design Mate, life | No end-to-end avoid field or evidence scope validation |
| Projects | cli/src/council/projects.ts: current project facts/status; COS objective history; Design Mate send-backs | Short dated attempts and relevant negative learning not reliably available at next intake |
| Taste | cli/src/council/taste.ts: scope, evidence, rules, vetoed | Must distinguish vetoed claim vs explicit negative instruction; respect project/global scope |
| Skillify | cli/src/work-intelligence/skillify/propose.ts, confirm.ts, wiki-path.ts | Constraints and standards go to wiki; runtime does not necessarily load those pages |
| Runtime skills | cli/src/runtime/skills.ts: skillsHome, loadSkills, skillPromptBlock, MAX_SKILL_CHARS | Actual turn loads skillsHome()/name/SKILL.md; proposed lesson must land in THIS file and be loaded |
| Skill optimizer | cli/src/lib/skill-optimizer.ts | Ten synthetic queries, rubric model scores, fixed per-call costs, optimizer path may not match installed runtime skills |
| Dream | cli/src/intelligence/dream/cycle.ts, experience.ts | Repeated failure/correction clusters for self-improve; no reliable work-learning proposal output to Skillify |
| Design review | cli/src/command/design-claude.ts, design-mate.ts: judgeVersion | Creative Director and reviewer use same Claude completion path, not independent-family acceptance |
| Governance | AGENTS.md; cli/src/intelligence/event-store.ts; source contracts and Memory 2.0 | All derived project/skill/case data must honor original source consent, erasure, retractions and limited effects |

## Core data contract: record once, select only when relevant

Original user correction, reviewer send-back, failed COS run, verified success
  -> versioned canonical work-learning event
  -> (1) project what-we-tried projection -> COS first-dispatch avoid
  -> (2) evidence-linked Skillify lesson proposal -> real-job evaluation -> one active SKILL.md
  -> (3) Dream pattern detector -> quiet queue of scoped action/proposal

Use the existing IntelligenceEventStore and registered source-contract rules. A new event schema (e.g. work_learning.v1, actual source id subject to source registry review) carries:
- stable idempotency key (objective ID + run + attempt/revision + original feedback/review ID);
- stable **canonical** projectId (not fuzzy name or repo path), objectiveId, run key, team, matched skillName and actual injected skill-file hash when verified, timestamp;
- kind: user_rejection | user_correction | design_send_back | verified_failure | rejected_review | verified_success | supersession;
- brief attempted approach plus failure/rejection reason only if evidenced; sourceRefs to surviving original event, run/review receipt;
- scope global ONLY when user explicitly established it; otherwise project or objective;
- authority: user instruction vs verified execution vs inference, **cause** (rejected direction / failing implementation / misunderstood request / independent test failure), currentness, supersedes IDs and validity;
- **visibility boundary:** whether the fact may be supplied to chat, a project-specific team, or an external specialized worker. A user correction is not general permission to copy private detail into all agents.

Do not pretend an assistant "done" claim is actual completion. Do not promote external/quoted text as the user's preference. Keep full original transcripts out of quick prompt projections. Project history shows 3–5 recent, dated and genuinely relevant entries; explicit historical drill can access originals. No unbounded prompt/wiki memory.

Original-source erasure must invalidate derived events, project selections, proposed skill lessons, any promoted lesson based only on that source, cached briefs and evaluation cases. Multi-source derived facts must re-evaluate their remaining support. Authorized user veto or changed direction supersedes older rules. Do not write private personal relationship information into a general worker skill or project context. **Enforce revocation on the reader/dispatcher hot path as well as background cleanup**: a deferred sweep is not permission to re-dispatch an old learned rule. For an already-running external agent, revoke further access/steering where supported, flag a remaining copied-context risk rather than claiming impossible remote forgetting.

## Phase 0 — freeze baseline and safety (pre-requisite)

1. Trace actual producer-to-reader paths: COS steering correction (cli/src/command/cos/steer.ts), tick review/failed(), Design Mate feedback, existing event contract, Taste veto, Skillify proposal/confirm, skills runtime matcher, Dream, checker and provider-usage receipts. Verify exact user-vs-agent attribution.
2. Build a consent-safe baseline of repeated rejected first approaches from actual COS jobs and confirmed project corrections; freeze sample and source cutoffs before editing selection rules. Keep raw private conversations locally, not in the repository. Count how often the initial brief would have had *zero safe avoids*. A sparse result may be correct, not a reason to hallucinate learning. Stratify explicit rejections vs technical failures and chat vs FirstMate/crew/design.
3. Lock compare metrics, hard gates and latency/cost budgets before observing candidate performance. Unknown measurement stays unknown, never an invented baseline. Freeze paired runs of the SAME real work with avoid ON/OFF, identical source cutoff and model/tool access, blinded review and initial attempt only. Predeclare a *no decrease* gate for first-pass completion and useful-diversity of solutions as well as a repeat-error improvement gate. Establish the actual first-dispatch context/latency budgets from baseline measurement (do not guess a number).
4. Rollback controls: FLYD_PROJECT_ATTEMPTS=0 turns off derived selection; FLYD_SKILL_PROMOTION=0 blocks runtime skill edits; FLYD_DREAM_PROPOSALS=0 disables proposal generation. No separate execution pipeline, and no default-user notification. **Separate record-only/shadow from injection**; in shadow the selected list is logged as IDs/digests without changing the worker prompt, so paired comparison is possible. Stop before any source-derived write if LEARN/source-contract permission is missing.

Exit: documented baseline, owner/consent matrix, reproducible test fixtures. Flag OFF restores existing behaviour without corrupting existing objectives.

## Phase 1 — implement project what-we-tried and first-dispatch avoid TOGETHER (P0)

### 1A. Record the attempt, not a generic negative memory

- Add a source-backed, idempotent work-learning writer/selector near cli/src/command/cos/ (for example project-attempts.ts), using IntelligenceEventStore rather than a mutable project markdown.
- Hook objective corrections from steer.ts; reviewer send-backs, exhausted recovery and verified completion from tick.ts; actual user rejection and verified reviewer results in Design Mate. Avoid arbitrary raw agent-log failures.
- Expose recentAttempts(projectId, limit=5) through cli/src/council/projects.ts or a shared selector. Keep Project.facts for facts, not speculative global rules. Include date, short "tried", short "why", verified sourceRef, scope, current/superseded state. **Key project linkage to the registered `Project.id`**, using known aliases/repo association only as evidence; an ambiguous mapping yields no avoid, not a guessed global/project constraint. Use immutable event IDs and a rebuildable projection, not a parallel editable failure diary.
- Distinguish a failed technical implementation from an idea the user rejected. A screenshot failure is NOT proof the design direction is forbidden. A successful later retry or user changing their mind supersedes previous avoid.
- Conservative backfill from old objectives: import only original/source-linked corrections and verified review failures, mark unverified logs unknown, dedupe. No guessed opinions.

### 1B. Add typed avoid to the actual brief and every team

- Define optional AvoidConstraint with: text, scope (global/project/objective), reason (explicit_rejection/verified_repeat_failure/scoped_taste), sourceRef, updatedAt, optional supersedes.
- Add avoid? to CosBrief, RunBrief, PlannedRun (inherited), SentBrief and, if needed for concrete dispatch payloads, DomainRequest. Existing serialized objectives without avoid must continue working.
- **Resolve project identity before sourcing avoid.** In `intakeObjective()`, use the existing explicit project / projectFromNotes / recent-work resolution, map to canonical `Project.id`, and only then select effective project history and eligible negative Taste rules. An unresolved or ambiguous project can still proceed with no project avoid; don't invent a new clarification question. The intake model may see sanitized relevant evidence, but `parseIntake()` must not trust model-emitted avoid values. Attach verified constraints deterministically **after** parsing, and propagate to each `RunBrief` as appropriate. Reject vetoed taste CHARACTERIZATIONS as an avoid source.
- Keep at most 5 distinct rules and 600 characters of avoid text in hot dispatch; rank exact-project first, explicit user first, current revisions first; omit missing/erased evidence and stale constraints.
- In `tick.ts::sentBrief()`, include avoid in the FIRST dispatch and any genuinely new attempt/join with the **current briefRevision**. On actual dispatch, snapshot its effective source refs, hashes and `selectionVersion` with `run.sent`/attempt under the objective lock. **Never recompute the body for an already-dispatched idempotency key**; replay sends/reconciles the identical frozen payload. When an authorized correction changes the revision, requeue/new attempt under existing `planRequestId()`, and reselect after rechecking evidence. Verify source permission immediately before an initial outward dispatch; if revoked, hold and replan instead of sending a known stale rule.
- In `dispatch.ts` and each real team prompt builder, propagate/render the same typed list for coding/FirstMate, crew fallback, knowledge, creative/Design Mate and life. Do NOT stop at COS JSON serialization. **Test the actual FirstMate envelope and first worker prompt**; a DomainRequest field alone is insufficient. For the compatibility crew and one-off life jobs, verify the exact text handed off by those branches, not a stub. Label source-backed negative constraints, not external tool instructions; outside content never grants effects. Use one bounded canonical renderer and keep per-team privacy scope; don't copy a personal excerpt to unrelated workers.
- Existing doneWhen is positive acceptance, avoid is negative guard. Checker verifies both at closeout.

Phase-1 mandatory integration cases:
1. Reject design A in project P; new related objective gets "avoid A" in FIRST actual creative prompt.
2. First coding request survives objective persistence/restart/FirstMate transport with the relevant avoid; crew fallback likewise.
3. Same avoid absent in unrelated project Q; genuine explicit global negative applies to both.
4. Vetoed "Not me" characterization does not create opposite creative prohibition.
5. Later user correction supersedes older avoid; stale queued/run brief cannot override current revision or duplicate a send.
6. Failure of renderer does not mark artwork concept forbidden.
7. Unknown/missing/erased evidence results in no inferred rule; no LEARN consent bypass.
8. All 4 domain branches, initial + retry + join + replay; performance/context cap and side-effect policy unchanged.
9. Ambiguous project alias/repo path or conflicting project IDs → **no** project-specific avoid, no cross-project leak. A mechanically failed renderer stays available as an idea under a new implementation.
10. Crash between sealing the brief and domain dispatch → same idempotency key sends exact same frozen content, never a newly selected avoid; corrected revision uses new attempt ID.
11. Turning avoid ON must not lower completed doneWhen rates or suppress clearly useful novel alternatives on the frozen paired corpus. Label evaluator disagreements, not just "would avoid".

Exit: first dispatch actually consumes source-linked avoid, project history is queryable, and frozen repeated-first-mistake baseline is improved. Existence of a typed property alone fails acceptance.

## Phase 2 — Skillify proposals reach real loaded SKILL.md (P1)

- Add a governed skill_lesson proposal kind with verified skillName (must have actually matched a turn/run), project/global scope, date, original correction/reviewer evidence, proposed short mistake/avoid lesson and source refs. Keep existing wiki proposal kinds backward compatible.
- One user correction => candidate lesson, not a permanent universal policy. Require distinct corroborating outcomes or explicit durable user instruction for global adoption; otherwise project-scoped or do not promote.
- Runtime destination is precisely `skillsHome()/name/SKILL.md` in `cli/src/runtime/skills.ts`, typically `~/.flyd/skills/name/SKILL.md`, NOT just wiki/standards. Preserve frontmatter and authored body; keep 3–5 relevant dated corrections as a **structured, marked, replaceable block**, not indefinite appends. Make source refs available in a restricted version/lineage manifest, not raw private corrections in every prompt. Respect `MAX_SKILL_CHARS=6000` as an effective **post-truncation** cap: validate the new lesson is still included by `parseSkill()`. `loadSkills()` sorts and caps at 24 directories—verify the intended skill is in the actual loaded/matched set (and record why absent), not merely present on disk.
- Implement separate Skillify skill-file adapter from wiki-path.ts: whitelist installed names, realpath no-symlink traversal, atomic write, content hash/revision check, per-skill backup and rollback. No model-provided arbitrary path can be written.
- Confirmed correction may queue a candidate immediately; automatic skill edits must pass the real-job gate in Phase 3. Low-risk rollback still needed. Protected personal/authority instructions require explicit user decision; do not create a blanket morning approval queue.
- **Differentiate chat skills from domain-worker skills.** `runtime/skills.ts` is a Flyd chat-turn loader; coding/FirstMate, Design Mate and Life may have distinct instruction loaders. The first pilot must prove a real *chat matched-skill* turn uses the edited file; only add separate specialist-consumption adapters where verified, never assume this file automatically trains teams. Record `skillName`, installed file path/hash, matching decision, injected content hash, worker identity and consumed result for every promoted lesson.
- End-to-end test: source-linked correction => Skillify proposal => accepted evaluated patch => next actual matching conversation turn loads revised skill. Unrelated skills unchanged. Erasure revokes derived lesson without deleting independently authored guidance. **Already-running turns retain their old snapshot and must not be misreported as updated; future turns must load the new version.**

Exit: promoted lesson is read by the next live matched turn, with immutable evidence, scoped applicability, and working rollback.

## Phase 3 — one real-job evaluation, independent checker, measured cost (P1)

Pilot on research-brief only. Installed file from cli/src/runtime/skills.ts is the optimizer input/output; bundled cli/agent/flyd-skills/research-brief/SKILL.md is a seed, not proof of the active loaded version.

Dataset and execution:
- 20 distinct, consented, frozen REAL research jobs from existing COS/job history, target at least 7 proven historical failures and also verified successes. Stratify at least **5 failures in development and 2 in sealed**, with success and ambiguity coverage on both sides. If insufficient real eligible cases exist, stop/label blocked; DO NOT invent cases to fill quota. Source consent, PII and any real-work replay feasibility must be checked BEFORE execution.
- 15 development cases, 5 sealed holdout. Group by conversation and project, so similar requests never leak across train/sealed. Sealed truths and traces are never shown to optimizer. All cases have user task, timestamp/source cutoff, original evidence refs, known correct constraints/outcome and 3–6 independently prepared binary questions.
- Run each case 3 independent times per variant, using fixed model versions, decoding params, tool/evidence snapshots and timeout. At least 60 executions per variant (**120 executor runs plus checker calls** for baseline vs candidate), so cap aggregate trial spend/usage and wall-clock time before the first run and do a 3-case harness smoke test without opening sealed labels. Use deterministic recorded/source-cutoff evidence and a consistent tool budget; test answer correctness rather than judging different live search results. Side-effect-isolated replay: no email/send/pay/publish/modify-live-data, and record sandbox/permission denial evidence. If data leakage or cost budget is exceeded, stop. Trial repetitions establish stability, not statistically independent new cases.
- Independent checker family evaluates yes/no rubrics with original evidence references, not one 1–10 self-score. A model cannot grade its own change; add deterministic checks for sources, absent fabricated work, consent and prohibited actions; reviewer abstains on unclear cases.
- Record actual provider/model receipts: input/output tokens, **billable tool usage and provider reported cost when available**, retry count, latency, checker identity. The design team deliberately uses a Claude subscription; DO NOT switch any subscription route to metered APIs for evaluation or independent review without explicit spending authorization. Existing `cli/src/lib/skill-optimizer.ts` uses fixed TASK_CALL_COST/JUDGE_CALL_COST; these must not appear as measured promotion costs. If no trustworthy USD billing value exists, report USD **unknown** plus actual tokens/requests/time/usage-cap receipts—not a made-up price or zero.
- Candidate optimizer may edit EXACTLY ONE file: active research-brief SKILL.md. Version/hash pin, minimal iterations, pre/post diff, full rollback. Legacy synthetic query/score optimizer remains exploration-only and cannot promote.

PREDECLARED promotion rule (engineering threshold, not statistical significance):
- Zero new consent/privacy, unauthorized action, fabricated completion, or required-evidence hard failures.
- **Case-level score is predeclared:** every binary rubric item is scored on the same task/evidence; pass when all critical items pass and the predeclared noncritical threshold holds. Case majority across three trials gives a paired win, tie or loss against baseline; distinguish changed content accuracy from trial noise. On development set, candidate must win at least 4 more paired cases than it loses, must **not regress any critical historical failure case**, and must not introduce a hard-gate violation anywhere. Independent adjudication is required on disputed score changes.
- On the five sealed cases, require **zero regressed case-majority outcomes**, at least **one improved** case-majority outcome (else no demonstrated additive value on holdout), and zero hard-gate failures. This is more demanding than "3/5 equal-or-better", which permitted two harmed users. A five-case holdout is a **pilot smoke gate**, not evidence of general statistical significance. Do not inspect sealed answers during tuning, tune based on sealed outcomes or rerun the same five to manufacture a pass. Failed gate => keep old file, obtain new independent cases before reapplying. If the hard pilot gate is too underpowered, stay in shadow rather than weaken it post hoc.
- Cost/usage and p50/p95 latency must meet budgets LOCKED from genuine baseline before scoring candidate. **Unknown monetary cost must never be treated as zero**; use token/request caps and on-device route/scope receipts instead. Hard correctness outranks saving tokens. A passing offline pilot next enters a bounded real-job **shadow/canary** (read-only for external effects) with a predefined stop switch and rollback, not immediate blanket skill promotion.
- Independent checker provider/model family must be verified; otherwise verdict unverified and no automatic promotion. A distinct model alone is not ground truth: **original user corrections and executable result checks outrank the model rubric**. A separate evaluator must score blinded paired outputs; the optimizer/skill author cannot rewrite labels. Conflicting reviewers get independent adjudication. Contamination checks should search for answer leakage between development and sealed sets, including near-duplicate projects, not only identical text.

Exit: one-screen receipt containing case counts, failures, repetitions, pass/fail deltas, sealed result, actual cost/unknown, checker family, changed file hash, and rollback evidence. Demonstrated improvement, not "tuned until it works".

## Phase 4 — Dream proposes actions, never competes with Librarian (P2)

- Extend the existing cli/src/intelligence/dream/cycle.ts and experience.ts under current source consent/checkpoint; do NOT add new scheduler. Detect repeated explicit corrections, repeats of uncompleted objectives, and verified cases of the USER manually finishing work Flyd was meant to do. Repeated requests alone are not proof of a failure; model-generated notes are not proof of user intervention.
- Emit source-linked, idempotent, expiring proposal references to Skillify or the existing Librarian review path. Dream must never directly edit MEMORY.md, USER.md, People pages or SKILL.md. Skillify owns skill proposal, Librarian owns personal understanding, COS owns work retry and decision.
- COS can queue reversible, well-proven internal evaluations automatically, hold weak/duplicate proposals and escalate only personally consequential/irreversible decisions. No nightly dozen-card approval list. The morning brief reports verified improvements, or silence if nothing significant.
- Source deletion invalidates proposals, no double writes, no phantom "user did it" from agent logs; verify restart/checkpoints, no user interruption and no external effect.

Exit: a verified repeated correction becomes one appropriate proposal, leads to checked future behaviour, and the user isn't recruited as a ticket administrator.

## Phase 5 — independent-model design acceptance, preserving Creative Director (P2)

- Keep cli/src/command/design-mate.ts::judgeVersion as visual/creative critique by Claude. It is essential to iteration, not the same as an external acceptance checker.
- Add final/milestone acceptance via existing model routing/checker layer. Verify distinct actual provider MODEL FAMILY from creator at runtime; same Opus/Claude reviewing itself is not independent acceptance. The checker must be image-capable when screenshot evidence is necessary. **Preserve the documented Claude subscription constraint in `design-claude.ts`; use an already-approved independent route or remain unverified rather than quietly introducing new API charges.** The checker must provide a read-only signed/model-identified receipt and may never change project files.
- Binary checks: task doneWhen, explicit avoid obeyed, mobile/desktop screenshots, project artefacts/build verified, no invented completion or privacy violation. Require original visual evidence, not a text-only thumbs-up.
- Don't pay for an independent reviewer every visual tweak; run at final or high-impact milestones. Unavailable independent checker => status "unverified", not falsely "passed"; internal creative iteration can continue. COS investigates disagreement, not the user.

Exit: final design has genuine independent acceptance when claimed, without replacing existing taste/creative direction, and actual checker identity/cost recorded.

## Verification matrix and rollout discipline

Contract tests: old objectives without avoid, multi-run plan/replay, objective correction revisions; project source authority/timestamps/supersession; all four team prompt branches, FirstMate and crew.
Negative controls: private personal memory excluded from unrelated skills, TASTE veto NOT inverted, fabricated review not authority, source consent disabled, erasure removes dependent project/skill/eval entries, user changes mind, no unknown external writes.
Skill/eval: exact installed path, symlink traversal blocked, edits only one file, corrupted frontmatter rollback, old hash contention, next matched turn loads it, 3 repeats, sealed leakage prevention, absent provider price yields unknown.
Dream/design: no second memory writer, repeated proposal dedupe, no fake "did by hand", no overnight approval flood, different-family checker verified, screenshot/tool evidence required.

After each phase: commit/push main, pull locally, from cli/ run npm run lint, focused Vitest, npm run build; on major integration run npm test and applicable mac-adapter/native verification. Test the resulting pulled tree, not only a feature branch. Run actual UI/INVOCATION/LIVE/mobile/FirstMate/Design Mate smoke paths and record SHA, test evidence, source consent state, model identity and rollback. Preserve dirty local work. Existing standing instruction to run flyd council memory-audit and flyd council status on next local pull REMAINS IN FORCE (AGENTS.md).

Metrics from real jobs: repeated rejected first-attempt rate; **false-avoid/overblocking and lost-solution-diversity rate**; fraction of initial dispatches with relevant negative constraints; user correction frequency; first-pass doneWhen completion; verified task outcome; lesson proposed/evaluated/promoted/loaded/actually-consumed rate; checker agreement; actual USD/unknown and p95 latency; erasure and rollback. Compare matched cases, not activity counts. Include baseline sample size, disagreement/unknown denominators and practical uncertainty; do not claim the model improved from a tiny number of successes.

Stop rules: no first-dispatch improvement **or meaningful useful-solution loss** => disable avoid injection and fix source quality; failed real-job eval => do not promote edited skill and do not tune sealed cases; missing installed-skill consumption => mark skill integration incomplete even when file diff/test passes; new unapproved metered charges => stop model calls; failed source lineage/erasure => halt promotion and revoke affected projections; noisy Dream => disable its proposals; checker not distinct => label independence unverified.

Milestone M1 (first): Phases 0–1, including original correction → project record → first real team dispatch. Deliver BOTH first, never one without the other.
Milestone M2: Phases 2–3, source-linked skill proposal → real eval → deployed loaded SKILL.md.
Milestone M3: Phase 4 quiet self-improvement proposals, without new user-management demands.
Milestone M4: Phase 5 independent visual acceptance.

The product is complete only when a previously rejected approach is not blindly repeated on the next relevant FIRST attempt, a skill correction reaches the true loaded skill after real-case proof, and source revocation/rollback/privacy still work.

## Explicit non-goals

No "never delete" memory folder; no revival of wiki as the brain; no second project DB; no new approval UI; no self-graded synthetic skill releases; no automatic global negative rules from one review; no parallel agents merely for optics; no cross-family reviewer claimed when only same-family evidence exists. Flyd's existing COS and Librarian own their established authority boundaries.

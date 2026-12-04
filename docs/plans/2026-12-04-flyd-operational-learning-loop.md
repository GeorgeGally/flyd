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
- projectId, objectiveId, run key, team, matched skillName when verified, timestamp;
- kind: user_rejection | user_correction | design_send_back | verified_failure | rejected_review | verified_success | supersession;
- brief attempted approach plus failure/rejection reason only if evidenced; sourceRefs to surviving original event, run/review receipt;
- scope global ONLY when user explicitly established it; otherwise project or objective;
- authority: user instruction vs verified execution vs inference, currentness, supersedes IDs and validity.

Do not pretend an assistant "done" claim is actual completion. Do not promote external/quoted text as the user's preference. Keep full original transcripts out of quick prompt projections. Project history shows 3–5 recent, dated and genuinely relevant entries; explicit historical drill can access originals. No unbounded prompt/wiki memory.

Original-source erasure must invalidate derived events, project selections, proposed skill lessons, any promoted lesson based only on that source, cached briefs and evaluation cases. Multi-source derived facts must re-evaluate their remaining support. Authorized user veto or changed direction supersedes older rules. Do not write private personal relationship information into a general worker skill or project context.

## Phase 0 — freeze baseline and safety (pre-requisite)

1. Trace actual producer-to-reader paths: COS steering correction (cli/src/command/cos/steer.ts), tick review/failed(), Design Mate feedback, existing event contract, Taste veto, Skillify proposal/confirm, skills runtime matcher, Dream, checker and provider-usage receipts. Verify exact user-vs-agent attribution.
2. Build a consent-safe baseline of repeated rejected first approaches from actual COS jobs and confirmed project corrections; freeze sample and source cutoffs before editing selection rules. Keep raw private conversations locally, not in the repository.
3. Lock compare metrics, hard gates and latency/cost budgets before observing candidate performance. Unknown measurement stays unknown, never an invented baseline.
4. Rollback controls: FLYD_PROJECT_ATTEMPTS=0 turns off derived selection; FLYD_SKILL_PROMOTION=0 blocks runtime skill edits; FLYD_DREAM_PROPOSALS=0 disables proposal generation. No separate execution pipeline, and no default-user notification.

Exit: documented baseline, owner/consent matrix, reproducible test fixtures. Flag OFF restores existing behaviour without corrupting existing objectives.

## Phase 1 — implement project what-we-tried and first-dispatch avoid TOGETHER (P0)

### 1A. Record the attempt, not a generic negative memory

- Add a source-backed, idempotent work-learning writer/selector near cli/src/command/cos/ (for example project-attempts.ts), using IntelligenceEventStore rather than a mutable project markdown.
- Hook objective corrections from steer.ts; reviewer send-backs, exhausted recovery and verified completion from tick.ts; actual user rejection and verified reviewer results in Design Mate. Avoid arbitrary raw agent-log failures.
- Expose recentAttempts(projectId, limit=5) through cli/src/council/projects.ts or a shared selector. Keep Project.facts for facts, not speculative global rules. Include date, short "tried", short "why", verified sourceRef, scope, current/superseded state.
- Distinguish a failed technical implementation from an idea the user rejected. A screenshot failure is NOT proof the design direction is forbidden. A successful later retry or user changing their mind supersedes previous avoid.
- Conservative backfill from old objectives: import only original/source-linked corrections and verified review failures, mark unverified logs unknown, dedupe. No guessed opinions.

### 1B. Add typed avoid to the actual brief and every team

- Define optional AvoidConstraint with: text, scope (global/project/objective), reason (explicit_rejection/verified_repeat_failure/scoped_taste), sourceRef, updatedAt, optional supersedes.
- Add avoid? to CosBrief, RunBrief, PlannedRun (inherited), SentBrief and, if needed for concrete dispatch payloads, DomainRequest. Existing serialized objectives without avoid must continue working.
- In intake.ts select effective project history + explicit eligible negative Taste rules before calling the intake model. Source-linked deterministic selector is authority: model can prioritize but cannot fabricate avoid instructions. Reject vetoed taste CHARACTERIZATIONS as an avoid source.
- Keep at most 5 distinct rules and 600 characters of avoid text in hot dispatch; rank exact-project first, explicit user first, current revisions first; omit missing/erased evidence and stale constraints.
- In tick.ts::sentBrief() include avoid in the FIRST dispatch, all joins/retries and exact replay, reflecting current objective.briefRevision. Older corrected/rejected brief must not win.
- In dispatch.ts and each real team prompt builder, propagate/render the same typed list for coding/FirstMate, crew fallback, knowledge, creative/Design Mate and life. Do NOT stop at COS JSON serialization. Label these evidence-backed negative constraints, not external tool instructions; external text never grants an effect.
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

Exit: first dispatch actually consumes source-linked avoid, project history is queryable, and frozen repeated-first-mistake baseline is improved. Existence of a typed property alone fails acceptance.

## Phase 2 — Skillify proposals reach real loaded SKILL.md (P1)

- Add a governed skill_lesson proposal kind with verified skillName (must have actually matched a turn/run), project/global scope, date, original correction/reviewer evidence, proposed short mistake/avoid lesson and source refs. Keep existing wiki proposal kinds backward compatible.
- One user correction => candidate lesson, not a permanent universal policy. Require distinct corroborating outcomes or explicit durable user instruction for global adoption; otherwise project-scoped or do not promote.
- Runtime destination is precisely skillsHome()/name/SKILL.md in cli/src/runtime/skills.ts, typically ~/.flyd/skills/name/SKILL.md, NOT just wiki/standards. Preserve frontmatter and authored body, append bounded "Dated corrections" entries (3–5 current useful lines), source refs in restricted sidecar rather than dumping private evidence into context. Respect MAX_SKILL_CHARS and installed skill selection.
- Implement separate Skillify skill-file adapter from wiki-path.ts: whitelist installed names, realpath no-symlink traversal, atomic write, content hash/revision check, per-skill backup and rollback. No model-provided arbitrary path can be written.
- Confirmed correction may queue a candidate immediately; automatic skill edits must pass the real-job gate in Phase 3. Low-risk rollback still needed. Protected personal/authority instructions require explicit user decision; do not create a blanket morning approval queue.
- End-to-end test: source-linked correction => Skillify proposal => accepted evaluated patch => next actual matching conversation turn loads revised skill. Unrelated skills unchanged. Erasure revokes derived lesson without deleting independently authored guidance.

Exit: promoted lesson is read by the next live matched turn, with immutable evidence, scoped applicability, and working rollback.

## Phase 3 — one real-job evaluation, independent checker, measured cost (P1)

Pilot on research-brief only. Installed file from cli/src/runtime/skills.ts is the optimizer input/output; bundled cli/agent/flyd-skills/research-brief/SKILL.md is a seed, not proof of the active loaded version.

Dataset and execution:
- 20 distinct, consented, frozen REAL research jobs from existing COS/job history, target at least 7 proven historical failures and also verified successes. If insufficient real eligible cases exist, stop/label blocked; DO NOT invent cases to fill quota.
- 15 development cases, 5 sealed holdout. Group by conversation and project, so similar requests never leak across train/sealed. Sealed truths and traces are never shown to optimizer. All cases have user task, timestamp/source cutoff, original evidence refs, known correct constraints/outcome and 3–6 independently prepared binary questions.
- Run each case 3 independent times per variant, using fixed model versions, decoding params, tool/evidence snapshots and timeout. At least 60 executions per variant. Side-effect-isolated replay: no email/send/pay/publish/modify-live-data.
- Independent checker family evaluates yes/no rubrics with original evidence references, not one 1–10 self-score. A model cannot grade its own change; add deterministic checks for sources, absent fabricated work, consent and prohibited actions; reviewer abstains on unclear cases.
- Record actual provider/model receipts: input/output tokens, charge in USD if known, retry count, latency, checker identity. Existing cli/src/lib/skill-optimizer.ts uses fixed TASK_CALL_COST/JUDGE_CALL_COST; remove those estimates from promotion tests. If provider has no trustworthy USD, print cost unknown, never fake dollars.
- Candidate optimizer may edit EXACTLY ONE file: active research-brief SKILL.md. Version/hash pin, minimal iterations, pre/post diff, full rollback. Legacy synthetic query/score optimizer remains exploration-only and cannot promote.

PREDECLARED promotion rule (engineering threshold, not statistical significance):
- Zero new consent/privacy, unauthorized action, fabricated completion, or required-evidence hard failures.
- On development set, candidate must win at least 4 more paired cases (majority of 3 trials) than it loses, have no net negative on historical-failure subset, and no critical single-case regression.
- On sealed 5 cases, at least 3 have equal-or-better majority pass outcome and NONE has new hard-gate failure. Do not tune based on sealed outcomes or rerun same five until accepted. Failed gate => keep old file, collect new independent cases before reapplying.
- Cost and p50/p95 latency must meet budgets LOCKED from genuine baseline before scoring candidate. Hard correctness outranks saving tokens.
- Independent checker provider/model family must be verified; otherwise verdict unverified and no automatic promotion. Conflicting reviewers get independent adjudication.

Exit: one-screen receipt containing case counts, failures, repetitions, pass/fail deltas, sealed result, actual cost/unknown, checker family, changed file hash, and rollback evidence. Demonstrated improvement, not "tuned until it works".

## Phase 4 — Dream proposes actions, never competes with Librarian (P2)

- Extend the existing cli/src/intelligence/dream/cycle.ts and experience.ts under current source consent/checkpoint; do NOT add new scheduler. Detect repeated explicit corrections, repeats of uncompleted objectives, and verified cases of the USER manually finishing work Flyd was meant to do. Repeated requests alone are not proof of a failure; model-generated notes are not proof of user intervention.
- Emit source-linked, idempotent, expiring proposal references to Skillify or the existing Librarian review path. Dream must never directly edit MEMORY.md, USER.md, People pages or SKILL.md. Skillify owns skill proposal, Librarian owns personal understanding, COS owns work retry and decision.
- COS can queue reversible, well-proven internal evaluations automatically, hold weak/duplicate proposals and escalate only personally consequential/irreversible decisions. No nightly dozen-card approval list. The morning brief reports verified improvements, or silence if nothing significant.
- Source deletion invalidates proposals, no double writes, no phantom "user did it" from agent logs; verify restart/checkpoints, no user interruption and no external effect.

Exit: a verified repeated correction becomes one appropriate proposal, leads to checked future behaviour, and the user isn't recruited as a ticket administrator.

## Phase 5 — independent-model design acceptance, preserving Creative Director (P2)

- Keep cli/src/command/design-mate.ts::judgeVersion as visual/creative critique by Claude. It is essential to iteration, not the same as an external acceptance checker.
- Add final/milestone acceptance via existing model routing/checker layer. Verify distinct actual provider MODEL FAMILY from creator at runtime; same Opus/Claude reviewing itself is not independent acceptance. The checker must be image-capable when screenshot evidence is necessary.
- Binary checks: task doneWhen, explicit avoid obeyed, mobile/desktop screenshots, project artefacts/build verified, no invented completion or privacy violation. Require original visual evidence, not a text-only thumbs-up.
- Don't pay for an independent reviewer every visual tweak; run at final or high-impact milestones. Unavailable independent checker => status "unverified", not falsely "passed"; internal creative iteration can continue. COS investigates disagreement, not the user.

Exit: final design has genuine independent acceptance when claimed, without replacing existing taste/creative direction, and actual checker identity/cost recorded.

## Verification matrix and rollout discipline

Contract tests: old objectives without avoid, multi-run plan/replay, objective correction revisions; project source authority/timestamps/supersession; all four team prompt branches, FirstMate and crew.
Negative controls: private personal memory excluded from unrelated skills, TASTE veto NOT inverted, fabricated review not authority, source consent disabled, erasure removes dependent project/skill/eval entries, user changes mind, no unknown external writes.
Skill/eval: exact installed path, symlink traversal blocked, edits only one file, corrupted frontmatter rollback, old hash contention, next matched turn loads it, 3 repeats, sealed leakage prevention, absent provider price yields unknown.
Dream/design: no second memory writer, repeated proposal dedupe, no fake "did by hand", no overnight approval flood, different-family checker verified, screenshot/tool evidence required.

After each phase: commit/push main, pull locally, from cli/ run npm run lint, focused Vitest, npm run build; on major integration run npm test and applicable mac-adapter/native verification. Test the resulting pulled tree, not only a feature branch. Run actual UI/INVOCATION/LIVE/mobile/FirstMate/Design Mate smoke paths and record SHA, test evidence, source consent state, model identity and rollback. Preserve dirty local work. Existing standing instruction to run flyd council memory-audit and flyd council status on next local pull REMAINS IN FORCE (AGENTS.md).

Metrics from real jobs: repeated rejected first-attempt rate; false-avoid/overblocking rate; fraction of initial dispatches with relevant negative constraints; user correction frequency; first-pass doneWhen completion; lesson proposed/evaluated/promoted/loaded rate; checker agreement; actual USD/unknown and p95 latency; erasure and rollback. Compare matched cases, not activity counts.

Stop rules: no first-dispatch improvement => disable avoid projection and fix source quality; failed real-job eval => do not promote edited skill and do not tune sealed cases; noisy Dream => disable its proposals; checker not distinct => label independence unverified.

Milestone M1 (first): Phases 0–1, including original correction → project record → first real team dispatch. Deliver BOTH first, never one without the other.
Milestone M2: Phases 2–3, source-linked skill proposal → real eval → deployed loaded SKILL.md.
Milestone M3: Phase 4 quiet self-improvement proposals, without new user-management demands.
Milestone M4: Phase 5 independent visual acceptance.

The product is complete only when a previously rejected approach is not blindly repeated on the next relevant FIRST attempt, a skill correction reaches the true loaded skill after real-case proof, and source revocation/rollback/privacy still work.

## Explicit non-goals

No "never delete" memory folder; no revival of wiki as the brain; no second project DB; no new approval UI; no self-graded synthetic skill releases; no automatic global negative rules from one review; no parallel agents merely for optics; no cross-family reviewer claimed when only same-family evidence exists. Flyd's existing COS and Librarian own their established authority boundaries.

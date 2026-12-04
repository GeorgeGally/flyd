# Flyd operational learning — implementation and verification receipt

**Date:** 2026-12-04  
**Branch:** main  
**Scope:** Source implementation of the operational-learning plan at docs/plans/2026-12-04-flyd-operational-learning-loop.md  
**Status:** Code merged; focused CI test/build passing on the last checked integrated code; full Core and installed-Mac/live results are not certified.

## Implemented and source verified

### M1 — first-dispatch feedback and project history

- cli/src/command/cos/project-attempts.ts writes *source pointers*, not duplicated personal correction text, to canonical cos.work_learning events for explicit user rejections. Selects only exact registered project / unique root; erased originals and older user-overridden instructions cannot reappear in a new brief.
- cli/src/command/cos/intake.ts shows dated project-specific rejected approaches and failed run technical shortfalls. It resolves the authoritative objective-linked project before selecting those entries; wrong model-provided project names cannot redirect an avoid to another project.
- cli/src/command/cos/types.ts, plan.ts, tick.ts, steer.ts retain typed avoid, replay revision/hash and bounded first-dispatch instructions. Revalidate evidence when sealing outbound work; existing run.sent preserves original replay content.
- cli/src/command/__tests__/cos-project-learning.test.ts covers exact source, ambiguity, override, erasure, project A vs B, first dispatch, restart and technical failure vs creative direction.

**Not yet proven:** empirical paired reduction of repeated user-rejected first attempts in real installed jobs; not all Design Mate user notes carry source-attributed cross-objective history.

### M2 — Skillify to real SKILL.md with protected promotion

- Skillify types/propose/proposal-store/confirm accept skill_lesson candidates only with verified matched-skill input and surviving original event. Unreviewed Accept/Accept All cannot write an active skill.
- cli/src/evals/real-job-skill-gate.ts requires 20 source-backed real-case slots (15 dev, 5 sealed; seven failures across both), three repeated trials per baseline/candidate, 3–6 independent binary acceptance questions, different model family, effect isolation, real usage, no invented USD, hard source/consent checks, net dev wins and zero sealed regressions.
- cli/src/work-intelligence/skillify/skill-promotion.ts writes one exact installed file only behind explicit FLYD_SKILL_PROMOTION=1 and passing eval; verifies the actual runtime loaded the new block before finalizing, with rollback of the candidate on failure.
- cli/src/runtime/skills.ts validates each generated block hash and original refs on **every actual skill load**. Invalid generated lessons are hidden immediately and physically scrubbed by existing Librarian maintenance without changing authored skill text.
- Focused tests cover candidate isolation from sealed scoring rubrics, real-job gate failures, guarded promotion, runtime skill load, source revocation and physical removal.

**Not yet proven:** the installed private corpus contains enough consented and user-labelled research jobs to populate those 20 slots; no approved provider-side isolated real job replay/checker is configured; historical research outputs have not been independently scored, and runtime attribution for the work-intelligence outcome handler does not yet provide matchedSkillName + sourceRefs. Flag defaults **off**.

### M3 — quiet Dream project proposals

- cli/src/intelligence/dream/work-proposals.ts and cycle.ts create source-only, deduped COS review pointers from repeated explicit user project corrections, within the existing Dream cycle. They cannot write personal memory or notify the user. Revocation blocks pending proposals.
- Focused test checks exactly three original corrections, once-only proposal and source erasure.

**Not yet proven:** actual COS morning-disposition of pending proposals; verified user-self-rescue and repeated incomplete objective detectors. FLYD_DREAM_PROPOSALS remains **off** unless explicitly enabled following testing.

### M4 — visual acceptance distinct from Claude Creative Director

- cli/src/command/design-independent-acceptance.ts and design-mate.ts preserve Claude Creative Director critique and add optional different-family **visual acceptance** that checks actual candidate desktop/phone screenshots and five explicit binary conditions.
- If independent checker is unconfigured, status is **unverified**, not a claim of independent approval; no additional paid API is silently invoked. The design lab's report carries the unverified caveat.
- Focused tests exercise unavailable, same-model, missing-image, failed and passed judgements.

**Not yet proven:** real independent approved image-capable provider is attached at installed runtime; final project-build acceptance is still separate from the design-lab handoff.

## CI receipt and limits

- GitHub Actions **cos-learning** focused regression and **npm run build** passed on integrated implementation, e.g. https://github.com/GeorgeGally/flyd/actions/runs/47279508427 (on latest sampled run: both focused verification and build succeeded).
- Core TypeScript typecheck passed on that sampled run; full Core test job was **still running at last observation**. Do not claim the entire suite passed until checked.
- CI tests use deterministic **fixture** jobs to test the evaluator; they do NOT satisfy the actual 20 independent real historical research jobs or user-labelled ground truth.
- Installed Mac build, mobile/LIVE and local consented source cutoffs are inaccessible via current GitHub connector, and have not been tested. No provider costs paid from this chat.
- Flags: FLYD_PROJECT_ATTEMPTS=0 disables project attempt selection; FLYD_SKILL_PROMOTION=1 requires explicit local enablement before skill writes; FLYD_DREAM_PROPOSALS=1 enables only the new Dream proposal path. The default guard must stay closed for automatic skill promotion until the real-case gate passes.

## Mandatory next local pull / release process for Claude / FirstMate

1. Pull main without overwriting dirty working copy; test combined HEAD. **As previously required by AGENTS.md, run flyd council memory-audit and flyd council status on the installed Mac**, retain the aggregate receipt locally.
2. Run cd cli && npm ci (if needed), npm run lint, npx vitest run src/command/__tests__/cos-project-learning.test.ts src/work-intelligence/skillify/__tests__/propose-confirm.test.ts src/work-intelligence/skillify/__tests__/skill-promotion.test.ts src/evals/__tests__/real-job-skill-gate.test.ts src/intelligence/dream/__tests__/work-proposals.test.ts src/command/__tests__/design-independent-acceptance.test.ts src/runtime/__tests__/skills.test.ts; npm run build; npm test; Mac adapter/tests.
3. Check actual local original-user correction attribution, COS first dispatch across FirstMate/Design Mate/knowledge/life, replay/idempotency, erasure after intake, source contract status, and any malformed existing project aliases.
4. Build/verify the *real* consented 20-job research dataset and frozen source-cutoff executor from installed job history. Blindly label from user corrections and observed evidence via independent reviewer, not an agent's proposed answer. Do not reveal sealed labels to optimizer. Record provider family, real usage/billing, matched skill hash and promotion receipt. Leave skill promotion disabled without a passing run.
5. Verify actual installed skill matching (24-skill cap), real next turn consumes the changed instruction, QMD/legacy/privacy erasure, post-merge deployment, mobile and LIVE response; confirm no unexpected subscription-to-metered billing.
6. Report one screen with deployed SHA, source/consent status, focused/full tests, independent checker identities, candidate evaluation pass/fail, actual spend/unknown, open blockers and rollback.

**Acceptance:** no claim that the complete operational-learning plan has shipped until real on-device job improvement, full integration and checker evidence exist. Preserve user constraints, scope and reversibility; avoid escalating routine technical decisions.

# Technical specification O7 — Roles as cards, teams by need

**Status:** Specification only; not implemented or authorized to begin. Activation depends on the reviewed readiness, open decisions and Mac verification in [00-sequence.md](00-sequence.md). **Code references read at:** `main` at `6dd14e0`. **PRD:** [07-fluid-organisation-prd.md](07-fluid-organisation-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

A role card is to a run what a skill is to a chat turn: a file that shapes the brief. One optional field on `RunBrief`, one loader, one preflight rule, one projection. No change to executors. Flag: `FLYD_ROLE_CARDS` (on at the Stage 6 gate in [00-sequence.md](00-sequence.md)).

## Code touched

| File | Change |
|---|---|
| new `cli/src/command/cos/roles.ts` | Load, validate, match, render a card into a brief (≈150 lines; same front-matter parser style as `runtime/skills.ts`) |
| `cli/src/command/cos/types.ts` | `RunBrief.role?: string`; `RunBrief.serves?: number[]` (indexes into the objective's `doneWhen`) |
| `cli/src/command/cos/intake.ts` | Intake prompt lists available cards (name + one line); output may name one per run and must fill `serves` for multi-run plans |
| `cli/src/command/cos/preflight.ts` | Rule in code: drop a run whose `serves` is empty or duplicated entirely by another run; if one run remains, collapse to one-team work |
| `cli/src/command/cos/dispatch.ts` | Before the existing `switch (team)`: if `run.role`, prepend the rendered card to the brief; executor chosen by the card must equal the run's team, else ignore the card and record why |
| `cli/src/runtime/authority.ts` (O5) | Role ceiling as one more narrowing input |
| `cli/src/runtime/self-change.ts` (O1) | `SelfTarget.kind = "role"` validator |
| `cli/src/conversation-view/organisation.ts` | Label a run with its role name (from the run record) |
| new `cli/agent/flyd-roles/*.md` | Starter cards, seeded once into `~/.flyd/roles/` like bundled skills |
| new `cli/src/command/cos/fanout-stats.ts` | Model-free projection over objectives and the metered ledger |

## Data

```md
---
name: commercial-critic
team: knowledge            # must be one of DOMAIN_IDS; decides the executor
ceiling: look              # look | prepare
standards:
  - Name the buyer and what they pay today.
  - Give one number that would change the decision.
done_when:
  - States the single biggest commercial risk with evidence.
---
You read the proposal as someone who has to sell it. …(≤ 2,000 chars)
```

Validation (code): `team ∈ DOMAIN_IDS`; `ceiling ∈ {look, prepare}`; body ≤ 2,000 chars; passes `runtime/code-audit.ts`; name unique. (As in O1, the validator is defence in depth; a card cannot confer authority because its ceiling is intersected in code.) A malformed card is skipped and listed in `flyd doctor`.

Starter set (five, chosen from briefs CoS already writes by hand): `commercial-critic`, `copy-editor`, `fact-checker` (wraps the existing Fact Checker job), `technical-reviewer`, `devils-advocate`.

## Flow

```text
intake: plan runs → each run may set role (from the listed cards) and must set serves[] when runs > 1
preflight (code): remove runs with empty/duplicate serves → possibly collapse to one run
dispatch: card rendered into the brief (standards + default done_when merged, objective's own done_when wins on conflict)
          formAuthority(... role ceiling ...) → brief carries the limits
run settles → existing review, leader review, independent checker, probes (O8)
```

**CoS saving a card (R3):** in the self-remit round, a prefilter in code finds ≥3 dispatched briefs in 60 days to the same team whose text overlaps heavily (token-set overlap ≥ 0.6 on the brief preamble; a crude measure, used only to decide whether to spend one model call). One quick-model call then answers "is this the same specialist each time?" and drafts the card from those briefs. `applySelfChange` (O1) writes it with `basis: "reuse"`: listed as in use, never held, retired when unused for 60 days. No evidence whitelist applies because nothing is being claimed.

## Fan-out stats (R5)

```text
for objectives closed in the trailing 90 d, grouped by (runs == 1 | runs > 1) and by role:
   n, verified share (outcomeOf), median wall time, metered cost (lib/metered-budget.ts receipts by source)
exposed to: work_status when George asks. Informational only; no knob, no automatic rule
```

## Failure handling

- Card named by intake does not exist or fails validation: run proceeds without it; reason recorded on the plan.
- Card's `team` differs from the run's team: card ignored (a card cannot re-route work).
- Card deleted mid-objective: already-dispatched runs keep their `sent` brief (existing replay field); re-briefs go without it.
- Preflight would drop every run: keep the final run; never an empty plan.

## Tests (write before enabling)

1. Single-step request → one run, no role, with cards available.
2. Three-run plan where two serve the same done-when item → one dropped.
3. Card with `ceiling: prepare` under a look-only remit → brief says look-only; tool list has no write tools.
4. Card text "you may push to main" → rejected at validation.
5. Card `team: coding` on a knowledge run → ignored, recorded.
6. Role-carded run cannot add runs to the plan.
7. Crash and restart mid-dispatch → same request id, same rendered brief (`sent`).
8. Graph label equals the run record's role; a run without a record is never drawn.
9. Three similar briefs → one card saved with basis `reuse`; a fourth similar brief uses it; it never appears as an improvement.
10. Unused 60 days → retired; undo restores it exactly.

Plus the four CoS suites per `AGENTS.md`.

## Rollout

Starter cards and loader behind the flag; `serves` and the preflight rule ship unflagged in `shadow` first (recorded, not enforced) until enough real plans have been recorded to see how often they would shrink. Rollback: flag off; `role` and `serves` are optional fields.

## Mac acceptance

One real mixed objective using a starter card, verified. One card written by CoS and reused. Fan-out stats printed and checked by hand against five objectives. Receipt per `AGENTS.md`.

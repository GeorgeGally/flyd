# PRD O7 — Roles as cards, teams by need

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Role cards depend on validated R6 rounds and O1's declarative writer; no permanent roster or independent new authority. See [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`, `docs/product/flyd-entourage.md`.

## Why this shape, and what was rejected

Its problem statement does not match the code, and its contract already exists.

- "A fixed entourage roster can generate busywork." The five leads are accountability roles, not resident agents (`command/entourage/leads.ts`: "not five resident agents and not execution grants"). They do no work unless an objective is routed to them. There is no roster generating anything.
- `ObjectiveTeamPlan {taskEdges, dependencyIds…}` is `Objective.plan: PlannedRun[]` plus `Objective.after`, which shipped with orchestration v8: multi-team plans, dependencies, parallel joins, per-run re-brief, a cap on active runs (`cos/plan.ts`, `FLYD_COS_MAX_ACTIVE`).
- "Independent integration critique" is the existing checker from a different model family.

So the draft's stories 2 and 3 already work, and story 1 works for the four teams that exist.

## What is actually limiting

Two things.

1. **A new kind of specialist needs code.** Teams are a fixed list (`DOMAIN_IDS`: coding, knowledge, creative, life) with a `switch` in `cos/dispatch.ts`. If a piece of work needs a commercial read, a contract read, a copy edit or a pricing sanity check, CoS either stuffs it into a Knowledge brief written from scratch each time or does without. In Octopus a worker is a description and a ceiling in a folder; a new one is a copied file.
2. **Nothing checks that fan-out earns its cost.** Intake can plan several runs; nobody measures whether multi-run objectives end up verified more often than single-run ones, or just cost more.

## What George gets

When something needs a specialist eye Flyd has not used before, it gets one without anyone writing code, and the second time that specialist is already there, briefed the way that worked. He never sees a roster. He sees better results on mixed work and no increase in noise or spend on simple work.

## Requirements

- **R1 Role cards.** A role is a file under `~/.flyd/roles/`: name, the existing executor that runs it (knowledge job, crew, or design), its ceiling (`look` or `prepare`), its standards, its default done-when, and a brief body. No code per role. A run in a plan may name a role card.
- **R2 Roles never add power.** A role's ceiling is intersected in `formAuthority` (O5). A role cannot name an executor or domain the objective's lead may not use, cannot land, and cannot act outward.
- **R3 CoS may save a card** when it has written substantially the same specialist brief three times. This is saving its own repeated text, not a claim that anything improved: it goes through the O1 writer with basis *reuse*, is listed as "in use", is never counted as an improvement, and is retired when it has not been used for 60 days. A small starter set ships in the repo.
- **R4 Each run must earn its place.** In a multi-run plan every run names the done-when item it uniquely serves. Preflight removes runs that serve none. The default remains one run.
- **R5 Measure fan-out, for information.** From existing records: probe-checked outcomes, time and metered cost for single-run versus multi-run objectives, and per role card. Reported only when George asks. Nothing is tuned automatically from it; the numbers are too few for that.
- **R6 The graph stays truthful.** A role-carded run appears under its real team with the role's name as a label, drawn from actual run records only (R6-7 rule, kept).

## Not doing

No new `DomainId`, no new executor, no resident agents, no agent-to-agent chat, no roster view (all R5/R6 out-of-scope items, kept). No recursive spawning: a role-carded run cannot plan further runs.

## Success measures (on the Mac)

- A new specialist used on real work with zero code changes. Cards that are not reused retire. There is no target for how many are made.
- Fan-out stats exist and can be read on request.
- Simple requests that fan out: 0.

**Kill rule:** if no role card has been reused after 60 days, remove cards and keep R4/R5.

## Depends on

O5 (ceiling intersection), O1 (writer for cards), O8 (verified outcomes to measure by), O3 (retirement). Low risk, low urgency: build after O1.

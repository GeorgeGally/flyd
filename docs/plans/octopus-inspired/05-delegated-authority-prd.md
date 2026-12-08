# PRD O5 — One authority, formed at the moment of effect

**Status:** Plan only. Not built or tested. Rewritten after review of the first draft.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

Built on a false premise. It named `intelligence/capabilities/authority-ledger.ts` as the "existing grants" to extend. That file is an in-memory `Map` that is never written to disk, and its only importer (`capabilities/execute.ts`) is imported by nothing. A restart would forget every grant. The draft's `DelegatedGrant` with parent lineage would have made it a real second ledger beside the mechanisms that do run.

It also described delegating sends and spends under grants. The locked decision of 2026-11-08 says no outbound sending without George's explicit permission. This PRD does not reopen that.

## The actual problem

Flyd decides "may I?" in four unrelated places, and R6 is about to add a fifth:

| Where | Decides | For |
|---|---|---|
| `runtime/tool-policy.ts` | `FLYD_AUTONOMY`, action category, "always this session", untrusted-turn rule | Chat turns |
| `runtime/initiative/mandate.ts` | Project-fingerprinted, read-only mandate | Initiative follow-through |
| `entourage/responsibilities.ts` `standingAcceptanceCurrent` | Is the remit still the one George accepted | Entourage objectives |
| WhatsApp reviewed drafts | Immutable draft, claimed once | The one outward path |
| R6-6 `mayDo` (planned) | look / prepare / land per remit | Rounds |

They do not compose. Nothing answers "this worker, on this objective, under this remit, with this consent, right now". The more Flyd acts on its own, the more that matters.

## The Octopus idea worth taking

Authority is **computed at the moment of use from where the work sits**, never stored and never inherited from whoever started it. Same inputs, same answer, so it can be replayed. The model is shown the result; it cannot change it.

## What George gets

He sets limits once, in plain words, when he accepts a remit ("fix on a branch, don't merge"). After that Flyd never asks about things inside those limits and never does things outside them, whoever is doing the work and however it got started. When Flyd can't do something, it can say exactly why: no permission, no consent, or no ability.

## Requirements

- **R1 One function.** `formAuthority(context)` is the only place that decides whether an action category is allowed. Chat tool calls, CoS dispatch, round judgments, crew landing and design commits all call it.
- **R2 Narrowing only.** The result is the intersection of: the worker's ceiling, the remit's `mayDo` (if any), the objective's origin, live source consent, `FLYD_AUTONOMY`, the surface ceiling (mobile), and the untrusted-content rule. No input can widen another. Who started the work is not an input.
- **R3 Never stored, always recomputed.** At dispatch, after any wait, and at the effect. A remit paused or a consent revoked between dispatch and effect stops the effect.
- **R4 Outward stays George's.** send, publish, deploy, spend, delete, credentials → always `ask`, from every caller. Unchanged from today.
- **R5 The model sees what it has.** The tool list and brief given to a model are projected from the formed authority, so a model is not offered tools that would be refused.
- **R6 Refusals are records.** Each refusal is one event with a plain reason (`no_permission | no_consent | no_capability | untrusted_turn | paused`). O4 reads `no_capability`; O6 answers "why didn't you?" from these.
- **R7 Honest about workers.** FirstMate and crew are separate processes Flyd does not sandbox. Enforcement there is: isolated worktree, the land gate inside Core, and an after-the-fact probe (O8) that nothing was pushed or merged outside the limits. The spec must not claim more.
- **R8 Remove the dead ledger** (or mark it reference-only) so no future plan builds on it again.

## Not doing

No grant records, lineage or nonces. No new permission UI; limits are set in the R6-1 proposal sentence and changed in chat. No new approval gates (AGENTS: "don't add new approval gates without asking him"); in `on` mode this must ask George **less** often than today, not more.

## Success measures (on the Mac)

- Effects outside formed authority: **0**, checked by probe audit across 30 days of rounds.
- Times Flyd asks George about something already inside an accepted remit: 0.
- Chat behaviour change for George's own turns in `shadow`: 0 decisions differ from `tool-policy.ts` today (it is a refactor for chat, not a policy change).
- Every refusal has a reason Flyd can say in one line.

**Kill criterion:** if `shadow` shows the formed result differs from today's chat decisions in ways that cannot be explained by a listed input, stop; the model of authority is wrong.

## Decisions needed from George

R6 §4.1 (may FirstMate land verified fixes on his own repos without asking). Whether to delete the dead ledger files.

## Depends on

R6-1/R6-2 (remit proposal and notebook). **This is how R6-6 gets built**, not a layer on top of it. O8 for the after-the-fact probe.

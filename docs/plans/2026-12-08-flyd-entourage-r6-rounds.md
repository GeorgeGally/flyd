# Flyd — Entourage R6: rounds, signals, notebooks

**Date:** 2026-12-08
**Status:** Implemented on `main` (Linux checkout: `tsc` clean, build passes, full Vitest suite green except one pre-existing `worker-adapter` process-group test that fails identically on the base commit). **Not run on the Mac.** Installed acceptance below is outstanding.
**Builds on:** [R5](2026-12-05-flyd-entourage-r5-leadership-first-implementation.md). Operating contract: [flyd-entourage.md](../product/flyd-entourage.md). Not the R6 *workspace* plan.

## 0. Why

R5 built ownership, a leader review and a decisions log, but nobody on the staff ever started work: after the first objective a lead waited for George; dated checkpoints were read-only Knowledge reviews told not to dispatch; leads saw no signals; their memory was a list of ids; and acceptance was a phrase regex that rejected "Grafix is yours now", "Keep an eye on Grafix" and "Don't let Grafix slip — look after it". Guru got coaching context only when a request happened to say "habits".

R6 adds the missing layer and keeps R5's leads, remits, leader review, `outcomeOf`, decision handover, erasure and `FLYD_ENTOURAGE=0`.

## 1. Behaviour

> George: "FirstMate, look after Grafix."
> Flyd: "FirstMate now owns Grafix: it will watch CI, its work and what Flyd notices about it, look into problems and prepare fixes on branches, and won't land, send, publish or spend anything without you."
>
> *Later, nobody asked:* "Grafix CI broke on this morning's commit. Fixed on branch `flyd/round-…`. The same CI workflow passes on that branch's exact commit, with tests and workflows unchanged. That shows the CI failure is resolved, not that every underlying cause is. Land it?"

Idle days: no model calls, no messages.

## 2. What was built

| Piece | Where | What it does |
|---|---|---|
| Acceptance | `entourage/responsibilities.ts` (`explicitAssignment`, `recordAcceptance`), `entourage/proposals.ts`, `responsibility` tool (`assign`, `confirm`) | An outright assignment in George's words is accepted at once and Flyd states the terms. Other wording returns a one-sentence proposal; George's **next** message accepts ("yes"), narrows ("yes, but just tell me" → look only) or declines. Same-turn confirmation, ambiguous replies and hypotheticals accept nothing. Proposals expire after 24 h. |
| Permissions | `StandingResponsibility.mayDo` | `look` and `prepare` only. Defaults: FirstMate, Creative Director, Librarian `look+prepare`; Guru, Mentor `look`. R5 records without `mayDo` are `look`. |
| Notebook | `entourage/notebook.ts`, `StandingResponsibility.notebook` | Threads (≤ 20 open) with evidence refs, attempts (≤ 5), active objective, fix branch; last round; next round; daily count. Work state only. Erased with the remit. |
| Signals | `entourage/signals.ts` | Model-free readers. **CI:** GitHub Actions on the default branch of the subject project's repos (`GITHUB_TOKEN`/`GH_TOKEN`), failed job names, no log bodies. **Work:** the remit's own objectives that closed short or unverified. **Commitments:** due or overdue open loops from People (Guru). **Initiative:** existing curated initiative findings whose subject matches (Flyd's own noticing; no new sensing). Unreadable = `unknown`, never all-clear. |
| Rounds | `entourage/rounds.ts`, agenda-tick job `entourage-rounds` | Cadence FirstMate 15 min, Creative Director 1 h, Librarian and Guru daily, Mentor weekly. Reconcile finished work → read signals → claim the combined revision under the remit's file lock (a second tick or process stops) → at most three new observations judged in one metered quick-model call → code-enforced `quiet / note / tell / ask / act`. |
| Round objectives | `cos/objectives.ts` `openRoundObjective`, `origin.surface: "round"`, `Objective.round` | Deterministic id; lead accountable; ordinary CoS intake routes to the lead's team. Intake marks the words as the lead's, not George's, quotes George's remit, and states the permitted actions. One active per remit, four a day. `standingAuthorized` refuses dispatch if the remit was paused, revoked, re-accepted or narrowed. |
| Retries | `rounds.ts` `reconcile` | Short or unverified → one rebrief with what was missing → after two failed attempts, one question to George. Cancelled → thread closed. |
| CI fix verification | `signals.ts` `checkFixBranch` | Verified fix branches (`flyd/round-*` only) are pushed to George's origin so CI runs. Told as fixed only when a completed run of the **same workflow** on the branch's **exact head SHA** passes, the previously failing jobs are green, and no test or workflow file changed since the failing SHA. Otherwise "ready, not CI-verified" with the reason. Wording distinguishes "CI failure resolved" from "defect fixed". |
| Delivery | `entourage-chat.ts` `recordRoundMessage`, `cos/tick.ts` | Round messages are tied to the notebook thread, shown once, retracted on erasure or re-acceptance; questions disappear once the thread moves on. CoS stays quiet for round objectives that are short, or have a fix branch awaiting CI. The graph shows round objectives as real CoS work. |
| Mentor | `rounds.ts` `allowedDecisions` | Judgment and challenge: quiet, note, tell. A Mentor `act` or `ask` is downgraded in code. |
| Guru context | `cos/dispatch.ts` | Coaching context follows an active Guru-owned remit with a current acceptance, not keywords, and never another lead's work. |
| Status | `responsibilityStatus` | "What's FirstMate doing?" returns permissions, open threads, attempts and the last round. |

Decisions applied (George, 2026-12-08): event-driven with bounded periodic recovery; Mentor gives judgment and challenge; self-improvement must not become busywork (every message is a cost; the judge is told so and `note` is silent); executable code is not landed autonomously (George says "land it"); green CI is described as resolving the CI failure only.

## 3. Known gaps (not done)

1. **Worker isolation.** Prepare-only is stated in the brief and enforced at CoS dispatch, not inside FirstMate or crew. Per George's decision, a prompt is not security; OS-level isolation is a separate ticket, and until it lands this is a known gap.
2. **Creative Director and Librarian signals** are only work outcomes and initiative findings. Design-lab and public-research signals are not wired as separate readers.
3. **Guru context isolation** has no dedicated test yet (dispatch starts real background jobs).
4. **Landing classes.** Automatic landing of safe declarative changes is not implemented; every round fix waits for George.
5. **Cadence editing in chat** is not implemented; defaults are in `CADENCE_MS`.

## 4. Tests

`cli/src/command/__tests__/entourage-rounds.test.ts` (13): proposal/confirm for the three rejected phrasings, same-turn and replayed confirmation, narrowing and unclear replies; zero judge calls across 100 idle rounds and one call per change; one round objective under concurrent and replayed ticks, routed with branch and `prepare`; Mentor downgrade; retry then ask with no third attempt; fix told only after the exact-SHA check and the branch push; daily cap, pause and `FLYD_ENTOURAGE=0`; a positive dispatch control and a narrowed-remit refusal through `cosTick`; erasure scrubbing; exact-SHA verification cases (resolved, tests changed, workflow changed, wrong SHA, still failing, failing job missing).

Run per AGENTS.md: `cd cli && npm run lint && npm run build`, the entourage tests, the four CoS suites, full `npm test`.

## 5. Mac acceptance (outstanding)

1. Pull, run the mandated verification and Memory 2.0 audit, rebuild and restart Core.
2. Give FirstMate a real repo with Actions and a valid `GITHUB_TOKEN`. Break CI on purpose; confirm one thread, one round objective, a fix on `flyd/round-*`, a push of that branch only, and one chat message after the exact-SHA run. Check `main` was not touched.
3. Run Guru and Librarian rounds for a week; record each message George keeps or dismisses.
4. Confirm idle days cost zero model calls in the metered ledger under `runtime/agenda-tick:entourage-rounds`.
5. Record the receipt (SHA, commands, results, Core restarted). Until then: **merged but unverified**.

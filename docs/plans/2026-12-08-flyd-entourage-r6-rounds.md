# Flyd — Entourage R6: rounds, signals, notebooks

**Date:** 2026-12-08
**Status:** Plan of record for fixing R5. Not built.
**Code basis:** `main` at `4baa0cd`. On Linux: `tsc` clean; `entourage.test.ts` + the four CoS suites pass (110/110). Not run on the Mac.
**Builds on:** [R5](2026-12-05-flyd-entourage-r5-leadership-first-implementation.md), [product contract](../product/flyd-entourage.md). Not to be confused with the R6 *workspace* plan.

## 0. The problem with R5

R5 built ownership, a leader review and a decisions log. Nobody on the staff ever starts work:

- `command/entourage/checkpoints.ts` says it outright: *"An ongoing remit alone is not a licence to schedule recurring work."* After the first objective, a member is idle until George hands off work or books a dated check.
- A checkpoint is always a read-only **Knowledge** review told *"Do not dispatch other domains"*, even for FirstMate. It can report that CI is red but can't fix it.
- Members have no signals, so there is nothing for them to notice.
- A member's memory is a list of objective ids plus one-line decisions. There are no open threads, no watch list and no record of what was tried.
- Acceptance is a regex over George's words. "Don't let Grafix slip — look after it", "FirstMate, Grafix is yours now" and "Keep an eye on Grafix" are all rejected (checked against the current `STANDING`/`REFUSAL` patterns).
- Guru only gets coaching context if `objective.words` contains a keyword like "habits" (`cos/dispatch.ts` `guruRemit`).

**R6 adds the missing layer and keeps everything else.** Members do rounds on the existing agenda tick, watch real signals, keep a notebook, and can open real CoS work within permissions George accepted. Everything R5 got right stays: leads, responsibilities, leader review, `outcomeOf`, decision handover, erasure, `FLYD_ENTOURAGE=0`.

## 1. The behaviour R6 must produce

> George: "FirstMate, look after Grafix."
> Flyd: "FirstMate will look after Grafix: watch CI on main, look into breaks and fix them on a branch with tests. It won't merge, deploy or contact anyone. OK?"
> George: "yes"
>
> *Two days later, nothing said in between.*
> Flyd: "Grafix CI broke on this morning's commit. FirstMate found it, fixed it on `fix/…`, tests pass. Land it?"

Idle days produce no messages and no model calls.

## 2. Tickets

| # | Ticket | Files |
|---|---|---|
| R6-1 | Acceptance by proposal and confirmation, not regex | `runtime/assistant-tools.ts`, `entourage/responsibilities.ts` |
| R6-2 | Notebook per responsibility | `entourage/responsibilities.ts` (+ `entourage/notebook.ts`) |
| R6-3 | Signals per lead, zero-model delta | new `entourage/signals/*.ts`, `evidence/adapters/github-rest.ts` |
| R6-4 | Rounds on the agenda tick | new `entourage/rounds.ts`, `runtime/agenda-tick.ts` |
| R6-5 | Rounds open real CoS work | `cos/objectives.ts`, `cos/types.ts`, `cos/intake.ts`, `cos/tick.ts` |
| R6-6 | Permissions and limits per responsibility | `entourage/responsibilities.ts`, `cos/dispatch.ts`, `cos/tick.ts` |
| R6-7 | Delivery and "what's FirstMate doing?" | `conversation-view/entourage-chat.ts`, `organisation.ts`, `assistant-tools.ts` |
| R6-8 | Guru context fix | `cos/dispatch.ts` |
| R6-9 | Tests, Mac acceptance, docs | `__tests__/entourage-rounds.test.ts`, `docs/product/flyd-entourage.md`, `AGENTS.md` |

Order: R6-1, R6-2 and R6-3 in parallel → R6-4 → R6-5 and R6-6 → R6-7 and R6-8 → R6-9.

---

### R6-1 — Acceptance by proposal and confirmation

Replace the regex gate with two steps:

1. `responsibility assign` writes a **proposal**: lead, subject, watch list, permissions (R6-6) and cadence. It's stored as `state: "proposed"` with the proposing turn id, and Flyd states it in one plain sentence.
2. George's **next** message confirms or declines it. Confirmation is checked on George's real message (`context.userMessage`), not on model arguments: a short affirmative ("yes", "ok", "do it", "go") or an edit ("yes but don't fix, just tell me"). Edits change the proposal, which gets re-stated once.
3. Proposals expire after 24 hours or when George moves to another subject.

Remove the rule that the subject must appear word for word in George's message. Resolve the subject from the message, from `chatScope.project`, or by a single exact match in `readProjects()`. If it's ambiguous, ask once.

Keep the current guards: background agents and job comments can't propose or confirm, hypotheticals are ignored, and revoke/pause behave as now.

**Tests:** the three phrasings above get accepted after "yes"; "what if you looked after Grafix?" doesn't create a proposal; "no" or silence leaves nothing active; a replayed confirmation doesn't create a second responsibility.

### R6-2 — Notebook

Add a bounded notebook to `StandingResponsibility`:

```ts
notebook: {
  watching: SignalSpec[];                // R6-3; fixed at acceptance, editable by George
  threads: Array<{                       // ≤ 20 open, oldest closed first
    id: string; title: string;           // "CI red on main since a1b2c3"
    state: "open" | "acting" | "waiting_george" | "closed";
    evidenceRefs: string[];              // signal revisions, objective ids, run links
    attempts: Array<{ objectiveId: string; outcome: Outcome; at: string }>;  // ≤ 5
    opened: string; updated: string;
  }>;
  lastRound?: { at: string; signalRevision: string; decision: string };
}
```

- Writes go through `mutateResponsibility`, so they get its lock, revision and erasure scrub. `purgeChatErasedResponsibilities` also clears notebooks.
- No personal facts go in a notebook. It holds work state and evidence refs only; understanding of George stays in Memory 2.0.
- The leader review (`reviewWithLead`) and the round judge (R6-4) read the notebook. CoS intake gets the open threads instead of only `responsibilityStatus()`.

### R6-3 — Signals

Each signal is a pure, deterministic reader that returns `{ revision, facts }` or `unknown`. **None of them calls a model.**

| Lead | Signal | Source | Status today |
|---|---|---|---|
| FirstMate | CI on the default branch | **New:** read-only `GET /repos/{o}/{r}/actions/runs` and `/runs/{id}/jobs` in `github-rest.ts`, using `GITHUB_TOKEN`/`GH_TOKEN`. Job names, failed step and run URL only; no log bodies stored | Missing, must build |
| FirstMate | Outcomes of linked objectives | `outcomeOf()` of the responsibility's objectives (short / unverified / failed) | Exists |
| Creative Director | Lab outcomes and send-backs on owned subjects | Design Mate lab records, `leaderReview` | Exists |
| Librarian | New material on an owned topic | Evidence Engine bounded search, only under existing `initiative.public-research` consent | Exists, consent-gated |
| Guru | Commitments due or overdue; upcoming events tied to an owned area | Agenda items + the existing Google Calendar adapter (`connectors/google-calendar.ts`) under its existing grant | Exists, consent-gated |
| Mentor | Outcomes across the venture's objectives; public research on the venture's market | Linked objectives + Evidence Engine (consent-gated) | Weak; say so in Mentor's proposal |

`revision` is a hash of the relevant state (e.g. latest default-branch run id and conclusion). A missing token, 403, revoked consent or offline source gives `unknown`, which never counts as "all clear" and never triggers action.

Consent is checked at every read via the existing source contracts. A signal George hasn't consented to is left out of the proposal (R6-1) with one line saying what it would need.

### R6-4 — Rounds

One new agenda-tick job, `entourage-rounds`, placed beside `entourage-checkpoints`.

```
for each active responsibility whose cadence is due:
  for each watched signal: read → revision
  if every revision equals notebook.lastRound.signalRevision → stop (no model call)
  claim key = sha(responsibilityId, combinedRevision) in the event store; if already claimed → stop
  judge (one quick-model call):
      input  = lead charter + notebook (open threads, attempts) + the delta facts + allowed actions
      output = { decision: "quiet" | "note" | "act" | "ask", threadId?, title, reason, nextStep? }
  enforce in code: "act" only if the permission exists (R6-6) and limits allow; otherwise downgrade to "note" or "ask"
  quiet → record lastRound only
  note  → open/update a thread, no objective, no message
  act   → R6-5
  ask   → one George-only decision through the existing decision handover
```

- **Cadence** is checked deterministically by lead. FirstMate's CI read every 15 minutes is cheap and model-free; the judge only runs on change. Librarian runs daily, Guru daily in the morning (George's timezone), Mentor weekly, and Creative Director on lab events. George can change cadence in chat.
- `usesModel` is set per run. Idle rounds take the existing background backoff path with `usesModel: false`.
- Existing dated checkpoints keep working. Internally they become a forced round on that date, so they can act within permissions instead of being Knowledge-only.
- **Judge rules in code, not in the prompt:** a red build that already has an open thread with an active objective → quiet. A red that goes green while queued → close the thread and cancel the queued objective quietly. Two failed attempts on a thread → `ask`, never a third attempt.

### R6-5 — Rounds open real CoS work

- New `openRoundObjective()` in `cos/objectives.ts`, with a deterministic id `obj-ent-round-<sha(claim key, threadId)>` created under `mutateObjective`'s lock, following the pattern of `openStandingResponsibilityObjective`.
- `origin.surface: "round"` (a new member of the union). Update every exhaustive switch. `"initiative"` stays read-only and untouched.
- `words` is the thread title plus the delta facts, **marked as generated by the lead**. `acceptedFrom` points at George's confirming turn. Generated text is never presented as George's words; this follows the existing `intakePrompt()` rule.
- `lead` = the owner, `responsibilityId`, `standingAcceptanceId`, `threadId`. Routing goes through `routeWork` with `owner` set, so FirstMate's round goes to Coding and the Creative Director's to Creative. **Remove the "Knowledge only, do not dispatch other domains" restriction** for round objectives; the permission set (R6-6) is the limit now.
- The brief's `doneWhen` comes from the thread: e.g. "CI green on the fix branch; failing test now passes; no unrelated changes".
- On a terminal outcome, `finish()` writes the attempt into the thread: `verified` → `waiting_george` (land) or `closed` (if landing is permitted); `short`/`unverified` → retry once with a rebrief, then `ask`.

### R6-6 — Permissions and limits

Each responsibility carries `mayDo`, fixed at acceptance and shown in the proposal sentence:

| Action | Meaning | FirstMate default | Others |
|---|---|---|---|
| `look` | Read signals, read repo/files, research | on | on |
| `prepare` | Local, reversible work: reproduce, draft, branch, build, test | on | on (drafts, labs, research notes) |
| `land` | Merge/push George's own repo under the existing `FLYD_AUTONOMY` policy | **George decides at acceptance** (see §4) | n/a |
| outward | Send, contact, publish, deploy, spend, delete, credentials | **never**, by locked decision | never |

- Checked at **dispatch** (extend `standingAcceptanceCurrent` to cover `mayDo`) and at the **effect boundary** (FirstMate/crew before commit/push; Design Mate before committing to George's project copy).
- **Limits per responsibility:** one active round objective at a time, a daily cap on round objectives (default 4), and two attempts per thread. Round objectives use at most **one** `FLYD_COS_MAX_ACTIVE` slot and queue behind George's own work. Model calls count against the existing `lib/metered-budget.ts` caps; when the cap is reached, rounds go deterministic-only and the thread notes it.
- Pausing stops rounds and new dispatch immediately. Revoking also cancels queued round objectives, as R5 does for checkpoints.

### R6-7 — Delivery

- **Chat only**, through the existing `recordEntourageChat` → Flyd path. Flyd speaks only for:
  - a verified result that needs a word ("land it?");
  - a verified result George would want to know (landed fix, significant finding), bundled into the next natural turn or one end-of-day line;
  - a decision only George can make (an `ask` round, or two failed attempts).
- Never for `quiet` or `note` rounds, retries or routine checks.
- **The graph window** shows round objectives under their team, labelled with the lead and thread title. The final state comes from `outcomeOf()`. Nothing is drawn when idle.
- **"What's FirstMate doing?" / "Anything on Grafix?"** reads the notebook: open threads, last round, the last verified result. Extend `responsibilityStatus()` for this.

### R6-8 — Guru context

Replace the keyword test in `cos/dispatch.ts` with the accepted remit. If the objective belongs to an active responsibility with `lead === "guru"`, use `lifeCoachTask` with `readLifeCoachContext()`, subject to the existing coaching consent. Guru context must never enter Mentor's or FirstMate's inputs. Add a test for that.

### R6-9 — Tests, docs, acceptance

**Fixture tests** (`entourage-rounds.test.ts`):

- acceptance phrasings and confirmation replay (R6-1);
- idle → zero judge calls across 100 ticks;
- CI green→red → one claim, one thread, one round objective, routed to Coding with lead FirstMate; replay, restart and two concurrent ticks → still one;
- red→green while queued → cancelled quietly;
- two failed attempts → one `ask`, no third objective;
- a missing permission downgrades `act` to `ask`, and the effect boundary refuses a forged objective;
- pause mid-round → no dispatch; revoke → queued round objectives cancelled;
- budget cap reached → deterministic-only;
- erasure → notebook scrubbed;
- Guru context isolation (R6-8).

**Required suites** per AGENTS.md: `npm run lint`, `npm run build`, the entourage tests, and the four CoS suites (`cos-chain`, `cos-steer`, `cos-end-to-end`, `cos-waiting`); full `npm test` before release.

**Docs:** rewrite the "Conversation controls" and checkpoint sections of `docs/product/flyd-entourage.md`. Update the AGENTS.md Guardrails entry so that rounds are permitted within `mayDo`, and remove "the remit alone is not a licence to schedule recurring work".

**Definition of done (installed Mac):**

1. FirstMate owns one real repo with Actions. A real CI break is noticed with nobody asking, fixed and verified, then landed per George's choice.
2. Guru and Librarian each run at least one week of rounds. Each raises at least one thing George finds useful, with zero invented or leaked content.
3. An idle day costs zero model calls and produces zero messages, checked from the metered budget log.
4. The graph and chat agree on every outcome, including short and unverified ones.
5. Verification receipt per AGENTS.md, including the Memory 2.0 audit on pull. Anything not run on the Mac is reported as **merged but unverified**.

## 3. Out of scope

Unchanged from R5: no outward actions, no agent-to-agent front door, no new `DomainId`, no roster UI, no per-member memory store.

## 4. Decisions George needs to make before R6-6 is built

1. **Landing.** Should FirstMate be able to land verified fixes on George's own repos without asking (allowed by current `FLYD_AUTONOMY=trusted` for George's own work), or should every round fix wait for "land it"? Proposed: ask at acceptance, defaulting to wait.
2. **Cadence.** Are the defaults right (FirstMate CI every 15 min with the model only on change; Librarian and Guru daily; Mentor weekly)?
3. **Mentor.** Its signals are thin. Should it ship in R6 with research and objective outcomes only, or wait until there's a real business source?

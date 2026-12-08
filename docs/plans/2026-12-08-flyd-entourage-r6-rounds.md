# Flyd — Entourage R6: rounds, signals, notebooks

**Date:** 2026-12-08
**Status:** Plan of record for fixing R5. Not built. **Amended 2026-12-08** with George's decisions (§4) and the Octopus review (PRs #461–#470; see §5).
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
| `landDeclarative` | Land safe declarative changes (prose and content files in the remit's path class) automatically; code always waits for "land it" | stated in the proposal sentence (see §4.1) | same rule |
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

## 4. Decisions George made (2026-12-08)

1. **Landing.** Safe declarative changes land automatically. Executable code does not: a round's code fix is prepared on a branch, checked, and waits for "land it". **Core is the only thing that lands work Flyd started**: Core names a branch in the brief, the worker pushes only that branch, and Core lands it from its own clone by fast-forward push (never touching George's working copy). A probe confirms the run's commits did not reach the default branch by another route; George pushing his own work in the meantime is normal and trips nothing. "Safe declarative" is decided in code from what the change touches (prose and content files inside the path class named in the remit's proposal sentence; nothing executed or that changes execution; under the size cap; every effect probe passing; one revertible commit). One file outside the class makes the whole change wait. Detail: PR #465.
2. **Cadence.** Event-driven operation with bounded periodic recovery. Signals that have a channel Flyd already holds are push (Flyd's own work and outcomes, local files). The rest use cheap conditional reads (GitHub with ETags, calendar with a sync token). A change writes a durable dirty mark and requests a command wake, and rounds run from that wake, so they start in seconds, not at the next 5-minute tick. Every signal also has a recovery interval, so a dropped event or a sleeping Mac is caught within a stated bound. Wake-on-change becomes default-on; `FLYD_COS_BRIDGE=0` remains the rollback. Detail: PR #462.
3. **Mentor.** Judgment and challenge, not another management layer. Mentor holds no signals and runs no rounds. It is called to challenge a remit proposal or retirement, a plan that touches a venture's direction, and unasked work before it is shown. The Mentor row in the R6-3 signal table is dropped. Detail: PR #463.

Also decided: Flyd may change its own methods without asking (skills, watches, role cards, bounded settings) with independent verification, history, undo and automatic rollback (PR #461); the self-remit is on by default and cannot raise its own authority (PR #463).

## 5. How the Octopus review changes these tickets

R6 stays the spine. Two tickets are *built as* the corresponding Octopus PR, and three get one added rule. Nothing below adds a store, a tick or an orchestrator.

| Ticket | Change | Source |
|---|---|---|
| R6-1 | Unchanged. Additionally exports `confirmFromGeorge()` so later proposals (remits, service connections, widgets) use one confirmation rule. | system map §7 |
| R6-2 | Unchanged. | — |
| R6-3 | **Built as PR #462.** A signal is a descriptor file naming one of a closed set of reader kinds, not per-lead TypeScript. Each kind is push or conditional-poll, with a recovery interval. `unknown` is still never "all clear". Mentor row removed. | #462 |
| R6-4 | Rounds are selected by a push event, a due poll or the recovery sweep, and run from the command wake as well as the agenda tick (one lock across processes). Same claim key, same zero-model idle. Fixed 15-minute and daily cadences become per-kind minimums. A fifth decision, **tell**, is added to quiet / note / act / ask: one plain line to George, no objective. A watch George asked for always tells on change; a reading from the public web can tell but never act. | #462 |
| R6-5 | A round objective is briefed to **push only the branch Core named** (`flyd/<objectiveId>-<runKey>`) and Core lands it or asks. Its `doneWhen` is written by code from the thread as probe items (for a CI fix: CI green on the branch; the change touches only the expected paths; the run's commits are not on the default branch). With no outcome probe available, the round's decision is downgraded to `tell` or `ask` in code. `verified` means every item was an outcome probe that passed; anything judged makes it `reviewed`. On `verified` or `reviewed` the thread moves to `waiting_george` ("land it?"); on `short` or `unverified` it retries once with a re-brief, then asks. `firstmateRequestBody()` gets a Flyd-initiated form: generated-brief heading, named branch, and no delegation of merging or pushing. | #465, #468 |
| R6-6 | **Built as PR #465.** `mayDo` becomes `{ look, prepare, landDeclarative }`; there is no "land code" permission. All checks for Flyd-initiated work go through one `formAuthority()` at dispatch, after any wait, and at the landing. Readings, threads and objectives carry a taint mark when their content came from the web or a tool; tainted work may be noted, never acted on alone. Outward stays never. | #465 |
| R6-7 | Unchanged. Delivery timing may later be adjusted only by George's explicit words ("tell me sooner", "too much"), never by his silence. | #470 |
| R6-8, R6-9 | Unchanged. R6-9's tests gain: push-channel-killed recovery; declarative change lands and one code file blocks it; round without a probe is downgraded. | — |

Build order and release gates for R6 together with the ten PRs: `docs/plans/octopus-inspired/00-sequence.md` (on each of the ten PR branches). R6-1, R6-2, the CI reader and minimal rounds are the Stage 1 thin slice (the first unasked fix, live on the Mac before anything else); the rest of R6 is Stage 3.

## Binding amendment — enforced autonomy and real outcome proof (2026-12-08)

This amends R6-3/4/5/6 and overrides weaker Stage 1 statements; align with Octopus shared `00-system.md` §12 and `00-sequence.md` final correction. No code implementation is asserted.

- **Worker isolation:** R6-5 may not dispatch an autonomous git-writing FirstMate worker on prompt instructions alone. Use a restricted worker identity (or fork/broker enforcing target ref server-side) unable to write/merge to default branch, alter branch protection, or access Core's landing credential. Exercise denial of malicious direct push/API merge/force-push/token reuse on the actual harness. If not enforceable, limit Stage 1 to isolated preparation; a detective commit probe alone is insufficient.
- **Specific proof:** R6-5's green-CI / allowed-diff / branch-presence probes are necessary transport checks, not confirmation of a fix. Bind a reproducible baseline failure to a targeted passing check at the exact candidate SHA, plus regressions and test-weakening checks. Without it, report reviewed/unverified, not fixed. Revalidate on the landed revision.
- **Attention:** The “Land it?” question, even accepted, counts as user attention cost. Value per unnecessary interruption matters more than number of outcomes or proportion approved. Silence and reply timing reveal no approval or preference.
- **Schedule:** Stage 1 is the first activation, not a block on all independent later-stage implementation. Keep unapproved capabilities off until their own gates pass; keep Mac/consent/erasure/rollback gates real.
- **Judgment:** A future R6 remit must be able to surface unrequested worthwhile problems or opportunities, not only operational alerts. Public research may inspire investigation and proposal-only preparation through a CoS-authored task specification, never direct worker commands or authority from external content.
- **Authority:** T3 executable changes still require explicit approval today. Any later autonomous reversible-code class needs separate fresh George authorization, restricted effects and demonstrable safety. T4 remains governed.

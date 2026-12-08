# Flyd — Entourage R6: rounds, signals, notebooks

**Date:** 2026-12-08
**Status:** Planning-only proposal for R5 corrections; not authorized to begin, not built or merged. Stage 1 noticing and prepared-fix modes are not activation-ready; Mac isolation and final tell()/ownership corrections remain unverified. Revised 2026-12-08 with George's decisions (§4); built together with PRs #461–#470 on one sequence (`docs/plans/octopus-inspired/00-sequence.md`).
**Code basis:** `main` at `6dd14e0` (unchanged in the files this plan touches since `4baa0cd`). On Linux: `tsc` clean; `entourage.test.ts` + the four CoS suites pass (110/110). Not run on the Mac.
**Builds on:** [R5](2026-12-05-flyd-entourage-r5-leadership-first-implementation.md), [product contract](../product/flyd-entourage.md). Not to be confused with the R6 *workspace* plan.

**Readiness synchronized with the Octopus sequence (2026-12-08):** Only five bounded independent leaves are specified as buildable on paper: dead ledger/registry cleanup, feedback recording at existing code points, failover parity tests, capability-gap recording, and Mac inspection of the external FirstMate harness. None has been started by this revision. Stage 1A's tell-path fix was corrected after the last independent pass and has not been re-reviewed; candidate quality may produce noise, and `initiative.curated` consent remains off without George's separate action. Stage 1B may ultimately run notice-and-ask without a worker, but unattended code-writing remains blocked pending OS-level isolation proof (including worker sign-in, clipboard/screen access, local services and job-directory ownership). A GitHub Actions token and third-party branch-deploy constraints must be established for repo CI evidence. The same unmodified check passing on an exact commit proves only a CI symptom resolved, not underlying root cause. The proposed restriction on Flyd's own executable self-landing is an explicit open George decision; this documentation does not enact it. No user setup, implementation, test run or merge is authorized here.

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

> George: "Look after Grafix."
> Flyd: "I'll watch CI on main and, when a job breaks, prepare a fix: an isolated worker writes it, I push it to a branch named `flyd/…` so the checks run, and I ask you before anything lands. I won't merge, deploy or touch your working copy. OK?"
> George: "yes"
>
> *Two days later, nothing said in between.*
> Flyd: "Grafix CI broke in the `build` job, at the `typecheck` step, on this morning's commit. I have a change ready. Checked: that step and the job pass on that exact change, with the tests, workflow and build scripts untouched. It changes one file: `src/export/palette.ts`. That resolves the CI failure; I can't tell from this whether anything behind it is also wrong. Land it?"

Idle days produce no messages and no model calls. Flyd speaks in its own voice; leads are accountability roles behind it.

## 2. Tickets

| # | Ticket | Files |
|---|---|---|
| R6-1 | Acceptance by proposal and confirmation, not regex | `runtime/assistant-tools.ts`, `entourage/responsibilities.ts` |
| R6-2 | Notebook per responsibility | `entourage/responsibilities.ts` (+ `entourage/notebook.ts`) |
| R6-3 | Signals per lead, zero-model delta | new `entourage/signals/*.ts`, `evidence/adapters/github-rest.ts` |
| R6-4 | Rounds, from the command wake and the agenda tick | new `entourage/rounds.ts`, `runtime/agenda-tick.ts`, `command/scheduler.ts` |
| R6-5 | Rounds open real CoS work | `cos/objectives.ts`, `cos/types.ts`, `cos/intake.ts`, `cos/tick.ts` |
| R6-6 | Permissions and limits per responsibility | `entourage/responsibilities.ts`, `cos/dispatch.ts`, `cos/tick.ts` |
| R6-7 | Delivery (`tell()`) and "what are you looking after?" | new `entourage/tell.ts`, a `noticed:` record in `runtime/delivered.ts`, `noticedPromptBlock()` in `runtime/session-briefing.ts`, the `noticed(key)` tool; `organisation.ts`, `assistant-tools.ts` |
| R6-8 | Guru context fix | `cos/dispatch.ts` |
| R6-9 | Tests, Mac acceptance, docs | `__tests__/entourage-rounds.test.ts`, `docs/product/flyd-entourage.md`, `AGENTS.md` |

Order: `tell()` (the core of R6-7), R6-1, R6-2, one hard-coded CI reader and minimal R6-4/R6-5 form the Stage 1 slice. R6-6 in full is built as PR #465 in Stage 2. R6-3 in full (built as PR #462), the rest of R6-7, R6-8 and R6-9 are Stage 3.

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

Each signal is a pure, deterministic reader that returns `{ revision, facts }` or `unknown`. **None of them calls a model.** A signal is a descriptor file naming one of a closed set of reader kinds (PR #462); the table below is the starting set. Stage 1 hard-codes the first row only.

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

One function, `runRounds()`, called from the command wake when a signal is marked dirty and from an agenda-tick job (`entourage-rounds`, beside `entourage-checkpoints`) for due polls and the recovery sweep, under one cross-process lock.

```
for each active responsibility with a dirty, due or overdue-for-recovery signal:
  for each such signal: read → revision      ("unknown" is recorded and never treated as all clear)
  if every revision equals notebook.lastRound.signalRevision → stop (no model call)
  claim key = sha(responsibilityId, combinedRevision) in the event store; if already claimed → stop
  judge (one quick-model call):
      input  = lead charter + notebook (open threads, attempts) + the delta facts + allowed actions
      output = { decision: "quiet" | "note" | "tell" | "act" | "ask", threadId?, title, reason, nextStep? }
  enforce in code:
      a watch George asked for            → at least "tell"
      a tainted reading (web, research)   → at most "tell"
      "act" only if formAuthority allows (R6-6), an outcome probe exists (R6-5) and limits allow; otherwise "tell" or "ask"
  quiet → record lastRound only
  note  → open/update a thread, no objective, no message
  tell  → one line to George through tell() (R6-7); no objective
  act   → R6-5
  ask   → one George-only decision through the existing decision handover
```

- **Cadence** is per reader kind (PR #462): push where Flyd holds a channel, conditional polling otherwise, plus a recovery interval. The judge runs only on change.
- `usesModel` is set per run. Idle rounds take the existing background backoff path with `usesModel: false`.
- Existing dated checkpoints keep working. Internally they become a forced round on that date.
- **Judge rules in code, not in the prompt:** a failing job that already has an open thread with an active objective → quiet. A failure that clears while queued → close the thread and withdraw the queued objective without a message. Two failed attempts on a thread → `ask`, never a third attempt.

### R6-5 — Rounds open real CoS work

- New `openRoundObjective()` in `cos/objectives.ts`, with a deterministic id `obj-ent-round-<sha(claim key, threadId)>` created under `mutateObjective`'s lock, following the pattern of `openStandingResponsibilityObjective`.
- `origin.surface: "round"` (a new member of the union). Update every exhaustive switch. `"initiative"` stays read-only and untouched.
- `words` is the thread title plus the delta facts, **marked as generated**. `acceptedFrom` points at George's confirming turn. Generated text is never presented as George's words.
- `lead` = the owner, `responsibilityId`, `standingAcceptanceId`, `threadId`. Routing goes through `routeWork` with `owner` set.
- **Before any worker starts, the thread pins the evidence**: for a CI break, the commit where the job failed, the job name, the workflow path and the run URL.
- **`doneWhen` is written by code as probe items** (PR #468), not as free text. For a CI repair: the step and job that failed pass at the exact candidate commit with tests, workflow and build scripts byte-identical; the run's commits are not on the default branch. Every offer also lists the files changed. With no outcome probe available the round's decision is downgraded to `tell` or `ask`.
- **Code-writing work goes to the isolated executor** (PR #465), even when FirstMate is installed: a worker running as a separate unprivileged user, with no credentials and no remote, returning a bundle. Core pushes the work branch, reads CI, and lands. If isolation has not been proven on this Mac, no worker is started and the decision becomes `ask` ("want me to fix it?"); George's yes makes it his own request, handled as today.
- On `verified` or `reviewed`, `finish()` moves the thread to `waiting_george` with the probes' claim sentences ("land it?"), or lands it when `formAuthority` allows (R6-6). On `short` or `unverified`: one re-brief, then `ask`.

### R6-6 — Permissions and limits

Each responsibility carries `mayDo`, fixed at acceptance and stated in the proposal sentence:

| Action | Meaning | Default |
|---|---|---|
| `look` | Read signals, read repo and files, research | on |
| `prepare` | Reversible preparation: an isolated worker writes a change; Core pushes it to a `flyd/…` branch so checks run; drafts, labs, research notes | on |
| `landDeclarative` | Core lands safe declarative changes in the path class named in the sentence; code always waits for "land it" | stated in the sentence |
| `landClasses` | Narrow classes of code change George has explicitly granted for this remit | empty; only George adds one |
| outward | Send, contact, publish, deploy, spend, delete, credentials | never |

- Every check goes through one function, `formAuthority()` (PR #465), at dispatch, after any wait, and at the landing. `standingAcceptanceCurrent` becomes one of its inputs.
- **Limits per responsibility:** one active round objective at a time, a daily cap on round objectives (default 4), and two attempts per thread. Round objectives use at most **one** `FLYD_COS_MAX_ACTIVE` slot and queue behind George's own work. Model calls count against the existing `lib/metered-budget.ts` caps; at the cap, rounds go deterministic-only and the thread notes it.
- Pausing stops rounds, stops any running worker and prevents any push. Revoking also cancels queued round objectives, as R5 does for checkpoints.

### R6-7 — Delivery

- **Chat only**, through one function, `tell()` (**new code** in three small parts, because nothing existing carries a line into a chat turn without an objective: (1) a pending record in the `runtime/delivered.ts` store under its own `noticed:` key, which the existing `tellHeld()` does not read (a report held with `holdReport()` is released by the command tick as a native notification within seconds, so that path is not used); (2) a per-turn prompt block, `noticedPromptBlock()` in `runtime/session-briefing.ts`, added in `runtime/conversation-responder.ts` beside `agendaPromptBlock()` and in `composeMorning`, listing each pending item as one headline; (3) a chat tool `noticed(key)` that returns the item's material and sources and records it as told. Flyd calls it only when it is going to say the thing, in its own words; that call is what counts as an interruption. An item not taken up within a day is withdrawn and nothing is recorded as told. A native notification (`deliverOnce()`) is used only for kinds `lib/reaches-george.ts` already admits (a decision, a deliverable, a blocker). Flyd speaks only for:
  - a `tell` decision (something changed that he asked to hear about, or that the round judged worth one line);
  - a prepared result that needs his word ("land it?"), worded from the probes' claim sentences and never beyond them;
  - a result already landed under his limits, bundled into the next natural turn or one end-of-day line;
  - a decision only George can make (an `ask` round, or two failed attempts).
- Never for `quiet` or `note` rounds, retries or routine checks.
- Every tell and every ask is recorded as an interruption (PR #470), whether or not he accepts it.
- **The graph window** shows round objectives under their team, labelled with the thread title. The final state comes from `outcomeOf()`. Nothing is drawn when idle.
- **"What are you looking after?" / "Anything on Grafix?"** reads the notebook: open threads, last round, the last checked result. Extend `responsibilityStatus()` for this.

### R6-8 — Guru context

Replace the keyword test in `cos/dispatch.ts` with the accepted remit. If the objective belongs to an active responsibility with `lead === "guru"`, use `lifeCoachTask` with `readLifeCoachContext()`, subject to the existing coaching consent. Guru context must never enter Mentor's or FirstMate's inputs. Add a test for that.

### R6-9 — Tests, docs, acceptance

**Fixture tests** (`entourage-rounds.test.ts`):

- acceptance phrasings and confirmation replay (R6-1);
- idle → zero judge calls across 100 ticks;
- CI green→red → one claim, one thread, one round objective, routed to Coding with lead FirstMate; replay, restart and two concurrent ticks → still one;
- red→green while queued → cancelled quietly;
- two failed attempts → one `ask`, no third objective;
- a missing permission downgrades `act` to `ask`, and `formAuthority` refuses a forged objective;
- isolation setup absent → no worker process starts and the round asks;
- a watch George asked for changes → exactly one tell; a tainted reading → at most a tell;
- a repair that changes a test file is offered as reviewed, never verified;
- a push listener killed → the change is recovered once within the recovery interval;
- pause mid-round → no dispatch; revoke → queued round objectives cancelled;
- budget cap reached → deterministic-only;
- erasure → notebook scrubbed;
- Guru context isolation (R6-8).

**Required suites** per AGENTS.md: `npm run lint`, `npm run build`, the entourage tests, and the four CoS suites (`cos-chain`, `cos-steer`, `cos-end-to-end`, `cos-waiting`); full `npm test` before release.

**Docs:** rewrite the "Conversation controls" and checkpoint sections of `docs/product/flyd-entourage.md`. With the Stage 1 slice (when a round first runs), update the AGENTS.md Guardrails entry so that rounds are permitted within `mayDo`, and remove "the remit alone is not a licence to schedule recurring work".

**Definition of done (installed Mac):** the Stage 1 and Stage 3 activation gates in `docs/plans/octopus-inspired/00-sequence.md`, including its three hard release gates (no unauthorised effect; no false claim about what was checked; at least one unasked outcome George explicitly keeps or approves), plus:

1. An idle day costs zero model calls and produces zero messages, checked from the metered budget log.
2. The graph and chat agree on every outcome, including short, reviewed and unverified ones.
3. Verification receipt per AGENTS.md, including the Memory 2.0 audit on pull. Anything not run on the Mac is reported as **merged but unverified**.

## 3. Out of scope

Unchanged from R5: no outward actions, no agent-to-agent front door, no new `DomainId`, no roster UI, no per-member memory store.

## 4. Decisions George made (2026-12-08)

1. **Landing.** Safe declarative changes land automatically. Executable code is prepared, checked, and waits for "land it". "Safe declarative" is decided in code from what the change touches (explicit paths named in the remit's proposal sentence; never by file extension; nothing that is executed or that a build, workflow or policy reads). Detail: PR #465.
2. **Isolation.** A round never hands code-writing work to a process that runs as George. The worker runs as a separate unprivileged macOS user, with no credentials and no remote, and returns a bundle. Core does every Git operation that touches a remote. Until that isolation is proven on the Mac, a round that finds a break diagnoses it read-only and asks; it starts no worker. Detail: PR #465.
3. **Proof.** A round's CI repair is offered on one deterministic claim: the step and job that failed pass at the exact candidate commit with tests, workflow and build scripts byte-identical. That is "CI failure resolved", and Flyd says no more than that. Any change to tests or workflow makes it *reviewed*. Detail: PR #468.
4. **Cadence.** Event-driven operation with bounded periodic recovery. A change writes a durable dirty mark and requests a command wake; rounds run from that wake as well as from the agenda tick; every signal has a recovery interval. `FLYD_COS_BRIDGE=0` remains the rollback. Detail: PR #462.
5. **Mentor.** Judgment and challenge only: no signals, no rounds, no objectives. Mentor therefore has no row in the R6-3 table. Detail: PR #463.
6. **Attention.** Every line or question a round raises is recorded as an interruption, accepted ones included. Rejected and repeated asks are waste. No target rewards more rounds, tells or fixes. Detail: PR #470.

## 5. Where the detail lives

R6 owns remit acceptance (`confirmFromGeorge()`), the notebook, rounds, `tell()` and delivery. Four things it uses are specified elsewhere and are not repeated here: signal descriptors and readers (PR #462); `formAuthority()`, worker isolation, Core's Git operations and taint (PR #465); probes and their claim sentences (PR #468); interruption recording (PR #470). `command/firstmate.ts` is not changed by R6: Flyd-initiated coding does not reach FirstMate, and George's own requests to it stay as they are.

# Flyd — Entourage R4: full implementation

> **SUPERSEDED BY R5 (2026-12-05):** This R4 monitoring-first plan is historical, not implementation authority. Build [Entourage R5 — permanent leadership, elastic army](2026-12-05-flyd-entourage-r5-leadership-first-implementation.md) instead. R5 makes durable leaders and outcome ownership the product, not watching three signal feeds.

**Date:** 2026-12-05
**Status:** Superseded historical proposal. Not built. Supersedes the build order in [R3](2026-12-05-flyd-entourage-army-r3-behaviour-first.md) and [R2](2026-12-05-flyd-entourage-army-implementation.md); both stay as audit records.
**Authority:** [AGENTS.md](../../AGENTS.md), [Personal Intelligence PRD](../product/flyd-personal-intelligence-prd.md), [command architecture PRD](../product/flyd-command-architecture-prd.md), [Memory 2.0](2026-12-04-flyd-memory-v2-full-implementation.md).
**Code basis:** `main` at `a55db17`, read 2026-12-05. Claims about code below were checked against that tree; nothing here has been run on the Mac.

## 0. What R4 changes

R3 stopped at shadow proposals. That ships a notice, not an entourage. R4 delivers the whole loop in one release:

> **notice → judge → investigate → fix → verify → tell George only what matters**

across **three live responsibilities**, delivered through **chat and the graph window only**. No cards, no new panel, no roster.

The product sentence this release must make true:

> "FirstMate is keeping Grafix moving. CI went red on a commit this morning, it found the cause, fixed it on a branch, the tests pass. Say *land it* when you want it on main."

…and, more often, silence, because nothing needed George.

### What an entourage member is, in code

Not a process, persona, session or new team. A **responsibility**: a durable, George-accepted record that says *who* (an existing boss: FirstMate, Librarian, Creative Director, Life) owns *what subject*, *what outcome*, *which signals* it watches, and *which actions* it may take without asking. The agenda tick evaluates responsibilities; CoS does the work through the existing teams; Flyd stays the only voice.

### Out of scope (locked, not deferred for convenience)

- Sending, negotiating, haggling, paying, publishing or contacting anyone on George's behalf. Locked decision 2026-11-08: no outbound without explicit permission.
- External agent-to-agent front door.
- A `business` `DomainId`, Mentor role, or new worker transport.
- A responsibility dashboard, roster UI, cards, or a second notification path.
- Per-member memory stores or new persona prompts.

## 1. Tickets

| Ticket | Delivers | Depends on |
|---|---|---|
| ENT-0 | Completion truth: done ≠ succeeded, everywhere | — |
| ENT-1 | Responsibilities as a real feature (chat create/list/pause/revoke) | — |
| ENT-2 | Signals: GitHub Actions source + internal receipts + commitments, with delta/dedupe | ENT-1 |
| ENT-3 | Durable action grants per responsibility | ENT-1 |
| ENT-4 | The loop: judge → open CoS objective → teams → verify | ENT-0, 2, 3 |
| ENT-5 | Delivery: chat rules + graph window | ENT-0, 4 |
| ENT-6 | Three live responsibilities on the Mac | ENT-1–5 |
| ENT-7 | Release verification, rollback, docs | all |

ENT-0 and ENT-1 start in parallel. ENT-0 ships on its own as soon as it is green.

---

## ENT-0 — Completion truth

**Bug (confirmed in `cli/src/command/cos/tick.ts` `finish()`):** three different endings all call `report(..., "done")`:

| Ending | What the code records | Real meaning |
|---|---|---|
| Checker unreadable twice | `verificationRetry.attempts === 2`, report kind `blocked` | **unverified** |
| Checker says not met | `parked: { failure: true }`, report kind `blocked` | **shortfall** |
| George took it as is | `takenAsIs === finalsKey` | **accepted as is** |
| Checker says met | report kind `done` | **verified** |

`cli/src/conversation-view/organisation.ts` `stateOf()` (line ~70) paints any `objective.status === "done"` run as `done`. With proactive work flowing into the graph, a shortfall would show as success in the one place George looks.

**Fix — derived, no new stored field:**

1. Add `outcomeOf(objective): "verified" | "shortfall" | "unverified" | "accepted_as_is" | "cancelled" | "open" | "unknown"` in `command/cos/outcome.ts`, derived from the fields above plus the last report kind. Objectives with no trustworthy signal (pre-change history) return `unknown`.
2. Replace every success-asserting read of `status === "done"` with `outcomeOf()`. Inventory first: `grep -rn 'status === "done"\|"done"' cli/src/command cli/src/conversation-view cli/src/runtime/delivery.ts`. Bookkeeping reads (is it terminal?) stay on `status`.
3. Graph window: add `OrgState` values `short` and `unverified` (or map to existing `failed`/`review` if the Swift/web renderer can't take new states this release). Historical `unknown` renders as plain closed, not red, so old work doesn't suddenly look broken.
4. CoS status replies (`work_status`) say "came back short" / "couldn't verify" instead of "done".
5. Do not change `ObjectiveStatus`, report delivery, once-only reporting, parking or retry behaviour.

**Tests:** extend `cos-chain.test.ts` and organisation tests with the four endings + legacy objective + restart replay. Existing expectations that short/unverified work is terminally closed stay green.

**Done when:** no reader that claims success relies on `status` alone; graph, `work_status` and chat agree for all four endings.

---

## ENT-1 — Responsibilities

### Record

Stored as events on the existing SQLite spine (`intelligence/event-store.ts`) with a small rebuildable projection in `command/entourage/responsibilities.ts`. No JSON side-file, no second store.

```ts
type LeadId = "firstmate" | "librarian" | "creative-director" | "life";

interface Responsibility {
  id: string;                         // stable, derived from lead + subject
  lead: LeadId;                       // maps to an existing domain: coding | knowledge | creative | life
  subject: { kind: "project" | "topic" | "commitments"; id: string; label: string };
  outcome: string;                    // George's words, confirmed: "keep Grafix's CI green and engineering moving"
  signals: SignalSpec[];              // see ENT-2
  grantId?: string;                   // see ENT-3; absent = may only investigate and tell
  state: "active" | "paused" | "revoked";
  acceptedFrom: { sessionId: string; turnId: string };  // the chat turn where George said yes
  lastEvaluated?: { at: string; signalRevision: string };
  revision: number;
}
```

`subject.id` for projects must resolve through `council/projects.ts`. Never guess a project: if the name is ambiguous or unregistered, Flyd asks once in chat.

### Chat is the interface

George says *"keep Grafix moving"*, *"watch the AI-agent memory space for me"*, *"make sure I don't drop what I've promised people"*. Flyd:

1. Resolves lead, subject and signals; proposes the action classes (ENT-3) in one line.
2. On George's yes, records the responsibility with the turn reference.
3. Supports *"what are you looking after?"*, *"pause Grafix"*, *"stop watching X"*, *"let FirstMate land fixes itself on Grafix"* through the same path.

Implementation: one new Flyd tool `responsibility` (`create | list | pause | resume | revoke | grant`) beside `hand_off` / `work_status`, registered in `runtime/tool-policy.ts` as local and reversible (no new approval gate; George's yes in chat is the acceptance). A CLI mirror `flyd responsibility [list|pause|resume|revoke]` for dogfooding.

**Invariant:** a responsibility is attention, not permission. Creating one grants nothing beyond investigate-and-tell unless ENT-3 grants are attached in the same confirmed turn.

**Done when:** create/list/pause/revoke work from chat, survive Core restart, and revocation stops all future evaluation immediately.

---

## ENT-2 — Signals

R3's weakest point: without an outside source, Flyd only watches work it dispatched itself. R4 adds the source.

### New source: GitHub Actions

`evidence/adapters/github-rest.ts` reads blobs, issues and pulls; it does **not** read Actions. Add a read-only `ci` source:

- `GET /repos/{o}/{r}/actions/runs?branch={default}&per_page=10` and, for a failing run, `/actions/runs/{id}/jobs` (job names, failed step, log URL; no log bodies stored).
- Uses the existing `GITHUB_TOKEN`/`GH_TOKEN`. Registered as a source contract in `intelligence/sensors/source-contracts.ts` with its own consent (`entourage.ci`), granted per repo when the responsibility is accepted.
- Missing token, 403, or unreachable = `unknown`. Never green.

### Signal types per lead

| Lead | Signals (all existing or ENT-2) |
|---|---|
| FirstMate | `ci` red/green transitions on default branch; FirstMate run receipts; CoS reports for objectives on the subject; local test receipts already produced by FirstMate |
| Librarian | `initiative.public-research` results on a George-named topic (existing consent; Evidence Engine, bounded) |
| Life | Agenda items and commitments George stated in chat (existing agenda + memory facts); due/overdue transitions. No new personal sensing |
| Creative Director | Design Mate lab outcomes and send-backs on the subject (enabled in ENT-6 only if a design responsibility is accepted) |

### Delta and dedupe

Each evaluation computes, deterministically, with **zero model calls**:

- `signalRevision` = hash of the current relevant source state (e.g. latest default-branch run id + conclusion).
- If `signalRevision === lastEvaluated.signalRevision` → stop. Idle costs nothing.
- Otherwise classify the delta: `regression` (green → red), `recovered` (red → green), `stalled` (accepted objective past its own wait conditions), `due` (commitment due/overdue), `finding` (new research result), `noise` (anything else).
- Idempotency key = `responsibility.id + signalRevision + deltaKind`. Recorded as a claimed event before any action; a second tick or a second Core process sees the claim and stops.

**Done when:** fixture repos produce exactly one delta per real transition across restarts and concurrent ticks; unchanged state produces zero model calls.

---

## ENT-3 — Action grants

`intelligence/capabilities/authority-ledger.ts` is process-local, so grants must be durable and re-checked, not cached.

```ts
interface ResponsibilityGrant {
  id: string;
  responsibilityId: string;
  classes: Array<"investigate" | "reproduce" | "fix_on_branch" | "land">;
  target: { repo?: string; fingerprint: string };   // repo remote + root path, or topic id
  limits: { maxOpenObjectives: 1; maxObjectivesPerDay: number; maxAttemptsPerDelta: 2 };
  acceptedFrom: { sessionId: string; turnId: string };
  expiresAt?: string;
  state: "active" | "revoked";
}
```

| Class | Allows | Default |
|---|---|---|
| `investigate` | Read sources, read repo, run read-only analysis | On with every responsibility |
| `reproduce` | Run tests/builds locally in a worktree | On for FirstMate responsibilities |
| `fix_on_branch` | Commit a fix on a branch in a worktree, run tests, never touch `main` | Offered; George says yes per responsibility |
| `land` | Fast-forward a verified fix onto `main` and push | Off. Granted only when George explicitly says so |

Without `land`, a finished fix waits for George's *"land it"* in chat, the same pattern crew already uses (`/land`). That is the one routine word George gives; everything before it happens without him.

Grants are revalidated **at dispatch** (CoS) and **at the effect boundary** (FirstMate/crew before commit, before land). Revocation, expiry, a changed repo fingerprint, or a paused responsibility stops new effects; in-flight work finishes under its original grant or is cancelled if cancellation is safe. Nothing sends, publishes or deletes outside the repo.

**Done when:** every class is enforced at both boundaries in tests, grants survive restart, and revoke mid-flight never produces a new effect.

---

## ENT-4 — The loop

Runs as one job on the existing `runtime/agenda-tick.ts` (`defaultTickJobs`). No new daemon or clock.

```
for each active responsibility:
  delta = ENT-2 (deterministic, free)
  if none → done
  claim idempotency key
  judge (one bounded quick-model call, input = delta + subject state + lead charter lines)
    → quiet | record | investigate | fix | ask
  quiet/record → write event, no objective
  investigate/fix → openResponsibilityObjective()
  ask → one line to George through Flyd (ENT-5)
```

### Judge

A single structured call with a fixed schema. Inputs: the delta, current subject state, open objectives on the subject, recent dismissals for this responsibility, and 3–5 lines of lead standards from the existing prompts (FirstMate repo standards, Librarian sourcing rules). No new persona prompt. The judge cannot pick an action class the grant does not hold; that is enforced in code after the call, not in the prompt.

`recovered` with no open objective → `record`. A failure already tracked by an open objective → `quiet`. A `regression` with `fix_on_branch` granted → `fix`.

### Opening work

New `openResponsibilityObjective()` in `command/cos/objectives.ts`:

- **Deterministic id** from the idempotency key (not `openObjective()`'s random id). Created inside the existing `mutateObjective` lock; a second call is a no-op.
- `origin.surface: "responsibility"` (new member of the union in `cos/types.ts`; every exhaustive switch updated). Not `"initiative"`, which is read-only by contract and stays that way.
- `words` = the delta and the responsibility outcome, clearly marked as generated. George's original words are kept by reference (`acceptedFrom`), never re-labelled as something he just said.
- `entourage: { responsibilityId, grantId, deltaKind, signalRevision }` on the objective.
- Normal path from there: CoS intake → plan → dispatch → FirstMate/Librarian/Life → review → `finish()` → `outcomeOf()`.

### Capacity

User-requested work always comes first. Responsibility objectives may hold **at most one** of the `FLYD_COS_MAX_ACTIVE` slots (default 3) and queue behind user work. Per-grant limits: one open objective per responsibility, `maxObjectivesPerDay`, two attempts per delta, then park and tell George once.

### Closure back to the responsibility

On terminal outcome, write `lastOutcome` to the responsibility projection: `verified` fix → waiting for land (or landed if granted); `shortfall`/`unverified` → one attempt to rebrief, then ask George. The responsibility itself stays active after each objective closes.

**Done when:** a fixture repo going red produces exactly one objective, a FirstMate (or crew, in tests: fake team) fix on a branch, a verified outcome, and a responsibility projection that says so; repeating the same tick or restarting at any step produces no duplicate objective or effect.

---

## ENT-5 — Delivery: chat and the graph window

### Chat

Flyd speaks about responsibility work **only** for:

1. A verified outcome that needs a word from George (*"fixed on a branch, tests pass — land it?"*).
2. A verified outcome he would want to know even with nothing to do (a landed fix under `land` grant; a significant research finding), batched into the next natural turn or a single end-of-day line, not pinged per event.
3. A decision only he can make (two attempts failed; the fix needs a product call).

Never: idle checks, retries, internal status, `record`/`quiet` decisions, recovered CI with nothing open. Uses the existing CoS report → Flyd voice path; no new delivery queue. One voice: the user-facing line says "FirstMate" only where AGENTS.md already allows team names in Flyd's speech; otherwise "I".

### Graph window

- Responsibility-origin runs appear under their team like any CoS run, labelled with the responsibility (*"keeping Grafix moving"*), via `conversation-view/organisation.ts` / `cos-teams.ts`.
- Final state comes from `outcomeOf()` (ENT-0): verified, short, unverified, waiting-to-land.
- When nothing is running, the graph shows nothing for the entourage. No idle roster, no "alive" animation on a timer.

**Done when:** for each of the four outcomes, chat wording, `work_status` and the graph agree, including after reconnect.

---

## ENT-6 — Three live responsibilities

Each must run on George's Mac with real sources before ENT-6 is done.

| # | Lead | Subject | Grant | Acceptance |
|---|---|---|---|---|
| 1 | FirstMate | Grafix (or whichever repo George names, provided it has GitHub Actions on its default branch) | investigate, reproduce, fix_on_branch | One real red CI → verified fix on a branch → George says "land it" → main green. At least one red that Flyd correctly leaves alone (already tracked, flaky-then-green) |
| 2 | Librarian | One topic George names | investigate | At least one finding George rates useful that he had not asked about; zero repeats of dismissed findings |
| 3 | Life | George's stated commitments | investigate | A due commitment surfaced once at the right time; nothing invented; no private detail in any other responsibility's prompts |

Creative Director responsibility is supported by the same code but only switched on if George accepts one.

**Usefulness check (runs alongside, not a gate before shipping):** for two weeks after go-live, log for each responsibility: deltas, objectives opened, verified outcomes, things Flyd raised that George would not have asked about, false alarms, dismissals, model calls per useful outcome. If a responsibility produces noise or nothing, narrow or pause it. Real usage decides what grows next, not the plan.

---

## ENT-7 — Release

### Tests (inside each ticket, not a separate phase)

- ENT-0: four endings × graph/status/chat; legacy objectives; replay.
- ENT-1: create/pause/revoke across restart; ambiguous project asks once.
- ENT-2: delta classification, dedupe across restart and two concurrent ticks, `unknown` on missing token, zero model calls when idle.
- ENT-3: each class enforced at dispatch and effect boundary; revoke before dispatch, while queued, mid-flight.
- ENT-4: end-to-end fixture: red → one objective → fake FirstMate fix → verified → waiting to land; crash at each step reconciles without duplicate effect; user work not starved at `FLYD_COS_MAX_ACTIVE`.
- ENT-5: chat silence for quiet/record/retry; one line for verified-needs-word.
- Life data never appears in FirstMate/Librarian inputs.

Per AGENTS.md: `cd cli && npm run lint && npm run build`, focused suites, and the CoS set (`cos-chain`, `cos-steer`, `cos-end-to-end`, `cos-waiting`), plus full `npm test` before release.

### Rollback

`FLYD_ENTOURAGE=0` stops evaluation and new responsibility objectives; existing objectives finish normally; CoS, FirstMate, memory and chat unchanged. `FLYD_COS=0` still disables CoS as before.

### Docs

Add `docs/product/flyd-entourage.md` (what a responsibility is, grants, delivery rules). Add one concise AGENTS.md entry under Guardrails pointing to it; prune nothing else.

### Definition of done

Not "tests green". Done when, on the installed Mac build:

1. Three responsibilities are live and survive restarts.
2. FirstMate has fixed at least one real CI break George didn't ask about, verified, landed on his word.
3. Librarian and Life have each raised at least one thing George found useful unasked, with no invented or leaked content.
4. Idle days cost zero model calls and produce zero messages.
5. The graph window never shows short or unverified work as done.

Report a verification receipt per AGENTS.md (SHA, commands, results, installed Core rebuilt/restarted and checked). Anything not run on the Mac is reported as **merged but unverified**.

## 2. Build order

1. **ENT-0** and **ENT-1** in parallel. Ship ENT-0 alone when green.
2. **ENT-2** and **ENT-3** in parallel.
3. **ENT-4**, then **ENT-5**.
4. **ENT-6** on the Mac, FirstMate first, Librarian and Life immediately after.
5. **ENT-7** receipt.

## 3. Risks to watch while building

- **Noise.** The delta gate and per-responsibility dismissals are the defence. If a responsibility talks more than it fixes, narrow its signals before touching anything else.
- **Grafix has no Actions.** Then pick a repo that does for responsibility #1; don't build a fake CI source.
- **Fix churn.** Two attempts per delta, then park and ask. Never loop.
- **Stale state.** Re-read the source at dispatch; a red that went green while queued cancels the objective quietly.
- **Scope creep toward "Bat".** Anything that would contact a person or spend money is out of this release by locked decision, however it is phrased.

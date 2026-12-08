# Technical specification O3 — Noticing, remits and unasked work

**Status:** Specification only; not implemented or authorized to begin. Activation depends on the source-verified readiness, open decisions and Mac gates in [00-sequence.md](00-sequence.md). **Code references read at:** `main` at `6dd14e0`. **PRD:** [03-standing-intentions-prd.md](03-standing-intentions-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Four small additions to the entourage module after R6 lands: a proposer, a monthly review, one seeded remit, and a prepare-only path for unasked work. No new record type. Flag: `FLYD_REMITS=off|shadow|on` covers proposals and unasked work. The self-remit has no flag of its own: it exists whenever the entourage is on, and George pauses it in chat like any remit.

## Noticing (PRD R0; Stage 1)

No new discovery engine. The existing cycle keeps its sources, scoring, consent checks, idempotency keys and retraction.

| File | Change |
|---|---|
| `cli/src/runtime/initiative/cycle.ts` | In the presentation block (the `mode === "on"` loop that today calls `recordActivity(initiativeActivity(candidate))`): call `tell()` (R6-7) with the candidate's material: project, source item with its `why`, question, source links. `countInitiativeCards` becomes a count of that day's `noticed:` records, keeping the one-a-day cap. `initiativeActivity` and the card write are removed |
| `cli/src/runtime/initiative/policy.ts` | `attention: "ambient"` today needs `sources.length >= 2`. Allow one source when every source is `local_operational` and the origin is not `council` |
| `cli/src/runtime/initiative/candidates.ts` | Candidate quality work lives here and is in scope for Stage 1: the existing deadline candidate (a `waiting` project with `due` and `next`) carries the due date and the `next` item as material; candidates of `origin: council` are not told (Council already owns how advisories are shown); the Scout cross-reference carries the item's own `why` instead of two overlapping words |
| `cli/src/runtime/initiative/research-cycle.ts` | A source-confirmed public finding is handed over the same way, marked tainted |
| `cli/src/runtime/initiative/outcomes.ts` | `recordInitiativeReview` eligibility is keyed on the delivered record for the finding. Today it returns `not_eligible` without a research event and an `initiative:research:` Activity card |
| `cli/src/runtime/session-briefing.ts`, `conversation-responder.ts` | `noticedPromptBlock()` (R6-7): pending findings as headlines in each turn's prompt and in `composeMorning`. Flyd fetches one with `noticed(key)` only when it will say it; untouched after a day → withdrawn |
| `cli/src/runtime/assistant-tools.ts` | New tool `finding_feedback(key, useful | not_useful | look_into)`, accepted only when the turn's user message is George's own. `not_useful` → `recordInitiativeReview`; `look_into` → the existing `hand_off`, creating an objective **he** originated |
| `cli/src/runtime/feedback.ts` (O10) | A finding Flyd actually said is recorded as an interruption of kind `told`; `finding_feedback` sets its answer |

Nothing in this path can dispatch, prepare or change a method. In Stage 1 that rests on what exists: the cycle only records, and an initiative outcome needs the existing `initiative.mandate` grant and is read-only. From Stage 2 `formAuthority` and taint (O5) enforce the same thing in one place. Flyd's wording never names backstage machinery (`AGENTS.md`, one voice).

Precondition: the `initiative.curated` consent is enabled (`flyd initiative enable`, existing). It is off by default.

## Code touched

| File | Change |
|---|---|
| new `cli/src/command/entourage/proposer.ts` | Deterministic pattern detection → at most one R6-1 proposal |
| new `cli/src/command/entourage/review.ts` | 30-day scorecard and the three code rules |
| `cli/src/command/entourage/responsibilities.ts` | `proposedBy: "george" | "flyd"`; `declined[]` memory; seed the self-remit; `responsibilityStatus()` extended |
| `cli/src/runtime/agenda-tick.ts` | Two jobs beside `entourage-rounds`: `remit-proposals` (daily), `remit-review` (daily, acts when 30 days due). Both `usesModel: false` except the one proposal sentence |
| `cli/src/runtime/assistant-tools.ts` | "What are you looking after?" reads `responsibilityStatus()` |
| new `cli/src/command/entourage/unasked.ts` | Candidate → prepare-only round objective → presentation with keep/change/bin |
| new `cli/src/command/entourage/mentor.ts` | `challenge(subject, material)` → ≤ 600 chars; one checker-family call; no state |
| `cli/src/intelligence/sensors/source-contracts.ts` | Reuse existing contracts; nothing new stored outside remits |

## Data (fields added to `StandingResponsibility`)

```ts
proposedBy?: "george" | "flyd";
proposal?: { pattern: "repeat_ask" | "reopened"; evidenceRefs: string[]; at: string };
review?: { at: string; rounds: number; threads: number; verified: number; signalChanges: number; explicitFeedback: number; action?: "slowed" | "retire_offered" | "none" };
unasked?: { made: number; kept: number; binnedInARow: number; pausedAt?: string };
// stored beside responsibilities, same lock and erasure:
// entourage/declined.json: Array<{ subjectKey: string; at: string }>   (90-day memory of "no")
```

The self-remit is an ordinary record: `leadId: "firstmate"`, `subject: { kind: "area", id: "flyd", label: "Flyd" }`, `desiredOutcome: "Flyd gets better at its job and needs less of George."`, `acceptedFrom` = the real first-run turn in which Flyd stated the self-remit (PRD R4), so the existing acceptance, pause, revoke and chat-erasure paths apply unchanged; if that turn is erased the self-remit is restated once. Not created when `FLYD_ENTOURAGE=0`. `mayDo: { look: true, prepare: true, landDeclarative: false }` plus T1 method changes via `applySelfChange`. These values are constants in code for this one remit: the file on disk is a projection, and a file that disagrees with the constants is ignored and rewritten, so the self-remit cannot edit its own limits.

## Proposer (R1, R2)

Runs daily, no model until a pattern is found.

```text
prefilter (code, from existing records, last 30 days; no model):
  repeat_ask   ≥3 chat-origin objectives with the same objective.project and the same brief.team
  reopened     one objective with ≥3 entries in corrections[]
confirm (one quick-model call, only when the prefilter fires):
  input: the outcome lines of those objectives. output: { sameRecurringAsk: boolean, oneLine: string }
  false ⇒ nothing. The model cannot add objectives, change the project, or choose the lead.
guards: subject not already under a remit; not in declined.json (90 d); < 1 proposal in the last 7 days;
        no proposal while an R6-1 proposal is open
then: pick the lead by LEADS domains → list candidate signals (O2 kinds whose params can be filled from records)
      none fillable → record a capability gap (O4), no proposal
      else → one quick-model call writes the sentence from a fixed template; R6-1 takes over (proposed → confirm on George's real next message)
```

Counts, project and lead are computed in code. The model answers one yes/no and writes one sentence; it cannot change the lead, the watch list or `mayDo`. Known limit: asks that never became objectives (pure chat answers) are not seen. That is accepted; widening it would mean classifying his conversation.

## Review (R3)

```text
every 30 days per remit, no model:
  scorecard ← notebook (rounds, threads, attempts, signal changes) + explicit feedback events about this remit   [O10 Part A]
  no signal change in 60 d                 → recoverMinutes/cadenceMinutes ×2 on its descriptors (cap 7 d); note in notebook
  flyd-authored signal, no change in 30 d  → retire (history kept; restorable)
  no thread and no verified outcome in 90 d → one line next natural turn: "Nothing has moved on X in three months. Keep watching, or drop it?"
  a signal changes again                   → restore its original intervals
never: use reply timing or absence of reply as an input; change mayDo; add a signal on a personal source; widen the subject
```

## Unasked work (R7)

```text
candidate ← a round's "note" with nextStep on an untainted thread, inside an ACTIVE remit
            (initiative candidates are NOT a source: initiative stays read-only per AGENTS)
guards: remit.mayDo.prepare; for code, the isolation proof is recorded (O5), else no worker is started;
        metered budget share for unasked work not exhausted (default 10% of the monthly cap);
        ≤1 open unasked piece per remit; remit.unasked.pausedAt unset; !isTainted(thread) (O5)
→ mentor.challenge(candidate)  → may sharpen or kill it ("not worth it because …" ⇒ note only)
→ round objective with origin "round", marked unasked, formAuthority capped at prepare (never land, never outward)
→ code is produced by the isolated executor (O5) and pushed by Core as a work branch so CI can run; never landed
→ doneWhen: for code, `ci_green` on the pushed commit (a weaker claim than a repair's, and worded as such); for a design lab, `lab_shots_on_disk`; for a document, `file_exists`.
  (Existence is enough here because nothing is landed and George judges the thing by looking at it. The result is offered as
   "reviewed" or "verified" in O8's exact words.)
→ when its probes pass: ONE presentation in Flyd's next natural turn, worded in O8's terms ("reviewed" where only existence was checked): what it made, why it thinks it helps, evidence, keep / change / bin
→ George's explicit answer → feedback event (O10); bin ×2 in a row → remit.unasked.pausedAt
```

Nothing prepared is ever landed by this path; "keep" turns it into an ordinary objective under the remit's normal limits.

## Mentor (R8)

`mentor.challenge()` is a function, not a worker: one call through `checkerModelChain(builtBy, () => [])` (empty fallback: no other family ⇒ no challenge, recorded as skipped), prompted with Mentor's charter from `leads.ts`, returning the single weakest point and what would change its mind. Called from: `proposer.ts` before a proposal is said, `review.ts` when a retirement is offered, `cos/preflight.ts` when the objective's project is a venture and the plan has more than one run, and `unasked.ts`. No notebook, no signals, no rounds, no objectives. Mentor has no signal row in R6-3.

## Self-remit (R4)

Seeded once. Its built-in descriptors (O2 kinds): `objective.outcomes` over all objectives (short/unverified), plus three local readers added here: `flyd.corrections` (from `skillify/repeated-corrections.ts` and `dictation/corrections.ts` counts), `flyd.refusals` and `flyd.gaps` (event-store counts by reason, O5/O4), `flyd.health` (the existing `/runtime/agentrun/status`, `meteredStatus()`, doctor probe). Threads are keyed by the method concerned (O1 `targetKey`). Round objectives route to Coding or Knowledge like any FirstMate remit.

## Failure handling

- Proposer finds two patterns: one proposal, the stronger pattern; the other waits a week.
- George answers something unrelated: proposal expires (R6-1); counts as neither yes nor no.
- Review runs during an active round: skip that remit until the next day.
- Self-remit paused: O1, O4 and O10 Part B stop acting; recording (explicit feedback, gap and refusal events) continues.
- Erasure of chat history removes proposal evidence refs and any remit whose acceptance turn was erased (existing `purgeChatErasedResponsibilities`).

## Tests (write before enabling)

0. Noticing: a ranked candidate → exactly one pending finding that day; a second → none. Consent off → none. A single-source local candidate can surface; a single-source public one cannot. Public-source finding → told, tainted, and no objective, method change or unasked work follows without George's yes. `finding_feedback(not_useful)` on George's own turn → review recorded and the bar rises; the same call on a turn that is not his → refused. A finding never fetched with `noticed(key)` → withdrawn after a day, no interruption recorded. A pending finding is never released as a notification by `tellHeld()`. No Activity card is written.
1. Three chat-origin objectives on one project and team in 30 days, confirmed as the same ask → one proposal; a fourth → no second proposal. Prefilter fires but the model says not the same ask → nothing.
2. "no" → nothing for that subject for 90 days; a different subject may still be proposed after 7 days.
3. Hypothetical ("what if you kept an eye on…") is not a confirmation (R6-1 guard).
4. No fillable signal → gap recorded, no proposal.
5. Proposal sentence model output tries to add `land` or a second subject → ignored; stored proposal matches code-computed fields.
6. 60 quiet days → cadences doubled once per review, capped.
7. Retired signal restored exactly by undo.
8. Self-remit cannot write `entourage/*.json`, `SOUL.md`, `USER.md`, `TASTE.md`, `models.json`.
9. Pause the self-remit → zero O1/O4 objectives; events still recorded.
10. An unchanged signal cannot open more than one objective (R6 limit holds for flyd-proposed remits).
11. Replay of a confirmation does not create a second remit.
12. Self-remit file edited (by a tool or by hand) to add `landDeclarative` or a wider subject → ignored and rewritten from constants; one `flyd.health` fact.
13. George silent for 60 days → no review action is taken on that basis; only signal facts move intervals.
14. Unasked work: candidate outside any remit → nothing. From an initiative candidate → nothing. From a tainted thread → nothing. From an untainted round note → prepared on a branch, never landed, presented once.
15. Unasked work with no probe at all available → not started. A second piece for the same remit while one is open → waits.
16. Two "bin it" in a row → paused for that remit; a later "go on then" from George resumes it.
17. Mentor challenge kills a candidate → a note only, no objective, no message.
18. Mentor has no descriptor, notebook thread or objective after 100 ticks.

## Rollout

Noticing ships in Stage 1 with no shadow period (it replaces a card with a line, under the same cap and consent). The rest after Stage 3. `shadow`: proposals and unasked-work candidates are written to the self-remit's notebook, not said; the implementing agent reads them and reports in the receipt. Then the Stage 4 gate in [00-sequence.md](00-sequence.md). The self-remit is stated and seeded at Stage 4; until O1b lands at Stage 5 it only records and investigates.

## Mac acceptance

One real proposal accepted and serving a probe-checked outcome. One piece of unasked work that George keeps. One declined and not repeated. One remit slowed by review. "What are you looking after?" matches the files on disk. Receipt per `AGENTS.md`.

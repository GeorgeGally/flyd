# Technical specification O10 — The interruption and explicit-feedback ledger

**Status:** Specification only; not implemented or authorized to begin. Activation depends on the reviewed readiness, open decisions and Mac verification in [00-sequence.md](00-sequence.md). **Code references read at:** `main` at `6dd14e0`. **PRD:** [10-meta-learning-prd.md](10-meta-learning-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Part A is one event kind written at the five places where George's explicit feedback already arrives, plus a model-free projector. Part B is a small knobs file and a rule table with three rules. Flag: `FLYD_FEEDBACK=off|record|on` (`record` = Part A, from Stage 1; `on` adds Part B).

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/feedback.ts` | `recordInterruption()`, `recordFeedback()`, `feedbackProjection()` (counts by kind; rejected; repeated), knob read, rule table (≈250 lines) |
| `cli/src/command/cos/tick.ts` (where a wait is first raised with `waitingOn`) | `recordInterruption()` at the moment Flyd raises it. This part is leaf L2: the code point exists today |
| `entourage/tell.ts` (R6-7; when Flyd actually says a held line), the R6-1 proposal path, `finding_feedback` (O3) | The same call, added in Stage 1 when those pieces are built |
| `cli/src/command/cos/steer.ts` | Where a correction is accepted → `recordFeedback("corrected")` |
| `cli/src/command/cos/tick.ts` | Where George's answer to a wait is applied → `recordFeedback("decided", answer class)` |
| `cli/src/runtime/read-the-room.ts`, `turn-plan.ts` | The existing per-turn reading gains one optional field: `tellingFeedback?: { type: "wanted_sooner" | "too_much" | "preference"; subject: string }`. Code resolves `subject` to a remit or project; unresolved ⇒ nothing recorded, nothing changed. When it does resolve, the harness requires the reply to contain the one-clause confirmation (same enforcement pattern as other turn-plan checks). No regex phrase lists |
| `cli/src/command/entourage/responsibilities.ts` | R6-1 confirm/decline → `recordFeedback("accepted" | "declined")` |
| `cli/src/intelligence/outcomes/outcome-review.ts` | Existing explicit rating → `recordFeedback("rated")` only when `OUTCOME_REVIEW_LEARNING_CONTRACT` is enabled (off by default; unchanged) |
| `cli/src/intelligence/sensors/source-contracts.ts` | Register `flyd.feedback`; retention 180 days; chat erasure reaches it |
| `cli/src/runtime/assistant-tools.ts` | "What do you keep about how I react?" and "forget that" in chat. No CLI command |

Not touched: `runtime/delivered.ts` (no "spoke" events are added; the existing delivered records are only *read* to link a complaint to its origin), `conversation-view/server.ts` (no open or click tracking).

## Data

```ts
// event store, source "flyd.feedback"; idempotent by (about, type, evidenceRef)
interface Interruption {                // idempotent by key
  key: string;                          // delivered key, waitingOn.reportId, or proposal id
  kind: "told" | "land_it" | "proposal" | "keep_change_bin" | "approval" | "question";
  about: { remitId?: string; objectiveId?: string; origin?: string; subjectKey?: string };   // subjectKey: project id or signal id
  day: string;
  answer?: "yes" | "no" | "changed";    // set only from his explicit reply; absent means unanswered, and unanswered means nothing
  repeats?: string;                     // key of an earlier answered interruption with the same kind, remitId and subjectKey
}
interface Feedback {
  type: "corrected" | "decided" | "wanted_sooner" | "too_much" | "preference" | "accepted" | "declined" | "rated";
  about: { objectiveId?: string; remitId?: string; deliveredKey?: string; origin?: string };
  detail?: "land" | "retry" | "drop" | "park" | "snooze" | "take_as_is" | "helpful" | "not_helpful";  // closed list; never free text
  day: string;                       // YYYY-MM-DD only; no time of day is stored
  evidenceRef: string;               // turn id; the turn holds the words, the ledger does not
}

// ~/.flyd/knobs.json  (readable; a hand edit pins the knob)
interface Knob { id: string; value: number; min: number; max: number; step: number;
                 pinned?: { by: "george"; day: string; evidenceRef: string };   // a turn reference, never his words
                 lastChange?: { day: string; from: number; rule: string; changeId: string } }  // changeId → O1 history
```

Knobs: `remit.<id>.bundle` (0 now, 1 next natural turn, 2 end-of-day line), `digest.endOfDay`, `returned.gapHours`, `rounds.dailyCap`.

There is no field for elapsed time, reply latency, read state or view state, and a schema test fails the build if one is added.

## Rules (Part B; three, all triggered by George's explicit words, each confirmed in the reply)

| Trigger | Change |
|---|---|
| `wanted_sooner` about remit X | `remit.X.bundle` → 0, pinned |
| `too_much` about remit X | `remit.X.bundle` → 2, pinned |
| `preference` ("always tell me straight away about Grafix") | set and pin |

A later explicit statement replaces an earlier one. There is no automatic rule in either direction and no rule that reads output volume or time.

Each change goes through `applySelfChange` (O1a) with `basis: "george"`; its history holds numbers and a turn reference, no text. George-only decisions (`decision` kind reports) are never bundled or slowed by any knob.

## Failure handling

- Reading unsure or subject unresolved: nothing recorded, nothing changed. A misread that does resolve is visible in the confirmation clause and undone by "no, not that".
- Knobs file unreadable or out of bounds: built-in defaults; `flyd doctor` says so; no rule runs.
- Two explicit signals conflict on one day: the later one wins; both are kept in history.
- Evidence turn erased: the feedback event is erased with it; a knob pinned from it returns to default and the knob's change history for that pin is purged.

## Tests (write before enabling)

0. Every tell, "land it?", proposal and keep/change/bin produces exactly one `Interruption` across crash and replay; an accepted one is recorded like a rejected one. A second "land it?" of the same kind for the same remit and subject after an answered first is marked `repeats`. An unanswered interruption gains no answer by time passing.
1. A correction, a "land it", a "drop it", a declined proposal each produce exactly one event across crash and replay.
2. **No reply for 30 days produces zero events and zero knob changes.**
3. Opening an artefact or link produces zero events.
4. "Why didn't you tell me about the Grafix break" → Grafix reports immediate from that turn; reply contains the confirmation clause.
5. "Stop telling me about scout stuff" → end-of-day line, pinned; reply says so; "no, not that" in the next turn undoes it exactly.
6. A turn that merely mentions being busy, or a long silence, changes nothing.
7. Schema test: no time-of-day, latency, read or view field exists in `Feedback` or `Knob`.
8. Ledger holds no message text.
9. "Forget that" leaves zero events for it, resets the knob and purges its change history.
10. Rules cannot write anything but `knobs.json` (O5 refuses `entourage/*.json`, `models.json`, consent).
11. A `decision` report is never bundled, whatever the knobs say.

## Rollout and gate

Part A: the hooks at existing code points are leaf L2; the hooks into `tell()`, proposals and `finding_feedback` land with Stage 1, whose gate is read from them. Part B at the Stage 6 gate in [00-sequence.md](00-sequence.md); no shadow period is needed because every change is announced in the reply that causes it. Rollback: flag off freezes knobs; deleting `knobs.json` restores defaults.

## Mac acceptance

One real "tell me sooner" and one real "too much" each take effect in the turn they are said and hold for 30 days. Asked what it keeps, Flyd's list matches the store. Receipt per `AGENTS.md`.

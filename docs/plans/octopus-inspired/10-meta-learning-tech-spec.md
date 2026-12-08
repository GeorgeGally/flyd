# Technical specification O10 — The attention ledger

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [10-meta-learning-prd.md](10-meta-learning-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Part A is two event kinds in the existing event store, written from the existing delivery path and joined by a model-free projector. Part B is one knobs file and a rule table run by the self-remit's round. Flags: `FLYD_ATTENTION=off|on` (Part A, recording only), `FLYD_ATTENTION_TUNING=off|shadow|on` (Part B). Both ship `off`.

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/attention.ts` | `recordSpoke()`, `recordReaction()`, `attentionProjection()`, knob read/write, rule table (≈300 lines) |
| `cli/src/runtime/delivered.ts` | On outcome `shown` for an unprompted report → `recordSpoke()` |
| `cli/src/command/cos/steer.ts`, `tick.ts` | Where a reply resumes a wait, a correction is accepted, a snooze is set → `recordReaction()` |
| `cli/src/runtime/turn-plan.ts` | Two deterministic phrase classes on George's real message: wanted-sooner, too-much (same style as existing harness checks; no prompt rule) |
| `cli/src/conversation-view/server.ts` | Artefact/link open on a delivered report → `recordReaction("acted")` |
| `cli/src/intelligence/sensors/source-contracts.ts` | Register `flyd.attention`; retention 180 days; erased with chat erasure |
| `cli/src/runtime/initiative/outcomes.ts` | `originScoreBar()` reads its bar from the knobs file (same values today) |
| `cli/src/command/entourage/review.ts` (O3) | Reads `attentionProjection()` for the scorecard |
| `cli/src/intelligence/policies/policy-registry.ts` | Delete (George's call) |

## Data

```ts
// event store, source "flyd.attention"
interface Spoke   { key: string;              // deliveredKey; idempotency key
                    kind: "result" | "decision" | "finding" | "proposal" | "digest";
                    origin: { remitId?: string; signalId?: string; surface: Objective["origin"]["surface"] };
                    objectiveId?: string; at: string }
interface Reaction { key: string;             // same key; idempotent per (key, type)
                     type: "acted" | "corrected" | "dismissed" | "ignored" | "wanted_sooner" | "too_much";
                     at: string; evidenceRef: string }   // turn id or event reference; never message text

// ~/.flyd/knobs.json  (readable, George may edit; a hand edit pins the knob)
interface Knob { id: string; value: number; min: number; max: number; step: number;
                 pinned?: { by: "george"; at: string; words?: string };   // his exact words when said in chat
                 lastChange?: { at: string; from: number; rule: string; undoRef: string } }
```

Initial knobs: `signal.<id>.cadenceMinutes` (mirrors the descriptor), `origin.<origin>.scoreBar`, `remit.<id>.bundle` (0 = say now, 1 = next natural turn, 2 = end-of-day line), `digest.endOfDay` (0/1), `returned.gapHours`, `rounds.dailyCap`, `plan.fanoutBar` (O7).

## Projection (model-free)

```text
for each Spoke: first Reaction within 48 h wins in this order:
  wanted_sooner > too_much > corrected > acted > dismissed; none → ignored (written by the projector at 48 h)
per origin: counts, current streak, acted share (trailing 30 d)
global: unprompted messages/week, verified outcomes delivered/week
```

`wanted_sooner` has no Spoke to attach to; it is keyed to the objective or subject George names and matched to the origin that held or bundled it (`heldReports()` in `delivered.ts`).

## Rules (Part B)

Run once a day inside the self-remit's round, no model.

| Condition | Change | Bound |
|---|---|---|
| 3 `ignored`/`dismissed` in a row from one origin | `bundle` +1, else cadence ×2, else `scoreBar` +1 step | knob max |
| `acted` after a slow-down | undo one step | previous value |
| `wanted_sooner` | `bundle` → 0 and `scoreBar` → min for that origin, now | knob min |
| `too_much` | `bundle` → 2 and cadence → max for that origin, now; pin with his words | knob max |
| George states a preference in chat | set and pin | — |
| After any change: next 14 d acted share lower, or verified outcomes/week below trailing baseline | revert that change; do not retry the same rule on that origin for 30 d | — |

Each change goes through O1's descriptor-tier writer (exact-content undo, thread note "slowed X: ignored 3 times"). Pinned knobs are never changed by rules. Decisions that only George can make (`decision` kind) are never bundled or slowed.

## Failure handling

- Reaction arrives after 48 h: recorded; the projector replaces `ignored` (latest evidence wins) so slow replies are not punished forever.
- George away (no conversation events at all for the window): windows pause; absence is not `ignored`.
- Knobs file unreadable or out of bounds: fall back to built-in defaults; `flyd doctor` reports it; no rule runs.
- Two rules fire for one origin: apply the stronger (immediate rules first), one change per origin per day.
- Phrase classifier is unsure: record nothing. A missed `wanted_sooner` costs less than a false one.

## Tests (write before enabling)

1. One `shown` → one Spoke across crash and replay.
2. Reply that resumes the wait → `acted`; snooze → `dismissed`; silence 48 h → `ignored`.
3. George silent for a week on everything → no `ignored`, no knob moves.
4. "why didn't you tell me about the Grafix break" → that origin's bar at min the same day.
5. "stop telling me about scout stuff" → pinned at max with his words; later `acted` does not unpin.
6. Three ignored → one step, within bounds; never past max.
7. Tuning that drops verified outcomes/week below baseline → reverted.
8. A `decision` kind is never bundled, whatever the knobs say.
9. Rules cannot write anything but `knobs.json` and descriptor cadence; attempts on `entourage/*.json`, `models.json`, consent → refused (O5).
10. Ledger holds no message text (schema test).
11. `shadow`: proposed changes recorded, no knob moves, outputs identical to `off`.
12. Chat erasure removes ledger entries whose evidence turn was erased.

## Rollout

Part A `on` as soon as it passes tests (it changes nothing George sees). Two-week baseline. Part B `shadow` for two weeks: read the proposed changes once. Then `on`. Rollback: flag off freezes knobs at current values; `knobs.json` can be deleted to restore defaults.

## Mac acceptance

Baseline numbers recorded. One real slow-down after three ignored messages, one real restore, one `wanted_sooner` that takes effect the same day, one pin from his words. "What have you changed about how you interrupt me?" answered from `lastChange` entries. Receipt per `AGENTS.md`.

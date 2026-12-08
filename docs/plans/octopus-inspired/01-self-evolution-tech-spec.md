# Technical specification O1 — Flyd improves its own methods

**Status:** Specification only; not implemented or authorized to begin. Activation depends on the source-verified readiness, open decisions and Mac gates in [00-sequence.md](00-sequence.md). **Code references read at:** `main` at `6dd14e0`. **PRD:** [01-self-evolution-prd.md](01-self-evolution-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

**O1a:** `runtime/self-change.ts`, the only writer of Flyd-authored method files (Stage 2). **O1b:** threads, the narrow pre-check and loop closing inside the self-remit's round (Stage 5). Flag: `FLYD_SELF_CHANGE=off|shadow|on`.

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/self-change.ts` | `applySelfChange()`, `undoSelfChange()`, `restoreSelfChange()`, allowed-path table, version chain |
| `cli/src/work-intelligence/skillify/skill-promotion.ts` | Unchanged: `evaluateAndPromoteSkillLesson`, its twenty-job gate and `FLYD_SKILL_PROMOTION` keep governing promotion. New export `applyCorrectionLesson()` beside it: builds the block with the existing `candidateSkillLesson()`, marks it `trial`, and writes **both** the skill file and the lineage sidecar `.flyd-lessons.json` (hash and live event refs) in one atomic step, because `runtime/skills.ts` only loads a lesson block whose sidecar entry matches. Today the only writer of that sidecar is the private `promoteLocked`; its sidecar-writing part is extracted into a shared helper used by both. The pair is written through `applySelfChange` (one `SelfChange`, two files) and removed with the existing `removeEvaluatedSkillLesson()` plus the sidecar entry. It never calls `evaluateRealJobSkill` and never marks anything promoted. Gated by `FLYD_SELF_CHANGE` and by George's confirmation in system map §10 |
| `cli/src/crew/self-improve.ts` | Evidence filtered to the whitelist (PRD R4) and attached to self-remit threads. Code fixes keep the existing fix-layer ladder; they are written by the isolated executor (O5) and wait for `/land`. The direct FirstMate dispatch from this file is removed by O5 |
| `cli/src/crew/crew.ts` | `landsOnItsOwn()` narrowed by O5 to admitted method files. Listed here only because self-improvement threads use this path |
| `cli/src/command/entourage/rounds.ts` (R6-4) | Self-remit judge may return `selfChange`; loop-closing check per open change |
| `cli/src/runtime/turn-stages.ts` | When a matched skill has an open `in_use` change not yet disclosed: add one clause to the delivery and mark it disclosed |
| `cli/src/command/cos/steer.ts`, `runtime/turn-plan.ts` | A correction on a turn or objective where a changed method was in play → `recurrence(targetKey)` |
| `cli/src/intelligence/sensors/source-contracts.ts` | Register `flyd.self-change` (erasure reaches content) |
| `cli/src/runtime/assistant-tools.ts` | "What have you changed?", "undo that", "keep that" in chat |
| `cli/src/commands/improve.ts` | Agent/debug only: `flyd improve changes|undo|restore` under the existing command. Not something George needs |

Removed from the previous revision: a `routing_rule` target (there is no rule shape to load; `TeamRule` in `cos/routing.ts` is a label union), replay of "the last five verified jobs" (no harness exists), the quiet-guard (it read George's absence).

## Data

```ts
type SelfTarget =
  | { kind: "skill"; name: string }            // via skill-promotion lesson blocks
  | { kind: "signal"; id: string }             // ~/.flyd/signals/   (O2)
  | { kind: "role"; name: string }             // ~/.flyd/roles/     (O7)
  | { kind: "knob"; id: string }               // ~/.flyd/knobs.json (O10)
  | { kind: "avoid"; projectId: string };      // AvoidConstraint, reason "verified_repeat_failure"
// Honest scope: at Stage 5 the probe-backed kinds that exist are signals and avoid-constraints; role cards arrive at Stage 6.

// event store, source "flyd.self-change"; idempotent by id
interface SelfChange {
  id: string; parent?: string;                 // version chain per target
  threadId?: string; targetKey: string;        // kind + name/id (+ projectId)
  before: string | null; after: string | null; // exact content; purged to a tombstone if its evidence is erased
  why: string;                                 // one plain line, no quoted user text
  evidenceRefs: string[];                      // turn/objective references only
  basis: "probe" | "correction" | "george" | "reuse";   // george = a watch he asked for, a knob set by his words, a server he approved
                                                          // reuse = a role card saved from a brief CoS wrote three times (O7): a convenience, never claimed as an improvement
  precheck?: { compared: number; matched: number; checkerFamily: string };   // skills only
  state: "applied" | "in_use" | "held" | "rolled_back" | "kept_by_george" | "superseded";
  disclosedAt?: string; closedAt?: string;
  closeReason?: "recurred" | "not_shown" | "george_edit" | "evidence_erased" | "undo";
  appliedAt: string;
}
```

**Thread key = `targetKey`.** No model-chosen failure class is needed to match a new incident to a thread: an incident belongs to the thread of whichever changed method was in play on the corrected turn or objective (skill matched in `turn-stages`, signal read in the round, role card on the run, avoid-constraint in the brief). All four are recorded today or by the facet that adds them. If no changed method was in play, the correction starts or feeds an ordinary evidence item, as now.

## `applySelfChange`

```text
1. target resolves inside its allowed directory (symlinks followed); kind-specific validator passes
     skill  → parseSkill ok, ≤ MAX_SKILL_CHARS, code-audit scan; written only as a trial lesson block via applyCorrectionLesson()
     signal → O2 validation    role → O7 validation    knob → in bounds, not pinned
     (Validators are defence in depth. The real control is that no method file can confer authority: O5 decides that in code.)
2. formAuthority({ actor, remit, action: "method" }) allows                                        [O5]
3. origin not tainted (O5 taint on the thread, reading or turn)
4. basis "probe"/"correction": evidence from the whitelist, ≥2 distinct incidents (a third correction ⇒ ≥3)
5. caps: ≤3 changes that are `applied` (not yet used) or inside a probe window; `in_use` lessons that have been disclosed do not count; ≤1 open change per targetKey; ≤2 attempts per thread
6. skills only, pre-check: regenerate each corrected turn with the candidate lesson; a checker from a different modelFamily
   (empty independent chain ⇒ no landing) compares with George's corrected text; land only if all match
7. temp file → fsync → atomic rename; append SelfChange (state applied; in_use once first used)
   crash between rename and event → on start, restore from the last recorded version
```

`shadow`: steps 1–6 run; the would-be change is recorded; nothing is written.

## Closing the loop (self-remit round, no model)

```text
basis "probe"   (signals, role cards, avoid-constraints):
   jobs ← objectives after appliedAt where the target was in play AND finalOutcome has probe results   [O8]
   a probed failure of that kind                  → undo; rolled_back(recurred)
   5 such jobs, none failed                       → held
   30 days with fewer than 5                      → extend once by 30 days
   still fewer than 5                             → undo; rolled_back(not_shown)
basis "correction"  (skills):
   George corrects that kind of work again         → undo; rolled_back(recurred); thread reopens
   George says keep it                             → kept_by_george
   otherwise                                       → stays in_use. Time alone never changes its state.
basis "george": never auto-rolled back; only he undoes it.
basis "reuse": stays in_use; retired when the signal-side fact "not used in 60 days" is true (O3 review); never held.
two rollbacks on one thread → one question through the existing decision handover
```

Reporting: only `held` changes may be described as improvements, anywhere. `in_use` changes are listed as "trying".

## Failure handling

- George hand-edits a changed file: his content wins; the change closes as `superseded`; nothing overwrites him.
- Undo target has drifted (digest mismatch): do not overwrite; ask once.
- Evidence erased: roll back, and purge `before`/`after` to a tombstone.
- Self-remit paused: no new changes; rollbacks still run.
- George has not confirmed correction lessons (system map §10): skill changes stay in shadow; probe-backed kinds are unaffected.
- `FLYD_SKILL_PROMOTION` is neither read nor changed by this facet.

## Tests (write before enabling)

1. Three corrections in three sessions → one thread, one change. Three mentions in one session → none.
2. Skill pre-check: candidate matches George's corrected text on 2 of 3 turns → not landed. Same model family as author → not landed.
3. First use of a changed skill → exactly one disclosure clause, once.
4. Skill change, 60 days with no correction → still `in_use`; never `held`; absent from any "improved" count.
5. Next correction of that kind → byte-exact rollback.
6. Probe-backed change: probed failure recurs → rolled back; five probed jobs clean → held; too few twice → `not_shown`.
7. Evidence of kind `review`, `eval`, `dream`, `taste`, or from a tainted origin → no thread.
8. Writer refuses: traversal, symlink out, `SOUL.md`/`USER.md`/`TASTE.md`, `entourage/*.json`, `models.json`, `.env`, pinned knob.
9. `landsOnItsOwn` false for any diff with a file that is not an admitted method file (O5 test 10).
10. Crash between rename and event → restored; no orphan.
11. Erasure of the evidence turn → rollback and content purge.
12. Idle week → zero model calls from this facet.
13. Lesson-block lineage: a correction lesson actually loads (sidecar hash matches), is removable by `removeEvaluatedSkillLesson` with its sidecar entry, and survives the existing erasure path; a crash between the two file writes leaves neither; it is never reported as promoted; `evaluateRealJobSkill` is never called.
14. Three disclosed `in_use` lessons exist → a fourth thread can still land a change (cap not consumed).

Plus focused Skillify, self-improve, crew and CoS suites; full `npm test` per `AGENTS.md`.

## Release

O1a with Stage 2. O1b at the Stage 5 gate in [00-sequence.md](00-sequence.md). Correction lessons go live only after George's confirmation, with the AGENTS paragraph amended in the same change to distinguish trial lessons from promotion. `FLYD_SKILL_PROMOTION` is untouched. Shadow output is read by the implementing agent and reported in the receipt; George reads nothing. Rollback: flag off; `undo --all`.

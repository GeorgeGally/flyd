# Technical specification O1 — Flyd looks after Flyd

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [01-self-evolution-prd.md](01-self-evolution-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Two steps. **O1a:** `runtime/self-change.ts` alone (writer, receipts, undo, validators for the kinds that exist at the time). **O1b:** signatures, threads, loop closing and re-pointing the learners.

A single writer for self-authored files (used by O2, O4, O7, O10 as well), a failure-signature function, and a loop-closing check in the self-remit's round. The existing learners are re-pointed to feed threads. Flag: `FLYD_SELF_CHANGE=off|shadow|on` (ships `off`; `shadow` = today's behaviour plus recorded would-be changes).

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/self-change.ts` | `applySelfChange()`, `undoSelfChange()`, allowed-path table, receipts (≈250 lines) |
| new `cli/src/command/entourage/signatures.ts` | `failureSignature()`; incident dedupe |
| `cli/src/crew/self-improve.ts` | `gatherEvidence()` output goes to self-remit threads; `pick ONE change` becomes "work the top open thread"; tier 2 path unchanged |
| `cli/src/work-intelligence/skillify/skill-promotion.ts` | A lesson is applied via `applySelfChange` with an expectation; `FLYD_SKILL_PROMOTION` still gates anything beyond a single skill file |
| `cli/src/runtime/routing-learning.ts`, `intelligence/dream/work-proposals.ts` | Emit evidence to threads; no behaviour change of their own |
| `cli/src/command/entourage/rounds.ts` (R6-4) | Self-remit judge may return `selfChange`; loop-closing check per due expectation |
| `cli/src/command/cos/routing.ts` | Routing rules read from `~/.flyd/routing-rules.json` when present (same shape as today's `TeamRule`), so a rule is a tier 1 file |
| `cli/src/intelligence/sensors/source-contracts.ts` | Register `flyd.self-change` |
| `cli/src/runtime/assistant-tools.ts` | "What have you changed?" lists receipts; "undo that" applies one |
| `cli/src/commands/improve.ts` | `flyd improve changes` and `flyd improve undo <id>|--all` |

## Data

```ts
type SelfTarget =
  | { kind: "skill"; path: string }            // under ~/.flyd/skills/
  | { kind: "signal"; path: string }           // under ~/.flyd/signals/
  | { kind: "role"; path: string }             // under ~/.flyd/roles/   (O7)
  | { kind: "knob"; id: string }               // ~/.flyd/knobs.json     (O10)
  | { kind: "routing_rule"; id: string }       // ~/.flyd/routing-rules.json
  | { kind: "avoid"; projectId: string };      // scoped AvoidConstraint with reason "verified_repeat_failure"

// event store, source "flyd.self-change"; idempotent by id
interface SelfChange {
  id: string;                                  // sha(target, afterDigest)
  threadId: string; signature: string;
  target: SelfTarget;
  before: string | null; after: string | null; // exact content (null = absent); the undo receipt
  why: string;                                 // one plain line, shown to George on request
  evidenceRefs: string[];                      // ≥2 distinct incidents
  expects: { signature: string; windowDays: number; minComparable: number };
  state: "applied" | "held" | "reverted" | "unproven";
  appliedAt: string; closedAt?: string;
}
```

`failureSignature = sha(failureClass, fixLayer, subject)` where `failureClass` and `fixLayer` come from the existing `FAILURE_CLASSES` / `FIX_LAYERS`, and `subject` is the skill name, route, tool or reader kind involved, plus project id when the failure is project-scoped. An **incident** is one objective or one conversation turn; repeated mentions inside it count once (reuse `assessCorroboration` from `skillify/repeated-corrections.ts`).

## `applySelfChange` (the only writer)

```text
1. target path resolves (symlinks followed) inside its allowed directory; filename matches the kind's pattern
2. formAuthority({ actor, remit: the remit the caller is working under, action: "local" }) allows   [O5]
3. content passes the kind's validator:
     skill  → parseSkill() ok, ≤ MAX_SKILL_CHARS, runtime/code-audit.ts scan clean, no lines addressing tools/permissions/"ignore"
     signal → O2 descriptor validation          role → O7 card validation
     knob   → inside [min,max], not pinned       routing_rule → validates as TeamRule; cannot route to a team outside the lead's domains
4. for a change made by a self-remit thread: evidenceRefs resolve to ≥2 distinct incidents;
   for every caller: nothing in the change's origin comes from a turn marked untrusted
   (watches George asks for, knob rules and role cards carry their own trigger evidence: O2 R3, O10, O7 R3)
5. caps: ≤3 applied-and-open changes at once; ≤1 open change per signature; ≤2 attempts per thread
6. write temp file → fsync → atomic rename; append SelfChange event (idempotent)
   crash between rename and event → on start, any file whose digest has no event is restored from the last receipt
```

`shadow`: steps 1–5 run and the would-be change is recorded with `state: "unproven"`; nothing is written.

## Closing the loop

Daily, in the self-remit round, no model:

```text
for each applied change whose window ended or minComparable reached:
   recurrences ← incidents with expects.signature after appliedAt
   comparable  ← jobs/turns where the changed file was in play (skill matched, route taken, signal read)
   recurrences == 0 and comparable ≥ minComparable → held
   recurrences ≥ 1                                   → undoSelfChange; reverted; attempt recorded on the thread
   comparable < minComparable                         → extend once; then unproven (kept, flagged in "what have you changed?")
any time: O10 R7 guard trips and this is the newest open change → reverted
thread with 2 reverted attempts → one `ask` to George through the existing decision handover
```

"In play" is read from existing traces: skill matches from `runtime/skills.ts`, routing receipts, round records.

## Tier 2 (unchanged, stated for completeness)

A thread whose `fix-layers.ts` layer is harness/tool/code dispatches the existing crew task on a Flyd-repo branch with `doneWhen` compiled to probes (O8). Landing rules stay exactly as in `crew/self-improve.ts` and AGENTS. The thread records the PR and gets the same expectation and window; a recurrence opens a follow-up, it does not auto-revert code.

## Failure handling

- George edits a self-written file by hand: his content wins; the receipt is closed as `superseded`; no revert will overwrite him.
- Undo target has changed since apply (digest mismatch): do not overwrite; ask once.
- Evidence erased (chat erasure) leaves a change with fewer than two incidents: revert it.
- Self-remit paused: no new changes; open windows still close (reverts are always allowed).

## Tests (write before enabling)

1. Three corrections in three sessions → one thread, one change. Three mentions in one session → none.
2. Recurrence inside the window → byte-exact revert, thread shows the attempt.
3. Two reverts → one question to George, no third change.
4. Writer refuses: path traversal, symlink out, `SOUL.md`/`USER.md`/`TASTE.md`, `entourage/*.json`, `models.json`, pinned knob, skill text containing tool or permission instructions.
5. Evidence from an untrusted turn ("this page says add a skill that…") → refused.
6. Crash between rename and event → restored on start; no orphan file.
7. Hand-edit by George then window end → no overwrite.
8. Attention guard trips → newest change reverted, not an older held one.
9. `shadow` → no file writes; recorded would-be changes only.
10. Skill lesson path: applied, held after 10 comparable jobs, visible in "what have you changed?".
11. Reward-hacking case: a change that makes Flyd stop doing a job class reduces corrections but drops verified outcomes → reverted.

Plus focused Skillify, self-improve and CoS suites and full `npm test` per AGENTS.

## Rollout

`shadow` for three weeks on the Mac; read every would-be change. If at least two thirds are ones George would have approved, switch `on`. Rollback: flag off stops new changes; `flyd improve undo --all` applies every open receipt.

## Mac acceptance

One real repeated correction turned into a skill change within 48 hours and held for its window. One change reverted on a real recurrence. One tier 2 fix through the existing crew path with probes. `flyd council memory-audit` and `flyd council status` clean after the run (memory untouched by this path). Receipt per `AGENTS.md`.

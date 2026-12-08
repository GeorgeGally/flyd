# Technical specification O3 — Remits Flyd proposes, reviews and retires

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [03-standing-intentions-prd.md](03-standing-intentions-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Three small additions to the entourage module after R6 lands: a proposer, a monthly review, and one seeded remit. No new record type. Flags: `FLYD_REMIT_PROPOSALS=off|shadow|on`, `FLYD_SELF_REMIT=off|on` (both ship `off`).

## Code touched

| File | Change |
|---|---|
| new `cli/src/command/entourage/proposer.ts` | Deterministic pattern detection → at most one R6-1 proposal |
| new `cli/src/command/entourage/review.ts` | 30-day scorecard and the three code rules |
| `cli/src/command/entourage/responsibilities.ts` | `proposedBy: "george" | "flyd"`; `declined[]` memory; seed the self-remit; `responsibilityStatus()` extended |
| `cli/src/runtime/agenda-tick.ts` | Two jobs beside `entourage-rounds`: `remit-proposals` (daily), `remit-review` (daily, acts when 30 days due). Both `usesModel: false` except the one proposal sentence |
| `cli/src/runtime/assistant-tools.ts` | "What are you looking after?" reads `responsibilityStatus()` |
| `cli/src/intelligence/sensors/source-contracts.ts` | Reuse existing contracts; nothing new stored outside remits |

## Data (fields added to `StandingResponsibility`)

```ts
proposedBy?: "george" | "flyd";
proposal?: { pattern: "repeat_ask" | "reopened" | "initiative_cluster"; evidenceRefs: string[]; at: string };
review?: { at: string; rounds: number; threads: number; verified: number; told: number; acted: number; ignoredStreak: number; action?: "slowed" | "retire_proposed" | "none" };
// stored beside responsibilities, same lock and erasure:
// entourage/declined.json: Array<{ subjectKey: string; at: string }>   (90-day memory of "no")
```

The self-remit is an ordinary record: `leadId: "firstmate"`, `subject: { kind: "area", id: "flyd", label: "Flyd" }`, `desiredOutcome: "Flyd gets better at its job and needs less of George."`, `acceptedFrom` = the turn where George switched `FLYD_SELF_REMIT` on (or the install confirmation). `mayDo: { look: true, prepare: true, land: false }`.

## Proposer (R1, R2)

Runs daily, no model until a pattern is found.

```text
patterns (all from existing records, last 30 days):
  repeat_ask         ≥3 chat-origin objectives or turn-plan "answer" turns with the same subject key
                     (project id, or person id, or normalised noun phrase) and the same verb class (check/chase/update)
  reopened           one objective with ≥3 corrections or re-briefs
  initiative_cluster ≥3 initiative candidates on one project that passed policy.ts
guards: subject not already under a remit; not in declined.json (90 d); < 1 proposal in the last 7 days;
        no proposal while an R6-1 proposal is open; George not mid-task (read-the-room says "act"/"delegate" in the last 10 min)
then: pick the lead by LEADS domains → list candidate signals (O2 kinds whose params can be filled from records)
      none fillable → record a capability gap (O4), no proposal
      else → one quick-model call writes the sentence from a fixed template; R6-1 takes over (proposed → confirm on George's real next message)
```

The subject key and counts are computed in code. The model writes one sentence and cannot change the lead, the watch list or `mayDo`.

## Review (R3)

```text
every 30 days per remit, no model:
  scorecard ← notebook (rounds, threads, attempts) + attention ledger (told, acted, ignored)   [O10a]
  no thread opened in 60 d           → cadenceMinutes ×2 on its descriptors (cap 7 d); note in notebook
  flyd-authored signal, no useful change in 30 d → retire (undo receipt kept 30 d)
  ignoredStreak ≥ 3                  → one line next natural turn: "I've had nothing useful on X for a while. Drop it?"
  George acts on a remit's message   → restore one cadence step
never: change mayDo, add a signal on a personal source, widen the subject
```

## Self-remit (R4)

Seeded once. Its built-in descriptors (O2 kinds): `objective.outcomes` over all objectives (short/unverified), plus three local readers added here: `flyd.corrections` (from `skillify/repeated-corrections.ts` and `dictation/corrections.ts` counts), `flyd.refusals` and `flyd.gaps` (event-store counts by reason, O5/O4), `flyd.health` (the existing `/runtime/agentrun/status`, `meteredStatus()`, doctor probe). Threads are keyed by failure signature (O1). Round objectives route to Coding or Knowledge like any FirstMate remit.

## Failure handling

- Proposer finds two patterns: one proposal, the stronger pattern; the other waits a week.
- George answers something unrelated: proposal expires (R6-1); counts as neither yes nor no.
- Review runs during an active round: skip that remit until the next day.
- Self-remit paused: O1/O4/O10b stop acting; recording (O10a, gap and refusal events) continues.
- Erasure of chat history removes proposal evidence refs and any remit whose acceptance turn was erased (existing `purgeChatErasedResponsibilities`).

## Tests (write before enabling)

1. Three "did the vendor payments come in?" turns in 30 days → one proposal; a fourth turn → no second proposal.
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

## Rollout

After R6 passes its own Mac definition of done. `FLYD_REMIT_PROPOSALS=shadow` for two weeks: proposals are written to the notebook of the self-remit, not said. George reads them once; if at least half are ones he would have said yes to, switch `on`. `FLYD_SELF_REMIT=on` only with O1 tier 1 at least in shadow.

## Mac acceptance

One real proposal accepted and serving a verified outcome within two weeks. One declined and not repeated. One remit slowed by review. "What are you looking after?" matches the files on disk. Receipt per `AGENTS.md`.

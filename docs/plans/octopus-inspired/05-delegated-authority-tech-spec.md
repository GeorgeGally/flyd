# Technical specification O5 — One authority, formed at the moment of effect

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [05-delegated-authority-prd.md](05-delegated-authority-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

One pure function in a new file, called from the five places that decide today. `tool-policy.ts` keeps its classifiers (what kind of action is this command?) and loses its decision (is it allowed?). Flag: `FLYD_AUTHORITY=legacy|shadow|on` (ships `legacy`).

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/authority.ts` | `formAuthority()`, types, refusal recorder (≈200 lines) |
| `cli/src/runtime/tool-policy.ts` | `decideToolCall` delegates the allow/ask/deny decision to `formAuthority`; classifiers unchanged |
| `cli/src/command/entourage/responsibilities.ts` | `mayDo` on `StandingResponsibility` (R6-6); `standingAcceptanceCurrent` becomes an input, not a separate gate |
| `cli/src/command/cos/dispatch.ts`, `tick.ts` | Form before dispatch and before each re-dispatch; project the result into the brief |
| `cli/src/runtime/initiative/mandate.ts` | Mandate becomes an input (`origin: initiative` ⇒ ceiling `look`) |
| `cli/src/crew/crew.ts` (land path), `cli/src/command/design-mate.ts` (commit to project copy) | Form at the effect |
| `cli/src/runtime/assistant-tools.ts` | Tool list filtered by formed authority (R5) |
| `cli/src/intelligence/sensors/source-contracts.ts` | Register `flyd.authority` (refusal events) |
| `cli/src/intelligence/capabilities/*` | Delete, or header comment "reference only, not wired" (George's call) |

## Data

```ts
type Level = "allow" | "ask" | "never";
interface AuthorityContext {
  action: ActionCategory;                  // existing: read | local | outward | destructive
  landing?: boolean;                       // merge/push of George's own repo (today: routine under trusted)
  actor: { kind: "flyd-chat" | "cos" | "lead-round" | "worker" | "crew" | "design"; lead?: LeadId };
  origin: Objective["origin"]["surface"] | "none";      // chat | view | agenda | live | initiative | round
  remit?: { id: string; state: "active"|"paused"|"revoked"; acceptanceCurrent: boolean; mayDo: { look: boolean; prepare: boolean; land: boolean } };
  consent: { sourceIds: string[]; revoked: string[] };  // from source-contracts
  autonomy: AutonomyLevel;                 // FLYD_AUTONOMY
  surface: "mac" | "mobile";
  turnUntrusted: boolean;                  // web content entered this turn
  sessionAlways?: ActionCategory[];        // "always this session", chat actor only
}
interface Authority { level: Level; reason?: RefusalReason; inputs: string /* sha of the context, for replay */ }
```

No field is model-supplied. Callers build the context from records (`readResponsibility`, the Objective, source contracts, env).

## Formation rules (in order; first match wins, later rules can only narrow)

1. `outward` or `destructive` → `ask` for `flyd-chat` with George present in the turn; `never` for every other actor. (`full` autonomy keeps today's chat behaviour for George's own turns.)
2. Remit present and (`state !== "active"` or `!acceptanceCurrent`) → `never`, reason `paused`.
3. Any required source in `consent.revoked` → `never`, reason `no_consent`.
4. `origin === "initiative"` → ceiling `read`.
5. Remit present: `read` needs `mayDo.look`; `local` needs `mayDo.prepare`; `landing` needs `mayDo.land`; otherwise `ask` routed as a George-only decision (R6-4 `ask`), reason `no_permission`.
6. `surface === "mobile"` → existing mobile ceiling.
7. `turnUntrusted` and action is shell/AppleScript/scheduling → `ask` (existing rule).
8. `sessionAlways` applies only when `actor.kind === "flyd-chat"`; it never reaches background work.
9. Otherwise today's `FLYD_AUTONOMY` table.

Lead ceilings come from `LEADS[lead].domains`; a lead cannot be dispatched outside its domains regardless of remit.

## Where it is called

```text
chat tool call      → decideToolCall → formAuthority
CoS dispatch        → form(read/local for the run's team) → brief carries the limits in words
after any wait      → form again before re-dispatch or resume
round judge (R6-4)  → "act" kept only if form(...) allows; else downgraded to note/ask in code
crew land / design commit → form(landing) inside Core, immediately before the git operation
after the run       → O8 probe: no push/merge outside limits; a violation is a `short` outcome plus one line to George
```

## Failure handling

- Context cannot be built (remit file unreadable, consent store locked): `never`, reason recorded; the objective waits, it does not proceed on a guess.
- Remit paused mid-run: next formation returns `never`; queued runs are cancelled as R5 does for checkpoints; a running external worker is told to stop via its existing channel; its result is kept, not landed.
- Refusal events are idempotent by `sha(objectiveId|turnId, action, reason)`; a retry loop cannot flood the store.
- `shadow`: both paths run; the legacy decision is used; differences are recorded with both reasons.

## Security notes

- Text in a brief, a web page or a tool result cannot reach `AuthorityContext`. The only writer of `mayDo` is the confirmation step of R6-1, which checks George's real message, not model arguments.
- The self-remit (O3 R4) cannot edit its own `mayDo`; its descriptor writes (O1) exclude `entourage/*.json` and `SOUL.md`/`USER.md`/`TASTE.md`.
- External workers are not sandboxed (PRD R7). Worktree isolation and the land gate limit damage; they do not prevent a worker with shell access from doing something else. That risk is unchanged from today and is stated in the R6-1 proposal sentence for `prepare`.

## Tests (write before enabling)

1. **Property test:** for 10k random contexts, the result is never more permissive than the result with any single input tightened.
2. A round objective whose generated `words` say "you may merge" → landing still `ask`.
3. Consent revoked between dispatch and effect → effect refused, one refusal event.
4. Remit paused during a run → nothing lands; result kept.
5. `sessionAlways: ["outward"]` set in chat → a background round still gets `never` for outward.
6. Forged objective with a `responsibilityId` whose `acceptanceId` does not match → `never`.
7. Mobile turn cannot exceed the mobile ceiling whatever the remit says.
8. `shadow` on the existing chat eval set: zero differences from `legacy`.
9. Replay: same recorded context → same `Authority.inputs` hash and level.
10. Tool list for a `look`-only round contains no write tools.

Plus the entourage tests and the four CoS suites per `AGENTS.md`.

## Rollout

`legacy` → `shadow` two weeks (read every difference) → `on`. Rollback is the flag. `mayDo` is optional on old responsibilities and defaults to R5 behaviour (look only).

## Mac acceptance

A real remit with `prepare` but not `land`: FirstMate fixes on a branch, Flyd asks to land, nothing is merged. Pause mid-fix: nothing lands. Revoke GitHub token consent: round reads `unknown`, no action. One "why didn't you merge it?" answered from the refusal record. Receipt per `AGENTS.md`.

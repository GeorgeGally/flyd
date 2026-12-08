# Technical specification O8 — Verified outcomes: done-when becomes checks

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [08-proof-execution-prd.md](08-proof-execution-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Add a small probe library and call it from the existing acceptance step in `cos/tick.ts`. Store results on the existing `finalOutcome`. One flag: `FLYD_COS_PROBES=off|shadow|on` (ships `off`).

## Code touched

| File | Change |
|---|---|
| `cli/src/command/cos/types.ts` | `RunBrief.checks?: Check[]`; `finalOutcome.checks?: CheckResult[]` |
| `cli/src/command/cos/intake.ts` | After the brief is written, compile `doneWhen` → `checks` |
| new `cli/src/command/cos/probes.ts` | Probe registry and runners (≈250 lines) |
| `cli/src/command/cos/tick.ts` | Run probes before the checker; pass probe results into the checker prompt; enforce R2/R3 in code after the checker answers |
| `cli/src/intelligence/executive/finished-check.ts` | Export its PR/commit readers for reuse as probes; no behaviour change |
| `cli/src/runtime/delivered.ts` | Hash re-check before `shown` (R4) |
| `cli/src/command/cos/outcome.ts` | `outcomeOf()` unchanged in meaning; reads `checks` only for the plain-words reason |

## Data

```ts
type ProbeType =
  | "pr_merged" | "commit_on_default" | "ci_green"          // GitHub, read-only (existing gh readers + github-rest)
  | "running_build_contains"                                 // runtime/delivery-evidence.ts
  | "file_exists" | "files_changed_within"                   // path under an allowed root; optional sha256
  | "lab_shots_on_disk"                                      // ~/.flyd/labs/<id>/, every page and shot present
  | "url_ok"                                                 // public web only, via runtime/url-guard.ts
  | "calendar_occurrence" | "draft_exists";                  // existing connectors, existing consent

interface Check {
  id: string;                    // sha(objectiveId, briefRevision, text)
  text: string;                  // the doneWhen item, unchanged
  kind: "probe" | "judge";
  probe?: { type: ProbeType; args: Record<string, string> };
}
interface CheckResult {
  id: string; kind: "probe" | "judge";
  result: "pass" | "fail" | "unknown";
  evidenceRef?: string;          // run URL, path, event reference
  digest?: string;               // sha256 of a file artefact at check time
  reason?: string;               // plain words, shown when not pass
}
```

**Compilation** is a quick-model call that may only choose a `ProbeType` from the list and fill `args` from the brief (repo, branch, lab id, path). Code validates every arg: repo must be the objective's project, paths must sit under the project root or `~/.flyd/labs/`, URLs must pass `url-guard`. An invalid or unfillable probe becomes a `judge` item; compilation never fails the objective.

## Flow

```text
intake → brief.doneWhen → compile → brief.checks                 (once per briefRevision)
run settles → run probes (parallel, 10 s each, read-only)
           → checker prompt gets: results + worker report + evidence refs
           → code: any probe fail → short; any probe unknown → unverified(reason);
                   judge pass with unresolved evidenceRef → fail
           → finalOutcome { state, checks } in the same Objective write as today
delivery  → for each digest: re-hash; mismatch → re-run probes once → then deliver
```

Probes run inside the existing acceptance step, under the existing `pendingReport` lease, so the crash recovery already written for report delivery covers them. Probe results are keyed by `Check.id`, so a replay after a crash reuses a result only if the run's `reviewed` key is unchanged.

## Failure handling

- **Probe cannot read** (no token, 403, offline, timeout): `unknown`. Feeds the existing `verificationRetry` (bounded, delayed). After retries it is delivered as "not independently checked: couldn't read CI".
- **Probe and judge disagree** (probe pass, judge fail, or the reverse): the stricter wins. In `shadow` the disagreement is recorded and nothing changes.
- **Brief revised mid-run:** checks belong to a `briefRevision`; old results are ignored, as old run results already are (`validFor`).
- **No independent checker family:** unchanged from today; probes alone can yield `verified` only when every item is a probe.
- **`accepted_as_is`:** unchanged; probes are recorded but do not block.

## Security

Probes are read-only and take no free-form command. `url_ok` cannot reach private addresses. File probes cannot leave allowed roots (resolve symlinks first). Probe args come from the brief, which may contain text from the web; that is why every arg is validated in code and why there is no shell probe.

## Tests (write before enabling)

1. A worker report saying "done, CI green" with CI red → `short`.
2. Token missing → `unknown` → `unverified` with the reason; never `verified`.
3. Judge cites `shots/home.png` that is not on disk → `fail`.
4. File changed between check and delivery → probes re-run once; second mismatch → `unverified`.
5. Compiler emits a probe for another repo, a path outside the root, a `file://` or loopback URL → downgraded to `judge`, logged.
6. Crash after probes, before `finalOutcome` write → one outcome, one message after restart.
7. Brief revision bumps mid-probe → results discarded.
8. Round objective (R6-5) for a red build: fix branch green → `verified`; fix branch red → `short`, attempt recorded on the thread.
9. `shadow`: outcomes byte-identical to `off`; disagreements recorded.

Required suites per `AGENTS.md`: lint, build, the four CoS suites, full `npm test` before release.

## Rollout

`off` → `shadow` for two weeks on the Mac (read every disagreement) → `on`. Rollback is the flag; `finalOutcome.checks` is optional so no migration either way.

## Mac acceptance

One real coding objective verified by `ci_green` + `pr_merged`; one design lab verified by `lab_shots_on_disk`; one objective where the probe is unreadable and Flyd says so; one where George edits the file after the check. Record SHA, commands and results per `AGENTS.md`. Anything not run on the Mac is reported as merged but unverified.

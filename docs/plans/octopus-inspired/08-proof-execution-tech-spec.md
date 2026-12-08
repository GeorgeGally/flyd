# Technical specification O8 — Checked means an effect was checked

**Status:** Specification only; not implemented or authorized to begin. Activation depends on the reviewed readiness, open decisions and Mac verification in [00-sequence.md](00-sequence.md). **Code references read at:** `main` at `6dd14e0`. **PRD:** [08-proof-execution-prd.md](08-proof-execution-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

A small probe library called from the existing acceptance step in `cos/tick.ts`; per-item results on the existing `finalOutcome`; one added state, `reviewed`; and the checker fallback closed. Flag: `FLYD_COS_PROBES=off|shadow|on`.

## Code touched

| File | Change |
|---|---|
| new `cli/src/command/cos/probes.ts` | Probe registry, claim sentences, runners |
| `cli/src/command/cos/types.ts` | `RunBrief.checks?: Check[]`; `finalOutcome.checks?: CheckResult[]`; `finalOutcome.state` and `pendingReport.verifiedState` gain `"reviewed"` |
| `cli/src/command/cos/intake.ts` | Compile `doneWhen` → `checks` once per brief revision |
| `cli/src/command/cos/tick.ts` | Run probes before the checker; decide state in code. **`defaultCheck` no longer falls back to `quickModelChain`** when no other family exists: judged items become `unverified` |
| `cli/src/lib/config.ts` | `checkerModelChain(builtBy, fallback)`: callers on the acceptance path pass an empty fallback |
| `cli/src/command/cos/outcome.ts` | `VerifiedOutcome` gains `"reviewed"`; `outcomeWords`; every exhaustive use updated (17 call sites) |
| `cli/src/intelligence/executive/finished-check.ts` | Export PR/commit readers for reuse |
| `cli/src/runtime/delivered.ts` | Hash re-check before `shown` |

## Data

```ts
type ProbeType =
  // outcome probes (test the result)
  | "same_job_passes"        // claim: "CI failure resolved: step <step> of job <name>, which failed at <A>, passes at <B>; tests, workflow and build scripts unchanged"
  | "ci_green"               // claim: "every GitHub Actions run for <sha> concluded success" (weaker; never used alone for a repair)
  | "pr_merged" | "commit_on_default" | "running_build_contains"
  | "url_ok"                 // public web only (runtime/url-guard.ts)
  | "links_resolve"          // every relative link in <files> points at an existing file
  | "calendar_occurrence" | "draft_exists"
  // existence probes (show something is there; never enough for autonomous action)
  | "file_exists" | "lab_shots_on_disk" | "branch_exists"
  // limit probe (R7)
  | "run_commits_not_on_default"; // claim: "none of this run's commits is on <default> except via Flyd's landing"

interface Check { id: string; kind: "probe" | "judge"; text: string;          // judge: the done-when text
                  probe?: { type: ProbeType; args: Record<string, string>; claim: string; class: "outcome" | "existence" | "limit" } }
interface CheckResult { id: string; kind: "probe" | "judge"; result: "pass" | "fail" | "inconclusive" | "unknown";
                        claim?: string; evidenceRef?: string; digest?: string; reason?: string }
```

**Authoring, not compilation.** Intake's output schema lets each done-when item be `{ probe: {type, args} }` or `{ text }`. Code validates every probe arg (repo is the objective's project; paths inside the project root or `~/.flyd/labs/`; URL passes `url-guard`) and renders the fixed claim sentence. **Nothing ever converts a text item into a probe or judges that a probe "covers" a sentence.** A text item is always a judged item. So the only way for an objective to be `verified` is for intake to have stated every criterion as an outcome probe; if it wrote a weaker criterion than George would want, what Flyd reports is that weaker claim verbatim ("report.md exists"), and existence-class claims never yield `verified` anyway.

For round objectives the done-when items are written by code from the thread (R6-5), not by a model. For a CI repair: `same_job_passes(job, step, A, B)` and `run_commits_not_on_default`. The thread pins A (the commit where the job failed), the job name, the failing step's name, the workflow path and the run URL **before** any worker is started. The list of changed files is not a probe; it is read from the diff and shown in every offer.

### `same_job_passes` exactly

Read-only, through the GitHub REST API with George's existing token:

```text
runsA ← GET /repos/{o}/{r}/actions/runs?head_sha=A     runsB ← …?head_sha=B          (Actions runs only; never commit statuses)
jobA  ← the job named <name> in the run of workflow <path> at A with conclusion "failure"     (pinned on the thread)
jobB  ← the job named <name> in a run of the same <path> whose head_sha is exactly B
stepA ← the first step of jobA with conclusion "failure"; stepB ← the step of the same name in jobB
fail          if jobB.conclusion is failure/cancelled/timed_out, or stepB.conclusion is failure
unknown       if no completed run for B yet (retry via verificationRetry), or the API cannot be read
inconclusive  if stepB is missing or skipped (a job can pass on a branch because a step did not run);
              or any verification input differs between A and B, compared as blob ids in Core's mirror:
                 remit.verificationPaths (workflow files; tests by pattern, including *_test.go, test_*.py, *_spec.rb, Tests/**; CI configuration),
                 package manifests and Makefiles, and any file path that appears in a `run:` line of jobA's workflow definition;
              or any attempt of jobA at A concluded success (flaky)
pass          otherwise, with jobB.conclusion == "success" and stepB.conclusion == "success"
evidenceRef   = jobB's html_url; digest = B
```

`inconclusive` carries the list of changed verification files or the flaky attempt, and that list is what Flyd shows George.

A new probe type (for example one that confirms an MCP read returned schema-valid data, needed by O4) is added by code review, never at run time.

## Flow

```text
run settles → probes (parallel, 10 s each, read-only, nothing executed)
→ judged items → independent checker (different modelFamily than all builders; none ⇒ those items "unknown")
→ state, in code:
     any item fail                                   → short
     any item unknown                                → unverified(reason)
     every item is an outcome or limit probe, all pass → verified
     otherwise (none failed; ≥1 judged, existence-only or inconclusive) → reviewed
→ finalOutcome { state, checks } in the same Objective write as today
→ delivery: re-hash digests; mismatch → re-run probes once
```

Delivery wording is built from the claim sentences, verbatim: "Checked: <claim>; <claim>. Reviewed only: <item>." A harness check in `runtime/turn-plan.ts` (same pattern as `runtime/honesty-check.ts`) rejects a delivery about a Flyd-initiated objective that contains "fixed", "verified" or "works" where no claim sentence supports it. After a landing, `lander` (O5) runs `same_job_passes` again with B = the integrated commit and stores it as `finalOutcome.postLanding`.

## Failure handling

- Probe cannot read (no token, 403, offline, timeout): `unknown` → existing `verificationRetry` → delivered as "couldn't check: <claim>".
- Brief revised mid-run: checks belong to a `briefRevision`; older results are dropped.
- Historical objectives with `state: "verified"` and no `checks`: shown unchanged; **not** accepted as evidence by O1, O4, O10.
- Round objective with no outcome probe: refused at creation; the round's decision becomes `tell` or `ask`.
- The limit probe fails: handled by the lander (O5): `short`, remit paused, one plain line to George, unless he landed it himself.
- Consumers of the state: T2 landing needs `verified`; a "land it?" offer and R6-5's thread transition to `waiting_george` accept `verified` or `reviewed`; learning (O1, O4, O10) uses individual probe results only.

## Security

Probes take no command and execute nothing: they read GitHub, read files, read refs in Core's own clone, or fetch a public URL. File probes resolve symlinks and stay inside allowed roots.

## Tests (write before enabling)

1. Report says "done, CI green"; CI is red → `short`.
2. Token missing → `unknown` → `unverified`; never `verified`.
3. Research objective: `file_exists` passes, conclusions judged → `reviewed`, wording names both.
4. All items probe claims, all pass → `verified`.
5. No model from another family configured → judged items `unknown` → `unverified` (no quick-model fallback).
6. Judge cites a file not on disk → that item fails.
7. An objective whose only probes are existence-class (`file_exists`, `lab_shots_on_disk`) with all passing → `reviewed`, never `verified`.
8. Intake emits a probe item for another repo, a path outside the root, a loopback URL → rejected (item dropped, objective cannot be `verified`).
9. A run's commits found on default other than by Core's landing → `run_commits_not_on_default` fails (with isolated workers this indicates the isolation failed). George pushes unrelated work to default → it passes.
10. File changed between check and delivery → probes re-run once.
11. Crash after probes, before the `finalOutcome` write → one outcome, one message.
12. Historical `verified` without `checks` → refused as learning evidence.
13. Type-level exhaustiveness: every use of the outcome union handles `reviewed`.
14. `shadow`: stored outcomes identical to `off`; differences recorded.
15. `same_job_passes`: job green at B but a test file differs from A → `inconclusive` → `reviewed`; the changed files are listed to George. Same for a changed `package.json` script, Makefile, or a script named in the job's `run:` lines. Failing step skipped at B (for example gated on the default branch) → `inconclusive`. Job passed at A on a re-run → `inconclusive` (flaky). A change under `.github/` never reaches this probe because Core does not push it (O5).
16. A green commit status posted on B by a token, with no Actions run → `unknown`, never pass. A green run for a different commit → not accepted.
17. Delivery text containing "fixed" with only a `same_job_passes` claim → rejected by the harness and regenerated with the claim sentence.
18. Post-landing: integrated commit red in the same job → recorded as failed `postLanding`; T2 revert path (O5).

Required suites per `AGENTS.md`: lint, build, the four CoS suites, full `npm test`.

## Release

`same_job_passes` and `run_commits_not_on_default` ship with the Stage 1 slice. **Round-origin objectives use the full state rule, including `reviewed`, from Stage 1**: they are new, so there is nothing to shadow, and a round result is never written as `verified` on a judged or inconclusive item, with any flag setting. For existing (George-originated) objectives the outcome-state change runs in `shadow` and switches on at the Stage 2 gate in [00-sequence.md](00-sequence.md). Shadow differences are read by the implementing agent and reported in the receipt. Rollback: flag off; with it off, George-originated objectives write today's states. Round-origin objectives are unaffected by the flag.

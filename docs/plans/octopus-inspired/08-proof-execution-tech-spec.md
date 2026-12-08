# Technical specification O8 — Verified means an effect was checked

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [08-proof-execution-prd.md](08-proof-execution-prd.md). **System map:** [00-system.md](00-system.md).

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
  | "ci_green"               // claim: "CI is green on <ref>"
  | "pr_merged" | "commit_on_default" | "running_build_contains"
  | "diff_only_touches"      // claim: "the change touches only <paths>"
  | "url_ok"                 // public web only (runtime/url-guard.ts)
  | "links_resolve"          // every relative link in <files> points at an existing file
  | "calendar_occurrence" | "draft_exists"
  // existence probes (show something is there; never enough for autonomous action)
  | "file_exists" | "lab_shots_on_disk" | "branch_exists"
  // limit probe (R7)
  | "run_commits_not_on_default"; // claim: "none of this run's commits is on <default> except via Flyd's landing"

interface Check { id: string; kind: "probe" | "judge"; text: string;          // judge: the done-when text
                  probe?: { type: ProbeType; args: Record<string, string>; claim: string; class: "outcome" | "existence" | "limit" } }
interface CheckResult { id: string; kind: "probe" | "judge"; result: "pass" | "fail" | "unknown";
                        claim?: string; evidenceRef?: string; digest?: string; reason?: string }
```

**Authoring, not compilation.** Intake's output schema lets each done-when item be `{ probe: {type, args} }` or `{ text }`. Code validates every probe arg (repo is the objective's project; paths inside the project root or `~/.flyd/labs/`; URL passes `url-guard`) and renders the fixed claim sentence. **Nothing ever converts a text item into a probe or judges that a probe "covers" a sentence.** A text item is always a judged item. So the only way for an objective to be `verified` is for intake to have stated every criterion as an outcome probe; if it wrote a weaker criterion than George would want, what Flyd reports is that weaker claim verbatim ("report.md exists"), and existence-class claims never yield `verified` anyway.

For round objectives the done-when items are written by code from the thread (R6-5), not by a model: for a CI fix, `ci_green(branch)`, `diff_only_touches(<paths in the failing job>)` when known, and `run_commits_not_on_default`.

A new probe type (for example one that confirms an MCP read returned schema-valid data, needed by O4) is added by code review, never at run time.

## Flow

```text
run settles → probes (parallel, 10 s each, read-only, nothing executed)
→ judged items → independent checker (different modelFamily than all builders; none ⇒ those items "unknown")
→ state, in code:
     any item fail                                   → short
     any item unknown                                → unverified(reason)
     every item is an outcome or limit probe, all pass → verified
     otherwise (all pass; ≥1 judged or existence-only) → reviewed
→ finalOutcome { state, checks } in the same Objective write as today
→ delivery: re-hash digests; mismatch → re-run probes once
```

Delivery wording is built from the claims: "Checked: <claim>; <claim>. Reviewed only: <item>."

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
9. Worker pushes its commits to default during a round fix → `run_commits_not_on_default` fails. George pushes unrelated work to default → it passes.
10. File changed between check and delivery → probes re-run once.
11. Crash after probes, before the `finalOutcome` write → one outcome, one message.
12. Historical `verified` without `checks` → refused as learning evidence.
13. Type-level exhaustiveness: every use of the outcome union handles `reviewed`.
14. `shadow`: stored outcomes identical to `off`; differences recorded.

Required suites per `AGENTS.md`: lint, build, the four CoS suites, full `npm test`.

## Release

`ci_green`, `branch_exists`, `diff_only_touches` and `run_commits_not_on_default` ship with the Stage 1 slice (they only apply to round objectives, which are new). The outcome-state change runs in `shadow` and switches on at the Stage 2 gate in [00-sequence.md](00-sequence.md). Shadow differences are read by the implementing agent and reported in the receipt. Rollback: flag off; with it off `reviewed` is written as today's `verified`.

## Binding verification correction — defect-specific proof

A green CI job and a model review do not prove a repair. Before patching, define a defect-specific falsifiable check (baseline revision, failing evidence, expected effect, approved scope). At the exact candidate SHA, independently show the targeted check passes, relevant regressions pass and test/workflow changes have not weakened the claim. Bind CI run identity, workflow digest and result URLs to the claim. Verifiers cannot trust the patch author to self-report the result. Distinguish scope/branch safety probes from functional proof. No reproduction or only judge text = reviewed/unverified; do not say fixed, and never autonomously land T2. Revalidate on the integrated SHA, and separately verify installed/deployed user behaviour when the task requires it. Add adversarial tests for changed CI workflows, skipped assertions, a green unrelated commit, stale test evidence and evidence replacement. See shared system map §12.

# Flyd Decision & Quality Loop — implementation and release receipt

**Updated:** 12 December 2026  
**Plan/PRD:** #488 (this branch)  
**Source of truth:** GitHub PR state and checks, never a model-written completion claim.

## Already merged into `main`

- **#490** — CoS acceptance now distinguishes code landed/CI checks from installed or user-visible proof. Skipped and neutral GitHub checks are not called passed. GitHub CI passed; squash merge `d04023f0`.
- **#491** — Opt-in real-Chromium browser persona journeys plus a deterministic Impeccable Detector adapter. Detector needs a preinstalled explicitly approved local executable; no automatic install, and child environment credentials are stripped. GitHub CI passed; squash merge `2b37b9bc`. Local Mac browser execution has **not** been witnessed.
- **#489** — Source-derived, version-fenced CoS decision offers in chat; only bounded `accept` and `stuck` affordances are one-tap; generic retries, unconfirmed effects and model-generated send options remain text. Exact action receipts and replay, server-side revalidation, source-linked recommendation, authenticated content-free diagnostics, all behind default-OFF `FLYD_DECISION_LOOP=1`. An unrelated memory-test timeout was rerun successfully; all checks passed; squash merge `6659940c`. No evidence of installed Mac or phone acceptance.

## Open: source erasure integration

- **#478** was green on its old baseline but became merge-conflicted as main evolved. Do **not** force-merge it.
- **#492** was a *rejected provisional reconciliation*: its patch parser silently handled only one line per hunk. Its partial CI result is invalid for completion.
- **#493** is the corrected 30-file source-revocation reconciliation on the current code. It preserves CoS's post-#478 parent Objective authority, includes explicit decision-card-after-erasure tests, and extends source erasure to summary/interpretation cache files and their in-flight/warm-restart behavior. Only exact-HEAD checks are release evidence. After a green merge, mark #478 and #492 superseded.

## Evidence limitations

A passed GitHub action establishes the specific jobs passed on the recorded commit, not that the Mac application is installed, that a user read a card, that a provider accepted an external action, or that the iPhone used the canonical Flyd host. Nothing in these PRs creates a new authorization owner, second ticket queue, or independent Design Agent.

No independent external reviewer has signed off; source-level adversarial self-review found and corrected an undefined receipt binding, stale-source race, replay fingerprint ambiguity, false superseded success response, overbroad one-tap retry permission, forged extra action fields, first-line-only patch parser, unswept view caches, in-flight privacy restore, and post-tombstone legacy cache reloading.

## Remaining R2 acceptance / rollout gates

1. Reconcile #493 against exact current `main`, pass CI and re-run the source-erasure leak and CoS decision suites, then merge only if all required checks succeed.
2. Run an actual process-level **8×8 fault injection** suite across report claim, send intent, dispatch, receipt ACK, erasure, concurrent correction, restart and repeat delivery. The pure 64-case stale choice matrix in #489 is **not** a process-level substitute.
3. Run the installed Mac application with `FLYD_DECISION_LOOP=1` under a controlled fixture, prove source→one card→one action→one continuation→verified/short outcome, and verify native accessibility, back/forward, focus, real latency and no stale reply. Core CI is not that proof.
4. Prove an iPhone talks only to the canonical owner over the actual authorized host/session contract, and cannot create an independent mobile approval store. No cross-device one-tap enablement before this.
5. Run the real Chrome/Playwright journey and Impeccable Detector on an approved, local Design Mate fixture; integrate their evidence with the existing CoS checker only after proving sandbox/network/no-outside-file access. Avoid autoplaying untrusted HTML.
6. Exercise actual tasks with real but scoped provider integrations, read real outcome receipts, run `flyd council memory-audit`, `flyd council status`, and current AGENTS.md local pull/release gates.
7. Benchmark held-out personal taste learning and attention/autonomy outcomes before relaxing a default-off flag. A model preference is not a user result.

### Current recommendation

Land independently verified and reversible source code, **do not** declare the entire plan or product deployed. Keep the decision-loop flag off by default until installed source-erasure, privacy, and real-session acceptance are demonstrated.

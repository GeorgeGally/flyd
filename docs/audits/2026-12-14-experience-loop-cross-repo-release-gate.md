# Flyd Experience Loop — cross-repo release gates

**Date:** 14 December 2026  
**Status:** Source implementation under review. **Not an installed Mac or paired-phone acceptance receipt.**  
**Source branches:** Flyd `feat/experience-loop-completion-20261214` ([#497](https://github.com/GeorgeGally/flyd/pull/497)); Liesel `feat/durable-board-delivery-20261214` ([#2](https://github.com/GeorgeGally/liesel/pull/2)).  
**Previous baseline:** Flyd `ee34a39797935929e1b132284e8b480c44a8c3c5` (#495/#496 merged).

## Contract and ordering

1. **Liesel first.** Its new `GET /api/feedback/capabilities`, `GET /api/poll?delivery=lease` and `POST /api/feedback/ack` are required by Flyd's board listener. The Flyd client intentionally refuses an old server before it can destructively take notes; do not release Flyd without compatible installed Liesel.
2. Liesel's `CONTRIBUTING.md` requires the **no-mistakes >= 1.46** pipeline and exact-head attestation for a human-authored PR targeting main. A manually created GitHub PR is **not** equivalent. Run the required local no-mistakes flow on a machine with the repository, then review its attested results. Never fabricate signature or bypass the gate.
3. On the installed Liesel checkout, run `pnpm install --frozen-lockfile && pnpm run check`. Pay special attention to `test/session-store.test.js`, `test/server.test.js`, generated skills and Prettier.
4. On the matching Flyd checkout, run `cd cli && npm ci && npm run lint && npm test && npm run build`, then `cd ../mac-adapter && swift test`. Archive output and exact head SHA. Run `flyd council memory-audit`, `flyd council status` and the Living Memory read-only check after pull as required by `AGENTS.md`.
5. Turn on the **opt-in** view only after both linked repos pass source review and are installed together: `FLYD_EXPERIENCE_REVIEW=1`. Guarded Objective offer and quality flags are independent and remain subject to existing consent/effect gates.

## Minimum real design journey (one source-owned Objective)

- Open Flyd on the **installed Mac**, in a named project. Upload two actual distinct PNG/JPEG references: “First image is inspiration; second image is the current screen. Make this calmer and easier to use.”
- Confirm with recorded hashes that the desk-saved paths are the bytes the Creative Director and designer models received; the first is labelled *inspiration*, second *current*. No invented or path-only vision.
- CoS delegates the existing Objective to Design Mate. Verify **two genuinely different HTML versions**, browser-rendered desktop and phone screenshots, exact source-linked manifest, executed detector/journey evidence and Creative Director judgment. If a required check did not execute, state `short` or `unverified`, never `verified`.
- Observe one compact source-grounded visual comparison in Flyd chat with readable rationale, quality labels, actual thumbnails, and existing review-board link. No new inbox and no fake approval grant. Confirm keyboard navigation, focus and reduced-motion behavior in WKWebView.
- On Liesel, annotate V2 and ask for a specific change. Confirm the leased feedback's ID remains stable across a dropped poll and a process restart. Liesel retains the batch before ACK; Flyd fsyncs `board-feedback.jsonl` before ACK; no action occurs while ACK cannot be confirmed.
- Verify the follow-up retains both original image payloads and roles, is shown under the original conversation/project, and hides the stale prior question. The new real version appears with its own evidence, followed by a truthful CoS outcome. Never count a source-only test or model critique as this device proof.
- Faults to repeat: disconnect after leased poll before journal; ENOSPC journal write; disconnect after journal before ACK; ACK reply lost; duplicate lease; board closed/reopened; original source erased mid-review; two active sessions/projects; expired board watcher; Mac force-quit during continuation. Record what was observed and any unrecoverable limitation.
- For project Taste, record an explicit user correction and show a **held-out** improvement (not merely an updated file), respecting source erasure. If insufficient tasks or baseline, label `insufficient_evidence`.
- Do not mark phone continuity done without a separate paired iPhone, authenticated to the Mac's canonical Objective owner, exact-source receipt replay and unauthorized-host tests.

## Release verdict rules

| Evidence | What may be claimed |
|---|---|
| Branch commits only | Implemented in source; unreviewed |
| Exact-head TypeScript/Swift and Liesel checks green | Source-tested, not device-tested |
| Real installed Mac two-round journey + negative matrix | First experience release candidate |
| Held-out correction improvement | Scoped learning demonstrated |
| Paired iPhone canonical-owner journey | Phone continuity demonstrated |

**Do not merge, release or advertise completion merely because both source PRs exist.** The first customer-visible milestone is the Mac-delivered two-round journey with one real decision and a truthful outcome. External effects and cross-device grants remain independently gated.

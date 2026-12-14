# Flyd-native Design Studio — correct the Experience Loop product boundary

**Date:** 14 December 2026
**Status:** Source implementation on PR #498; native Mac acceptance not yet observed.
**Replaces as the default:** standalone Liesel board at \`127.0.0.1:4747\`. Liesel remains a non-starting, explicit legacy adapter only when \`FLYD_LEGACY_LIESEL=1\`.

## The mistake

The earlier Experience Loop wired a separate Liesel application, control port, UI, installation and ACK protocol into the design feedback path. That proves review is *technically possible*, but it violates Flyd's core product: **one personal assistant, one conversation, its own contextual visual work surface**. George should never learn another application's commands or switch to another board to do what Flyd just asked him.

Three possibilities:

1. Ship the separate Liesel app: quick development, highest ongoing cognitive cost, two owners of the decision. **Reject.**
2. Embed Liesel's entire UI and server into Flyd as an internal service: visually appealing, but brings an independent state store, auth and process lifecycle; difficult to prove consent/erasure. **Reject as the default.**
3. Use Flyd's source-owned design manifests, images, Objective decisions and chat, and build its own visual studio. One reviewer and a single durable action path; no Liesel runtime. **Chosen.**

## Architecture

- **Creative production:** Design Mate makes multiple genuine HTML directions, captures desktop/phone PNGs, executes existing quality/journey checks and writes a versioned manifest in the lab, as before. Missing evidence remains \`short\` or \`unverified\`. The lab no longer tries to launch Liesel by default.
- **Context/ownership:** The Chief of Staff retains the existing Objective and current report. The view attaches a review affordance only when the original Objective/manifest/source/erasure/project/session checks pass.
- **First-party review:** The **main Flyd chat** and the secondary page share one overlay component: real image thumbnails, device switch, compare, exact-version quality label, image-relative pinned comments, free-form notes and explicit choice.
- **Safe media:** \`GET /api/design-artifact\` exposes only exact manifest-verified PNG bytes through Flyd's owner/token gate. Executable HTML remains an attachment under \`Content-Security-Policy: sandbox\` and is **never executed at Flyd's trusted origin**. Neither path accepts an arbitrary file path or project from client JSON.
- **Decision/continuation:** The studio rereads the current manifest before posting to authenticated **\`/api/design-feedback\`**. The endpoint requires the original CoS offer/report, session, project, brief revision, Design Mate run, manifest digest, lab round and stable client ID. The accepted note is recorded directly on the **existing Objective** as \`nativeDesignFeedback\`, not in an independent board. Existing \`answerFromBoard\` / \`designFollowup\` creates a deterministic child Design Mate run under the Chief of Staff. Core reconciles pending receipts on its normal tick after crashes. Original source permissions and erasure are rechecked at replay; a 202 means accepted, not completed.
- **Old boards:** \`FLYD_LEGACY_LIESEL=1\` opts back into launching and polling Liesel only for compatibility. New design tasks and the main chat do not depend on the separate repo/port, so the separately proposed Liesel #2 is **not a release dependency**.

## Native review tests / acceptance

1. Main chat includes real visual choices; users can switch device and compare without navigating away from Flyd.
2. Clicking a source-backed pixel records \`{ version, device, x%, y%, text }\`, retaining the correct viewport and version with no inferred DOM selector.
3. A revision or pick leaves one durable receipt on its original Objective, with deterministic child DomainRun and idempotent replay; wrong session, project, stale report, changed manifest, erased source, and missing content all fail closed.
4. The Design Mate lab completes and provides the manifest with no Liesel executable, server, credentials or reachable port.
5. After sending a note, Flyd/CoS owns the follow-up and gives a new source-backed comparison to that same chat when it is really ready. No fake roster, progress updates or independent inbox.
6. WKWebView acceptance on the installed Mac, including keyboard focus, Escape, Touch/trackpad note placement, dark theme, reduced motion and a two-round real design journey. Separately verify paired-phone access, not as a proxy.

## Remaining limits

This native first slice is an **annotated screenshot review**, not a live DOM editor. It cannot claim CSS-selector precision, arbitrary HTML execution, real-time draggable elements, cross-device offline draft durability or measured taste learning. Those are separate, source-safe enhancements to be considered after a real Mac journey demonstrates value. Do not smuggle an extra web app back into the product to add them.

**Release rule:** Merge this only on exact-head green source checks; mark installed-device proof as a separate gate. A working, quiet single-app experience matters more than matching every Liesel toolbar.

# Flyd Experience Loop V1 — delivery plan

**Date:** 13 December 2026  
**Status:** Active implementation contract; no installation/release claim.  
**Stack:** This branch is based on unfinished draft PR #495 (Decision & Quality Loop R4); its safety fixes remain a prerequisite and must be integrated first.  
**Product authority:** `docs/product/flyd-personal-intelligence-prd.md`; supporting Decision & Quality Loop PRD and implementation plan dated 12 December; Workspace R6; `docs/product/flyd-entourage.md`; `AGENTS.md`.

## 0. The actual goal

George did **not** ask for a second inbox, a prettier task manager, 24 slash commands or a visual imitation of Impeccable. He wants a local-first **personal intelligence** that uses CoS and accountable leaders to finish real work, bothers him only for genuinely important judgments, shows those judgments in an unusually clear, visual and low-friction form, continues when he responds, verifies the outcome, and learns what the correction meant. Flyd is the only user-facing voice. Everything else is backstage.

The decisive product example is **one real design objective**:

> “Improve this screen; the references show the feeling I want.” Two actual reference images reach Design Mate as pixels with their roles. It produces genuinely distinct, actually rendered variants. Deterministic quality checks and a separate Creative Director review explain trade-offs; Flyd quietly decides what it can, then displays one compact result in chat when creative judgment is genuinely needed. George inspects real version thumbnails, chooses or comments, CoS routes the exact choice to the current Liesel review/follow-up, and Flyd returns a second real result with truthful verification and retained scoped feedback. No duplicate work ledger, lost annotations, silent board timeout, forced surface switch or fake completion.

Every component is an existing authority or surface: Objective/CoS → DomainRun/Design Mate → Liesel lab/BoardWatcher → source-fenced artifact manifest → Flyd chat; Workspace only when **explicitly opened**; Pele is only a read-only run trace.

### What a success means
1. **Agency:** human sees no internal retry, staffing, or routine debugging asks; CoS resolves bounded reversible choices within grants and escalates only real creative/financial/effect judgment.
2. **Useful decision:** a real question includes grounded recommendation, two genuinely different alternatives or an explicit single-option limitation, meaningful trade-off and visual evidence; never arbitrary “A/B” model words converted into execution.
3. **Direct continuation:** one current, versioned response survives reload/ACK loss, steers the same Objective and already existing Liesel feedback loop, and is independently assessed at the end.
4. **Experienced quality:** tests are tool evidence, not self-certification. Installed macOS WKWebView, real browser and authorized paired iPhone have separate proof. “Unknown” is not green.
5. **Learning:** an explicit image/design correction is source-linked, project-scoped first, replayed on held-out similar cases, protected by current memory/Taste consent and erasure, and later shown to improve behavior (or rejected).
6. **Attention:** fewer user interruptions per verified outcome and lower cost/rework on measured comparable tasks, with no wider effect permissions.

## 1. What we have, what is missing

Merged #489–#494: source-owned Objective offer/receipt, CoS acceptance, source-erasure integration, Design Mate/Liesel, optional browser/Detector, versions, first Taste eval controls, same-owner mobile canary. Draft #495 adds stricter quality gates, artifact read, retry/revocation fixes. **Neither proves the V1 journey.**

Known critical debt:
- Latest R4 exact-head CI: 6,130 Core tests passed, **one** new FirstMate ACK-loss test assertion failed. Fix and re-run; no suppression or blanket skip.
- Current `DecisionOfferView` exposes only a subset of **status-only** actions; a general design variant selection is NOT authorized by its opaque IDs. Existing Liesel feedback and `designFollowup` are the correct work path.
- `readCosObjectiveChat` can show report rationale but no tested actual comparative screenshot/variant card. Existing `/api/design-artifact` reads source-fenced bytes in R4 but must not serve arbitrary model HTML inline under the privileged origin.
- Existing Design Mate and Workspace R6 have reference roles, real pixel handoff, follow-up and Liesel journal code, but need **production-path**, **two-round** proof and installed WKWebView testing.
- Liesel `/api/poll` removes feedback when responding; a crash between the successful poll response and local journal fsync is not recoverable by Flyd alone. It requires a Liesel protocol change/ack or an explicit acknowledged limitation.
- Current source-only mobile host does not give the iPhone the Mac's canonical Objective. It must not silently invent sync/authority.
- Quality remains partly opt-in; one designer's verdict, green CI, or synthetic persona cannot prove a real good experience.

## 2. Options, constraints, choice

| Option | Impact | Cost/effort | Risk | Reversible |
|---|---|---|---|---|
| Copy Impeccable Loop/another inbox | Visually high, strategy low | Medium | Second authority and user admin | Hard |
| More orchestration, gates and infrastructure before UX | Safety high, value delayed | Unbounded | Excellent infrastructure without lived experience | Mostly |
| **Evidence-rich end-to-end design slice in existing chat** | **Highest** | Medium-high | Can reveal real defects | Yes, behind feature flags |

**Choose third.** The contrarian move is not to copy Impeccable's questions; **eliminate most of them** with a domain leader and show one meaningful result artifact instead.

## 3. Delivery dependency graph

```text
P0 R4 CI/authority/erasure correctness
   ├─ P1 source-grounded design variant projection + actual artifact read
   │     └─ P2 compact, accessible, non-stealing chat compare/selection
   ├─ P3 real desk/Workspace pixels → Design Mate → Liesel round 1 → round 2
   │     └─ P4 feedback durability (Liesel ACK protocol + replay)
   └─ P5 real quality contract evidence and negative tests
P1 + P2 + P3 + P4 + P5 ──> P6 installed Mac full experience & dogfood
P6 ──> P7 correction→held-out Taste transfer, metrics & autonomy pilot
P6 ──> P8 explicitly paired canonical-owner phone continuity (separate gate)
```

### P0. Make baseline truthful and mergeable — immediate
- Fix **the actual** failing `messages.test.ts` assertion after inspecting the full CI log and `sendRunMessage` record shape. Preserve the accepted/ACK-lost replay test; do not weaken the idempotency assertion.
- Inspect #495 against `main`, archive exact SHA, and run all full-suite, native and erasure tests. Do not consider previous green head proof.
- Explicit feature flags default OFF for new visual interaction. Source consent, action authority and erasure stay ON regardless of flags.
**Exit:** exact R4 head full CI green; independent review has no P0 unresolved finding. No native runtime claims.

### P1. Real variant evidence, not just a board URL
- Build **read-only** `DesignReviewView.v1` from canonical completed Design Mate DomainRun + current Lab/manifest + current Objective/report context; include stable Objective/run/report and source version, best recommendation, 1–3 actual variants (available screenshot, page, quality status, rationale) and authenticity/provenance; refuse deleted, oversized, replaced, wrong-session/project or unverified sources.
- Use R4 `readOwnedDesignArtifact` for byte access; it must check canonical run and consent at read, use `nosniff`/`no-store`, and permit **image** previews only; generated HTML should download/route to isolated Liesel, never be rendered as privileged chat HTML. Never use local filesystem path as browser URL.
- Do not equate best model score with independent verification. Mark each check `pass`, `findings`, `not_run`, `unavailable` and distinguish real render from placeholder.
- If one variant, say so. If no rendered screenshots, show an honest “preview unavailable” and actual Liesel link as fallback.
**Exit:** source-derived comparison with real hashed screenshot bytes for at least two versions; a revoked source immediately denies both page and thumbnail; cross-project/session cannot access.

### P2. Quiet decision card in Flyd chat
- The existing `choiceCard` is the only decision UI: extend it with an optional **typed, read-only evidence/view model** (no second broker), small 1–3 line summary, disclosed reasons/trade-offs, 2 actual preview thumbnails, "Open review", and "Refine" via existing reply. Keyboard/voice/touch and accessible alt text. No modals, fake agents, unsolicited canvas, selection resets or scroll jumps.
- **Decision actions** remain either status-only through existing guarded `resolveDecisionOfferChoice` or explicit user feedback through current board/Design Mate correction path. Do **not** mint general approval capabilities from report prose. A creative variant choice must resolve current version/Objective/session and require the accepted steering path.
- Persist one exact submission ID, show pending/unconfirmed/stale explicitly and allow only exact replay; page refresh cannot create a new effect. Distinguish client-rendered from user-read/accepted.
**Exit:** observed same-card Mac view (not just jsdom), accessible selection and real board continuation, no extra chat messages or focus theft.

### P3. Make the real visual handoff reliable
- From `FlydDesk.keepImages` / composer `addFiles`: prove actual PNG bytes and typed roles (inspiration, current, tone, target) survive CoS→Design Mate vision prompt, then `designFollowup`. Tests use the **production** saved-image directory, not a handcrafted alternate path.
- Workspace is user-invoked and sends explicit up-to-four selected image blobs through existing composer; if unsupported in installed WKWebView, give a visible incomplete status. Existing Liesel board retains HTML/version commentary ownership.
- Preserve original images, names, notes and selected IDs through second round with actual distinct version evidence; validate file types, ownership, size, consent and erasure. Do not reinterpret inspiration as “existing screen.”
**Exit:** 2 real images become 2 actual vision inputs in 2 consecutive rounds; malicious or gone reference fails with an honest error.

### P4. Durable feedback and continuation
- Verify Liesel `takeFeedback` and add explicit durable ACK/requeue to Liesel **only if** source and deploy permissions allow. Flyd must not mark a prompt handled before an fsynced receipt. If Liesel cannot be modified from this repo, treat the destructive poll gap as blocked and enforce a visible failure/refresh path, never pretend exactly-once.
- Replay journal on restart, use deterministic feedback identity, allow a superseded board to refuse old choice, and route board annotations through the existing `designFollowup` once.
- No silent 21-day listener expiry: show current monitored/paused/expired state in chat/board with an explicit resume action if safe.
**Exit:** fault-injected crash at poll, receipt, dispatch, reply; no **acknowledged** user feedback silently disappears; second board shows updated real output.

### P5. Independent quality that changes outcomes
- Reuse CoS `doneWhen`, leader review, final checker. Attach bounded `QualityEvidence` for actual version, source digest, executed detector/browser checks and separate Creative Director critique. Unknown/missing required check blocks “verified”, without blanket blocking tasks that never required a browser.
- One deliberately broken overflow/contrast case must fail, one source-swapped case fail, one good output pass only when actual checks run; record negative evidence in the user-accessible review, not just a log.
- Broaden evidence contract later to engineering CI exact SHA, research source freshness and communication recipient+attachments; no second `QualityAgent`.
**Exit:** a real Design Mate version has reproducible independent evidence and shortfall path.

### P6. Installed end-to-end acceptance — hard release gate
Run on a real installed Mac (WKWebView): request with two actual images; CoS delegates; versions rendered and checked; Flyd presents actual visual card; choose/refine; same Objective resumes; Liesel receives feedback; second version returns; CoS records `verified|short|unverified` with source evidence. Repeat with offline restart, source erase mid-decision, two windows/projects, reduced motion, keyboard only, native screenshot, process crash, browser failure. Observe **one** actual human/user decision and measure interruptions, focus/scroll and total cost. No self-reported/model-only receipts.
**Exit:** screenshot + redacted exact-SHA trace and failing-case evidence; Mac actually rebuilt/restarted; native gesture/focus proof. If Mac unavailable, state **source-integrated, installed unverified**.

### P7. Learning and dogfooding
- Explicit correction “too glossy/HDR” becomes only a scoped *candidate*, never new permission. Compare baseline/candidate on held-out design briefs plus protected unrelated brands; promote only on actual improvement. Erasure invalidates it. Three distinct corrections must improve later behavior, not merely generate a TASTE.md line.
- Dogfood Flyd on its own CI defect: FirstMate diagnoses/repairs locally within permitted scope, CoS checks independent evidence, Flyd shows only final result or a real blocker. Do not send debugging decisions to George.
- Measure at least 10 comparable Objectives per variant/pilot if consented tasks exist; otherwise report insufficient evidence. Metrics: asks per verified objective, repetitive asks, correction recurrence, verified/short/unverified, time and known provider costs. No fabricated baseline or 80% automation claim.
**Exit:** measurable improvement without permission, quality, privacy or costs regression. Revert ranking if no real gain.

### P8. One canonical owner on phone (separate rollout)
- No snapshot-sync pretending to be decision authority. Explicitly authenticate the phone to the same owner or use a scoped read/act proxy; the server revalidates current Objective/report/effect/sources on every action. A foreign or offline phone is read-only/blocked.
- Distinct device-rendered receipt, actual action ACK-loss test and source erasure. No permission to read Mac-wide context from phone just because it is paired.
**Exit:** installed paired phone can retrieve real Mac Objective, act exactly once on supported choice, and see continuation with negative authorization tests.

## 4. PR boundaries / anti-bloat
A. R4 fix and baseline; B. read-only visual projection + byte serving; C. chat UI card + real browser tests; D. full image and feedback roundtrip; E. domain quality; F. on-device, Taste and autonomy; G. canonical phone transport. These can be integrated into one working branch for source continuity but every commit and merge requires its own checks. No reimplementing a canvas, staff roster, separate ticket database or agent messaging bus.

## 5. Exact acceptance and threat matrix
- Current report/version changed after card render → stale action denied, no worker effect.
- Original chat or attached image erased → all derived artifact reads denied; existing HTML not served as trusted active code.
- Two active sessions/projects → no cross-project result or control.
- Missing actual screenshot → fallback, never fabricated thumbnail.
- Browser unavailable or detector scan fails → `unavailable` and no “verified” if required.
- Mac killed after feedback but before durable write → either Liesel retransmits unacked feedback or explicit **unrecoverable** blocker; cannot fake a pass.
- Two submissions, lost ACK or restart → one durable intent, only original id may replay; true external effect still unknown until provider reconciled.
- Model self-critique says perfect but hard check fails → no verified result.
- Routine internal debugging → CoS handles within bounded grant without notifying George.
- User changes taste or revokes source → current learning rule is withdrawn; new output respects current source and scope.

## 6. Evidence and release policy
Each commit/PR gets: exact SHA; changed files and source/consent scope; focused tests; full `npm run lint && npm test && npm run build` and `swift test` where relevant; negative-case result; rollback flag; actual device/provider state (`source-tested|installed-tested|provider-tested|unknown`). Run `flyd council memory-audit`, `flyd council status` and Living Memory read-only check on the next real Mac pull under `AGENTS.md`; never export private files.

**Do not call this plan “complete” after green CI.** The first release-worthy result is the installed P6 end-to-end journey with source-backed screenshots, real feedback continuation, and one truthful outcome. The full original vision additionally requires measured P7, consented daily use, and canonical-phone P8.

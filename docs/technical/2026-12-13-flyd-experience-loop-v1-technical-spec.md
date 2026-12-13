# Flyd Experience Loop V1 — technical specification

**Date:** 13 December 2026 | **State:** Implement against [delivery plan](../plans/2026-12-13-flyd-experience-loop-v1-delivery-plan.md), never claim native verification from CI.  
**Base:** R4 draft PR #495 source commit `7651d70`. Parent PR must be repaired and validated before this stack merges.  
**Non-negotiable authorities:** single `Objective` store and `decisionReceipts`, existing CoS `answerDecision`/steering, existing Design Mate `DomainRun` and `Lab`, existing Liesel BoardWatcher, existing generated artifact manifest, governed source consent. No separate inbox/approval/task database.

## 1. Product system and critical path

```text
User text/images ──> FlydDesk/composer attachment store (validated pixels+roles)
                         │ contextRefs and source lineage
                         ▼
                    Objective (canonical) ──> CoS ──> Design Mate (DomainRun/Lab)
                         │                                   │
                         │                          v1..vn HTML + png
                         │                                   │
                         │                     independent critique + gates
                         │                                   ▼
                         │                    manifest (immutable digests)
                         │                                   │
                         │                         Liesel (existing board)
                         │                                   │
       canonical wait/current report <───────────── CoS review/decision
                         │
               read-only DesignReviewView.v1
                         │
              Flyd chat compact visual card
                         │
              user opens board / comments / chooses
                         │
             existing board feedback or CoS steer
                         │
              same Objective + designFollowup
                         │
             next real version, finalOutcome
                         │
              scoped correction + held-out eval
```

System is source-dependent, not UI-dependent. Removing an Objective/source/permission/version makes all derived views and action offers invalid; click handlers never become authorities.

## 2. Existing code ownership map (verified by source)

- `cli/src/command/cos/types.ts`: `Objective`, `Waiting`, `DecisionReceipt`, `CosReport`, final `verified|short|unverified|accepted_as_is`.
- `cli/src/command/cos/steer.ts`: durable reply/intention receipts, replay/recovery, `tellWork` and `answerDecision` path.
- `cli/src/conversation-view/cos-objective-chat.ts`: consent/session/project-fenced `cos:offer:` / `cos:outcome:` read-only projections.
- `cli/src/conversation-view/decision-offer.ts`: deliberately **status-only** one-tap `accept/stuck` answers. Do not extend the whitelist to external or unknown effects because of this spec.
- `cli/src/conversation-view/server.ts`: source reads and render stream, `/api/send` guarded decisions, `/api/design-artifact` authenticated exact byte read.
- `cli/src/conversation-view/page/script-replies.ts`: `choiceCard`, `decisionOffer`, one durable action submission in page lifetime; mobile retry lives independently in `cli/src/mobile/surface.ts`.
- `cli/src/command/design-mate.ts`: `Lab`, `LabVersion`, typed `LabReference`, real image `contextImages`, design progress, `handOver`, board/lab status and `designFollowup`.
- `cli/src/command/design-artifacts.ts`: immutable per-run manifest, `page|screenshot|comparison|asset` with exact SHA-256 and sizes.
- `cli/src/command/design-artifact-access.ts`: `readOwnedDesignArtifact` verifies completed run, Objective, session, project, source revocation, manifest and bytes on every read. It is the **only** source of remote artifact bytes.
- `cli/src/command/design-board.ts`: Liesel board publish, destructive poll, local fsynced feedback journal, replay. Unrecoverable pre-journal seam documented.
- `cli/src/intelligence/event-store.ts`: source consent and tombstone generation. `originalBriefSourcesAuthorized` protects Objective descendants.
- `mac-adapter/Sources/Conversation/ConversationWindow.swift`: WKWebView focus/gesture limitations require installed test.

No new content in `legacy/rails`. No new mobile write authority.

## 3. Phase P0 — prior PR repair

R4's new test at `cli/src/command/__tests__/messages.test.ts` expects a failed inbox message's `deliveredAt` field to exist with value `undefined`. The persisted message schema **omits** the optional property; `toMatchObject({ deliveredAt: undefined })` wrongly fails despite correct undelivered status. Assert `toBeUndefined()` on read instead of requiring the key. Also assert the durable id, retry attempts equal, accepted-stub map has 1 effect, final single delivered record. Run focused test and exact-head Core CI; never delete the accepted/ACK-lost test.

## 4. Phase P1 — DesignReviewView.v1: source-safe projection

### 4.1 Type contract

```ts
type DesignReviewView = {
  schema: "flyd.design-review.v1";
  objectiveId: string;
  runId: string;
  labRound: number;
  manifestDigest: string;      // digest from already-owned immutable manifest
  reportId?: string;           // only if SAME current Objective wait
  briefRevision: number;
  title: string;                // capped, plain text
  state: "reviewable" | "no_preview" | "short" | "unverified";
  recommendation?: { version: number; reason: string; provenance: "creative-director" };
  variants: Array<{
    version: number;
    name: string;
    idea: string;              // plain text, bounded
    critique?: string;         // bounded, user-visible when expanded
    quality: "pass" | "findings" | "unverified" | "not_run";
    desktop?: { artifactId: string; digest: string; bytes: number };
    phone?: { artifactId: string; digest: string; bytes: number };
    // No paths, remote URLs, local file scheme or model-authored executable commands.
  }>;
  board?: { label: "Open review"; key: string }; // existing Liesel canonical board key, only if trusted
};
```

Projection does not duplicate or store a task, decision, version or permission. It loads `readObjective(objectiveId)`, run ids in `objective.runs`, `readDomainRun` of exact `Design Mate` completion, `readLab(run.id)`, and `inspectDesignArtifactManifest` after a same-owner/source check. Only a run linked to the exact Objective qualifies. Prefer current non-superseded creative run; if ambiguous, show no comparison rather than guessing. Cap variants to 3 in deterministic `version.n` order; never fabricate a second option. Source digest carries full manifest identity, and screenshot ids derive from exact version bytes.

Projection MUST NOT read or base64 inline private image bytes into a streamed chat message; bytes are fetched independently from exact `/api/design-artifact`. It MUST NOT disclose local manifest filenames, absolute paths, source paths, untrusted HTML, Liesel internal secret keys or reference filenames.

### 4.2 Authorization and freshness

Reusable function boundary:

```ts
function projectOwnedDesignReview(input: {
  objectiveId: string; sessionId: string; activeProject?: string;
}): DesignReviewView | null;
```

Start with canonical Objective and source store availability; assert owner/session/project via same policy used by `readOwnedDesignArtifact`; check source authorized and original attachments still present; inspect manifest against exact run/request sources; make no read model for a stale `briefRevision` when it is a decision. On race, revalidate Objective revision on read. A missing screenshot or changed hash removes the preview, not a guessed image.

For an API, prefer `GET /api/design-review?session=...&objectiveId=...` with `x-flyd-view-token` equal to local view token. Resolve **active project from trusted ConversationSource** rather than request query. Fail closed on session mismatch/revocation and respond `404` for unavailable/foreign content (no existence leak). Return `Cache-Control: no-store`, CSP `default-src 'none'`, limit JSON size, text-only fields. Existing `/api/design-artifact` route handles PNG bytes with no-store, nosniff and authenticated source revalidation. Limit images to PNG (validate magic bytes and kind) before `image/png`.

### 4.3 Caching and lifetime
The view is derived per request. No memory-held private snapshot authority. UI may hold a short-lived `Blob` URL for a selected image only while the card is present; revoke on card removal, revision change, logout and navigation. On source revocation, next projection drops comparison; image endpoint immediately fails even if old UI has a cached Blob. Never claim already rendered pixels can be physically retracted from a user's device; prevent future access and clear on state update.

## 5. Phase P2 — chat compare UI with no second decision path

### 5.1 Transport
Retain stable `ConversationMessage.id = cos:offer:<objectiveId>:<reportId>`. Extend `RenderedMessage.choice` with optional `designReview` or an inert lazy `reviewRef` containing exact Objective/run/revision only. Do not attach raw HTML nor image bytes in SSE. The viewport loads the review **only** for explicitly source-owned offers; if missing, retain current text card unchanged.

### 5.2 Render contract
Use the existing `choiceCard` block. For a true comparison: heading/one-line result; two (up to 3) desktop screenshots with clear labels and `quality`, optional phone via a user tap, Creative Director recommendation named **opinion**; readable rationale and limitations behind an explicit “Why / inspect” disclosure; a link to existing Liesel review only via trusted `/api/open-board` path. “Refine” enters current chat reply with objective, version and typed source reference; “Choose version” MUST NOT send a synthetic status-only action. It can open Liesel to perform the already supported mark-final action or use a new *separately specified* bounded Design Mate feedback resolver with exact version+board receipt and authoritative CoS handoff. Until that resolver is proven, label button “Open V2 in review”, not “Approve V2”.

Use `authed` for read requests with existing token; `<img>` cannot supply this header. Client must `fetch`, validate response `Content-Type: image/png`, use `Blob`/object URL, assign `img.src`, then revoke. Scope preview fetch by current visible choice key and abort outstanding fetch on replacement. Text and captions via `textContent`; no `innerHTML` for sources; no arbitrary URL in href. Keep image alt, keyboard, focus and reduced-motion support; no automatic opening of Workspace or graph. No duplicated notification for unchanged cards.

### 5.3 Exact intent and retries
Use existing canonical `offerKey`, `actionId`, `expectedRevision`, `submissionId`. UI retries preserve same exact id; server rechecks current Object/report. Client-side success means accepted, not downstream effect proved. Unresolved submission remains visible and cannot switch action. Unknown/revoked states show honest text.

## 6. Phase P3 — images, role, two real rounds

Inputs accepted only from bounded desk-owned image roots and verified image signatures, size/pixel limits and consent. Keep existing `LabReference.role: current|inspiration|tone|target` (or exact current enum); never infer semantic role from filename. `contextImages` returns actual data that `complete(prompt, {images})` can view; tests assert bytes by image count+digest rather than path strings. On `designFollowup`, copy or reference original scoped evidence through verified parent `readContext`, never a generic `domain:parent` alone. Missing original turns the next result into short/unverified with a named reason. Maintain up-to-4 composer image limit; Workspace can hold more assets without claiming all were sent.

Production-path regression:
1. Save two real PNGs with `FlydDesk.keepImages`.
2. Create a normal Objective and CoS->Design Mate request.
3. Assert brief model received two image data URLs whose decoded bytes match originals, and roles are correct.
4. Record one real Lab with two versions and actual screenshots, publish Liesel board.
5. Comment/mark version, synthesize follow-up and assert next design model again sees exact two original images.
6. Erase one source, assert no subsequent image access, no old board rerender and no follow-up under old source.

## 7. Phase P4 — Liesel destructive poll and delivery

Existing `BoardWatcher`: poll, durable `board-feedback.jsonl` fsync, handle, `board-feedback-settled.jsonl`. A crash after Liesel removes notes but before Flyd journals them loses feedback. No amount of Flyd replay alone makes this exactly-once.

Protocol extension proposed **only with Liesel source ownership**:
- `GET /api/poll` returns leased feedback `{deliveryId, prompts, leaseExpiresAt}` without deleting until explicit authenticated `POST /api/feedback/ack` with board+deliveryId.
- Flyd writes fsynced delivery receipt and *then* ACKs; Liesel can resend on lease expiry. Flyd dedupes by immutable prompt ids and existing run/follow-up deterministic id, and replies once.
- New protocol version gated; older server behavior detected and marked `legacy-destructive` with user-visible “Feedback delivery unconfirmed” instead of false reliability claims.
- If cannot modify Liesel, document the pre-journal loss window and keep one board source of truth; do not invent a second inbox or claim no-loss guarantee.
- No hidden 21-day retirement: board states `monitoring|paused|expired`; old board reopen explicitly reattaches a scoped listener.

Test failures at each durable write, ACK, handler, follow-up, postback, process death and restart; Liesel down and duplicate delivery, source revoke during a lease and board changed to another Objective.

## 8. Phase P5 — quality and outcome contract

Supporting typed evidence only, not another verifier:

```ts
type QualityObservation = {
  method: "lint"|"build"|"test"|"browser-journey"|"design-detector"|"critique";
  sourceDigest: string; verdict: "pass"|"fail"|"unavailable"|"not_run";
  evidenceRef?: string; observedAt: string; limitation?: string;
};
```

Existing `LabVersion.quality`, `qualityGate` and `independentAcceptance` are upstream. `handOver` refuses required missing checks; `CosReport` ties evaluated evidence to existing `doneWhen`/leader review/final checker. UI says exactly what ran/failed. Never convert subjective model scores into pass. Protect `FLYD_DESIGN_QUALITY` flags and private detector egress; sanitize env isn't OS sandbox.

Tests: controlled genuinely broken HTML must fail the actual browser check; invalid/changed screenshot digest fails; independent reviewer disagrees with director -> short/unverified, not green; optional tool absent means not_run until a task explicitly requires it.

## 9. Phase P6/P7/P8 — native, learning, mobile

**Installed macOS:** screenshot/rendered, focus/scroll/keyboard, correct Liesel link, real user choice, Objective continuation, verified/short outcome and BoardWatcher life cycle. At least one failure/erasure/restart case. Only a Mac runtime receipt upgrades `source-tested` to `installed-tested`.

**Taste:** reuse `TASTE.md`, council source/consent gate and independent held-out baselines; link correction to exact artifact/version and project; compare three prior mistakes on unrelated protected tasks; promote only with explicit proof, abort on erase/revoke and preserve rollback.

**Phone:** same canonical Objective owner via authenticated proxy, no duplicate write store; separate device render receipt; unavailable host stays honest. Same-host mobile canary remains independent and feature-gated until actual owner transport. External sending, payments and deployment always require exact existing capability grant + provider receipt.

**Metrics:** source-safe audit counts `ask/tell/quiet/act`, real staged interruption (projected/rendered/responded), verification, known token cost, elapsed and later correction. Never equate projection with viewing or sent message with provider effect. Avoid standing dashboards.

## 10. Threat and negative test matrix

| Condition | Required behavior |
|---|---|
| User switched project/window | No cross-project version or image bytes; 404 |
| Two DomainRuns claim same “best” | Don't guess; no compare |
| Bad, symlinked or changed PNG | No image response; no HTML fallback with inline code |
| Old cached design after source erase | Current server read denied; client drops on next state |
| Old manifest after revision changed | Refuse or explicitly obsolete; no authoritative select |
| One variant or no screenshots | Honest single-option/unavailable, never invented A/B |
| Liesel feedback missing ACK | Replay lease or explicit unconfirmed status; not green |
| Detached/foreign mobile host | Read-only/unavailable; no mirrored approval |
| CoS wants to merge/deploy/send | Existing exact effect-scope gate, not creative UI tap |
| Quality detector exit 1 | `unavailable`, never “pass” |
| One test failing in Core | Release blocked, fix and rerun exact head |

## 11. CI, evidence, rollback, definition of done

Focused suites: `cli/src/command/__tests__/messages.test.ts`, `design-artifacts.test.ts`, `design-artifact-access.test.ts`, `design-mate.test.ts`, `design-board.test.ts`, `cli/src/conversation-view/__tests__/{cos-objective-chat,decision-offer,view-server}.test.ts`, new `design-review.test.ts`, `mobile` receipt and source-erasure tests. Full: `cd cli && npm ci && npm run lint && npm test && npm run build`, `cd mac-adapter && swift test`; native WKWebView follow-up, post-pull memory audit and status per `AGENTS.md`.

Feature flags: `FLYD_EXPERIENCE_REVIEW=1` for new read-only visual projection/renderer, `FLYD_DECISION_LOOP=1` remains existing guarded decision canary, `FLYD_DESIGN_QUALITY=on` for tool-required checks. Flags cannot switch off source protection. Roll back by disabling new renderer while leaving original text/Liesel paths intact.

**Source completion:** exact source SHA, green full CI, independent adversarial review, reproducible tests and source-erasure negatives. **Product completion:** installed Mac design journey twice with real versioned screenshot, user action, continued second-round result, final truthful quality status, no duplicate chat/notifications, no native UX regression, and real correction behavioral evidence. **Original whole-life vision:** separately proven cross-domain autonomy, optional phone continuity and consented longitudinal results.

If a gate cannot be run in this tool environment, record `unverified`. Do not call the product complete because the spec exists or because a GitHub PR merged.

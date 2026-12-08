# Flyd Workspace — R5: create here, collaborate through Flyd

**Date:** 2026-12-08  
**Status:** Replacement implementation contract; **not implemented or installed**  
**Product constraint:** a manually invoked, persistent creative workspace, separate from a truthful agent graph; completely self-hostable, permissively open-source components, no proprietary licence keys or mandatory vendor service.

**This document REPLACES R1–R4.** Prior versions are git history, **not implementation instructions**. Keep one source of truth: this file. Do not resurrect superseded custom geometry ledgers, proposed multi-tenant services, a new review/agent orchestration system, or commercial tldraw. Existing product and security rules in `AGENTS.md` and `docs/product/flyd-personal-intelligence-prd.md` remain authoritative. The earlier 21-Nov Rounds/FirstMate work-canvas plan is **not** the design for this creative workspace.

## 1. Product goal and absolute rules

Flyd has **three complementary experiences**: **Chat** (only Flyd speaks), **Graph** (actual CoS/teams coordination and debugging; keep Pele and the valuable Switchboard/CoS detail), and **Workspace** (one creative board that can contain images, references, drawings, freeform ideas, writing, agent outcomes and widgets).

- **You own the view.** The workspace only opens, closes, switches boards, focuses objects, pans, zooms or changes mode by explicit user action, including a direct spoken/chat instruction to open it. Agent activity never moves the camera, changes selection/typing cursor, swaps modes or opens another board. Quiet “new work” indicators and explicit “open result” links are allowed.
- **One board, many things.** The Excalidraw spatial plane handles hand drawing, images, arrows and text. A long document is represented by a card that opens a proper focused writing editor; a widget is a typed card with an interactive view on explicit click. Do **not** invent a second Figma or drag DOM-based editable applications around inside Excalidraw as the initial architecture.
- **Everything can be pointed at.** An image, stroke, document, selected group or output has stable identity. The user can select it and say “Flyd, use these two”. Reference data is passed in an explicit, permission-checked selection envelope, never by guessing the viewport.
- **Existing Design Mate and Liesel already deliver reviewed HTML concepts.** They remain the authoritative design lab and review flow. The creative workspace is for the broader thinking and references *around* that workflow, not a clone of Liesel.

## 2. Code evidence and adversarial verdicts

Reviewed current GitHub main (not the running Mac or unstaged code) for Flyd and Liesel. All references below are direct file-level evidence. Treat tests and comments as implementation claims, not proof that the installed workflow is functioning.

| Claude claim | Verdict | Evidence / correction |
|---|---|---|
| **1. “R4 rebuilds the loop that ships.”** | **Substantially correct.** | `cli/src/command/design-board.ts:84–105` `putLabOnBoard` opens a Liesel board and adds versioned frames; `:130–145` parses final picks and anchored notes; `:162–221` `BoardWatcher` polls feedback. `cli/src/command/design-mate.ts:1165–1208` publishes lab results; `:1501–1564` turns feedback into `designFollowup` and CoS adoption. `cli/src/command/followup.ts:79–114` builds the chosen version or starts another round. **Do not implement a parallel ReviewAnchor→agent dispatch loop.** |
| **But “all feedback/version functionality already ships”** | **Too broad.** | The existing loop is for **Liesel lab HTML frames**, not arbitrary selected Excalidraw images/sketches/documents. `syncDesignBoards` observes only completed Design Mate labs updated within 21 days (`design-mate.ts:1501–1557`). `answerFromBoard` states “It comes back on a new board” (`:1539`). It is not a universal persistent workspace and does not guarantee every user item has an immutable revision anchor. Preserve what works; bridge rather than rebuild. |
| **2. “R4 is sized for a multi-user app.”** | **Mostly correct, with a safety exception.** | R4 required leases, multi-client sync, generic command receipts, broad data lifecycle and mobile parity before a useful board. **Cut these from v1.** One owner, local Flyd, one foreground editor, atomic save and a tiny version counter; if another window opens, offer read-only/explicit reload. Still enforce bounded assets, local authentication, backup/recovery, idempotent **agent-triggered** actions, confidentiality and basic dependency notices. These protect a solo user too. |
| **3. “It proves commodity drawing before unique intelligence.”** | **Correct.** | R4 postponed selected-board-object→Flyd→existing Design Mate output until W4. Reverse priority: the **first real vertical slice** starts with an image on a board, explicit selection, a chat request with safe context, and a real output **link/preview to the existing Liesel result**. Only then widen drawing and persistence. |
| **4. “The plan contradicts itself.”** | **Correct.** | R4 file contained R1–R4 (~68 KB), including overridden tldraw options, geometry op routes, alternate SQLite models and conflicting milestones. **This R5 is a complete replacement.** Previous rationales remain readable in commit `78d22b2` but are not active requirements. |

### Existing integration map (do not fork orchestration)

```text
George selects references on Flyd Workspace
           |
   explicit selection envelope + Flyd chat
           |
  existing chat/router → CoS → Design Mate
           |
     Design Mate lab output
           |
  putLabOnBoard → Liesel HTML design-review board
           |
 existing pinned note / chosen version
           |
 BoardWatcher → answerFromBoard → designFollowup
           |
        CoS outcome
```

**Delivery target, phase 1:** **Liesel remains where design versions are reviewed and iterated.** Flyd Workspace holds creative inputs, sketches, writing and **a bounded result reference/preview with explicit “Open design review”** pointing to Liesel. No duplicate lab frame store, no fake embedded editing, no automatic importing private Liesel files, no second comment-delivery pipeline. Phase 2 may explicitly import *copies* of completed result images as independent workspace reference objects; those are not the authoritative review surface. A future *intentional* unification of review into Workspace needs a dedicated migration decision and verified replacement of `BoardWatcher`, follow-up routing, notes and adoption, **not parallel handlers**.

**Critical distinction:** a new general workspace object note is not a Liesel frame pin; comments on general objects are stored as local annotations and surfaced to Flyd via an explicit chat action. Do **not** silently feed such comments to `BoardWatcher` or create a second automatic design follow-up. Flyd/CoS remains the single decider of downstream work.

## 3. Actual code entry points and reuse boundary

- **Flyd UI:** `cli/src/conversation-view/page/markup.ts` and `script-cos-talk.ts` already have a four-mode right-side diagnostic panel (Team/Pele, Switchboard, COS and Teams). `page/chat-script.ts` and `script-session.ts` own chat and stream. `page/front-markup.ts` is another rail-based view with an old “Canvas” label and a People→`/whatsapp` link. `server.ts` routes legacy `/work` (feature-flagged, read-only Rounds captures) and Liesel `/open-board/<key>`. **Confirm on the installed Mac which view is actually served**. Avoid introducing another default dashboard, and preserve graph detail.
- **Flyd semantics:** `cli/src/conversation-view/semantic.ts` already has `SemanticWorkObject`. Extend the actual chat send path with an optional `workspaceSelection` carrying `boardId`, selected element IDs, version/checksum and safe bounded excerpts or image attachment handles. Server validates IDs/auth/assets at send time and creates evidence references before existing routing; no new model to choose UI modes.
- **Liesel editor:** `GeorgeGally/liesel` `package.json` uses MIT `@excalidraw/excalidraw@0.18.1` and React. `src/whiteboard-frame.js` runs the editor in an opaque-origin sandbox frame, with local bundled assets and a host bridge; `src/whiteboard-store.js` atomically writes per-diagram JSON sidecars; `src/whiteboard-core.js` has **Mermaid-specific source-conversion/restore logic**. Reuse build/security/scene-save techniques and license notices, **not** the whole Liesel HTML design board, Mermaid conversion authority, session folder layout or private running process.
- **Mac:** `mac-adapter/Sources/Conversation/ConversationWindow.swift` uses WKWebView with navigation policy and existing paste/drop diagnostics. A real Mac smoke test is necessary to prove clipboard, keyboard, trackpad, drag/drop and frame messaging. **Do not describe it as already tested**.

## 4. Three design paths considered

| Approach | Impact | Effort | Main risk | Reversibility |
|---|---|---|---|---|
| **A. Extend Liesel itself into Flyd's universal workspace** | Quick access to agent review | High coupling | HTML review product owns all unrelated personal content; Flyd depends on Liesel running | Low |
| **B. Embed plain Excalidraw and add an independent design review engine** | Attractive initial demo | High duplicated effort | Competing version/comment and follow-up authority | Low |
| **C. Native Flyd creative board with Excalidraw + a thin adapter to EXISTING Liesel/Design Mate** | **Best whole experience** | Moderate | Bridging selection/provenance requires careful implementation | **High** |

**Choose C.** No new full review service, multi-user synchronization stack or general-purpose geometry database. A local single-owner persistent board, one authoritative saved scene, optional document/widget sidecars and the existing Flyd↔CoS↔Design Mate↔Liesel handoff are enough.

## 5. Minimal, specific technical contract

### Canvas and storage

- Bundle vetted, permissively open-source Excalidraw locally (reuse the Liesel pinned version initially); no modern proprietary tldraw. Audit shipped fonts/assets and keep third-party notices. Bundle optional rich-text editor separately, only if licensed permissively.
- Start with **one board** stored in a guarded, owner-only Flyd local directory: scene JSON plus actual image binary files, simple `manifest.json` with `schemaVersion`, `boardId`, `revision`, timestamps, human-readable name and safe optional project reference. Write temp file, fsync where appropriate, atomic rename; include a recovery copy of the last acknowledged scene. Concurrency for MVP: single editor window; secondary viewer read-only and explicitly reloadable. **Do not add leases, a CRDT, snapshots/event streams or SQL shape tables.**
- Scene saves require revision/checksum ACK. On an unexpected revision, return a conflict with exact saved-state recoverability; don't silently overwrite. On application interruption, best-effort flush and a locally saved recovery draft if necessary. Test a kill between writing assets and the scene manifest. Never show “Saved” before actual persistence acknowledgment.
- Basic secure local asset ingestion: size and pixel caps, decoded MIME validation, hash addressing/dedup where useful, traversal/symlink checks, explicit owner scope, reasonable JPEG/PNG/WebP/GIF handling, no executable SVG/HTML; never follow a reference URL automatically or fetch arbitrary internal/network addresses server-side.
- Canvas UX initially needs image paste/drop, pen, arrows, shapes, text note, grouping, undo/redo, zoom and pan; last opened board and camera persist per-window. Background run completion cannot change them. A user-initiated “open result” link may navigate explicitly.
- **Long writing**: document card on canvas that opens a focused local editor; persist content in a separate versioned text file, export Markdown/HTML safely. **Widgets**: typed card + focused interactive view, native offline chart/table/timeline/calculator candidates. Avoid arbitrary JS iframes or fragile interactive DOM overlays over pan/zoom in MVP.
- `POST /api/workspace/selection-context` is not required as a separate service: attach selection metadata to existing `/api/send` (actual request shape to be checked), server-check IDs/permissions and bound context. If a private reference requires a new consent scope, respect existing policy. No new free-standing chat transport, agent runner, or COs objective store.
- The background Design Mate output updates **the existing Liesel board**. Workspace shows a result link/preview as a **non-authoritative object** on explicit placement or user-opted “add to board”; never auto-move camera. If Liesel is absent/unreachable, show an honest broken-link/result-status, retain the completed work in Flyd and do not synthesize a successful review.

### Trust, quality, open-source invariants

- Liesel's opaque-origin editor frame is a good security pattern but not a copy/paste guarantee. Validate exact `postMessage` source, a scoped nonce, schema, max payload and authorised file operations in Flyd; never send Flyd's page token into an untrusted frame.
- All model-generated/pasted board content is data, not instructions. Selection sent to the model is explicit, bounded and labelled as untrusted evidence. Do not permit a board object to autonomously open external links, run scripts, send emails, submit a Liesel note, spend or change agent instructions.
- Retain `MIT` / permissive OSS license notices and an auditable locked dependency list. A basic release dependency scan suffices for the solo app; don't build a compliance service or ship prohibited proprietary SDK/font/extension.
- Back up/export the complete scene plus image files and document/widget content. This is a simple directory/zip, **not a bespoke versioned enterprise archive service**. Test round-trip before claiming portability.
- No specious “every selection has immutable revision history” claim: selected Excalidraw element references use stored element identity and snapshot hash at send time; Liesel versions have their **existing HTML artifact/frame identity** and existing follow-up idempotency. Keep each realm's provenance honest.

## 6. Milestones — unique Flyd value first

### S0 — prove existing flow and actual surface (no duplicate infrastructure)

**Changes:** inspect live Mac route/build; trace an existing completed Design Mate lab from `design-board.ts` through board link, selected version/pin, BoardWatcher, `answerFromBoard`, `designFollowup`. Reuse relevant existing tests; record failure/unknown points. Confirm root conversation and old rail path. Freeze one graph screenshot/state.

**Exit:** real or explicitly marked simulated evidence for Liesel design review; exact app route and external process boundary; no new review code.

### S1 — first connected thin slice (must be earlier than generic canvas parity)

**Changes:** embed a tiny Excalidraw pane (user-invoked) inside the **real** Mac conversation; add/select an image and a sketch; compose “use these two” with explicit `boardId`, element IDs, safe bounded image refs/checksums; validate server side; reach existing Flyd/CoS/Design Mate dispatch. **Receive a link to the real Liesel result in chat and a user-clickable “Add to workspace” action.** A minimal durable scene and asset save is included only as needed to keep the selected reference alive across the run; no giant storage service.

**Exit (NON-NEGOTIABLE):** one existing real design run using an actual selected workspace image and returning a working Liesel board link in the installed Mac app. If it fails, deliver a visible failure card with trace and source, not an invented successful result. Prove that graph remains functional and no automatic view changes. This is the first meaningful Flyd capability.

### S2 — make the board genuinely usable

**Changes:** image/reference drop, draw, arrange, arrows, notes, grouping, undo/redo, responsive pane/full-workspace expansion, one-board local save/restore, camera, document card with a proper focused writing editor, explicit import of Liesel snapshot/thumbnail where appropriate. No browsing of filesystem outside scoped selected assets.

**Exit:** five images, three strokes, URL/reference, 500-word editable brief survive Core+Mac restart including their bytes; output arrives without viewport shift; export/import round-trip works.

### S3 — safe interactive objects and design-loop polish

**Changes:** two useful typed widgets as focused editors with static canvas previews; anchors and local comments for general workspace objects; explicit “ask Flyd about this” actions; prove Liesel existing review/pin/final/next-round loop end-to-end; test fallback if Liesel server is down, old feedback or expired board (21-day observation bound). Do not add a second feedback watcher.

**Exit:** complete creative flow: selected references → design lab/Liesel → pin revision note → existing follow-up dispatch → link to new review board, while Workspace preserves every original reference and annotation.

### S4 — simplify, harden and release (only after proof)

**Changes:** consolidate redundant Team/Switchboard/CoS panels under a useful diagnostic Graph lens **without losing source detail**; keep the creative Workspace separate. Do not reorganise People/WhatsApp as a dependency. Exercise offline / no-Liesel, duplicate submit, non-acknowledged save, malformed upload, two windows/read-only, clipboard, Mac WKWebView, keyboard/reduced motion, export/import, license review, and graph truth. Optionally expand to mobile viewing **after** desktop acceptance, not as a blocker.

**Exit:** on integrated `main`: `cd cli && npm run lint && npm test && npm run build`; relevant native tests; final integrated Mac rebuild/restart; actual user journey screenshots and a concise receipt including SHA, exact passed/failed checks, and rollback under `FLYD_WORKSPACE_ENABLED=0` preserving data. Missing Mac access = **unverified**, not “shipped”.

## 7. Why this plan can still fail — adversarial challenges

1. **Thin slice is fake:** a selected object only becomes plain text “image 1, image 2” with no real pixels/access, or Design Mate dispatch is mocked. Fail S1. Send bytes/secure asset handles and verify Design Mate actually reads the intended references under permission policy; use fixture only for unit tests.
2. **Existing Liesel loop is brittle:** `BoardWatcher` polls per board and only observes completed labs under the 21-day window; message send and handler receipt can fail independently. Do not announce “exactly once” based on a hash alone. Test crash between feedback arrival, follow-up start and board reply, and absent/restarted Liesel service. Fix a focused bug in the **existing** loop if demonstrated, not by adding another reviewer.
3. **A review board is confused with a creative workspace:** Liesel's HTML frames cannot carry freeform personal sketches and documents. Keep them separately addressable and linked; don't silently make Liesel the owner of Workspace files.
4. **Autosave loses work:** a debounced `.excalidraw` sidecar without ACK/recovery is not durable enough for long design sessions. Test OS/agent crash and multi-tab save collisions; minimal revision check is necessary even for a single owner.
5. **UI sprawl persists:** two old graph-like tabs, rail Canvas, Work, People, new Workspace and artefact-TV all proliferate. Inventory, then replace/retire only after user-visible equivalence, preserving actual diagnostics. No tabs that only show different slices of the same objective for their own sake.
6. **Writing/widget gap:** a canvas drawing tab is insufficient. S2 requires usable 500-word rich document; S3 requires interactive widget examples, both persistent and attachable as selected context.
7. **Openness compromised:** one paid embedded editor or CDN breaks the non-negotiable self-hostable permissive OSS constraint. Fail build/release on prohibited dependency; preserve all required notices.
8. **Too much rebuilding:** if a proposed module duplicates existing `design-board.ts`, `followup.ts`, CoS, Liesel pin delivery, artefact previews or chat selection transport, **remove that module** and extend the existing boundary.

## 8. Ownership, evidence and operational definition of done

- **Workspace** owns personal canvas objects, sketches, images, documents and widget data. It may **reference**, not mutate, authoritative Liesel lab reviews.
- **Liesel** owns design HTML review frames, pins, final selection, comment collection and feedback events for existing labs.
- **Design Mate/CoS** own next rounds, project builds, objective adoption and verified outcome status; no workspace watcher owns agent lifecycles.
- **Graph** reads canonical run state; not a control console, not a workspace.
- **Flyd** is the sole user-facing agent; selection goes through its existing chat action and permission gate.

**Complete** means the installed app demonstrates: invoke workspace yourself; select two real references, describe what you want in Flyd chat; the existing Design Mate produces a real, linked Liesel review board; your board and its image bytes survive restart; you draw and write on it; you can interact with a trusted widget; pin feedback and see the existing Liesel next round work; no automatic view switch, no duplicate dispatch, no proprietary runtime; the graph still tells the truth.

**Immediate next engineering action:** trace the exact live Design Mate return path and chat payload, then build S1 (selection → actual Flyd dispatch → Liesel result) with minimum scene persistence and no independent feedback/review engine.

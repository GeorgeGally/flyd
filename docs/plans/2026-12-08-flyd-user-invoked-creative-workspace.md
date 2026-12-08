# Flyd Workspace — persistent, user-invoked creative surface

**Date:** 2026-12-08  
**Status:** R4 adversarial code-validated delivery plan, **not implemented**  
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md` and security/consent rules prevail.  
**Related:** `2026-12-03-flyd-living-intelligence-vision-and-roadmap.md`, `2026-12-03-flyd-bare-chat-first-living-organisation.md`, `2026-11-21-rounds-firstmate-work-canvas.md`.

## R4 — binding adversarial audit and implementation corrections (2026-12-08)

**CONTROLLED DELIVERY CONTRACT:** This R4 section governs implementation. R3 permissive OSS licensing, R2 manual-only view selection and all privacy/safety constraints remain mandatory. Conflicting older design sketches and API examples below are historical, not implementation instructions. Read this section before implementing; it is a deliberately narrow product and release contract, not permission to rewrite every Flyd UI.

### Source facts verified on current GitHub main, not the running Mac

| Source | Actual finding | Binding correction |
|---|---|---|
| Flyd cli/src/conversation-view/page/markup.ts | Main conversation view already contains Team/Pele, Switchboard, CoS and Teams tabs; existing board means routing/coordination. | Build a **single manually invoked Graph or Workspace host** around the current inspector. Do not add a fifth permanent tab or confuse Switchboard with a creative board. |
| Flyd cli/src/conversation-view/page/script-cos-talk.ts | showTab and TABS own the four existing inspector modes. | Extend one navigation state machine; keep existing inspector state through Workspace switches. |
| Flyd cli/src/conversation-view/page/front-markup.ts | Separate older rail has People (/whatsapp), Work (/work under old flag), and a differently named Canvas. | **First prove which route and entry point the installed Mac actually displays.** Map and reconcile old/main surfaces; never implement only in a hidden or obsolete route. People repair is a separate workstream. |
| Flyd cli/src/conversation-view/page/script-session.ts | /api/stream and /api/token have session-token recovery and reload behaviour. | Boards must not live in ephemeral chat sessions. Authenticated workspace ID and durable view state survive token rotation and conversation changes. |
| Flyd cli/src/conversation-view/server.ts | Existing huge route handler includes legacy canvas, asset, chat, graph and Liesel launch plumbing. | Isolate WorkspaceService, storage, asset handler and UI bundle into own modules; minimal server route wiring. Reuse authentication rules, not a second chat transport. |
| Flyd cli/src/conversation-view/semantic.ts | SemanticWorkObject and communication actions already represent work references. | Attach selected board object IDs/revisions to existing chat semantics; do not invent a second conversational runtime. |
| Flyd mac-adapter/Sources/Conversation/ConversationWindow.swift | Actual host is WKWebView; native self-test already exercises PNG paste, Finder drop and navigation. | Extend **real Mac** probes to canvas gestures, file import, keyboard/text focus, iframe mediation and window switching. Browser-only prototypes do not count as proof. |
| Liesel src/whiteboard-frame.js | Excalidraw is an opaque-origin iframe embedded for Mermaid diagrams; autosave debounces about 800ms. | Reuse build/security/SDK lessons, **not** Liesel's diagram-specific editor and timing as a turnkey universal board. |
| Liesel src/whiteboard-store.js | Per-session scene JSON sidecars use serialised atomic replace writes. | Atomic replacement is good; it **does not solve agent/user racing edits**, reliable save ACK, multiple windows, or scene+document+asset transactions. |
| Liesel src/whiteboard-core.js | Saved scene can regenerate when Mermaid source hashes change, with special user-edit preservation rules. | A Flyd creative board is **human-authored canonical state**; NEVER reconvert/redraw it automatically because a reference/source changed. |
| Liesel src/board-page.js and docs/invariants.md | Main Liesel board is HTML review and feedback; Excalidraw is embedded whiteboard capability, not full board host. | Extract low-level reusable code and lessons, not the Liesel HTML review app or process lifecycle. |
| Liesel package.json and THIRD-PARTY-NOTICES.md | Excalidraw 0.18.1, React 18.3.1, bundled Mermaid converter and separately licensed fonts. | Start from known-working Excalidraw version; do not import Mermaid, Tailwind or other review dependencies unless actually needed. Full SBOM and font/asset notice audit mandatory. |

**Unverified**: deployed UI routing, Mac editor behaviour and performance, user gesture/clipboard handling in new frame, concurrent agent edits, offline recovery, production source permissions, entire dependency license closure and actual end-to-end CoS design roundtrip. Never declare shipped on source review alone.

### Product decision — one chat, one diagnostic view, one creative workspace

- Chat is the anchor and the only voice. Graph is a distinct inspectable portrayal of *actual* CoS/team runs; retain Pele, Switchboard as an optional diagnostic lens, and CoS/Teams trace drills.
- Workspace is the user's spatial creative document: image/reference cards, sketches, annotations, text and rich documents, registered widgets, agent result objects. No extra primary tabs for Canvas / Board / Easel / Writing / Widgets.
- **Flyd may alter the work; it may not alter the view.** No automatic mode/board switch, camera movement, selection/typing focus theft, scroll, regrouping or layout shift on agent events. New agent work arrives in a stable staging frame; a quiet count or explicit user-clicked “Go to result” action handles navigation.
- Selection references are explicit object ID + version (and source scope). "These two images" resolves only to objects actually attached/selected by the user, not items guessed from visible pixels or earlier board context.
- Longform writing needs a keyboard-first, distraction-free editor focused from a canvas document card and returning to the same board/camera. It must NOT be a tiny always-live rich-text editor drifting over the Excalidraw zoom transform.
- Widgets start as **typed, non-executable canvas cards** with static preview and a focused interactive inspector/editor on user click. Do not attempt arbitrary HTML/JS widgets on the canvas. Prove spatial overlay correctness and accessibility before ever upgrading to in-place live widgets.

### Single authority: Excalidraw scene + Flyd-owned semantic attachments

R3's “single authoritative composite document” is too vague. Define a versioned WorkspaceDocument with:
1. Workspace record (owner, board ID, optional project, title, schema, revision, access/source scopes).
2. Exact Excalidraw scene plus binary files in a stable, officially supported scene format; preserve element IDs and asset bytes.
3. Flyd-owned metadata keyed to stable scene object IDs (human/agent author, source, objective/run, verification, type-specific document/widget IDs), outside untrusted native element custom fields.
4. First-class rich text document records with independent content revisions and text-range anchors; a canvas card merely references them.
5. Widget records with schema, declared data permissions, independent version, static export representation and honest disconnected/error states.
6. Idempotent **semantic** workspace commands with actor, capability, expected revision and receipt. Do not build a second pointer-move geometry/CRDT implementation.

Persistence must atomically link scene revision and metadata (transaction or staged immutable manifest commit), while asset uploads stage bytes before reference commit. Preserve deletion history for revisioned feedback and consented history. Add source-scoped revocation/erasure and garbage collection that never removes referenced assets. Explicit export/import: native .excalidraw alone is insufficient; a complete Flyd archive must contain scene, actual asset bytes, documents, widgets, provenance and redaction metadata.

**V1 concurrency rule: one active geometry editor per board**, with explicit editor lease and read-only secondary window or handoff. Agent writes are version-checked **semantic commands through the same WorkspaceService**, queued with edits. A stale agent must propose rather than overwrite the latest user document/geometry. No hidden multi-writer syncing, no false CRDT claims. Save UI uses only actual states: Saving, Saved after server durable ACK, Offline draft, Conflict, Read-only, Recoverable. Debounced autosave is not durability. Provide bounded browser/local recovery for unacknowledged changes, deterministic crash-reopen recovery, expected revisions, idempotent retries and a visible lease takeover. Test races with two windows and agent writes before phase signoff.

### Trust boundaries — deliberate, testable

- Native WKWebView top-level navigation policy does not protect every iframe. If reusing Liesel's opaque-origin editor: host validates exact event.source, per-session nonce, message schema/types/size, board owner/revision and allowed operations; child must never hold the host view token. If choosing a trusted same-origin editor instead, justify the choice and prohibit executable untrusted content in its document.
- Links, image metadata, external previews, PDF, Markdown, uploads and agent output are **untrusted data**, not instructions or automatically usable model context. No untrusted same-origin executable iframe, no arbitrary JavaScript widget/HTML/SVG, no SSRF/internal-URL fetch, path traversal, guessed-ID data access, script-capable image or unsafe SVG.
- User/agent authority is distinct. Source-based memory/asset permissions, private board reads by agents, sending external references or reviews, and exports must follow existing Flyd permission/consent policy. Revoked source data must no longer render from cached thumbnails or appear in model context.
- Fully permissive OSS source and shipped dependencies only, no proprietary SDK, runtime CDN, licence key, mandatory vendor sync or telemetry. Preserve MIT/BSD/Apache/ISC notices and review font/OFL conditions; scan the exact built artefact, not merely direct package.json.

### Executable sequence — seven reviewable changes, each with evidence

**W0. Route + host truth.** Inspect actual installed Mac and browser entry points, graph/People/old work routes and panel ownership. Freeze a route map + visual baseline. Test existing graph first; preserve all inspector capabilities. No accidental extra navigation.

**W1. Minimal real Mac editor.** Build a locally bundled Excalidraw-only frame, derived from Liesel security/bundling patterns (not dependent on Liesel service). Demonstrate actual WKWebView paste, drag/drop, pen/arrow, text, zoom/pan, export/restore with assets, explicit opening, and no camera movement on graph updates. If Mac spike fails, compare only permissive open-source alternatives.

**W2. First useful persistent board.** One board, images, reference URL, strokes, notes, grouping, resize, viewport and board restore; dedicated secure WorkspaceStore, media ingestion, save ACK, crash recovery and editor lease. No agent code required. A real user can quit/restart Core and Mac without losing acknowledged work. Build cleanly offline; no hidden Rounds canvas dependency.

**W3. Documents and reviews.** Add document card + full focused rich-text editor; versioned text/selection feedback, safe link cards and source metadata, export/import. Keyboard flow and return-to-canvas state prove a writing space rather than static sticky notes.

**W4. Existing Flyd/CoS collaboration.** Wire selected object/version refs via existing /api/send + semantic model. Add permissioned workspace read/add/propose/comment tools; no parallel scheduler. Stage non-overlapping agent outputs; no camera/focus change. Run one real design loop: five image refs → select two → Flyd requests variants → three versioned results → anchored comment → review routed to right CoS/worker generation → new variant. Preserve previous versions and verification truth.

**W5. Trusted widgets + accurate graph.** Implement only two useful schema-validated widgets, with static canvas preview, focused interaction, offline/error/revoked fallback; maintain deterministic export. Improve Pele graph state/edge truth, Switchboard inspector, verified vs unknown and blocked state, accessible debug traces, no synthetic run animation. Must not interrupt workspace typing.

**W6. Integration, rollback, real release.** Exercise two windows, interrupted save, agent races, disconnected edits, source revoke/erase, malicious uploads, 100 shapes/20 images, long document, actual Mac gestures/keyboard, mobile read-only capability, backup/export/import, offline boot and complete dependency licence scan. Run final-tree lint/tests/build, focused CoS tests, relevant native tests; after merge/pull rerun per AGENTS.md, rebuild/restart installed Core and document screenshots, SHA, commands and exact failures. Feature flag rollback must preserve all stored boards and permit recovery. Installed validation unavailable => not shipped.

**Each step has a rollback and proof receipt**; do not pile up speculative implementation phases without a first useful board. W2 is the first customer-visible release gate; W4 is the first genuine Flyd collaboration gate.

### Adversarial kill tests

- **Wrong host:** the new workspace works in a browser but not the WKWebView or URL actually used on the Mac. W0 and W1 explicitly block further work.
- **Wrong product:** it is only an Excalidraw drawing tab with no direct Flyd selected-object collaboration. W4 is mandatory before declaring full product success.
- **Wrong composition:** embedded rich text/widgets fight zoom, hit testing, click/selection and export. Focused content surfaces solve this until a proven editor overlay exists.
- **Wrong persistence:** Liesel's per-diagram atomic sidecar and 800ms debounce are mistakenly assumed to prevent lost edits or agent races. Inject crashes at each write boundary, retries and lease transfers; assert last ACKed revision and recoverable unacked drafts.
- **Wrong security:** an untrusted iframe inherits host tokens or an agent blindly follows pasted “instructions”. Test hostile HTML/SVG, cross-board IDs, iframe messages and private asset revocation.
- **Wrong licence:** an unreviewed font/extension/renderer creates proprietary restrictions. Generate third-party notices from the actual locked build and fail on UNKNOWN or prohibited licences.
- **Wrong UI:** adding a fifth primary tab or hiding Switchboard destroys the simplicity and diagnostic value. The shell has only Chat + user-invoked Graph or Workspace and preserves known debugging features.
- **Wrong autonomy:** agents refresh/move the canvas on every update or recompose its layout. On arrival, existing camera, selection, focused doc cursor and user edit authority remain byte-for-byte the same.

### Canonical end-to-end acceptance

George opens Flyd (Chat) and invokes Workspace manually, builds a board with five images, reference links, freehand arrows, a 500-word editable brief and a typed widget. Saves and closes, then restores exact scene/assets/zoom/selection after Mac/Core restart. Explicitly selects two references and asks Flyd for three design directions; CoS delivers real versioned result objects without moving his view or stealing his writing focus. He comments on a specific version, and a real scoped follow-up arrives without duplication or lost edits. Switching to Graph shows genuine running, blocked and verified states and inspector evidence; returning preserves board state. Offline, two-window conflict, partial write, source revocation, export/import and licence/no-network tests pass. Only a real installed Mac receipt earns “fully implemented”.

---

## R3 — binding open-source-only decision (2026-12-08)

**This decision supersedes all tldraw-as-candidate and commercial-license-gate language in R2 and the original plan below.** George explicitly requires a **completely open-source, self-hostable workspace without commercial/vendor licensing restrictions**. This is a hard product constraint, not a comparative preference. Do not trial, prototype toward production, purchase, embed, or make runtime fallback depend on the modern tldraw SDK. Do not interpret access to public source as an open-source grant.

### Verified legal and code evidence

- **tldraw SDK:** its official licensing docs state that the SDK is source-available rather than Open Source and requires a valid production license key; production usage/continued updates are license-governed. Disqualified: https://tldraw.dev/community/license ; https://tldraw.dev/faq ; https://github.com/tldraw/tldraw/blob/main/LICENSE.md . Legacy tldraw 1.x MIT status is not approval to rely on today's proprietary SDK.
- **Excalidraw:** upstream project/package uses **MIT**; verified at https://github.com/excalidraw/excalidraw/blob/master/LICENSE and https://www.npmjs.com/package/@excalidraw/excalidraw . It permits commercial use, modification, redistribution and self-hosting without production keys, ongoing fees or vendor approval, **subject to retaining legally required MIT notices**. An open-source licence is not literally free of all obligations.
- **Existing Liesel repo `GeorgeGally/liesel` inspected on current main:** `package.json` pins `@excalidraw/excalidraw@0.18.1`, `@excalidraw/mermaid-to-excalidraw@2.2.2`, React 18 and Mermaid 11.12.1; `src/whiteboard-frame.js` is a self-contained esbuild-bundled Excalidraw editor in an **opaque-origin iframe** with `allow-scripts allow-popups` but **no `allow-same-origin`**, communicating through a strictly mediated host bridge. `src/whiteboard-libraries.js` handles portable `.excalidrawlib` libraries. `docs/invariants.md` records signed event channels, saved Mermaid/whiteboard state and review feedback. `THIRD-PARTY-NOTICES.md` records MIT dependencies and independently licensed fonts, including SIL OFL 1.1. This is a proven internal integration pattern, **not proof** that Liesel already has a universal creative workspace, rich documents or arbitrary widget shapes.
- **Writing editor:** `@tiptap/core` is MIT (https://www.npmjs.com/package/@tiptap/core). Use only individually audited permissively licensed extensions. Exclude Tiptap Cloud / proprietary or paid components, and evaluate alternatives such as ProseMirror under their exact licences if needed.

### Binding licence policy — all runtime and shipped assets

1. **Allowed without additional product approval:** OSI-approved *permissive* licences that permit commercial use, modification, sublicensing/redistribution, self-hosting, unmetered use and continued operation without keys or vendor accounts: MIT, BSD-2-Clause/BSD-3-Clause, Apache-2.0, ISC, and compatible equivalents after checking precise terms. Retain notices/attributions, respect patents and trademarks. **Do not claim "zero restrictions"; instead guarantee no usage, revenue, seat, production, hosted-service, or commercial limitations.**
2. **Review separately before inclusion:** OFL-licensed fonts, other permissive asset licences and their reservation/redistribution terms, and copyleft dependencies. Prefer freely redistributable local fonts; do not block open-source OFL merely because its notices/name requirements differ from MIT. Incompatible packaging or distribution obligations → replace. Any GPL/AGPL/LGPL or network-copyleft dependency requires explicit legal/architecture evaluation, **not automatic inclusion**, since Flyd's intended distribution form matters.
3. **Prohibited for this workspace:** source-available-but-proprietary SDKs (modern tldraw), non-commercial / research-only licences, Commons Clause, BSL/SSPL, restricted field-of-use, obligatory telemetry, production watermark keys, time-limited free tiers, paid-only editor extensions, vendor-hosted authorisation/sync, and asset delivery from third-party CDN as an operational requirement.
4. **Verify the complete shipped dependency closure:** exact versions, transitive packages, fonts/icons, export tools, worker/wrapper code, widget runtimes, extensions, sample asset licenses and build output. Produce SBOM, SPDX IDs, source LICENSE files, THIRD-PARTY-NOTICES, licence policy allowlist/denylist, and CI checks for changed dependencies. A tool reporting `UNKNOWN` or dual licensing must be resolved before release; don't fabricate licence approval.
5. **No vendor lock-in in persistence:** boards/objects/media stay on a Flyd-controlled local service; export/import canonical, versioned `.excalidraw` scene JSON, referenced binary assets and a Flyd metadata/review manifest. Test export→import without a proprietary service, internet access, account or licence server. A user's content is not converted into a tldraw-only format.

### R3 engineering choice

**Preferred spatial editor: Excalidraw, reused from Liesel, not copied blindly.**

- **Reuse/adapt from Liesel:** `src/whiteboard-frame.js` integration patterns (build/asset bundling, Excalidraw state and interface, opaque-origin sandbox, carefully authenticated `postMessage`), `src/whiteboard-libraries.js`, SVG/font asset decisions, secure host bridge, annotated review/provenance and persistence lessons in `docs/invariants.md`. **Do not couple Flyd to a running Liesel process, private board state, or live HTTP endpoints.** If code can be extracted cleanly, add an explicitly versioned, permissively licensed shared package; otherwise copy/adapt the minimum code with correct attribution and independent tests. Keep Liesel and Flyd release cycles isolated.
- **Board engine authority:** use Excalidraw's native scene model, supported scene update/export hooks and assets. Persist editor scene and Flyd-owned object/document/widget descriptors as an explicit **composite workspace document** with one authoritative save coordinator; do not force unsupported widgets into fake Excalidraw shapes or introduce a second shape engine. For rich documents and widgets, use anchored overlay objects or separate focus surfaces with stable geometry and versioned semantic content. Implement bidirectional updates and a deterministic export fallback; test drag, pan, zoom, resize, selection, hit-testing and keyboard focus with a real prototype.
- **Licencing and reuse aren't the only gates:** the technical spike must prove canvas + image pasting + pen + longform text editor focus + widget overlay + direct programmatic inserts + exact saved-state restoration on Mac WKWebView. If Excalidraw's plugin/overlay model fails, **prefer a different truly permissive canvas implementation**, not tldraw or a proprietary escape hatch. The constraint outranks the engine preference.
- **SDK security:** reuse the opaque-origin sandbox boundary from Liesel, but do not transplant a privileged bridge unreviewed. If Flyd supports rich text/interactive widgets, each receives minimum capabilities via host-validated actions, no arbitrary server token in frame JS, no untrusted HTML execution. Keep bundled fonts/images local for offline mode.

### R3 implementation patch to controlling R2 milestones

**Milestone A:** replace the "tldraw vs OSS candidate" licensing spike with an **Excalidraw-in-Flyd/Liesel-reuse spike**. Inventory & licence-check exact reused code and dependencies, extract an isolated build, prove editor save/restore (including images and sketches) and no reliance on Liesel server. Then ship the user-invoked persistent board. Prevent tldraw from entering `package.json`, lockfiles or bundle.

**Milestone B:** use Liesel's proven review anchoring/event-delivery lessons and existing Flyd CoS channels. Excalidraw native scene IDs and explicit asset IDs become stable user selection refs. New agent objects are inserted via the **same scene document authority**; existing-user-object changes remain version-gated proposals. No automatic camera or tab changes.

**Milestone C:** evaluate `@tiptap/core` (MIT) as an **optional document object editor**, check every shipped extension. Widgets should be locally implemented using licence-audited OSS chart/table tools and schema-driven permissions. Portability/export, keyboard use and offline operation must cover documents/widgets even when the canvas scene only contains their placement references.

**Milestone D:** add licensing/SBOM verification to build and release gates, with **offline clean install + package scan + export/import** proving the product works with no tldraw, no proprietary service, no licence key and no vendor-dependent resources. Continue to require real Mac installed tests and graph integrity evidence.

### R3 stop criteria and explicit correction to original alternatives

- **Stop** if the dependency tree contains a prohibited licence, if a noncommercial/paid extension is needed for an essential interaction, or if offline canvas boot depends on a third-party asset host. Replace that component before shipping.
- **Stop** if Excalidraw cannot support a high-quality combined editor without brittle overlay hacks; compare only alternatives passing the same permissive licence gate.
- Older text below that says "**tldraw as recommended**", "**subject to commercial licensing**", "**@tldraw/sync**", or presents tldraw as a production candidate is **historical/overridden** and must not direct implementation. Use the Excalidraw native scene model and its supported persistence mechanisms instead. No automated tldraw package installation during implementation.

---

## R2 — adversarial code re-audit and binding corrections (2026-12-08)

**This section supersedes conflicting choices later in this plan.** The first plan over-designed the backend, assumed the right-hand surface was blank, and deferred a useful board too far into delivery. R2 is deliberately a product-cutover contract, not a second roadmap.

### Verified file-level findings

| Observed source | Reality | Required change |
|---|---|---|
| `cli/src/conversation-view/page/markup.ts` | The **actual** `/` page already has Team, Switchboard, Chief of Staff and Teams tabs in `#org-tree`; the layout is a three-column grid, with the right side already claiming substantial width. | Do **not** bolt a fifth always-on tab onto this four-tab inspector. Design a single right-hand **surface host** with top-level Graph / Workspace modes, and retain existing debugging views as drill-downs inside Graph until consolidated. |
| `cli/src/conversation-view/page/chat-style.ts` | Fixed desktop grid `76px 2fr 3fr`; graph and switchboard have height-specific assumptions, and there is motion even for repeated visual redraws. | Make width/resizing/focus/restoration an explicit host concern; isolate editor CSS; pause hidden editors; honor reduced motion; do not let graph redraw disturb a board. |
| `cli/src/conversation-view/page/script-cos-talk.ts` | Existing four-tab state and graph/board logic includes `TABS`; “board” there means **Switchboard** (a work-routing visual), not a creative board. | Rename internal and visible semantics to avoid collisions: `CoordinationSwitchboard` vs `CreativeBoard`. Keep compact COS/Teams trace inspection as graph inspector, not parallel primary products. |
| `cli/src/conversation-view/server.ts` | Existing `/api/stream` SSE, `/api/send`, `/api/switchboard`, `/work`, `/api/work/*` and routes for `/whatsapp`. Server is already large and a central owner. | Workspace API handlers move into a dedicated service/router module with minimal route wiring. Never add a second conversation transport. Test auth/capability boundaries independently. |
| `cli/src/conversation-view/page/front-markup.ts` | **People** rail item is an `/whatsapp` link; old **Work** points to `/work` only with the legacy flag. | User-reported People failure is a WhatsApp/product affordance diagnosis, not “agent roster”. Audit it separately, without declaring a personnel graph broken. Work should no longer mean the old screenshot gallery. |
| `cli/src/conversation-view/page/script-show.ts` | Existing Artefacts TV can embed preview iframes with `sandbox="allow-scripts allow-same-origin allow-forms allow-popups"`. | **Security hard gate:** no transplant of this preview strategy into workspace. For untrusted content, do not combine same-origin and allow-scripts; serve static safe previews or isolate under a separate opaque origin with strict CSP and zero privileged bridge. Audit existing source/origin trust. |
| `cli/src/conversation-view/work-canvas.ts` + `workshop.ts` | Former is a gated static/read-only Rounds screenshot projection; latter discovers Lavish review boards and deliverables. | Treat these as *ingest sources* with provenance and safe media extraction, not editors or storage authorities. Explicit imports; legacy paths survive until acceptance. |
| `cli/src/conversation-view/semantic.ts` and `communication.ts` | Existing semantic objects and communication intent machinery already distinguish work meaning from inline manifestation. | **Extend existing typed object references** for selected board items and result links; avoid inventing a second model-decision or UI-intent router. |
| `cli/src/work/database.ts` | Work index is its own WAL-enabled SQLite registry for repositories/activity/todos, not a blank universal workspace database. | Prefer a separate workspace store to prevent accidental lifecycle coupling; reuse WAL/test guards and migration discipline, not its task schema. |
| `cli/src/conversation-view/page/markup.ts` and `server.ts` | Graph is not a generic iframe or external microapp: Pele already renders canonical organisation state and routes exist. | Preserve actual graph paths and data; make graph a first-class user-invoked diagnostic view, test with real delegation/reconnect before optimising visual spectacle. |

**Evidence scope:** these conclusions are based on the GitHub default-branch source read in this pass, not a running Mac, live auth tokens, or user-specific local data. Installed runtime, performance, end-user People failure and production licensing are **unverified** until acceptance.

### Product decision — one shell, two user-owned modes, one work object model

- **Chat stays anchored.** A small button/shortcut opens **Graph** (monitor/debug) or **Workspace** (create/think); close folds the whole right surface. Do not introduce separate “Board”, “Canvas”, “Document”, “Widgets”, “Easel”, “People” and “Graph” chrome as peers. A board is a *document* with different object types and ways to focus, not seven apps.
- **Graph subviews are diagnostics, not products.** Team/Pele is the primary visual; Switchboard is an optional routing lens; COS/Teams trace accessible in the inspector. No misleading “board” label for Switchboard. Preserve useful debug details, links and trust distinctions. Run a real bug triage for user-reported graph failures before redesigning.
- **Workspace board is intentional and stable.** Flyd can quietly create a board or prepare outputs in the background, but opening a board, switching modes, selecting an object and framing a viewport always require an explicit user action. A workspace can be pinned to a project; conversation switching cannot silently replace it.
- **Everything is an addressable object.** Images, bookmarks/references, sketches, groups, document blocks, widgets, and agent deliverables carry object ID + revision + owner + source/provenance. “This sketch” becomes a stable referenced selection in the existing chat message flow; invisible content is never guessed from view state.
- **Spatial canvas should not imprison writing.** Longform documents need a distraction-free, keyboard-first focus/editor mode *for that document*, without replacing the board, and come back to the same spatial position. Documents should have semantic text operations and selection/range anchors; do not merely put a tiny contenteditable iframe into each object. Workspace layout (geometry) and document content are distinct authorities with linked revisions.
- **Widgets are typed tools, not miniature unrestricted websites.** Ship useful native chart/table and calculator/timeline widgets in a registry after persistence; each widget declares schema, permissions, data freshness, error states and exports a static fallback. No free-form executable web iframe as the default.

### R2 architectural correction — don't build an infinite-canvas engine beside an infinite-canvas engine

The original plan proposed an entire server-side `WorkspaceOp` geometry ledger, generic `CanvasObject` model, revision stream and custom concurrency scheme before choosing an editor. That is **too much** and can fight an editor SDK's own store, undo stack, migrations and sync. For Excalidraw, use the library's supported scene/API export and update mechanisms, rather than constructing a second realtime geometry engine. Do not imply that a proprietary tldraw sync service is needed.

**Choose one canonical editor format per board**, persisted by a Flyd-owned, authenticated adapter; **Flyd owns cross-object semantic identity and agent contracts**, not pixel-level redraw operations. The board's domain envelope is:
```ts
type WorkspaceDocument = {
  id: string; ownerId: string; projectRef?: string; title: string;
  editor: "excalidraw" | "permissive-oss-alternative";
  editorSchemaVersion: string; revision: string;
  sourceScopes: string[]; updatedAt: string;
};
type WorkspaceObjectRef = {
  boardId: string; objectId: string; objectRevision: string;
  sourceId?: string; objectiveId?: string; runId?: string;
  assetIds?: string[];
};
type WorkspaceAgentOperation =
  | { opId: string; kind: "add"; boardId: string; expectedBoardRevision?: string; items: TypedWorkspaceItem[] }
  | { opId: string; kind: "propose_edit"; target: WorkspaceObjectRef; proposedChange: unknown }
  | { opId: string; kind: "comment"; target: WorkspaceObjectRef; text: string };
```
These are **interface examples**, not ready-to-merge TypeScript. The chosen SDK may have its own ids and persistence records; the adapter must preserve mapping, migrations, versions, provenance and exports without pretending generic shapes can round-trip every feature. Keep the actor/permissions layer outside editor shape props. A conflict-sensitive agent update checks exact object revision; no implicit overwrite.

For v1 single-user/single-editor, favor **local-first, durable snapshots+supported change stream**, with write acknowledgment and crash recovery, rather than prematurely adding distributed real-time transport. If concurrent Mac + browser sessions and agent writes require true live collaboration, use the selected editor's supported sync protocol and integrate server-side agent changes through the *same authority*; do not have server SQL updates race against an independent local editor. Offline writes must display `Saved locally / Syncing / Saved / Conflict` truthfully and survive quit/restart. Review if a separate durable local draft journal is needed for browser-process crash before server ack; never claim durable success prematurely.

### Engine choice is a product risk, not a trivial npm install

The official tldraw SDK requires licensing for production; verify the precise hobby/trial/commercial entitlement and permitted deployment before distribution: https://tldraw.dev/community/license and https://tldraw.dev/sdk-features/license-key . **No unlicensed production enablement.** Official tldraw persistence and sync are tested separately from Mac WKWebView, offline behavior, SVG/asset handling, long-form editor embedding and overall footprint.

Compare at least **two viable candidates** on a real spike, not just feature checklists: tldraw, an appropriately licensed OSS engine such as Excalidraw if its embedding model fits, and optionally a thin architecture with a specialised native editor. Require: Mac WKWebView, offline durability, user handwriting, rich text overlay, custom typed objects, asset ingestion, programmatic agent inserts, stable zoom, keyboard accessibility, production licence and ability to export. Write the measured disqualifiers. If neither supports reliably edited embedded documents, use a focused document editor opened from the board, not a half-working text shape.

### Ship a usable vertical slice first — reordered binding milestones

**Milestone A — a real workspace, immediately (no agent system required):**
1. Audit existing current-screen tab ownership and engine; run short license/SDK spike with a frozen test board. Confirm output bundle loads in WKWebView. Choose the engine.
2. Build **one durable board** behind `FLYD_WORKSPACE_ENABLED`; manual Open/Close Workspace, simple splitter and last-view restoration. Paste/drop a photo, place a link reference, draw an arrow/pen stroke, write a note, move and group. Save/restore after both browser refresh and actual Core restart. Capture data loss and no-auto-switch probes.
3. Validate on installed Mac and browser **before adding multiple boards, custom widget framework or agent tools**. Once this works, expand to board picker, export/import, backups and durable assets. "Working editor" means user's hand and keyboard, not a static screenshot.

**Milestone B — make it an actual Flyd collaboration:**
1. Wire selected object refs as explicit attachments in `/api/send` / semantic objects, with safe excerpts and permissions; never paste the full board into every LLM context.
2. Add typed, idempotent agent `add` and versioned `propose_edit` actions through existing COS/FirstMate/design boundaries. Agent output goes to a non-overlapping staging frame; no camera moves, view switching, focus theft or silent geometry shifts.
3. Complete **one real** design review loop in the installed app: 5 images → select 2 → request 3 variants → variants appear → select 1 → comment anchored to exact version → revision appears; checker statuses stay honest. Require screenshots, trace IDs and restart recovery.

**Milestone C — depth, not another navigation system:**
1. A substantial rich document within a board, opening as distraction-free editor and returning without spatial drift; text-range feedback. Safe PDF/asset import.
2. Native registered widgets (interactive chart, table, timeline, calculator), permissioned data reads and static/offline/denied fallbacks. No arbitrary scripted widget preview.
3. Polish drawing, keyboard flows, accessibility, tablet stylus, large-board performance and source revocation. Mobile read/comment first.
4. Only then rationalise old Rounds `/work`, redundant inspector tabs, Artefacts TV and existing review board sources after verifying nothing valuable is lost.

**Milestone D — release gate and high-trust diagnostics:**
- For Graph, show real CoS objective → run → team mapping, accepted vs claimed vs unverified completion, blocked reason, retry, last verified source timestamp, links and compact source-aware timeline. Source-state transition tests; no “alive” fiction.
- Real two-window scenario, interrupted writes, deliberate stale-version edit, running worker completion while user writes, offline→online recovery, source revocation, Mac WKWebView visual test and content-security tests. Validate production license in the actual package.
- Mandatory receipt on merged/pulled `main`: lint, focused/full tests, build, native smoke, installed Core restart, the exact commands/results/commit, screenshot evidence and rollback. Unavailable installed device means **unverified**, not shipped.

### Anti-complexity budget and ruthless cut list

The intended default picture is **one chat + at most one invoked side surface**; when closed there are no extra idle cards, four simultaneous tabs or agent avatars. All potentially duplicative screens must justify themselves with a user journey that cannot be solved by the existing graph, a workspace object or an inline chat card.

**Cut from MVP:** cross-device real-time cursors, agent-avatar animations, autonomous view switching, miniature Figma feature parity, rich HTML execution, unrestricted widget scripting, new inference model for choosing layout, separate doc/board/canvas navigation apps, rebuilding source provenance, independent agent scheduler, background LLM auto-layout, speculative full “People” roster redesign.

**Experience checks that cannot be replaced by unit tests:**
- Ten-second glance: user can identify what matters and whether a decision is needed without opening logs.
- Zero-interruption work: remain in a selected zoom/object while three agent outputs arrive.
- Creative flow: paste→annotate→write→ask Flyd→receive variants→comment on one, with no wrong-object references.
- Silence test: on idle, graph stays truthful and workspace stays put; no automatic panels.
- Resilience: pull/rebuild/restart does not make a board vanish; crash between local edit and server ack reports sync state accurately.
- Portability: export then import a board with images, strokes, text, comments and provenance; report unsupported objects rather than silently discarding them.
- Safety: mixed untrusted uploads and source-revoked assets never execute scripts or reveal data through a guessed URL.
- Reversibility: disable the new workspace flag without deleting stored boards or breaking chat/graph; enable and recover unchanged.

### Two-pass adversarial review of this R2 decision

**Pass 1 — architectural failure modes.** A board that becomes a general-purpose filesystem or agent control plane is unsafe; the same model adding arbitrary HTML and changing files behind the view is a privilege escalation. Fix with typed board objects, separate asset auth and scoped agent APIs. A generic SQL shape schema that mirrors every SDK property is an expensive dual authority. Fix with one editor-native document store and small Flyd semantic/provenance envelope.

**Pass 2 — product failure modes.** An endless collection of tabs makes Flyd feel like work again, while an automatically changing view breaks trust. Fix with explicit view control and a stable, user-owned camera. A plan with ten phases but no usable board is operationally identical to no implementation. Fix with Milestone A release **before** CoS automation, widget system or elaborate sync. The strongest expert objection is Excalidraw's fit for embedded rich text/widgets and React/WebView weight; if the spike fails, the portable board envelope and test journey permit a **permissive open-source** alternative without rewriting Flyd's product identity.

**Decision:** Milestones A→D are the controlling delivery order. Original Phases 0–6 below remain a reference checklist, but cannot delay early Milestone A, add extra shell navigation or force a second geometry authority. Source claims do not equal actual installed runtime acceptance.

---

## Outcome / user intent

George wants **two distinct visual capabilities alongside the simple Flyd conversation**:

1. **Agent graph / diagnostic visualisation**: keep the existing Pele organisation graph (and distinguish the Switchboard visual and the WhatsApp-labelled People destination), improve the truth and clarity of actual Flyd → CoS → team runs, dependencies, errors, handoffs, verification, provenance and debugging. **Do not remove or replace this with a canvas.**
2. **A real workspace**: manually opened, persistent, freeform and editable. One spatial surface accommodates an easel-like idea board, images, reference links, moodboards, drawing, handwriting, annotations, documents/writing and interactive widgets. Users and authorised Flyd agents can add and iterate on the same objects. This is **not** the graph, the People view, the old read-only Rounds viewer, or an auto-rotating generative UI.

**Non-negotiable correction (2026-12-08):** Flyd never automatically changes the chosen right-hand view when a task, message or agent state changes. User explicitly chooses Graph or Workspace, opens a board/doc or closes the pane; mode, board, viewport and scroll remain stable until explicitly changed. Flyd may offer a quiet, actionable “Open board” link or unobtrusive new-content count; only an explicit user request can switch views. A natural-language “open the board” is an explicit request. Agent writes do **not** pan, zoom, steal focus or reorder the user's layout.

North star: George drops references, sketches around them, writes a brief, tells Flyd “combine the typography from these two and the layout of that one”, receives three sourced variants on the same board, comments on one selection, and watches the specialist team's revisions arrive without losing his place. At any moment he can switch to the graph to debug why work is blocked, then return to the same canvas and selection.

## Observed baseline — evidence vs unknown

Examined GitHub default branch on 2026-12-08 (not the installed Mac or uncommitted local code):

- `cli/src/conversation-view/organisation.ts`, `server.ts`, `cli/package.json`, Dec 3 capability matrix: Pele-based graph and canonical CoS projection already exist; package pins `pele@1.9.1`. Matrix says graph shipped but Mac UX remains unverified. Do not claim the graph is perfect.
- `cli/src/conversation-view/work-canvas.ts`: `FLYD_WORK_CANVAS=1` gates a read-only projection of bounded FirstMate task screenshots; index explicitly exposes empty pages/comments/edits, `previews:false`, `complete:false`. `server.ts` serves separate `/work` and `/api/work/*` GET-only routes; compiled Rounds bundle is built via `cli/scripts/build-work-canvas.mjs`. **This is not the requested workspace**; maintain it only as a legacy import/compatibility path if useful.
- `cli/src/conversation-view/workshop.ts`: existing read-only work/deliverable presentation; inspect and reuse provenance/media handling where appropriate.
- `cli/src/conversation-view/page/rail-markup.ts`, chat script and view documentation: current conversation remains home; `/more` retains older rail pages. Do not add another permanent dashboard.
- `AGENTS.md`: TypeScript Core owns intelligence, Mac Swift adapter hosts UI; Rails retired; merge/pull requires post-integration tests and installed Mac acceptance.
- The user reports People broken and two graph-like views only “okay-ish”. **People is the `/whatsapp` rail destination, not an agent/personnel graph** (`cli/src/conversation-view/page/front-markup.ts`, `server.ts`). The two relevant graph-like views are **Team (Pele)** and **Switchboard**; they have different semantics and must not be confused with creative boards. **No claim of working UI or deploy is made without installed screenshots/traces.**

### Three approaches and selection

| Approach | Impact | Effort | Risk | Reversibility | Decision |
|---|---|---|---|---|---|
| Keep extending read-only Rounds `/work` | Low for mixed media / creation | Moderate | High architecture mismatch | High | Reject as workspace engine |
| Custom SVG/Canvas spatial engine | Potentially high | Very high | High drawing, selection, media, performance, accessibility complexity | Low | Reject |
| Established editor engine with Flyd-owned durable document and object APIs | High | Moderate-high | Manageable with hard gates | High if domain model portable | **Choose, subject to licence/SDK spike** |
| Unusual alternative: a set of isolated document apps embedded in a portal | Good per-format depth | Moderate | High fragmentation of selection/agent edits/context | Moderate | Keep only as specialised object editors |

**Recommended engine (R3):** Excalidraw from Liesel's proven open-source integration, after a Mac-embedded composite board prototype and full licence audit. Use only permissive open-source libraries and self-hosted assets; modern tldraw is disqualified. Compare another permissive engine only if Excalidraw fails the interaction spike. Flyd's portable board and content references must survive editor version upgrades.

Primary documentation: https://tldraw.dev/community/license ; https://tldraw.dev/sdk-features/persistence ; https://tldraw.dev/sdk-features/shapes ; https://tldraw.dev/sdk-features/assets .

## UX contract

- Default Flyd remains simple chat. An explicit Workspace/Graph switch (keyboard-accessible) opens a **right pane**, resizable and collapsible; each mode can expand to a large workspace, preserving chat via return affordance. Avoid permanently visible tab chrome where no pane is open.
- The **graph** is an independent diagnostic mode (existing Pele). Show canonical objective/run identity, team, state, last meaningful event, evidence, blocked reason, dependency, verification grade and freshness; no fake rosters or animations. A drill-down inspector is read-only; debug metadata must not leak private prompts, secrets or other projects. Evaluate the two existing graph paths and People before consolidating duplicates; preserve existing useful behaviours.
- The **workspace** opens to the last active board; explicit picker creates/opens/renames/archives boards. Supports one canvas with optional pages/frames, not a mandatory separate UI for “board”, “canvas” and “writing”. A board can hold a full-page rich text document and an embedded interactive widget without changing modes.
- Objects (v1): text note, rich-text document, image, bounded link/bookmark preview, pen strokes, arrow/connector, basic shapes, group/frame, external file/PDF as safe attachment/preview (no arbitrary executable document); versioned agent-result object. v2: trusted/sandboxed interactive widgets (chart, table, timeline, calculator) with explicit declared data capabilities and fallbacks. Video preview only after security review; unsupported formats show link/attachment.
- Drag-and-drop files and clipboard paste; multi-select, pan, zoom, undo/redo, alignment, grouping, keyboard shortcuts, accessible object list, focus outlines and reduced motion. Pen and touch/stylus interactions must not break text selection.
- Agent-created work arrives at **stable deterministic placement** in a designated new-output area / named frame or at coordinates approved by the board policy. It cannot cover user objects, move the camera, change the current editor, silently rearrange elements, or overwrite user edits. Small nonintrusive “3 new items” indicator.
- Spatial context in chat: selected object(s) can be attached to a Flyd turn by stable IDs+versions; “this”/“these” resolves explicitly supplied selection only, never guesses from viewport. Responses can carry “Open on board” without switching automatically. Comment anchored to object, coordinates/range and immutable version.
- Styling: editorial, quiet, restrained. No generic SaaS dashboard, decorative graph physics, focus-stealing animation or full-screen modal cascade. The editor should feel instantaneous. Mobile: chat primary; board preview/open and basic annotation only for v1; do not pretend full desktop interaction parity.

## Canonical architecture and data model

```text
chat / voice / explicit workspace commands
          |                user view state (local, non-authoritative)
          +----> TypeScript Core authenticated API  <---- workspace pane / editor
                    |                                    |
              WorkspaceService                 Graph: existing Pele
          (access, revisions, ops, assets)       (read-only CoS projection)
                    |
         durable SQLite records + content-addressed assets
                    |
       explicit authorised agent tools/CoS adapters
              FirstMate / Design Mate / Librarian
```

Separate **board content state** from **personal presentation state**:
- Server-authoritative `Workspace` / `Board` (id, owner/tenant, title, projectRef optional, created/updated timestamps, rev, archive, schemaVersion, access scope), `CanvasObject` (id, boardId, type, geometry, contentRef or validated payload, zIndex, parent/frame, createdBy actor, source objective/run, assetRefs, schemaVersion, rev, deletedAt), `Asset` (content hash, MIME, size, dimensions, owner, encrypted/local store locator, derived preview, source/provenance), `WorkspaceOp` (idempotency key, board rev, actor, operation, timestamp, target IDs, before/after audit reference), and `ReviewAnchor` (object id, exact object revision, text range/point, user-authored feedback, linked run). Do not expose filesystem paths in client IDs.
- **One authoritative editor document store**, not two competing geometry/operation systems. For Excalidraw, persist its schema-versioned scene and asset records through a secured server adapter; metadata, asset registry, provenance and review receipts are Flyd-owned sidecars linked by stable IDs. Only add Flyd-level durable, idempotent commands for **meaningful product operations** (insert asset, attach output, user review), not a parallel reimplementation of all pointer/geometry edits. Follow the selected engine's supported sync/conflict model; use its official sync primitives if multi-client collaboration becomes necessary. Require periodic snapshots, schema migrations, source-scoped tombstones/retention, explicit export/import and corruption recovery. Browser caches can speed editing but are never the only durable copy. Browser cache permitted for optimistic rendering only.
- Use SQLite via existing `better-sqlite3` and inspect patterns under `cli/src/work/database.ts`, but **do not put canvas documents into `work-index.sqlite` without proving this is the correct lifecycle/security boundary**. Prefer a dedicated workspace database and asset root under Flyd's guarded local data directory, with explicit backup, quota, migration, consent and erasure ownership. No Rails, no new always-on external database, no unapproved cloud sync.
- Stable object IDs, board schema/revisions and source metadata, idempotent **agent commands**. Use SDK-native client document operations and sync where possible; apply conditional version checks for agent changes to *existing* user objects. Enforce owner/project scope on every operation and media access. Conflicts produce a visible review/proposal state; **never last-writer-wins over user-authored changes**.
- Assets: hash incoming bytes server-side; check MIME by magic/decoder, size and dimensions; reject SVG/HTML/script as direct renderable content unless sanitised and isolated; thumbnail generation bounded, EXIF/GPS metadata stripping policy, quota + duplicate dedupe, path traversal/symlink protection, secure attachment provenance. Reuse safe media patterns in `work-canvas.ts` and `workshop.ts` but do not confuse a discovered screenshot with an editable durable object.
- Events: board snapshot with cursor/watermark + ordered, authenticated, replayable change feed. Reconnect from durable rev; if gap, fetch snapshot. Optimistic local edits rollback/reconcile on error; never lose an edit silently. Two tabs must agree after reconnect.
- Editor adapter maps canonical objects to SDK-specific records, preserving unknown object types as read-only portable placeholders; migrations must round-trip. Prefer a static independent frontend bundle to introducing React across Flyd Core if tldraw selected.
- Embed rich text editor inside dedicated document object/editor surface; support intentional selection-level edits and text-version conflict checks. Avoid having both rich text engine and spatial canvas independently save conflicting versions of the same object.
- Widgets: not raw model HTML in a privileged iframe. Registry of reviewed widget types + JSON schemas, deterministic renderers, explicit read capabilities, no network/FS by default. If arbitrary HTML previews are later allowed, sandbox opaque origin without token bridge; CSP and adversarial tests. Avoid live arbitrary JavaScript generation as initial MVP.
- Provenance links to CoS objective/domain run and artifact revision are **pointers**, not duplicate run records or authorisation. Board rendering does not wake agents or mark objective success. Source access revocation must propagate to objects/assets/previews and exports.

## Explicit API / tool contract (names provisional; verify existing conventions first)

- `GET /api/workspaces`; `POST /api/workspaces`; `GET /api/workspaces/:id` board metadata.
- `GET /api/workspaces/:id/snapshot?cursor=`; `GET /api/workspaces/:id/events?after=` authenticated ordered change feed.
- `POST /api/workspaces/:id/ops` with `baseRevision`, unique `opId`, bounded validated `ops` array; conditional conflict handling and immutable receipt.
- `POST /api/workspaces/assets` streaming bounded upload; `GET /api/workspaces/assets/:id` authorised bytes/thumbnail with secure content headers; prevent sniffing / arbitrary iframe execution.
- `POST /api/workspaces/:id/reviews` and `GET .../reviews` for exact version anchors and user notes; an **explicit** “Send to Flyd” action sends the comment through existing conversation/run authority.
- `POST /api/workspaces/:id/export` or `GET` download, and verified import/recovery endpoints, subject to owner scope.
- Agent tools: `workspace_list`, `workspace_read`, `workspace_add_objects`, `workspace_propose_update`, `workspace_attach_asset`, `workspace_comment`; every tool validates actor scope, board IDs, object versions and capability boundaries. Agent updates to existing user objects require proposal/review or explicit authorised edit scope; no silently executing arbitrary mutation from pasted board text.
- Chat interaction: explicit `open_workspace`, `open_graph`, `focus_board_object` intents surfaced as UI actions, not runtime code that forces navigation on background events.

## Delivery sequence, concrete code touchpoints, acceptance gates

### Phase 0 — live inventory and acceptance baseline (required before UI coding)
- Inspect `cli/src/conversation-view/page/*`, `server.ts`, `organisation.ts`, two graph variants and People, `work-canvas.ts`, `workshop.ts`, `cli/src/work/database.ts`, chat actions/semantic objects, Mac WKWebView host, mobile route/capability separation, and FirstMate/DesignMate artifact bridge. Map exactly which view runs at `/`, `/more`, `/work` and in the installed app.
- Record screenshots/video and trace for one real graph run and one image result; distinguish code, served assets and installed runtime. Diagnose broken People independently; no scope creep into rewriting profile/memory.
- Define UI smoke harness for Mac embedded WebView and a browser, baseline keyboard/clipboard/file-drop support; note unknowns honestly.
**Gate:** source-to-screen map, regression baseline, security boundary and demonstrable graph state.

### Phase 1 — editor/license spike and portable schema
- Timebox an Excalidraw/Liesel reuse spike: inspect existing whiteboard bundle and licences, embed canvas into Flyd's own host, test images, drawings, document/widget overlay placeholders, Mac WKWebView pointer/clipboard, export/import, size, full scene round-trip, stylus/touch and offline boot. Compare only permissive open-source alternatives if necessary.
- Select engine with written matrix: drawing quality, custom shapes, Mac fit, accessibility, persistence interoperability, bundle weight, maintained status, licence, offline runtime, risk. If tldraw licence is unacceptable, use best viable alternative rather than blocking the product or using unlicensed production code.
- Implement domain schema + migration fixtures and asset threat model before editor-specific data writes.
**Gate:** fully permissive OSS dependency tree with verified notices, working Excalidraw-based isolated spike, canonical JSON ↔ renderer round-trip, no vendor key/server/CDN.

### Phase 2 — durable Core workspace and secure assets
- New `cli/src/workspace/` service (types/schema, store, migrations, revisions, assets, auth, events, tools). Add `conversation-view` routes as thin adapters; use the existing authentication and guard against cross-tenant/project reads. Start local single-user, but enforce owner identity from day one.
- Atomic conditional operations and audit log; backups, crash recovery, export/import; chunked/bounded assets and thumbnails. No browser-only authoritative documents.
- Test double-open conflict, op retries, restart/crash, deleted assets, schema migration, oversized/malicious uploads, access revocation and auth failures.
**Gate:** 100% of sample boards survive restart, edits conflict safely, assets cannot be fetched outside permission, no silent data loss.

### Phase 3 — manually invoked, useful workspace
- Add compact Graph / Workspace controls and resizable right pane to existing chat; preserve user's current mode, board, viewport and selection per window, without altering chat history or focus. Explicit keyboard shortcuts; narrow/mobile treatment.
- Create/open/archive boards; pen, text, shapes, arrows, drag/drop image and link, group, resize, undo/redo, object details and rich-text block. Accessible object list/keyboard fallback.
- No auto-switch on task/answer/notification/agent update; if a board is closed, it stays closed. Keep the existing Pele graph and improve navigation/freshness only after measuring the current flaws; do not rewrite both graphs blindly.
- Transition read-only `/work` to “legacy FirstMate captures” importer/gallery, not a competing tab. Original file remains available behind its flag until migration verified.
**Gate:** user can open canvas manually, drop five images, draw over them, write an editable brief, close/reopen and recover exact objects/view state, switch Graph and back without losing work. Mac acceptance required.

### Phase 4 — Flyd/team collaboration and anchored feedback
- Selection → explicit chat references `boardId/objectId/objectRevision`, including typed content excerpts with permissions; agent may add new output in a designated frame; no camera movement. Link resulting object provenance to objective/run and source artifacts.
- Versioned reviews with deterministic idempotent request ID, send through existing Flyd run/review channel preserving user authorship; stale worker generations must create new follow-up, not steer replacements. Agent edits to existing work are proposals unless explicit scoped approval.
- Exercise design creative loop and research evidence placement; run code/FirstMate screenshot import without faking exhaustive history or “verified” status.
**Gate:** real design task, user picks two references, Flyd creates variants, user comments on version A, agent creates B, versions and user work survive, no duplicate dispatch and no view switch.

### Phase 5 — safe widgets and polished writing
- Registry of chart, table, timeline, calculator and simple data/result widgets (schema-validated, deterministic, permissioned reads). Test untrusted inputs, offline state, revoked data, placeholder when disconnected. Rich-text longform with annotations and exact range edits.
- Include performance budgets (measure: first interaction, pan/zoom FPS under realistic assets, memory, large boards), fast keyboard paths, reduced motion, UI clarity, low-battery/mobile behaviour and error states. Prefer fewer excellent object types over a fragmented application suite.
**Gate:** widget functions without arbitrary code or hidden network, remains interactive after restart, screen-reader and keyboard routes tested.

### Phase 6 — integrated review, release and clean-up
- Full cross-surface matrix: desktop browser, installed Mac WKWebView, mobile read/limited-edit where authorised; chat/graph/workspace transitions, two windows, offline/reconnect, Core restart, worker restart, stale revisions, auth/erasure, malformed files, 100+ objects, nested groups, large media, rich text, widget failures.
- Unit/integration tests for each domain and E2E UI flows; `cd cli && npm run lint && npm test && npm run build`, focused CoS end-to-end when touching dispatch, relevant Swift/mac tests and `--conversation-selftest`. **After merging or pulling**, run tests against the resulting tree per `AGENTS.md`, then rebuild/restart installed Core and verify *that* binary. Provide screenshots/video, hashes, commands and failures, including rollback `FLYD_WORKSPACE_ENABLED=0` preserving all stored boards.
- Remove/redirect duplicate UI **only after** confirmed migration and user acceptance. Update `docs/product/flyd-conversation-view.md`, glossary and capability matrix to distinguish implemented, partial, hidden and deployed.
**Gate:** end-to-end user acceptance recorded on the installed machine, not fixture tests or a merge alone.

## Proof matrix — minimum automated and real checks

| Invariant | Unit | API/integration | Installed/UI |
|---|---|---|---|
| User owns open/switch/viewport | view-state tests | background events don't mutate view | open Board → new agent output → stays on Board and same coordinates |
| Graph remains intact | org graph truth tests | SSE recover/blocked states | Graph → Workspace → Graph with real worker |
| Durable edit/version/undo | model/migration tests | retries/restart/2 clients | paste, pen, move, undo, restart |
| User-authored text protected | edit conflict tests | stale revision 409/proposal | agent tries stale edit, user edit survives |
| Media safety | MIME/decoder/path tests | auth, oversized, malformed, revocation | actual drag/drop and revoked image |
| Source/trust | provenance mapping tests | version-anchored review, replay | design variant review reaches proper run |
| Widget isolation | schema/CSP tests | no forbidden capabilities | offline/revoked widget shows honest fallback |
| User privacy | tenant/capability tests | guessed IDs, export, erasure | Mac/mobile access differences |

For meaningful changes, add 8×8 adversarial combinations when feasible (actor × operation, revision × reconnect, asset type × access scope); record evidence, not fabricated ticks. Avoid claiming an installed-state result from mocked tests.

## Risks, counterarguments and explicit stop conditions

1. **Scope explosion**: a canvas is not a replacement Figma, Miro, Milanote and Notion. Stop at one board with images, pen, basic notes, one reliable rich-text object and versioned references before sophisticated widgets.
2. **SDK commercial licensing and React footprint**: must clear licence and isolation; no assumption that existing Flyd plain TS frontend can import tldraw without separate bundle and UX costs.
3. **False “agent collaboration”**: screenshots and outputs are not proof of accepted results. Every agent write requires source/version/permission; graph stays operationally truthful.
4. **Security of pasted content, embeds and widgets**: no privileged arbitrary HTML, JS or SVG from model or external sites; offline/capability limits and sandboxing first.
5. **Silent overwrite / loss of context**: server authoritative op log, per-object revisions, idempotency and user-owned viewport are release blockers.
6. **Graph/People confusion**: audit and repair the actual installed paths separately; do not claim the canvas replaces a broken diagnostic feature.
7. **Performance**: raster assets, long writing docs and multiwidget boards can overwhelm WebView; measure before expanding object types.
8. **Plan-to-product failure**: nothing is “done” until installed Mac UX is tested with a real CoS/design roundtrip and receipts. Do not produce another plan in place of that acceptance.

## Definition of done

A person launches Flyd, invokes Workspace, creates a board, pastes external images/links, draws and writes a substantial editable document, inserts a safe interactive widget, freely arranges everything, closes/reopens with state intact, references selected items in chat, receives real agent output with provenance without any unwanted switch/pan, provides version-specific feedback that reaches the right work, and independently switches into a trustworthy debuggable agent graph and back. Restart, conflict, security and mobile boundaries pass. The running installed app—not just `main`—has a verified receipt.

**Implementation handoff:** complete phases in order without re-planning; link every gate to code/test and actual runtime evidence. Do not claim any phase delivered from this plan-only commit.

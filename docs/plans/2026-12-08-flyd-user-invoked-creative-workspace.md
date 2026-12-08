# Flyd Workspace — persistent, user-invoked creative surface

**Date:** 2026-12-08  
**Status:** Approved product direction; implementation plan, **not implemented**  
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md` and security/consent rules prevail.  
**Related:** `2026-12-03-flyd-living-intelligence-vision-and-roadmap.md`, `2026-12-03-flyd-bare-chat-first-living-organisation.md`, `2026-11-21-rounds-firstmate-work-canvas.md`.

## Outcome / user intent

George wants **two distinct visual capabilities alongside the simple Flyd conversation**:

1. **Agent graph / diagnostic visualisation**: keep the existing Pele organisation graph (and investigate the second graph and the broken People view), improve the truth and clarity of actual Flyd → CoS → team runs, dependencies, errors, handoffs, verification, provenance and debugging. **Do not remove or replace this with a canvas.**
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
- The user reports People broken and two graph varieties only “okay-ish”. **No claim of working UI or deploy is made without installed screenshots/traces.**

### Three approaches and selection

| Approach | Impact | Effort | Risk | Reversibility | Decision |
|---|---|---|---|---|---|
| Keep extending read-only Rounds `/work` | Low for mixed media / creation | Moderate | High architecture mismatch | High | Reject as workspace engine |
| Custom SVG/Canvas spatial engine | Potentially high | Very high | High drawing, selection, media, performance, accessibility complexity | Low | Reject |
| Established editor engine with Flyd-owned durable document and object APIs | High | Moderate-high | Manageable with hard gates | High if domain model portable | **Choose, subject to licence/SDK spike** |
| Unusual alternative: a set of isolated document apps embedded in a portal | Good per-format depth | Moderate | High fragmentation of selection/agent edits/context | Moderate | Keep only as specialised object editors |

**Recommended engine:** Evaluate tldraw SDK for the infinite plane, selection, pen, custom shapes, zoom and asset handling, with a separate rich-text editing layer (e.g. Lexical/Tiptap/ProseMirror, evaluate compatibility). IMPORTANT: tldraw current official documentation states production licensing is required; do not enable production without a valid authorised licence, terms and confirmed costs. Do not assume MIT/free-use. In a short, measured spike compare with Excalidraw or another appropriately licensed embeddable canvas and document trade-offs. Flyd's **canonical, versioned workspace domain** must remain editor-agnostic, so changing canvas SDK does not erase boards.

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
- One append-only operation / revision log with periodic compacted snapshots and schema migrations. Tombstones retained for history, source revocation and proper undo; bounded storage/retention. Explicit export/import of a portable JSON manifest plus assets; corruption recovery and backup tested. No parallel source-of-truth in browser IndexedDB. Browser cache permitted for optimistic rendering only.
- Use SQLite via existing `better-sqlite3` and patterns under `cli/src/work/database.ts`, inspect migrations and boundaries before committing schema. No Rails, no new always-on external database, no unapproved cloud sync.
- Stable namespaced object IDs (opaque server IDs), monotonic board revision, conditional mutations with optimistic concurrency, idempotent op IDs. Enforce owner/project boundary on every operation and media access. Object version conflicts produce a visible conflict/review state, **never last-writer-wins over user-authored changes**.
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
- Timebox short spike: tldraw custom image/doc/widget placeholders, embedding within existing Flyd layout, Mac WKWebView pointer/clipboard, build size, read/write round-trip, editor-in-shape, stylus/touch; compare an OSS alternative. Capture verified production licence eligibility and cost/terms as an explicit user decision only if needed.
- Select engine with written matrix: drawing quality, custom shapes, Mac fit, accessibility, persistence interoperability, bundle weight, maintained status, licence, offline runtime, risk. If tldraw licence is unacceptable, use best viable alternative rather than blocking the product or using unlicensed production code.
- Implement domain schema + migration fixtures and asset threat model before editor-specific data writes.
**Gate:** licensed or appropriately permissive candidate, isolated working spike, canonical JSON ↔ renderer round-trip.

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

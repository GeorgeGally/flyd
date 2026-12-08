# Flyd Creative Workspace — R6 implementation contract

**Updated:** 2026-12-08  
**Status:** Reviewed against Flyd and Liesel source; **not implemented or Mac-verified**  
**Previous revisions:** R1–R5 remain in Git history only. **This file alone is the implementation plan.** Product, permission and merge/test rules in `AGENTS.md` and the personal-intelligence PRD prevail.

## The product — non-negotiable

**Chat is Flyd's voice; Graph is honest execution visibility; Workspace is a manually invoked, persistent creative studio.** Workspace holds image/reference collections, drawing, annotations, writing documents, and useful interactive widgets. Chat can explicitly refer to selected objects, dispatch existing CoS/Design Mate, and display real results. Pele, the existing Switchboard and CoS trace views remain accessible as diagnostics, without extra always-on dashboards.

**Flyd owns the work; the user owns the view.** Background changes never automatically switch Graph/Workspace, board, camera, selection, scroll or typing focus. Agent results have quiet arrival indicators and user-clicked navigation. When explicitly requested (“open my board”) Flyd may invoke it. Nothing bypasses authorisation to send/publish/share/read private data.

The entire canvas and writing/widget runtime must be **permissively open-source, commercially usable, self-hostable, offline-capable**, without proprietary licence keys, mandatory CDNs or paid services. Excalidraw (MIT) is preferred; modern tldraw SDK is excluded. Include notices and verify actual bundled dependencies/fonts.

## Verified code, rather than agreement with Claude

Read Flyd default branch after R5, using exact files and line ranges; the following are **source conclusions**, not deployed Mac claims.

| Claude assertion | Verdict | Source evidence / qualification |
|---|---|---|
| Chat images are written under an incompatible directory | **Confirmed, release-blocking.** | `cli/src/conversation-view/flyd-desk.ts:308–309, 420, 585, 685–699` writes/refs `~/.flyd/view/asks/images`. `cli/src/command/design-mate.ts:482–488` only admits `FLYD_DIR/view/images`. Therefore desk-origin images never enter Design Mate's `context.shots` through that filter. |
| Paths reach Design Mate; therefore fixing folder is sufficient | **Incomplete.** | `cli/src/command/cos/dispatch.ts:44, 105` and `cli/src/command/design.ts:78–80` forward `contextRefs`; `design-mate.ts:860–865` can send `context.shots` as actual image data to its briefing model. Need to validate original bytes, allowed roots, external refs, file lifecycle and image roles; a string path alone is not a successful vision input. |
| Current test conceals the mismatch | **Confirmed.** | `cli/src/command/__tests__/design-mate.test.ts:249–257` fabricates a PNG at `FLYD_DIR/view/images`, not one produced by `FlydDesk.keepImages`. Replace/add a **true desk→CoS→Design Mate integration test** using real saved bytes and dispatched request. |
| Design references are mislabelled | **Confirmed.** | `design-mate.ts:436–439` defines `LabContext.shots/content` as current-state redesign context, and `:651` says screenshots “show what exists today. Redesign it”. A moodboard is different from the existing product. Define explicit `references` (inspiration, visual tone, target, current-state) with separate neutral prompt treatment and origin; keep `shots` for current-state evidence. |
| Follow-up drops context | **Confirmed in dispatch; exact model inheritance still needs testing.** | `cli/src/command/followup.ts:79–114` passes `contextRefs: [domain:parent]` without `readContext(parent.id)` or its original image refs. `design-mate.ts:516` has `readContext`. Follow-up must reattach safely permissioned originals and `references` explicitly, and tests must prove **actual images reach second round**, not merely persist in a prior-run file. |
| Liesel feedback duplicates are solved | **Mostly, but no absolute exactly-once claim.** | `design-mate.ts:1523–1527` uses hash of run + feedback IDs for `requestId`; `:445–448` reuses an existing run. This provides meaningful dispatch idempotency. It doesn't prove atomic note acknowledgement + follow-up creation + user-visible reply under crash. |
| Lost feedback / 21-day cutoff | **Confirmed risk.** | `design-board.ts:203–217`: poll → append `board-feedback.jsonl` best-effort (failure ignored) → handler → reply; no replay in watcher start. `design-mate.ts:1503, 1542–1551` watches only recent completed labs. A crash can leave a consumed but unprocessed note; an open older board can silently have no listener. |
| “Just replay JSONL entries” guarantees no loss | **Incorrect/incomplete.** | Replay closes **post-journal** crash windows, not the window between a destructive Liesel poll and a successful durable append. If Liesel's poll has destructive acknowledge-on-delivery semantics, true no-loss needs ack/nack or a durable server-side queue contract. Verify Liesel poll source before choosing the remedy. |
| Selection envelope is pointless | **Partly right, partly wrong.** | `cli/src/conversation-view/page/script-composer.ts:248–279` already has `addFiles(files)`, and `:757` sends base64 image data in the existing payload. Use this to send real pixels, **without inventing new transport**. But selected element IDs/roles/version matter for precise “these two” references and saved continuity. Keep tiny **local selection metadata** only where end-to-end meaning requires it; don't create a new generic server-facing selection service. |
| Five references can be sent as five images | **Not presently.** | `cli/src/conversation-view/firstmate-inbox.ts:168` caps message images at four; `FlydDesk.keepImages` enforces it. Support board with 5+ images, but send up to **4** chosen images per turn initially with an honest indicator; don't silently truncate or change safety limits to satisfy a demo. |
| Writing and widgets not specified | **Confirmed.** | R5 postponed concrete editors and named widgets. Choose Markdown-first document card with existing `marked` renderer and a host textarea/editor (no new Tiptap dependency initially), plus **editable table** and **parameterised calculator** widgets as first two typed components. All support saved state and static export. |
| Mac embedding is proven by Liesel | **False.** | Liesel's editor is browser-proven, not Flyd-WKWebView-proven. `mac-adapter/Sources/Conversation/ConversationWindow.swift:15–22` sends non-local top-frame links externally; `:155` allows magnification, `:507` binds native Undo. `cli/src/conversation-view/server.ts:1361–1381` root CSP lacks `frame-src` and `font-src`; this currently blocks the proposed embedded editor/assets. `script-composer.ts:304–320` has document-level drop capture that must not intercept board drops. |
| All Mac issues can be decided from code | **No.** | WKWebView gesture/Undo, file-open/paste/drop, frame lifetime and focus semantics require native probes. Do not assert that a native menu always preempts Excalidraw Undo without reproduction. |

### Key discoveries Claude did not fully resolve

1. **Two product authorities, not competing canvases.** Existing `cli/src/command/design-board.ts:88–105` publishes versions to Liesel, `:162–221` watches review, `cli/src/command/design-mate.ts:1501–1560` routes chosen versions/notes to `designFollowup` and CoS. **Do not rebuild HTML review frames, comment routing, or agent iteration.** Workspace owns references, drawing, writing and widgets; Liesel owns the existing HTML lab review. A result is initially a link/thumbnail, optionally added to Workspace by the user. A new round remains an existing Liesel board.
2. **Source ambiguity is a product bug.** Distinguish screenshot of today's app from inspiration photo or palette reference in data and briefing. Do not infer “redesign this” from an attached image.
3. **Image lifetime is essential.** Board selection cannot rely on short-lived chat attachment paths forever. Make a bounded, read-only handoff or durable copy into a lab's scoped evidence folder before dispatch/cleanup; absolute paths are internal evidence handles, never blindly trusted prompt instructions.
4. **First value is connected intelligence.** Image/select→chat attachment→Design Mate actual pixels→Liesel result is the first vertical slice; generic whiteboard parity cannot precede it by several phases.
5. **Reliability claims must be granular.** Dedupe != delivery; atomic JSON write != edit conflict resolution; mocked design-call count != installed Mac proof.

## Minimal implementation ownership

```text
Workspace (Excalidraw scene, attachments, drawings, doc & widget cards)
   -> user explicitly selects up to four image references + relevant text
   -> existing composer addFiles and chat send
   -> Flyd Desk saves images and carries contextRefs
   -> existing CoS → Design Mate
   -> existing Liesel design HTML board, feedback and follow-up
   -> Flyd chat shows real link/failed state
   -> optional user-clicked Add result to Workspace
```

Keep explicit selected IDs/roles in UI state and a bounded persisted board reference, and include a concise labelled selection manifest in the **existing** chat intake only if necessary to keep semantic identity; image bytes use the existing composer. Do not expose arbitrary client-controlled file paths to Design Mate. Do not add new workspace-triggered automatic CoS dispatch, duplicated BoardWatcher, or second feedback/comment system. A user's freeform text note on the creative canvas stays content; it is not an agent instruction unless submitted through Flyd chat.

## Release-blocking work — in strict order

### P0: repair the *existing* broken design handoff (before canvas implementation)

- Establish a real desk-written PNG fixture via FlydDesk and actual request routing (not manually fabricating the Design Mate-accepted directory). Trace `attachmentRefs` from desk→CoS→Design Mate to model input with image bytes, under test guard/test directory.
- Fix directory mismatch using **canonical scoped image validation**, not an unrestricted second string prefix: accept exact expected owner-scoped desk image root (and any needed legacy root) with `realpath` containment, allowed extension and magic bytes, actual size/pixel limits, regular-file enforcement, safe read/permission checks. Reuse `sniffImage` rather than trusting suffix. Copy allowed images into a per-lab evidence directory or provide a scoped immutable reference whose lifetime survives the run.
- Add typed `LabContext.references` separate from `shots`, including role/label/order and source; update Creative Director and designer prompts for inspiration vs current state; ensure no auto-instructions from content. Do not accidentally treat real “current UI” screenshots as inspiration by default.
- Propagate permitted `readContext(parent.id)`, reference metadata and actual image evidence into `designFollowup` and eventual build, preserving `requestId` and correct CoS parent adoption; test round 1→round 2 pixel count and correct prompt semantics.
- Failure behavior: if references fail validation, show a specific incomplete/failed design context outcome rather than silently discarding them and claiming visual grounding.
- **Exit:** two desk-attached real PNGs reach a Design Mate vision request as **2 actual images** with correct roles; next round still receives them; current-state screenshot continues to be labelled differently; malicious path rejected; real tests target the actual desk folder.

### P1: repair Liesel feedback recoverability without a second feedback engine

- Inspect Liesel's actual `/api/poll` implementation to establish *when* a prompt is removed and whether ack/requeue is supported. Prefer an Liesel-owned durable acknowledgement/requeue contract if it is destructive; otherwise rely on existing stable prompt IDs and polling semantics.
- In Flyd, make `board-feedback.jsonl` write durable **before** attempting follow-up; don't suppress write failure and then proceed as though accepted. Record a typed receipt keyed by board/run/prompt IDs and replay unprocessed entries at watcher startup, checking existing run by deterministic ID to avoid duplication; retry failed handler/reply separately. Do not replay to a different/future lab based on title similarity.
- Replace silent 21-day expiry with explicit stopped/archived state or user-visible “review no longer monitored” and an explicit **resume review** path that does not recreate historical work. Avoid unbounded watchers for every historical board.
- Crash-injection tests at poll receipt, journal write, dispatch, CoS adoption and board reply, plus Liesel down/restart. Distinguish recoverable-from-journal from impossible-to-recover pre-journal events honestly.
- **Exit:** no acknowledged feedback vanishes silently in the tested crash matrix; a stopped/expired board cannot pretend Flyd is listening; duplicate poll/replay produces one domain follow-up.

### P2: connected Flyd Workspace thin slice, *Mac first*

- Verify actual installed conversation uses `/` versus `/more`, and preserve existing Team/Pele and Switchboard diagnostics. Add one explicitly invoked Workspace surface, not a fifth permanent graph tab; do not auto-change user view.
- Bundle Liesel-derived Excalidraw frontend **locally**, pinned to OSS versions and audited licences, not importing Liesel's running process or Mermaid conversion as board authority.
- Modify root CSP narrowly to permit **only the required trusted local editor frame and local fonts**; never generic wildcard origin or unsafe untrusted same-origin script execution. Audit child frame isolation and `postMessage` source/nonce/size. Handle native drag/drop target, non-chat drop interception, undo, zoom/pinch, focus and file selection using actual WKWebView probes.
- User adds two PNGs, draws a stroke, selects them; a deliberate “Ask Flyd about selection” action exports selected native scene images as real Blob/File objects via the frame bridge, and passes them into **existing composer `addFiles`**. Preserve selected IDs and descriptive roles in a small attached selection note. The user composes the prompt and manually sends; do not dispatch from selection alone.
- The minimal saved scene/asset copy must survive a real design run and process restart. After Design Mate completes, user sees existing Liesel review link and may explicitly place a thumbnail/link in Workspace. Agent completion never switches boards, camera or cursor.
- **Exit:** genuine installed Mac screenshot+trace showing two selected images → user send → actual Design Mate image-aware brief → working Liesel board (or a grounded failed-result card); no graph regressions, automatic view switching or fabricated completion. Four-image chat limit acknowledged; five-image *board* remains possible.

### P3: usable creative document (not just a sketch demo)

- Single local board with image/link cards, drawing, arrows, text, grouping, pan/zoom, undo/redo and atomic save/checksum ACK. No multi-user leases, CRDT, SQL geometry engine, new event transport or universal revision log. Concurrent second window is initially read-only or must intentionally reload; prevent silent overwrite.
- **Writing**: named “Document” canvas card via Excalidraw element `customData` for a stable document ID, with authoritative Markdown in a separate local UTF-8 file; full keyboard editor in the trusted host focus area, preview using existing `marked` output through a sanitised/escaped pipeline. Don't allow unsafe rendered HTML; test scripts and hostile links. Export actual Markdown. Cursor/focus and camera restored on return. A 500-word document must survive quit/restart.
- **Widgets**: ship two **named** typed widgets: **editable table** (structured columns/rows with bounded cells, CSV import/export) and **parameterised calculator** (labelled variables, validated arithmetic formula subset, numeric inputs and live result; no arbitrary `eval`, scripts or network). Each is a static canvas preview/object and a real interactive focus editor on click, with JSON schema/data persistence and static fallback. Require browser keyboard tests, offline restart and export.
- Initial archive = saved `.excalidraw` scene and assets plus Markdown/widget JSON in an ordinary folder/ZIP, with minimal manifest and notices. Do not claim `.excalidraw` alone includes doc/widget data. Basic backup and last-known-good recovery; no cloud dependence.
- **Exit:** 5 images on board, drawing, URL, 500-word document and both functional widgets persist; exporting/importing restores actual source and static previews; board remains still while graph/COS work updates.

### P4: existing design review proof, simplify, ship

- Real design lab→Liesel pinned comment/final→BoardWatcher→`answerFromBoard`→`designFollowup`→next Liesel board, with images surviving two rounds and visible error states. No parallel review loop in Workspace. A generic canvas annotation is content until explicitly sent to Flyd chat.
- Keep graph true and debuggable; consolidate redundant Team/Switchboard/COS tabs only after source-by-source equivalence tests. People/WhatsApp remains separate. No extra “Work” dashboard or automatic project/surface switching.
- Final-tree commands: from `cli`, `npm run lint`, focused desk/design/board tests, `npm test`, `npm run build`; native Swift/mac tests for ConversationWindow changes; actual Mac WKWebView screenshot/gesture evidence, actual Core build/restart, offline and no-Liesel states, crash/replay and duplicate tests, export/import, security/asset/licence checks and rollback `FLYD_WORKSPACE_ENABLED=0`. `AGENTS.md` requires rerunning verification **after merge/pull**; publish concise receipt (SHA, commands, pass/fail, installed version and gaps).
- **Exit:** no false “ready” from unit-only proof. Full delivery requires an actual end-to-end Mac artifact and reliable existing Liesel loop. If Mac cannot be accessed, say **source-integrated, installed unverified**.

## Two adversarial objections to this R6 (for the implementing reviewer)

**Objection A — why not simply use the composer and forget selection metadata?** That transports pixels but discards “which object / what role / which version” across rounds, loses grounding between multiple images and can accidentally reclassify a moodboard as an app screenshot. Keep minimum semantic selection provenance, but do not build a new workflow/API merely to store it.

**Objection B — why fix feedback durability before embedding a drawing canvas?** Because S1 depends on trusting the existing loop and Claude found a real destructive-poll risk. But don't block a simple drawing spike on perfect historical board recovery: P0 fixes are an immediate correctness gate, P1 can run in parallel with P2 editor spike. **P1 must pass before reporting a fully trustworthy design-review roundtrip.**

**Strongest remaining unknown:** Liesel's actual poll dequeue/ack semantics and WKWebView's real iframe/gesture behavior. Source alone cannot resolve the installed Mac. The first two investigations should settle these with code evidence and live probes, rather than treating either Claude's or this plan's assumptions as facts.

## Definition of done

The user manually opens Workspace, builds and reopens a reference-rich creative board, draws and writes 500+ words, interacts with an editable table and safe calculator; selects two images and sends them through Flyd's existing composer; actual vision inputs arrive correctly at Design Mate with inspiration/current-state roles and survive the next round; an existing Liesel review board is linked, its feedback reliably dispatches a follow-up, and Graph retains real state. Nothing silently moves the workspace. Offline export works with permissively open-source components. The installed Mac, not a mocked test or an unbuilt plan, demonstrates it.

**Immediate action:** fix desk→Design Mate image routing and follow-up context with production-path integration tests; inspect Liesel poll ack semantics before changing replay; then embed the local Excalidraw frame and prove the Mac selection→real-pixels path.

# Flyd Workspace

George's own board beside the chat: pictures, sketches, notes, documents, a table and a calculator, on one
Excalidraw canvas. Its one job nothing else does is **pointing**: select things on the board and they go into
the message box as pictures, with a note saying what they are for, so Flyd and the design team see exactly
what he means. Plan: `docs/plans/2026-12-08-flyd-user-invoked-creative-workspace.md` (R6).

**On by default; `FLYD_WORKSPACE_ENABLED=0` turns it off.** Off, the page behaves as before (its markup and policy are
unchanged; its script gains one inert comment and one check in `flydOpen`), the Workspace's addresses answer
404, and nothing is read or written. Turning it off again leaves the board's files where they are.

## What it is

- **Where:** a Team / Workspace switch above the right side of the main screen (`/`). Team is the existing
  four tabs. The Workspace shows only when he picks it; his choice is remembered across page loads.
- **The board:** Excalidraw 0.18.1 in a sandboxed frame (`cli/vendor/workspace-ui`, built into
  `dist/workspace-ui` by `npm run build`). Paste or drop pictures, draw, write, arrange.
- **Cards:** `+ Document` (Markdown, with preview and download), `+ Table` (CSV in and out), `+ Calculator`
  (named values and a formula). Each is a box on the board; **Open** edits it in the page, and the box shows
  its name and a glimpse of what is in it.
- **Ask Flyd:** with things selected, "Ask Flyd: inspiration" or "Ask Flyd: current design" puts up to three
  selected pictures, plus one picture of the whole selection when anything is drawn or written, into the
  message box, under a note such as `[From my board: 2 images and a sketch, as inspiration]`. He writes the
  rest and sends it himself. Design Mate reads that note to know whether the pictures are inspiration or the
  current design (`command/design-mate.ts`).
- **Export / Import:** the whole board as one `.zip` (scene with its pictures, each picture, each document as
  Markdown, each widget as JSON). Import keeps the board that was there in a folder beside it.

## Rules it keeps

- **Only he moves the view.** Nothing opens the Workspace, pans, zooms or changes the selection but him. A
  deep link from Flyd.app (`window.flydOpen`) waits behind "Show in Team" while the Workspace is showing.
- **No agent writes the board.** Results arrive in chat as before. Design reviews stay on Liesel.
- **One editing window.** A second window is read-only until he chooses "Edit here"; it can still open and
  read cards. A tab keeps its place as the editing window across reloads and trips to News or Week. Every save
  names the revision it was made from and is refused if the board has moved on; nothing is merged or
  overwritten. A window that loses the board keeps what is on screen, says it is not saved, and saves it once
  he takes the board back (unless the other window saved meanwhile, when he is asked first).
- **A refused save is said, not repeated.** A picture of a kind Flyd cannot keep (SVG, for one) or anything
  else the server refuses is named in the status line and tried again only when the board changes. A save
  that could not reach the server is tried again at a growing pause.
- **The frame holds nothing.** It has no origin and no token, and its policy lets it load only its own bundle.
  The page does every read and write and checks each message by window and nonce.
- **Saved means on disk.** The page says Saved only after the server has written the scene (temp file, flush,
  rename). The scene before the last save is kept as `scene.previous`.

## Files

`~/.flyd/workspace/` (or `FLYD_WORKSPACE_DIR`): `scene.excalidraw`, `scene.previous`, `files/<id>.<ext>`,
`docs/<id>.md`, `widgets/<id>.json`. Code: `cli/src/workspace/` (store, routes, formula, csv, zip),
`cli/src/conversation-view/page/script-workspace.ts`, `cli/vendor/workspace-ui/` (built into
`dist/workspace-ui`). `npm run build` builds the board too; if that step fails (no network for its first
install, say) it warns and Core still builds, unless `FLYD_WORKSPACE_BUILD=required`.

Known limits: pictures and cards removed from the board stay on disk (nothing is deleted; export leaves them
out). A copied card box shares its document with the original. Two view servers on one folder are not
guarded against each other. Not offered on a narrow window or the phone.

## Checks

- `cd cli && npx vitest run src/workspace` — store, routes on the real view server, formula, CSV, zip.
- `node scripts/workspace-e2e.mjs` (needs Chrome and Playwright; see the file) — the whole thing in a real
  browser against the real view server.

## Not yet proven

Everything above was run on Linux in Chrome. **Nothing has been run in the Mac app's WKWebView.** The window
now answers the page's file pickers, confirm and alert boxes, and saves its downloads through a save panel
(`ConversationWindow.swift`). Still to check on the Mac:

1. Pinch-zoom over the board. The window sets `allowsMagnification = true`, which may zoom the page instead.
2. Cmd+Z and Cmd+Shift+Z on the board. The Edit menu binds them to the native undo.
3. Paste and drop of pictures onto the board, and typing in a note.
4. Export, "Download .md" and "Export CSV" through the save panel.
5. Import, "Import CSV" and the board's own image tool through the file picker, and the confirm and alert boxes.
6. Closing the window right after drawing. The last half second of drawing is saved on a timer and may not
   make it; a card being edited is sent as the page closes.

Also open: the product authority (`flyd-personal-intelligence-prd.md`) does not mention a Workspace.

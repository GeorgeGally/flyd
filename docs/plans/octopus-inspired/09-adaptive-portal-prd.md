# PRD O9 — Live widgets Flyd makes for George

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Widgets depend on the separate Creative Workspace acceptance on an installed Mac; this PR is not permission to activate a new surface. See [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`, `docs/plans/2026-12-08-flyd-user-invoked-creative-workspace.md` (Workspace R6).

## Why this shape, and what was rejected

Rejected as a separate proposal. It is a summary of the Workspace R6 plan that merged the same day.

- Story 1 (references reach Design Mate as real pixels), test 1 (Desk image bytes) and test 2 (the four-image limit) are items from Workspace R6's own defect table (`flyd-desk.ts` writes to `view/asks/images`, `design-mate.ts` only admits `view/images`; `firstmate-inbox.ts` caps images at four).
- Story 3 (returning to chat keeps workspace state, nothing steals focus) is Workspace R6's "the user owns the view" rule.
- Its "small approved capability registry for widgets" is Workspace R6's typed widget decision (editable table, parameterised calculator).

Those belong to Workspace R6 and should be fixed there. Keeping them here would create two plans for one surface.

## The one thing Octopus adds

Octopus scenario 3: the user says "show me the free disk space and keep it updated". The system builds a **feed** and a **read-only widget** bound to it, and the user reviews and installs it. The widget never calls a model or a tool; it only shows the newest value. The client stays a projection.

Flyd will have feeds once O2 exists: every signal is one. What is missing is a way for George to *see* one without asking each time. He is a visual person and has said to show, not describe.

## What George gets

> George: "Keep the market vendor count where I can see it."
> Flyd: "It's on your board. It updates when the form does."

A small tile in his workspace showing a number, a short list or a status, kept current by a signal, with no model call to refresh it. He put it there by asking; he can drag it, resize it or delete it. Nothing appears that he did not ask for or agree to, and nothing ever opens the workspace or moves his view on its own.

Flyd may offer one when he has asked for the same figure three times: "Want that on your board?"

## Requirements

- **R1 A widget is a typed spec bound to one signal.** Types: stat, short list, status light, sparkline, checklist (read-only). A fixed renderer draws each. There is no HTML, CSS or script from a model, ever.
- **R2 It only reads.** A widget shows the latest facts of its signal descriptor (O2). It cannot call a model, a tool or the network. Refresh costs nothing beyond the signal's own read.
- **R3 George places it.** Widgets are created on request, or offered once after three same-figure asks (through the existing routine-artefact suggestion path). They live in the workspace he opens himself (Workspace R6). No widget is created silently.
- **R4 Never takes the view.** No focus, camera, selection or window change when a widget is added or updated (Workspace R6 rule).
- **R5 Honest states.** If the signal reads `unknown`, the tile says "can't read this right now" with the time of the last good value. It never shows a stale value as current.
- **R6 Removable and local.** Deleting the tile deletes the spec; if nothing else uses the signal, the watch is retired. Nothing leaves the Mac.
- **R7 Not a dashboard.** At most eight widgets. No widget shows Flyd's own agents or internal work; the graph window already does that truthfully.

## Not doing

No plugin system. No model-written UI. No auto-opening. No widgets on mobile in this round. Nothing from Workspace R6's scope (references, drawing, writing, Liesel boards, image transport).

## Success measures (on the Mac)

- A widget George asked for is still on his board a month later. No target for how many.
- Repeat asks for a figure that is on a widget: 0.
- Focus or view changes caused by widgets: 0.
- Model calls attributable to widget refresh: 0.

**Kill criterion:** if he has no widget on his board 30 days after launch, remove the feature; chat answers were enough.

## Depends on

Workspace R6 shipped and Mac-proven (hard dependency: there is no surface otherwise). O2 (signals). **Build last.** This is the least important of the ten for autonomy; it earns its place only as the visible end of O2.

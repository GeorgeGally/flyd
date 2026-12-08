# Technical specification O9 — Live widgets Flyd makes for George

**Status:** Specification only; not implemented or authorized to begin. Activation depends on the reviewed readiness, open decisions and Mac verification in [00-sequence.md](00-sequence.md). **Code references read at:** `main` at `6dd14e0`. **PRD:** [09-adaptive-portal-prd.md](09-adaptive-portal-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

A widget is a small JSON spec stored with the workspace board, bound to an O2 signal id, drawn by a fixed renderer in the conversation view. It is one more typed component in Workspace R6's widget set, not a new surface. Flag: `FLYD_WIDGETS` (on at the Stage 7 gate in [00-sequence.md](00-sequence.md)). **Do not start until Workspace R6's Mac definition of done is met.**

## Code touched

Paths under the workspace are those Workspace R6 creates; reconfirm them when that plan lands.

| File | Change |
|---|---|
| new `cli/src/conversation-view/widgets/spec.ts` | Types, validation, signal binding |
| new `cli/src/conversation-view/widgets/render.ts` | Five fixed renderers producing escaped DOM (no `innerHTML` from data) |
| workspace board store (Workspace R6) | Persist `LiveWidget` items like other board items |
| `cli/src/conversation-view/server.ts` | `GET /workspace/widgets/:id/value` (loopback, authenticated like the rest of the view): returns the signal's last `Reading` and its time |
| `cli/src/command/entourage/signals/descriptors.ts` (O2) | `lastReading(signalId)`; reference count so retiring a widget can retire its watch |
| `cli/src/runtime/assistant-tools.ts` | `widget add|remove|list`; add requires a George-origin turn |
| `cli/src/conversation-view/routines.ts` | Offer rule: three same-figure asks → one suggestion via the existing routine-artefact path |

## Data

```ts
interface LiveWidget {
  id: string;
  type: "stat" | "list" | "status" | "sparkline" | "checklist";
  title: string;                         // ≤ 40 chars, George's words where possible
  signalId: string;                      // O2 descriptor; must exist and be active
  bind: { value?: string; items?: string; ok?: string };   // names of fact keys in Reading.facts — keys only, no expressions
  format?: { unit?: string; decimals?: 0 | 1 | 2 };
  createdFrom: { sessionId?: string; turnId?: string };    // the turn where George asked or said yes
}
```

`bind` values must be keys the signal's reader kind declares. There is no expression language, no template string and no URL in a widget. `sparkline` reads the signal's last 30 revisions from the event store (facts only).

## Flow

```text
George asks ("keep X where I can see it")
  → is there a signal with that fact? no → O2 watch add (within authority) or O4 gap; yes → continue
  → build spec in code from (signal kind, fact key); model supplies only the title
  → validate → store on the board → quiet arrival indicator (Workspace R6); no focus change
view open → renderer polls /value every 30 s while visible (no polling when the workspace is closed)
signal changes → next poll shows it; "unknown" → tile shows "can't read this right now · last good 09:10"
George deletes tile → spec removed → signal ref count 0 and authoredBy flyd → retire via undoSelfChange (O1)
```

Offer path: `routines.ts` already notices repeated conversation-view requests. Add one detector: the same fact key answered three times in 14 days → one line, once, "Want that on your board?". "No" is remembered for that fact for 90 days in O3's declined list (one store, owned by O3). The yes is taken with `confirmFromGeorge()` (owned by R6-1).

## Security

- Renderers build DOM nodes and set `textContent`; facts are numbers, booleans and short strings (O2 caps them at 200 chars). No markup from facts or titles is interpreted.
- The value route returns facts for one widget id; it cannot be used to read arbitrary signals or the event store.
- Existing root CSP stays; widgets need no `frame-src` or remote origins.
- A widget cannot be created from a turn marked untrusted or from a background agent.

## Failure handling

- Signal retired or remit revoked: tile shows "no longer watching this" and offers remove; it does not disappear silently.
- Board store unavailable: `widget add` fails with a plain line; nothing half-created.
- Reader `unknown` for 24 hours: tile dims; the self-remit gets one `flyd.health` fact.

## Tests (write before enabling)

1. Fact string `<img onerror=…>` renders as text.
2. Spec with an unknown `bind` key, a URL in `title`, or a ninth widget → rejected.
3. Adding or updating a widget while George types in chat → focus, selection and scroll unchanged (view test).
4. Workspace closed → zero `/value` requests.
5. `unknown` reading → never shows the old value as current.
6. Delete tile → watch retired only if Flyd authored it and nothing else uses it.
7. Background agent or untrusted turn calling `widget add` → refused.
8. Three same-figure asks → one offer; "no" → none for 90 days.
9. Restart → widgets restored from the board store; no second owner of state.

Plus Workspace R6's own suites and WKWebView probes.

## Rollout

Flag on only on the Mac after Workspace R6 acceptance. Rollback: flag off hides tiles and keeps specs.

## Mac acceptance

One widget George asked for, updating from a real signal inside the Flyd window (WKWebView, not a browser). One `unknown` period shown truthfully. Zero focus changes observed. Receipt per `AGENTS.md`.

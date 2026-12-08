# PRD O2 — Signals Flyd can add itself

**Status:** Plan only. Not built or tested. Rewritten after review of the first draft.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

Right instinct, wrong shape, and overtaken on the day it was written.

- It asked for "webhook/poll delta" admission. Flyd Core runs on a Mac behind a home router. There is no inbound endpoint and adding one is a security project of its own. On this machine "event-driven" means **cheap polling that only wakes a model when something changed**.
- Its `AdmittedEvent` and `wakeReceipt` records duplicate what the event store already does with idempotency keys (`findByIdempotencyKey`) and what R6-4 does with its claim key.
- Entourage R6-3 (merged as a plan the same day) already defines signals as pure readers returning `{revision, facts}` or `unknown`. The draft did not know about it.
- It said the wake is "a hint to the existing CoS reconciler". That wake only exists when `FLYD_COS_BRIDGE=1`, which is off by default (`command/scheduler.ts:559`).

## What Octopus adds that R6-3 lacks

In R6-3 the list of things Flyd can notice is written in TypeScript, per lead. To watch one more thing, someone edits code. In Octopus a listener is a file, and the system can write that file for itself: it chooses what should wake it. That is the part worth taking.

## What George gets

He says "keep an eye on the Good Neighbours vendor form" or "tell me if the Nuanu site changes its event dates", and Flyd can start watching without a code change, tell him in one line what it is watching and how often, and stop when asked. Later, Flyd adds watches on its own inside a remit he accepted ("FirstMate now also watches the deploy status page, since the last two breaks started there").

When he comes back after a long gap, the first reply already accounts for what changed while he was away, without a notification having been sent.

## What exists (verified in source)

- Agenda tick every 5 minutes with 24 named jobs and a `usesModel` backoff path (`runtime/agenda-tick.ts`, `agenda-runner.ts:60`).
- Command tick every 15 s; `requestCommandWake()` on work change, flag-gated (`command/scheduler.ts`).
- Event store with idempotency keys, source revocation and erasure (`intelligence/event-store.ts`); source contracts (`intelligence/sensors/source-contracts.ts`).
- Google Calendar reader with stable occurrence ids (`connectors/google-calendar.ts`). It lists a time window with `showDeleted=false`, so a cancellation is only seen as an absence.
- R6-3/R6-4 plan: signals, rounds, claim key, zero-model idle.

## Requirements

- **R1 Signal descriptors.** A signal is a JSON file under `~/.flyd/signals/`. It names one of a small set of **reader kinds** (code), parameters, cadence, the consent it needs and the remit that owns it. R6-3's signals become the first descriptors; nothing about their behaviour changes.
- **R2 A closed set of reader kinds**, each deterministic and model-free: GitHub CI, objective outcomes, lab outcomes, calendar changes, agenda items, public-web page change, public JSON value, local file change, evidence search. A new *kind* is code (O4 rung 4). A new *watch* over an existing kind is a file.
- **R3 Flyd may write descriptors** inside a remit with `look` authority (O5) and existing consent, using the undo-receipt rule in the system map. Each new watch is stated once in chat, in one line, at the next natural moment. Watches on personal sources (mail, calendar, WhatsApp) are never self-added; they are proposed.
- **R4 `unknown` is never "all clear"** and never triggers action (R6-3, kept).
- **R5 Wake on change.** A changed revision requests a command wake, so the round runs within seconds of the read, not at the next 5-minute tick. Turn the existing wake on by default once soaked.
- **R6 Calendar tells the truth about cancellations.** Use incremental sync so a cancelled or moved meeting updates or withdraws the same preparation, never a second card.
- **R7 Storm control.** Per-signal minimum interval, flap collapse (red→green→red inside a window is one change), a daily cap on judge calls drawn from the existing metered budget. At the cap, rounds go deterministic-only and the thread notes it.
- **R8 Back after a gap.** A built-in signal computes, from conversation events, that George has returned after N hours. It does not notify. It attaches a short digest of open threads and verified results to his next turn.

## Not doing

No inbound webhooks. No always-on microphone or screen sensor (PRESENT stays zero-network, zero-persistence). No second queue: the event store and the R6 claim key are the dedupe. No reader that logs into a site or takes model-written headers or scripts.

## Success measures (on the Mac)

- Idle day: 0 model calls and 0 messages from signals (metered budget log).
- Change-to-round latency: p95 under 30 s after the read that saw the change.
- Duplicate rounds or objectives for one change: 0 across restart and two concurrent ticks.
- At 30 days: at least 3 watches Flyd added itself are still active and each has produced at least one thread George did not dismiss. Watches that produced nothing in 30 days are retired automatically (O3 R3).

**Kill criterion:** if after 30 days no self-added watch has produced a thread George acted on, keep R1/R2 (they cost little) and remove R3.

## Depends on

R6-2 (notebook), O5 (authority to write a descriptor), O1a (the writer with undo receipts, for R3). **This is how R6-3 gets built.** Needed by O3, O4, O9, O10.

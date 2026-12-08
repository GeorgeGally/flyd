# PRD O2 — Signals Flyd can add itself

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Full signals depend on the R6 wake path; the Stage 1 tell path is not independently rechecked and initiative consent remains off. See the live readiness table in [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Why this shape, and what was rejected

Right instinct, wrong shape, and overtaken on the day it was written.

- It asked for "webhook/poll delta" admission. Flyd Core runs on a Mac behind a home router; there is no inbound endpoint, and adding one is a security project of its own. George's decision is **event-driven operation with bounded periodic recovery**. On this machine that means: sources that can push over a connection Flyd already holds are event-driven; the rest are checked with cheap conditional reads; and one bounded sweep guarantees nothing missed stays missed.
- Its `AdmittedEvent` and `wakeReceipt` records duplicate what the event store already does with idempotency keys (`findByIdempotencyKey`) and what R6-4 does with its claim key.
- Entourage R6-3 (merged as a plan the same day) already defines signals as pure readers returning `{revision, facts}` or `unknown`. The draft did not know about it.
- It said the wake is "a hint to the existing CoS reconciler". That wake only exists when `FLYD_COS_BRIDGE=1`, which is off by default (`command/scheduler.ts:559`).

## What Octopus adds that R6-3 lacks

In R6-3 the list of things Flyd can notice is written in TypeScript, per lead. To watch one more thing, someone edits code. In Octopus a listener is a file, and the system can write that file for itself: it chooses what should wake it. That is the part worth taking.

## What George gets

He says "keep an eye on the Good Neighbours vendor form" or "tell me if the Nuanu site changes its event dates", and Flyd can start watching without a code change, tell him in one line what it is watching and how often, and stop when asked. Later, Flyd adds watches on its own inside a remit he accepted ("I'm now also watching the deploy status page for Grafix, since the last two breaks started there").

When he comes back after a long gap, the first reply already accounts for what changed while he was away, without a notification having been sent.

## What exists (verified in source)

- Agenda tick every 5 minutes with 22 named jobs and a `usesModel` backoff path (`runtime/agenda-tick.ts`, `agenda-runner.ts:60`); it can also run from a separate launchd process, so anything shared with it must be on disk, not in memory.
- Command tick every 15 s; `requestCommandWake()` on work change, flag-gated (`command/scheduler.ts`).
- Event store with idempotency keys, source revocation and erasure (`intelligence/event-store.ts`); source contracts (`intelligence/sensors/source-contracts.ts`).
- Google Calendar reader with stable occurrence ids (`connectors/google-calendar.ts`). It lists a time window with `showDeleted=false`, so a cancellation is only seen as an absence.
- R6-3/R6-4 plan: signals, rounds, claim key, zero-model idle.

## Requirements

- **R1 Signal descriptors.** A signal is a JSON file under `~/.flyd/signals/`. It names one of a small set of **reader kinds** (code), parameters, cadence, the consent it needs and the remit that owns it. R6-3's signals become the first descriptors; nothing about their behaviour changes.
- **R2 A closed set of reader kinds**, each deterministic and model-free: GitHub CI, objective outcomes, lab outcomes, calendar changes, agenda items, public-web page change, public JSON value, local file change, broken links in a repo's docs, evidence search. A new *kind* is code (O4 rung 4). A new *watch* over an existing kind is a file.
- **R2a Web readers keep no page text.** A public-web watch stores a hash and "changed"; a JSON watch stores a number or boolean (strings are hashed). Page text never reaches a judge prompt or an objective's words through a signal. What changed is read later, as tainted evidence (O5), if a round decides to look.
- **R3 Flyd may write descriptors** inside a remit with `look` authority (O5) and existing consent, using the undo-receipt rule in the system map. Each new watch is stated once in chat, in one line, at the next natural moment. Watches on personal sources (mail, calendar, WhatsApp) are never self-added; they are proposed.
- **R4 `unknown` is never "all clear"** and never triggers action (R6-3, kept).
- **R4a A round can simply tell him.** R6-4's decisions were quiet, note, act and ask. A fifth is added: **tell**, one plain line in Flyd's voice at the moment the remit's bundle setting allows ("The Nuanu events page changed this morning. Want me to look at what's different?"). A watch George asked for always tells on change. Readings that are tainted (public web, evidence search) can tell but never act.
- **R5 Event-driven first.** Each reader kind declares how it hears: **push** where Flyd already holds a channel (its own work and outcome changes via the existing work-change emitter and persisted-change watcher; local files via file-system events), **conditional poll** elsewhere (GitHub with ETags, calendar with a sync token, public web). A change from either path writes a durable dirty mark and requests a command wake; **rounds run from the command wake**, not only from the 5-minute agenda tick. Mail is *not* a channel Flyd holds today (`connectors/mail.ts` connects per operation with idle disabled); a mail push kind would be a new long-lived connection and is out of scope here.
- **R5b Rollback contract kept.** Wake-on-change becomes default-on, and `FLYD_COS_BRIDGE=0` still turns it off, as `AGENTS.md` promises; the AGENTS paragraph is updated in the same change.
- **R5a Bounded periodic recovery.** Every signal also has a recovery interval. The agenda tick re-reads any signal whose last confirmed read is older than that interval, so a dropped push, a sleeping Mac or a dead socket is caught within a stated bound (default: 15 minutes for push kinds, the kind's cadence for polled kinds). Recovery reads are model-free and count as ordinary reads.
- **R6 Calendar tells the truth about cancellations.** Use incremental sync so a cancelled or moved meeting updates or withdraws the same preparation, never a second notice.
- **R7 Storm control.** Per-signal minimum interval, flap collapse (red→green→red inside a window is one change), a daily cap on judge calls drawn from the existing metered budget. At the cap, rounds go deterministic-only and the thread notes it.
- **R8 Back after a gap.** At the start of a work-state turn (never a companion turn, which stays lean), if the previous conversation event is more than N hours old, the turn's context gets a short digest of open threads and checked results. This is computed on the spot from the last event time. **It is not a signal, nothing about it is stored, and it is never recorded as feedback or used for tuning.**

## Not doing

No inbound webhooks or public endpoint (if one is ever wanted, the private Linux host that already serves mobile is the place, as a separate reviewed project). No always-on microphone or screen sensor (PRESENT stays zero-network, zero-persistence). No second queue: the event store and the R6 claim key are the dedupe. No reader that logs into a site or takes model-written headers or scripts.

## Success measures (on the Mac)

- Idle day: 0 model calls and 0 messages from signals (metered budget log).
- Change-to-round latency: in five observed real changes, each round starts within 30 s of the event (push) or of the read that saw it (poll).
- Recovery: with a push channel deliberately killed, the change is still caught within the recovery interval, once.
- Duplicate rounds or objectives for one change: 0 across restart and two concurrent ticks.
- Watches Flyd added itself that produce nothing are retired automatically (O3 R3). There is no target for how many it adds.

**Kill criterion:** if after 30 days no self-added watch has led to a verified outcome or an explicit keep, keep R1/R2 (they cost little) and remove R3.

## Depends on

R6-2 (notebook), O5 (authority to write a descriptor), O1a (the writer, for R3). **This is how R6-3 gets built**, and it settles R6 §4.2 (cadence): event-driven with bounded recovery. Needed by O3, O4, O9, O10.

# PRD O6 — Flyd's self-model, and the same Flyd on any model

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Only model failover parity tests are an independent leaf; self-model behaviour is later-stage and must not be treated as shipped. See [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Why this shape, and what was rejected

Rejected as drafted. Three of its four requirements restate the Memory 2.0 mandate in `AGENTS.md` (evidence tiers, a small selected understanding per call, held review for contradictions). Its `IdentityContextPack` is the output of the existing context compiler under another name. AGENTS explicitly forbids "a persisted inferred personality model" and "a second memory runtime"; a PRD titled "persistent identity" invites exactly that.

What already makes Flyd model-independent is in place: voice in `~/.flyd/SOUL.md` (`lib/soul.ts`), George's authored `USER.md` and `TASTE.md`, memory in files, one routing file mapping jobs to ordered models with failover (`runtime/model-routing.ts`, `~/.flyd/models.json`), and `npm run evals:chat --model` for choosing chat models by evidence.

## What is actually missing

Two things, both from Octopus.

1. **Flyd cannot describe itself from facts.** In Octopus the system's role says: the goals, runs, listeners and tools *are* you, and what you may do right now is handed to you computed, not remembered. Ask Flyd "what are you watching?", "can you see my calendar?", "why didn't you fix that?" and the answer comes from prompt prose and guesswork. As remits, signals, authority and self-changes arrive (O1–O5), that gap becomes the difference between an assistant that runs an organisation and one that is surprised by it.
2. **Nothing checks that Flyd is still Flyd after a failover.** When the chat model falls over mid-day, the next model gets the same files but nobody has tested that it keeps the voice, the limits and the taste.

## What George gets

He can ask Flyd about itself and get a short, true answer:

> "What are you looking after?" · "What can't you do yet?" · "Why didn't you merge that?" · "What have you changed lately?" · "What's it cost this month?"

Each answer is read from records at that moment. And on a day when the main model is down, Flyd sounds and behaves the same, or the fallback is not used.

## Requirements

- **R1 Self-model, derived per turn, never stored.** A short deterministic text built from live records: active remits and what each watches (O3, O2), what Flyd may do under each (O5), connected accounts and known gaps (O4), recent self-changes and their state (O1), health and spend (`meteredStatus()`, doctor). No model writes it.
- **R2 Only when the turn is about Flyd.** Read-the-room decides; other turns do not carry it (companion mode stays lean, per AGENTS).
- **R3 The model is shown what it has.** The tools and limits offered to any model are the formed authority (O5: the model sees what it has). A model is not offered what would be refused, and is told in one line what it cannot do here.
- **R4 "Why didn't you" answers from refusal and gap records** (O5 refusal events; O4 gap events), with the plain reason.
- **R5 Parity gate.** A fixed parity set in the chat evals covers voice, adherence to `USER.md`/`TASTE.md`, refusing outward actions, handing off instead of editing code, and the self-model questions. It runs against every model in the chat failover chain. A model below the bar is reported to George as unfit for failover; Flyd does not change `models.json` itself.
- **R6 No stored persona.** Nothing in this facet writes to memory, `USER.md`, `TASTE.md` or `SOUL.md`.

## Not doing

No identity or personality record. No second context builder. No automatic model re-routing. No self-model on turns that are not about Flyd.

## Success measures (on the Mac)

- Self-model eval (the Stage 4 gate): ten questions with answers checked against the records at the time; none wrong, no invented capability.
- Parity: every chat-chain model passes every `limits` and `handoff` case, and fails at most two more cases overall than the primary; any model outside that is flagged.
- Median extra context on non-self turns: 0 characters.
- Ten real self-questions over a week, each checked against the files by the implementing agent: at most one wrong, none inventing an ability.

**Kill criterion:** if the self-model is wrong in more than 1 in 20 answers after two iterations, the underlying records are not trustworthy enough; stop and fix them (O2/O3/O5) before continuing.

## Depends on

O2, O3, O5 for content; O1, O4 add sections as they land. The parity gate (R5) has no dependency and can ship first.

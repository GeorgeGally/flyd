# PRD O4 — The capability ladder

**Status:** Plan only. Not built or tested. Rewritten after review of the first draft.
**Reviewed against:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Verdict on the first draft

The outcome was right ("an integration gap becomes an owned, verified fix, not a repeated apology"). The design was written against a codebase that does not exist.

- It routed everything through "FirstMate tools / capability manifests" and a "FirstMate registry". FirstMate is the coding boss with an inbox script (`command/firstmate.ts`). It has no registry. Flyd's tools are static TypeScript in `runtime/assistant-tools.ts` and `runtime/personal-tools.ts`.
- It named `intelligence/capabilities/` as an integration target. That directory is the dead authority ledger (see O5).
- It started from a "typed unavailable result". There is none. When Flyd cannot do something it says so in prose and nothing is recorded.
- It jumped straight to "Coding Mate implements an adapter". Code is the most expensive and riskiest way to gain a capability and should be the last resort.

## The Octopus idea worth taking

"What it cannot do, it can write", but the usual answer is a descriptor and configuration, not code. Code is for a new *kind* of thing. And the proof is the second time: the same request works without building anything.

## What George gets

*(Illustrative; the service is an example.)*

> George: "Did the Xendit payout for the market land?"
> Flyd: "I can't see Xendit. I've noted it." *(first time: one line, no fuss)*
>
> *The second time he asks, or straight away if he says "sort that out":*
> Flyd: "There's a read-only Xendit connection I can use. It would see balances and payouts, nothing else, and can't move money. OK to connect it?"
> George: "yes"
> Flyd: "The payout landed yesterday."

After that it just works. He is asked exactly once, about access, in plain words.

## The ladder (cheapest rung that works)

| Rung | What Flyd gains | How | Who decides |
|---|---|---|---|
| 1 Know-how | How to do a kind of job well | A skill file in `~/.flyd/skills/` | Flyd (O1 tier 1) |
| 2 Notice | Something new to watch | A signal descriptor (O2) | Flyd, within a remit; George for personal sources |
| 3 Connect | Reach into a service that already has a connector | An MCP server or an existing Flyd connector, configured | **George, once per service**, shown exactly what it can read and do |
| 4 Build | A new kind of reader, tool or connector | Crew writes it on a Flyd-repo branch with tests | George lands (existing path) |

## Requirements

- **R1 Typed gaps.** When a tool, connector, intake or authority check cannot do what was wanted, it records a **gap**: what was wanted, what was tried, and why (`no_tool | no_connection | no_permission | no_consent | provider_down`). Only `no_tool` and `no_connection` are capability gaps; the others belong to O5 or are transient.
- **R2 Say it once, plainly.** The first time, Flyd tells George in one line that it cannot do that. No offer, no project.
- **R3 Act on repetition or request.** A second occurrence of the same gap, or George saying to fix it, opens a thread on the self-remit. Flyd tries the rungs in order and stops at the first that closes the gap.
- **R4 Rung 3 needs an MCP client.** Flyd has none today. Add one, with: servers pinned by version and digest; each server approved by George once with its tool list shown in plain words; read-only tools classed `read`, everything else `outward` (so always ask); server output treated as untrusted evidence like web content; credentials kept in the existing local accounts store, never in a descriptor or a model prompt.
- **R5 Proof is the replay.** A gap is closed only when the original request, replayed, succeeds and passes an O8 probe. Until then the capability is installed but off.
- **R6 Everything gained can be removed**: delete the file, disconnect the server, revert the branch. Removal takes the tools out of every later turn.
- **R7 Injection cannot buy a capability.** A gap whose "wanted" came from web or tool content rather than George's words or Flyd's own task is quarantined: recorded, never acted on.
- **R8 Flyd knows its gaps** and can list them when asked (feeds the self-model, O6).

## Not doing

No plugin marketplace. No package install chosen by a model without George's approval of that exact server and version. No generated code running outside the crew worktree before it is landed. No credentials created, requested or stored by a model. No rung-4 work for a gap seen once.

## Success measures (on the Mac)

- The same capability gap recurring after it was closed: 0.
- Of gaps seen twice, share closed within 7 days: at least 60%.
- Rung distribution: at least two thirds of closures at rungs 1–3. If most need rung 4, the reader kinds or connector set are too thin.
- George's approvals per closed gap: at most one. Privilege incidents: 0.

**Kill criterion:** if in 60 days fewer than three real gaps are closed at any rung, the gap seam is not catching real failures; fix R1 before anything else.

## Decisions needed from George

May Flyd add an MCP client (rung 3)? Without it, most "connect" gaps fall to rung 4 and wait on code review.

## Depends on

O5 (reasons on refusals), O8 (replay probe), O2 (rung 2), O1 (rung 1 writer), O3 (self-remit thread).

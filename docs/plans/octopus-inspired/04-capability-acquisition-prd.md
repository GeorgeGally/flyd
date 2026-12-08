# PRD O4 — The capability ladder

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Only typed gap recording has an existing independent integration point; MCP and FirstMate ownership need Mac harness inspection. See the live readiness table in [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## Why this shape, and what was rejected

The outcome was right ("an integration gap becomes an owned, verified fix, not a repeated apology"). The design was written against a codebase that does not exist.

- It routed everything through "FirstMate tools / capability manifests" and a "FirstMate registry". FirstMate is the coding boss with an inbox script (`command/firstmate.ts`). It has no registry. Flyd's tools are static TypeScript in `runtime/assistant-tools.ts` and `runtime/personal-tools.ts`.
- It named `intelligence/capabilities/` as an integration target. That directory is the dead authority ledger (see O5).
- It started from a "typed unavailable result". Only the Evidence Engine has one (`capability_unavailable`, `capability_auth_required` in `evidence/types.ts`). Chat tools, connectors and CoS intake say "can't" in prose and nothing is recorded.
- It jumped straight to "Coding Mate implements an adapter". Code is the most expensive and riskiest way to gain a capability and should be the last resort.

## The Octopus idea worth taking

"What it cannot do, it can write", but the usual answer is a descriptor and configuration, not code. Code is for a new *kind* of thing. And the proof is the second time: the same request works without building anything.

## What George gets

*(Illustrative; the service is an example.)*

> George: "Did the Xendit payout for the market land?"
> Flyd: "I can't see Xendit. I've noted it." *(first time: one line, no fuss)*
>
> *The second time he asks, or straight away if he says "sort that out":*
> Flyd: "There's a Xendit connection I can use. If you give it a read-only key it can see balances and payouts and nothing else. OK to connect it?"
> George: "yes"
> Flyd: "The payout landed yesterday."

After that it just works. He is asked exactly once, about access, in plain words.

## The ladder (cheapest rung that works)

| Rung | What Flyd gains | How | Who decides |
|---|---|---|---|
| 1 Know-how | How to do a kind of job well | A skill file in `~/.flyd/skills/` | Flyd (tier T1, O1 writer) |
| 2 Notice | Something new to watch | A signal descriptor (O2) | Flyd, within a remit; George for personal sources |
| 3 Connect | Reach into a service that already has a connector | An MCP server or an existing Flyd connector, configured | **George, once per service** (tier T4: external permission), shown exactly what it can read and do |
| 4 Build | A new kind of reader, tool or connector | The isolated worker writes it (O5); Core pushes the branch | George's `/land` (tier T3) |

## Requirements

- **R1 Typed gaps.** When a tool, connector or intake cannot do what was wanted for lack of ability, it records a **gap**: what was wanted, what was tried, and why (`no_tool | no_connection | provider_down`), reusing the Evidence Engine's existing codes where they apply. Lack of *permission* or *consent* is a refusal, recorded only by O5; a thing is never recorded as both.
- **R2 Say it once, plainly.** The first time, Flyd tells George in one line that it cannot do that. No offer, no project.
- **R3 Act on repetition or request.** A second occurrence of the same gap, or George saying to fix it, opens a thread on the self-remit. Flyd tries the rungs in order and stops at the first that closes the gap.
- **R4 Rung 3 is an MCP client, and not a plugin manager** (George's decision 3). **First step, before any design is fixed: inspect the FirstMate harness on the Mac.** It lives outside this repository (`~/Documents/firstmate`) and could not be read for this plan. If it already has an MCP configuration or client, that is where servers live and Flyd reads through it; the rest of this requirement is then cut down to match. If it does not, an MCP server is one more account in the existing accounts store (extended to hold it), shown and disconnected with the existing `flyd accounts` commands, checked by `flyd doctor`, and kept healthy by the self-remit. There is no catalogue of approved servers in the repo, no marketplace and no new settings surface. Rules: only a server published by the service itself is ever proposed, found from that service's own documentation domain, named with its exact version, and pinned by digest when George approves it (the pin guards against later change, not against a bad package: that judgement is his); approval shows the tools the server actually advertises; **the limit on what it can do is the credential George creates for it** (Flyd asks for a read-only key and says so plainly if the service cannot issue one; Flyd never promises a limit it cannot enforce); tools the server marks read-only run as reads, everything else always asks; in a turn that already contains web or tool content, even MCP reads ask first, because their arguments can carry data out; server output is tainted evidence (O5); George enters the credential himself through the existing local accounts flow, never in chat and never into a model prompt.
- **R5 Proof is the replay, checked by effect.** A gap is closed only when the original request, replayed, succeeds and a probe confirms it. For a read through MCP that needs one new probe type in O8 (the call returned data matching the tool's declared schema), added by code review as part of this work. A model saying it worked does not close a gap.
- **R6 Everything gained can be removed**: delete the file, disconnect the server, revert the branch. Removal takes the tools out of every later turn.
- **R7 Injection cannot buy a capability.** A gap whose "wanted" came from web or tool content rather than George's words or Flyd's own task is quarantined: recorded, never acted on.
- **R8 Flyd knows its gaps** and can list them when asked (feeds the self-model, O6).

## Not doing

No plugin marketplace. No package install chosen by a model without George's approval of that exact server and version. No generated code running as George, ever; it runs as the isolated worker user until he lands it. No credentials created, requested or stored by a model. No rung-4 work for a gap seen once.

## Success measures (on the Mac)

- The same capability gap recurring after it was closed: 0.
- Closures by rung are reported. If most need rung 4, the reader kinds or connector set are too thin.
- Cost to George per connected service: one yes, and creating and entering one scoped key, the same way he connects an account today. Privilege incidents: 0.

**Kill rule:** if the gap list, read after a month of real use, does not match the things Flyd actually could not do, the seam is wrong; fix R1 before building the ladder. There is no target for gaps closed.

## Decision applied

MCP: yes. Each server and its permissions need George's one-time approval. No separate plugin management; FirstMate owns it inside the accounts store and the self-remit.

## Depends on

O5 (reasons on refusals), O8 (replay probe), O2 (rung 2), O1 (rung 1 writer), O3 (self-remit thread).

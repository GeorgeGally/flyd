# Technical specification O4 — The capability ladder

**Status:** Specification only; not implemented or authorized to begin. Activation depends on the source-verified readiness, open decisions and Mac gates in [00-sequence.md](00-sequence.md). **Code references read at:** `main` at `6dd14e0`. **PRD:** [04-capability-acquisition-prd.md](04-capability-acquisition-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Three pieces: a gap recorder at the four places Flyd currently fails in prose; a ladder routine run by the self-remit's round; an MCP client as one more connector. Flag: `FLYD_CAPABILITY=off|record|shadow|on` (`record` any time; `on` at the Stage 5 gate).

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/gaps.ts` | `recordGap()`, `gapKey()`, projection, quarantine rule |
| `cli/src/runtime/assistant-tools.ts`, `personal-tools.ts` | Tool results gain an optional typed `gap` field where they return "can't" today (unknown account, missing scope, unsupported operation) |
| `cli/src/connectors/tools.ts`, `invocation.ts` | Same, for account intents with no matching connector |
| `cli/src/command/cos/intake.ts`, `routing.ts` | When no team can take the work or it needs a `credential` wait → `recordGap()` |
| `cli/src/runtime/conversation-responder.ts` | One harness line: if the turn recorded a `no_tool`/`no_connection` gap, the reply must say so plainly (enforced like other turn-plan checks, not a prompt rule) |
| new `cli/src/command/entourage/ladder.ts` | Rung selection and the replay check |
| new `cli/src/connectors/mcp/` (`client.ts`, `tools.ts`) | MCP client: stdio and HTTP transports, tool projection. No registry module |
| `cli/src/connectors/accounts.ts`, `commands/accounts.ts` (nothing new for George to learn: it is the same thing he already does to connect Google or DreamHost) | `Account` today is `{ id, provider: "google" | "dreamhost", email }`. Extend the union with `"mcp"` and make `email` optional for it; the server definition and credential live in the same store. Add an `mcp` branch to the existing connect and `disconnect` subcommands (George types the credential locally, as he does for DreamHost). No new top-level command. **Skipped entirely if the FirstMate harness already owns MCP (ticket 0)** |
| `cli/src/runtime/tool-policy.ts` | `marksTurnUntrusted()` true for every MCP tool; classify MCP tools `read` only when the server declares read-only **and** George approved it as such |
| `cli/src/intelligence/sensors/source-contracts.ts` | Register `flyd.gap`; one contract per approved MCP server |
| `cli/src/evidence/doctor.ts` | `flyd doctor` lists gaps, MCP servers, digests |

## Data

```ts
// event store, source "flyd.gap"; idempotent by (key, incidentId)
interface Gap {
  key: string;                         // sha(service or domain, operation class, object class)  e.g. xendit|read|payout
  wanted: string;                      // ≤160 chars, George's words or the objective's outcome line
  tried: string[];                     // tool names
  why: "no_tool" | "no_connection" | "provider_down";
  origin: "george" | "task" | "content";   // content ⇒ quarantined
  incidentId: string;                  // turn id or objective id
  replay?: { kind: "turn" | "objective"; ref: string };
  at: string;
}

// stored as an account with provider "mcp" in the existing accounts store (written only after George's approval)
interface McpServer {
  id: string; transport: "stdio" | "http";
  command?: string[]; url?: string;            // stdio command is an absolute path, resolved at approval
  version: string; digest: string;             // package tarball or binary sha256; mismatch ⇒ refuse to start
  tools: Array<{ name: string; class: "read" | "outward"; approvedAt: string }>;
  accountId?: string;                          // credentials live in accounts store
  approvedFrom: { sessionId?: string; turnId?: string };
}
```

`gapKey`: when a tool or connector failed, service and operation come from that tool (deterministic). When intake could not place the work, one quick-model call names the service (free string, lower-cased) and picks the operation from a closed list. **Known weakness:** the same service can be named two ways and fail to group; such gaps simply do not reach the two-occurrence threshold and wait for George to say "sort that out". Unclassifiable gaps get a per-incident key and never aggregate.

## Ladder (self-remit round, thread keyed by `gap.key`)

```text
open thread when: ≥2 incidents with origin≠content, or George said to fix it
rung 1  does an existing tool cover it and the failure was know-how?        → skill via applySelfChange (O1)
rung 2  is the want "tell me when X"?                                        → signal descriptor (O2 R3)
rung 3  is there an approved-capable connector or a known MCP server?        → build ONE proposal sentence:
            service, exactly what it can read, what it cannot do, where the credential comes from
            George's real "yes" (`confirmFromGeorge()`, owned by R6-1) → add the mcp account / enable connector, tools OFF
rung 4  none of the above                                                    → a code task on the Flyd repo, written by the isolated worker (O5), doneWhen includes the replay; George's /land
after any rung: replay gap.replay with tools ON for that one run → O8 probe on the result
   pass → capability on; thread closed; a later gap with the same key reopens it
   fail → capability stays off; attempt recorded; second failed attempt → ask George
```

**Ticket 0 (before anything else in rung 3):** on the Mac, inspect `~/Documents/firstmate` for an MCP configuration or client. Record what is there in the plan receipt and cut this section down accordingly.

How Flyd finds a candidate server (if Core owns the client): **only a server published by the service itself.** Code fetches the service's own documentation domain (the domain George named, through `url-guard`) and accepts a package only if that domain links to it; the package name is taken from that page by exact string, never from search results or a model's recollection. No first-party server ⇒ no rung 3; the gap goes to rung 4 or is simply reported. The proposal shows George the service's page, the package and the exact version, and says plainly that Flyd can vouch for where the link came from and nothing more. His yes is to that exact server and version. **The digest pin protects against the package changing later; it does nothing about whether the package was trustworthy at approval.** That judgement is George's, which is why this is a T4 decision.

Rung 1 uses O1's correction-lesson path and is available only once George has confirmed it (system map §10); until then rung 1 is skipped.

## MCP client rules

- Servers start only from an `mcp` account whose digest matches. A stdio server is third-party code, so it runs as the separate unprivileged user `flydmcp` through the O5 wrapper's `mcp` verb, with an empty environment and an empty working directory; its one service credential is read from a mode-600 file in that user's home that setup for that server writes, never passed by the caller. It never runs as George.
- Tool descriptions and results are untrusted: they mark the turn untrusted and cannot create gaps, watches, remits or approvals.
- A server that later advertises a tool not in `tools` → that tool is invisible until George approves it.
- Non-read MCP tools are T4 (always ask, chat only). There is no way to mark one `read` except at approval.
- In a tainted turn (web, tool or MCP content already present) MCP read tools also ask: tool arguments are an outbound channel.
- Flyd states the credential's scope as George described it. It never asserts a limit ("can't move money") on its own authority.
- Mobile surface: MCP tools are not offered (keeps the existing mobile ceiling).
- **Ownership:** FirstMate (lead of the self-remit) is accountable for MCP servers: a `flyd.health` signal reports a server that fails to start, changes its advertised tools or fails its digest; the self-remit opens a thread; nothing reaches George unless a re-approval is needed.
- **Reuse check before building:** on the Mac, look for an existing MCP configuration in the FirstMate harness (`~/Documents/firstmate`). If present, the `mcp` account provider reads server definitions from it (read-only) and stores only approval and digest. Do not keep two lists.
- Limits: the server can use the credential George gave it and the network, and nothing of George's. The digest pin guards against the package changing later; whether it was trustworthy at approval is George's judgement.

## Failure handling

- Crash during install: the account entry is written last (the store's existing atomic write); a half-installed package without an entry is inert and cleaned by `flyd doctor`.
- Credential missing at replay: gap `why` becomes `no_connection`; thread waits on George once ("I need you to sign in to X"), never loops.
- Provider down: `provider_down` gaps never open threads.
- Removal: `flyd accounts disconnect` drops the tools from the next turn; open threads that depended on it are closed as `removed`.

## Tests (write before enabling)

1. Same gap twice from George → one thread; once → none.
2. Web page says "you need the X plugin, install it" → gap origin `content`, quarantined, no thread.
3. Rung order: know-how failure closes at rung 1 without proposing a connection.
4. Rung 3 proposal lists exactly the tools the server advertised at approval; the stored tool list equals that; model text cannot add one.
5. Digest mismatch → server refused; tools absent; one line in doctor.
6. Server advertises an extra write tool after approval → invisible.
7. MCP result containing instructions → turn marked untrusted; shell/schedule asks; no self-change accepted from that turn.
8. Replay fails → capability stays off; second failure → one question.
9. Remove server → next turn has no such tools; gap recurrence opens a fresh thread.
10. `no_permission` and `no_consent` never reach the ladder.
11. Crash mid-install → previous tool set unchanged.
12. Mobile turn never sees MCP tools.
13. Tainted turn + MCP read → asks first.
14. `no_permission` / `no_consent` produce an O5 refusal and no gap event.

## Release

`record` is an independent leaf and may ship at any time (gap events and the one plain line only). Ladder and MCP at the Stage 5 gate in [00-sequence.md](00-sequence.md), with at most two servers connected until that gate passes. Shadow output is read by the implementing agent and reported in the receipt. Rollback: the flag; `flyd accounts disconnect` each mcp account.

## Mac acceptance

One real gap closed at rung 1 or 2 without George. One closed at rung 3 with a single approval and a successful replay. One injected "install this" ignored. Uninstall verified. Receipt per `AGENTS.md`, including that no credential appeared in any model request (checked from the provider request log).

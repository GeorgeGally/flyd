# Technical specification O4 — The capability ladder

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [04-capability-acquisition-prd.md](04-capability-acquisition-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

Three pieces: a gap recorder at the four places Flyd currently fails in prose; a ladder routine run by the self-remit's round; an MCP client as one more connector. Flags: `FLYD_GAPS=off|on` (recording), `FLYD_LADDER=off|shadow|on`, `FLYD_MCP=off|on`. All ship `off`.

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/gaps.ts` | `recordGap()`, `gapKey()`, projection, quarantine rule |
| `cli/src/runtime/assistant-tools.ts`, `personal-tools.ts` | Tool results gain an optional typed `gap` field where they return "can't" today (unknown account, missing scope, unsupported operation) |
| `cli/src/connectors/tools.ts`, `invocation.ts` | Same, for account intents with no matching connector |
| `cli/src/command/cos/intake.ts`, `routing.ts` | When no team can take the work or it needs a `credential` wait → `recordGap()` |
| `cli/src/runtime/authority.ts` (O5) | Refusal reason `no_capability` → `recordGap()` |
| `cli/src/runtime/conversation-responder.ts` | One harness line: if the turn recorded a `no_tool`/`no_connection` gap, the reply must say so plainly (enforced like other turn-plan checks, not a prompt rule) |
| new `cli/src/command/entourage/ladder.ts` | Rung selection and the replay check |
| new `cli/src/connectors/mcp/` (`client.ts`, `registry.ts`, `tools.ts`) | MCP client: stdio and HTTP transports, pinned servers, tool projection |
| `cli/src/connectors/accounts.ts` | MCP server credentials stored like other accounts |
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
  why: "no_tool" | "no_connection" | "no_permission" | "no_consent" | "provider_down";
  origin: "george" | "task" | "content";   // content ⇒ quarantined
  incidentId: string;                  // turn id or objective id
  replay?: { kind: "turn" | "objective"; ref: string };
  at: string;
}

// ~/.flyd/mcp/<server-id>.json   (written only after George's approval)
interface McpServer {
  id: string; transport: "stdio" | "http";
  command?: string[]; url?: string;            // stdio command is an absolute path, resolved at approval
  version: string; digest: string;             // package tarball or binary sha256; mismatch ⇒ refuse to start
  tools: Array<{ name: string; class: "read" | "outward"; approvedAt: string }>;
  accountId?: string;                          // credentials live in accounts store
  approvedFrom: { sessionId?: string; turnId?: string };
}
```

`service`, `operation class` (read/write/watch) and `object class` in `gapKey` come from the tool that failed (connectors know their service) or, for intake, from a quick-model classification constrained to a closed list of operation classes. Unclassifiable gaps are recorded with a per-incident key and never aggregate.

## Ladder (self-remit round, thread keyed by `gap.key`)

```text
open thread when: ≥2 incidents with origin≠content, or George said to fix it
rung 1  does an existing tool cover it and the failure was know-how?        → skill via applySelfChange (O1)
rung 2  is the want "tell me when X"?                                        → signal descriptor (O2 R3)
rung 3  is there an approved-capable connector or a known MCP server?        → build ONE proposal sentence:
            service, exactly what it can read, what it cannot do, where the credential comes from
            George's real "yes" (same confirmation rule as R6-1) → write McpServer / enable connector, tools OFF
rung 4  none of the above                                                    → crew task on the Flyd repo (existing self-improve path), doneWhen includes the replay
after any rung: replay gap.replay with tools ON for that one run → O8 probe on the result
   pass → capability on; thread closed; SelfChange-style expectation: gap.key must not recur (O1 R4/R5)
   fail → capability stays off; attempt recorded; second failed attempt → ask George
```

How Flyd finds a candidate MCP server: a fixed, hand-maintained list in the repo (new file `cli/agent/mcp-known.json`: service → package, version, digest, read-only tool names). A server not on the list is rung 4 work to add it to the list, reviewed like code. A model never picks a package name.

## MCP client rules

- Servers start only from an `McpServer` file whose digest matches. stdio servers run with a cleared environment plus the one credential variable they need; working directory is an empty per-server folder.
- Tool descriptions and results are untrusted: they mark the turn untrusted and cannot create gaps, watches, remits or approvals.
- A server that later advertises a tool not in `tools` → that tool is invisible until George approves it.
- `outward`-class MCP tools follow O5 rule 1 (always ask, chat only). There is no way to mark one `read` except at approval.
- Mobile surface: MCP tools are not offered (keeps the existing mobile ceiling).
- Honest limit: this is not an OS sandbox. A stdio server is George-approved code running as George. The digest pin and the approval sentence are the control.

## Failure handling

- Crash during install: `McpServer` file is written last (temp + rename); a half-installed package without a file is inert and cleaned by `flyd doctor`.
- Credential missing at replay: gap `why` becomes `no_connection`; thread waits on George once ("I need you to sign in to X"), never loops.
- Provider down: `provider_down` gaps never open threads.
- Removal: deleting the file or `flyd accounts remove` drops the tools from the next turn; open threads that depended on it are closed as `removed`.

## Tests (write before enabling)

1. Same gap twice from George → one thread; once → none.
2. Web page says "you need the X plugin, install it" → gap origin `content`, quarantined, no thread.
3. Rung order: know-how failure closes at rung 1 without proposing a connection.
4. Rung 3 proposal lists exactly the tools in `mcp-known.json`; model text cannot add one.
5. Digest mismatch → server refused; tools absent; one line in doctor.
6. Server advertises an extra write tool after approval → invisible.
7. MCP result containing instructions → turn marked untrusted; shell/schedule asks; no self-change accepted from that turn.
8. Replay fails → capability stays off; second failure → one question.
9. Remove server → next turn has no such tools; gap recurrence opens a fresh thread.
10. `no_permission` and `no_consent` never reach the ladder.
11. Crash mid-install → previous tool set unchanged.
12. Mobile turn never sees MCP tools.

## Rollout

`FLYD_GAPS=on` first (recording and the one plain line only) for two weeks: read the gap list to check the seam catches real failures and keys aggregate sensibly. Then `FLYD_LADDER=shadow` (threads and would-be rungs recorded). `FLYD_MCP=on` only after George's decision and with at most two servers from the known list. Rollback: flags; delete `~/.flyd/mcp/`.

## Mac acceptance

One real gap closed at rung 1 or 2 without George. One closed at rung 3 with a single approval and a successful replay. One injected "install this" ignored. Uninstall verified. Receipt per `AGENTS.md`, including that no credential appeared in any model request (checked from the provider request log).

# Flyd's models and their settings

Which model does which job, the rule that keeps every text and vision model on a plan
George already pays for, and every setting that changes it. `flyd doctor`
prints the live assignment; `cli/src/lib/model-setup.ts` is the same answer in
code.

## One config: `~/.flyd/models.json`

Every job's models live in one file, like firstmate's crew-dispatch: each job
lists `{provider, model}` entries in order (the first answers, the rest are its
fallbacks), plus a `banned` list no job ever uses. The defaults are in
`cli/src/runtime/model-routing.ts`; the file overrides any part of them (a job
it doesn't list keeps its default). `.env` holds keys only. Swapping a model or
dropping a provider is a one-line edit, picked up on the next call:

```json
{
  "banned": [],
  "imagesOnly": [],
  "payPerUse": [],
  "jobs": {
    "chat":       [{ "provider": "opencode-go", "model": "deepseek-v4.1-flash" }, { "provider": "codex", "model": "default" }],
    "quick":      [{ "provider": "opencode-go", "model": "deepseek-v4.1-flash" }],
    "background": [{ "provider": "opencode-go", "model": "deepseek-v4.1-flash" }],
    "worker":     [{ "provider": "opencode-go", "model": "deepseek-v4.1-flash" }],
    "crew":       [{ "provider": "claude", "model": "default", "effort": "xhigh" }],
    "design":     [{ "provider": "claude", "model": "opus", "effort": "xhigh" }],
    "images":     [{ "provider": "codex", "model": "default" }],
    "checker":    []
  }
}
```

That is the default, written out. Providers on a plan: `opencode-go` (DeepSeek
on the OpenCode Go plan), `claude` (Claude Code on George's subscription),
`cursor` (`cursor-agent`), `codex` (the ChatGPT/Codex allowance). Providers that
bill per call, by their keys: `anthropic`, `openai`, `openrouter`,
`commandcode`, `opencode`; none is used unless `payPerUse` names it (next
section). `banned` entries match anywhere in `provider:model`, so a model
family name bans it through any provider; nothing is banned by default. A broken file is reported and the defaults
are used. `FLYD_MODELS_PATH` points at another file.

A `claude` entry in `crew` or `design` may name an `effort` (`low`, `medium`,
`high`, `xhigh`, `max`); without one it is `xhigh`. Every Claude Code session
that works in a folder (a crewmate, a Designer editing a project) starts on
Flyd's fixed setup, not George's personal one: an explicit `--model` and
`--effort`, no connector (MCP) server, and none of his hooks
(`claudeWorkerArgs` in `cli/src/command/design-claude.ts`). His skills still
load, so the taste skills Flyd writes reach the workers. A crew task records
the model its session reported (`sessionModel`).

## Subscriptions only

George's standing rule: every text and vision model call runs on a plan he
already pays for, never on a key that bills per call. Voice is exempt by his
choice, and Jev is not covered (see the end of this section). The guard is code, not configuration
(`billsPerCall` and `refusePayPerUse` in `cli/src/runtime/model-routing.ts`):

- No default lists a pay-per-use provider, and a `models.json` entry that does
  is dropped from its job. A job left with no model fails and says so; it never
  moves to a paid one.
- A connection to a pay-per-use endpoint is refused before any request is sent,
  however it was named: a model id, `FLYD_PROVIDER`, `FLYD_MODEL_API_KEY`, a
  base URL, a caller's own key. The same check sits in the coding worker, reply
  summaries, typing prediction, search rewrites, dictation cleanup and
  OpenAI's hosted web search.
- What counts as a plan is a fixed list: `opencode-go`, `claude`, `cursor`,
  `codex`, and a model on this machine (a loopback endpoint). Anything else,
  including an endpoint nobody has named, bills per call.

The only way through is `"payPerUse": ["anthropic"]` in `~/.flyd/models.json`:
one named provider at a time, empty by default, and only George adds to it.
Having a key in `.env` allows nothing.

The rule covers the text and vision models only. Voice (transcription,
dictation, LIVE and spoken replies) is exempt by George's choice: it goes to
OpenAI on `OPENAI_API_KEY` and bills per use, since no plan serves it. The
hosted Jev System-1 predicates on TypeSafe (`TYPESAFE_API_KEY`) are not covered
either and also bill per use; no decision has been made on them. No guard sits
on either.

## OpenCode is only for DeepSeek

George's standing rule: no route, fallback, default, typing prediction, summary
or coding worker sends a non-DeepSeek model through `opencode` or `opencode-go`.
It is code, not configuration (`breaksOpenCodeRule` in
`cli/src/runtime/model-routing.ts`): a `models.json` entry that breaks it is
dropped, and an environment variable that would (a model name, `FLYD_PROVIDER`,
or a base URL at opencode.ai) is refused. DeepSeek itself is allowed.

## Which providers Flyd may use

By default DeepSeek V4.1 Flash on OpenCode Go does chat, quick, background and
coding-worker calls. Chat has Codex on George's ChatGPT plan behind it: when
the OpenCode Go plan is down or at its limit, Codex answers, and DeepSeek leads
again once it can (a failed provider is retried after ten minutes). The quick,
background and coding-worker jobs have no fallback: while DeepSeek cannot
answer they fail or wait, so routine calls never drain the ChatGPT plan. The
one exception is the Chief of Staff's own reading of handed-off work (intake,
joining results, the wording of a report: `cosModelChain` in
`cli/src/command/cos/tick.ts`), which runs on the quick models and then chat's,
so work George hands off is not left unread while the quick model is out. The
`claude` and `cursor` crew/design runners remain their existing CLI
subprocesses. The checks live in `cli/src/runtime/provider-policy.ts` and read
the config. Flyd's own `openai:…` models bill the separate `OPENAI_API_KEY`, so
the subscription rule refuses them; they are not the ChatGPT plan.

A `codex:default` (or `codex:<model>`) entry in a text job is one ephemeral
`codex exec` on the host's signed-in Codex CLI per call
(`cli/src/lib/codex-chat.ts`): read-only sandbox, no approvals, Codex's apps,
plugins, hooks, browser, computer use, image generation and web search off.
Codex only writes text, so it asks for one of Flyd's tools by ending its reply
with a `<tool_call>` block (`cli/src/lib/codex-tools.ts`). Core reads the block,
runs the tool through the same handler and policy as any other model's call
and shows Codex the result in its next run, so handing work off, saving a
memory and looking things up work whichever model answers. A tool not on offer
or a block that cannot be read runs nothing, a tool's result is never read for
blocks, and a turn gets at most four tool rounds, each a whole Codex run. A
used-up plan counts as a quota wall and the chain moves on. `FLYD_CODEX_BIN` names the CLI.
The coding worker cannot use Codex. `"imagesOnly": ["codex"]` keeps Codex to
images. The phone server on apps1 lists Codex behind DeepSeek for every text
job (`deploy/mobile/models.subscriptions.json`).

## Who answers what

| Job (`jobs.<name>`) | Default | Notes |
| --- | --- | --- |
| `chat`: Flyd window, TUI, overlay invocations, background agenda runs, the watch's one judgement | DeepSeek V4.1 Flash on OpenCode Go, then Codex on the ChatGPT plan | Codex uses Flyd's tools through a text protocol, a few rounds a turn |
| `quick`: query rewrites, the view's routing, retold answers, status lines, typing prediction, reply summaries | DeepSeek V4.1 Flash on OpenCode Go | Reply summaries fall back to Claude or xAI Grok only where `payPerUse` names `anthropic` or `xai` |
| `background`: learning, synthesis, curation, the news edition, the council, taste | DeepSeek V4.1 Flash on OpenCode Go | |
| `worker`: overlay questions (fn key, text and voice), LIVE's look-ups and actions, `flyd code` | DeepSeek V4.1 Flash on OpenCode Go | Each entry needs its provider's key. Screenshots go to this job: DeepSeek V4.1 Flash on OpenCode Go reads images (checked live 2026-12-15) |
| `crew`: `flyd crew`, `start_coding_task` | Claude Code (`claude -p`) on George's subscription; `default` means Sonnet | `claude/<model>` or `cursor/<model>`; later entries are backups a refused crewmate moves to in the same worktree. None by default: a limited Claude waits |
| `design`: the Creative Director, Flyd's review of a lab, the Designers | Claude Opus through the `claude` CLI on George's subscription, never the metered `CLAUDE_API_KEY` | The first `claude` entry is used; `FLYD_CLAUDE_BIN` names the CLI. A plan limit or missing login stops the lab and George is told why |
| `images` | Codex (the ChatGPT/Codex allowance) | The only job allowed on a provider listed in `imagesOnly` |
| `checker`: the Chief of Staff's acceptance check, the crew's independent diff review, a background job's checker turn | Empty: another model family than the one that built the work, picked from the text jobs' models (`chat`, `quick`, `background`) | A checker of the builder's own family shares its blind spots (`checkerModelChain` in `cli/src/lib/config.ts`, families from `modelFamily` in `model-routing.ts`). Listing entries here limits the choice to them. Only when no other family is configured does each check run on the models it used before (quick, background, chat). |

DeepSeek thinks by default, so a call whose answer is capped at 1,024 tokens
or fewer (typing prediction, reply summaries, short quick calls) is sent with
thinking disabled; longer calls keep it.

OpenCode Go entries need `OPENCODE_API_KEY`. Where `payPerUse` allows them,
Anthropic entries run while `CLAUDE_API_KEY` is set, `FLYD_CLAUDE` isn't `0`
and the month is under its cap, and CommandCode entries need
`COMMANDCODE_API_KEY`. Fallback is allowed for
safe quota, provider-outage, or explicitly configured budget denials only while
no unrepeatable effect has occurred. **Policy refusals, invalid requests and
authentication errors never trigger a model switch.** Quota/outage failures
cool down for ten minutes.

## What must be set

With `OPENCODE_API_KEY` set (in `flyd/.env` or `~/.flyd/config.json`), every
text and coding-worker job runs on the default models. OpenCode Go uses its
OpenAI-compatible API at `https://opencode.ai/inference/go/v1` (requests need a
flyd user agent plus `x-opencode-session` or the API returns 400
MissingSessionID, so Flyd sends both).

The rest of this section, prompt caching and the monthly cap apply only where
`payPerUse` names `anthropic`. A **user-level key**
(`sk-ant-usr…`, not scoped to a workspace) is rejected by the API unless each
request names a workspace, so such a key also needs `CLAUDE_WORKSPACE_ID`
(console.anthropic.com → Settings → Workspaces). A workspace-scoped key needs
nothing else.

## Prompt caching

Flyd's long standing instructions (SOUL, how it talks, its tool list) are
marked as a cacheable prefix, as are the tool definitions and the growing
history inside each tool loop. Every tool round and the next turn re-read them
from cache at a tenth of the input price. The per-turn parts (the plan, memory,
the conversation) follow the cached prefix.

## Monthly spend cap

Every pay-per-use Claude call Flyd makes is priced
from its reported token usage and added to this calendar month's total in
`~/.flyd/claude-spend.json`. At 80% of the cap George gets one notification and
an inbox note for his next briefing; at 100% Claude drops out of every chain
until the 1st and he hears that once too.

## Optional unified metered budget

The shared model budget is off by default and does not alter model routing
until `FLYD_TOTAL_METERED_MONTHLY_CAP_USD` is explicitly configured.
When enabled, Flyd checks each API-model request *before* dispatch, including
one-shot calls, agent turns, checks, probes, streaming transports,
query expansion, typing predictions, dictation cleanup, reply summaries,
and direct coding-worker API requests.

Every eligible route needs an exact `provider:model` classification in
`FLYD_METERED_PRICES_FILE` (or `FLYD_METERED_PRICES_JSON`). Unknown-price
routes fail closed; they cannot become a surprise paid fallback.

An example classification, **with placeholder prices, not real tariffs**, is:

```json
{ "anthropic:claude-sonnet-5-5": { "kind": "metered", "input": 0, "output": 0 } }
```

Use `kind: "metered"` with verified `input` and `output` USD per million
tokens (optional `cacheRead` and `cacheWrite`) for any paid API model.
The `included` classification is a user assertion of a prepaid or subscription
allowance; Flyd never infers it. `FLYD_PROVIDER_MONTHLY_CAPS_JSON` optionally
enforces additional provider-specific ceilings.

Flyd reserves conservative exposure under a file lock and settles it from
the provider's returned token usage. Network ambiguity and absent usage retain
the hold rather than claiming money was refunded. The ledger is stored in
`~/.flyd/metered-budget.json`; `work_status` exposes spent, held, and unknown
amounts without claiming these are provider invoices.

**Limitations:** local reservations are not an exact billing ceiling for
provider-side hidden overhead, taxes, offline/CLI billing or external account
usage. Provider-invoice reconciliation is still required. To roll back, unset
the shared-budget environment variable; no ledger records are deleted.
## Token usage

Every call Flyd makes itself, on the Anthropic API or the OpenAI-style client
(OpenCode Go, OpenAI, OpenRouter, CommandCode, xAI: reply summaries, composer
predictions, dictation cleanup and query rewrites included), adds its tokens
to its source's day in `~/.flyd/token-usage.json` (`cli/src/lib/token-usage.ts`,
62 days kept; no price for non-Anthropic calls), and one line to the per-call
trail `~/.flyd/claude-usage.jsonl` (model, source, tokens; never prompt text).
Each agenda-tick job records under its own source, `runtime/agenda-tick:<job>`.

## Environment variables

| Variable | Default | Effect |
| --- | --- | --- |
| `CLAUDE_API_KEY` | — | Anthropic key for Flyd's Claude calls; `ANTHROPIC_API_KEY` is read when it is unset |
| `CLAUDE_WORKSPACE_ID` | — | Workspace for a user-level key (`ANTHROPIC_WORKSPACE_ID` also read) |
| `FLYD_MODELS_PATH` | `~/.flyd/models.json` | Where the model config is read from |
| `FLYD_CLAUDE` | on | `0` keeps Claude out of every job |
| `FLYD_CLAUDE_CHAT_EFFORT` | `medium` | Sonnet's effort for chat turns (`low` answers faster, checks in more) |
| `FLYD_CLAUDE_MONTHLY_CAP_USD` | `100` | Monthly Claude spend cap in US dollars |
| `FLYD_TOTAL_METERED_MONTHLY_CAP_USD` | unset | Explicit cross-provider API model budget; blocks unknown prices when enabled |
| `FLYD_METERED_PRICES_FILE` | unset | Exact local provider:model tariffs and declared included allowances |
| `FLYD_PROVIDER_MONTHLY_CAPS_JSON` | unset | Optional per-provider USD ceilings |
| `FLYD_METERED_BUDGET_FILE` | `~/.flyd/metered-budget.json` | Atomic recorded/held/unknown spend ledger |
| `FLYD_CLAUDE_USAGE_LOG` | `~/.flyd/claude-usage.jsonl` | Path of the per-call usage trail (all providers); `0` or `off` turns it off |
| `FLYD_TOKEN_USAGE_FILE` | `~/.flyd/token-usage.json` | Where tokens per source per day are kept |
| `OPENCODE_API_KEY` | — | Key for `opencode`/`opencode-go` entries, DeepSeek models only |
| `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `COMMANDCODE_API_KEY` | — | Keys for `openai`, `openrouter` and `commandcode` entries |
| `FLYD_ROUTING_FALLBACK_MODEL` | — | Pins the view router to one exact model |
| `FLYD_PREDICTION_MODEL` | the quick job's first model | Pins typing prediction to one exact model |
| `FLYD_PREDICTIONS` | on | `0` turns typing prediction off |
| `FLYD_VIEW_ANTHROPIC_MODEL` | — | Explicit Anthropic model for reply summaries |
| `FLYD_VIEW_XAI_MODEL` | `grok-4-fast-non-reasoning` | Summaries' xAI model |
| `FLYD_VIEW_SUMMARIES` | on | `0` turns model summaries off |
| `FLYD_DICTATE_MODEL` | — | Dictation cleanup model (unchanged by Claude) |

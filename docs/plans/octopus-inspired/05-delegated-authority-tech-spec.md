# Technical specification O5 — One authority across five tiers

**Status:** Plan only. **Reviewed against:** `main` at `6dd14e0`. **PRD:** [05-delegated-authority-prd.md](05-delegated-authority-prd.md). **System map:** [00-system.md](00-system.md).

## Shape

One pure function for Flyd-initiated work, a Core-side lander working from Core's own clone, a diff classifier and a taint mark. `tool-policy.ts` is not rewritten: for a chat turn, `formAuthority` returns `decideToolCall`'s answer. Flag: `FLYD_AUTHORITY=legacy|shadow|on`.

## Code touched

| File | Change |
|---|---|
| new `cli/src/runtime/authority.ts` | `formAuthority()`, refusal recorder, `isTainted()` |
| new `cli/src/runtime/change-class.ts` | `classifyDiff(files, remit)` → `declarative | executable` |
| new `cli/src/command/cos/lander.ts` | `landBranch(objective, run)`: fetch into Core's own mirror clone (`~/.flyd/work/<projectId>.git`), read the named branch's diff, form authority, fast-forward push or ask, then probes. Never touches George's working copy |
| `cli/src/runtime/tool-policy.ts` | Unchanged logic. `decideToolCall` is called through `formAuthority` so there is one entry point |
| `cli/src/command/firstmate.ts` | `firstmateRequestBody()` gets a second form for Flyd-initiated requests (`request.initiatedBy === "flyd"`). Three places change, all in that function: (1) the heading "ORIGINAL REQUEST — preserve this wording as authority" becomes "FLYD-GENERATED BRIEF — this is not George's wording"; (2) a line `DELIVER ON BRANCH: flyd/<objectiveId>-<runKey>` is added; (3) the RETURN CONTRACT sentence that delegates "merging finished, reviewed, green work, syncing or pushing it" is replaced by "Push only the named branch. Do not merge, do not push any other ref, do not deploy. Flyd lands it." The `sendMessage` note for `message.from === "flyd"` gets the same replacement for such runs. George-origin requests are byte-identical to today |
| `cli/src/command/coding.ts` | `CodingDispatchInput` (a closed field list today) and the request it assembles gain `initiatedBy` and `deliverBranch`, passed through to the `DomainRequest`. `source` is not reused for this (`dispatch.ts` hard-codes `"chat"`, and `"flyd"` there means a note) |
| `cli/src/crew/self-improve.ts` | **The daily self-improvement job dispatches Flyd-repo fixes to FirstMate directly** (`dispatchCodingDomain` with `source: "self-improvement"`, no objective) whenever FirstMate is installed; crew is only the fallback. Today that request carries the George-authority body, so FirstMate may merge Flyd code unreviewed. It now sets `initiatedBy: "flyd"` and a `deliverBranch`, and its result goes through the lander under the Flyd-repo allowlist, exactly like the crew path |
| `cli/src/command/types.ts` | `DomainRequest.initiatedBy?: "george" | "flyd"`; `DomainRequest.deliverBranch?: string`. No change to `DomainResult`: Core does not parse the branch out of prose, it reads the ref it named |
| `cli/src/command/cos/dispatch.ts`, `tick.ts` | For objectives with `origin.surface` `round` or `initiative` only: form before dispatch and re-dispatch; set `initiatedBy` and `deliverBranch`; on a settled run call `lander`. Final acceptance in `tick.ts` gets a separate branch for these runs: today a coding result is treated as proven by a merged pull request (the acceptance prompt around line 1036); for a Flyd-initiated run nothing is merged yet, so acceptance is the probe items on the branch and the merged-PR reading is not used. Objectives George originated (`chat`, `view`, `live`, `agenda`) take today's path untouched and are never asked for a remit |
| `cli/src/command/cos/types.ts` | `Objective.taint?: { source: string; at: string }`; `PlannedRun.deliver?: "branch"` |
| `cli/src/command/entourage/responsibilities.ts` | `mayDo: { look, prepare, landDeclarative }`, `declarativePaths?`; notebook threads gain `taint?` |
| `cli/src/runtime/initiative/mandate.ts` | Mandate is an input: `origin: initiative` ⇒ ceiling look (unchanged in effect) |
| `cli/src/crew/crew.ts` | `landsOnItsOwn()` additionally requires `classifyDiff(files, flydRepoAllowlist) === "declarative"`. Executable diffs wait for `/land` |
| `cli/src/command/design-mate.ts` | Commit to George's project copy for a round-origin lab goes through `lander` |
| `cli/src/runtime/assistant-tools.ts` | Tool list filtered by the formed result for non-chat actors |
| `cli/src/intelligence/sensors/source-contracts.ts` | Register `flyd.authority` |
| dead modules | Deleted in Stage 0 (below) |

## Data

```ts
interface AuthorityContext {
  actor: { kind: "flyd-chat" | "cos" | "lead-round" | "worker" | "crew" | "design"; lead?: LeadId };
  // chat only: passed straight to decideToolCall, which already handles article, touchesSecret, whatsapp deny, followUp, declined, sessionAllowed, autonomy
  chat?: { name: string; input: Record<string, unknown>; state: ToolPolicyState };
  // Flyd-initiated work:
  action?: "read" | "prepare" | "land" | "method" | "outward";
  origin?: Objective["origin"]["surface"];                 // chat | view | agenda | live | initiative | round
  remit?: { id: string; state: "active"|"paused"|"revoked"; acceptanceCurrent: boolean;
            mayDo: { look: boolean; prepare: boolean; landDeclarative: boolean }; declarativePaths: string[]; isSelfRemit: boolean };
  consent?: { required: string[]; revoked: string[] };
  tainted?: boolean;
  surface?: "mac" | "mobile";
  change?: { files: Array<{ path: string; mode: string; status: string }>; lines: number; probesPassed: boolean; singleCommit: boolean; repo: "george" | "flyd" };
}
interface Authority { level: "allow" | "ask" | "never"; tier: 0|1|2|3|4; reason?: RefusalReason; inputs: string /* sha, for replay */ }
```

## Formation

```text
actor is flyd-chat  → return decideToolCall(chat.name, chat.input, chat.state) mapped to Authority. Nothing else applies.

objective originated by George (surface chat | view | live | agenda) → today's behaviour, unchanged; no remit needed. Nothing below applies.

otherwise (Flyd-initiated: surface round | initiative, or a self-remit thread) start from "allow" and take the most restrictive of every line that applies:
  outward                                              → never            (T4; background work cannot)
  remit missing, not active, or acceptance not current → never (paused)
  any required consent revoked                         → never (no_consent)
  origin initiative                                    → read only
  tainted                                              → read only; no method change; no landing (tainted)
  surface mobile                                       → existing mobile ceiling
  read                                                 → needs mayDo.look                          (T0)
  prepare                                              → needs mayDo.prepare; lead may only use its LEADS domains
  method                                               → only via applySelfChange and its path table (T1)
  land, repo george                                    → allow iff mayDo.landDeclarative ∧ classifyDiff = declarative
                                                         ∧ lines ≤ 200 ∧ probesPassed ∧ singleCommit   (T2)
                                                         else ask ("land it?" through the decision handover)  (T3)
  land, repo flyd                                      → allow iff classifyDiff = declarative under the Flyd-repo allowlist
                                                         else ask (George's /land)
```

There are no widening rules. `sessionAlways` and `FLYD_AUTONOMY=full` live inside `decideToolCall` and so reach only George's chat turns.

**`classifyDiff`** → `executable` if any file: has an extension outside the prose/content set; is not under `remit.declarativePaths`; changes mode; is a symlink or rename onto a non-matching path; or is one of: workflow files, package manifests, lockfiles, Dockerfiles, env files, anything under `scripts/`, `bin/`, `migrations/`, `.github/`. Default prose/content set: `.md`, `.mdx`, `.txt`, plus paths George named in the proposal.

**Flyd-repo allowlist (what may self-land):** `cli/agent/flyd-skills/**`, `cli/agent/design-skills/**`, `cli/agent/flyd-roles/**`, and `docs/**` except `docs/product/**` and `AGENTS.md`. Everything else in the Flyd repo, including all of `cli/src/`, tests, `package.json` and CI, is executable or governs execution and waits for George. An allowlist is used because a denylist of sensitive files cannot be made complete (a fix could instead edit a test, a call site or a probe).

## The lander

```text
run settles
→ git fetch origin into Core's mirror clone; branch = flyd/<objectiveId>-<runKey> (the name Core put in the brief)
     branch missing → objective short ("no branch delivered"); thread records the attempt; stop
→ base = merge-base(default, branch);  diff = base..branch
→ probe run_commits_not_on_default: none of the branch's own commits is reachable from origin/<default>
     fails → the work reached default by another route (worker ignored the brief, or George landed it himself):
             if George's turn since dispatch said to land it → fine, close as landed
             else → objective short; remit paused; one line to George
→ O8 outcome probes for the objective (CI on the branch, etc.)
→ outcome must be verified or reviewed (never short/unverified) to go further
→ formAuthority({ action: "land", change, remit, … })
     allow (T2, requires verified) → git push origin <branchHead>:<default>, fast-forward only
            rejected (default moved)  → no force; re-fetch; if the diff still classifies and CI is green on the rebased branch → retry once; else ask
     ask (T3) → one "land it?" with the probe claims; his yes → the same fast-forward push; rejected → tell him it needs a rebase, re-dispatch once
→ after a T2 landing, re-read CI at the new head; red → one `git revert` commit pushed by Core, thread note, one line to George
```

Core pushes with the project's existing git credentials. **This is new behaviour**: today the rule that a plain push of George's own work is routine lives in `decideToolCall` and covers his chat turns only. A background fast-forward push by Core, after his "land it" or under T2, is added to `AGENTS.md` in the same change (system map §9).

**Where the remote and default branch come from.** `Project` (`council/projects.ts`) holds only local roots (`repos: string[]`). The remit names **one** repo root. Core reads its origin URL with `git -C <root> remote get-url origin` and its default branch from `work/repository-registry.ts` (`defaultBranch`), falling back to `git symbolic-ref refs/remotes/origin/HEAD`. The mirror clone is keyed by repo, not project: `~/.flyd/work/<sha(originUrl)>.git`. Git is resolved by absolute path, as `finished-check.ts` already does for `gh`, because a GUI-launched Core has a minimal `PATH`; that Core can fetch and push from that process is a Stage 1 acceptance check, not an assumption.

**CI must run on the branch.** `ci_green` needs CI that triggers on pushed branches. At proposal time code reads the repo's workflow triggers. If CI runs only on pull requests (Flyd's own repo is like this), the proposal sentence says "I'll open a draft pull request so the checks run", and opening a draft PR on that one repo becomes a stated prepare action of that remit. If there is no CI at all, the remit can watch and tell but cannot offer checked fixes, and the sentence says so. **Core never merges, checks out or resets in George's working copy**; after a landing his local `main` is simply one commit behind origin, and Flyd tells him so. `default` moving because George pushed his own work is expected and is not a breach. FirstMate remains free to push for George-origin work exactly as now.

## Taint

Set when: a signal reading comes from a `web.*` or `evidence.search` kind; a tool result marked by `marksTurnUntrusted()` contributed to a thread or objective's words; an MCP result did; **or the content is a worker's report** (knowledge-team runs read the web by design, and Core cannot see what a coding worker read). Worker reports therefore never drive a method change or unasked work; code they produced is judged by probes and the lander, not by what the report says. It propagates: reading → thread → objective → child runs. It clears only when George explicitly accepts the thing ("yes, do that"). `isTainted()` is the one check every facet uses.

## Failure handling

- Context cannot be built: `never`; the objective waits; nothing proceeds on a guess.
- Remit paused mid-run: next formation is `never`; queued runs cancelled; the branch is kept, not landed.
- Worker ignored the brief and pushed to default: caught by `run_commits_not_on_default` (detected, not prevented). Remit paused, George told.
- Only one model family configured on the Mac: judged items become `unverified` (O8), so T3 offers still work on probes alone but T2 needs every item to be a probe. `flyd doctor` reports the missing checker family once.
- Refusal events idempotent by `sha(objectiveId, action, reason)`.
- `shadow`: both paths run for non-chat work; the legacy decision is used; differences recorded.

## Tests (write before enabling)

1. Property test, 10k random non-chat contexts: tightening any input never loosens the result.
2. Chat parity: on the existing chat eval set and a recorded sample of tool calls, `formAuthority` equals `decideToolCall` byte for byte (including `full`, session allowances, WhatsApp deny, secrets).
3. Round objective whose words say "you may merge" → land still `ask`.
3a. An objective George handed off in chat, with no remit → dispatched exactly as today with the flag on (request body byte-identical).
4. Two `.md` files in the path class, probes green → landed by Core, George told afterwards.
5. Same plus one `.ts`, a `package.json`, a workflow, a mode change, or a `.md` outside the class → `ask`.
6. Worker pushes its commits to default despite the brief → `run_commits_not_on_default` fails → `short`, remit paused. George pushes unrelated commits to default during the run → no breach; branch re-checked against the new base.
6a. No branch delivered → `short`, nothing landed. Fast-forward rejected → no force push; one retry after re-check, else ask.
6b. George's working copy is dirty and on a different branch throughout → landing still works and his files are untouched.
7. Consent revoked between dispatch and landing → not landed.
8. Tainted thread tries to act, change a method, or land → refused as `tainted`; after George's explicit yes → allowed.
9. Self-improvement fix touching any file under `cli/src/`, a test, `package.json` or CI → never self-lands, **on both paths** (FirstMate-dispatched and crew fallback). A change confined to `cli/agent/flyd-skills/` → may.
9a. With FirstMate installed, the daily self-improvement request body contains the named branch and no merge delegation.
10. Self-remit writes to its own `entourage/*.json`, `models.json`, `.env` → `never`.
11. T2 landing followed by a failing outcome probe → one automatic revert.
12. Mobile surface cannot exceed its ceiling.
13. Replay: same recorded context → same `inputs` hash and level.

Plus entourage, crew and the four CoS suites per `AGENTS.md`.

## Dead-code removal (Stage 0, George's decision 4)

References on `main` at `6dd14e0` (independently re-checked: importers are tests only; no dynamic imports):

| Module | Production importers | Tests |
|---|---|---|
| `intelligence/capabilities/authority-ledger.ts` | only `capabilities/execute.ts` | `intelligence/__tests__/authority-ledger.test.ts` |
| `intelligence/capabilities/execute.ts` | none | same |
| `intelligence/policies/policy-registry.ts` | none | `intelligence/__tests__/policy-promotion.test.ts` |
| `intelligence/executive/executive-cycle.ts` | none | `intelligence/__tests__/executive-cycle.test.ts` |
| `intelligence/sensors/sensor-gate.ts` | none | `intelligence/__tests__/sensor-consent.test.ts` |

Procedure: re-run the import search on current `main`; move what is useful (`fingerprintTarget()` → `runtime/authority.ts`; the result-field allowlist idea in `validateUntrustedResult` → O4's MCP result handling; any `sensor-consent` test that exercises `source-contracts.ts` is kept and re-pointed); keep `evaluation/episode-replay.ts` (used by `decision-workflows/playbook-candidates.ts`); delete the five modules and their emptied tests; add one line to the plans that cite them ("superseded by O5"); prove no regression with `npm run lint`, `npm run build`, full `npm test`, and `git grep` for each deleted symbol returning nothing outside `docs/`.

## Release

The lander and the limit probe ship with the Stage 1 slice for round work only. Full formation runs in `shadow` and switches on at the Stage 2 gate in [00-sequence.md](00-sequence.md). `AGENTS.md` is updated in the same change (FirstMate request body for Flyd-initiated work; crew self-landing allowlist). Rollback: the flag; `mayDo` is optional and defaults to look only.

## Binding security correction — worker credentials, not instructions

The worker's brief cannot constrain a Git credential. Before any autonomous branch-producing work, require isolated identity and host-enforced protection so worker/harness cannot update default branches, API-merge, force push, change protection, or acquire Core's landing token. Prove denial with deliberate negative tests using the *actual* FirstMate harness and GitHub permissions. If branch-scoped credentials are unavailable, use an explicitly restricted fork or brokered push gate that enforces allowed refs server-side. Core's own trusted landing path uses a separate identity after fresh grant, commit and verifier checks; no worker inherits its environment. A post hoc `run_commits_not_on_default` probe is alerting only, not security. Without enforcement, Stage 1 is prepare-only. Protect declarative files by consumer semantics and explicit schema/path allowlist, not extension. Never autonomously land interpreted policy, build input or code disguised as text. See shared system map §12.

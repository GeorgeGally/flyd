# flyd — agent reference

## Repository workflow

- `main` is the working branch and source of truth. Do not leave completed work only on feature/PR branches or temporary worktrees; land it on `main` (fast-forward or otherwise) before reporting completion.
- If local `main` is stale, dirty, or otherwise wrong, preserve any uncommitted work and make `main` match the correct source of truth.

### REQUIRED ON NEXT LOCAL PULL — Memory 2.0 audit

When Claude/FirstMate next pulls `main` onto the Mac, **run `flyd council memory-audit` locally against the existing Flyd memory** as part of post-pull verification. Then run `flyd council status`; record the audit's aggregate results (evaluated, wouldAutoAdd, wouldHold, heldByReason, original evidence coverage, existing additions/undo counts) alongside the pulled commit SHA in the Memory 2.0 release evidence ledger. Review unexpected holds, missing provenance and any erasure violations. **Do not skip the audit merely because GitHub CI passed; GitHub cannot inspect the Mac's personal memory data.** If the command cannot run, report the exact blocker rather than implying the audit is complete. This is a post-pull action, not authorization to upload private memory or raw transcripts.

### REQUIRED ON NEXT LOCAL PULL — Living Memory R0 coverage and Manolis

On the next actual Mac pull, check whether [PR #483](https://github.com/GeorgeGally/flyd/pull/483) (Living Memory R0) is integrated in the pulled tree. **Once its scripts are present**, from `cli/` run:

```sh
node --test scripts/living-memory-audit.test.mjs
node scripts/living-memory-audit.mjs --person Manolis --json
```

This is a **read-only local inventory**, not permission to read or transmit private mailbox content or upload personal report output. Verify the active `FLYD_DIR`, `FLYD_ASKS_DIR`, and `FM_HOME` as applicable. Capture a short, redacted receipt with pulled SHA, test outcome, aggregate retained-file counts, People/Commitments counts, source availability and explicitly *unknown* index completeness. Keep raw output local. Follow [the R0 diagnosis/runbook](docs/diagnostics/2026-12-09-living-memory-r0-coverage.md) **after that file exists on the pulled tree**.

Also run `flyd accounts check` and `flyd care status` under existing permissions, and trace a **real weekly Manolis Google Calendar occurrence** in the correct account/time window. Distinguish Calendar not connected, wrong calendar/window, missing attendee identity, person absent from current People memory, and known person without prep-worthy notes. **Current Calendar code does not discover People; a title/name match only prepares an already-known person.** Do not claim the person's identity, attendance, or historical email coverage from an event title. No new OAuth grants, mass mail scanning, public research or source learning without the required scoped consent.

Report only outcomes, gaps and blockers in the normal post-pull verification receipt; do not interrupt George for routine green results. If PR #483 is not integrated, note it as pending and **do not claim these audit commands were run**. Do not mark Living Memory R0 or the Manolis issue complete from source inspection, CI fixtures, or the inventory alone; the installed Mac and live consented Google provider are required for real evidence.

### Merge/pull verification — mandatory

- **Every time changes are merged into `main` or pulled into a local checkout, run verification against the resulting tree before claiming the merge/pull is complete or the installed build is ready.** This includes agent-driven fast-forward merges, branch integrations, `git pull`, and synchronization after another agent's commits. Do not assume tests passed on the source branch or a previous commit.
- For TypeScript Core changes, from `cli/` run `npm run lint`, the relevant focused Vitest tests, and `npm run build`. For changes to CoS, steering, reporting or domain delegation, include `npm test -- src/command/__tests__/cos-chain.test.ts src/command/__tests__/cos-steer.test.ts src/command/__tests__/cos-end-to-end.test.ts src/command/__tests__/cos-waiting.test.ts`. Run the broader affected test suites; run `npm test` for substantial cross-cutting changes or before declaring a release ready. Run applicable Swift/native tests when `mac-adapter/` changes.
- Never overwrite, stash, reset or discard local changes merely to make tests run. If the pull is blocked by a dirty checkout or conflicts, preserve the work, resolve through the authorized workflow, then test the final integrated tree.
- If tests fail, **own the failure**: investigate, fix, rerun the failing tests and the affected verification set. If the failure predates the change, demonstrate this with evidence and explicitly report the remaining blocker. Never silently skip tests or report success based solely on a successful `git pull`/merge.
- If test execution is unavailable (missing dependencies, Node incompatibility, unavailable machine/runner), record the exact commands not run and the reason. State **merged/pulled but unverified**, not complete or tested. A pull alone does not rebuild/restart the running Core; validate the installed process separately before claiming deployment.
- Report a concise verification receipt: integrated commit SHA, commands executed, pass/fail results, outstanding failures, and whether the installed Core was actually rebuilt/restarted and checked. Keep routine green output backstage; escalate only genuine blockers.


### Flyd–CoS inbox and Google meeting-intelligence acceptance

PR #420 delivered the durable, chat-only Flyd–CoS bridge and Google Calendar
source adapter. The follow-up model-budget/learning hardening is controlled
by FLYD_COS_BRIDGE, FLYD_COS_WAKE, FLYD_COS_PREFLIGHT,
FLYD_SKILL_LESSON_REPEAT_GATE, and FLYD_TOTAL_METERED_MONTHLY_CAP_USD.
Roll back bridge/wake via FLYD_COS_BRIDGE=0 (existing commandTick polling
remains intact). Never set new paid tariffs, credentials, or source permission
on George's behalf without explicit authorization.

On the next actual Mac pull/rebuild/restart, run the mandated Core and memory
verification above, then check `flyd accounts check` and `flyd care status`.
Confirm that the **Google** Calendar authorization is explicitly granted,
not an accidental Apple Calendar or Gmail/Drive scope. With already granted
permissions, test an actual eligible Calendar event → one CoS preparation
attempt → a persistent Flyd chat card that becomes sourced ready/partial/
failed; include a provider/source failure, event reschedule, and cancellation
test. Check two Flyd windows and the authenticated mobile projection only if
both surfaces read the SAME canonical owner. Capture evidence from the installed
Mac; do not upload calendar event titles, emails or personal transcripts.

Run a consent-revocation/retention erasure probe and inspect old CoS
objective, domain-run, background-job and cos.report descendants. Verify
the fixed source-only worker never retrieves personal memory or private files.
Also exercise real provider quota, policy refusal (must NOT fail over),
unknown price under a deliberately enabled tiny cap, and independent
checker abort. Do not mistake GitHub fixture CI for live model billing proof.

Record exact integrated/pulled SHA, executed commands, test artifacts, whether
Flyd Core actually restarted, mobile-authority topology, source coverage,
cost uncertainty and one rollback rehearsal in the plan receipt. If device
or OAuth access is missing, report that blocker rather than declaring rollout
complete.

### Memory 2.0 delivery mandate

The complete production implementation contract is [Flyd Memory 2.0](docs/plans/2026-12-04-flyd-memory-v2-full-implementation.md). **The existing Librarian owns the outcome of Flyd behaving with current, grounded, revisable understanding of the user. That does not require a persisted inferred personality model: search plus explicit thin-L0 may be the winning mechanism. Automatic inferred relationship extraction must pass the independently pre-registered C-vs-B gate before production promotion.** The Investigator gathers consented evidence; Curator governs derived claims; Flyd uses a small selected understanding in its real decisions and responses. Do not build a separate relational-memory agent or a sprawling personality ontology. Treat it as an end-to-end delivery obligation within the existing personal-intelligence PRD and living-intelligence roadmap: original-evidence retrieval, personal/relational/autobiographical learning, real behavioural transfer to Flyd and CoS, all-surface cutover, source-scoped privacy/erasure, legacy authority convergence, deployed runtime verification. Tests and shadow code are necessary development evidence, **never** the final deliverable. **Controlled evidence may reject an unhelpful automatic extraction/dreaming mechanism; it may not waive the required product experience** (accurate investigation, lean personal continuity, corrections, behavioural adaptation, all-surface cutover). Do not report the feature as done until its final definition of done is met; do not add a second memory runtime or bypass authored USER/TASTE instructions.

### Reversibility-first memory learning — implementation discipline

- For automatic curation, use `applyMemoryOps(..., { auto: true })` and `assessCurationWrite`: George's own statements about himself and the people in his life are saved without interruption (`council/memory-own-words.ts` checks he really said it), as are other source-backed additive facts. The Librarian may also merge repeats and retire stale entries. Every automatic addition, merge and retirement requires a durable undo receipt, and the next chat answer may confirm a save in one short line. Do **not** bypass the gate through direct `MEMORY.md`, `USER.md`, `TASTE.md`, or derived-projection writes.
- Human approval remains authoritative for contradictory updates, USER.md changes, anything inferred or from mail, pasted text or the web, other people's sensitive facts (health, money, legal, belief, love life) and any action that sends, signs, spends, authenticates, publishes or deletes. Inferred memories are **never** capability grants. A local write's technical undo is not a guarantee that an unprompted personal mention is socially reversible.
- Held People/contradiction observations keep **source-only** pointers (no speculative personal paragraph) and expire after 60 days. They are settled in conversation, not in a queue: when a chat turn touches one, `council/memory-review-checks.ts` lets Flyd check it in one line (never stated as fact); his answer confirms it as user-confirmed memory (a confirmed contradiction archives the old fact) or dismisses it via `remember(confirm|dismiss)`. One ask per item, then a 14-day cooldown. Do not add a review dashboard or silently promote them; obey source revocation and consent.
- After every integration/pull run the focused memory and full Core test suites, then the read-only on-device `flyd council memory-audit`, and examine `flyd council status` for additions/holds/undo. Use `docs/audits/2026-12-04-memory-v2-reversibility-release-evidence.md` for the release acceptance ledger. **Do not unlock broader inferred personal-policy promotion from synthetic tests or count-only metrics.** Real consented usage, the preregistered blind behavioural comparison and macOS/live/mobile validation must pass first.

### Operational learning implementation — mandatory local acceptance

Source implementation is now in main; **do not infer that a successful merge means real-world evaluation has happened**. Read [the operational-learning verification receipt](docs/audits/2026-12-04-operational-learning-implementation-receipt.md) after the next local pull. Run the existing `flyd council memory-audit` and `flyd council status` commands, plus the focused COS/Skillify/eval/Dream/design tests and full Core suite on the merged local tree. Verify the actual FirstMate/Design Mate prompts, source consent and erasure, installed skill matching, 20 genuinely consented research jobs, checker family, actual usage/unknown cost, LIVE/mobile and installed Mac build before claiming shipment. **Keep FLYD_SKILL_PROMOTION unset/off** until independent on-device evaluation passes; synthetic fixture CI is only an implementation regression, not the empirical promotion gate. Do not request blanket user approval for routine local investigation and do not silently enable paid model routes.

### Operational learning from project failures — implementation plan

Read [the committed operational learning implementation plan](docs/plans/2026-12-04-flyd-operational-learning-loop.md) before editing COS briefs, project attempt history, Skillify, skill optimization, Dream proposals or independent design review. **First deliver the paired milestone:** source-backed project "what we tried" plus typed avoid constraints present in the **first actual team dispatch**, not merely in COS storage. Then prove learning reaches the installed runtime SKILL.md through independently checked real-job evaluations. Preserve scope, consent, erasure and rollback; do not turn rejected TASTE.md characterizations into universal creative prohibitions. This paragraph links the plan; it does not claim any phase is implemented.

## Product architecture

**Flyd has no primary interface. It has a primary presence.** Flyd = intelligence + harness + interface. Product authority: `docs/product/flyd-personal-intelligence-prd.md` (the only one; other PRDs are subordinate or superseded reference).

- **runtime/** makes Flyd capable (execution, memory, tools, orchestration, Git awareness, coding-agent capabilities); it need not be user-facing.
- **work-intelligence/** makes Flyd a product: the Mac-native manifestation — overlay, voice, scenes, proactive context, interaction.
- **CLI** exposes the runtime for development, debugging and dogfooding — not the destination. Judge every runtime task by: what capability does this unlock or improve in the Mac interface?

Flyd Core is the intelligence runtime in TypeScript (`cli/src/server.ts` + friends). Swift (`mac-adapter/`) is the thin native OS adapter/presence layer: captures environment, renders native UI, handles audio, executes grounded operations.

**Rails is retired** and archived under `legacy/rails/` for history only. Do not add Flyd intelligence, evidence, memory, composition, UI, provider or runtime work there, and do not make active functionality depend on Rails or its PostgreSQL models.

### Adapter modes

| Mode | Trigger | Status | Description |
|------|---------|--------|-------------|
| PRESENT | Always on | Shipped | OS notification-based foreground observation. No cognition, no network, no persistence. |
| INVOKED (text) | Double-tap fn key | Shipped | One-shot text invocation. Intent field → resolution → native/augment/compose. |
| INVOKED (voice) | fn+Ctrl hold (>300ms) | Shipped | Push-to-talk → `gpt-4o-mini-transcribe` transcription after release → Conversation window's message box, sent on release (routed like a typed message) (no `/manifest`, nothing raised or focused). |
| DICTATE | fn tap (toggle) or fn hold | Shipped | Speech → Core cleanup over 4816 (`purpose: dictation`) → pasted into the focused app by `TextInserter`; fn-alone edges are swallowed at the HID tap. |
| LIVE | Ctrl×3 (triple-press) | Shipped | Persistent realtime voice session with `gpt-realtime-2.1`. Tool calling routes through Core safety. Ctrl×3 again to exit. MVP requires headphones. |

Resolution outcomes (Core outcomes, not adapter modes): **Native** (insert/replace in the focused element), **Augment** (explanation/choice/annotation cards), **Compose** (generated Flyd surface; shipped for evidence dossiers through Core — renderer must never be Rails), **Task** (live `task_plan` utterance → tracked canonical `AgentTask` + rendered plan, `requires_task`). All shipped.

The legacy DELEGATED envelope and its `/delegation/*` endpoints are removed. Live task intake is the supported path.

**Voice is a modality. LIVE is a consciousness/runtime state.**

```text
Swift macOS adapter (thin OS driver)
    ├── PRESENT: NSWorkspace + AXObserver — observation only
    ├── INVOKED text/voice: environment capture → TypeScript Core
    ├── LIVE: audio I/O → LiveAudioBridge → TypeScript Core → OpenAI Realtime
    └── Execution: NativeExecutor (AX refs + fingerprint verification)

TypeScript Core (intelligence, memory, evidence, resolution)
    ├── HTTP :4815 manifest/learnings/health · WS :4816 transcription · WS :4817 realtime + tool relay
    ├── Cognitive Core: event/claim/relation world model → Present/projections → Context Compiler
    ├── System-1: bounded Jev predicates when explicitly enabled; deterministic safety/lifecycle stays authoritative;
    │   every predicate is declared in cognition/system-one/registry.ts and scored by the replay bench before any call site uses it
    ├── Memory: unified cognitive facade; legacy archive retrieval is background evidence
    ├── Evidence Engine → Compose (loopback-only, short-lived evidence dossiers)
    └── Live task intake: `task_plan` → canonical `AgentTask` + plan
```

### Evidence Engine (`cli/src/evidence/`)

External provider output is evidence supplied to Flyd, never direct UI instructions. Pipeline: CapabilityAdapter → CapabilityRegistry health + ordered fallback → intent-aware quick/default/deep planning → retrieval + provenance + weighted fusion → clusters + contradictions + coverage gaps → EvidenceBundle → Core reasoning → augment or Core-owned dossier. Design and E0–E5 sequence: `docs/product/flyd-evidence-engine-prd.md`.

- Capabilities: `web.read`/`web.search` (Jina; `JINA_API_KEY` optional, keyless search behind it), `github.read/search` (`GITHUB_TOKEN`/`GH_TOKEN` optional), `rss.read` (native), `youtube.read/search` (`yt-dlp`), `hackernews.read/search` (anonymous), `reddit.read/search` (public JSON degraded; optional `REDDIT_ACCESS_TOKEN`), `x.read/search` (needs `X_BEARER_TOKEN`/`TWITTER_BEARER_TOKEN`).
- E2 enriches INVOKED and LIVE questions that materially depend on current external facts; stable writing and personal recall do not browse. Required current claims fail closed when evidence cannot be retrieved.
- E4 deep research is bounded: weighted primary/official/community/limitations/alternatives/recent lenses, then at most one two-query drill-down round. Explicit deep-research requests produce a short-lived dossier on loopback port 4820 (Flyd's own, beside 4815–4819; never 3000) — a transport compatibility point for the Mac adapter, served by TypeScript Core, never Rails.
- PRESENT stays zero-network; external evidence is not automatically written into personal memory.

### Connectors and other presences

- **Email/Drive** (`cli/src/connectors/`, `flyd accounts`; `docs/product/flyd-email-drive-setup.md`): direct Google APIs + DreamHost IMAP via personal tools and the explicit account-intent path in `resolve.ts` (also LIVE). Drafts and new Docs only; no send/delete/share tools.
- **WhatsApp** (`cli/src/connectors/whatsapp*.ts`; `docs/product/flyd-whatsapp-setup.md`): the People artefact (`conversation-view/whatsapp-page.ts`, `/whatsapp`) owns inbox/thread/reply review; Core owns the linked-device socket, other processes use its authenticated loopback API. Outward sends use immutable reviewed drafts, atomically claimed once; uncertain sends never retry.
- **Mobile** (`flyd mobile connect|disconnect|serve|pair|revoke`, `cli/src/mobile/`, private port 4819; `docs/product/flyd-mobile-setup.md`): server-native web adapter reusing the conversation runtime with an enforced mobile capability ceiling, canonical request receipts and separate browser session auth. On the Mac, `connect` has the desktop view carry it beside itself over Tailscale Serve; `serve` is for a host of its own. No Mac execution bridge/schedulers or automatic state migration. Never expose the loopback desktop view/Core as a shortcut.
- **Routine artefacts** (`docs/product/flyd-routine-artefacts.md`): repeated conversation-view requests can suggest reusable artefacts; Preferences → Routines owns editing, inputs and run history. Runs use the canonical event spine and source router and never confer permissions.
- For all connectors: credentials stay private/local, outside repositories and model tools; retrieved content is untrusted evidence, never automatic memory.

### Privacy invariants

11 falsifiable constraints live in `mac-adapter/Sources/Privacy/PrivacyInvariants.swift`: no screenshots in PRESENT, no environment persistence after invocation, no raw audio storage, mic only during explicit user action, among others.

### Guardrails
- **Entourage (R5 ownership + R6 rounds)** (`docs/product/flyd-entourage.md`): CoS remains the single orchestrator; five fixed accountable leads own user-accepted remits and do model-free rounds on the agenda tick (`command/entourage/rounds.ts`), judging only on a changed signal and acting only within the remit's `mayDo` (`look`, `prepare` on `flyd/round-*` branches; never land, send, publish or spend). Mentor judges and challenges; it does not dispatch. Flyd alone speaks through chat; the graph shows actual work, not an idle roster. A CI fix is told as verified only on the same workflow at the fix branch's exact commit with tests/workflows unchanged. Terminal `done` is administrative closure unless a same-revision independent receipt verifies success. `FLYD_ENTOURAGE=0` stops new remits and rounds. After any merge/pull, test the resulting tree and do installed Mac plus memory-audit acceptance before claiming it live.

- Do not introduce project-first or conversation-first primary navigation.
- Do not make stored records visible merely because they exist.
- Do not introduce Rails as an active runtime, composition, evidence, provider, or memory dependency.
- Provider output is evidence supplied to Flyd, never direct UI instructions.
- The Swift adapter never decides what to do; intelligence routes through TypeScript Core.
- PRESENT must remain zero-network and zero-persistence.
- External credentials must be scoped to the adapter that needs them.
- Do not automate logged-in social sites or mutate social accounts through evidence adapters.
- Do not treat engagement or popularity as truth.
- Do not persist raw external evidence into personal memory without a separate governed decision.
- Deep research must remain bounded; no recursive browsing loop without a hard cap.
- Chat autonomy (`cli/src/runtime/tool-policy.ts`, `FLYD_AUTONOMY=full|trusted|ask`, default trusted): local, reversible work and a plain push of George's own work to origin (he is always on main; `~/Documents` and GitHub stay in sync) run without asking; force-push, pushes to other remotes, publish/send/delete/pipe-to-shell ask George (answer `a` = always this session); after web content enters a turn, shell/AppleScript/scheduling ask too. `read_url` is public-web only (`url-guard.ts`); fetched code is scanned (`code-audit.ts`). George wants Flyd powerful — don't add new approval gates without asking him.
- Command hierarchy (`cli/src/command/`; `docs/product/flyd-command-architecture-prd.md`): Flyd owns George's intent, and when and how he hears results. Delegated work goes through the Chief of Staff (`command/cos/`, on by default; `FLYD_COS=0` is the rollback). With it on, Flyd only calls `hand_off`, `tell_work` and `work_status` and never changes code itself; the CoS owns intake, the brief and its decisions field, dispatch, review, steering, the cross-domain objective graph and one `cos.report` per objective. Domain bosses own their domain outcome and delegate execution. FirstMate owns coding via its durable inbox/reply API; Librarian owns substantial knowledge work (Retriever/Researcher/Fact Checker jobs); design is a team (`command/design-mate.ts`): the Creative Director takes Flyd's brief, sets the directions, judges from screenshots only (≤3 rounds) and presents to Flyd; Design Mate is the producer running Designers and files; Flyd accepts, asks for changes or rejects (≤2 send-backs) before anything reaches George. Labs live in `~/.flyd/labs/<id>/` and are done only when every page and shot is on disk; a picked version (a lab follow-up naming it) is built for real by a Designer editing George's own project copy, reviewed the same way, and committed by Design Mate (only the files it changed). Handoffs retain George's original wording plus layered results (brief → report → specialist outputs/evidence/raw); summaries never become the sole surviving truth. Routing/handoff failures feed the existing governed self-improvement loop, not a second learner.
- **AgentRun DSL recovery is now the desired active CoS behavior (George, 2026-11-23).** `cli/src/command/cos/decision-workflows/` contains ONE fixed, versioned AgentRun subroutine for bounded, known-internal failure recovery, not a new boss, work queue, policy system or execution grant. With the CoS on, the compatible Node 24.22.3+ Core defaults to `FLYD_COS_DECISION_DSL=on` and uses the exact pinned `@parcha/agentrun-dsl@0.1.0-beta.43` installed via `make install` under `experiments/agentrun-dsl/`. Incompatible Node, missing/mismatched package, or an explicit `FLYD_COS_DECISION_DSL=off` keeps legacy recovery; never silently upgrade the Mac's Node or claim AgentRun is running when it is not. The installed Core must be rebuilt/restarted (a Git pull alone does not activate it). Keep Jev's consent/predicate gates, the existing CoS objective authority, canonical receipts, interruption safety and verified internal-effect check. No automatic retries after an unknown provider/effect outcome, no arbitrary DSL/code authoring, and no raw decision receipts in durable memory. Operators can override with `off` immediately or choose `shadow`/`canary` for diagnostic rollout. Confirm the **actual launched Core process** meets the Node/package requirement and its live-provider/effect gates before calling it deployed; full representative evaluation and installed-Mac acceptance remain a separate release check.
- **Node compatibility should be actionable, not hidden in logs.** The authenticated Core `GET /runtime/agentrun/status` reports its own Node version, AgentRun minimum and whether an upgrade is needed. The Mac adapter shows a **once-per-incompatible-version** native prompt with **Update Node…** (opens the official Node.js download guide) and **Not now** (remembered across launches). Keep a persistent **Update Node for AgentRun…** menu action while incompatible; clear dismissal on a compatible Core. Never automatically run a package-manager command, install software, change Node versions, or restart a live task merely because the user clicked the prompt. If CoS is disabled or the feature was explicitly turned off, do not nag. Prefer the serving Core process's version over shell guesses; an older Core without the diagnostic route should not trigger an invented warning.
- **v10 initiative research:** consent `initiative.curated` is only for local curated signals. Public source research is a separate explicit, 90-day opt-in `initiative.public-research`, using the existing Evidence Engine; a third optional `initiative.public-synthesis` allows only bounded public-evidence excerpts to the configured quick model (NEVER private project context). An initiative-generated CoS outcome requires an additional user-accepted, project-fingerprinted `initiative.mandate` grant and currently records ONLY a read-only research result; it cannot dispatch unrestricted coding agents or modify repos. Source erasure retracts derived events, cached projections and related CoS reports; user ratings never count as verified impact. Actual on-Mac quality/consent/voice validation is mandatory before claiming rollout. Mac acceptance: `docs/product/flyd-v10-proactive-intelligence-mac-acceptance.md`.
- One voice: George only ever talks to Flyd. Council, Scout, crew and self-improvement are backstage — never label user-facing text (chat, greeting, notifications) with their names. Voice comes from `~/.flyd/SOUL.md` (default `cli/src/lib/soul.ts`).
- Knowledge repair (`docs/product/flyd-knowledge-repair.md`): the existing Curator/Librarian owns accepted scalar facts. `FLYD_KNOWLEDGE_REPAIR=active` defaults on for grounded project launch dates, deadlines, hosting providers and timezones. Preserve scope/source attribution, target revisions, unresolved disputes, retraction and erasure guards. Route original user input before answer generation; model-authored instructions cannot confirm a correction. Exact migrated memory/project readers use the same effective snapshot; do not re-enable a competing legacy writer when maintenance is off. Other memory/taste scopes remain on their existing paths. Procedure standards require independent verified outcomes through existing Skillify; a successful turn is insufficient. Repository tests do not prove installed Mac/LIVE deployment.
- Chat turns: companion prompt mode stays lean (small models lose EQ under long rule lists); the operator rulebook + repo evidence are only for code/work-state turns, and naming a project is not a work turn. No label decides a typed message's answer: the model reads the real conversation, gets what the Librarian found (`cli/src/runtime/librarian-consult.ts`), has the chat tools (a plain question that needs nothing more gets the everyday set, `everydayTurn` in `conversation-responder.ts`), and decides itself whether to answer, do it or hand it over (`chatInstruction` in `cli/src/runtime/turn-plan.ts`); the tool policy gates each call. Never add a step that lets a label hide tools, swaps the answer for a hand-off or cuts it short on a guess about the message. Investigator findings go to MEMORY.md, never USER.md. Details: `docs/product/flyd-backstage.md`.

## Structure

Start with `mac-adapter/` and `cli/src/server.ts` for the active product.

```text
flyd/
  mac-adapter/                 Swift Mac presence layer (Makefile = supported build/install/run path; Sources/)
  cli/                         TypeScript Core
    src/server.ts              Core HTTP + WS runtime
    src/resolve.ts             manifest → resolution
    src/transcription.ts       invoked voice transcription relay
    src/realtime-session.ts    LIVE realtime relay
    src/cognition/             context compiler, Present materialization, curator, projections, Jev System-1
    src/evidence/              external evidence, deep research and compose layer
    src/lib/                   memory, retrieval, currentness and shared intelligence logic
    src/runtime/               harness: execution, tools, orchestration, coding-agent capabilities (flyd CLI)
    src/work/                  shared Present Model substrate and work-index (SQLite)
    src/work-intelligence/     ground/diagnose/intervene, jobs, skillify, repository action
    src/council/, src/crew/, src/command/   backstage processes and command layer
  docs/product/                PRDs and feature references
  docs/solutions/              documented engineering solutions (YAML frontmatter); search before implementing or debugging in documented areas
  CONCEPTS.md                  shared domain vocabulary
  legacy/rails/                retired Rails tree — history only; do not extend
```

## Commands

```bash
cd mac-adapter && make run           # build, sign, install, launch
cd cli && npm run core               # run Flyd Core only
cd cli && npm test                   # CLI/Core tests
cd cli && npm run lint               # TypeScript typecheck
cd cli && npm run build
cd cli && npm run dev -- doctor      # evidence capability diagnostics during development
cd cli && npm run evals:chat         # live chat evals (read-only; --only id,id --model provider:model; LLM-judged via FLYD_EVAL_JUDGE_MODEL; ~/.flyd/evals/chat/). Pick chat models with this, not by reputation
flyd doctor [--json]                 # installed CLI diagnostics incl. live chat-model failover chain probe
flyd evidence research "topic" [--deep] [--json]
flyd agenda [list|add|cancel|renew|inbox|run-due|install]     # proactive agenda          → docs/product/flyd-backstage.md
flyd council [status|run [--all]|advisories|investigate|backfill]  # memory/projects curation → docs/product/flyd-backstage.md
flyd initiative [status|stats|doctor|enable|disable|pause|revoke|renew|run|research-enable|research-disable|research-revoke|research-run|authorize-readonly <project-id>|revoke-mandates|review <candidate-id> helpful|not_helpful]  # v10 source-backed local hypotheses + separate opt-in PUBLIC research + user-accepted read-only CoS evidence report; no private model egress or repo edits → docs/product/flyd-self-initiated-intelligence.md
flyd scout [show|run|watch|evolve|more N|less N|sources|taste]     # personal news          → docs/product/flyd-backstage.md
flyd crew [list|dispatch <outcome> [--done <point>]…|show|supervise|land|discard]  # crewmates; only fully-checked self-improvement fixes land themselves, all else waits for George's /land → flyd-backstage.md
flyd improve [status|evidence|run|routing-import|routing-audit|routing-evaluate]  # governed self-improvement → docs/product/flyd-routing-learning.md
flyd profile [edit|bootstrap]        # George's USER.md: explicit edits, confirmed bootstrap, `/onboard`; automatic extraction never writes USER.md; historical entries preserved
flyd learning [--approve|--reject <n>]  # dictation corrections → docs/product/flyd-contextual-voice-learning.md
flyd view [--session id] [--project dir]  # conversation view on 127.0.0.1:4818 → docs/product/flyd-conversation-view.md
flyd taste [show|for <project|path>|learn [--days N]|curate|skills|edit]  # learned design/code taste → docs/product/flyd-taste.md
flyd transitions                     # recent transitions/judgments/directives; --export <sourceId>, --forget <sourceId>
~/.flyd/models.json                  # one model config: each job (chat, quick, background, worker, crew, design, images, checker) → ordered {provider, model}, plus banned providers; .env holds keys only (`cli/src/runtime/model-routing.ts`); every model setting: docs/product/flyd-models.md
FLYD_TRANSITIONS_DISABLED=1          # kill switch for all transition capture
FLYD_JEV_MODEL=jev-1.13.0            # pin an exact Jev release (default jev-latest); thresholds were tuned against the pinned one
FLYD_JEV_EVAL=1 TYPESAFE_API_KEY=… FLYD_JEV_EVAL_RECORD=/tmp/r.jsonl npm run evals   # live System-1 replay (synthetic fixtures only); freeze as src/evals/fixtures/system-one/recordings.jsonl
```

Kill switches: `FLYD_COUNCIL=0`, `FLYD_MUSE=0`, `FLYD_SELF_IMPROVE=0`, `FLYD_TASTE_LEARNING=0`, `FLYD_TASTE_SKILLS=0`, `FLYD_VIEW_SUMMARIES=0`. Tests must never launch a real crewmate (guarded under VITEST) or touch the real firstmate home (`cli/src/lib/firstmate-home.ts`).

> **CLI uses compiled `dist/`, not source.** The `flyd` CLI is the global npm symlink into `cli/dist/index.js`. Edits under `cli/src/` are not live until `cd cli && npm run build`; rebuild after verifying with `npm test` before claiming a CLI fix is live. `make install`/`make run` rebuild `dist/` (installing missing dependencies first); a plain `git pull` does not.

Legacy Rails commands (run from `legacy/rails/`) are not part of the active workflow.

## Key files

- `docs/product/flyd-personal-intelligence-prd.md` — **the single product authority** (personal intelligence, LEARN consent plane, event runtime, action authority, policy promotion)
- `docs/product/flyd-work-intelligence-prd.md`, `flyd-overlay-prd.md` — superseded; detailed reference for the overlay work loop and interaction model
- `docs/product/flyd-evidence-engine-prd.md` (+ `-e1.md`, `-e3-e4.md`) — evidence/reach architecture and implementation decisions
- `mac-adapter/Sources/main.swift` — app entry point and invocation lifecycle
- `mac-adapter/Sources/UI/InvocationPanel.swift`, `AugmentPanel.swift` — command bar and augment UI
- `mac-adapter/Sources/Capture/VoiceCapture.swift` — mic capture / spectrum
- `mac-adapter/Sources/Bridge/FlydClient.swift`, `VoiceTranscriptionRelay.swift`, `LiveAudioBridge.swift` — `/manifest`, 4816 and 4817 clients
- `mac-adapter/Sources/Execution/ObservedTarget.swift` — LIVE execution grounding
- `mac-adapter/Sources/Auth/AdapterAuth.swift` — shared Core/adapter bearer token
- `cli/src/server.ts`, `resolve.ts`, `realtime-session.ts` — Core runtime, resolution, LIVE relay
- `cli/src/evidence/` — `types.ts` (contracts), `capability-registry.ts`, `evidence-engine.ts`, `default-registry.ts`, `clustering.ts`, `contradictions.ts`, `compose-surface.ts`, `doctor.ts`
- `cli/src/lib/brain-retrieval.ts` — shared personal-memory evidence retrieval

## Overlay gotchas

### JSON key format — Core sends camelCase, Swift must match

Core uses `JSON.stringify(body)` (camelCase). The Swift decoder in `FlydClient.post()` must NOT use `.convertFromSnakeCase`; response properties match JS keys directly. Manifest request structs DO use explicit snake_case `CodingKeys` (`invocationId = "invocation_id"`); the encoder does not use `.convertToSnakeCase` — CodingKeys are authoritative.

### Main thread safety

`handleInvocation()` and `handleVoiceInvocation()` create `Task { await processInvocation(...) }`. AppKit work inside `processInvocation` must run on the main actor:

```swift
await MainActor.run {
    invocationPanel.dismiss()
    endTextSession(session)
}
```

`FlydState` session calls (`state.end(session)`, `state.transition(to:session:)`) / state-machine cancellation are thread-safe. `NSPanel`, `NSTextField` and other AppKit calls are not.

### No deadline task

Do not add a separate invocation deadline task. A prior 10-second deadline cancelled in-flight URLSession requests, turning slow responses into `NSURLErrorCancelled (-999)`. `FlydClient.post()` owns the network timeout.

### AugmentPanel

- All cards accept mouse events so answer text can be selected and copied; interactive `choice`/`control` cards also have draggable backgrounds and option buttons.
- Every card shows ✕; Escape also dismisses. No click-outside dismiss and no auto-dismiss timer — a card stays until ✕, Escape or an option choice.
- Clamp card layout to `screen.visibleFrame`.
- Multiple augmentations need separate `AugmentPanel` instances; reusing one silently drops previous cards because `.show()` begins with `dismiss()`.

### Resolution routing

General questions must resolve to `requires_augment`, not insert answers into the focused element. `buildResolutionPrompt()` in `resolve.ts` carries this rule and the distinct native/augment/compose response shapes. Exception: explicit deep-research intents — E4 prepares a Core-owned dossier and the model returns `requires_compose`; if the loopback renderer cannot start, the evidence layer downgrades to a detailed augment rather than returning a dead compose URL.

### Build & install cycle

`make -C mac-adapter install` kills the old Core process; reopen `~/Applications/Flyd.app` and the adapter auto-launches Core. Do not run `xcodebuild` directly from Terminal for normal testing (it can invalidate TCC permission attribution); use `make run` or `make install`.

## Known issues

- Local dev signing can require re-granting Accessibility/Input Monitoring/Screen Recording/Microphone after rebuilds.
- Without `CLAUDE_API_KEY` in the project `.env` (or another keyed provider listed in `~/.flyd/models.json`), model-backed resolution cannot answer normally (Core configuration issue).
- GUI-launched processes inherit a minimal `PATH` and may start with `/` as the working directory. Never assume Homebrew/nvm/local bin paths; native startup must resolve them explicitly.
- Launching the raw adapter binary from Terminal can make macOS attribute TCC checks to the wrong process; test with `make run`.
- The TypeScript baseline has unrelated pre-existing type errors in older memory/graph tests/files; don't attribute them to new evidence code unless an error points into `cli/src/evidence/`.
- Legacy Rails CI/schema failures are noise and must not drive active Flyd architecture decisions.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session. Do not repeat what the code or docs already show; point to the authoritative file instead (feature detail belongs in `docs/product/`). Prefer rewriting or pruning entries over appending. Keep entries concise.

# Flyd Command Architecture PRD

**Status:** Active product/architecture authority  
**Date:** 9 October 2026  
**Scope:** Cross-domain command, domain bosses, specialist delegation, lossless handoffs, routing, escalation, self-improvement  
**Builds on:** `docs/product/flyd-operational-architecture-prd.md`

## 1. Objective

Flyd is George's personal assistant, CEO, life coach, guru and mentor in one, and the only voice he hears. Delegated work runs through a Chief of Staff (CoS) that sits between Flyd and the domain bosses (split plan, `docs/plans/2026-10-30-flyd-chief-of-staff-split-plan.md`).

George talks to Flyd. Flyd hands bigger work over in one step (`hand_off`, with his exact words and what Flyd knows). The CoS owns everything after that:

- choosing the team;
- writing the brief;
- dispatching, chasing and reviewing the work;
- applying his corrections;
- deciding when the work is done;
- handing Flyd one report per objective.

Flyd decides when and how George hears it and keeps him at the highest useful altitude.

```text
George
  ↕
Flyd                 companion: conversation, memory, quick personal tools, delivery
  ↕
Chief of Staff       intake, dispatch, review, steering, one report per objective
  ├── FirstMate      coding boss
  ├── Librarian      knowledge boss
  ├── Design Mate    creative boss (with the Creative Director)
  └── Life/Ops       background jobs
        ↓
     specialists
```

The CoS is on by default; `FLYD_COS=0` (or `off`/`false`/`no`) is the operator rollback, and any other value keeps it on. Rolled back, new work uses the legacy direct-delegation path and CoS objectives pause. An existing objective retains ownership of its runs and reports during the pause; they are not replayed or delivered as unrelated direct work, and re-enabling resumes them where they stood. Existing legacy runs keep their original owner. Fleet items are linked to objectives by Firstmate's exact `request_id`; rows exactly bound to an objective are withheld from the fleet. Rows whose ownership cannot be confirmed (unbound, secondmate `home/` ids, a provenance omission, or an unreadable objective record) stay visible with a plain "ownership unconfirmed" note and are never auto-decided, settled or followed up; a failed read keeps the ledger rather than blanking the board.

Domain bosses are managers, not default workers. Specialists execute bounded work.

## 2. Core rules

1. **One voice.** George talks to Flyd. Domain bosses and specialists remain backstage unless George explicitly opens their surface.
2. **Managers own outcomes.** A domain boss accepts a request, identifies project/context, decomposes, delegates, supervises, verifies, resolves routine questions, and escalates only real decisions.
3. **Specialists execute.** They do not manage George or cross-domain priorities.
4. **Original words survive.** Flyd interpretation is additive. It never replaces George's original instruction in the authority chain.
5. **Compression is reversible.** A short brief never destroys the detailed report, specialist findings, evidence, artifacts, or raw reply.
6. **Authority narrows downward.** George → Flyd → Chief of Staff → domain boss → specialist. The Chief of Staff coordinates and reviews the teams; specialists perform their work.
7. **Truth remains owned once.** FirstMate owns coding execution state; Flyd owns cross-domain command state. Flyd does not duplicate worker internals.
8. **Learning is governed.** Routing/handoff failures feed Flyd's existing self-improvement system; they do not create a second autonomous policy learner.

## 3. Relationship to self-improvement

The October 2026 self-improvement work changes this architecture in four important ways.

### 3.1 No new routing-learning store

Flyd already has an evidence-backed improvement loop in `cli/src/crew/self-improve.ts`. Domain failures, misroutes and information-loss incidents become evidence for that loop.

The improver still prefers durable fixes in this order:

```text
check > tool > context > state > trace > prompt
```

A recurring management failure should therefore fix the Jev predicate, transport, validator, store, or state model before adding another prompt rule.

### 3.2 Repetition is evidence, not authority

The voice rule-of-three work established the correct precedent: repeated observations can strengthen evidence, but repetition alone must not mutate behaviour when the classification is ambiguous or consequential.

For command routing this means:

- repeated misroutes are stronger evidence;
- repeated lost-detail incidents are stronger evidence;
- repeated unnecessary escalations are stronger evidence;
- the self-improver still chooses and tests the fix;
- George still gates self-modifying code changes.

### 3.3 Jev belongs at the fast decision boundary

Jev already selects chat turn shape and skills through the canonical System-1 predicate registry. Domain ownership is another predicate in that same registry, not a separate classifier.

Jev answers the cheap question:

> which domain should own this turn?

Flyd remains responsible for meaning, policy, authority and cross-domain judgment.

### 3.4 Self-improvement uses the same chain of command

A self-improvement that requires code is coding-domain work. When FirstMate is present, Flyd sends the improvement to FirstMate rather than silently bypassing the coding boss.

## 4. Shared command objects

### DomainRequest

```ts
interface DomainRequest {
  id: string
  domain: "coding" | "knowledge" | "creative" | "life"
  originalMessage: string
  intendedOutcome: string
  doneWhen: string[]
  createdAt: string
  source?: "chat" | "self-improvement" | "system"
  project?: { name?: string; root?: string }
  contextRefs?: string[]
  parentRequestId?: string
}
```

The original message is authority-bearing and must be preserved verbatim. Flyd's interpretation and acceptance criteria are additive.

### DomainRun

Flyd persists only the organizational state it owns:

```text
queued
accepted
working
needs_decision
completed
failed
cancelled
```

It records the owner and transport correlation, not every worker heartbeat inside the domain boss.

The allowed status moves (plus the legacy `incomplete`) and what each status means to readers (`isOpen`, `isSettled`, `isFinal`) live in one table, `cli/src/command/run-state.ts`; callers use its helpers rather than their own status lists. `mutateDomainRun` checks every status change against it; for now an illegal move is only appended to `refusals.jsonl` (`reason: "illegal_move"`) and still written.

Telling George a run's outcome is one record on the run, `report` (`cli/src/command/report.ts`): `due → reviewing → sending → shown`, or `quiet` (nothing for him), `screened` (the notification gate kept it from him), `held → sending | withdrawn`, `owed → sending | gave_up`. Each domain writes `due` in the same commit as the outcome, so a restart cannot lose it; the command tick (`command/scheduler.ts` `tellDue`, `settleReports`, `tellHeld`) is the only writer after that. "Shown" means he saw it (on screen or in the morning brief); only shown lines feed the next chat turn and the Chief of Staff's "told already" checks. A held report is withdrawn, never rung, once its run moved on or he answered it. The legacy `notified`/`told` flags are still written for one release; the island and `notified.json` stay as last-step de-dupe.

Core's scheduler and `flyd view` write runs at once, so every write goes through one helper in `cli/src/command/store.ts`. `mutateDomainRun` takes the run's own lock file (a lock left by a dead process is taken over after 10 seconds), reads the run as it is now, applies the change, bumps `revision` and replaces the file (temp + rename). `createDomainRun` records a new run, or returns the one already on record. `updateDomainRun` changes a run on record. `commitDomainRun` saves a run edited from an earlier read by applying only the fields it changed; messages merge by id. As a result, no process's update is lost to another's. `saveDomainRun` (a whole replace) is kept for fixtures.

Dispatch is idempotent by request id for every team. FirstMate replays through its inbox (`fm-inbox.sh note --request-id`). Librarian (`dispatchKnowledgeDomain`) and Design Mate (`dispatchDesignMate`) take an optional `requestId`. Dispatching an id already on record returns that run and starts no second set of specialists or lab.

### DomainResult

```text
L0 brief
L1 recommendation + detailed report
L2 specialist outputs
L3 evidence / artifacts / raw result
```

The stored object carries all levels together.

A domain boss's reply is taken verbatim as the report. Flyd reads it leniently (`parseDomainResult` in `command/result.ts`): structured JSON or "key: value" fields are used when the reply carries them, and otherwise the whole reply is the report, kept raw with a high information-loss risk. No brief/report/evidence shape is required, nothing is re-requested for its shape, and no shape check fails a run or notifies George. Flyd's own notes, project placement among them, are bookkeeping: an unplaced or unlisted answer simply stays unplaced (under Other), and a run with `source: "flyd"` is never a card or notice for George (`conversation-view/jobs.ts`, `command/scheduler.ts`). The one exception is a note carrying George's own words (`carriesGeorgesWords`, e.g. his answer to a recorded decision): it still shows when held up, and he hears when it fails.

## 5. Coding domain: FirstMate

FirstMate is the coding boss.

Flyd must use FirstMate's supported durable machine boundary rather than scraping its chat:

```text
fm-inbox.sh ready
fm-inbox.sh note --request-id <domain-run-id> --json -
fm-inbox.sh receipts ...
fm-inbox.sh reply <note-id> ...
```

The request id is Flyd's DomainRun id, giving idempotent restart-safe correlation.

One channel: `FirstmateDomainTransport` (`cli/src/command/firstmate.ts`) is the only code that runs `fm-inbox.sh` (a test enforces it). Every note is a DomainRun or a message on one: chat and desk requests (`submit`), George's corrections and Flyd's chases on a run (`sendMessage`, the run is the parent), a reply he writes under an earlier desk message (a child run with `parentRequestId`), and Flyd's own notes that belong to no run of his — worker check-ins, closes of overtaken calls, task notes, his answer to a decision whose run is gone (`sendFlydNote`: a `flyd-…` run with `source: "flyd"`, George's words as the original message when it carries any, done_when and the return contract; never announced, never chased as a handoff, never a target for his live corrections). A run's answer is FirstMate's formal reply on any of its notes; the window falls back to FirstMate's own chat only after the receipt shows the note was taken up, and never gives one run's words to another.

Before any request is created, `dispatchCodingDomain` (`cli/src/command/coding.ts`) refuses a run whose project root does not exist or that comes from a test process (`VITEST`/`JEST_WORKER_ID`). A refusal creates no DomainRun and sends no note; it is appended to `refusals.jsonl` in the command dir and returned to the caller, which reports it instead of claiming a handoff.

Flyd never starts a FirstMate session or a helper per note: one persistent FirstMate drains its own durable inbox. A note is saved to that inbox whether or not FirstMate is running. While FirstMate is not running (`fm-inbox.sh ready` says it cannot receive and no harness is live), the note's run stays `queued` with the visible reason "waiting for FirstMate to be running" (`DomainRun.waiting`), shown under his message in the conversation view and in the chat tools' replies. Once FirstMate is running, Flyd delivers the queued notes in inbox order: any note saved but not announced gets its wake (`fm-inbox.sh announce`), and the reason clears (`cli/src/command/firstmate.ts`). A note FirstMate, while running, leaves unread for over 3 minutes is recorded backstage once for the council self-review, and each command tick (`tellOverdueNotes`, `cli/src/command/scheduler.ts`) raises one overdue-note reminder per such note on open FirstMate runs through the existing delivery log (`overdueNoteReports`, `cli/src/command/notice.ts`); a read note, or a settled run, raises none.

FirstMate remains authoritative for:

- project choice within its registered fleet;
- worker dispatch;
- worktrees;
- worker supervision;
- coding verification;
- PR/local delivery state;
- coding-level escalation.

Flyd remains authoritative for:

- George's original intent;
- cross-domain priority;
- whether another domain must participate;
- whether a coding decision can be resolved from George's known policy;
- what reaches George;
- retention of the returned layered report.

The FirstMate fleet ledger may later enrich Present/status, but it is not the request/result authority. Durable inbox replies are the canonical handoff result. A reply written as `key: value` lines (`status: completed`, `brief: …`) is read as the structured reply, and a URL, PR or commit it names counts as its evidence. A reply in plain prose is a valid outcome: Flyd's model reads its status (completed, needs decision, failed, still working), and only that reading or a structured reply settles a run. The word-only fallback never decides: prose no model could read keeps the run open and unannounced while Flyd asks the staff once for a one-line JSON status (no second ask until a reply has been read).

Flyd also watches its coding staff from Core (`cli/src/command/fleet-monitor.ts`, once a minute on the agenda scheduler, `FLYD_STAFF_MONITOR=0` off), read-only: `fm-inbox.sh ready`, `state/home-summary.json` and each worker's status log, beside Flyd's own runs. A handoff with no word back for 2 h, or a worker waiting on a decision, failed or gone quiet for 30 min, gets a note to FirstMate asking where it stands, and another every 6 h it stays unanswered (a note the inbox would not take is tried on the next pass). Staff silence never reaches George (`cli/src/lib/reaches-george.ts`); he is told only when nobody has held FirstMate's lock for 30 min while work is open, and a chase that keeps going unanswered is never given up on. This watch is the only chaser: one open chase per run (none while a note about it sits unread, none when the receipts cannot be read). Notes he sent that FirstMate has not read yet are marked in the window (`cli/src/conversation-view/note-receipts.ts`) and wait in FirstMate's durable inbox, getting their wake (`fm-inbox.sh announce`) once FirstMate is running, never a second chase, and never announced to him. A failed domain run goes back to its boss once before George hears it is blocked. The last read is kept in `~/.flyd/command/staff.json`: chat reads it through `domain_work action=staff`, and the conversation view says over the message box only what George has been told and the gate lets reach him. The view and the island follow the session that holds FirstMate's lock (lock pid → `~/.claude/sessions/<pid>.json`), falling back to the newest-written transcript.

## 6. Routing

The chat harness decides turn shape first:

```text
answer | clarify | act | delegate
```

*Superseded for typed chat (2026-12-17): no label decides a typed message's answer or tools. The model reads the conversation with every tool in reach and the tool policy gates each call; `settleClarify` and the clarify gap below no longer exist. The overlay and LIVE still take the kind of reply from Jev's reading.* Historical description: a clarify reading is tagged with its gap: a fact (a lookup, or something the crew can get) or a preference (only George knows). A fact gap is rerouted in the harness (`settleClarify` in `runtime/turn-plan.ts`) to delegate for a request to do something, otherwise answer; only a preference or untagged gap still asks George. A problem George reports (something won't download, install, connect or work, or has broken) is never answered with guesses or questions a tool could settle: `settleProblem` turns an answer or clarify reading into act, and CoS intake (`sortProblem` in `command/cos/routing.ts`) re-sorts a research-only brief to coding in his repo, else life, so it is investigated and fixed or returned as the verified cause and exact fix.

Jev also returns a domain ownership hint:

```text
coding | knowledge | creative | life | general
```

Routing to a team happens at CoS intake (`command/cos/intake.ts`), using the one team list in `command/cos/routing.ts` (`TEAM_TABLE`). The team ids, the `TEAMS` guide, `TurnDomain`, the tool enums, each team's default lead and Jev's `chat_turn_domain` criteria are all derived from it. Flyd's own route for delegated work is just "hand off": with CoS enabled, a delegate turn shows only `hand_off`. With the flag off, a confidently delegated turn shows only its domain's handoff, for example the coding handoff for coding. This prevents the model from choosing a generic background job when FirstMate should own the work.

Other domain bosses are introduced only after their manager contract exists.

## 7. Corrections during active work

A later slice should route corrections as first-class commands:

```text
George correction
  ↓
Jev: correction + domain + active run
  ├─ immediate verbatim delivery to domain boss
  └─ parallel Flyd interpretation / learning
```

The domain boss receives George's exact words. Flyd separately decides whether the correction is task-local, project-local, domain policy, or a durable personal preference.

Personal correction evidence must not be copied into external domain logs solely for learning. Source scope and erasure boundaries from the voice-learning architecture still apply.

## 8. Domain boss return contract

A mature domain boss should return:

```json
{
  "status": "completed | needs_decision | failed",
  "brief": "...",
  "recommendation": {
    "action": "...",
    "reasoning": "...",
    "confidence": 0.9
  },
  "detailed_report": "...",
  "decisions_made": [],
  "unresolved_questions": [],
  "risks": [],
  "evidence": [],
  "artifacts": [],
  "specialist_outputs": [],
  "information_loss_risk": "low | medium | high"
}
```

Flyd persists the original raw reply alongside the parsed structure.

## 9. Upward presentation

Flyd chooses how much to show, but does not manufacture a replacement truth.

Routine result:
- L0.

Interesting result:
- L0 plus relevant L1.

Consequential decision:
- L0 plus substantial L1 and evidence pointers.

George can always ask:

- "What exactly did they find?"
- "Show me the evidence."
- "What did the specialist say?"
- "Why are you recommending that?"

Flyd answers from the retained DomainResult instead of re-running the work.

## 10. Escalation

```text
specialist → domain boss
  insufficient context
  conflicting requirements
  verification failure
  task-local decision

domain boss → Flyd
  cross-domain conflict
  strategic change
  authority exceeded
  persistent failure
  meaningful risk
  user preference required

Flyd → George
  high-impact decision
  irreversible consequence
  unknown preference
  strategy choice
  meaningful financial/external commitment
```

The purpose of each layer is to organize complexity for the layer above it without destroying detail.

## 11. First implementation slice

Implemented first because it proves the architecture with a real domain boss:

1. shared DomainRequest/DomainRun/DomainResult contracts;
2. persistent Flyd command store;
3. FirstMate machine transport using idempotent inbox requests and durable replies;
4. original-message preservation;
5. layered/raw result retention;
6. coding handoff through FirstMate when installed;
7. compatibility fallback to the old internal crew only when FirstMate is not installed;
8. installed-but-unhealthy FirstMate is surfaced rather than silently bypassed;
9. Jev domain predicate in the canonical System-1 registry;
10. five-minute backstage result reconciliation;
11. domain-work inspection tool for lossless follow-up;
12. domain failures/unstructured returns feed the existing self-improvement evidence loop;
13. Flyd self-improvement routes through FirstMate when available.

## 12. Implementation state and next slices

### Knowledge boss — initial slice implemented

Librarian now acts as an interactive domain boss for substantial knowledge work. Its first manager pipeline is:

```text
Retriever ─┐
           ├─→ Fact Checker → Librarian synthesis → layered DomainResult
Researcher ┘
```

Retriever and Researcher run in parallel through the existing durable background-job runtime without speaking to George directly. Fact Checker receives their reports as claims to verify independently. Librarian wakes only after specialist completion, reconciles the work, and stores both its synthesis and the raw specialist outputs.

Documenter and Knowledge Curator remain future specialist roles. Librarian itself should continue to preserve management context rather than becoming the worker that browses every source.

### Live correction routing — implemented

Jev now classifies whether a turn is a correction, decision, priority change, question, cancellation or new request. When a correction/decision targets a domain with exactly one active run, Flyd forwards George's exact wording to that boss before composing its own answer.

For coding, the message is a durable idempotent FirstMate inbox request. For knowledge, it becomes a durable message on the Librarian DomainRun and is folded into later verification/synthesis. If multiple matching runs are active, Flyd refuses to guess.

### Boss interrogation — implemented

Flyd can inspect the retained L0/L1/L2/L3 result with `domain_work show` and create a linked follow-up with `domain_work ask`. The follow-up is a child DomainRun carrying the parent report/evidence, so questions such as "why did you reject option B?" do not require re-running unrelated work or throwing away prior reasoning.

### Cross-domain command graph

One George objective may create several DomainRuns with dependencies. The CoS owns this organizational DAG on the `Objective` (`runs`, `after`); Flyd sees only the objective's reports.

### Creative boss

Build after coding + knowledge demonstrate that the common protocol is stable.

### Life/Ops boss

Build only when there is enough recurring work to justify a manager rather than a skill bundle.

### Chief of Staff — intake, dispatch and reports (on unless `FLYD_COS=0`)

This builds on the split plan (`docs/plans/2026-10-30-flyd-chief-of-staff-split-plan.md`). It is on by default; `FLYD_COS=0` pauses it and keeps the legacy path available for new work.

**Handoff.** With CoS enabled, a `delegate` turn shows Flyd one tool, `hand_off(words, notes, urgency?)`. The call records an `Objective` in `~/.flyd/command/objectives/<id>.json`, kept with George's exact words and Flyd's notes. It returns once the record is durable, without waiting for intake. Objectives are written only through the command store's lock, and every write bumps the objective's `revision`.

**The CoS tick.** `command/cos/tick.ts` runs on every command tick, and `hand_off` also starts it at once.

- **Intake** (`cos/intake.ts`) is one JSON query over his words, Flyd's notes, his recent work, USER.md, the work model and what the team should know (below). It uses the team guide from `cos/routing.ts`. It returns:
  - the team;
  - the outcome and done-when;
  - the project;
  - the brief's decisions field: the calls that come back to George, and those his known policy settles;
  - `took`: one plain sentence saying what it took his request to be. Once the brief is accepted it is kept as an "I took this as: …" line on the objective (`Objective.told`, kind `took`), which the Chief of Staff tab shows, so he can see the reading and correct it.
- **One clarifying question.** He hates being asked, so intake resolves follow-ups from Flyd's notes and his recent work and never asks which project he means when those name one. The one exception: when his own words cannot be read any other way, intake may return `{"question": …}` instead of a brief. The objective then waits on him (`waitingOn` kind `intake`, recorded with `Objective.clarified`), and his reply briefs it again with his answer (`askToClarify` in `cos/tick.ts`). It asks at most once per objective, never for Flyd-generated follow-ups, meeting prep or a standing remit's checkpoint, and a reply that holds both a question and a brief is briefed.
- **Team and lead.** After intake, `routeWork` (`cos/routing.ts`) records on the objective the team, the accountable lead, the rule that decided each and why (`Objective.routing`). A standing owner leads its area's work; otherwise coding work is led by FirstMate, and words such as "research", "understand", "remember" or "source" pick the Librarian only within knowledge work.
- **Flyd's own work.** For George's own words, when this install has a checkout, intake is told Flyd's repository: work that changes Flyd's screen, messages, behaviour or code is coding work there. That choice beats a project the handoff only inherited from where Flyd was running or working (`inheritedProject`), not one he chose. Recent work resolves a message only when it refers back to it.
- **The decisions field** reaches each team in its brief: FirstMate's request body, the Creative Director's brief and the Librarian's synthesis. Every run records its `objectiveId`.
- **Done-when points are sourced.** Each point quotes at least two words of George's (the request, what he added since, his side of the chat behind it) or a recorded result, and names no device, platform or figure those don't; `parseIntake` checks it in code. Flyd's own hand-off notes and USER.md are not sources. Any other point is kept in `assumptions`: the team is told it as a guess, and it cannot fail the work. With no sourced point, what he asked for is itself the done-when.
- **What the team should know** (`cos/team-context.ts`) closes each brief: up to three chat turns from the same session in the six hours before the hand-off, up to five MEMORY.md lines and five TASTE.md rules the request touches (this project's durable rules first, then George-wide ones sharing rare words with it), and the project's earlier unfinished tries. Every line names its source (`event:<id>`, `MEMORY.md:<id>`, `TASTE.md:<id>`, `objective:<id>:run:<key>`); the section is capped at 3,000 characters and marked as evidence, not instructions. Intake sees the same chat, memory and taste lines. It is read again at dispatch through the erasure-aware readers (an erased or redacted turn, a revoked chat source, a retracted memory line or a vetoed taste rule is never read) and sealed into the sent brief with its sources (`PlannedRun.known`); a restart replays it only while every source still stands, else the run is held as unconfirmed or re-queued without it. A calendar-triggered public search and a Flyd-generated initiative carry none of it. `FLYD_COS_TEAM_CONTEXT=0` turns it off.
- **Dispatch** (`cos/dispatch.ts`) sends the brief through each team's existing entry point, with the objective's own request id (`<objective>-r1`):
  - coding goes to FirstMate, with the compatibility crew as fallback;
  - knowledge goes to the Librarian;
  - creative goes to Design Mate's lab;
  - life goes to a background job; guru / life-coach support is the same Life job in coaching mode (`command/life-coach.ts`): a short charter plus his real goals, patterns, work and USER.md, with missing context stated as missing, never invented.

  `refuseLeakedLaunch` runs first. The brief is kept on the objective before dispatch, so a restart dispatches the same brief by the same id, and the team replays it rather than starting the work twice.
- **Refusals.** A dispatch that fails or is refused becomes one `blocked` report ("I couldn't get … started"). An intake that fails is released and tried once more on the next pass; a second failure closes the objective as `cancelled` with an `intakeFailed` record and raises no card, so a transient provider failure never leaves a stale item waiting on George (`intakeFailed` in `cos/tick.ts`). Work that did ask for more words and got none for a day (`INTAKE_WAIT_MS`) is closed the same way, and the organisation graph stops showing it.

**Reports.** A run that serves an objective is never told on its own: while the objective lists the run or is dispatching it right now, including during rollback, `notifyRun` leaves it to the CoS. A life job or new compatibility crew task started for an objective never delivers itself; its result goes through the objective. Legacy crew tasks retain their original delivery path. A crew task that is ready but not landed remains open and reports that it awaits `/land`. When a run settles, the CoS reviews it with the same executive review step. Each result the acceptance check reads gets the Chief of Staff's own review as a told line (kind `review`): "My review: …" with what the result does against what he asked, or what it is short of, whether it passes or is sent back. A send-back stays with its boss. Otherwise the CoS writes one `cos.report` event in the SQLite spine, and Flyd tells George through the shared delivery step (`tellRun` in `command/scheduler.ts`: lead line, focus timing, told once). When the objective is done and verified, that one message may instead carry Flyd's own words from a landing turn: once per objective, never for a follow-up, and bounded as described in `command/cos/landing-turn.ts`. The report kind follows the run's outcome:

- a needs-decision run gives a `decision` report, and the objective waits on George;
- a completed run gives a `done` report;
- a failed run is retried or gives a `decision` report (see Adapting, below).

When the objective came from a chat question, the answer delivered under it (`report` and `answerFrom` in `command/cos/tick.ts`) is the team's own result, whole and not reworded by a model, without the evidence and artefact reference lists; then one line with any defect left ("Still not right: …"), what was not checked, or that the check could not be read. Work that ended without finishing leads with why instead. Outside code, local paths are cut to file names. Brief or team text holding a path or internal wording is never put in a progress or report line (`fitToShow`).

A long findings report (over `LONG_RESULT`, `command/cos/digest.ts`) from a review or looking-only objective, or a long report on a fix Flyd started itself, is never pasted into chat or a notification line. George gets Flyd's short answer, what Flyd decided and a `/report?id=…` link to the whole text (`conversation-view/full-report.ts`, served by the conversation view). From a finished, verified, looking-only review with a project, one model call writes that short answer and Flyd also starts the findings the model marks `needs_george: false` as one follow-up objective (`followsFrom`, key `fix:<objective id>`) and lists the rest as "Your call". It never starts fixes when he said not to change or fix anything, for standing or initiative work, or for a follow-up itself. A self-started fix is left for his review: it is never told to merge, push or deploy, and standing rules and routine-git go-aheads do not apply to it. Looking-only work (`changesNothing`) is never credited with a pull request its result merely mentions.

One writer delivers a report (`deliver` in `command/cos/deliver.ts`): the answer under his message for window work, the chat result for standing work, or the notification for everything else. Each write returns `written`, `already` or `failed`, and the report is recorded on the objective as told only on `written` or `already`; a failed write leaves it untold and counted as a recovery failure, and the same report is written again once its two-minute claim lapses, before any other report can take its place. Window answers are keyed by report id, and an answer written earlier under its run's id for the same turn counts as already said. Work that closes without a report (an intake refusal, a decision whose evidence was lost) answers its turn through the same writer every tick until a write succeeds. Standing work's chat result and the chat card for general and agenda work (`cos-objective-chat.ts`, on unless `FLYD_COS_BRIDGE=0`) keep the outcome line and the whole result, uncut; a standing result whose session the chat cannot read lands in the general chat. Window work gets only its answer, never a second card.

### Chief of Staff — chains, joins and corrections (on unless `FLYD_COS=0`)

This is v8 Phase 6 (`docs/plans/2026-11-08-flyd-orchestration-v8.md`). The plan lives on the objective (`plan`, `after`) and changes only through its lock; there is no new store and no graph engine (`command/cos/plan.ts`).

- **Plan.** Work that needs more than one team gets `runs` from intake: each run's team, outcome, done-when and the runs it waits on (`after`), inside the same objective. Intake plans only what it can brief now. A plan whose runs wait on a run it doesn't have, or on each other, is refused and becomes a `blocked` report. One-team work is one run. Flyd keeps its own task record (status, ownership, evidence, final report), so intake, joins and the acceptance check are told never to make it a step or a missing point.
- **Release.** Each tick dispatches a queued run when all its dependencies are completed and valid, it has no receipt, and fewer than `FLYD_COS_MAX_ACTIVE` (default 3) CoS runs are active across all objectives. A FirstMate run counts as one; a run handed to the compatibility crew holds no slot. Run `rN` goes out as `<objective>-rN`; a later attempt as `<objective>-rN-<attempt>`, so a re-run is never replayed as the old one.
- **Join.** A run that waits on several gets its brief from one query over their retained results: George's exact words go as the original message, the brief carries the synthesis, and it links each dependency's layered result. When that query can't be read, the dependencies' own results stand in, so a model outage never stalls the chain. The join may cancel queued runs the results make pointless and add runs after itself; each is recorded on the objective with its reason.
- **Finished results are never lost.** A team's finished result is recorded even when Flyd had closed, cancelled or given up on the run. An unconfirmed hand-over is matched against the team's receipts by request id before it is sent again or given up. Work its team says is in progress, or whose named worker is running, is never closed for being quiet. Work Flyd closed itself (`closedQuiet`) that then comes back finished is checked like any result and George is told once as a correction; work George cancelled keeps the result and stays cancelled. A cancel note names who it is from.
- **Questions for George.** A question only George can answer, account access included, reaches him as the team's own question (with its recommendation as advice, never an approval), and his answer goes back to the team that asked, once, in his words; Flyd never answers it in his name. One question is open at a time: a second waits (`heldQuestion`) and is shown after the first, and the objective record is not rewritten while it waits. A question unanswered for `REMIND_MS` (3 days) is put to him once more and stays open; it never lapses.
- **Uncertain dispatch.** A run is written `dispatching` before its team is called. A run a dead pass left there is reconciled by sending the same request id as a replay: FirstMate's inbox, the Librarian and Design Mate answer with the run they hold. A one-off job and the compatibility crew keep the request id on their own record, so a replay finds what they started. One that can't be found leaves the run `unknown`: it is never sent again on its own, each pass looks for it again, and after `UNCONFIRMED_MS` (15 min) George gets one decision: Send it again / Drop it. That call waits while another wait is open, and is asked again once that one is answered if the run is still unconfirmed.
- **Corrections.** With several pieces of work open and none named, a correction goes to the only one his words touch, else the only one the latest turn of that chat was about; otherwise `tell_work` asks. A cancel or an answer is never placed this way. Inside the work, a correction targets one run: the only one, or the one the team hint names. If it can't tell, it asks one question and changes nothing. If the correction would touch a one-off job that has already started, it asks whether to do it again instead of re-running it. It bumps the objective's `briefRevision`. Runs outside the target's downstream keep their results, which move forward to the new revision. In the downstream:
  - queued runs get the corrections in their brief;
  - the target, when under way, gets the correction through `sendRunMessage`;
  - completed runs are re-queued with their result attached as prior work.
  A result that arrives for an older revision is kept as prior work and run again, never delivered.
- **Delivery and acceptance.** The one `done` report is written only when every run is completed and valid for the current revision. Before that, one query checks the final result against the objective's done-when. The checker can't open links, so Flyd first reads the pull requests the result names (`pullProof` in `intelligence/executive/finished-check.ts`: only the work's own repositories, merged since the objective was created) and gives what it read to this check and to the accountable lead's review. The reviewer is given the whole result (`cos/result-copy.ts`: copied whole up to `REVIEW_COPY`; a copy Flyd had to cut says so and where the rest is, so Flyd's cut is never taken for the team's gap), a main report and its later additions judged together, and the pictures the result names as proof (`cos/pictures.ts`: only files inside the work's own folders, opened read-only) plus screenshots committed in those pull requests (`PullProof.pictures`). A check that can't be read is asked once more; still unreadable, it is not a pass: George hears the work is finished but not double-checked, with the result to look at. A single final domain run is told through `tellRun`; anything else is one line.
- **The final review** (`command/cos/verdict.ts`). The reviewer says whether the result does what he asked (`addresses`), one named `defect`, and what is `unproven`; `settleVerdict` decides in code. A named defect is worked on again. Missing proof alone never is: the work closes `delivered`, and he hears it once with one caveat ("Done and merged; not checked on your phone."). Merged code is at most `delivered`, however green its checks, and never `verified`. A result that misses the ask with no defect named closes `short` without a retry. `fairVerdict` turns a defect that is only Flyd's own limit into what was not checked: a defect about missing screenshots, pictures or recordings, only when Flyd actually opened a picture (a picture named but not opened is not proof), or an ending called cut off when Flyd cut the copy. Any other defect, such as "no evidence the form validates", is a real missing item and still fails.
- **Adapting.** A failed run, or a final result with a named defect, is re-briefed to its team with why, carrying the earlier result itself or a readable path to it (never an internal id) and asking for the one named gap (`priorResult` in `cos/result-copy.ts`), within the limits in `command/cos/recovery.ts`: an attempt cap (`FLYD_COS_MAX_ATTEMPTS`, default 3), and never when an outward effect might be repeated. A one-off job may have acted outside, so it is never re-run on its own. A failed reply that says "Do not retry" as an instruction of its own is neither sent back nor sent again, and nor is a failed FirstMate reply identical to its previous one; an identical reply that falls short is not re-briefed either (`saysDoNotRetry` and `repeatsItself` in `command/cos/tick.ts`). A knowledge result still short at the cap goes once to coding, to investigate only, when coding holds a valid result for the same project (`rerouteShortKnowledge` in `command/cos/tick.ts`). Closed work is never started again by itself, whatever it closed on; he asks again, or it stays closed. A Librarian step that finished with questions still open is asked again once before work closes short: each such step, and the steps built on it, run again with the open questions as the shortfall, even when recovery would otherwise hold (not where a step may have acted outside), and George is told it is going back to the Librarian. When George later asks about the same matter, intake is shown the Librarian's open questions on his own recent work that closed short or delivered (7 days, his words only) and may mark the message `asks_again`; the Librarian is then asked first, with its earlier answer, whichever team intake chose (`command/cos/librarian-follow-up.ts`). A result still short after all that, or one whose verification is unavailable, is not held back: it is delivered whole (to the asking turn when the objective came from a chat question) with the shortfall or the unverified note, and the objective closes `done` with the shortfall kept as `parked`; it is not re-delivered. A failure that is not retried is one `decision` report, and an unanswered close-but-not-there decision is not re-checked. Each adaptation is recorded with its reason, and `work_status` shows the plan, his corrections and the adaptations.

### Chief of Staff — waiting work (on unless `FLYD_COS=0`)

This is v8 Phase 7. Each objective records what it waits on George for (`waitingOn`: the report, its kind, question and options), so nothing waits silently and his reply has somewhere to go. Each wait kind takes only its own answers (`WAIT_ANSWERS` in `command/cos/types.ts`): work that couldn't start (`intake`) takes his words and is briefed again; a run's own call (`run`) goes to that run; a run that didn't finish (`retry`) is tried another way or dropped; a result that fell short (`accept`) is taken as it is or tried another way; work gone quiet (`stuck`) is nudged, parked or left running; a hand-over never confirmed (`unconfirmed`) is sent again or dropped. A run that didn't finish is a wait, never a terminal objective status.

- **Every wait carries a question.** An objective waiting on George with nothing asked gets one: "“X” is waiting on you for Y", where Y is the open question of a run awaiting his decision, or "a decision". One with nothing planned never started, so it asks for more and his words brief it again, whatever was recorded; a correction with no part left to pick never asks "Which part is this for?".
- **Snooze.** `tell_work` with `kind: "snooze"` and `until` (`this_evening`, `tomorrow_morning`, or a time he names) sets the wait aside. Until then the CoS raises nothing for it and doesn't treat the objective as stuck; the rest of the objective carries on. At the time it is raised once more ("Back as you asked: …"). `work_status` lists it as snoozed until then.
- **His reply resumes the same objective**, never a new task. `tell_work` with his answer (`kind: "decision"`, and `choice` when he picked an offered option):
  - a run's own call goes to that run, as before;
  - work that couldn't start goes back to intake with his answer added;
  - a result that fell short is delivered when he takes it as it is;
  - otherwise what didn't make it is tried again with his words, or dropped (with what waits on it) when he says to drop it.
  - an option counts only when `choice` names it, or when his words name exactly one offered option; an unclear stuck reply, or one naming two options, asks again and changes nothing;
  - his words alone never re-run a one-off job that already ran: he is asked first, and only an explicit option runs it again. A job whose dispatch was refused never ran, so his words re-queue it as for any retry ("Try again" / "Drop it").
- **Nothing stalls silently: one watchdog** (`watch` in `cli/src/command/cos/tick.ts`). A working objective with nothing out with a team and nothing ready to start ends on that pass with one plain answer: what came back, and why it stopped ("I couldn't finish …: <reason>. Here's what I found: …"). Work out with no update for its window (`now` 30 min, `today` 4 h, `whenever` 24 h; at least 1 h while coding is out) is checked on once: a Librarian run gets a note asking where it stands, a FirstMate run is chased by the fleet monitor, and the status line under his message says "Checking on it". At four windows with no update the runs are cancelled and it ends the same way, naming where it stalled. Objectives waiting on him, ongoing ones and ones he parked himself are left alone; a crew task settles through its own supervisor. New objective-owned crew work that is ready awaits `/land` and completes after landing; a failed crew task is not sent again automatically; discarded work closes as cancelled. An objective whose runs are all dropped or cancelled closes as cancelled. A completed step releases the steps after it (no model check between steps); an unreadable final check delivers the result at once as unverified. Domain runs nothing open follows and nothing has updated for a week are marked abandoned once per Core.
- **Plain run statuses** show in `work_status(objective_id)` only, so only when he asks: interrupted, retrying; picked up (a retry finished it); replaced (a newer revision took over); reported twice (one result kept); still finishing (gone quiet; the chaser is on it).
- **Not yet covered:** the conversation view's Needs you column has no snooze button. It lists FirstMate's own calls, not the CoS's reports, so a snooze is set by telling Flyd.

### Chief of Staff — steering and status (on unless `FLYD_COS=0`)

This is split plan Phase 4. With CoS enabled:

- **Steering.** `tell_work(message, kind?, objective_id?, team?)` replaces the in-turn fast path that sent a correction straight to a domain run.
  - The CoS (`command/cos/steer.ts`) resolves which open objective the message is for. The Jev domain reading arrives as a team hint that narrows the list.
  - It delivers the message through `sendRunMessage` to that objective's open run.
  - When two or more objectives match, it returns one question for Flyd to ask instead of guessing. It forwards nothing when no work is under way.
  - A cancel is passed to the open run and closes the objective; an objective with nothing dispatched yet is closed directly. A background job or crew task cannot be cancelled this way, so the cancel is reported as not delivered.
- **Status.** `work_status(objective_id?)` is read-only. It lists his open and recent objectives and their stage, or returns one objective's retained result (report, decisions, open questions, artefacts), so a follow-up question never dispatches anything. A desktop question that names open work or its team also gets these records in its turn up front (`asksAboutWork` in `command/cos/steer.ts`).
- **Follow-ups on a work item.** A message written on an unfinished work item, and read with confidence (`chat_turn_command_kind`) as a status check, correction, decision, priority change or cancel, opens no new work: the tool policy (`runtime/tool-policy.ts`) refuses every new-work dispatch, including `hand_off` and `pass_on_question`, and Flyd answers from `work_status` or steers with `tell_work`. A reply that promises action with nothing started is rewritten to say so. Questions that may need investigating, new requests, plain-chat messages and messages on finished work can still be handed off.
- **Tool set.** On George's own turns, Flyd's tools no longer include the management tools (`start_*`, `pass_on_question`, `background_task`, `domain_work`, `crew`) or the code-writing ones (`edit_file`, `write_file`).
  - A shell command that changes anything is refused with "hand it off".
  - Every route may steer work under way with `tell_work`; routes that hand work over (delegate, answer, act) do it with `hand_off`.
  - Unattended runs (background jobs, the agenda) are the work itself and keep their tools.
- **LIVE.** A LIVE or command-bar `task_plan` becomes a `hand_off` objective (`handOffLiveTask` in `runtime/live-task-intake.ts`) instead of a separate `AgentTask`.

## 13. Success criteria

The architecture is working when:

- George can begin almost every substantial request with Flyd;
- coding requests reach FirstMate without George having to address FirstMate;
- Flyd can answer detailed follow-ups from retained results;
- a domain boss can ask/receive a real escalation without exposing worker chatter;
- domain failures enter the existing improvement loop;
- confident Jev routing lowers latency rather than adding a second reasoning turn;
- no boss summary is the sole surviving copy of important evidence;
- Flyd increasingly resolves lower-level questions without involving George;
- George spends more time on goals, taste and consequential decisions than task management.

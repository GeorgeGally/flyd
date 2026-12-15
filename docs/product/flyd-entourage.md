# Flyd Entourage — leadership ownership operating contract

**Status:** R5 ownership merged in [`32a4cc1`](https://github.com/GeorgeGally/flyd/commit/32a4cc1988c5330916ef1d9948f22c0f3fe36172); R6 rounds, signals and notebooks implemented on `main` (see the plan). Installed Mac/Core acceptance **not yet verified**.  
**Implementation plans:** [R5 leadership-first](../plans/2026-12-05-flyd-entourage-r5-leadership-first-implementation.md), [R6 rounds](../plans/2026-12-08-flyd-entourage-r6-rounds.md).

## Product promise

George can ask Flyd to **look after an entire area**, rather than supervise every task.
Flyd is the only user-facing voice. Chief of Staff owns prioritization, cross-team objectives, recovery and final verified acceptance.
One accountable, stable leader owns each accepted outcome, with specialist work executed through the *existing* four CoS domains.

| Lead | Owns the result of | Executes through |
| --- | --- | --- |
| FirstMate | Engineering and technical reliability | Coding + CoS cross-domain work |
| Creative Director | Design quality and aesthetic direction | Design Mate + specialist designers |
| Librarian | Grounded research and governed knowledge | Retriever, researcher, fact checker, Memory 2.0 |
| Guru | Accepted personal growth and commitments | Existing consented Life/coaching mode |
| Mentor | Commercial strategy and ventures | Knowledge, creative, coding and Life; no invented business transport |

**The role is not an always-running model.** Each lead does *rounds* on the existing agenda tick (below): it reads what it can see, and only when something changed does it judge once and decide.  A standing responsibility holds the original accepted intent, owner, evidence-backed decisions, verified outcomes and the remaining goal. A CoS objective is one delivery under that remit, never its lifetime. The leader may accept or reject specialist output on professional grounds; a separate CoS verifier remains authoritative for claiming success.

## Conversation controls

- “Look after [named area]” / “Take responsibility for [named project]” creates **one** standing responsibility at once, and Flyd states its terms in one sentence. Other wording (“Grafix is yours now”, “keep an eye on Grafix”) gets a one-sentence proposal; George's own next message accepts (“yes”), narrows (“yes, but just tell me”) or declines it. Hypothetical wording and model arguments never accept.
- Each remit carries what the lead may do on its own: `look` (read signals, repos, files; research) and, by default for FirstMate, Creative Director and Librarian, `prepare` (local, reversible work: reproduce, commit on a `flyd/round-*` branch, test, draft). Guru and Mentor default to `look`. Landing on a default branch, sending, publishing, spending and credentials are never in the set.
- “What are you looking after?” / “Where are we on [project]?” reads the retained scope, owner, objective receipts, decisions and truthful outcome.
- “Pause [subject]”, “Resume [subject]”, “Stop looking after [subject]” change the standing remit; no new work may dispatch after it is paused or revoked.
- “What's FirstMate doing?” / “Anything on Grafix?” reads the lead's notebook: open threads, attempts, last round.
- “Review [already owned subject] next week” still creates **one explicitly scheduled read-only checkpoint** if the user actually accepted the subject and schedule. It is not recurring; the existing agenda starts one deterministic CoS Knowledge review when due. Pending checks are canceled on pause; revocation also invalidates already queued autonomous checkpoints. No new tool/source/effect permissions are created.
- An ordinary one-off task continues to use `hand_off`; owning a subject does not transform every mention of it into an action.
- The only delivery surface is **Flyd chat**; significant verified results and genuine decisions come through the existing conversation. No Activity feed, notification spam or permanent staff roster. The graph represents *real* CoS work and is empty when idle.
- Still-open decisions follow the **accepted responsibility**, not the chat window where they originated. New conversations show the current user-only decision from live CoS `waitingOn` and verified source revision; answered or stale decisions retract themselves. This is a read-only projection, not a duplicate notification.

## Rounds

On every agenda tick (`entourage-rounds`, `command/entourage/rounds.ts`), for each active remit whose cadence is due (FirstMate 15 min, Creative Director hourly, Librarian and Guru daily, Mentor weekly) or whose work just finished:

1. **Reconcile** threads whose round objective finished: a short or unverified attempt is retried once with what was missing; after two failed attempts Flyd asks George once. Delivered work (no known defect, not fully checked) is not retried. A verified or delivered fix branch is pushed (that branch only, never the default branch) so the same CI workflow can check it.
2. **Read signals**, deterministically and without a model (`signals.ts`): GitHub Actions on the default branch of the subject's repos (FirstMate), the outcomes of the remit's own work, due or overdue commitments from People (Guru), and existing curated initiative findings about the subject. An unreadable source is `unknown`, never “all clear”.
3. **Claim** the combined revision under the responsibility's lock. An unchanged revision ends the round: idle rounds make no model call and say nothing.
4. **Judge** at most three new observations in one metered quick-model call, then enforce in code: `quiet`, `note` (a thread, no message), `tell`, `ask` or `act`. Mentor can only reach quiet, note or tell: it gives judgment and challenge, it does not dispatch. `act` opens one round objective (`origin.surface: "round"`, deterministic id) through ordinary CoS intake, with the lead accountable; at most one active round objective per remit and four a day.
5. **Tell** through Flyd chat only, tied to the notebook thread. A prepared CI fix is told only once a run of the **same workflow on the fix branch's exact commit** passes with the previously failing jobs green and no change to tests or workflows; otherwise it is told as “ready, not CI-verified” with the reason. A green CI run is described as resolving the CI failure, not as proof the underlying defect is fixed. Landing remains George's word.

CoS revalidates the remit, its acceptance and its permitted actions before dispatching a round objective; pausing, revoking, narrowing or `FLYD_ENTOURAGE=0` stops new round work. Worker isolation is not yet OS-enforced: the prepare-only limit on round objectives is stated in the brief and checked at CoS dispatch, not enforced inside the worker. Until isolation lands, that is a known gap, not a guarantee.

## The main-session / CoS noise barrier

The domain workers generate many internal events. CoS owns the noise; Flyd retains **one current George-only decision** keyed to an exact subject, purpose and authorization scope. Repeated prompts from the same work do not create repeated user messages. The decision remains outstanding until answered or superseded. The original source version, objective and permission must still be valid when an answer is applied; two different recipients or actions must never share a blanket approval.

`reaches-george.ts` is an eligibility filter, **not** a persistent memory of outstanding decisions. Retain user decisions through CoS's existing `waitingOn` and `decisionReceipts`, with a small deduplicating handover projection only where necessary.

## Constraints and safety

- Existing `AGENTS.md` tool policy and grants apply unchanged. A named lead, project goal, long-lived remit or remembered preference **never** grants new source reads, access keys, money movement, deployments, external sends, contacts or destructive changes.
- Current standing policy for routine local work and ordinary approved pushes to George's own origin is not revoked by a new fictional “land it” requirement. Do not enlarge it either.
- Do not persist independent private autobiographical memory in the entourage. Librarian and Council remain governed by Memory 2.0; source consent and erasure must apply to derived portfolio and chat state.
- `FLYD_ENTOURAGE=0` stops new remits, rounds and round objectives while preserving existing ordinary CoS behavior and historical acceptance state.
- A lead's notebook holds work state and evidence references only; chat erasure scrubs it with the remit, retracts round messages and turns the round Objectives opened by then into empty cancelled shells, with their runs, jobs and reports.
- Objective `status: "done"` is administrative closure; only independent **same-revision** final acceptance is verified success. Missing evidence is unknown, checker failure unverified, a named defect or missed ask short, work with no known defect that was not fully checked (merged code included) delivered, user “take as is” not independently verified.

## Verification and release

Minimum acceptance is **one multi-domain standing remit** that survives restart and yields a true reviewed outcome with the user spared routine handoffs. Then real FirstMate, Creative Director, Librarian, Guru and Mentor reviews must be checked on the installed Mac, with the actual project and source permissions. Validate closed-short/unverified/cancelled and user-decision replay under concurrent work.

After integration or pull on `main`, run `cd cli && npm run lint && npm run build && npm test` plus the focused CoS suites. On the Mac, also run the required `flyd council memory-audit` and `flyd council status`, record results as `AGENTS.md` instructs, install/restart the running Core and verify chat/graph/FirstMate/Design Mate. GitHub CI is not proof of installed-Mac acceptance.

**Do not claim the entourage fully installed or empirically useful solely because the branch builds.** Record exactly what remains untested and the next responsible operator if local acceptance is inaccessible.

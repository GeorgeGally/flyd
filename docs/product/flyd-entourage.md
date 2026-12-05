# Flyd Entourage — leadership ownership operating contract

**Status:** R5 code merged into GitHub `main` via [PR #410](https://github.com/GeorgeGally/flyd/pull/410), commit [`32a4cc1`](https://github.com/GeorgeGally/flyd/commit/32a4cc1988c5330916ef1d9948f22c0f3fe36172). Exact feature-head CI passed; installed Mac/Core user acceptance **not yet verified**.  
**Implementation plan:** [R5 leadership-first](../plans/2026-12-05-flyd-entourage-r5-leadership-first-implementation.md).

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

**The role is not an always-running model.** A standing responsibility holds the original accepted intent, owner, evidence-backed decisions, verified outcomes and the remaining goal. A CoS objective is one delivery under that remit, never its lifetime. The leader may accept or reject specialist output on professional grounds; a separate CoS verifier remains authoritative for claiming success.

## Conversation controls

- “Look after [named area]” / “Take responsibility for [named project]” can create **one** standing responsibility, only when the user actually asks. Ambiguous one-off or hypothetical wording must not silently create a permanent remit.
- “What are you looking after?” / “Where are we on [project]?” reads the retained scope, owner, objective receipts, decisions and truthful outcome.
- “Pause [subject]”, “Resume [subject]”, “Stop looking after [subject]” change the standing remit; no new work may dispatch after it is paused or revoked.
- “Review [already owned subject] next week” creates **one explicitly scheduled read-only checkpoint** if the user actually accepted the subject and schedule. It is not recurring; the existing agenda starts one deterministic CoS Knowledge review when due. Pending checks are canceled on pause; revocation also invalidates already queued autonomous checkpoints. No new tool/source/effect permissions are created.
- An ordinary one-off task continues to use `hand_off`; owning a subject does not transform every mention of it into an action.
- The only delivery surface is **Flyd chat**; significant verified results and genuine decisions come through the existing conversation. No Activity feed, notification spam or permanent staff roster. The graph represents *real* CoS work and is empty when idle.
- Still-open decisions follow the **accepted responsibility**, not the chat window where they originated. New conversations show the current user-only decision from live CoS `waitingOn` and verified source revision; answered or stale decisions retract themselves. This is a read-only projection, not a duplicate notification.

## The main-session / CoS noise barrier

The domain workers generate many internal events. CoS owns the noise; Flyd retains **one current George-only decision** keyed to an exact subject, purpose and authorization scope. Repeated prompts from the same work do not create repeated user messages. The decision remains outstanding until answered or superseded. The original source version, objective and permission must still be valid when an answer is applied; two different recipients or actions must never share a blanket approval.

`reaches-george.ts` is an eligibility filter, **not** a persistent memory of outstanding decisions. Retain user decisions through CoS's existing `waitingOn` and `decisionReceipts`, with a small deduplicating handover projection only where necessary.

## Constraints and safety

- Existing `AGENTS.md` tool policy and grants apply unchanged. A named lead, project goal, long-lived remit or remembered preference **never** grants new source reads, access keys, money movement, deployments, external sends, contacts or destructive changes.
- Current standing policy for routine local work and ordinary approved pushes to George's own origin is not revoked by a new fictional “land it” requirement. Do not enlarge it either.
- Do not persist independent private autobiographical memory in the entourage. Librarian and Council remain governed by Memory 2.0; source consent and erasure must apply to derived portfolio and chat state.
- `FLYD_ENTOURAGE=0` prevents accepting or reviewing new standing leadership while preserving existing ordinary CoS behavior and historical acceptance state.
- Objective `status: "done"` is administrative closure; only independent **same-revision** final acceptance is verified success. Missing evidence is unknown, checker failure unverified, explicit acceptance shortfall short, user “take as is” not independently verified.

## Verification and release

Minimum acceptance is **one multi-domain standing remit** that survives restart and yields a true reviewed outcome with the user spared routine handoffs. Then real FirstMate, Creative Director, Librarian, Guru and Mentor reviews must be checked on the installed Mac, with the actual project and source permissions. Validate closed-short/unverified/cancelled and user-decision replay under concurrent work.

After integration or pull on `main`, run `cd cli && npm run lint && npm run build && npm test` plus the focused CoS suites. On the Mac, also run the required `flyd council memory-audit` and `flyd council status`, record results as `AGENTS.md` instructs, install/restart the running Core and verify chat/graph/FirstMate/Design Mate. GitHub CI is not proof of installed-Mac acceptance.

**Do not claim the entourage fully installed or empirically useful solely because the branch builds.** Record exactly what remains untested and the next responsible operator if local acceptance is inaccessible.

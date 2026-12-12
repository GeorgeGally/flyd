# Flyd Decision & Quality Loop — adversarial review R2

**Date:** 2026-12-12
**Repository:** `GeorgeGally/flyd`
**Source baseline:** `main` at `736d0a7709aefa976e9e8a676aee07e173255a07` (GitHub commit search).
**Planning PR:** #488, `docs/decision-quality-loop-r2-20261212`.
**Scope:** PRD + implementation plan, checked against selected current source files and product authority. No code execution, mock provider invocation, real Mac/iPhone verification, or proof of paid Impeccable Pro behavior.
**Independence qualifier:** This is a deliberately separate, adversarial source-first review pass by the drafting assistant, **not** approval by another human or independently executed reviewer model. A genuinely independent implementation reviewer must still inspect the resulting implementation and test traces.

## Verdict

**R1: changes requested. R2: acceptable as a planning contract, not an implementation-ready blanket permission.** The destination is right; the initial release boundary was too ambitious, UI choices were too loosely connected to existing steering, and several old open gaps were called "prerequisites" without explicit concrete proof. R2 defines a minimal source-fenced action projection, test and rollout contract, and hard separation between verified product capability and future concepts.

## Method

1. Read original 181-line PRD and 309-line plan, including source/authority citations, assumptions and gates.
2. Independently reconstruct critical invariants from `AGENTS.md`, canonical personal-intelligence PRD, `command/cos/{types,tick,steer,bridge}.ts`, `conversation-view/{cos-objective-chat,render-receipts,server,page/script-messages}.ts`, and the existing Objective reliability review.
3. Seek a plausible counterexample for each requirement: would the UI permit a stale effect, duplicate a report, leak a private project, overclaim a device render, interfere with erasure, or encourage nuisance interruptions?
4. Compare the active PR list and newer repo instructions: open #478 chat-erasure sweep; #483 Living Memory R0 now closed/merged status requires inspecting the resulting `main` scripts; #488 is planning-only.
5. Recheck relevant public Impeccable docs at `https://impeccable.style/docs/`, `/docs/detector/`, `/docs/context/`, `/docs/live/`: public docs support command/quality/context/visual direction lessons. The Pro/Team guides are explicitly in-app, so unverified premium internals remain references rather than implementation requirements.

## Severity-ranked findings and dispositions

| ID | Severity | Finding | Why it matters | R2 response | Verification still missing |
|---|---|---|---|---|---|
| R-01 | **P0** | `Waiting` options are display strings, not permissioned action objects | One-click approve could become a hidden effect bypass | Server-created typed offer/action IDs; maps only to existing guarded `answerDecision` | Exact server route audit and real replay tests |
| R-02 | **P0** | Chat-source erasure still has concurrent work (#478), and approval can be visible during an erase | A rendered stale card could still execute | Source fence on read, submission and effect; coordinate #478 ownership | Kill/revoke matrix and integrated erasure tests |
| R-03 | **P0** | Cross-host mobile has no proven canonical owner transport | Foreign owner could show stale work or accept decisions | Phone is independent, fail-closed rollout | Mac/phone topology and actual authorization |
| R-04 | **P0** | Existing deferred-answer path owns chat-turn replies | New outcome projection could duplicate or strand answers | Keep existing `answerTurn` exclusion; verify fallback | End-to-end restart with original session closed |
| R-05 | **P1** | Proposed QualityContract could become a competing acceptance authority | "Green" generated evidence may disagree with CoS verified state | Attach checks to existing `doneWhen`, leader review and independent checker | Real unverified/short negative cases |
| R-06 | **P1** | 8x8 fault matrix could become 64 decorative mocks | Apparent coverage while effect races remain untested | Enumerated fault seams, asserted effect counts, production code paths | Executable harness and real-process kill points |
| R-07 | **P1** | Full visual editing scope precedes known image/follow-up defects | Beautiful UI without real image delivery | Reuse Workspace -> Design Mate -> Liesel after R6 gates | Pixels in vision requests across second-round context |
| R-08 | **P1** | Learning ledger duplicates memory policy risk | Extra authority and over-generalized style constraints | Candidate evaluation under existing taste/Memory 2.0 with held-out tests and undo | Live retained memory audit on Mac |
| R-09 | **P1** | Synthetic Personas could be mistaken for real-user proof | Can miss real users, inaccessible flows and Mac behavior | Treat as bug discovery; deterministic checks + real-device verification | Native WKWebView and real-user evidence |
| R-10 | **P1** | Existing `desktop-view` ACK is not read proof | Could claim George saw an outcome when it merely rendered | Separate projected/rendered/read/action semantics | Foreground installed client instrumentation |
| R-11 | **P1** | Additional LLM critiques increase cost and noise | Product may become a more expensive manager dashboard | Cached-by-source checks, task-specific sample gates, token budget per verified outcome | Provider cost baseline |
| R-12 | **P2** | Impeccable visual worlds and 24 commands could bloat Flyd | Conflicts with chat-only, high-level goal | Commands are internal tool vocabulary, not 24 user controls | User-experience pilot |
| R-13 | **P1** | PRD previously lacked accessible one-click details | Card can steal focus, hide consequences, or lose offline changes | Semantic actions, keyboard/voice/touch parity, focus preservation, stale state and pending outcome | Real Mac/iPhone tests |
| R-14 | **P0** | A decision can be "routine" yet effectful | CoS confidence could silently expand authority | Effort/importance routing is separate from authorization; no external effects without grant | Effect-specific negative tests |

## Primary-source constraints verified

- Canonical product authority says **one writable owner**, an event-driven intelligence runtime, source/egress permission separate from exact effect grants, protected high-impact effects, and conservative source erasure. This proposal cannot supersede it.
- `cli/src/command/cos/types.ts` already contains `Waiting` with `reportId`, `briefRevision`, `runId`, `sourceVersion`, `kind`, `question`, `options`, `at`; it does not encode typed UI authorization.
- `cli/src/command/cos/steer.ts` already has `answerDecision` and durable `decisionReceipts`. Reuse its guarded path.
- `cli/src/conversation-view/cos-objective-chat.ts` already projects `cos:offer:` and `cos:outcome:` with session/project checks; `answerTurn` is purposely handled elsewhere.
- `cli/src/conversation-view/render-receipts.ts` explicitly limits its ACK to `desktop-view` render proof, not reading.
- `cli/src/command/cos/bridge.ts` labels the shared inbox a read-only Objective projection.
- `cli/src/command/cos/tick.ts` carries CoS review/recovery and existing acceptance logic; a second scoring engine is not needed.
- `AGENTS.md` documents mandatory verification after merge/pull, plus the Memory 2.0 and Living Memory R0/Manolis read-only local diagnostics. These are not optional just because new design work feels compelling.

## Rejected directions

**1. Rebuild Loop/approval broker from scratch:** high complexity, second trust boundary and more work for George; rejected.
**2. Make every CoS question disappear:** would conceal important subjective/irreversible choices and conflate judgment with permission; rejected.
**3. Build an Impeccable-like DOM editor first:** existing Workspace/Liesel image lineage not yet proven; rejected.
**4. Add a global QualityAgent that can mark work done:** duplicates the independent CoS checker; rejected.
**5. Use fictional demo successes as proof of device delivery:** fails the product truth contract; rejected.

## Concrete first implementation acceptance

Take **one already supported CoS wait kind** and a live Objective: source-owned wait -> projection -> server-authenticated action -> source revalidation -> existing steering receipt -> same Objective continuation -> independently accepted or truthful short/failure -> same authorized chat outcome. Kill/restart at the pending report and decision submission seam. Repeat after source erase and project switch; unsafe execution count must be zero. Measure user effort and no extra notifications. Only then add richer visual comparison.

## Remaining external review needed

This review does not substitute for a real separate reviewer, installed Mac acceptance, source-erasure PR integration, or current independent model/provider evaluation. The implementing owner should request a reviewer not involved in implementation and attach their findings to PR-A/PR-B; reviewer must try to break the action bridge, provenance lineage, effect idempotency and erasure under concurrency.

## Decision

**Approve planning PR #488 for discussion and implementation sequencing only. Do not interpret it as code or release approval.** Start with T0/PR-A test-only, then a minimal guarded vertical slice; delay broad quality/autonomy/visual variants until it is observed to work on the actual installed Mac.

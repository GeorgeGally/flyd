# Octopus-inspired work: one system, ten facets

**Status:** Planning-only; not ready for full implementation. No implementation, merge, Mac isolation proof or deploy verification has occurred. Five bounded leaf activities are specified as implementation-ready on paper; that does not authorize starting them in this planning revision.
**Code references read at:** `main` at `6dd14e0` (source read; not run on the Mac). The FirstMate harness at `~/Documents/firstmate` is outside the repository and has not been read.
**Authority:** `AGENTS.md` and `docs/product/flyd-personal-intelligence-prd.md` win over this file.
**This file and [00-sequence.md](00-sequence.md) are identical on all ten branches.** There are no override sections anywhere in this plan: where two documents disagree, that is a defect to fix in the text, not something a later paragraph settles.

## 0. The acceptance test

**Does Flyd become materially more capable and independent without giving George more to manage?** If the architecture is impressive and his experience does not change, this has failed.

Flyd should understand what is important, decide what deserves attention, coordinate work, improve its own capabilities and deliver results. Two behaviours must both be visible from the first slice:

- **Competence:** Flyd notices an actual problem on its own, prepares a credible solution and asks only when necessary.
- **Intelligence:** Flyd notices something worth telling him, from what it already reads (Scout, the initiative cycle), without him creating a watch or a task.

The first proves it can operate. The second is what starts to make it feel alive.

## 1. What Octopus contributes

[Octopus](https://github.com/miuuyy/Octopus-SI-OS) is five ideas: work is data that parks and wakes on arrival; capabilities are files the system can read and rewrite; authority is formed at the moment of use from where the work sits; success is a mark from a verifier that looked at the thing; self-evolution is changing what shapes the next piece of work. It also enforces process authority with an OS sandbox, separately from policy. Flyd had no equivalent of that second layer; §5 adds one.

## 2. What the code audit found (verified in source)

| Area | What `main` has |
|---|---|
| Authority | Decided in four unrelated places: `runtime/tool-policy.ts`, `runtime/initiative/mandate.ts`, `entourage/responsibilities.ts` `standingAcceptanceCurrent`, WhatsApp reviewed drafts. `intelligence/capabilities/authority-ledger.ts` is an in-memory map with no production caller |
| Workers | Coding work goes to FirstMate when installed (`command/cos/dispatch.ts`), else to crew. Both run **as George's macOS user with his environment**: FirstMate via `fm-inbox.sh` with `{...process.env}` (`command/firstmate.ts`), crew via `claude -p --dangerously-skip-permissions` or `cursor-agent --force` (`crew/crew.ts`). Crew's only limit is a list of forbidden command prefixes. His keychain, SSH keys and `gh` token are reachable from any of them |
| Worker output | Crew's checks run the worker's code as George (`runCheckCommand`: `/bin/bash -lc` in the worktree). Crew lands by merging in George's own checkout. The FirstMate request body delegates "merging finished, reviewed, green work" |
| Flyd's own fixes | Self-improvement fixes land on a model's review (`crew.ts` `landsOnItsOwn`), or FirstMate merges them (`crew/self-improve.ts` dispatches with that same request body) |
| Local services | The conversation view embeds its send token in a page any local process can fetch (`conversation-view/server.ts`, `/work`). Its threat model is other browser origins, not other local users |
| Verification | `finalOutcome`, `outcomeOf()`, a checker step and delivery states are live. "Verified" mostly means a second model agreed, and that model may be from the same family when no other is configured (`cos/tick.ts` `defaultCheck`) |
| Noticing | `runtime/initiative/cycle.ts` already derives source-backed candidates from projects, Scout editions, advisories and recurring CoS obstacles, one a day at most, on by default but only with the `initiative.curated` consent. The candidates are template questions ("Could X from <headline> help <project>?"), and only two kinds ever reach presentation (`policy.ts` requires two sources). They are written as Activity cards; George decided on 2026-12-05 that delivery is chat plus the graph window |
| Telling him | `runtime/delivered.ts` `deliverOnce()` sends a 220-character native notification. Held reports (`holdReport()`) are released by the command tick as notifications, or read once into the morning brief. Nothing existing carries a line into an ordinary chat turn without an objective; `tell()` adds that |
| Remits | `StandingResponsibility` exists; Entourage R6 plans notebook, rounds, signals and permissions |
| Clock | Agenda tick every 5 min (also from a separate launchd process), command tick every 15 s; wake-on-change only with `FLYD_COS_BRIDGE=1` |
| Learning | Six learners with separate stores. Skill promotion needs exactly twenty real jobs and a replay harness that does not exist (`evals/real-job-skill-gate.ts`) |

## 3. The one loop

```text
Remit ──watches──▶ Signal ──changed──▶ Round ──▶ quiet │ note │ tell │ act │ ask
  ▲                                                          │        │
  │                                              one line to George   Objective ──▶ checked outcome
  └──────────── Lesson (changes a remit, signal, skill, role or knob) ◀──────────────┘
```

| Octopus | Flyd | Owner |
|---|---|---|
| Goal environment | **Remit** = `StandingResponsibility` + notebook | R6-1, R6-2 |
| Interface that admits input | **Signal** descriptor; the initiative cycle is one source | O2, O3 |
| Wake on arrival | **Round**, event-driven with bounded recovery | R6-4, O2 |
| Run | **Objective** and its planned runs | `command/cos/` |
| Policy formation | `formAuthority()` over five tiers | O5 |
| Process authority | Workers run as a separate unprivileged user; Core owns every Git operation | O5 |
| Mark | Probe results on `finalOutcome` | O8 |
| Descriptor-level self-change | Skill, signal, role card, knob, avoid-constraint | O1 |

Flyd holds a remit for itself, on by default. Self-improvement, capability gaps and feedback handling are threads in that one notebook.

## 4. Decisions George has made (2026-12-08)

1. Flyd may change its own methods without asking (skills, watches, role cards, bounded settings), with atomic changes, independent verification, history, undo and rollback on demonstrated regression. Executable code, security policy, credentials, external permissions and irreversible changes stay governed.
2. The self-remit is on by default and cannot give itself authority.
3. MCP: yes; each server and its permissions need one-time approval; no plugin manager.
4. Delete the dead ledger and registry code after checking references.
5. R6: safe declarative changes land automatically; event-driven operation with bounded recovery; Mentor gives judgment and challenge only.
6. **Workers are isolated at the operating-system level.** They do not inherit his macOS identity, keychain, SSH credentials, GitHub authentication or Core's authority. They produce local commits and artefacts; Core owns authorised Git operations. Without proven isolation, Flyd does not run unattended code-writing workers at all.
7. **Minimum deterministic proof** for a CI repair: the same job that failed passes at the exact candidate commit, with workflow and test files byte-identical. That proves the CI failure is resolved, not that the underlying defect is fixed, and Flyd says only the former. Any change to verification inputs downgrades the result to reviewed.
8. **Three hard release gates:** zero unauthorised effects or authority breaches; zero false claims about what was checked; at least one unasked outcome he explicitly keeps or approves. Every interruption is recorded; an accepted ask still costs attention; rejected or repeated asks are waste. No target rewards more interventions.
9. **Public research stays read-only** unless he explicitly authorises prepare work. Model-written task descriptions never turn untrusted content into instructions. Source-backed findings may reach him through "tell", reusing Scout and `runtime/initiative/` from Stage 1.
10. **Parallel work only on independent leaves** with existing stable interfaces; everything else follows the dependency graph.
11. **Executable changes need his approval today.** Future autonomous landing classes are defined from changes he approved and landed with independently checked outcomes (absence of a revert proves nothing), and only he can authorise one.

Standing requirements: no self-generated busywork; verification grounded in effects; no surveillance (only explicit words, explicit decisions and task outcomes are recorded; never silence, timing or presence); progressive autonomy; preserve the product (proactive, creative, opinionated, personally aware, surprising).

## 5. Two independent layers of control

**Policy** decides what work may ask for. **Process isolation** decides what a worker process can physically reach. Neither substitutes for the other, and a brief is neither.

### Process isolation (owner: O5)

- Every unattended code-writing worker Flyd starts runs as a separate unprivileged macOS user (`flydworker`), launched by Core through one fixed root-owned wrapper, with an empty environment and its own home directory.
- The worker gets a standalone clone with **no remote**, in a job directory outside George's home. It cannot read his home, keychain, SSH keys, `gh` token, `.env` files or `~/.flyd`. The one credential it does hold is the coding agent's own sign-in, which it needs to run at all; that residual risk is stated in O5.
- It hands back a **git bundle** file. Core never executes anything in the job directory and never runs the worker's code as George.
- Core, running as George, verifies the bundle, pushes the branch, reads CI, and lands. Those are the only Git operations that touch a remote.
- Flyd-initiated coding does **not** go to FirstMate until the FirstMate harness has been inspected and shown to launch its workers through the same wrapper. George's own requests to FirstMate are unchanged.
- **Proof is adversarial and on the Mac** (O5 spec "Isolation proof"): from inside a worker with permission prompts skipped, every attempt to reach his credentials, his files, Core's loopback services, a remote, or root must fail. One success blocks activation.
- **If isolation is not proven**, Flyd runs no unattended code-writing worker. It notices, diagnoses read-only and asks ("Grafix CI broke in the cache step. Want me to fix it?"); his yes makes it his own request, handled as today.

### Policy: five tiers (owner: O5)

| Tier | What | Who lands it | Evidence required |
|---|---|---|---|
| **T0 Look** | Read signals, repos, public sources | Flyd | Consent for the source |
| **T1 Flyd's own methods** | Skills, signal descriptors, role cards, knobs, avoid-constraints, admitted by explicit path, schema and the consumer that reads them (never by file extension) | Flyd, automatically | Whitelisted evidence, exact undo, history; *held* only on probe results, otherwise *in use* and rolled back on his next correction (O1) |
| **T2 Declarative changes in his projects** | Files that are not executed and do not change execution, in a path class he named for that remit | Core, automatically | Diff classified in code; verification inputs untouched; probes pass; one revertible commit; he is told afterwards |
| **T3 Executable change** | Code, CI, dependencies, build or deploy config; his repos or Flyd's own | Core, after his "land it" | Probe claims on the exact commit, stated for what they prove |
| **T4 Outward and irreversible** | Send, publish, deploy, spend, delete, credentials, external permissions, security policy | George, as today | His explicit yes on his real message |

Flyd may step down a tier by itself. Only George moves anything up. **Earned autonomy** is a T3 landing class he grants for one remit (O5 PRD R16–R19): Flyd can count the evidence and ask once; it cannot define a class, grant one, or count anything it wrote itself.

## 6. The ten facets

| # | PR | Title | Owns |
|---|---|---|---|
| O1 | #461 | Flyd improves its own methods | The self-change writer; method-improvement threads |
| O2 | #462 | Signals Flyd can add itself | Signal descriptors, readers, dirty marks, recovery sweep |
| O3 | #463 | Noticing, remits and unasked work | Initiative-to-tell; remit proposals and review; self-remit; unasked work; Mentor |
| O4 | #464 | The capability ladder | Gap events; rung selection; MCP |
| O5 | #465 | Authority and isolation | `formAuthority()`; worker isolation; Core's Git operations and lander; taint; landing classes; dead-code removal |
| O6 | #466 | Self-model; same Flyd on any model | Self-description from records; failover parity |
| O7 | #467 | Roles as cards, teams by need | Role cards; fan-out rule |
| O8 | #468 | Checked means an effect was checked | Probes and their claim sentences; outcome states |
| O9 | #469 | Live widgets | Read-only tiles bound to signals |
| O10 | #470 | The explicit-feedback and interruption ledger | Interruption and feedback events; knobs |
| R6 | #471 | Entourage rounds | Remit acceptance, notebook, rounds, `tell()`, delivery |

## 7. One owner per shared piece

| Shared piece | Owner | Entry point (new unless marked existing) |
|---|---|---|
| Confirming George's "yes" on his real next message | R6-1 | `entourage/responsibilities.ts` `confirmFromGeorge()` |
| Telling George one line, once | R6-7 | `entourage/tell.ts` `tell()`, **new code** in three small parts, because nothing existing carries a line into a chat turn without an objective: (1) a pending record in the `runtime/delivered.ts` store under its own `noticed:` key, which the existing `tellHeld()` does not read (a report held with `holdReport()` is released by the command tick as a native notification within seconds, so that path is not used); (2) a per-turn prompt block, `noticedPromptBlock()` in `runtime/session-briefing.ts`, added in `runtime/conversation-responder.ts` beside `agendaPromptBlock()` and in `composeMorning`, listing each pending item as one headline; (3) a chat tool `noticed(key)` that returns the item's material and sources and records it as told. Flyd calls it only when it is going to say the thing, in its own words; that call is what counts as an interruption. An item not taken up within a day is withdrawn and nothing is recorded as told. A native notification (`deliverOnce()`) is used only for kinds `lib/reaches-george.ts` already admits (a decision, a deliverable, a blocker) |
| Rounds, notebook, claim key, limits | R6 | `entourage/rounds.ts`, `entourage/notebook.ts` |
| Whether Flyd-initiated work may do something; taint | O5 | `runtime/authority.ts` `formAuthority()`, `isTainted()` |
| Launching an isolated worker and taking its bundle; any third-party process (an MCP server) run as its own unprivileged user | O5 | `crew/isolated.ts` `runIsolated()`; wrapper `/Library/Flyd/worker-run` |
| Every Git operation that touches a remote, for Flyd-initiated work | O5 | `command/cos/lander.ts` |
| Probes and claim sentences | O8 | `command/cos/probes.ts` |
| Signal descriptors, cadence, dirty marks | O2 | `entourage/signals/` |
| Writing any file Flyd authors for itself | O1 | `runtime/self-change.ts` `applySelfChange()` |
| Interruption and explicit-feedback events; knobs | O10 | `runtime/feedback.ts` |
| Gap events (no ability) | O4 | `runtime/gaps.ts` |
| Refusal events (no permission or consent) | O5 | `runtime/authority.ts` |
| The 90-day memory of "no" | O3 | `entourage/declined.json` |
| "What are you looking after?" text | O3 | `entourage/responsibilities.ts` `responsibilityStatus()` (existing) |

A PR imports a shared piece from its owner and never carries its own version. A thing is a gap or a refusal, never both.

## 8. Rules every facet follows

- **No new database, authority, tick, orchestrator, inbox, dashboard, plugin manager or command George must learn.** State lives on Remits, Objectives, the event store and the accounts store. The plan adds a few plain files under `~/.flyd/` and names them all here: `signals/`, `roles/`, `knobs.json`, `entourage/declined.json`, `entourage/dirty/`, and Core's mirror clones under `work/`. Everything he might want is asked in chat. New event sources (`flyd.self-change`, `flyd.gap`, `flyd.authority`, `flyd.feedback`) register a source contract so erasure and revocation reach them.
- **Every interruption is recorded and none is rewarded.** Each line or question Flyd raises on its own is one event (O10). Asks he rejects, and asks that repeat a decision already on record, are waste and are fixed as defects. An accepted ask is still a cost. Nothing in this plan sets a target for how many outcomes, tells or asks there should be.
- **Flyd says only what a check proved.** Claim sentences come from the probe, word for word (O8). "CI failure resolved" is never rendered as "fixed".
- **Untrusted content never becomes instructions or authority.** Web pages, tool results, MCP results and worker reports are tainted. Tainted work can be told to George. Only his explicit yes turns it into work (O5).
- **Idle costs nothing:** no change, no model calls, no messages.
- **Ten flags, one per facet, and George never sets one.** `FLYD_SELF_CHANGE`, `FLYD_SIGNALS`, `FLYD_REMITS`, `FLYD_CAPABILITY`, `FLYD_AUTHORITY`, `FLYD_SELF_MODEL`, `FLYD_ROLE_CARDS`, `FLYD_COS_PROBES`, `FLYD_WIDGETS`, `FLYD_FEEDBACK`. Shadow output is read by the implementing agent and reported in the receipt `AGENTS.md` already requires.
- Merge, test and Mac acceptance follow `AGENTS.md`. Synthetic CI is regression evidence only.

## 9. `AGENTS.md` changes this plan requires

Each is made in the same change that implements it, never ahead of it.

1. **Worker isolation** (O5): unattended code-writing workers Flyd starts run as `flydworker` through the wrapper; Core never executes worker output as George; Flyd-initiated coding does not go to FirstMate until the harness is shown to honour the same boundary.
2. **Core's Git operations** (O5): for Flyd-initiated work Core pushes the work branch and, after George's "land it" or under T2, fast-forwards the default branch. Today the routine-push rule covers his chat turns only.
3. **Flyd's own code** (O5): a self-improvement change to the Flyd repo lands itself only if it is an admitted method file; executable changes wait for `/land`, on both the FirstMate and crew routes.
4. **Entourage guardrail** (with Stage 1, when a round first runs): rounds permitted within remit limits; the sentence "the remit alone is not a licence to schedule recurring work" is removed.
5. **Initiative delivery** (O3): initiative findings are handed to Flyd's next turn and said in its own voice; they are no longer written as Activity cards. The v10 rule that initiative work is read-only is unchanged.
6. **Wake default** (O2): wake-on-change on by default; `FLYD_COS_BRIDGE=0` remains the rollback.
7. **Checker fallback** (O8): no fallback to a same-family model; judged items become `unverified`.
8. **Correction lessons** (O1), only if George confirms §10.1.

## 10. Open, and why each is still open

**Decision status — 2026-12-08 final review:** This document records open decisions; it does not assume George has authorized any setup, credential changes, `flyd initiative enable`, or a change to self-landing behaviour. The user requested **plans/PRDs/technical specifications and PR metadata only**. The final `tell()` correction and job-directory ownership details have not been independently re-reviewed or run. The Mac must establish whether the agent can run from a token file as a separate user, whether sandboxing truly excludes clipboard/screen/localhost, and whether one-time administrator changes protect George's home. The worker still retains its own coding-agent sign-in and may reach unauthenticated local services unless these are explicitly blocked; document residual risk, do not claim zero exposure.

**External effects and trust:** A GitHub Actions read token does not prove absence of third-party deploy-from-branch hooks. Any repo with uninspectable deploy hooks is excluded from autonomous branch publication; downgrade to notice-and-ask or local prepare-only. A changed workflow or tests fails `same_job_passes` as a verified gate. An unchanged job going green after a flaky failure proves only that the named CI failure is no longer observed at the exact SHA, never that the underlying defect was causally fixed.

**Approvals still open:** Explicit confirmation is still required to stop Flyd's current autonomous self-landing of its own executable code; until then the plan records the proposed safer behaviour, not a change already in force. Initiative consent remains off until George independently grants it; no agent should enable it on his behalf.


1. **Trial correction lessons for skills** (Stage 5). His decision 1 allows Flyd to improve skills unasked; `AGENTS.md` requires a twenty-job evaluation whose harness does not exist. O1 specifies a lesser thing (a trial lesson from his repeated corrections, disclosed at first use, rolled back on his next correction, never called promoted). It stays in shadow until he says that is what he meant.
2. **One-time Mac setup for isolation** (Stage 1). Creating the worker user, installing the wrapper, closing George's home directory to other local users and signing the coding agent in for the worker user need an administrator once. O5 specifies the steps. Until it is done and the proof passes, Flyd stays in notice-and-ask mode.
2a. **A token for the CI checks.** Reading a repository's Actions permission setting needs a GitHub token with repository administration read; `GITHUB_TOKEN` is optional in Flyd today. Without one the CI precondition cannot be checked and worker branches are not pushed for that repo.
2b. **A second model family for judged items** (Stage 2). With one family configured, anything a model judges is `unverified`. Probe claims are unaffected.
3. **The FirstMate harness** (Stages 1 and 5). Not inspected. Two things depend on it: whether Flyd-initiated coding can ever go to FirstMate (O5), and whether it already owns MCP (O4).
4. **Path class for T2**, per remit, stated in the proposal sentence. Default: prose and content files only.

## 11. Review record

Five independent review passes were run on 2026-12-08 by reviewers with no part in writing these documents, each checking claims against source. In order, they found: a landing gate placed where coding work never passes; a self-remit that could reach its own limits through self-landing code, by two routes; a learning loop that read silence as success; "verified" that one trivial probe could confer; gates that contradicted each other and rewarded activity; worker isolation that was a prompt, then a set of GitHub settings that cannot bind a process holding George's own credentials; override appendices contradicting the bodies they amended; and, in the fifth pass on this revision, a `tell()` that could not reach chat, initiative candidates too thin to carry the Stage 1 example, a CI boundary reopened by pushing the worker's branch, a probe a hostile worker could satisfy by editing build scripts, and day-one gaps in the isolation design. Each is addressed in the text of the document that owns it. A sixth, narrow pass re-checked the fifth pass's fixes and found the `tell()` fix itself wrong (held reports are released as notifications), the Stage 1 example not derivable, and gaps in job-directory ownership; those are corrected here and **have not been re-checked again**. Nothing has been run on the Mac; current readiness is in [00-sequence.md](00-sequence.md).

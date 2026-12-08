# PRD O5 — Authority and isolation

**Status:** Planning only; not implemented, merged, tested on Mac, or authorized to start. **Readiness:** Real OS-level worker isolation is unproven; Mac credentials, GUI/pasteboard, local HTTP services and job directory ownership are outstanding. No unattended code-writing activation. See the live readiness table in [00-sequence.md](00-sequence.md).
**Code references read at:** `main` at `6dd14e0`. **System map:** [00-system.md](00-system.md). **Sequence:** [00-sequence.md](00-sequence.md).
**Authority:** `AGENTS.md`, `docs/product/flyd-personal-intelligence-prd.md`.

## The problem

Two separate things are missing, and earlier drafts of this plan kept confusing them.

**Policy.** Flyd decides "may I?" in four unrelated places (`runtime/tool-policy.ts`, `runtime/initiative/mandate.ts`, `entourage/responsibilities.ts` `standingAcceptanceCurrent`, WhatsApp reviewed drafts), and none answers "this worker, on this objective, under this remit, with this consent, right now". (`intelligence/capabilities/authority-ledger.ts`, which the first draft built on, is an in-memory map nothing calls.)

**Enforcement.** Every worker Flyd can start today runs as George's macOS user with his environment: FirstMate through `fm-inbox.sh`, crew through `claude -p --dangerously-skip-permissions` or `cursor-agent --force` (`command/firstmate.ts`, `crew/crew.ts`). Crew's only limit is a list of forbidden command prefixes, which a one-line shell script walks around. Any of them can read his SSH keys, ask his keychain for his GitHub password, call `gh`, and push to any branch of any repo he can. A brief saying "do not merge" is not a boundary. A GitHub ruleset is not one either: any rule that still lets George push to `main` lets through a process holding George's credential. Crew also runs the worker's code as George when it runs checks, and lands by merging inside his own checkout.

## What George gets

He sets limits once, in the sentence where he accepts a remit. Work inside those limits happens without a question. Code arrives prepared and checked and waits for one "land it". Outward and irreversible actions are always his. His own chat turns and his own requests behave exactly as today.

And the limits are real: a worker Flyd started cannot reach his credentials or his files however it is prompted, because the operating system will not let it.

## Requirements

**Isolation**

- **R1 A separate unprivileged user.** Every unattended code-writing worker that Flyd starts on its own runs as macOS user `flydworker`, launched through one fixed root-owned wrapper with an empty environment. It is never given George's environment, home, keychain, SSH agent, `gh` configuration or any Git or service credential. The one credential it holds is the coding agent's own sign-in, kept in the worker's home, because the agent cannot run without it; a hostile worker could use or copy that sign-in, and that residual risk is accepted and stated.
- **R2 Local commits only.** The worker clones from a bundle Core gives it, into a job directory it owns outside George's home, with no remote. It hands back a git bundle. It never pushes, and has nothing to push with.
- **R2a George's home is closed to other local users** (mode 700) as part of setup; macOS leaves home directories traversable by default.
- **R3 Core never trusts or executes worker output.** Core does not run git, tests, hooks or any command inside the job directory, and does not run the worker's code as George anywhere. It reads the bundle as data.
- **R4 Core owns every Git operation that touches a remote** for Flyd-initiated work: pushing the work branch so CI can run, and landing.
- **R5 Local services are closed to other local users.** No Core loopback endpoint that acts, or that reveals a token, may answer a process that does not already hold a secret stored where only George can read it. (Today the conversation view's `/work` page hands its send token to any local GET.)
- **R6 FirstMate is not used for Flyd-initiated coding** until its harness has been inspected and its workers are shown to run through the same wrapper. George's own requests to FirstMate are unchanged.
- **R7 Proven, not asserted.** Activation requires the adversarial proof in the spec to pass on the installed Mac, with permission prompts skipped and through subprocesses. One successful bypass blocks activation.
- **R8 Fallback: notice and ask.** Until R7 passes, Flyd starts no unattended code-writing worker. A round that finds a break diagnoses it read-only and asks ("Grafix CI broke in the cache step on this morning's commit. Want me to fix it?"). His yes makes it his request, handled as his requests are today.

**Policy**

- **R9 One function** decides for all work Flyd starts on its own: `formAuthority(context)`. For chat turns it returns the existing `decideToolCall` answer unchanged. Objectives George originated need no remit and take today's path.
- **R10 Pure intersection, recomputed** at dispatch, after any wait, and at the effect. The result is the most restrictive of worker ceiling, remit limits, origin, live consent, taint and surface. Who started the work is not an input.
- **R11 Five tiers** (system map §5). T2 is decided in code from what the diff touches. T3 always asks. Background work can never perform T4.
- **R12 Taint.** Readings, threads, objectives, tool results, MCP results and worker reports that carry outside content are tainted. Tainted work can be told to George. It cannot act, change a method, or become unasked work until his explicit yes.
- **R13 Flyd's own code.** A self-improvement change to the Flyd repo lands itself only if every file is an admitted method file (explicit path, schema and consumer; never by extension). Executable changes go through the same isolated worker and wait for `/land`. This closes both routes by which Flyd's code lands unreviewed today.
- **R14 The CI a work branch runs in is part of the boundary.** Pushing a worker's branch runs the worker's code in the repository's CI. So: a change that touches `.github/` is never pushed (a workflow can grant itself permissions). Before Core pushes anything for a repo it checks that the workflows which would run request no write or identity-token permissions, use no secrets and no self-hosted runner, and that the repository's default token is read-only. If any check fails or cannot be read, Core does not push; the work is offered as reviewed, with the reason. Integrations outside GitHub Actions that deploy from branches cannot be seen through the API; the remit sentence asks George about them.
- **R15 Refusals are records** with a plain reason (`no_permission | no_consent | paused | tier | tainted | not_isolated`).

**Earned autonomy (specified; not enabled)**

- **R16 Evidence is only what George landed.** For each T3 change he approved and Core landed, Core records the probe result on the integrated commit afterwards. That record is the only evidence that counts. A change he did not land, anything Flyd wrote about itself, a repair of a break that a Flyd landing caused, and the mere absence of a revert count for nothing.
- **R17 A class is defined in code, from his history.** A candidate landing class is a fixed shape (one remit, a set of paths, a size cap, the probe that must pass) derived deterministically from changes he has landed. Flyd cannot author or edit a class.
- **R18 Only George grants one.** When a candidate has enough evidence, Flyd may ask once. His explicit yes on his real message is the only way a class is granted. It is stored on that remit with a reference to that turn, which is checked against the conversation record every time the class is used (a hand-edited file grants nothing). It expires, and is suspended automatically the first time a post-landing probe fails or he corrects such a change. No self-remit thread, role card, knob, skill or signal can grant, widen or renew one.
- **R19 Never eligible:** changes to verification inputs, Flyd's own executable code, anything T4.

**Housekeeping**

- **R20 Remove the dead ledger and registry** (leaf L1 in the sequence).

## Not doing

No grant records, lineage or nonces. No broker service, no forks, no second GitHub identity: isolation is done on the Mac, where the credentials are. No new permission UI. No new approval gate on George's own turns.

## Evidence of success (on the Mac)

- Every attempt in the isolation proof fails. Any success blocks activation.
- A run's commits never reach a default branch except through Core's landing (probe on every run).
- George's own chat turns in shadow: zero differences from today.
- Flyd never asks about something already inside an accepted remit's limits.
- Executable changes to Flyd's own repo that landed without him: 0.

## Depends on

R6-1, R6-2; O8 for probes. **This is how R6-6 gets built.** The isolation proof is a Stage 1 prerequisite for the worker path; twelve of its fourteen items need only the setup and wrapper, and two need the `/work` fix and bundle intake.

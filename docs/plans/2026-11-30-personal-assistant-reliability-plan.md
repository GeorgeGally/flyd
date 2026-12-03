---
title: Make Flyd's personal assistant reliable across surfaces
date: 2026-11-30
type: implementation-plan
status: planned
---

## Goal Capsule

Make everyday assistant requests work consistently across Flyd's conversation, mobile, overlay and LIVE surfaces, while bringing background personal-data access under the existing consent and egress rules. Replace fragile Calendar and Reminders access only after proving the native bridge preserves permissions, execution safety and installed-app behavior. This plan is based on repository commit `667c89e4`; recheck the working tree and current implementation before starting.

## Product Contract

- R1. Background collection, model egress and memory writes each require appropriate, current authority; OS permission is not LEARN consent. Revocation and unavailable consent fail closed before source reads or egress.
- R2. A person can review and approve or decline a concrete action from a normal desktop conversation or mobile session when the existing policy requires confirmation. No response, disconnect, expiry, cancellation or restart must authorize an effect.
- R3. A request combining account evidence with a personal action can be completed in one conversation while retaining untrusted-content taint, explicit action authority, surface ceilings and the WhatsApp reviewed-draft/send rules.
- R4. Overlay and LIVE can use the supported personal capabilities, subject to the same Core authority and appropriate confirmation; model-authored LIVE calls do not become direct user approval.
- R5. Calendar results represent events overlapping a requested interval, including recurring instances and multi-day events, with correct local time and all-day semantics. Reminders support bounded reads and unambiguous changes.
- R6. Mobile can use explicitly authorized host-local to-dos and scheduling without granting desktop automation, a scheduler the mobile host does not run, or authority to send messages.
- R7. The user is told accurately when a permission, feature, host service or effect is unavailable or its outcome is uncertain. Background behavior stays quiet and does not initiate an OS permission prompt.
- R8. Prove the integrated source tree and separately verify the installed Mac experience; do not equate repository tests or a Git update with deployment.

### Scope and source findings

The pasted review is a starting hypothesis, not a verified incident report. Current source confirms that `cli/src/runtime/agenda-tick.ts` connects the investigator to Calendar, Reminders, recall and four other-assistant files; `cli/src/council/investigator.ts` sends bounded source lines and existing profile/memory to its configured completion and writes derived memory. Its Calendar and other-assistant access has no visible source-contract check at that call site. `composeMorning` independently reads Calendar and Reminders, including background callers. Whether a particular real invocation sent private data to a remote provider, or what grants a particular installation has, has not been established. `calendar.metadata` is time-only, while `calendar.meeting-prep` covers title and time for a narrower local purpose; neither grants investigator model egress. Redaction alone does not establish authority.

Normal `FlydDesk` turns currently receive `askUser` only for article sessions, and mobile entry does not pass one; `conversation-responder.ts` declines when it cannot ask. The special account route intercepts desktop WhatsApp requests and mobile account requests, so an email-to-schedule example on mobile may be intercepted before reaching the normal taint-confirmation path. Overlay's account path goes through `resolve.ts`; LIVE calls it with model-authored intent. Establish the full current route and regression baseline per surface before changing it.

The Calendar AppleScript filters on start time, excluding events that started before the interval. The assertion that all recurring series are omitted depends on Calendar's actual AppleScript behavior and remains unverified. The Reminders query scans all incomplete entries and uses substring matching with an ambiguity guard; a 20-second timeout does not by itself prove every large database fails or that every timeout is a permission failure. Verify with controlled fixtures. Existing Calendar output already attempts to include location, so a replacement must account for that rather than assuming location is absent everywhere.

Explicitly defer new Google Calendar scopes/writes, Contacts, attachment extraction, DreamHost threading and Keychain migration to separate product decisions. Do not add calendar mutation or broad new consent merely to close the listed reliability gaps. Investigate the unverified notification-classification finding independently; fix it only if its actual call chain demonstrates a user-visible failure within this work.

## Planning Contract

**Architecture.** TypeScript Core owns routing, source authorization, action policy, confirmation, receipts and outcome handling. Swift remains a thin OS capability driver. Prefer one bounded EventKit interface behind authenticated local transport, using existing Core/adapter authentication and lifecycle conventions; first prove which process owns the listener and TCC attribution. Do not expose it through mobile or the network. Mobile remains a separately hosted adapter without an assumed Mac bridge.

**Consent and egress.** Map every investigator input, briefing path, existing memory write and provider destination to actual contracts. For sources or uses with no appropriate grant, omit the source or keep that operation local until an explicit, purpose-specific contract and user-facing control exist. Never widen the existing local-only Calendar contracts or interpret a redactor as consent. Preserve a useful briefing from authorized sources when another is unavailable. Explicit user-initiated reads and ambient LEARN collection have different authority; map both to the product PRD before choosing gates.

**Approval model.** Bind each pending approval to an authenticated session, turn, exact action, target and immutable arguments. Show enough detail to make an informed decision. Make the resolution one-use, expire it, handle double replies and cancellation, and disallow replay across sessions. Default to a single action approval; retain any existing session-wide approval only where the established policy supports it and its scope is clear. Render external text safely. Preserve model-initiated WhatsApp send denial and the independently reviewed immutable draft flow.

**Execution order.** U1 and U2 establish source authority and safe interactive decisions before broader routing. U3 must prove platform feasibility before removing AppleScript. U4 builds on U2 and the resulting capability interfaces. Each unit is independently reviewable, tested and integrated; no production rollout is implied by source completion.

## Implementation Units

### U1. Govern background sources, egress and derived memory

**Files:** `cli/src/council/investigator.ts`, `cli/src/runtime/agenda-tick.ts`, `cli/src/runtime/session-briefing.ts`, `cli/src/runtime/agenda-runner.ts`, `cli/src/intelligence/sensors/source-contracts.ts`, consent UI/registry callers and `docs/product/flyd-personal-intelligence-prd.md` as needed.

Inventory all invocations, including `flyd council investigate`, `backfillArchive`, `daily-brief.ts`, foreground and background `composeMorning`, and other-assistant file inputs. For every source, decide collection scope, source identity, local retention, model egress, consent and erasure/provenance. Add narrowly scoped contracts and explicit controls only when needed; until an authorized path exists, skip the source. Check authorization immediately before read, before egress and before accepting derived writes, including revocation during an asynchronous operation. Preserve source identity through memory operations so revocation and erasure can be enforced; do not persist raw external evidence. Scrub secrets and treat imported text as untrusted even when authorized. Validate the actual configured provider, since a job name is not proof that processing stays local.

**Tests:** extend `cli/src/council/__tests__/investigator.test.ts`, `cli/src/runtime/__tests__/agenda-tick.test.ts`, `cli/src/runtime/__tests__/session-briefing.test.ts`, and source-contract tests. Check disabled, missing, paused, revoked and corrupt grants; no read/no egress/no memory write, mid-flight revoke, mixed allowed and disallowed inputs, no accidental widening of title/location access, redaction of representative secrets, and unaffected explicitly invoked behavior. Avoid touching real personal stores or real providers.

### U2. Make action confirmation available in conversation and mobile

**Files:** `cli/src/conversation-view/flyd-desk.ts`, article confirmation routes and client markup, `cli/src/runtime/conversation-responder.ts`, `cli/src/mobile/entry.ts`, `cli/src/mobile/server.ts`, `cli/src/mobile/requests.ts` and mobile client.

Trace and reuse the existing article confirmation lifecycle where possible; generalize the transport without broadening the action policy. Add an authenticated mobile request/decision protocol that survives page refresh through existing request receipts without replaying side effects. A restart or unknown outcome remains unknown, not a retry. Carry cancellation and timeout through the pending promise, clean up on session termination, and ensure mobile origin/CSRF/session enforcement covers decision endpoints. Verify that approval is checked at the actual effect boundary, after any arguments or target are finalized. Do not expose the raw tool loop or general desktop capabilities to mobile.

**Tests:** `cli/src/conversation-view/__tests__/article-chat.test.ts`, `flyd-desk.test.ts`, `cli/src/runtime/__tests__/conversation-responder.test.ts`, and relevant `cli/src/mobile/__tests__/` suites. Exercise approve, decline, timeout, duplicate and cross-session response, stale action, cancellation/restart and user-visible result. Include untrusted email followed by a scheduled action, but separately cover the current account interception route. Confirm WhatsApp sends cannot be authorized by model-originated text or by an unrelated prompt.

### U3. Prove and introduce a native Calendar/Reminders capability

**Files:** `mac-adapter/Sources/Bridge/`, app lifecycle, `mac-adapter/Makefile`, application plist/entitlements, `cli/src/runtime/personal-tools.ts`, `cli/src/runtime/proactive-calendar.ts`, `cli/src/runtime/session-briefing.ts`, `cli/src/runtime/proactive-care.ts` and relevant tests.

First build a narrow feasibility spike using an isolated test calendar and reminder list. Compare AppleScript and EventKit output for recurring series, exceptions, multi-day and all-day events, DST and interval boundaries; document observed behavior. Apple documents range predicates and separate EventKit permissions, but does not establish the pasted AppleScript claim: https://developer.apple.com/documentation/eventkit/ekeventstore . Verify the supported macOS minimum, authorization states, usage descriptions, signing/entitlements and TCC attribution for the installed app. A helper with the wrong identity is not an acceptable substitute.

Define typed bounded operations: query overlapping calendar occurrences; query incomplete/due reminders with limits and explicit truncation; create, update, complete and delete reminders using stable identifiers after target resolution. Preserve ambiguity handling, calendar/source identity and current output fields; do not silently drop dates, notes, location or lists that existing calls rely on. Distinguish no results, denied access, bridge unavailable, timeout and unknown mutation outcome. Never retry uncertain writes. Background queries must not prompt or start an app; consent gates in U1 remain authoritative independently of TCC. Revalidate authorization immediately before use. Add an authenticated, loopback-only, least-authority bridge with message size, time and concurrency bounds; test startup, adapter absence, restart, cancellation and bad credentials. No generic AppleScript endpoint. Keep the existing path until parity is proven; remove it only when all active callers and non-Mac behavior have an intentional replacement.

**Tests:** focused `personal-tools.test.ts`, `proactive-care.test.ts`, briefing tests, new bridge contract tests with fake stores, and applicable Swift tests. Add deterministic recurrence/exception, overlapping, all-day/timezone, limit/truncation, duplicate names/IDs, denied permission and unknown-write cases. Finally verify installed Flyd with a disposable calendar/reminder list and real TCC permission states, without modifying the user's real items.

### U4. Unify personal assistant routing without widening authority

**Files:** `cli/src/resolve.ts`, `cli/src/realtime-session.ts`, `cli/src/connectors/invocation.ts`, `cli/src/runtime/conversation-responder.ts`, `cli/src/runtime/turn-plan.ts`, `cli/src/runtime/mobile-capabilities.ts`, `cli/src/runtime/tool-policy.ts`, `cli/src/runtime/personal-tools.ts` and `cli/src/runtime/assistant-tools.ts`.

Trace each route from user utterance through tool selection, taint, policy, confirmation, execution and result. Enable a shared bounded personal-capability path instead of adding a second independent policy. Ensure tool exposure *and* route selection/handlers agree: adding names to `MOBILE_TOOLS` alone is insufficient. Resolve WhatsApp/account interception so mixed requests can use permitted tools while retaining explicit connector intent, account configuration checks, review/send restrictions and no escalation from retrieved text. Add `todos` and `schedule` to mobile only after proving the relevant host-local backing stores and scheduler execution/lifecycle; where scheduling cannot actually run, report that truthfully. Restrict mutation operations individually, including `todos replace` and agenda cancellation.

For overlay and LIVE, use the existing Core resolution/adapter contracts to support allowed actions and a deliberate confirmation path; do not assume voice transcript or an LLM tool call is independent approval. If no safe interactive confirmation is available on a surface, hold the effect and tell George how to approve it in an available surface. Do not route through a generic Mac or shell tool. Preserve LIVE's model-author and send-isolation rules.

**Tests:** `cli/src/__tests__/resolve.test.ts`, realtime tests, `conversation-responder.test.ts`, `tool-policy`/`turn-plan` tests and mobile entry/server tests. Cover calendar questions, reminder creation, todo list/completion, scheduled follow-up, WhatsApp-read-to-reminder, mixed account intent and unavailable bridge. Include injected instructions, taint after external reads, user decline, mobile ceiling, model-authored LIVE attempts and all previous send/draft protections. Test the route through the real surface entry point, not only direct tool calls.

## Verification Contract

- Start from a clean understanding of local changes and preserve unrelated work. Verify each unit with its focused tests and relevant Swift tests. Use fixtures/fakes so tests do not access personal data, spawn real agents, send messages or alter the real calendar.
- After integration onto `main`, from `cli/` run `npm run lint`, all affected focused Vitest suites, `npm run build`, and, for substantial cross-cutting work, `npm test`. If CoS, steering, reporting or domain delegation changes, also run the four CoS suites required by `AGENTS.md`. Run applicable `mac-adapter` tests via supported project commands. Investigate failures, demonstrate any pre-existing baseline and report exact blockers.
- On an installed Mac, separately test real permission grant/deny/revoke, no background prompt, recurring and overlapping test events, reminder changes to disposable fixtures, desktop and LIVE confirmation, and mobile session/approval behavior. Verify actual Core process/build and app identity. Do not mark deployed or installed-ready from a merge/build alone.
- Confirm sources cannot be read, sent to a model or written to derived memory without the relevant authority; test race/revocation, secret handling, egress, retention and erasure using isolated state.
- Provide integrated commit SHA, commands and outcomes, unresolved failures, and whether the installed Core was rebuilt, restarted and checked. Roll back each gated feature independently if acceptance fails.

## Definition of Done

All four units are integrated and verified against the final `main` tree, no unauthorized collection or effect is observed in tests, and the real Mac/mobile acceptance above passes or its precise blocker is reported. A separate release decision covers expanded productivity integrations and any new egress consent. The current investigation and this plan alone do not change runtime behavior or establish a live vulnerability occurred.

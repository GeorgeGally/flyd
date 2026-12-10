# Living Memory R0 — repository investigation and local audit handoff (2026-12-09)

**State:** source inspection completed; **real personal-data coverage is not yet measured**. The standalone, read-only inventory is committed on this branch; its automated tests have been authored but are not asserted run. Run against the actual installed Mac before publishing any findings about George's personal corpus.

## Verified code-level findings

1. **Calendar does not populate People.** `cli/src/people/people.ts` derives people from `MEMORY.md` People, `USER.md`, `projects.json`, and local identity corrections. It does not use Google Calendar events.
2. `cli/src/connectors/google-calendar.ts` only parses title, starts/ends, occurrence and revision. It neither requests attendee identity in its typed output nor adds calendar candidates to People. It fetches an upcoming window capped at **168 hours** (default 48 hours) and results capped at 100; this is not a historical or complete weekly-relationship index.
3. `cli/src/runtime/meeting-prep.ts` recognizes a person **only if already present in People** and the event title is an acceptable name match. `knownPersonPrep` also requires relevant notes/open loops; no memory means no known-person prep. This is why an event may be repeatedly visible and still teach Flyd nothing about the person.
4. **Document retention != searchability.** `cli/src/conversation-view/flyd-desk.ts` keeps chat-file originals in `~/.flyd/view/asks/files/<ask-id>/`; `cli/src/conversation-view/firstmate-inbox.ts` saves a second route under `$FM_HOME/data/inbox-files/`. `cli/src/conversation-view/document-text.ts` extracts some types for individual chat turns, not a guaranteed durable Library index.
5. **Archives are split.** `~/.flyd/raw` has captures; `~/.flyd/wiki` has wiki pages; `~/.flyd/cache/qmd/index.sqlite` may hold search indexes. `profile-bootstrap.ts` takes a capped sample of captures/conversations and distills a small USER profile; it is not an inventory of earlier uploads.
6. `cli/src/cognition/chatgpt-export.ts` and `cli/src/commands/import.ts` explicitly **do not import image/file/audio attachment bytes** from ChatGPT exports. Imported conversation turns cannot prove that the attachments came with them.
7. Configured Gmail/DreamHost account metadata may exist under `~/.flyd/connectors/accounts.json`. This does not prove live authorization, the coverage of the mailbox search or historical ingestion. No emails or calendar data were accessed in this investigation.

## Local inventory added

Run from the repository's `cli` directory on the same machine and user account that runs Flyd:

```sh
node scripts/living-memory-audit.mjs --person Manolis --json
node --test scripts/living-memory-audit.test.mjs
```

Or without `--json` for an abbreviated output. No external packages or API keys required. The script:
- Enumerates raw, wiki, chat-attachment and (if `FM_HOME` is configured) FirstMate inbox-file directories.
- Counts files, bytes, formats, memory People/Commitments bullets, and configured mailbox *counts* only.
- Checks whether the string `Manolis` is present in memory/profile without printing any private note. This is a *name mention*, not identity confirmation.
- Reports explicit `unknown` for index counts, live Google Calendar, mail coverage and actual knowledge retrieval. Does **not** crawl non-Flyd folders or follow symlinks.
- Never sends content to a remote model, Gmail, Google Calendar or the network. The CLI output avoids filenames, email addresses, message text and secrets.

**FirstMate attachment caveat:** if `FM_HOME` is not set, the script states the path is unknown rather than assuming FirstMate never received files. Do not interpret this as missing data.

## Next local-only diagnostic after inventory

For **Manolis**, use the existing authenticated Google Calendar tooling / `flyd care` connection status and inspect a date range including a known weekly meeting **with George's explicit source grant**. Distinguish:
1. Calendar not connected / permission not enabled.
2. Meeting outside the current 48-hour fetch window / wrong account or calendar.
3. Event title lacks recognizable name; attendee fields are not available in current connector.
4. Manolis not already in People, so no `knownPersonPrep` match.
5. Known Manolis but no recent notes/open loops, so no prep.

Only then implement the **minimal scoped discovery seam**: a separately consented attendee/candidate view (where needed), a user-verifiable identity link, and a new person discovery record that does not imply attendance. Do not issue bulk email/Calendar reads or auto-merge identities as a diagnostic step.

## Acceptance boundary

This PR delivers a **safe local diagnostic and code-level root-cause investigation**, **not** a live audit of George's Mac, a restored original-document corpus, an actual Manolis Calendar result, or a calendar-to-People behavior change. Those require installed runtime/source authorization and are the next work package. Tests were added but not executed through a local runner in this connector-only session.

**Do not merge based on this note as proof of real data coverage.** The original failure report and the private-file counts must be captured on the installed Mac without copying raw personal content into the PR.

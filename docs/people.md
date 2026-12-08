# People: how it works (slice 1)

Plan: `docs/plans/2026-12-08-flyd-people-living-relationship-intelligence.md` (R3).
This note records the storage seam that was chosen, one real data flow, and what is still unknown.

## The seam

People is a read over stores that already exist. It keeps no facts.

| What | Where it lives | Who may change it |
|---|---|---|
| Notes about a person | `MEMORY.md` People section, `USER.md` People section | The Librarian's gated writes, or George editing the file |
| What he owes them | `MEMORY.md` Commitments section | Same |
| Work under way | CoS Objectives (read only, user-worded ones) | CoS |
| Projects together | `projects.json` `people` | Librarian project ops |
| Identity he corrected | `~/.flyd/people.json` | Only George, from the People tab |

`people.json` holds three things per person and nothing else: a display name, other names for them, and a hidden flag. It is not written until he corrects something. Until then a person's id is a hash of their name. A rename keeps the id and keeps the old name as an alias.

Code: `cli/src/people/people.ts`. Everything goes through `derivePeople()`.

## One data flow

George says "Tomas Vale is the studio's fabrication partner" in chat.

1. The Librarian proposes a People entry. The existing write gate holds it for his approval. Nothing in People changes this.
2. Once in `MEMORY.md`, `derivePeople()` reads it through `readMemoryEntries()`, the same effective reader chat uses. The line starts with a name, so there is now a person "Tomas Vale".
3. A Commitments line that names him is attached as an open loop. A later line that only says "Tomas" attaches too, marked "matched on first name", because only one known person has that first name.
4. If a second Tomas appears, the bare "Tomas" lines attach to neither. The tab shows the name as unresolved with one button per candidate.
5. If the entry is corrected, retired, or its original is erased, step 2 stops returning it. The tab, the chat block and the meeting note all read at the moment they are shown, so there is no copy to clean up.

## Where it shows up

- **People tab** beside the chat on the main screen, opened from the dock or `/?open=people`. `GET/POST /api/people`, window token required.
- **Chat**: `peoplePromptBlock()` adds a `<people>` block to a turn only when the message names someone known. A shared first name produces an instruction to ask which, and no notes.
- **Before a meeting**:
  - Apple Calendar (`proactive-care.ts`): the same card as before, matched through the shared resolver.
  - Google Calendar (`meeting-prep.ts`): a meeting whose title names one known person gets status `known`. No Objective, no research, no outside request. The record keeps title, time and revision only; the note text is read from memory when the chat line is drawn.
- **CLI**: `flyd people` counts what is on record; `flyd people <name>` shows one person.

## Rules that are deliberate

- A line makes a person only when it starts with their name, or with a role and their name ("Partner: Maya"). A line that merely mentions someone does not.
- Unasked, before a meeting, only notes from the last 30 days and commitments still in their window are offered. This is the existing `freshForProactiveMention` rule. Asked directly, everything on record is shown, with stale commitments marked.
- The tab corrects identity only. A wrong fact is corrected in chat, through memory's own gate.
- `FLYD_PEOPLE=0` turns off the chat block and the Google known-person note.

## Not verified, not built

- Not run on George's Mac, in WKWebView, or against his real memory. `flyd people` on the Mac is the first check.
- No model was called. The chat block is tested as prompt text; the answers a model gives from it are not.
- In chat, a shared first name is handled by instruction. `MEMORY.md` is still in the prompt in full, so both people's notes are visible to the model elsewhere in it.
- Google Calendar was not connected. Events were injected into the real `runGoogleMeetingPrep`.
- The phone remote surface (`cli/src/mobile/`) still links People to the WhatsApp page. Known-person meeting notes do reach its chat.
- Care (slice 2), attendee lists, Gmail and WhatsApp as sources: not started.

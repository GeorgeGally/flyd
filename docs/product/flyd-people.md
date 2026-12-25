# People: how it works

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
| Who signed a letter about him | `~/Documents`, indexed by path and signer name in `~/.flyd/people-documents.json` | George, by editing or deleting the letter |
| Who he has emailed | The mail import's notes in `~/.flyd/raw/` (`source: mail-import`, one `Person: Name <address>` line each) | Nobody: the raw archive is not rewritten |
| Identity he corrected | `~/.flyd/people.json` | Only George, from the People tab |

`people.json` holds, per person: their name, other names George has confirmed for them, who else answered to a one-word name when he gave it, a hidden flag, and for someone found in his email whether he kept them. It is not written until he corrects something. Until then a person's id is a hash of their name. A file that cannot be parsed is never read as empty or written over: People says so, and no meeting name is sent out for research.

Code: `cli/src/people/people.ts`. Everything goes through `derivePeople()`.

## One data flow

George says "Tomas Vale is the studio's fabrication partner" in chat.

1. The Librarian proposes a People entry. The existing write gate holds it for his approval. Nothing in People changes this.
2. Once in `MEMORY.md`, `derivePeople()` reads it through `readMemoryEntries()`, the same effective reader chat uses. The line starts with a name, so there is now a person "Tomas Vale".
3. A Commitments line that names him in full ("Send Tomas Vale the drawings") is attached as an open loop.
4. A line that says only "Tomas" attaches to nobody, even though one person has that first name. The tab lists it with a button, "It means Tomas Vale". One click makes "Tomas" a confirmed name for him and the line attaches. With two people called Tomas there is a button for each.
5. If the entry is corrected, retired, or its original is erased, step 2 stops returning it. The tab, the chat block and the meeting note all read at the moment they are shown, so there is no copy to clean up.

## Where it shows up

- **People tab** beside the chat on the main screen, opened from the dock or `/?open=people`. `GET/POST /api/people`, window token required.
- **Chat**: `peoplePromptBlock()` adds a `<people>` block to a turn only when the message names someone known. A shared first name produces an instruction to ask which, and no notes.
- **Before a meeting**:
  - Apple Calendar (`proactive-care.ts`): the same card as before, matched through the shared resolver.
  - Google Calendar (`meeting-prep.ts`): a meeting whose title names one known person, with something recent to show, gets status `known`. It is never sent for outside research, whatever the title looks like: no Objective, no outside request. The record keeps title, time and revision only; the note text is read from memory when the chat line is drawn. With nothing recent to show, the meeting is handled exactly as before this change, including public research when the title has a full name and research is permitted.
- **His documents** (`cli/src/people/documents.ts`): the person page, and a chat turn George types that asks about them (never an agenda or job turn), read `~/Documents` live for their full name or a full-name alias, never a first name. A letter they signed comes first, then files named for them, then lines that name them, each quoted verbatim with its path. Skipped: hidden files and folders, dependency and build folders, `Library`, `firstmate`, and files over 3 MB. At most four excerpts per person. A chat turn that carries file text is treated as having read outside content, like mail or the web. Types: md, txt, html, rtf, docx, pdf (PDF needs `pdftotext`). Extracted text stays in process memory only; nothing is written to memory. A revisit first re-reads the files that named them last time, then searches again in the background. The first read of a large folder takes about 15 seconds; chat waits at most 12 and says when the search was incomplete. Not on the phone surface. Mail and Drive are not read by the page; the chat block asks the model to check them if connected.
- **CLI**: `flyd people` first refreshes the local letter index (`~/.flyd/people-documents.json`), then counts what is on record; `flyd people <name>` shows one person.

## People from his email

`cli/src/people/mail-people.ts` reads the import's notes, never mail. Each person shows where they were found: his own words, a saved note, his profile, a project, a letter in his documents, his email.

- Someone known only from email is shown on the People page (Mac and phone) as from email and unconfirmed, below everyone else, the most emailed first. Search covers names, how he knows them and addresses (addresses are not sent to the phone).
- A note joins the person with the same full name. Two notes under one full name are one person with both addresses. A first name alone never joins anyone: a one-word name that anyone else goes by is left out.
- Until George keeps them, they reach nothing but the People page and its corrections: no chat block, no meeting note, no reminder. They also take no first name from anyone, so a line that says only "Chris" is settled exactly as before. `derivePeople()` includes them only with `unconfirmedEmail`; the Librarian's page read passes it.
- "Keep this person" (`confirm`) marks them kept in `people.json`; from then on they are a person like any other, and chat can name them. "Not someone to keep" hides them. Hiding someone known only from email does not hold back anyone else's first name. Neither writes `MEMORY.md` or `USER.md`.
- Left out, and counted by `flyd people`: a note with no `Person:` line, a name that is only an address, a header that is not read as a name ("The …", "Team …"), a one-word name someone else shares, and names he hid.

## Rules that are deliberate

- A document makes a person only when its file or folder name says letter, testimonial, reference or recommendation, it names George, and a full name is signed under a closing such as "Sincerely" or "Regards". Scanned PDFs are read with `pdftoppm` and `tesseract` when both are installed. A letter with no closing, or whose layout puts other text between the closing and the name, adds nobody.
- People draws from the last read and then reads again. `people-documents.json` holds paths and signer names, never a file's words; excerpts are always re-read from the file.
- A line makes a person only when it starts with their name, or with a role and their name ("Partner: Maya"). A line that merely mentions someone does not.
- Notes and commitments attach by full name or by a name George confirmed. Never by first name alone.
- A confirmed one-word name stops attaching when someone new answers to it, until he says again.
- Another title ("Bu" for "Pak"), another first name before it ("James Jordan") or another surname after it makes it someone else.
- A first name in a question or a meeting title resolves only when exactly one person on record answers to it and nobody hidden does. It is always labelled as a first-name match.
- A first name followed by a different surname ("Chris Evans"), or joined to more letters ("Ann-Marie", "ann@…"), is a different name.
- A title stays part of the name: Pak Wayan and Bu Wayan are two people.
- In a calendar title, a name counts only if nothing but a small word, a time or a day follows it. "Nadia birthday dinner" is not read as Nadia. This misses some real meetings on purpose.
- Hiding someone does not free their first name for anyone else, and does not let a bare-first-name line bring them back.
- Unasked, before a meeting, only notes from the last 30 days and commitments still in their window are offered. This is the existing `freshForProactiveMention` rule. Asked directly, everything on record is shown, with stale commitments marked.
- The tab corrects identity only. A wrong fact is corrected in chat, through memory's own gate.
- A briefing already researched for an event is not withdrawn because notes about the person appear later.
- `FLYD_PEOPLE=0` turns off the chat blocks, the document search, the Google known-person note and the dated reminders.

## Care: dated reminders in chat

`cli/src/people/care.ts`. Only two things qualify, from today to two days ahead (plus the overdue case below): a commitment that names a known person and carries exactly one date, and a birthday written about that person in a note from George's own words or his profile. Undated intentions, silence and last contact never do.

- One chat line per event (kind, people, date, and for a promise its wording, so a reworded or new promise is a new line), under the same id each time it is drawn. It is read from memory then, so a withdrawn note takes the line with it.
- The matching activity card for the same commitment is not written as well, unless the chat line cannot be shown.
- Something put off on its due day shows once more the next day, marked overdue.
- The lines are drawn in the desktop conversation view only; the phone and terminal chats are not told about them.
- In chat George can drop it, put it off until tomorrow, or ask to hear only what is due that day (`remember` with a `reminder_` action). He can name the person or use words from the note; if more than one line matches, nothing changes and Flyd asks which. Only those choices are kept, in `~/.flyd/people-care.json`.
- Nothing is sent to anyone. `FLYD_PROACTIVE_CARE=0` turns it off.

## Not verified, not built

- Not run on George's Mac, in WKWebView, or against his real memory. `flyd people` on the Mac is the first check. The plan's slice 0 and slice 1 gates (the real app, real memory) are therefore still open.
- No model was called. The chat blocks are tested as prompt text; the answers and the reminder tool calls a model makes from them are not.
- In chat, a shared first name is handled by instruction. Curated memory is still in the prompt within its usual budget, so both people's notes can be visible to the model elsewhere in it.
- The `<people>` block is added on top of that budget: at most two people and about 2.5 KB.
- Name detection is a heuristic. A place or a company at the start of a People line ("Bali is…") becomes a person until George hides it.
- A known person whose notes have all aged past 30 days is handled like a stranger, so a full name in the meeting title can go to public research when research is permitted.
- Aliases and hiding are changed only from the People tab, not from chat.
- Google Calendar was not connected. Events were injected into the real `runGoogleMeetingPrep`.
- The phone surface (`cli/src/mobile/`) still links People to the WhatsApp page. Known-person meeting notes do reach its chat.
- Mail is read only through the one-off import's notes. Live Gmail, attendees, WhatsApp, linking one person across different names, and any relationship graph are not started. The plan allows them only after measured use shows what is missing, with George's opt-in.

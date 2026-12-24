# Connect email and Drive to Flyd

## Google

Use an existing Google Cloud project if suitable. Enable Gmail API and Google Drive API. Create an OAuth **Desktop app** client for Flyd; Lovelybots' web-client callback is not appropriate for this loopback desktop flow. Configure consent and add your account as a test user if the project is in testing. Google's testing-mode refresh tokens can expire after seven days for these scopes; use a suitable production/internal configuration for persistent access.

Set `FLYD_GOOGLE_CLIENT_ID` and, when supplied by Google, `FLYD_GOOGLE_CLIENT_SECRET` in your local Flyd environment. Do not commit them.

```bash
flyd accounts google personal
```

Open the printed Google URL on the same Mac running Flyd and approve access. Account identity is checked before it is saved. Repeat with another id for another Google account.

Permissions: Gmail read and compose, Drive read and access to files created/opened by the app, plus Google account email identity. Gmail's compose scope also permits sending at the OAuth level; Flyd exposes no send tool. Drafts and new Google Docs can be saved; sending, deletion and sharing are not implemented.

## DreamHost

In your local terminal, read the mailbox password without putting it in shell history:

```bash
read -s -p 'DreamHost mailbox password: ' FLYD_DREAMHOST_PASSWORD
export FLYD_DREAMHOST_PASSWORD
flyd accounts dreamhost work your-address@your-domain.com
unset FLYD_DREAMHOST_PASSWORD
```

This is Bash syntax. On zsh use `read -s 'FLYD_DREAMHOST_PASSWORD?DreamHost mailbox password: '` for the first line.

The connector uses DreamHost's `imap.dreamhost.com:993` over TLS. Reads use read-only mailbox locks; composing appends a draft to an existing Drafts folder. No SMTP or sending capability is enabled. DreamHost reply threading is not yet implemented.

## Mac Mail

Flyd can also read the Mail app on the Mac it runs on. It never touches account passwords. It is **off by default**: switch it on in the conversation view's Settings, under Mac Mail, or with `flyd mail on` (the switch is stored in `~/.flyd/connectors/mac-mail.json`).

- Tools: `mac_mail_mailboxes`, `mac_mail_search` (sender, subject, free text, received date range, unread), `mac_mail_unread`, `mac_mail_read` (headers, plain-text body clipped to 20,000 characters, attachment names only; attachments are never opened or saved).
- **Local copy** (`cli/src/connectors/mac-mail-archive.ts`): while the switch is on, Core keeps a private, full-text-searchable copy of every message's text, recipients and attachment names, for every account and folder, in `~/.flyd/connectors/mac-mail/archive.sqlite` (mode 600). It reads Mail's own index (`~/Library/Mail/V*/MailData/Envelope Index`, opened read-only) and message files (`.emlx`, read only); it never scripts, launches, sends, moves, marks or deletes anything. Syncs are incremental and restartable (newest mail first, small committed batches): Core takes a paced 20-second slice every 2 minutes during the first fill, then picks up new mail every 10 minutes. A message deleted in Mail leaves the copy; read, flag and folder changes follow Mail; text Mail had not downloaded yet is looked for again daily. Once the copy holds mail, `mac_mail_search` and `mac_mail_read` answer from it (all folders, message text included, one result per email even when Gmail files it twice); before that they use Mail's scripting (inboxes, subject and sender only). Nothing mail-derived is logged, and no mail is sent to a model except the results of the one search or read a reply asked for.
- `flyd mail status` (counts only), `flyd mail sync` (fills it now, at the lowest CPU priority), `flyd mail on|off`, and `flyd mail forget` (switches Mac Mail off, waits for any running sync to finish, then erases the copy). Turning the switch off stops copying and reading; the copy stays until `forget`. Reading Mail's files needs Full Disk Access for the process running Flyd (System Settings → Privacy & Security → Full Disk Access); without it, `flyd mail status` says so.
- `mac_mail_draft` opens a new, visible, unsent draft window, and always asks George first. Flyd cannot send, delete, move or flag mail. Background runs never launch Mail or open drafts.
- Everything read is outside content: the turn is marked untrusted, so a later `remember` is saved as outside content and steerable tools ask first. Results are returned to the one reply only; receipts keep the call's input, not the mail.
- AppleScript, shell or file tools that drive Mail, read `~/Library/Mail` or the local copy, or run `flyd mail`, are refused; Mail is reached only through these tools.
- The first read makes macOS ask whether Flyd (or `node`) may control Mail. If it was refused, allow it in System Settings → Privacy & Security → Automation.

## Check

```bash
flyd accounts list
flyd accounts check
```

Connection configuration and separate credentials are stored in `~/.flyd/connectors` with directory mode 0700 and file mode 0600. `FLYD_CONNECTOR_DIR` can override this location. These are private files, not Keychain-encrypted credentials. Avoid placing the directory inside a repository or synced folder.

## Try it

- “Find Nuanu emails across my inboxes, then read the latest relevant conversation.”
- “Find the Nuanu proposal in Google Drive and compare it with that email.”
- “Draft an email from my work account to [actual email address], subject Christmas market, saying …”
- “Create a Google Doc in my personal account called Market plan with …”

You can use chat, invoked text or LIVE voice. Dictation remains ordinary dictation. Gmail supports Gmail search operators. DreamHost searches literal text in INBOX by default; list mailboxes to search Sent or another folder. Google Sheets exports currently cover the first sheet only. Binary PDFs/Office files and mail attachment bodies are not extracted; metadata and source references are returned. Results explicitly disclose unsupported or truncated content and provider failures.

Draft/document creation may succeed even if the response is lost. Check your account before retrying a timed-out write.

## Disconnect

```bash
flyd accounts disconnect personal
```

This removes local credentials and configuration. Revoke Flyd's Google access separately in Google Account → Security → third-party connections if desired.

## Sources checked 2026-10-09

- https://developers.google.com/identity/protocols/oauth2/native-app
- https://developers.google.com/identity/protocols/oauth2#expiration
- https://developers.google.com/workspace/gmail/api/guides/drafts
- https://developers.google.com/workspace/drive/api/guides/manage-uploads
- https://help.dreamhost.com/hc/en-us/articles/214918038-Email-client-configuration-overview
- https://imapflow.com/docs/api/imapflow-client/

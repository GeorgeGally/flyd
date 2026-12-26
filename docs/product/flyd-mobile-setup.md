# Flyd mobile: setup and current boundaries

Implemented 2026-10-18. This is a server-native web adapter to the existing TypeScript conversation runtime, not a native iPhone app or a replacement intelligence stack. No Rails application is used.

## What works in this release

- Phone-sized Flyd surface, Home Screen manifest, typed requests, safe Markdown result artefacts, People, and the existing WhatsApp renderer.
- One-use phone pairing code (ten minutes by default, up to an hour with `pair <minutes>`); revocable thirty-day cookie sessions, hashed credentials in a private SQLite auth store, exact HTTPS Host/Origin, CSRF, endpoint allowlist and loopback-only port 4819.
- Accepted requests and terminal receipts on the canonical intelligence event spine. A reconnect reads server state; closing the browser does not cancel work. Same id/text returns the same receipt; reused id with different text is rejected. Turns run sequentially with server-derived history, up to eight pending requests. A queued message can be removed before it starts. A turn still running after ten minutes is aborted and settles as unknown, so the queue moves on.
- Restarted in-flight/queued requests become unknown and are never automatically replayed. A succeeded receipt means the runtime returned an answer, not that an external message was delivered. Uncertain account effects are not silently retried.
- Optional explicit voice capture, resampled to the existing 24 kHz mono PCM16 transcription path. Maximum sixty seconds; raw audio is transient only. Transcript stays editable until Send. Backgrounding, locking, logout and navigation stop capture; background listening is not supported.
- Existing Gmail/DreamHost/Drive integrations operate through Flyd's account tools after setup. Email is drafts only. WhatsApp keeps exact reviewed-draft send authority and atomic uncertain-send protection. Existing account limits and partial-history caveats still apply.
- Today's news edition from the host's Scout, with the desktop's "More like this" / "Less like this" behind a tap under each headline. A rating is a local preference write (`recordScoutFeedback`, CSRF-protected `POST /api/news/feedback`) for a story still in today's edition; it is not a tool call and sends nothing outward.
- What Flyd raised unprompted in the Mac's main conversation (the watch's "Something I spotted" posts and the morning note), as cards with **Reply ↗**, which starts a phone message quoting it. Once a card has shown, the page sends a seen receipt (`POST /api/seen`), so the Mac does not nudge him about it again. A host of its own shows only its own (none, today).
- Phone alerts when the page is served by the Mac: add Flyd to the Home Screen, open it from there, then **Menu → Alerts on this phone** and allow alerts once. Standard Web Push: the payload is encrypted to the phone (RFC 8291), signed with Flyd's own key (RFC 8292), and sent only to known push services (Apple, Google, Mozilla, Microsoft). The watch pushes when the Mac has been idle for five minutes; tapping the alert opens Flyd, which still needs Tailscale on the phone. Keys and subscriptions are in `~/.flyd/mobile/push.json` (0600); `FLYD_MOBILE_PUSH=0` hides the option. The service worker caches nothing.
- Shared runtime/context/curator/tool policy. Mobile is a capability ceiling: no filesystem, shell, AppleScript, coding boss, crew or local-app tools. This remains true even if a model forges a hidden tool call or autonomy is set to full.

## What remains unavailable

There is no paired Mac execution bridge in this release. The page's menu says which machine it runs on (`FLYD_MOBILE_HOST_LABEL`), that memories made from the phone stay on that machine, and that it cannot control your Mac or iPhone; mobile cannot control Mac/iPhone apps, run FirstMate jobs or queue desktop operations. No LIVE/background voice, push notifications from a host of its own, offline submission, uploaded-file analysis, account OAuth setup in the phone, or generated executable HTML artefacts are exposed. Static assets may load online; the alerts service worker caches nothing.

The broader [implementation plan](flyd-mobile-hetzner-implementation-plan.md) still has outstanding companion, automatic migration tooling, scheduler ownership/cutover and full operational acceptance work. This release does not start the desktop Core's schedulers. Do not claim it implements all plan phases or is live just because it builds.

## Open the Flyd on your Mac to your phone

```bash
flyd mobile connect      # publishes to your Tailscale devices only, prints a pairing code
flyd mobile disconnect   # takes it away again
```

Then restart Flyd, open the printed `https://<mac>.<tailnet>.ts.net` address on the phone and enter the code; `flyd mobile pair` prints another. The desktop view (`flyd view`) carries the phone server beside itself on `127.0.0.1:4819`, so the phone reads the Mac's own memory, people and news. Phone chat is its own conversation. Login, CSRF and the mobile capability ceiling are unchanged, and accounts and voice still need their own switches. `connect` needs HTTPS certificates on for the tailnet, never uses Funnel, and refuses to replace anything else Tailscale Serve publishes at that address. The phone reaches the Mac only while it is awake. A phone paired with another host, such as the PC below, is not moved over: it is a separate address with separate state.

## Host on your own Linux PC, private to your tailnet

For an always-on PC with Tailscale, this replaces the proxy steps below. Turn on HTTPS certificates for the tailnet first (machine names then appear in public certificate logs). From a copy of this repository on the PC:

```bash
sudo bash deploy/mobile/install-tailnet-host.sh --label "your PC" --timezone Area/City --seed /path/to/seed
sudo flyd-mobile-admin pair      # once for Safari, again for the Home Screen app; `pair 60` lasts an hour
sudo flyd-mobile-admin revoke    # signs every phone out
```

The installer creates the `flyd` user, uses the system Node at `/usr/bin/node` (building with a pinned npm 10, because Ubuntu's npm 9 cannot read this package), asks for an OpenCode Go key at a hidden prompt, installs `flyd-mobile.service` with its CPU and memory limits, and publishes `127.0.0.1:4819` with `tailscale serve` on 443. It never uses Funnel. Run it again to update; it keeps the environment file and any state already there. Run from a clean Git checkout, it stamps the release with its commit, which `/healthz` reports; set `FLYD_PHONE_SERVER_ORIGIN` (the server's HTTPS origin) in the Mac's Flyd `.env` and the Mac's watch says once at a check-in when merged work has not reached the phone.

`--seed` is optional: a folder holding `USER.md`, `TASTE.md`, `MEMORY.md`, `SOUL.md` (if you have one), copied once from `~/.flyd`. A hand-made folder copies only those four files. The Mac stays the canonical copy and keeps writing its own memory; the PC's copy is a separate fork, not a cutover. Nothing syncs afterwards: memories made from the phone stay on the PC. Conversations, accounts and WhatsApp are not copied. The PC does not run Scout, so the phone shows no news.

`--seed` can also take a folder made by `deploy/mobile/export-memory-seed.sh` on the Mac, which holds the rest of Flyd's memory too: the memory archive and its bookkeeping, people, projects, interests, taste state, the `memory`, `knowledge`, `wiki` and `raw` folders, and a consistent copy of `intelligence.sqlite` (SQLite's online backup, so the Mac's Flyd keeps running). Conversations, accounts, keys and `.env` are never in it. Keep the folder private and delete it after the install.

### On a server shared with other sites

When the server's 443 already belongs to a web server, install with `--no-serve` and publish through it. `deploy/mobile/shared-host/install.sh` does this for Caddy: it adds one site for the machine's `*.ts.net` name (anyone reaching that name from outside the tailnet is dropped), gets that name's certificate with its own small ACME client (`ts-cert.mjs`: the same dns-01 challenge `tailscale cert` uses, published through tailscaled, but it retries a download Let's Encrypt answers with 404 just after issuing and keeps the order, so a failure never costs a second certificate) and renews it daily (`flyd-ts-cert.timer`), a firewall rule that stops the `flyd` user opening connections to the machine's own services (the other sites, their Redis and Postgres, Caddy's admin API; DNS stays open), extra hidden paths for the service, and a nightly backup to `/var/backups/flyd` (last 7). It backs Caddy's config up first and restores it if the new one does not validate. Put the server on the tailnet with a tag (`tailscale up --hostname=<name> --advertise-tags=tag:<name> --accept-dns=false --ssh=false`) so the tailnet policy can let only your phone and Mac reach it on 443 and let it reach nothing.

With `--codex --models deploy/mobile/models.subscriptions.json`, chat runs on DeepSeek through OpenCode Go and falls back to Codex on your ChatGPT plan, with no metered key. Sign Codex in once with `sudo flyd-mobile-admin codex login` (a device code for your browser); `sudo flyd-mobile-admin codex status` checks it. Codex only writes text and asks for Flyd's tools through a text protocol ([models](flyd-models.md)).

A normal `systemctl restart` waits for the running turn to finish. A turn cut off by a crash or a hard kill is marked unknown and is never run again.

## Validate before deployment

Run `script/flyd-mobile-preflight` privately on the actual Hetzner host. Audit RAM/CPU/disk peaks, sibling application file permissions, OS/architecture, Node/native dependency compatibility, existing proxy, TLS, backups and real model-provider configuration. Quiet domains are not capacity evidence. No host was available to inspect from the implementation environment.

Use a dedicated unprivileged service account with home `/var/lib/flyd`; state is `/var/lib/flyd/.flyd`. Until all legacy `homedir()` paths are consolidated, mobile deliberately rejects a `FLYD_DIR` elsewhere. Do not run as the Rails user or root, mount sibling credentials, or copy your whole Mac home.

For other hosts: `flyd-mobile.service` is the unit the installer above uses, while `mobile.env.example` and `nginx.conf.example` are examples for a systemd/Nginx host, not instructions to replace existing ingress. If the host already uses containers/Kamal/a different proxy, translate the isolation and routing settings to that system. Adjust resource limits from measurements. Build on a matching OS/architecture without competing with Rails peak loads; use `npm ci`, `npm run lint`, `npm run build` in `cli/` and inspect any failures before activating.

## Start and pair

1. Configure `/etc/flyd/mobile.env` privately from the example. Choose an exact HTTPS origin without trailing slash, a supported hosted model and its provider credentials. `OPENAI_API_KEY` is separately required for voice. Defaults leave accounts and voice disabled.
2. Install the release at the reviewed code path, owned read-only to the service account. Ensure private state access and deny access to actual sibling application paths. Integrate only port 4819 through existing HTTPS ingress, preserving Host/Origin. Keep 4815–4818 and 4820 private. Validate proxy syntax and existing sites before reloading.
3. Start `node /opt/flyd/current/cli/dist/mobile/entry.js serve` as the service user with its configured environment. `npm run mobile -- serve` is the source-development equivalent, not the production service.
4. Over the existing private SSH admin connection, run the same entry with `pair` as the same service user/home. Enter its printed one-use code in the phone's login page. Do not paste the code into chat, URLs, source or service logs. Run `revoke` to invalidate all phones and outstanding pairing codes; Sign out revokes that phone.
5. Add Flyd to Home Screen using Safari's Share menu and test its standalone session independently. Pairing supports additional devices without sharing the Core's bearer token.

The service takes an exclusive SQLite owner lock for its state directory and refuses a live local desktop Core; desktop Core/view now refuse a live mobile owner. (`flyd mobile connect` is the way to run beside the desktop: there the view, already a desktop owner, serves the phone.) This protects local ownership only. It is not a distributed cross-host lock. Never run writable Mac and Hetzner copies of the same personal state; migration/cutover must explicitly stop the former. The one exception is the one-time seed above: the two copies diverge and are never treated as the same state.

## Accounts and memory cutover

Use a synthetic/empty state directory for the first smoke test. For real state, stop canonical Mac writers/timers/WhatsApp sockets, take a coherent SQLite backup and an inventory of approved profile/SOUL/taste/memory/conversation data, verify an isolated restore, then transfer through the private admin channel. Keep recovery copies private. Preserve consent, retention and source identities. Do not copy live `.sqlite` files without accounting for WAL and cross-store consistency.

Read [email/Drive setup](flyd-email-drive-setup.md) and [WhatsApp setup](flyd-whatsapp-setup.md). Provision/re-enroll accounts as the service user, outside git. Enable `FLYD_MOBILE_ACCOUNTS=1` only after the account/credential migration has been reviewed. It authorizes existing account tooling, not new account permissions. A server-side WhatsApp linked-device connection must have exactly one owner; do not leave a Mac socket active. The current PID lock cannot prove another host has stopped. Re-pair only when required, explicitly. Never retry a send whose result is uncertain.

People lists who this host knows, from its own memory, and needs no account. Only with accounts on does it also link to WhatsApp conversations.

The phone cannot pair WhatsApp. While it is unlinked, that page says to run `sudo flyd-mobile-admin whatsapp connect` on the host. That wrapper comes from the tailnet installer above; on other hosts, run `node /opt/flyd/current/cli/dist/entry.js whatsapp connect` as the service user with its home.

Enable `FLYD_MOBILE_VOICE=1` after testing its configured OpenAI transcription key. The phone sends only an explicitly recorded utterance to the server and configured transcription provider. PRESENT and desktop sensing are unchanged. Speech corrections here are editable input, not automatic promotion of dictation correction rules; existing voice vocabulary is reused.

Canonical mobile request receipts are retained with personal state; no automatic retention/erasure UI is added. They follow the existing canonical source erasure API for `mobile.requests`. Existing curator conversation records remain governed by their own source. No raw audio or session secret is included in requests or canonical events.

## Verify and recover

Before daily use: real iPhone Safari/Home Screen, microphone permission/lock/background/audio codec handling, Mac physically off, reconnect during a turn, revoked sessions, duplicate submits, service restart, real account identity/draft review, HTTPS externally, and existing Rails health under load. Synthetic CI tests do not substitute for these checks.

Operationally: rotate systemd journal logs, monitor disk/memory/provider spend, take encrypted off-host coherent backups and rehearse restoration. SQLite auth contains hashes but still belongs in protected credential backups. A previous code release may require compatible schema; never restore an old state backup over newer mobile activity without reconciling requests and effects. Stop server effects/writers before returning authority to Mac. Do not enable a second scheduler during rollback.

No Hetzner deployment, real account transfer, live provider test or iPhone hardware verification was performed in the coding environment.

### Phone interface

The home screen is one calm chat. One row on top holds the name, a connection
dot (grey once two polls in a row fail, or at once if never connected) and a menu button. The menu is a
bottom sheet with Mail, People, Drive, today's news, which machine Flyd runs on,
how to add it to the Home Screen (in Safari only) and Sign out. When the host has
a news edition, one quiet "Today's news · N" line sits above the chat and opens
the stories, with their "More like this" / "Less like this" ratings, in a sheet.

Your words show in a soft bubble on the right and Flyd's answers as plain text;
only unfinished states show words ("Thinking…", or "Check before retrying").
The newest message sits at the bottom, just above a pill message box that stays
in place while the thread scrolls and above the phone keyboard; the newest answer
has one Copy button. A sent message shows at once in its final place. Voice
(where the host has transcription) has a separate Cancel control and stays
editable before sending.

Answers, your words, the message box and menu rows are 19 px at the iPhone's
default Text Size, everything else at least 15 px, and both follow the iPhone's
Text Size setting. The page follows the iPhone's light or dark look and paints
its colours before the stylesheet loads. Nothing fades or animates, and a poll
whose state is unchanged leaves the page untouched, so a still chat never blinks.

Unsent chat text and the open mail draft are kept in that browser tab across
navigation and reload; Sign out clears them. Shortcuts add to what is written.
If a send is not confirmed and you then change the text, it goes as a new
message and the earlier one stays on screen as unconfirmed. A queued message
can be removed and shows how long it has waited, as does a running one.
With accounts off, the Drive shortcut and Mail's account picker and search are
hidden. Each news story's reason and rating open with a tap.

Mail opens a dedicated account inbox, search and plain-text reader. New drafts
and replies have an explicit review step showing the account, recipient, subject
and exact body. Save writes to the connected account’s Drafts folder; it never
sends email. Recent draft receipts survive restarts. An uncertain save must be
checked in the mail account before creating another copy. Retrying the same
reviewed save reuses its durable identifier. A save reported as unconfirmed stays
read-only until you close or replace it. DreamHost replies save as new drafts
without reply threading. Attachments and full HTML are opened in your mail app.

Mail uses the existing `FLYD_MOBILE_ACCOUNTS=1` opt-in and existing account
credentials. It does not introduce a second OAuth or account store. Use search
for messages outside the latest 12 inbox items.

/** The screen's styles: the conversation, its message box, and the organisation beside it. */
export const CHAT_STYLE = `
:root { --pad: clamp(20px, 4vw, 48px); --ok: #438c64; --bad: #bd4d47; }
:root[data-theme="light"] { --ok: #2f7a53; --bad: #b3413b; }
html, body { height: 100%; }
body { margin: 0; overflow: hidden; font: 400 17px/1.55 var(--sans); }
button { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.screen { display: grid; grid-template-columns: 76px minmax(0, 2fr) minmax(0, 3fr); height: 100vh; height: 100dvh; }
.chat { display: flex; flex-direction: column; min-width: 0; min-height: 0; }

.stream { flex: 1; min-height: 0; overflow-y: auto; padding: 36px var(--pad) 12px; display: flex; flex-direction: column; gap: 22px; scrollbar-width: thin; }
.stream > * { width: 100%; max-width: 44rem; margin-inline: auto; flex: none; }
/* A short conversation sits at the bottom, just above the message box, and grows upward; the spacer takes no room (and cancels its gap) once the messages fill the column. */
.stream::before { content: ""; flex: 1 0 0; margin-bottom: -22px; }

.msg { min-width: 0; overflow-wrap: anywhere; }
.msg.user { align-self: flex-start; max-width: 36rem; width: fit-content; margin-inline: 0 auto; padding: 10px 16px; border-radius: 16px; background: var(--tint); color: var(--strong); }
.stream > .msg.user { margin-inline-end: auto; margin-inline-start: max(0px, calc((100% - 44rem) / 2)); }
.msg.assistant { align-self: flex-end; max-width: 36rem; width: fit-content; margin-inline: auto 0; }
.stream > .msg.assistant { margin-inline-start: auto; margin-inline-end: max(0px, calc((100% - 44rem) / 2)); }
.reply-menu { position: fixed; z-index: 40; min-width: 110px; padding: 4px; border: 1px solid color-mix(in srgb, var(--strong) 14%, transparent); border-radius: 10px; background: var(--tint); box-shadow: 0 8px 28px rgba(0, 0, 0, 0.22); }
.reply-menu[hidden] { display: none; }
.reply-menu button { display: block; width: 100%; text-align: left; padding: 8px 12px; border: 0; border-radius: 7px; background: none; color: var(--strong); font: 500 14px/1 var(--sans); cursor: pointer; }
.reply-menu button:hover, .reply-menu button:focus-visible { background: var(--faint); outline: none; }
.composer .clear { display: block; margin: 2px auto 6px; padding: 2px 8px; border: 0; background: none; color: var(--muted); font: 400 12px/1.4 var(--sans); cursor: pointer; }
.composer .clear:hover { color: var(--strong); text-decoration: underline; }
.msg.routine { color: var(--muted); font-size: 15px; }
.body > :first-child { margin-top: 0; }
.body > :last-child { margin-bottom: 0; }
.body p, .body ul, .body ol, .body pre, .body blockquote, .body table { margin: 0 0 0.8em; }
.body h1, .body h2, .body h3, .body h4 { margin: 1.1em 0 0.4em; color: var(--strong); font-weight: 600; line-height: 1.25; }
.body h1 { font-size: 1.35em; } .body h2 { font-size: 1.2em; } .body h3, .body h4 { font-size: 1.05em; }
.body a, .msg a { color: var(--link); }
.body code { font: 400 0.88em var(--mono); padding: 1px 5px; border-radius: 5px; background: var(--tint); }
.body pre { padding: 12px 14px; border-radius: 10px; background: var(--tint); overflow-x: auto; }
.body pre code { padding: 0; background: none; }
.body blockquote { padding-left: 14px; border-left: 2px solid var(--faint); color: var(--muted); }
.body table { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; font-size: 15px; }
.body th, .body td { padding: 5px 12px; border-bottom: 1px solid var(--faint); text-align: left; }
.body img { max-width: 100%; }

.shots { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.shot { padding: 0; border: 0; border-radius: 10px; background: var(--tint); cursor: zoom-in; overflow: hidden; }
.shot img { display: block; max-width: min(100%, 22rem); max-height: 16rem; }
.docs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; font-size: 14px; color: var(--muted); }
.line { margin: 8px 0 0; font-size: 14px; color: var(--muted); }
.line.failed { color: var(--bad); }
.line a { color: var(--link); }
/* The quiet line under each of Flyd's replies: what it is doing while it works, then a finished line that stays. */
.reply-status { margin: 6px 0 0; font-size: 13px; line-height: 1.4; color: var(--muted); }
.reply-status[data-state="done"] { opacity: 0.8; }
.msg.status-only > .body { display: none; }
.msg.status-only { width: 100%; }

.stop-noticed { display: block; margin: 20px 0 0; padding: 0; border: 0; background: none; cursor: pointer; font: 400 14px/1.4 var(--sans); color: var(--muted); text-align: left; }
.stop-noticed:hover { color: var(--strong); text-decoration: underline; text-underline-offset: 3px; }
.stop-noticed:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 2px; }

.choice { margin-top: 12px; }
.choice-q { margin: 0 0 8px; font-size: 15px; color: var(--muted); }
.choice-options { display: flex; flex-wrap: wrap; gap: 8px; }
.choice-option, .choice-go { min-height: 40px; padding: 0 14px; border: 1px solid var(--faint); border-radius: 20px; background: transparent; color: var(--fg); cursor: pointer; }
.choice-option:hover, .choice-go:hover { border-color: var(--accent); }
.choice-option[aria-pressed="true"] { border-color: var(--accent); color: var(--strong); background: var(--tint); }
.choice-option:disabled, .choice-go:disabled { opacity: 0.5; cursor: default; }
.choice-step { margin-bottom: 12px; }
.choice-done { margin: 0; font-size: 14px; color: var(--muted); }

.working .dots { display: inline-flex; gap: 5px; padding: 6px 0; }
.working i { width: 6px; height: 6px; border-radius: 50%; background: var(--muted); animation: dot 1.2s ease-in-out infinite; }
.working i:nth-child(2) { animation-delay: 0.15s; }
.working i:nth-child(3) { animation-delay: 0.3s; }
@keyframes dot { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }

.problem { margin: 0; padding: 0 var(--pad); min-height: 0; font-size: 13px; color: var(--bad); text-align: center; }
.problem:empty { display: none; }

/* The message box is one framed sheet: the command list, what he is replying to and his files sit inside it above his words, with + and send on their own row underneath. */
.composer { position: relative; flex: none; padding: 8px var(--pad) 24px; }
.composer > * { max-width: 44rem; margin-inline: auto; }
.field { display: flex; flex-direction: column; border: 1px solid var(--faint); border-radius: 14px; background: var(--tint); overflow: hidden; transition: border-color 160ms ease; }
:root[data-theme="light"] .field { border-color: #d6d3cb; background: #fff; }
.composer.listening .field { border-color: var(--accent); animation: listen 1.4s ease-in-out infinite; }
.composer.transcribing .field { opacity: 0.7; }
@keyframes listen { 50% { border-color: color-mix(in srgb, var(--accent) 40%, var(--faint)); } }
.composer.dropping .field { border-style: dashed; border-color: var(--accent); }
.commands { max-height: 40vh; overflow-y: auto; margin: 0; padding: 6px; list-style: none; border-bottom: 1px solid var(--faint); }
.commands[hidden] { display: none; }
.commands li { display: grid; grid-template-columns: 136px 1fr; gap: 12px; align-items: baseline; padding: 10px; border-radius: 9px; cursor: pointer; }
.commands li.selected { background: color-mix(in srgb, var(--strong) 7%, transparent); }
.commands .name { overflow: hidden; text-overflow: ellipsis; font: 400 14px/1.4 var(--mono); color: var(--muted); white-space: nowrap; }
.commands .name b { font-weight: 500; color: var(--strong); }
.commands .about { font: 400 14px/1.4 var(--sans); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer .replying { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 16px 16px 0; }
.composer .replying[hidden] { display: none; }
.composer .replying-quote { display: none; }
.composer .replying-to { flex: 1; min-width: 0; margin: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font: 400 15px/1.45 var(--sans); color: color-mix(in srgb, var(--fg) 72%, var(--bg)); }
.composer .replying-clear { flex: none; width: 28px; height: 28px; margin: -6px -6px -6px 0; padding: 0; border: 0; border-radius: 7px; background: none; cursor: pointer; font: 400 12px/28px var(--sans); color: var(--muted); }
.composer .replying-clear:hover { color: var(--strong); background: var(--faint); }
.attachments { display: grid; grid-template-columns: repeat(auto-fill, 132px); gap: 8px; margin: 16px 16px 0; }
.attachments[hidden] { display: none; }
.attachment { position: relative; display: flex; flex-direction: column; font-size: 13px; color: var(--fg); }
.attachment img { display: block; width: 132px; height: 84px; padding: 8px; border-radius: 10px; object-fit: cover; background: color-mix(in srgb, var(--strong) 6%, var(--bg)); }
.attachment.doc { justify-content: flex-end; height: 84px; padding: 10px; border-radius: 10px; overflow-wrap: anywhere; line-height: 1.35; background: color-mix(in srgb, var(--strong) 6%, var(--bg)); }
.attachment button { position: absolute; top: 4px; right: 4px; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px; background: var(--bg); color: var(--muted); font-size: 10px; cursor: pointer; }
@media (hover: hover) { .attachment button { opacity: 0; } .attachment:hover button, .attachment button:focus-visible { opacity: 1; } }
textarea { display: block; width: 100%; max-height: 40vh; padding: 16px 16px 0; border: 0; outline: 0; resize: none; background: transparent; color: var(--strong); font: 400 17px/1.5 var(--sans); }
textarea::placeholder { color: var(--muted); }
/* The caret already shows where he is typing; the sheet itself draws no focus ring. */
.field textarea:focus-visible { outline: 0; }
.tools { display: flex; align-items: center; justify-content: space-between; padding: 16px 10px 10px 16px; }
.attach, .send { flex: none; height: 36px; border: 0; cursor: pointer; font-size: 20px; line-height: 1; }
.attach { width: 24px; padding: 0; text-align: left; background: transparent; color: var(--fg); }
.attach:hover { color: var(--strong); }
.send { width: 36px; border-radius: 50%; background: var(--accent); color: var(--bg); font-weight: 600; }
.send:disabled { background: var(--faint); color: var(--muted); cursor: default; }

.org { --g-line: #34373d; --g-hair: #2a2d32; --g-rest: #5b5f67; min-width: 0; min-height: 0; overflow-y: auto; padding: 0 var(--pad) 36px; border-left: 1px solid var(--faint); background: var(--bg); color: var(--fg); font-size: 14px; scrollbar-width: thin; }
:root[data-theme="light"] .org { --bg: #fff; --fg: #2b2b2e; --strong: #111; --muted: #8b8b90; --faint: #e6e6e8; --tint: #f4f4f5; --accent: #2f6fed; --g-line: #d9d9de; --g-hair: #e6e6ea; --g-rest: #b4b4ba; }
.org-bar { display: none; }
.sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; list-style: none; }
.diagram { min-width: 0; overflow: visible; }
.diagram svg { display: block; width: 100%; height: auto; overflow: visible; }
/* On a wide window the Team panel is exactly one screen tall (81px of tabs and their margin above, 36px padding below): the picture's box takes what the key and any opened detail leave, and the script draws the picture to fill that box, centred, with the key centred under it. */
@media (min-width: 761px) {
  .graph-panel:not([hidden]) { display: flex; flex-direction: column; height: calc(100vh - 117px); height: calc(100dvh - 117px); }
  .graph-panel .diagram { flex: 1 1 0; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: auto; scrollbar-width: thin; }
  .graph-panel .diagram svg { flex: none; width: auto; height: auto; margin: auto; }
  .graph-panel .key { flex: none; justify-content: center; font-size: calc(12px * var(--org-scale, 1)); }
  .graph-panel .detail { flex: none; max-height: 40%; overflow-y: auto; scrollbar-width: thin; }
}
.diagram text { font-family: var(--sans); }
.diagram .trunk { stroke: var(--g-line); stroke-width: 1; }
.diagram .hair { stroke: var(--g-hair); stroke-width: 1; }
.diagram .t-flyd { fill: var(--strong); font-size: 20px; font-weight: 600; }
.diagram .t-name { fill: var(--strong); font-size: 15px; font-weight: 600; }
.diagram .t-name.quiet { fill: var(--muted); font-weight: 500; }
.diagram .t-title { fill: var(--strong); font-size: 14px; }
.diagram .t-do { fill: var(--fg); font-size: 14px; }
.diagram .t-sub { fill: var(--muted); font-size: 13px; }
.diagram .t-st { fill: var(--muted); font-size: 13px; }
.diagram .t-st.working, .diagram .t-st.accepted { fill: var(--accent); }
.diagram .t-st.failed { fill: var(--bad); }
.diagram .row, .diagram [data-id] { cursor: pointer; }
.diagram .hit { fill: transparent; }
.diagram .row.linked .t-title, .diagram .row.linked .t-do { text-decoration: underline; text-decoration-color: var(--faint); text-underline-offset: 3px; }
.diagram .row.linked:hover .t-title, .diagram .row.linked:hover .t-do { text-decoration-color: var(--accent); }
.diagram .selected .t-title, .diagram .selected .t-do, .diagram .selected .t-name, .diagram .selected .t-flyd { fill: var(--accent); }
.diagram .halo { fill: var(--accent); opacity: 0; transform-box: fill-box; transform-origin: center; }
.diagram .core { fill: var(--accent); stroke: var(--accent); stroke-width: 1.5; }
.diagram .working .halo, .diagram .accepted .halo { animation: swell 2.6s ease-out infinite; }
.diagram :is(.delegated, .queued, .idle, .cancelled, .blocked) .core { fill: var(--bg); stroke: var(--g-rest); }
.diagram .done .core { fill: var(--ok); stroke: var(--ok); }
.diagram .closed .core { fill: var(--bg); stroke: var(--ok); }
.diagram :is(.failed, .unknown, .stale) .core { fill: var(--bg); stroke: var(--bad); stroke-width: 2; rx: 1px; transform-box: fill-box; transform-origin: center; transform: rotate(45deg) scale(0.82); }
.diagram .ink .core { fill: var(--strong); stroke: var(--strong); }
.diagram .ink .halo { fill: var(--strong); }
.diagram .selected .core { stroke: var(--strong); stroke-width: 2; }
.diagram .travel { fill: var(--accent); }
@keyframes swell { 0% { opacity: 0.38; transform: scale(1); } 70%, 100% { opacity: 0; transform: scale(3); } }
.detail { margin-top: 18px; color: var(--muted); font-size: 14px; line-height: 1.45; overflow-wrap: anywhere; }
.detail:empty { display: none; }
.detail h2 { margin: 0 0 4px; color: var(--strong); font: 500 16px/1.3 var(--sans); }
.detail p { margin: 0 0 4px; }
.detail a { color: var(--link); }
.detail .ask { margin-top: 10px; color: var(--fg); }
.detail form { display: flex; gap: 6px; margin-top: 8px; }
.detail input { flex: 1; min-width: 0; height: 40px; padding: 0 12px; border: 1px solid var(--faint); border-radius: 10px; background: var(--tint); color: var(--strong); font: inherit; }

/* The tab beside the team picture: the talk between Flyd and the Chief of Staff, one plain thread, newest at the bottom. */
.tabs { position: sticky; top: 0; z-index: 5; display: flex; gap: 24px; margin: 0 0 20px; padding-top: 16px; border-bottom: 1px solid var(--faint); background: var(--bg); }
.tab { min-height: 44px; margin-bottom: -1px; padding: 0; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--muted); font: 500 15px/1.3 var(--sans); cursor: pointer; transition: color 160ms ease, border-color 160ms ease; }
.tab:hover { color: var(--strong); }
.tab[aria-selected="true"] { color: var(--strong); border-bottom-color: var(--strong); }
.panel[hidden] { display: none; }
.talk { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.talk-empty { margin: 0; color: var(--muted); font-size: 15px; line-height: 1.5; }
/* The bubbles are the main chat's own (.msg.user grey on the left, .msg.assistant plain on the right); only their margins and size are settled for this narrower column. */
.talk-team { margin: 56px 0 0; color: var(--strong); font-size: 16px; font-weight: 600; line-height: 1.3; }
.talk-team + .talk-topic { margin-top: 20px; }
.talk-topic { margin: 44px 0 0; color: var(--muted); font-size: 14px; line-height: 1.4; }
.talk-status-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 28px 0 0; }
.talk-project { min-width: 0; color: var(--muted); font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.talk-status { flex: none; padding: 3px 9px; border: 1px solid var(--faint); border-radius: 999px; color: var(--muted); font-size: 12px; line-height: 1.4; }
.talk-group { display: flex; flex-direction: column; gap: 6px; margin: 28px 0 0; }
.talk-topic + .talk-group, .talk-team + .talk-group { margin-top: 12px; }
.talk-status-row + .talk-group { margin-top: 14px; }
.talk-name { display: block; margin: 0 0 3px; color: var(--strong); font-size: 13px; font-weight: 600; line-height: 1.35; }
.talk > :first-child { margin-top: 0; }
.talk-group.user { align-items: flex-start; }
.talk-group.assistant { align-items: flex-end; }
.talk .talk-group > .msg.user, .talk .talk-group > .msg.assistant { max-width: min(36rem, 88%); margin-block: 0; }
.talk .talk-group > .msg.user + .msg.user, .talk .talk-group > .msg.assistant + .msg.assistant { margin-top: 0; }
.talk-text { margin: 0; color: inherit; font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
.msg.assistant .talk-text { color: var(--fg); }
.talk-text.whole { white-space: pre-wrap; }
.talk-more { display: block; min-height: 28px; margin: 2px 0 0; padding: 0; border: 0; background: none; color: var(--muted); font-size: 13px; cursor: pointer; }
.talk-more:hover { color: var(--strong); }
.talk-when { color: var(--muted); font-size: 12px; line-height: 1.3; }
.talk-count { display: inline-block; margin-top: 2px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.talk-group.user .talk-when { padding-inline-start: 16px; }

/* The Switchboard: one cord per request, from his words to where it stands, filling the panel to one screen like the picture beside it.
   Pointing at a request changes only colour and opacity, and the footer keeps one height, so nothing in the picture moves. */
.board-panel { --sb-ink: #17190f; --sb-soft: #666a55; --sb-hair: #e2e3d6; --sb-ok: #4a8a08; --sb-cord: #a3a596; --sb-rest: #b3b5a3; --sb-bead: #6d6f62; color: var(--sb-ink); }
:root:not([data-theme="light"]) .board-panel { --sb-ink: #e8e9df; --sb-soft: #a7a998; --sb-hair: #2c2e27; --sb-ok: #8cc63f; --sb-cord: #6f7263; --sb-rest: #55584b; --sb-bead: #a7a998; }
/* Where a request stands, one colour each, carried along its whole cord and named in that colour under the title (the key). */
.board-panel { --sb-done: #0b7d70; --sb-out: #2f63d6; --sb-you: #a85f00; --sb-shelved: #7e52b8; --sb-unsent: #74766a; --sb-dropped: #b3413b; }
:root:not([data-theme="light"]) .board-panel { --sb-done: #4fc7b5; --sb-out: #7aa2ff; --sb-you: #e8a23a; --sb-shelved: #b994ee; --sb-unsent: #8f9282; --sb-dropped: #ec7a72; }
.board-panel .end-done { --sb-end: var(--sb-done); }
.board-panel .end-shipped { --sb-end: var(--sb-ok); }
.board-panel .end-out { --sb-end: var(--sb-out); }
.board-panel .end-you { --sb-end: var(--sb-you); }
.board-panel .end-shelved { --sb-end: var(--sb-shelved); }
.board-panel .end-unsent { --sb-end: var(--sb-unsent); }
.board-panel .end-dropped { --sb-end: var(--sb-dropped); }
/* 81px of tabs and their margin above, 36px padding below. */
@media (min-width: 761px) { .board-panel:not([hidden]) { display: flex; flex-direction: column; height: calc(100vh - 117px); height: calc(100dvh - 117px); } .board-panel .board-foot:empty { display: block; } }
.board-panel:not([hidden]) { animation: sb-fade 420ms linear; }
@keyframes sb-fade { from { opacity: 0; } to { opacity: 1; } }
.board-head { flex: none; }
.board-title { margin: 0; color: var(--sb-ink); font: 600 28px/1.1 var(--sans); }
.board-title:empty { display: none; }
.board-finding { margin: 10px 0 0; color: var(--sb-soft); font-size: 15px; line-height: 1.45; }
.board-finding:empty { display: none; }
.board-finding b { color: var(--sb-end, var(--sb-ink)); font-weight: 600; white-space: nowrap; }
.board-panel .talk-empty { margin-top: 12px; }
.board-empty p { margin: 0; }
.board-reload { margin-top: 12px; min-height: 36px; padding: 0 16px; border: 1px solid var(--sb-hair); border-radius: 18px; background: none; color: var(--sb-ink); font: 500 14px/1 var(--sans); cursor: pointer; }
.board-reload:hover, .board-reload:focus-visible { border-color: var(--sb-soft); outline: none; }
.board-finished { margin: 16px 0 0; padding: 0; list-style: none; }
.board-finished li { padding: 12px 0; border-top: 1px solid var(--sb-hair); }
.board-finished b { display: block; color: var(--sb-ink); font-weight: 600; }
.board-finished span { display: block; margin-top: 2px; color: var(--sb-soft); }
.board { flex: 1; min-height: 0; margin-top: 28px; }
.board svg { display: block; width: 100%; height: 100%; overflow: visible; }
.board text { font-family: var(--sans); }
.board .cord { fill: none; stroke: var(--sb-end, var(--sb-cord)); stroke-opacity: 0.55; stroke-width: 1.6; transition: opacity 180ms linear; }
.board .hit { fill: none; stroke: transparent; stroke-width: var(--sb-hit, 12px); cursor: pointer; }
.board .socket { fill: var(--bg); stroke: var(--sb-end, var(--sb-cord)); stroke-opacity: 0.8; stroke-width: 1.4; transition: opacity 180ms linear; }
.board .bead { fill: var(--sb-end, var(--sb-bead)); fill-opacity: 0.8; transition: opacity 180ms linear; }
.board .stage { fill: var(--sb-ink); font-size: 13px; font-weight: 600; }
.board .node { fill: var(--sb-ink); font-size: 13px; paint-order: stroke; stroke: var(--bg); stroke-width: 8px; stroke-linejoin: round; }
.board .node tspan { fill: var(--sb-soft); }
.board .label { fill: var(--sb-ink); font-size: 14px; cursor: pointer; transition: opacity 180ms linear; }
.board .model { fill: var(--sb-soft); font-size: 12px; }
/* One request lit: its whole cord in its full colour, everything else pushed back so the one line can be traced end to end. */
.board svg.focus :is(.cord, .socket, .bead) { opacity: 0.14; }
.board svg.focus .label { opacity: 0.45; }
.board svg.focus .on { opacity: 1; }
.board svg.focus .cord.on { stroke-opacity: 1; }
.board svg.focus .socket.on { stroke-opacity: 1; }
.board svg.focus .bead.on { fill-opacity: 1; }
.board-foot { flex: none; height: clamp(72px, 26%, 240px); overflow-y: auto; margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--sb-hair); color: var(--sb-soft); scrollbar-width: thin; }
.board-foot h2 { color: var(--sb-ink); }
.board-hint { margin: 0; }
.board-panel .detail .ask { margin-top: 16px; }
.board-panel .detail .ask .choice-options, .board-panel .detail .ask form { margin-top: 16px; }
.board-list { display: none; margin: 8px 0 0; padding: 0; list-style: none; }
.board-group { margin: 28px 0 0; padding: 0 0 10px; color: var(--sb-end, var(--sb-ink)); font: 600 18px/1.25 var(--sans); }
.board-item { border-top: 1px solid var(--sb-hair); }
.board-item > button { display: block; width: 100%; padding: 12px 0; border: 0; background: none; text-align: left; cursor: pointer; }
.board-item b { display: block; color: var(--sb-ink); font-size: 15px; font-weight: 600; line-height: 1.35; }
.board-item span { display: block; margin-top: 2px; color: var(--sb-soft); font-size: 14px; line-height: 1.45; }
.board-item i { display: inline-block; width: 7px; height: 7px; margin-right: 4px; border-radius: 50%; background: var(--sb-end, var(--sb-ink)); vertical-align: 1px; }
.board-item .detail { margin: 0 0 16px; }
@media (max-width: 760px) {
  .board, .board-foot { display: none; }
  .board-list { display: block; }
  .board-title { font-size: 24px; }
}
@media (prefers-reduced-motion: reduce) { .board-panel:not([hidden]) { animation: none; } .board * { transition: none !important; } }

.dot { flex: none; position: relative; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--accent); background: var(--accent); }
.dot:is([data-state="delegated"], [data-state="queued"], [data-state="idle"], [data-state="cancelled"], [data-state="blocked"]) { border-color: var(--g-rest); background: transparent; }
.dot[data-state="working"] { animation: pulse 1.6s ease-in-out infinite; }
.dot[data-state="done"] { border-color: var(--ok); background: var(--ok); }
.dot[data-state="closed"] { border-color: var(--ok); background: transparent; }
.dot:is([data-state="failed"], [data-state="unknown"], [data-state="stale"]) { border-color: var(--bad); background: transparent; border-radius: 2px; transform: rotate(45deg) scale(0.82); }
/* The one quiet line under the picture that says what each dot means. */
.key { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 20px 0 0; padding: 0; list-style: none; color: var(--muted); font-size: 12px; line-height: 1.4; }
.key li { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.key .dot { width: 9px; height: 9px; border-width: 1.5px; animation: none; }
@keyframes pulse { 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--accent) 22%, transparent); } }
@media (prefers-reduced-motion: reduce) { .dot, .working i, .diagram .halo, .composer.listening .field { animation: none !important; } .diagram .travel { display: none; } }

.lightbox { position: fixed; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center; padding: 24px; background: color-mix(in srgb, var(--bg) 92%, transparent); cursor: zoom-out; }
.lightbox[hidden] { display: none; }
.lightbox img { max-width: 100%; max-height: 100%; border-radius: 8px; }

@media (max-width: 760px) {
  body { font-size: 16px; }
  .attachments { grid-template-columns: repeat(2, 1fr); }
  .attachment img { width: 100%; }
  .commands li { grid-template-columns: 1fr; gap: 2px; }
  .screen { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); }
  .chat { grid-row: 3; }
  .org { grid-row: 2; position: relative; z-index: 6; padding: 0; overflow: visible; border-left: 0; border-bottom: 1px solid var(--faint); }
  .org-bar { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0 var(--pad); border: 0; background: var(--bg); cursor: pointer; color: var(--strong); font-size: 14px; font-weight: 500; text-align: left; }
  .org-bar-dots { display: flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; }
  .org-bar-dots .dot { width: 10px; height: 10px; animation: none; }
  .org-tree { display: none; position: absolute; top: 100%; left: 0; right: 0; max-height: 60vh; max-height: 60dvh; overflow-y: auto; padding: 0 var(--pad) 16px; background: var(--bg); border-bottom: 1px solid var(--faint); }
  .org.open .org-tree { display: block; }
  .stream { padding-top: 20px; }
}
`;

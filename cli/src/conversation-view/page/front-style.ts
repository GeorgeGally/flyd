/**
 * The front page: the one active job (or the conversation) straight on the
 * paper in the middle, and one right column of two tabs: the jobs as cards and
 * the page's artefact column (#rail: artefacts, notices, news) as cards. Paper and ink; the only colour is the dot on what needs him.
 * Text changes by a fade in place: nothing on it moves, no button lifts.
 * Comes last in the page's style so it wins over the older column rules it
 * replaces; the few layout properties those set with stronger selectors are
 * marked !important here.
 */
export const FRONT_STYLE = `
:root[data-layout="front"] {
  --paper: #ECEAE5; --card: #F5F4F1; --sheet: #FFFFFF; --ink: #161615; --ink2: #4A4945; --mute: #76746E;
  --line: #E2DFD9; --mat: #DEDAD2; --well: #F4F2EE; --well-on: #EEEBE5; --hot: #F04E1A;
  --gut: clamp(32px, 2.4vw, 48px); --arts-w: clamp(280px, 33vw, 480px); --head-h: 56px; --top: var(--head-h); --tabs-h: 56px; --measure: 760px;
  --card-pad: 30px; --card-radius: 7px; --mat-pad: 10px;
  --c-left: var(--gut); --c-right: calc(var(--gut) + var(--arts-w));
  /* The conversation keeps a readable measure, centred in the room the right column leaves. */
  --pad-x: max(32px, calc((100vw - var(--c-left) - var(--c-right) - var(--measure)) / 2));
  --bg: var(--sheet); --fg: #2B2A28; --strong: var(--ink); --muted: var(--mute); --faint: var(--line); --tint: var(--well);
  --accent: var(--ink); --link: #1F5F99; --sel-bg: #ECE5D8; --sel-fg: var(--ink);
  background: var(--paper);
}
:root[data-layout="front"][data-theme="dark"] .job .frame img, :root[data-layout="front"][data-theme="dark"] :is(.rail, .jobs) .art-pic img { outline-color: rgba(255, 255, 255, .1); }
:root[data-layout="front"][data-theme="dark"] {
  --paper: #111110; --card: #1A1A18; --sheet: #1F1F1D; --ink: #F1EFEA; --ink2: #C9C6BF; --mute: #8E8B83;
  --line: #2F2E2B; --mat: #2A2926; --well: #272624; --well-on: #2E2D2A;
  --fg: #DEDBD4; --link: #9CC3E6; --sel-bg: #3D372D; --sel-fg: #FFF6E6;
}
.rtabs, .jobs, .stage-head, .job-view, .front-date { display: none; }
:root[data-layout="front"] body { background: transparent; font-size: 20px; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-wrap: pretty; }

/* The top line: who and what day, with the controls beside them. */
:root[data-layout="front"] header { height: var(--top); padding: 0 calc(var(--gut) + 4px); background: var(--paper); backdrop-filter: none; -webkit-backdrop-filter: none; gap: 20px; }
:root[data-layout="front"] header .who { color: var(--ink); font-weight: 600; font-size: 20px; letter-spacing: -0.01em; }
:root[data-layout="front"] .front-date { display: inline; color: var(--mute); font-size: 18px; font-weight: 400; white-space: nowrap; }
:root[data-layout="front"] header .picker, :root[data-layout="front"] .when, :root[data-layout="front"] #left-open, :root[data-layout="front"] #left-toggle { display: none !important; }
:root[data-layout="front"] .project-badge { display: none; }
:root[data-layout="front"] header .controls { margin-left: auto; font-size: 18px; }
:root[data-layout="front"] header .controls > * { font-size: 18px !important; text-transform: capitalize; }

/* The older left column gives way to the job cards. */
:root[data-layout="front"] .left { display: none !important; }

/* The right column: two quiet tabs, then whichever one is open, scrolling on its own. */
:root[data-layout="front"] .rtabs {
  display: flex; gap: clamp(12px, 1.5vw, 24px); position: fixed; z-index: 3; top: var(--top); right: var(--gut); width: var(--arts-w); height: var(--tabs-h);
  align-items: center; padding: 0 0 0 var(--card-pad); background: var(--paper); overflow-x: auto; scrollbar-width: none;
}
.rtabs::-webkit-scrollbar { display: none; }
.rtab {
  flex: none; display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0; border: 0; background: none; cursor: pointer;
  font: 400 18px/1 var(--sans); color: var(--mute); transition: color .2s ease;
}
.rtab:hover, .rtab[aria-pressed="true"] { color: var(--ink); }
.rtab[aria-pressed="true"] { font-weight: 500; }
.rtab .fdot[hidden], .rtab .thread-dot[hidden] { display: none; }
.rtab:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; border-radius: 2px; }
:root[data-layout="front"][data-rtab="arts"] .jobs, :root[data-layout="front"][data-rtab="jobs"] .rail { display: none !important; }
:root[data-layout="front"] .jobs, :root[data-layout="front"] .rail {
  display: block; position: fixed; top: calc(var(--top) + var(--tabs-h)); bottom: 0; z-index: 3; overflow-y: auto; scrollbar-width: none;
  padding: 0 0 28px; font: 400 15px/1.5 var(--sans); color: var(--ink); background: none;
  animation: column-in .24s ease both;
}
@keyframes column-in { from { opacity: 0 } to { opacity: 1 } }
:root[data-layout="front"] .rail[hidden] { display: none; }
.jobs::-webkit-scrollbar, .rail::-webkit-scrollbar, .rail-pane::-webkit-scrollbar { display: none; }
:root[data-layout="front"] .jobs, :root[data-layout="front"] .rail { right: var(--gut); width: var(--arts-w); }
.fgroup { margin: 0 0 48px; }
/* The newest stories, first thing in the right column: a headline and where and when, nothing more. */
.fresh-news { margin: 0 0 40px; padding: 0 var(--card-pad); }
.fresh-news[hidden] { display: none; }
.fresh-news ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; }
.fresh-news a { display: block; color: var(--ink); text-decoration: none; font: 400 15px/1.35 var(--sans); }
.fresh-news a:hover .fresh-title { text-decoration: underline; text-underline-offset: 3px; }
.fresh-news .fresh-by { display: block; margin-top: 3px; font-size: 13px; color: var(--mute); }
.ctab .news-dot { margin-left: 6px; }
.ctab .news-dot[hidden] { display: none; }
.fhead { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin: 0; padding: 0 var(--card-pad) 26px; font: 500 13px/1.3 var(--sans); color: var(--mute); }
.fhead span:last-child { font-variant-numeric: tabular-nums; font-weight: 400; }
/* No small grey headings or counts over the right column's groups: the space between them is enough. */
:root[data-layout="front"] .fhead, :root[data-layout="front"] .rail .brief-top, :root[data-layout="front"] .rail .brief-label { display: none; }
.work-title .fdot { margin-right: 8px; vertical-align: middle; }
.fempty { margin: 0; padding: 0 var(--card-pad); font-size: 14px; color: var(--mute); }
.fmore { display: block; margin: 14px 0 0; padding: 8px var(--card-pad); border: 0; background: none; font: 500 13px/1.3 var(--sans); color: var(--mute); cursor: pointer; transition: color .2s; }
.fmore:hover { color: var(--ink); }
.fdot { display: inline-block; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--hot); }

/* Job cards: a framed picture on a mat, then the title in his words, a line of what it is, and when. */
.job {
  display: block; width: 100%; margin: 0 0 16px; padding: var(--card-pad); border: 0; border-radius: var(--card-radius);
  background: var(--card); color: var(--ink); font: inherit; text-align: left; cursor: pointer;
  transition: background-color .2s ease, box-shadow .2s ease;
}
.job:hover { background: var(--sheet); }
/* What waits on him is told by its size and its place at the top; no box, no ring. The open job alone is marked. */
.job.on { background: var(--sheet); box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent); }
.job:focus-visible, .ver:focus-visible, .fbtn:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.job .frame { margin: 0 0 20px; padding: var(--mat-pad); border-radius: 5px; background: var(--mat); aspect-ratio: 16 / 10; overflow: hidden; }
.job .frame img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; border-radius: 3px; }
/* The open job's picture is already in the middle, large: the card does not show it twice. */
.job.on .frame { display: none; }
/* A card is read at a glance: its one line is written to fit and shown whole, never cut off. Everything else is in the open job. */
.job .next { display: block; margin: 8px 0 0; font: 400 14.5px/1.45 var(--sans); color: var(--ink2); overflow-wrap: anywhere; text-wrap: pretty; }
.jfoot { display: flex; align-items: baseline; gap: 8px; margin-top: 14px; font: 400 12.5px/1.4 var(--sans); color: var(--mute); }
.jfoot .w { margin-left: auto; font-variant-numeric: tabular-nums; }

/* Now: one line a job, no card around it. The project, a small dot that says where it stands when pointed at, then what is happening. */
.flines { display: flex; flex-direction: column; gap: 2px; }
:root[data-layout="front"] .job.line { margin: 0; padding: 12px 22px; background: none; border-radius: var(--card-radius); overflow: visible; }
.job.line:hover, .job.line.on { background: var(--card); }
.job.line.on { box-shadow: none; }
.ltop { display: flex; align-items: center; gap: 8px; min-width: 0; }
.job.line .jproject { font: 600 14px/1.35 var(--sans); color: var(--ink); overflow-wrap: anywhere; }
:root[data-layout="front"] .job.line .next { margin: 4px 0 0; padding: 0; font: 400 16px/1.45 var(--sans); color: var(--ink2); }
:root[data-layout="front"] .job.line.done .next { color: var(--mute); }
.ldot { display: inline-block; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--mute); cursor: help; }
.ldot[data-tone="moving"] { background: #3A8F5C; }
.ldot[data-tone="needs"] { background: var(--hot); }
.ldot[data-tone="done"] { background: color-mix(in srgb, var(--mute) 60%, transparent); }
/* A line that changed rises into place, alone: the old words are gone before the new ones arrive, so nothing overlaps. */
.swap-in { animation: line-in .32s ease-out both; }
@keyframes line-in { from { transform: translateY(40%); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .swap-in { animation: none; } :root[data-layout="front"] .jobs { transition: none; } }

/* For this chat: what the page already holds that matches the talk. Words first; a picture only when it is meant to be seen. */
.fterms { margin: -8px 0 20px; padding: 0 22px; font: 400 13px/1.4 var(--sans); color: var(--mute); }
.ccards { display: flex; flex-direction: column; gap: 12px; }
.fmade .ccards { margin: 0; padding: 0; list-style: none; gap: 16px; }
.ccard { display: flex; flex-direction: column; padding: 20px 22px 18px; border-radius: var(--card-radius); background: var(--card); color: var(--ink); text-decoration: none; transition: background-color .2s ease; }
a.ccard:hover { background: var(--sheet); }
.ccard .cframe { display: block; margin: 0 0 16px; padding: var(--mat-pad); border-radius: 5px; background: var(--mat); aspect-ratio: 16 / 10; overflow: hidden; }
.ccard .cframe img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 3px; }
.ccard .ctitle { font: 500 16px/1.35 var(--sans); letter-spacing: -0.01em; overflow-wrap: anywhere; text-wrap: pretty; }
.ccard .ctext { margin: 6px 0 0; font: 400 14px/1.45 var(--sans); color: var(--ink2); overflow-wrap: anywhere; }
.ccard .cby { margin: 16px 0 0; font: 400 12.5px/1.4 var(--sans); color: var(--mute); }
/* While Flyd looks: plain shimmering bars where cards will be; the cards then arrive one after another. */
.ccard.shimmer { gap: 10px; }
.ccard.shimmer span { display: block; height: 12px; border-radius: 6px; background: linear-gradient(90deg, var(--sheet) 25%, var(--paper) 50%, var(--sheet) 75%); background-size: 200% 100%; animation: shimmer 1.4s linear infinite; }
.ccard.shimmer span:first-child { width: 70%; height: 16px; }
.ccard.shimmer span:last-child { width: 40%; }
@keyframes shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.ccard.arrive { animation: card-in .36s ease-out both; animation-delay: calc(var(--i, 0) * 140ms); }
@keyframes card-in { from { transform: translateY(8px); opacity: 0; } to { transform: none; opacity: 1; } }
.fchat .fmore { margin-top: 12px; }
@media (prefers-reduced-motion: reduce) { .ccard.shimmer span, .ccard.arrive { animation: none; } }

/* The phone's one live line and the sheet's close: a phone's alone. */
.now-strip, .sheet-close { display: none; }
/* A decision's named answers sit on its card, under what it says, with room above them. */
.jobask { margin: 0 0 16px; border-radius: var(--card-radius); background: var(--card); transition: background-color .2s ease, box-shadow .2s ease; }
.jobask > .job { margin: 0; background: none; box-shadow: none; }
.jobask:hover, .jobask.on { background: var(--sheet); }
.jobask.on { box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent); }
.jpicks { display: flex; flex-wrap: wrap; gap: 8px; padding: 6px var(--card-pad) var(--card-pad); }
.jpick { min-height: 36px; padding: 8px 14px; border: 0; border-radius: 8px; background: none; box-shadow: inset 0 0 0 1px var(--line); font: 500 14px/1.3 var(--sans); color: var(--ink); cursor: pointer; max-width: 100%; overflow-wrap: anywhere; text-align: left; }
.jpick:hover { background: var(--well); }
.jpick.primary:not(:disabled), .jpick[aria-pressed="true"] { background: var(--ink); color: var(--sheet); box-shadow: none; }
.jpick:disabled { cursor: default; }
.jpick:disabled:not([aria-pressed="true"]) { opacity: .45; }
.jpick:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.jsent { margin: -6px 0 0; padding: 0 var(--card-pad) var(--card-pad); font: 400 13px/1.4 var(--sans); color: var(--mute); }

.job .m { display: flex; align-items: center; gap: 6px; margin-top: 18px; font: 400 12.5px/1.4 var(--sans); color: var(--mute); white-space: nowrap; min-width: 0; }
.job .m .s { color: var(--ink2); }
.job .m .p { min-width: 0; overflow-wrap: anywhere; }
.job .m .w { margin-left: auto; padding-left: 8px; font-variant-numeric: tabular-nums; }
.fnew { color: var(--hot); }
.job.done .t { font-weight: 400; color: var(--ink2); }

/* The active job's heading, on the paper like everything else in the middle. */
:root[data-layout="front"] .stage-head {
  display: block; position: fixed; z-index: 3; top: var(--top); left: var(--c-left); right: var(--c-right);
  padding: 26px var(--pad-x) 16px; background: var(--paper); transition: opacity .2s ease;
}
.crumb { display: flex; align-items: center; gap: 8px; margin: 0; font: 400 13px/1.4 var(--sans); color: var(--mute); white-space: nowrap; overflow: hidden; }
.crumb .s { color: var(--ink); }
:root[data-layout="front"]:not([data-job]) .crumb { display: none; }
.crumb:empty { display: none; }
/* Under the title, in plain words: where the job stands, where and when. */
.stage-sub { display: flex; align-items: center; gap: 8px; margin: 6px 0 0; font: 400 14px/1.4 var(--sans); color: var(--mute); overflow-wrap: anywhere; }
.stage-sub:empty, :root[data-layout="front"]:not([data-job]) .stage-sub { display: none; }
.stage-back {
  float: right; margin: -4px 0 0 16px; padding: 4px 0; border: 0; background: none; cursor: pointer;
  font: 400 13px/1.4 var(--sans); color: var(--mute);
}
.stage-back:hover, .stage-back:focus-visible { color: var(--ink); }
:root[data-layout="front"]:not([data-job]) .stage-back { display: none; }
/* The conversation has no pinned headline: an old first message is not what today is about. */
:root[data-layout="front"]:not([data-job]) .stage-head h1 { display: none; }
/* The day each stretch of the conversation was said, where the day changes. */
.day-sep { margin: 28px 0 14px; font: 500 13px/1.3 var(--sans); color: var(--mute); text-align: center; }
.msg.work.note.done-sum .work-note { color: var(--mute); }
.done-sum .work-more { margin-left: 8px; padding: 0; border: 0; background: none; cursor: pointer; font: inherit; color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.crumb-close { margin-left: auto; padding: 0; border: 0; background: none; cursor: pointer; font: inherit; color: var(--mute); }
.crumb-close:hover, .crumb-close:focus-visible { color: var(--ink); }
.crumb .p { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.stage-head h1 {
  margin: 8px 0 0; font: 500 22px/1.25 var(--sans); letter-spacing: -0.015em; color: var(--ink); text-wrap: balance;
  overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}

/* The conversation, straight on the paper. */
:root[data-layout="front"] main {
  max-width: none; margin: 0 var(--c-right) 0 var(--c-left) !important;
  padding: calc(var(--stage-head-h, 110px) + 6px) var(--pad-x) calc(var(--composer-h, 130px) + var(--gut) + 28px) !important;
  transition: opacity .2s ease;
}
:root[data-layout="front"] .msg.fresh { animation: choice-in 280ms ease both; }
/* The chat reads at a comfortable size: his words at body size, Flyd's a step under, both on a generous line. */
:root[data-layout="front"] .msg .body { font-size: 18px; }
:root[data-layout="front"] .msg.assistant { font-size: 17px; line-height: 1.55; }

:root[data-layout="front"] .empty { margin-top: 18vh; }
:root[data-layout="front"] .composer {
  left: var(--c-left); right: var(--c-right); bottom: 0; z-index: 4;
  padding: 14px var(--pad-x) calc(var(--gut) + 14px); border-radius: 0; background: var(--paper); font-size: 17px;
}
:root[data-layout="front"] .composer .row { max-width: none; margin: 0 !important; padding: 0; }
:root[data-layout="front"] .composer .field { margin-left: 0; padding: 7px 7px 7px 16px; border-radius: 12px; background: var(--sheet); align-items: center; box-shadow: 0 0 0 1px var(--line); }
:root[data-layout="front"] .composer .field:focus-within { box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 22%, transparent); }
/* Push-to-talk and the voice loader keep the box's accent fill on the front sheet too. */
:root[data-layout="front"] .composer:is(.listening, .transcribing, .voice-waiting) .field { background: color-mix(in srgb, var(--accent) 12%, var(--sheet)); }
:root[data-layout="front"] .composer #send { height: 32px; padding: 0 12px; border-radius: 8px; font: 600 12px/1 var(--mono); letter-spacing: 0.02em; color: var(--sheet); background: var(--ink); }
:root[data-layout="front"] .composer .about, :root[data-layout="front"] .composer .unread, :root[data-layout="front"] .composer .attachments { margin-left: 0; }
:root[data-layout="front"] .composer .hint { margin-top: 8px; padding-left: 2px; font-size: 11.5px; font-variant-numeric: tabular-nums; opacity: 0; transition: opacity .2s ease; }
:root[data-layout="front"] .composer:hover .hint, :root[data-layout="front"] .composer:focus-within .hint { opacity: 1; }
:root[data-layout="front"] .jump { right: calc(var(--c-right) + var(--pad-x)); bottom: calc(var(--composer-h, 130px) + var(--gut) + 12px); }

/* A job opens in place under its own message, which already names it: the head keeps only Close and Back. */
:root[data-layout="front"][data-job] .stage-head h1, :root[data-layout="front"][data-job] .stage-sub { display: none; }
/* Next: work not yet under way, one closed line with its count. */
:root[data-layout="front"] .fnext > summary { list-style: none; cursor: pointer; }
:root[data-layout="front"] .fnext > summary::-webkit-details-marker { display: none; }
:root[data-layout="front"] .fnext > summary:hover span:first-child, :root[data-layout="front"] .fnext > summary:focus-visible span:first-child { color: var(--ink); }
/* Earlier conversations: folded at the top of the timeline, one quiet line until opened. */
:root[data-layout="front"] .earlier { margin: 0 0 32px; }
:root[data-layout="front"] .earlier summary { width: fit-content; padding: 4px 0; font: 400 14px/1.4 var(--sans); color: var(--mute); cursor: pointer; list-style: none; }
:root[data-layout="front"] .earlier summary::-webkit-details-marker { display: none; }
:root[data-layout="front"] .earlier summary:hover, :root[data-layout="front"] .earlier summary:focus-visible { color: var(--ink); }
:root[data-layout="front"] .earlier[open] summary { margin-bottom: 12px; }
/* What needs him and what finished, told in the timeline as Flyd's own messages among his words. */
:root[data-layout="front"] .msg.work { max-width: 64ch; padding: 18px 20px 20px; border-radius: 12px; background: var(--sheet); box-shadow: 0 0 0 1px var(--line); }
:root[data-layout="front"] .msg.work { position: relative; }
:root[data-layout="front"] .msg.work .work-meta { padding-right: 48px; }
/* Close: one plain ✕ in the corner of every card, with a full-size hit area. */
.work-close { position: absolute; top: 10px; right: 10px; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--mute); font: 400 16px/1 var(--sans); cursor: pointer; transition: background-color 160ms ease-out, color 160ms ease-out; }
.work-close:hover { background: var(--well); color: var(--ink); }
.work-close:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
/* A reply typed on the card itself sits under its buttons, with room above it. */
.work-reply-box { margin-top: 20px; }
.work-reply-box .art-chat-reply { display: none; }
.msg.work:has(.work-reply-box .art-chat-field:not([hidden])) .work-reply { display: none; }
:root[data-layout="front"] .msg.work.note { padding: 0; border-radius: 0; background: none; box-shadow: none; }
.msg.work.note > .work-close { display: none; }
.work-note { margin: 0; font: 400 14px/1.5 var(--sans); color: var(--ink2); text-wrap: pretty; overflow-wrap: anywhere; }
.work-note-meta { display: flex; align-items: center; gap: 12px; margin: 4px 0 0; font: 400 12.5px/1.4 var(--sans); color: var(--mute); }
.work-note-meta :is(.work-reply, .work-board) { padding: 0; border: 0; background: none; font: inherit; color: var(--mute); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; transition: color 160ms ease-out; }
.work-note-meta :is(.work-reply, .work-board):hover { color: var(--ink); }
:root[data-layout="front"] .msg.work.needs { box-shadow: 0 0 0 1px color-mix(in srgb, var(--hot) 40%, var(--line)); }
.work-meta { display: flex; align-items: center; gap: 8px; margin: 0; font: 400 13px/1.4 var(--sans); color: var(--mute); }
.work-title { margin: 8px 0 0; font: 500 18px/1.35 var(--sans); color: var(--ink); text-wrap: pretty; overflow-wrap: anywhere; }
.work-line { margin: 8px 0 0; font: 400 16px/1.55 var(--sans); color: var(--ink2); text-wrap: pretty; overflow-wrap: anywhere; }
.work-shot { display: block; width: 100%; margin: 16px 0 0; padding: 0; border: 0; border-radius: 8px; overflow: hidden; background: var(--well); }
button.work-shot { cursor: pointer; }
.work-shot img { display: block; width: 100%; max-height: 320px; object-fit: cover; object-position: top; }
.work .jpicks { margin-top: 16px; }
.work-acts { display: flex; gap: 8px; margin-top: 20px; }
.work-acts button { height: 32px; padding: 0 12px; border: 0; border-radius: 8px; background: var(--well); color: var(--ink); font: 500 14px/1 var(--sans); cursor: pointer; }
.work-acts button:hover { background: var(--well-on); }
.work-acts button:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
/* One job, open: it unfolds under its own message, and the one message box stays under the conversation. */
.job-view:has(.jv-acts .jv-reply) .art-chat-reply { display: none; }
:root[data-layout="front"][data-job] .work .job-view {
  display: block; margin: 20px 0 0; padding: 20px 0 0; border-top: 1px solid var(--line);
  font: 400 17px/1.55 var(--sans); color: var(--ink);
}
.jv-lead { margin: 0 0 20px; max-width: 64ch; color: var(--ink2); overflow-wrap: anywhere; }
.jv-ask { margin: 0 0 16px; max-width: 40ch; font: 500 19px/1.35 var(--sans); }
.jv-digest { margin: 0 0 18px; display: grid; gap: 6px; max-width: 62ch; }
.jv-digest p { margin: 0; }
.jv-digest b { font-weight: 500; }
.jv-next { margin: 0 0 16px; max-width: 62ch; color: var(--ink2); }
.jv-next .own { color: var(--mute); }
.jv-time { margin-top: 22px; display: grid; gap: 4px; }
.jv-time-toggle { justify-self: start; margin: 0; padding: 4px 0; border: 0; background: none; font: 400 13px/1.4 var(--sans); color: var(--mute); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: color-mix(in srgb, var(--mute) 45%, transparent); cursor: pointer; }
.jv-time-toggle:hover { color: var(--ink2); }
.jv-time-toggle:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.jv-time-list { display: grid; gap: 2px; margin-top: 6px; }
.jv-time-list[hidden] { display: none; }
.jv-k { margin: 0 0 4px; font-size: 14px; color: var(--mute); }
.jv-thread { display: block; width: 100%; margin: 0; padding: 6px 0; border: 0; background: none; text-align: left; font: 400 15px/1.5 var(--sans); color: var(--ink2); white-space: normal; overflow-wrap: anywhere; overflow: visible; text-overflow: clip; }
button.jv-thread { cursor: pointer; }
.jv-files { margin: 14px 0 0; font-size: 14px; color: var(--mute); }
.jv-work { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 20px; }
.jv-work.one { grid-template-columns: minmax(0, 1fr); }
/* The whole picture, never a crop: a choice is made on what the work actually looks like. */
.jv-view { display: flex; align-items: center; justify-content: center; width: 100%; margin: 0; padding: 20px 24px; border: 0; border-radius: 12px; background: var(--mat); overflow: hidden; cursor: zoom-in; }
.jv-view img { display: block; max-width: 100%; max-height: min(64vh, 620px); width: auto; height: auto; border-radius: 5px; box-shadow: 0 2px 14px rgba(0, 0, 0, .12); transition: opacity .2s ease; }
.jv-view img.fade { opacity: 0; }
.jv-vers { display: flex; flex-direction: column; gap: 2px; }
.ver {
  display: grid; grid-template-columns: 14px 44px minmax(0, 1fr); gap: 12px; align-items: center; width: 100%; padding: 7px 8px;
  border: 0; border-radius: 9px; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; transition: background-color .2s ease;
}
.ver:hover { background: var(--well); }
.ver.on { background: var(--well-on); }
.ver .i { font-size: 14px; color: var(--mute); }
.ver .th { width: 44px; height: 34px; border-radius: 4px; background: var(--mat) center top / cover no-repeat; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .05); }
.ver .n { font-size: 15px; font-weight: 500; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The candidates a lab put up: every version, its desktop page large with its phone view beside it. */
.jv-candidates { display: grid; gap: 34px; margin: 4px 0 8px; }
.jv-candidate { margin: 0; }
.jv-candidate figcaption { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin: 0 0 12px; font: 500 16px/1.35 var(--sans); color: var(--ink); }
/* The picture on show, its name under it and a Reply that answers about that one picture. */
.jv-shot { min-width: 0; }
.jv-shot-foot { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 16px; }
.jv-shot-name { min-width: 0; font: 500 15px/1.3 var(--sans); color: var(--ink2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jv-reply { flex: none; }
.jv-pair { display: flex; align-items: flex-start; gap: 14px; }
.jv-pair .jv-view { flex: 1 1 auto; min-width: 0; padding: 12px; }
.jv-phone { flex: none; width: 104px; margin: 0; padding: 6px; border: 0; border-radius: 8px; background: var(--mat); cursor: zoom-in; }
.jv-phone img { display: block; width: 100%; height: auto; border-radius: 4px; box-shadow: 0 2px 14px rgba(0, 0, 0, .12); }
.jv-plain { padding: 24px 28px; border-radius: 12px; background: var(--well); }
.jv-plain .big { margin: 0; font: 500 21px/1.3 var(--sans); letter-spacing: -0.01em; max-width: 34ch; overflow-wrap: anywhere; }
.jv-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 24px; }
.fbtn {
  display: inline-flex; align-items: center; height: 32px; padding: 0 14px; border: 0; border-radius: 8px; background: none;
  box-shadow: inset 0 0 0 1px var(--line); color: var(--ink); font: 500 14px/1 var(--sans); text-decoration: none; cursor: pointer;
  white-space: nowrap; transition: background-color .2s ease;
}
.fbtn:hover { background: var(--well); }
.jv-talk { display: grid; gap: 14px; margin-top: 26px; }
.jv-msg { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 16px; }
.jv-msg .who { padding-top: 2px; font-size: 14px; line-height: 1.35; color: var(--mute); }
.jv-msg .who b { display: block; font-weight: 500; color: var(--ink); }
.jv-msg p { margin: 0; max-width: 64ch; color: var(--ink); overflow-wrap: anywhere; }
.job-view .scene-ask { max-width: none; margin-top: 34px; gap: 12px; }
.job-view > .art-chat { margin-top: 22px; }
.job-view .scene-ask .choices { display: flex; flex-wrap: wrap; gap: 8px; }
.job-view .choice-pick { min-height: 36px; padding: 8px 14px; border: 0; border-radius: 8px; background: none; box-shadow: inset 0 0 0 1px var(--line); font: 500 14px/1.3 var(--sans); color: var(--ink); max-width: 100%; }
.job-view .choice-pick:hover { background: var(--well); color: var(--ink); }
.job-view .choice-pick[aria-pressed="true"], .job-view .choice-pick[aria-pressed="true"]:hover { background: var(--ink); color: var(--sheet); box-shadow: none; }
.job-view .choice-pick.primary:not(:disabled), .job-view .choice-pick.primary:not(:disabled):hover { background: var(--ink); color: var(--sheet); box-shadow: none; }
.job-view .choice-pick.primary:not(:disabled) small, .job-view .choice-pick[aria-pressed="true"] small { color: color-mix(in srgb, var(--sheet) 70%, transparent); }
.job-view .art-decision { background: var(--card); }
.job-view .art-decision .choices { display: flex; flex-wrap: wrap; gap: 8px; }
.job-view .art-decision-input { background: var(--sheet); border-color: var(--line); color: var(--ink); }
.job-view .art-thread { gap: 14px; margin: 4px 0 6px; }
.job-view .art-msg { font-size: 18px; font-weight: 500; color: var(--ink2); }
.job-view .art-msg--you { font-weight: 400; color: var(--ink); }
/* In the job's own reading column his answer is the substance: full strength, no rule beside it. */
.job-view .art-msg--them { color: var(--ink); line-height: 1.55; }
.job-view .art-reply { margin: 2px 0 10px; }
.job-view .art-chat-field { padding: 6px 6px 6px 16px; border: 0; border-radius: 12px; background: var(--well); }
.job-view .art-chat-field:focus-within { background: var(--well-on); }
.job-view .art-chat-input { color: var(--ink); font-size: 16px; }
.job-view .art-chat-send { height: 32px; padding: 0 12px; border-radius: 8px; background: none; color: var(--ink2); font: 500 14px/1 var(--sans); }
.job-view .art-chat-send:not(:disabled):hover { background: var(--well-on); }
.job-view .art-chat-receipt.sent::before { color: var(--ink); }

/* The artefact column, as cards: each piece of work led by its picture on a mat, then its name and when. */
:root[data-layout="front"] .rail-hide { display: none; }
:root[data-layout="front"] .rail-pane { display: block; overflow: visible; }
:root[data-layout="front"] .rail .brief { padding: 0; border: 0; }
:root[data-layout="front"] .rail .brief > section, :root[data-layout="front"] .rail .brief > section + section { margin: 0 0 48px; }
:root[data-layout="front"] .rail #done { display: none; }
:root[data-layout="front"] .rail .brief-top { margin: 0; padding: 0 var(--card-pad) 26px; }
:root[data-layout="front"] .rail .brief-label { font: 500 13px/1.3 var(--sans); color: var(--mute); }
/* One card a row: the column is wide enough for a picture to be worth looking at, never a mosaic of thumbnails. */
:root[data-layout="front"] .rail .brief-list ul { gap: 16px; }
:root[data-layout="front"] .rail .brief-list .art-grid { grid-template-columns: minmax(0, 1fr); gap: 16px; }
:root[data-layout="front"] .rail .art-grid > .art-card:first-child { grid-column: auto; }
:root[data-layout="front"] :is(.rail, .jobs) .art-card, :root[data-layout="front"] .rail .brief-list li:not(.art-card) {
  display: flex; flex-direction: column; padding: var(--card-pad) var(--card-pad) 24px; border-radius: var(--card-radius);
  background: var(--card); overflow: hidden; transition: background-color .2s ease;
}
:root[data-layout="front"] :is(.rail, .jobs) .art-card:hover { background: var(--sheet); }
/* Its ✕ sits in the corner on the card's own colour, so it reads over a picture too; the title keeps clear of it. */
.art-card { position: relative; }
.art-card .work-close { background: var(--card); }
.art-card .work-close:hover { background: var(--well); }
.art-card:not(.art-pictured) .art-title { padding-right: 40px; }
:root[data-layout="front"] :is(.rail, .jobs) .art-pic { order: 0; margin: 0 0 20px; padding: var(--mat-pad); border-radius: 5px; background: var(--mat); aspect-ratio: 16 / 10; }
:root[data-layout="front"] :is(.rail, .jobs) .art-pic img { border-radius: 3px; }
/* A page is scaled to the mat, not cropped to it. */
:root[data-layout="front"] :is(.rail, .jobs) .art-frame { overflow: hidden; }
:root[data-layout="front"] :is(.rail, .jobs) .art-frame iframe { top: var(--mat-pad); left: var(--mat-pad); border-radius: 5px; background: #fff; }
:root[data-layout="front"] :is(.rail, .jobs) .art-card .art-title {
  order: 1; font: 500 17px/1.34 var(--sans); letter-spacing: -0.011em; color: var(--ink); text-wrap: pretty;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
}
/* Its name opens the piece too: a quiet link, not an underlined one. */
:root[data-layout="front"] :is(.rail, .jobs) .art-card .art-title { text-decoration: none; }
:root[data-layout="front"] :is(.rail, .jobs) .art-card .art-title:hover { color: var(--link); }
/* The card's kind sits under its name as a quiet word, never a label over it. */
:root[data-layout="front"] :is(.rail, .jobs) .art-kind { order: 2; margin: 10px 0 0; font: 400 12.5px/1.4 var(--sans); color: var(--mute); }

:root[data-layout="front"] .rail .art-plain { gap: 16px; margin-top: 0; }
:root[data-layout="front"] .rail .art-plain + .brief-top { margin-top: 32px; }
:root[data-layout="front"] .rail .art-grid + .art-plain { padding-top: 0; border-top: 0; }
:root[data-layout="front"] :is(.rail, .jobs) .art-steps { order: 3; }
:root[data-layout="front"] .rail .brief-line { font: 500 17px/1.34 var(--sans); letter-spacing: -0.011em; color: var(--ink); }
:root[data-layout="front"] .rail #notices .brief-line { font: 500 15px/1.4 var(--sans); letter-spacing: 0; }
:root[data-layout="front"] .rail .brief-outcome { order: 2; margin: 12px 0 0; font: 400 14.5px/1.45 var(--sans); color: var(--ink2); text-wrap: pretty; }
:root[data-layout="front"] .rail .brief-meta, :root[data-layout="front"] :is(.rail, .jobs) .art-meta { order: 4; margin: 18px 0 0; font: 400 12.5px/1.4 var(--sans); color: var(--mute); }
:root[data-layout="front"] .rail .brief-open { color: var(--ink2); }
/* The card itself opens the piece: no "open" under it. The one-line explanation stays. */
:root[data-layout="front"] :is(.rail, .jobs) .art-card .brief-open { display: none; }
:root[data-layout="front"] :is(.rail, .jobs) .art-card .art-meta { white-space: normal; align-items: baseline; }
:root[data-layout="front"] :is(.rail, .jobs) .art-card .art-line { white-space: normal; }
:root[data-layout="front"] :is(.rail, .jobs) .art-card .art-ago { font-variant-numeric: tabular-nums; }
:root[data-layout="front"] .rail .brief-more { margin: 22px 0 0; padding: 8px var(--card-pad); font: 500 13px/1.3 var(--sans); color: var(--mute); }
:root[data-layout="front"] .rail .brief-more:hover { color: var(--ink); }
/* News: a picture on a card, then the story, with air between the cards and inside them. */
:root[data-layout="front"] .rail .news .brief-outcome { margin: 0 var(--card-pad) 20px; font-size: 14.5px; line-height: 1.45; color: var(--ink2); text-wrap: pretty; }
:root[data-layout="front"] .rail .news .card-stories { display: grid; gap: 16px; margin: 0; padding: 0; list-style: none; }
:root[data-layout="front"] .rail .news .card-stories > li {
  position: relative; margin: 0; padding: var(--card-pad) var(--card-pad) 24px; border: 0; border-radius: var(--card-radius);
  background: var(--card); overflow: hidden; cursor: pointer;
}
:root[data-layout="front"] .rail .news .card-stories > li:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
:root[data-layout="front"] .rail .news .story-pic {
  display: block; height: 168px; margin: 0; overflow: hidden; position: relative; background: var(--mat); border-radius: 8px;
}
:root[data-layout="front"] .rail .news .card-story-media { display: block; }
:root[data-layout="front"] .rail .news .story-pic img { display: block; width: 100%; height: 100%; object-fit: cover; }
:root[data-layout="front"] .rail .news .story-image .story-pic { height: 260px; }
:root[data-layout="front"] .rail .news .story-preview video { display: block; width: 100%; height: 100%; object-fit: cover; }
:root[data-layout="front"] .rail .news .card-story-caption { margin: 14px 0 0; font: 400 12.5px/1.45 var(--sans); color: var(--mute); text-wrap: pretty; }
:root[data-layout="front"] .rail .news .card-story-caption + .card-story-line { margin-top: 8px; }
:root[data-layout="front"] .rail .news .story-mark { color: var(--ink); }
:root[data-layout="front"] .rail .news .card-stories > li > .story-stat {
  display: flex; align-items: flex-end; height: 168px; margin: 0; background: var(--mat); border-radius: 8px; overflow: hidden;
}
:root[data-layout="front"] .rail .news .card-stories > li > .story-stat b {
  margin: 0 0 -0.12em; font: 500 92px/0.8 var(--sans); letter-spacing: -0.05em; color: var(--ink);
}
:root[data-layout="front"] .rail .news .story-quote.card-story-head { margin-top: 0; font: 500 22px/1.3 var(--sans); letter-spacing: -0.02em; }
:root[data-layout="front"] .rail .news .story-quote p { margin: 0; }
:root[data-layout="front"] .rail .news .story-quote span { display: block; margin-top: 14px; font: 400 12px/1.3 var(--sans); letter-spacing: 0; color: var(--mute); }
:root[data-layout="front"] .rail .news .story-play {
  position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(22, 22, 21, .72);
}
:root[data-layout="front"] .rail .news .story-play::after {
  content: ""; position: absolute; left: 18px; top: 14px; border-style: solid; border-width: 9px 0 9px 14px; border-color: transparent transparent transparent #F7F6F3;
}
:root[data-layout="front"] .rail .news .card-stories + .brief-top { margin-top: 48px; }
:root[data-layout="front"] .rail .news .card-story-head {
  display: block; width: 100%; margin: 8px 0 0; padding: 0; border: 0; background: none; cursor: pointer; text-align: left;
  font: 500 18px/1.22 var(--sans); letter-spacing: -0.02em; color: var(--ink); text-decoration: none;
}
:root[data-layout="front"] .rail .news .card-story-head:hover { color: var(--ink); }
/* No picture: the headline is the picture. */
:root[data-layout="front"] .rail .news .story-bare .card-story-head { margin-top: 10px; font: 500 30px/1.1 var(--sans); letter-spacing: -0.03em; text-wrap: balance; }
:root[data-layout="front"] .rail .news .card-story-line { margin: 12px 0 0; font: 400 14.5px/1.45 var(--sans); color: var(--ink2); text-wrap: pretty; }
:root[data-layout="front"] .rail .news .card-story-src {
  display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 14px 0 0; font: 400 12px/1.2 var(--sans); letter-spacing: 0; text-transform: none; color: var(--mute);
}
:root[data-layout="front"] .rail .news .story-fav { width: 13px; height: 13px; flex: none; display: inline-flex; }
:root[data-layout="front"] .rail .news .story-fav img, :root[data-layout="front"] .rail .news .story-mono {
  width: 13px; height: 13px; border-radius: 2px; display: block; object-fit: cover;
}
:root[data-layout="front"] .rail .news .story-mono { background: var(--ink); color: var(--paper); font: 600 8px/13px var(--sans); text-align: center; }
:root[data-layout="front"] .rail .news .story-go { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; color: var(--ink); }
:root[data-layout="front"] .rail .news .story-save, :root[data-layout="front"] .rail .news .story-ask {
  border: 0; background: none; padding: 0; font: 500 12.5px/1 var(--sans); color: var(--ink); text-decoration: none; cursor: pointer; text-transform: capitalize;
}
:root[data-layout="front"] .rail .news .story-rate button { text-transform: capitalize; }
:root[data-layout="front"] .rail .news .story-taste { display: flex; align-items: center; gap: 6px; margin: 12px 0 0; font: 400 12px/1 var(--sans); color: var(--mute); }
:root[data-layout="front"] .rail .news .story-rate { display: inline-flex; align-items: center; gap: 2px; margin: 0; }
:root[data-layout="front"] .rail .news .story-rate button { padding: 6px 8px; border-radius: 0; font: 400 12px/1 var(--sans); color: var(--mute); }
:root[data-layout="front"] .rail .news .story-go,
:root[data-layout="front"] .rail .news .story-taste,
:root[data-layout="front"] .rail .news .story-rate,
:root[data-layout="front"] .rail .news .story-save,
:root[data-layout="front"] .rail .news .story-ask,
:root[data-layout="front"] .rail .news .story-rate button { position: relative; z-index: 1; }
.article-back { margin-left: 12px; font: 500 13px/1 var(--sans); color: var(--ink2, var(--muted)); text-decoration: none; white-space: nowrap; }
.article-back[hidden] { display: none; }
.article-back:hover { color: var(--ink, var(--fg)); }
.article-starters { max-width: 40em; margin: 12vh auto 0; padding: 0 8px; }
.article-starters[hidden] { display: none; }
.article-starters p { margin: 0 0 12px; font: 400 14px/1.4 var(--sans); color: var(--mute, var(--muted)); }
.article-starters button { display: block; margin: 0 0 10px; padding: 0; border: 0; background: none; cursor: pointer; font: 500 18px/1.35 var(--sans); color: var(--ink, var(--fg)); text-align: left; }
.article-starters button:hover { color: var(--hot, var(--accent)); }
.composer .article-confirm { max-width: calc(36em * 1.25); margin: 0 auto 10px; padding: 0 1.875em; }
.composer .article-confirm[hidden] { display: none; }
.composer .article-confirm p { margin: 0 0 8px; font: 400 15px/1.4 var(--sans); color: var(--ink2, var(--fg)); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 35vh; overflow-y: auto; }
.composer .article-confirm button { margin: 0 14px 0 0; padding: 0; border: 0; background: none; cursor: pointer; font: 500 14px/1 var(--sans); color: var(--ink, var(--fg)); }
.history-article { display: inline-block; margin: 0 0 4px 8px; font: 400 12px/1.3 var(--sans); color: var(--mute, var(--muted)); text-decoration: none; }
.history-article:hover { color: var(--ink, var(--fg)); }

/* Past conversations, under the jobs: a quiet list. */
.earlier:has(> .history[hidden]) { display: none; }
.jobs .history { display: block; max-height: none; padding: 0; border: 0; overflow: visible; }
.jobs .history[hidden] { display: none; }
.jobs .history-top { display: none; }
.jobs .history-group summary { padding: 10px 4px; font: 400 14px/1.3 var(--sans); color: var(--ink2); }
.jobs .history-items { padding: 0 0 6px 4px; }
.jobs .history-item { padding: 9px 4px; font-size: 14px; color: var(--ink2); }
.jobs .history-item:hover { color: var(--ink); }
.jobs .history-item-age { font-size: 12.5px; }

/* Narrower: the column gives up width with the window; the cards keep their shape. */
@media (max-width: 1100px) {
  :root[data-layout="front"] { --gut: 28px; --card-pad: 24px; --mat-pad: 9px; }
}
/* A phone: one column. Jobs and artefacts run as strips of cards above the conversation. */
/* An iPad and a phone: the top line keeps its size over two rows, the wordmark and the day above, the tabs and controls below. */
@media (max-width: 1100px) {
  :root[data-layout="front"] { --head-h: 100px; }
  :root[data-layout="front"] header { flex-wrap: wrap; align-content: center; row-gap: 0; }
  :root[data-layout="front"] header::after { content: ""; order: 2; flex-basis: 100%; height: 0; margin-top: 14px; }
  :root[data-layout="front"] .centre-tabs, :root[data-layout="front"] header .controls { order: 3; }
  :root[data-layout="front"] header .centre-tabs { margin-left: 0; }
}
@media (min-width: 761px) and (max-width: 1100px) {
  :root[data-layout="front"] .rtabs { gap: 12px; padding-left: 12px; }
}
@media (max-width: 760px) {
  :root[data-layout="front"] { --gut: 20px; --c-left: 0px; --c-right: 0px; --pad-x: var(--gut); --card-pad: 18px; --mat-pad: 8px; }
  /* No tabs on a phone: jobs and artefacts both run as strips above the conversation. */
  :root[data-layout="front"] .rtabs { display: none; }
  :root[data-layout="front"][data-rtab] .rail:not([hidden]) { display: block !important; }
  :root[data-layout="front"] body { font-size: 18px; background: var(--paper); }
  :root[data-layout="front"] header { padding: 0 var(--gut); }
  :root[data-layout="front"] header .controls { flex: none; margin-left: auto; order: 1; }
  :root[data-layout="front"] header .controls { gap: 0; }
  :root[data-layout="front"] .front-date { display: none; }
  :root[data-layout="front"] .rail { position: static; width: auto; overflow: visible; padding: 0; }
  :root[data-layout="front"] .rail { display: block; margin-bottom: 24px; }
  :root[data-layout="front"] .rail .news .story-pic,
  :root[data-layout="front"] .rail .news .card-stories > li > .story-stat { height: 188px; }
  :root[data-layout="front"] .rail .news .story-image .story-pic { height: 240px; }
  :root[data-layout="front"] .rail[hidden] { display: none; }
  :root[data-layout="front"] .rail .artefacts { scroll-margin-top: calc(var(--head-h) + 12px); }
  /* The artefacts run as a strip of cards, like the jobs. */
  :root[data-layout="front"] .rail .brief-list .art-grid { display: flex; gap: 10px; margin: 0 calc(var(--gut) * -1); padding: 0 var(--gut); overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; scroll-padding: 0 var(--gut); }
  :root[data-layout="front"] .rail .art-grid::-webkit-scrollbar { display: none; }
  :root[data-layout="front"] .rail .art-grid > .art-card { flex: 0 0 220px; width: 220px; scroll-snap-align: start; }
  .fgroup { margin: 0 0 26px; }
  .fstrip { display: flex; align-items: stretch; gap: 10px; margin: 0 calc(var(--gut) * -1); padding: 0 var(--gut); overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; scroll-padding: 0 var(--gut); }
  .jobs .history { max-height: 232px; overflow-y: auto; }
  .fstrip::-webkit-scrollbar { display: none; }
  .fstrip > * { flex: 0 0 248px; width: 248px; min-width: 0; margin: 0; scroll-snap-align: start; }
  /* The sidebar folds into one live line under the top line; a tap opens it as a sheet from the bottom. */
  :root[data-layout="front"][data-rtab="jobs"] .now-strip:not([hidden]) {
    display: flex; align-items: center; gap: 10px; width: calc(100% - var(--gut) * 2); margin: 8px var(--gut) 4px; padding: 12px 14px;
    border: 0; border-radius: 12px; background: var(--card); color: var(--ink); font: 400 15px/1.4 var(--sans); text-align: left; cursor: pointer;
  }
  .now-strip-text { flex: 1; min-width: 0; color: var(--ink2); overflow-wrap: anywhere; }
  .now-strip-more { flex: none; color: var(--mute); font-size: 13px; }
  :root[data-layout="front"][data-rtab="jobs"] .jobs {
    display: block !important; position: fixed !important; left: 0; right: 0; bottom: 0; top: calc(var(--head-h) + 8px); z-index: 6; width: auto;
    overflow-y: auto !important; padding: 16px var(--gut) 40px !important; border-radius: 18px 18px 0 0; background: var(--paper);
    box-shadow: 0 -10px 40px rgba(0, 0, 0, .15); transform: translateY(105%); transition: transform .35s cubic-bezier(.2, .9, .3, 1); animation: none;
  }
  :root[data-layout="front"][data-sheet] .jobs { transform: none; }
  :root[data-layout="front"] .sheet-close { display: block; margin: 0 0 24px auto; padding: 8px 2px; border: 0; background: none; font: 500 15px/1.3 var(--sans); color: var(--ink); cursor: pointer; }
  :root[data-layout="front"] .job.line { padding: 12px 6px; }
  .fterms { padding: 0 6px; }
  .fhead, .fempty, .fmore { padding-left: 0; padding-right: 0; }
  :root[data-layout="front"] .rail { padding: 0 var(--gut) !important; }
  :root[data-layout="front"] .stage-head { position: static; padding: 18px var(--gut) 0; margin: 4px 0 0; }
  .stage-head h1 { font-size: 22px; }
  :root[data-layout="front"] main { margin: 0 !important; padding: 8px var(--gut) calc(var(--composer-h, 130px) + 24px) !important; min-height: 60vh; }
  :root[data-layout="front"][data-job] .job-view { margin: 0; padding: 14px var(--gut) 40px; }
  :root[data-layout="front"] .composer { left: 0; right: 0; bottom: 0; padding: 10px var(--gut) calc(12px + env(safe-area-inset-bottom)); border-radius: 0; }
  :root[data-layout="front"] .jump { right: var(--gut); }
  .jv-work { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .jv-pair { gap: 10px; }
  .jv-phone { width: 84px; padding: 4px; }
  .jv-candidates { gap: 26px; }
  .jv-view { padding: 12px 14px; }
  .jv-vers { flex-direction: row; overflow-x: auto; gap: 6px; }
  .ver { grid-template-columns: 44px; width: auto; flex: none; padding: 6px; }
  .ver .i, .ver .n { display: none; }
  .jv-msg { grid-template-columns: minmax(0, 1fr); gap: 2px; }
}
`;

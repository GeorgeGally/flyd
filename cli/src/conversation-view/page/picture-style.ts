/**
 * The front page's frame and the Picture desk inside it. A slim rail of places down the left (an icon with its
 * name under it), the conversation in a column of about a third beside it, and a right pane of about two thirds
 * that switches between Preview (what was made) and Canvas (the live work). The Canvas is the Picture desk: one
 * line of how things stand, the running work as big framed pictures headed by what each job just did, then his calls, then what finished.
 * The only motion is the breathing dot on running work and its ticking time. No bar is pinned to the bottom.
 * Comes last in the page's style, so it wins over the top line and column rules it replaces.
 */
export const PICTURE_STYLE = `
.irail { display: none; }
:root[data-layout="front"] { --irail-w: 76px; --c-left: calc(var(--irail-w) + var(--gut)); }
/* Beside the rail: the Preview/Canvas pane takes two thirds, the conversation a third on the right edge, with a measure the column can hold. */
@media (min-width: 761px) {
  :root[data-layout="front"] {
    --arts-w: calc((100vw - var(--irail-w)) * 2 / 3 - var(--gut)); --pad-x: clamp(12px, 1.6vw, 28px);
    --arts-left: calc(var(--irail-w) + var(--gut)); --c-left: calc(var(--arts-left) + var(--arts-w)); --c-right: var(--gut);
  }
  :root[data-layout="front"] :is(.jobs, .rail) { container-type: inline-size; }
  :root[data-layout="front"] :is(.rtabs, .jobs, .rail, .threads) { right: auto; left: var(--arts-left); }
  /* News and System use the whole width beside the rail: no narrow column pushed to one side. */
  :root[data-layout="front"][data-centre="news"]:not([data-job]) { --pad-x: max(clamp(32px, 4vw, 64px), calc((100vw - var(--irail-w) - 1280px) / 2)); }
  /* The stories scroll with the page, like any page, and end clear of the message box under them. */
  :root[data-layout="front"][data-centre="news"]:not([data-job]) .news-page {
    position: static; margin: 0 var(--gut) 0 var(--arts-left); padding: 24px var(--pad-x) calc(var(--composer-h, 130px) + 32px);
    overflow: visible; -webkit-mask-image: none; mask-image: none;
  }
  /* Scrolled stories fade out under the top line too, never cut by its edge. */
  :root[data-layout="front"][data-centre="news"]:not([data-job]) header::before {
    content: ""; position: absolute; left: 0; right: 0; top: 100%; height: 24px; pointer-events: none;
    background: linear-gradient(to bottom, var(--paper), color-mix(in srgb, var(--paper) 0%, transparent));
  }
  /* The message box sits under the stories at their full width, the stories fading out behind it. */
  :root[data-layout="front"][data-centre="news"]:not([data-job]) .composer {
    left: var(--arts-left); right: var(--gut); padding-top: 36px;
    background: linear-gradient(to bottom, color-mix(in srgb, var(--paper) 0%, transparent), var(--paper) 30px);
  }
  :root[data-layout="front"][data-centre="news"]:not([data-job]) .news-side { display: none !important; }
  /* The weather is one calm strip above the stories. */
  :root[data-layout="front"][data-centre="news"]:not([data-job]) .news-side-phone { display: block; margin: 0 0 48px; }
  :root[data-layout="front"][data-centre="news"]:not([data-job]) .news-side-phone:empty { display: none; }
  .news-side-phone .wxcard { display: flex; align-items: center; flex-wrap: wrap; gap: 20px 48px; margin: 0; padding: 20px 28px; }
  .news-side-phone .wxcard .wx-top { flex-direction: column; align-items: flex-start; gap: 4px; margin: 0; }
  .news-side-phone .wxcard .wx-now { margin: 0; gap: 8px; }
  .news-side-phone .wxcard .wx-deg { font-size: 52px; }
  .news-side-phone .wxcard .wx-ic.big { width: 44px; height: 44px; margin-left: 0; }
  .news-side-phone .wxcard .wx-days { flex: 1 1 420px; margin: 0; }
  /* The picked day's hours run under the week, in the same type as the days. */
  /* Six columns always (a day never shows more), so this evening's last hour or two start at the left, not alone in the middle. */
  .news-side-phone .wxcard .wx-hours { flex: 1 1 100%; margin: 0; padding: 20px 0 0; grid-template-columns: repeat(6, minmax(0, 1fr)) !important; }
  .news-side-phone .wxcard .wx-hours .wx-ic { width: 26px; height: 26px; }
  .news-side-phone .wxcard .wx-hours time { font-size: 13px; }
  /* System: the machines take the wide column, the tools, models and usage the narrower one beside them. */
  :root[data-layout="front"][data-centre="machines"]:not([data-job]) .mach-fleet { left: var(--arts-left); right: auto; width: calc((100vw - var(--irail-w) - 2 * var(--gut)) * .6); }
  :root[data-layout="front"][data-centre="machines"]:not([data-job]) .mach-tools { left: auto; right: var(--gut); width: calc((100vw - var(--irail-w) - 2 * var(--gut)) * .34); padding-left: 0; }
}
/* Wide enough for one line: place and now on the left, the week with the picked day's hours under it beside them. */
@media (min-width: 1180px) {
  .news-side-phone .wxcard { display: grid; grid-template-columns: auto auto minmax(0, 1fr); column-gap: 48px; row-gap: 0; }
  .news-side-phone .wxcard :is(.wx-top, .wx-now) { grid-row: 1 / span 2; align-self: center; }
  .news-side-phone .wxcard :is(.wx-days, .wx-hours) { grid-column: 3; }
  .news-side-phone .wxcard .wx-hours { margin-top: 20px; }
}

/* The rail: places at the top, his own controls at the foot. */
:root[data-layout="front"] .irail {
  display: flex; flex-direction: column; justify-content: space-between; position: fixed; z-index: 7; top: 0; left: 0; bottom: 0;
  width: var(--irail-w); padding: 14px 0 20px; background: var(--paper);
}
.irail-places, .irail-tools { display: flex; flex-direction: column; align-items: center; gap: 4px; }
:root[data-layout="front"] .irail :is(.ctab, .rtab, button, .irail-link) {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 5px; width: 64px; height: auto; padding: 10px 0 9px;
  border: 0; border-radius: 10px; background: none; color: var(--mute); font: 500 11px/1.2 var(--sans); letter-spacing: 0;
  text-decoration: none; text-transform: none; cursor: pointer; transition: color .2s ease, background-color .2s ease;
}
:root[data-layout="front"] .irail :is(.ctab, .rtab, button, .irail-link):hover { color: var(--ink); }
:root[data-layout="front"] .irail :is(.ctab[aria-pressed="true"], .rtab[aria-pressed="true"], #tv-flip[aria-checked="true"], #prefs-open[aria-expanded="true"]) { color: var(--ink); background: var(--card); }
:root[data-layout="front"] .irail :is(.ctab, .rtab, button, .irail-link):focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.irail-icon { display: block; flex: none; }
.irail-name { display: block; max-width: 100%; white-space: nowrap; }
:root[data-layout="front"] .irail :is(.news-dot, .thread-dot) { position: absolute; top: 8px; right: 15px; margin: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--hot); }
:root[data-layout="front"] .irail :is(.news-dot, .thread-dot)[hidden] { display: none; }
:root[data-layout="front"] .irail #left-open { display: none !important; }

/* The top line starts beside the rail and holds only who, the day and what is open. */
:root[data-layout="front"] header { margin-left: var(--irail-w); padding-left: var(--gut); }
/* Full-page views start beside the rail, so its places and the Artefacts switch stay in reach. */
:root[data-layout="front"] .tv,
:root[data-layout="front"][data-centre="week"]:not([data-job]) .week-page { left: var(--irail-w); }

/* The right pane's two tabs, and the live mark when work is running. */
.rlive { display: inline-flex; align-items: center; gap: 6px; margin-left: -4px; font: 500 13px/1 var(--sans); color: #3A8F5C; }
.rlive[hidden] { display: none; }
.rlive i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }

/* The Picture desk, on the Canvas. */
.pd-head { margin: 6px 0 36px; padding: 0 var(--card-pad); font: 600 30px/1.15 var(--sans); letter-spacing: -0.02em; color: var(--ink); text-wrap: balance; }
/* Pictures take the pane's width; work with no picture yet sits two to a row, so his calls stay near. */
.pd-running { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 0 0 56px; }
.pd-run:not(.text) { grid-column: 1 / -1; }
.pd-run.text .pd-did { padding-top: 18px; font-size: 16px; line-height: 1.4; font-weight: 500; }
:root[data-layout="front"] .job.pd-run { display: flex; flex-direction: column; justify-content: flex-start; margin: 0; }
.pd-frame { display: block; margin: 22px 22px 0; padding: var(--mat-pad); border-radius: 5px; background: var(--mat); aspect-ratio: 16 / 10; overflow: hidden; }
.pd-frame img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; border-radius: 3px; }
.pd-did { display: block; padding: 20px 22px 0; font: 500 19px/1.35 var(--sans); letter-spacing: -0.01em; color: var(--ink); overflow-wrap: anywhere; text-wrap: pretty; }
.pd-run .jfoot { margin-top: auto; padding-top: 16px; }
/* The newest stories have News and the Preview; the Canvas opens on the live work. */
:root[data-layout="front"] .jobs .fresh-news { display: none; }
.pd-run .jproject { color: var(--ink2); }
.pd-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #3A8F5C; animation: pd-breathe 2.4s ease-in-out infinite; }
@keyframes pd-breathe { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .pd-dot { animation: none; } }

/* The wide pane uses its room: pictures two or three to a row, text-only work, his calls and the Preview's artefacts in more. */
@container (min-width: 640px) {
  .pd-running { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .pd-run:not(.text) { grid-column: span 3; }
  .pd-run.text { grid-column: span 2; }
  .fgroup > .fstrip, .fmade .ccards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
  .fgroup > .fstrip > .job { margin: 0; }
  :root[data-layout="front"] .rail .brief-list .art-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container (min-width: 1000px) {
  .pd-running { grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .pd-run:not(.text) { grid-column: span 4; }
  .pd-run.text { grid-column: span 3; }
  .fgroup > .fstrip, .fmade .ccards { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  :root[data-layout="front"] .rail .brief-list .art-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

/* A tablet: one top line again, now that the places live on the rail. */
@media (min-width: 761px) and (max-width: 1100px) {
  :root[data-layout="front"] { --head-h: 56px; --irail-w: 68px; }
  :root[data-layout="front"] header { flex-wrap: nowrap; }
  :root[data-layout="front"] header::after { display: none; }
  :root[data-layout="front"] .irail :is(.ctab, .rtab, button, .irail-link) { width: 60px; }
  .pd-head { font-size: 26px; }
}
/* A phone: the rail lies along the top under the wordmark, each place still named; the conversation is the page. */
@media (max-width: 760px) {
  :root[data-layout="front"] { --irail-w: 0px; --c-left: 0px; }
  :root[data-layout="front"] header { height: 52px; margin: 0 0 48px; padding-left: var(--gut); }
  :root[data-layout="front"] header::after { display: none; }
  :root[data-layout="front"] .irail {
    flex-direction: row; justify-content: flex-start; top: 52px; bottom: auto; right: 0; width: auto; height: 48px;
    padding: 0 calc(var(--gut) - 8px); overflow-x: auto; scrollbar-width: none;
  }
  .irail::-webkit-scrollbar { display: none; }
  .irail-places, .irail-tools { flex-direction: row; gap: 0; }
  :root[data-layout="front"] .irail :is(.ctab, .rtab, button, .irail-link) { flex-direction: row; gap: 6px; width: auto; padding: 8px 10px; font-size: 13px; }
  :root[data-layout="front"] .irail .irail-icon { width: 18px; height: 18px; }
  :root[data-layout="front"] .irail :is(.news-dot, .thread-dot) { top: 6px; right: 4px; }
  .pd-head { margin: 0 0 28px; padding: 0; font-size: 25px; }
  .pd-running { margin-bottom: 40px; }
  .pd-running { grid-template-columns: minmax(0, 1fr); }
}
`;

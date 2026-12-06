/**
 * The place tabs (on the left rail), the News page with its weather card, the job
 * cards (project and time along the top, the picture flush with the words, the
 * next step in real counts).
 * Comes last in the page's style, so it wins over the older front rules it
 * reshapes; the few layout properties those set with stronger selectors are
 * marked !important here.
 */
export const TODAY_STYLE = `
:root[data-layout="front"] { --text: #33312c; --chip: var(--line); }
:root[data-layout="front"][data-theme="dark"] { --text: var(--ink2); }
@keyframes fpulse { 50% { opacity: .25 } }
.fdot.pulse { animation: fpulse 2.4s ease-in-out infinite; }

/* The top line: the day in ink, then Today and News. */
.centre-tabs, .today-feed, .news-page, .news-side, .news-side-phone { display: none; }
:root[data-layout="front"] .front-date { color: var(--ink); font-size: 18px; }
:root[data-layout="front"]:not([data-theme="dark"]) .front-date { color: #000; }
:root[data-layout="front"] .centre-tabs { display: flex; gap: 18px; margin-left: 12px; }
.ctab { padding: 0; border: 0; background: none; cursor: pointer; font: 400 18px/1 var(--sans); color: var(--mute); transition: color .2s ease; }
.ctab:hover, .ctab[aria-pressed="true"] { color: var(--ink); }
.ctab[aria-pressed="true"] { font-weight: 500; }
.ctab:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; border-radius: 2px; }
:root[data-layout="front"] .empty { display: none !important; }

/* At rest the middle is Today or News, not an empty conversation. */
:root[data-layout="front"][data-centre="today"]:not([data-job]) main,
:root[data-layout="front"][data-centre="news"]:not([data-job]) main,
:root[data-layout="front"][data-centre="today"]:not([data-job]) .stage-head,
:root[data-layout="front"][data-centre="news"]:not([data-job]) .stage-head,
:root[data-layout="front"][data-centre="today"]:not([data-job]) .jump,
:root[data-layout="front"][data-centre="news"]:not([data-job]) .jump { display: none !important; }
:root[data-layout="front"][data-centre="today"]:not([data-job]) .today-feed,
:root[data-layout="front"][data-centre="news"]:not([data-job]) .news-page {
  display: block; position: fixed; z-index: 2; top: calc(var(--top) + 16px); bottom: var(--composer-h, 130px); left: var(--c-left); right: var(--c-right);
  padding: 0 var(--pad-x) 28px; overflow-y: auto; scrollbar-width: none; animation: column-in .24s ease both;
  -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - 28px), transparent);
}
.today-feed::-webkit-scrollbar, .news-page::-webkit-scrollbar, .news-side::-webkit-scrollbar { display: none; }

.feed-empty { grid-column: 1 / -1; margin: 0; font: 400 17px/1.42 var(--sans); color: var(--mute); }

/* News: the stories in two columns, the weather beside them. */
.news-status { margin: 0 0 16px; }
.news-status[hidden] { display: none; }
.news-status p { margin: 0; font: 400 15px/1.45 var(--sans); color: var(--mute); text-wrap: pretty; }
/* A feed trouble note is said calmly, in the page's quiet grey: only its small dot carries the signal colour. */
.news-status .news-status-warn { margin-top: 4px; font-size: 14px; color: var(--mute); }
.news-status .news-status-warn::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-right: 8px; border-radius: 50%; background: var(--hot); vertical-align: 2px; }
.news-status .news-status-warn[hidden] { display: none; }
.news-when { margin: 0 0 12px; font: 400 14px/1.4 var(--sans); color: var(--mute); }
.news-when[hidden] { display: none; }
.news-cols { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 56px 40px; align-items: start; }
.story { display: block; grid-column: span 4; margin: 0; min-width: 0; color: var(--ink); }
.story img { display: block; width: 100%; height: 200px; margin: 0 0 18px; border-radius: 6px; object-fit: cover; object-position: center; }
.story h2 { margin: 0; font: 700 22px/1.25 var(--sans); letter-spacing: -.014em; text-wrap: balance; }
.story h2 a { color: inherit; text-decoration: none; }
.story h2 a:hover { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
.story > p { margin: 10px 0 0; font: 400 16px/1.5 var(--sans); color: var(--text); text-wrap: pretty; }
.story > p.src { margin: 12px 0 0; font: 400 14px/1.4 var(--sans); color: var(--mute); }
/* The lead: the first story with a picture, large, with the next three stories stacked beside it. */
.story.lead { grid-column: 1 / span 7; grid-row: 1; }
.news-beside { grid-column: 8 / span 5; grid-row: 1; display: flex; flex-direction: column; gap: 48px; min-width: 0; }
/* The lead's headline comes before its picture, level with the stories beside it, so it is whole on the first screen. */
.story.lead { display: flex; flex-direction: column; align-items: flex-start; }
.story.lead > h2 { order: -1; margin-bottom: 24px; }
.story.lead img { height: clamp(220px, 22vw, 330px); margin-bottom: 0; }
.story.lead h2 { font-size: clamp(30px, 3vw, 42px); line-height: 1.12; letter-spacing: -.022em; }
.story.lead > p { margin-top: 16px; font-size: 19px; line-height: 1.5; }
.story.aside { width: 100%; }
.story.aside.pic { display: grid; grid-template-columns: 132px minmax(0, 1fr); column-gap: 22px; align-content: start; }
.story.aside.pic > img { grid-column: 1; grid-row: 1 / span 6; width: 132px; height: 132px; margin: 0; }
.story.aside.pic > :not(img) { grid-column: 2; }
.story.aside h2 { font-size: 19px; }
.story.aside > p { font-size: 15px; }
.story.aside.pic > .story-chat, .story.aside > .story-chat { justify-self: start; }
/* "Chat about this": a plain link under the source; the story he picked keeps it dark. */
.story .story-chat { display: inline-block; margin: 6px 0 0; padding: 0; border: 0; background: none; cursor: pointer; font: 500 14px/1.4 var(--sans); color: var(--mute); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; text-decoration-color: color-mix(in srgb, currentColor 40%, transparent); transition: color 140ms ease; }
.story .story-chat:hover, .story .story-chat[aria-pressed="true"] { color: var(--ink); }
.story .story-chat:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 2px; }
/* On News the box says what it talks about itself: no "To:" line over it, and room around it. */
:root[data-layout="front"][data-centre="news"]:not([data-job]) .composer .scope-line { display: none; }
:root[data-layout="front"][data-centre="news"]:not([data-job]) .composer { padding-top: 18px; }
:root[data-layout="front"][data-centre="news"]:not([data-job]) .composer .field { padding-top: 10px; padding-bottom: 10px; }
/* The box's words stay on one line, never wrapped down a narrow box. */
:root[data-layout="front"][data-centre="news"]:not([data-job]) .composer textarea:placeholder-shown { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* The story the box is about: its name in the box, removable. */
.composer .story-chip { display: inline-flex; flex: none; align-items: center; gap: 2px; max-width: 45%; min-width: 0; padding: 3px 3px 3px 10px; border-radius: 7px; background: var(--well-on, var(--tint)); font: 500 14px/1.3 var(--sans); color: var(--ink, var(--fg)); }
.composer .story-chip[hidden] { display: none; }
.composer .story-chip-name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.composer .story-chip button { flex: none; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 5px; background: none; cursor: pointer; font: 400 12px/22px var(--sans); letter-spacing: 0; text-transform: none; color: var(--mute, var(--muted)); transition: color 140ms ease, background 140ms ease; }
.composer .story-chip button:hover { color: var(--ink, var(--fg)); background: color-mix(in srgb, var(--ink, var(--fg)) 8%, transparent); }
.story .talk { margin-top: 18px; }
.story .talk:empty { display: none; }
.story .talk .q { padding: 20px 0 4px; font: 700 17px/1.42 var(--sans); color: var(--ink); }
.story .talk .a { font: 400 17px/1.42 var(--sans); color: var(--text); }
.story .talk .q p, .story .talk .a p { margin: 0 0 .6em; }
.story .talk .q p:last-child, .story .talk .a p:last-child { margin-bottom: 0; }
.story .talk .a.pending { color: var(--mute); }

:root[data-layout="front"][data-centre="news"]:not([data-job]) .news-side {
  display: block; position: fixed; z-index: 3; top: calc(var(--top) + 16px); bottom: 0; right: var(--gut); width: var(--arts-w);
  padding: 0 0 40px; overflow-y: auto; scrollbar-width: none; animation: column-in .24s ease both;
}
@media (min-width: 761px) {
  :root[data-layout="front"][data-centre="news"]:not([data-job]) :is(.rtabs, .jobs, .rail, .todos, .threads) { display: none !important; }
}
.wxcard { margin: 0 0 16px; padding: 16px 22px 24px; border-radius: 12px; background: var(--card); color: var(--ink); }
.wxcard .wx-top { display: flex; justify-content: space-between; align-items: center; margin: 0 0 18px; }
.wxcard .wx-place { font: 500 15px/1.3 var(--sans); }
.wxcard .wx-top time { font: 400 14px/1.3 var(--sans); color: var(--mute); font-variant-numeric: tabular-nums; }
.wxcard .wx-now { display: flex; align-items: center; gap: 14px; margin: 0 0 22px; }
.wxcard .wx-deg { font: 500 96px/1 var(--sans); letter-spacing: -.04em; font-variant-numeric: tabular-nums; }
.wxcard .wx-ic { display: block; width: 30px; height: 30px; }
.wxcard .wx-ic.big { width: 84px; height: 84px; margin-left: -6px; }
.wxcard .wx-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; margin: 0 -6px 16px; font: 400 15px/1.2 var(--sans); font-variant-numeric: tabular-nums; }
.wxcard button { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; padding: 8px 0; border: 0; border-radius: 8px; background: none; color: var(--ink); font: inherit; cursor: pointer; transition: background-color .2s ease; }
.wxcard button:hover { background: color-mix(in srgb, var(--chip) 55%, transparent); }
.wxcard button.on { background: var(--chip); }
.wxcard button:focus-visible { outline: 2px solid var(--ink); outline-offset: -2px; }
.wxcard .wx-days time { font-size: 13px; color: var(--mute); }
.wxcard .wx-days .on time { color: var(--ink); }
.wxcard .wx-days .wx-ic { width: 26px; height: 26px; }
.wxcard b { font-weight: 500; }
.wxcard .wx-days span { font-size: 14px; color: var(--mute); }
.wxcard .wx-hours { display: grid; gap: 2px; margin: 0 -6px; padding: 18px 0 0; border-top: 1px solid var(--chip); list-style: none; text-align: center; font: 400 15px/1.2 var(--sans); font-variant-numeric: tabular-nums; }
.wxcard .wx-hours li { display: flex; }
.wxcard .wx-hours button { flex: 1; gap: 5px; }
.wxcard .wx-hours time { font-size: 14px; color: var(--mute); }
.wxcard .wx-hours span { font-size: 14px; color: #3f7dbd; }

/* Job cards: the picture flush with the words, the next step, then the project and when in plain words at the foot. */
:root[data-layout="front"] .job { padding: 0; border-radius: 12px; overflow: hidden; }
.fhead { padding: 0 22px 20px; font: 400 14px/1.3 var(--sans); }
.jfoot { display: flex; align-items: center; gap: 9px; padding: 0 22px 18px; font: 400 14px/1.3 var(--sans); color: var(--mute); }
.jproject { min-width: 0; overflow-wrap: anywhere; }
.jfoot .w { flex: none; margin-left: auto; font-variant-numeric: tabular-nums; }
:root[data-layout="front"] .job .frame { height: 258px; margin: 22px 22px 0; padding: 0; border-radius: 0; background: none; aspect-ratio: auto; }
:root[data-layout="front"] .job .frame img { object-position: left top; border-radius: 0; }
:root[data-layout="front"] .job .next {
  margin: 0; padding: 20px 22px 14px; font: 400 17px/1.42 var(--sans); color: var(--text);
  white-space: normal; overflow: visible; display: block; -webkit-line-clamp: none; text-overflow: clip; text-wrap: pretty; overflow-wrap: anywhere;
}
:root[data-layout="front"] .job .next:has(+ .act) { padding-bottom: 0; }
.job .act { display: block; padding: 14px 22px 14px; font: 600 15px/1.35 var(--sans); color: var(--ink); }
.job .act .fdot { margin-right: 9px; vertical-align: 2px; }

@media (max-width: 1000px) {
  
  
  .news-cols { gap: 44px 32px; }
  .story { grid-column: span 6; }
  .news-beside { display: contents; }
  .story.lead { grid-column: 1 / -1; grid-row: auto; }
  .wxcard .wx-deg { font-size: 80px; }
  .wxcard .wx-ic.big { width: 70px; height: 70px; }
}

/* A phone: the wordmark, Today, News, Week and Machines, people and preferences. The column's tabs stay, one open at a time;
   Today's feed follows the jobs, and News puts the weather above the stories. */
@media (max-width: 760px) {
  :root[data-layout="front"] header { column-gap: 14px; }
  :root[data-layout="front"] .centre-tabs { gap: 14px; margin-left: 0; flex: 0 1 auto; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  :root[data-layout="front"] .centre-tabs::-webkit-scrollbar { display: none; }
  :root[data-layout="front"] .ctab { flex: none; }
  
  :root[data-layout="front"] .rtabs { display: flex !important; position: static; width: auto; height: 48px; padding: 0 var(--gut); background: none; }
  :root[data-layout="front"][data-rtab]:not([data-rtab="jobs"]) .jobs,
  :root[data-layout="front"][data-rtab]:not([data-rtab="arts"]) .rail:not([hidden]),
  :root[data-layout="front"][data-rtab]:not([data-rtab="arts"]) .rail,
  :root[data-layout="front"][data-rtab]:not([data-rtab="threads"]) .threads { display: none !important; }
  :root[data-layout="front"] .fstrip { display: block; margin: 0; padding: 0; overflow: visible; }
  :root[data-layout="front"] .fstrip > * { width: auto; margin: 0 0 16px; }
  :root[data-layout="front"] .fhead { padding: 0 6px 16px; }
  :root[data-layout="front"] .job .frame { height: 190px; }
  :root[data-layout="front"][data-centre="today"]:not([data-job]) .today-feed,
  :root[data-layout="front"][data-centre="news"]:not([data-job]) .news-page {
    position: static; padding: 4px var(--gut) calc(var(--composer-h, 130px) + 24px); overflow: visible; -webkit-mask-image: none; mask-image: none;
  }
  
  
  :root[data-layout="front"][data-rtab][data-centre="news"]:not([data-job]) :is(.rtabs, .jobs, .rail, .rail:not([hidden]), .todos, .threads, .news-side) { display: none !important; }
  :root[data-layout="front"][data-centre="news"] .news-side-phone { display: block; margin: 0 0 36px; }
  :root[data-layout="front"][data-centre="news"] .news-side-phone:empty { display: none; }
  .news-cols { display: block; }
  .news-beside { display: contents; }
  .story, .story.aside, .story.lead { margin: 0 0 48px; }
  .story.lead img { height: 240px; }
  .story.lead h2 { font-size: 30px; }
  .story.aside.pic { display: block; }
  .story.aside.pic > img { width: 100%; height: 200px; margin: 0 0 18px; }
  .story.aside h2 { font-size: 22px; }
  .story.aside > p { font-size: 16px; }
  .wxcard .wx-deg { font-size: 72px; }
  .wxcard .wx-ic.big { width: 62px; height: 62px; }
}
`;

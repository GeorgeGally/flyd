/**
 * The front page's own places: the slim rail of places on the left, the phone's one live line, the right pane's
 * two tabs (Preview: the page's artefact column #rail; Canvas: the live work, #jobs), the project threads, the Machines screen,
 * his own to-dos (drawn into Needs you), the open job's heading and the open job, and
 * the News page with its weather column, and the Week: eight days, hour by hour. The conversation itself (#stream and the message
 * box) is the page's own and sits in the middle, on the paper.
 */
import { LEFT_BUTTON } from "../left-column.js";

/** A line icon for the rail, drawn in the text colour. */
function icon(paths: string): string {
  return `<svg class="irail-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}
export const PLACE_ICONS = {
  talk: icon('<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z"/>'),
  news: icon('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 12.5h8M8 16h5"/>'),
  week: icon('<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>'),
  machines: icon('<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>'),
  projects: icon('<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5H10l2 2h6.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  people: icon('<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M15.5 6a3 3 0 0 1 0 5.5M17 14a5.5 5.5 0 0 1 3.5 5"/>'),
  artefacts: icon('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  work: icon('<path d="M12 4 3.5 8.5 12 13l8.5-4.5z"/><path d="M3.5 13 12 17.5l8.5-4.5"/>'),
  noticed: icon('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5h4"/>'),
  prefs: icon('<path d="M5 7h9M18 7h1M5 17h1M10 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
};
const name = (text: string): string => `<span class="irail-name">${text}</span>`;

/**
 * The slim rail down the left: every place on the page, an icon with its name under it. The middle's places
 * (.ctab), Projects in the right pane (.rtab), and the controls that used to sit in the top line keep their ids.
 */
export function railMarkup(workCanvas: boolean): string {
  return `<nav class="irail" id="irail" aria-label="Places">
  <div class="irail-places" id="centre-tabs" aria-label="The conversation, news, the week or machines"><button type="button" class="ctab" data-centre="talk" aria-pressed="true">${PLACE_ICONS.talk}${name("Chat")}</button><button type="button" class="ctab" data-centre="news" aria-pressed="false">${PLACE_ICONS.news}${name("News")}<span class="fdot news-dot" id="news-dot" hidden aria-label="new stories"></span></button><button type="button" class="ctab" data-centre="machines" aria-pressed="false">${PLACE_ICONS.machines}${name("System")}</button><button type="button" class="ctab" data-centre="week" aria-pressed="false">${PLACE_ICONS.week}${name("Week")}</button><button type="button" class="rtab" data-rtab="threads" aria-pressed="false">${PLACE_ICONS.projects}${name("Projects")}<span class="thread-dot" id="rtab-threads-dot" hidden aria-label="something unread"></span></button></div>
  <div class="irail-tools controls">${LEFT_BUTTON}${workCanvas ? `<a class="irail-link" href="/work">${PLACE_ICONS.work}${name("Work")}</a>` : ""}<a class="irail-link" href="/?open=people">${PLACE_ICONS.people}${name("People")}</a><button id="tv-flip" type="button" role="switch" aria-checked="false">${PLACE_ICONS.artefacts}${name("Artefacts")}</button><button id="prefs-open" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="prefs">${PLACE_ICONS.prefs}${name("Preferences")}</button></div>
</nav>`;
}

export const FRONT_HTML = `<nav class="rtabs" id="rtabs" aria-label="Right pane"><button type="button" class="rtab" data-rtab="arts" aria-pressed="false">Preview</button><button type="button" class="rtab" data-rtab="jobs" aria-pressed="false">Canvas<span class="fdot" id="rtab-dot" hidden aria-label="something needs you"></span></button><span class="rlive" id="rtab-live" hidden><i aria-hidden="true"></i>live</span></nav>
<button type="button" class="now-strip" id="now-strip" hidden><i class="ldot" id="now-strip-dot" aria-hidden="true"></i><span class="now-strip-text" id="now-strip-text"></span><span class="now-strip-more">Canvas</span></button>
<aside class="jobs" id="jobs" aria-label="Now"><button type="button" class="sheet-close" id="sheet-close">Close</button><div id="jobs-list"><section class="fresh-news" id="fresh-news-now" data-fresh hidden aria-label="Newest stories"></section><div id="jobs-top"></div><div id="jobs-made"></div><div id="jobs-rest"></div></div></aside>
<aside class="threads" id="threads" aria-label="Projects"></aside>
<section class="machines" id="machines" aria-label="Machines"><div class="mach-fleet"><div id="machines-list"></div><button type="button" class="machine-open" id="machine-open" hidden>Add a machine</button><form class="machine-form" id="machine-form" hidden autocomplete="off"><label>Name<input name="name" maxlength="60" placeholder="Studio" required></label><label>SSH host alias<input name="alias" maxlength="120" placeholder="studio" spellcheck="false" autocapitalize="off" required></label><p class="machine-hint">The name from your SSH config. Flyd uses your existing keys and never stores a password.</p><p class="machine-error" id="machine-error" role="alert"></p><div class="machine-acts"><button type="submit" class="fbtn">Add</button><button type="button" class="fbtn" id="machine-cancel">Cancel</button></div></form></div><aside class="mach-tools" id="machines-side" hidden aria-label="Tools, models and usage"><div id="machines-tools"></div><div id="machines-setup"></div></aside></section>
<div class="todos" id="todos" aria-label="Yours to do"><p class="todo-said" id="todo-said" role="status" hidden></p><div id="todo-lists"></div></div>
<div class="stage-head" id="stage-head"><button type="button" class="stage-back" id="stage-back">Back to the conversation</button><p class="crumb" id="stage-crumb"></p><h1 id="stage-title"></h1><p class="stage-sub" id="stage-sub"></p></div>
<section class="job-view" id="job-view" aria-label="The open job"></section>
<section class="news-page" id="news-page" aria-label="News"><div class="news-side-phone" id="news-side-phone"></div><div class="news-status" id="news-status" role="status" aria-live="polite" hidden><p class="news-status-line" id="news-status-line"></p><p class="news-status-warn" id="news-status-warn" hidden></p></div><p class="news-when" id="news-when" hidden></p><div class="news-cols" id="news-cols"></div></section>
<aside class="news-side" id="news-side" aria-label="Weather"></aside>
<section class="week-page" id="week-page" aria-label="The week"><div class="wk-top"><h1 class="wk-head">your week</h1><p class="wk-key" id="wk-key"></p></div><div class="wk-chart"><div class="wk-axis" aria-hidden="true"><span style="top:0%">00:00</span><span style="top:25%">06:00</span><span style="top:50%">12:00</span><span style="top:75%">18:00</span><span style="top:100%">00:00</span></div><div class="wk-days" id="wk-days"></div></div><section class="wk-tell" id="wk-tell" aria-live="polite"></section></section>`;

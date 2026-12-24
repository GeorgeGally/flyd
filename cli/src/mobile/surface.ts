// Approved phone design: textPx 19 is the base text at the iPhone's default
// Text Size (17 px), so the page sizes text in rem against that default and
// iOS Dynamic Type scales it. metaPx = max(15, textPx - 4).
const TEXT_REM = (19 / 17).toFixed(4) + "rem";
const META = `max(15px,${(15 / 17).toFixed(4)}rem)`;
const LIGHT = { ink: "#243b31", paper: "#f5f4ef", muted: "#5f6a5a", line: "#dcded4", bubble: "#e7e6dd", field: "#fffefb", spark: "#6b8139", warn: "#986035", danger: "#a04a32", scrim: "rgba(20,28,24,.28)" };
const DARK = { ink: "#e4e9dc", paper: "#111613", muted: "#8e998a", line: "#27302a", bubble: "#1f2a24", field: "#18201b", spark: "#b6c87a", warn: "#d59a66", danger: "#e08b74", scrim: "rgba(0,0,0,.5)" };
const vars = (palette: Record<string, string>): string => Object.entries(palette).map(([key, value]) => `--${key}:${value}`).join(";");
// The page paints its own colours before the stylesheet arrives, so a Home
// Screen open never shows a blank white frame, in light or dark.
export function pageHead(title: string, script: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="light dark"><meta name="theme-color" media="(prefers-color-scheme: light)" content="${LIGHT.paper}"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="${DARK.paper}"><meta name="apple-mobile-web-app-capable" content="yes"><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><style>:root{color-scheme:light dark;background:${LIGHT.paper};color:${LIGHT.ink}}@media(prefers-color-scheme:dark){:root{background:${DARK.paper};color:${DARK.ink}}}</style><link rel="stylesheet" href="/mobile.css"><script src="${script}" defer></script><title>${title}</title></head>`;
}
const HEAD = pageHead("Flyd", "/mobile.js");
const ARROW = `<svg class="arrow" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 15V3M4 8l5-5 5 5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const DOTS = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="4" cy="11" r="2" fill="currentColor"/><circle cx="11" cy="11" r="2" fill="currentColor"/><circle cx="18" cy="11" r="2" fill="currentColor"/></svg>`;
export const LOGIN_PAGE = `${HEAD}<body><main class="pair"><a class="brand" href="/">flyd<span class="spark">✳</span></a><h1>Your Flyd, anywhere.</h1><p>Enter the one-time pairing code from your Flyd host.</p><form id="login"><label for="code">Pairing code</label><input id="code" autocomplete="off" autocapitalize="none" spellcheck="false" required><button type="submit">Connect this phone</button></form><p id="notice" role="status" aria-live="polite"></p></main></body></html>`;
export const MOBILE_PAGE = `${HEAD}<body><div class="app"><header class="top"><a class="brand" href="/" aria-label="Flyd">flyd<span class="spark">✳</span></a><span class="dot" id="dot" role="img" aria-label="Connected"></span><button type="button" class="icon" id="menu-open" aria-label="Menu" aria-haspopup="dialog" aria-controls="menu" aria-expanded="false">${DOTS}</button></header><button type="button" class="news-line" id="news-open" hidden aria-haspopup="dialog" aria-controls="news">Today’s news · <span id="news-count"></span> <span aria-hidden="true">›</span></button><main id="thread"><div id="thread-content"><p class="hello" id="hello" hidden>What’s on your mind?</p><section id="results" aria-label="Your conversation with Flyd" aria-live="polite"></section><button type="button" class="copy" id="copy" hidden>Copy</button><section id="confirmation" hidden aria-label="Action awaiting approval"><p id="confirmation-prompt"></p><div class="choices"><button type="button" id="confirmation-allow">Allow</button><button type="button" class="quiet" id="confirmation-decline">Not now</button></div></section></div></main><footer><p id="voice-state" role="status"></p><form id="composer"><label class="sr" for="message">Ask Flyd</label><textarea id="message" rows="1" maxlength="12000" placeholder="Ask Flyd"></textarea><button type="button" id="voice-cancel" class="quiet" hidden>Cancel</button><button type="button" id="voice" class="quiet" aria-pressed="false" hidden>Speak</button><button type="submit" id="send" aria-label="Send message">${ARROW}<span class="retry-label">Retry</span></button></form><p id="notice" role="status" aria-live="polite"></p></footer></div><div class="sheet" id="menu" hidden role="dialog" aria-modal="true" aria-label="Menu"><div class="panel"><span class="grab" aria-hidden="true"></span><nav aria-label="Things Flyd can help with"><a class="item" href="/mail">Mail <i>↗</i></a><a class="item" href="/people">People <i>↗</i></a><button type="button" class="item" id="drive" data-prompt="Find my recent Google Drive files.">Drive</button><button type="button" class="item" id="menu-news" hidden>Today’s news <i id="menu-news-count"></i></button></nav><button type="button" class="item" id="alerts" hidden>Alerts on this phone</button><button type="button" class="item" id="alerts-words" hidden>Alert words: shown</button><p class="host" id="availability"></p><p class="host" id="install" hidden>Keep Flyd close: Share → Add to Home Screen → Open as Web App.</p><button type="button" class="item out" id="logout">Sign out</button></div></div><div class="sheet" id="news" hidden role="dialog" aria-modal="true" aria-label="Today’s news"><div class="panel"><span class="grab" aria-hidden="true"></span><div class="sheet-head"><h2>Today’s news</h2><span id="news-date"></span></div><ol id="news-items"></ol></div></div></body></html>`;
export const MOBILE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="42" fill="#243b31"/><g stroke="#d6e48e" stroke-width="12" stroke-linecap="round"><path d="M96 46v100M46 96h100M61 61l70 70M61 131l70-70"/></g></svg>`;
// Nothing on these pages animates or transitions: a message, sheet or state
// simply appears, so an iOS reload or a poll can never replay a fade.
export const MOBILE_STYLE = `
:root{${vars(LIGHT)};--t:${TEXT_REM};--m:${META};color-scheme:light dark;font-size:17px;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;color:var(--ink);background:var(--paper);-webkit-text-size-adjust:100%;-webkit-font-smoothing:antialiased;font-synthesis:none}
@media(prefers-color-scheme:dark){:root{${vars(DARK)}}}
/* iOS only: the root takes the iPhone's Text Size, and every rem follows it. */
@supports (font:-apple-system-body) and (-webkit-touch-callout:none){:root{font:-apple-system-body}}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink)}[hidden]{display:none!important}
a{color:inherit;text-decoration:none}button,a{-webkit-tap-highlight-color:transparent}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer;border:0;border-radius:22px;padding:0 20px;min-height:44px;background:var(--ink);color:var(--paper);font-size:var(--m)}
button:disabled{opacity:.4;cursor:default}
.quiet{background:none;color:var(--muted);padding:0 10px}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--spark);outline-offset:3px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
p{margin:0}

.top{flex:none;display:flex;align-items:center;gap:10px;min-height:52px;padding:calc(4px + env(safe-area-inset-top)) 8px 4px 20px}
.brand{font-size:22px;font-weight:650;letter-spacing:-1.2px;line-height:1;margin-right:auto}
.spark{color:var(--spark);margin-left:3px}
.dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--spark)}.dot.away{background:#a9aca2}
.icon{width:44px;height:44px;padding:0;border-radius:50%;background:none;color:var(--ink);display:grid;place-items:center}
.page-name{font-size:var(--m);color:var(--muted)}

.app{position:fixed;left:0;right:0;top:var(--app-top,0px);height:var(--app-height,100dvh);display:flex;flex-direction:column}
.news-line{flex:none;align-self:flex-start;margin:2px 20px 6px;min-height:38px;padding:0 14px;border:1px solid var(--line);border-radius:999px;background:none;color:var(--muted)}
.app main{flex:1;min-height:0;width:100%;max-width:720px;margin:0 auto;padding:0 20px 8px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column}
/* A short thread sits just above the message box and grows upward. */
#thread-content{margin-top:auto}
.hello{font-size:var(--t);color:var(--muted);margin:0 0 14px}
.me{width:fit-content;max-width:84%;margin:22px 0 12px auto;padding:10px 16px;border-radius:22px;background:var(--bubble);font-size:var(--t);line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere}
.meeting .me{width:auto;max-width:none;margin:28px 0 8px;padding:0;background:none;font-weight:600}
.state{font-size:var(--t);color:var(--muted);margin:0 0 10px}.state.unknown,.state.unconfirmed,.state.failed,.state.unsent{font-size:var(--m);color:var(--warn)}
.answer{font-size:var(--t);line-height:1.5;overflow-wrap:anywhere}
.answer p,.answer ul,.answer ol,.answer pre,.answer table,.answer blockquote{margin:0 0 .55em}.answer ul,.answer ol{padding-left:1.15em}
.answer h1,.answer h2,.answer h3,.answer h4{font-size:var(--t);font-weight:600;margin:.8em 0 .3em}
.answer a{text-decoration:underline;text-underline-offset:3px}
.answer code{font-size:.9em}.answer pre{white-space:pre-wrap;background:var(--bubble);padding:12px 14px;border-radius:12px;font-size:var(--m)}
.answer table{display:block;overflow:auto;border-collapse:collapse;font-size:var(--m)}.answer th,.answer td{padding:6px 8px;border:1px solid var(--line);overflow-wrap:normal;word-break:normal}
.answer img{max-width:100%}
.actions{display:flex;flex-wrap:wrap;column-gap:24px}.actions:empty{display:none}.actions .quiet{padding:0;font-size:var(--m)}
.copy{background:none;color:var(--muted);padding:0;border-radius:0}
#confirmation{margin:16px 0 6px;padding:16px;border:1px solid var(--line);border-radius:18px;background:var(--field)}
#confirmation p{font-size:var(--t);line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;max-height:35vh;overflow-y:auto}
.choices{display:flex;gap:8px;margin-top:12px}

.app footer{flex:none;width:100%;max-width:720px;margin:0 auto;padding:6px 14px calc(8px + env(safe-area-inset-bottom))}.keyboard-open footer{padding-bottom:8px}
#composer{display:flex;align-items:flex-end;gap:4px;min-height:54px;padding:6px 6px 6px 20px;border:1px solid var(--line);border-radius:28px;background:var(--field)}
#composer:focus-within{border-color:var(--spark)}
#message{flex:1;min-width:0;display:block;resize:none;border:0;outline:0;background:none;color:var(--ink);font-size:max(16px,var(--t));line-height:1.4;padding:8px 0;max-height:150px}
#message::placeholder{color:var(--muted);opacity:1}
#composer .quiet{min-height:40px}
#send{flex:none;width:40px;height:40px;min-height:40px;padding:0;border-radius:50%;display:grid;place-items:center}#send:not(.ready){opacity:.3}
#send .retry-label,#send.retry .arrow{display:none}#send.retry{width:auto;padding:0 14px;border-radius:20px}#send.retry .retry-label{display:inline}
#voice[aria-pressed=true]{color:var(--danger)}
#notice,#voice-state{font-size:var(--m);color:var(--muted);line-height:1.4;margin:6px 8px 0}#voice-state{margin:0 8px 6px}#notice:empty,#voice-state:empty{display:none}

.sheet{position:fixed;inset:0;z-index:10;display:flex;flex-direction:column;justify-content:flex-end;background:var(--scrim)}
.panel{width:100%;max-width:720px;max-height:85%;margin:0 auto;overflow-y:auto;overscroll-behavior:contain;padding:8px 22px calc(22px + env(safe-area-inset-bottom));border-radius:22px 22px 0 0;background:var(--paper)}
.grab{display:block;width:38px;height:5px;border-radius:3px;background:var(--line);margin:0 auto 10px}
.item{display:flex;width:100%;justify-content:space-between;align-items:center;min-height:54px;padding:0;border-radius:0;border-bottom:1px solid var(--line);background:none;color:var(--ink);font-size:var(--t);text-align:left}
.item i{font-style:normal;color:var(--muted)}
.host{font-size:var(--m);color:var(--muted);line-height:1.45;margin:14px 0 6px}
.out{color:var(--danger);border-bottom:0}
.sheet-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:4px 0 6px}.sheet-head h2{font-size:var(--t);font-weight:600;margin:0}.sheet-head span{font-size:var(--m);color:var(--muted)}
#news-items{list-style:none;margin:0;padding:0}#news-items li{border-top:1px solid var(--line);padding:14px 0}
#news-items a{font-size:var(--t);font-weight:500;line-height:1.35}
#news-items .why,#news-items .source,#news-items details{font-size:var(--m);color:var(--muted);line-height:1.45;margin:4px 0 0}
#news-items .source a{font-size:var(--m);font-weight:400;text-decoration:underline;text-underline-offset:3px}
#news-items summary{cursor:pointer;min-height:44px;display:flex;align-items:center}
.rate{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.rate button{min-height:40px;padding:0 14px;border:1px solid var(--line);border-radius:999px;background:none;color:var(--ink)}
.rate button[aria-pressed="true"]{background:var(--ink);color:var(--paper);border-color:var(--ink)}
.rate select{-webkit-appearance:none;appearance:none;font-size:max(16px,var(--m));min-height:40px;padding:0 34px 0 14px;border:1px solid var(--line);border-radius:999px;background:linear-gradient(45deg,transparent 50%,var(--muted) 50%) right 19px center/5px 5px no-repeat,linear-gradient(-45deg,transparent 50%,var(--muted) 50%) right 14px center/5px 5px no-repeat var(--field);color:var(--ink)}

.pair{max-width:460px;margin:0 auto;padding:calc(36px + env(safe-area-inset-top)) 24px 24px}
.pair h1{font-size:32px;font-weight:600;letter-spacing:-1px;line-height:1.15;margin:40px 0 12px}
.pair p{font-size:var(--t);color:var(--muted);line-height:1.45}
.pair label{display:block;font-size:var(--m);color:var(--muted);margin:32px 0 8px}
.pair input,.mail input,.mail select,.mail #body{display:block;width:100%;min-width:0;padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:var(--field);color:var(--ink);font-size:max(16px,var(--t))}
.mail input::placeholder{color:var(--muted);opacity:1}
.pair input{margin:0 0 16px}.pair button{width:100%;min-height:50px;border-radius:25px;font-size:var(--t)}
.pair #notice{margin:14px 0 0}

.mail main{max-width:720px;margin:0 auto;padding:0 20px 60px}
.mail-head{margin:6px 0 14px}
.mail label:not(.sr){display:block;font-size:var(--m);color:var(--muted);margin:18px 0 8px}
.mail-search{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px}.mail-search input{flex:1;min-width:120px}
.mail h2{font-size:var(--t);font-weight:600;margin:12px 0 6px}
.mail p{font-size:var(--m);color:var(--muted);line-height:1.45}
.mail #notice{margin:10px 0}
.mail-item{display:flex;flex-direction:column;gap:5px;width:100%;padding:16px 0;border-radius:0;border-bottom:1px solid var(--line);background:none;color:var(--ink);text-align:left}
.mail-item strong{font-size:var(--t);font-weight:500;overflow-wrap:anywhere}
.mail-sender,.mail-preview{font-size:var(--m);color:var(--muted);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mail-body,#review-text{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55;font:inherit;font-size:var(--t)}
.mail-actions{display:flex;justify-content:space-between;gap:12px;margin:18px 0}
.mail #body{max-height:none}.mail #receipts{margin-top:36px;font-size:var(--m);color:var(--muted)}
.person #back{padding-left:0}.person h2{margin:28px 0 6px}.person p{font-size:var(--t);color:var(--ink);line-height:1.5;overflow-wrap:anywhere;margin:0 0 12px}.person p.aside{font-size:var(--m);color:var(--muted)}
.mail summary{cursor:pointer;min-height:44px;display:flex;align-items:center}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;
export const MOBILE_SCRIPT = String.raw`
'use strict';
const $=id=>document.getElementById(id);let csrf='',pending=null,unconfirmed=[],poll,refreshing=false,canVoice=false,submitting=false,transcribing=false;
function notice(text){if($('notice').textContent!==text)$('notice').textContent=text}
const OFFLINE='Offline. Your message is still here.',SILENT='Flyd is not answering.';
function body(response){return response.json().catch(()=>{throw Error(SILENT)})}
async function call(path,data){let response;try{response=await fetch(path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json','x-flyd-view-token':csrf},body:data===undefined?undefined:JSON.stringify(data)})}catch{throw Object.assign(Error($('message')?.value.trim()?OFFLINE:'Offline.'),{offline:true})}const result=await body(response);if(response.status===401&&!$('login'))location.replace('/');if(!response.ok)throw Error(result.error||'Could not complete this request');return result}
if($('login')){$('login').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;try{await call('/auth/login',{code:$('code').value.trim()});$('code').value='';location.replace('/')}catch(e){notice(e.message)}finally{button.disabled=false}}}
else{
// Follow the newest message only while the reader is already near it.
const thread=$('thread');let pinned=true;
function toBottom(){pinned=true;thread.scrollTop=thread.scrollHeight}
function follow(){if(pinned)toBottom()}
thread.addEventListener('scroll',()=>{pinned=thread.scrollHeight-thread.scrollTop-thread.clientHeight<80},{passive:true});
if(window.ResizeObserver){const observer=new ResizeObserver(follow);observer.observe(thread);observer.observe($('thread-content'))}
// Bottom sheets: the menu and today's news. A tap on the dimmed page or Escape closes them.
function openSheet(id){closeSheets();$(id).hidden=false;if(id==='menu')$('menu-open').setAttribute('aria-expanded','true')}
function closeSheets(){for(const id of ['menu','news'])$(id).hidden=true;$('menu-open').setAttribute('aria-expanded','false')}
for(const id of ['menu','news'])$(id).addEventListener('click',e=>{if(e.target===e.currentTarget)closeSheets()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheets()});
$('menu-open').onclick=()=>openSheet('menu');$('news-open').onclick=()=>openSheet('news');$('menu-news').onclick=()=>openSheet('news');
// The Home Screen app is already installed, so only Safari shows how to add it.
$('install').hidden=!!(navigator.standalone||window.matchMedia?.('(display-mode: standalone)').matches);
const WORDS={sending:'Thinking…',accepted:'Queued',unconfirmed:'Unconfirmed',running:'Thinking…',succeeded:'',unknown:'Check before retrying',unsent:'Not sent yet. Tap Retry.',preparing:'Preparing…',ready:'',partial:'Partial briefing',failed:'Preparation failed',needs_connection:'Connect Calendar',needs_permission:'Permission needed'};
function setText(node,text){if(node.textContent!==text)node.textContent=text}
function setHidden(node,hidden){if(node.hidden!==hidden)node.hidden=hidden}
// Unsent words survive a visit to Mail or People, and a reload. Storage may be unavailable.
const KEEP='flyd.chat', DECISION_KEEP='flyd.decision.pending';
let decisionIntent=null, decisionChecking=false, decisionLastCheckedAt=0, decisionReceiptStatus='unknown';
try{
  const saved=JSON.parse(localStorage.getItem(DECISION_KEEP)||'null');
  if(saved&&typeof saved.offerKey==='string'&&typeof saved.actionId==='string'&&
     typeof saved.submissionId==='string'&&Number.isSafeInteger(saved.expectedRevision))decisionIntent=saved;
}catch{}
function clearDecisionIntent(){
  decisionIntent=null;decisionChecking=false;decisionLastCheckedAt=0;decisionReceiptStatus='unknown';
  try{localStorage.removeItem(DECISION_KEEP)}catch{}
}
function decisionIntentFor(row,option){
  if(decisionIntent){
    if(decisionIntent.offerKey===row.id&&decisionIntent.actionId===option.id&&decisionIntent.expectedRevision===row.revision)
      return decisionIntent;
    notice('A previous choice is unresolved. Review its status before choosing something else.');
    void reconcileDecision(true);
    return null;
  }
  decisionIntent={offerKey:row.id,actionId:option.id,expectedRevision:row.revision,
    submissionId:crypto.randomUUID(),at:Date.now()};
  decisionLastCheckedAt=0;decisionReceiptStatus='unknown';
  try{localStorage.setItem(DECISION_KEEP,JSON.stringify(decisionIntent))}catch{}
  return decisionIntent;
}
async function reconcileDecision(force=false){
  if(!decisionIntent||decisionChecking||!csrf||(!force&&Date.now()-decisionLastCheckedAt<2500))return;
  const intent=decisionIntent;
  decisionChecking=true;decisionLastCheckedAt=Date.now();
  try{
    const response=await call('/api/decision-status',intent);
    if(decisionIntent?.submissionId!==intent.submissionId)return;
    decisionReceiptStatus=response.status;
    if(response.status==='delivered'){clearDecisionIntent();notice('Choice received. Flyd is continuing.')}
    else if(response.status==='stale'){clearDecisionIntent();notice('That decision changed or was withdrawn.')}
    else if(response.status==='pending')notice('Your earlier choice is pending. No new action was sent.');
    else if(response.status==='missing')notice('Your earlier choice was not recorded. Retry uses its original identity.');
    else notice('Flyd could not confirm the choice.');
  }catch{decisionReceiptStatus='unknown'}finally{decisionChecking=false}
}
function save(){try{sessionStorage.setItem(KEEP,JSON.stringify({text:$('message').value,pending,unconfirmed}))}catch{}}
// A shortcut adds to what is written; it never replaces it.
function add(text){const input=$('message'),written=input.value.trimEnd();const block=text.trim();if(written!==block&&!written.endsWith('\n\n'+block))input.value=written?written+'\n\n'+text:text;edited();input.focus()}
function edited(){resize();retry(!!pending&&!!pending.failed&&!changed());save()}
function elapsed(row){if(row.status!=='running'&&row.status!=='accepted')return '';const seconds=Math.max(0,Math.round((Date.now()-Date.parse(row.startedAt||row.at))/1000));return !Number.isFinite(seconds)?'':seconds<60?' · '+seconds+'s':' · '+Math.floor(seconds/60)+' min'}
function action(actions,label,onclick){const button=document.createElement('button');button.type='button';button.className='quiet';button.textContent=label;button.onclick=onclick;actions.append(button)}
// The time ticks even while the host's state is unchanged.
function tick(){for(const row of latest?latest.requests:[]){const time=document.getElementById('request-'+row.id)?.children[1].children[1];if(time)setText(time,elapsed(row))}}
// Each message keeps its element; an element moves only when its place changes,
// and changes only when its row changes, so a still chat never redraws.
let pushKey='';function pushReady(){return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window}function pushState(push){const ok=!!(push&&push.key)&&pushReady();pushKey=ok?push.key:'';setHidden($('alerts'),!ok);setHidden($('alerts-words'),!ok||!push.on);if(!ok)return;setText($('alerts'),push.on&&Notification.permission==='granted'?'Alerts on this phone: on':'Alerts on this phone');setText($('alerts-words'),push.content==='private'?'Alert words: hidden':'Alert words: shown');$('alerts-words').dataset.content=push.content||'full'}function keyBytes(text){const raw=atob(text.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0))}async function enableAlerts(){if(!pushKey)return;if(!navigator.standalone&&/iPhone|iPad/.test(navigator.userAgent)){notice('Add Flyd to your Home Screen first, then open it from there to allow alerts.');return}try{const permission=await Notification.requestPermission();if(permission!=='granted'){notice('Alerts are off for Flyd in Settings.');return}const registration=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(pushKey)});const json=subscription.toJSON();await call('/api/push/subscribe',{endpoint:json.endpoint,p256dh:json.keys.p256dh,auth:json.keys.auth});notice('Alerts are on. Flyd will tell you here when something needs you.');lastRaw='';await refresh()}catch(e){notice('Alerts could not be switched on: '+(e.message||'unknown'))}}const seenSent=new Set();function seenPosts(rows){if(document.visibilityState!=='visible')return;const ids=rows.filter(row=>row.kind==='noticed'&&!row.seen&&!seenSent.has(row.id)).map(row=>row.id);if(!ids.length)return;ids.forEach(id=>seenSent.add(id));call('/api/seen',{ids}).catch(()=>ids.forEach(id=>seenSent.delete(id)))}function draw(rows){const root=$('results'),ordered=[...rows].sort((a,b)=>String(a.at||'').localeCompare(String(b.at||''))),keep=new Set(rows.map(row=>'request-'+row.id));setHidden($('hello'),rows.length>0);for(const node of [...root.children])if(!keep.has(node.id))node.remove();for(const [index,row] of ordered.entries()){let article=document.getElementById('request-'+row.id);if(!article){article=document.createElement('article');article.id='request-'+row.id;const me=document.createElement('p');me.className='me';const state=document.createElement('p');const time=document.createElement('span');time.setAttribute('aria-hidden','true');state.append(document.createElement('span'),time);const answer=document.createElement('div');answer.className='answer';const actions=document.createElement('div');actions.className='actions';article.append(me,state,answer,actions)}if(root.children[index]!==article)root.insertBefore(article,root.children[index]||null);setText(article.children[1].children[1],elapsed(row));const signature=JSON.stringify(row);if(article.dataset.signature===signature)continue;article.dataset.signature=signature;article.className='turn'+((row.kind==='meeting'||row.kind==='decision'||row.kind==='noticed')?' meeting':'');setText(article.children[0],row.text);const state=article.children[1],words=WORDS[row.status]||'';state.className='state '+row.status;setText(state.children[0],words);setHidden(state,!words);if(row.html){if(article.children[2].innerHTML!==row.html)article.children[2].innerHTML=row.html}else if(article.children[2].childNodes.length)article.children[2].replaceChildren();const actions=article.children[3];actions.replaceChildren();if(row.kind==='meeting')action(actions,'Ask Flyd ↗',()=>add('About the meeting preparation for '+(row.target||row.text)+': '));if(row.kind==='noticed')action(actions,'Reply ↗',()=>add('About what you said (“'+String(row.said||'').slice(0,160)+'”): '));if(row.kind==='decision'){for(const option of row.actions||[]){action(actions,option.label,async()=>{const intent=decisionIntentFor(row,option);if(!intent)return;if(decisionReceiptStatus==='pending'){void reconcileDecision(true);return}const buttons=[...actions.querySelectorAll('button')];buttons.forEach(button=>button.disabled=true);try{const answer=await call('/api/decision',intent);if(answer.status==='delivered')clearDecisionIntent();else decisionReceiptStatus=answer.status;await refresh();if(answer.status==='pending')notice('Choice pending. No duplicate action was sent.');else notice('')}catch(e){notice(e.offline?'Connection lost. Your original choice ID is saved.':'Could not confirm that choice. Checking the original receipt.');decisionReceiptStatus='unknown';lastRaw='';await refresh();void reconcileDecision(true)}finally{buttons.forEach(button=>button.disabled=false)}})}action(actions,'Explain / change ↗',()=>add('Regarding '+row.text+': '))}if(row.status==='accepted')action(actions,'Remove',async()=>{try{await call('/api/cancel',{id:row.id});await refresh()}catch(e){notice(e.message)}});if(row.status==='unknown'||row.status==='unconfirmed')action(actions,'Edit and resend',()=>add(row.text));if(row.status==='unconfirmed')action(actions,'Dismiss',()=>{unconfirmed=unconfirmed.filter(item=>item.id!==row.id);save();render()})}const newest=ordered[ordered.length-1];setHidden($('copy'),!(newest&&newest.html&&(newest.status==='succeeded'||newest.status==='ready'||newest.status==='partial')));$('copy').dataset.id=newest?newest.id:''}
$('copy').onclick=async()=>{const answer=document.getElementById('request-'+$('copy').dataset.id)?.querySelector('.answer');try{await navigator.clipboard.writeText(answer?answer.textContent:'');notice('Answer copied.')}catch{notice('Select the answer text to copy it.')}};
function sendState(){const send=$('send'),disabled=!csrf||submitting;if(send.disabled!==disabled)send.disabled=disabled;send.classList.toggle('ready',!!$('message').value.trim()||!!pending)}
function resize(){const input=$('message');input.style.height='auto';input.style.height=Math.min(input.scrollHeight,150)+'px';sendState();follow()}
$('message').addEventListener('input',edited);const viewport=window.visualViewport;
// iOS keeps the page full height behind the keyboard, so the app is sized to the visible part.
// A pinch zoom also shrinks the visual viewport and must not resize the app.
// Sizes are written once per frame and only when they change: iOS fires scroll
// events throughout a keyboard slide, and each write would relayout the chat.
let sized='',frame=0;
function keyboard(){frame=0;if(!viewport||viewport.scale>1.01)return;const next=viewport.height+'|'+viewport.offsetTop;if(next===sized)return;sized=next;const root=document.documentElement.style;root.setProperty('--app-height',viewport.height+'px');root.setProperty('--app-top',viewport.offsetTop+'px');document.body.classList.toggle('keyboard-open',window.innerHeight-viewport.height>100);follow()}
function schedule(){if(!frame)frame=requestAnimationFrame(keyboard)}
viewport?.addEventListener('resize',schedule);viewport?.addEventListener('scroll',schedule);window.addEventListener('resize',schedule);keyboard();resize();

let newsKey='';
function drawNews(news){const items=news&&Array.isArray(news.items)?news.items:[];setHidden($('news-open'),!items.length);setHidden($('menu-news'),!items.length);const key=items.length?news.date+'|'+items.map(item=>item.n+item.url).join(','):'';if(key===newsKey)return;newsKey=key;$('news-count').textContent=$('menu-news-count').textContent=String(items.length);$('news-date').textContent=items.length?news.date:'';const list=$('news-items');list.replaceChildren();for(const item of items){const row=document.createElement('li');const link=document.createElement('a');link.textContent=item.title;if(/^https?:\/\//i.test(item.url)){link.href=item.url;link.target='_blank';link.rel='noopener noreferrer'}row.append(link);const more=document.createElement('details');const label=document.createElement('summary');label.textContent=(item.source?item.source+' · ':'')+'Why and rating';more.append(label);if(item.why){const why=document.createElement('p');why.className='why';why.textContent=item.why;more.append(why)}const source=document.createElement('p');source.className='source';source.textContent=(item.source||'')+(item.updatedFrom?' · Update':'')+(item.evidenceStatus==='corroborated'?' · Corroborated':'');more.append(source);if(Array.isArray(item.evidenceUrls)){const seen=new Set([item.url]);const links=document.createElement('p');links.className='source';for(const url of item.evidenceUrls){if(typeof url!=='string'||!/^https?:\/\//.test(url)||seen.has(url))continue;seen.add(url);const link=document.createElement('a');try{link.textContent=new URL(url).hostname.replace(/^www\./,'')}catch(_){link.textContent='Source'}link.href=url;link.target='_blank';link.rel='noopener noreferrer';if(links.childNodes.length)links.append(document.createTextNode(' · '));links.append(link);if(seen.size>=3)break}if(links.childNodes.length)more.append(links)}if(Array.isArray(item.evidenceSnippets)&&item.evidenceSnippets.length){const detail=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Evidence';detail.append(summary);for(const snippet of item.evidenceSnippets.slice(0,3)){const p=document.createElement('p');p.className='why';p.textContent=snippet;detail.append(p)}more.append(detail)}const rate=document.createElement('div');rate.className='rate';const reason=document.createElement('select');reason.setAttribute('aria-label','Why this story? (optional)');for(const [key,label] of [['','Why? (optional)'],['interesting','Interesting'],['surprising','Unexpected'],['wrong-topic','Wrong subject'],['not-new','Not new'],['repeat','Repeated'],['too-shallow','Too shallow'],['bad-source','Bad source'],['already-knew','Already knew']]){const option=document.createElement('option');option.value=key;option.textContent=label;reason.append(option)}for(const [verdict,label] of [['more','More like this'],['less','Less like this']]){const button=document.createElement('button');button.type='button';button.dataset.verdict=verdict;button.textContent=label;button.setAttribute('aria-pressed','false');button.onclick=async()=>{if(!csrf)return;rate.querySelectorAll('button').forEach(b=>b.disabled=true);try{await call('/api/news/feedback',{n:item.n,url:item.url,verdict,...(reason.value?{reason:reason.value}:{})});rate.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));notice(verdict==='more'?'Noted: more like this.':'Noted: less like this.')}catch(e){notice(e.message)}finally{rate.querySelectorAll('button').forEach(b=>b.disabled=false)}};rate.append(button)}rate.append(reason);more.append(rate);row.append(more);list.append(row)}}
function drawConfirm(confirm){const box=$('confirmation');setHidden(box,!confirm);if(!confirm){delete box.dataset.id;return}const fresh=box.dataset.id!==confirm.id;box.dataset.id=confirm.id;setText($('confirmation-prompt'),confirm.prompt);if(fresh)toBottom()}
async function answerConfirm(allow){const box=$('confirmation'),id=box.dataset.id;if(!id)return;box.hidden=true;try{await call('/api/confirm',{id,allow});await refresh()}catch(e){notice(e.message);await refresh()}}
$('confirmation-allow').onclick=()=>void answerConfirm(true);$('confirmation-decline').onclick=()=>void answerConfirm(false);
// A sent message shows at once, in its final place, until the host lists it under the same id.
let latest=null,lastRaw='',failures=0,pollNotice=false;
function render(){const rows=latest?[...latest.requests]:[];const unlisted=unconfirmed.filter(item=>!rows.some(row=>row.id===item.id));if(unlisted.length<unconfirmed.length){unconfirmed=unlisted;save()}rows.push(...unconfirmed.map(item=>({id:item.id,text:item.text,at:item.at,status:'unconfirmed'})));if(pending&&!rows.some(row=>row.id===pending.id))rows.push({id:pending.id,text:pending.text,at:pending.at,status:pending.failed?'unsent':'sending'});draw(rows);follow();seenPosts(rows)}
function connection(ok,offline){failures=ok?0:failures+1;const away=failures>=2||navigator.onLine===false||(!ok&&!latest),dot=$('dot');if(dot.classList.contains('away')!==away){dot.classList.toggle('away',away);dot.setAttribute('aria-label',away?'Reconnecting':'Connected')}if(ok&&pollNotice){pollNotice=false;notice('')}else if(away&&!ok){pollNotice=true;notice(offline&&$('message').value.trim()?OFFLINE:'Can’t reach Flyd right now. Trying again.')}}
async function refresh(){if(refreshing)return;refreshing=true;try{const response=await fetch('/api/state').catch(()=>{throw Object.assign(Error(OFFLINE),{offline:true})});const raw=await response.text();if(response.status===401){location.replace('/');return}if(!response.ok)throw Error('Could not reach Flyd');connection(true);
// An unchanged state draws nothing at all.
if(raw===lastRaw){tick();void reconcileDecision();return}lastRaw=raw;const state=JSON.parse(raw);latest=state;csrf=state.csrf;pushState(state.push);void reconcileDecision();canVoice=!!state.voice;setHidden($('voice'),!canVoice);setHidden($('drive'),!state.accountsEnabled);const voiceOff=!canVoice||transcribing;if($('voice').disabled!==voiceOff)$('voice').disabled=voiceOff;setText($('availability'),'Running on '+state.host+'. Memories from this phone stay there. Flyd cannot control your Mac or iPhone from here.'+(state.accountsEnabled?'':' Mail, messages and Drive are not connected.'));if(pending&&state.requests.some(row=>row.id===pending.id)&&!submitting){if($('message').value.trim()===pending.text)$('message').value='';pending=null;retry(false);save()}render();drawNews(state.news);drawConfirm(state.confirm);sendState()}catch(e){connection(false,e.offline)}finally{refreshing=false}}
function retry(on){const send=$('send');send.classList.toggle('retry',on);send.setAttribute('aria-label',on?'Retry sending this message':'Send message')}
function changed(){const text=$('message').value.trim();return !!pending&&!!text&&text!==pending.text}
async function submit(){if(!csrf||submitting)return;
// Corrected words are a new message; the earlier one stays on screen until it is confirmed or dismissed.
if(changed()){unconfirmed.push(pending);pending=null;retry(false)}
if(!pending){const text=$('message').value.trim();if(!text)return;pending={id:crypto.randomUUID(),text,at:new Date().toISOString()};$('message').value='';resize()}else if($('message').value.trim()===pending.text){$('message').value='';resize()}const sent=pending;sent.failed=false;save();submitting=true;pinned=true;render();sendState();try{await call('/api/send',{id:sent.id,text:sent.text});if(pending?.id===sent.id)pending=null;save();retry(false);notice('');submitting=false;lastRaw='';await refresh()}catch(e){sent.failed=true;lastRaw='';save();notice(e.offline?OFFLINE:e.message+' Retry sends this same request; it will not be submitted twice.');retry(!changed());render()}finally{submitting=false;sendState()}}
$('composer').onsubmit=e=>{e.preventDefault();void submit()};document.querySelectorAll('[data-prompt]').forEach(button=>button.onclick=()=>{closeSheets();add(button.dataset.prompt)});$('alerts').onclick=()=>{void enableAlerts()};$('alerts-words').onclick=async()=>{try{await call('/api/push/settings',{content:$('alerts-words').dataset.content==='private'?'full':'private'});lastRaw='';await refresh()}catch(e){notice(e.message)}};$('logout').onclick=async()=>{await stopRecording(true);try{await call('/auth/logout',{});try{sessionStorage.clear()}catch{}clearDecisionIntent();location.replace('/')}catch(e){notice(e.message)}};
// Capture mono PCM and resample to the existing Core transcription format.
// No raw audio is saved, cached, or automatically submitted as a request.
let capture=null,starting=false,voiceEpoch=0;
async function startRecording(){if(capture||starting||transcribing||!canVoice)return;starting=true;const epoch=++voiceEpoch;let stream,context;try{stream=await navigator.mediaDevices.getUserMedia({audio:true});if(epoch!==voiceEpoch||document.hidden){stream.getTracks().forEach(t=>t.stop());return}context=new AudioContext();await context.resume();if(epoch!==voiceEpoch||document.hidden){stream.getTracks().forEach(t=>t.stop());await context.close();return}const source=context.createMediaStreamSource(stream),processor=context.createScriptProcessor(4096,1,1),mute=context.createGain();mute.gain.value=0;const state={stream,context,source,processor,mute,chunks:[],samples:0,timer:null};processor.onaudioprocess=e=>{const data=new Float32Array(e.inputBuffer.getChannelData(0));state.samples+=data.length;if(state.samples>context.sampleRate*60){void stopRecording(false);return}state.chunks.push(data)};source.connect(processor);processor.connect(mute);mute.connect(context.destination);capture=state;state.timer=setTimeout(()=>void stopRecording(false),60000);$('voice').setAttribute('aria-pressed','true');$('voice').textContent='Finish';$('voice-state').textContent='Listening · up to 60s';$('voice-cancel').hidden=false;}catch(e){stream?.getTracks().forEach(t=>t.stop());await context?.close();notice('Microphone unavailable. Check permission or type your message.')}finally{starting=false}}
async function stopRecording(cancel){voiceEpoch++;const state=capture;capture=null;if(!state)return;clearTimeout(state.timer);state.processor.onaudioprocess=null;state.source.disconnect();state.processor.disconnect();state.mute.disconnect();state.stream.getTracks().forEach(track=>track.stop());await state.context.close();$('voice').setAttribute('aria-pressed','false');$('voice').textContent='Speak';$('voice-cancel').hidden=true;$('voice-state').textContent='';if(cancel||!state.samples)return;const epoch=voiceEpoch;transcribing=true;$('voice').disabled=true;$('voice-state').textContent='Transcribing…';try{const audio=new Float32Array(state.chunks.reduce((n,c)=>n+c.length,0));let offset=0;for(const chunk of state.chunks){audio.set(chunk,offset);offset+=chunk.length}const frames=Math.ceil(audio.length*24000/state.context.sampleRate),offline=new OfflineAudioContext(1,frames,24000),buffer=offline.createBuffer(1,audio.length,state.context.sampleRate);buffer.copyToChannel(audio,0);const source=offline.createBufferSource();source.buffer=buffer;source.connect(offline.destination);source.start();const rendered=await offline.startRendering(),samples=rendered.getChannelData(0),pcm=new ArrayBuffer(samples.length*2),view=new DataView(pcm);for(let i=0;i<samples.length;i++){const v=Math.max(-1,Math.min(1,samples[i]));view.setInt16(i*2,v<0?v*32768:v*32767,true)}const response=await fetch('/api/transcribe',{method:'POST',headers:{'Content-Type':'application/octet-stream','x-flyd-view-token':csrf},body:pcm,signal:AbortSignal.timeout(55000)}).catch(e=>{throw Error(e.name==='TimeoutError'?SILENT:'Offline. Your recording was not transcribed.')});const result=await body(response);if(!response.ok)throw Error(result.error||'Transcription failed');if(epoch!==voiceEpoch||document.hidden)return;$('message').value=[$('message').value,result.text].filter(Boolean).join(' ');edited();notice('Review your words, then send.')}catch(e){notice(e.message)}finally{transcribing=false;$('voice').disabled=!canVoice;$('voice-state').textContent=''}}
$('voice-cancel').onclick=()=>void stopRecording(true);$('voice').onclick=()=>capture?void stopRecording(false):void startRecording();document.addEventListener('visibilitychange',()=>{if(document.hidden){void stopRecording(true);clearInterval(poll)}else{void refresh();poll=setInterval(refresh,2500)}});window.addEventListener('pagehide',()=>void stopRecording(true));window.addEventListener('offline',()=>{connection(false);void stopRecording(true)});window.addEventListener('online',()=>void refresh());
try{const kept=JSON.parse(sessionStorage.getItem(KEEP)||'null');if(kept){$('message').value=kept.text||'';pending=kept.pending?{...kept.pending,failed:true}:null;unconfirmed=kept.unconfirmed||[];edited()}}catch{}
sendState();void refresh();poll=setInterval(refresh,2500);
}
`;

import { pageHead } from "./surface.js";
export const PEOPLE_PAGE = `${pageHead("People · Flyd", "/people.js")}<body class="mail"><header class="top"><a href="/" class="brand" aria-label="Back to Flyd">flyd<span class="spark">✳</span></a><span class="page-name">People</span></header><main><p id="notice" role="status" aria-live="polite">Loading…</p><section id="home" hidden><div class="mail-search" id="find" hidden><input id="search" type="search" placeholder="Search people" aria-label="Search people" autocomplete="off" spellcheck="false"></div><div id="list"></div><a id="chats" class="item" href="/whatsapp" hidden>WhatsApp conversations <i>↗</i></a></section><section id="person" class="person" hidden><button type="button" id="back" class="quiet">← People</button><div id="detail"></div></section></main></body></html>`;
// Names and notes only ever enter the page as text. Someone known only from email is marked
// unconfirmed: keeping them is done on the Mac, where corrections live.
export const PEOPLE_SCRIPT = String.raw`
'use strict';
const $=id=>document.getElementById(id);let people=[],scroll=0;
function say(text){$('notice').textContent=text;$('notice').hidden=!text}
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n}
function day(value){const d=new Date(value+'T00:00:00');return isNaN(d)?value:d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:d.getFullYear()===new Date().getFullYear()?undefined:'numeric'})}
function month(value){const d=new Date(value+'-01T00:00:00');return isNaN(d)?value:d.toLocaleDateString(undefined,{month:'short',year:'numeric'})}
function unkept(p){return !!p.email&&!p.email.confirmed&&p.from.length===1}
function from(p){const f=(p.from||[]).slice();if(!f.length)return'';const last=f.pop();const unsure=p.email&&!p.email.confirmed;if(unsure&&!f.length)return'From your email, not yet confirmed.';return'From '+(f.length?f.join(', ')+' and '+last:last)+(unsure?' (not yet confirmed)':'')+'.'}
function home(){$('person').hidden=true;$('home').hidden=false;draw();window.scrollTo(0,scroll)}
function draw(){const q=$('search').value.trim().toLowerCase();const shown=people.filter(p=>!q||[p.name,p.relation||''].concat(p.projects).join(' ').toLowerCase().includes(q));$('find').hidden=people.length<6;
$('list').replaceChildren(...shown.map(p=>{const row=node('button','','mail-item');row.type='button';row.append(node('strong',p.name));if(p.relation)row.append(node('span',p.relation,'mail-preview'));if(unkept(p))row.append(node('span','from email, unconfirmed','mail-preview'));row.onclick=()=>open(p);return row}));
say(!people.length?'Nobody here yet. Tell Flyd about someone and they will appear.':!shown.length?'Nobody matches that.':'')}
function open(p){scroll=window.scrollY;const box=$('detail');box.replaceChildren(node('h2',p.name));if(p.relation)box.append(node('p',p.relation,'aside'));if(from(p))box.append(node('p',from(p),'aside'));if(p.open.length){box.append(node('h2','Still open'));for(const o of p.open)box.append(node('p',o.text+(o.due?' · due '+day(o.due):'')))}if(p.notes.length){box.append(node('h2','Notes'));for(const n of p.notes){box.append(node('p',n.text));if(n.date)box.append(node('p',day(n.date),'aside'))}}if(p.email){box.append(node('h2','What your email says'));for(const line of p.email.about)box.append(node('p',line));const span=[p.email.count?p.email.count+(p.email.count===1?' email':' emails'):'',p.email.first&&p.email.last?month(p.email.first)+' to '+month(p.email.last):''].filter(Boolean).join(', ');box.append(node('p',[span,p.email.confirmed?'':'Keep them from People on your Mac.'].filter(Boolean).join(' · '),'aside'))}if(p.projects.length){box.append(node('h2','Projects'),node('p',p.projects.join(', ')))}say('');$('home').hidden=true;$('person').hidden=false;window.scrollTo(0,0)}
$('back').onclick=home;$('search').addEventListener('input',draw);
(async()=>{let response,data;try{response=await fetch('/api/people');if(response.status===401){location.replace('/');return}data=await response.json()}catch{say('Can’t reach Flyd. Check that the computer running it is awake and Tailscale is on.');return}
if(!response.ok){say(data.error||'People couldn’t be loaded. Try again in a minute.');return}
people=data.people;$('chats').hidden=!data.messages;home()})();
`;

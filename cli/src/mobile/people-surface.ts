import { pageHead } from "./surface.js";
export const PEOPLE_PAGE = `${pageHead("People · Flyd", "/people.js")}<body class="mail"><header class="top"><a href="/" class="brand" aria-label="Back to Flyd">flyd<span class="spark">✳</span></a><span class="page-name">People</span></header><main><p id="notice" role="status" aria-live="polite">Loading…</p><section id="home" hidden><div id="list"></div><a id="chats" class="item" href="/whatsapp" hidden>WhatsApp conversations <i>↗</i></a></section><section id="person" class="person" hidden><button type="button" id="back" class="quiet">← People</button><div id="detail"></div></section></main></body></html>`;
// Names and notes only ever enter the page as text.
export const PEOPLE_SCRIPT = String.raw`
'use strict';
const $=id=>document.getElementById(id);let people=[],scroll=0;
function say(text){$('notice').textContent=text;$('notice').hidden=!text}
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n}
function day(value){const d=new Date(value+'T00:00:00');return isNaN(d)?value:d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:d.getFullYear()===new Date().getFullYear()?undefined:'numeric'})}
function home(){$('person').hidden=true;$('home').hidden=false;draw();window.scrollTo(0,scroll)}
function draw(){$('list').replaceChildren(...people.map(p=>{const row=node('button','','mail-item');row.type='button';row.append(node('strong',p.name));if(p.relation)row.append(node('span',p.relation,'mail-preview'));row.onclick=()=>open(p);return row}));say(people.length?'':'Nobody here yet. Tell Flyd about someone and they will appear.')}
function open(p){scroll=window.scrollY;const box=$('detail');box.replaceChildren(node('h2',p.name));if(p.relation)box.append(node('p',p.relation,'aside'));if(p.open.length){box.append(node('h2','Still open'));for(const o of p.open)box.append(node('p',o.text+(o.due?' · due '+day(o.due):'')))}if(p.notes.length){box.append(node('h2','Notes'));for(const n of p.notes){box.append(node('p',n.text));if(n.date)box.append(node('p',day(n.date),'aside'))}}if(p.projects.length){box.append(node('h2','Projects'),node('p',p.projects.join(', ')))}say('');$('home').hidden=true;$('person').hidden=false;window.scrollTo(0,0)}
$('back').onclick=home;
(async()=>{let response,data;try{response=await fetch('/api/people');if(response.status===401){location.replace('/');return}data=await response.json()}catch{say('Can’t reach Flyd. Check that the computer running it is awake and Tailscale is on.');return}
if(!response.ok){say(data.error||'People couldn’t be loaded. Try again in a minute.');return}
people=data.people;$('chats').hidden=!data.messages;home()})();
`;

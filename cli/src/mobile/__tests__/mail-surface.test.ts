// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { MAIL_PAGE, MAIL_SCRIPT } from '../mail-surface.js';
async function flush(){for(let i=0;i<40;i++)await Promise.resolve()}
afterEach(()=>{vi.unstubAllGlobals();document.body.innerHTML='' });
it('renders provider text safely and saves only the reviewed snapshot after explicit confirmation',async()=>{
  document.body.innerHTML=MAIL_PAGE.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
  const calls:Array<{action:string;input:Record<string,unknown>}>=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:{body:string})=>{
    if(url==='/api/state')return new Response(JSON.stringify({csrf:'csrf'}));
    const data=JSON.parse(options!.body);calls.push(data);
    const result=data.action==='accounts'?{accounts:[{id:'personal',email:'me@example.com',provider:'google'}]}:data.action==='inbox'?{items:[{id:'thread',subject:'<img src=x onerror=alert(1)>',from:'Friend <friend@example.com>'}]}:data.action==='read'?{id:'thread',messages:[{from:'Friend <friend@example.com>',subject:'Hello',text:'<script>attack()</script>'}]}:data.action==='drafts'?{drafts:[]}:{status:'succeeded'};
    return new Response(JSON.stringify({result}));
  }));
  new Function(MAIL_SCRIPT)();await flush();
  expect(document.querySelector('#mail-list img')).toBeNull();
  (document.querySelector('.mail-item') as HTMLButtonElement).click();await flush();
  expect(document.querySelector('#messages script')).toBeNull();expect(document.getElementById('messages')!.textContent).toContain('<script>');
  document.getElementById('reply')!.click();
  const body=document.getElementById('body') as HTMLTextAreaElement;body.value='Reviewed words';
  document.getElementById('draft-form')!.dispatchEvent(new Event('submit',{cancelable:true}));
  expect(calls.some(c=>c.action==='save')).toBe(false);
  body.value='Changed after review';document.getElementById('save')!.click();await flush();
  expect(calls.filter(c=>c.action==='save')).toHaveLength(1);
  expect(calls.find(c=>c.action==='save')!.input).toMatchObject({body:'Reviewed words',to:'friend@example.com',thread_id:'thread'});
  expect(document.getElementById('notice')!.textContent).toContain('not been sent');
});

it('keeps an unsaved draft across a reload and cannot clear it with New draft',async()=>{
  sessionStorage.clear();
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:{body:string})=>{
    if(url==='/api/state')return new Response(JSON.stringify({csrf:'csrf'}));
    const {action}=JSON.parse(options!.body);
    return new Response(JSON.stringify({result:action==='accounts'?{accounts:[{id:'personal',email:'me@example.com',provider:'google'}]}:action==='inbox'?{items:[]}:{drafts:[]}}));
  }));
  const load=async()=>{document.body.innerHTML=MAIL_PAGE.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];new Function(MAIL_SCRIPT)();await flush()};
  await load();
  document.getElementById('new-draft')!.click();
  expect(document.getElementById('new-draft')!.hidden).toBe(true);
  const body=document.getElementById('body') as HTMLTextAreaElement;body.value='A long letter';body.dispatchEvent(new Event('input',{bubbles:true}));
  await load();
  expect((document.getElementById('body') as HTMLTextAreaElement).value).toBe('A long letter');
  expect(document.getElementById('draft')!.hidden).toBe(false);
});

it('opens a kept draft under its own account, with that inbox and the save history',async()=>{
  sessionStorage.setItem('flyd.mail-draft',JSON.stringify({account:'second',to:'a@example.com',subject:'S',body:'Kept',thread:''}));
  const calls:Array<{action:string;input:{account?:string}}>=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:{body:string})=>{
    if(url==='/api/state')return new Response(JSON.stringify({csrf:'csrf'}));
    const data=JSON.parse(options!.body);calls.push(data);
    return new Response(JSON.stringify({result:data.action==='accounts'?{accounts:[{id:'first',email:'one@example.com',provider:'google'},{id:'second',email:'two@example.com',provider:'imap'}]}:data.action==='inbox'?{items:[{id:'m',subject:'From '+data.input.account}]}:{drafts:[{status:'unknown',to:'a@example.com',subject:'S'}]}}));
  }));
  document.body.innerHTML=MAIL_PAGE.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];new Function(MAIL_SCRIPT)();await flush();
  expect(calls.filter(c=>c.action==='inbox').map(c=>c.input.account)).toEqual(['second']);
  expect((document.getElementById('account') as HTMLSelectElement).value).toBe('second');
  expect((document.getElementById('body') as HTMLTextAreaElement).value).toBe('Kept');
  expect(document.getElementById('draft-saves')!.textContent).toContain('Check your account before saving again');
});

it.each([
  ['Offline.',async()=>{throw new TypeError('Failed to fetch')}],
  ['Flyd is not answering.',async()=>new Response('',{status:502})],
])('shows "%s" in plain words when Mail cannot reach Flyd',async(text,fetch)=>{
  vi.stubGlobal('fetch',vi.fn(fetch));
  document.body.innerHTML=MAIL_PAGE.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];new Function(MAIL_SCRIPT)();await flush();
  expect(document.getElementById('notice')!.textContent).toBe(text);
});

it('keeps an unconfirmed save across a reload as a read-only draft',async()=>{
  sessionStorage.clear();
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:{body:string})=>{
    if(url==='/api/state')return new Response(JSON.stringify({csrf:'csrf'}));
    const {action}=JSON.parse(options!.body);
    return new Response(JSON.stringify({result:action==='accounts'?{accounts:[{id:'personal',email:'me@example.com',provider:'google'}]}:action==='inbox'?{items:[]}:action==='drafts'?{drafts:[]}:{status:'unknown'}}));
  }));
  const load=async()=>{document.body.innerHTML=MAIL_PAGE.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];new Function(MAIL_SCRIPT)();await flush()};
  await load();
  document.getElementById('new-draft')!.click();
  (document.getElementById('to') as HTMLInputElement).value='a@example.com';
  (document.getElementById('body') as HTMLTextAreaElement).value='A long letter';
  document.getElementById('draft-form')!.dispatchEvent(new Event('submit',{cancelable:true}));
  document.getElementById('save')!.click();await flush();
  await load();
  expect(document.getElementById('review-panel')!.hidden).toBe(false);
  expect(document.getElementById('review-text')!.textContent).toContain('A long letter');
  expect(document.getElementById('save')!.hidden).toBe(true);
  expect(document.getElementById('edit')!.hidden).toBe(true);
  expect(document.getElementById('new-draft')!.hidden).toBe(false);
  expect(document.getElementById('notice')!.textContent).toContain('could not be confirmed');
  expect(document.getElementById('review-panel')!.textContent).not.toContain('Ready to save');
  vi.stubGlobal('confirm',()=>false);
  document.getElementById('new-draft')!.click();
  expect(document.getElementById('review-panel')!.hidden).toBe(false);
  expect((document.getElementById('body') as HTMLTextAreaElement).value).toBe('A long letter');
  vi.stubGlobal('confirm',()=>true);
  const close=[...document.querySelectorAll<HTMLButtonElement>('#review-panel button')].find(button=>!button.hidden&&button.textContent==='Close')!;
  close.click();
  expect(document.getElementById('mail-list')!.hidden).toBe(false);
  await load();
  expect(document.getElementById('draft')!.hidden).toBe(true);
});

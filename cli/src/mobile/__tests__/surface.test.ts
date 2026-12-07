// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOBILE_PAGE, MOBILE_SCRIPT } from "../surface.js";

const state = { csrf: "session-csrf", voice: true, accountsEnabled: true, host: "your PC", requests: [] as unknown[], confirm: undefined as undefined | { id: string; prompt: string } };
let calls: Array<{ url: string; body?: Record<string, unknown> }>;
let sendResult: Promise<Response>, resumeAudio: Promise<void>, stopped: ReturnType<typeof vi.fn>;
const closed = vi.fn(async () => {});
let refreshTick: (() => void) | undefined;
function json(data: unknown): Response { return new Response(JSON.stringify(data)); }
async function flush(): Promise<void> { for (let i=0;i<15;i++) await Promise.resolve(); }
beforeEach(() => {
  calls = []; state.requests = []; state.confirm = undefined; refreshTick = undefined;
  sendResult = Promise.resolve(json({ status: "accepted" })); resumeAudio = Promise.resolve(); stopped = vi.fn(); closed.mockClear();
  document.body.innerHTML = MOBILE_PAGE.match(/<body>([\s\S]*)<\/body>/)![1];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: { body?: string }) => {
    calls.push({ url, ...(options?.body ? { body: JSON.parse(options.body) } : {}) });
    if (url === "/api/send") return sendResult;
    return json(state);
  }));
  vi.stubGlobal("setInterval", vi.fn((fn: () => void) => { refreshTick = fn; return 1; }));
  vi.stubGlobal("clearInterval", vi.fn());
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopped }] }) } });
  vi.stubGlobal("AudioContext", class {
    resume() { return resumeAudio; }
    close() { return closed(); }
    createMediaStreamSource() { throw new Error("Capture must not be installed after backgrounding"); }
  });
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("phone reconnect and microphone lifecycle", () => {
  // Ask (phone hosted on a PC): say where it runs and that phone memories stay there.
  it("tells the phone which machine it runs on and where its memories stay", async () => {
    new Function(MOBILE_SCRIPT)(); await flush();
    expect(document.getElementById("availability")!.textContent).toBe("Running on your PC. Memories from this phone stay there. Flyd cannot control your Mac or iPhone from here.");
  });
  // Ask (phone hosted on a PC): a truthful line about what this host connects to.
  it("names every unconnected service when accounts are off", async () => {
    state.accountsEnabled = false;
    try {
      new Function(MOBILE_SCRIPT)(); await flush();
      expect(document.getElementById("availability")!.textContent).toContain("Mail, messages and Drive are not connected.");
    } finally { state.accountsEnabled = true; }
  });
  it("renders an approval as text and sends the selected decision", async () => {
    state.confirm = { id: "approval-id", prompt: "Allow <script>this</script>?" };
    new Function(MOBILE_SCRIPT)(); await flush();
    expect(document.getElementById("confirmation-prompt")!.textContent).toBe("Allow <script>this</script>?");
    expect(document.querySelector("#confirmation-prompt script")).toBeNull();
    document.getElementById("confirmation-decline")!.click(); await flush();
    expect(calls.find(call => call.url === "/api/confirm")?.body).toEqual({ id: "approval-id", allow: false });
  });
  it("polling can acknowledge a request before POST returns without corrupting the composer", async () => {
    let complete!: (value: Response) => void;
    sendResult = new Promise(resolve => { complete = resolve; });
    // A function scope isolates this test's script bindings; actual browser uses one page scope.
    new Function(MOBILE_SCRIPT)(); await flush();
    const message = document.getElementById("message") as HTMLTextAreaElement;
    message.value = "Check the inbox";
    document.getElementById("composer")!.dispatchEvent(new Event("submit", { cancelable: true })); await flush();
    const sent = calls.find(call => call.url === "/api/send")!.body!;
    state.requests = [{ id: sent.id, text: sent.text, status: "running" }];
    refreshTick?.(); await flush();
    message.value = "A new thought while that runs";
    complete(json({ id: sent.id })); await flush();
    expect(message.value).toBe("A new thought while that runs");
    expect(document.getElementById("notice")!.textContent).not.toContain("null");
    expect(calls.filter(call => call.url === "/api/send")).toHaveLength(1);
    expect((document.getElementById("send") as HTMLButtonElement).disabled).toBe(false);
  });
  it("removes results no longer present in canonical state after source erasure", async () => {
    state.requests = [{ id: "erased-result", text: "A private request", status: "succeeded", html: "<p>Private result</p>" }];
    new Function(MOBILE_SCRIPT)(); await flush();
    expect(document.getElementById("request-erased-result")).not.toBeNull();
    state.requests = []; refreshTick?.(); await flush();
    expect(document.getElementById("request-erased-result")).toBeNull();
  });
  it("cancels microphone acquisition if the phone backgrounds while audio resume is suspended", async () => {
    let resume!: () => void; resumeAudio = new Promise(resolve => { resume = resolve; });
    new Function(MOBILE_SCRIPT)(); await flush();
    document.getElementById("voice")!.click(); await flush();
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange")); resume(); await flush();
    expect(stopped).toHaveBeenCalled(); expect(closed).toHaveBeenCalled();
    expect(document.getElementById("voice")!.getAttribute("aria-pressed")).toBe("false");
    expect(calls.some(call => call.url === "/api/transcribe")).toBe(false);
  });
});

// Intent: the approved phone-parity ask, newest message at the bottom as on the desktop.
it("puts the newest message last, collapses older answers and prepares follow-up without sending", async () => {
  // A meeting card is appended after the requests by /api/state, whatever its time.
  state.requests = [
    {id:'1',at:'2026-12-07T01:00:00.000Z',text:'Question 1',status:'succeeded',html:'<p>Answer 1</p>'},
    {id:'3',at:'2026-12-07T03:00:00.000Z',text:'Question 3',status:'succeeded',html:'<p>Answer 3</p>'},
    {id:'4',at:'2026-12-07T04:00:00.000Z',text:'Question 4',status:'succeeded',html:'<p>Answer 4</p>'},
    {id:'2',at:'2026-12-07T02:00:00.000Z',text:'Design review',status:'ready',kind:'meeting',html:'<p>Briefing</p>'},
  ];
  new Function(MOBILE_SCRIPT)(); await flush();
  expect([...document.getElementById('results')!.children].map(n=>n.id)).toEqual(['request-1','request-2','request-3','request-4']);
  const hidden=(id:string)=>(document.querySelector('#request-'+id+' .answer') as HTMLElement).hidden;
  expect([hidden('1'),hidden('3'),hidden('4')]).toEqual([true,false,false]);
  const oldest=document.getElementById('request-1')!;
  (oldest.querySelector('.result-actions button') as HTMLButtonElement).click();
  expect(hidden('1')).toBe(false);
  (oldest.querySelector('.result-actions button:last-child') as HTMLButtonElement).click();
  expect((document.getElementById('message') as HTMLTextAreaElement).value).toContain('Question 1');
  expect(calls.some(call=>call.url==='/api/send')).toBe(false);
});

it("follows a new message only while the reader is at the bottom", async () => {
  const thread = document.getElementById("thread")!;
  // happy-dom does no layout, so the scroll box's measurements are supplied.
  let height = 2000;
  Object.defineProperty(thread, "scrollHeight", { configurable: true, get: () => height });
  Object.defineProperty(thread, "clientHeight", { configurable: true, value: 600 });
  state.requests = [{ id: "1", text: "Question 1", status: "running" }];
  new Function(MOBILE_SCRIPT)(); await flush();
  expect(thread.scrollTop).toBe(2000);
  thread.scrollTop = 300; thread.dispatchEvent(new Event("scroll"));
  height = 2400; refreshTick?.(); await flush();
  expect(thread.scrollTop).toBe(300);
  thread.scrollTop = 1800; thread.dispatchEvent(new Event("scroll"));
  height = 2800; refreshTick?.(); await flush();
  expect(thread.scrollTop).toBe(2800);
});

it("sizes the app to what the keyboard leaves visible, and ignores pinch zoom", async () => {
  const viewport = Object.assign(new EventTarget(), { height: 508, offsetTop: 0, scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
  new Function(MOBILE_SCRIPT)(); await flush();
  const height = () => document.documentElement.style.getPropertyValue("--app-height");
  expect(height()).toBe("508px");
  expect(document.body.classList.contains("keyboard-open")).toBe(true);
  Object.assign(viewport, { height: 300, scale: 2 }); viewport.dispatchEvent(new Event("resize"));
  expect(height()).toBe("508px");
});

it("lists today's news with more/less buttons that rate the story", async () => {
  (state as Record<string, unknown>).news = { date: "2026-10-24", items: [{ n: 2, title: "<b>DOOM</b> on a clamp meter", url: "https://hackaday.test/doom", source: "Hackaday", why: "any screen becomes a console", kind: "relevant" }] };
  new Function(MOBILE_SCRIPT)(); await flush();
  const section = document.getElementById("news")!;
  expect(section.hidden).toBe(false);
  const link = section.querySelector("a")!;
  expect(link.textContent).toBe("<b>DOOM</b> on a clamp meter");
  expect(link.getAttribute("href")).toBe("https://hackaday.test/doom");
  (section.querySelector('button[data-verdict="less"]') as HTMLButtonElement).click(); await flush();
  expect(calls.find(call => call.url === "/api/news/feedback")?.body).toEqual({ n: 2, url: "https://hackaday.test/doom", verdict: "less" });
  expect(section.querySelector('button[data-verdict="less"]')!.getAttribute("aria-pressed")).toBe("true");
  delete (state as Record<string, unknown>).news;
});

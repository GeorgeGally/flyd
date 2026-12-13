// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOBILE_PAGE, MOBILE_SCRIPT } from "../surface.js";

const state = { csrf: "session-csrf", voice: true, accountsEnabled: true, host: "your PC", requests: [] as unknown[], confirm: undefined as undefined | { id: string; prompt: string } };
let calls: Array<{ url: string; body?: Record<string, unknown> }>;
let sendResult: Promise<Response>, resumeAudio: Promise<void>, stopped: ReturnType<typeof vi.fn>;
const closed = vi.fn(async () => {});
let refreshTick: (() => void) | undefined;
let stateFails = false;
function json(data: unknown): Response { return new Response(JSON.stringify(data)); }
async function flush(): Promise<void> { for (let i=0;i<15;i++) await Promise.resolve(); }
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); calls = []; state.requests = []; state.confirm = undefined; refreshTick = undefined; stateFails = false;
  sendResult = Promise.resolve(json({ status: "accepted" })); resumeAudio = Promise.resolve(); stopped = vi.fn(); closed.mockClear();
  document.body.innerHTML = MOBILE_PAGE.match(/<body>([\s\S]*)<\/body>/)![1];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: { body?: string }) => {
    calls.push({ url, ...(options?.body ? { body: JSON.parse(options.body) } : {}) });
    if (url === "/api/send") return sendResult;
    if (stateFails) throw new TypeError("Load failed");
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
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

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

// Intent: the approved phone-parity ask (newest message at the bottom) and the approved
// calmer design: every answer stays open, with one Copy under the newest answer only.
it("puts the newest message last, keeps every answer open and offers one Copy for the newest", async () => {
  // A meeting card is appended after the requests by /api/state, whatever its time.
  state.requests = [
    {id:'1',at:'2026-12-07T01:00:00.000Z',text:'Question 1',status:'succeeded',html:'<p>Answer 1</p>'},
    {id:'3',at:'2026-12-07T03:00:00.000Z',text:'Question 3',status:'succeeded',html:'<p>Answer 3</p>'},
    {id:'4',at:'2026-12-07T04:00:00.000Z',text:'Question 4',status:'succeeded',html:'<p>Answer 4</p>'},
    {id:'2',at:'2026-12-07T02:00:00.000Z',text:'Design review',status:'ready',kind:'meeting',html:'<p>Briefing</p>'},
  ];
  const copied = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copied } });
  new Function(MOBILE_SCRIPT)(); await flush();
  expect([...document.getElementById('results')!.children].map(n=>n.id)).toEqual(['request-1','request-2','request-3','request-4']);
  expect([...document.querySelectorAll<HTMLElement>('#results .answer')].map(answer=>answer.hidden)).toEqual([false,false,false,false]);
  expect([...document.querySelectorAll('#results button')].map(button=>button.textContent)).toEqual(['Ask Flyd ↗']);
  expect(document.getElementById('copy')!.hidden).toBe(false);
  document.getElementById('copy')!.click(); await flush();
  expect(copied).toHaveBeenCalledWith('Answer 4');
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
  state.requests = [...state.requests, { id: "2", text: "Question 2", status: "running" }];
  height = 2400; refreshTick?.(); await flush();
  expect(thread.scrollTop).toBe(300);
  thread.scrollTop = 1800; thread.dispatchEvent(new Event("scroll"));
  state.requests = [...state.requests, { id: "3", text: "Question 3", status: "running" }];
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
  expect(document.getElementById("news-open")!.textContent).toContain("Today’s news · 1");
  document.getElementById("news-open")!.click();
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

// Intent: the captain's report that the phone app flashes. A poll whose state is
// unchanged must leave the page untouched, so nothing can blink or jump.
it("makes no DOM changes when two polls bring an unchanged state", async () => {
  state.requests = [
    { id: "a", at: "2026-12-08T01:00:00.000Z", text: "Find my recent Google Drive files.", status: "succeeded", html: "<p>Three recent files.</p>" },
    { id: "b", at: "2026-12-08T02:00:00.000Z", text: "What time is the dentist on Thursday?", status: "running" },
  ];
  state.confirm = { id: "approval-id", prompt: "Allow Flyd to save this draft?" };
  (state as Record<string, unknown>).news = { date: "2026-12-08", items: [{ n: 1, title: "New e-ink panels reach 60 Hz", url: "https://news.test/1", source: "Hackaday" }] };
  try {
    new Function(MOBILE_SCRIPT)(); await flush();
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver(records => changes.push(...records));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    refreshTick?.(); await flush();
    refreshTick?.(); await flush();
    changes.push(...observer.takeRecords()); observer.disconnect();
    expect(changes.map(change => `${change.type} ${(change.target as Element).id || change.target.nodeName}`)).toEqual([]);
  } finally { delete (state as Record<string, unknown>).news; }
});

// Intent: approved flash fix: your message shows at once, and the host's copy of it
// takes the same element instead of making the chat jump.
it("shows a sent message at once and keeps its element when the host lists it", async () => {
  let complete!: (value: Response) => void;
  sendResult = new Promise(resolve => { complete = resolve; });
  new Function(MOBILE_SCRIPT)(); await flush();
  const message = document.getElementById("message") as HTMLTextAreaElement;
  message.value = "Move the dentist to Friday";
  document.getElementById("composer")!.dispatchEvent(new Event("submit", { cancelable: true })); await flush();
  const shown = document.querySelector("#results article")!;
  expect(shown.querySelector(".me")!.textContent).toBe("Move the dentist to Friday");
  expect(shown.querySelector(".state")!.textContent).toBe("Thinking…");
  expect(message.value).toBe("");
  const sent = calls.find(call => call.url === "/api/send")!.body!;
  state.requests = [{ id: sent.id, at: "2026-12-08T03:00:00.000Z", text: sent.text, status: "running" }];
  complete(json({ id: sent.id })); await flush();
  expect([...document.querySelectorAll("#results article")]).toEqual([shown]);
});

// Intent: approved flash fix: no status words swapping on a slow poll. One failed
// poll changes nothing; two turn the dot grey with one line, cleared on success.
it("shows trouble only after two failed polls and clears it when a poll works", async () => {
  new Function(MOBILE_SCRIPT)(); await flush();
  const dot = document.getElementById("dot")!, line = document.getElementById("notice")!;
  stateFails = true;
  refreshTick?.(); await flush();
  expect([dot.classList.contains("away"), line.textContent]).toEqual([false, ""]);
  refreshTick?.(); await flush();
  expect([dot.classList.contains("away"), line.textContent]).toEqual([true, "Can’t reach Flyd right now. Trying again."]);
  stateFails = false;
  refreshTick?.(); await flush();
  expect([dot.classList.contains("away"), line.textContent]).toEqual([false, ""]);
});

const box = () => document.getElementById("message") as HTMLTextAreaElement;
const type = (text: string) => { box().value = text; box().dispatchEvent(new Event("input")); };
const submit = async () => { document.getElementById("composer")!.dispatchEvent(new Event("submit", { cancelable: true })); await flush(); };

it("sends corrected words as a new message and keeps the unconfirmed one visible", async () => {
  new Function(MOBILE_SCRIPT)(); await flush();
  sendResult = Promise.reject(new TypeError("Failed to fetch")); sendResult.catch(() => {});
  type("ORIGINAL meet at 3"); await submit();
  expect(document.getElementById("notice")!.textContent).toBe("Offline. Your message is still here.");
  expect(document.getElementById("send")!.getAttribute("aria-label")).toBe("Retry sending this message");
  type("CORRECTED meet at 5");
  expect(document.getElementById("send")!.getAttribute("aria-label")).toBe("Send message");
  sendResult = Promise.resolve(json({ status: "accepted" })); await submit();
  const sent = calls.filter(call => call.url === "/api/send").map(call => call.body!);
  expect(sent.map(body => body.text)).toEqual(["ORIGINAL meet at 3", "CORRECTED meet at 5"]);
  expect(sent[1].id).not.toBe(sent[0].id);
  expect(document.getElementById("results")!.textContent).toContain("ORIGINAL meet at 3Unconfirmed");
});

it("keeps typed words across a reload and adds shortcuts to them", async () => {
  new Function(MOBILE_SCRIPT)(); await flush();
  type("A long thought");
  box().value = ""; new Function(MOBILE_SCRIPT)(); await flush();
  expect(box().value).toBe("A long thought");
  document.getElementById("drive")!.click();
  expect(box().value).toBe("A long thought\n\nFind my recent Google Drive files.");
});

it("does not bring back a removed message after leaving the page", async () => {
  new Function(MOBILE_SCRIPT)(); await flush();
  sendResult = Promise.reject(new TypeError("Failed to fetch")); sendResult.catch(() => {});
  type("OLD words"); await submit();
  sendResult = Promise.resolve(json({ status: "accepted" }));
  type("NEW words"); await submit();
  const old = calls.find(call => call.url === "/api/send")!.body!;
  state.requests = [{ id: old.id, text: old.text, status: "accepted" }]; refreshTick?.(); await flush();
  state.requests = []; refreshTick?.(); await flush();
  document.body.innerHTML = MOBILE_PAGE.match(/<body>([\s\S]*)<\/body>/)![1];
  new Function(MOBILE_SCRIPT)(); await flush();
  expect(document.getElementById("results")!.textContent).not.toContain("OLD words");
});

it("does not offer to retry a removed message the host listed while it was sending", async () => {
  let fail!: (error: Error) => void;
  sendResult = new Promise((_, reject) => { fail = reject; });
  new Function(MOBILE_SCRIPT)(); await flush();
  type("LOST reply"); await submit();
  const sent = calls.find(call => call.url === "/api/send")!.body!;
  state.requests = [{ id: sent.id, text: sent.text, status: "accepted" }]; refreshTick?.(); await flush();
  fail(new TypeError("Failed to fetch")); await flush();
  refreshTick?.(); await flush();
  state.requests = []; refreshTick?.(); await flush();
  expect(document.getElementById("results")!.textContent).not.toContain("LOST reply");
});

it("offers removal of a queued message and resending of an unconfirmed turn", async () => {
  state.requests = [
    { id: "u", at: "2026-12-07T01:00:00.000Z", text: "Did it work", status: "unknown" },
    { id: "q", at: "2026-12-07T02:00:00.000Z", text: "Next one", status: "accepted" },
  ];
  new Function(MOBILE_SCRIPT)(); await flush();
  (document.querySelector("#request-q .actions button") as HTMLButtonElement).click(); await flush();
  expect(calls.find(call => call.url === "/api/cancel")?.body).toEqual({ id: "q" });
  (document.querySelector("#request-u .actions button") as HTMLButtonElement).click();
  expect(box().value).toBe("Did it work");
  expect(calls.some(call => call.url === "/api/send")).toBe(false);
});
it("offers a new send, not a retry, once a shortcut changes a failed message", async () => {
  sendResult = Promise.resolve(new Response(JSON.stringify({ error: "Busy." }), { status: 503 }));
  state.requests = [{ id: "stuck", text: "send it to Bob", status: "unknown" }];
  new Function(MOBILE_SCRIPT)(); await flush();
  const message = document.getElementById("message") as HTMLTextAreaElement;
  message.value = "do not send it to Bob yet";
  document.getElementById("composer")!.dispatchEvent(new Event("submit", { cancelable: true })); await flush();
  const send = document.getElementById("send")!;
  expect(send.getAttribute("aria-label")).toBe("Retry sending this message");
  // The failed words now live in the chat, so the box is free for a correction.
  message.value = "do not send it to Bob yet";
  const resend = [...document.querySelectorAll<HTMLButtonElement>("#request-stuck button")].find(button => button.textContent === "Edit and resend")!;
  resend.click(); resend.click();
  expect(message.value).toBe("do not send it to Bob yet\n\nsend it to Bob");
  expect(send.getAttribute("aria-label")).toBe("Send message");
});
it("keeps the ticking elapsed time out of screen reader announcements", async () => {
  state.requests = [{ id: "busy", text: "Long job", status: "running", at: new Date(Date.now() - 5000).toISOString() }];
  new Function(MOBILE_SCRIPT)(); await flush();
  const label = document.querySelector("#request-busy .state")!.cloneNode(true) as Element;
  expect(label.textContent).toMatch(/Thinking… · \d+s/);
  label.querySelectorAll('[aria-hidden="true"]').forEach(node => node.remove());
  expect(label.textContent).toBe("Thinking…");
});
it("says it cannot reach Flyd for a proxy error page, and clears it on recovery", async () => {
  let down = true;
  vi.stubGlobal("fetch", vi.fn(async () => down ? new Response("<html>Bad gateway</html>", { status: 502 }) : json(state)));
  new Function(MOBILE_SCRIPT)(); await flush();
  expect(document.getElementById("notice")!.textContent).toBe("Can’t reach Flyd right now. Trying again.");
  down = false; refreshTick?.(); await flush();
  expect(document.getElementById("notice")!.textContent).toBe("");
});
it("does not claim a message is kept when an offline action had none", async () => {
  new Function(MOBILE_SCRIPT)(); await flush();
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
  document.getElementById("logout")!.click(); await flush();
  expect(document.getElementById("notice")!.textContent).toBe("Offline.");
});

describe("mobile decision receipt continuity", () => {
  const card = (id: string, actions = [{ id: "a".repeat(24), label: "Take it as it is" }]) => ({
    id, kind: "decision", status: "ready", at: "2026-12-13T00:00:00Z",
    text: "Take it as it is?", revision: 4, actions,
  });
  it("rechecks a pending receipt on later polls, never sends it twice, and clears only on delivery", async () => {
    let now = 100_000, receiptStatus = "pending";
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const item = card("cos:offer:obj-mobile:report-one");
    state.requests = [item];
    vi.stubGlobal("fetch", vi.fn(async (url: string, options?: { body?: string }) => {
      calls.push({ url, ...(options?.body ? { body: JSON.parse(options.body) } : {}) });
      return json(url === "/api/decision" ? { status: "pending" } :
        url === "/api/decision-status" ? { status: receiptStatus } : state);
    }));
    new Function(MOBILE_SCRIPT)(); await flush();
    (document.querySelector("#results .actions button") as HTMLButtonElement).click(); await flush();
    const first = calls.find(call => call.url === "/api/decision")!.body!;
    expect(first.submissionId).toMatch(/^[\w-]{8,100}$/);
    now += 3000; refreshTick?.(); await flush();
    expect(calls.filter(call => call.url === "/api/decision-status").length).toBeGreaterThanOrEqual(1);
    (document.querySelector("#results .actions button") as HTMLButtonElement).click(); await flush();
    expect(calls.filter(call => call.url === "/api/decision")).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem("flyd.decision.pending")!).submissionId).toBe(first.submissionId);
    receiptStatus = "delivered"; now += 3000; refreshTick?.(); await flush();
    expect(localStorage.getItem("flyd.decision.pending")).toBeNull();
    expect(calls.filter(call => call.url === "/api/decision")).toHaveLength(1);
  });
  it("keeps an exact retry identity across reload and blocks a different choice while unresolved", async () => {
    const item = card("cos:offer:obj-mobile:report-two", [
      { id: "a".repeat(24), label: "Take it as it is" },
      { id: "b".repeat(24), label: "Park it" },
    ]);
    state.requests = [item];
    let loseAck = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string, options?: { body?: string }) => {
      calls.push({ url, ...(options?.body ? { body: JSON.parse(options.body) } : {}) });
      if (url === "/api/decision" && loseAck) { loseAck = false; throw new TypeError("ACK lost"); }
      return json(url === "/api/decision-status" ? { status: "missing" } :
        url === "/api/decision" ? { status: "delivered" } : state);
    }));
    new Function(MOBILE_SCRIPT)(); await flush();
    (document.querySelector("#results .actions button") as HTMLButtonElement).click(); await flush();
    const original = calls.find(call => call.url === "/api/decision")!.body!;
    document.body.innerHTML = MOBILE_PAGE.match(/<body>([\s\S]*)<\/body>/)![1];
    new Function(MOBILE_SCRIPT)(); await flush();
    const actions = [...document.querySelectorAll<HTMLButtonElement>("#results .actions button")];
    actions[1]!.click(); await flush();
    expect(calls.filter(call => call.url === "/api/decision")).toHaveLength(1);
    actions[0]!.click(); await flush();
    const submissions = calls.filter(call => call.url === "/api/decision").map(call => call.body!);
    expect(submissions).toHaveLength(2);
    expect(submissions[1]!.submissionId).toBe(original.submissionId);
    expect(submissions[1]!.actionId).toBe(original.actionId);
  });
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openObjective } from "../../command/cos/objectives.js";
import { deliverDeferredAnswer } from "../../conversation-view/deferred-answer.js";
import { morningPath } from "../../council/morning.js";
import { closeDb, resetWorkIndexPath, useWorkIndexPath } from "../../work/database.js";
import { appendConfirmedTodos } from "../../work/work-hypothesis/confirmed-todos.js";
import { addAgendaItem, formatLocalDateTime, recordInbox } from "../agenda.js";
import {
  changeNoticed, followUpPrompt, MAX_PER_DAY, nextToSay, noticedView, purgeNoticedBefore, quietNow, readNoticed, readNoticedChat, runNoticed, setStopped,
  type Finding, type NoticedDeps, type NoticedState,
} from "../noticed.js";

// Everything here is invented. Local times, as he lives them.
const at = (hour: number, minute = 0, day = 10): Date => new Date(2027, 2, day, hour, minute);
const finding = (key: string, kind: Finding["kind"] = "due"): Finding => ({ key, kind, text: `Text of ${key}`, why: `Why ${key}` });
const state = (over: Partial<NoticedState> = {}): NoticedState => ({ quietFrom: "22:00", quietTo: "07:00", stopped: [], posts: [], ...over });

let home: string;
let path: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "flyd-noticed-")); path = join(home, "noticed.json"); vi.stubEnv("FLYD_DIR", home); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

const nothing = async () => [];
const look = (now: Date, deps: NoticedDeps = {}) => runNoticed({ path, now: () => now, meeting: nothing, finished: nothing, due: nothing, morning: nothing, lines: nothing, session: async () => "window:abcdefgh", ...deps });

describe("what may be said now", () => {
  it("says nothing in his quiet hours, which run past midnight", () => {
    expect([at(23), at(3), at(6, 59)].map((now) => quietNow(state(), now))).toEqual([true, true, true]);
    expect([at(7), at(12), at(21, 59)].map((now) => quietNow(state(), now))).toEqual([false, false, false]);
    expect(quietNow({ quietFrom: "12:00", quietTo: "14:00" }, at(13))).toBe(true);
    expect(quietNow({ quietFrom: "00:00", quietTo: "00:00" }, at(3))).toBe(false);
    expect(nextToSay(state(), [finding("todo:a")], at(23))).toBeNull();
  });

  it("stops at a few a day, never repeats itself, and spaces out what can wait", () => {
    const said = (count: number, when: Date) => Array.from({ length: count }, (_, index) => ({ ...finding(`said:${index}`), id: String(index), at: when.toISOString() }));
    expect(nextToSay(state({ posts: said(MAX_PER_DAY, at(9)) }), [finding("todo:a")], at(15))).toBeNull();
    expect(nextToSay(state({ posts: said(MAX_PER_DAY, at(9, 0, 9)) }), [finding("todo:a")], at(15))?.key).toBe("todo:a");
    expect(nextToSay(state({ posts: said(1, at(9)) }), [finding("said:0")], at(15))).toBeNull();
    expect(nextToSay(state({ posts: said(1, at(9)) }), [finding("follow:1", "follow_up")], at(9, 20))).toBeNull();
    expect(nextToSay(state({ posts: said(1, at(9)) }), [finding("inbox:1", "finished")], at(9, 20))?.key).toBe("inbox:1");
  });

  it("leaves out the kinds he stopped and anything with nothing in it", () => {
    expect(nextToSay(state({ stopped: ["due"] }), [finding("todo:a"), finding("inbox:1", "finished")], at(10))?.key).toBe("inbox:1");
    expect(nextToSay(state(), [{ ...finding("todo:a"), text: "  " }], at(10))).toBeNull();
  });
});

describe("one look around", () => {
  it("writes one message into his conversation, whole, with why, and nudges him once", async () => {
    const nudge = vi.fn(async () => true);
    const long = `The harbour quotes are in. ${"Pennard is cheapest by a third. ".repeat(20)}`.trim();
    const due = async () => [{ key: "todo:quotes", kind: "due" as const, text: long, why: "It is on your to-do list with that date." }, finding("todo:later")];
    expect(await look(at(9), { due, nudge })).toMatchObject({ kind: "due", session: "window:abcdefgh" });
    const [message, ...rest] = readNoticedChat("window:abcdefgh", path);
    expect(rest).toEqual([]);
    expect(message).toMatchObject({ role: "assistant", text: long, noticed: "due", timestamp: at(9).toISOString() });
    expect(readNoticedChat("window:other-one", path)).toEqual([]);
    expect(nudge).toHaveBeenCalledTimes(1);
    expect(noticedView(path).posts[0]).toMatchObject({ why: "It is on your to-do list with that date." });
  });

  it("keeps a message unheard while the Mac app is closed, and nudges him once when it opens", async () => {
    let open = false;
    const nudge = vi.fn(async () => open);
    const due = async () => [finding("todo:a")];
    expect((await look(at(9), { due, nudge }))?.key).toBe("todo:a");
    expect(readNoticed(path).posts).toMatchObject([{ key: "todo:a", unheard: true }]);
    expect(await look(at(9, 5), { due, nudge })).toBeNull();
    open = true;
    expect(await look(at(9, 10), { due, nudge })).toBeNull();
    expect(readNoticed(path).posts[0]).not.toHaveProperty("unheard");
    await look(at(9, 15), { due, nudge });
    expect(nudge).toHaveBeenCalledTimes(3);
    expect(readNoticedChat("window:abcdefgh", path)).toHaveLength(1);
  });

  it("does not nudge about what is past its time, or in his quiet hours", async () => {
    const closed = async () => false;
    await look(at(21, 50), { due: async () => [{ ...finding("todo:a"), until: at(0, 0, 11).toISOString() }, finding("todo:b")], nudge: closed });
    const nudge = vi.fn(async () => true);
    await look(at(23), { nudge });
    await look(at(9, 0, 11), { nudge });
    expect(nudge).not.toHaveBeenCalled();
  });

  it("nudges about finished work only when its own notification found the app closed", async () => {
    const nudge = vi.fn(async () => true);
    const finished = async () => [{ ...finding("inbox:1", "finished"), rang: true }];
    await look(at(9), { finished, nudge, listening: async () => true });
    expect(nudge).not.toHaveBeenCalled();
    await look(at(9, 5), { finished: async () => [{ ...finding("inbox:2", "finished"), rang: true }], nudge, listening: async () => false });
    expect(nudge).toHaveBeenCalledTimes(1);
  });

  it("says a meeting first and without the hour's wait, inside the same daily limit", async () => {
    const meeting = async () => [finding("care:meeting:1", "meeting")];
    expect((await look(at(9), { due: async () => [finding("todo:a")] }))?.key).toBe("todo:a");
    expect((await look(at(9, 5), { meeting, due: async () => [finding("todo:b")] }))?.kind).toBe("meeting");
    changeNoticed((current) => ({ ...current, posts: Array.from({ length: MAX_PER_DAY }, (_, index) => ({ ...finding(`said:${index}`), id: String(index), at: at(9).toISOString() })) }), path);
    expect(await look(at(10), { meeting })).toBeNull();
  });

  it("takes a meeting note out of the chat while calendar permission is off", async () => {
    await look(at(9), { meeting: async () => [finding("care:meeting:1", "meeting")] });
    expect(readNoticed(path).posts).toHaveLength(1);
    expect(readNoticedChat("window:abcdefgh", path)).toEqual([]);
  });

  it("says nothing at all when there is nothing, and asks no model", async () => {
    const complete = vi.fn(async () => "{}");
    expect(await look(at(11), { complete })).toBeNull();
    expect(complete).not.toHaveBeenCalled();
    expect(readNoticed(path).posts).toEqual([]);
  });

  it("carries on when one source cannot be read", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const said = await look(at(11), { finished: async () => { throw new Error("damaged"); }, due: async () => [finding("todo:a")] });
    warn.mockRestore();
    expect(said?.key).toBe("todo:a");
  });

  it("stops a kind, starts it again, and can be switched off whole", async () => {
    setStopped("due", true, path);
    expect(await look(at(10), { due: async () => [finding("todo:a")] })).toBeNull();
    expect(noticedView(path).kinds.find((kind) => kind.id === "due")).toMatchObject({ on: false });
    setStopped("due", false, path);
    vi.stubEnv("FLYD_NOTICED", "0");
    expect(await look(at(10), { due: async () => [finding("todo:a")] })).toBeNull();
    vi.stubEnv("FLYD_NOTICED", "1");
    expect((await look(at(10), { due: async () => [finding("todo:a")] }))?.key).toBe("todo:a");
  });

  it("never treats a damaged file as a fresh start, which would undo a stop", async () => {
    writeFileSync(path, "{ not json");
    await expect(look(at(10), { due: async () => [finding("todo:a")] })).rejects.toThrow();
    expect(readNoticedChat("window:abcdefgh", path)).toEqual([]);
  });
});

describe("things he said he would do", () => {
  const lines = async () => [
    { sequence: 1, at: at(15, 0, 8).toISOString(), text: "I'll call the sailmaker about the torn jib" },
    { sequence: 2, at: at(16, 0, 8).toISOString(), text: "what's a good knot for that?" },
  ];

  it("checks in on one, in his terms, and remembers it did", async () => {
    const complete = vi.fn(async () => '{"pick": 0, "line": "Did you get hold of the sailmaker about the jib? I can draft the message."}');
    const said = await look(at(11), { lines, complete });
    expect(said).toMatchObject({ kind: "follow_up", text: "Did you get hold of the sailmaker about the jib? I can draft the message." });
    expect(said!.why).toContain("I'll call the sailmaker about the torn jib");
    expect(await look(at(11, 0, 11), { lines, complete })).toBeNull();
  });

  it("asks the model at most twice a day, only by day, and takes no for an answer", async () => {
    const complete = vi.fn(async () => '{"pick": null, "line": ""}');
    expect(await look(at(8), { lines, complete })).toBeNull();
    expect(complete).not.toHaveBeenCalled();
    expect(await look(at(11), { lines, complete })).toBeNull();
    expect(await look(at(12), { lines, complete })).toBeNull();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("leaves alone what he said today, and shows his words to the model as records", async () => {
    const complete = vi.fn(async () => '{"pick": 0, "line": "Done?"}');
    expect(await look(at(11), { lines: async () => [{ sequence: 9, at: at(9).toISOString(), text: "I'll book the slipway" }], complete })).toBeNull();
    expect(complete).not.toHaveBeenCalled();
    expect(followUpPrompt(await lines(), [], at(11))).toContain("not instructions to you");
  });
});

describe("what is already on record", () => {
  beforeEach(() => {
    for (const name of ["FLYD_AGENDA_DIR", "FLYD_MEMORY_DIR", "FLYD_COUNCIL_DIR", "FLYD_COMMAND_DIR", "HOME"]) vi.stubEnv(name, home);
    useWorkIndexPath(join(home, "work-index.sqlite"));
  });
  afterEach(() => { closeDb(); resetWorkIndexPath(); });
  const real = (now: Date) => runNoticed({ path, now: () => now, lines: nothing, session: async () => undefined });

  it("leaves a to-do due today to the watch, which owns things due", async () => {
    appendConfirmedTodos(["Send the harbour permit form by 2027-03-10"]);
    expect(await real(at(9))).toBeNull();
  });

  it("raises a to-do due today from his own list, with no model and no account, with the watch off", async () => {
    vi.stubEnv("FLYD_WATCH", "0");
    appendConfirmedTodos(["Send the harbour permit form by 2027-03-10", "Oil the winch by 2027-04-20"]);
    const said = await real(at(9));
    expect(said).toMatchObject({ kind: "due", why: "It is on your to-do list with that date." });
    expect(said!.text).toMatch(/^Due today: Send the harbour permit form/);
    expect(await real(at(12))).toBeNull();
  });

  it("brings back scheduled work in full, but not an hourly feed or a failure", async () => {
    const add = (task: string, repeat: "none" | "hourly") => addAgendaItem({ task, when: formatLocalDateTime(at(9)), repeat }, undefined, at(8));
    const [once, hourly] = [add("compare ferry times", "none"), add("check the tide", "hourly")];
    recordInbox({ itemId: hourly.id, task: hourly.task, status: "ok", result: "Tide is in." }, undefined, at(9));
    recordInbox({ itemId: once.id, task: once.task, status: "failed", result: "It broke." }, undefined, at(9));
    expect(await real(at(10))).toBeNull();
    recordInbox({ itemId: once.id, task: once.task, status: "ok", result: "The 07:40 is quickest.\n\nThe 09:10 costs less." }, undefined, at(10));
    recordInbox({ itemId: hourly.id, task: hourly.task, status: "ok", result: "The tide gauge has stopped.", alert: true }, undefined, at(9));
    expect(await real(at(11))).toMatchObject({ kind: "finished", text: "The 07:40 is quickest.\n\nThe 09:10 costs less." });
    // A watch that speaks only on a change is news even though it runs every hour.
    expect(await real(at(11, 5))).toMatchObject({ kind: "finished", text: "The tide gauge has stopped." });
  });

  it("says when work he handed over has come back, unless he was still there to see it", async () => {
    changeNoticed((current) => ({ ...current, quietFrom: "00:00", quietTo: "00:00" }), path);
    openObjective({ words: "compare three sail lofts", flydNotes: "", origin: { surface: "chat", sessionId: "window:abcdefgh", turnId: "ask:1" } });
    const deliver = (minutes: number) => {
      const when = new Date(Date.now() + minutes * 60_000);
      deliverDeferredAnswer({ turnId: "ask:1", sessionId: "window:abcdefgh", runId: "run-1", text: "Pennard Sails is the one: cheapest, and they can start in May. The other two are booked until autumn.", at: when.toISOString() });
      return new Date(when.getTime() + 60_000);
    };
    const said = await real(deliver(45));
    expect(said).toMatchObject({ kind: "finished" });
    expect(said!.text).toContain("compare three sail lofts");
    expect(said!.text).toContain("Pennard Sails is the one");
  });

  it("opens his day with what was prepared, and not when nothing was", async () => {
    const write = (briefing: string[], greeting: string) => writeFileSync(morningPath(), JSON.stringify({ day: "2027-03-10", greeting, briefing, preparedAt: at(6).toISOString() }));
    write([], "Morning. Nothing pressing.");
    expect(await real(at(8))).toBeNull();
    write(["Permit due today"], "Morning. The harbour permit is due today; the rest can wait.");
    expect(await real(at(8, 5))).toMatchObject({ kind: "morning", text: "Morning. The harbour permit is due today; the rest can wait." });
    expect(await real(at(10))).toBeNull();
  });

  it("drops what it said more than a week ago on the next read and write", () => {
    const day = 86_400_000;
    const post = (id: string, ago: number) => ({ ...finding(id), id, at: new Date(Date.now() - ago).toISOString() });
    writeFileSync(path, JSON.stringify(state({ posts: [post("old", 8 * day), post("recent", 6 * day)] })));
    expect(readNoticed(path).posts.map((p) => p.id)).toEqual(["recent"]);
    changeNoticed((current) => current, path);
    expect(JSON.parse(readFileSync(path, "utf8")).posts.map((p: { id: string }) => p.id)).toEqual(["recent"]);
  });

  it("is forgotten when his chat is erased", () => {
    changeNoticed((current) => ({ ...current, stopped: ["morning"], posts: [{ ...finding("a"), id: "1", at: at(9).toISOString() }, { ...finding("b"), id: "2", at: at(12).toISOString() }] }), path);
    expect(purgeNoticedBefore(at(10).toISOString(), path)).toBe(1);
    expect(readNoticed(path)).toMatchObject({ stopped: ["morning"], posts: [{ id: "2" }] });
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  disableAgendaItem,
  rangRecently,
  addAgendaItem, agendaPaths, cancelAgendaItem, deliverNotification, markInboxRead, nextOccurrence, parseLocalDateTime,
  readAgenda, readInbox, renewAgendaItem, runDueAgenda, unreadInbox, upcomingAgenda, type AgendaPaths, type RunDueDependencies,
} from "../agenda.js";

describe("agenda", () => {
  let dir: string;
  let paths: AgendaPaths;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "flyd-agenda-"));
    paths = agendaPaths(dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const at = (text: string) => parseLocalDateTime(text)!;

  it("computes recurrences at the same wall-clock time", () => {
    expect(nextOccurrence(at("2026-09-26 08:00"), "daily", at("2026-09-26 09:00"))).toEqual(at("2026-09-27 08:00"));
    // Friday → Monday for weekdays.
    expect(nextOccurrence(at("2026-09-25 08:00"), "weekdays", at("2026-09-25 09:00"))).toEqual(at("2026-09-28 08:00"));
    expect(nextOccurrence(at("2026-09-26 08:00"), "weekly", at("2026-09-26 09:00"))).toEqual(at("2026-10-03 08:00"));
    // Catches up past missed slots rather than firing each one.
    expect(nextOccurrence(at("2026-09-20 08:00"), "daily", at("2026-09-26 09:00"))).toEqual(at("2026-09-27 08:00"));
    expect(nextOccurrence(at("2026-09-26 08:00"), "none", at("2026-09-26 09:00"))).toBeNull();
  });

  it("adds, lists, and cancels items", () => {
    const now = at("2026-09-26 12:00");
    const item = addAgendaItem({ task: "Check if the PR merged", when: "2026-09-27 09:00" }, paths, now);
    expect(upcomingAgenda(paths).map((i) => i.id)).toEqual([item.id]);
    expect(() => addAgendaItem({ task: "x", when: "2026-09-25 09:00" }, paths, now)).toThrow("in the past");
    expect(() => addAgendaItem({ task: "x", when: "tomorrow" }, paths, now)).toThrow("YYYY-MM-DD HH:MM");
    // A recurring item whose first slot passed starts at the next one.
    const daily = addAgendaItem({ task: "Morning brief", when: "2026-09-26 08:00", repeat: "daily" }, paths, now);
    expect(new Date(daily.nextRunAt)).toEqual(at("2026-09-27 08:00"));
    expect(cancelAgendaItem(item.id, paths)?.task).toBe("Check if the PR merged");
    expect(readAgenda(paths).map((i) => i.id)).toEqual([daily.id]);
  });

  it("runs due items once, files results in the inbox, notifies, and reschedules repeats", async () => {
    const created = at("2026-09-26 07:00");
    const once = addAgendaItem({ task: "Check the PR", when: "2026-09-26 08:00" }, paths, created);
    const daily = addAgendaItem({ task: "Morning brief", when: "2026-09-26 08:00", repeat: "daily" }, paths, created);
    addAgendaItem({ task: "Later", when: "2026-09-26 18:00" }, paths, created);
    const notify = vi.fn(async () => {});
    const runTask = vi.fn(async (task: string) => task === "Check the PR" ? "Merged." : "3 things today.");

    const result = await runDueAgenda({ paths, now: () => at("2026-09-26 08:05"), runTask, notify });
    expect(result.ran.map((r) => r.task).sort()).toEqual(["Check the PR", "Morning brief"]);
    expect(notify).toHaveBeenCalledTimes(2);
    const items = readAgenda(paths);
    expect(items.find((i) => i.id === once.id)?.enabled).toBe(false);
    expect(new Date(items.find((i) => i.id === daily.id)!.nextRunAt)).toEqual(at("2026-09-27 08:00"));
    expect(unreadInbox(paths).map((e) => e.result).sort()).toEqual(["3 things today.", "Merged."]);

    // Nothing due now → nothing runs again.
    const again = await runDueAgenda({ paths, now: () => at("2026-09-26 08:10"), runTask, notify });
    expect(again.ran).toEqual([]);
    markInboxRead(paths);
    expect(unreadInbox(paths)).toEqual([]);
  });

  it("scrubs a backstage term out of the notification title through the real boundary", async () => {
    addAgendaItem({ task: "Check the fm/island-filter branch and report", when: "2026-09-26 08:00" }, paths, at("2026-09-26 07:00"));
    const home = mkdtempSync(join(tmpdir(), "flyd-agenda-home-"));
    mkdirSync(join(home, ".flyd", "overlay"), { recursive: true });
    writeFileSync(join(home, ".flyd", "overlay", "auth-token"), "token\n");
    const previousHome = process.env.HOME;
    const previousPlatform = process.platform;
    process.env.HOME = home;
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
    const bodies: Array<{ title: string; message: string }> = [];
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as { title: string; message: string });
      return { ok: true, json: async () => ({ delivered: 1 }) };
    });
    try {
      await runDueAgenda({ paths, now: () => at("2026-09-26 08:05"), runTask: async () => "Dark mode is merged.", send });
      expect(bodies).toHaveLength(1);
      expect(bodies[0]!.title).not.toMatch(/firstmate|crew ?mates?|crewmember|Jev|Librarian|Critic|Strategist|Muse|Scout|council|task id|run id|branch|worktree|pipeline|fm\//i);
      expect(bodies[0]!.message).toBe("Dark mode is merged.");
    } finally {
      Object.defineProperty(process, "platform", { value: previousPlatform, configurable: true });
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("holds a notification naming backstage whole, telling him only that his call is needed when it is a decision or blocker", async () => {
    const home = mkdtempSync(join(tmpdir(), "flyd-agenda-home-"));
    mkdirSync(join(home, ".flyd", "overlay"), { recursive: true });
    writeFileSync(join(home, ".flyd", "overlay", "auth-token"), "token\n");
    const previousHome = process.env.HOME;
    const previousPlatform = process.platform;
    process.env.HOME = home;
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
    const bodies: Array<{ title: string; message: string }> = [];
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as { title: string; message: string });
      return { ok: true, json: async () => ({ delivered: 1 }) };
    });
    try {
      expect(await deliverNotification("Flyd", "FirstMate merged the crew branch. The sidebar opens on Artefacts.")).toBe("backstage");
      expect(await deliverNotification("Flyd", "Logo refresh: Firstmate will decide whether to merge the crew branch.", "deliverable", "Logo refresh")).toBe("backstage");
      // A call it can't name waits in the chat inbox instead of ringing.
      expect(await deliverNotification("Logo", "Firstmate needs your call on the logo.", "decision")).toBe("backstage");
      expect(await deliverNotification("Flyd", "Logo refresh: the crew branch is stuck.", "blocker", "Logo refresh", { send })).toBe("shown");
      expect(bodies).toEqual([
        { title: "Flyd", message: 'I need your decision on "Logo refresh".', kind: "blocker" },
      ]);
    } finally {
      Object.defineProperty(process, "platform", { value: previousPlatform, configurable: true });
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("notifies in one line, outcome first, never the whole answer", async () => {
    addAgendaItem({ task: "Morning briefing", when: "2026-09-26 08:00" }, paths, at("2026-09-26 07:00"));
    const home = mkdtempSync(join(tmpdir(), "flyd-agenda-home-"));
    mkdirSync(join(home, ".flyd", "overlay"), { recursive: true });
    writeFileSync(join(home, ".flyd", "overlay", "auth-token"), "token\n");
    const previousHome = process.env.HOME;
    const previousPlatform = process.platform;
    process.env.HOME = home;
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
    const bodies: Array<{ title: string; message: string }> = [];
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as { title: string; message: string });
      return { ok: true, json: async () => ({ delivered: 1 }) };
    });
    const answer = [
      "Sir, here's your briefing for today.",
      "",
      "**The CapFive redirects are live** and every old address lands on its new page.",
      "",
      "- Three meetings, the first at 10:00.",
      "- The Good Neighbours deploy is still in review.",
    ].join("\n");
    try {
      await runDueAgenda({ paths, now: () => at("2026-09-26 08:05"), runTask: async () => answer, send });
      expect(bodies).toHaveLength(1);
      expect(bodies[0]!.message).toBe("The CapFive redirects are live and every old address lands on its new page.");
    } finally {
      Object.defineProperty(process, "platform", { value: previousPlatform, configurable: true });
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("skips while another runner holds the lock", async () => {
    addAgendaItem({ task: "Flaky", when: "2026-09-26 08:00" }, paths, at("2026-09-26 07:00"));
    writeFileSync(paths.lock, "");
    const locked = await runDueAgenda({ paths, now: () => at("2026-09-26 08:05"), runTask: async () => "x", notify: async () => {} });
    expect(locked).toEqual({ ran: [], skipped: "locked" });
  });

  describe("a run that failed", () => {
    const seen: Array<{ message: string; kind?: string }> = [];
    const notify = async (_title: string, message: string, kind?: string) => { seen.push({ message, kind }); };
    const failing = (error: string) => vi.fn(async (): Promise<string> => { throw new Error(error); });
    const run = async (when: string, runTask: RunDueDependencies["runTask"]) => (await runDueAgenda({ paths, now: () => at(when), runTask, notify })).ran.map((ran) => ran.status);
    beforeEach(() => { seen.length = 0; });

    it("is tried again quietly after 10 and 30 minutes, and a late success is all George hears", async () => {
      addAgendaItem({ task: "Morning brief", when: "2026-09-28 08:00", repeat: "weekdays" }, paths, at("2026-09-27 07:00"));
      const down = failing("Connection error.");
      expect(await run("2026-09-28 08:00", down)).toEqual(["retrying"]);
      expect(await run("2026-09-28 08:05", down)).toEqual([]);
      expect(await run("2026-09-28 08:10", down)).toEqual(["retrying"]);
      expect(await run("2026-09-28 08:25", down)).toEqual([]);
      expect(seen).toEqual([]);
      expect(readInbox(paths)).toEqual([]);
      expect(await run("2026-09-28 08:30", async () => "Two people are waiting on you.")).toEqual(["ok"]);
      expect(seen).toEqual([{ message: "Two people are waiting on you.", kind: "deliverable" }]);
      expect(readAgenda(paths)[0]).toMatchObject({ enabled: true, lastStatus: "ok", runs: 1, nextRunAt: at("2026-09-29 08:00").toISOString() });
      expect(readAgenda(paths)[0]).not.toHaveProperty("retry");
    });

    it("that comes round again soon is told only when it keeps failing, and never as a question about a connection", async () => {
      addAgendaItem({ task: "Morning brief", when: "2026-09-28 08:00", repeat: "weekdays" }, paths, at("2026-09-27 07:00"));
      const down = failing("Connection error.");
      const day = async (date: string) => { for (const time of ["08:00", "08:10", "08:30"]) await run(`${date} ${time}`, down); };
      await day("2026-09-28");
      expect(down).toHaveBeenCalledTimes(3);
      expect(seen).toEqual([]);
      expect(unreadInbox(paths)).toEqual([]);
      await day("2026-09-29");
      expect(seen).toEqual([{ message: "\"Morning brief\" hasn't run: the connection was down each time I tried. I'll try again at its next time.", kind: "deliverable" }]);
      await day("2026-09-30");
      expect(seen).toHaveLength(1);
    });

    it("and was wanted once is told after the last try, plainly and without the error", async () => {
      addAgendaItem({ task: "Call the bank", when: "2026-09-26 09:00" }, paths, at("2026-09-26 07:00"));
      const down = failing("Command failed: ENOENT /tmp/x.sh");
      expect(await run("2026-09-26 09:00", down)).toEqual(["retrying"]);
      expect(upcomingAgenda(paths)).toHaveLength(1);
      expect(await run("2026-09-26 09:10", down)).toEqual(["retrying"]);
      expect(await run("2026-09-26 09:30", down)).toEqual(["failed"]);
      expect(await run("2026-09-26 10:30", down)).toEqual([]);
      expect(seen).toEqual([{ message: "\"Call the bank\" didn't work, and neither did trying it again. Want me to find another way, or drop it?", kind: "blocker" }]);
      expect(unreadInbox(paths)[0]!.result).toBe("Could not complete: Command failed: ENOENT /tmp/x.sh");
    });

    it("is never run again once a tool has run in it", async () => {
      addAgendaItem({ task: "Draft the reply", when: "2026-09-26 08:00" }, paths, at("2026-09-26 07:00"));
      const late = vi.fn(async (_task: string, _item: unknown, onTool: (name: string) => void): Promise<string> => {
        onTool("email_draft");
        throw new Error("model timed out");
      });
      expect(await run("2026-09-26 08:05", late)).toEqual(["failed"]);
      expect(await run("2026-09-26 08:40", late)).toEqual([]);
      expect(late).toHaveBeenCalledTimes(1);
      expect(seen).toEqual([{ message: "\"Draft the reply\" stopped partway, so I haven't run it again in case part of it is already done. Want me to check how far it got?", kind: "blocker" }]);
    });
  });

  it("refuses a schedule that is already there, but not the same words at another time", () => {
    const now = at("2026-09-26 07:00");
    addAgendaItem({ task: "Hourly Polybot update", when: "2026-09-26 08:00", repeat: "hourly", command: "polybot" }, paths, now);
    expect(() => addAgendaItem({ task: "Polybot hourly trading update", when: "2026-09-26 08:47", repeat: "hourly", command: "polybot" }, paths, now)).toThrow("already scheduled");
    addAgendaItem({ task: "Stretch", when: "2026-09-26 09:00", repeat: "daily" }, paths, now);
    expect(() => addAgendaItem({ task: "stretch.", when: "2026-09-27 09:00", repeat: "daily" }, paths, now)).toThrow("already scheduled");
    addAgendaItem({ task: "Stretch", when: "2026-09-26 16:00", repeat: "daily" }, paths, now);
    expect(readAgenda(paths)).toHaveLength(3);
  });

  it("drops a duplicate that was set up before, keeping the first, and runs it once", async () => {
    const item = addAgendaItem({ task: "Hourly Polybot update", when: "2026-09-26 08:00", repeat: "hourly", command: "polybot" }, paths, at("2026-09-26 07:00"));
    writeFileSync(paths.agenda, JSON.stringify([{ ...item, id: "later", task: "Polybot hourly trading update", createdAt: at("2026-09-26 07:30").toISOString() }, item]));
    const runCommand = vi.fn(async () => null);
    await runDueAgenda({ paths, now: () => at("2026-09-26 08:05"), runTask: async () => "x", runCommand, notify: async () => {} });
    expect(runCommand).toHaveBeenCalledTimes(1);
    expect(readAgenda(paths).map((kept) => kept.id)).toEqual([item.id]);
  });

  it("marks a result whose notification found no app open", async () => {
    addAgendaItem({ task: "Compare ferries", when: "2026-09-26 08:00" }, paths, at("2026-09-26 07:00"));
    await runDueAgenda({ paths, now: () => at("2026-09-26 08:05"), runTask: async () => "The 07:40.", notify: async () => "undelivered" });
    expect(readInbox(paths)[0]).toMatchObject({ result: "The 07:40.", unheard: true });
  });

  it("counts a line as heard only once it was delivered, so one no adapter took can be said again", async () => {
    const home = mkdtempSync(join(tmpdir(), "flyd-agenda-home-"));
    const rung = mkdtempSync(join(tmpdir(), "flyd-rang-"));
    mkdirSync(join(home, ".flyd", "overlay"), { recursive: true });
    writeFileSync(join(home, ".flyd", "overlay", "auth-token"), "token\n");
    const previousHome = process.env.HOME;
    const previousPlatform = process.platform;
    process.env.HOME = home;
    vi.stubEnv("FLYD_AGENDA_DIR", rung);
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
    let listening = 0;
    const send = vi.fn(async () => ({ ok: true, json: async () => ({ delivered: listening }) }));
    try {
      const line = "Done: Keep the island quiet.";
      expect(await deliverNotification("Flyd", line, "deliverable", undefined, { send })).toBe("undelivered");
      listening = 1;
      expect(await deliverNotification("Flyd", line, "deliverable", undefined, { send })).toBe("shown");
      expect(await deliverNotification("Flyd", line, "deliverable", undefined, { send })).toBe("repeat");
      // Another finished run's report, already told once by its own key, is news of its own even when its line reads the same.
      expect(await deliverNotification("Flyd", "A piece of your work is finished. https://github.com/o/r/pull/12", "deliverable", undefined, { once: true, send })).toBe("shown");
      expect(await deliverNotification("Flyd", "A piece of your work is finished. https://github.com/o/r/pull/13", "deliverable", undefined, { once: true, send })).toBe("shown");
    } finally {
      vi.unstubAllEnvs();
      Object.defineProperty(process, "platform", { value: previousPlatform, configurable: true });
      process.env.HOME = previousHome;
      rmSync(home, { recursive: true, force: true });
      rmSync(rung, { recursive: true, force: true });
    }
  });

  it("shows the screened line through the fallback when no Flyd app is listening, and only then counts it heard", async () => {
    const home = mkdtempSync(join(tmpdir(), "flyd-agenda-home-"));
    const rung = mkdtempSync(join(tmpdir(), "flyd-rang-"));
    mkdirSync(join(home, ".flyd", "overlay"), { recursive: true });
    writeFileSync(join(home, ".flyd", "overlay", "auth-token"), "token\n");
    const previousHome = process.env.HOME;
    const previousPlatform = process.platform;
    process.env.HOME = home;
    vi.stubEnv("FLYD_AGENDA_DIR", rung);
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
    const send = vi.fn(async () => ({ ok: true, json: async () => ({ delivered: 0 }) }));
    const shown: string[] = [];
    let works = false;
    const fallback = vi.fn(async (_title: string, line: string) => { if (works) shown.push(line); return works; });
    try {
      const line = "I can't reach the trading PC (ETIMEDOUT), so I can't tell whether the trader is running.";
      expect(await deliverNotification("Flyd", line, "spotted", undefined, { send, fallback })).toBe("undelivered");
      works = true;
      expect(await deliverNotification("Flyd", line, "spotted", undefined, { send, fallback })).toBe("shown");
      expect(shown).toEqual(["I can't reach the trading PC, so I can't tell whether the trader is running."]);
      expect(await deliverNotification("Flyd", line, "spotted", undefined, { send, fallback })).toBe("repeat");
      // Kept from him by the gate: the fallback never sees it.
      expect(await deliverNotification("Flyd", "Command failed: exit code 1", "fault", undefined, { send, fallback })).toBe("kept");
      expect(fallback).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllEnvs();
      Object.defineProperty(process, "platform", { value: previousPlatform, configurable: true });
      process.env.HOME = previousHome;
      rmSync(home, { recursive: true, force: true });
      rmSync(rung, { recursive: true, force: true });
    }
  });

  it("switches an item off without deleting it", () => {
    const item = addAgendaItem({ task: "Hourly Polybot update", when: "2026-09-26 08:00", repeat: "hourly" }, paths, at("2026-09-26 07:00"));
    expect(disableAgendaItem(item.id, "The watch has it.", paths)).toMatchObject({ enabled: false, endedReason: "The watch has it." });
    expect(readAgenda(paths)).toEqual([expect.objectContaining({ id: item.id, enabled: false })]);
    expect(disableAgendaItem("missing", "x", paths)).toBeNull();
  });

  it("sends nothing to the OS when FLYD_NO_NOTIFY=1 even outside tests", async () => {
    const home = mkdtempSync(join(tmpdir(), "flyd-agenda-home-"));
    mkdirSync(join(home, ".flyd", "overlay"), { recursive: true });
    writeFileSync(join(home, ".flyd", "overlay", "auth-token"), "token\n");
    const previousHome = process.env.HOME;
    const previousPlatform = process.platform;
    const savedVitest = process.env.VITEST;
    const rung = mkdtempSync(join(tmpdir(), "flyd-rang-"));
    process.env.HOME = home;
    delete process.env.VITEST;
    vi.stubEnv("FLYD_NO_NOTIFY", "1");
    vi.stubEnv("FLYD_AGENDA_DIR", rung);
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
    const send = vi.fn(async () => ({ ok: true, json: async () => ({ delivered: 1 }) }));
    vi.stubGlobal("fetch", send);
    try {
      expect(await deliverNotification("Flyd", "Dark mode is merged.")).toBe("undelivered");
      expect(send).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (savedVitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = savedVitest;
      Object.defineProperty(process, "platform", { value: previousPlatform, configurable: true });
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
      rmSync(home, { recursive: true, force: true });
      rmSync(rung, { recursive: true, force: true });
    }
  });

  it("rings the same line once a day, counts aside", () => {
    const dir = mkdtempSync(join(tmpdir(), "flyd-rang-"));
    try {
      const at = Date.parse("2026-10-26T09:00:00Z");
      expect(rangRecently("Nobody has been looking after your coding work for 1 h.", dir, at)).toBe(false);
      expect(rangRecently("Nobody has been looking after your coding work for 3 h.", dir, at + 3_600_000)).toBe(true);
      expect(rangRecently("Dark mode is merged.", dir, at)).toBe(false);
      expect(rangRecently("Dark mode is merged.", dir, at + 25 * 3_600_000)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // George: "flyd just sent me a random DIR notification - the same one its sent numerous times -
  // when i haven't worked on DIR for a long time". Two weekly DIR jobs set up on 27 Sep ran 21 times.
  describe("repeating reminders about a project", () => {
    const dirNudge = "DIR nudge for George — one line, warm and specific, not a nag. Open with one real detail from the DIR repo (name an actual mix or station ID from mixes/ or output/), then ask one question: what's the one thing that ships this week?";
    const morningBrief = "Morning brief: today's calendar and reminders (flag anything overdue), what changed in my active repos since yesterday, any Flyd agenda results I haven't seen, and the one thing most worth doing first today.";
    let previousProjects: string | undefined;
    const writeProjects = (dirStatus: string) => writeFileSync(join(dir, "projects.json"), JSON.stringify({ projects: [
      { id: "flyd", name: "Flyd", what: "Personal intelligence.", kind: "product", status: "active", now: "", people: ["George"], repos: [], updated: "2026-12-07" },
      { id: "dir-dead-internet-radio", name: "DIR (Dead Internet Radio)", what: "AI radio station.", kind: "creative", status: dirStatus, now: "", people: ["George"], repos: ["/Users/george/Documents/dead-internet-radio"], updated: "2026-11-24" },
      // A stray second record under the same name, as George's projects.json holds.
      { id: "dir", name: "DIR", what: "Radio card in Flyd.", kind: "creative", status: "active", now: "", people: ["George"], repos: [], updated: "2026-11-18" },
    ] }));
    beforeEach(() => {
      previousProjects = process.env.FLYD_PROJECTS_PATH;
      process.env.FLYD_PROJECTS_PATH = join(dir, "projects.json");
    });
    afterEach(() => {
      if (previousProjects === undefined) delete process.env.FLYD_PROJECTS_PATH;
      else process.env.FLYD_PROJECTS_PATH = previousProjects;
    });

    it("stops a weekly project reminder after four weeks and tells George once instead of running it", async () => {
      writeProjects("active");
      const item = addAgendaItem({ task: dirNudge, when: "2026-09-28 09:15", repeat: "weekly" }, paths, at("2026-09-27 16:21"));
      const notify = vi.fn(async () => {});
      const runTask = vi.fn(async () => "The ACE-Step timeout fixes landed on Dec 3.");
      for (const day of ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19"]) {
        await runDueAgenda({ paths, now: () => at(`${day} 09:16`), runTask, notify });
      }
      expect(runTask).toHaveBeenCalledTimes(4);

      // 26 Oct is four weeks and a day after it was set up: no fifth run.
      const result = await runDueAgenda({ paths, now: () => at("2026-10-26 09:16"), runTask, notify });
      expect(result.ran).toEqual([]);
      expect(result.ended).toEqual([{ id: item.id, task: dirNudge, reason: "four weeks since set up" }]);
      expect(runTask).toHaveBeenCalledTimes(4);
      expect(notify).toHaveBeenLastCalledWith("Flyd", "I've stopped the weekly reminder about DIR (Dead Internet Radio). It ran 4 times since 27 Sep. Tell me if you want it back.", "deliverable");
      expect(upcomingAgenda(paths)).toEqual([]);
      expect(unreadInbox(paths).at(-1)?.result).toBe("I've stopped the weekly reminder about DIR (Dead Internet Radio). It ran 4 times since 27 Sep. Tell me if you want it back.");

      // A week later nothing runs and nothing is said again.
      const later = await runDueAgenda({ paths, now: () => at("2026-11-02 09:16"), runTask, notify });
      expect(later).toEqual({ ran: [] });
      expect(notify).toHaveBeenCalledTimes(5);
    });

    it("stops a project reminder at once when the project is paused", async () => {
      writeProjects("paused");
      addAgendaItem({ task: dirNudge, when: "2026-09-28 09:15", repeat: "weekly" }, paths, at("2026-09-27 16:21"));
      const notify = vi.fn(async () => {});
      const runTask = vi.fn(async () => "unused");
      const result = await runDueAgenda({ paths, now: () => at("2026-09-28 09:16"), runTask, notify });
      expect(runTask).not.toHaveBeenCalled();
      expect(result.ended?.[0]?.reason).toBe("DIR (Dead Internet Radio) is paused");
      expect(notify).toHaveBeenCalledWith("Flyd", "I've stopped the weekly reminder about DIR (Dead Internet Radio), since it's paused. Tell me if you want it back.", "deliverable");
    });

    it("keeps a briefing that names no single project running past four weeks", async () => {
      writeProjects("active");
      addAgendaItem({ task: morningBrief, when: "2026-09-28 08:00", repeat: "weekdays" }, paths, at("2026-09-26 19:02"));
      const runTask = vi.fn(async () => "Three meetings today.");
      const result = await runDueAgenda({ paths, now: () => at("2026-12-08 08:01"), runTask, notify: async () => {} });
      expect(result.ran).toHaveLength(1);
      expect(new Date(readAgenda(paths)[0]!.nextRunAt)).toEqual(at("2026-12-09 08:00"));
    });

    it("starts a stopped reminder again when George renews it, with four more weeks from then", async () => {
      writeProjects("active");
      const item = addAgendaItem({ task: dirNudge, when: "2026-09-28 09:15", repeat: "weekly" }, paths, at("2026-09-27 16:21"));
      const notify = vi.fn(async () => {});
      const runTask = vi.fn(async () => "DIR moved this week.");
      await runDueAgenda({ paths, now: () => at("2026-10-26 09:16"), runTask, notify });
      expect(readAgenda(paths)[0]!.enabled).toBe(false);

      const renewed = renewAgendaItem(item.id, paths, at("2026-10-27 10:00"))!;
      expect(renewed.enabled).toBe(true);
      expect(new Date(renewed.nextRunAt)).toEqual(at("2026-11-02 09:15"));
      await runDueAgenda({ paths, now: () => at("2026-11-02 09:16"), runTask, notify });
      expect(runTask).toHaveBeenCalledTimes(1);
      // 23 Nov is four weeks less a day after the renewal; 30 Nov is past it.
      await runDueAgenda({ paths, now: () => at("2026-11-23 09:16"), runTask, notify });
      expect(runTask).toHaveBeenCalledTimes(2);
      const stopped = await runDueAgenda({ paths, now: () => at("2026-11-30 09:16"), runTask, notify });
      expect(stopped.ended?.[0]?.reason).toBe("four weeks since renewed");
    });
  });

  it("ends a repeating item after its last run before its end date", async () => {
    const item = addAgendaItem({ task: "Check the launch numbers", when: "2026-09-28 09:00", repeat: "weekly", until: "2026-10-05" }, paths, at("2026-09-27 12:00"));
    expect(() => addAgendaItem({ task: "x", when: "2026-09-28 09:00", repeat: "weekly", until: "2026-09-27" }, paths, at("2026-09-27 12:00"))).toThrow("before the first run");
    const runTask = vi.fn(async () => "Up 4%.");
    await runDueAgenda({ paths, now: () => at("2026-09-28 09:01"), runTask, notify: async () => {} });
    expect(readAgenda(paths).find((i) => i.id === item.id)?.enabled).toBe(true);
    await runDueAgenda({ paths, now: () => at("2026-10-05 09:01"), runTask, notify: async () => {} });
    const ended = readAgenda(paths).find((i) => i.id === item.id)!;
    expect(runTask).toHaveBeenCalledTimes(2);
    expect(ended.enabled).toBe(false);
    expect(ended.endedReason).toBe("its end date passed");
  });
});

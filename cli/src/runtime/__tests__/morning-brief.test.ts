import Database from "better-sqlite3";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatLocalDateTime } from "../agenda.js";
import { agendaTaskMessage, briefSince } from "../agenda-runner.js";
import { withHiddenApp } from "../personal-tools.js";
import { COULD_NOT_READ_MAIL, mailLines, queryMail, WHATSAPP_NOT_LINKED, whatsappLines } from "../waiting-messages.js";
import { WhatsAppStore } from "../../connectors/whatsapp-store.js";
import { carriesUntoldNews, composeMorning, isMorningBriefTask, markNewsTold, UNTOLD_NEWS } from "../session-briefing.js";
import type { Edition } from "../../council/scout.js";

// One morning: every surface (session opening, prepared morning, daily brief,
// the weekday agenda brief that reaches him as a notification) renders the
// lines composeMorning gathers, and today's news is in them until he is told.

const FULL_PROFILE = "## About me\n- x\n## People\n- x\n## Routines\n- x\n## Goals\n- x\n";

describe("the morning brief agenda job", () => {
  let dir: string;
  let previous: string | undefined;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "flyd-morning-"));
    previous = process.env.FLYD_SCOUT_DIR;
    process.env.FLYD_SCOUT_DIR = dir;
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.FLYD_SCOUT_DIR;
    else process.env.FLYD_SCOUT_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  function writeEdition(now: Date): void {
    const edition: Edition = { date: formatLocalDateTime(now).slice(0, 10), generatedAt: now.toISOString(), topics: ["Hardware Hacking"], items: [
      { n: 1, title: "DOOM on a $30 clamp meter", url: "https://hackaday.test/doom", source: "Hackaday", topic: "Hardware Hacking", why: "any screen becomes a console", kind: "relevant" },
    ] };
    writeFileSync(join(dir, "edition-latest.json"), JSON.stringify(edition));
  }

  it("recognises George's morning brief, however he worded the rest", () => {
    expect(isMorningBriefTask("Morning brief: today's calendar and reminders (flag anything overdue), what changed in my active repos since yesterday")).toBe(true);
    expect(isMorningBriefTask("morning briefing please")).toBe(true);
    expect(isMorningBriefTask("DIR nudge for George — one line")).toBe(false);
  });

  it("writes the brief from the composed morning and always carries the untold news", async () => {
    const now = new Date();
    writeEdition(now);
    const morning = await composeMorning({ now: () => now, peek: true, loadCalendar: async () => ["10:00 Call with Sam"], readProfile: () => FULL_PROFILE });
    expect(carriesUntoldNews(morning)).toBe(true);
    const message = agendaTaskMessage("Morning brief: today's news, calendar and reminders", { repeat: "weekdays" }, morning);
    expect(message).toContain("His morning, already gathered");
    expect(message).toContain(`| ${UNTOLD_NEWS}`);
    expect(message).toContain("DOOM on a $30 clamp meter — any screen becomes a console https://hackaday.test/doom");
    expect(message).toContain("| Calendar today: 10:00 Call with Sam");
    expect(message).toContain("Include today's news");
    // Gathering it told him nothing yet.
    expect(existsSync(join(dir, "briefed-date"))).toBe(false);
  });

  it("leaves news out of a brief that did not ask for it", async () => {
    const now = new Date();
    writeEdition(now);
    const morning = await composeMorning({ now: () => now, peek: true, news: false, loadCalendar: async () => [], readProfile: () => FULL_PROFILE });
    expect(carriesUntoldNews(morning)).toBe(false);
  });

  it("lists who is waiting on him in WhatsApp and Mail", async () => {
    const since = new Date("2026-12-13T00:00:00Z");
    const morning = await composeMorning({
      peek: true, messagesSince: since, loadCalendar: async () => [], readProfile: () => FULL_PROFILE,
      loadWhatsApp: (from) => whatsappLines(from, async () => [{ name: "Sam", text: "are we on\nfor Friday?", timestamp: 1 }]),
      loadMail: (from) => mailLines(from, async () => [{ sender: "Ana", subject: "Invoice question" }]),
    });
    expect(morning).toEqual(expect.arrayContaining([
      "WhatsApp waiting on his reply (1):", "  • Sam: are we on for Friday?",
      "Mail from people, not yet answered (1):", "  • Ana: Invoice question",
    ]));
  });

  it("says when WhatsApp is not linked or Mail cannot be read", async () => {
    expect(await whatsappLines(new Date(), async () => null)).toEqual([WHATSAPP_NOT_LINKED]);
    expect(await mailLines(new Date(), async () => { throw new Error("denied"); })).toEqual([COULD_NOT_READ_MAIL]);
  });

  it("reads only unanswered inbox mail from people out of Mail's index", () => {
    const path = join(dir, "Envelope Index");
    const db = new Database(path);
    db.exec(`CREATE TABLE mailboxes (url TEXT); CREATE TABLE addresses (address TEXT, comment TEXT); CREATE TABLE subjects (subject TEXT);
      CREATE TABLE messages (mailbox INTEGER, sender INTEGER, subject INTEGER, subject_prefix TEXT, date_received INTEGER,
        deleted INTEGER, flags INTEGER, automated_conversation INTEGER, unsubscribe_type INTEGER);
      INSERT INTO mailboxes VALUES ('imap://x/INBOX'), ('imap://x/INBOX/Spam');
      INSERT INTO addresses VALUES ('ana@example.com', 'Ana'); INSERT INTO subjects VALUES ('Invoice');`);
    const add = db.prepare("INSERT INTO messages VALUES (?,1,1,?,?,0,?,?,?)");
    const now = Math.floor(Date.now() / 1000);
    add.run(1, "Re: ", now, 0, 0, 0);
    add.run(2, "", now, 0, 0, 0);    // spam
    add.run(1, "", now, 4, 0, 0);    // answered
    add.run(1, "", now, 0, 2, 0);    // automated
    add.run(1, "", now, 0, 0, 7);    // newsletter
    add.run(1, "", now - 999_999, 0, 0, 0);
    db.close();
    expect(queryMail(path, new Date(Date.now() - 60_000))).toEqual([{ id: 1, sender: "Ana", subject: "Re: Invoice" }]);
  });

  it("counts a chat as waiting only while the last word is theirs", () => {
    const store = new WhatsAppStore(join(dir, "wa"));
    const now = Date.now();
    const say = (chat: string, id: string, fromMe: boolean, at: number) =>
      store.message({ chat, id, text: id, kind: "text", sender: chat, fromMe, timestamp: at });
    say("1@s.whatsapp.net", "asked", false, now - 1000);
    say("2@s.whatsapp.net", "theirs", false, now - 2000);
    say("2@s.whatsapp.net", "my reply", true, now - 1000);
    say("3@g.us", "group chatter", false, now - 1000);
    expect(store.waiting(now - 60_000).map((chat) => chat.text)).toEqual(["asked"]);
    store.close();
  });

  it("starts a closed app hidden for the read and quits it, and leaves an open one alone", async () => {
    const calls: string[] = [];
    const deps = (open: boolean) => ({
      running: async () => open,
      launch: async () => { calls.push("launch"); },
      quit: async () => { calls.push("quit"); },
    });
    await withHiddenApp("Reminders", async () => { calls.push("read"); }, deps(false));
    await expect(withHiddenApp("Reminders", async () => { throw new Error("boom"); }, deps(false))).rejects.toThrow("boom");
    await withHiddenApp("Reminders", async () => { calls.push("read open"); }, deps(true));
    expect(calls).toEqual(["launch", "read", "quit", "launch", "quit", "read open"]);
  });

  it("counts repo changes from the last run, between one and four days back", () => {
    const now = new Date("2026-12-14T00:00:00Z");
    const back = (lastRunAt?: string) => (now.getTime() - briefSince({ lastRunAt }, now).getTime()) / 86_400_000;
    expect(back()).toBe(1);
    expect(back("2026-12-13T23:00:00Z")).toBe(1);
    expect(back("2026-12-11T00:00:00Z")).toBe(3);
    expect(back("2026-11-01T00:00:00Z")).toBe(4);
  });

  it("leaves other agenda tasks as they were", () => {
    const message = agendaTaskMessage("Check whether the PR merged", { repeat: "none" });
    expect(message).not.toContain("His morning");
    expect(message).toContain("at most 6 short lines");
  });

  it("once delivered, the next session hears the news as already told", async () => {
    const now = new Date();
    writeEdition(now);
    await markNewsTold(now);
    expect(readFileSync(join(dir, "briefed-date"), "utf8")).toBe(now.toISOString());
    const later = new Date(now.getTime() + 60_000);
    const lines = await composeMorning({ now: () => later, peek: true, loadCalendar: async () => [], readProfile: () => FULL_PROFILE });
    expect(carriesUntoldNews(lines)).toBe(false);
    expect(lines.some((line) => line.startsWith("News he already heard"))).toBe(true);
  });
});

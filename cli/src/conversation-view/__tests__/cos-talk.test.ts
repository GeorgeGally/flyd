import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CosTalkReader, collapsed, readCosReply } from "../cos-talk.js";

let dir: string;
let home: string;
let commands: string;
const NOW = Date.parse("2026-12-04T12:00:00Z");

function note(sub: "" | "handled", id: string, at: string, requestId: string, body: string): void {
  const target = join(home, "state", "inbox", sub);
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, `${id}.note`), `id=${id}\nat=${at}\nsource=text\nrequest_id=${requestId}\n--\n${body}\n`);
}

function reply(id: string, at: string, body: string): void {
  const target = join(home, "state", "inbox", ".replies");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, id), `id=${id}\nat=${at}\nseq=1\n--\n${body}\n`);
}

function run(id: string, status: string, extra: Record<string, unknown> = {}): void {
  mkdirSync(join(commands, "runs"), { recursive: true });
  writeFileSync(join(commands, "runs", `${id}.json`), JSON.stringify({
    id, status, owner: "FirstMate", createdAt: "2026-12-04T09:00:00Z", updatedAt: "2026-12-04T10:00:00Z",
    request: { id, domain: "coding", originalMessage: "x", intendedOutcome: "x", doneWhen: [], createdAt: "2026-12-04T09:00:00Z", project: { name: "CapFive client site", root: "/p/cap5" } },
    transport: { kind: "firstmate", requestId: id },
    ...extra,
  }));
}

const REQUEST = [
  "FLYD DOMAIN REQUEST",
  "George → Flyd → Chief of Staff → Firstmate → coding workers.",
  "ORIGINAL REQUEST — preserve this wording as authority:",
  "do a security sweep of cap5",
  "CHIEF OF STAFF BRIEF:",
  "Complete a read-only security assessment of the CapFive project and give a verdict.",
  "Flyd project hint: CapFive client site — /p/cap5. Resolve the canonical FirstMate project yourself; this is context, not permission or a binding.",
  "DONE WHEN:",
  "1. A verdict is given.",
].join("\n");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flyd-cos-talk-"));
  home = join(dir, "firstmate");
  commands = join(dir, "command");
  mkdirSync(home);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("CosTalkReader", () => {
  it("reads a request, the questions and replies on it, and its outcome, newest conversation first", () => {
    note("handled", "1796337013-1baW5z", "2026-12-03T22:30:13Z", "obj-mx848gd2-8a3f0137-r1", REQUEST);
    note("handled", "1796340000-aaaaaa", "2026-12-04T01:00:00Z", "obj-mx848gd2-8a3f0137-r1:question:7ea8c5b132d7621e3188",
      "FLYD QUESTION FOR ACTIVE DOMAIN RUN obj-mx848gd2-8a3f0137-r1\nThis is Flyd's own note, not George's wording.\n\nFlyd has had no word since 2026-12-03T23:00:00Z. Reply with where it stands.\n\nOriginal outcome: x");
    reply("1796337013-1baW5z", "2026-12-03T22:36:29Z", "status=completed. Not secure yet: the deal list leaks contact emails; fix is a one-line change.");
    note("", "1796341000-bbbbbb", "2026-12-04T10:00:00Z", "domain-11111111-2222-3333-4444-555555555555", "FLYD DOMAIN REQUEST\nORIGINAL REQUEST — preserve this wording as authority:\nTidy the settings page\nFlyd project hint: /Users/x/Documents/flyd/. Resolve the canonical FirstMate project yourself; this is context, not permission or a binding.\nDONE WHEN:\n1. Done.");
    // Flyd's own bookkeeping and George's own messages are not part of this talk.
    note("handled", "1796341500-cccccc", "2026-12-04T10:30:00Z", "flyd-project-threads-abcdef123456", "FLYD NOTE\nbookkeeping");
    note("handled", "1796341600-dddddd", "2026-12-04T10:40:00Z", "desk-00000000-1111-2222-3333-444444444444", "hello from George");
    run("obj-mx848gd2-8a3f0137-r1", "completed", { result: { brief: "Not secure yet; one fix closes the leak." } });

    const entries = new CosTalkReader({ home, commandDir: commands, now: () => NOW }).entries();

    expect(entries).toHaveLength(2);
    // The conversation with the latest word comes first.
    expect(entries[0]!.project).toBe("flyd");
    expect(entries[0]!.turns.map((turn) => turn.who)).toEqual(["flyd"]);
    expect(entries[0]!.turns[0]!.words.text).toBe("Tidy the settings page");
    expect(entries[0]!.outcome).toEqual({ state: "waiting", label: "Not picked up yet" });

    const second = entries[1]!;
    expect(second.project).toBe("CapFive client site");
    expect(second.turns.map((turn) => [turn.who, turn.words.text])).toEqual([
      ["flyd", "Complete a read-only security assessment of the CapFive project and give a verdict."],
      ["cos", "Not secure yet: the deal list leaks contact emails; fix is a one-line change."],
      ["flyd", "Flyd asked where this stands."],
    ]);
    expect(second.outcome.state).toBe("done");
    expect(second.outcome.label).toBe("Done");
    expect(second.outcome.words?.text).toBe("Not secure yet; one fix closes the leak.");
    // No ids or note jargon reach the words.
    expect(JSON.stringify(entries)).not.toMatch(/obj-mx|domain-1111|1796337013|status=/);
  });

  it("is read-only: a second read of unchanged records gives the same answer and leaves them as they were", () => {
    note("handled", "1796337013-1baW5z", "2026-12-03T22:30:13Z", "domain-aaaaaaaa-bbbb", REQUEST);
    const reader = new CosTalkReader({ home, commandDir: commands, now: () => NOW });
    expect(reader.entries()).toEqual(reader.entries());
  });
});

describe("collapsed and readCosReply", () => {
  it("keeps a long reply behind a short lead with the whole text to expand", () => {
    const long = `${"The deal list leaks contact emails to anyone. ".repeat(20)}`;
    const words = collapsed(long);
    expect(words.text.length).toBeLessThan(long.length);
    expect(words.text.endsWith("…")).toBe(true);
    expect(words.more).toBe(long.trim());
    expect(collapsed("Short.")).toEqual({ text: "Short." });
  });

  it("reads a reply's status and brief from prose or JSON", () => {
    expect(readCosReply("status: needs_decision. Which host should it use?")).toEqual({ status: "needs_decision", words: "Which host should it use?" });
    expect(readCosReply(JSON.stringify({ status: "failed", brief: "Build broke.", detailed_report: "The compiler stopped on a missing file." })))
      .toEqual({ status: "failed", words: "Build broke.\n\nThe compiler stopped on a missing file." });
  });
});

import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { respondToConversation, visibleDraft } from "../conversation-responder.js";
import { readRoomStage, type FastRouteReading } from "../turn-stages.js";
import type { RoomInput } from "../read-the-room.js";
import type { AgentLoopOptions } from "../../lib/llm.js";
import { withoutBackstageNames } from "../../lib/backstage.js";

// A turn Jev isn't sure of no longer waits on a second model: it is answered
// with the normal tools, the code-level checks still stop sending, deleting
// and publishing, and the window sees the reply as it is written.

vi.setConfig({ testTimeout: 20_000 });
afterEach(() => { vi.unstubAllEnvs(); });

const unsure = (route: FastRouteReading["route"]): FastRouteReading => ({ route, confidence: 0.4, source: "jev", decided: false });
const roomInput: RoomInput = { message: "x", history: [], now: new Date(2026, 11, 17, 10), core: "", knowledge: [], notes: [] };
const base = { history: [], memory: { verdict: "insufficient" as const, matches: [] }, situation: null };

describe("a turn Jev isn't sure of", () => {
  it("never waits on the room reading unless it is switched back on", async () => {
    const reading = vi.fn();
    const stage = await readRoomStage({ message: "hmm, what about the other one", roomInput, fast: unsure("answer"), unattended: false, sessionId: "s", onReading: reading });
    expect(reading).not.toHaveBeenCalled();
    expect(stage).toMatchObject({ room: null, reading: null });

    vi.stubEnv("FLYD_ROOM", "1");
    await readRoomStage({ message: "hmm, what about the other one", roomInput, fast: unsure("answer"), unattended: false, sessionId: "s", onReading: reading });
    expect(reading).toHaveBeenCalledTimes(1);
  });

  it("keeps Jev's sure route, and the overlay's answer when the reading is off its hot path", async () => {
    const sure = await readRoomStage({ message: "what's on tomorrow", roomInput, fast: { ...unsure("answer"), decided: true, confidence: 0.95 }, unattended: false, sessionId: "s" });
    expect(sure.reading?.route).toBe("answer");
    const overlay = await readRoomStage({ message: "what's on tomorrow", roomInput, fast: unsure("act"), unattended: false, sessionId: "s", allowRoomRead: false });
    expect(overlay.reading).toMatchObject({ route: "answer" });
  });

  it.each([
    "the signup form on my portfolio site breaks on phones, can you get it sorted",
    "pull together a comparison of three commuter e-bikes under 2k and write it up",
    "put together a proposal doc for the allotment society grant",
  ])("still hands work off: %s", async (message) => {
    vi.stubEnv("FLYD_COS", "1");
    vi.stubEnv("FLYD_FIRSTMATE", "0");
    const root = mkdtempSync(join(tmpdir(), "flyd-unsure-handoff-"));
    vi.stubEnv("FLYD_COMMAND_DIR", root);
    const outputs: string[] = [];
    let offered: string[] = [];
    let receipt: { plan?: unknown } = {};
    try {
      await respondToConversation({ ...base, message, sessionId: "unsure-handoff", turnNumber: 1, onToken: () => undefined }, {
        routeTurn: async () => unsure("delegate"),
        runAgentLoop: async (_system, _prompt, tools, onToolCall) => {
          offered = tools.map((tool) => tool.name);
          outputs.push(await onToolCall("hand_off", { words: message, notes: "" }));
          return "<final>On it; I'll tell you when it's ready.</final>";
        },
        persistReceipt: async (input) => { receipt = input; return input as never; },
      });
      expect(receipt.plan).toEqual({ route: "unplanned", cover: [] });
      expect(offered).toContain("hand_off");
      expect(outputs[0]).toMatch(/^Work recorded/);
      expect(existsSync(join(root, "objectives")) && readdirSync(join(root, "objectives")).some((file) => file.endsWith(".json"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("still asks before anything is sent, deleted or published, and does none of it on a no", async () => {
    vi.stubEnv("FLYD_COS", "0");
    vi.stubEnv("FLYD_AUTONOMY", "trusted");
    const askUser = vi.fn(async () => false);
    const outputs: string[] = [];
    await respondToConversation({ ...base, message: "tell Sam the gig is off, clear tomorrow's reminders and push the zine package live", onToken: () => undefined, askUser }, {
      routeTurn: async () => unsure("act"),
      runAgentLoop: async (_system, _prompt, _tools, onToolCall) => {
        outputs.push(await onToolCall("whatsapp_send", { to: "Sam", text: "The gig is off." }));
        outputs.push(await onToolCall("reminders", { action: "delete", id: "r1" }));
        outputs.push(await onToolCall("bash", { command: "npm publish" }));
        return "<final>I've held off: nothing was sent, cleared or published.</final>";
      },
      persistReceipt: async (input) => input as never,
    });
    expect(askUser).toHaveBeenCalled();
    expect(outputs).toHaveLength(3);
    for (const output of outputs) expect(output).toMatch(/^Not approved:/);
  });
});

describe("the reply as it is written", () => {
  it("shows only the reply, never its working-out or half a tag", () => {
    expect(visibleDraft("<think>which one</think>Garlic noodles")).toBe("Garlic noodles");
    expect(visibleDraft("Garlic <think>maybe rice")).toBe("Garlic");
    expect(visibleDraft("Let me see. <final>Garlic noodles, ten")).toBe("Garlic noodles, ten");
    expect(visibleDraft("<final>Garlic noodles.</final> extra")).toBe("Garlic noodles.");
    expect(visibleDraft("<fin")).toBe("");
    expect(visibleDraft("<final>Done.</fi")).toBe("Done.");
  });

  it("reaches the window as it is written, and takes back what came before a tool call", async () => {
    const drafts: string[] = [];
    const answer = await respondToConversation({ ...base, message: "what's a quick dinner tonight?", onToken: () => undefined, onDraft: (text) => drafts.push(text) }, {
      routeTurn: async () => unsure("answer"),
      runAgentLoop: async (...args) => {
        const [, , , onToolCall, , , options] = args as unknown as [string, string, unknown, (name: string, input: Record<string, unknown>) => Promise<string>, string, number, AgentLoopOptions];
        options.onText?.("Let me check what's in.");
        await onToolCall("recall", { query: "dinner" });
        for (const piece of ["<final>Garlic", " noodles with", " a fried egg.", "</final>"]) options.onText?.(piece);
        return "<final>Garlic noodles with a fried egg.</final>";
      },
      persistReceipt: async (input) => input as never,
    });
    expect(drafts).toEqual(["Let me check what's in.", "", "Garlic", "Garlic noodles with", "Garlic noodles with a fried egg."]);
    expect(answer).toBe("Garlic noodles with a fried egg.");
  });

  it("adds a correction under a false claim he already read instead of replacing it", async () => {
    const prompts: string[] = [];
    const drafts: string[] = [];
    const written = "I've emailed the venue and booked the room for Friday.";
    const answer = await respondToConversation({ ...base, message: "can you sort the venue for friday?", onToken: () => undefined, onDraft: (text) => drafts.push(text) }, {
      routeTurn: async () => unsure("answer"),
      runAgentLoop: async (...args) => {
        const options = (args as unknown[])[6] as AgentLoopOptions;
        options.onText?.(`<final>${written}</final>`);
        return `<final>${written}</final>`;
      },
      rewrite: async (prompt) => { prompts.push(prompt); return "Correction: I haven't emailed the venue or booked anything yet."; },
      persistReceipt: async (input) => input as never,
    });
    expect(drafts.at(-1)).toBe(written);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("George has already read this reply");
    expect(answer.startsWith(written)).toBe(true);
    expect(answer).toMatch(/Correction: I haven't emailed the venue or booked anything yet\.$/);
  });

  it("falls back to a plain correction when none can be worded, and still rewrites a reply nobody watched", async () => {
    const written = "I've emailed the venue and booked the room for Friday.";
    const watched = await respondToConversation({ ...base, message: "can you sort the venue for friday?", onToken: () => undefined, onDraft: () => undefined }, {
      routeTurn: async () => unsure("answer"),
      runAgentLoop: async (...args) => { ((args as unknown[])[6] as AgentLoopOptions).onText?.(written); return written; },
      rewrite: async () => "",
      persistReceipt: async (input) => input as never,
    });
    expect(watched).toMatch(/^I've emailed the venue and booked the room for Friday\.\n\nCorrection: /);

    const unwatched = await respondToConversation({ ...base, message: "can you sort the venue for friday?", onToken: () => undefined }, {
      routeTurn: async () => unsure("answer"),
      runAgentLoop: async () => `<final>${written}</final>`,
      rewrite: async () => "I haven't booked the venue yet; want me to?",
      persistReceipt: async (input) => input as never,
    });
    expect(unwatched).toBe("I haven't booked the venue yet; want me to?");
  });

  it.each([
    ["names a backstage helper", "Started it: a crewmate is adding the clock in its own worktree.", "Started it: the team is adding the clock in a separate copy.", /crewmate|worktree/i],
    ["names a helper beside his own command", "A crewmate ran `git worktree prune` for you.", "The team ran `git worktree prune` for you.", /crewmate/i],
    ["names the council", "The Librarian filed that note under the gig list.", "My background thinking filed that note under the gig list.", /Librarian/],
    ["takes the chief-of-staff title", "As your chief of staff, I'd keep the venue booking in-house.", "As your personal assistant, I'd keep the venue booking in-house.", /chief of staff/i],
  ])("says a streamed reply that %s plainly, without a second model call", async (_case, written, expected, leaked) => {
    const rewrite = vi.fn(async () => "rewritten");
    const drafts: string[] = [];
    const answer = await respondToConversation({ ...base, message: "what's happening with the clock?", onToken: () => undefined, onDraft: (text) => drafts.push(text) }, {
      routeTurn: async () => unsure("answer"),
      runAgentLoop: async (...args) => { ((args as unknown[])[6] as AgentLoopOptions).onText?.(`<final>${written}</final>`); return `<final>${written}</final>`; },
      rewrite,
      persistReceipt: async (input) => input as never,
    });
    expect(drafts.at(-1)).toBe(written);
    expect(rewrite).not.toHaveBeenCalled();
    expect(answer).toBe(expected);
    expect(answer).not.toMatch(leaked);
  });

  it.each([
    "The film crew arrives at 9.",
    "Critics loved the new album.",
    "The City Council approved the bike lane.",
    "Ask the critic at the Guardian.",
    "Her kids are in the Scouts.",
    "The Muse gig is Friday.",
    "The Council approved the bike lane.",
    "Run `git worktree prune`, then `git worktree list`.",
    "Then run `no-mistakes axi run` from the repo.",
    "Turn on `Claude Code subagents` in settings.",
    "```sh\ngit worktree add ../clock\nno-mistakes axi run\n```",
  ])("leaves an ordinary streamed reply as he read it: %s", async (written) => {
    const answer = await respondToConversation({ ...base, message: "anything new?", onToken: () => undefined, onDraft: () => undefined }, {
      routeTurn: async () => unsure("answer"),
      runAgentLoop: async (...args) => { ((args as unknown[])[6] as AgentLoopOptions).onText?.(written); return `<final>${written}</final>`; },
      rewrite: async () => "rewritten",
      persistReceipt: async (input) => input as never,
    });
    expect(answer).toBe(written);
  });

  it("keeps his paths and links exactly as written while saying the names around them plainly", () => {
    expect(withoutBackstageNames("A crewmate left it in ~/code/.treehouse/worktrees/flyd-clock and https://example.com/no-mistakes/worktree."))
      .toBe("The team left it in ~/code/.treehouse/worktrees/flyd-clock and https://example.com/no-mistakes/worktree.");
  });

  it("still starts a sentence with a capital after a path or a link", () => {
    expect(withoutBackstageNames("Saved it to ~/notes/gig.md. The Librarian filed it.")).toBe("Saved it to ~/notes/gig.md. My background thinking filed it.");
    expect(withoutBackstageNames("See https://x.com/a. A crewmate is on it.")).toBe("See https://x.com/a. The team is on it.");
  });
});

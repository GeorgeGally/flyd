import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { retrieveAgentMemory } from "../../commands/code.js";
import { FlydDesk } from "../../conversation-view/flyd-desk.js";
import { respondToConversation } from "../../runtime/conversation-responder.js";
import { roomItemText, roomPrompt, type RoomInput, type RoomRead } from "../../runtime/read-the-room.js";
import { routeWithJev } from "../../runtime/turn-plan.js";
import type { FastRouteReading, TurnHistory } from "../../runtime/turn-stages.js";
import { emptyHome, REPLAY_PROJECT, REPLAY_SESSION, replayProjectRoot, seedHome } from "./home.js";
import type { ReplayCapture, ReplayCase, ReplayPath } from "./types.js";

const ENV: Record<string, string | undefined> = {
  // The Chief of Staff is on in the product; tests turn it off by default.
  FLYD_COS: "1",
  FLYD_INITIATIVE: "0",
  FLYD_AUTONOMY: undefined,
  FLYD_ROOM: undefined,
  FLYD_JEV_TURN_ROUTE: undefined,
  // Each of these would let a developer's own key reach a provider.
  TYPESAFE_API_KEY: undefined,
  FLYD_JEV_API_KEY: undefined,
  BEACON_JEV_API_KEY: undefined,
};

const CONSOLE = ["log", "info", "warn", "error", "debug"] as const;

/**
 * Runs with the product's switches, no way out to the network and the console
 * shut (Flyd's own warnings quote the turn they are about, and a local case is
 * private); everything is put back after.
 */
async function sealed<T>(run: (blocked: string[]) => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(ENV).map((key) => [key, process.env[key]]));
  const assign = (values: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(values)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  };
  const realFetch = globalThis.fetch;
  const blocked: string[] = [];
  globalThis.fetch = (async (target: unknown) => {
    blocked.push(String(target instanceof Request ? target.url : target));
    throw new Error("a replay never uses the network");
  }) as typeof fetch;
  const consoles = CONSOLE.map((name) => console[name]);
  for (const name of CONSOLE) console[name] = () => undefined;
  assign(ENV);
  try {
    return await run(blocked);
  } finally {
    assign(saved);
    CONSOLE.forEach((name, index) => { console[name] = consoles[index]!; });
    globalThis.fetch = realFetch;
  }
}

/** What Jev would be told: the real router runs up to its request, which goes nowhere. */
async function jevRecap(message: string, history: TurnHistory): Promise<string> {
  process.env.TYPESAFE_API_KEY = "replay-no-network";
  try {
    const read = await routeWithJev(message, history);
    const recap = read?.evidence?.input.conversation_recap;
    if (typeof recap !== "string") throw new Error("the router's recap could not be read");
    return recap;
  } finally {
    delete process.env.TYPESAFE_API_KEY;
  }
}

/**
 * The room reading at its best: it reads the turn correctly and selects every
 * offered item the case needs. What is still missing from the prompt then is
 * the harness's doing, not a reader's bad day.
 */
function bestReading(testCase: ReplayCase, input: RoomInput): RoomRead {
  const reading = testCase.reading ?? { route: "answer" };
  const wanted = testCase.expect.shows ?? [];
  return {
    need: reading.need ?? (reading.route === "answer" ? "ask" : "do"),
    mode: reading.needsCode ? "operator" : "companion",
    stance: "Answer him plainly.", avoid: "", length: "short",
    use: input.knowledge.filter((item) => wanted.some((text) => roomItemText(item).includes(text))).slice(0, 4).map((item) => item.id),
    raise: null, act: null, route: reading.route, cover: [],
  };
}

function fastReading(testCase: ReplayCase, path: ReplayPath): FastRouteReading {
  const reading = testCase.reading ?? { route: "answer" };
  return {
    route: reading.route, source: "jev", confidence: path === "sure" ? 0.97 : 0.3, decided: path === "sure",
    needsCode: path === "sure" ? reading.needsCode ?? false : null,
    domain: reading.domain ?? null, commandKind: reading.commandKind ?? null,
  };
}

/** His question through the desk, so the history is the one the chat window builds. */
function askDesk<T>(testCase: ReplayCase, now: Date, root: string, answer: (history: TurnHistory) => Promise<T>): Promise<T> {
  const dir = join(root, "view", "asks");
  mkdirSync(dir, { recursive: true });
  for (const [index, exchange] of (testCase.exchanges ?? []).entries()) {
    const at = new Date(now.getTime() - exchange.minutesAgo * 60_000);
    writeFileSync(join(dir, `earlier-${index}.json`), JSON.stringify({
      id: `earlier-${index}`, sessionId: REPLAY_SESSION, at: at.toISOString(), text: exchange.said,
      answer: exchange.replied, answeredAt: new Date(at.getTime() + 5_000).toISOString(),
    }));
  }
  return new Promise((resolve, reject) => {
    const desk = new FlydDesk({
      dir,
      answer: async (_question, history) => {
        try { resolve(await answer(history)); } catch (error) { reject(error); }
        return "Answered by the replay.";
      },
    });
    desk.ask(testCase.message, [], REPLAY_SESSION);
  });
}

/**
 * One turn, assembled by the code that answers George: the desk builds the
 * history, then respondToConversation builds the prompt. Only the route
 * reading, the room reading and the model are stood in for. No model call and
 * no network; `acts` lets scripted tool calls change the throwaway home.
 */
export async function captureTurn(testCase: ReplayCase, path: ReplayPath, options: { mayAct?: boolean } = {}): Promise<ReplayCapture> {
  return sealed(async (blocked) => {
    const root = emptyHome();
    const now = new Date();
    seedHome(testCase.home ?? {}, now);
    const capture: ReplayCapture = {
      path, system: "", prompt: "", tools: [], toolChars: 0, jevRecap: "", roomPrompt: "", toolResults: [], rewrites: [], delivered: "", modelCalls: 0,
    };
    await askDesk(testCase, now, root, async (history) => {
      capture.jevRecap = await jevRecap(testCase.message, history);
      blocked.length = 0;
      const turnNumber = (testCase.exchanges?.length ?? 0) + 1;
      capture.delivered = await respondToConversation({
        message: testCase.message, history, turnNumber,
        sessionId: `view:${REPLAY_SESSION}`,
        source: {
          turnId: "ask:replay", sessionId: `view:${REPLAY_SESSION}`, surface: "view", text: testCase.message, context: [],
          revision: 1, consentRef: `conversation:view:${REPLAY_SESSION}`, final: true, retention: "local_default",
        },
        memory: await retrieveAgentMemory(testCase.message, { excludeConversationSessionId: `view:${REPLAY_SESSION}` }),
        situation: { project: REPLAY_PROJECT, branch: "main", head: "0000000", dirty: false, changedFiles: 0, latestCommit: null, outcome: null, status: null, nextAction: null, projectRoot: replayProjectRoot() },
        crossRepo: [],
        now: () => now,
        onToken: () => undefined,
        askUser: async () => false,
      }, {
        readOnly: !(testCase.acts && options.mayAct),
        routeTurn: async () => fastReading(testCase, path),
        readRoom: async (input) => {
          capture.roomPrompt = roomPrompt(input);
          return bestReading(testCase, input);
        },
        skills: () => [],
        flydSetup: async () => "",
        rewrite: async (prompt) => { capture.rewrites.push(prompt); return ""; },
        persistReceipt: async (receipt) => receipt as never,
        runAgentLoop: async (system, prompt, tools, handler) => {
          capture.modelCalls += 1;
          Object.assign(capture, { system, prompt, tools: tools.map(({ name, description }) => ({ name, description })), toolChars: JSON.stringify(tools).length });
          for (const call of testCase.calls ?? []) capture.toolResults.push(await handler(call.name, call.input));
          return `<final>${testCase.answer ?? "ok."}</final>`;
        },
      });
    });
    if (blocked.length) throw new Error(`the replay tried to reach ${blocked.length} address(es)`);
    if (capture.modelCalls !== 1) throw new Error(`the turn asked the scripted model ${capture.modelCalls} times`);
    return capture;
  });
}

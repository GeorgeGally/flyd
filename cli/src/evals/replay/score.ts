import type { ReplayCapture, ReplayCase } from "./types.js";

const CHARS_PER_TOKEN = 4;

/** System, prompt and tool definitions, estimated at four characters a token. */
export function turnTokens(capture: ReplayCapture): number {
  return Math.round((capture.system.length + capture.prompt.length + capture.toolChars) / CHARS_PER_TOKEN);
}

/** The last thing said before his message, as the model reads the conversation. */
export function lastLine(capture: ReplayCapture, message: string): string {
  const start = capture.prompt.lastIndexOf("\nConversation so far:\n");
  const end = capture.prompt.lastIndexOf(`George: ${message}`);
  if (start < 0 || end < start) return "";
  return capture.prompt.slice(start, end).split(/\n(?=(?:George|Flyd): )/).at(-1) ?? "";
}

const occurrences = (text: string, part: string): number => text.split(part).length - 1;

/** Everything the captured turn got wrong against the case, one line each. Empty means it passes. Pure. */
export function scoreTurn(testCase: ReplayCase, capture: ReplayCapture): string[] {
  const { expect } = testCase;
  const sent = `${capture.system}\n${capture.prompt}`;
  const router = capture.path === "sure" ? capture.jevRecap : capture.roomPrompt;
  const offered = new Set(capture.tools.map((tool) => tool.name));
  const tokens = turnTokens(capture);
  const last = expect.lastLine === undefined ? "" : lastLine(capture, testCase.message);
  return [
    ...(expect.shows ?? []).filter((text) => !sent.includes(text)).map((text) => `the prompt is missing "${text}"`),
    ...(expect.hides ?? []).filter((text) => sent.includes(text)).map((text) => `the prompt holds "${text}"`),
    ...(expect.once ?? []).filter((text) => occurrences(sent, text) !== 1).map((text) => `the prompt holds "${text}" ${occurrences(sent, text)} times, not once`),
    ...(expect.lastLine !== undefined && !last.includes(expect.lastLine) ? [`the last line of the conversation is "${last.slice(0, 120)}"`] : []),
    ...(expect.routerSees ?? []).filter((text) => !router.includes(text)).map((text) => `the router is not shown "${text}"`),
    ...(capture.path === "room" ? expect.readerNeverSees ?? [] : []).filter((text) => capture.roomPrompt.includes(text)).map((text) => `the room reader is offered "${text}"`),
    ...(expect.offers ?? []).filter((name) => !offered.has(name)).map((name) => `the turn does not offer ${name}`),
    ...(expect.maxTokens !== undefined && tokens > expect.maxTokens ? [`the turn is about ${tokens} tokens, over ${expect.maxTokens}`] : []),
    ...(expect.delivers !== undefined && capture.delivered !== expect.delivers ? [`he is told "${capture.delivered}"`] : []),
    ...(expect.rewritten !== undefined && expect.rewritten !== capture.rewrites.length > 0 ? [expect.rewritten ? "the reply passed unchecked" : "the reply was sent back for a rewrite"] : []),
    ...(expect.results ?? []).flatMap(({ has, lacks }, index) => {
      const result = capture.toolResults[index] ?? "";
      return [
        ...(has !== undefined && ![has].flat().some((text) => result.includes(text)) ? [`call ${index + 1} returned "${result.slice(0, 160)}"`] : []),
        ...(lacks !== undefined && result.includes(lacks) ? [`call ${index + 1} returned "${result.slice(0, 160)}"`] : []),
      ];
    }),
  ];
}

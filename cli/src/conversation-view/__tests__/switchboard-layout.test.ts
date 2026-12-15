// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { SWITCHBOARD_SCRIPT } from "../page/script-switchboard.js";

// A dense week in a narrow window: long model names widen the left column, and the column names must stay readable.

// Stand-in font metrics (happy-dom lays nothing out): half an em per character, at each class's size.
const SIZES: Record<string, number> = { label: 14, model: 12, node: 13, stage: 13 };
const textWidth = (node: Element) => (node.textContent ?? "").length * (SIZES[node.getAttribute("class") ?? ""] ?? 13) * 0.5;

function draw(width: number, height: number, requests: object[]) {
  document.body.innerHTML = ["board", "board-title", "board-finding", "board-detail", "board-list", "board-empty"]
    .map((id) => `<div id="${id}"></div>`).join("");
  const box = document.getElementById("board")!;
  Object.defineProperty(box, "clientWidth", { value: width });
  Object.defineProperty(box, "clientHeight", { value: height });
  const el = (tag: string, cls?: string, text?: string) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const svg = (tag: string, attrs: Record<string, unknown>, text?: string) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
    if (text !== undefined) node.textContent = text;
    Object.assign(node, { getComputedTextLength: () => textWidth(node) });
    return node;
  };
  new Function("el", "svg", "data", `${SWITCHBOARD_SCRIPT}\n boardData = data; boardOn = true; boardDraw();`)(el, svg, { requests, finished: [] });
  return box;
}

const request = (i: number, over: object) => ({
  objectiveId: `obj-${i}`, label: "Make the settings page calmer", askedAt: new Date(Date.UTC(2026, 0, 30) - i * 60_000).toISOString(),
  end: "out", team: "coding", check: "open", attempts: 1, facts: "", model: "DeepSeek V4.1 Flash via OpenCode", node: null, ...over,
});

describe("the Switchboard in a narrow window", () => {
  it("keeps the team and check column names apart, with model names whole", () => {
    const requests = Array.from({ length: 18 }, (_, i) => request(i, {}));
    requests.push(
      request(18, { team: "none", end: "unsent", check: "none", attempts: 0, model: "" }),
      request(19, { team: "creative" }),
      request(20, { team: "knowledge" }),
    );
    const board = draw(610, 361, requests);

    const names = [...board.querySelectorAll("text.node")].map((node) => ({
      text: node.textContent, x: Number(node.getAttribute("x")), y: Number(node.getAttribute("y")), half: textWidth(node) / 2,
    }));
    expect(names.map((name) => name.text)).toContain("FirstMate 18");
    const covered = names.flatMap((a, i) => names.slice(i + 1)
      .filter((b) => Math.abs(a.y - b.y) < 13 && Math.abs(a.x - b.x) < a.half + b.half)
      .map((b) => `${a.text} / ${b.text}`));
    expect(covered).toEqual([]);
    expect([...board.querySelectorAll("tspan.model")].map((node) => node.textContent)).toContain("DeepSeek V4.1 Flash via OpenCode");
  });
});

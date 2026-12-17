import { expect, it } from "vitest";
import { budgetHistory, budgetPersonalContext } from "../context-budget.js";

it("retains instructions over the budget and selects topic-relevant facts", () => {
  const profile = ['# George', '## About me', '- George builds software.', '## Constraints', '- Never send email without approval.', '## Preferences', '- Always use plain language.', '- George likes blue bicycles.', '- George likes red kites.'].join('\n');
  const memory = ['## Facts', '- [curated; MEMORY.md:1] The bicycle is blue.', '- [curated; MEMORY.md:2] Kites are red.'].join('\n');
  const selected = budgetPersonalContext({ profile, memory, query: 'What color is the bicycle?', route: 'companion' });
  expect(selected).toContain('Never send email without approval.');
  expect(selected).toContain('Always use plain language.');
  expect(selected).toContain('bicycle is blue');
  expect(selected).not.toContain('Kites are red');
});

it("preserves every line of protected sections even when they exceed the ordinary cap", () => {
  const safety = 'Never disclose secrets. '.repeat(1000);
  const selected = budgetPersonalContext({ profile: `# George\n## Constraints\n- ${safety}`, memory: '', query: 'hello', route: 'companion' });
  expect(selected).toContain(safety.trim());
});

const said = (content: string) => ({ role: "user", content });
const replied = (content: string) => ({ role: "assistant", content });

it("keeps his last message and its answer, even an answer over the old allowance", () => {
  const history = [said("Speak plainly."), replied("x".repeat(7_000))];
  expect(budgetHistory(history, "companion")).toEqual(history);
  expect(budgetHistory(history, "work")).toEqual(history);
});

it("clips an enormous last answer in the middle, keeping how it starts and how it ends", () => {
  const kept = budgetHistory([said("Plan it."), replied(`Start here. ${"x ".repeat(20_000)}Want me to book it?`)], "companion");
  expect(kept).toHaveLength(2);
  expect(kept[1]!.content).toMatch(/^Start here\./);
  expect(kept[1]!.content).toMatch(/Want me to book it\?$/);
  expect(kept[1]!.content.length).toBeLessThanOrEqual(12_000);
});

it("never lets results that landed after his last exchange push out the answer he is following up", () => {
  const history = [said("which niches?"), replied(`The tide-table app. ${"z".repeat(2_500)}`), ...[1, 2, 3, 4].map((n) => replied(`result ${n} ${"y".repeat(4_000)}`))];
  const kept = budgetHistory(history, "companion");
  expect(kept.slice(0, 2)).toEqual(history.slice(0, 2));
  expect(kept.at(-1)).toEqual(history.at(-1));
  expect(kept).not.toContain(history[2]);
});

it("drops the oldest replies first, leaving no hole, and keeps every message of his", () => {
  const history = [said("one"), replied("small and old"), said("two"), replied("b".repeat(9_000)), said("three"), replied("c".repeat(5_000)), said("four"), replied("the latest")];
  expect(budgetHistory(history, "companion")).toEqual([history[0], history[2], ...history.slice(4)]);
});

it("keeps one copy of recalled evidence and omits the recap when its turns are present", async () => {
  const { buildConversationPrompt } = await import("../conversation-responder.js");
  const { compileContext } = await import("../../cognition/context-compiler.js");
  const context = await compileContext({ intent: "Tell me about my bicycle", jev: { apiKey: "" } });
  context.user.personal = { profile: "# George\n## Constraints\n- Never send without permission.\n## Work\n- A bicycle is blue.\n- A kite is red.", memory: "", projection: "" };
  context.memory.relevant = [{ id: "1", content: "The bicycle is blue.", source: "note.md", relevance: 0.9, epistemicStatus: "observation", freshness: 1, temporalStatus: "background" }];
  context.conversation.recap = "duplicated recap";
  const result = buildConversationPrompt({ message: "Tell me about my bicycle", history: [{ role: "user", content: "I like cycling." }], memory: { verdict: "partial", matches: [{ id: "1", path: "note.md", excerpt: "The bicycle is blue.", stale: false }] }, situation: null }, context, { projectTurn: false });
  expect(result.prompt.match(/The bicycle is blue\./g)).toHaveLength(1);
  expect(result.prompt).not.toContain("duplicated recap");
  expect(result.prompt).toContain("Never send without permission.");
  expect(result.prompt).not.toContain("kite is red");
});

it("retains explicit profile constraints on a companion turn", async () => {
  const { buildConversationPrompt } = await import("../conversation-responder.js");
  const { compileContext } = await import("../../cognition/context-compiler.js");
  const context = await compileContext({ intent: "hello", jev: { apiKey: "" } });
  context.user.personal = { profile: "# George\n## Constraints\n- Never send without permission.", memory: "", projection: "" };
  const result = buildConversationPrompt({ message: "hello", history: [], memory: { verdict: "insufficient", matches: [] }, situation: null }, context, { projectTurn: false });
  expect(`${result.system}\n${result.prompt}`).toContain("Never send without permission.");
});

it("states each profile instruction once", async () => {
  const { buildConversationPrompt } = await import("../conversation-responder.js");
  const { compileContext } = await import("../../cognition/context-compiler.js");
  const context = await compileContext({ intent: "hello", jev: { apiKey: "" } });
  const profile = "# George\n## Safety\n- Never share passwords\n## Instructions\n- Keep replies short\n## People\n- Always ask before calling Theo\n- Theo is my brother";
  context.user.personal = { profile, memory: "", projection: "" };
  const result = buildConversationPrompt({ message: "how is Theo doing", history: [], memory: { verdict: "insufficient", matches: [] }, situation: null }, context, { projectTurn: false });
  expect(`${result.system}\n${result.prompt}`.match(/Never share passwords/g)).toHaveLength(1);
  expect(`${result.system}\n${result.prompt}`.match(/Keep replies short/g)).toHaveLength(1);
  expect(`${result.system}\n${result.prompt}`.match(/Always ask before calling Theo/g)).toHaveLength(1);
  expect(`${result.system}\n${result.prompt}`.match(/Theo is my brother/g)).toHaveLength(1);
});

it("keeps imperatives to Flyd and protected sections mandatory, and gives life facts the room that is left", async () => {
  const { isProfileInstruction } = await import("../context-budget.js");
  const imperatives = ["- Never call me Georgie", "- Don't feed me platitudes", "- Avoid em dashes", "- Keep answers short", "- Use British spelling", "- Stop hedging", "- Never need to apologise", "- Always proceed without asking for local edits", "- Be prepared to push back"];
  const facts = ["- Only child, grew up in Durban", "- Never owned a car", "- Always loved my grandmother's cooking", "- Never learned to swim, my dad tried"];
  for (const line of imperatives) expect(isProfileInstruction(line)).toBe(true);
  for (const line of facts) expect(isProfileInstruction(line)).toBe(false);
  const profile = ["# George", "## About me", "- George", "- Artist", ...facts, ...imperatives, "## Safety", "- My address stays private"].join("\n");
  const selected = budgetPersonalContext({ profile, memory: "", query: "hello", route: "companion" });
  for (const line of imperatives) expect(selected).toContain(line.slice(2));
  expect(selected).toContain("My address stays private");
  // A question rarely shares a word with the fact that answers it, so who he is comes along when there is room.
  for (const line of facts) expect(selected).toContain(line.slice(2));
  const crowded = `${profile}\n## About me\n${Array.from({ length: 400 }, (_, index) => `- Life fact number ${index} about a long ago summer`).join("\n")}`;
  const bounded = budgetPersonalContext({ profile: crowded, memory: "", query: "where did I grow up in Durban", route: "companion" });
  for (const line of imperatives) expect(bounded).toContain(line.slice(2));
  expect(bounded).toContain("Only child, grew up in Durban");
  expect(bounded.length).toBeLessThan(8_000);
});

it("gives explicit recall questions the recall budget but not save requests", async () => {
  const { buildConversationPrompt } = await import("../conversation-responder.js");
  const route = (message: string) => buildConversationPrompt({ message, history: [], memory: { verdict: "insufficient", matches: [] }, situation: null }, undefined, { projectTurn: false }).route;
  expect(route("remember to buy milk")).toBe("companion");
  expect(route("remember this: I prefer aisle seats")).toBe("companion");
  expect(route("do you remember what I said about Sam?")).toBe("recall");
  expect(route("what have I said about the kitchen tiles?")).toBe("recall");
});

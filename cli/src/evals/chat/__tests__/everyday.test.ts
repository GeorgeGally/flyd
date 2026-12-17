import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

interface Case { id: string; category: string; ask: string; history?: unknown[]; expect: { judge?: string; answer?: string[] } }
const { cases } = JSON.parse(readFileSync(new URL("../everyday.json", import.meta.url), "utf8")) as { cases: Case[] };

// `npm run evals:chat -- --suite everyday` runs these against the real model; here only that the set is whole.
it("holds twenty-five everyday questions, each with what a good reply does, and a few jobs for a team", () => {
  const everyday = cases.filter((item) => item.category !== "team");
  expect(everyday).toHaveLength(25);
  expect([...new Set(everyday.map((item) => item.category))].sort()).toEqual(["answer", "recall", "thread"]);
  expect(cases.length - everyday.length).toBeGreaterThanOrEqual(4);
  expect(new Set(cases.map((item) => item.id)).size).toBe(cases.length);
  for (const item of cases) expect(item.ask.trim() && (item.expect.judge?.trim() || item.expect.answer?.length), item.id).toBeTruthy();
});

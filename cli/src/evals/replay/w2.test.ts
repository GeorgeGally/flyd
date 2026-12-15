import { beforeAll, describe } from "vitest";
import { captureTurn } from "./capture.js";
import { OLD_WORK, SHELVED_INSTRUCTION, STATUS_INSTRUCTION, UNRELATED_QUESTIONS, W2 } from "./cases/w2.js";
import { describeReplay, replayTest } from "./describe.js";

describeReplay(W2);

describe("33 everyday questions beside old work", () => {
  const asStatus: string[] = [];
  const asShelved: string[] = [];
  beforeAll(async () => {
    for (const message of UNRELATED_QUESTIONS) {
      const { system } = await captureTurn({ id: "everyday", about: "", message, home: { work: OLD_WORK }, expect: {} }, "sure");
      if (system.includes(STATUS_INSTRUCTION)) asStatus.push(message);
      if (system.includes(SHELVED_INSTRUCTION)) asShelved.push(message);
    }
  }, 120_000);
  const flagged = (messages: string[]) => messages.length ? [`${messages.length} of ${UNRELATED_QUESTIONS.length}: ${messages.join(" ")}`] : [];
  replayTest("none is answered as a status question", false, () => flagged(asStatus));
  replayTest("none is told to talk about shelved work instead", false, () => flagged(asShelved));
});

import { deliverDeferredAnswer, type DeferredAnswer } from "../../conversation-view/deferred-answer.js";
import { recordEntourageChat, type ChatResult } from "../../conversation-view/entourage-chat.js";

/**
 * What one write of a Chief of Staff result did. `written` and `already` mean George can read it, so the report counts
 * as told; `failed` means he cannot, so the report stays untold and is written again once its two-minute claim lapses.
 */
export type Receipt = "written" | "already" | "failed";

/** Where a result goes: under the message in his window that asked for it, standing work's chat, or a notification. */
export type Delivery =
  | { to: "window"; answer: DeferredAnswer; dir?: string }
  | { to: "chat"; chat: ChatResult; dir?: string }
  | { to: "notification"; send: () => Promise<unknown> };

/** The one writer of a result. Never throws: a write that throws is `failed`, its error kept out of the receipt. */
export async function deliver(delivery: Delivery): Promise<Receipt> {
  try {
    switch (delivery.to) {
      case "window": return deliverDeferredAnswer(delivery.answer, delivery.dir);
      case "chat": return recordEntourageChat(delivery.chat, delivery.dir);
      case "notification":
        // The notification path keeps its own once-only ledger and retries what no adapter showed (runtime/delivered.ts).
        await delivery.send();
        return "written";
    }
  } catch {
    return "failed";
  }
}

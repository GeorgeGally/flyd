/** Past this length a reply holds real findings, and a promise inside it is not all it says. */
const SUBSTANTIAL = 700;

/** A promise to put it right, which only a hand-off or a started job makes true. */
const PROMISES_FIX = /\bI(?:'ll| will)\s+(?:fix|sort|look into|get (?:on|to)|handle|deal with|chase|investigate|find out|sort out|put)\b/i;

/** Whether the reply promises to fix or look into something, in few words. Pure. */
export function promisesFix(reply: string): boolean {
  return reply.trim().length < SUBSTANTIAL && PROMISES_FIX.test(reply);
}

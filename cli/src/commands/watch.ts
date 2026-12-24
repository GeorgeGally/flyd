// `flyd watch`: what Flyd keeps watch over, and what it would say now.
//   status   the open loops and when each sense last read
//   preview  read every sense now and judge, but write nothing and say nothing (--no-model: the template only)
//   run      one real watch now, as the background tick runs it

export async function runWatchCommand(action = "status", opts: { model?: boolean; json?: boolean } = {}): Promise<void> {
  const [{ readWatch, readCursors, describeLoops }, { runWatch, defaultSenses }] = await Promise.all([import("../watch/loops.js"), import("../watch/tick.js")]);
  if (action === "status") {
    const state = readWatch();
    const cursors = readCursors();
    if (opts.json) { process.stdout.write(`${JSON.stringify({ ...state, cursors }, null, 2)}\n`); return; }
    process.stdout.write(`${describeLoops(state)}\n\n`);
    for (const [sense, cursor] of Object.entries(cursors)) process.stdout.write(`${sense}: read ${cursor.at}${cursor.status === "unknown" ? ` (unreadable: ${cursor.reason ?? "unknown"})` : ""}\n`);
    return;
  }
  if (action !== "preview" && action !== "run") throw new Error(`Unknown watch action: ${action} (status, preview, run)`);
  const [{ query }, { chatModelChain }] = await Promise.all([import("../lib/llm.js"), import("../lib/config.js")]);
  const complete = opts.model === false ? undefined : (prompt: string) => query(prompt, undefined, undefined, undefined, undefined, { json: true, chain: chatModelChain(), source: "commands/watch" });
  // A preview reads every sense as if none had read yet, from a scratch state, so it shows everything there is to say.
  const preview = action === "preview";
  const scratch = preview ? (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "flyd-watch-preview-")) : undefined;
  const summary = await runWatch({
    ...(complete ? { complete } : {}), dryRun: preview, ignoreQuiet: preview,
    ...(scratch ? { dir: scratch, senses: await defaultSenses(), migrate: false } : {}),
  });
  if (scratch) (await import("node:fs")).rmSync(scratch, { recursive: true, force: true });
  if (!summary) { process.stdout.write("The watch is off (FLYD_WATCH=0) or already running.\n"); return; }
  if (opts.json) { process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`); return; }
  process.stdout.write([
    `Read: ${summary.read.join(", ") || "nothing due"}${summary.unknown.length ? `; unreadable: ${summary.unknown.map((item) => `${item.sense} (${item.reason})`).join(", ")}` : ""}`,
    `Loops: ${summary.open} open, ${summary.changed} changed, ${summary.closed} closed. Check-in: ${summary.touchpoint ?? "none due"}. Judged by: ${summary.looked ?? "nobody (nothing to judge)"}.`,
    ...summary.decisions.map((item) => `- ${item.decision} (tier ${item.tier}): ${item.message ?? item.why}`),
    "",
    summary.said ? `${preview ? "Would say" : "Said"}:\n${summary.said}${preview ? "" : `\n(shown: ${summary.confirmed ?? "not yet"})`}` : "Nothing worth saying now.",
  ].join("\n") + "\n");
}

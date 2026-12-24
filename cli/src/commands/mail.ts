// `flyd mail [status|on|off|sync|forget]`: George's own controls for Flyd's local copy of his Mac mail.
// Prints counts and plain reasons only, never mail.

import { setPriority } from "node:os";
import { blockedReason, forgetMacMailArchive, MacMailArchive, syncMacMailArchive } from "../connectors/mac-mail-archive.js";
import { macMailEnabled, setMacMailEnabled } from "../connectors/mac-mail.js";

const USAGE = "Usage: flyd mail [status|on|off|sync|forget]";

function say(line: string): void { process.stdout.write(`${line}\n`); }

function status(): void {
  say(`Mac Mail: ${macMailEnabled() ? "on" : "off"}`);
  const archive = MacMailArchive.open();
  if (!archive) { say("Local copy: none yet"); return; }
  try {
    const s = archive.status();
    say(`Local copy: ${s.messages} messages${s.indexed !== null ? ` of ${s.indexed} in Mail` : ""}${s.complete ? " (complete)" : s.pending !== null ? `, ${s.pending} still to copy` : ""}`);
    say(`Message text: ${s.withText} copied, ${s.notDownloaded} not downloaded by Mail yet, ${s.unreadable} unreadable`);
    say(`Last brought up to date: ${s.lastSync ?? "never"}`);
    if (s.blocked) say(`Paused: ${s.blocked}`);
  } finally { archive.close(); }
}

async function sync(): Promise<void> {
  if (!macMailEnabled()) {
    say("Mac Mail is off, so nothing was read. Switch it on in Flyd's Settings under Mac Mail, or run `flyd mail on`.");
    process.exitCode = 1;
    return;
  }
  // The first fill reads every message on the Mac: run it at the lowest priority so the Mac stays cool.
  try { setPriority(19); } catch { /* not allowed here; carry on */ }
  let shown = 0;
  try {
    const result = await syncMacMailArchive({
      batch: 100, pauseMs: 100,
      onProgress: ({ added, pending }) => { if (added - shown >= 1000) { shown = added; say(`… ${added} copied, ${pending} to go`); } },
    });
    if (result.busy) { say("Flyd is already bringing the copy up to date; try `flyd mail status` in a while."); return; }
    say(`Mail: ${result.indexed} messages. Added ${result.added}, removed ${result.removed}, updated ${result.updated}, rechecked ${result.rechecked}.`);
    say(`Message text: ${result.withText} copied, ${result.notDownloaded} not downloaded by Mail yet, ${result.unreadable} unreadable.`);
    say(result.complete ? "The local copy is complete; Flyd keeps it current while it runs." : `${result.pending} still to copy; run it again or let Flyd carry on in the background.`);
  } catch (error) {
    say(`Couldn't copy mail: ${blockedReason(error)}`);
    process.exitCode = 1;
  }
}

export async function runMail(args: string[]): Promise<void> {
  const [action = "status", ...rest] = args;
  if (rest.length) throw new Error(USAGE);
  switch (action) {
    case "status": status(); return;
    case "on":
      setMacMailEnabled(true);
      say("Mac Mail is on. Flyd will copy the text of your mail into a private, searchable copy on this Mac and keep it current. Run `flyd mail sync` to fill it now.");
      return;
    case "off":
      setMacMailEnabled(false);
      say("Mac Mail is off. Flyd stops reading Mail. The local copy is kept; `flyd mail forget` erases it.");
      return;
    case "sync": await sync(); return;
    case "forget":
      setMacMailEnabled(false);
      try {
        say(await forgetMacMailArchive() ? "Erased Flyd's local copy of your mail. Mac Mail is now off." : "There was no local copy to erase. Mac Mail is now off.");
      } catch (error) {
        say(`Mac Mail is now off, but the copy was not erased: ${(error as Error).message}`);
        process.exitCode = 1;
      }
      return;
    default: throw new Error(USAGE);
  }
}

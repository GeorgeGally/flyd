import { fetchPolybotSnapshot, formatPolybotReport, PC_UNREACHABLE_LINE } from "../runtime/polybot-hourly.js";

export async function runPolybotCommand(action = "report"): Promise<void> {
  if (action !== "report") throw new Error(`Unknown polybot action: ${action} (report)`);
  try {
    const line = formatPolybotReport(fetchPolybotSnapshot()).line;
    process.stdout.write(`${line}\n`);
  } catch {
    process.stdout.write(`${PC_UNREACHABLE_LINE}\n`);
  }
}

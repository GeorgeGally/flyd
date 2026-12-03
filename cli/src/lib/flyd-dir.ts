import { homedir } from "os";
import { resolve, join } from "path";

/**
 * Flyd's one home: FLYD_DIR when set, else ~/.flyd. Never inferred from the working directory:
 * the Mac app runs Core with cwd = cli/, and a stray ./.flyd there once split Core and the view
 * from the real conversations, objectives and command records in ~/.flyd.
 */
export function resolveFlydDir(): string {
  const configured = process.env.FLYD_DIR?.trim();
  if (configured) return resolve(configured);
  return join(homedir(), ".flyd");
}

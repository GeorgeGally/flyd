import { homedir } from "node:os";
import { join } from "node:path";

// Where the Flyd desk keeps a conversation and the images sent with it. Kept in one place because
// Design Mate once accepted only a folder the desk never wrote to, so no attached image reached it.

/** The desk's folder: one file per exchange, with images/ and files/ beside them. FLYD_ASKS_DIR moves it (tests). */
export function defaultAsksDir(): string {
  return process.env.FLYD_ASKS_DIR?.trim() || join(homedir(), ".flyd", "view", "asks");
}

/** The one folder the desk writes George's attached images into. */
export function deskImagesDir(asksDir = defaultAsksDir()): string {
  return join(asksDir, "images");
}

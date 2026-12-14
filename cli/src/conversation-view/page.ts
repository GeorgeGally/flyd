import { BASE_STYLE } from "./page/base-style.js";
import { CHAT_SCRIPT, WORKSPACE_SLOT } from "./page/chat-script.js";
import { WORKSPACE_SCRIPT } from "./page/script-workspace.js";
import { CHAT_STYLE } from "./page/chat-style.js";
import { DOCK_STYLE } from "./page/dock.js";
import { pageMarkup, type PageOptions } from "./page/markup.js";
import { PEOPLE_STYLE } from "./page/script-people.js";
import { WORKSPACE_STYLE } from "./page/workspace-style.js";
import { DESIGN_STUDIO_STYLE } from "./page/design-studio-style.js";
import { DESIGN_STUDIO_SCRIPT } from "./page/design-studio-script.js";

// The whole screen is two things: the conversation with Flyd and its message box, and the live
// organisation beside it. Everything is inline (see the CSP in server.ts); the page fetches nothing
// but this server's own /api endpoints. Styles, the one script and the markup live in page/.

export { BASE_STYLE };

export function renderPage(options: PageOptions): string {
  return pageMarkup(options,
    BASE_STYLE + CHAT_STYLE + DOCK_STYLE + PEOPLE_STYLE + DESIGN_STUDIO_STYLE +
      (options.workspace ? WORKSPACE_STYLE : ""),
    (options.workspace ? CHAT_SCRIPT.replace(WORKSPACE_SLOT, () => WORKSPACE_SCRIPT) : CHAT_SCRIPT) +
      "\n" + DESIGN_STUDIO_SCRIPT);
}

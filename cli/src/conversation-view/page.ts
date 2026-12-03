import { LEFT_STYLE } from "./left-column.js";
import { BASE_STYLE } from "./page/base-style.js";
import { CHROME_STYLE } from "./page/chrome-style.js";
import { COMPOSER_STYLE } from "./page/composer-style.js";
import { PICTURE_STYLE } from "./page/picture-style.js";
import { FRONT_STYLE } from "./page/front-style.js";
import { pageMarkup, type PageOptions } from "./page/markup.js";
import { MACHINE_STYLE } from "./page/machine-style.js";
import { MESSAGE_STYLE } from "./page/message-style.js";
import { SIDEBAR_LIB } from "./page/sidebar-lib.js";
import { ARTEFACT_CHAT_SCRIPT } from "./page/script-artefact-chat.js";
import { BRIEF_SCRIPT } from "./page/script-brief.js";
import { COLUMNS_SCRIPT } from "./page/script-columns.js";
import { COMPOSER_SCRIPT } from "./page/script-composer.js";
import { FRONT_SCRIPT } from "./page/script-front.js";
import { CORE_SCRIPT } from "./page/script-core.js";
import { MACHINES_SCRIPT } from "./page/script-machines.js";
import { MESSAGES_SCRIPT } from "./page/script-messages.js";
import { REPLIES_SCRIPT } from "./page/script-replies.js";
import { SESSION_SCRIPT } from "./page/script-session.js";
import { SHOW_SCRIPT } from "./page/script-show.js";
import { BOOT_SCRIPT } from "./page/script-boot.js";
import { THREADS_SCRIPT } from "./page/script-threads.js";
import { TODOS_SCRIPT } from "./page/script-todos.js";
import { TODAY_SCRIPT } from "./page/script-today.js";
import { TIMELINE_SCRIPT } from "./page/script-timeline.js";
import { WEEK_SCRIPT } from "./page/script-week.js";
import { TODAY_STYLE } from "./page/today-style.js";
import { SHOW_STYLE } from "./page/show-style.js";
import { THREAD_STYLE } from "./page/thread-style.js";
import { TODO_STYLE } from "./page/todo-style.js";
import { WEEK_STYLE } from "./page/week-style.js";
import { BARE_SCRIPT, BARE_STYLE } from "./page/bare-view.js";

// The whole page: one flat column, the captain's words and the replies, a
// slim header. Everything is inline (see the CSP in server.ts); the page
// fetches nothing but this server's own /api endpoints. Each part lives in
// page/: styles by area, the one page script in the order it runs, and the
// markup. The script parts are pieces of one IIFE: script-core.ts opens it and
// script-boot.ts closes it, so they only work joined in this order.

export { BASE_STYLE };

// Each part is written as its own template, opening on a new line; joined, a
// part runs straight on from the one before it.
function joined(parts: string[]): string {
  return "\n" + parts.map((part) => part.replace(/^\n/, "")).join("");
}

const STYLE = BASE_STYLE + joined([CHROME_STYLE, MESSAGE_STYLE, COMPOSER_STYLE]) + LEFT_STYLE + SHOW_STYLE + FRONT_STYLE + THREAD_STYLE + MACHINE_STYLE + TODO_STYLE + TODAY_STYLE + WEEK_STYLE + PICTURE_STYLE;

const SCRIPT_PARTS = [
  CORE_SCRIPT,
  SIDEBAR_LIB,
  MESSAGES_SCRIPT,
  BRIEF_SCRIPT,
  REPLIES_SCRIPT,
  COLUMNS_SCRIPT,
  ARTEFACT_CHAT_SCRIPT,
  SESSION_SCRIPT,
  COMPOSER_SCRIPT,
  FRONT_SCRIPT,
  THREADS_SCRIPT,
  MACHINES_SCRIPT,
  TODOS_SCRIPT,
  TODAY_SCRIPT,
  TIMELINE_SCRIPT,
  WEEK_SCRIPT,
  SHOW_SCRIPT,
];

export function renderPage(options: PageOptions): string {
  return pageMarkup(
    options,
    STYLE + (options.bare ? BARE_STYLE : ""),
    joined([...SCRIPT_PARTS, ...(options.bare ? [BARE_SCRIPT] : []), BOOT_SCRIPT]),
  );
}

import { PLACE_ICONS } from "./front-markup.js";

/**
 * The slim rail of places down the left of the main screen, Noticed and Settings: Chat, Noticed, News, System, Week and
 * People at the top, Settings at the foot. People is not a page of its own: it opens beside the chat. On a phone it lies along the top. The page it is on is marked current.
 */
export type DockPlace = "talk" | "noticed" | "settings";

export function dockMarkup(current: DockPlace): string {
  const here = (place: DockPlace) => current === place ? ' aria-current="page"' : "";
  return `<nav class="dock" aria-label="Places">
    <a href="/"${here("talk")}>${PLACE_ICONS.talk}<span>Chat</span></a>
    <a href="/noticed"${here("noticed")}>${PLACE_ICONS.noticed}<span>Noticed</span></a>
    <a href="/more?place=news">${PLACE_ICONS.news}<span>News</span></a>
    <a href="/more?place=machines">${PLACE_ICONS.machines}<span>System</span></a>
    <a href="/more?place=week">${PLACE_ICONS.week}<span>Week</span></a>
    <a href="/?open=people" data-open="people">${PLACE_ICONS.people}<span>People</span></a>
    <a class="dock-foot" href="/settings"${here("settings")}>${PLACE_ICONS.prefs}<span>Settings</span></a>
  </nav>`;
}

export const DOCK_STYLE = `
.dock { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 14px 0 20px; }
.dock a { display: flex; flex-direction: column; align-items: center; gap: 5px; width: 64px; padding: 10px 0 9px; border-radius: 10px; color: var(--muted); font: 500 11px/1.2 var(--sans); text-decoration: none; transition: color 160ms ease, background-color 160ms ease; }
.dock a:hover { color: var(--strong); }
.dock a[aria-current="page"] { color: var(--strong); background: var(--tint); }
.dock svg { display: block; flex: none; }
.dock .dock-foot { margin-top: auto; }
@media (max-width: 760px) {
  .dock { grid-row: 1; flex-direction: row; justify-content: flex-start; gap: 0; padding: 0 calc(var(--pad) - 10px); overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--faint); }
  .dock::-webkit-scrollbar { display: none; }
  .dock a { flex-direction: row; gap: 7px; width: auto; padding: 0 10px; min-height: 44px; border-radius: 0; background: none !important; font-size: 14px; }
  .dock .dock-foot { margin-top: 0; }
  .dock svg { width: 18px; height: 18px; }
}
/* A phone has room for seven names or seven icons, not both: every place stays in reach without scrolling the bar. */
@media (max-width: 480px) {
  .dock { padding: 0 calc(var(--pad) - 14px); }
  .dock svg { display: none; }
  .dock a { padding: 0 6px; font-size: 13px; }
}
`;

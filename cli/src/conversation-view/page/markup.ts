import { escapeHtml } from "../markdown.js";
import { dockMarkup } from "./dock.js";
import { themeBootScript, type ViewTheme } from "../view-theme.js";

/** `workspace`: offer the Workspace beside Team (FLYD_WORKSPACE_ENABLED); without it nothing of the Workspace is drawn. */
export interface PageOptions { assistantLabel: string; sendToken?: string; newSession?: string; theme?: ViewTheme; workspace?: boolean }

/**
 * The whole screen: the conversation with its message box, and the live organisation beside it.
 * Nothing else is drawn; the organisation folds to a small strip on a narrow window.
 */
export function pageMarkup(options: PageOptions, style: string, script: string): string {
  const label = escapeHtml(options.assistantLabel);
  const token = (options.sendToken ? ` data-send-token="${escapeHtml(options.sendToken)}"` : "")
    + (options.newSession ? ` data-new-session="${escapeHtml(options.newSession)}"` : "");
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${label}</title>
${themeBootScript(options.theme)}
<style>${style}</style>
</head>
<body${token}>
<div class="screen">
  ${dockMarkup("talk")}
  <section class="chat" aria-label="Conversation">
    <div class="stream" id="stream" role="log" aria-live="polite">
      <div class="working" id="working" hidden aria-label="${label} is working"><span class="dots"><i></i><i></i><i></i></span></div>
    </div>
    <p class="problem" id="problem" role="status"></p>
    <form class="composer" id="composer" hidden autocomplete="off">
      <div class="field">
        <ul class="commands" id="commands" role="listbox" aria-label="Commands" hidden></ul>
        <div class="replying" id="replying" hidden><span class="replying-quote" aria-hidden="true">“</span><p class="replying-to" id="replying-title"></p><button class="replying-clear" type="button" id="replying-clear" aria-label="Clear reply">✕</button></div>
        <div class="attachments" id="attachments" hidden></div>
        <textarea id="input" rows="1" placeholder="Write a message..." aria-label="Message"></textarea>
        <div class="tools">
          <button class="attach" id="attach" type="button" aria-label="Attach images or documents">+</button>
          <input type="file" id="attach-input" multiple hidden tabindex="-1">
          <button class="send" id="send" type="submit" disabled aria-label="Send message">↑</button>
        </div>
      </div>
      <button class="clear" id="clear" type="button" hidden>Clear chat</button>
    </form>
  </section>
  <aside class="org" id="org" aria-label="Organisation">
    <button class="org-bar" id="org-bar" type="button" aria-expanded="false" aria-controls="org-tree"><span class="org-bar-name">${label}</span><span class="org-bar-dots" id="org-dots"></span></button>
    ${options.workspace ? `<div class="side-switch" id="side-switch" role="group" aria-label="Beside the chat"><button type="button" id="side-team" aria-pressed="true">Team</button><button type="button" id="side-work" aria-pressed="false">Workspace</button></div>` : ""}
    <div class="org-tree" id="org-tree">
      <div class="tabs" role="tablist" aria-label="Beside the chat">
        <button class="tab" id="tab-graph" type="button" role="tab" aria-selected="true" aria-controls="panel-graph">Team</button>
        <button class="tab" id="tab-board" type="button" role="tab" aria-selected="false" aria-controls="panel-board" tabindex="-1">Switchboard</button>
        <button class="tab" id="tab-talk" type="button" role="tab" aria-selected="false" aria-controls="panel-talk" tabindex="-1">Chief of Staff</button>
        <button class="tab" id="tab-teams" type="button" role="tab" aria-selected="false" aria-controls="panel-teams" tabindex="-1">Teams</button>
        <button class="tab" id="tab-people" type="button" role="tab" aria-selected="false" aria-controls="panel-people" tabindex="-1">People</button>
      </div>
      <div class="panel graph-panel" id="panel-graph" role="tabpanel" aria-labelledby="tab-graph">
      <div class="diagram" id="org-diagram" role="group" aria-label="Organisation" aria-describedby="org-list"></div>
      <ul class="key" id="org-key" aria-label="What the dots mean"><li><span class="dot" data-state="working" aria-hidden="true"></span>Working</li><li><span class="dot" data-state="queued" aria-hidden="true"></span>Waiting to start</li><li><span class="dot" data-state="done" aria-hidden="true"></span>Finished</li><li><span class="dot" data-state="closed" aria-hidden="true"></span>Not confirmed</li><li><span class="dot" data-state="failed" aria-hidden="true"></span>Stuck</li></ul>
      <ul class="sr" id="org-list"></ul>
      <div class="detail" id="org-detail" aria-live="polite"></div>
      </div>
      <div class="panel board-panel" id="panel-board" role="tabpanel" aria-labelledby="tab-board" hidden>
        <div class="board-head"><h2 class="board-title" id="board-title"></h2><p class="board-finding" id="board-finding"></p></div>
        <div class="talk-empty board-empty" id="board-empty" role="status" hidden></div>
        <div class="board" id="board"></div>
        <div class="detail board-foot" id="board-detail" aria-live="polite"></div>
        <ol class="board-list" id="board-list" aria-label="Where each request went"></ol>
      </div>
      <div class="panel" id="panel-talk" role="tabpanel" aria-labelledby="tab-talk" hidden>
        <p class="talk-empty" id="talk-empty" hidden></p>
        <ol class="talk" id="talk"></ol>
      </div>
      <div class="panel" id="panel-teams" role="tabpanel" aria-labelledby="tab-teams" hidden>
        <p class="talk-empty" id="teams-empty" hidden></p>
        <ol class="talk" id="teams"></ol>
      </div>
      <div class="panel people-panel" id="panel-people" role="tabpanel" aria-labelledby="tab-people" hidden>
        <div id="people-home">
          <input class="people-search" id="people-search" type="search" placeholder="Find someone" aria-label="Find someone" hidden>
          <p class="talk-empty" id="people-empty" role="status" hidden></p>
          <ul class="people-list" id="people-list" aria-label="People"></ul>
          <div id="people-unsure"></div>
          <p class="people-foot" id="people-foot"></p>
        </div>
        <article class="person" id="person" hidden></article>
      </div>
    </div>
    ${options.workspace ? `<section class="workspace" id="workspace" hidden aria-label="Workspace">
      <div class="ws-bar"><span id="ws-state" role="status"></span><button type="button" id="ws-team-hint" hidden>Show in Team</button><button type="button" id="ws-take" hidden>Edit here</button><button type="button" id="ws-reload" hidden>Reload</button><button type="button" id="ws-export">Export</button><button type="button" id="ws-import">Import</button><input type="file" id="ws-import-file" accept=".zip,application/zip" hidden tabindex="-1"></div>
      <div class="ws-stage" id="ws-stage"></div>
      <div class="ws-focus" id="ws-focus" hidden></div>
    </section>` : ""}
  </aside>
</div>
<div class="lightbox" id="lightbox" hidden role="dialog" aria-label="Image"><img id="lightbox-img" alt=""></div>
<script>${script}</script>
</body>
</html>`;
}

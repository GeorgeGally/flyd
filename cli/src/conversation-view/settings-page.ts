import { escapeHtml } from "./markdown.js";
import { BASE_STYLE } from "./page/base-style.js";
import { DOCK_STYLE, dockMarkup } from "./page/dock.js";
import { themeBootScript, type ViewTheme } from "./view-theme.js";

// Settings, reached from the rail on the main screen. Its sections are Feeds and Mac Mail. Feeds: the RSS feeds and
// subreddits the news is read from. The narrower column adds one; the wider one lists them by kind
// and category, each with Pause or Resume and Remove (asked in place, never a browser dialog).
// Every change goes through /api/feeds to the scout's own sources file.

/** Shared with the Noticed page, which is laid out the same way. */
export const SETTINGS_STYLE = BASE_STYLE + `
:root { --pad: clamp(20px, 4vw, 48px); }
html, body { height: 100%; }
body { overflow: hidden; font: 400 17px/1.55 var(--sans); }
button, input { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.screen { display: grid; grid-template-columns: 76px minmax(0, 2fr) minmax(0, 3fr); height: 100vh; height: 100dvh; }
.side, .feeds { min-width: 0; overflow-y: auto; scrollbar-width: thin; }
.side { padding: 48px var(--pad) 64px; }
.feeds { padding: 48px var(--pad) 96px; border-left: 1px solid var(--faint); }
h1 { margin: 0 0 40px; font: 600 30px/1.15 var(--sans); color: var(--strong); letter-spacing: -0.02em; }
h2 { margin: 0 0 10px; font: 600 21px/1.25 var(--sans); color: var(--strong); letter-spacing: -0.01em; }
.lede { margin: 0 0 32px; max-width: 30em; color: var(--muted); text-wrap: pretty; }

.add label { display: block; margin: 0 0 20px; font: 400 14px/1.4 var(--sans); color: var(--fg); }
.add label[hidden] { display: none; }
.add input { display: block; width: 100%; height: 46px; margin: 8px 0 0; padding: 0 14px; border: 0; border-radius: 8px; background: var(--tint); color: var(--strong); font: 400 16px/1.3 var(--sans); }
.add input::placeholder { color: var(--muted); }
.add input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.said { min-height: 1.5em; margin: 20px 0 0; font: 400 15px/1.45 var(--sans); color: var(--muted); text-wrap: pretty; }
.said.bad { color: var(--strong); }
.go { display: inline-block; margin: 24px 0 0; padding: 13px 22px; border: 0; border-radius: 6px; background: var(--strong); color: var(--bg); font: 500 16px/1.3 var(--sans); cursor: pointer; transition: opacity 160ms ease; }
.go:hover { opacity: .86; }
.go:disabled { opacity: .5; cursor: default; }

.kind { margin: 0 0 72px; }
.kind-sum { margin: 0 0 8px; font: 400 15px/1.4 var(--sans); color: var(--muted); }
.group { margin: 36px 0 0; }
.group h3 { margin: 0 0 6px; font: 500 15px/1.35 var(--sans); color: var(--muted); }
.group ul { margin: 0; padding: 0; list-style: none; }
.feed { display: flex; align-items: center; gap: 16px; min-height: 52px; padding: 8px 0; border-bottom: 1px solid var(--faint); }
.feed-words { flex: 1; min-width: 0; }
.feed-name { display: block; color: var(--strong); overflow-wrap: anywhere; }
.feed-where { display: block; font: 400 13px/1.4 var(--sans); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.feed-state { flex: none; font: 400 14px/1.3 var(--sans); color: var(--muted); }
.feed.paused .feed-name { color: var(--muted); }
.feed.paused .feed-state { color: var(--accent); }
.feed-acts { flex: none; display: flex; align-items: center; gap: 4px; }
.feed-acts button { min-height: 36px; padding: 6px 10px; border: 0; border-radius: 6px; background: none; color: var(--fg); font: 500 14px/1.2 var(--sans); cursor: pointer; transition: background-color 160ms ease, color 160ms ease; }
.feed-acts button:hover { background: var(--tint); color: var(--strong); }
.feed-acts .ask { margin-right: 6px; font: 400 14px/1.3 var(--sans); color: var(--strong); }
.feed-acts button.sure { background: var(--strong); color: var(--bg); }
.feed.fresh { animation: fresh 1.6s ease; }
@keyframes fresh { from { background: color-mix(in srgb, var(--accent) 16%, transparent); } to { background: transparent; } }
@media (prefers-reduced-motion: reduce) { .feed.fresh { animation: none; } }
.note { margin: 40px 0 0; max-width: 36em; font: 400 15px/1.5 var(--sans); color: var(--muted); text-wrap: pretty; }
.empty { color: var(--muted); }
.source { margin: 48px 0 0; padding: 40px 0 0; border-top: 1px solid var(--faint); }
.source .lede { margin-bottom: 16px; }
.source ul { margin: 0 0 20px; padding: 0 0 0 1.1em; max-width: 30em; color: var(--muted); font: 400 15px/1.5 var(--sans); }
.source li { margin: 0 0 6px; }
.source-state { margin: 0; font: 500 16px/1.4 var(--sans); color: var(--strong); }
.source .go { margin-top: 36px; }
${DOCK_STYLE}
@media (max-width: 760px) {
  body { overflow: auto; font-size: 16px; }
  .screen { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto; height: auto; min-height: 100dvh; }
  .side, .feeds { overflow: visible; }
  .side { padding: 32px var(--pad) 24px; }
  .feeds { padding: 48px var(--pad) 72px; border-left: 0; border-top: 1px solid var(--faint); }
  h1 { margin-bottom: 28px; }
  .go { width: 100%; }
  .feed { flex-wrap: wrap; gap: 4px 12px; padding: 12px 0; }
  .feed-words { flex-basis: 100%; }
  .feed-acts { margin-left: auto; }
}
`;

const SCRIPT = String.raw`
(function () {
  var token = document.body.dataset.token || "";
  var list = document.getElementById("feeds");
  var form = document.getElementById("add");
  var input = document.getElementById("feed-input");
  var nameRow = document.getElementById("name-row");
  var nameInput = document.getElementById("feed-name");
  var category = document.getElementById("feed-category");
  var categories = document.getElementById("categories");
  var said = document.getElementById("said");
  var go = document.getElementById("go");
  var asking = "";
  var fresh = "";
  var state = { feeds: [], categories: [] };

  function api(body, retried) {
    return fetch("/api/feeds", {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "x-flyd-view-token": token },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      if (res.status === 403 && !retried) {
        return fetch("/api/token").then(function (r) { return r.json(); }).then(function (data) { token = data.token || token; return api(body, true); });
      }
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || "That didn't work. Try again in a moment.");
        return data;
      });
    });
  }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function tell(text, bad) { said.textContent = text || ""; said.classList.toggle("bad", !!bad); }
  function looksLikeAddress(text) { return /^[a-z][a-z0-9+.-]*:|^www\./i.test(text.trim()) && !/reddit\.com\/r\//i.test(text); }

  function groups(feeds) {
    var byKey = {};
    var order = [];
    feeds.forEach(function (feed) {
      var label = (feed.category || "").trim();
      var key = label.toLowerCase().replace(/\s+/g, " ");
      if (!byKey[key]) { byKey[key] = { label: label, feeds: [] }; order.push(key); }
      byKey[key].feeds.push(feed);
    });
    // One spelling for a category, the one on the list of categories.
    state.categories.forEach(function (name) { var key = name.toLowerCase().replace(/\s+/g, " "); if (byKey[key]) byKey[key].label = name; });
    return order.sort(function (a, b) {
      if (!a) return 1; if (!b) return -1;
      return byKey[a].label.localeCompare(byKey[b].label, undefined, { sensitivity: "base" });
    }).map(function (key) {
      var group = byKey[key];
      group.feeds.sort(function (x, y) { return x.name.localeCompare(y.name, undefined, { sensitivity: "base" }); });
      return group;
    });
  }
  function where(feed) {
    if (feed.kind === "reddit") return "reddit.com/r/" + feed.target;
    return String(feed.target).replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  }
  function row(feed) {
    var item = el("li", "feed" + (feed.status === "paused" ? " paused" : "") + (feed.id === fresh ? " fresh" : ""));
    item.dataset.id = feed.id;
    var words = el("span", "feed-words");
    words.appendChild(el("span", "feed-name", feed.name));
    if (feed.kind === "rss") words.appendChild(el("span", "feed-where", where(feed)));
    item.appendChild(words);
    item.appendChild(el("span", "feed-state", feed.status === "paused" ? "Paused" : "Active"));
    var acts = el("span", "feed-acts");
    if (asking === feed.id) {
      acts.setAttribute("role", "group");
      acts.setAttribute("aria-label", "Remove " + feed.name + "?");
      acts.appendChild(el("span", "ask", "Remove it?"));
      var yes = el("button", "sure", "Remove"); yes.type = "button"; yes.dataset.act = "remove-yes";
      var no = el("button", "", "Keep"); no.type = "button"; no.dataset.act = "remove-no";
      acts.appendChild(yes); acts.appendChild(no);
    } else {
      var toggle = el("button", "", feed.status === "paused" ? "Resume" : "Pause"); toggle.type = "button";
      toggle.dataset.act = feed.status === "paused" ? "resume" : "pause";
      toggle.setAttribute("aria-label", toggle.textContent + " " + feed.name);
      var remove = el("button", "", "Remove"); remove.type = "button"; remove.dataset.act = "remove";
      remove.setAttribute("aria-label", "Remove " + feed.name);
      acts.appendChild(toggle); acts.appendChild(remove);
    }
    item.appendChild(acts);
    return item;
  }
  function kindSection(title, feeds, note) {
    var section = el("section", "kind");
    section.setAttribute("aria-label", title);
    section.appendChild(el("h2", "", title));
    var paused = feeds.filter(function (feed) { return feed.status === "paused"; }).length;
    section.appendChild(el("p", "kind-sum", feeds.length + (feeds.length === 1 ? " feed" : " feeds") + (paused ? ", " + paused + " paused" : "")));
    if (!feeds.length) section.appendChild(el("p", "empty", "None yet."));
    groups(feeds).forEach(function (group) {
      var box = el("div", "group");
      box.appendChild(el("h3", "", group.label || "No category"));
      var ul = el("ul");
      group.feeds.forEach(function (feed) { ul.appendChild(row(feed)); });
      box.appendChild(ul);
      section.appendChild(box);
    });
    if (note) section.appendChild(el("p", "note", note));
    return section;
  }
  function draw() {
    var keep = list.scrollTop;
    list.replaceChildren(
      kindSection("RSS", state.feeds.filter(function (feed) { return feed.kind === "rss"; })),
      kindSection("Reddit", state.feeds.filter(function (feed) { return feed.kind === "reddit"; }),
        "Reddit lets a reader without an account fetch about one subreddit a minute, so with many subreddits each one is refreshed only every so often.")
    );
    list.scrollTop = keep;
    categories.replaceChildren.apply(categories, state.categories.map(function (name) { var option = document.createElement("option"); option.value = name; return option; }));
    if (fresh) {
      var added = list.querySelector('.feed.fresh');
      if (added && added.scrollIntoView) added.scrollIntoView({ block: "nearest" });
      fresh = "";
    }
  }
  function take(data) { state = { feeds: data.feeds || [], categories: data.categories || [] }; draw(); }
  function load() {
    api().then(take).catch(function (error) { list.replaceChildren(el("p", "empty", error.message)); });
  }

  input.addEventListener("input", function () { nameRow.hidden = !looksLikeAddress(input.value); if (said.classList.contains("bad")) tell(""); });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var text = input.value.trim();
    if (!text) { tell("Type a subreddit or a feed address.", true); input.focus(); return; }
    go.disabled = true;
    tell("");
    api({ action: "add", input: text, category: category.value, name: nameRow.hidden ? "" : nameInput.value }).then(function (data) {
      fresh = data.feed.id;
      take(data);
      tell("Added " + data.feed.name + (data.feed.category ? " to " + data.feed.category : "") + ". It's read from the next news run.");
      input.value = ""; nameInput.value = ""; nameRow.hidden = true;
      input.focus();
    }).catch(function (error) { tell(error.message, true); }).then(function () { go.disabled = false; });
  });
  list.addEventListener("click", function (event) {
    var button = event.target.closest ? event.target.closest("button[data-act]") : null;
    if (!button) return;
    var id = button.closest(".feed").dataset.id;
    var act = button.dataset.act;
    if (act === "remove") { asking = id; draw(); var sure = list.querySelector('.feed-acts .sure'); if (sure) sure.focus(); return; }
    if (act === "remove-no") { asking = ""; draw(); return; }
    button.disabled = true;
    api({ action: act === "remove-yes" ? "remove" : act, id: id }).then(function (data) {
      asking = "";
      take(data);
      tell(act === "remove-yes" ? "Removed " + data.feed.name + "." : (act === "pause" ? "Paused " : "Resumed ") + data.feed.name + ".");
    }).catch(function (error) { asking = ""; tell(error.message, true); load(); });
  });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape" && asking) { asking = ""; draw(); } });
  // On a phone the places scroll sideways along the top; Settings, the last of them, is kept in view.
  var dock = document.querySelector(".dock");
  var here = dock && dock.querySelector('[aria-current="page"]');
  if (here && dock.scrollWidth > dock.clientWidth) dock.scrollLeft = dock.scrollWidth;
  load();
})();
`;

// Mac Mail: one switch, off until George turns it on. Every change goes through /api/mac-mail.
const MAIL_SCRIPT = String.raw`
(function () {
  var token = document.body.dataset.token || "";
  var state = document.getElementById("mail-state");
  var button = document.getElementById("mail-toggle");
  var said = document.getElementById("mail-said");
  var on = false;
  function api(body, retried) {
    return fetch("/api/mac-mail", {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "x-flyd-view-token": token },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      if (res.status === 403 && !retried) {
        return fetch("/api/token").then(function (r) { return r.json(); }).then(function (data) { token = data.token || token; return api(body, true); });
      }
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || "That didn't work. Try again in a moment.");
        return data;
      });
    });
  }
  function show(enabled) {
    on = !!enabled;
    state.textContent = on ? "On. Flyd can read Mail when you ask." : "Off. Flyd can't see your Mail.";
    button.textContent = on ? "Turn off Mac Mail" : "Turn on Mac Mail";
    button.disabled = false;
  }
  button.addEventListener("click", function () {
    button.disabled = true;
    said.textContent = "";
    api({ enabled: !on }).then(function (data) {
      show(data.enabled);
      said.textContent = data.enabled ? "The first time Flyd reads Mail, macOS asks whether Flyd may control Mail. Choose OK." : "Flyd has stopped reading Mail. Its local copy is kept; run flyd mail forget in Terminal to erase it.";
    }).catch(function (error) { button.disabled = false; said.textContent = error.message; });
  });
  api().then(function (data) { show(data.enabled); }).catch(function (error) { state.textContent = error.message; });
})();
`;

export function renderSettingsPage(options: { token: string; theme?: ViewTheme }): string {
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Settings</title>
${themeBootScript(options.theme)}
<style>${SETTINGS_STYLE}</style>
</head>
<body data-token="${escapeHtml(options.token)}">
<div class="screen">
  ${dockMarkup("settings")}
  <section class="side" aria-labelledby="settings-title">
    <h1 id="settings-title">Settings</h1>
    <h2>Feeds</h2>
    <p class="lede">Where your news comes from. Add a subreddit or an RSS feed, pause one for a while, or remove it.</p>
    <form class="add" id="add" autocomplete="off" novalidate>
      <label>Subreddit or feed address<input id="feed-input" name="input" maxlength="2048" placeholder="r/plotterart or https://example.com/feed" spellcheck="false" autocapitalize="off" required></label>
      <label id="name-row" hidden>Name<input id="feed-name" name="name" maxlength="80" placeholder="As it should read in your news"></label>
      <label>Category<input id="feed-category" name="category" maxlength="60" list="categories" placeholder="Pick one or type a new one"></label>
      <datalist id="categories"></datalist>
      <button class="go" id="go" type="submit">Add feed</button>
      <p class="said" id="said" role="status" aria-live="polite"></p>
    </form>
    <section class="source" aria-labelledby="mail-title">
      <h2 id="mail-title">Mac Mail</h2>
      <p class="lede">Let Flyd look through the Mail app on this Mac when you ask it to.</p>
      <ul>
        <li>It can list your mailboxes, search, show what's unread and read a message.</li>
        <li>It can open a new draft for you to check, after you say yes. You send it yourself.</li>
        <li>It never sends, deletes, moves or flags mail, and never opens attachments.</li>
        <li>To search all of it quickly, it keeps a private copy of your mail's text (every account and folder, not attachments) on this Mac and keeps it current. That copy never leaves this Mac.</li>
        <li>What it reads isn't added to its memory unless you ask it to remember something.</li>
      </ul>
      <p class="source-state" id="mail-state" role="status" aria-live="polite">Off. Flyd can't see your Mail.</p>
      <button class="go" id="mail-toggle" type="button">Turn on Mac Mail</button>
      <p class="said" id="mail-said" role="status" aria-live="polite"></p>
    </section>
  </section>
  <div class="feeds" id="feeds" aria-label="Your feeds"></div>
</div>
<script>${SCRIPT}</script>
<script>${MAIL_SCRIPT}</script>
</body>
</html>`;
}

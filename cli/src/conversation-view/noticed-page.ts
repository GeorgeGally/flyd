import { escapeHtml } from "./markdown.js";
import { dockMarkup } from "./page/dock.js";
import { SETTINGS_STYLE } from "./settings-page.js";
import { themeBootScript, type ViewTheme } from "./view-theme.js";

// Flyd noticed: everything he raised with George unasked and why, beside which kinds he may raise and his quiet hours.
// Every change goes through /api/noticed (runtime/noticed.ts).

const STYLE = SETTINGS_STYLE + `
.switches { margin: 0; padding: 0; list-style: none; }
.switches li { display: flex; align-items: center; gap: 16px; min-height: 52px; border-bottom: 1px solid var(--faint); color: var(--strong); }
.switches li.off { color: var(--muted); }
.switches span { flex: 1; min-width: 0; }
.switches button { flex: none; min-height: 36px; padding: 6px 10px; border: 0; border-radius: 6px; background: none; color: var(--fg); font: 500 14px/1.2 var(--sans); cursor: pointer; }
.switches button:hover { background: var(--tint); color: var(--strong); }
.side h2 { margin-top: 56px; }
.quiet { display: flex; gap: 20px; }
.quiet label { flex: 1; font: 400 14px/1.4 var(--sans); color: var(--fg); }
.quiet input { display: block; width: 100%; height: 46px; margin: 8px 0 0; padding: 0 14px; border: 0; border-radius: 8px; background: var(--tint); color: var(--strong); color-scheme: light dark; }
.post { margin: 0 0 48px; max-width: 40em; }
.post time, .post .why { font: 400 14px/1.5 var(--sans); color: var(--muted); }
.post .words { margin: 6px 0 10px; color: var(--strong); overflow-wrap: anywhere; }
.post .words > :first-child { margin-top: 0; }
.post .words > :last-child { margin-bottom: 0; }
.post .why { margin: 0; text-wrap: pretty; }
`;

const SCRIPT = String.raw`
(function () {
  var token = document.body.dataset.token || "";
  var kinds = document.getElementById("kinds");
  var posts = document.getElementById("posts");
  var from = document.getElementById("quiet-from");
  var to = document.getElementById("quiet-to");
  var said = document.getElementById("said");
  function api(body, retried) {
    return fetch("/api/noticed", {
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
  function tell(text) { said.textContent = text || ""; }
  function draw(data) {
    from.value = data.quietFrom;
    to.value = data.quietTo;
    kinds.replaceChildren.apply(kinds, data.kinds.map(function (kind) {
      var row = el("li", kind.on ? "" : "off");
      row.appendChild(el("span", "", kind.name));
      var button = el("button", "", kind.on ? "Stop" : "Start again");
      button.type = "button";
      button.setAttribute("aria-label", (kind.on ? "Stop: " : "Start again: ") + kind.name);
      button.addEventListener("click", function () {
        button.disabled = true;
        api({ action: kind.on ? "stop" : "start", kind: kind.id }).then(function (next) {
          draw(next);
          tell(kind.on ? "Stopped. Flyd won't raise these." : "Flyd will raise these again.");
        }).catch(function (error) { button.disabled = false; tell(error.message); });
      });
      row.appendChild(button);
      return row;
    }));
    posts.replaceChildren.apply(posts, data.posts.length ? data.posts.map(function (post) {
      var row = el("article", "post");
      var at = new Date(post.at);
      var time = el("time", "", at.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) + ", " + at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
      time.dateTime = post.at;
      row.appendChild(time);
      var words = el("div", "words");
      words.innerHTML = post.html;
      row.appendChild(words);
      row.appendChild(el("p", "why", "Why: " + post.why));
      return row;
    }) : [el("p", "empty", "Nothing yet. When Flyd raises something with you, it is kept here with the reason.")]);
  }
  function quiet() {
    if (!from.value || !to.value) return;
    api({ action: "quiet", from: from.value, to: to.value }).then(function () { tell("Quiet hours saved."); }).catch(function (error) { tell(error.message); });
  }
  from.addEventListener("change", quiet);
  to.addEventListener("change", quiet);
  api().then(draw).catch(function (error) { tell(error.message); });
})();
`;

export function renderNoticedPage(options: { token: string; theme?: ViewTheme }): string {
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Flyd noticed</title>
${themeBootScript(options.theme)}
<style>${STYLE}</style>
</head>
<body data-token="${escapeHtml(options.token)}">
<div class="screen">
  ${dockMarkup("noticed")}
  <section class="side" aria-labelledby="noticed-title">
    <h1 id="noticed-title">Flyd noticed</h1>
    <p class="lede">What Flyd raised with you without being asked, and why. It says a few things a day at most, in your chat.</p>
    <ul class="switches" id="kinds" aria-label="What Flyd may raise"></ul>
    <h2>Quiet hours</h2>
    <p class="lede">Flyd raises nothing between these times.</p>
    <div class="quiet">
      <label>From<input id="quiet-from" type="time" required></label>
      <label>Until<input id="quiet-to" type="time" required></label>
    </div>
    <p class="said" id="said" role="status" aria-live="polite"></p>
  </section>
  <div class="feeds" id="posts" aria-label="What Flyd raised"></div>
</div>
<script>${SCRIPT}</script>
</body>
</html>`;
}

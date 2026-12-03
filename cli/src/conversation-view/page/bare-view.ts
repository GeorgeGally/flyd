export const BARE_HTML = `<details class="bare-org" id="bare-organisation">
  <summary>Teams</summary>
  <div class="bare-org-body">
    <section class="bare-answer" id="bare-answer" aria-label="Answer" hidden>
      <div class="bare-org-head"><h2>Answer</h2><button type="button" class="bare-hide" id="bare-answer-hide">Hide</button></div>
      <div class="bare-answer-body" id="bare-answer-body"></div>
    </section>
    <div class="bare-team" id="bare-team">
    <div class="bare-org-head"><h2>Organisation</h2><button type="button" class="bare-hide" id="bare-hide">Hide</button></div>
    <div class="bare-diagram" id="bare-diagram" role="group" aria-label="Organisation diagram" aria-describedby="bare-work-list"></div>
    <section class="bare-work" aria-label="Work">
      <h3>Work</h3>
      <div class="bare-work-list" id="bare-work-list"></div>
      <div class="bare-inspector" id="bare-inspector" aria-live="polite"></div>
    </section>
    </div>
  </div>
</details>
`;

export const BARE_STYLE = `
:root[data-bare] {
  --bare-org-w: clamp(320px, 34vw, 480px);
  --bare-pad: clamp(24px, 5vw, 72px);
}
:root[data-bare] body { height: 100vh; height: 100dvh; overflow: hidden; background: var(--bg); }
:root[data-bare] header {
  position: fixed; inset: 0 0 auto; height: var(--head-h); padding: 0 clamp(20px, 3vw, 44px);
  background: var(--bg); backdrop-filter: none; -webkit-backdrop-filter: none; border-bottom: 1px solid var(--faint);
}
:root[data-bare] header .front-date, :root[data-bare] header .when { display: none; }
:root[data-bare] header .picker { flex: 1; min-width: 0; }
:root[data-bare] header .bare-link { flex: none; min-height: 44px; margin-left: 12px; padding: 14px 0 0; color: var(--muted); text-decoration: none; font-size: 13px; }
:root[data-bare] header .bare-link:hover { color: var(--fg); }
:root[data-bare] header .bare-theme { position: static; flex: none; min-height: 44px; margin-left: 8px; padding: 8px 0; color: var(--muted); }
:root[data-bare] .irail, :root[data-bare] .rtabs, :root[data-bare] .jobs, :root[data-bare] .threads,
:root[data-bare] .machines, :root[data-bare] .todos, :root[data-bare] .stage-head, :root[data-bare] .job-view,
:root[data-bare] .news-page, :root[data-bare] .news-side, :root[data-bare] .week-page, :root[data-bare] .rail,
:root[data-bare] .left, :root[data-bare] .tv, :root[data-bare] .jump, :root[data-bare] #routine-suggestion { display: none !important; }
:root[data-bare] main {
  position: fixed; top: var(--head-h); left: 0; right: var(--bare-org-w); bottom: 118px;
  max-width: none; margin: 0 !important; padding: 36px var(--bare-pad) 44px !important; overflow-y: auto;
  scrollbar-width: thin; transition: opacity 180ms ease;
}
:root[data-bare] .msg.user { margin-top: 1.3em; }
:root[data-bare] .msg .body { font-size: 18px; }
:root[data-bare] .msg.assistant { font-size: 17px; line-height: 1.55; }
:root[data-bare] .empty { margin-top: 24vh; }
:root[data-bare] .composer {
  position: fixed; left: 0; right: var(--bare-org-w); bottom: 0; z-index: 4;
  padding: 14px var(--bare-pad) 20px; border-top: 1px solid var(--faint); background: var(--bg);
}
:root[data-bare] .composer .row { max-width: none; margin: 0 !important; padding: 0; }
:root[data-bare] .composer .field { margin-left: 0; padding: 8px 8px 8px 14px; border-radius: 12px; }
:root[data-bare] .composer #send { min-height: 40px; padding: 0 16px; }
:root[data-bare] .composer .hint { margin-top: 10px; }
.bare-org {
  position: fixed; top: var(--head-h); right: 0; bottom: 0; z-index: 6; width: var(--bare-org-w);
  padding: 30px 28px 24px; border-left: 1px solid var(--faint); background: var(--bg); overflow: hidden;
}
.bare-org[hidden] { display: none !important; }
.bare-org > summary { display: none; }
.bare-org-body { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; gap: 20px; overflow-y: auto; scrollbar-width: thin; }
.bare-org-head { display: flex; flex: none; align-items: baseline; justify-content: space-between; gap: 16px; }
.bare-hide { min-height: 44px; padding: 0 2px; border: 0; background: transparent; color: var(--muted); font: 400 13px/1 var(--sans); cursor: pointer; }
.bare-hide:hover { color: var(--fg); }
.bare-hide:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.bare-reopen[hidden] { display: none; }
.bare-team { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.bare-team[hidden], .bare-answer[hidden] { display: none; }
.bare-answer { flex: none; min-width: 0; }
.bare-answer-body { font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
.bare-org h2 { flex: none; margin: 0; color: var(--strong); font: 500 21px/1.2 var(--sans); }
.bare-diagram {
  flex: 0 0 auto; min-width: 0; min-height: 180px; overflow: visible;
  --pele-bg: var(--bg); --pele-fg: var(--fg); --pele-muted: var(--muted); --pele-line: var(--faint);
  --pele-surface: var(--tint); --pele-surface-alt: var(--bg); --pele-border: var(--faint);
  --pele-accent: var(--accent); --pele-critical: #bd4d47; --pele-radius: 12px; --pele-font: var(--sans);
}
.bare-diagram .working rect { fill: color-mix(in srgb, var(--accent) 18%, var(--tint)); }
.bare-diagram .queued rect, .bare-diagram .idle rect { fill: var(--tint); }
.bare-diagram .review rect, .bare-diagram .stale rect { fill: color-mix(in srgb, var(--muted) 14%, var(--bg)); }
.bare-diagram .blocked rect, .bare-diagram .failed rect { fill: color-mix(in srgb, #bd4d47 18%, var(--bg)); stroke: #bd4d47; }
.bare-diagram .done rect { fill: color-mix(in srgb, #438c64 18%, var(--bg)); }
.bare-diagram .unknown rect, .bare-diagram .cancelled rect { fill: var(--bg); stroke-dasharray: 4 3; }
.bare-diagram [data-id^="run_"] { cursor: default; }
.bare-diagram [aria-label] { color: var(--fg); }
.bare-diagram :is(button, [role="button"]):focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.bare-work { display: flex; flex: 0 0 auto; flex-direction: column; min-height: 180px; gap: 12px; }
.bare-work h3 { flex: none; margin: 0; color: var(--muted); font: 500 14px/1.3 var(--sans); }
.bare-work-list { flex: 0 0 auto; max-height: 18vh; min-height: 0; overflow-y: auto; }
.bare-work-item {
  display: flex; align-items: baseline; justify-content: space-between; gap: 14px; width: 100%; min-height: 46px;
  padding: 12px 2px; border: 0; border-bottom: 1px solid var(--faint); background: transparent;
  color: var(--fg); text-align: left; font: 400 14px/1.35 var(--sans); cursor: pointer;
}
.bare-work-item span:first-child { min-width: 0; overflow-wrap: anywhere; }
.bare-work-item span:last-child { flex: none; color: var(--muted); font-size: 12px; }
.bare-work-item[aria-pressed="true"] { color: var(--strong); }
.bare-work-item:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.bare-inspector { flex: none; display: grid; gap: 5px; min-width: 0; padding-top: 4px; color: var(--muted); font: 400 13px/1.45 var(--sans); overflow-wrap: anywhere; }
.bare-inspector h4 { margin: 0 0 3px; color: var(--strong); font: 500 16px/1.3 var(--sans); }
.bare-inspector p { margin: 0; }
.bare-inspector a { width: fit-content; margin-top: 8px; padding: 8px 0; color: var(--link); }
.bare-theme { border: 0; border-radius: 8px; background: transparent; font: 400 13px/1 var(--sans); cursor: pointer; }
.bare-theme:hover { color: var(--fg); }
.bare-theme:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 760px) {
  :root[data-bare] { --bare-org-w: 0px; --bare-pad: 20px; }
  :root[data-bare] header { padding-inline: 16px; }
  :root[data-bare] header .bare-link { margin-left: 8px; }
  :root[data-bare] main { bottom: 108px; padding: 28px 20px 36px !important; }
  :root[data-bare] .composer { padding: 12px 16px 16px; }
  .bare-org {
    inset: calc(var(--head-h) + 8px) 8px auto; width: auto; max-height: 58dvh; padding: 0;
    border: 0; background: transparent; overflow: visible;
  }
  .bare-org > summary {
    display: block; min-height: 46px; margin: 0 10px; padding: 13px 14px; border: 1px solid var(--faint);
    border-radius: 12px; background: var(--bg); color: var(--fg); font: 500 14px/1.3 var(--sans); cursor: pointer;
  }
  .bare-org-body {
    max-height: calc(58dvh - 54px); margin: 8px 10px 0; padding: 18px;
    border: 1px solid var(--faint); border-radius: 14px; background: var(--bg); overflow-y: auto;
  }
  .bare-org:not([open]) .bare-org-body { display: none; }
  .bare-diagram { min-height: 210px; }
  .bare-work-list { max-height: 22vh; }
}
@media (prefers-reduced-motion: reduce) {
  :root[data-bare] main { transition: none; }
}
`;

export const BARE_SCRIPT = `
  var bareDetails = document.getElementById("bare-organisation");
  var bareDiagram = document.getElementById("bare-diagram");
  var bareWorkList = document.getElementById("bare-work-list");
  var bareInspector = document.getElementById("bare-inspector");
  var bareMedia = window.matchMedia("(max-width: 760px)");
  var bareLatest = null;
  var barePele = null;
  var bareMounted = null;
  var bareMermaid = "";
  var bareNodeSignature = "";
  var bareSelected = "";
  var bareReopen = document.getElementById("bare-reopen");
  var bareDismissKey = "flyd-bare-dismissed";
  function bareDismissed() { try { return JSON.parse(localStorage.getItem(bareDismissKey) || "null"); } catch (_) { return null; } }
  var bareAnswerKey = "flyd-bare-answer-dismissed";
  var bareAnswerData = null;
  var bareAnswerShown = "";
  var bareTeam = document.getElementById("bare-team");
  var bareAnswerEl = document.getElementById("bare-answer");
  var bareAnswerBody = document.getElementById("bare-answer-body");
  function bareSync() { bareDetails.hidden = bareTeam.hidden && bareAnswerEl.hidden; }
  function bareDismissedFor(m, key) {
    var saved = key ? (function () { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (_) { return null; } })() : bareDismissed();
    return Boolean(saved && m && saved.semanticId === m.semanticId && saved.version === m.version && m.attention !== "requires_decision");
  }
  bareDetails.hidden = true;
  bareDetails.open = !bareMedia.matches;
  bareMedia.addEventListener("change", function () { bareDetails.open = !bareMedia.matches; });
  document.getElementById("bare-hide").addEventListener("click", function () {
    var m = bareLatest && bareLatest.manifestation;
    if (m) { try { localStorage.setItem(bareDismissKey, JSON.stringify({ semanticId: m.semanticId, version: m.version })); } catch (_) {} }
    bareDraw(bareLatest);
  });
  if (bareReopen) bareReopen.addEventListener("click", function () {
    try { localStorage.removeItem(bareDismissKey); } catch (_) {}
    bareDraw(bareLatest);
  });
  function bareAnswerDraw(data) {
    bareAnswerData = data;
    var m = data && data.manifestation;
    var shown = Boolean(m && m.renderer !== "none" && data.html && !bareDismissedFor(m, bareAnswerKey));
    bareAnswerEl.hidden = !shown;
    if (!shown) {
      bareAnswerBody.replaceChildren();
      bareAnswerShown = "";
    } else if (bareAnswerShown !== m.semanticId + ":" + m.version) {
      bareAnswerShown = m.semanticId + ":" + m.version;
      bareAnswerBody.innerHTML = data.html;
    }
    bareSync();
  }
  window.__flydBareAnswer = bareAnswerDraw;
  document.getElementById("bare-answer-hide").addEventListener("click", function () {
    var m = bareAnswerData && bareAnswerData.manifestation;
    if (m) { try { localStorage.setItem(bareAnswerKey, JSON.stringify({ semanticId: m.semanticId, version: m.version })); } catch (_) {} }
    bareAnswerDraw(bareAnswerData);
  });
  document.getElementById("bare-theme").addEventListener("click", function () { document.getElementById("theme").click(); });

  function bareState(state) {
    return ({ idle: "Idle", queued: "Queued", working: "Working", review: "In review", blocked: "Needs you", stale: "Stale", done: "Verified", failed: "Failed", unknown: "Unknown", cancelled: "Cancelled" })[state] || "Unknown";
  }
  function bareTime(value) {
    var time = Date.parse(value || "");
    return Number.isFinite(time) ? "Updated " + new Date(time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "";
  }
  function bareSelect(node, data) {
    bareSelected = node.id;
    bareInspector.replaceChildren();
    var title = document.createElement("h4");
    title.textContent = node.label;
    bareInspector.appendChild(title);
    var state = document.createElement("p");
    state.textContent = bareState(node.state);
    bareInspector.appendChild(state);
    if (node.project) {
      var project = document.createElement("p");
      project.textContent = node.project;
      bareInspector.appendChild(project);
    }
    if (node.blocker) {
      var blocker = document.createElement("p");
      blocker.textContent = node.blocker;
      bareInspector.appendChild(blocker);
    }
    var proofWords = { claimed: "The team says it is done.", evidenced: "It left evidence; not yet reviewed.", reviewed: "Reviewed; not yet verified.", verified: "Verified." };
    if (node.proof && proofWords[node.proof]) {
      var proof = document.createElement("p");
      proof.textContent = proofWords[node.proof];
      bareInspector.appendChild(proof);
    }
    if (node.critical && node.state !== "done") {
      var critical = document.createElement("p");
      critical.textContent = "The goal is waiting on this.";
      bareInspector.appendChild(critical);
    }
    var updated = bareTime(node.updatedAt);
    if (updated) {
      var time = document.createElement("p");
      time.textContent = updated;
      bareInspector.appendChild(time);
    }
    if (node.evidenceUrl) {
      try {
        var url = new URL(node.evidenceUrl);
        if (url.protocol === "https:" && !url.username && !url.password) {
          var link = document.createElement("a");
          link.href = url.href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Open result";
          bareInspector.appendChild(link);
        }
      } catch (_) {}
    }
    bareWorkList.querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.nodeId === bareSelected));
    });
  }
  function bareDraw(data) {
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.workItems) || typeof data.mermaid !== "string") return;
    bareLatest = data;
    if (!data.nodes.length || !data.mermaid) {
      bareTeam.hidden = true;
      bareSync();
      if (bareReopen) bareReopen.hidden = true;
      bareWorkList.replaceChildren();
      bareInspector.replaceChildren();
      bareNodeSignature = "";
      bareSelected = "";
      if (bareMounted) {
        bareMounted.destroy();
        bareMounted = null;
        bareDiagram.replaceChildren();
      }
      return;
    }
    var manifestation = data.manifestation;
    var hidden = Boolean(manifestation && (manifestation.renderer === "none" || bareDismissedFor(manifestation)));
    if (bareReopen) bareReopen.hidden = !(manifestation && manifestation.renderer !== "none" && hidden);
    bareTeam.hidden = hidden;
    bareSync();
    if (hidden) return;
    var items = data.workItems;
    var signature = JSON.stringify(items);
    if (signature !== bareNodeSignature) {
      bareNodeSignature = signature;
      bareWorkList.replaceChildren();
      if (!items.length) {
        var empty = document.createElement("p");
        empty.textContent = "No work is underway.";
        bareWorkList.appendChild(empty);
        bareInspector.replaceChildren();
      } else {
        items.forEach(function (node) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "bare-work-item";
          button.dataset.nodeId = node.id;
          button.setAttribute("aria-pressed", String(node.id === bareSelected));
          var label = document.createElement("span");
          label.textContent = node.label;
          var state = document.createElement("span");
          state.textContent = bareState(node.state);
          button.append(label, state);
          button.addEventListener("click", function () { bareSelect(node, data); });
          bareWorkList.appendChild(button);
        });
        var selected = items.find(function (node) { return node.id === bareSelected; }) || items[0];
        bareSelect(selected, data);
      }
    }
    if (barePele && !bareMounted) {
      bareMounted = barePele.mount(bareDiagram, data.mermaid, {
        links: false,
        images: false,
        maxEdges: 64,
        limit: 12000,
        zoom: { always: true, controls: true, labels: { zoomIn: "Zoom in", zoomOut: "Zoom out", reset: "Reset zoom" } },
        sanitize: sanitizeBareSvg,
        onError: function () { bareDiagram.textContent = "The organisation diagram could not be drawn."; }
      });
      bareMermaid = data.mermaid;
      return;
    }
    if (bareMounted && data.mermaid !== bareMermaid) {
      bareMermaid = data.mermaid;
      bareMounted.update(data.mermaid);
    }
  }
  window.__flydBareReceive = bareDraw;
  function sanitizeBareSvg(svg) {
    var parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
    var root = parsed.documentElement;
    if (root.localName !== "svg" || parsed.querySelector("parsererror")) throw new Error("Invalid diagram");
    var allowed = new Set(["svg", "g", "path", "rect", "text", "tspan", "defs", "marker", "circle", "line", "polyline", "polygon", "ellipse", "title", "desc", "clipPath"]);
    Array.from(root.querySelectorAll("*")).forEach(function (element) {
      if (!allowed.has(element.localName)) { element.remove(); return; }
      Array.from(element.attributes).forEach(function (attribute) {
        if (/^on/i.test(attribute.name) || /^(?:href|xlink:href|src)$/i.test(attribute.name)) element.removeAttribute(attribute.name);
      });
    });
    return document.importNode(root, true);
  }
  Promise.all([
    import("/bare/pele/core.js"),
    import("/bare/pele/diagrams/flowchart.js")
  ]).then(function (modules) {
    barePele = modules[0];
    barePele.register(modules[1].default);
    if (bareLatest) bareDraw(bareLatest);
    else bareDiagram.textContent = "Waiting for the organisation state.";
  }).catch(function () {
    bareDiagram.textContent = "The organisation diagram is unavailable.";
  });
`;

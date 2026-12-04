/**
 * The tab beside the team picture: what Flyd and the Chief of Staff have said to each other (and what the Chief of Staff told Flyd unprompted), newest first,
 * in plain words (read from /api/cos-talk). It runs inside the chat script's closure and uses its
 * el(), orgDot(), orgAgo(), withToken(), orgEl and orgBar. Read-only: nothing here sends anything.
 */
export const COS_TALK_SCRIPT = `
  var tabGraph = document.getElementById("tab-graph");
  var tabTalk = document.getElementById("tab-talk");
  var panelGraph = document.getElementById("panel-graph");
  var panelTalk = document.getElementById("panel-talk");
  var talkList = document.getElementById("talk");
  var talkEmpty = document.getElementById("talk-empty");
  var TALK_DOT = { done: "done", working: "working", waiting: "queued", stuck: "failed", stopped: "cancelled" };
  var TALK_WHO = { flyd: "Flyd", cos: "Chief of Staff" };
  var talkSignature = "";
  var talkTimer = 0;
  var talkOpen = false;

  function talkWords(words) {
    var box = el("div", "talk-words");
    var text = el("p", "talk-text", words.text);
    box.appendChild(text);
    if (words.more) {
      var more = el("button", "talk-more", "Show more");
      more.type = "button";
      more.setAttribute("aria-expanded", "false");
      more.addEventListener("click", function () {
        var open = more.getAttribute("aria-expanded") !== "true";
        more.setAttribute("aria-expanded", String(open));
        more.textContent = open ? "Show less" : "Show more";
        text.textContent = open ? words.more : words.text;
        text.classList.toggle("whole", open);
      });
      box.appendChild(more);
    }
    return box;
  }
  function talkWhen(iso) {
    var when = el("time", "talk-when", orgAgo(iso));
    when.dateTime = iso;
    var at = new Date(iso);
    if (isFinite(at.getTime())) when.title = at.toLocaleString();
    return when;
  }
  function talkDraw(entries) {
    var signature = JSON.stringify(entries);
    if (signature === talkSignature) return;
    talkSignature = signature;
    talkEmpty.hidden = entries.length > 0;
    talkEmpty.textContent = entries.length ? "" : "Nothing has passed between " + assistant + " and the Chief of Staff lately.";
    talkList.replaceChildren.apply(talkList, entries.map(function (entry) {
      var item = el("li", "thread");
      if (entry.project) item.appendChild(el("p", "thread-project", entry.project));
      entry.turns.forEach(function (turn) {
        var line = el("div", "turn " + turn.who + (turn.initiated ? " initiated" : ""));
        var who = el("p", "turn-who");
        who.appendChild(el("span", "", turn.initiated ? TALK_WHO.cos + " told " + assistant : TALK_WHO[turn.who] + (turn === entry.turns[0] ? " asked" : " said")));
        who.appendChild(talkWhen(turn.at));
        line.appendChild(who);
        line.appendChild(talkWords(turn.words));
        item.appendChild(line);
      });
      var outcome = el("div", "outcome " + entry.outcome.state);
      var state = el("p", "outcome-state");
      state.appendChild(orgDot(TALK_DOT[entry.outcome.state] || "working"));
      state.appendChild(el("span", "", entry.outcome.label));
      outcome.appendChild(state);
      if (entry.outcome.words) outcome.appendChild(talkWords(entry.outcome.words));
      item.appendChild(outcome);
      return item;
    }));
  }
  function talkLoad() {
    if (!VIEW_TOKEN) return;
    fetch(withToken("/api/cos-talk"))
      .then(function (response) { if (!response.ok) throw new Error("not read"); return response.json(); })
      .then(function (data) { if (talkOpen) talkDraw(data.entries || []); })
      .catch(function () {
        if (!talkOpen || talkSignature) return;
        talkEmpty.hidden = false;
        talkEmpty.textContent = "Couldn't read the conversation just now. It will try again.";
      });
  }
  function showTab(name) {
    var talk = name === "talk";
    talkOpen = talk;
    tabGraph.setAttribute("aria-selected", String(!talk));
    tabTalk.setAttribute("aria-selected", String(talk));
    tabGraph.tabIndex = talk ? -1 : 0;
    tabTalk.tabIndex = talk ? 0 : -1;
    panelGraph.hidden = talk;
    panelTalk.hidden = !talk;
    clearInterval(talkTimer);
    if (talk) {
      talkLoad();
      talkTimer = setInterval(talkLoad, 20000);
    } else {
      orgDraw();
    }
  }
  tabGraph.addEventListener("click", function () { showTab("graph"); });
  tabTalk.addEventListener("click", function () { showTab("talk"); });
  [tabGraph, tabTalk].forEach(function (tab) {
    tab.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      var next = tab === tabGraph ? tabTalk : tabGraph;
      showTab(next === tabTalk ? "talk" : "graph");
      next.focus();
      event.preventDefault();
    });
  });
  // Opening a run from Flyd.app shows the picture it names, so the picture tab comes back first.
  function talkGraphFirst() { if (talkOpen) showTab("graph"); }
`;

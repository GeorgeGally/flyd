/**
 * The tab beside the team picture: what Flyd and the Chief of Staff have said to each other (and what the Chief of Staff told Flyd unprompted),
 * as one plain two-sided thread, oldest first with the newest at the bottom (read from /api/cos-talk), and beside it the teams' own threads with the Chief of Staff (/api/cos-teams), grouped by team. The one who asks is the main chat's grey
 * bubble on the left, the one answering its plain right-hand text, and every message is headed with who said it to whom, since a side alone
 * cannot tell Flyd, the Chief of Staff and FirstMate apart. It runs inside the chat script's closure and uses its
 * el(), orgAgo(), orgDraw(), withToken(), orgEl and orgTree. Read-only: nothing here sends anything.
 */
export const COS_TALK_SCRIPT = `
  var tabGraph = document.getElementById("tab-graph");
  var tabTalk = document.getElementById("tab-talk");
  var tabTeams = document.getElementById("tab-teams");
  var panelGraph = document.getElementById("panel-graph");
  var panelTalk = document.getElementById("panel-talk");
  var panelTeams = document.getElementById("panel-teams");
  var talkList = document.getElementById("talk");
  var talkEmpty = document.getElementById("talk-empty");
  var teamsList = document.getElementById("teams");
  var teamsEmpty = document.getElementById("teams-empty");
  var talkSignature = "";
  var teamsSignature = "";
  var talkTimer = 0;
  var talkOpen = "";
  var talkFresh = false;

  function talkWords(words) {
    var box = el("div", "talk-words");
    var text = el("p", "talk-text", words.text);
    box.appendChild(text);
    if (words.more) {
      var more = el("button", "talk-more", "more");
      more.type = "button";
      more.setAttribute("aria-expanded", "false");
      more.addEventListener("click", function () {
        var open = more.getAttribute("aria-expanded") !== "true";
        more.setAttribute("aria-expanded", String(open));
        more.textContent = open ? "less" : "more";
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
  // What a piece of work is about, in a few words: its project and the start of what was asked.
  function talkTopic(project, first) {
    var line = (first || "").split(/[.\\n]/)[0].trim();
    if (line.length > 56) line = line.slice(0, 53).trimEnd() + "…";
    return project && line ? project + " — " + line : project || line;
  }
  // Messages in time order, as the main chat draws them: side "user" is the grey bubble on the left, "assistant" the plain text on the right.
  // A topic line shows only where the topic changes, and one small time sits under each run of one side's messages.
  function talkItems(messages, teamMode) {
    var items = [];
    var group = null;
    var lastTopic = null;
    var lastKey = null;
    messages.forEach(function (message) {
      var changed = message.key !== lastKey;
      if (teamMode && changed && (message.topic || message.status)) {
        var heading = el("li", "talk-status-row");
        if (message.topic) heading.appendChild(el("span", "talk-project", message.topic));
        if (message.status) heading.appendChild(el("span", "talk-status", message.status));
        items.push(heading);
      } else if (!teamMode && changed && message.topic && message.topic !== lastTopic) {
        items.push(el("li", "talk-topic", message.topic));
      }
      if (changed || !group || group.side !== message.side) {
        var item = el("li", "talk-group " + message.side);
        group = { side: message.side, item: item, time: null };
        items.push(item);
      }
      var bubble = el("div", "msg " + message.side);
      if (message.route) bubble.appendChild(el("span", "talk-name", message.route));
      bubble.appendChild(talkWords(message.words));
      if (message.count > 1) {
        var count = el("span", "talk-count", "\u00d7" + message.count);
        count.title = "Said " + message.count + " times in a row";
        bubble.appendChild(count);
      }
      group.item.appendChild(bubble);
      if (group.time) group.item.removeChild(group.time);
      group.time = talkWhen(message.at);
      group.item.appendChild(group.time);
      lastTopic = message.topic;
      lastKey = message.key;
    });
    return items;
  }
  function talkByTime(all) {
    return all.sort(function (a, b) {
      return (Date.parse(a.at) - Date.parse(b.at)) || (a.order - b.order);
    });
  }
  // Who said it to whom in the Chief of Staff's own tab; direct work FirstMate did for it is headed as its talk with FirstMate.
  function talkRoute(who, direct) {
    if (who === "flyd") return direct ? "Chief of Staff → FirstMate" : "Flyd → Chief of Staff";
    if (who === "firstmate") return "FirstMate → Chief of Staff";
    return "Chief of Staff → Flyd";
  }
  // Flyd and the Chief of Staff: every entry's turns (and the closing words, FirstMate's own result).
  function talkMessages(entries) {
    var all = [];
    var n = 0;
    entries.forEach(function (entry, e) {
      var topic = talkTopic(entry.project, entry.topic || (entry.turns[0] && entry.turns[0].words.text));
      entry.turns.forEach(function (turn) { all.push({ side: turn.who === "flyd" ? "user" : "assistant", route: talkRoute(turn.who, entry.direct), at: turn.at, words: turn.words, count: turn.count || 1, topic: topic, key: e, order: n++ }); });
      if (entry.outcome && entry.outcome.words) all.push({ side: "assistant", route: talkRoute("firstmate", entry.direct), at: entry.lastAt, words: entry.outcome.words, topic: topic, key: e, order: n++ });
    });
    return talkByTime(all);
  }
  // One team and the Chief of Staff: the team is the grey bubble, the Chief of Staff the plain text, as in the other tab.
  function teamMessages(team) {
    var statusByWork = {};
    team.turns.forEach(function (turn) { if (turn.status) statusByWork[turn.work] = turn.status; });
    return talkByTime(team.turns.map(function (turn, n) {
      var lead = turn.direct ? "Flyd" : "Chief of Staff";
      var route = turn.who === "flyd" ? "Flyd → Chief of Staff" : turn.who === "team" ? team.name + " → " + lead : lead + " → " + team.name;
      var state = statusByWork[turn.work];
      var status = state ? { waiting: "Waiting", working: "Working", review: "Checking", blocked: "Needs a decision", done: "Done", closed: "Closed, not confirmed", unchecked: "Finished, not checked", failed: "Didn't work out", stopped: "Stopped", unknown: "Status unclear" }[state] : "";
      return {
        side: turn.who === "cos" ? "assistant" : "user",
        at: turn.at,
        words: turn.words,
        topic: turn.project || "",
        status: status,
        route: route,
        key: turn.work,
        order: n,
      };
    }));
  }
  function talkScrollEnd() {
    [orgEl, orgTree].forEach(function (box) { if (box) box.scrollTop = box.scrollHeight; });
  }
  function talkAtEnd() {
    return [orgEl, orgTree].every(function (box) { return !box || box.scrollHeight - box.scrollTop - box.clientHeight < 80; });
  }
  // The thread is redrawn only when it changed; it stays where the reader is unless they were at the newest message.
  function talkPaint(name, signature, draw) {
    var held = name === "talk" ? talkSignature : teamsSignature;
    if (signature === held) {
      if (talkFresh) { talkFresh = false; talkScrollEnd(); }
      return;
    }
    if (name === "talk") talkSignature = signature; else teamsSignature = signature;
    var follow = talkFresh || talkAtEnd();
    talkFresh = false;
    draw();
    if (follow) talkScrollEnd();
  }
  function talkDraw(entries) {
    talkPaint("talk", JSON.stringify(entries), function () {
      talkEmpty.hidden = entries.length > 0;
      talkEmpty.textContent = entries.length ? "" : "Nothing has passed between " + assistant + " and the Chief of Staff lately.";
      talkList.replaceChildren.apply(talkList, talkItems(talkMessages(entries)));
    });
  }
  function teamsDraw(teams) {
    talkPaint("teams", JSON.stringify(teams), function () {
      teamsEmpty.hidden = teams.length > 0;
      teamsEmpty.textContent = teams.length ? "" : "Nothing has passed between the teams and the Chief of Staff lately.";
      var items = [];
      teams.forEach(function (team) {
        items.push(el("li", "talk-team", team.name));
        items = items.concat(talkItems(teamMessages(team), true));
      });
      teamsList.replaceChildren.apply(teamsList, items);
    });
  }
  function talkLoad() {
    if (!VIEW_TOKEN || !talkOpen || talkOpen === "graph" || talkOpen === "board") return;
    var teams = talkOpen === "teams";
    var empty = teams ? teamsEmpty : talkEmpty;
    fetch(withToken(teams ? "/api/cos-teams" : "/api/cos-talk"))
      .then(function (response) { if (!response.ok) throw new Error("not read"); return response.json(); })
      .then(function (data) {
        if (talkOpen === (teams ? "teams" : "talk")) { if (teams) teamsDraw(data.teams || []); else talkDraw(data.entries || []); }
      })
      .catch(function () {
        if (talkOpen !== (teams ? "teams" : "talk") || (teams ? teamsSignature : talkSignature)) return;
        empty.hidden = false;
        empty.textContent = "Couldn't read the conversation just now. It will try again.";
      });
  }
  var TABS = [["graph", tabGraph, panelGraph], ["board", document.getElementById("tab-board"), document.getElementById("panel-board")], ["talk", tabTalk, panelTalk], ["teams", tabTeams, panelTeams], ["people", document.getElementById("tab-people"), document.getElementById("panel-people")]];
  function showTab(name) {
    talkOpen = name;
    TABS.forEach(function (tab) {
      var on = tab[0] === name;
      tab[1].setAttribute("aria-selected", String(on));
      tab[1].tabIndex = on ? 0 : -1;
      tab[2].hidden = !on;
    });
    clearInterval(talkTimer);
    boardShow(name === "board");
    if (name === "board") return;
    // People is a reference George opens: read once when shown, never polled.
    if (name === "people") { peopleShow(); return; }
    if (name !== "graph") {
      talkFresh = true;
      talkLoad();
      talkTimer = setInterval(talkLoad, 20000);
    } else {
      orgDraw();
    }
  }
  TABS.forEach(function (tab, at) {
    tab[1].addEventListener("click", function () { showTab(tab[0]); });
    tab[1].addEventListener("keydown", function (event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      var next = TABS[(at + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
      showTab(next[0]);
      next[1].focus();
      event.preventDefault();
    });
  });
  // Opening a run from Flyd.app shows the picture it names, so the picture tab comes back first.
  function talkGraphFirst() { if (talkOpen && talkOpen !== "graph") showTab("graph"); }
`;

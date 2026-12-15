/**
 * The Switchboard tab beside the team picture: where each of George's recent requests went (read from /api/switchboard).
 * One cord per request, from his words to the team that had it (a dot per attempt), through the Chief of Staff's check,
 * to where it stands. Each place a request can end has its own colour, carried along its whole cord, and the line under
 * the title names each one with its count in that colour, so the words are the key. Pointing at a request lights its whole cord and dims
 * the rest; clicking it keeps it lit and opens the same detail the team picture opens. On a phone it is a plain list,
 * grouped by where each request stands. It runs inside the chat script's closure and uses its el(), svg(),
 * orgDetailFill(), withToken() and VIEW_TOKEN. Read-only, except an answer typed into a waiting question's detail.
 * It never shows a blank board: a week with no requests says so and lists the latest finished ones, and a read
 * that fails says why with a Reload button. A token gone stale because Flyd restarted is fetched afresh first.
 */
export const SWITCHBOARD_SCRIPT = `
  var boardBox = document.getElementById("board");
  var boardTitle = document.getElementById("board-title");
  var boardFinding = document.getElementById("board-finding");
  var boardDetail = document.getElementById("board-detail");
  var boardList = document.getElementById("board-list");
  var boardEmpty = document.getElementById("board-empty");
  var boardData = null;
  var boardDrawn = "";
  var boardSize = "";
  var boardPointer = false;
  var boardPending = false;
  var boardLeaveTimer = 0;
  var boardDetailDrawn = "";
  var boardHeld = "";
  var boardHover = "";
  var boardItemOpen = "";
  var boardOn = false;
  var boardTimer = 0;
  var boardProblem = "";
  var BOARD_STALE = "This page is older than Flyd's last restart, so it can't read the requests.";
  var BOARD_UNREACHABLE = "Couldn't reach Flyd to read the requests. Trying again.";
  var BOARD_ENDS = ["done", "shipped", "out", "you", "shelved", "unsent", "dropped"];
  var BOARD_END_WORDS = { done: "Done and checked", shipped: "Closed by FirstMate as shipped", out: "With the team", you: "Waiting on you", shelved: "Shelved", unsent: "Never sent", dropped: "Dropped" };
  var BOARD_TEAMS = [["coding", "FirstMate"], ["creative", "Design Mate"], ["knowledge", "Librarian"], ["life", "Life"], ["none", "No team"]];
  var BOARD_CHECKS = [["accepted", "Accepted"], ["short", "Not accepted"], ["open", "Not judged yet"], ["gaveup", "Gave up"]];
  var BOARD_HINT = "Point at a request to follow its cord. Click it to keep it open.";

  function boardIndex(list, key) { for (var i = 0; i < list.length; i++) if (list[i][0] === key) return i; return list.length; }
  // The newest request stays first; ties keep related cords together.
  function boardSorted(requests) {
    return requests.slice().sort(function (a, b) {
      return Date.parse(b.askedAt) - Date.parse(a.askedAt) || BOARD_ENDS.indexOf(a.end) - BOARD_ENDS.indexOf(b.end) || boardIndex(BOARD_TEAMS, a.team) - boardIndex(BOARD_TEAMS, b.team);
    });
  }
  // Work still with a team names the team when there is only one.
  function boardEndName(end, requests) {
    if (end !== "out") return BOARD_END_WORDS[end];
    var teams = {};
    requests.forEach(function (r) { if (r.end === "out" && r.team !== "none") teams[r.team] = true; });
    var keys = Object.keys(teams);
    return keys.length === 1 ? "With " + BOARD_TEAMS[boardIndex(BOARD_TEAMS, keys[0])][1] : "With a team";
  }
  function boardHeader(shown) {
    var checked = shown.filter(function (r) { return r.check !== "none" && r.check !== "open"; }).length;
    var accepted = shown.filter(function (r) { return r.check === "accepted"; }).length;
    boardTitle.textContent = shown.length ? "Where " + shown.length + (shown.length === 1 ? " request went" : " requests went") : "Nothing in flight right now";
    boardFinding.replaceChildren();
    if (!shown.length) return;
    boardFinding.appendChild(document.createTextNode(checked
      ? "The Chief of Staff checked " + checked + " and accepted " + (accepted ? accepted : "none") + ". "
      : "The Chief of Staff has not checked any yet. "));
    // Where they stand, each in its cord's colour: the words are the picture's key.
    var ends = BOARD_ENDS.filter(function (end) { return shown.some(function (r) { return r.end === end; }); });
    ends.forEach(function (end, i) {
      if (i) boardFinding.appendChild(document.createTextNode(i === ends.length - 1 ? " and " : ", "));
      var name = boardEndName(end, shown);
      var count = shown.filter(function (r) { return r.end === end; }).length;
      boardFinding.appendChild(el("b", "end-" + end, count + " " + name.charAt(0).toLowerCase() + name.slice(1)));
      if (end === "shipped" && checked && accepted < checked) boardFinding.appendChild(document.createTextNode(" all the same"));
    });
    boardFinding.appendChild(document.createTextNode("."));
  }

  // The footer: the detail of the request pointed at, else the one kept open, else how to use it.
  function boardRequest(id) {
    return boardData ? boardData.requests.filter(function (r) { return r.objectiveId === id; })[0] : null;
  }
  function boardDetailDraw() {
    var request = boardRequest(boardHover || boardHeld);
    var node = request && request.node;
    var drawn = JSON.stringify([node || null, node && node.decision ? orgSent.has(node.decision.reportId) : false]);
    if (drawn === boardDetailDrawn) return;
    boardDetailDrawn = drawn;
    boardDetail.replaceChildren();
    if (!node) { boardDetail.appendChild(el("p", "board-hint", BOARD_HINT)); return; }
    orgDetailFill(boardDetail, node, function () { boardDetailDrawn = ""; boardDetailDraw(); boardListDraw(); });
  }
  function boardLight() {
    var picture = boardBox.querySelector("svg");
    var id = boardHover || boardHeld;
    if (picture) {
      picture.classList.toggle("focus", !!id);
      picture.querySelectorAll(".on").forEach(function (n) { n.classList.remove("on"); });
      if (id) picture.querySelectorAll('[data-request="' + id + '"]').forEach(function (n) { n.classList.add("on"); });
    }
    boardDetailDraw();
  }
  // Crossing the hair of space between two cords keeps the last one lit rather than flashing the whole picture.
  function boardWire(node, id) {
    node.setAttribute("data-request", id);
    node.addEventListener("mouseenter", function () { clearTimeout(boardLeaveTimer); if (boardHover !== id) { boardHover = id; boardLight(); } });
    node.addEventListener("mouseleave", function () {
      clearTimeout(boardLeaveTimer);
      boardLeaveTimer = setTimeout(function () { boardHover = ""; boardLight(); }, 120);
    });
    node.addEventListener("click", function () { clearTimeout(boardLeaveTimer); boardHeld = boardHeld === id ? "" : id; boardHover = boardHeld ? id : ""; boardLight(); });
  }

  // Text width as drawn, or a fair guess where the page cannot measure it yet.
  function boardMeasure(picture, text, cls, size) {
    var probe = svg("text", { class: cls, x: -9999, y: -9999 }, text);
    picture.appendChild(probe);
    var width = probe.getComputedTextLength ? probe.getComputedTextLength() : 0;
    picture.removeChild(probe);
    return width || text.length * size * 0.52;
  }
  function boardFit(picture, text, cls, size, room) {
    if (boardMeasure(picture, text, cls, size) <= room) return text;
    var words = text.replace(/…$/, "").split(" ");
    while (words.length > 1) {
      words.pop();
      var cut = words.join(" ").replace(/[,.;:]+$/, "") + "…";
      if (boardMeasure(picture, cut, cls, size) <= room) return cut;
    }
    return words[0].slice(0, Math.max(3, Math.floor(room / (size * 0.52)) - 1)) + "…";
  }

  // What the board says above the picture: why a read failed, or that nothing is in flight and what finished last.
  function boardNotice() {
    boardEmpty.replaceChildren();
    if (boardProblem) {
      boardEmpty.appendChild(el("p", "", boardProblem));
      var again = el("button", "board-reload", "Reload");
      again.type = "button";
      again.addEventListener("click", function () { location.reload(); });
      boardEmpty.appendChild(again);
      boardEmpty.hidden = false;
      return;
    }
    var finished = boardData && !(boardData.requests || []).length ? boardData.finished || [] : null;
    boardEmpty.hidden = !finished;
    if (!finished) return;
    boardEmpty.appendChild(el("p", "", finished.length ? "No requests in the last week. The latest to finish:" : "No requests in the last week."));
    if (!finished.length) return;
    var list = el("ol", "board-finished");
    finished.forEach(function (r) {
      var item = el("li");
      item.appendChild(el("b", "", r.label));
      var day = new Date(r.askedAt);
      var when = isNaN(day.getTime()) ? "" : ", asked " + day.toLocaleDateString(undefined, { day: "numeric", month: "short" });
      item.appendChild(el("span", "", BOARD_END_WORDS[r.end] + when + (r.model ? ", " + r.model : "")));
      list.appendChild(item);
    });
    boardEmpty.appendChild(list);
  }

  function boardDraw() {
    boardNotice();
    if (!boardData || !boardOn) return;
    var all = boardSorted(boardData.requests || []);
    var W = Math.round(boardBox.clientWidth), H = Math.round(boardBox.clientHeight);
    var key = JSON.stringify([boardData, W, H]);
    if (key === boardDrawn) return;
    // New records while the pointer is on the picture wait until it leaves: the cords never move under it.
    if (boardPointer && boardSize === W + "x" + H && boardBox.querySelector("svg")) { boardPending = true; return; }
    boardPending = false;
    boardDrawn = key;
    boardSize = W + "x" + H;
    boardListDraw();
    if (!all.length || W < 300 || H < 160) { boardHeader(all); boardBox.replaceChildren(); boardDetailDraw(); return; }
    var HEAD = 30, across = H - HEAD - 16;
    // One screen: at least 15px a row, so the oldest requests give way when the window is short.
    var room = Math.max(4, Math.floor(across / 15));
    var shown = all.slice(0, room);
    boardHeader(shown);
    var picture = svg("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": "Every request as one cord, from asking to where it stands" });
    boardBox.replaceChildren(picture);
    // The model sits under its title when the row has the height for two lines, and after it when it does not.
    var stacked = across / shown.length >= 28;
    var modelWidths = shown.map(function (r) { return r.model ? boardMeasure(picture, r.model, "model", 12) : 0; });
    var labelRoom = Math.round(Math.max(190, W * 0.3, stacked ? 0 : Math.min(W * 0.45, Math.max.apply(null, modelWidths) + 90)));
    // The title gives way, never the model's name.
    var modelRooms = modelWidths.map(function (width) { return stacked || !width ? 0 : width + 8; });
    var labels = shown.map(function (r, i) { return boardFit(picture, r.label, "label", 14, Math.max(80, labelRoom - modelRooms[i])); });
    var leftW = Math.min(labelRoom, Math.max.apply(null, labels.map(function (t, i) { return Math.max(boardMeasure(picture, t, "label", 14) + modelRooms[i], stacked ? modelWidths[i] : 0); })));
    function group(keys, of) {
      return keys.map(function (k) { return { key: k[0], name: k[1], requests: shown.filter(function (r) { return of(r) === k[0]; }) }; })
        .sort(function (a, b) {
          var newest = function (requests) { return requests.reduce(function (at, r) { return Math.max(at, Date.parse(r.askedAt) || 0); }, 0); };
          return newest(b.requests) - newest(a.requests);
        });
    }
    var ends = group(BOARD_ENDS.map(function (e) { return [e, boardEndName(e, shown)]; }), function (r) { return r.end; }).filter(function (n) { return n.requests.length; });
    // The ends are named in the line under the title, so the right column is only their dots, centred under its title.
    var endTitle, endHalf, x0 = leftW + 14, x3, span;
    function endFit(title) {
      endTitle = title;
      endHalf = boardMeasure(picture, title, "stage", 13) / 2;
      x3 = W - Math.max(6, endHalf);
      span = x3 - x0;
    }
    endFit("Where it stands");
    // A narrow window shortens the last title when it would run into the check's, even with the check moved left.
    if (boardMeasure(picture, "The check", "stage", 13) / 2 + endHalf + 16 > span * 0.4) endFit("Now");
    var roomy = span * 0.32 >= 180;
    // The check's long title only where it clears the last title; when even the short one is tight, the check moves left a little.
    var checkTitle = "The Chief of Staff's check";
    var checkNeed = function () { return boardMeasure(picture, checkTitle, "stage", 13) / 2 + endHalf + 16; };
    if (checkNeed() > span * 0.32) checkTitle = "The check";
    var checkAt = Math.max(0.6, Math.min(0.68, 1 - checkNeed() / span));
    var stages = [
      { title: "You asked", nodes: shown.map(function (r) { return { requests: [r], solo: true }; }) },
      { title: roomy ? "Team, one dot per attempt" : "Team", nodes: group(BOARD_TEAMS, function (r) { return r.attempts ? r.team : "none"; }).filter(function (n) { return n.requests.length; }) },
      { title: checkTitle, nodes: group(BOARD_CHECKS, function (r) { return r.check; }).filter(function (n) { return n.requests.length || n.key === "accepted"; }) },
      { title: endTitle, nodes: ends }
    ];
    // The Team column moves left when long model names squeeze the picture, so its group names clear the check's.
    var widest = function (st) { return Math.max.apply(null, st.nodes.map(function (n) { return boardMeasure(picture, n.name + " " + n.requests.length, "node", 13); })); };
    var teamHalf = widest(stages[1]) / 2;
    var teamAt = Math.min(0.36 * checkAt / 0.68, Math.max(teamHalf / span, checkAt - (teamHalf + widest(stages[2]) / 2 + 8) / span));
    var frac = [0, teamAt, checkAt, 1], spot = {}, tightest = 12;
    stages.forEach(function (st, si) {
      st.at = x0 + span * frac[si];
      var count = st.nodes.reduce(function (n, node) { return n + Math.max(node.requests.length, 1); }, 0);
      var solo = si === 0;
      var gap = solo ? 0 : Math.max(24, Math.min(40, across * 0.07));
      // A grouped stage keeps room above its first group for that group's name, clear of the stage title.
      var lift = solo || si === 3 ? 0 : 24;
      var avail = across - lift;
      var pitch = solo ? across / shown.length : Math.min(17, (avail - (st.nodes.length - 1) * gap) / Math.max(1, count));
      var size = solo ? across : count * pitch + (st.nodes.length - 1) * gap;
      var c = (avail - size) / 2 + HEAD + lift;
      tightest = Math.min(tightest, pitch);
      st.nodes.forEach(function (node) {
        node.from = c;
        node.requests.forEach(function (r, i) { spot[si + ":" + r.objectiveId] = c + i * pitch + pitch / 2; });
        c += Math.max(node.requests.length, 1) * pitch;
        node.to = c;
        c += gap;
      });
    });
    // Each cord's pointing area stays narrower than the space between neighbouring cords, so two never fight for the pointer.
    picture.style.setProperty("--sb-hit", Math.max(4, Math.min(12, Math.floor(tightest) - 2)) + "px");
    var cords = svg("g", { class: "cords" }), marks = svg("g", { class: "marks" }), words = svg("g", { class: "words" });
    picture.appendChild(cords); picture.appendChild(marks); picture.appendChild(words);
    stages.forEach(function (st, si) {
      words.appendChild(svg("text", { class: "stage", x: st.at + (si === 0 ? -14 : 0), y: 12, "text-anchor": si === 0 ? "end" : "middle" }, st.title));
      st.nodes.forEach(function (node) {
        if (node.solo || si === 3) return;
        var t = svg("text", { class: "node", x: st.at, y: node.from - 10, "text-anchor": "middle" }, node.name + " ");
        t.appendChild(svg("tspan", {}, String(node.requests.length)));
        words.appendChild(t);
      });
    });
    // The least settled ends are drawn first and done work over them; a lit cord is lifted above everything.
    shown.slice().sort(function (a, b) { return BOARD_ENDS.indexOf(b.end) - BOARD_ENDS.indexOf(a.end); }).forEach(function (r) {
      var pts = [];
      for (var si = 0; si < stages.length; si++) if (spot[si + ":" + r.objectiveId] != null) pts.push([stages[si].at, spot[si + ":" + r.objectiveId], si]);
      var d = "";
      pts.forEach(function (p, i) {
        if (!i) { d = "M" + p[0] + "," + p[1]; return; }
        var prev = pts[i - 1], bend = (p[0] - prev[0]) / 2;
        d += " C" + (prev[0] + bend) + "," + prev[1] + " " + (p[0] - bend) + "," + p[1] + " " + p[0] + "," + p[1];
      });
      var tint = " end-" + r.end;
      var cord = svg("path", { class: "cord" + tint, d: d });
      cord.setAttribute("data-request", r.objectiveId);
      cords.appendChild(cord);
      var hit = svg("path", { class: "hit", d: d });
      hit.appendChild(svg("title", {}, r.label + ". " + r.facts));
      boardWire(hit, r.objectiveId);
      cords.appendChild(hit);
      pts.forEach(function (p) {
        if (p[2] === 1 && r.attempts) return;
        var socket = svg("circle", { class: "socket" + tint, cx: p[0], cy: p[1], r: 3.4 });
        socket.setAttribute("data-request", r.objectiveId);
        marks.appendChild(socket);
      });
      // At its team a request shows one dot per attempt, the first where the cord arrives.
      var desk = pts.filter(function (p) { return p[2] === 1; })[0];
      if (desk) for (var k = 0; k < Math.min(r.attempts, 6); k++) {
        var bead = svg("circle", { class: "bead" + tint, cx: desk[0] + k * 9, cy: desk[1], r: 3.3 });
        bead.setAttribute("data-request", r.objectiveId);
        marks.appendChild(bead);
      }
      var two = stacked && r.model;
      var label = svg("text", { class: "label", x: x0 - 14, y: spot["0:" + r.objectiveId] + (two ? -1 : 5), "text-anchor": "end" }, labels[shown.indexOf(r)]);
      label.appendChild(svg("title", {}, r.label));
      if (r.model) label.appendChild(svg("tspan", two ? { class: "model", x: x0 - 14, dy: 15 } : { class: "model", dx: 8 }, r.model));
      boardWire(label, r.objectiveId);
      words.appendChild(label);
    });
    if (boardHeld && !shown.some(function (r) { return r.objectiveId === boardHeld; })) boardHeld = "";
    boardLight();
  }

  // On a phone: the same facts as a plain list, grouped by where each request stands. A request opens its detail in place.
  function boardListDraw() {
    if (!boardData) return;
    var all = boardSorted(boardData.requests || []);
    var items = [];
    BOARD_ENDS.forEach(function (end) {
      var mine = all.filter(function (r) { return r.end === end; });
      if (!mine.length) return;
      var name = boardEndName(end, all);
      items.push(el("li", "board-group end-" + end, mine.length + " " + name.charAt(0).toLowerCase() + name.slice(1)));
      mine.forEach(function (r) {
        var item = el("li", "board-item end-" + end);
        item.setAttribute("data-request", r.objectiveId);
        var button = el("button");
        button.type = "button";
        button.setAttribute("aria-expanded", String(boardItemOpen === r.objectiveId));
        button.appendChild(el("b", "", r.label));
        var line = el("span", "board-facts");
        for (var k = 0; k < Math.min(r.attempts, 6); k++) line.appendChild(el("i"));
        line.appendChild(document.createTextNode(r.facts));
        button.appendChild(line);
        if (r.reason) button.appendChild(el("span", "", r.reason));
        button.addEventListener("click", function () {
          var top = button.getBoundingClientRect().top;
          boardItemOpen = boardItemOpen === r.objectiveId ? "" : r.objectiveId;
          boardListDraw();
          boardKeep(r.objectiveId, top);
        });
        item.appendChild(button);
        if (boardItemOpen === r.objectiveId) {
          var detail = el("div", "detail");
          orgDetailFill(detail, r.node, function () { boardListDraw(); boardDetailDrawn = ""; boardDetailDraw(); });
          item.appendChild(detail);
        }
        items.push(item);
      });
    });
    boardList.replaceChildren.apply(boardList, items);
  }

  // A refused token means Flyd restarted with a new one: ask the server for it once and read again.
  function boardRead(fresh) {
    return fetch(withToken("/api/switchboard")).then(function (response) {
      if (response.status !== 403 || !fresh) return response;
      return fetch("/api/token").then(function (r) { return r.json(); }).then(function (data) {
        if (!data || !data.token || data.token === VIEW_TOKEN) return response;
        VIEW_TOKEN = data.token;
        return boardRead(false);
      }, function () { return response; });
    });
  }
  function boardFailed(problem) {
    if (!boardOn) return;
    boardProblem = problem;
    boardNotice();
    // Unreachable usually means a restart in progress: look again soon rather than in twenty seconds.
    clearInterval(boardTimer);
    boardTimer = setInterval(boardLoad, problem === BOARD_UNREACHABLE ? 5000 : 20000);
  }

  // A tapped request stays under the finger, even when the one open above it closes.
  function boardKeep(id, top) {
    var item = boardList.querySelector('.board-item[data-request="' + id + '"]');
    if (!item) return;
    var button = item.querySelector("button");
    var moved = button.getBoundingClientRect().top - top;
    if (moved) {
      var scroller = document.scrollingElement;
      for (var n = boardList.parentElement; n; n = n.parentElement) {
        var y = getComputedStyle(n).overflowY;
        if ((y === "auto" || y === "scroll") && n.scrollHeight > n.clientHeight) { scroller = n; break; }
      }
      scroller.scrollTop += moved;
    }
    button.focus({ preventScroll: true });
  }

  function boardLoad() {
    if (!boardOn) return;
    boardRead(true)
      .then(function (response) {
        if (response.status === 403) { boardFailed(BOARD_STALE); return; }
        if (!response.ok) { boardFailed(BOARD_UNREACHABLE); return; }
        return response.json().then(function (data) {
          if (!boardOn) return;
          var recovered = boardProblem === BOARD_UNREACHABLE;
          boardProblem = "";
          boardData = { requests: data.requests || [], finished: data.finished || [] };
          boardDraw();
          if (recovered) { clearInterval(boardTimer); boardTimer = setInterval(boardLoad, 20000); }
        });
      })
      .catch(function () { boardFailed(BOARD_UNREACHABLE); });
  }
  function boardShow(on) {
    boardOn = on;
    clearInterval(boardTimer);
    boardPointer = false;
    if (!on) return;
    boardDrawn = "";
    boardDraw();
    boardLoad();
    boardTimer = setInterval(boardLoad, 20000);
  }
  boardBox.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse" || e.pointerType === "pen") boardPointer = true; });
  boardBox.addEventListener("pointerleave", function () { boardPointer = false; if (boardPending) boardDraw(); });
  if (window.ResizeObserver) new ResizeObserver(function () { if (boardOn) boardDraw(); }).observe(boardBox);
`;

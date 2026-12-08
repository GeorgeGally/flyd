/**
 * The Workspace beside the chat. This page is the only thing that reads or writes George's board: it keeps
 * the view token, does every request, and hands the board to a sandboxed frame that has no origin and no
 * token. The frame and this page speak only through messages checked by window and by a nonce made here.
 *
 * Nothing here opens the Workspace, moves its camera or changes what is selected unless he does: results
 * from the chat or a team never touch the board, and a deep link from Flyd.app waits behind "Show in Team".
 * Inert when the page has no Workspace (FLYD_WORKSPACE_ENABLED off).
 */
export const WORKSPACE_SCRIPT = `
  (function () {
    var ws = document.getElementById("workspace");
    if (!ws) return;
    var stage = document.getElementById("ws-stage");
    var focus = document.getElementById("ws-focus");
    var stateEl = document.getElementById("ws-state");
    var teamBtn = document.getElementById("side-team");
    var workBtn = document.getElementById("side-work");
    var hintBtn = document.getElementById("ws-team-hint");
    var takeBtn = document.getElementById("ws-take");
    var reloadBtn = document.getElementById("ws-reload");
    var importFile = document.getElementById("ws-import-file");
    function rand() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return (b % 36).toString(36); }).join(""); }
    var WINDOW = rand();
    var nonce = "";
    var frame = null;
    var revision = 0;
    var readOnly = false;
    var dirty = false;
    var saving = false;
    var queued = null;
    var stuck = false;
    var pendingOpen = null;
    var leaving = null;
    var SIDE_KEY = "flyd.side";

    function say(text, problem) { stateEl.textContent = text; stateEl.dataset.state = problem ? "problem" : ""; }
    function api(path, init) { return tokenFetch(path, init || {}, true); }
    function jsonOf(response) { return response.json().then(function (data) { return { ok: response.ok, status: response.status, data: data }; }); }
    function send(message, transfer) { if (frame && frame.contentWindow) frame.contentWindow.postMessage(Object.assign({ flyd: "workspace", nonce: nonce }, message), "*", transfer || []); }

    // ---- Which side shows: his choice only, remembered across the page loads the dock links cause.
    function showing() { return orgEl.classList.contains("side-work"); }
    function show(side) {
      var work = side === "work";
      orgEl.classList.toggle("side-work", work);
      ws.hidden = !work;
      teamBtn.setAttribute("aria-pressed", String(!work));
      workBtn.setAttribute("aria-pressed", String(work));
      try { localStorage.setItem(SIDE_KEY, work ? "work" : "team"); } catch (error) {}
      if (work && !frame) boot();
      if (!work) orgDraw();
    }
    teamBtn.addEventListener("click", function () { show("team"); });
    workBtn.addEventListener("click", function () { show("work"); });
    // A deep link from Flyd.app names something in Team. With the Workspace showing it waits here until he asks.
    window.flydWorkspaceHolds = function (open) {
      if (!showing()) return false;
      pendingOpen = open;
      hintBtn.hidden = false;
      return true;
    };
    hintBtn.addEventListener("click", function () { hintBtn.hidden = true; show("team"); if (pendingOpen) pendingOpen(); pendingOpen = null; });

    // ---- The board.
    function dataUrl(blob) { return new Promise(function (resolve, reject) { var reader = new FileReader(); reader.onload = function () { resolve(String(reader.result)); }; reader.onerror = reject; reader.readAsDataURL(blob); }); }
    function boot(take) {
      say("Opening the board…");
      takeBtn.hidden = true; reloadBtn.hidden = true;
      if (frame) { frame.remove(); frame = null; }
      nonce = rand();
      dirty = false; queued = null; stuck = false;
      api("/api/workspace/board?window=" + WINDOW + (take ? "&take=1" : "")).then(jsonOf).then(function (answer) {
        if (!answer.ok) throw new Error(answer.data.error || "the board could not be read");
        var board = answer.data;
        revision = board.revision; readOnly = board.readOnly;
        return Promise.all(board.files.map(function (file) {
          return api("/api/workspace/files/" + encodeURIComponent(file.id)).then(function (response) { if (!response.ok) throw new Error("a picture could not be read"); return response.blob(); })
            .then(dataUrl).then(function (url) { return { id: file.id, mimeType: file.mimeType, dataURL: url }; });
        })).then(function (files) {
          var made = document.createElement("iframe");
          made.setAttribute("sandbox", "allow-scripts");
          made.setAttribute("title", "Workspace board");
          made.setAttribute("referrerpolicy", "no-referrer");
          made.src = "/workspace/frame?n=" + nonce;
          made.dataset.init = "1";
          frame = made;
          frame.flydInit = { t: "init", elements: board.elements, view: board.view, files: files, readOnly: readOnly };
          stage.replaceChildren(frame);
        });
      }).catch(function (error) { say("The board did not open: " + (error.message || "try again"), true); reloadBtn.hidden = false; });
    }
    reloadBtn.addEventListener("click", function () { boot(); });
    takeBtn.addEventListener("click", function () { boot(true); });

    function bytesOf(url) {
      var comma = url.indexOf(",");
      var raw = atob(url.slice(comma + 1));
      var out = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    }
    function save() {
      if (saving || !queued || readOnly || stuck) return;
      var change = queued; queued = null; saving = true;
      say("Saving…");
      var uploads = (change.newFiles || []).filter(function (file) { return /^data:image\\/(png|jpeg|gif|webp);base64,/.test(file.dataURL || ""); }).map(function (file) {
        return api("/api/workspace/files/" + encodeURIComponent(file.id) + "?window=" + WINDOW, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: bytesOf(file.dataURL) })
          .then(jsonOf).then(function (answer) { if (!answer.ok) throw Object.assign(new Error(answer.data.error || "a picture could not be saved"), { status: answer.status }); return file.id; });
      });
      Promise.all(uploads).then(function (ids) {
        if (ids.length) send({ t: "stored", ids: ids });
        return api("/api/workspace/board", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ window: WINDOW, baseRevision: revision, elements: change.elements, view: change.view }) }).then(jsonOf);
      }).then(function (answer) {
        if (answer.ok) { revision = answer.data.revision; if (!queued) { dirty = false; say("Saved"); } return; }
        throw Object.assign(new Error(answer.data.error || "not saved"), { status: answer.status });
      }).catch(function (error) {
        if (error.status === 409) { stuck = true; say("Not saved: the board was changed in another window. Reload to see it; what is on screen here stays until you do.", true); reloadBtn.hidden = false; }
        else if (error.status === 423) { stuck = true; readOnly = true; say("Not saved: the board is open for editing in another window.", true); takeBtn.hidden = false; }
        else { if (!queued) queued = change; say("Not saved yet: " + (error.message || "no answer") + ". Trying again.", true); setTimeout(save, 4000); }
      }).then(function () {
        saving = false;
        if (queued && !stuck) save();
        else if (!dirty && leaving) { var go = leaving; leaving = null; location.href = go; }
      });
    }

    function selectionToChat(message) {
      var ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
      var files = (message.images || []).filter(function (image) { return ext[image.mimeType] && image.buffer; }).slice(0, 4)
        .map(function (image, index) { return new File([image.buffer], (image.sketch ? "board-selection" : "board-image-" + (index + 1)) + "." + ext[image.mimeType], { type: image.mimeType }); });
      if (!files.length) return;
      addFiles(files);
      var count = Number(message.pictures) || 0;
      var what = (count ? count + " image" + (count === 1 ? "" : "s") : "") + (message.drawn ? (count ? " and a sketch" : "a sketch") : "");
      var note = "[From my board: " + (what || "a selection") + ", as " + (message.role === "current" ? "the current design" : "inspiration") + "]";
      // The note says what the pictures are for; the words are his to write, and nothing is sent until he sends it.
      var rest = input.value.replace(/^\\[From my board: [^\\]]*\\]\\n?/, "");
      input.value = note + "\\n" + rest;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }

    window.addEventListener("message", function (event) {
      if (!frame || event.source !== frame.contentWindow) return;
      var message = event.data;
      if (!message || message.flyd !== "workspace" || message.nonce !== nonce) return;
      if (message.t === "ready") { if (frame.flydInit) { send(frame.flydInit); frame.flydInit = null; } }
      else if (message.t === "shown") { say(readOnly ? "Open for editing in another window; you can look, not change." : "Saved"); takeBtn.hidden = !readOnly; alive(); }
      else if (message.t === "dirty") { if (!readOnly) dirty = true; }
      else if (message.t === "clean") { if (!queued && !saving) { dirty = false; if (leaving) { var next = leaving; leaving = null; location.href = next; } } }
      else if (message.t === "change") { if (readOnly) return; dirty = true; queued = { elements: message.elements, view: message.view, newFiles: (queued && queued.newFiles ? queued.newFiles : []).concat(message.newFiles || []) }; save(); }
      else if (message.t === "selection") selectionToChat(message);
      else if (message.t === "open-card" || message.t === "new-card") { if (message.t === "open-card") openCard(String(message.kind), String(message.id)); }
    });

    // Holding the board: a window that stops checking in gives it up, so another can edit.
    function alive() {
      if (!frame || readOnly || document.hidden) return;
      api("/api/workspace/alive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ window: WINDOW }) }).catch(function () {});
    }
    setInterval(alive, 20000);
    document.addEventListener("visibilitychange", function () { if (document.hidden) send({ t: "flush" }); else alive(); });
    // The dock's links load another page. An edit still on its way is saved first, then the link is followed.
    Array.prototype.forEach.call(document.querySelectorAll(".dock a"), function (link) {
      link.addEventListener("click", function (event) {
        if (!frame || readOnly || stuck || (!dirty && !saving && !queued)) return;
        event.preventDefault();
        leaving = link.href;
        send({ t: "flush" });
        setTimeout(function () { if (leaving) { var go = leaving; leaving = null; location.href = go; } }, 3000);
      });
    });

    // ---- Out and in: the whole board as one .zip.
    function download(path, name) {
      return api(path).then(function (response) { if (!response.ok) throw new Error("not available"); return response.blob(); }).then(function (blob) {
        var link = document.createElement("a");
        link.href = URL.createObjectURL(blob); link.download = name;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 10000);
      });
    }
    document.getElementById("ws-export").addEventListener("click", function () {
      send({ t: "flush" });
      setTimeout(function () { download("/api/workspace/export", "flyd-workspace.zip").catch(function (error) { say("Not exported: " + error.message, true); }); }, 700);
    });
    document.getElementById("ws-import").addEventListener("click", function () { importFile.click(); });
    importFile.addEventListener("change", function () {
      var file = importFile.files && importFile.files[0];
      importFile.value = "";
      if (!file) return;
      if (!confirm("Replace this board with the one in " + file.name + "? The board as it is now is kept in a folder beside it.")) return;
      say("Bringing the board in…");
      api("/api/workspace/import?window=" + WINDOW, { method: "POST", headers: { "content-type": "application/zip" }, body: file }).then(jsonOf).then(function (answer) {
        if (!answer.ok) throw new Error(answer.data.error || "it could not be read");
        boot();
      }).catch(function (error) { say("Not brought in: " + error.message, true); });
    });

    // ---- A card opened: a document, a table or a calculator, edited here in the page and saved as he types.
    function make(tag, cls, text) { var node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; }
    function openCard(kind, id) {
      var path = kind === "doc" ? "/api/workspace/docs/" + id : "/api/workspace/widgets/" + id;
      api(path).then(jsonOf).then(function (answer) {
        if (!answer.ok) throw new Error(answer.data.error || "it could not be read");
        var head = make("div", "ws-focus-head");
        var title = make("h2", "", kind === "doc" ? "Document" : kind === "table" ? "Table" : "Calculator");
        var savedEl = make("span", "ws-saved", readOnly ? "Read only" : "Saved");
        var body = make("div", "ws-focus-body");
        var base = answer.data.revision;
        var timer = 0, busy = false, again = false, current = null;
        function push() {
          if (readOnly || !current) return;
          if (busy) { again = true; return; }
          busy = true; savedEl.textContent = "Saving…";
          var sent = current();
          api(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({ window: WINDOW, base: base }, sent)) }).then(jsonOf).then(function (saved) {
            busy = false;
            if (!saved.ok) { savedEl.textContent = saved.status === 409 ? "Not saved: changed in another window. Close and open it again." : "Not saved: " + (saved.data.error || "try again"); return; }
            base = saved.data.revision; savedEl.textContent = "Saved";
            send({ t: "card", id: id, label: saved.data.label });
            if (onSaved) onSaved(saved.data);
            if (again) { again = false; push(); }
          }).catch(function () { busy = false; savedEl.textContent = "Not saved yet. Trying again."; setTimeout(push, 4000); });
        }
        function changed() { savedEl.textContent = "…"; clearTimeout(timer); timer = setTimeout(push, 600); }
        var onSaved = null;
        var close = make("button", "", "Back to the board");
        close.type = "button";
        close.addEventListener("click", function () { clearTimeout(timer); if (savedEl.textContent !== "Saved" && savedEl.textContent !== "Read only") push(); focus.hidden = true; focus.replaceChildren(); if (frame) frame.focus(); });
        head.append(title, savedEl);

        if (kind === "doc") {
          var area = make("textarea", "ws-doc");
          area.value = answer.data.content; area.readOnly = readOnly; area.spellcheck = true;
          area.setAttribute("aria-label", "Document, written in Markdown");
          area.placeholder = "Write here. Markdown works: # for a heading, - for a list.";
          var preview = make("div", "ws-preview md"); preview.hidden = true;
          var html = answer.data.html;
          var toggle = make("button", "", "Preview"); toggle.type = "button";
          toggle.addEventListener("click", function () {
            var showPreview = preview.hidden;
            if (showPreview) { clearTimeout(timer); preview.innerHTML = html; }
            preview.hidden = !showPreview; area.hidden = showPreview; toggle.textContent = showPreview ? "Write" : "Preview";
            if (!showPreview) area.focus();
          });
          var get = make("button", "", "Download .md"); get.type = "button";
          get.addEventListener("click", function () { download(path + "?format=md", id + ".md").catch(function () { savedEl.textContent = "Not downloaded"; }); });
          current = function () { return { content: area.value }; };
          onSaved = function (saved) { html = saved.html; if (!preview.hidden) preview.innerHTML = html; };
          area.addEventListener("input", changed);
          head.append(toggle, get, close);
          body.append(area, preview);
          focus.replaceChildren(head, body); focus.hidden = false; area.focus();
          return;
        }

        var value = answer.data.value;
        var name = make("input", "ws-field ws-title"); name.value = value.title; name.placeholder = "Name it"; name.readOnly = readOnly; name.setAttribute("aria-label", "Name");
        name.addEventListener("input", function () { value.title = name.value; changed(); });
        body.append(name);
        current = function () { return { value: value }; };

        if (kind === "table") {
          var holder = make("div", "");
          function draw() {
            var table = make("table", "ws-table");
            var top = make("tr", "");
            value.columns.forEach(function (column, c) {
              var cell = make("th", ""); var field = make("input", "ws-field"); field.value = column; field.readOnly = readOnly; field.setAttribute("aria-label", "Column " + (c + 1) + " name");
              field.addEventListener("input", function () {
                value.columns[c] = field.value; changed();
                // Each cell is named by its column, so a renamed column renames its cells for a screen reader too.
                Array.prototype.forEach.call(table.querySelectorAll('input[data-column="' + c + '"]'), function (input, r) { input.setAttribute("aria-label", (field.value || "Column " + (c + 1)) + ", row " + (r + 1)); });
              });
              cell.append(field); top.append(cell);
            });
            table.append(top);
            value.rows.forEach(function (row, r) {
              var line = make("tr", "");
              value.columns.forEach(function (column, c) {
                var cell = make("td", ""); var field = make("input", "ws-field"); field.value = row[c] || ""; field.readOnly = readOnly; field.setAttribute("aria-label", (column || "Column " + (c + 1)) + ", row " + (r + 1)); field.dataset.column = String(c);
                field.addEventListener("input", function () { row[c] = field.value; changed(); });
                cell.append(field); line.append(cell);
              });
              table.append(line);
            });
            holder.replaceChildren(table);
          }
          function tool(label, act) { var b = make("button", "", label); b.type = "button"; b.disabled = readOnly; b.addEventListener("click", function () { act(); draw(); changed(); }); return b; }
          var tools = make("div", "ws-row-tools");
          var csvFile = make("input", ""); csvFile.type = "file"; csvFile.accept = ".csv,text/csv"; csvFile.hidden = true;
          csvFile.addEventListener("change", function () {
            var file = csvFile.files && csvFile.files[0]; csvFile.value = "";
            if (!file) return;
            api("/api/workspace/csv", { method: "POST", headers: { "content-type": "text/csv" }, body: file }).then(jsonOf).then(function (read) {
              if (!read.ok || !read.data.columns.length) { savedEl.textContent = "That file had no rows"; return; }
              value.columns = read.data.columns; value.rows = read.data.rows; draw(); changed();
            });
          });
          var bring = make("button", "", "Import CSV"); bring.type = "button"; bring.disabled = readOnly; bring.addEventListener("click", function () { csvFile.click(); });
          var take = make("button", "", "Export CSV"); take.type = "button";
          take.addEventListener("click", function () { clearTimeout(timer); push(); setTimeout(function () { download(path + "?format=csv", id + ".csv").catch(function () { savedEl.textContent = "Not exported"; }); }, 500); });
          tools.append(
            tool("+ Row", function () { if (value.rows.length < 200) value.rows.push(value.columns.map(function () { return ""; })); }),
            tool("+ Column", function () { if (value.columns.length < 12) { value.columns.push("Column " + (value.columns.length + 1)); value.rows.forEach(function (row) { row.push(""); }); } }),
            tool("Remove last row", function () { value.rows.pop(); }),
            tool("Remove last column", function () { if (value.columns.length > 1) { value.columns.pop(); value.rows.forEach(function (row) { row.pop(); }); } }),
            bring, take, csvFile);
          if (!value.rows.length && !readOnly) value.rows.push(value.columns.map(function () { return ""; }));
          draw();
          body.append(holder, tools);
        } else {
          var vars = make("div", "ws-vars");
          var formula = make("input", "ws-field"); formula.value = value.formula; formula.placeholder = "price * quantity"; formula.readOnly = readOnly; formula.setAttribute("aria-label", "Formula"); formula.spellcheck = false;
          var result = make("p", "ws-result"); result.setAttribute("role", "status");
          function shownResult(made) {
            if (!made) return;
            result.dataset.error = String(made.error !== undefined);
            result.textContent = made.error !== undefined ? made.error : "= " + made.value;
          }
          function work() {
            api("/api/workspace/calc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variables: value.variables, formula: value.formula }) }).then(jsonOf).then(function (made) { if (made.ok) shownResult(made.data); });
          }
          function drawVars() {
            vars.replaceChildren(make("span", "", "Name in the formula"), make("span", "", "What it is"), make("span", "", "Value"), make("span", "", ""));
            value.variables.forEach(function (variable, v) {
              var key = make("input", "ws-field"); key.value = variable.name; key.readOnly = readOnly; key.spellcheck = false; key.setAttribute("aria-label", "Name of value " + (v + 1));
              var label = make("input", "ws-field"); label.value = variable.label; label.readOnly = readOnly; label.setAttribute("aria-label", "What " + (variable.name || "value " + (v + 1)) + " is");
              var number = make("input", "ws-field"); number.type = "number"; number.step = "any"; number.value = String(variable.value); number.readOnly = readOnly; number.setAttribute("aria-label", "Value of " + (variable.name || "value " + (v + 1)));
              var drop = make("button", "", "Remove"); drop.type = "button"; drop.disabled = readOnly;
              key.addEventListener("input", function () {
                variable.name = key.value.trim(); changed(); work();
                label.setAttribute("aria-label", "What " + (variable.name || "value " + (v + 1)) + " is");
                number.setAttribute("aria-label", "Value of " + (variable.name || "value " + (v + 1)));
              });
              label.addEventListener("input", function () { variable.label = label.value; changed(); });
              number.addEventListener("input", function () { variable.value = number.value === "" ? 0 : Number(number.value); changed(); work(); });
              drop.addEventListener("click", function () { value.variables.splice(v, 1); drawVars(); changed(); work(); });
              vars.append(key, label, number, drop);
            });
          }
          var add = make("button", "", "+ Value"); add.type = "button"; add.disabled = readOnly;
          add.addEventListener("click", function () {
            if (value.variables.length >= 20) return;
            var n = value.variables.length + 1, fresh = "value" + n;
            while (value.variables.some(function (existing) { return existing.name.toLowerCase() === fresh; })) fresh = "value" + (++n);
            value.variables.push({ name: fresh, label: "", value: 0 }); drawVars(); changed(); work();
          });
          formula.addEventListener("input", function () { value.formula = formula.value; changed(); work(); });
          onSaved = function (saved) { shownResult(saved.result); };
          drawVars(); shownResult(answer.data.result);
          var tools2 = make("div", "ws-row-tools"); tools2.append(add);
          body.append(vars, tools2, make("p", "ws-saved", "Formula: numbers, the names above, + - * / ^, brackets, and min, max, round, abs, sqrt, floor, ceil."), formula, result);
        }
        head.append(close);
        focus.replaceChildren(head, body); focus.hidden = false; name.focus();
      }).catch(function (error) { say("That did not open: " + (error.message || "try again"), true); });
    }

    var remembered = "";
    try { remembered = localStorage.getItem(SIDE_KEY) || ""; } catch (error) {}
    if (remembered === "work") show("work");
  })();
`;

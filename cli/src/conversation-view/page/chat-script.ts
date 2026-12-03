import { DOCUMENT_EXTENSIONS, MAX_FILE_BYTES, MAX_IMAGE_BYTES } from "../attachment-limits.js";

/**
 * The screen's one script: the live stream, the conversation, the message box (typed, pasted, dropped
 * or spoken from Flyd.app) and the organisation. Everything reaches the page through this server's
 * own endpoints; the Mac app drives it through window.flydVoice, flydScrawl and flydOpen.
 */
export const CHAT_SCRIPT = `
var __name = function (f) { return f; };
(function () {
  var stream = document.getElementById("stream");
  var working = document.getElementById("working");
  var problem = document.getElementById("problem");
  var clearBtn = document.getElementById("clear");
  // Empties the general chat's window; the conversation stays archived and recoverable.
  clearBtn.addEventListener("click", function () {
    if (!current) return;
    tokenFetch("/api/clear", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session: current }) }, true)
      .then(function (response) { if (!response.ok) throw new Error("not cleared"); })
      .catch(function (error) { problem.textContent = "Not cleared: " + (error.message || "try again"); });
  });
  var composer = document.getElementById("composer");
  var input = document.getElementById("input");
  var sendBtn = document.getElementById("send");
  var attachmentsEl = document.getElementById("attachments");
  var attachInput = document.getElementById("attach-input");
  var orgEl = document.getElementById("org");
  var orgBar = document.getElementById("org-bar");
  var orgTree = document.getElementById("org-tree");
  var orgDots = document.getElementById("org-dots");
  var lightbox = document.getElementById("lightbox");
  var SEND_TOKEN = document.body.dataset.sendToken || "";
  var VIEW_TOKEN = SEND_TOKEN;
  var assistant = document.title || "Flyd";
  var nodes = new Map();
  var source = null;
  var current = null;
  var scope = "";
  var shownOrder = [];
  var pinned = true;
  var first = true;
  var joins = 0;
  var rejoining = null;
  var rejoinDelay = 1000;
  var streamId = null;
  var earlierLeft = 0;
  var earlierAsked = false;
  var attachments = [];
  var isWorking = false;
  var lastActivity = null;
  var explicit = new URLSearchParams(location.search).get("session") || (function () {
    var fresh = document.body.dataset.newSession;
    if (!fresh) return null;
    try {
      var kept = sessionStorage.getItem("flyd-window-session");
      if (kept) return kept;
      sessionStorage.setItem("flyd-window-session", fresh);
    } catch (_) {}
    return fresh;
  })();

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function withToken(src) { return src + (src.indexOf("?") < 0 ? "?" : "&") + "token=" + encodeURIComponent(VIEW_TOKEN); }

  // One look. A theme he chose before stays; the window's title bar follows the page.
  var theme = "light";
  try { if (localStorage.getItem("flyd-view-theme") === "dark") theme = "dark"; } catch (_) {}
  document.documentElement.setAttribute("data-theme", theme);
  try { window.webkit.messageHandlers.flyd.postMessage({ theme: theme }); } catch (e) { /* in a browser */ }

  // ---- Keeping his place in the conversation.
  function nearBottom() { return stream.scrollHeight - stream.scrollTop - stream.clientHeight < 160; }
  function toBottom() { pinned = true; stream.scrollTop = stream.scrollHeight; }
  stream.addEventListener("scroll", function () {
    pinned = nearBottom();
    askEarlier();
  }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(function () { if (pinned) toBottom(); }).observe(stream);
  function askEarlier() {
    if (!earlierLeft || earlierAsked || !streamId || !VIEW_TOKEN || stream.scrollTop > 600) return;
    earlierAsked = true;
    fetch("/api/earlier", { method: "POST", headers: { "content-type": "application/json", "x-flyd-view-token": VIEW_TOKEN }, body: JSON.stringify({ stream: streamId }) })
      .then(function (response) { if (!response.ok) earlierAsked = false; })
      .catch(function () { earlierAsked = false; });
  }

  // ---- Requests carrying the view's token; a token from before a restart is swapped once.
  function tokenFetch(path, init, retry) {
    var headers = Object.assign({}, init.headers || {}, { "x-flyd-view-token": SEND_TOKEN });
    return fetch(path, Object.assign({}, init, { headers: headers })).then(function (response) {
      if (response.status !== 403 || !retry) return response;
      return fetch("/api/token").then(function (r) { return r.json(); }).then(function (data) {
        if (!data.token) return response;
        SEND_TOKEN = data.token;
        return tokenFetch(path, init, false);
      });
    });
  }
  function post(body) {
    return tokenFetch("/api/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, true).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok) throw new Error(data.error || "not sent");
        return data;
      });
    });
  }

  // ---- Messages.
  function build(message) {
    var article = el("article", "msg " + message.role);
    article.appendChild(el("div", "body"));
    return article;
  }
  function imageUrls(ids) {
    return ids.map(function (id) { return "/api/image?session=" + encodeURIComponent(current || "") + "&id=" + encodeURIComponent(id); });
  }
  function shots(urls) {
    var row = el("div", "shots");
    urls.forEach(function (url) {
      var button = el("button", "shot");
      button.type = "button";
      button.setAttribute("aria-label", "Open image");
      var img = el("img");
      img.loading = "lazy";
      img.alt = "";
      img.src = url;
      button.appendChild(img);
      button.addEventListener("click", function () { document.getElementById("lightbox-img").src = url; lightbox.hidden = false; });
      row.appendChild(button);
    });
    return row;
  }
  function link(url, text) {
    var a = el("a", "", text);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  lightbox.addEventListener("click", function () { lightbox.hidden = true; });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape" && !lightbox.hidden) lightbox.hidden = true; });

  var choiceSent = new Map();
  function choiceKey(choice) { return [choice.session || "", choice.replyTo || "", choice.question].join(String.fromCharCode(0)); }
  function choiceBlock(choice) {
    var key = choiceKey(choice);
    var box = el("div", "choice");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", choice.question);
    if (choiceSent.has(key)) { box.appendChild(el("p", "choice-done", "Sent: " + choiceSent.get(key))); return box; }
    box.appendChild(el("p", "choice-q", choice.question));
    var buttons = [];
    function deliver(text) {
      text = String(text || "").trim();
      if (!text || !choice.session) return;
      buttons.forEach(function (b) { b.disabled = true; });
      post({ session: choice.session, text: text, replyTo: choice.replyTo, questionText: choice.question })
        .then(function () { choiceSent.set(key, text); box.replaceChildren(el("p", "choice-done", "Sent: " + text)); })
        .catch(function (error) { buttons.forEach(function (b) { b.disabled = false; }); problem.textContent = "Not sent: " + (error.message || "try again"); });
    }
    if (choice.steps && choice.steps.length) {
      var answers = [];
      var go = el("button", "choice-go", "Send answers");
      go.type = "button";
      go.disabled = true;
      choice.steps.forEach(function (step, index) {
        var group = el("div", "choice-step");
        group.appendChild(el("p", "choice-q", step.question));
        var row = el("div", "choice-options");
        step.options.forEach(function (option) {
          var button = el("button", "choice-option", option);
          button.type = "button";
          button.setAttribute("aria-pressed", "false");
          button.addEventListener("click", function () {
            answers[index] = option;
            Array.prototype.forEach.call(row.children, function (b) { b.setAttribute("aria-pressed", String(b === button)); });
            go.disabled = choice.steps.some(function (_, i) { return !answers[i]; });
          });
          buttons.push(button);
          row.appendChild(button);
        });
        group.appendChild(row);
        box.appendChild(group);
      });
      go.addEventListener("click", function () {
        deliver(choice.steps.map(function (step, i) { return (i + 1) + ". " + step.question + " " + answers[i]; }).join(String.fromCharCode(10)));
      });
      buttons.push(go);
      box.appendChild(go);
      return box;
    }
    var row = el("div", "choice-options");
    var picked = [];
    var send = null;
    choice.options.forEach(function (option, index) {
      var button = el("button", "choice-option", option);
      button.type = "button";
      if (choice.multiple) {
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", function () {
          var at = picked.indexOf(index);
          if (at >= 0) picked.splice(at, 1); else picked.push(index);
          button.setAttribute("aria-pressed", String(at < 0));
          send.disabled = picked.length === 0;
        });
      } else button.addEventListener("click", function () { deliver(option); });
      buttons.push(button);
      row.appendChild(button);
    });
    box.appendChild(row);
    if (choice.multiple) {
      send = el("button", "choice-go", "Send");
      send.type = "button";
      send.disabled = true;
      send.addEventListener("click", function () { deliver(picked.map(function (i) { return choice.options[i]; }).join(", ")); });
      buttons.push(send);
      box.appendChild(send);
    }
    return box;
  }

  function fill(article, message) {
    Array.prototype.slice.call(article.children).forEach(function (child) { if (!child.classList.contains("body")) child.remove(); });
    var body = article.querySelector(".body");
    // Flyd's own reading leads when it replaces the staff's words; otherwise the reply as written.
    var html = message.role === "assistant" && message.summary && message.summary.source === "flyd" && !message.summary.pending ? message.summary.html : message.html;
    if (body.dataset.html !== html) { body.dataset.html = html; body.innerHTML = html; }
    article.dataset.ts = message.timestamp || "";
    article.classList.toggle("routine", !!message.routine);
    if (message.images && message.images.length) article.appendChild(shots(imageUrls(message.images)));
    if (message.shots && message.shots.length) article.appendChild(shots(message.shots.map(withToken)));
    if (message.files && message.files.length) {
      var docs = el("div", "docs");
      message.files.forEach(function (name) { docs.appendChild(el("span", "", name)); });
      article.appendChild(docs);
    }
    if (message.card) {
      var line = el("p", "line", message.card.line);
      if (message.card.url) { line.appendChild(document.createTextNode(" ")); line.appendChild(link(message.card.url, "Open")); }
      article.appendChild(line);
    }
    if (message.page && message.page.url) article.appendChild(el("p", "line")).appendChild(link(message.page.url, message.page.label || "Open the page"));
    var wait = message.settled ? message.doing : message.waiting;
    if (wait) article.appendChild(el("p", "line" + (message.waitingFailed ? " failed" : ""), wait));
    if (message.choice && SEND_TOKEN) article.appendChild(choiceBlock(message.choice));
  }

  function refreshWorking() {
    var recent = lastActivity && Date.now() - new Date(lastActivity).getTime() < 10 * 60 * 1000;
    var last = stream.querySelector(".msg:last-of-type");
    var speaking = !!(last && last.querySelector(".line:not(.failed)") && last.classList.contains("user"));
    working.hidden = !(isWorking && recent) || speaking;
  }
  setInterval(refreshWorking, 15000);

  function reset() {
    nodes.forEach(function (node) { node.remove(); });
    nodes.clear();
    stream.querySelectorAll(".msg.pending").forEach(function (node) { node.remove(); });
    shownOrder = [];
    first = true;
  }

  function apply(update) {
    var stick = first || pinned;
    var before = stream.scrollHeight;
    update.messages.forEach(function (message) {
      var node = nodes.get(message.id);
      if (!node) { node = build(message); nodes.set(message.id, node); }
      fill(node, message);
    });
    stream.querySelectorAll(".msg.pending").forEach(function (node) {
      if (node.dataset.wait && update.order.indexOf(node.dataset.wait) !== -1) node.remove();
    });
    var keep = new Set(update.order);
    nodes.forEach(function (node, id) { if (!keep.has(id)) { node.remove(); nodes.delete(id); } });
    var cursor = stream.firstElementChild;
    update.order.forEach(function (id) {
      var node = nodes.get(id);
      if (!node) return;
      if (node !== cursor) stream.insertBefore(node, cursor); else cursor = cursor.nextElementSibling;
    });
    stream.querySelectorAll(".msg.pending").forEach(function (node) { stream.appendChild(node); });
    stream.appendChild(working);
    isWorking = !!update.working;
    shownOrder = update.order;
    earlierLeft = update.earlier || 0;
    if (!earlierLeft) earlierAsked = false;
    lastActivity = update.lastActivity || lastActivity;
    refreshWorking();
    if (stick) { toBottom(); } else if (stream.scrollTop < 40) {
      // Earlier messages came in above what he is reading: keep him where he was.
      stream.scrollTop += stream.scrollHeight - before;
    }
    earlierAsked = false;
    first = false;
  }

  // ---- The live stream.
  function connect(sessionId, again) {
    if (!VIEW_TOKEN) return;
    if (!again) { joins += 1; clearTimeout(rejoining); rejoining = null; }
    if (source) source.close();
    var from = again && current && shownOrder.length ? shownOrder[0] : "";
    if (!from) reset();
    source = new EventSource("/api/stream?token=" + encodeURIComponent(VIEW_TOKEN) + (sessionId ? "&session=" + encodeURIComponent(sessionId) : "") + (from ? "&from=" + encodeURIComponent(from) : ""));
    source.addEventListener("session", function (event) {
      var session = JSON.parse(event.data);
      if (current && current !== session.id) reset();
      current = session.id;
      streamId = session.stream || null;
      earlierLeft = 0;
      earlierAsked = false;
      assistant = session.assistantLabel || assistant;
      var id = session.id || "";
      scope = id.indexOf("project:") === 0 && id !== "project:all" && id !== "project:other" ? String(session.title || "") : "";
      composer.hidden = !SEND_TOKEN;
      clearBtn.hidden = id.indexOf("project:") === 0 || !id;
    });
    source.addEventListener("update", function (event) { problem.textContent = ""; apply(JSON.parse(event.data)); });
    source.addEventListener("organisation", function (event) { orgRender(JSON.parse(event.data)); });
    source.addEventListener("problem", function (event) { problem.textContent = JSON.parse(event.data).error; });
    source.onerror = function () {
      problem.textContent = "reconnecting…";
      source.close();
      rejoin(sessionId);
    };
    source.onopen = function () { problem.textContent = ""; rejoinDelay = 1000; };
  }
  function rejoin(sessionId) {
    if (rejoining) return;
    var wanted = joins;
    rejoining = setTimeout(function () {
      fetch("/api/token").then(function (r) { return r.json(); }).then(function (data) {
        if (wanted !== joins) return;
        rejoining = null;
        // A restarted view has a new token: load it, with its own code.
        if (data.token && data.token !== VIEW_TOKEN) { location.reload(); return; }
        rejoinDelay = Math.min(rejoinDelay * 2, 15000);
        connect(sessionId, true);
      }).catch(function () {
        if (wanted !== joins) return;
        rejoining = null;
        rejoinDelay = Math.min(rejoinDelay * 2, 15000);
        rejoin(sessionId);
      });
    }, rejoinDelay);
  }

  // ---- The message box.
  var IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
  var DOCUMENTS = ${JSON.stringify(DOCUMENT_EXTENSIONS)};
  var MAX_IMAGE_BYTES = ${MAX_IMAGE_BYTES};
  var MAX_FILE_BYTES = ${MAX_FILE_BYTES};
  var MAX_ATTACHMENTS = 4;
  attachInput.accept = IMAGE_TYPES.concat(DOCUMENTS.map(function (ext) { return "." + ext; })).join(",");
  function grow() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, window.innerHeight * 0.4) + "px";
    sendBtn.disabled = !input.value.trim() && !attachments.length;
  }
  input.addEventListener("input", grow);
  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); composer.requestSubmit(); }
  });
  function renderAttachments() {
    attachmentsEl.replaceChildren();
    attachmentsEl.hidden = attachments.length === 0;
    attachments.forEach(function (attachment) {
      var chip = el("span", "attachment");
      if (attachment.url) { var img = el("img"); img.src = attachment.url; img.alt = ""; chip.appendChild(img); }
      else chip.appendChild(document.createTextNode(attachment.name));
      var remove = el("button", "", "✕");
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove attachment");
      remove.addEventListener("click", function () { attachments = attachments.filter(function (a) { return a !== attachment; }); renderAttachments(); });
      chip.appendChild(remove);
      attachmentsEl.appendChild(chip);
    });
    grow();
  }
  function addFiles(files) {
    var refused = [];
    Array.prototype.forEach.call(files, function (file) {
      if (!file) return;
      var image = IMAGE_TYPES.indexOf(file.type) !== -1;
      var ext = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
      if (!image && (file.name.indexOf(".") === -1 || DOCUMENTS.indexOf(ext) === -1)) { refused.push((file.name || "That file") + " can't be attached"); return; }
      if (file.size > (image ? MAX_IMAGE_BYTES : MAX_FILE_BYTES)) { refused.push((file.name || "That file") + " is too big"); return; }
      if (attachments.length >= MAX_ATTACHMENTS) { refused.push("At most " + MAX_ATTACHMENTS + " attachments per message"); return; }
      var reader = new FileReader();
      reader.onload = function () {
        if (attachments.length >= MAX_ATTACHMENTS) return;
        var url = String(reader.result);
        var data = url.slice(url.indexOf(",") + 1);
        attachments.push(image ? { url: url, mediaType: file.type, data: data } : { name: file.name, data: data });
        renderAttachments();
      };
      reader.readAsDataURL(file);
    });
    problem.textContent = refused.join(" · ");
  }
  document.getElementById("attach").addEventListener("click", function () { attachInput.click(); });
  attachInput.addEventListener("change", function () { if (attachInput.files && attachInput.files.length) addFiles(attachInput.files); attachInput.value = ""; });
  input.addEventListener("paste", function (event) {
    var files = event.clipboardData && event.clipboardData.files;
    if (files && files.length) { event.preventDefault(); addFiles(files); }
  });
  ["dragenter", "dragover"].forEach(function (name) {
    document.body.addEventListener(name, function (event) {
      if (!event.dataTransfer || Array.prototype.indexOf.call(event.dataTransfer.types || [], "Files") === -1) return;
      event.preventDefault();
      composer.classList.add("dropping");
    });
  });
  document.body.addEventListener("dragleave", function (event) { if (!event.relatedTarget) composer.classList.remove("dropping"); });
  document.body.addEventListener("drop", function (event) {
    composer.classList.remove("dropping");
    if (!event.dataTransfer || !event.dataTransfer.files || !event.dataTransfer.files.length) return;
    event.preventDefault();
    addFiles(event.dataTransfer.files);
  });

  var voiceSending = false;
  composer.addEventListener("submit", function (event) {
    event.preventDefault();
    voiceSending = false;
    var text = input.value.trim();
    var sending = attachments.slice();
    if ((!text && !sending.length) || !current) return;
    var pending = el("article", "msg user pending");
    pending.appendChild(el("div", "body", text));
    if (sending.some(function (a) { return a.url; })) pending.appendChild(shots(sending.filter(function (a) { return a.url; }).map(function (a) { return a.url; })));
    stream.insertBefore(pending, working);
    input.value = "";
    attachments = [];
    renderAttachments();
    toBottom();
    post({
      session: current,
      text: text,
      scope: scope,
      images: sending.filter(function (a) { return !a.name; }).map(function (a) { return { mediaType: a.mediaType, data: a.data }; }),
      files: sending.filter(function (a) { return a.name; }).map(function (a) { return { name: a.name, data: a.data }; }),
    }).then(function (sent) {
      pending.dataset.wait = sent.id || "";
      if (sent.id && nodes.has(sent.id)) pending.remove();
      try { window.webkit.messageHandlers.flyd.postMessage({ sent: true }); } catch (e) { /* in a browser */ }
    }).catch(function (error) {
      pending.remove();
      if (!input.value) { input.value = text; attachments = sending; renderAttachments(); }
      problem.textContent = "Not sent: " + (error.message || "try again");
    });
  });

  // ---- Push-to-talk from Flyd.app: the words appear in the box as they are heard and go out on
  // release like a typed message. Whatever was typed before stays in front of them.
  var voiceBase = null;
  function joinVoice(text) { return voiceBase && voiceBase.trim() ? voiceBase.replace(/\\s+$/, "") + " " + text : text; }
  function endVoice() { composer.classList.remove("listening", "transcribing"); voiceBase = null; }
  window.flydVoice = {
    start: function () {
      if (composer.hidden) return;
      voiceBase = input.value;
      composer.classList.add("listening");
      composer.classList.remove("transcribing");
    },
    draft: function (text) {
      if (voiceBase === null) return;
      input.value = joinVoice(text);
      grow();
    },
    transcribing: function () {
      composer.classList.remove("listening");
      composer.classList.add("transcribing");
    },
    send: function (text) {
      if (voiceBase === null) voiceBase = input.value;
      input.value = joinVoice(text).trim();
      endVoice();
      grow();
      if (!input.value) return;
      // A window that was never shown may still be connecting: wait for the session, not drop the message.
      var tries = 0;
      (function submitWhenReady() {
        if (current) { voiceSending = true; composer.requestSubmit(); return; }
        if (tries++ < 100) setTimeout(submitWhenReady, 200);
        else problem.textContent = "Not sent: the conversation did not load";
      })();
    },
    cancel: function (message) {
      if (voiceBase !== null) { input.value = voiceBase; grow(); }
      endVoice();
      if (message) problem.textContent = message;
    },
  };
  // The native recorder prepares a draft; only Send files it.
  window.flydScrawl = function (path, data) {
    var pointer = "[scrawl: " + path + "]";
    if (input.value.indexOf(pointer) !== -1) return true;
    if (attachments.length >= MAX_ATTACHMENTS) { problem.textContent = "Send or remove an attachment to add the recording. Saved at " + path; return false; }
    input.value += (input.value.trim() ? String.fromCharCode(10, 10) : "") + pointer;
    attachments.push({ url: "data:image/png;base64," + data, mediaType: "image/png", data: data });
    renderAttachments();
    return true;
  };

  // ---- The organisation: Flyd, the Chief of Staff, each goal, the teams on it and their runs,
  // drawn live as plain inline SVG from what the orchestration records say (Pele draws flowcharts,
  // not a fleet on a ring around a board). A node opens on tap; nothing needs it.
  var STATE_WORDS = { idle: "Idle", queued: "Waiting", delegated: "Delegated", accepted: "Accepted", working: "Working", review: "Reviewing", blocked: "Blocked", stale: "Gone quiet", done: "Completed", failed: "Failed", unknown: "Unconfirmed", cancelled: "Cancelled" };
  var orgDiagram = document.getElementById("org-diagram");
  var orgList = document.getElementById("org-list");
  var orgDetail = document.getElementById("org-detail");
  var orgData = { nodes: [] };
  var orgSelected = "";
  var orgSent = new Map();
  var orgDraft = new Map();
  var orgSignature = "";
  function orgDot(state) {
    var dot = el("span", "dot");
    dot.dataset.state = state;
    dot.setAttribute("aria-hidden", "true");
    return dot;
  }
  function orgDecision(node) {
    var decision = node.decision;
    var box = el("div", "ask");
    box.appendChild(el("p", "", decision.question));
    var key = decision.reportId;
    if (orgSent.has(key)) { box.appendChild(el("p", "", "Sent: " + orgSent.get(key))); return box; }
    var controls = [];
    function answer(text) {
      text = String(text || "").trim();
      if (!text || !current) return;
      controls.forEach(function (c) { c.disabled = true; });
      post({ session: current, text: text, domainRun: node.objectiveId, expectedReportId: decision.reportId, questionText: decision.question, clientId: "org-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) })
        .then(function () { orgSent.set(key, text); orgDetailDraw(); })
        .catch(function (error) { controls.forEach(function (c) { c.disabled = false; }); problem.textContent = "Not sent: " + (error.message || "try again"); });
    }
    if (decision.options.length) {
      var row = el("div", "choice-options");
      decision.options.forEach(function (option) {
        var button = el("button", "choice-option", option);
        button.type = "button";
        button.addEventListener("click", function () { answer(option); });
        controls.push(button);
        row.appendChild(button);
      });
      box.appendChild(row);
    }
    var form = el("form");
    var field = el("input");
    field.type = "text";
    field.placeholder = decision.options.length ? "Or answer in your own words" : "Your answer";
    field.setAttribute("aria-label", "Answer: " + decision.question);
    field.value = orgDraft.get(key) || "";
    field.addEventListener("input", function () { orgDraft.set(key, field.value); });
    form.appendChild(field);
    form.addEventListener("submit", function (event) { event.preventDefault(); answer(field.value); });
    controls.push(field);
    box.appendChild(form);
    return box;
  }
  // What one tapped node says, under the diagram. Redrawn only when it changes, so a typed answer survives.
  var detailDrawn = "";
  // With nothing running, Flyd stands alone: its one node is still there to tap.
  function orgNodes() { return orgData.nodes.length ? orgData.nodes : [{ id: "flyd", label: assistant, state: "idle", parent: "" }]; }
  function orgDetailDraw() {
    var node = orgNodes().filter(function (n) { return n.id === orgSelected; })[0];
    var drawn = JSON.stringify([node || null, node && node.decision ? orgSent.has(node.decision.reportId) : false]);
    if (drawn === detailDrawn) return;
    detailDrawn = drawn;
    orgDetail.replaceChildren();
    orgDiagram.querySelectorAll(".selected").forEach(function (g) { g.classList.remove("selected"); });
    if (!node) return;
    var picked = orgDiagram.querySelector('[data-id="' + node.id + '"]');
    if (picked) picked.classList.add("selected");
    orgDetail.appendChild(el("h2", "", node.label));
    orgDetail.appendChild(el("p", "", STATE_WORDS[node.state] || node.state));
    if (node.blocker && !node.decision) orgDetail.appendChild(el("p", "", node.blocker));
    if (node.project && node.project !== node.label) orgDetail.appendChild(el("p", "", node.project));
    if (node.evidenceUrl) { var p = el("p"); p.appendChild(link(node.evidenceUrl, "Open result")); orgDetail.appendChild(p); }
    if (node.decision && SEND_TOKEN) orgDetail.appendChild(orgDecision(node));
    // Flyd's own node leads to the other pages: the week, the machines, the news and the projects.
    if (node.id === "flyd") {
      var places = el("p", "places");
      [["Week", "week"], ["Machines", "machines"], ["News", "news"], ["Projects", "threads"]].forEach(function (place, index) {
        if (index) places.appendChild(document.createTextNode(" · "));
        var a = el("a", "", place[0]);
        a.href = "/more?place=" + place[1];
        places.appendChild(a);
      });
      orgDetail.appendChild(places);
    }
  }
  function orgSelect(id) {
    orgSelected = orgSelected === id ? "" : id;
    detailDrawn = "";
    orgDetailDraw();
  }
  orgDiagram.addEventListener("click", function (event) {
    var hit = event.target.closest ? event.target.closest("[data-id]") : null;
    if (hit && hit.dataset.id) orgSelect(hit.dataset.id);
  });
  // The picture: a spine (Me, Flyd, the orchestrator) on the local side; on the remote side the agent
  // fleet, each team and its runs as blue dots on a thin ring around the Board, one hairline spoke apiece.
  var SVGNS = "http://www.w3.org/2000/svg";
  var ORG_TEAMS = [
    { key: "coding", name: "FirstMate", angle: -45 },
    { key: "creative", name: "Design Mate", angle: 45 },
    { key: "knowledge", name: "Librarian", angle: 135 },
    { key: "life", name: "Life", angle: 225 }
  ];
  var ORG_PRIORITY = ["blocked", "failed", "unknown", "stale", "review", "working", "accepted", "delegated", "queued", "done"];
  var ORG_CX = 350, ORG_CY = 300, ORG_R = 100, ORG_SHOWN = 6, ORG_STEP = 13;
  function svg(tag, attrs, text) {
    var node = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, String(attrs[key])); });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function orgAggregate(states) {
    for (var i = 0; i < ORG_PRIORITY.length; i++) if (states.indexOf(ORG_PRIORITY[i]) !== -1) return ORG_PRIORITY[i];
    return "idle";
  }
  function orgPoint(degrees) {
    var radians = degrees * Math.PI / 180;
    return { x: ORG_CX + ORG_R * Math.cos(radians), y: ORG_CY + ORG_R * Math.sin(radians) };
  }
  // One dot: a quiet halo that pulses while work is live, the dot, and a wider invisible target to tap.
  function orgMark(layer, x, y, radius, state, node, title) {
    var group = svg("g", { class: "mark " + state });
    if (node) group.setAttribute("data-id", node.id);
    group.appendChild(svg("title", {}, title));
    group.appendChild(svg("circle", { class: "halo", cx: x, cy: y, r: radius }));
    group.appendChild(svg("circle", { class: "core", cx: x, cy: y, r: radius }));
    if (node) group.appendChild(svg("circle", { class: "hit", cx: x, cy: y, r: radius + 8 }));
    layer.appendChild(group);
    return group;
  }
  function orgDraw() {
    var nodes = orgData.nodes;
    var root = nodes.filter(function (n) { return n.id === "flyd"; })[0];
    var teamNode = {};
    var runsOf = {};
    nodes.forEach(function (n) {
      if (!n.team) return;
      if (n.id.indexOf("team_") === 0 && !teamNode[n.team]) teamNode[n.team] = n;
      if (n.id.indexOf("run_") === 0) (runsOf[n.team] = runsOf[n.team] || []).push(n);
    });
    var picture = svg("svg", { viewBox: "0 0 540 560", role: "group", "aria-label": "Organisation" });
    var lines = svg("g", { class: "lines" });
    var marks = svg("g", { class: "marks" });
    picture.appendChild(lines);
    picture.appendChild(marks);
    lines.appendChild(svg("line", { class: "divider", x1: 168, y1: 56, x2: 168, y2: 520 }));
    marks.appendChild(svg("text", { class: "zone", x: 36, y: 40 }, "local"));
    marks.appendChild(svg("text", { class: "zone", x: 192, y: 40 }, "remote"));
    lines.appendChild(svg("circle", { class: "ring", cx: ORG_CX, cy: ORG_CY, r: ORG_R }));
    // The spine, and its hairline across to the Board.
    var spine = [{ y: 130, label: "Me" }, { y: 250, label: assistant }, { y: 370, label: "Orchestrator" }];
    lines.appendChild(svg("line", { class: "hair", x1: 36, y1: spine[0].y, x2: 36, y2: spine[2].y }));
    lines.appendChild(svg("line", { class: "hair", x1: 36, y1: spine[2].y, x2: ORG_CX, y2: ORG_CY }));
    // The fleet: every team seated on the ring, its runs beside it.
    ORG_TEAMS.forEach(function (team) {
      var runs = runsOf[team.key] || [];
      var seat = orgPoint(team.angle);
      var right = Math.cos(team.angle * Math.PI / 180) > 0;
      var shown = runs.slice(0, ORG_SHOWN);
      shown.forEach(function (run, index) {
        var offset = (index % 2 === 0 ? 1 : -1) * (Math.floor(index / 2) + 1) * ORG_STEP;
        var at = orgPoint(team.angle + offset);
        lines.appendChild(svg("line", { class: "hair", x1: at.x, y1: at.y, x2: ORG_CX, y2: ORG_CY }));
        orgMark(marks, at.x, at.y, 4, run.state, run, run.label + ": " + (STATE_WORDS[run.state] || run.state));
      });
      lines.appendChild(svg("line", { class: "hair", x1: seat.x, y1: seat.y, x2: ORG_CX, y2: ORG_CY }));
      var state = runs.length ? orgAggregate(runs.map(function (run) { return run.state; })) : "idle";
      var node = teamNode[team.key] || null;
      orgMark(marks, seat.x, seat.y, 6, state, node, team.name + (runs.length ? ": " + (STATE_WORDS[state] || state) : ""));
      var label = svg("text", { class: "name", x: seat.x + (right ? 14 : -14), y: seat.y + 5, "text-anchor": right ? "start" : "end" }, team.name);
      if (runs.length > ORG_SHOWN) label.appendChild(svg("tspan", { class: "more", dx: 6 }, "+" + (runs.length - ORG_SHOWN)));
      marks.appendChild(label);
    });
    var board = orgMark(marks, ORG_CX, ORG_CY, 7, "board", null, "Board");
    board.classList.add("ink");
    marks.appendChild(svg("text", { class: "name board-name", x: ORG_CX, y: ORG_CY + 26, "text-anchor": "middle" }, "Board"));
    spine.forEach(function (item, index) {
      var isFlyd = index === 1;
      var state = isFlyd && root ? root.state : "idle";
      var group = orgMark(marks, 36, item.y, 7, state, isFlyd ? (root || { id: "flyd" }) : null, item.label + (isFlyd ? ": " + (root ? (STATE_WORDS[root.state] || root.state) : "Idle") : ""));
      group.classList.add("ink");
      marks.appendChild(svg("text", { class: "name", x: 54, y: item.y + 5 }, item.label));
    });
    orgDiagram.replaceChildren(picture);
    orgGoalsDraw();
  }
  // Each goal in words, one tap away: this is where a question waiting on George opens.
  var orgGoals = el("ul", "goals");
  orgDiagram.after(orgGoals);
  function orgGoalsDraw() {
    var goals = orgData.nodes.filter(function (n) { return n.id.indexOf("objective_") === 0; });
    orgGoals.replaceChildren.apply(orgGoals, goals.map(function (goal) {
      var item = el("li");
      var button = el("button", "goal");
      button.type = "button";
      button.dataset.state = goal.state;
      button.appendChild(el("b", "", goal.label));
      button.appendChild(el("span", "", STATE_WORDS[goal.state] || goal.state));
      button.addEventListener("click", function () { orgSelect(goal.id); });
      item.appendChild(button);
      return item;
    }));
  }
  function orgRender(data) {
    orgData = data;
    var signature = JSON.stringify(data);
    if (signature === orgSignature) return;
    orgSignature = signature;
    var nodes = data.nodes;
    var runs = nodes.filter(function (n) { return n.id.indexOf("run_") === 0; });
    // The words behind the picture, for anyone not looking at it.
    orgList.replaceChildren.apply(orgList, nodes.map(function (n) { return el("li", "", n.label + ": " + (STATE_WORDS[n.state] || n.state)); }));
    // The folded strip on a narrow window: one dot per run, or Flyd's own when nothing runs.
    var shown = runs.slice(0, 12);
    orgDots.replaceChildren.apply(orgDots, (shown.length ? shown : [{ state: "idle" }]).map(function (n) { return orgDot(n.state); }));
    var counts = {};
    runs.forEach(function (n) { counts[n.state] = (counts[n.state] || 0) + 1; });
    orgBar.setAttribute("aria-label", "Organisation" + (runs.length ? ": " + Object.keys(counts).map(function (s) { return counts[s] + " " + (STATE_WORDS[s] || s).toLowerCase(); }).join(", ") : ", nothing running"));
    orgDraw();
    detailDrawn = "";
    orgDetailDraw();
  }
  orgBar.addEventListener("click", function () {
    var open = !orgEl.classList.contains("open");
    orgEl.classList.toggle("open", open);
    orgBar.setAttribute("aria-expanded", String(open));
  });
  // A deep link from Flyd.app: open the goal or run it names.
  window.flydOpen = function (id) {
    var wanted = String(id || "");
    var node = orgNodes().filter(function (n) { return n.id === wanted || n.objectiveId === wanted; })[0];
    orgEl.classList.add("open");
    orgBar.setAttribute("aria-expanded", "true");
    if (node) { orgSelected = node.id; detailDrawn = ""; orgDetailDraw(); }
    return true;
  };
  orgRender({ nodes: [] });

  // ---- Start: the view's token, then the stream.
  (VIEW_TOKEN ? Promise.resolve({ token: VIEW_TOKEN }) : fetch("/api/token").then(function (r) { return r.json(); }))
    .then(function (data) { VIEW_TOKEN = data.token; connect(explicit); })
    .catch(function () { problem.textContent = "reconnecting…"; });
  window.addEventListener("pagehide", function () { if (source) source.close(); });
})();
`;

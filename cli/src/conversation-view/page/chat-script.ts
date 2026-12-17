import { DOCUMENT_EXTENSIONS, MAX_FILE_BYTES, MAX_IMAGE_BYTES } from "../attachment-limits.js";
import { COS_TALK_SCRIPT } from "./script-cos-talk.js";
import { PEOPLE_SCRIPT } from "./script-people.js";
import { SWITCHBOARD_SCRIPT } from "./script-switchboard.js";
import { THEME_SAVE_SNIPPET } from "../view-theme.js";

/**
 * The screen's one script: the live stream, the conversation, the message box (typed, pasted, dropped
 * or spoken from Flyd.app) and the organisation. Everything reaches the page through this server's
 * own endpoints; the Mac app drives it through window.flydVoice, flydScrawl and flydOpen.
 */
/** Where the Workspace's script goes when it is turned on (page.ts); otherwise this stays an empty comment. */
export const WORKSPACE_SLOT = "/*workspace*/";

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
      .then(function (response) { if (!response.ok) throw new Error("not cleared"); reset(); toBottom(); })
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

  // Light or dark: his choice from Preferences, else the Mac's appearance (set in <head>; see view-theme.ts).
  // A choice only this browser remembers is handed to the server once, so a new port keeps it.
  ${THEME_SAVE_SNIPPET}
  if (window.flydTheme && window.flydTheme.unsaved) saveTheme(window.flydTheme.current(), VIEW_TOKEN);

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
  var choiceClientIds = new Map();
  function choiceKey(choice) { return [choice.session || "", choice.replyTo || "",
    choice.objectiveId || "", choice.expectedReportId || "", choice.expectedBriefRevision === undefined ? "" : choice.expectedBriefRevision,
    choice.question].join(String.fromCharCode(0)); }
  function choiceBlock(choice) {
    var key = choiceKey(choice);
    var box = el("div", "choice");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", choice.question);
    if (choiceSent.has(key)) { box.appendChild(el("p", "choice-done", "Sent: " + choiceSent.get(key))); return box; }
    box.appendChild(el("p", "choice-q", choice.question));
    var buttons = [];
    var submissionId = choiceClientIds.get(key) || crypto.randomUUID();
    choiceClientIds.set(key, submissionId);
    function deliver(text, actionId) {
      text = String(text || "").trim();
      if (!text || !choice.session) return;
      buttons.forEach(function (b) { b.disabled = true; });
      post({ session: choice.session, text: text, replyTo: choice.replyTo,
        questionText: choice.question,
        ...(choice.objectiveId && choice.expectedReportId ? {
          domainRun: choice.objectiveId, expectedReportId: choice.expectedReportId,
          ...(choice.expectedBriefRevision !== undefined ? { expectedBriefRevision: choice.expectedBriefRevision } : {}),
          clientId: submissionId
        } : {}),
        ...(actionId && choice.decisionOffer ? { decisionAction: {
          offerKey: choice.decisionOffer.offerKey, actionId: actionId,
          expectedRevision: choice.decisionOffer.objectiveRevision
        } } : {})
      })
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
      } else button.addEventListener("click", function () {
        var action = choice.decisionOffer && choice.decisionOffer.actions && choice.decisionOffer.actions[index];
        deliver(option, action && action.label === option ? action.id : undefined);
      });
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
    // The screenshots sit above the plain controls, which stay until they have loaded.
    if (choice.designReview && window.flydAttachDesignStudio) {
      var form = el("form", "choice-free");
      var own = el("input");
      own.placeholder = "Your answer…";
      own.setAttribute("aria-label", "Answer: " + choice.question);
      var submit = el("button", "choice-go", "Send");
      submit.type = "submit";
      form.appendChild(own);
      form.appendChild(submit);
      form.addEventListener("submit", function (event) { event.preventDefault(); deliver(own.value); });
      buttons.push(submit);
      box.appendChild(form);
      window.flydAttachDesignStudio(box, choice);
    }
    return box;
  }

  // A list over the chat's limit: the summary leads, and the whole reply opens under it.
  function wholeReply(article, html) {
    var whole = el("details", "whole-reply");
    whole.appendChild(el("summary", "", "Full list"));
    whole.appendChild(el("div")).innerHTML = html;
    whole.open = article.dataset.unfolded === "true";
    whole.addEventListener("toggle", function () { article.dataset.unfolded = String(whole.open); });
    article.appendChild(whole);
  }

  function fill(article, message) {
    Array.prototype.slice.call(article.children).forEach(function (child) { if (!child.classList.contains("body") && !child.classList.contains("reply-status")) child.remove(); });
    var body = article.querySelector(".body");
    // Flyd's own reading leads when it replaces the staff's words; otherwise the reply as written.
    var html = message.role === "assistant" && message.summary && message.summary.source === "flyd" && !message.summary.pending ? message.summary.html : message.html;
    if (body.dataset.html !== html) { body.dataset.html = html; body.innerHTML = html; }
    article.dataset.ts = message.timestamp || "";
    article.classList.toggle("routine", !!message.routine);
    if (message.folded) wholeReply(article, message.html);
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
    if (message.noticed && SEND_TOKEN) article.appendChild(stopNoticed(article, message.noticed));
    replyStatus(article, message);
  }
  // Something Flyd raised by itself can be stopped from where he said it, in one tap, and put back the same way.
  function stopNoticed(article, kind) {
    var stop = el("button", "stop-noticed");
    stop.type = "button";
    function say() { stop.textContent = article.dataset.stopped ? "Stopped. Start again" : "Stop telling me this kind of thing"; }
    say();
    stop.addEventListener("click", function () {
      stop.disabled = true;
      var action = article.dataset.stopped ? "start" : "stop";
      tokenFetch("/api/noticed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: action, kind: kind }) }, true)
        .then(function (response) {
          if (!response.ok) throw new Error("not saved");
          if (action === "stop") article.dataset.stopped = "true"; else delete article.dataset.stopped;
          say();
        })
        .catch(function () { stop.textContent = "That didn't save. Try again"; })
        .then(function () { stop.disabled = false; });
    });
    return stop;
  }
  // The one quiet line under each of Flyd's replies: it changes in place while Flyd works and ends as a finished
  // line that stays. It is kept from one update to the next so a screen reader hears each change (aria-live).
  // His own messages never carry one, nor does a reply stored before the line existed.
  function replyStatus(article, message) {
    var line = article.querySelector(":scope > .reply-status");
    var status = message.role === "assistant" ? message.status : null;
    article.classList.toggle("status-only", !!status && !message.html);
    if (!status) { if (line) line.remove(); return; }
    if (!line) {
      line = el("p", "reply-status");
      line.setAttribute("aria-live", "polite");
    }
    if (line.textContent !== status.text) line.textContent = status.text;
    line.dataset.state = status.state;
    if (article.lastElementChild !== line) article.appendChild(line);
  }

  function refreshWorking() {
    var recent = lastActivity && Date.now() - new Date(lastActivity).getTime() < 10 * 60 * 1000;
    var last = stream.querySelector(".msg:last-of-type");
    var speaking = !!(last && ((last.querySelector(".line:not(.failed)") && last.classList.contains("user")) || last.querySelector(":scope > .reply-status[data-state=working]")));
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
  // "/" lists the commands and skills, matching by prefix first; "clear" is the window's own and comes first.
  var commandsEl = document.getElementById("commands");
  var commandList = null;
  var matches = [];
  var matchAt = 0;
  var menuRevision = 0;
  var menuQuery = "";
  function closeMenu() { menuRevision += 1; commandsEl.hidden = true; matches = []; }
  function drawMenu() {
    commandsEl.textContent = "";
    matches.forEach(function (command, at) {
      var item = el("li", at === matchAt ? "selected" : "");
      item.setAttribute("role", "option");
      // The part he has typed reads stronger than the rest of the name.
      var name = el("span", "name");
      var typedAt = command.name.toLowerCase().indexOf(menuQuery);
      if (menuQuery && typedAt === 0) { name.appendChild(el("b", "", "/" + command.name.slice(0, menuQuery.length))); name.appendChild(document.createTextNode(command.name.slice(menuQuery.length))); }
      else name.textContent = "/" + command.name;
      item.appendChild(name);
      item.appendChild(el("span", "about", command.description));
      item.addEventListener("mousedown", function (event) { event.preventDefault(); pickCommand(at); });
      commandsEl.appendChild(item);
    });
    var chosen = commandsEl.children[matchAt];
    if (chosen && chosen.scrollIntoView) chosen.scrollIntoView({ block: "nearest" });
  }
  function loadCommands() {
    if (commandList) return Promise.resolve(commandList);
    return fetch("/api/commands").then(function (r) { return r.json(); }).then(function (data) {
      var found = (data.commands || []).filter(function (c) { return c.name !== "clear"; });
      commandList = [{ name: "clear", description: "Clear this window" }].concat(found);
      return commandList;
    }).catch(function () { return [{ name: "clear", description: "Clear this window" }]; });
  }
  function updateMenu() {
    var typed = /^\\/([\\w:.-]*)$/.exec(input.value);
    if (!typed) { closeMenu(); return; }
    var request = ++menuRevision;
    var query = typed[1].toLowerCase();
    menuQuery = query;
    loadCommands().then(function (list) {
      if (request !== menuRevision) return;
      var clearable = !!current && current.indexOf("project:") !== 0;
      list = list.filter(function (c) { return c.name !== "clear" || clearable; });
      var starts = list.filter(function (c) { return c.name.toLowerCase().indexOf(query) === 0; });
      var contains = list.filter(function (c) { return c.name.toLowerCase().indexOf(query) > 0; });
      matches = starts.concat(contains).slice(0, 30);
      matchAt = 0;
      if (!matches.length) { commandsEl.hidden = true; return; }
      commandsEl.hidden = false;
      drawMenu();
    });
  }
  function pickCommand(at) {
    var command = matches[at];
    if (!command) return;
    input.value = "/" + command.name + " ";
    closeMenu();
    grow();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  input.addEventListener("input", updateMenu);
  input.addEventListener("blur", closeMenu);
  input.addEventListener("keydown", function (event) {
    if (event.isComposing || commandsEl.hidden || !matches.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      matchAt = (matchAt + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length;
      drawMenu();
    } else if (event.key === "Enter" && input.value.toLowerCase() === "/" + matches[matchAt].name.toLowerCase()) {
      closeMenu();
      return;
    } else if (event.key === "Enter" || event.key === "Tab") {
      pickCommand(matchAt);
    } else if (event.key === "Escape") {
      closeMenu();
    } else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  });
  input.addEventListener("input", grow);
  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); composer.requestSubmit(); }
  });
  function renderAttachments() {
    attachmentsEl.replaceChildren();
    attachmentsEl.hidden = attachments.length === 0;
    attachments.forEach(function (attachment) {
      var chip = el("span", attachment.url ? "attachment image" : "attachment doc");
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

  // ---- Replying to words he selected: right-click offers only Reply, which puts them in the strip over the box.
  var replyingEl = document.getElementById("replying");
  var replyingTitle = document.getElementById("replying-title");
  var replyContext = "";
  function setReplyContext(text) {
    replyContext = String(text || "").replace(/\\s+/g, " ").trim().slice(0, 600);
    replyingEl.hidden = !replyContext;
    replyingTitle.textContent = replyContext;
    input.placeholder = replyContext ? "Reply..." : "Write a message...";
  }
  document.getElementById("replying-clear").addEventListener("click", function () { setReplyContext(""); input.focus(); });
  var replyMenu = el("div", "reply-menu");
  replyMenu.hidden = true;
  replyMenu.setAttribute("role", "menu");
  var replyItem = el("button", "", "Reply");
  replyItem.type = "button";
  replyItem.setAttribute("role", "menuitem");
  replyMenu.appendChild(replyItem);
  document.body.appendChild(replyMenu);
  var menuText = "";
  function closeReplyMenu() { replyMenu.hidden = true; menuText = ""; }
  document.addEventListener("contextmenu", function (event) {
    var selection = window.getSelection();
    var at = event.target && event.target.nodeType === 1 ? event.target : event.target && event.target.parentElement;
    var msg = at && at.closest && at.closest(".msg");
    var text = selection && !selection.isCollapsed ? selection.toString().trim() : "";
    if (!msg || !stream.contains(msg) || !text || (at.closest("textarea, input"))) { closeReplyMenu(); return; }
    event.preventDefault();
    menuText = text;
    replyMenu.hidden = false;
    replyMenu.style.left = Math.max(8, Math.min(event.clientX, window.innerWidth - replyMenu.offsetWidth - 8)) + "px";
    replyMenu.style.top = Math.max(8, Math.min(event.clientY, window.innerHeight - replyMenu.offsetHeight - 8)) + "px";
    replyItem.focus();
  });
  replyItem.addEventListener("mousedown", function (event) { event.preventDefault(); });
  replyItem.addEventListener("click", function () {
    var text = menuText;
    closeReplyMenu();
    if (!text) return;
    setReplyContext(text);
    window.getSelection().removeAllRanges();
    input.focus();
  });
  document.addEventListener("pointerdown", function (event) { if (!replyMenu.contains(event.target)) closeReplyMenu(); });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape" && !replyMenu.hidden) { event.preventDefault(); closeReplyMenu(); } });
  window.addEventListener("blur", closeReplyMenu);

  var voiceSending = false;
  composer.addEventListener("submit", function (event) {
    event.preventDefault();
    voiceSending = false;
    var text = input.value.trim();
    var sending = attachments.slice();
    if ((!text && !sending.length) || !current) return;
    if (text && replyContext) {
      if (text.charAt(0) !== "/") text = "> " + replyContext + "\\n\\n" + text;
      setReplyContext("");
    }
    var clearing = !sending.length && /^\\/clear$/i.test(text) && current.indexOf("project:") !== 0;
    if (clearing) {
      input.value = "";
      attachments = [];
      renderAttachments();
      tokenFetch("/api/clear", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session: current }) }, true)
        .then(function (response) { if (!response.ok) throw new Error("not cleared"); reset(); toBottom(); })
        .catch(function (error) { if (!input.value) input.value = text; problem.textContent = "Not cleared: " + (error.message || "try again"); });
      return;
    }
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

  // ---- The organisation: who is doing what for George, in plain words. Flyd at the top, anything waiting
  // for an answer as an ordinary line right under it, then each team with its job hanging off one trunk. The picture is the list:
  // no second list repeats it. A node opens on tap; nothing needs it.
  var STATE_WORDS = { queued: "waiting", delegated: "waiting to start", accepted: "starting", working: "working", review: "checking the result", blocked: "waiting for an answer", stale: "gone quiet", done: "done", failed: "stuck", closed: "closed, not confirmed", unknown: "no word yet", cancelled: "dropped", idle: "free" };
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
  function orgDecision(node, redraw) {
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
        .then(function () { orgSent.set(key, text); (redraw || orgDetailDraw)(); })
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
  function orgAgo(iso) {
    var at = Date.parse(iso || "");
    if (!isFinite(at)) return "";
    var minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
    if (minutes < 1) return "just now";
    if (minutes < 60) return minutes + " min ago";
    var hours = Math.round(minutes / 60);
    if (hours < 24) return hours + (hours === 1 ? " hour ago" : " hours ago");
    var days = Math.round(hours / 24);
    return days + (days === 1 ? " day ago" : " days ago");
  }
  // A run whose result is already in hand only awaits its final check: it reads as finished, never as live or stuck.
  function orgWord(node) {
    if (node.word) return node.word;
    return node.delivered ? "finished, waiting for a final check" : (STATE_WORDS[node.state] || node.state);
  }
  // Where a run's result opens from this window: a public page directly, a file on this Mac through the view server.
  function orgResult(node) {
    if (node.evidenceUrl) return node.evidenceUrl;
    if (node.resultPath && VIEW_TOKEN) return "/rail-file/" + VIEW_TOKEN + node.resultPath.split("/").map(encodeURIComponent).join("/");
    return "";
  }
  function orgOpen(node) {
    var url = orgResult(node);
    if (!url) return false;
    link(url, "").click();
    return true;
  }
  // The tip on hover or long-press: what the job is, in one plain line, then where it stands.
  function orgTip(node) {
    return [node.label, node.gist && node.gist.replace(/…$/, "") !== node.label.replace(/…$/, "") ? node.gist : "", orgStatus(node)].filter(Boolean).join(". ");
  }
  function orgStatus(node) {
    var word = orgWord(node);
    var ago = orgAgo(node.updatedAt);
    return ago ? word + " · " + ago : word;
  }
  // What ended more than two hours ago fades toward the background until the server drops it.
  function orgFade(node) {
    if (["done", "closed", "failed", "review", "unknown"].indexOf(node.state) === -1) return 1;
    var hours = (Date.now() - Date.parse(node.updatedAt || "")) / 3600000;
    // A delivered result that still waits on its check fades from half an hour; other ended work from two.
    var from = node.delivered ? 0.5 : 2;
    if (!isFinite(hours) || hours <= from) return 1;
    return Math.max(0.35, 1 - (hours - from) / (6 - from) * 0.65);
  }
  // What one tapped node says, under the picture. Redrawn only when it changes, so a typed answer survives.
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
    orgDiagram.querySelectorAll('[data-id="' + node.id + '"]').forEach(function (g) { g.classList.add("selected"); });
    orgDetailFill(orgDetail, node, orgDetailDraw);
  }
  // The detail itself, into any box: the picture's own, or the Switchboard's for a request it shows.
  function orgDetailFill(box, node, redraw) {
    box.appendChild(el("h2", "", node.label));
    if (node.id !== "flyd") {
      box.appendChild(el("p", "", orgStatus(node)));
      if (node.gist) box.appendChild(el("p", "", node.gist));
      if (node.blocker && !node.decision) box.appendChild(el("p", "", node.blocker));
      if (node.project && node.project !== node.label) box.appendChild(el("p", "", node.project));
      if (orgResult(node)) { var p = el("p"); p.appendChild(link(orgResult(node), "Open result")); box.appendChild(p); }
      if (node.decision && SEND_TOKEN) box.appendChild(orgDecision(node, redraw));
    }
    // Flyd's own node leads to the other pages: the week, the machines, the news and the projects.
    if (node.id === "flyd") {
      var places = el("p", "places");
      [["Week", "week"], ["System", "machines"], ["News", "news"], ["Projects", "threads"]].forEach(function (place, index) {
        if (index) places.appendChild(document.createTextNode(" · "));
        var a = el("a", "", place[0]);
        a.href = "/more?place=" + place[1];
        places.appendChild(a);
      });
      box.appendChild(places);
    }
  }
  function orgSelect(id) {
    orgSelected = orgSelected === id ? "" : id;
    detailDrawn = "";
    orgDetailDraw();
  }
  orgDiagram.addEventListener("click", function (event) {
    var hit = event.target.closest ? event.target.closest("[data-id]") : null;
    if (!hit || !hit.dataset.id) return;
    // A job's title is a link when it has a result: tapping it opens the result; anywhere else on the row opens the detail.
    var onTitle = event.target.classList && (event.target.classList.contains("t-title") || event.target.classList.contains("t-do"));
    var opened = onTitle && hit.classList.contains("linked") && orgOpen(orgNodes().filter(function (n) { return n.id === hit.dataset.id; })[0] || {});
    if (!opened) orgSelect(hit.dataset.id);
  });

  // The picture. One thin trunk runs down from Flyd. Whatever needs George hangs straight under Flyd, large;
  // each team branches off the trunk to one side or the other with the sentence of what it is doing and, when
  // it has several jobs, each job as a small labelled dot with its plain status and how long ago. A hand-off
  // not yet picked up is a dot travelling down the links; working things breathe; waiting things are still.
  var SVGNS = "http://www.w3.org/2000/svg";
  var ORG_TEAMS = [
    { key: "coding", name: "FirstMate", side: -1 },
    { key: "creative", name: "Design Mate", side: 1 },
    { key: "knowledge", name: "Librarian", side: -1 },
    { key: "life", name: "Life", side: 1 }
  ];
  var ORG_ORDER = ["working", "accepted", "delegated", "blocked", "queued", "review", "unknown", "failed", "closed", "done"];
  var ORG_PRIORITY = ["blocked", "failed", "unknown", "stale", "review", "working", "accepted", "delegated", "queued", "closed", "done"];
  var ORG_LIVE = ["working", "accepted", "delegated", "queued", "review"];
  var ORG_SHOWN = 5;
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
  // Plain words wrapped to a width by a fair guess at the letter width (a font cannot be measured before it is drawn).
  function orgWrap(text, size, width, maxLines) {
    var per = Math.max(10, Math.floor(width / (size * 0.53)));
    var words = String(text || "").split(" ").filter(Boolean);
    var lines = [];
    var line = "";
    words.forEach(function (word) {
      if (line && (line + " " + word).length > per) { lines.push(line); line = word; }
      else line = line ? line + " " + word : word;
    });
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/[\\s.,;:]+$/, "").replace(/…$/, "") + "…";
    }
    return lines;
  }
  function orgLines(parent, lines, x, y, lineHeight, cls, anchor) {
    lines.forEach(function (line, index) { parent.appendChild(svg("text", { class: cls, x: x, y: y + index * lineHeight, "text-anchor": anchor }, line)); });
    return y + (lines.length - 1) * lineHeight;
  }
  // One dot: a quiet halo that swells while work is live, the dot, and a wider invisible target to tap.
  function orgMark(layer, x, y, radius, state, node, title) {
    var group = svg("g", { class: "mark " + state });
    if (node) group.setAttribute("data-id", node.id);
    group.appendChild(svg("title", {}, title));
    group.appendChild(svg("circle", { class: "halo", cx: x, cy: y, r: radius }));
    group.appendChild(svg("rect", { class: "core", x: x - radius, y: y - radius, width: radius * 2, height: radius * 2, rx: radius }));
    if (node) group.appendChild(svg("circle", { class: "hit", cx: x, cy: y, r: radius + 9 }));
    layer.appendChild(group);
    return group;
  }
  // A hand-off in flight: a small dot that travels the links from Flyd to where the work was sent.
  function orgTravel(layer, points, delay) {
    var path = points.map(function (p, i) { return (i ? "L" : "M") + p[0] + "," + p[1]; }).join(" ");
    var dot = svg("circle", { class: "travel", r: 2.6, cx: 0, cy: 0, opacity: 0 });
    dot.appendChild(svg("animateMotion", { dur: "3.4s", begin: delay + "s", repeatCount: "indefinite", path: path, calcMode: "linear" }));
    dot.appendChild(svg("animate", { attributeName: "opacity", values: "0;0.9;0.9;0", keyTimes: "0;0.12;0.85;1", dur: "3.4s", begin: delay + "s", repeatCount: "indefinite" }));
    layer.appendChild(dot);
  }
  // A row whose job has a result reads as a link; one without does not.
  function orgLink(group, node) {
    if (orgResult(node)) group.classList.add("linked");
  }
  function orgHit(group, x, y, w, h) {
    group.insertBefore(svg("rect", { class: "hit", x: x, y: y, width: w, height: h }), group.firstChild);
  }
  function orgSummary(needs, runs) {
    var live = runs.filter(function (n) { return ORG_LIVE.indexOf(n.state) !== -1 && !n.delivered; }).length;
    var done = runs.filter(function (n) { return n.state === "done" || n.delivered; }).length;
    var stuck = runs.filter(function (n) { return n.state === "failed" || n.state === "unknown"; }).length;
    var parts = [];
    if (needs) parts.push(needs + " waiting for an answer");
    if (live) parts.push(live + " in hand");
    if (done) parts.push(done + " finished");
    var closed = runs.filter(function (n) { return n.state === "closed"; }).length;
    if (closed) parts.push(closed + " not confirmed");
    if (stuck) parts.push(stuck + " stuck");
    return parts.length ? parts.join(" · ") : "Nothing in hand right now";
  }
  // The space the picture may fill: on a wide window the panel has a fixed height and the picture's box is
  // whatever the tabs, the key and any opened detail leave of it; on a phone it folds and only the width counts.
  function orgRoom() {
    var w = Math.round(orgDiagram.clientWidth || 0);
    var h = window.matchMedia && window.matchMedia("(min-width: 761px)").matches ? Math.round(orgDiagram.clientHeight || 0) : 0;
    return { w: w, h: h };
  }
  // The type is drawn at one size and the whole picture scaled: larger on a big panel (never past 1.25, the
  // chat's own size), smaller only as far as it must to fit the height, and the spare height shared out evenly
  // between George, Flyd's line, the Chief of Staff and the team rows rather than left empty below.
  var ORG_GAP = 22;
  var ORG_GAP_MAX = 80;
  var ORG_GAP_TIGHT = 14;
  function orgDraw() {
    var room = orgRoom();
    var fit = room.w > 0 && room.h > 0;
    var scale = fit ? Math.min(1.25, Math.max(1, room.w / 600)) : 1;
    var width = fit ? Math.floor(room.w / scale) : Math.max(280, Math.min(640, room.w || (window.innerWidth - 40) || 600));
    var drawn = orgBuild(width, ORG_GAP, false);
    if (fit && drawn.height * scale > room.h) {
      // Too tall: first close the gaps up, and only then make the type smaller (never below 0.85).
      drawn = orgBuild(width, ORG_GAP_TIGHT, true);
      if (drawn.height * scale > room.h) {
        scale = Math.max(0.85, room.h / drawn.height);
        width = Math.floor(room.w / scale);
        drawn = orgBuild(width, ORG_GAP_TIGHT, true);
        if (drawn.height * scale > room.h) scale = Math.max(0.85, room.h / drawn.height);
      }
    } else if (fit && drawn.gaps) {
      var spare = room.h / scale - drawn.height;
      var gap = ORG_GAP + Math.max(0, Math.min(ORG_GAP_MAX - ORG_GAP, Math.floor(spare / drawn.gaps)));
      if (gap > ORG_GAP) drawn = orgBuild(width, gap, false);
    }
    var attrs = { viewBox: "0 0 " + width + " " + drawn.height, width: width, height: drawn.height, role: "group", "aria-label": "Organisation" };
    if (fit) { attrs.width = Math.round(width * scale); attrs.height = Math.round(drawn.height * scale); }
    // The key under the picture grows and shrinks with it.
    orgDiagram.parentNode.style.setProperty("--org-scale", String(Math.round(scale * 100) / 100));
    var picture = svg("svg", attrs);
    picture.appendChild(drawn.lines);
    picture.appendChild(drawn.marks);
    orgDiagram.replaceChildren(picture);
    orgList.replaceChildren.apply(orgList, drawn.spoken.map(function (line) { return el("li", "", line); }));
    var picked = orgSelected && orgDiagram.querySelectorAll('[data-id="' + orgSelected + '"]');
    if (picked) picked.forEach(function (g) { g.classList.add("selected"); });
  }
  // The picture laid out at one width with one gap between its blocks (tight: a team's jobs closer together too); returns its parts and its height.
  function orgBuild(width, gap, tight) {
    var nodes = orgData.nodes;
    var wide = width >= 500;
    var tx = wide ? Math.round(width / 2) : 12;
    var root = nodes.filter(function (n) { return n.id === "flyd"; })[0];
    var hasKids = {};
    nodes.forEach(function (n) { if (n.parent) hasKids[n.parent] = true; });
    // Whatever waits for an answer, counted once: a goal with a question, or a run that waits and has no such goal.
    var needs = nodes.filter(function (n) { return n.id.indexOf("objective_") === 0 && n.state === "blocked" && (n.decision || !hasKids[n.id]); });
    var needsGoal = {};
    needs.forEach(function (n) { if (n.objectiveId) needsGoal[n.objectiveId] = true; });
    needs = needs.concat(nodes.filter(function (n) { return n.id.indexOf("run_") === 0 && n.state === "blocked" && !(n.objectiveId && needsGoal[n.objectiveId]); }));
    var loose = nodes.filter(function (n) { return n.id.indexOf("objective_") === 0 && n.state !== "blocked" && !hasKids[n.id]; });
    var runsOf = {};
    var allRuns = [];
    nodes.forEach(function (n) {
      if (n.id.indexOf("run_") !== 0) return;
      (runsOf[n.team] = runsOf[n.team] || []).push(n);
      allRuns.push(n);
    });
    Object.keys(runsOf).forEach(function (key) {
      runsOf[key].sort(function (a, b) {
        return ORG_ORDER.indexOf(a.state) - ORG_ORDER.indexOf(b.state) || String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
      });
    });
    var spoken = [];
    var lines = svg("g", { class: "lines" });
    var marks = svg("g", { class: "marks" });
    var spans = [];
    var gaps = 0;
    // Every block on the trunk is drawn the same way: its dot 8 below the block's top, its first line of
    // words the same distance under the dot's edge, and the same gap to the next block.
    var textX = wide ? tx : tx + 18;
    var anchor = wide ? "middle" : "start";
    function under(top, radius) { return wide ? top + 8 + radius + 21 : top + 13; }
    function block(top, radius, bottom) { spans.push([top + 8 - radius - 4, bottom + 6]); }
    var y = 6;
    // George: where it starts. He talks to Flyd, his assistant; Flyd hands work to the Chief of Staff.
    var george = svg("g", { class: "row" });
    var gName = orgLines(george, ["George"], textX, under(y, 5), 20, "t-name", anchor);
    marks.appendChild(george);
    orgMark(marks, tx, y + 8, 5, "idle", null, "George").classList.add("ink");
    spoken.push("George, at the top");
    block(y, 5, gName);
    y = gName + 6 + gap;
    gaps++;
    // Flyd: his assistant.
    var summary = orgSummary(needs.length, allRuns);
    var flyd = svg("g", { class: "row", "data-id": "flyd" });
    // The hub dot stands for Flyd; no name is written beside it (the dot keeps its accessible label).
    var flydSaid = orgLines(flyd, [summary], textX, under(y, 8), 17, "t-sub", anchor);
    orgHit(flyd, wide ? tx - 150 : textX - 4, y, wide ? 300 : width - textX, flydSaid + 8 - y);
    marks.appendChild(flyd);
    orgMark(marks, tx, y + 8, 8, root ? root.state : "idle", { id: "flyd" }, assistant + ": " + summary).classList.add("ink");
    spoken.push(assistant + ": " + summary);
    block(y, 8, flydSaid);
    y = flydSaid + 6 + gap;
    gaps++;
    // Goals waiting for an answer, and the other loose ends, as ordinary lines straight under Flyd: nothing is louder than the rest.
    needs.filter(function (n) { return n.id.indexOf("objective_") === 0; }).concat(loose).forEach(function (node) {
      var top = y;
      var maxW = wide ? Math.min(width - 32, 460) : width - textX - 6;
      var group = svg("g", { class: "row", "data-id": node.id });
      group.setAttribute("opacity", orgFade(node));
      var statusY = under(top, 4.5);
      orgLines(group, [orgStatus(node)], textX, statusY, 17, "t-st " + node.state, anchor);
      var last = orgLines(group, orgWrap(node.label, 15, maxW, 2), textX, statusY + 22, 20, "t-title", anchor);
      var said = node.decision ? node.decision.question : "";
      if (said) last = orgLines(group, orgWrap(said, 14, maxW, 3), textX, last + 22, 19, "t-do", anchor);
      orgHit(group, wide ? textX - maxW / 2 : textX - 4, top, maxW + 8, last + 8 - top);
      marks.appendChild(group);
      orgMark(marks, tx, top + 8, 4.5, node.state, node, orgTip(node));
      spoken.push(node.label + ": " + orgWord(node) + (said ? ". " + said : ""));
      block(top, 4.5, last);
      y = last + 6 + gap;
      gaps++;
    });
    // The Chief of Staff: between Flyd and the teams, handing the work out.
    var cosTop = y;
    var cosRow = svg("g", { class: "row" });
    var cosName = orgLines(cosRow, ["Chief of Staff"], textX, under(cosTop, 6), 20, "t-name", anchor);
    var cosSaid = orgLines(cosRow, ["Hands the work to the teams"], textX, cosName + 20, 17, "t-sub", anchor);
    marks.appendChild(cosRow);
    orgMark(marks, tx, cosTop + 8, 6, "idle", null, "Chief of Staff").classList.add("ink");
    spoken.push("Chief of Staff: hands the work to the teams");
    block(cosTop, 6, cosSaid);
    y = cosSaid + 6 + gap;
    gaps++;
    // The teams sit in rows: in the wide picture two to a row, one each side of the trunk and level with each
    // other, so the trunk ends at the last row and no side runs on past the other.
    var teamsTop = y;
    var rowTop = teamsTop;
    var trunkEnd = y;
    var perRow = wide ? 2 : 1;
    for (var at = 0; at < ORG_TEAMS.length; at += perRow) {
      var rowBottom = rowTop;
      var ty = rowTop + 8;
      ORG_TEAMS.slice(at, at + perRow).forEach(function (team) {
        var runs = runsOf[team.key] || [];
        var side = wide ? team.side : 1;
        var stem = wide ? tx + side * 30 : tx;
        var anchor = side > 0 ? "start" : "end";
        var nameX = stem + side * (wide ? 15 : 17);
        var textW = (side > 0 ? width - nameX : nameX) - 8;
        var state = runs.length ? orgAggregate(runs.map(function (r) { return r.state; })) : "idle";
        var only = runs.length === 1 ? runs[0] : null;
        var head = svg("g", { class: "row" });
        if (only) head.setAttribute("data-id", only.id);
        if (wide) lines.appendChild(svg("line", { class: "hair", x1: tx, y1: ty, x2: stem - side * 6, y2: ty }));
        trunkEnd = Math.max(trunkEnd, ty);
        orgLines(head, [team.name], nameX, ty + 5, 20, "t-name" + (runs.length ? "" : " quiet"), anchor);
        var last = ty + 5;
        if (!runs.length) {
          last = orgLines(head, ["free"], nameX, ty + 24, 17, "t-sub", anchor);
          spoken.push(team.name + ": free");
        } else if (only) {
          var said = orgLines(head, orgWrap(only.doing || only.label, 14, textW, 3), nameX, ty + 26, 19, "t-do", anchor);
          last = orgLines(head, [orgStatus(only)], nameX, said + 20, 17, "t-st " + only.state, anchor);
          head.setAttribute("opacity", orgFade(only));
          orgLink(head, only);
          head.insertBefore(svg("title", {}, orgTip(only)), head.firstChild);
          spoken.push(team.name + ": " + only.doing + ", " + orgStatus(only));
        } else {
          var live = runs.filter(function (r) { return ORG_LIVE.indexOf(r.state) !== -1 && !r.delivered; }).length;
          var line = live ? live + (live === 1 ? " thing on the go" : " things on the go") : orgSummary(runs.filter(function (r) { return r.state === "blocked"; }).length, runs);
          last = orgLines(head, [line], nameX, ty + 24, 17, "t-sub", anchor);
          spoken.push(team.name + ": " + line);
        }
        orgHit(head, side > 0 ? nameX - 4 : nameX - textW - 4, ty - 14, textW + 8, last + 8 - (ty - 14));
        marks.appendChild(head);
        orgMark(marks, stem, ty, 6, state, only, team.name + (runs.length ? ": " + (STATE_WORDS[state] || state) : ": free"));
        if (only && only.state === "delegated") orgTravel(marks, wide ? [[tx, teamsTop - 10], [tx, ty], [stem, ty]] : [[tx, teamsTop - 10], [tx, ty]], 0);
        var bottom = last + 6;
        if (runs.length > 1) {
          var runX = stem + side * 18;
          var tX = runX + side * 14;
          var tw = (side > 0 ? width - tX : tX) - 8;
          var ry = last + (tight ? 20 : 26);
          var lastRunY = ry;
          runs.slice(0, ORG_SHOWN).forEach(function (run, index) {
            var g = svg("g", { class: "row", "data-id": run.id });
            g.setAttribute("opacity", orgFade(run));
            orgLink(g, run);
            g.appendChild(svg("title", {}, orgTip(run)));
            var end = orgLines(g, orgWrap(run.label, 14, tw, 2), tX, ry + 4, 18, "t-title", anchor);
            end = orgLines(g, [orgStatus(run)], tX, end + 18, 17, "t-st " + run.state, anchor);
            orgHit(g, side > 0 ? tX - 4 : tX - tw - 4, ry - 12, tw + 8, end + 8 - (ry - 12));
            marks.appendChild(g);
            lines.appendChild(svg("line", { class: "hair", x1: stem, y1: ry, x2: runX - side * 4, y2: ry }));
            orgMark(marks, runX, ry, 4.5, run.state, run, orgTip(run));
            if (run.state === "delegated") orgTravel(marks, wide ? [[tx, teamsTop - 10], [tx, ty], [stem, ty], [stem, ry], [runX, ry]] : [[tx, teamsTop - 10], [tx, ry], [runX, ry]], 0.6 + index * 0.5);
            spoken.push(team.name + ", " + run.label + ": " + orgStatus(run));
            lastRunY = ry;
            bottom = end + 6;
            ry = end + (tight ? 20 : 28);
          });
          lines.appendChild(svg("line", { class: "hair", x1: stem, y1: ty + 7, x2: stem, y2: lastRunY }));
          if (runs.length > ORG_SHOWN) {
            var more = orgLines(marks, ["and " + (runs.length - ORG_SHOWN) + " more"], tX, bottom + 16, 17, "t-sub", anchor);
            bottom = more + 6;
          }
          if (!wide) trunkEnd = Math.max(trunkEnd, lastRunY);
        }
        rowBottom = Math.max(rowBottom, bottom);
      });
      rowTop = rowBottom + gap;
      if (at + perRow < ORG_TEAMS.length) gaps++;
    }
    // The trunk: in the wide picture it shows only between the blocks of text it would otherwise run behind.
    if (wide) {
      for (var i = 0; i + 1 < spans.length; i++) {
        if (spans[i + 1][0] > spans[i][1]) lines.appendChild(svg("line", { class: "trunk", x1: tx, y1: spans[i][1], x2: tx, y2: spans[i + 1][0] }));
      }
      var lastSpan = spans[spans.length - 1][1];
      if (trunkEnd > lastSpan) lines.appendChild(svg("line", { class: "trunk", x1: tx, y1: lastSpan, x2: tx, y2: trunkEnd }));
    } else {
      lines.appendChild(svg("line", { class: "trunk", x1: tx, y1: 14, x2: tx, y2: trunkEnd }));
    }
    return { lines: lines, marks: marks, spoken: spoken, height: Math.max(rowTop - gap, trunkEnd) + 6, gaps: gaps };
  }
  function orgRender(data) {
    orgData = data;
    var signature = JSON.stringify(data);
    if (signature === orgSignature) return;
    orgSignature = signature;
    var nodes = data.nodes;
    var runs = nodes.filter(function (n) { return n.id.indexOf("run_") === 0; });
    // The folded strip on a narrow window: one dot per run, or Flyd's own when nothing runs.
    var shown = runs.slice(0, 12);
    orgDots.replaceChildren.apply(orgDots, (shown.length ? shown : [{ state: "idle" }]).map(function (n) { return orgDot(n.state); }));
    var counts = {};
    runs.forEach(function (n) { counts[n.state] = (counts[n.state] || 0) + 1; });
    orgBar.setAttribute("aria-label", "Organisation" + (runs.length ? ": " + Object.keys(counts).map(function (s) { return counts[s] + " " + (STATE_WORDS[s] || s); }).join(", ") : ", nothing running"));
    orgDraw();
    detailDrawn = "";
    orgDetailDraw();
  }
  // How long ago each thing happened moves on its own, and the picture follows the size of its panel.
  setInterval(function () { orgDraw(); }, 60000);
  if (window.ResizeObserver) {
    var orgSize = "";
    new ResizeObserver(function () {
      var room = orgRoom();
      var now = room.w + "x" + room.h;
      if (!room.w) { orgSize = ""; return; }
      if (now !== orgSize) { orgSize = now; orgDraw(); }
    }).observe(orgDiagram);
  }
  orgBar.addEventListener("click", function () {
    var open = !orgEl.classList.contains("open");
    orgEl.classList.toggle("open", open);
    orgBar.setAttribute("aria-expanded", String(open));
    if (open) orgDraw();
  });
  // A deep link from Flyd.app: open the goal or run it names.
  window.flydOpen = function (id) {
    var wanted = String(id || "");
    // While he has the Workspace showing, nothing takes it away: the link waits behind "Show in Team".
    if (window.flydWorkspaceHolds && window.flydWorkspaceHolds(function () { window.flydOpen(wanted); })) return true;
    var node = orgNodes().filter(function (n) { return n.id === wanted || n.objectiveId === wanted; })[0];
    talkGraphFirst();
    orgEl.classList.add("open");
    orgBar.setAttribute("aria-expanded", "true");
    orgDraw();
    if (node) { orgSelected = node.id; detailDrawn = ""; orgDetailDraw(); }
    return true;
  };

  ${SWITCHBOARD_SCRIPT}
  ${COS_TALK_SCRIPT}
  ${PEOPLE_SCRIPT}
  orgRender({ nodes: [] });
  ${WORKSPACE_SLOT}

  // ---- Start: the view's token, then the stream.
  (VIEW_TOKEN ? Promise.resolve({ token: VIEW_TOKEN }) : fetch("/api/token").then(function (r) { return r.json(); }))
    .then(function (data) { VIEW_TOKEN = data.token; connect(explicit); })
    .catch(function () { problem.textContent = "reconnecting…"; });
  window.addEventListener("pagehide", function () { if (source) source.close(); });
})();
`;

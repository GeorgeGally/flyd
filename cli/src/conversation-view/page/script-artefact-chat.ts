import { MAX_IMAGE_BYTES } from "../attachment-limits.js";

/** How long a card waits for Core to accept a note before saying it was not delivered. */
export const NOTE_SEND_TIMEOUT_MS = 20_000;

/** The chat box under every artefact, scene questions and answerable "needs you" lines. */
export const ARTEFACT_CHAT_SCRIPT = `
  // Keep recent stale reply pictures in this window; only words and picture counts go to browser storage.
  var staleReplyImages = new Map();
  // A sidebar item's chat sits behind one small icon until he opens it.
  function sidebarChat(key, target, label) {
    var chat = artefactChat(key, target, label || "Say something about this…");
    var form = chat.form;
    form.hidden = !chat.state.open;
    var opener = el("button", label ? "art-chat-reply" : "art-chat-open", label);
    opener.type = "button";
    if (!label) opener.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>';
    opener.setAttribute("aria-label", label || "Chat about this item");
    opener.setAttribute("aria-expanded", String(!form.hidden));
    opener.addEventListener("click", function () {
      form.hidden = !form.hidden;
      chat.state.open = !form.hidden;
      chat.save();
      opener.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden) chat.reply("");
    });
    return { opener: opener, form: form };
  }

  // The chat box at the foot of every artefact: his words about that one thing go
  // to firstmate naming it, and the line under the box says where they are in
  // plain words: sent, then "Flyd has it" once firstmate has read the note.
  // \`target\` is what the words answer: a fleet decision, a reply's question, or
  // the artefact itself ({ about: { title, task, url } }).
  function artefactChat(key, target, label, earlierKey, sharedThreadKey) {
    // A newer decision has its own draft and choices, but carries the job's earlier replies.
    var threadKey = sharedThreadKey || key;
    var state = {};
    try { state = JSON.parse(sessionStorage.getItem(key) || (earlierKey && sessionStorage.getItem(earlierKey)) || "{}") || {}; } catch (_) {}
    if (state.receipt === "sending") state.receipt = "";
    state.attachmentRetry = false;
    try { state.thread = JSON.parse(store(threadKey) || (earlierKey && store(earlierKey)) || "[]"); } catch (_) {}
    if (!Array.isArray(state.thread)) state.thread = [];
    function waitingForDecision() {
      return sharedThreadKey && (state.thread || []).some(function (entry) {
        return entry.reportId === target.expectedReportId &&
          (entry.briefRevision ?? null) === (target.expectedBriefRevision ?? null) &&
          entry.decisionStatus === "pending" && !entry.done;
      });
    }
    var form = el("form", "art-chat");
    form.setAttribute("aria-label", label);
    var input = el("textarea", "art-chat-input");
    input.rows = 1;
    input.maxLength = 4000;
    input.placeholder = label;
    input.setAttribute("aria-label", label);
    input.value = state.text || "";
    var commands = boxCommands(input, function () { state.text = input.value; state.error = ""; save(); paint(); });
    var send = el("button", "art-chat-send", "Send");
    send.type = "submit";
    // Pressing Send leaves the caret in the box, so nothing in the row moves under the click.
    send.addEventListener("mousedown", function (event) { event.preventDefault(); });
    // Screenshots he pastes into the box go with his words about this artefact;
    // a reply to an answer has no room for them, so it takes words only.
    var takesImages = !!(target.about || target.decision || target.domainRun);
    var images = [];
    var thumbs = el("div", "art-chat-images");
    thumbs.hidden = true;
    var receipt = el("p", "art-chat-receipt");
    receipt.setAttribute("role", "status");
    receipt.setAttribute("aria-live", "polite");
    var watching = null;
    // His messages about this card and the replies that came back, oldest first,
    // kept with the card so they survive a reload and the box is never blank again.
    var thread = el("div", "art-thread");
    // Only the thread outlives the session; a choice he picked, the steps and his draft stay with this session.
    // The same card can be open in more than one place at once, so what another copy stored is
    // folded in by note id, never written over: no message, note id or answer is lost, and
    // nothing one copy has finished with comes back. Only notes that went are kept.
    function save() {
      try { sessionStorage.setItem(key, JSON.stringify(Object.assign({}, state, { thread: undefined }))); } catch (_) {}
      var stored = [];
      try { stored = JSON.parse(store(threadKey) || "[]"); } catch (_) {}
      var mine = state.thread || [];
      var after = -1;
      (Array.isArray(stored) ? stored : []).forEach(function (other) {
        if (!other || !other.id) return;
        var at = -1;
        mine.forEach(function (entry, index) { if ((other.id && entry.id === other.id) || (other.key && entry.key === other.key)) at = index; });
        if (at === -1) { mine.splice(after + 1, 0, Object.assign({}, other)); after += 1; return; }
        var entry = mine[at];
        if (!entry.id && other.id && other.id.indexOf("pending:") !== 0) { entry.id = other.id; delete entry.failed; }
        if (!entry.answer && other.answer) entry.answer = other.answer;
        if (other.done) entry.done = true;
        if (other.staleDecision) entry.staleDecision = other.staleDecision;
        if (other.staleImageCount) entry.staleImageCount = other.staleImageCount;
        if (other.decisionStatus && (!entry.decisionStatus || entry.decisionStatus === "pending")) entry.decisionStatus = other.decisionStatus;
        after = Math.max(after, at);
      });
      state.thread = mine.slice(-50);
      // What a note carries on its way stays with the copy that sent it: only that copy can send it again.
      store(threadKey, JSON.stringify(state.thread.filter(function (entry) { return entry.id; }).map(function (entry) {
        var kept = Object.assign({}, entry);
        delete kept.body;
        delete kept.images;
        return kept;
      })));
      paintThread();
    }
    // The newest message of his still waiting on an answer: the one line that says what
    // Flyd is doing about it stands under it, and is replaced in place as the work moves.
    function openEntry() {
      var list = state.thread || [];
      for (var i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].done || !list[i].id) continue;
        return list[i].answer ? null : list[i];
      }
      return null;
    }
    // What is happening to his newest message, in Flyd's plain words: the step being taken,
    // else that it is queued, else that a worker has it. Never who has it or where it went.
    function workingWords(entry) {
      var step = (entry.doing || "").replace(/[.…]+$/, "");
      if (step) return step;
      if (!entry.id) return "Sending";
      return entry.handoff === "taken" ? "Working on it" : "Queued";
    }
    // Every message can be answered back where it stands, his own or Flyd's: the reply joins this
    // card's own thread. One reply box per message, kept across redraws so a half-typed reply stays.
    var replies = {};
    function replyOpener(entry) {
      var wrap = replies[entry.id];
      if (!wrap) {
        wrap = el("div", "art-reply-wrap");
        replies[entry.id] = wrap;
        wrap.appendChild(replyButton(wrap));
      }
      wrap.entry = entry;
      wrap.firstChild.setAttribute("aria-label", entry.answer ? "Reply to this answer" : "Reply to this message");
      return wrap;
    }
    function replyButton(wrap) {
      var button = el("button", "art-reply", "Reply");
      button.type = "button";
      var nested = null;
      button.addEventListener("click", function () {
        var entry = wrap.entry;
        if (!nested) {
          var to = { session: current, replyTo: entry.id };
          if (entry.answer) to.questionText = entry.answer;
          nested = artefactChat(key + ":reply:" + entry.id, to, "Reply").form;
          nested.classList.add("art-chat--nested");
          wrap.appendChild(nested);
          button.hidden = true;
          var box = nested.querySelector("textarea");
          if (box) box.focus();
          return;
        }
        nested.hidden = !nested.hidden;
      });
      return button;
    }
    // Redrawn only when one of his messages or the line under it changes: a keystroke in
    // the box must never rebuild what he is typing in.
    var drawn = "";
    function paintThread() {
      var open = openEntry();
      var next = JSON.stringify([state.thread, open ? [open.doing, open.handoff, open.id] : null, state.receipt, sendingKey()]);
      if (next === drawn) return;
      drawn = next;
      var focused = thread.contains(document.activeElement) ? document.activeElement : null;
      thread.textContent = "";
      (state.thread || []).forEach(function (entry) {
        var box = el("div", "art-entry");
        box.appendChild(el("p", "art-msg art-msg--you", entry.text));
        if (entry.staleDecision) {
          box.appendChild(el("p", "art-msg art-working art-failed", entry.staleDecision));
          var useDraft = el("button", "art-chat-reply art-stale-draft", "Use as draft");
          useDraft.type = "button";
          useDraft.addEventListener("click", function () {
            if (chat.useDraft) chat.useDraft(entry);
            else restoreDraft(entry);
          });
          box.appendChild(useDraft);
        } else if (!entry.id) {
          box.appendChild(unsentLine(entry));
        } else if (entry.answer) {
          box.appendChild(el("p", "art-msg art-msg--them", entry.answer));
        } else if (entry.decisionStatus === "delivered_late") {
          box.appendChild(el("p", "art-msg art-working", "Your answer reached the previous decision."));
        } else if (entry.decisionStatus === "refused") {
          box.appendChild(el("p", "art-msg art-failed", "The work could not accept this answer."));
        } else if (entry === open) {
          var line = el("p", "art-msg art-working");
          line.setAttribute("role", "status");
          line.setAttribute("aria-live", "polite");
          line.appendChild(el("span", "art-pulse"));
          line.appendChild(el("span", "", workingWords(entry)));
          box.appendChild(line);
        }
        if (!entry.staleDecision && entry.id && entry.id !== entry.key && entry.id.indexOf("pending:") !== 0) box.appendChild(replyOpener(entry));
        thread.appendChild(box);
      });
      if (focused && focused.isConnected && document.activeElement !== focused) focused.focus();
      var ids = (state.thread || []).map(function (entry) { return entry.id; });
      Object.keys(replies).forEach(function (id) { if (ids.indexOf(id) === -1) delete replies[id]; });
      thread.hidden = !(state.thread || []).length;
    }
    function paint() {
      receipt.textContent = state.error || state.staleDecision || (state.receipt === "read" ? "Flyd has it" : state.receipt === "sent" ? "Sent to Flyd" : waitingForDecision() ? "Checking delivery…" : state.receipt === "sending" ? "Sending…" : "");
      receipt.classList.toggle("problem", !!(state.staleDecision || state.error));
      receipt.classList.toggle("sent", !state.staleDecision && !state.error && (state.receipt === "sent" || state.receipt === "read"));
      // A picture alone says enough about an artefact; an answer still needs words.
      // An earlier note on its way never holds up the next: notes queue and go in order.
      review.hidden = !state.staleDecision || !chat.canReviewDecision || !chat.canReviewDecision();
      send.disabled = !!state.staleDecision || !!waitingForDecision() || !(input.value.trim() || ((target.about || state.attachmentRetry) && images.length));
      if (chat.onPaint) chat.onPaint();
      if (chat.afterPaint) chat.afterPaint();
    }
    function paintImages() {
      thumbs.textContent = "";
      images.forEach(function (image, index) {
        var item = el("div", "attachment");
        var img = el("img");
        img.src = image.url;
        img.alt = "Pasted image " + (index + 1);
        img.addEventListener("click", function () { openImage(image.url); });
        item.appendChild(img);
        var remove = el("button", "", "×");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove image");
        remove.addEventListener("mousedown", function (event) { event.preventDefault(); });
        remove.addEventListener("click", function () { images.splice(index, 1); if (!images.length) state.attachmentRetry = false; paintImages(); paint(); });
        item.appendChild(remove);
        thumbs.appendChild(item);
      });
      thumbs.hidden = images.length === 0;
    }
    if (takesImages) input.addEventListener("paste", function (event) {
      var files = Array.prototype.map.call((event.clipboardData && event.clipboardData.items) || [], function (item) {
        return item.kind === "file" && ["image/png", "image/jpeg", "image/gif", "image/webp"].indexOf(item.type) !== -1 ? item.getAsFile() : null;
      }).filter(Boolean);
      if (!files.length) return;
      if (!Array.prototype.some.call(event.clipboardData.items, function (item) { return item.kind === "string" && item.type === "text/plain"; })) event.preventDefault();
      files.forEach(function (file) {
        if (images.length >= 4) { state.error = "4 images at most"; paint(); return; }
        if (file.size > ${MAX_IMAGE_BYTES}) { state.error = "Images must be under " + Math.round(${MAX_IMAGE_BYTES} / 1048576) + "MB"; paint(); return; }
        var reader = new FileReader();
        reader.onload = function () {
          if (images.length >= 4) return;
          var url = String(reader.result);
          images.push({ url: url, mediaType: file.type, data: url.slice(url.indexOf(",") + 1) });
          state.error = "";
          paintImages();
          paint();
        };
        reader.readAsDataURL(file);
      });
    });
    // Every note in the card without an answer is watched, so a reply lands here
    // rather than only in the conversation; the newest also says whether it was read.
    function unanswered() {
      return (state.thread || []).filter(function (entry) { return entry.id && !entry.answer && !entry.done; });
    }
    function watch() {
      if (watching) return;
      if (!unanswered().length) return;
      var asking = false;
      watching = setInterval(function () {
        if (!form.isConnected && !sharedThreadKey) { clearInterval(watching); watching = null; return; }
        if (asking) return;
        var waiting = unanswered();
        // Nothing left to hear back about: the card stops asking.
        if (!waiting.length) { clearInterval(watching); watching = null; return; }
        asking = true;
        Promise.all(waiting.map(function (entry) {
          var fallback = entry.decisionNote ? "&decisionNote=" + encodeURIComponent(entry.decisionNote) : "";
          return fetch("/api/note?id=" + encodeURIComponent(entry.id) + "&token=" + encodeURIComponent(VIEW_TOKEN) + fallback)
            .then(function (response) { return response.ok ? response.json() : null; })
            .catch(function () { return null; });
        })).then(function (results) {
          asking = false;
          var changed = false;
          results.forEach(function (data, index) {
            if (!data) return;
            var entry = waiting[index];
            if (data.decisionStatus) {
              var before = entry.decisionStatus;
              var previousId = entry.id;
              decisionReceipt(entry, data);
              if (entry.decisionStatus !== before || entry.id !== previousId) changed = true;
              return;
            }
            if (data.staleDecision === true) {
              staleDecision(entry, data.failed);
              changed = true;
              return;
            }
            // Accepted while its route was being worked out: now the card follows the real note.
            if (data.id && data.id !== entry.id) { entry.id = data.id; settle(entry, data); notify(entry, true); changed = true; }
            // Accepted, then it could not be delivered after all: he sees that, with a way to send it again.
            if (entry.decisionNote && data.refused && data.notDelivered) {
              decisionReceipt(entry, { id: entry.key, decisionStatus: "refused" });
              changed = true;
              return;
            }
            if (data.notDelivered && !entry.answer) {
              delete entry.id;
              entry.failed = true;
              state.receipt = "";
              state.error = data.notDelivered;
              if (entry.decisionStatus === "pending") { delete entry.decisionStatus; notify(entry, false); }
              changed = true;
              return;
            }
            // Gone from firstmate's inbox poll after poll (one miss is only firstmate moving
            // it to handled/): nothing more will come for it. A note firstmate has taken but
            // not answered is not finished with — it can still gain a reply — so the card
            // keeps asking, as the window keeps showing it.
            var missed = data.receipt === null ? (entry.missed || 0) + 1 : 0;
            if (missed !== (entry.missed || 0)) { entry.missed = missed; changed = true; }
            if (missed >= 3) {
              entry.done = true;
              if (entry.decisionStatus === "pending") {
                delete entry.decisionStatus;
                state.error = "Delivery could not be confirmed.";
                notify(entry, false);
              }
              changed = true;
            }
            if (data.answer && data.answer.text && !entry.answer) {
              entry.answer = data.answer.text;
              delete entry.doing;
              if (state.receipt === "sent") state.receipt = "read";
              changed = true;
            }
            if (data.receipt === "read" && state.receipt === "sent") { state.receipt = "read"; changed = true; }
            if (data.failed && !entry.answer) {
              entry.done = true;
              delete entry.doing;
              state.error = data.failed;
              changed = true;
              return;
            }
            // What Flyd is doing about it right now: replaced in place, never a growing log.
            if (!entry.answer) {
              var step = (data.doing || "").trim();
              if (step && step !== entry.doing) { entry.doing = step; changed = true; }
              else if (!step && entry.doing) { delete entry.doing; changed = true; }
            }
            if (data.handoff && data.handoff !== entry.handoff) { entry.handoff = data.handoff; changed = true; }
          });
          if (changed) { save(); paint(); pump(); }
        });
      }, 3000);
    }
    // His notes go one at a time, oldest first: each is queued the moment he sends it, the box is
    // free for the next straight away, and a note shows sent once Core has accepted it.
    var after = {};
    var inFlight = null;
    function sendingKey() { return inFlight ? inFlight.key : ""; }
    var typedHere = {};
    function unsent() { return (state.thread || []).filter(function (entry) { return typedHere[entry.key] && !entry.id; }); }
    // The line under a note that has not gone yet: on its way, waiting its turn, or not delivered with a way to try again.
    function unsentLine(entry) {
      var line = el("p", "art-msg art-working");
      line.setAttribute("role", "status");
      line.setAttribute("aria-live", "polite");
      if (entry.failed || !typedHere[entry.key]) {
        line.classList.add("art-failed");
        line.appendChild(el("span", "", "Not delivered"));
        if (!typedHere[entry.key]) return line;
        var again = el("button", "art-retry", "Try again");
        again.type = "button";
        again.addEventListener("click", function () {
          unsent().forEach(function (one) { delete one.failed; });
          state.error = "";
          save();
          paint();
          pump();
        });
        line.appendChild(again);
        return line;
      }
      line.appendChild(el("span", "art-pulse"));
      line.appendChild(el("span", "", entry === inFlight || (!inFlight && unsent()[0] === entry) ? "Sending" : "Waiting to send"));
      return line;
    }
    function bodyFor(text, sending) {
      var body = Object.assign({ text: text, session: current }, target);
      if (state.attachmentRetry) {
        if (target.domainRun) delete body.questionText;
        else {
          delete body.decision;
          body.about = { title: target.jobTitle || target.questionText || "Your earlier answer", task: target.decisionTask, detail: target.questionText };
        }
      }
      if (!state.attachmentRetry && (state.followUp || target.decision && state.followUpRequired)) {
        body.decisionFollowUp = state.followUpRequired || target.decision;
        body.decisionTask = decision && decision.task;
        delete body.decision;
      }
      if (sending.length) body.images = sending.map(function (image) { return { mediaType: image.mediaType, data: image.data }; });
      return body;
    }
    // Where a note went is known: it is done with, and what the route said about it is his to see.
    function settle(entry, data) {
      var sending = entry.images || [];
      delete entry.body;
      delete entry.images;
      // A warning is the server's own reason: only a picture that missed is his to send again; anything else was saved and goes on.
      var pictureFailed = data.pictureFailed === true && sending.length > 0;
      state.error = pictureFailed ? "The picture didn't go through; send it again" : data.warning ? "Saved; Flyd passes it on shortly" : "";
      if (target.decision && data.followUp) state.followUpRequired = data.followUp;
      if (pictureFailed) {
        state.attachmentRetry = true;
        images = sending.concat(images);
      } else if (!unsent().length) state.attachmentRetry = false;
      paintImages();
    }
    function notify(entry, sent) {
      if (after[entry.key]) { after[entry.key](sent); delete after[entry.key]; }
    }
    function staleDecision(entry, message) {
      var error = message || "This decision changed. Review the current offer before answering.";
      if (entry.reportId === target.expectedReportId &&
          (entry.briefRevision ?? null) === (target.expectedBriefRevision ?? null)) {
        state.staleDecision = error;
        unsent().forEach(function (queued) {
          if (queued !== inFlight) markStale(queued, error);
        });
      }
      markStale(entry, error);
      state.receipt = "";
      if (chat.onStaleDecision) chat.onStaleDecision(error, entry.text);
    }
    function markStale(entry, error) {
      entry.id = entry.id || entry.key;
      entry.staleDecision = error;
      entry.done = true;
      if (entry.images && entry.images.length) {
        entry.staleImageCount = entry.images.length;
        staleReplyImages.set(entry.key, entry.images);
        if (staleReplyImages.size > 4) staleReplyImages.delete(staleReplyImages.keys().next().value);
      }
      delete entry.body;
      delete entry.images;
      delete entry.doing;
      notify(entry, false);
    }
    function decisionReceipt(entry, data) {
      entry.id = data.id || entry.id;
      entry.decisionStatus = data.decisionStatus;
      if (data.decisionStatus === "pending") {
        entry.doing = "Checking delivery";
        state.receipt = "";
        state.error = "";
        return;
      }
      if (data.decisionStatus === "superseded") {
        staleDecision(entry, "This decision changed before your answer could be delivered.");
        return;
      }
      var delivered = data.decisionStatus === "delivered" || data.decisionStatus === "delivered_late";
      entry.done = true;
      settle(entry, data);
      delete entry.doing;
      state.receipt = delivered ? "sent" : "";
      state.error = delivered ? "" : "The work could not accept this answer.";
      notify(entry, data.decisionStatus === "delivered");
    }
    function deliver(text, done) {
      if (state.staleDecision || waitingForDecision()) { if (done) done(false); return; }
      state.error = "";
      var sending = takesImages ? images.slice() : [];
      // His words stand in the card's own thread the moment he sends them, not when a reply comes.
      // Only the newest few dozen are kept: old ones have long scrolled off the card anyway.
      var entry = { text: text, key: "note-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10), body: bodyFor(text, []), images: sending };
      if (sharedThreadKey) {
        entry.reportId = target.expectedReportId;
        if (target.expectedBriefRevision !== undefined) entry.briefRevision = target.expectedBriefRevision;
        entry.decisionNote = "decision-note:" + target.domainRun + ":" + encodeURIComponent(entry.key);
      }
      typedHere[entry.key] = true;
      if (done) after[entry.key] = done;
      state.thread = (state.thread || []).concat([entry]).slice(-50);
      // The box empties as he sends, and so does the saved draft. A picture that went with this note
      // leaves the box with it; one pasted after stays for the next.
      // (A choice button sends its own words: a draft in the box is left alone.)
      if (input.value.trim() === text) { input.value = ""; state.text = ""; }
      images = images.filter(function (image) { return sending.indexOf(image) === -1; });
      paintImages();
      save();
      paint();
      pump();
    }
    // Sends the oldest note not yet gone. One that failed holds the ones after it, so they never arrive out of order.
    function pump() {
      if (inFlight || waitingForDecision()) return;
      var entry = unsent()[0];
      if (!entry || entry.failed) {
        if (state.receipt === "sending") state.receipt = "";
        paintThread();
        paint();
        return;
      }
      inFlight = entry;
      state.receipt = "sending";
      paintThread();
      paint();
      var sending = entry.images || [];
      var body = Object.assign({}, entry.body, { clientId: entry.key });
      if (sending.length) body.images = sending.map(function (image) { return { mediaType: image.mediaType, data: image.data }; });
      var controller = typeof AbortController === "function" ? new AbortController() : null;
      var timer = setTimeout(function () { if (controller) controller.abort(); }, ${NOTE_SEND_TIMEOUT_MS});
      var init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
      if (controller) init.signal = controller.signal;
      authed("/api/send", init, true)
        .then(function (response) { return response.json().then(function (data) { return { ok: response.ok, status: response.status, data: data }; }); })
        .then(function (result) {
          clearTimeout(timer);
          inFlight = null;
          if (result.data.staleDecision === true) {
            staleDecision(entry, result.data.error);
            save();
            paint();
            return;
          }
          if (entry.decisionNote && !result.data.decisionStatus && result.status >= 400 && result.status < 500) {
            decisionReceipt(entry, { id: entry.key, decisionStatus: "refused" });
            save();
            paint();
            pump();
            return;
          }
          if (result.data.decisionStatus) {
            decisionReceipt(entry, result.data);
            save();
            paint();
            watch();
            pump();
            return;
          }
          // The server's reason is Flyd's to read: he sees one plain line and the note stays to send again.
          if (!result.ok) throw new Error("Not delivered. Try again.");
          // Accepted is accepted: a receipt without an id still never sends the note again.
          entry.id = typeof result.data.id === "string" && result.data.id ? result.data.id : entry.key;
          state.receipt = unsent().length ? "sending" : "sent";
          // Accepted while still routing: the note is kept whole until Core says where it went, in case it must go again.
          if (entry.id.indexOf("pending:") === 0) {
            state.error = "";
            if (entry.decisionNote) decisionReceipt(entry, { decisionStatus: "pending" });
          }
          else settle(entry, result.data);
          if (!sharedThreadKey || entry.id.indexOf("pending:") !== 0) notify(entry, true);
          save();
          paint();
          watch();
          pump();
        })
        .catch(function () {
          clearTimeout(timer);
          inFlight = null;
          // Kept in the thread, marked, with Try again: he never has to type it twice.
          entry.failed = true;
          state.receipt = "";
          state.error = "Not delivered. Try again.";
          save();
          paint();
        });
    }
    input.addEventListener("input", function () { state.text = input.value; state.error = ""; save(); paint(); });
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var text = input.value.trim() || (state.attachmentRetry && images.length ? "Picture for my earlier answer." : "");
      if (send.disabled) return;
      // The box already emptied as it went; something typed since stays.
      deliver(text);
    });
    // One field: his pasted images over his words, Send inside it on the same row.
    var field = el("div", "art-chat-field");
    var row = el("div", "art-chat-row");
    row.appendChild(input);
    row.appendChild(send);
    field.appendChild(thumbs);
    field.appendChild(row);
    field.appendChild(commands);
    // He replies on the card itself: Reply opens this card's own box in place, and what he sends goes
    // where this card's answers always go. The message box under the conversation stays for general talk.
    field.hidden = true;
    function closeHere() {
      field.hidden = true;
      reply.hidden = false;
    }
    function replyHere(prefill) {
      field.hidden = false;
      reply.hidden = true;
      if (prefill && input.value.indexOf(prefill) === -1) { input.value = prefill + input.value.replace(/^\s+/, ""); state.text = input.value; save(); }
      paint();
      try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); }
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (_) {}
      try { field.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {}
    }
    function restoreDraft(entry) {
      if ((input.value || images.length) && input.value !== entry.text) {
        state.error = "Clear your current draft before using this one.";
        replyHere("");
        return;
      }
      var kept = staleReplyImages.get(entry.key);
      var recovered = (kept || []).filter(function (image) {
        return !images.some(function (attached) { return attached.url === image.url; });
      });
      if (images.length + recovered.length > 4) {
        state.error = "Remove some pictures from the current draft to use these.";
        replyHere("");
        return;
      }
      input.value = entry.text;
      state.text = entry.text;
      if (entry.reportId === target.expectedReportId &&
          (entry.briefRevision ?? null) === (target.expectedBriefRevision ?? null)) state.staleDecision = entry.staleDecision;
      images = images.concat(recovered);
      state.error = entry.staleImageCount && !kept ? "Paste the original pictures again to include them." : "";
      paintImages();
      save();
      replyHere("");
      if (state.staleDecision) input.select();
    }
    // Escape on an empty box folds it back to Reply; anything typed stays put.
    input.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !input.value.trim() && !images.length) { event.preventDefault(); closeHere(); try { reply.focus(); } catch (_) {} }
    });
    var reply = el("button", "art-chat-reply", "Reply");
    reply.type = "button";
    reply.addEventListener("click", function () { replyHere(""); });
    form.appendChild(thread);
    form.appendChild(field);
    form.appendChild(reply);
    form.appendChild(receipt);
    var review = el("button", "art-chat-reply", "Review current decision");
    review.type = "button";
    review.hidden = true;
    review.addEventListener("click", function () { if (chat.reviewDecision) chat.reviewDecision(); });
    if (sharedThreadKey) form.appendChild(review);
    // A picture he is replying about goes into this card's box with his words.
    function attachHere(src) {
      if (!src || images.length >= 4 || images.some(function (one) { return one.from === src; })) return;
      fetch(src).then(function (response) { return response.ok ? response.blob() : null; }).then(function (blob) {
        if (!blob || ["image/png", "image/jpeg", "image/gif", "image/webp"].indexOf(blob.type) === -1 || blob.size > ${MAX_IMAGE_BYTES}) return;
        var reader = new FileReader();
        reader.onload = function () {
          if (images.length >= 4) return;
          var url = String(reader.result);
          images.push({ url: url, mediaType: blob.type, data: url.slice(url.indexOf(",") + 1), from: src });
          paintImages();
          paint();
        };
        reader.readAsDataURL(blob);
      }).catch(function () {});
    }
    // A reply about one picture: this card's box opens, names the picture and attaches it
    // (when this card takes pictures). Nothing is sent until he does.
    function quote(label, src) {
      replyHere(label ? 'On "' + label + '": ' : "");
      if (takesImages && src) attachHere(src);
    }
    var chat = { waitingForDecision: waitingForDecision, form: form, state: state, deliver: deliver, save: save, target: target, watch: watch, quote: quote, reply: replyHere, restoreDraft: restoreDraft, onPaint: null };
    paintThread();
    paint();
    watch();
    return chat;
  }
  // The answer a choice button sent on this page, by card key, while it is on its way: every
  // button for that card steps back at once, and nothing about it outlives the page.
  var choicePending = {};
  // How an answer reads on its button; the button still sends the answer itself.
  function choiceLabel(labels, choice) {
    return labels && typeof labels[choice] === "string" ? labels[choice] : choice;
  }
  // A choice button sends its words exactly as if he had typed them, through the card's own chat.
  function askedOf(decision) {
    return [decision.questionIdentity || decision.question || ""].concat(decision.choices || []).join("\\n");
  }
  function pickedFor(state, decision) {
    return state.picked && state.pickedFor === askedOf(decision) ? state.picked : "";
  }
  function pickChoice(chat, key, decision, choice, onChange) {
    if (pickedFor(chat.state, decision) || choicePending[key]) return;
    choicePending[key] = choice;
    chat.deliver(choice, function (sent) {
      delete choicePending[key];
      if (sent) { chat.state.picked = choice; chat.state.pickedFor = askedOf(decision); }
      chat.save();
      if (onChange) onChange();
    });
    if (onChange) onChange();
  }
  // One of several questions, as its own card: the question, its answers one tap each (the
  // recommended one first), and a line for his own words. Each answer names its question.
  function questionCard(chat, key, decision, one) {
    var item = el("li", "art-decision");
    item.appendChild(el("p", "art-decision-q", one.question));
    if (one.done) {
      item.appendChild(el("p", "art-decision-a art-decision-done", one.done));
      item.classList.add("art-decision--done");
      return item;
    }
    if (one.note && one.recommended) item.appendChild(el("p", "art-decision-rec", one.note));
    var asked = (decision.questionIdentity || decision.question || "") + "\\n" + one.question;
    var pendingKey = key + "\\n" + asked;
    if (!chat.state.answers || typeof chat.state.answers !== "object") chat.state.answers = {};
    function answer(text) {
      if (chat.state.answers[asked] || choicePending[pendingKey]) return;
      choicePending[pendingKey] = text;
      chat.deliver('On "' + one.question + '": ' + text, function (sent) {
        delete choicePending[pendingKey];
        if (sent) chat.state.answers[asked] = text;
        chat.save();
        paint();
      });
      paint();
    }
    var ordered = choicesInOrder(one.options || [], one.recommended);
    var picks = el("div", "choices");
    picks.setAttribute("role", "group");
    picks.setAttribute("aria-label", one.question);
    var buttons = ordered.map(function (choice) {
      var button = el("button", "choice-pick" + (choice === one.recommended ? " primary" : ""));
      button.type = "button";
      button.appendChild(el("span", "", choiceLabel(decision.labels, choice)));
      if (choice === one.recommended) button.appendChild(el("small", "", "recommended"));
      button.addEventListener("click", function () { answer(choice); });
      picks.appendChild(button);
      return button;
    });
    if (buttons.length) item.appendChild(picks);
    var own = el("form", "art-decision-own");
    var words = el("input", "art-decision-input");
    words.type = "text";
    words.maxLength = 1000;
    words.placeholder = buttons.length ? "Or say something else…" : "Your answer…";
    words.setAttribute("aria-label", "Your answer: " + one.question);
    var go = el("button", "art-chat-send", "Send");
    go.type = "submit";
    own.appendChild(words);
    own.appendChild(go);
    own.addEventListener("submit", function (event) {
      event.preventDefault();
      var text = words.value.trim();
      if (!text) return;
      words.value = "";
      answer(text);
    });
    item.appendChild(own);
    var sent = el("p", "art-decision-sent");
    sent.setAttribute("role", "status");
    item.appendChild(sent);
    // Once answered, this card's buttons and words are done; the other questions stay open.
    function paint() {
      var chosen = chat.state.answers[asked] || choicePending[pendingKey] || "";
      buttons.forEach(function (button, index) {
        button.setAttribute("aria-pressed", String(chosen === ordered[index]));
        button.disabled = !!chosen || chat.waitingForDecision();
      });
      words.disabled = !!chosen || chat.waitingForDecision();
      go.disabled = words.disabled;
      own.hidden = !!chosen && ordered.indexOf(chosen) !== -1;
      sent.textContent = chat.state.answers[asked] ? (ordered.indexOf(chosen) === -1 ? "Sent: " + chosen : "Sent") : choicePending[pendingKey] ? "Sending…" : "";
      item.classList.toggle("art-decision--answered", !!chat.state.answers[asked]);
    }
    paint();
    return item;
  }
  // The recommended answer first.
  function choicesInOrder(choices, recommended) {
    var list = (choices || []).slice();
    var at = recommended ? list.indexOf(recommended) : -1;
    if (at > 0) list.unshift(list.splice(at, 1)[0]);
    return list;
  }
  // Where his words about a scene go: its decision, the reply that asked, or the thing itself.
  function askTarget(box) {
    var decision = box.decision;
    var link = box.open || (box.links || []).find(function (one) { return !one.closed; });
    var about = { title: box.title };
    if (box.task) about.task = box.task;
    if (link) about.url = link.url;
    return !decision ? { about: about } : decision.replyTo ? { session: drawnFrom, replyTo: decision.replyTo, questionText: decision.question } : { decision: decision.decisionId || decision.task, decisionTask: decision.task, questionText: decision.question, jobTitle: box.title, session: drawnFrom };
  }
  function askLabel(decision) {
    return decision && ((decision.choices && decision.choices.length) || decision.steps) ? "Or say something else…" : decision ? "Your answer…" : "Say something about this…";
  }
  // A scene's foot: a question's options, one tap each, then the chat box.
  // \`given\` is a chat the caller already holds for this card, so its other buttons share it.
  function sceneAsk(box, key, given) {
    var wrap = el("div", "scene-ask");
    wrap.dataset.key = key;
    var decision = box.decision;
    var target = given ? given.target : askTarget(box);
    var chat = given || artefactChat(key, target, askLabel(decision), decision && decision.question ? key + ":" + decision.question : "");
    // A hold that puts two (or three) decisions to him says each one in its own plain line, with what
    // he can pick and what the work recommends, and what a landed change has already answered.
    // Several numbered questions: one card each, with its own answers to tap and its own words, and
    // each answer goes back naming the question it answers. What a landed change answered says so.
    var several = !!(decision && decision.decisions && decision.decisions.length > 1);
    if (several) {
      var askList = el("ol", "art-decisions");
      decision.decisions.forEach(function (one) {
        askList.appendChild(questionCard(chat, key, decision, one));
      });
      wrap.appendChild(askList);
    }
    if (decision && (chat.state.followUpRequired || chat.state.followUp)) {
      chat.form.hidden = true;
      wrap.appendChild(el("p", "decision-followup-intro", "What did you like, and what should change for the next round?"));
      var followTarget = chat.state.followUpRequired || decision.decisionId || decision.task;
      var liked = el("div", "choices");
      liked.setAttribute("role", "group");
      liked.setAttribute("aria-label", "Which options did you like?");
      var selected = {};
      (chat.state.followUp && chat.state.followUp.options || decision.choices || []).concat(["None"]).forEach(function (option) {
        var button = el("button", "choice-pick", option); button.type = "button";
        button.addEventListener("click", function () { selected[option] = !selected[option]; button.setAttribute("aria-pressed", String(!!selected[option])); });
        liked.appendChild(button);
      });
      var changes = el("div", "choices");
      changes.setAttribute("role", "group");
      changes.setAttribute("aria-label", "What should change?");
      var chosenChange = "";
      ["Bolder", "Simpler", "Closer to the reference"].forEach(function (option) {
        var button = el("button", "choice-pick", option); button.type = "button";
        button.addEventListener("click", function () { chosenChange = option; changes.querySelectorAll("button").forEach(function (candidate) { candidate.setAttribute("aria-pressed", String(candidate === button)); }); });
        changes.appendChild(button);
      });
      function sendFollowUp(own) {
        var likedOptions = Object.keys(selected).filter(function (option) { return selected[option]; });
        var text = "Liked: " + (likedOptions.length ? likedOptions.join(", ") : "None") + "\\nChange: " + (own || chosenChange || "No change specified");
        chat.state.followUp = true;
        target.decision = followTarget;
        target.decisionTask = decision.task;
        chat.deliver(text, function () { chat.state.followUp = null; chat.save(); });
      }
      // Anything else he wants changed is said in the message box, under this round's chip.
      var other = el("button", "choice-pick", "Something else…"); other.type = "button";
      other.addEventListener("click", function () { replyTo(decision.question || "The next round", sendFollowUp); });
      var send = el("button", "art-chat-send", "Send"); send.type = "button";
      send.addEventListener("click", function () { sendFollowUp(""); });
      wrap.appendChild(liked); wrap.appendChild(changes); wrap.appendChild(other); wrap.appendChild(send);
      return wrap;
    }
    if (decision && decision.steps && decision.steps.length) {
      // Several questions: one at a time, a tap moves on, and the answers go together from the last step.
      if (!chat.state.steps) chat.state.steps = { at: 0, answers: [] };
      chat.state.steps.sending = false;
      var steps = stepper(decision.steps, chat.state.steps, { option: "choice-pick", input: "art-chat-input", next: "art-chat-send" }, chat.save, function (text) {
        chat.deliver(text, function (sent) { if (sent) chat.state.steps.sent = true; });
      });
      // Redrawn only when sending starts or ends, so a half-typed answer stays put.
      chat.onPaint = function () {
        var sending = chat.state.receipt === "sending" || chat.waitingForDecision();
        if (sending === !!chat.state.steps.sending && !(chat.state.steps.sent && steps.el.querySelector(".step-send"))) return;
        chat.state.steps.sending = sending;
        steps.draw();
      };
      wrap.appendChild(steps.el);
      // Each question takes his own words; the box below only says where the answers are.
      chat.form.classList.add("art-chat--receipt");
    } else if (!several && decision && decision.choices.length) {
      var choices = el("div", "choices");
      choices.setAttribute("role", "group");
      choices.setAttribute("aria-label", "Options");
      var ordered = choicesInOrder(decision.choices, decision.recommended);
      var buttons = ordered.map(function (choice) {
        var button = el("button", "choice-pick" + (choice === decision.recommended ? " primary" : ""));
        button.type = "button";
        button.appendChild(el("span", "", choiceLabel(decision.labels, choice)));
        if (choice === decision.recommended) button.appendChild(el("small", "", "recommended"));
        button.addEventListener("click", function () { pickChoice(chat, key, decision, choice, chat.onPaint); });
        choices.appendChild(button);
        return button;
      });
      // Once he picks, the one he picked stays lit and every button is done: his answer is in the thread below.
      chat.onPaint = function () {
        var chosen = pickedFor(chat.state, decision) || choicePending[key] || "";
        buttons.forEach(function (button, index) {
          button.setAttribute("aria-pressed", String(chosen === ordered[index]));
          button.disabled = !!chosen || !!chat.state.staleDecision || chat.waitingForDecision();
        });
      };
      chat.onPaint();
      wrap.appendChild(choices);
    }
    wrap.appendChild(chat.form);
    return wrap;
  }

  // A "needs you" line in a reply is answerable where it stands: the answer goes
  // to firstmate as a note, like the answers to an artefact question.
  function wireAsks(root) {
    root.querySelectorAll(".status-card .sc-row[data-ask]").forEach(function (row) {
      var what = row.querySelector(".sc-what");
      if (!what || what.querySelector(".sc-ask")) return;
      var ask = row.dataset.ask || "";
      var key = "flyd-ask:" + ask;
      var form = el("form", "sc-ask");
      var input = el("textarea", "sc-ask-input");
      input.rows = 1;
      input.placeholder = "Answer…";
      input.setAttribute("aria-label", "Answer: " + ask);
      var send = el("button", "sc-ask-send", "Send");
      send.type = "submit";
      var receipt = el("span", "sc-ask-receipt");
      receipt.setAttribute("role", "status");
      receipt.setAttribute("aria-live", "polite");
      var settled = "";
      try { settled = sessionStorage.getItem(key) || ""; } catch (_) {}
      if (settled && settled.indexOf("Sent to firstmate") === 0) { receipt.textContent = settled; input.disabled = true; }
      function refresh() { send.disabled = input.disabled || !!receipt.textContent || !input.value.trim(); }
      refresh();
      input.addEventListener("input", refresh);
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (send.disabled || !input.value.trim()) return;
        send.disabled = true;
        receipt.textContent = "Sending…";
        authed("/api/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session: current, text: 'On "' + ask + '": ' + input.value.trim() }) }, true)
          .then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.data.error || "not delivered");
            receipt.textContent = "Sent to firstmate.";
            input.disabled = true;
            try { sessionStorage.setItem(key, receipt.textContent); } catch (_) {}
          })
          .catch(function (error) { receipt.textContent = error.message || "Not delivered; try again."; refresh(); });
      });
      form.appendChild(input);
      form.appendChild(send);
      form.appendChild(receipt);
      what.appendChild(form);
    });
  }

`;

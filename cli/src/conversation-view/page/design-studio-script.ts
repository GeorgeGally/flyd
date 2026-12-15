export const DESIGN_STUDIO_SCRIPT = `

(function () {
  "use strict";
  // Flyd owns this review surface. It renders ONLY server-authenticated PNGs.
  // Feedback goes through the current Objective decision, not an external board.
  var states = new Map();
  var openStudio = null;

  function node(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function button(label, className, onClick) {
    var el = node("button", className, label);
    el.type = "button";
    el.addEventListener("click", onClick);
    return el;
  }
  function token() {
    var existing = document.body.dataset.sendToken;
    if (existing) return Promise.resolve(existing);
    return fetch("/api/token", { cache: "no-store", credentials: "same-origin" })
      .then(function (response) { if (!response.ok) throw Error("Flyd is not connected"); return response.json(); })
      .then(function (answer) { if (!answer.token) throw Error("Flyd is not connected"); return answer.token; });
  }
  function authed(path, options) {
    return token().then(function (t) {
      var o = options || {};
      var headers = Object.assign({}, o.headers || {}, { "x-flyd-view-token": t });
      return fetch(path, Object.assign({ cache: "no-store", credentials: "same-origin" }, o, { headers: headers }));
    });
  }
  function liveReview(choice) {
    return authed("/api/design-review?session=" + encodeURIComponent(choice.session) +
      "&objectiveId=" + encodeURIComponent(choice.objectiveId)).then(function (response) {
        if (!response.ok) throw Error("This design decision is no longer available.");
        return response.json();
      }).then(function (review) {
        if (review.schema !== "flyd.design-review.v1" ||
            review.objectiveId !== choice.objectiveId ||
            review.reportId !== choice.expectedReportId ||
            (choice.expectedBriefRevision !== undefined &&
             review.briefRevision !== choice.expectedBriefRevision) ||
            !/^[a-f0-9]{64}$/.test(review.manifestDigest || "") ||
            !Array.isArray(review.variants) || review.variants.length < 1 ||
            review.variants.length > 3) throw Error("This decision has changed. Read Flyd's current answer.");
        return review;
      });
  }
  function choiceKey(choice) {
    return [choice.session, choice.objectiveId, choice.expectedReportId,
      choice.expectedBriefRevision === undefined ? "" : choice.expectedBriefRevision].join(":");
  }
  function stateFor(choice) {
    var key = choiceKey(choice);
    var state = states.get(key);
    if (state) return state;
    state = {
      key: key, choice: choice, urls: new Map(), notes: [], selected: 0,
      device: "desktop", compare: false, draft: "", sent: false,
      sending: false, submissionId: crypto.randomUUID(), card: null
    };
    states.set(key, state);
    return state;
  }
  function release(state) {
    state.urls.forEach(function (url) { URL.revokeObjectURL(url); });
    state.urls.clear();
    if (openStudio && openStudio.state === state) openStudio.close();
    states.delete(state.key);
  }
  if (typeof MutationObserver === "function") {
    new MutationObserver(function () {
      states.forEach(function (state) {
        if (state.card && !state.card.isConnected) release(state);
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener("pagehide", function () {
    states.forEach(release);
  });

  function imageUrl(state, review, version, device) {
    var source = version[device];
    if (!source || typeof source.artifactId !== "string" ||
        !Number.isSafeInteger(source.bytes) || source.bytes < 8 ||
        source.bytes > 40000000) return Promise.resolve("");
    var id = review.manifestDigest + ":" + source.artifactId;
    if (state.urls.has(id)) return Promise.resolve(state.urls.get(id));
    var path = "/api/design-artifact?session=" + encodeURIComponent(state.choice.session) +
      "&runId=" + encodeURIComponent(review.runId) +
      "&artifactId=" + encodeURIComponent(source.artifactId);
    return authed(path).then(function (response) {
      if (!response.ok || (response.headers.get("content-type") || "").split(";")[0] !== "image/png")
        throw Error("The original screenshot is unavailable.");
      return response.blob();
    }).then(function (blob) {
      if (blob.size !== source.bytes || blob.type !== "image/png")
        throw Error("This screenshot no longer matches the evidence.");
      if (!state.card || !state.card.isConnected) return "";
      var url = URL.createObjectURL(blob);
      if (state.urls.has(id)) { URL.revokeObjectURL(url); return state.urls.get(id); }
      state.urls.set(id, url);
      return url;
    });
  }
  function selectedVersion(state, review) {
    return review.variants[state.selected] || review.variants[0];
  }
  function quality(version) {
    return version.quality === "pass" ? "Verified checks" :
      version.quality === "findings" ? "Findings to resolve" : "Checks unverified";
  }
  function pinText(note) {
    return "V" + note.version + " / " + note.device + " / " +
      note.x + "% across, " + note.y + "% down: " + note.text;
  }
  function draftText(state) {
    return state.notes.map(function (n) { return "- " + pinText(n); }).join("\\n");
  }
  function outgoing(state, review, kind) {
    var version = selectedVersion(state, review);
    var intro = kind === "pick"
      ? (review.canBuild
        ? "I choose V" + version.version + " (" + version.name + "). Build this version in the authorized project."
        : "I prefer V" + version.version + " (" + version.name + "). Do not build without an authorized project.")
      : "Please refine V" + version.version + " (" + version.name + ") in another visual round.";
    var lines = [intro];
    if (state.notes.length) lines.push("Pinned visual feedback:\\n" + draftText(state));
    if (state.draft.trim()) lines.push("Additional notes:\\n" + state.draft.trim());
    return lines.join("\\n\\n");
  }
  function present(state, review) {
    if (openStudio) openStudio.close();
    var previousFocus = document.activeElement;
    var shade = node("div", "flyd-design-shade");
    var dialog = node("section", "flyd-design-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", "Flyd visual design review");
    shade.appendChild(dialog);
    document.body.appendChild(shade);
    var disposed = false;
    function close() {
      if (disposed) return;
      disposed = true;
      document.removeEventListener("keydown", keys, true);
      shade.remove();
      if (openStudio && openStudio.close === close) openStudio = null;
      if (previousFocus && previousFocus.isConnected && previousFocus.focus) previousFocus.focus();
    }
    openStudio = { state: state, close: close };
    shade.addEventListener("mousedown", function (event) { if (event.target === shade) close(); });
    function keys(event) {
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key === "Tab") {
        var active = Array.prototype.filter.call(dialog.querySelectorAll("button:not(:disabled), textarea:not(:disabled)"),
          function (el) { return !!el.getClientRects().length; });
        if (!active.length) return;
        var first = active[0], last = active[active.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
      if (event.target.closest && event.target.closest("textarea, input, [contenteditable]")) return;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        state.selected = (state.selected + review.variants.length +
          (event.key === "ArrowRight" ? 1 : -1)) % review.variants.length;
        state.compare = false;
        draw();
      }
    }
    document.addEventListener("keydown", keys, true);

    var top = node("header", "flyd-design-head");
    var label = node("div", "");
    label.appendChild(node("h2", "", review.title || "Visual directions"));
    top.appendChild(label);
    top.appendChild(button("Close", "flyd-design-close", close));
    dialog.appendChild(top);
    var toolbar = node("div", "flyd-design-toolbar");
    var stage = node("div", "flyd-design-stage");
    var foot = node("footer", "flyd-design-footer");
    dialog.appendChild(toolbar);
    dialog.appendChild(stage);
    dialog.appendChild(foot);
    var alert = node("p", "flyd-design-notice");
    alert.setAttribute("role", "status");
    function say(message) { alert.textContent = message; }
    var entry = null;
    function drawToolbar() {
      toolbar.replaceChildren();
      var versions = node("div", "flyd-design-tabs");
      review.variants.forEach(function (v, index) {
        var chosen = button("V" + v.version + " · " + v.name, "flyd-design-tab", function () {
          state.selected = index; state.compare = false; draw();
        });
        chosen.setAttribute("aria-pressed", String(!state.compare && state.selected === index));
        versions.appendChild(chosen);
      });
      toolbar.appendChild(versions);
      var display = node("div", "flyd-design-tabs");
      ["desktop", "phone"].forEach(function (size) {
        var sw = button(size === "phone" ? "Phone" : "Desktop", "flyd-design-tab", function () {
          state.device = size; draw();
        });
        sw.setAttribute("aria-pressed", String(state.device === size));
        display.appendChild(sw);
      });
      var compare = button(state.compare ? "Inspect" : "Compare", "flyd-design-tab", function () {
        state.compare = !state.compare; draw();
      });
      compare.setAttribute("aria-pressed", String(state.compare));
      display.appendChild(compare);
      toolbar.appendChild(display);
    }
    function picture(v, editable) {
      var holder = node("div", "flyd-design-viewport");
      var info = node("div", "flyd-design-viewport-label");
      info.appendChild(node("strong", "", "V" + v.version + " · " + v.name));
      info.appendChild(node("span", "", quality(v)));
      holder.appendChild(info);
      var photo = node("div", "flyd-design-photo");
      holder.appendChild(photo);
      var img = document.createElement("img");
      img.alt = "source-verified " + state.device + " screenshot of V" + v.version;
      img.draggable = false;
      photo.appendChild(img);
      photo.appendChild(node("p", "flyd-design-loading", "Loading verified screenshot…"));
      var sourceDevice = state.device;
      imageUrl(state, review, v, sourceDevice).then(function (url) {
        if (!holder.isConnected) return;
        photo.querySelector(".flyd-design-loading").remove();
        if (!url) {
          photo.appendChild(node("p", "flyd-design-empty", "This viewport was not captured."));
          img.remove();
          return;
        }
        img.src = url;
        if (editable) {
          img.classList.add("flyd-design-pin-source");
          img.title = "Click the screenshot or press Enter to place a note.";
          img.tabIndex = 0;
          img.setAttribute("role", "button");
          img.setAttribute("aria-label", "Pin feedback on V" + v.version + " " + sourceDevice + " screenshot");
          function placePin(x, y) {
            entry = { version: v.version, device: sourceDevice, x: x, y: y };
            drawNotes();
            var field = foot.querySelector(".flyd-design-pin-draft");
            if (field) field.focus();
          }
          img.addEventListener("keydown", function (event) {
            if ((event.key === "Enter" || event.key === " ") && !state.sent && !state.sending) {
              event.preventDefault(); placePin(50, 50);
            }
          });
          img.addEventListener("click", function (event) {
            if (state.sent || state.sending) return;
            var r = img.getBoundingClientRect();
            if (!r.width || !r.height) return;
            var x = Math.round(100 * Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)));
            var y = Math.round(100 * Math.max(0, Math.min(1, (event.clientY - r.top) / r.height)));
            placePin(x, y);
          });
        }
        state.notes.filter(function (note) {
          return note.version === v.version && note.device === sourceDevice;
        }).forEach(function (note, i) {
          var pin = node("span", "flyd-design-pin", String(i + 1));
          pin.style.left = note.x + "%"; pin.style.top = note.y + "%";
          pin.setAttribute("title", note.text);
          photo.appendChild(pin);
        });
      }).catch(function () {
        if (!photo.isConnected) return;
        photo.querySelector(".flyd-design-loading").textContent = "Screenshot no longer available.";
      });
      if (editable) {
        holder.appendChild(node("p", "flyd-design-hint",
          "Click any detail in the screenshot to attach a precise note."));
      }
      return holder;
    }
    function drawNotes() {
      var noteZone = foot.querySelector(".flyd-design-feedback");
      if (!noteZone) return;
      noteZone.replaceChildren();
      var pending = node("div", "flyd-design-pin-entry");
      if (entry) {
        pending.appendChild(node("span", "", "V" + entry.version + " · " + entry.device +
          " · " + entry.x + "% × " + entry.y + "%"));
        var field = node("textarea", "flyd-design-pin-draft");
        field.rows = 2; field.maxLength = 600;
        field.placeholder = "What should change here?";
        field.setAttribute("aria-label", "Note pinned to screenshot");
        pending.appendChild(field);
        pending.appendChild(button("Add pin", "flyd-design-pin-add", function () {
          var text = field.value.trim();
          if (!text) { field.focus(); return; }
          if (state.notes.length >= 12) { say("This review can contain at most 12 pins."); return; }
          state.notes.push(Object.assign({}, entry, { text: text }));
          entry = null; draw();
        }));
        pending.appendChild(button("Cancel", "flyd-design-pin-cancel", function () {
          entry = null; drawNotes();
        }));
      }
      noteZone.appendChild(pending);
      var list = node("ol", "flyd-design-notes");
      state.notes.forEach(function (note, at) {
        var li = node("li", "", pinText(note));
        li.appendChild(button("Remove", "flyd-design-remove", function () {
          state.notes.splice(at, 1); draw();
        }));
        list.appendChild(li);
      });
      noteZone.appendChild(list);
      var free = node("textarea", "flyd-design-free");
      free.rows = 2;
      free.maxLength = 3000;
      free.placeholder = "Or describe a change without pinning it…";
      free.setAttribute("aria-label", "Additional feedback");
      free.value = state.draft;
      free.addEventListener("input", function () { state.draft = free.value; });
      noteZone.appendChild(free);
    }
    function send(kind) {
      if (state.sent || state.sending || entry) {
        if (entry) say("Add or cancel the current pin before sending."); return;
      }
      if (kind === "revise" && !state.notes.length && !state.draft.trim()) {
        say("Add a pin or describe what you want to change."); return;
      }
      if (state.notes.reduce(function (sum, note) { return sum + note.text.length; }, state.draft.trim().length) > 3500) {
        say("Shorten the annotations to 3,500 characters before sending."); return;
      }
      state.sending = true; drawButtons(); say("Checking that this is still the current decision…");
      liveReview(state.choice).then(function (latest) {
        if (latest.runId !== review.runId || latest.manifestDigest !== review.manifestDigest ||
            latest.labRound !== review.labRound) throw Error("The versions changed. Reopen the current review.");
        var body = {
          session: state.choice.session,
          objectiveId: state.choice.objectiveId,
          reportId: state.choice.expectedReportId,
          briefRevision: state.choice.expectedBriefRevision || 0,
          runId: review.runId, manifestDigest: review.manifestDigest,
          labRound: review.labRound, submissionId: state.submissionId,
          kind: kind, version: selectedVersion(state, review).version,
          notes: state.notes.map(function (note) {
            return { version: note.version, device: note.device,
              x: note.x, y: note.y, text: note.text };
          }),
          draft: state.draft.trim()
        };
        return authed("/api/design-feedback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        });
      }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (answer) {
          if (!response.ok) throw Error(answer.error || "Flyd could not accept that decision.");
          return answer;
        });
      }).then(function (answer) {
        state.sent = answer.status !== "failed";
        if (answer.status === "failed") state.submissionId = crypto.randomUUID();
        say(answer.status === "accepted"
          ? "Flyd recorded your notes. The next design round is awaiting continuation."
          : (answer.message || "Flyd recorded the design decision."));
        drawButtons();
      }).catch(function (error) {
        say(error.message || "The decision could not be delivered.");
      }).finally(function () {
        state.sending = false; drawButtons();
      });
    }
    function drawButtons() {
      var choose = foot.querySelector(".flyd-design-choose");
      var revise = foot.querySelector(".flyd-design-revise");
      if (choose) choose.disabled = state.sending || state.sent || !!entry;
      if (revise) revise.disabled = state.sending || state.sent || !!entry;
    }
    function draw() {
      drawToolbar();
      stage.replaceChildren();
      if (state.compare) {
        stage.classList.add("flyd-design-comparison");
        review.variants.forEach(function (v, index) {
          var p = picture(v, false);
          p.addEventListener("click", function () { state.selected = index; state.compare = false; draw(); });
          stage.appendChild(p);
        });
      } else {
        stage.classList.remove("flyd-design-comparison");
        stage.appendChild(picture(selectedVersion(state, review), true));
      }
      foot.replaceChildren();
      var feedback = node("section", "flyd-design-feedback");
      feedback.setAttribute("aria-label", "Pinned feedback");
      foot.appendChild(feedback);
      var actions = node("div", "flyd-design-actions");
      actions.appendChild(button("Request another round", "flyd-design-revise", function () { send("revise"); }));
      actions.appendChild(button(review.canBuild ? "Build V" + selectedVersion(state, review).version :
        "Choose V" + selectedVersion(state, review).version, "flyd-design-choose", function () { send("pick"); }));
      actions.appendChild(alert);
      foot.appendChild(actions);
      drawNotes();
      drawButtons();
    }
    draw();
    var initial = dialog.querySelector(".flyd-design-close");
    if (initial) initial.focus();
  }

  window.flydAttachDesignStudio = function (card, choice) {
    if (!choice || !choice.designReview || !choice.session ||
        choice.designReview.objectiveId !== choice.objectiveId ||
        !choice.expectedReportId || !card) return;
    var state = stateFor(choice);
    state.card = card;
    var block = node("section", "flyd-design-inline");
    block.setAttribute("aria-label", "Source-backed visual review");
    var status = node("p", "flyd-design-inline-status", "Loading visual evidence…");
    block.appendChild(status);
    // Keep this next to the question, not in another app or a new browser tab.
    var open = button("Review designs", "flyd-design-open", function () {
      liveReview(choice).then(function (fresh) {
        if (!card.isConnected) return;
        state.review = fresh;
        present(state, fresh);
      }).catch(function (error) { status.textContent = error.message || "Review unavailable."; });
    });
    open.disabled = true;
    block.appendChild(open);
    card.insertBefore(block, card.children[1] || null);
    liveReview(choice).then(function (review) {
      if (!card.isConnected) return;
      state.review = review;
      status.textContent = review.state === "reviewable" ? "Real design alternatives · checks passed" :
        "Real design alternatives · quality not fully verified";
      var grid = node("div", "flyd-design-inline-grid");
      var pictures = [];
      review.variants.forEach(function (v) {
        var item = node("div", "flyd-design-inline-item");
        var image = document.createElement("img");
        image.alt = "V" + v.version + " · " + v.name;
        image.loading = "lazy";
        item.appendChild(image);
        item.appendChild(node("small", "", "V" + v.version + " · " + v.name));
        grid.appendChild(item);
        pictures.push(imageUrl(state, review, v, "desktop").then(function (url) {
          if (url && item.isConnected) image.src = url;
          return Boolean(url);
        }).catch(function () { item.appendChild(node("small", "", "Preview unavailable")); return false; }));
      });
      // The plain reply controls stay until every screenshot is really on screen.
      Promise.all(pictures).then(function (shown) {
        if (shown.every(Boolean) && card.isConnected) card.classList.add("design-loaded");
      });
      block.insertBefore(grid, open);
      open.disabled = false;
      open.textContent = "Compare, annotate and decide";
    }).catch(function (error) {
      if (card.isConnected) status.textContent = error.message || "Review unavailable.";
    });
  };
})();

`;

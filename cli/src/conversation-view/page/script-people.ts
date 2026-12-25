/**
 * The People tab beside the chat: who Flyd can name from what it already holds, and for one person
 * what it holds about them. A reference to read, opened on purpose. It never speaks: the two buttons
 * that ask or correct only put words in the message box for George to send. Each person says where
 * they were found; someone known only from his email is marked unconfirmed until he keeps them.
 * Every name and note is drawn with textContent. Borrows VIEW_TOKEN, showTab, orgEl, orgBar, orgTree, input,
 * grow and composer from the page's closure.
 */
export const PEOPLE_SCRIPT = `
  var peopleHome = document.getElementById("people-home");
  var peopleSearch = document.getElementById("people-search");
  var peopleEmpty = document.getElementById("people-empty");
  var peopleList = document.getElementById("people-list");
  var peopleUnsure = document.getElementById("people-unsure");
  var peopleFoot = document.getElementById("people-foot");
  var personEl = document.getElementById("person");
  var peopleData = null;
  var peopleSelected = null;
  var peopleNaming = false;
  var peopleTyped = "";
  // Only the newest read or correction may redraw.
  var peopleSeq = 0;
  var peopleDocsHeld = {};
  function pNode(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function pButton(cls, text, run) {
    var button = pNode("button", cls, text);
    button.type = "button";
    button.addEventListener("click", run);
    return button;
  }
  function pDay(day) {
    var date = new Date(day + "T00:00:00");
    if (isNaN(date.getTime())) return day;
    return date.toLocaleDateString(undefined, date.getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  }
  // Reads with the window's own view token: it never hands a read-only view the means to send.
  function peopleFetch(init, retried) {
    var token = VIEW_TOKEN && !retried ? Promise.resolve(VIEW_TOKEN) : fetch("/api/token").then(function (r) { return r.json(); }).then(function (d) { return d.token; });
    return token.then(function (value) {
      var headers = Object.assign({}, init.headers || {}, { "x-flyd-view-token": value });
      return fetch("/api/people", Object.assign({}, init, { headers: headers }));
    }).then(function (response) { return response.status === 403 && !retried ? peopleFetch(init, true) : response; });
  }
  function peopleFail(text) {
    var said = document.getElementById("person-said");
    if (!personEl.hidden && said) said.textContent = text; else peopleSay(text);
  }
  function peopleSay(text) {
    peopleEmpty.hidden = !text;
    peopleEmpty.textContent = text || "";
  }
  function peopleLoad() {
    var seq = ++peopleSeq;
    var why = "Couldn't read People just now. It will try again when you reopen this.";
    return peopleFetch({ method: "GET" })
      .then(function (response) {
        if (response.ok) return response.json();
        if (response.status !== 500) throw new Error("unavailable");
        return response.json().then(function (data) { why = data.error || why; throw new Error("unavailable"); });
      })
      .then(function (data) {
        if (seq !== peopleSeq) return;
        // An unchanged answer leaves the page, and anything half typed, as it is.
        if (JSON.stringify(data) !== JSON.stringify(peopleData)) { peopleData = data; if (!peopleNaming) peopleDraw(); }
      })
      .catch(function () {
        if (seq !== peopleSeq) return;
        // Old pages are not kept on screen: something on them may since have been withdrawn.
        peopleData = null; peopleSelected = null;
        personEl.hidden = true; peopleHome.hidden = false;
        peopleList.replaceChildren(); peopleUnsure.replaceChildren(); peopleFoot.replaceChildren();
        peopleSay(why);
      });
  }
  function peopleCorrect(change) {
    var seq = ++peopleSeq;
    return peopleFetch({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(change) })
      .then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.data.error || "Not saved");
        if (seq !== peopleSeq) return;
        peopleData = result.data; peopleNaming = false; peopleTyped = ""; peopleDraw();
      });
  }
  function peopleSaying(words) {
    // Words for George to send, never sent for him, and never over what he had already typed.
    input.value = input.value.trim() ? input.value.replace(/\\s+$/, "") + "\\n" + words : words;
    grow();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    if (window.matchMedia("(max-width: 760px)").matches) { orgEl.classList.remove("open"); orgBar.setAttribute("aria-expanded", "false"); }
  }
  function peopleOpenPerson(id) {
    peopleSelected = id; peopleNaming = false; peopleTyped = ""; peopleDraw();
    // Start at their name, whichever box is the one that scrolls at this width.
    orgEl.scrollTop = 0; orgTree.scrollTop = 0;
  }
  function peopleUnkept(person) { return !!person.email && !person.email.confirmed && person.from.length === 1; }
  function peopleFrom(person) {
    var from = (person.from || []).slice();
    if (!from.length) return "";
    var last = from.pop();
    var unsure = person.email && !person.email.confirmed;
    if (unsure && !from.length) return "From your email, not yet confirmed.";
    return "From " + (from.length ? from.join(", ") + " and " + last : last) + (unsure ? " (not yet confirmed)" : "") + ".";
  }
  function peopleMonth(month) {
    var date = new Date(month + "-01T00:00:00");
    return isNaN(date.getTime()) ? month : date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
  }
  function peopleRow(person) {
    var row = pButton("person-row", "", function () { peopleOpenPerson(person.id); });
    var who = pNode("span", "person-who");
    who.append(pNode("span", "person-name", person.name));
    if (person.relation) who.append(pNode("span", "person-how", person.relation));
    var open = person.openLoops.filter(function (loop) { return !loop.stale; }).length;
    var meta = peopleUnkept(person) ? "from email, unconfirmed"
      : [open ? open + " open" : "", person.lastEvidence ? "noted " + pDay(person.lastEvidence) : ""].filter(Boolean).join(" \\u00b7 ");
    row.append(who, pNode("span", "person-meta", meta));
    var item = pNode("li");
    item.append(row);
    return item;
  }
  function peopleDrawHome() {
    var query = peopleSearch.value.trim().toLowerCase();
    var people = peopleData.people.filter(function (person) {
      if (!query) return true;
      return [person.name, person.relation || ""].concat(person.aliases, person.projects.map(function (p) { return p.name; }), person.email ? person.email.addresses : []).join(" ").toLowerCase().indexOf(query) >= 0;
    });
    peopleList.replaceChildren.apply(peopleList, people.map(peopleRow));
    peopleSearch.hidden = peopleData.people.length < 6;
    peopleSay(!peopleData.people.length
      ? "Nobody on record yet. Flyd picks people up as you talk about them; there is nothing to fill in here."
      : !people.length ? "Nobody matches that." : "");
    peopleUnsure.replaceChildren.apply(peopleUnsure, query ? [] : peopleData.unresolved.map(function (item) {
      var box = pNode("div", "people-unsure");
      var could = item.candidates.map(function (c) { return c.name; }).concat(item.others ? ["someone you have hidden"] : []);
      box.append(pNode("p", "", (item.notes === 1 ? "One line says" : item.notes + " lines say") + " only \\u201c" + item.name + "\\u201d. That could be " + could.join(" or ")
        + (could.length > 1 ? ", so it is attached to nobody." : ", but a first name alone is not proof, so it is attached to nobody until you say.")));
      var acts = pNode("div", "person-acts");
      item.candidates.forEach(function (candidate) {
        acts.append(pButton("pbtn", "It means " + candidate.name, function () {
          peopleCorrect({ action: "alias", id: candidate.id, value: item.name }).catch(function (error) { peopleFail(error.message); });
        }));
      });
      box.append(acts);
      return box;
    }));
    peopleFoot.replaceChildren();
    if (peopleData.people.length) peopleFoot.append(pNode("span", "", "Read from your memory, your profile, your projects, letters in your documents and your email. "));
    peopleData.hidden.forEach(function (person) {
      peopleFoot.append(pNode("span", "", "Hidden: " + person.name + " "), pButton("plink", "Restore", function () {
        peopleCorrect({ action: "unhide", id: person.id }).catch(function (error) { peopleFail(error.message); });
      }), pNode("span", "", " "));
    });
    var wa = pNode("a", "plink", "WhatsApp connector");
    wa.href = "/whatsapp";
    // Coming back returns to People.
    wa.addEventListener("click", function () {
      var here = new URLSearchParams(window.location.search);
      here.set("open", "people");
      window.history.replaceState(null, "", window.location.pathname + "?" + here.toString());
    });
    peopleFoot.append(wa);
  }
  function peopleSection(title) {
    var section = pNode("section", "person-part");
    section.append(pNode("h3", "", title));
    return section;
  }
  // What their name turns up in George's own documents, read after the page is drawn.
  function peopleDocuments(id, slot) {
    var shown = "";
    function draw(found) {
      if (!found.documents.length && found.complete && !found.pdfsUnread) { slot.replaceChildren(); return; }
      var section = peopleSection("In your documents");
      var list = pNode("ul", "person-lines");
      found.documents.forEach(function (one) {
        var item = pNode("li");
        var from = (one.kind === "signed" ? "A letter they signed \\u00b7 " : "") + "~/Documents/" + one.source;
        item.append(pNode("blockquote", "person-quote", one.excerpt), pNode("span", "person-src", from));
        list.append(item);
      });
      section.append(list);
      if (!found.complete) section.append(pNode("p", "person-none", "Still reading your documents."));
      if (found.pdfsUnread) section.append(pNode("p", "person-none", found.pdfsUnread + " PDFs could not be read on this Mac."));
      slot.replaceChildren(section);
    }
    function show(found) {
      var next = JSON.stringify([found.documents, found.complete, found.pdfsUnread]);
      if (next !== shown) { shown = next; draw(found); }
    }
    function ask(fresh) {
      tokenFetch("/api/people?documents=" + encodeURIComponent(id) + (fresh ? "&fresh=1" : ""), { method: "GET" }, true)
        .then(function (response) { if (!response.ok) throw new Error("unavailable"); return response.json(); })
        .then(function (found) {
          // A view with no local files answers with the plain list.
          if (!Array.isArray(found.documents)) return;
          // A read still under way does not replace what is already on screen.
          if (!fresh || found.complete || !peopleDocsHeld[id]) { peopleDocsHeld[id] = found; show(found); }
          if (!found.complete) ask(true);
        })
        .catch(function () { delete peopleDocsHeld[id]; shown = ""; slot.replaceChildren(); });
    }
    if (peopleDocsHeld[id]) show(peopleDocsHeld[id]);
    ask(false);
  }
  function peopleLines(section, lines) {
    var list = pNode("ul", "person-lines");
    lines.forEach(function (line) {
      var item = pNode("li");
      item.append(pNode("span", "person-line", line.text));
      if (line.meta) item.append(pNode("span", "person-src" + (line.warn ? " warn" : ""), line.meta));
      list.append(item);
    });
    section.append(list);
    return section;
  }
  function peopleDrawPerson(person) {
    var canSay = !composer.hidden;
    var head = pNode("div", "person-head");
    head.append(pButton("plink person-back", "\\u2190 People", function () { peopleSelected = null; peopleDraw(); }), pNode("h2", "", person.name));
    if (person.aliases.length) {
      var also = pNode("p", "person-also", "Also: ");
      person.aliases.forEach(function (alias) {
        var chip = pNode("span", "person-alias", alias + " ");
        var drop = pButton("plink", "remove", function () { peopleCorrect({ action: "unalias", id: person.id, value: alias }).catch(function (error) { peopleFail(error.message); }); });
        drop.setAttribute("aria-label", "Remove the name " + alias);
        chip.append(drop);
        also.append(chip);
      });
      head.append(also);
    }
    var from = peopleFrom(person);
    if (from) head.append(pNode("p", "person-also", from));
    var parts = [head];
    if (person.openLoops.length) parts.push(peopleLines(peopleSection("Open loops"), person.openLoops.map(function (loop) {
      return { text: loop.text, warn: loop.stale, meta: "noted " + pDay(loop.date) + (loop.due ? " \\u00b7 dated " + pDay(loop.due) : "") + (loop.stale ? " \\u00b7 not re-confirmed since, may be out of date" : "") + (loop.matchedBy === "first-name" ? " \\u00b7 matched on first name" : "") };
    })));
    if (person.objectives.length) parts.push(peopleLines(peopleSection("Work under way"), person.objectives.map(function (objective) {
      return { text: objective.words, meta: objective.status === "needs_george" ? "waiting on you" : objective.status };
    })));
    if (person.notes.length) parts.push(peopleLines(peopleSection("What you've told Flyd"), person.notes.map(function (note) {
      return { text: note.text, meta: note.provenance + (note.date ? " \\u00b7 " + pDay(note.date) : "") + (note.matchedBy === "first-name" ? " \\u00b7 matched on first name" : "") };
    })));
    if (person.email) {
      var mail = peopleSection("What your email says");
      if (person.email.about.length) peopleLines(mail, person.email.about.map(function (line) { return { text: line, meta: "" }; }));
      var span = [person.email.count ? person.email.count + (person.email.count === 1 ? " email" : " emails") : "",
        person.email.first && person.email.last ? peopleMonth(person.email.first) + " to " + peopleMonth(person.email.last) : ""].filter(Boolean).join(", ");
      mail.append(pNode("p", "person-src person-mail", [span, person.email.addresses.join(", ")].filter(Boolean).join(" \\u00b7 ")));
      parts.push(mail);
    }
    var documents = pNode("div", "person-documents");
    parts.push(documents);
    peopleDocuments(person.id, documents);
    if (person.projects.length) {
      var shared = peopleSection("Projects together");
      shared.append(pNode("p", "person-line", person.projects.map(function (project) { return project.name; }).join(", ")));
      parts.push(shared);
    }
    var acts = pNode("div", "person-acts");
    if (person.email && !person.email.confirmed) acts.append(pButton("pbtn", "Keep this person", function () {
      peopleCorrect({ action: "confirm", id: person.id }).catch(function (error) { peopleFail(error.message); });
    }));
    if (canSay) {
      acts.append(pButton("pbtn", "Ask Flyd", function () { peopleSaying("What should I keep in mind about " + person.name + "?"); }));
      acts.append(pButton("pbtn", "Correct something", function () { peopleSaying("A correction about " + person.name + ": "); }));
    }
    acts.append(pButton("pbtn", "Add another name", function () { peopleNaming = !peopleNaming; peopleTyped = ""; peopleDraw(); }));
    acts.append(pButton("pbtn quiet", "Not someone to keep", function () {
      peopleCorrect({ action: "hide", id: person.id }).then(function () { peopleSelected = null; peopleDraw(); }).catch(function (error) { peopleFail(error.message); });
    }));
    var failed = pNode("p", "person-none person-said");
    failed.id = "person-said";
    failed.setAttribute("role", "alert");
    parts.push(acts, failed);
    if (peopleNaming) {
      var form = pNode("form", "person-name-form");
      var field = pNode("input");
      field.maxLength = 60; field.placeholder = "A nickname or another spelling"; field.setAttribute("aria-label", "Another name for " + person.name);
      field.value = peopleTyped;
      field.addEventListener("input", function () { peopleTyped = field.value; });
      var said = pNode("p", "person-none");
      said.setAttribute("role", "alert");
      var save = pNode("button", "pbtn", "Save");
      save.type = "submit";
      form.append(field, save);
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (!field.value.trim()) return;
        peopleCorrect({ action: "alias", id: person.id, value: field.value }).catch(function (error) { said.textContent = error.message; });
      });
      parts.push(form, said);
      setTimeout(function () { field.focus(); }, 0);
    }
    personEl.replaceChildren.apply(personEl, parts);
  }
  function peopleDraw() {
    if (!peopleData) return;
    var person = peopleSelected ? peopleData.people.filter(function (one) { return one.id === peopleSelected; })[0] : null;
    if (peopleSelected && !person) peopleSelected = null;
    if (!person) peopleNaming = false;
    peopleHome.hidden = !!person;
    personEl.hidden = !person;
    if (person) peopleDrawPerson(person); else peopleDrawHome();
  }
  function peopleShow() { if (peopleData) peopleDraw(); peopleLoad(); }
  // Opened on purpose: from the dock, or from a link that names it. Nothing else switches to it.
  function peopleOpen(id) {
    if (id) peopleSelected = id;
    orgEl.classList.add("open");
    orgBar.setAttribute("aria-expanded", "true");
    showTab("people");
    // On a phone the tabs run off the edge: bring this one into sight.
    var tab = document.getElementById("tab-people");
    if (tab && tab.scrollIntoView) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  peopleSearch.addEventListener("input", function () { if (peopleData && !peopleSelected) peopleDrawHome(); });
  document.querySelectorAll('.dock a[data-open="people"]').forEach(function (link) {
    link.addEventListener("click", function (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      peopleOpen();
    });
  });
  (function () {
    var asked = new URLSearchParams(window.location.search);
    if (asked.get("open") !== "people") return;
    var person = asked.get("person");
    asked.delete("open"); asked.delete("person");
    var rest = asked.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? "?" + rest : ""));
    peopleOpen(person && /^[A-Za-z0-9-]{3,64}$/.test(person) ? person : undefined);
  })();
`;

export const PEOPLE_STYLE = `
.people-panel { padding-bottom: 24px; }
.people-search { width: 100%; height: 44px; margin: 0 0 12px; padding: 0 14px; border: 1px solid var(--faint); border-radius: 10px; background: var(--tint); color: var(--strong); font: inherit; outline: none; }
.people-search:focus-visible { border-color: var(--strong); }
.people-search[hidden] { display: none; }
.people-list { margin: 0; padding: 0; list-style: none; }
.people-list li + li { border-top: 1px solid var(--faint); }
.person-row { display: flex; align-items: baseline; justify-content: space-between; gap: 20px; width: 100%; min-height: 56px; padding: 12px 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.person-row:hover .person-name, .person-row:focus-visible .person-name { text-decoration: underline; text-underline-offset: 3px; }
.person-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.person-name { color: var(--strong); font: 500 16px/1.3 var(--sans); }
.person-how { color: var(--muted); font-size: 14px; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.person-meta { flex: none; color: var(--muted); font-size: 13px; white-space: nowrap; }
.people-unsure { margin-top: 20px; padding: 14px 16px; border: 1px solid var(--faint); border-radius: 12px; color: var(--fg); font-size: 14px; line-height: 1.5; }
.people-unsure p { margin: 0 0 20px; }
.people-foot { margin: 24px 0 0; color: var(--muted); font-size: 13px; line-height: 1.6; }
.plink { padding: 0; border: 0; background: none; color: var(--muted); font: inherit; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.plink:hover { color: var(--strong); }
.person[hidden], #people-home[hidden] { display: none; }
.person-head h2 { margin: 10px 0 0; color: var(--strong); font: 500 26px/1.2 var(--sans); letter-spacing: -0.02em; }
.person-back { display: block; min-height: 32px; text-decoration: none; }
.person-also { margin: 6px 0 0; color: var(--muted); font-size: 14px; }
.person-alias { margin-right: 10px; color: var(--fg); }
.person-part { margin-top: 24px; }
.person-part h3 { margin: 0 0 8px; color: var(--strong); font: 500 15px/1.3 var(--sans); }
.person-quote { margin: 0 0 4px; max-height: 320px; overflow-y: auto; color: var(--strong); font-size: 15px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.person-line { margin: 0; color: var(--strong); font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
.person-none { margin: 0; color: var(--muted); font-size: 15px; line-height: 1.5; }
.person-lines { margin: 0; padding: 0; list-style: none; }
.person-lines li { display: flex; flex-direction: column; gap: 2px; padding: 10px 0; }
.person-lines li + li { border-top: 1px solid var(--faint); }
.person-src { color: var(--muted); font-size: 13px; line-height: 1.4; }
.person-src.warn { color: var(--bad); }
.person-mail { margin: 8px 0 0; overflow-wrap: anywhere; }
.person-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 36px; }
.people-unsure .person-acts { margin-top: 0; }
.pbtn { min-height: 40px; padding: 0 14px; border: 1px solid var(--faint); border-radius: 10px; background: var(--bg); color: var(--strong); font: 500 14px/1 var(--sans); cursor: pointer; }
.pbtn:hover { background: var(--tint); }
.pbtn.quiet { border-color: transparent; color: var(--muted); }
.person-name-form { display: flex; gap: 8px; margin-top: 24px; }
.person-said:empty { display: none; }
.person-said { margin-top: 12px; }
.person-name-form input { flex: 1; min-width: 0; height: 40px; padding: 0 12px; border: 1px solid var(--faint); border-radius: 10px; background: var(--tint); color: var(--strong); font: inherit; }
@media (max-width: 760px) {
  .tabs { gap: 18px; overflow-x: auto; scrollbar-width: none; }
  .tabs::-webkit-scrollbar { display: none; }
  .tab { flex: none; }
  .person-row { flex-direction: column; align-items: stretch; gap: 2px; }
  .pbtn { min-height: 44px; }
}
`;

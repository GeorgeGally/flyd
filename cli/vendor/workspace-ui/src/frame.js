// The Flyd Workspace board: Excalidraw alone, in a sandboxed frame with no origin of its own. It holds no
// token and makes no request for data: the page that frames it does every read and write, and the two talk
// only through messages that carry the nonce this frame was opened with. Derived from the way Liesel embeds
// Excalidraw (MIT, George Gally and Kun Chen), without its Mermaid conversion.

import "./asset-path.js";
import { Excalidraw, convertToExcalidrawElements, exportToBlob, restoreElements } from "@excalidraw/excalidraw";
import React from "react";
import { createRoot } from "react-dom/client";
import "@excalidraw/excalidraw/index.css";
import "./frame.css";

const NONCE = new URLSearchParams(location.search).get("n") || "";
const SAVE_DEBOUNCE_MS = 500;
/** Chat takes four pictures; one place is kept for the drawing of everything selected. */
const MAX_SELECTED_IMAGES = 3;
const CARD = {
  doc: { title: "Document", colour: "#fff9db" },
  table: { title: "Table", colour: "#e7f5ff" },
  calc: { title: "Calculator", colour: "#ebfbee" },
};

const state = { api: null, sentFiles: new Set(), timer: 0, readOnly: false, ready: false, lastSent: "", told: false };

function post(message, transfer) {
  window.parent.postMessage({ ...message, flyd: "workspace", nonce: NONCE }, "*", transfer || []);
}

/** What is saved of the view: where he is looking and how close. Never the theme or what is selected. */
function savedView(appState) {
  return {
    scrollX: Number(appState.scrollX) || 0,
    scrollY: Number(appState.scrollY) || 0,
    zoom: { value: Number(appState.zoom && appState.zoom.value) || 1 },
    viewBackgroundColor: appState.viewBackgroundColor || "#ffffff",
  };
}

function sendChange() {
  state.timer = 0;
  if (!state.api || state.readOnly) return;
  const files = state.api.getFiles() || {};
  const elements = state.api.getSceneElementsIncludingDeleted().filter((element) => !element.isDeleted);
  const view = savedView(state.api.getAppState());
  // Excalidraw reports every pointer move; only a board or a view that really differs is sent to be saved.
  const signature = `${elements.map((element) => `${element.id}:${element.version}`).join(",")}|${JSON.stringify(view)}`;
  state.told = false;
  if (signature === state.lastSent) { post({ t: "clean" }); return; }
  state.lastSent = signature;
  const used = new Set(elements.filter((element) => element.type === "image" && element.fileId).map((element) => element.fileId));
  const newFiles = [];
  for (const id of used) {
    const file = files[id];
    if (!file || state.sentFiles.has(id)) continue;
    newFiles.push({ id, mimeType: file.mimeType, dataURL: file.dataURL });
  }
  post({ t: "change", elements, view, newFiles });
}

function scheduleChange() {
  if (!state.ready || state.readOnly) return;
  if (!state.told) { state.told = true; post({ t: "dirty" }); }
  clearTimeout(state.timer);
  state.timer = setTimeout(sendChange, SAVE_DEBOUNCE_MS);
}

const cardOf = (element) => (element && element.customData && element.customData.flyd) || null;

/** The card a selection is, when it is exactly one card (its box, or the words on it). */
function selectedCard() {
  if (!state.api) return null;
  const ids = Object.keys(state.api.getAppState().selectedElementIds || {});
  const elements = state.api.getSceneElements();
  const picked = elements.filter((element) => ids.includes(element.id));
  const boxes = new Set(picked.map((element) => (cardOf(element) ? element.id : element.containerId)).filter(Boolean));
  if (boxes.size !== 1) return null;
  return cardOf(elements.find((element) => element.id === [...boxes][0]));
}

function selectedElements() {
  const ids = state.api.getAppState().selectedElementIds || {};
  const all = state.api.getSceneElements();
  // The words on a box go with the box.
  return all.filter((element) => ids[element.id] || (element.containerId && ids[element.containerId]));
}

function addCard(kind) {
  if (!state.api || state.readOnly) return;
  const id = `${kind}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  const view = state.api.getAppState();
  const zoom = (view.zoom && view.zoom.value) || 1;
  const x = (-view.scrollX + view.width / 2 / zoom) - 150;
  const y = (-view.scrollY + view.height / 2 / zoom) - 70;
  const made = convertToExcalidrawElements([{
    type: "rectangle", x, y, width: 300, height: 140, backgroundColor: CARD[kind].colour, fillStyle: "solid", roughness: 0,
    strokeColor: "#868e96", roundness: { type: 3 },
    label: { text: `${CARD[kind].title}\nUntitled`, fontSize: 16, textAlign: "left", verticalAlign: "top" },
    customData: { flyd: { kind, id } },
  }]);
  const box = made.find((element) => cardOf(element));
  // Left selected, so "Open" is right there.
  state.api.updateScene({ elements: [...state.api.getSceneElementsIncludingDeleted(), ...made], appState: { selectedElementIds: box ? { [box.id]: true } : {} } });
  post({ t: "new-card", kind, id });
  scheduleChange();
}

/** Puts a card's current title and first lines on its box. */
function labelCard(id, label) {
  if (!state.api) return;
  const elements = state.api.getSceneElementsIncludingDeleted();
  const box = elements.find((element) => cardOf(element) && cardOf(element).id === id && !element.isDeleted);
  if (!box) return;
  const text = String(label || "").slice(0, 400);
  const next = elements.map((element) => (element.containerId === box.id && element.type === "text"
    ? { ...element, text, originalText: text, rawText: text, version: element.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) }
    : element));
  state.api.updateScene({ elements: restoreElements(next, null, { refreshDimensions: true, repairBindings: true }) });
  scheduleChange();
}

async function sendSelection(role) {
  const picked = selectedElements();
  if (!picked.length) return;
  const files = state.api.getFiles() || {};
  const images = [];
  const transfer = [];
  const pictures = picked.filter((element) => element.type === "image" && files[element.fileId]);
  for (const element of pictures.slice(0, MAX_SELECTED_IMAGES)) {
    const file = files[element.fileId];
    const buffer = await (await fetch(file.dataURL)).arrayBuffer();
    images.push({ name: `board-${element.id}`, mimeType: file.mimeType, buffer, elementId: element.id });
    transfer.push(buffer);
  }
  // Anything drawn or written in the selection, or more pictures than chat takes, goes as one picture of it all.
  const drawn = picked.some((element) => element.type !== "image");
  if (drawn || pictures.length > MAX_SELECTED_IMAGES || !images.length) {
    const blob = await exportToBlob({
      elements: picked, files, mimeType: "image/png",
      appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false }, maxWidthOrHeight: 2000,
    });
    const buffer = await blob.arrayBuffer();
    images.push({ name: "board-selection", mimeType: "image/png", buffer, sketch: true });
    transfer.push(buffer);
  }
  post({ t: "selection", role, images, elementIds: picked.map((element) => element.id), pictures: pictures.length, drawn }, transfer);
}

function Tools() {
  const [, redraw] = React.useState(0);
  React.useEffect(() => { state.redrawTools = () => redraw((n) => n + 1); return () => { state.redrawTools = null; }; }, []);
  const button = (label, onClick, title) => React.createElement("button", { key: label, type: "button", className: "flyd-tool", onClick, title: title || label }, label);
  if (!state.api) return null;
  const any = Object.keys(state.api.getAppState().selectedElementIds || {}).length > 0;
  const card = selectedCard();
  // A window that may only look cannot select, so its cards are listed here to open and read.
  const cards = state.readOnly ? state.api.getSceneElements().map(cardOf).filter((found) => found && CARD[found.kind]).slice(0, 12) : [];
  return React.createElement("div", { className: "flyd-tools" }, [
    ...cards.map((found, index) => button(`Open ${CARD[found.kind].title.toLowerCase()} ${index + 1}`, () => post({ t: "open-card", kind: found.kind, id: found.id }))),
    card && !state.readOnly ? button(`Open ${CARD[card.kind] ? CARD[card.kind].title.toLowerCase() : "card"}`, () => post({ t: "open-card", kind: card.kind, id: card.id })) : null,
    any ? button("Ask Flyd: inspiration", () => sendSelection("inspiration"), "Put what is selected in the message box, as inspiration") : null,
    any ? button("Ask Flyd: current design", () => sendSelection("current"), "Put what is selected in the message box, as the current design") : null,
    state.readOnly ? null : button("+ Document", () => addCard("doc")),
    state.readOnly ? null : button("+ Table", () => addCard("table")),
    state.readOnly ? null : button("+ Calculator", () => addCard("calc")),
  ]);
}

function Board({ initial }) {
  return React.createElement(Excalidraw, {
    excalidrawAPI: (api) => { state.api = api; if (state.redrawTools) state.redrawTools(); },
    initialData: { elements: initial.elements, appState: { ...initial.view, theme: "light" }, files: initial.files, scrollToContent: false },
    viewModeEnabled: state.readOnly,
    onChange: () => { scheduleChange(); if (state.redrawTools) state.redrawTools(); },
    renderTopRightUI: () => React.createElement(Tools),
    UIOptions: { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: false } },
    // A link on the board opens nowhere from inside this frame.
    onLinkOpen: (_element, event) => { event.preventDefault(); },
  });
}

function start(init) {
  state.readOnly = Boolean(init.readOnly);
  const files = {};
  for (const file of init.files || []) {
    files[file.id] = { id: file.id, mimeType: file.mimeType, dataURL: file.dataURL, created: Date.now() };
    state.sentFiles.add(file.id);
  }
  const elements = restoreElements(Array.isArray(init.elements) ? init.elements : [], null, { repairBindings: true });
  createRoot(document.getElementById("board")).render(React.createElement(Board, { initial: { elements, view: init.view || {}, files } }));
  // The first onChange is Excalidraw settling in, not his edit.
  setTimeout(() => {
    if (state.api) {
      const now = state.api.getSceneElementsIncludingDeleted().filter((element) => !element.isDeleted);
      state.lastSent = `${now.map((element) => `${element.id}:${element.version}`).join(",")}|${JSON.stringify(savedView(state.api.getAppState()))}`;
    }
    state.ready = true;
    post({ t: "shown", elements: elements.length });
  }, 300);
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const message = event.data;
  if (!message || message.flyd !== "workspace" || message.nonce !== NONCE) return;
  if (message.t === "init" && !state.api && !document.getElementById("board").firstChild) start(message);
  else if (message.t === "stored") for (const id of message.ids || []) state.sentFiles.add(id);
  else if (message.t === "card") labelCard(message.id, message.label);
  else if (message.t === "flush") { clearTimeout(state.timer); if (message.force) state.lastSent = ""; sendChange(); }
});

post({ t: "ready" });

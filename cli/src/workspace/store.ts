import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { MAX_IMAGE_BYTES } from "../conversation-view/attachment-limits.js";
import { sniffImage } from "../conversation-view/firstmate-inbox.js";
import { FLYD_DIR } from "../lib/config.js";
import { evaluateFormula, MAX_FORMULA_CHARS, VARIABLE_NAME } from "./formula.js";
import { unzip, zip, type ZipEntry } from "./zip.js";

// George's Workspace: one board he draws, writes and collects on. Plain files in one folder:
//
//   scene.excalidraw     the board as Excalidraw's own scene, with its revision; images are not inside it
//   scene.previous       the scene as it was before the last save
//   files/<id>.<ext>     each image on the board, as its own bytes
//   docs/<id>.md         each document card's Markdown
//   widgets/<id>.json    each table or calculator card
//
// One writer at a time: a save names the revision it was made from and is refused if the board has moved on.
// Nothing here is a second copy of anything else in Flyd, and no agent writes to it.

export function workspaceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FLYD_WORKSPACE_ENABLED === "1";
}

export function workspaceDir(): string {
  return process.env.FLYD_WORKSPACE_DIR?.trim() || join(FLYD_DIR, "workspace");
}

export class WorkspaceError extends Error {
  constructor(readonly status: number, message: string, readonly detail: Record<string, unknown> = {}) { super(message); }
}

export const MAX_ELEMENTS = 5000;
export const MAX_DOC_CHARS = 200_000;
export const TABLE_LIMITS = { columns: 12, rows: 200, cell: 500, title: 120 };
export const CALC_LIMITS = { variables: 20, title: 120, label: 80 };

const FILE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const CARD_ID = /^(doc|table|calc)-[a-z0-9]{6,40}$/;
const SAFE_LINK = /^(?:https?:\/\/|mailto:)/i;

export interface BoardView { scrollX: number; scrollY: number; zoom: { value: number }; viewBackgroundColor: string }
export interface Board { revision: number; elements: Array<Record<string, unknown>>; view: BoardView; files: Array<{ id: string; mimeType: string }> }

export interface TableWidget { kind: "table"; title: string; columns: string[]; rows: string[][] }
export interface CalcWidget { kind: "calc"; title: string; variables: Array<{ name: string; label: string; value: number }>; formula: string }
export type Widget = TableWidget | CalcWidget;

const DEFAULT_VIEW: BoardView = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, viewBackgroundColor: "#ffffff" };
const hashOf = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const oneLine = (text: string, max: number) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Writes a whole file so a crash leaves either the old one or the new one, never part of each. */
function writeWhole(path: string, data: string | Buffer): void {
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(temp, "wx", 0o600);
  try { writeSync(fd, typeof data === "string" ? Buffer.from(data, "utf8") : data); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temp, path);
}

function viewOf(raw: unknown): BoardView {
  const view = (raw && typeof raw === "object" ? raw : {}) as Partial<BoardView>;
  const number = (value: unknown, fallback: number, low: number, high: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);
  return {
    scrollX: number(view.scrollX, 0, -1e7, 1e7),
    scrollY: number(view.scrollY, 0, -1e7, 1e7),
    zoom: { value: number(view.zoom?.value, 1, 0.1, 30) },
    viewBackgroundColor: typeof view.viewBackgroundColor === "string" && /^#[0-9a-fA-F]{3,8}$/.test(view.viewBackgroundColor) ? view.viewBackgroundColor : "#ffffff",
  };
}

/** The elements as they may be kept: each a plain record with an id and a type, and no link that could run or reach anywhere odd. */
function elementsOf(raw: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(raw)) throw new WorkspaceError(400, "A board is a list of elements");
  if (raw.length > MAX_ELEMENTS) throw new WorkspaceError(413, `A board holds at most ${MAX_ELEMENTS} things`);
  return raw.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new WorkspaceError(400, "An element is not a record");
    const element = { ...(entry as Record<string, unknown>) };
    if (typeof element.id !== "string" || !element.id || element.id.length > 80 || typeof element.type !== "string" || element.type.length > 40) throw new WorkspaceError(400, "An element has no id or type");
    if (element.link !== undefined && element.link !== null && !(typeof element.link === "string" && element.link.length <= 2000 && SAFE_LINK.test(element.link))) element.link = null;
    if (element.type === "image" && element.fileId !== null && !(typeof element.fileId === "string" && FILE_ID.test(element.fileId))) throw new WorkspaceError(400, "An image names no file");
    // The board never holds a frame that loads another page.
    if (element.type === "embeddable" || element.type === "iframe") throw new WorkspaceError(400, "A board cannot hold an embedded page");
    return element;
  });
}

export function widgetOf(raw: unknown): Widget {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (value.kind === "table") {
    const columns = Array.isArray(value.columns) ? value.columns.slice(0, TABLE_LIMITS.columns).map((name) => oneLine(String(name ?? ""), 80)) : [];
    if (!columns.length) columns.push("Column 1");
    const rows = (Array.isArray(value.rows) ? value.rows.slice(0, TABLE_LIMITS.rows) : []).map((row) =>
      columns.map((_, index) => String((Array.isArray(row) ? row[index] : "") ?? "").slice(0, TABLE_LIMITS.cell)));
    return { kind: "table", title: oneLine(String(value.title ?? ""), TABLE_LIMITS.title), columns, rows };
  }
  if (value.kind === "calc") {
    const seen = new Set<string>();
    const variables = (Array.isArray(value.variables) ? value.variables.slice(0, CALC_LIMITS.variables) : []).flatMap((entry) => {
      const variable = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      const name = String(variable.name ?? "").trim();
      const number = typeof variable.value === "number" ? variable.value : Number(variable.value);
      if (!VARIABLE_NAME.test(name) || seen.has(name.toLowerCase())) return [];
      seen.add(name.toLowerCase());
      return [{ name, label: oneLine(String(variable.label ?? ""), CALC_LIMITS.label), value: Number.isFinite(number) ? number : 0 }];
    });
    return { kind: "calc", title: oneLine(String(value.title ?? ""), CALC_LIMITS.title), variables, formula: String(value.formula ?? "").slice(0, MAX_FORMULA_CHARS) };
  }
  throw new WorkspaceError(400, "A widget is a table or a calculator");
}

/** What a calculator comes to with its own values: a number, or why not. */
export function calcResult(widget: CalcWidget): { value: number } | { error: string } {
  return evaluateFormula(widget.formula, Object.fromEntries(widget.variables.map((variable) => [variable.name, variable.value])));
}

const shown = (value: number) => (Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(10))));

/** The few lines a card shows on the board: what it is, its name and a glimpse of what is in it. */
export function docLabel(content: string): string {
  const lines = content.split("\n").map((line) => line.trim()).filter(Boolean);
  const title = oneLine((lines.find((line) => /^#{1,6}\s/.test(line)) ?? lines[0] ?? "Untitled").replace(/^#{1,6}\s+/, ""), 60);
  const rest = lines.filter((line) => !/^#{1,6}\s/.test(line)).slice(0, 2).map((line) => oneLine(line.replace(/[*_`>#]/g, ""), 44));
  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  return ["Document", title || "Untitled", ...rest, `${words} word${words === 1 ? "" : "s"}`].join("\n");
}

export function widgetLabel(widget: Widget): string {
  if (widget.kind === "table") {
    return ["Table", widget.title || "Untitled", `${widget.rows.length} row${widget.rows.length === 1 ? "" : "s"} × ${widget.columns.length} column${widget.columns.length === 1 ? "" : "s"}`, oneLine(widget.columns.join(" · "), 44)].join("\n");
  }
  const result = calcResult(widget);
  return ["Calculator", widget.title || "Untitled", oneLine(widget.formula || "(no formula yet)", 44), "value" in result ? `= ${shown(result.value)}` : result.error].join("\n");
}

export class WorkspaceStore {
  constructor(private readonly dir = workspaceDir()) {}

  private folder(name?: string): string {
    const path = name ? join(this.dir, name) : this.dir;
    mkdirSync(path, { recursive: true, mode: 0o700 });
    return path;
  }

  private scenePath(): string { return join(this.folder(), "scene.excalidraw"); }

  private sceneOnDisk(): { revision: number; elements: Array<Record<string, unknown>>; view: BoardView; from: "scene.excalidraw" | "scene.previous" | "nothing" } {
    let found = false;
    for (const name of ["scene.excalidraw", "scene.previous"] as const) {
      const path = join(this.folder(), name);
      if (!existsSync(path)) continue;
      found = true;
      try {
        const saved = JSON.parse(readFileSync(path, "utf8")) as { flyd?: { revision?: number }; elements?: unknown; appState?: unknown };
        if (!Array.isArray(saved.elements)) continue;
        return { revision: Number(saved.flyd?.revision) || 0, elements: saved.elements as Array<Record<string, unknown>>, view: viewOf(saved.appState), from: name };
      } catch { /* The newest save is unreadable: fall back to the one before it. */ }
    }
    // A board was saved but neither copy can be read. Saying so beats showing an empty board, which the next
    // save would then write over both.
    if (found) throw new WorkspaceError(500, `The saved board cannot be read. Its files are in ${this.dir}; nothing was changed.`);
    return { revision: 0, elements: [], view: DEFAULT_VIEW, from: "nothing" };
  }

  /** Every image file kept, by id. */
  private fileIndex(): Map<string, { path: string; mimeType: string }> {
    const index = new Map<string, { path: string; mimeType: string }>();
    const mime: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
    for (const name of readdirSync(this.folder("files"))) {
      const match = /^([A-Za-z0-9_-]{8,64})\.(png|jpg|gif|webp)$/.exec(name);
      if (match) index.set(match[1]!, { path: join(this.dir, "files", name), mimeType: mime[match[2]!]! });
    }
    return index;
  }

  readBoard(): Board {
    const { from: _from, ...scene } = this.sceneOnDisk();
    const kept = this.fileIndex();
    const used = new Set(scene.elements.filter((element) => element.type === "image" && !element.isDeleted).map((element) => String(element.fileId)));
    return { ...scene, files: [...used].flatMap((id) => (kept.has(id) ? [{ id, mimeType: kept.get(id)!.mimeType }] : [])) };
  }

  /** Saves the board made from `baseRevision`. Refused, with the revision now on disk, when the board has moved on. */
  saveBoard(input: { baseRevision: unknown; elements: unknown; view: unknown }): { revision: number } {
    const elements = elementsOf(input.elements);
    const current = this.sceneOnDisk();
    if (input.baseRevision !== current.revision) throw new WorkspaceError(409, "The board was changed somewhere else since this window read it", { revision: current.revision });
    const kept = this.fileIndex();
    const missing = elements.filter((element) => element.type === "image" && !element.isDeleted && typeof element.fileId === "string" && !kept.has(element.fileId)).map((element) => String(element.fileId));
    // Saved only with every picture it shows: a scene that names bytes Flyd does not hold would lose them for good.
    if (missing.length) throw new WorkspaceError(422, "The board shows a picture that has not been saved yet", { missing: [...new Set(missing)] });
    const revision = current.revision + 1;
    const scene = { type: "excalidraw", version: 2, source: "flyd-workspace", flyd: { revision, savedAt: new Date().toISOString() }, elements, appState: viewOf(input.view), files: {} };
    const path = this.scenePath();
    // Only a scene that could be read becomes "the one before": when the board came from scene.previous because
    // the newest file is damaged, that good copy is left alone until the new save is safely down.
    if (current.from === "scene.excalidraw") writeWhole(join(this.dir, "scene.previous"), readFileSync(path));
    writeWhole(path, `${JSON.stringify(scene)}\n`);
    return { revision };
  }

  /** Keeps one image under the id the board uses for it. The bytes decide what it is; the name and stated type do not. */
  putFile(id: string, bytes: Buffer): { id: string; mimeType: string } {
    if (!FILE_ID.test(id)) throw new WorkspaceError(400, "Not an image id");
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new WorkspaceError(413, `An image is at most ${MAX_IMAGE_BYTES / (1024 * 1024)}MB`);
    const type = sniffImage(bytes);
    if (!type) throw new WorkspaceError(415, "Only PNG, JPEG, GIF and WebP images can go on the board");
    const already = this.fileIndex().get(id);
    if (already) return { id, mimeType: already.mimeType };
    writeWhole(join(this.folder("files"), `${id}.${type.ext}`), bytes);
    return { id, mimeType: type.mediaType };
  }

  fileBytes(id: string): { bytes: Buffer; mimeType: string } | null {
    if (!FILE_ID.test(id)) return null;
    const file = this.fileIndex().get(id);
    if (!file) return null;
    try { return lstatSync(file.path).isFile() ? { bytes: readFileSync(file.path), mimeType: file.mimeType } : null; } catch { return null; }
  }

  private cardPath(id: string): string {
    if (!CARD_ID.test(id)) throw new WorkspaceError(400, "Not a card id");
    return id.startsWith("doc-") ? join(this.folder("docs"), `${id}.md`) : join(this.folder("widgets"), `${id}.json`);
  }

  readDoc(id: string): { content: string; revision: string; label: string } {
    if (!id.startsWith("doc-")) throw new WorkspaceError(400, "Not a document id");
    const path = this.cardPath(id);
    let content = "";
    try { content = readFileSync(path, "utf8"); } catch { /* A new document is empty. */ }
    return { content, revision: hashOf(content), label: docLabel(content) };
  }

  saveDoc(id: string, input: { base: unknown; content: unknown }): { revision: string; label: string } {
    if (typeof input.content !== "string") throw new WorkspaceError(400, "A document is text");
    if (input.content.length > MAX_DOC_CHARS) throw new WorkspaceError(413, `A document is at most ${MAX_DOC_CHARS} characters`);
    const current = this.readDoc(id);
    if (input.base !== current.revision) throw new WorkspaceError(409, "The document was changed somewhere else since this window read it", { revision: current.revision });
    writeWhole(this.cardPath(id), input.content);
    return { revision: hashOf(input.content), label: docLabel(input.content) };
  }

  readWidget(id: string, kind?: "table" | "calc"): { value: Widget; revision: string; label: string } {
    const wanted = id.startsWith("table-") ? "table" : id.startsWith("calc-") ? "calc" : null;
    if (!wanted || (kind && kind !== wanted)) throw new WorkspaceError(400, "Not a widget id");
    const path = this.cardPath(id);
    let text = "";
    try { text = readFileSync(path, "utf8"); } catch { /* A new widget starts empty. */ }
    let value: Widget;
    try { value = widgetOf(text ? JSON.parse(text) : { kind: wanted }); } catch { value = widgetOf({ kind: wanted }); }
    if (value.kind !== wanted) value = widgetOf({ kind: wanted });
    return { value, revision: hashOf(text), label: widgetLabel(value) };
  }

  saveWidget(id: string, input: { base: unknown; value: unknown }): { value: Widget; revision: string; label: string } {
    const current = this.readWidget(id);
    const value = widgetOf(input.value);
    if (value.kind !== current.value.kind) throw new WorkspaceError(400, "A card keeps the kind it was made as");
    if (input.base !== current.revision) throw new WorkspaceError(409, "This was changed somewhere else since this window read it", { revision: current.revision });
    const text = `${JSON.stringify(value, null, 2)}\n`;
    writeWhole(this.cardPath(id), text);
    return { value, revision: hashOf(text), label: widgetLabel(value) };
  }

  private cardIds(): { docs: string[]; widgets: string[] } {
    const ids = (folder: string, extension: string) => readdirSync(this.folder(folder)).filter((name) => name.endsWith(extension) && CARD_ID.test(name.slice(0, -extension.length))).map((name) => name.slice(0, -extension.length));
    return { docs: ids("docs", ".md"), widgets: ids("widgets", ".json") };
  }

  /**
   * The whole board as one ordinary .zip: the scene with its images inside it (so it opens anywhere Excalidraw
   * does), the same images as files, every document as Markdown, every widget as JSON, and a manifest.
   */
  exportArchive(): Buffer {
    const board = this.readBoard();
    const kept = this.fileIndex();
    const entries: ZipEntry[] = [];
    const embedded: Record<string, unknown> = {};
    for (const file of board.files) {
      const bytes = readFileSync(kept.get(file.id)!.path);
      embedded[file.id] = { id: file.id, mimeType: file.mimeType, dataURL: `data:${file.mimeType};base64,${bytes.toString("base64")}`, created: 0 };
      entries.push({ name: `files/${kept.get(file.id)!.path.split("/").pop()!}`, data: bytes });
    }
    // Only the cards still on the board: one he deleted stays on disk but does not travel.
    const onBoard = new Set(board.elements.filter((element) => !element.isDeleted).map((element) => String(((element.customData as { flyd?: { id?: unknown } } | undefined)?.flyd?.id) ?? "")));
    const every = this.cardIds();
    const cards = { docs: every.docs.filter((id) => onBoard.has(id)), widgets: every.widgets.filter((id) => onBoard.has(id)) };
    for (const id of cards.docs) entries.push({ name: `docs/${id}.md`, data: readFileSync(this.cardPath(id)) });
    for (const id of cards.widgets) entries.push({ name: `widgets/${id}.json`, data: readFileSync(this.cardPath(id)) });
    const scene = { type: "excalidraw", version: 2, source: "flyd-workspace", elements: board.elements, appState: board.view, files: embedded };
    const manifest = { format: "flyd-workspace", version: 1, exportedAt: new Date().toISOString(), revision: board.revision, images: board.files.length, documents: cards.docs.length, widgets: cards.widgets.length,
      note: "scene.excalidraw opens in Excalidraw with its images. Documents (docs/*.md) and widgets (widgets/*.json) are Flyd's own and are not inside the scene; on the board each is a labelled box." };
    return zip([{ name: "manifest.json", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) }, { name: "scene.excalidraw", data: Buffer.from(`${JSON.stringify(scene)}\n`) }, ...entries]);
  }

  /**
   * Replaces the board with an exported one. Everything is checked before anything is written, and the board
   * as it was is kept beside the new one (`<folder>.before-import-<time>`), never deleted.
   */
  importArchive(archive: Buffer): { revision: number; images: number; documents: number; widgets: number } {
    let entries: ZipEntry[];
    try { entries = unzip(archive); } catch (error) { throw new WorkspaceError(400, error instanceof Error ? error.message : "That archive could not be read"); }
    const byName = new Map(entries.map((entry) => [entry.name, entry.data]));
    let manifest: { format?: string };
    let scene: { elements?: unknown; appState?: unknown };
    try {
      manifest = JSON.parse(byName.get("manifest.json")?.toString("utf8") ?? "{}") as typeof manifest;
      scene = JSON.parse(byName.get("scene.excalidraw")?.toString("utf8") ?? "") as typeof scene;
    } catch { throw new WorkspaceError(400, "That is not a Flyd Workspace archive"); }
    if (manifest.format !== "flyd-workspace") throw new WorkspaceError(400, "That is not a Flyd Workspace archive");
    const elements = elementsOf(scene.elements);
    const images: Array<{ id: string; ext: string; bytes: Buffer }> = [];
    const docs: Array<{ id: string; content: string }> = [];
    const widgets: Array<{ id: string; text: string }> = [];
    for (const [name, data] of byName) {
      const image = /^files\/([A-Za-z0-9_-]{8,64})\.(?:png|jpg|gif|webp)$/.exec(name);
      const doc = /^docs\/(doc-[a-z0-9]{6,40})\.md$/.exec(name);
      const widget = /^widgets\/((?:table|calc)-[a-z0-9]{6,40})\.json$/.exec(name);
      if (image) {
        const type = sniffImage(data);
        if (!type || !data.length || data.length > MAX_IMAGE_BYTES) throw new WorkspaceError(400, `${name} is not an image the board can hold`);
        images.push({ id: image[1]!, ext: type.ext, bytes: data });
      } else if (doc) {
        const content = data.toString("utf8");
        if (content.length > MAX_DOC_CHARS) throw new WorkspaceError(400, `${name} is too long`);
        docs.push({ id: doc[1]!, content });
      } else if (widget) {
        let value: Widget;
        try { value = widgetOf(JSON.parse(data.toString("utf8"))); } catch { throw new WorkspaceError(400, `${name} is not a table or calculator`); }
        if (value.kind !== (widget[1]!.startsWith("table-") ? "table" : "calc")) throw new WorkspaceError(400, `${name} is not what its name says`);
        widgets.push({ id: widget[1]!, text: `${JSON.stringify(value, null, 2)}\n` });
      }
    }
    const have = new Set(images.map((image) => image.id));
    const lost = elements.filter((element) => element.type === "image" && !element.isDeleted && !have.has(String(element.fileId)));
    if (lost.length) throw new WorkspaceError(400, "That archive's board shows pictures the archive does not hold");
    let before = 0;
    try { before = this.sceneOnDisk().revision; } catch { /* A board that cannot be read is still kept beside the new one. */ }
    // Past any revision an open window holds, so a window from before the import cannot save over it.
    const revision = before + 1;
    // The new board is written whole in a folder of its own, then swapped in: a failure part-way leaves the
    // board that was there untouched.
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fresh = `${this.dir}.importing-${stamp}-${randomBytes(3).toString("hex")}`;
    try {
      for (const name of ["files", "docs", "widgets"]) mkdirSync(join(fresh, name), { recursive: true, mode: 0o700 });
      for (const image of images) writeWhole(join(fresh, "files", `${image.id}.${image.ext}`), image.bytes);
      for (const doc of docs) writeWhole(join(fresh, "docs", `${doc.id}.md`), doc.content);
      for (const widget of widgets) writeWhole(join(fresh, "widgets", `${widget.id}.json`), widget.text);
      writeWhole(join(fresh, "scene.excalidraw"), `${JSON.stringify({ type: "excalidraw", version: 2, source: "flyd-workspace", flyd: { revision, savedAt: new Date().toISOString() }, elements, appState: viewOf(scene.appState), files: {} })}\n`);
    } catch (error) {
      rmSync(fresh, { recursive: true, force: true });
      throw error;
    }
    if (existsSync(this.dir)) renameSync(this.dir, `${this.dir}.before-import-${stamp}`);
    renameSync(fresh, this.dir);
    return { revision, images: images.length, documents: docs.length, widgets: widgets.length };
  }

  /** For tests: removes the board. */
  clear(): void { rmSync(this.dir, { recursive: true, force: true }); }
}

/** Whether this names a document, table or calculator card. */
export function isCardId(id: string): boolean { return CARD_ID.test(id); }
